import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-gateway-token",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function maldivesStartOfDayIso(): string {
  const now = new Date();
  const mvtMs = now.getTime() + 5 * 60 * 60 * 1000;
  const mvtDate = new Date(mvtMs).toISOString().slice(0, 10);
  return new Date(`${mvtDate}T00:00:00+05:00`).toISOString();
}

async function getQueueStats(supabase: any) {
  const startOfDay = maldivesStartOfDayIso();
  const [queuedRes, procRes, sentRes, delivRes, failRes] = await Promise.all([
    supabase.from("sms_gateway_queue").select("id", { count: "exact", head: true }).eq("status", "queued"),
    supabase.from("sms_gateway_queue").select("id", { count: "exact", head: true }).eq("status", "processing"),
    supabase.from("sms_gateway_queue").select("id", { count: "exact", head: true }).in("status", ["sent", "delivered"]).gte("sent_at", startOfDay),
    supabase.from("sms_gateway_queue").select("id", { count: "exact", head: true }).eq("status", "delivered").gte("delivered_at", startOfDay),
    supabase.from("sms_gateway_queue").select("id", { count: "exact", head: true }).eq("status", "failed").gte("failed_at", startOfDay),
  ]);
  return {
    queued: queuedRes.count ?? 0,
    processing: procRes.count ?? 0,
    sent_today: sentRes.count ?? 0,
    delivered_today: delivRes.count ?? 0,
    failed_today: failRes.count ?? 0,
  };
}

async function verifyAdminBearer(req: Request, supabase: any): Promise<boolean> {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (serviceKey && constantTimeEqual(token, serviceKey)) return true;

  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return false;
  const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: user.id, _role: "admin" });
  return isAdmin === true;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    // Admin status endpoint (GET or POST { action: "admin_status" })
    if (req.method === "GET" || action === "admin_status") {
      const isAdmin = await verifyAdminBearer(req, supabase);
      if (!isAdmin) return json({ error: "Admin authorization required" }, 401);

      const [{ data: secretToken }, { data: devices }, queueStats] = await Promise.all([
        supabase.rpc("get_app_secret", { p_name: "SMS_GATEWAY_TOKEN" }),
        supabase
          .from("sms_gateway_devices")
          .select("*")
          .order("last_seen_at", { ascending: false }),
        getQueueStats(supabase),
      ]);

      const tenMinAgo = Date.now() - 10 * 60 * 1000;
      const enrichedDevices = (devices || []).map((d: any) => ({
        ...d,
        effective_online: Boolean(d.is_online && d.last_seen_at && new Date(d.last_seen_at).getTime() >= tenMinAgo),
      }));

      return json({
        ok: true,
        token: typeof secretToken === "string" ? secretToken : null,
        devices: enrichedDevices,
        queue_stats: queueStats,
      });
    }

    // All gateway device actions require x-gateway-token
    const providedToken = (req.headers.get("x-gateway-token") || "").trim();
    if (!providedToken) {
      return json({ error: "Missing x-gateway-token header" }, 401);
    }

    const { data: expectedToken, error: secretErr } = await supabase.rpc("get_app_secret", {
      p_name: "SMS_GATEWAY_TOKEN",
    });
    if (secretErr || typeof expectedToken !== "string" || !expectedToken) {
      return json({ error: "Gateway token not configured on server" }, 500);
    }

    if (!constantTimeEqual(providedToken, expectedToken)) {
      return json({ error: "Invalid gateway token" }, 401);
    }

    if (action === "test_ping") {
      const stats = await getQueueStats(supabase);
      return json({
        ok: true,
        server_time: new Date().toISOString(),
        queued: stats.queued,
        stats,
      });
    }

    if (action === "heartbeat") {
      const deviceId = typeof body?.device_id === "string" ? body.device_id.trim() : "";
      if (!deviceId) return json({ error: "device_id is required" }, 400);

      const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : "Android Gateway";
      const simCarrier = typeof body?.sim_carrier === "string" ? body.sim_carrier.trim().slice(0, 80) : null;
      const batteryLevel = typeof body?.battery_level === "number" && Number.isFinite(body.battery_level)
        ? Math.max(0, Math.min(100, Math.round(body.battery_level)))
        : null;
      const paceSeconds = typeof body?.pace_seconds === "number" && Number.isFinite(body.pace_seconds)
        ? Math.max(1, Math.min(60, Math.round(body.pace_seconds)))
        : 3;
      const isOnline = body?.is_online !== false;
      const fcmToken = typeof body?.fcm_token === "string" ? body.fcm_token.trim().slice(0, 4096) : "";

      const deviceRow: Record<string, unknown> = {
        id: deviceId,
        name,
        sim_carrier: simCarrier,
        battery_level: batteryLevel,
        pace_seconds: paceSeconds,
        is_online: isOnline,
        last_seen_at: new Date().toISOString(),
      };
      // Optional FCM registration token. Omit it and any previously stored token is left unchanged.
      if (fcmToken) deviceRow.fcm_token = fcmToken;

      // Optional charging flag. Only a real boolean is stored; omitting it leaves the previous value unchanged.
      if (typeof body?.is_charging === "boolean") deviceRow.is_charging = body.is_charging;

      const { error: upsertErr } = await supabase
        .from("sms_gateway_devices")
        .upsert(deviceRow, { onConflict: "id" });

      if (upsertErr) return json({ error: upsertErr.message }, 500);
      const stats = await getQueueStats(supabase);
      return json({ ok: true, server_time: new Date().toISOString(), stats });
    }

    if (action === "claim") {
      const deviceId = typeof body?.device_id === "string" ? body.device_id.trim() : "";
      if (!deviceId) return json({ error: "device_id is required" }, 400);

      await supabase
        .from("sms_gateway_devices")
        .update({ last_seen_at: new Date().toISOString(), is_online: true })
        .eq("id", deviceId);

      const { data: claimedRows, error: claimErr } = await supabase.rpc("claim_next_gateway_sms", {
        p_device_id: deviceId,
      });
      if (claimErr) return json({ error: claimErr.message }, 500);

      const message = Array.isArray(claimedRows) && claimedRows.length > 0 ? claimedRows[0] : null;
      const { count: queuedRemaining } = await supabase
        .from("sms_gateway_queue")
        .select("id", { count: "exact", head: true })
        .eq("status", "queued");

      return json({
        ok: true,
        message,
        queued_remaining: queuedRemaining ?? 0,
      });
    }

    if (action === "report") {
      const id = typeof body?.id === "string" ? body.id.trim() : "";
      const deviceId = typeof body?.device_id === "string" ? body.device_id.trim() : null;
      const status = typeof body?.status === "string" ? body.status.trim() : "";
      const errorMessage = typeof body?.error_message === "string" ? body.error_message.slice(0, 500) : null;
      const transient = body?.transient === true;

      if (!id) return json({ error: "id is required" }, 400);
      if (!["sent", "delivered", "failed"].includes(status)) {
        return json({ error: "status must be sent, delivered, or failed" }, 400);
      }

      const { data: row, error: fetchErr } = await supabase
        .from("sms_gateway_queue")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (fetchErr) return json({ error: fetchErr.message }, 500);
      if (!row) return json({ error: "Queue item not found" }, 404);

      const nowIso = new Date().toISOString();
      const shouldRequeue = status === "failed" && transient && (row.attempts ?? 0) < (row.max_attempts ?? 3);

      const queuePatch: Record<string, unknown> = {};
      if (deviceId) queuePatch.device_id = deviceId;

      if (shouldRequeue) {
        queuePatch.status = "queued";
        queuePatch.claimed_at = null;
        queuePatch.error_message = errorMessage || "Transient error; requeued";
      } else if (status === "sent") {
        queuePatch.status = row.status === "delivered" ? "delivered" : "sent";
        queuePatch.sent_at = row.sent_at || nowIso;
        queuePatch.error_message = null;
      } else if (status === "delivered") {
        queuePatch.status = "delivered";
        queuePatch.sent_at = row.sent_at || nowIso;
        queuePatch.delivered_at = nowIso;
        queuePatch.error_message = null;
      } else {
        queuePatch.status = "failed";
        queuePatch.failed_at = nowIso;
        queuePatch.error_message = errorMessage || "SMS send failed on gateway";
      }

      const { error: updErr } = await supabase
        .from("sms_gateway_queue")
        .update(queuePatch)
        .eq("id", id);

      if (updErr) return json({ error: updErr.message }, 500);

      // Sync linked sms_logs row
      if (row.sms_log_id && !shouldRequeue) {
        const logPatch: Record<string, unknown> = {
          provider_message_id: `gateway:${id}`,
        };
        if (status === "sent") {
          logPatch.status = "sent";
          logPatch.sent_at = nowIso;
          logPatch.error_message = null;
        } else if (status === "delivered") {
          logPatch.status = "delivered";
          logPatch.delivered_at = nowIso;
          logPatch.error_message = null;
        } else if (status === "failed") {
          logPatch.status = "failed";
          logPatch.failed_at = nowIso;
          logPatch.error_message = errorMessage || "SMS send failed on gateway";
        }
        await supabase.from("sms_logs").update(logPatch).eq("id", row.sms_log_id);
      }

      return json({ ok: true, id, status: queuePatch.status, requeued: shouldRequeue });
    }

    return json({ error: `Unknown action: ${action || "(empty)"}` }, 400);
  } catch (err) {
    console.error("sms-gateway-api error:", err);
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
