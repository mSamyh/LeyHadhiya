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

export async function sendTextbeeSms(
  supabase: any,
  recipients: string[],
  message: string
): Promise<{ success: boolean; providerMessageId?: string | null; error?: string }> {
  const { apiKey, deviceId } = await getTextbeeCredentials(supabase);
  if (!apiKey || !deviceId) {
    return { success: false, error: "Missing TextBee credentials" };
  }
  const cleanRecipients = Array.from(new Set(recipients.filter(Boolean)));
  if (cleanRecipients.length === 0) {
    return { success: false, error: "No valid recipients" };
  }

  try {
    const response = await fetch(
      `https://api.textbee.dev/api/v1/gateway/devices/${deviceId}/send-sms`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
        },
        body: JSON.stringify({
          recipients: cleanRecipients,
          message,
        }),
      }
    );

    const text = await response.text();
    if (!response.ok) {
      return { success: false, error: text || `HTTP ${response.status}` };
    }

    let providerMessageId: string | null = null;
    try {
      const parsed = JSON.parse(text);
      providerMessageId = parsed?.data?.smsBatchId || parsed?.data?._id || parsed?.id || null;
    } catch {
      // non-JSON response is fine
    }
    return { success: true, providerMessageId };
  } catch (err) {
    return { success: false, error: String(err) };
  }
}
