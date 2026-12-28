import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { constantTimeEqual, normalizeMaldivesE164 } from "./sms.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const secretHeader = (req.headers.get("x-webhook-secret") || "").trim();
    const { data: expectedSecret } = await supabase.rpc("get_app_secret", {
      p_name: "TEXTBEE_WEBHOOK_SECRET",
    });

    if (
      !secretHeader ||
      typeof expectedSecret !== "string" ||
      !expectedSecret ||
      !constantTimeEqual(secretHeader, expectedSecret)
    ) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const payload = await req.json().catch(() => ({}));
    const eventType = String(payload?.event || payload?.type || "").toLowerCase();

    // Delivery receipt
    if (eventType.includes("deliver") || payload?.status === "delivered") {
      const msgId = payload?.smsBatchId || payload?.messageId || payload?.id || null;
      const phone = normalizeMaldivesE164(payload?.recipient || payload?.to || payload?.phone);
      if (msgId) {
        await supabase
          .from("sms_logs")
          .update({ status: "delivered", delivered_at: new Date().toISOString() })
          .eq("provider_message_id", msgId);
      } else if (phone) {
        await supabase
          .from("sms_logs")
          .update({ status: "delivered", delivered_at: new Date().toISOString() })
          .eq("recipient_phone", phone)
          .eq("status", "sent");
      }
      return new Response(JSON.stringify({ ok: true, handled: "delivery" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Inbound SMS (STOP opt-out)
    const inboundText = String(payload?.message || payload?.text || payload?.body || "").trim().toUpperCase();
    const senderPhone = normalizeMaldivesE164(payload?.sender || payload?.from || payload?.phone);
    if (senderPhone && (inboundText === "STOP" || inboundText === "UNSUBSCRIBE" || inboundText === "OPT OUT")) {
      const localDigits = senderPhone.replace("+960", "");
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, notification_preferences")
        .or(`phone.eq.${senderPhone},phone.eq.${localDigits},phone.eq.960${localDigits}`);

      for (const p of profiles || []) {
        const nextPrefs = { ...(p.notification_preferences || {}), sms_opt_out: true };
        await supabase.from("profiles").update({ notification_preferences: nextPrefs }).eq("id", p.id);
      }
      return new Response(JSON.stringify({ ok: true, handled: "opt_out", updated: (profiles || []).length }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: true, handled: "ignored" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("textbee-webhook error:", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
