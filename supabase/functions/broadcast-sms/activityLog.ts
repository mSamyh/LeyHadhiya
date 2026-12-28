// Fire-and-forget activity logging to the log-activity Edge Function.
// Never throws and never blocks the caller.

export interface ActivityLogPayload {
  event_type: string;
  title?: string;
  details?: string;
  path?: string;
  target_id?: string | null;
  actor_profile_id?: string | null;
  actor_name?: string | null;
  actor_phone?: string | null;
  session_id?: string | null;
  metadata?: Record<string, unknown>;
}

export function logActivityBackground(payload: ActivityLogPayload): void {
  try {
    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!url || !serviceKey) return;
    const task = fetch(url + "/functions/v1/log-activity", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + serviceKey,
        apikey: serviceKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    }).then(async (res) => {
      if (!res.ok) console.error("activity log failed:", res.status, (await res.text()).slice(0, 200));
    }).catch((err) => {
      console.error("activity log error:", err instanceof Error ? err.message : String(err));
    });
    try {
      // Keep the isolate alive until the log is delivered, without delaying the response.
      (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(task);
    } catch {
      // ignore
    }
  } catch (err) {
    console.error("activity log setup error:", err instanceof Error ? err.message : String(err));
  }
}
