import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  constantTimeEqual,
  getMaldivesDateOffset,
  isSmsOptedOut,
  normalizeLocation,
  normalizeMaldivesE164,
  parseDistrict,
  normalizeSmsToGsm,
  sendTextbeeSmsChunked,
} from "./sms.ts";
import { logActivityBackground } from "./activityLog.ts";
import { wakeGatewayDevices } from "./fcmWake.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface CallerInfo {
  ok: true;
  userId?: string;
  isServiceRole?: boolean;
  isAdmin?: boolean;
  isHospital?: boolean;
}

async function verifyCaller(
  req: Request,
  supabase: any
): Promise<CallerInfo | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Authorization header required" };
  }
  const token = authHeader.slice(7).trim();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (serviceKey && token.length > 0 && constantTimeEqual(token, serviceKey)) {
    return { ok: true, isServiceRole: true, isAdmin: true };
  }

  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) {
    return { ok: false, status: 401, error: "Invalid or expired session token" };
  }

  const [{ data: adminRole }, { data: hosp }] = await Promise.all([
    supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .maybeSingle(),
    supabase
      .from("hospitals")
      .select("id")
      .eq("auth_user_id", user.id)
      .eq("is_active", true)
      .maybeSingle(),
  ]);

  return {
    ok: true,
    userId: user.id,
    isAdmin: !!adminRole,
    isHospital: !!hosp,
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const caller = await verifyCaller(req, supabase);
    if (!caller.ok) {
      return new Response(JSON.stringify({ error: caller.error }), {
        status: caller.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const requestId = typeof body?.request_id === "string" ? body.request_id.trim() : "";

    if (!requestId) {
      return new Response(
        JSON.stringify({ error: "request_id is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // H-03: Load the saved blood_requests row server-side
    const { data: requestRow, error: reqError } = await supabase
      .from("blood_requests")
      .select("*")
      .eq("id", requestId)
      .maybeSingle();

    if (reqError || !requestRow) {
      return new Response(
        JSON.stringify({ error: "Blood request not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // H-03: Only the requester, an admin, hospital, or service_role may dispatch SMS
    const isOwner = caller.userId && requestRow.requested_by === caller.userId;
    if (!caller.isServiceRole && !caller.isAdmin && !caller.isHospital && !isOwner) {
      return new Response(
        JSON.stringify({ error: "Forbidden: you do not own this blood request" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // H-03: Idempotency — send at most once per request
    if (requestRow.sms_dispatched_at) {
      return new Response(
        JSON.stringify({
          success: true,
          alreadyDispatched: true,
          message: "SMS already dispatched for this request",
          notifiedCount: 0,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // H-03: Per-user rate limit (max 3 SMS dispatches per hour for non-admin/non-hospital callers)
    if (!caller.isServiceRole && !caller.isAdmin && !caller.isHospital && caller.userId) {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { count } = await supabase
        .from("blood_requests")
        .select("id", { count: "exact", head: true })
        .eq("requested_by", caller.userId)
        .gte("sms_dispatched_at", oneHourAgo);

      if ((count ?? 0) >= 3) {
        return new Response(
          JSON.stringify({ error: "Rate limit exceeded. Please wait before sending more SMS alerts." }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // H-05: Resolve target atoll & island from blood_requests -> hospital_names -> hospitals
    let targetAtoll = requestRow.atoll || "";
    let targetIsland = requestRow.island || "";
    if (!targetAtoll || !targetIsland) {
      const { data: hospNames } = await supabase
        .from("hospital_names")
        .select("id, name, atoll, island");
      const reqHospNorm = normalizeLocation(requestRow.hospital_name);
      const matched = (hospNames || []).find(
        (h: any) => h.id === requestRow.hospital_id || normalizeLocation(h.name) === reqHospNorm
      );
      if (matched) {
        targetAtoll = targetAtoll || matched.atoll || "";
        targetIsland = targetIsland || matched.island || "";
      }
    }

    const normTargetAtoll = normalizeLocation(targetAtoll);
    const normTargetIsland = normalizeLocation(targetIsland);

    // H-01: Fetch compatible blood groups from blood_compatibility
    const { data: compatRows } = await supabase
      .from("blood_compatibility")
      .select("donor_blood_group")
      .eq("recipient_blood_group", requestRow.blood_group);

    const compatibleGroups: string[] =
      compatRows && compatRows.length > 0
        ? compatRows.map((r: any) => r.donor_blood_group)
        : [requestRow.blood_group];

    // M-11: Maldives-time inclusive 90-day cooldown cutoff
    const cutoffDateMvt = getMaldivesDateOffset(-90);
    const requesterPhoneNorm = normalizeMaldivesE164(requestRow.contact_phone);

    // H-02: Fetch available donors (donor/both only), compatible blood groups
    const { data: profileDonors, error: fetchError } = await supabase
      .from("profiles")
      .select(
        "id, phone, full_name, blood_group, atoll, island, district, last_donation_date, notification_preferences"
      )
      .in("blood_group", compatibleGroups)
      .in("user_type", ["donor", "both"])
      .eq("availability_status", "available")
      .not("phone", "is", null);

    if (fetchError) {
      console.error("Database error fetching profiles:", fetchError);
      throw new Error("Failed to fetch donors");
    }

    interface MatchedRecipient {
      phone: string;
      fullName: string;
      bloodGroup: string;
      priority: number; // lower = higher priority
      source: "profile" | "directory";
    }

    const seenPhones = new Set<string>();
    if (requesterPhoneNorm) seenPhones.add(requesterPhoneNorm);

    const matchedRecipients: MatchedRecipient[] = [];

    const checkLocationMatch = (
      atollVal: string | null | undefined,
      islandVal: string | null | undefined,
      districtVal: string | null | undefined
    ): "same_island" | "same_atoll" | "none" => {
      if (!normTargetAtoll && !normTargetIsland) return "same_atoll"; // fallback only if request has no location at all
      const parsed = parseDistrict(districtVal);
      const dAtoll = normalizeLocation(atollVal || parsed.atoll);
      const dIsland = normalizeLocation(islandVal || parsed.island);

      if (normTargetIsland && dIsland && dIsland === normTargetIsland) {
        return "same_island";
      }
      if (normTargetAtoll && dAtoll && dAtoll === normTargetAtoll) {
        return "same_atoll";
      }
      return "none";
    };

    for (const d of profileDonors || []) {
      // H-02: Exclude requester
      if (requestRow.requested_by && d.id === requestRow.requested_by) continue;
      // H-02 & M-11: Enforce 90-day cooldown
      if (d.last_donation_date && d.last_donation_date > cutoffDateMvt) continue;
      // H-02 & L-03: Respect notification preferences & SMS opt-out
      if (isSmsOptedOut(d.notification_preferences, "blood_requests")) continue;
      // M-01: Normalize phone & dedupe
      const phone = normalizeMaldivesE164(d.phone);
      if (!phone || seenPhones.has(phone)) continue;
      // C-02 & L-05: Exact normalized island/atoll match (never substring ilike!)
      const locMatch = checkLocationMatch(d.atoll, d.island, d.district);
      if (locMatch === "none") continue;

      seenPhones.add(phone);
      const isExactBlood = d.blood_group === requestRow.blood_group;
      const priority = (isExactBlood ? 0 : 2) + (locMatch === "same_island" ? 0 : 1);
      matchedRecipients.push({
        phone,
        fullName: d.full_name || "Donor",
        bloodGroup: d.blood_group,
        priority,
        source: "profile",
      });
    }

    // M-06: Also include eligible unregistered donors from donor_directory with identical rules
    const { data: dirDonors } = await supabase
      .from("donor_directory")
      .select("phone, full_name, blood_group, district, last_donation_date")
      .eq("is_registered", false)
      .eq("availability_status", "available")
      .in("blood_group", compatibleGroups)
      .not("phone", "is", null);

    for (const d of dirDonors || []) {
      if (d.last_donation_date && d.last_donation_date > cutoffDateMvt) continue;
      const phone = normalizeMaldivesE164(d.phone);
      if (!phone || seenPhones.has(phone)) continue;
      const locMatch = checkLocationMatch(null, null, d.district);
      if (locMatch === "none") continue;

      seenPhones.add(phone);
      const isExactBlood = d.blood_group === requestRow.blood_group;
      const priority = (isExactBlood ? 0 : 2) + (locMatch === "same_island" ? 0 : 1);
      matchedRecipients.push({
        phone,
        fullName: d.full_name || "Donor",
        bloodGroup: d.blood_group,
        priority,
        source: "directory",
      });
    }

    matchedRecipients.sort((a, b) => a.priority - b.priority || a.fullName.localeCompare(b.fullName));

    if (matchedRecipients.length === 0) {
      await supabase
        .from("blood_requests")
        .update({ sms_dispatched_at: new Date().toISOString(), sms_dispatch_error: null })
        .eq("id", requestRow.id);

      logActivityBackground({
        event_type: "blood_request_sms_sent",
        title: "Blood request posted - no matching donors for SMS",
        actor_profile_id: requestRow.requested_by || caller.userId || null,
        target_id: requestRow.id,
        metadata: {
          blood_group: requestRow.blood_group,
          hospital: requestRow.hospital_name,
          location: [targetAtoll, targetIsland].filter(Boolean).join(" - "),
          urgency: requestRow.urgency,
          matched: 0,
          sent: 0,
        },
      });

      return new Response(
        JSON.stringify({ success: true, message: "No matching available donors found", notifiedCount: 0 }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Fetch SMS template (GSM-7 clean)
    const { data: templateData } = await supabase
      .from("sms_templates")
      .select("template_body")
      .eq("template_name", "blood_request_notification")
      .maybeSingle();

    const rawTemplate =
      templateData?.template_body ||
      "URGENT {blood_group} blood needed at {hospital_name}. Patient: {patient_name}. Contact: {contact_name} ({contact_phone}). Thank you for saving a life. - LeyHadhiya";

    // M-05: Use replaceAll for all placeholders from DB row
    const message = rawTemplate
      .replaceAll("{blood_group}", requestRow.blood_group || "")
      .replaceAll("{hospital_name}", requestRow.hospital_name || "")
      .replaceAll("{patient_name}", requestRow.patient_name || "")
      .replaceAll("{contact_name}", requestRow.contact_name || "")
      .replaceAll("{contact_phone}", requestRow.contact_phone || "");
    // GSM-7 normalization (smart quotes/dashes -> ASCII) before logging and sending.
    // Sender ID is "Nailed it" on MsgOwl, so keep the LeyHadhiya signature in the text.
    const signedMessage = /leyhadhiya/i.test(message) ? message : `${message.trimEnd()} - LeyHadhiya`;
    const smsMessage = normalizeSmsToGsm(signedMessage);

    const batchId = crypto.randomUUID();
    const phoneNumbers = matchedRecipients.map((r) => r.phone);

    // Primary: LeyHadhiya Gateway (Android phone) when any gateway device is online
    // (is_online and heartbeat within the last 10 minutes); otherwise fall back to MsgOwl.
    // Queue priority (claim_next_gateway_sms orders by priority ASC, lower = sooner):
    //   1 = OTP, 2 = urgent blood request, 3 = normal blood request, 4 = broadcast / check-up.
    let useGateway = false;
    try {
      const tenMinAgoIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { data: onlineDevices, error: devErr } = await supabase
        .from("sms_gateway_devices")
        .select("id")
        .eq("is_online", true)
        .gte("last_seen_at", tenMinAgoIso)
        .limit(1);
      if (devErr) console.error("Gateway device lookup failed:", devErr.message);
      useGateway = !devErr && Array.isArray(onlineDevices) && onlineDevices.length > 0;
    } catch (gwErr) {
      console.error("Gateway routing error, falling back to MsgOwl:", gwErr instanceof Error ? gwErr.message : String(gwErr));
      useGateway = false;
    }
    const isUrgentRequest = String(requestRow.urgency || "").toLowerCase() === "urgent";
    const gatewayPriority = isUrgentRequest ? 2 : 3;

    // M-03: Insert sms_logs with blood_request_id + batch_id and track inserted IDs
    const logRows = matchedRecipients.map((r) => ({
      blood_request_id: requestRow.id,
      batch_id: batchId,
      recipient_phone: r.phone,
      recipient_name: r.fullName,
      message_body: smsMessage,
      status: useGateway ? "queued" : "pending",
      blood_group: r.bloodGroup,
      hospital_name: requestRow.hospital_name,
    }));

    const { data: insertedLogs } = await supabase
      .from("sms_logs")
      .insert(logRows)
      .select("id, recipient_phone");

    const insertedLogIds: string[] = (insertedLogs || []).map((row: any) => row.id);

    // Map log rows to recipients so each sms_logs row gets its own outcome.
    const logRowsInserted: any[] = insertedLogs || [];
    const logIdByPhone = new Map<string, string>();
    for (const row of logRowsInserted) {
      const ph = String(row.recipient_phone);
      if (!logIdByPhone.has(ph)) logIdByPhone.set(ph, row.id);
    }

    let queuedOnGateway = false;
    if (useGateway) {
      const queueRows = matchedRecipients.map((r) => ({
        sms_log_id: logIdByPhone.get(r.phone) || null,
        batch_id: batchId,
        recipient_phone: r.phone,
        recipient_name: r.fullName,
        message_body: smsMessage,
        category: "blood_request",
        priority: gatewayPriority,
        status: "queued",
      }));
      const { data: queuedRows, error: queueErr } = await supabase
        .from("sms_gateway_queue")
        .insert(queueRows)
        .select("id");

      if (!queueErr) {
        wakeGatewayDevices(supabase, queueRows.length);

        // Mark dispatched so the idempotency guard prevents a duplicate alert.
        await supabase
          .from("blood_requests")
          .update({ sms_dispatched_at: new Date().toISOString(), sms_dispatch_error: null })
          .eq("id", requestRow.id);

        queuedOnGateway = true;
      } else {
        // Enqueue failed: fall back to MsgOwl so urgent alerts still go out.
        console.error("Failed to enqueue blood request SMS on LeyHadhiya Gateway, falling back to MsgOwl:", queueErr.message);
        useGateway = false;
        if (insertedLogIds.length > 0) {
          await supabase.from("sms_logs").update({ status: "pending" }).in("id", insertedLogIds);
        }
      }
    }

    const sentPhones: string[] = [];
    const failedPhones: string[] = [];
    let smsRes: Awaited<ReturnType<typeof sendTextbeeSmsChunked>> | undefined;

    if (queuedOnGateway) {
      // Queued on the phone; sms-gateway-api "report" updates each sms_logs row to sent/delivered/failed.
      for (const r of matchedRecipients) sentPhones.push(r.phone);
    } else {
    // M-02: Fallback - send via MsgOwl (sender ID "Nailed it"), one recipient per request (see sms.ts).
    smsRes = await sendTextbeeSmsChunked(supabase, phoneNumbers, smsMessage);

    for (const r of smsRes.results) {
      const logId = logIdByPhone.get(r.phone);
      if (r.success) {
        sentPhones.push(r.phone);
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
        failedPhones.push(r.phone);
        if (logId) {
          await supabase
            .from("sms_logs")
            .update({
              status: "failed",
              failed_at: new Date().toISOString(),
              error_message: (r.error || "MsgOwl send failed").slice(0, 500),
            })
            .eq("id", logId);
        }
      }
    }

    }

    if (sentPhones.length === 0) {
      await supabase
        .from("blood_requests")
        .update({ sms_dispatch_error: smsRes?.error || "MsgOwl send failed" })
        .eq("id", requestRow.id);

      logActivityBackground({
        event_type: "blood_request_sms_sent",
        title: "Blood request SMS failed",
        actor_profile_id: requestRow.requested_by || caller.userId || null,
        target_id: requestRow.id,
        metadata: {
          blood_group: requestRow.blood_group,
          hospital: requestRow.hospital_name,
          matched: matchedRecipients.length,
          sent: 0,
          failed: failedPhones.length,
        },
      });

      return new Response(
        JSON.stringify({
          success: false,
          error: smsRes?.error || "Failed to send SMS notifications",
          notifiedCount: 0,
          failedCount: failedPhones.length,
        }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (failedPhones.length > 0) {
      await supabase
        .from("blood_requests")
        .update({ sms_dispatch_error: `${failedPhones.length} of ${phoneNumbers.length} SMS failed: ${smsRes?.error || "MsgOwl send failed"}`.slice(0, 500) })
        .eq("id", requestRow.id);
    }

    // Mark blood request as SMS dispatched (keep the partial-failure note, if any)
    await supabase
      .from("blood_requests")
      .update({
        sms_dispatched_at: new Date().toISOString(),
        ...(failedPhones.length === 0 ? { sms_dispatch_error: null } : {}),
      })
      .eq("id", requestRow.id);

    // Background Telegram admin notification (non-blocking)
    const sendTelegramNotification = async () => {
      try {
        const { data: config } = await supabase
          .from("telegram_config")
          .select("*")
          .eq("is_enabled", true)
          .maybeSingle();

        if (!config || !config.bot_token || !config.admin_chat_ids?.length) return;

        const locationLabel = [targetAtoll, targetIsland].filter(Boolean).join(" - ") || requestRow.hospital_name;
        const donorList = matchedRecipients
          .slice(0, 30)
          .map((d, i) => `${i + 1}. ${d.fullName} (${d.bloodGroup}) - ${d.phone}`)
          .join("\n");

        const telegramMessage = `🩸 *New Blood Request & SMS Sent*

*Blood Group:* ${requestRow.blood_group}
*Patient:* ${requestRow.patient_name}
*Hospital:* ${requestRow.hospital_name}
*Location:* ${locationLabel}
*Contact:* ${requestRow.contact_name} (${requestRow.contact_phone})

📱 *SMS Sent to ${sentPhones.length} Compatible Donors:*${failedPhones.length > 0 ? ` (${failedPhones.length} failed)` : ""}
${donorList}

⏰ ${new Date().toLocaleString("en-US", { timeZone: "Indian/Maldives", dateStyle: "medium", timeStyle: "medium" })} (MVT)`;

        for (const chatId of config.admin_chat_ids) {
          await fetch(`https://api.telegram.org/bot${config.bot_token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, text: telegramMessage, parse_mode: "Markdown" }),
          });
        }

        await supabase.from("telegram_notification_logs").insert({
          event_type: "Blood Request SMS Sent",
          message: telegramMessage,
          status: "sent",
        });
      } catch (err) {
        console.error("Telegram notification error:", err);
      }
    };

    sendTelegramNotification().catch(() => {});

    logActivityBackground({
      event_type: "blood_request_sms_sent",
      actor_profile_id: requestRow.requested_by || caller.userId || null,
      target_id: requestRow.id,
      metadata: {
        blood_group: requestRow.blood_group,
        hospital: requestRow.hospital_name,
        location: [targetAtoll, targetIsland].filter(Boolean).join(" - "),
        urgency: requestRow.urgency,
        patient: requestRow.patient_name,
        provider: queuedOnGateway ? "gateway" : "msgowl",
        matched: matchedRecipients.length,
        sent: sentPhones.length,
        failed: failedPhones.length,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: queuedOnGateway
          ? `Queued blood request SMS for ${sentPhones.length} compatible donor${sentPhones.length === 1 ? "" : "s"} on LeyHadhiya Gateway`
          : failedPhones.length > 0
          ? `Notified ${sentPhones.length} of ${phoneNumbers.length} compatible donors (${failedPhones.length} failed)`
          : `Notified ${sentPhones.length} compatible donors`,
        notifiedCount: sentPhones.length,
        failedCount: failedPhones.length,
        provider: queuedOnGateway ? "gateway" : "msgowl",
        ...(queuedOnGateway ? { queued: true, queuedCount: sentPhones.length } : {}),
        batchId,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in send-blood-request-sms:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "An unknown error occurred" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
