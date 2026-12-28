// High-priority FCM HTTP v1 wake for LeyHadhiya Gateway devices.
// No-ops when FCM credentials are not configured. Never throws to the caller.

type FcmCreds = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToPkcs8(pem: string): ArrayBuffer {
  const normalized = pem.replace(/\\n/g, "\n").trim();
  const body = normalized
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function readSecret(supabase: any, name: string): Promise<string> {
  try {
    const { data, error } = await supabase.rpc("get_app_secret", { p_name: name });
    if (error || typeof data !== "string") return "";
    return data.trim();
  } catch {
    return "";
  }
}

async function loadFcmCreds(supabase: any): Promise<FcmCreds | null> {
  const jsonRaw = await readSecret(supabase, "FCM_SERVICE_ACCOUNT_JSON");
  if (jsonRaw) {
    try {
      const parsed = JSON.parse(jsonRaw);
      const projectId = String(parsed.project_id || "").trim();
      const clientEmail = String(parsed.client_email || "").trim();
      const privateKey = String(parsed.private_key || "").trim();
      if (projectId && clientEmail && privateKey) return { projectId, clientEmail, privateKey };
    } catch {
      // Fall through to individual secrets.
    }
  }

  const projectId = await readSecret(supabase, "FCM_PROJECT_ID");
  const clientEmail = await readSecret(supabase, "FCM_CLIENT_EMAIL");
  const privateKey = await readSecret(supabase, "FCM_PRIVATE_KEY");
  if (projectId && clientEmail && privateKey) return { projectId, clientEmail, privateKey };
  return null;
}

async function googleAccessToken(creds: FcmCreds): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: creds.clientEmail,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(creds.privateKey),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  ));
  const assertion = `${unsigned}.${b64url(sig)}`;
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });
  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!resp.ok) return null;
  const json = await resp.json().catch(() => null);
  const token = typeof json?.access_token === "string" ? json.access_token : "";
  return token || null;
}

export async function sendFcmWakeToGatewayDevices(supabase: any, count: number): Promise<void> {
  try {
    const creds = await loadFcmCreds(supabase);
    if (!creds) return;

    const { data: devices, error } = await supabase
      .from("sms_gateway_devices")
      .select("id, fcm_token")
      .not("fcm_token", "is", null);
    if (error || !Array.isArray(devices) || devices.length === 0) return;

    const tokens = devices
      .map((d: any) => (typeof d?.fcm_token === "string" ? d.fcm_token.trim() : ""))
      .filter((t: string) => t.length > 0);
    if (tokens.length === 0) return;

    const accessToken = await googleAccessToken(creds);
    if (!accessToken) return;

    const safeCount = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 1;
    await Promise.all(tokens.map(async (token: string) => {
      try {
        await fetch(`https://fcm.googleapis.com/v1/projects/${creds.projectId}/messages:send`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token,
              data: { type: "wake_queue", count: String(safeCount) },
              android: { priority: "high", ttl: "60s" },
            },
          }),
        });
      } catch {
        // One device failure must not affect queueing or other devices.
      }
    }));
  } catch {
    // FCM must never block or fail SMS queueing.
  }
}

export function wakeGatewayDevices(supabase: any, count: number): void {
  const task = sendFcmWakeToGatewayDevices(supabase, count).catch(() => {});
  try {
    const runtime = (globalThis as any).EdgeRuntime;
    if (runtime && typeof runtime.waitUntil === "function") runtime.waitUntil(task);
  } catch {
    // If waitUntil is unavailable the promise still runs without being awaited.
  }
}
