import { supabase } from "@/integrations/supabase/client";

/**
 * Lightweight, fire-and-forget activity tracking for LeyHadhiya.
 * Every call is wrapped so it can never throw or block the UI.
 * Events are stored in public.activity_logs and forwarded to the admin Telegram bot.
 */

export type ActivityEventType =
  | "app_open"
  | "page_open"
  | "requests_feed_open"
  | "request_open"
  | "request_call"
  | "request_share"
  | "request_created"
  | "request_status_changed"
  | "request_response"
  | "donor_profile_open"
  | "donor_call"
  | "donor_sms"
  | "donor_whatsapp"
  | "donor_request_blood"
  | "donation_logged"
  | "reward_redeemed"
  | "health_record_added"
  | "availability_changed"
  | "profile_updated"
  | "notifications_open";

export interface LogActivityOptions {
  title?: string;
  details?: string;
  path?: string;
  targetId?: string | number | null;
  metadata?: Record<string, string | number | boolean | null | undefined>;
  /** Skip if the same event+target was already sent in this browser session. */
  oncePerSession?: boolean;
  /** Client-side minimum gap between identical event+target sends (ms). Default 30s, matching the server. */
  dedupeMs?: number;
}

const ENDPOINT = "https://kqloocbptjjjwcnmlxgi.supabase.co/functions/v1/log-activity";
const SESSION_KEY = "lh_activity_session";
const recent = new Map<string, number>();

function safeSession(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function getActivitySessionId(): string {
  const store = safeSession();
  try {
    const existing = store?.getItem(SESSION_KEY);
    if (existing) return existing;
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2) + Date.now().toString(36);
    store?.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return "anon-" + Math.random().toString(36).slice(2);
  }
}

export function getDeviceLabel(): string {
  try {
    const ua = navigator.userAgent || "";
    const u = ua.toLowerCase();
    let os = "Desktop";
    if (/iphone|ipod/.test(u)) os = "iPhone";
    else if (/ipad/.test(u) || (/macintosh/.test(u) && navigator.maxTouchPoints > 1)) os = "iPad";
    else if (/android/.test(u)) os = "Android";
    let browser = "";
    if (/crios/.test(u)) browser = "Chrome";
    else if (/fxios/.test(u)) browser = "Firefox";
    else if (/edgios|edg\//.test(u)) browser = "Edge";
    else if (/samsungbrowser/.test(u)) browser = "Samsung";
    else if (/opr\/|opera/.test(u)) browser = "Opera";
    else if (/chrome|chromium/.test(u)) browser = "Chrome";
    else if (/firefox/.test(u)) browser = "Firefox";
    else if (/safari/.test(u)) browser = "Safari";
    const standalone =
      (navigator as Navigator & { standalone?: boolean }).standalone === true ||
      (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches);
    return (browser ? os + " · " + browser : os) + (standalone ? " · App" : "");
  } catch {
    return "Unknown device";
  }
}

async function currentAuth(): Promise<{ token: string | null; userId: string | null }> {
  try {
    const { data } = await supabase.auth.getSession();
    return { token: data.session?.access_token ?? null, userId: data.session?.user?.id ?? null };
  } catch {
    return { token: null, userId: null };
  }
}

const BOT_UA_RE = /HeadlessChrome|Playwright|Puppeteer|bot|crawler|spider|preview|lighthouse/i;
const PRODUCTION_HOSTS = new Set(["leyhadhiya.com", "www.leyhadhiya.com"]);

/** Skip bots, automated browsers, and non-production hosts (localhost, previews). */
export function shouldSkipEnvironment(): boolean {
  try {
    if ((navigator as Navigator & { webdriver?: boolean }).webdriver === true) return true;
    if (BOT_UA_RE.test(navigator.userAgent || "")) return true;
    const host = window.location.hostname.toLowerCase();
    if (!PRODUCTION_HOSTS.has(host)) return true;
    return false;
  } catch {
    return true;
  }
}

export function logActivity(eventType: ActivityEventType, options: LogActivityOptions = {}): void {
  try {
    if (typeof window === "undefined") return;
    if (shouldSkipEnvironment()) return;
    const target = options.targetId === null || options.targetId === undefined ? "" : String(options.targetId);
    const key = eventType + "|" + target;
    const now = Date.now();
    const store = safeSession();

    if (options.oncePerSession) {
      const flag = "lh_act_" + key;
      try {
        if (store?.getItem(flag)) return;
        store?.setItem(flag, "1");
      } catch {
        /* ignore */
      }
    } else {
      const gap = options.dedupeMs ?? 30_000;
      const last = recent.get(key);
      if (last && now - last < gap) return;
    }
    recent.set(key, now);

    const sessionId = getActivitySessionId();
    const path = options.path ?? window.location.pathname + window.location.search;

    void (async () => {
      try {
        const { token, userId } = await currentAuth();
        const apikey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
        const metadata: Record<string, unknown> = { device: getDeviceLabel(), signed_in: Boolean(userId) };
        for (const [k, v] of Object.entries(options.metadata ?? {})) {
          if (v !== undefined && v !== null && v !== "") metadata[k] = v;
        }
        const body = JSON.stringify({
          event_type: eventType,
          title: options.title,
          details: options.details,
          path,
          target_id: target || null,
          actor_profile_id: userId,
          host: window.location.hostname,
          session_id: sessionId,
          metadata,
        });
        await fetch(ENDPOINT, {
          method: "POST",
          keepalive: true,
          headers: {
            "Content-Type": "application/json",
            apikey,
            ...(token ? { Authorization: "Bearer " + token } : {}),
          },
          body,
        });
      } catch {
        /* never throw */
      }
    })();
  } catch {
    /* never throw */
  }
}
