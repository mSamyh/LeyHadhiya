import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  constantTimeEqual,
  isSmsOptedOut,
  normalizeMaldivesE164,
  normalizeSmsToGsm,
  sendTextbeeSmsChunked,
} from "./sms.ts";
import { logActivityBackground } from "./activityLog.ts";
import { wakeGatewayDevices } from "./fcmWake.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Safety caps for a single broadcast
const MAX_RECIPIENTS = 2000;
const MAX_MESSAGE_LENGTH = 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function verifyAdminCaller(
  req: Request,
  supabase: any
): Promise<{ ok: true; userId?: string } | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Authorization header required" };
  }
  const token = authHeader.slice(7).trim();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (serviceKey && token.length > 0 && constantTimeEqual(token, serviceKey)) {
    return { ok: true };
  }

  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) {
    return { ok: false, status: 401, error: "Invalid or expired session token" };
  }

  const { data: adminRole } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id)
    .eq("role", "admin")
    .maybeSingle();

  if (!adminRole) {
    return { ok: false, status: 403, error: "Admin access required" };
  }
  return { ok: true, userId: user.id };
}

type Recipient = { phone: string; fullName: string; bloodGroup: string | null };

/**
 * "Unavailable Donor Reminder" check-up SMS: asks unavailable / reserved donors to update
 * their status if they are able to donate again. Detected from the message text so older
 * callers are covered too; the admin page also sends checkup: true.
 */
function isCheckupReminderMessage(message: string): boolean {
  const n = message
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc\u0060]/g, "'")
    .replace(/\s+/g, " ");
  return n.includes("able to donate again") && n.includes("update your status");
}

function maldivesToday(): string {
  // Indian/Maldives is UTC+5 year-round
  return new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function daysBetweenDates(fromDate: string, toDate: string): number {
  const a = Date.parse(fromDate.slice(0, 10) + "T00:00:00Z");
  const b = Date.parse(toDate.slice(0, 10) + "T00:00:00Z");
  return Math.round((b - a) / 86_400_000);
}

type CheckupProfile = {
  availability_status?: string | null;
  unavailable_reason?: string | null;
  last_donation_date?: string | null;
  reserved_until?: string | null;
};

/**
 * Returns why a donor must not get a check-up SMS, or null if allowed.
 * - cooldown_90: unavailable or reserved donor who donated fewer than 90 days ago
 *   (Maldives date), or is flagged donation_cooldown.
 * - reserved_not_due: reserved donor whose reserved_until is today or later. A month
 *   reservation is stored as the last day of that month, so it stays active all month.
 */
function checkupExclusion(p: CheckupProfile | null | undefined, today: string): "cooldown_90" | "reserved_not_due" | null {
  if (!p) return null;
  const status = p.availability_status;
  if (status !== "unavailable" && status !== "reserved") return null;
  if (p.last_donation_date && daysBetweenDates(p.last_donation_date, today) < 90) return "cooldown_90";
  if (p.unavailable_reason === "donation_cooldown") return "cooldown_90";
  if (status === "reserved" && p.reserved_until && p.reserved_until.slice(0, 10) >= today) return "reserved_not_due";
  return null;
}

const CHECKUP_FIELDS = "availability_status, unavailable_reason, last_donation_date, reserved_until";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    const groups = body?.groups;
    const rawUserIds = body?.user_ids;
    const rawPhones = body?.phones;
    const dryRun = body?.dry_run === true;
    const requestedProvider = typeof body?.provider === "string" ? body.provider.trim().toLowerCase() : "auto";
    const isCheckup = body?.checkup === true || isCheckupReminderMessage(message);
    const todayMvt = maldivesToday();
    let skipped90DayCooldown = 0;
    let skippedReservedNotDue = 0;
    const checkupBlocked = (p: CheckupProfile | null | undefined) => {
      if (!isCheckup) return false;
      const reason = checkupExclusion(p, todayMvt);
      if (reason === "cooldown_90") {
        skipped90DayCooldown++;
        return true;
      }
      if (reason === "reserved_not_due") {
        skippedReservedNotDue++;
        return true;
      }
      return false;
    };

    const hasExplicit = Array.isArray(rawUserIds) || Array.isArray(rawPhones);
    const hasGroups = Array.isArray(groups) && groups.length > 0;

    if (!message) {
      return json({ error: "Message is required" }, 400);
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return json({ error: `Message is too long (max ${MAX_MESSAGE_LENGTH} characters)` }, 400);
    }
    if (!hasExplicit && !hasGroups) {
      return json({ error: "Message and target recipients or groups are required" }, 400);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const authCheck = await verifyAdminCaller(req, supabase);
    if (!authCheck.ok) {
      return json({ error: authCheck.error }, authCheck.status);
    }

    const seen = new Set<string>();
    const recipients: Recipient[] = [];
    let skippedInvalid = 0;
    let skippedOptOut = 0;
    let skippedNotFound = 0;

    const addProfile = (p: any) => {
      if (isSmsOptedOut(p.notification_preferences, "broadcast")) {
        skippedOptOut++;
        return;
      }
      const phone = normalizeMaldivesE164(p.phone);
      if (!phone) {
        skippedInvalid++;
        return;
      }
      if (seen.has(phone)) return;
      seen.add(phone);
      recipients.push({ phone, fullName: p.full_name || "Donor", bloodGroup: p.blood_group ?? null });
    };

    if (hasExplicit) {
      // Explicit recipient list from the Admin SMS Broadcast page.
      const userIds: string[] = Array.isArray(rawUserIds)
        ? Array.from(new Set(rawUserIds.filter((x: unknown) => typeof x === "string" && UUID_RE.test(x)).map((x: string) => x.toLowerCase())))
        : [];
      if (Array.isArray(rawUserIds) && userIds.length !== rawUserIds.length) {
        // ignore malformed ids but count them as not found
        skippedNotFound += rawUserIds.length - userIds.length;
      }
      if (userIds.length > MAX_RECIPIENTS) {
        return json({ error: `Too many recipients (max ${MAX_RECIPIENTS} per broadcast)` }, 400);
      }

      if (userIds.length > 0) {
        const { data: profiles, error: fetchError } = await supabase
          .from("profiles")
          .select("id, phone, full_name, blood_group, notification_preferences, " + CHECKUP_FIELDS)
          .in("id", userIds);
        if (fetchError) throw new Error("Failed to fetch recipients");
        const found = new Set((profiles || []).map((p: any) => String(p.id).toLowerCase()));
        skippedNotFound += userIds.filter((id) => !found.has(id)).length;
        for (const p of profiles || []) {
          if (checkupBlocked(p)) continue;
          addProfile(p);
        }
      }

      if (Array.isArray(rawPhones)) {
        if (rawPhones.length > MAX_RECIPIENTS) {
          return json({ error: `Too many recipients (max ${MAX_RECIPIENTS} per broadcast)` }, 400);
        }
        const normalized: string[] = [];
        for (const raw of rawPhones) {
          const phone = typeof raw === "string" || typeof raw === "number" ? normalizeMaldivesE164(String(raw)) : null;
          if (!phone) {
            skippedInvalid++;
            continue;
          }
          normalized.push(phone);
        }
        // Look up matching profiles so opt-outs are honoured and names are logged.
        const profileByPhone = new Map<string, any>();
        if (normalized.length > 0) {
          const { data: allProfiles } = await supabase
            .from("profiles")
            .select("phone, full_name, blood_group, notification_preferences, " + CHECKUP_FIELDS)
            .not("phone", "is", null);
          for (const p of allProfiles || []) {
            const ph = normalizeMaldivesE164(p.phone);
            if (ph && !profileByPhone.has(ph)) profileByPhone.set(ph, p);
          }
        }
        for (const phone of normalized) {
          const p = profileByPhone.get(phone);
          if (p) {
            if (checkupBlocked(p)) continue;
            addProfile(p);
            continue;
          }
          if (seen.has(phone)) continue;
          seen.add(phone);
          recipients.push({ phone, fullName: "Recipient", bloodGroup: null });
        }
      }
    } else {
      // Legacy group mode (Telegram bot / older callers)
      let query = supabase
        .from("profiles")
        .select("phone, full_name, blood_group, notification_preferences, " + CHECKUP_FIELDS)
        .in("user_type", ["donor", "both"])
        .not("phone", "is", null);

      if (!groups.includes("all")) {
        query = query.in("availability_status", groups);
      }

      const { data: donors, error: fetchError } = await query;
      if (fetchError) throw new Error("Failed to fetch donors");
      for (const d of donors || []) {
        if (checkupBlocked(d)) continue;
        addProfile(d);
      }
    }

    if (recipients.length > MAX_RECIPIENTS) {
      return json({ error: `Too many recipients (${recipients.length}); max ${MAX_RECIPIENTS} per broadcast` }, 400);
    }

    if (recipients.length === 0) {
      return json({
        success: true,
        message: "No eligible recipients found",
        sentCount: 0,
        failedCount: 0,
        recipientCount: 0,
        skippedInvalid,
        skippedOptOut,
        skippedNotFound,
      checkup: isCheckup,
      skipped90DayCooldown,
      skippedReservedNotDue,
      });
    }

    if (dryRun) {
      return json({
        success: true,
        dryRun: true,
        recipientCount: recipients.length,
        sentCount: 0,
        failedCount: 0,
        skippedInvalid,
        skippedOptOut,
        skippedNotFound,
      checkup: isCheckup,
      skipped90DayCooldown,
      skippedReservedNotDue,
      });
    }

    // Send the GSM-7 normalized text (smart quotes/dashes -> ASCII) so ordinary
    // English broadcasts stay single-part GSM-7 instead of multi-part Unicode.
    const smsMessage = normalizeSmsToGsm(message);

    // Check if an Android SMS Gateway device is online (heartbeat within last 10 minutes)
    let useGateway = requestedProvider === "gateway";
    if (!useGateway && requestedProvider !== "textbee") {
      const tenMinAgoIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { data: onlineDevices } = await supabase
        .from("sms_gateway_devices")
        .select("id")
        .eq("is_online", true)
        .gte("last_seen_at", tenMinAgoIso)
        .limit(1);
      useGateway = Array.isArray(onlineDevices) && onlineDevices.length > 0;
    }

    const batchId = crypto.randomUUID();
    const { data: insertedLogs } = await supabase
      .from("sms_logs")
      .insert(
        recipients.map((d) => ({
          batch_id: batchId,
          recipient_phone: d.phone,
          recipient_name: d.fullName,
          message_body: smsMessage,
          blood_group: d.bloodGroup,
          status: useGateway ? "queued" : "pending",
        }))
      )
      .select("id, recipient_phone");

    // Map each recipient phone to its own sms_logs row id for per-recipient updates.
    const logIdByPhone = new Map<string, string>();
    for (const row of insertedLogs || []) {
      const ph = String(row.recipient_phone);
      if (!logIdByPhone.has(ph)) logIdByPhone.set(ph, row.id);
    }

    if (useGateway) {
      const queueRows = recipients.map((d) => ({
        sms_log_id: logIdByPhone.get(d.phone) || null,
        batch_id: batchId,
        recipient_phone: d.phone,
        recipient_name: d.fullName,
        message_body: smsMessage,
        category: isCheckup ? "checkup" : "broadcast",
        priority: 4, // normal: after OTP (1) and blood requests (2 urgent / 3 normal); claim orders priority ASC
        status: "queued",
      }));

      const { error: queueErr } = await supabase.from("sms_gateway_queue").insert(queueRows);
      if (queueErr) {
        throw new Error(`Failed to enqueue messages for SMS Gateway: ${queueErr.message}`);
      }
      wakeGatewayDevices(supabase, queueRows.length);

      logActivityBackground({
        event_type: "admin_sms_broadcast",
        title: "Admin SMS broadcast queued on Gateway",
        actor_profile_id: authCheck.userId || null,
        actor_name: authCheck.userId ? null : "System / Telegram bot",
        target_id: batchId,
        metadata: {
          provider: "gateway",
          recipients: recipients.length,
          queued: recipients.length,
          groups: Array.isArray(groups) ? groups.map((g: unknown) => String(g)).slice(0, 10) : undefined,
          message_preview: smsMessage.slice(0, 160),
        },
      });

      return json({
        success: true,
        provider: "gateway",
        queued: true,
        queuedCount: recipients.length,
        message: `Queued ${recipients.length} SMS message${recipients.length === 1 ? "" : "s"} for LeyHadhiya SMS Gateway`,
        sentCount: recipients.length,
        failedCount: 0,
        recipientCount: recipients.length,
        sentNumbers: recipients.map((d) => d.phone),
        failedNumbers: [],
        skippedInvalid,
        skippedOptOut,
        skippedNotFound,
        checkup: isCheckup,
        skipped90DayCooldown,
        skippedReservedNotDue,
        batchId,
      });
    }

    // One TextBee request per recipient, paced 1 s apart (see sms.ts for why).
    const smsRes = await sendTextbeeSmsChunked(supabase, recipients.map((d) => d.phone), smsMessage);

    const sentNumbers: string[] = [];
    const failedNumbers: string[] = [];
    const providerBatchIds: string[] = [];
    const nameByPhone = new Map(recipients.map((d) => [d.phone, d.fullName]));

    for (const r of smsRes.results) {
      const logId = logIdByPhone.get(r.phone);
      if (r.success) {
        sentNumbers.push(r.phone);
        if (r.providerMessageId && !providerBatchIds.includes(r.providerMessageId)) providerBatchIds.push(r.providerMessageId);
        if (logId) {
          await supabase
            .from("sms_logs")
            .update({
              status: "sent",
              sent_at: new Date().toISOString(),
              provider_message_id: r.providerMessageId || null,
            })
            .eq("id", logId);
        }
      } else {
        failedNumbers.push(r.phone);
        if (logId) {
          await supabase
            .from("sms_logs")
            .update({
              status: "failed",
              failed_at: new Date().toISOString(),
              error_message: (r.error || "TextBee error").slice(0, 500),
            })
            .eq("id", logId);
        }
      }
    }

    const sentCount = sentNumbers.length;
    const failedCount = failedNumbers.length;

    logActivityBackground({
      event_type: "admin_sms_broadcast",
      title: sentCount === 0 ? "Admin SMS broadcast failed" : "Admin SMS broadcast sent",
      actor_profile_id: authCheck.userId || null,
      actor_name: authCheck.userId ? null : "System / Telegram bot",
      target_id: batchId,
      metadata: {
        recipients: recipients.length,
        sent: sentCount,
        failed: failedCount,
        groups: Array.isArray(groups) ? groups.map((g: unknown) => String(g)).slice(0, 10) : undefined,
        message_preview: smsMessage.slice(0, 160),
      },
    });
    const label = (phone: string) => `${nameByPhone.get(phone) || "Recipient"}: ${phone}`;

    if (sentCount === 0) {
      return json({
        success: false,
        error: smsRes.error || "Failed to send SMS broadcast",
        sentCount: 0,
        failedCount,
        recipientCount: recipients.length,
        sentNumbers: [],
        failedNumbers,
        skippedInvalid,
        skippedOptOut,
        skippedNotFound,
      checkup: isCheckup,
      skipped90DayCooldown,
      skippedReservedNotDue,
        batchId,
      }, 502);
    }

    return json({
      success: true,
      partial: failedCount > 0,
      message: failedCount > 0
        ? `Broadcast sent to ${sentCount} of ${recipients.length} recipients (${failedCount} failed)`
        : `Broadcast sent to ${sentCount} recipient${sentCount === 1 ? "" : "s"}`,
      sentCount,
      failedCount,
      recipientCount: recipients.length,
      sentNumbers,
      failedNumbers,
      failedRecipients: failedNumbers.map(label),
      providerBatchIds,
      skippedInvalid,
      skippedOptOut,
      skippedNotFound,
      checkup: isCheckup,
      skipped90DayCooldown,
      skippedReservedNotDue,
      batchId,
    });
  } catch (error) {
    console.error("Error in broadcast-sms:", error);
    return json({ error: error instanceof Error ? error.message : "An unknown error occurred" }, 500);
  }
});
