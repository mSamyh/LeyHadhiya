import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { wakeGatewayDevices } from "./fcmWake.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_RECIPIENTS = 2000;
const MAX_MESSAGE_LENGTH = 1000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/**
 * Normalize a phone number for SMS:
 * - 7-digit Maldives mobile (7xxxxxx / 9xxxxxx) -> +960XXXXXXX
 * - 960XXXXXXX / 00960XXXXXXX -> +960XXXXXXX
 * - +960XXXXXXX
 * - Any other valid international E.164 written with + or 00 prefix (8-15 digits)
 */
export function normalizePhone(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (!s) return null;
  // Strip spaces (incl. NBSP), dashes (incl. unicode dashes), parentheses, dots
  s = s.replace(/[\s\u00a0\-\u2010-\u2015().]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  const plus = s.startsWith("+");
  const digits = plus ? s.slice(1) : s;
  if (!/^\d+$/.test(digits)) return null;

  if (!plus) {
    if (/^[79]\d{6}$/.test(digits)) return "+960" + digits;
    if (/^960[79]\d{6}$/.test(digits)) return "+" + digits;
    return null;
  }
  if (digits.startsWith("960")) {
    return /^960[79]\d{6}$/.test(digits) ? "+" + digits : null;
  }
  if (/^[1-9]\d{7,14}$/.test(digits)) return "+" + digits;
  return null;
}

/** Split a raw string of numbers on commas, semicolons, newlines, tabs or pipes. */
function splitRaw(value: string): string[] {
  return value.split(/[,;\n\r\t|]+/).map((v) => v.trim()).filter(Boolean);
}

async function verifyAdminCaller(
  req: Request,
  supabase: any,
): Promise<{ ok: true; userId: string } | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Authorization header required" };
  }
  const token = authHeader.slice(7).trim();
  if (!token) return { ok: false, status: 401, error: "Authorization header required" };

  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) {
    return { ok: false, status: 401, error: "Invalid or expired session token" };
  }

  const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: user.id, _role: "admin" });
  if (isAdmin !== true) {
    return { ok: false, status: 403, error: "Admin access required" };
  }
  return { ok: true, userId: user.id };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    const auth = await verifyAdminCaller(req, supabase);
    if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return json({ success: false, error: "Invalid JSON body" }, 400);
    }

    const dryRun = body.dry_run === true;
    const message = typeof body.message === "string" ? body.message.trim() : "";

    let rawList: string[] = [];
    if (Array.isArray(body.phones)) {
      for (const p of body.phones) {
        if (typeof p === "string" || typeof p === "number") rawList.push(...splitRaw(String(p)));
      }
    } else if (typeof body.phones === "string") {
      rawList = splitRaw(body.phones);
    }

    const valid: string[] = [];
    const seen = new Set<string>();
    const invalid: string[] = [];
    let duplicatesRemoved = 0;
    for (const raw of rawList) {
      const n = normalizePhone(raw);
      if (!n) {
        invalid.push(raw.slice(0, 40));
        continue;
      }
      if (seen.has(n)) {
        duplicatesRemoved++;
        continue;
      }
      seen.add(n);
      valid.push(n);
    }

    if (dryRun) {
      return json({
        success: true,
        dry_run: true,
        valid: valid.length,
        valid_numbers: valid,
        duplicates_removed: duplicatesRemoved,
        invalid: invalid.length,
        invalid_entries: invalid.slice(0, 50),
      });
    }

    if (!message) {
      return json({ success: false, error: "Message is required" }, 400);
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return json({ success: false, error: `Message is too long (max ${MAX_MESSAGE_LENGTH} characters)` }, 400);
    }
    if (valid.length === 0) {
      return json({
        success: false,
        error: "No valid phone numbers",
        valid: 0,
        invalid: invalid.length,
        duplicates_removed: duplicatesRemoved,
      }, 400);
    }
    if (valid.length > MAX_RECIPIENTS) {
      return json({ success: false, error: `Too many recipients (max ${MAX_RECIPIENTS})` }, 400);
    }

    const batchId = crypto.randomUUID();

    const { data: insertedLogs, error: logErr } = await supabase
      .from("sms_logs")
      .insert(
        valid.map((phone) => ({
          batch_id: batchId,
          recipient_phone: phone,
          recipient_name: null,
          message_body: message,
          status: "queued",
        })),
      )
      .select("id, recipient_phone");

    if (logErr) {
      console.error("send-custom-sms: sms_logs insert failed", logErr.message);
      return json({ success: false, error: "Failed to create SMS log entries" }, 500);
    }

    const logIdByPhone = new Map<string, string>();
    for (const row of insertedLogs || []) {
      const ph = String(row.recipient_phone);
      if (!logIdByPhone.has(ph)) logIdByPhone.set(ph, row.id);
    }

    const queueRows = valid.map((phone) => ({
      sms_log_id: logIdByPhone.get(phone) || null,
      batch_id: batchId,
      recipient_phone: phone,
      recipient_name: null,
      message_body: message,
      category: "custom_sms",
      priority: 4, // same as broadcasts: after OTP (1) and blood requests (2/3)
      status: "queued",
    }));

    const { error: queueErr } = await supabase.from("sms_gateway_queue").insert(queueRows);
    if (queueErr) {
      console.error("send-custom-sms: queue insert failed", queueErr.message);
      // Roll back the log rows so nothing is left half-queued
      await supabase.from("sms_logs").delete().eq("batch_id", batchId);
      return json({ success: false, error: "Failed to queue messages for LeyHadhiya Gateway" }, 500);
    }
    wakeGatewayDevices(supabase, queueRows.length);

    const tenMinAgoIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { data: onlineDevices } = await supabase
      .from("sms_gateway_devices")
      .select("id, name, sim_carrier, battery_level, last_seen_at")
      .eq("is_online", true)
      .gte("last_seen_at", tenMinAgoIso)
      .order("last_seen_at", { ascending: false });

    const devices = (onlineDevices || []).map((d: any) => ({
      id: d.id,
      name: d.name,
      sim_carrier: d.sim_carrier,
      battery_level: d.battery_level,
    }));

    return json({
      success: true,
      batch_id: batchId,
      queued_count: valid.length,
      invalid_count: invalid.length,
      duplicates_removed: duplicatesRemoved,
      gateway_online: devices.length > 0,
      online_devices: devices,
    });
  } catch (err) {
    console.error("send-custom-sms error:", err);
    return json({ success: false, error: "Unexpected error" }, 500);
  }
});
