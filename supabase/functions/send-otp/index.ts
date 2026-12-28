import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { logActivityBackground } from "./activityLog.ts";
import { wakeGatewayDevices } from "./fcmWake.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Expose-Headers": "retry-after",
};

/** Best-effort client IP from the edge proxy headers (used only for rate limiting). */
function getClientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf.slice(0, 64);
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return "unknown";
}

function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const mins = Math.ceil(seconds / 60);
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"}`;
  const hours = Math.ceil(mins / 60);
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

function rateLimitedResponse(retryAfter: number, reason: string): Response {
  const wait = formatWait(retryAfter);
  let error: string;
  switch (reason) {
    case "cooldown":
      error = `Please wait ${wait} before requesting another code.`;
      break;
    case "ip_hour":
      error = `Too many OTP requests from this network. Please wait ${wait} before trying again.`;
      break;
    case "phone_day":
      error = `Daily OTP limit reached for this number. Please wait ${wait} before trying again, or sign in with email & password.`;
      break;
    default:
      error = `Too many OTP requests. Please wait ${wait} before trying again.`;
  }
  return new Response(
    JSON.stringify({ success: false, error, retry_after: retryAfter, code: "RATE_LIMITED", reason }),
    {
      status: 429,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": String(retryAfter) },
    }
  );
}

function normalizeMaldivesPhone(raw: string): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  const local = digits.startsWith("960") && digits.length === 10 ? digits.slice(3) : digits;
  return /^[79]\d{6}$/.test(local) ? local : null;
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { phone: rawPhone, purpose } = await req.json();
    const phone = normalizeMaldivesPhone(rawPhone);

    if (!phone) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Enter a valid 7-digit Maldives mobile number starting with 7 or 9.",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
      );
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    // Strict DB-backed rate limiting BEFORE any OTP is stored or any SMS is sent.
    // Per phone: 60s cooldown, 3 per 15 min, 5 per hour, 10 per 24h. Per IP: 10 per hour.
    const clientIp = getClientIp(req);
    const { data: rl, error: rlError } = await supabase.rpc("enforce_otp_send_rate_limit", {
      p_phone: phone,
      p_ip: clientIp,
    });

    if (rlError || !rl || typeof rl.allowed !== "boolean") {
      // Fail closed: never send an SMS if the limiter cannot be consulted.
      console.error("OTP rate limit check failed:", rlError?.message ?? "no result");
      return new Response(
        JSON.stringify({ success: false, error: "Could not process your request right now. Please try again shortly." }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 503 }
      );
    }

    if (rl.allowed === false) {
      const retryAfter = Math.max(1, Number(rl.retry_after) || 60);
      logActivityBackground({
        event_type: "otp_rate_limited",
        actor_phone: "+960 " + phone,
        target_id: phone,
        session_id: "otp:" + phone,
        metadata: { purpose: String(purpose || "Mobile Login / Verification"), reason: String(rl.reason ?? ""), retry_after_seconds: retryAfter },
      });
      return rateLimitedResponse(retryAfter, String(rl.reason ?? ""));
    }

    const otp = generateSixDigitOtp();

    // Clear prior OTPs for this number
    await supabase.from("otp_verifications").delete().eq("phone", phone);

    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const { error: dbError } = await supabase.from("otp_verifications").insert({
      phone,
      otp,
      expires_at: expiresAt.toISOString(),
      verified: false,
    });

    if (dbError) {
      console.error("Database error storing OTP:", dbError);
      return new Response(
        JSON.stringify({ success: false, error: "Could not create verification code. Please try again." }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 }
      );
    }

    const message = `Your LeyHadhiya verification code is: ${otp}. Valid for 10 minutes. - LeyHadhiya`;

    // Primary: LeyHadhiya Gateway (Android phone). If any gateway device is online
    // (is_online and heartbeat within the last 10 minutes), queue the OTP at the
    // highest priority. claim_next_gateway_sms orders by priority ASC, so 1 goes
    // ahead of blood requests (2 urgent / 3 normal) and broadcasts/check-ups (4).
    const OTP_GATEWAY_PRIORITY = 1;
    let gatewayQueueId: string | null = null;
    try {
      const tenMinAgoIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { data: onlineDevices, error: devErr } = await supabase
        .from("sms_gateway_devices")
        .select("id")
        .eq("is_online", true)
        .gte("last_seen_at", tenMinAgoIso)
        .limit(1);
      if (devErr) console.error("Gateway device lookup failed:", devErr.message);
      const gatewayOnline = !devErr && Array.isArray(onlineDevices) && onlineDevices.length > 0;

      if (gatewayOnline) {
        const { data: queued, error: qErr } = await supabase
          .from("sms_gateway_queue")
          .insert({
            recipient_phone: `+960${phone}`,
            recipient_name: "OTP login",
            message_body: message,
            category: "otp",
            priority: OTP_GATEWAY_PRIORITY,
            status: "queued",
          })
          .select("id")
          .maybeSingle();
        if (qErr || !queued?.id) {
          console.error("Failed to queue OTP on LeyHadhiya Gateway, falling back to MsgOwl:", qErr?.message ?? "no row");
        } else {
          gatewayQueueId = queued.id;
          wakeGatewayDevices(supabase, 1);
        }
      }
    } catch (gwErr) {
      console.error("Gateway routing error, falling back to MsgOwl:", gwErr instanceof Error ? gwErr.message : String(gwErr));
    }

    if (!gatewayQueueId) {
    // Fallback: MsgOwl (sender ID "Nailed it"); the text names LeyHadhiya so donors recognise it.
    const readSecret = async (name: string): Promise<string | undefined> => {
      const env = Deno.env.get(name);
      if (env) return env;
      const { data } = await supabase.rpc("get_app_secret", { p_name: name });
      return typeof data === "string" && data ? data : undefined;
    };
    const msgowlApiKey = await readSecret("MSGOWL_API_KEY");
    const msgowlSenderId = (await readSecret("MSGOWL_SENDER_ID")) || "Nailed it";

    if (!msgowlApiKey) {
      return new Response(
        JSON.stringify({
          success: false,
          code: "SMS_NOT_CONFIGURED",
          error: "SMS gateway (MsgOwl) is not configured yet. Please add MSGOWL_API_KEY, or sign in with email & password.",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 503 }
      );
    }

    // MsgOwl expects the number as digits with country code and no "+": 960XXXXXXX.
    const smsResponse = await fetch("https://rest.msgowl.com/messages", {
      method: "POST",
      headers: {
        "Authorization": `AccessKey ${msgowlApiKey}`,
        "Accept": "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        recipients: `960${phone}`,
        sender_id: msgowlSenderId,
        body: message,
      }),
    });

    if (!smsResponse.ok) {
      const errorText = (await smsResponse.text()).split(msgowlApiKey).join("[redacted]");
      console.error(`MsgOwl SMS error (HTTP ${smsResponse.status}):`, errorText.slice(0, 300));
      return new Response(
        JSON.stringify({
          success: false,
          code: "SMS_FAILED",
          error: "Could not deliver SMS right now. Please retry in a moment.",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 502 }
      );
    }
    }
    const smsProvider = gatewayQueueId ? "gateway" : "msgowl";

    // Optional background Telegram notification
    const sendTelegramNotification = async () => {
      try {
        const { data: config } = await supabase
          .from("telegram_config")
          .select("*")
          .eq("is_enabled", true)
          .single();

        if (!config || !config.bot_token || !config.admin_chat_ids?.length) return;

        const telegramMessage = `📱 *LeyHadhiya OTP Sent*\n\n*Phone:* +960 ${phone}\n*OTP Code:* \`${otp}\`\n*Purpose:* ${purpose || "Mobile Login / Verification"}\n*Expires:* ${expiresAt.toLocaleString("en-US", { timeZone: "Indian/Maldives", dateStyle: "medium", timeStyle: "medium" })} (MVT)`;

        for (const chatId of config.admin_chat_ids) {
          await fetch(`https://api.telegram.org/bot${config.bot_token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, text: telegramMessage, parse_mode: "Markdown" }),
          });
        }
      } catch (err) {
        console.error("Telegram notification error:", err);
      }
    };
    sendTelegramNotification().catch(() => {});

    logActivityBackground({
      event_type: "otp_requested",
      actor_phone: "+960 " + phone,
      target_id: phone,
      session_id: "otp:" + phone,
      metadata: { purpose: String(purpose || "Mobile Login / Verification"), method: "Mobile OTP (SMS)", provider: smsProvider },
    });

    return new Response(
      JSON.stringify({
        success: true,
        phone,
        message: gatewayQueueId ? "Verification code queued via LeyHadhiya Gateway." : "Verification code sent via SMS.",
        provider: smsProvider,
        ...(gatewayQueueId ? { queued: true, queue_id: gatewayQueueId } : {}),
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
    );
  } catch (error) {
    console.error("Error in send-otp:", error);
    const errorMessage = error instanceof Error ? error.message : "An unknown error occurred";
    return new Response(
      JSON.stringify({ success: false, error: errorMessage }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 }
    );
  }
});
