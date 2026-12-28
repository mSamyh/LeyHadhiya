import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { wakeGatewayDevices } from "./fcmWake.ts";
import {
  constantTimeEqual,
  getMaldivesDateOffset,
  getMaldivesDateString,
  isSmsOptedOut,
  normalizeMaldivesE164,
  sendTextbeeSms,
} from "./sms.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

interface DonorProfile {
  id: string;
  full_name: string;
  phone: string;
  blood_group: string;
  availability_status: string;
  available_date: string | null;
  last_wellness_check: string | null;
  unavailable_until: string | null;
  unavailable_reason: string | null;
  status_changed_at: string | null;
  updated_at: string | null;
  notification_preferences: Record<string, unknown> | null;
  last_donation_date: string | null;
  reserved_until: string | null;
}

interface NotificationMessage {
  message_key: string;
  message_title: string;
  message_template: string;
  is_enabled: boolean;
}

function replaceTemplateVariables(template: string, donor: DonorProfile): string {
  return template
    .replaceAll("{full_name}", donor.full_name || "Donor")
    .replaceAll("{blood_group}", donor.blood_group || "")
    .replaceAll("{phone}", donor.phone || "");
}

const DONOR_SELECT =
  "id, full_name, phone, blood_group, availability_status, available_date, last_wellness_check, unavailable_until, unavailable_reason, status_changed_at, updated_at, notification_preferences, last_donation_date, reserved_until";

/** Whole days from a YYYY-MM-DD date to another YYYY-MM-DD date. */
function daysBetweenDates(fromDate: string, toDate: string): number {
  const a = Date.parse(fromDate.slice(0, 10) + "T00:00:00Z");
  const b = Date.parse(toDate.slice(0, 10) + "T00:00:00Z");
  return Math.round((b - a) / 86_400_000);
}

/**
 * Check-up SMS eligibility for unavailable / reserved donors (Maldives date, UTC+5):
 * - "cooldown_90": donated fewer than 90 days ago, or flagged donation_cooldown.
 * - "reserved_not_due": reserved and reserved_until is today or later. reserved_until is a
 *   date; a month reservation is stored as the last day of that month, so the reservation
 *   stays active through the end of the month.
 * - "reserved_no_date": reserved with no reserved_until (kept out, as before).
 */
function checkupExclusion(
  donor: DonorProfile,
  todayMvt: string
): "cooldown_90" | "reserved_not_due" | "reserved_no_date" | null {
  if (donor.last_donation_date && daysBetweenDates(donor.last_donation_date, todayMvt) < 90) {
    return "cooldown_90";
  }
  if (donor.unavailable_reason === "donation_cooldown") {
    return "cooldown_90";
  }
  if (donor.availability_status === "reserved") {
    if (!donor.reserved_until) return "reserved_no_date";
    if (donor.reserved_until.slice(0, 10) >= todayMvt) return "reserved_not_due";
  }
  return null;
}

async function authorizeCronCaller(req: Request, supabase: any): Promise<boolean> {
  // 1. Check x-cron-secret header against private.app_secrets WELLNESS_CRON_SECRET
  const cronSecretHeader = (req.headers.get("x-cron-secret") || "").trim();
  if (cronSecretHeader) {
    const { data: expectedSecret } = await supabase.rpc("get_app_secret", {
      p_name: "WELLNESS_CRON_SECRET",
    });
    if (typeof expectedSecret === "string" && expectedSecret.length > 0) {
      if (constantTimeEqual(cronSecretHeader, expectedSecret)) {
        return true;
      }
    }
  }

  // 2. Allow service_role Bearer token
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (serviceKey && token.length > 0 && constantTimeEqual(token, serviceKey)) {
      return true;
    }
  }

  return false;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // C-01: Strictly authenticate caller (cron secret or service_role)
    const authorized = await authorizeCronCaller(req, supabase);
    if (!authorized) {
      return new Response(
        JSON.stringify({ success: false, error: "Unauthorized" }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // dry_run: evaluate eligibility and return counts without sending SMS or writing anything.
    let dryRun = false;
    let requestedProvider = "auto";
    try {
      const body = await req.json();
      dryRun = body?.dry_run === true;
      if (typeof body?.provider === "string") {
        requestedProvider = body.provider.trim().toLowerCase();
      }
    } catch {
      dryRun = false;
    }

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

    const dispatchCheckupSms = async (
      phone: string,
      recipientName: string,
      bloodGroup: string | null,
      messageBody: string
    ): Promise<{ success: boolean; error?: string; via: string }> => {
      if (useGateway) {
        const { data: logRow } = await supabase
          .from("sms_logs")
          .insert({
            recipient_phone: phone,
            recipient_name: recipientName,
            message_body: messageBody,
            blood_group: bloodGroup,
            status: "queued",
          })
          .select("id")
          .maybeSingle();

        const { error: qErr } = await supabase.from("sms_gateway_queue").insert({
          sms_log_id: logRow?.id ?? null,
          recipient_phone: phone,
          recipient_name: recipientName,
          message_body: messageBody,
          category: "checkup",
          priority: 4, // normal: after OTP (1) and blood requests (2 urgent / 3 normal); claim orders priority ASC
          status: "queued",
        });
        if (qErr) {
          return { success: false, error: qErr.message, via: "sms_gateway" };
        }
        wakeGatewayDevices(supabase, 1);
        return { success: true, via: "sms_gateway" };
      }
      const res = await sendTextbeeSms(supabase, [phone], messageBody);
      return { success: res.success, error: res.error, via: "sms" };
    };

    const todayMvt = getMaldivesDateString();
    const sevenDaysAgoMvt = getMaldivesDateOffset(-7);
    const sevenDaysAgoDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgoDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    console.log(`[Wellness Check] Running for MVT date: ${todayMvt}`);

    const { data: templates, error: templatesError } = await supabase
      .from("notification_messages")
      .select("*")
      .eq("is_enabled", true);

    if (templatesError) throw templatesError;

    const templateMap = new Map<string, NotificationMessage>();
    templates?.forEach((t: NotificationMessage) => templateMap.set(t.message_key, t));

    const results = {
      availabilityRestored: { sent: 0, failed: 0, skipped: 0, restored: 0 },
      wellnessCheck: { sent: 0, failed: 0, skipped: 0 },
    };

    // ============================================
    // PART 1: Availability Restored (90-day wait ended)
    // ============================================
    const availabilityTemplate = templateMap.get("availability_restored");

    if (availabilityTemplate) {
      // M-07, M-08: Donor-only accounts whose available_date is in [today-7d, today]
      const { data: newlyAvailable, error: availableError } = await supabase
        .from("profiles")
        .select(DONOR_SELECT)
        .in("user_type", ["donor", "both"])
        .lte("available_date", todayMvt)
        .gte("available_date", sevenDaysAgoMvt)
        .not("phone", "is", null);

      if (availableError) {
        console.error("Error fetching newly available donors:", availableError);
      } else if (newlyAvailable && newlyAvailable.length > 0) {
        for (const donor of newlyAvailable as DonorProfile[]) {
          // Skip manually unavailable donors or future unavailable_until
          if (donor.availability_status === "unavailable" && donor.unavailable_reason === "manual") {
            results.availabilityRestored.skipped++;
            continue;
          }
          if (donor.unavailable_until && donor.unavailable_until > todayMvt) {
            results.availabilityRestored.skipped++;
            continue;
          }

          // H-06: Auto-restore donor to available if still unavailable from 90-day cooldown
          if (donor.availability_status === "unavailable" && !dryRun) {
            await supabase
              .from("profiles")
              .update({
                availability_status: "available",
                unavailable_reason: null,
              })
              .eq("id", donor.id);
            results.availabilityRestored.restored++;
          }

          // L-03: Respect SMS opt-out
          if (isSmsOptedOut(donor.notification_preferences, "wellness")) {
            results.availabilityRestored.skipped++;
            continue;
          }

          // M-01: Normalize phone
          const normalizedPhone = normalizeMaldivesE164(donor.phone);
          if (!normalizedPhone) {
            results.availabilityRestored.skipped++;
            continue;
          }

          // M-08: Dedupe only against status='sent' for this available_date (failed sends retry!)
          const { data: existingLog } = await supabase
            .from("donor_wellness_logs")
            .select("id")
            .eq("donor_id", donor.id)
            .eq("notification_type", "availability_restored")
            .eq("status", "sent")
            .eq("for_available_date", donor.available_date)
            .maybeSingle();

          if (existingLog) {
            results.availabilityRestored.skipped++;
            continue;
          }

          const message = replaceTemplateVariables(availabilityTemplate.message_template, donor);
          if (dryRun) {
            results.availabilityRestored.sent++;
            continue;
          }
          const smsResult = await dispatchCheckupSms(normalizedPhone, donor.full_name || "Donor", donor.blood_group || null, message);

          await supabase.from("donor_wellness_logs").insert({
            donor_id: donor.id,
            notification_type: "availability_restored",
            sent_via: smsResult.via,
            message_sent: message,
            status: smsResult.success ? "sent" : "failed",
            error_message: smsResult.error || null,
            for_available_date: donor.available_date,
            sent_date_mvt: todayMvt,
          });

          if (smsResult.success) {
            results.availabilityRestored.sent++;
          } else {
            results.availabilityRestored.failed++;
          }
        }
      }
    }

    let checkupCandidates: DonorProfile[] = [];
    const eligibility = {
      candidates: checkupCandidates.length,
      unavailable: checkupCandidates.filter((d) => d.availability_status === "unavailable").length,
      reserved: checkupCandidates.filter((d) => d.availability_status === "reserved").length,
      skipped_90_day_cooldown: 0,
      skipped_reserved_not_due: 0,
      skipped_reserved_no_date: 0,
      eligible_count: 0,
      would_send: 0,
    };
    const wouldSend: { donor_id: string; notification_type: string }[] = [];

    // ============================================
    // PART 2: Monthly Wellness Check (manually unavailable donors, plus reserved donors
    // whose reserved date/month has strictly passed). Donors still inside their 90-day
    // post-donation waiting period are never sent a check-up.
    // ============================================
    const wellnessFirstTemplate = templateMap.get("wellness_check_first");
    const wellnessFollowupTemplate = templateMap.get("wellness_check_followup");

    if (wellnessFirstTemplate || wellnessFollowupTemplate) {
      // M-07: Donor-only accounts
      const { data: needsWellnessCheck, error: wellnessError } = await supabase
        .from("profiles")
        .select(DONOR_SELECT)
        .in("user_type", ["donor", "both"])
        .in("availability_status", ["unavailable", "reserved"])
        .not("phone", "is", null);
      checkupCandidates = (needsWellnessCheck || []) as DonorProfile[];
      eligibility.candidates = checkupCandidates.length;
      eligibility.unavailable = checkupCandidates.filter((d) => d.availability_status === "unavailable").length;
      eligibility.reserved = checkupCandidates.filter((d) => d.availability_status === "reserved").length;


      if (wellnessError) {
        console.error("Error fetching donors for wellness check:", wellnessError);
      } else if (checkupCandidates.length > 0) {
        for (const donor of checkupCandidates) {
          // 90-day waiting period (by last_donation_date or donation_cooldown reason),
          // and reserved donors whose reserved date/month has not passed yet.
          const exclusion = checkupExclusion(donor, todayMvt);
          if (exclusion === "cooldown_90") {
            eligibility.skipped_90_day_cooldown++;
            results.wellnessCheck.skipped++;
            continue;
          }
          if (exclusion === "reserved_not_due") {
            eligibility.skipped_reserved_not_due++;
            results.wellnessCheck.skipped++;
            continue;
          }
          if (exclusion === "reserved_no_date") {
            eligibility.skipped_reserved_no_date++;
            results.wellnessCheck.skipped++;
            continue;
          }
          eligibility.eligible_count++;
          if (donor.available_date && donor.available_date > todayMvt) {
            results.wellnessCheck.skipped++;
            continue;
          }
          if (donor.unavailable_until && donor.unavailable_until > todayMvt) {
            results.wellnessCheck.skipped++;
            continue;
          }
          if (isSmsOptedOut(donor.notification_preferences, "wellness")) {
            results.wellnessCheck.skipped++;
            continue;
          }

          const normalizedPhone = normalizeMaldivesE164(donor.phone);
          if (!normalizedPhone) {
            results.wellnessCheck.skipped++;
            continue;
          }

          const isFirstCheck = !donor.last_wellness_check;
          const notificationType = isFirstCheck ? "wellness_check_first" : "wellness_check_followup";

          if (isFirstCheck) {
            // M-09: Use status_changed_at instead of updated_at
            const changedRef = donor.status_changed_at || donor.updated_at;
            if (changedRef && new Date(changedRef) > sevenDaysAgoDate) {
              results.wellnessCheck.skipped++;
              continue;
            }
          } else {
            if (donor.last_wellness_check && new Date(donor.last_wellness_check) > thirtyDaysAgoDate) {
              results.wellnessCheck.skipped++;
              continue;
            }
          }

          // C-01, L-06: Per-donor per-day dedupe (sent only)
          const { data: sentToday } = await supabase
            .from("donor_wellness_logs")
            .select("id")
            .eq("donor_id", donor.id)
            .eq("notification_type", notificationType)
            .eq("status", "sent")
            .eq("sent_date_mvt", todayMvt)
            .maybeSingle();

          if (sentToday) {
            results.wellnessCheck.skipped++;
            continue;
          }

          const template = isFirstCheck ? wellnessFirstTemplate : wellnessFollowupTemplate;
          if (!template) {
            results.wellnessCheck.skipped++;
            continue;
          }

          const message = replaceTemplateVariables(template.message_template, donor);
          if (dryRun) {
            eligibility.would_send++;
            wouldSend.push({ donor_id: donor.id, notification_type: notificationType });
            continue;
          }
          const smsResult = await dispatchCheckupSms(normalizedPhone, donor.full_name || "Donor", donor.blood_group || null, message);

          await supabase.from("donor_wellness_logs").insert({
            donor_id: donor.id,
            notification_type: notificationType,
            sent_via: smsResult.via,
            message_sent: message,
            status: smsResult.success ? "sent" : "failed",
            error_message: smsResult.error || null,
            sent_date_mvt: todayMvt,
          });

          if (smsResult.success) {
            await supabase
              .from("profiles")
              .update({ last_wellness_check: new Date().toISOString() })
              .eq("id", donor.id);
            results.wellnessCheck.sent++;
          } else {
            results.wellnessCheck.failed++;
          }
        }
      }
    }

    const summary = {
      date: todayMvt,
      availabilityRestored: results.availabilityRestored,
      wellnessCheck: results.wellnessCheck,
      checkupEligibility: eligibility,
      totalSent: results.availabilityRestored.sent + results.wellnessCheck.sent,
      totalFailed: results.availabilityRestored.failed + results.wellnessCheck.failed,
    };

    if (dryRun) {
      return new Response(
        JSON.stringify({
          success: true,
          dry_run: true,
          date: todayMvt,
          eligible_count: eligibility.eligible_count,
          skipped_90_day_cooldown: eligibility.skipped_90_day_cooldown,
          skipped_reserved_not_due: eligibility.skipped_reserved_not_due,
          skipped_reserved_no_date: eligibility.skipped_reserved_no_date,
          would_send: eligibility.would_send,
          checkup: eligibility,
          would_send_details: wouldSend,
          availabilityRestoredWouldSend: results.availabilityRestored.sent,
          summary,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // M-10: Write cron heartbeat row
    await supabase.from("cron_job_heartbeats").insert({
      job_name: "donor-wellness-check",
      status: summary.totalFailed > 0 ? "partial_failure" : "ok",
      details: summary,
    });

    return new Response(JSON.stringify({ success: true, summary }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Wellness check error:", error);
    return new Response(
      JSON.stringify({ success: false, error: String(error) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
