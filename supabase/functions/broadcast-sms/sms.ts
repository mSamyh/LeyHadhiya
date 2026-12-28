// Shared Maldives SMS normalization, location matching, opt-out, and TextBee helper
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

export async function getTextbeeCredentials(supabase: any): Promise<{ apiKey?: string; deviceId?: string }> {
  let apiKey = Deno.env.get("TEXTBEE_API_KEY") || undefined;
  let deviceId = Deno.env.get("TEXTBEE_DEVICE_ID") || undefined;
  if ((!apiKey || !deviceId) && supabase) {
    if (!apiKey) {
      const { data: k } = await supabase.rpc("get_app_secret", { p_name: "TEXTBEE_API_KEY" });
      if (typeof k === "string" && k) apiKey = k;
    }
    if (!deviceId) {
      const { data: d } = await supabase.rpc("get_app_secret", { p_name: "TEXTBEE_DEVICE_ID" });
      if (typeof d === "string" && d) deviceId = d;
    }
  }
  return { apiKey, deviceId };
}

export type TextbeeRecipientResult = {
  phone: string;
  success: boolean;
  providerMessageId: string | null;
  error?: string;
  httpStatus?: number;
};

export type TextbeeSendSummary = {
  /** true when at least one recipient was accepted by TextBee */
  success: boolean;
  /** smsBatchId of the first accepted request (kept for backward compatibility) */
  providerMessageId?: string | null;
  error?: string;
  results: TextbeeRecipientResult[];
  sentPhones: string[];
  failedPhones: string[];
  sentCount: number;
  failedCount: number;
  /** GSM-7 normalized text that was actually handed to TextBee */
  message: string;
};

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

// ---------------------------------------------------------------------------
// TextBee sending strategy
// ---------------------------------------------------------------------------
// TextBee's send-sms endpoint accepts a recipients array and answers 201
// "SMS added to queue for processing" as soon as the batch is queued; that is
// NOT delivery. TextBee stores one SMS per recipient and the Android phone
// sends them one at a time, spaced by its Send Delay setting (default 5 s).
// Plan limits (daily / monthly / per-batch) reject with 429 and send nothing.
//
// The 27 Dec 2026 Telegram broadcast put all 18 recipients in ONE send-sms
// POST, got 201 (smsBatchId 6b3103a0d28b1924c26c1ed1), and nobody received it,
// while a single-recipient OTP sent 3 minutes later arrived. So broadcasts now
// use exactly the same shape as the working OTP: ONE recipient per request.
//
// Pacing: 1000 ms between requests. The phone's own Send Delay does the real
// carrier pacing; this gap only avoids bursting the API (TextBee returns 429
// on very large request bursts). 18 recipients take ~20 s, 50 take ~55 s.
//
// Time budget: Supabase Edge Functions have a wall-clock limit (150 s on the
// Free plan). Past TEXTBEE_SEND_BUDGET_MS no new request is started and the
// remaining recipients are reported as failed ("not attempted"), so the caller
// still gets an accurate per-recipient result instead of a killed request.
export const TEXTBEE_RECIPIENTS_PER_REQUEST = 1;
export const TEXTBEE_REQUEST_GAP_MS = 1000;
export const TEXTBEE_SEND_BUDGET_MS = 110_000;
const TEXTBEE_MAX_429_RETRIES = 2;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function retryAfterMs(response: Response, attempt: number): number {
  const h = response.headers.get("retry-after");
  const secs = h ? Number(h) : NaN;
  if (Number.isFinite(secs) && secs > 0) return Math.min(secs * 1000, 10_000);
  return 2000 * (attempt + 1);
}

async function postTextbeeOnce(
  apiKey: string,
  deviceId: string,
  recipients: string[],
  message: string,
): Promise<{ success: boolean; providerMessageId: string | null; error?: string; httpStatus?: number; retryable429?: boolean; retryMs?: number; limitHit?: boolean }> {
  try {
    const response = await fetch(
      `https://api.textbee.dev/api/v1/gateway/devices/${deviceId}/send-sms`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
        },
        body: JSON.stringify({ recipients, message }),
      },
    );
    const text = await response.text();
    if (!response.ok) {
      const limitHit = response.status === 429 && /daily|monthly|billing|per[- ]batch|batch limit/i.test(text);
      return {
        success: false,
        providerMessageId: null,
        error: `HTTP ${response.status}: ${(text || response.statusText || "TextBee error").slice(0, 300)}`,
        httpStatus: response.status,
        retryable429: response.status === 429 && !limitHit,
        retryMs: response.status === 429 ? retryAfterMs(response, 0) : undefined,
        limitHit,
      };
    }
    let providerMessageId: string | null = null;
    try {
      const parsed = JSON.parse(text);
      providerMessageId = parsed?.data?.smsBatchId || parsed?.data?._id || parsed?.smsBatchId || parsed?.id || null;
    } catch {
      // non-JSON response is fine
    }
    return { success: true, providerMessageId, httpStatus: response.status };
  } catch (err) {
    // Network error: the request may or may not have reached TextBee, so never retry (avoid duplicates).
    return { success: false, providerMessageId: null, error: String(err) };
  }
}

/**
 * Sends one TextBee request per recipient (same shape as the working OTP send),
 * paced TEXTBEE_REQUEST_GAP_MS apart, and returns a per-recipient result.
 */
export async function sendTextbeeSmsChunked(
  supabase: any,
  recipients: string[],
  message: string,
): Promise<TextbeeSendSummary> {
  const normalizedMessage = normalizeSmsToGsm(message);
  const cleanRecipients = Array.from(new Set(recipients.filter(Boolean)));
  const empty = (error: string): TextbeeSendSummary => ({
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

  const { apiKey, deviceId } = await getTextbeeCredentials(supabase);
  if (!apiKey || !deviceId) return empty("Missing TextBee credentials");

  const started = Date.now();
  const results: TextbeeRecipientResult[] = [];
  let stopReason: string | null = null;

  for (let i = 0; i < cleanRecipients.length; i += TEXTBEE_RECIPIENTS_PER_REQUEST) {
    const chunk = cleanRecipients.slice(i, i + TEXTBEE_RECIPIENTS_PER_REQUEST);

    if (stopReason) {
      for (const phone of chunk) results.push({ phone, success: false, providerMessageId: null, error: `Not attempted: ${stopReason}` });
      continue;
    }
    if (i > 0) {
      if (Date.now() - started + TEXTBEE_REQUEST_GAP_MS > TEXTBEE_SEND_BUDGET_MS) {
        stopReason = "Edge Function time budget reached";
        for (const phone of chunk) results.push({ phone, success: false, providerMessageId: null, error: `Not attempted: ${stopReason}` });
        continue;
      }
      await sleep(TEXTBEE_REQUEST_GAP_MS);
    }

    let res = await postTextbeeOnce(apiKey, deviceId, chunk, normalizedMessage);
    for (let attempt = 0; !res.success && res.retryable429 && attempt < TEXTBEE_MAX_429_RETRIES; attempt++) {
      const wait = Math.min(res.retryMs ?? 2000, 10_000);
      if (Date.now() - started + wait > TEXTBEE_SEND_BUDGET_MS) break;
      await sleep(wait);
      res = await postTextbeeOnce(apiKey, deviceId, chunk, normalizedMessage);
    }

    for (const phone of chunk) {
      results.push({
        phone,
        success: res.success,
        providerMessageId: res.providerMessageId,
        error: res.success ? undefined : res.error,
        httpStatus: res.httpStatus,
      });
    }
    if (!res.success) {
      console.error(`TextBee send failed for chunk ${Math.floor(i / TEXTBEE_RECIPIENTS_PER_REQUEST) + 1}: ${res.error}`);
      // Plan quota exhausted: every following request would fail too.
      if (res.limitHit) stopReason = "TextBee plan limit reached";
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

/**
 * Backward-compatible wrapper. Now sends one recipient per TextBee request.
 * success is true only when every recipient was accepted.
 */
export async function sendTextbeeSms(
  supabase: any,
  recipients: string[],
  message: string
): Promise<{ success: boolean; providerMessageId?: string | null; error?: string }> {
  const summary = await sendTextbeeSmsChunked(supabase, recipients, message);
  return {
    success: summary.failedCount === 0 && summary.sentCount > 0,
    providerMessageId: summary.providerMessageId ?? null,
    error: summary.error,
  };
}
