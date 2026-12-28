// Shared Maldives SMS normalization, location matching, opt-out, and MsgOwl SMS helper
// (blood-request alerts are sent through MsgOwl; check-ups/broadcasts stay on TextBee)
export function normalizeMaldivesE164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = String(raw).replace(/\D/g, "");
  if (digits.startsWith("00960")) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("960")) {
    const local = digits.slice(3);
    if (/^[79]\d{6}$/.test(local)) return "+960" + local;
    return null;
  }
  if (digits.length === 7 && /^[79]\d{6}$/.test(digits)) {
    return "+960" + digits;
  }
  return null;
}

export function normalizeLocation(val: string | null | undefined): string {
  return String(val ?? "")
    .trim()
    .toLowerCase()
    .replace(/['’`]+/g, "");
}

export function parseDistrict(district: string | null | undefined): { atoll: string; island: string } {
  const parts = String(district ?? "").split(" - ").map((s) => s.trim());
  if (parts.length >= 2) {
    return { atoll: parts[0], island: parts.slice(1).join(" - ") };
  }
  return { atoll: "", island: parts[0] || "" };
}

export function getMaldivesDateString(date: Date = new Date()): string {
  // Indian/Maldives is UTC+5 year-round (no DST)
  const mvtMs = date.getTime() + 5 * 60 * 60 * 1000;
  return new Date(mvtMs).toISOString().slice(0, 10);
}

export function getMaldivesDateOffset(daysOffset: number, base: Date = new Date()): string {
  const d = new Date(base.getTime() + daysOffset * 24 * 60 * 60 * 1000);
  return getMaldivesDateString(d);
}

export function isSmsOptedOut(
  prefs: Record<string, unknown> | null | undefined,
  channel: "blood_requests" | "wellness" | "broadcast" = "broadcast"
): boolean {
  if (!prefs || typeof prefs !== "object") return false;
  if (prefs.sms_opt_out === true) return true;
  if (channel === "blood_requests" && prefs.blood_requests === false) return true;
  if (channel === "wellness" && prefs.wellness_checks === false) return true;
  return false;
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// ---------------------------------------------------------------------------
// GSM-7 normalization
// ---------------------------------------------------------------------------
// Telegram (and phone keyboards) turn ' into a curly ’, " into “ ”, etc.
// Any character outside the GSM 03.38 alphabet forces the whole SMS into
// UCS-2/Unicode, where one SMS holds 70 chars instead of 160 (67 per part
// instead of 153 when multipart). The 27 Dec 2026 broadcast was 148 chars and
// plain ASCII apart from one curly apostrophe, which made it a 3-part Unicode
// SMS. Mapping smart punctuation back to ASCII keeps ordinary English texts
// as a single GSM-7 SMS. Characters with no ASCII equivalent (Dhivehi Thaana,
// emoji) are left untouched.
const GSM_PUNCTUATION_MAP: Record<string, string> = {
  "\u2018": "'", "\u2019": "'", "\u201A": "'", "\u201B": "'", "\u2032": "'",
  "\u02BB": "'", "\u02BC": "'", "\u02BD": "'", "\u02C8": "'", "\u00B4": "'", "\u0060": "'",
  "\u201C": '"', "\u201D": '"', "\u201E": '"', "\u201F": '"', "\u2033": '"', "\u00AB": '"', "\u00BB": '"',
  "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2015": "-", "\u2212": "-",
  "\u2026": "...",
  "\u2022": "-", "\u2023": "-", "\u25E6": "-", "\u2043": "-", "\u00B7": "-",
  "\u2039": "<", "\u203A": ">",
  "\u2044": "/", "\u2215": "/",
  "\u00D7": "x",
  "\u200B": "", "\u200C": "", "\u200D": "", "\u2060": "", "\uFEFF": "",
};

export function normalizeSmsToGsm(input: string): string {
  let text = String(input ?? "");
  try {
    text = text.normalize("NFKC");
  } catch {
    // leave as-is if normalization fails
  }
  text = text
    .replace(/\r\n?/g, "\n")
    // non-breaking and other Unicode spaces -> regular space
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ")
    .replace(/[\u2028\u2029]/g, "\n");
  let out = "";
  for (const ch of text) out += GSM_PUNCTUATION_MAP[ch] ?? ch;
  return out;
}

export type SmsRecipientResult = {
  /** Recipient exactly as passed in by the caller (used to match sms_logs rows) */
  phone: string;
  success: boolean;
  providerMessageId: string | null;
  error?: string;
  httpStatus?: number;
};

export type SmsSendSummary = {
  /** true when at least one recipient was accepted by MsgOwl */
  success: boolean;
  /** MsgOwl message id of the first accepted request */
  providerMessageId?: string | null;
  error?: string;
  results: SmsRecipientResult[];
  sentPhones: string[];
  failedPhones: string[];
  sentCount: number;
  failedCount: number;
  /** GSM-7 normalized text that was actually handed to MsgOwl */
  message: string;
};

// Backward-compatible type aliases.
export type TextbeeRecipientResult = SmsRecipientResult;
export type TextbeeSendSummary = SmsSendSummary;

async function readSecret(supabase: any, name: string): Promise<string | undefined> {
  const env = Deno.env.get(name);
  if (env) return env;
  if (supabase) {
    const { data } = await supabase.rpc("get_app_secret", { p_name: name });
    if (typeof data === "string" && data) return data;
  }
  return undefined;
}

export async function getMsgOwlCredentials(supabase: any): Promise<{ apiKey?: string; senderId?: string }> {
  const apiKey = await readSecret(supabase, "MSGOWL_API_KEY");
  const senderId = (await readSecret(supabase, "MSGOWL_SENDER_ID")) || "Nailed it";
  return { apiKey, senderId };
}

/**
 * MsgOwl expects Maldives numbers as digits with country code and no "+": 960XXXXXXX.
 * Accepts +960XXXXXXX, 960XXXXXXX, 00960XXXXXXX or a 7-digit local number.
 */
export function toMsgOwlRecipient(raw: string | null | undefined): string | null {
  const e164 = normalizeMaldivesE164(raw);
  return e164 ? e164.replace(/^\+/, "") : null;
}

/** Removes the API key from any provider text before it is logged or returned. */
function scrub(text: string, apiKey?: string): string {
  let out = String(text ?? "");
  if (apiKey) out = out.split(apiKey).join("[redacted]");
  return out;
}

function describeMsgOwlError(status: number, text: string, apiKey?: string): string {
  let detail = "";
  try {
    const parsed = JSON.parse(text);
    const e = parsed?.message ?? parsed?.error ?? parsed?.errors ?? "";
    detail = typeof e === "string" ? e : JSON.stringify(e);
  } catch {
    detail = text;
  }
  detail = scrub(detail, apiKey).slice(0, 250);
  let label: string;
  switch (status) {
    case 401:
      label = "MsgOwl rejected the API key (unauthorized)";
      break;
    case 402:
      label = "MsgOwl insufficient balance";
      break;
    case 403:
      label = "MsgOwl access denied (API key scope or sender ID not allowed)";
      break;
    case 422:
      label = /balance|credit/i.test(detail)
        ? "MsgOwl insufficient balance"
        : "MsgOwl rejected the message (invalid recipient, sender ID, or body)";
      break;
    case 429:
      label = "MsgOwl rate limit reached";
      break;
    default:
      label = status >= 500 ? "MsgOwl server error" : "MsgOwl send failed";
  }
  if (/insufficient|no balance|low balance/i.test(detail) && !/insufficient balance/.test(label)) {
    label = "MsgOwl insufficient balance";
  }
  if (/sender/i.test(detail) && !/sender ID/.test(label)) label = "MsgOwl sender ID rejected";
  return `HTTP ${status}: ${label}${detail ? ` - ${detail}` : ""}`;
}

// ---------------------------------------------------------------------------
// MsgOwl sending
// ---------------------------------------------------------------------------
// POST https://rest.msgowl.com/messages
//   Authorization: AccessKey <MSGOWL_API_KEY>
//   { "recipients": "960XXXXXXX", "sender_id": "Nailed it", "body": "..." }
// Success: 200/201 { "message": "Message has been sent successfully.", "id": 8848 }
// One recipient per request keeps per-recipient sms_logs outcomes accurate.
// MsgOwl allows 50 POST requests per account per 60 s, so requests are paced
// MSGOWL_REQUEST_GAP_MS apart and a 429 is retried after Retry-After.
export const MSGOWL_REQUEST_GAP_MS = 1300;
export const MSGOWL_SEND_BUDGET_MS = 110_000;
const MSGOWL_MAX_429_RETRIES = 2;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function retryAfterMs(response: Response, body: string): number {
  const h = response.headers.get("retry-after");
  const secs = h ? Number(h) : NaN;
  if (Number.isFinite(secs) && secs > 0) return Math.min(secs * 1000, 30_000);
  try {
    const r = Number(JSON.parse(body)?.retry_after);
    if (Number.isFinite(r) && r > 0) return Math.min(r * 1000, 30_000);
  } catch {
    // ignore
  }
  return 5000;
}

async function postMsgOwlOnce(
  apiKey: string,
  senderId: string,
  recipient: string,
  message: string,
): Promise<{ success: boolean; providerMessageId: string | null; error?: string; httpStatus?: number; retryable429?: boolean; retryMs?: number; fatal?: boolean }> {
  try {
    const response = await fetch("https://rest.msgowl.com/messages", {
      method: "POST",
      headers: {
        "Authorization": `AccessKey ${apiKey}`,
        "Accept": "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ recipients: recipient, sender_id: senderId, body: message }),
    });
    const text = await response.text();
    if (!response.ok) {
      return {
        success: false,
        providerMessageId: null,
        error: describeMsgOwlError(response.status, text, apiKey),
        httpStatus: response.status,
        retryable429: response.status === 429,
        retryMs: response.status === 429 ? retryAfterMs(response, text) : undefined,
        // Account-level failures will repeat for every following recipient.
        fatal: response.status === 401 || response.status === 402 || response.status === 403 ||
          /insufficient|no balance|low balance/i.test(text),
      };
    }
    let providerMessageId: string | null = null;
    try {
      const parsed = JSON.parse(text);
      const id = parsed?.id ?? parsed?.message_id ?? parsed?.data?.id ?? null;
      providerMessageId = id === null || id === undefined ? null : String(id);
    } catch {
      // non-JSON 2xx response is still a success
    }
    return { success: true, providerMessageId, httpStatus: response.status };
  } catch (err) {
    // Network error: the request may or may not have reached MsgOwl, so never retry (avoid duplicates).
    return { success: false, providerMessageId: null, error: `MsgOwl network error: ${scrub(String(err), apiKey).slice(0, 200)}` };
  }
}

/**
 * Sends one MsgOwl request per recipient, paced MSGOWL_REQUEST_GAP_MS apart,
 * and returns a per-recipient result keyed by the phone string the caller passed.
 */
export async function sendMsgOwlSmsChunked(
  supabase: any,
  recipients: string[],
  message: string,
): Promise<SmsSendSummary> {
  const normalizedMessage = normalizeSmsToGsm(message);
  const cleanRecipients = Array.from(new Set(recipients.filter(Boolean)));
  const empty = (error: string): SmsSendSummary => ({
    success: false,
    providerMessageId: null,
    error,
    results: cleanRecipients.map((phone) => ({ phone, success: false, providerMessageId: null, error })),
    sentPhones: [],
    failedPhones: cleanRecipients,
    sentCount: 0,
    failedCount: cleanRecipients.length,
    message: normalizedMessage,
  });

  if (cleanRecipients.length === 0) return empty("No valid recipients");

  const { apiKey, senderId } = await getMsgOwlCredentials(supabase);
  if (!apiKey || !senderId) return empty("Missing MsgOwl credentials");

  const started = Date.now();
  const results: SmsRecipientResult[] = [];
  let stopReason: string | null = null;
  let sentRequests = 0;

  for (const phone of cleanRecipients) {
    if (stopReason) {
      results.push({ phone, success: false, providerMessageId: null, error: `Not attempted: ${stopReason}` });
      continue;
    }
    const to = toMsgOwlRecipient(phone);
    if (!to) {
      results.push({ phone, success: false, providerMessageId: null, error: "Invalid Maldives mobile number" });
      continue;
    }
    if (sentRequests > 0) {
      if (Date.now() - started + MSGOWL_REQUEST_GAP_MS > MSGOWL_SEND_BUDGET_MS) {
        stopReason = "Edge Function time budget reached";
        results.push({ phone, success: false, providerMessageId: null, error: `Not attempted: ${stopReason}` });
        continue;
      }
      await sleep(MSGOWL_REQUEST_GAP_MS);
    }
    sentRequests++;

    let res = await postMsgOwlOnce(apiKey, senderId, to, normalizedMessage);
    for (let attempt = 0; !res.success && res.retryable429 && attempt < MSGOWL_MAX_429_RETRIES; attempt++) {
      const wait = res.retryMs ?? 5000;
      if (Date.now() - started + wait > MSGOWL_SEND_BUDGET_MS) break;
      await sleep(wait);
      res = await postMsgOwlOnce(apiKey, senderId, to, normalizedMessage);
    }

    results.push({
      phone,
      success: res.success,
      providerMessageId: res.providerMessageId,
      error: res.success ? undefined : res.error,
      httpStatus: res.httpStatus,
    });
    if (!res.success) {
      console.error(`MsgOwl send failed: ${res.error}`);
      if (res.fatal) stopReason = res.error || "MsgOwl account error";
      else if (res.retryable429) stopReason = "MsgOwl rate limit reached";
    }
  }

  const sentPhones = results.filter((r) => r.success).map((r) => r.phone);
  const failedPhones = results.filter((r) => !r.success).map((r) => r.phone);
  const firstOk = results.find((r) => r.success);
  const firstErr = results.find((r) => !r.success);
  return {
    success: sentPhones.length > 0,
    providerMessageId: firstOk?.providerMessageId ?? null,
    error: failedPhones.length > 0 ? firstErr?.error : undefined,
    results,
    sentPhones,
    failedPhones,
    sentCount: sentPhones.length,
    failedCount: failedPhones.length,
    message: normalizedMessage,
  };
}

/** Sends SMS through MsgOwl. success is true only when every recipient was accepted. */
export async function sendMsgOwlSms(
  supabase: any,
  recipients: string[],
  message: string,
): Promise<{ success: boolean; providerMessageId?: string | null; error?: string }> {
  const summary = await sendMsgOwlSmsChunked(supabase, recipients, message);
  return {
    success: summary.failedCount === 0 && summary.sentCount > 0,
    providerMessageId: summary.providerMessageId ?? null,
    error: summary.error,
  };
}

// Names kept so existing imports continue to work; they now send through MsgOwl.
export const sendTextbeeSmsChunked = sendMsgOwlSmsChunked;
export const sendTextbeeSms = sendMsgOwlSms;
