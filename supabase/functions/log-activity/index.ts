import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-activity-internal",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Events the browser may report (guests included).
const CLIENT_EVENTS = new Set([
  "app_open",
  "page_open",
  "requests_feed_open",
  "request_open",
  "request_call",
  "request_share",
  "request_created",
  "request_status_changed",
  "request_response",
  "donor_profile_open",
  "donor_call",
  "donor_sms",
  "donor_whatsapp",
  "donor_request_blood",
  "donation_logged",
  "reward_redeemed",
  "health_record_added",
  "availability_changed",
  "profile_updated",
  "notifications_open",
  "system_check",
]);

// Events only trusted server-side callers (service role) may report.
const SERVER_EVENTS = new Set([
  "login",
  "signup",
  "otp_requested",
  "otp_rate_limited",
  "otp_verified",
  "blood_request_sms_sent",
  "admin_sms_broadcast",
]);

const DEDUP_WINDOW_SECONDS = 30;

type Category = { emoji: string; label: string };
const CATEGORY: Record<string, Category> = {
  app_open: { emoji: "📲", label: "App" },
  page_open: { emoji: "📄", label: "Page" },
  requests_feed_open: { emoji: "📋", label: "Requests" },
  request_open: { emoji: "🔎", label: "Requests" },
  request_call: { emoji: "📞", label: "Requests" },
  request_share: { emoji: "🔗", label: "Requests" },
  request_created: { emoji: "🩸", label: "Requests" },
  request_status_changed: { emoji: "🔄", label: "Requests" },
  request_response: { emoji: "🙋", label: "Requests" },
  donor_profile_open: { emoji: "👤", label: "Donor" },
  donor_call: { emoji: "📞", label: "Donor" },
  donor_sms: { emoji: "💬", label: "Donor" },
  donor_whatsapp: { emoji: "💬", label: "Donor" },
  donor_request_blood: { emoji: "🩸", label: "Donor" },
  donation_logged: { emoji: "❤️", label: "Donation" },
  reward_redeemed: { emoji: "🎁", label: "Rewards" },
  health_record_added: { emoji: "🩺", label: "Health" },
  availability_changed: { emoji: "🟢", label: "Profile" },
  profile_updated: { emoji: "✏️", label: "Profile" },
  notifications_open: { emoji: "🔔", label: "Notifications" },
  login: { emoji: "🔐", label: "Auth" },
  signup: { emoji: "🆕", label: "Auth" },
  otp_requested: { emoji: "📨", label: "Auth" },
  otp_rate_limited: { emoji: "⛔", label: "Auth" },
  otp_verified: { emoji: "✅", label: "Auth" },
  blood_request_sms_sent: { emoji: "📱", label: "SMS" },
  admin_sms_broadcast: { emoji: "📢", label: "Admin" },
  system_check: { emoji: "✅", label: "System" },
};

const DEFAULT_TITLES: Record<string, string> = {
  app_open: "App opened",
  page_open: "Page opened",
  requests_feed_open: "Blood requests feed opened",
  request_open: "Blood request opened",
  request_call: "Called a blood request contact",
  request_share: "Shared a blood request",
  request_created: "New blood request created",
  request_status_changed: "Blood request status changed",
  request_response: "Donor responded to a blood request",
  donor_profile_open: "Donor profile opened",
  donor_call: "Called a donor",
  donor_sms: "SMS to a donor",
  donor_whatsapp: "WhatsApp to a donor",
  donor_request_blood: "Request Blood tapped on donor profile",
  donation_logged: "Donation logged",
  reward_redeemed: "Reward redeemed",
  health_record_added: "Health record added",
  availability_changed: "Availability status updated",
  profile_updated: "Profile updated",
  notifications_open: "Notifications opened",
  login: "User logged in",
  signup: "New account created",
  otp_requested: "OTP requested",
  otp_rate_limited: "OTP request rate-limited",
  otp_verified: "OTP verified",
  blood_request_sms_sent: "Blood request SMS sent",
  admin_sms_broadcast: "Admin SMS broadcast",
  system_check: "Activity logging check",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function str(v: unknown, max: number): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") return null;
  const s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleanMetadata(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (count >= 25) break;
    const key = str(k, 40);
    if (!key) continue;
    if (v === null || v === undefined) continue;
    if (typeof v === "string") out[key] = v.slice(0, 300);
    else if (typeof v === "number" || typeof v === "boolean") out[key] = v;
    else if (Array.isArray(v)) out[key] = v.slice(0, 10).map((x) => String(x).slice(0, 80));
    else continue;
    count++;
  }
  // Never persist secrets/codes even if a caller sends them.
  for (const bad of ["otp", "code", "password", "token", "access_token", "refresh_token"]) delete out[bad];
  return out;
}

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

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function deviceFromUA(ua: string | null): string {
  if (!ua) return "Unknown device";
  const u = ua.toLowerCase();
  let os = "Desktop";
  if (/iphone|ipod/.test(u)) os = "iPhone";
  else if (/ipad/.test(u) || (/macintosh/.test(u) && /mobile/.test(u))) os = "iPad";
  else if (/android/.test(u)) os = "Android";
  let browser = "";
  if (/crios|chrome|chromium/.test(u) && !/edg|opr/.test(u)) browser = "Chrome";
  else if (/fxios|firefox/.test(u)) browser = "Firefox";
  else if (/edg/.test(u)) browser = "Edge";
  else if (/safari/.test(u)) browser = "Safari";
  else if (/samsungbrowser/.test(u)) browser = "Samsung";
  return browser ? os + " · " + browser : os;
}

function mvtTime(d = new Date()): string {
  return d.toLocaleString("en-GB", {
    timeZone: "Indian/Maldives",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }) + " MVT";
}

const DETAIL_LABELS: Record<string, string> = {
  blood_group: "Blood group",
  hospital: "Hospital",
  hospital_name: "Hospital",
  location: "Location",
  atoll: "Atoll",
  island: "Island",
  urgency: "Urgency",
  patient: "Patient",
  patient_name: "Patient",
  donor: "Donor",
  donor_name: "Donor",
  donor_blood_group: "Donor blood group",
  previous_status: "From",
  new_status: "To",
  status: "Status",
  units: "Units",
  reward: "Reward",
  points: "Points",
  user_type: "Account type",
  purpose: "Purpose",
  reason: "Reason",
  matched: "Matched donors",
  sent: "SMS sent",
  failed: "Failed",
  recipients: "Recipients",
  method: "Method",
};

const TITLE_CASE: Record<string, string> = {
  app_open: "App Opened",
  requests_feed_open: "Blood Requests Opened",
  request_open: "Blood Request Opened",
  request_call: "Blood Request Contact Called",
  request_share: "Blood Request Shared",
  request_created: "New Blood Request",
  request_status_changed: "Blood Request Status Changed",
  request_response: "Donor Responded to Request",
  donor_profile_open: "Donor Profile Opened",
  donor_call: "Donor Called",
  donor_sms: "Donor SMS",
  donor_whatsapp: "Donor WhatsApp",
  donor_request_blood: "Request Blood from Donor Profile",
  donation_logged: "Donation Logged",
  reward_redeemed: "Reward Redeemed",
  health_record_added: "Health Record Added",
  availability_changed: "Availability Changed",
  profile_updated: "Profile Updated",
  login: "User Logged In",
  signup: "New Account Created",
  otp_requested: "OTP Requested",
  otp_rate_limited: "OTP Request Blocked (Rate Limit)",
  otp_verified: "Phone Verified",
  blood_request_sms_sent: "Blood Request SMS Sent",
  admin_sms_broadcast: "Admin SMS Broadcast",
  system_check: "Activity Logging Check",
};

function shortPhone(phone: string | null): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  return digits.startsWith("960") && digits.length === 10 ? digits.slice(3) : digits || phone;
}

function externalReferrer(meta: Record<string, unknown>): string | null {
  const r = typeof meta.referrer === "string" ? meta.referrer.trim() : "";
  if (!r || r.toLowerCase() === "direct") return null;
  if (/(^|\.)leyhadhiya\.com$/i.test(r.replace(/^https?:\/\//, "").split("/")[0])) return null;
  return r.slice(0, 120);
}

function formatMessage(row: {
  event_type: string;
  title: string | null;
  actor_name: string | null;
  actor_phone: string | null;
  actor_profile_id: string | null;
  path: string | null;
  metadata: Record<string, unknown>;
  user_agent: string | null;
}): string {
  const cat = CATEGORY[row.event_type] ?? { emoji: "📝", label: "Activity" };
  const defaultTitle = DEFAULT_TITLES[row.event_type];
  // Use a custom title only when the caller supplied something more specific than the default.
  const title = row.title && row.title !== defaultTitle ? row.title : (TITLE_CASE[row.event_type] || row.title || row.event_type);
  const meta = row.metadata || {};
  const lines: string[] = [];
  lines.push(cat.emoji + " <b>" + escapeHtml(title) + "</b>");

  const isGuest = !row.actor_profile_id && !row.actor_name && !row.actor_phone;
  let who = isGuest ? "Guest" : (row.actor_name || "Member");
  const ph = shortPhone(row.actor_phone);
  if (ph) who += " · " + ph;
  lines.push("👤 " + escapeHtml(who));

  if (typeof meta.details === "string" && meta.details.trim() && !/^Opened via/i.test(meta.details)) {
    lines.push("📝 " + escapeHtml(meta.details.trim().slice(0, 300)));
  }
  const shown = new Set<string>();
  for (const [key, label] of Object.entries(DETAIL_LABELS)) {
    if (shown.has(key)) continue;
    const v = meta[key];
    if (v === undefined || v === null || v === "") continue;
    shown.add(key);
    if (key === "hospital") shown.add("hospital_name");
    if (key === "hospital_name") shown.add("hospital");
    if (key === "patient") shown.add("patient_name");
    if (key === "patient_name") shown.add("patient");
    if (key === "donor") shown.add("donor_name");
    if (key === "donor_name") shown.add("donor");
    const text = Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v);
    lines.push("• " + escapeHtml(label) + ": " + escapeHtml(text.slice(0, 160)));
  }

  const device = typeof meta.device === "string" && meta.device ? meta.device : deviceFromUA(row.user_agent);
  const showDevice = device && !/^Deno|^Unknown device$/i.test(device) && !isServiceUA(row.user_agent);
  const path = row.path ? row.path.split("?")[0] : "";
  const tail = [showDevice ? device : "", path].filter(Boolean).join(" · ");
  if (tail) lines.push("📲 " + escapeHtml(tail));

  const ref = externalReferrer(meta);
  if (ref) lines.push("↩️ From: " + escapeHtml(ref));
  lines.push("🕒 " + escapeHtml(mvtTime()));
  return lines.join("\n").slice(0, 4000);
}

function isServiceUA(ua: string | null): boolean {
  return !!ua && /Deno\/|SupabaseEdgeRuntime|pg_net/i.test(ua);
}

const BOT_UA_RE = /HeadlessChrome|Playwright|Puppeteer|bot\b|bot\/|crawler|spider|curl|wget|python|node|lighthouse|facebookexternalhit|TelegramBot|Slackbot|Twitterbot|Googlebot|bingbot/i;

function isPreviewOrigin(value: string | null): boolean {
  if (!value) return false;
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".vercel.app") || host.endsWith(".lovable.app") || host.endsWith(".lovableproject.com");
  } catch {
    return false;
  }
}

function metaStr(meta: Record<string, unknown>, key: string): string {
  const v = meta[key];
  return typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
}

/** Decide whether a saved event is high-signal enough to push to Telegram. */
function telegramSkipReason(
  eventType: string,
  actorId: string | null,
  actorName: string | null,
  actorPhone: string | null,
  targetId: string | null,
  meta: Record<string, unknown>,
): string | null {
  const guest = !actorId && !actorName && !actorPhone;
  if (eventType === "page_open" || eventType === "notifications_open") return "low_signal";
  if (eventType === "requests_feed_open") return "low_signal";
  if (eventType === "app_open" && guest) return "guest_low_signal";
  if (eventType === "request_open") {
    const hasInfo = !!(metaStr(meta, "blood_group") || metaStr(meta, "hospital") || metaStr(meta, "hospital_name") || metaStr(meta, "patient") || metaStr(meta, "patient_name") || (targetId && !targetId.startsWith("/")));
    if (!hasInfo) return "missing_details";
  }
  if (eventType === "donor_profile_open") {
    const donor = metaStr(meta, "donor") || metaStr(meta, "donor_name") || (targetId && !targetId.startsWith("/") ? targetId : "");
    if (!donor || /^Donor public profile$/i.test(donor)) return "missing_details";
  }
  return null;
}

async function sendTelegram(
  token: string,
  chatId: string,
  html: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: html,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 429) {
      return { ok: false, error: "telegram_429_retry_after_" + String(body?.parameters?.retry_after ?? "?") };
    }
    if (!res.ok || body?.ok !== true) {
      return { ok: false, error: ("telegram_" + res.status + ": " + String(body?.description ?? "")).slice(0, 300) };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: ("telegram_error: " + (err instanceof Error ? err.message : String(err))).slice(0, 300) };
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const raw = await req.text();
    if (raw.length > 8000) return json({ error: "Payload too large" }, 413);
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw || "{}");
    } catch {
      return json({ error: "Invalid JSON" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid payload" }, 400);

    const eventType = str(body.event_type, 64) ?? "";
    const isClientEvent = CLIENT_EVENTS.has(eventType);
    const isServerEvent = SERVER_EVENTS.has(eventType);
    if (!isClientEvent && !isServerEvent) return json({ error: "Unknown event_type" }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const authHeader = req.headers.get("authorization") || "";
    const bearer = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
    const isServiceRole = constantTimeEqual(bearer, serviceKey);

    if (isServerEvent && !isServiceRole) {
      return json({ error: "This event type can only be logged by the server" }, 403);
    }

    // Drop bots, headless browsers, scripts and non-production previews entirely.
    // Trusted server-side callers (service role) are always allowed.
    if (!isServiceRole) {
      const ua = req.headers.get("user-agent") || "";
      const isWhatsAppPreview = /WhatsApp/i.test(ua) && !/Mozilla/i.test(ua);
      if (!ua || BOT_UA_RE.test(ua) || isWhatsAppPreview) {
        return json({ ok: true, skipped: "bot_or_preview", telegram_sent: false }, 200);
      }
      if (isPreviewOrigin(req.headers.get("origin")) || isPreviewOrigin(req.headers.get("referer"))) {
        return json({ ok: true, skipped: "bot_or_preview", telegram_sent: false }, 200);
      }
      const bodyHost = str(body.host, 120);
      if (bodyHost && bodyHost !== "leyhadhiya.com" && bodyHost !== "www.leyhadhiya.com") {
        return json({ ok: true, skipped: "bot_or_preview", telegram_sent: false }, 200);
      }
    }

    const ip = getClientIp(req);
    const ipHash = (await sha256Hex("leyhadhiya-activity:" + ip)).slice(0, 32);
    const sessionId = str(body.session_id, 80);
    const targetId = str(body.target_id, 80);

    // Abuse guard for public callers: cap events per IP and per session.
    if (!isServiceRole) {
      const { data: ipRl } = await supabase.rpc("check_rate_limit", {
        p_bucket: "activity_ip:" + ipHash,
        p_max_attempts: 120,
        p_window_seconds: 600,
      });
      if (ipRl && ipRl.allowed === false) return json({ ok: true, skipped: "rate_limited" }, 202);

      if (sessionId) {
        const { data: sRl } = await supabase.rpc("check_rate_limit", {
          p_bucket: "activity_session:" + sessionId,
          p_max_attempts: 60,
          p_window_seconds: 600,
        });
        if (sRl && sRl.allowed === false) return json({ ok: true, skipped: "rate_limited" }, 202);
      }
    }

    // Deduplicate identical (session_id, event_type, target_id) within 30 seconds.
    if (sessionId) {
      const since = new Date(Date.now() - DEDUP_WINDOW_SECONDS * 1000).toISOString();
      let q = supabase
        .from("activity_logs")
        .select("id")
        .eq("session_id", sessionId)
        .eq("event_type", eventType)
        .gte("created_at", since)
        .limit(1);
      q = targetId ? q.eq("target_id", targetId) : q.is("target_id", null);
      const { data: dup } = await q;
      if (dup && dup.length > 0) return json({ ok: true, skipped: "duplicate" }, 200);
    }

    // Resolve actor: verified JWT wins; otherwise a claimed profile id (client) is resolved server-side.
    let actorId: string | null = null;
    let verified = false;
    if (bearer && !isServiceRole) {
      try {
        const { data } = await supabase.auth.getUser(bearer);
        if (data?.user?.id) {
          actorId = data.user.id;
          verified = true;
        }
      } catch {
        // ignore invalid tokens; treat as guest
      }
    }
    if (!actorId && isServiceRole) {
      const claimed = str(body.actor_profile_id, 40);
      if (claimed && UUID_RE.test(claimed)) {
        actorId = claimed;
        verified = true;
      }
    } else if (!actorId) {
      const claimed = str(body.actor_profile_id, 40);
      if (claimed && UUID_RE.test(claimed)) actorId = claimed;
    }

    let actorName = str(body.actor_name, 120);
    let actorPhone = str(body.actor_phone, 32);
    if (actorId) {
      const { data: prof } = await supabase
        .from("profiles")
        .select("id, full_name, phone")
        .eq("id", actorId)
        .maybeSingle();
      if (prof) {
        actorName = prof.full_name || actorName;
        actorPhone = prof.phone ? (String(prof.phone).startsWith("+") ? String(prof.phone) : "+960 " + String(prof.phone)) : actorPhone;
      } else if (!verified && !isServiceRole) {
        actorId = null; // unknown claimed id
      }
    }
    if (actorPhone && !actorPhone.startsWith("+") && /^\d{7}$/.test(actorPhone)) actorPhone = "+960 " + actorPhone;

    const metadata = cleanMetadata(body.metadata);
    const details = str(body.details, 500);
    if (details) metadata.details = details;
    if (!isServiceRole && actorId && !verified) metadata.actor_verified = false;

    const userAgent = str(req.headers.get("user-agent"), 400);
    const title = str(body.title, 160) ?? DEFAULT_TITLES[eventType] ?? eventType;
    const path = str(body.path, 200);

    const { data: inserted, error: insertError } = await supabase
      .from("activity_logs")
      .insert({
        event_type: eventType,
        title,
        actor_profile_id: actorId,
        actor_name: actorName,
        actor_phone: actorPhone,
        path,
        target_id: targetId,
        session_id: sessionId,
        metadata,
        user_agent: userAgent,
        ip_hash: ipHash,
        telegram_sent: false,
      })
      .select("id")
      .single();

    if (insertError || !inserted) {
      console.error("activity_logs insert failed:", insertError?.message);
      return json({ error: "Could not record activity" }, 500);
    }

    // Low-signal filter: keep the row for /logs stats, but do not push to Telegram.
    let skipReason = telegramSkipReason(eventType, actorId, actorName, actorPhone, targetId, metadata);

    // Signed-in app_open: at most one Telegram alert per user per 15 minutes.
    if (!skipReason && eventType === "app_open" && actorId) {
      const since15 = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { data: recentOpen } = await supabase
        .from("activity_logs")
        .select("id")
        .eq("event_type", "app_open")
        .eq("actor_profile_id", actorId)
        .eq("telegram_sent", true)
        .gte("created_at", since15)
        .neq("id", inserted.id)
        .limit(1);
      if (recentOpen && recentOpen.length > 0) skipReason = "app_open_dedup_15m";
    }

    if (skipReason) {
      await supabase.from("activity_logs").update({ telegram_sent: false, telegram_error: "filtered:" + skipReason }).eq("id", inserted.id);
      return json({ ok: true, id: inserted.id, telegram_sent: false, skipped_telegram: skipReason });
    }

    // Silent mode toggle (set via /logs off in the Telegram bot).
    const { data: settings } = await supabase
      .from("activity_log_settings")
      .select("telegram_enabled")
      .eq("id", 1)
      .maybeSingle();
    if (settings && settings.telegram_enabled === false) {
      return json({ ok: true, id: inserted.id, telegram_sent: false, telegram_silent: true });
    }

    const { data: config } = await supabase
      .from("telegram_config")
      .select("bot_token, admin_chat_ids, is_enabled")
      .eq("is_enabled", true)
      .maybeSingle();

    let token: string | null = config?.bot_token || null;
    if (!token) {
      const envToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
      if (envToken) token = envToken;
    }
    if (!token) {
      const { data: secret } = await supabase.rpc("get_app_secret", { p_name: "TELEGRAM_BOT_TOKEN" });
      if (typeof secret === "string" && secret) token = secret;
    }
    const chatIds: string[] = Array.isArray(config?.admin_chat_ids)
      ? config.admin_chat_ids.map((c: unknown) => String(c)).filter(Boolean)
      : [];

    if (!token || chatIds.length === 0) {
      await supabase.from("activity_logs").update({ telegram_error: "telegram_not_configured" }).eq("id", inserted.id);
      return json({ ok: true, id: inserted.id, telegram_sent: false, telegram_error: "telegram_not_configured" });
    }

    const html = formatMessage({
      event_type: eventType,
      title,
      actor_name: actorName,
      actor_phone: actorPhone,
      actor_profile_id: actorId,
      path,
      metadata,
      user_agent: userAgent,
    });

    const results = await Promise.all(chatIds.map((chatId) => sendTelegram(token!, chatId, html)));
    const sent = results.some((r) => r.ok);
    const errors = results.filter((r) => !r.ok).map((r) => r.error).filter(Boolean);

    await supabase
      .from("activity_logs")
      .update({ telegram_sent: sent, telegram_error: errors.length ? errors.join("; ").slice(0, 500) : null })
      .eq("id", inserted.id);

    return json({
      ok: true,
      id: inserted.id,
      telegram_sent: sent,
      telegram_ok: sent,
      delivered_to: results.filter((r) => r.ok).length,
      recipients: chatIds.length,
      ...(errors.length ? { telegram_error: errors.join("; ").slice(0, 300) } : {}),
    });
  } catch (err) {
    console.error("log-activity error:", err instanceof Error ? err.message : String(err));
    return json({ error: "Unexpected error" }, 500);
  }
});
