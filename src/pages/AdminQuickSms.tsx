import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AdminShell } from "@/components/admin/AdminShell";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  Activity,
  ArrowLeft,
  Battery,
  BatteryCharging,
  CheckCircle2,
  Clock,
  FileUp,
  Loader2,
  MessageSquare,
  Radio,
  RefreshCw,
  Send,
  Signal,
  Smartphone,
  Timer,
  Users,
  X,
  XCircle,
  Zap,
  RotateCcw,
  Ban,
} from "lucide-react";

// ---------- Phone parsing (mirrors send-custom-sms) ----------

export function normalizePhone(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (!s) return null;
  s = s.replace(/[\s\u00a0\-\u2010-\u2015().]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  const plus = s.startsWith("+");
  const digits = plus ? s.slice(1) : s;
  if (!/^\d+$/.test(digits)) return null;
  if (!plus) {
    if (/^[79]\d{6}$/.test(digits)) return "+960" + digits;
    if (/^960[79]\d{6}$/.test(digits)) return "+" + digits;
    return null;
  }
  if (digits.startsWith("960")) {
    return /^960[79]\d{6}$/.test(digits) ? "+" + digits : null;
  }
  if (/^[1-9]\d{7,14}$/.test(digits)) return "+" + digits;
  return null;
}

/** Split a CSV line into cells, respecting double quotes. */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === "," || ch === ";" || ch === "\t") && !inQuotes) {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

const HEADER_WORDS = /^(phone|phones|phone[ _-]?number|number|numbers|mobile|mobile[ _-]?number|contact|tel|telephone|msisdn|recipient|name|full[ _-]?name)$/i;

/**
 * Extract phone-like tokens from pasted text or a CSV/TXT file.
 * Handles comma / newline / semicolon separated lists and multi-column CSVs:
 * keeps cells that look like phone numbers, skips header rows and name columns.
 */
export function extractPhoneTokens(text: string): { tokens: string[]; skippedText: number } {
  const tokens: string[] = [];
  let skippedText = 0;
  const clean = text.replace(/^\uFEFF/, "");
  for (const line of clean.split(/\r?\n/)) {
    if (!line.trim()) continue;
    for (const cell of splitCsvLine(line)) {
      if (!cell) continue;
      // A cell may itself hold several numbers separated by spaces? Keep as one token unless it has pipes.
      for (const part of cell.split(/\|+/)) {
        const t = part.trim().replace(/^["']|["']$/g, "");
        if (!t) continue;
        if (HEADER_WORDS.test(t)) continue;
        const digits = t.replace(/\D/g, "");
        const phoneLike = digits.length >= 5 && /^[+\d\s\u00a0\-\u2010-\u2015().]+$/.test(t);
        if (phoneLike) tokens.push(t);
        else if (/\d/.test(t) && digits.length >= 3) tokens.push(t); // looks numeric but odd -> counted invalid
        else skippedText++;
      }
    }
  }
  return { tokens, skippedText };
}

export function parseRecipients(text: string) {
  const { tokens, skippedText } = extractPhoneTokens(text);
  const valid: string[] = [];
  const seen = new Set<string>();
  const invalid: string[] = [];
  let duplicates = 0;
  for (const t of tokens) {
    const n = normalizePhone(t);
    if (!n) {
      invalid.push(t);
      continue;
    }
    if (seen.has(n)) {
      duplicates++;
      continue;
    }
    seen.add(n);
    valid.push(n);
  }
  return { tokens, valid, duplicates, invalid, skippedText };
}

// ---------- SMS length ----------

const GSM_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXT = "^{}\\[~]|€";

export function analyzeSms(text: string) {
  let gsm = true;
  let units = 0;
  for (const ch of text) {
    if (GSM_BASIC.includes(ch)) units += 1;
    else if (GSM_EXT.includes(ch)) units += 2;
    else {
      gsm = false;
      break;
    }
  }
  if (!gsm) units = text.length;
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  const segments = units === 0 ? 0 : units <= single ? 1 : Math.ceil(units / multi);
  const limit = segments <= 1 ? single : segments * multi;
  return { encoding: gsm ? "GSM-7" : "Unicode", units, segments, limit };
}

// ---------- Types ----------

interface QueueRow {
  id: string;
  recipient_phone: string;
  message_body: string;
  status: string;
  queued_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  failed_at: string | null;
  error_message: string | null;
}

interface GatewayDevice {
  id: string;
  name: string;
  sim_carrier: string | null;
  is_online: boolean;
  last_seen_at: string;
  battery_level: number | null;
  pace_seconds: number | null;
  is_charging: boolean | null;
  /** Boolean only — the raw FCM token is never selected or stored in the UI. */
  fcm_ready: boolean;
}

interface QueueHealth {
  queued: number;
  processing: number;
  sentToday: number;
  deliveredToday: number;
  failedToday: number;
}

type HealthKind = "healthy" | "delayed" | "offline";

const SIGNATURE = "\n- LeyHadhiya";

function formatMvt(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("en-GB", {
    timeZone: "Indian/Maldives",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatMvtClock(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-US", {
    timeZone: "Indian/Maldives",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }) + " MVT";
}

function formatMvtHms(d: Date) {
  return d.toLocaleTimeString("en-GB", {
    timeZone: "Indian/Maldives",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function maldivesStartOfDayIso(now = Date.now()) {
  const mvtMs = now + 5 * 60 * 60 * 1000;
  const mvtDate = new Date(mvtMs).toISOString().slice(0, 10);
  return new Date(`${mvtDate}T00:00:00+05:00`).toISOString();
}

function relativeAgo(iso: string | null, now: number) {
  if (!iso) return "never";
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 48) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

function shortDeviceId(id: string) {
  if (!id) return "";
  if (id.length <= 13) return id;
  return id.slice(0, 12) + "…";
}

function deviceHealth(d: GatewayDevice | null | undefined, now: number): HealthKind {
  if (!d || !d.last_seen_at || d.is_online === false) return "offline";
  const age = now - new Date(d.last_seen_at).getTime();
  if (age > 10 * 60 * 1000) return "offline";
  if (age > 2 * 60 * 1000) return "delayed";
  return "healthy";
}

function healthLabel(kind: HealthKind) {
  if (kind === "healthy") return "Healthy (Online)";
  if (kind === "delayed") return "Delayed";
  return "Offline";
}

function healthBadgeClass(kind: HealthKind) {
  if (kind === "healthy") return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  if (kind === "delayed") return "bg-amber-500/14 text-amber-700 dark:text-amber-300";
  return "bg-rose-500/12 text-rose-600 dark:text-rose-400";
}

function healthDotClass(kind: HealthKind) {
  if (kind === "healthy") return "bg-emerald-500";
  if (kind === "delayed") return "bg-amber-500";
  return "bg-rose-500";
}

function batteryMeta(level: number | null) {
  if (level == null || !Number.isFinite(level)) {
    return { label: "Unknown", bar: "bg-muted-foreground/40", text: "text-muted-foreground", pct: 0 };
  }
  const pct = Math.max(0, Math.min(100, Math.round(level)));
  if (pct >= 80) return { label: "Full", bar: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-300", pct };
  if (pct >= 50) return { label: "Good", bar: "bg-green-500", text: "text-green-700 dark:text-green-300", pct };
  if (pct >= 25) return { label: "Medium", bar: "bg-amber-500", text: "text-amber-700 dark:text-amber-300", pct };
  return { label: "Low", bar: "bg-rose-500", text: "text-rose-600 dark:text-rose-400", pct };
}

function statusClasses(status: string) {
  switch (status) {
    case "delivered":
      return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
    case "sent":
      return "bg-sky-500/12 text-sky-700 dark:text-sky-300";
    case "processing":
      return "bg-violet-500/12 text-violet-700 dark:text-violet-300";
    case "failed":
      return "bg-rose-500/12 text-rose-600 dark:text-rose-400";
    default:
      return "bg-amber-500/14 text-amber-700 dark:text-amber-300";
  }
}

const db = supabase as any;

export default function AdminQuickSms() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [prefillLabel, setPrefillLabel] = useState<string | null>(null);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const { toast } = useToast();
  const [authState, setAuthState] = useState<"loading" | "admin" | "denied">("loading");

  const [recipientsText, setRecipientsText] = useState("");
  const [message, setMessage] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const [devices, setDevices] = useState<GatewayDevice[] | null>(null);
  const [recent, setRecent] = useState<QueueRow[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [queueHealth, setQueueHealth] = useState<QueueHealth | null>(null);
  const [healthRefreshing, setHealthRefreshing] = useState(false);
  const [healthUpdatedAt, setHealthUpdatedAt] = useState<Date | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Admin guard (same as /admin/sms)
  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate("/auth");
        return;
      }
      const { data } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();
      if (!data) {
        toast({ variant: "destructive", title: "Access denied", description: "You don't have admin permissions" });
        setAuthState("denied");
        navigate("/");
        return;
      }
      setAuthState("admin");
    })();
  }, [navigate, toast]);

  const loadDevices = useCallback(async () => {
    const [{ data }, fcmRes] = await Promise.all([
      db
        .from("sms_gateway_devices")
        .select("id, name, sim_carrier, is_online, last_seen_at, battery_level, pace_seconds, is_charging")
        .order("last_seen_at", { ascending: false }),
      // Ids only: never pull the FCM token string into the browser.
      db
        .from("sms_gateway_devices")
        .select("id")
        .not("fcm_token", "is", null)
        .neq("fcm_token", ""),
    ]);
    const fcmIds = new Set(((fcmRes?.data as { id: string }[]) || []).map((r) => r.id));
    const rows = ((data as Omit<GatewayDevice, "fcm_ready">[]) || []).map((d) => ({
      ...d,
      fcm_ready: fcmIds.has(d.id),
    }));
    setDevices(rows);
  }, []);

  const loadQueueHealth = useCallback(async () => {
    const startOfDay = maldivesStartOfDayIso();
    const [queuedRes, procRes, sentRes, delivRes, failRes] = await Promise.all([
      db.from("sms_gateway_queue").select("id", { count: "exact", head: true }).eq("status", "queued"),
      db.from("sms_gateway_queue").select("id", { count: "exact", head: true }).eq("status", "processing"),
      db.from("sms_gateway_queue").select("id", { count: "exact", head: true }).in("status", ["sent", "delivered"]).gte("sent_at", startOfDay),
      db.from("sms_gateway_queue").select("id", { count: "exact", head: true }).eq("status", "delivered").gte("delivered_at", startOfDay),
      db.from("sms_gateway_queue").select("id", { count: "exact", head: true }).eq("status", "failed").gte("failed_at", startOfDay),
    ]);
    setQueueHealth({
      queued: queuedRes.count ?? 0,
      processing: procRes.count ?? 0,
      sentToday: sentRes.count ?? 0,
      deliveredToday: delivRes.count ?? 0,
      failedToday: failRes.count ?? 0,
    });
  }, []);

  const refreshHealth = useCallback(async (manual = false) => {
    if (manual) setHealthRefreshing(true);
    try {
      await Promise.all([loadDevices(), loadQueueHealth()]);
      setHealthUpdatedAt(new Date());
      setNowMs(Date.now());
    } finally {
      if (manual) setHealthRefreshing(false);
    }
  }, [loadDevices, loadQueueHealth]);

  const loadRecent = useCallback(async () => {
    const { data } = await db
      .from("sms_gateway_queue")
      .select("id, recipient_phone, message_body, status, queued_at, sent_at, delivered_at, failed_at, error_message")
      .eq("category", "custom_sms")
      .order("queued_at", { ascending: false })
      .limit(15);
    setRecent(((data as QueueRow[]) || []));
    setRecentLoading(false);
  }, []);

  useEffect(() => {
    if (authState !== "admin") return;
    refreshHealth(false);
    loadRecent();
    const t = setInterval(() => refreshHealth(false), 15000);
    const clock = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(t);
      clearInterval(clock);
    };
  }, [authState, refreshHealth]);

  const hasPending = recent.some((r) => r.status === "queued" || r.status === "processing");
  useEffect(() => {
    if (authState !== "admin" || !hasPending) return;
    const t = setInterval(() => {
      loadRecent();
      refreshHealth(false);
    }, 5000);
    return () => clearInterval(t);
  }, [authState, hasPending, loadRecent, refreshHealth]);

  const selectedDevice = useMemo(() => {
    if (!devices || devices.length === 0) return null;
    if (selectedDeviceId) {
      const found = devices.find((d) => d.id === selectedDeviceId);
      if (found) return found;
    }
    return devices[0];
  }, [devices, selectedDeviceId]);
  const primaryHealth = deviceHealth(selectedDevice, nowMs);

  const onlineDevice = useMemo(() => {
    if (!devices) return undefined;
    const cutoff = Date.now() - 10 * 60 * 1000;
    return devices.find((d) => d.is_online && d.last_seen_at && new Date(d.last_seen_at).getTime() >= cutoff) ?? null;
  }, [devices]);

  const parsed = useMemo(() => parseRecipients(recipientsText), [recipientsText]);
  const smsInfo = useMemo(() => analyzeSms(message), [message]);
  const validCount = parsed.valid.length;
  const hasSignature = message.endsWith(SIGNATURE) || message.trimEnd().endsWith("- LeyHadhiya");
  const canSend = validCount > 0 && message.trim().length > 0 && !sending;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const { tokens } = extractPhoneTokens(text);
      if (tokens.length === 0) {
        toast({ variant: "destructive", title: "No numbers found", description: `No phone numbers were found in ${file.name}` });
        return;
      }
      setRecipientsText((prev) => {
        const base = prev.trim();
        return (base ? base + "\n" : "") + tokens.join("\n");
      });
      toast({ title: "Imported", description: `${tokens.length} entr${tokens.length === 1 ? "y" : "ies"} read from ${file.name}` });
    } catch {
      toast({ variant: "destructive", title: "Could not read file" });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const doSend = async () => {
    setConfirmOpen(false);
    if (!canSend) return;
    setSending(true);
    setBanner(null);
    try {
      const { data, error } = await supabase.functions.invoke("send-custom-sms", {
        body: { phones: parsed.tokens, message: message.trim() },
      });
      let payload: any = data;
      if (error) {
        try {
          const ctx = (error as any).context;
          if (ctx && typeof ctx.json === "function") payload = await ctx.json();
        } catch {
          /* ignore */
        }
      }
      if (error || !payload || payload.success !== true) {
        const msg = payload?.error || (error as any)?.message || "Could not queue SMS";
        setBanner({ ok: false, text: msg });
        toast({ variant: "destructive", title: "Send failed", description: msg });
      } else {
        const n = payload.queued_count ?? validCount;
        const offline = payload.gateway_online === false;
        const text = `Queued ${n} message${n === 1 ? "" : "s"} to LeyHadhiya Gateway${offline ? " · will send when the phone is online" : ""}`;
        setBanner({ ok: true, text });
        toast({ title: "Queued", description: text });
        setRecipientsText("");
        loadRecent();
        refreshHealth(false);
      }
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message || "Could not queue SMS" });
    } finally {
      setSending(false);
    }
  };

  const onSendClick = () => {
    if (!canSend) return;
    if (validCount > 1) setConfirmOpen(true);
    else doSend();
  };

  if (authState !== "admin") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="h-12 w-12 rounded-full border-4 border-primary border-t-transparent animate-spin" />
      </div>
    );
  }

  const handleRetryJob = async (jobId: string) => {
    setBusyJobId(jobId);
    try {
      const db = supabase as any;
      const { error } = await db
        .from("sms_gateway_queue")
        .update({ status: "queued", error_message: null, failed_at: null })
        .eq("id", jobId);
      if (error) throw error;
      toast({ title: "SMS re-queued", description: "Gateway will pick it up on the next poll." });
      await Promise.all([loadQueueHealth(), loadRecent()]);
    } catch (e: any) {
      toast({ variant: "destructive", title: "Retry failed", description: e?.message || "Could not re-queue SMS" });
    } finally {
      setBusyJobId(null);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    setBusyJobId(jobId);
    try {
      const db = supabase as any;
      const { error } = await db
        .from("sms_gateway_queue")
        .update({ status: "cancelled" })
        .eq("id", jobId);
      if (error) throw error;
      toast({ title: "SMS cancelled" });
      await Promise.all([loadQueueHealth(), loadRecent()]);
    } catch (e: any) {
      toast({ variant: "destructive", title: "Cancel failed", description: e?.message || "Could not cancel SMS" });
    } finally {
      setBusyJobId(null);
    }
  };

  const gatewayKnown = devices !== null;
  const isOnline = !!onlineDevice;

  const gatewayBadge = (
    <span
      className={cn(
        "hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border",
        !gatewayKnown
          ? "bg-muted text-muted-foreground border-border/60"
          : isOnline
            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20"
            : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20"
      )}
      title={isOnline ? `Gateway Online · ${onlineDevice?.name}` : "Gateway Offline"}
    >
      <span
        className={cn(
          "h-2 w-2 rounded-full shrink-0",
          !gatewayKnown ? "bg-muted-foreground/50" : isOnline ? "bg-emerald-500" : "bg-amber-500"
        )}
      />
      <span className="truncate max-w-[180px]">
        {!gatewayKnown
          ? "Checking gateway…"
          : isOnline
            ? `Online · ${onlineDevice?.name ?? "phone"}`
            : "Gateway Offline"}
      </span>
    </span>
  );

  return (
    <AdminShell
      activeSection="quick-sms"
      title="Quick SMS & Gateway"
      subtitle="LeyHadhiya SMS Gateway health, queue control & direct SMS"
      headerRight={gatewayBadge}
      gatewayOnline={gatewayKnown ? isOnline : null}
      gatewayDeviceName={onlineDevice?.name ?? selectedDevice?.name ?? null}
    >
      <div className="space-y-4">
        {prefillLabel && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#BE001C]/20 bg-[#BE001C]/5 px-4 py-2.5 text-xs font-semibold text-[#BE001C] dark:text-rose-300">
            <span>Direct SMS pre-filled for donor: <strong>{prefillLabel}</strong></span>
            <button type="button" onClick={() => setPrefillLabel(null)} className="opacity-70 hover:opacity-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] gap-5 items-start">
          <div className="space-y-4 min-w-0">
        {banner && (
          <div
            role="status"
            className={cn(
              "flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm font-semibold",
              banner.ok
                ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-rose-400"
            )}
          >
            {banner.ok ? <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" /> : <XCircle className="h-4 w-4 mt-0.5 shrink-0" />}
            <span className="flex-1 min-w-0 break-words">{banner.text}</span>
            <button onClick={() => setBanner(null)} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Gateway Status & Health */}
        <section className="flutter-card p-4 sm:p-5 space-y-3 overflow-hidden" aria-labelledby="qs-health">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Activity className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h2 id="qs-health" className="font-display font-extrabold text-base leading-tight">Gateway Status & Health</h2>
                <p className="text-[11px] font-semibold text-muted-foreground">
                  {healthUpdatedAt ? `Updated ${formatMvtHms(healthUpdatedAt)} MVT` : "Checking gateway…"}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                refreshHealth(true);
                loadRecent();
              }}
              disabled={healthRefreshing}
              className="rounded-full h-8 px-2.5 text-[11px] font-bold gap-1 shrink-0"
              aria-label="Refresh gateway status"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", healthRefreshing && "animate-spin")} />
              <span>Refresh</span>
            </Button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-extrabold whitespace-nowrap",
                devices === null ? "bg-muted text-muted-foreground" : healthBadgeClass(primaryHealth)
              )}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", devices === null ? "bg-muted-foreground/50" : healthDotClass(primaryHealth))} />
              {devices === null ? "Checking" : healthLabel(primaryHealth)}
            </span>
            <span className="text-[10px] font-semibold text-muted-foreground">Auto-refresh 15s</span>
          </div>

          {devices && devices.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5">
              {devices.map((d) => {
                const active = selectedDevice?.id === d.id;
                const h = deviceHealth(d, nowMs);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedDeviceId(d.id)}
                    className={cn(
                      "shrink-0 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold max-w-[70%]",
                      active ? "border-primary/40 bg-primary/10 text-foreground" : "border-border/70 text-muted-foreground"
                    )}
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", healthDotClass(h))} />
                    <span className="truncate">{d.name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {!devices ? (
            <div className="py-4 flex justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : !selectedDevice ? (
            <p className="text-xs font-semibold text-muted-foreground py-2">No gateway phone registered yet.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="rounded-2xl border border-border/60 bg-muted/30 px-2.5 py-2 min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <Smartphone className="h-3 w-3" /> Device
                </p>
                <p className="text-xs font-extrabold truncate mt-0.5">{selectedDevice.name || "Android Gateway"}</p>
                <p className="text-[10px] font-semibold text-muted-foreground truncate">{shortDeviceId(selectedDevice.id)}</p>
              </div>

              <div className="rounded-2xl border border-border/60 bg-muted/30 px-2.5 py-2 min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  {selectedDevice.is_charging === true ? <BatteryCharging className="h-3 w-3" /> : <Battery className="h-3 w-3" />}
                  Battery & Charging
                </p>
                <div className="flex items-baseline justify-between gap-1 mt-0.5">
                  <p className="text-xs font-extrabold">
                    {selectedDevice.battery_level == null ? "—" : `${batteryMeta(selectedDevice.battery_level).pct}%`}
                  </p>
                  <span className={cn("text-[10px] font-extrabold", batteryMeta(selectedDevice.battery_level).text)}>
                    {batteryMeta(selectedDevice.battery_level).label}
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-border/70 overflow-hidden">
                  <div
                    className={cn("h-full rounded-full", batteryMeta(selectedDevice.battery_level).bar)}
                    style={{ width: `${batteryMeta(selectedDevice.battery_level).pct}%` }}
                  />
                </div>
                <p className="mt-1 text-[10px] font-bold text-muted-foreground flex items-center gap-1 truncate">
                  {selectedDevice.is_charging === true ? (
                    <>
                      <Zap className="h-3 w-3 text-emerald-600 shrink-0" />
                      <span className="text-emerald-700 dark:text-emerald-300">Charging</span>
                    </>
                  ) : selectedDevice.is_charging === false ? (
                    <span>On Battery</span>
                  ) : (
                    <span>Level only</span>
                  )}
                </p>
              </div>

              <div className="rounded-2xl border border-border/60 bg-muted/30 px-2.5 py-2 min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <Signal className="h-3 w-3" /> SIM / Carrier
                </p>
                <p className="text-xs font-extrabold truncate mt-0.5">{selectedDevice.sim_carrier || "Unknown"}</p>
              </div>

              <div className="rounded-2xl border border-border/60 bg-muted/30 px-2.5 py-2 min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <Timer className="h-3 w-3" /> Pacing Speed
                </p>
                <p className="text-xs font-extrabold truncate mt-0.5">
                  {selectedDevice.pace_seconds ? `${selectedDevice.pace_seconds}s / SMS` : "—"}
                </p>
                {selectedDevice.pace_seconds ? (
                  <p className="text-[10px] font-semibold text-muted-foreground">
                    ~{Math.round(60 / selectedDevice.pace_seconds)}/min
                  </p>
                ) : null}
              </div>

              <div className="rounded-2xl border border-border/60 bg-muted/30 px-2.5 py-2 min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <Clock className="h-3 w-3" /> Last Heartbeat
                </p>
                <p className="text-xs font-extrabold truncate mt-0.5">{relativeAgo(selectedDevice.last_seen_at, nowMs)}</p>
                <p className="text-[10px] font-semibold text-muted-foreground truncate">{formatMvtClock(selectedDevice.last_seen_at)}</p>
              </div>

              <div className="rounded-2xl border border-border/60 bg-muted/30 px-2.5 py-2 min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <Radio className="h-3 w-3" /> Wake Mode
                </p>
                <p className="text-xs font-extrabold leading-snug mt-0.5">
                  {selectedDevice.fcm_ready ? "FCM Push Ready" : "Polling + Keepalive"}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-5 gap-1 pt-1">
            {[
              { label: "Queued", value: queueHealth?.queued, tone: "text-amber-700 dark:text-amber-300" },
              { label: "Sending", value: queueHealth?.processing, tone: "text-violet-700 dark:text-violet-300" },
              { label: "Sent Today", value: queueHealth?.sentToday, tone: "text-sky-700 dark:text-sky-300" },
              { label: "Delivered", value: queueHealth?.deliveredToday, tone: "text-emerald-700 dark:text-emerald-300" },
              { label: "Failed", value: queueHealth?.failedToday, tone: "text-rose-600 dark:text-rose-400" },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-border/60 bg-background px-0.5 py-1.5 text-center min-w-0">
                <p className={cn("text-sm font-extrabold leading-none", item.tone)}>{item.value ?? "–"}</p>
                <p className="mt-1 text-[9px] sm:text-[10px] font-bold text-muted-foreground leading-tight truncate">{item.label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Recipients */}
        <section className="flutter-card p-4 sm:p-5 space-y-3" aria-labelledby="qs-recipients">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Users className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 id="qs-recipients" className="font-display font-extrabold text-base leading-tight">Recipients</h2>
              <p className="text-xs text-muted-foreground">One number, a list, or a CSV file</p>
            </div>
          </div>

          <Textarea
            value={recipientsText}
            onChange={(e) => setRecipientsText(e.target.value)}
            placeholder="Type a number (e.g. 9799744) or paste comma / line-separated numbers"
            inputMode="tel"
            className="min-h-[110px] rounded-2xl text-base resize-y"
            aria-label="Recipient phone numbers"
          />

          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileRef.current?.click()}
              className="rounded-full h-9 px-3.5 text-xs font-bold gap-1.5"
            >
              <FileUp className="h-3.5 w-3.5" />
              Import CSV
            </Button>
            {recipientsText.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setRecipientsText("")}
                className="rounded-full h-9 px-3 text-xs font-bold gap-1 text-muted-foreground"
              >
                <X className="h-3.5 w-3.5" />
                Clear
              </Button>
            )}
          </div>

          {recipientsText.trim().length > 0 && (
            <div className="text-xs font-semibold flex items-center gap-2 flex-wrap">
              <span className={cn(validCount > 0 ? "text-foreground" : "text-rose-600")}>
                {validCount} valid number{validCount === 1 ? "" : "s"}
              </span>
              {(parsed.duplicates > 0 || parsed.invalid.length > 0) && (
                <button
                  type="button"
                  onClick={() => setShowDetails((v) => !v)}
                  className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-500/14 text-amber-700 dark:text-amber-300 text-[11px] font-bold"
                >
                  {[
                    parsed.duplicates > 0 ? `${parsed.duplicates} duplicate${parsed.duplicates === 1 ? "" : "s"} ignored` : null,
                    parsed.invalid.length > 0 ? `${parsed.invalid.length} invalid` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </button>
              )}
              {showDetails && parsed.invalid.length > 0 && (
                <p className="w-full text-[11px] text-muted-foreground break-words">
                  Invalid: {parsed.invalid.slice(0, 20).join(", ")}
                  {parsed.invalid.length > 20 ? " …" : ""}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Message */}
        <section className="flutter-card p-4 sm:p-5 space-y-3" aria-labelledby="qs-message">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <MessageSquare className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 id="qs-message" className="font-display font-extrabold text-base leading-tight">Message</h2>
              <p className="text-xs text-muted-foreground">Sent exactly as typed</p>
            </div>
          </div>

          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Type your message…"
            maxLength={1000}
            className="min-h-[130px] rounded-2xl text-base resize-y"
            aria-label="SMS message"
          />

          <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] font-semibold text-muted-foreground">
            <span>
              {message.length} chars · {smsInfo.segments || 1} SMS ({smsInfo.encoding}) · {smsInfo.units}/{smsInfo.limit}
            </span>
            <button
              type="button"
              disabled={hasSignature}
              onClick={() => setMessage((m) => (m.trimEnd() ? m.trimEnd() + SIGNATURE : "- LeyHadhiya"))}
              className={cn(
                "inline-flex items-center px-2.5 py-1 rounded-full border text-[11px] font-bold transition-colors",
                hasSignature
                  ? "border-border/60 text-muted-foreground/60"
                  : "border-primary/30 text-primary hover:bg-primary/10"
              )}
            >
              {hasSignature ? "✓ - LeyHadhiya" : "+ LeyHadhiya"}
            </button>
          </div>
        </section>

        {/* Send */}
        <Button
          onClick={onSendClick}
          disabled={!canSend}
          className="w-full h-12 rounded-2xl text-sm font-extrabold gap-2"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {sending ? "Queueing…" : validCount > 1 ? `Send to ${validCount} numbers` : "Send SMS"}
        </Button>

          </div>
          <div className="space-y-4 min-w-0 xl:sticky xl:top-20">
        {/* Recent */}
        <section className="flutter-card p-4 sm:p-5 space-y-3" aria-labelledby="qs-recent">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Clock className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h2 id="qs-recent" className="font-display font-extrabold text-base leading-tight">Recent Quick SMS</h2>
                <p className="text-xs text-muted-foreground">
                  Last 15 sent from this page{hasPending ? " · auto-refreshing" : ""}
                </p>
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                loadRecent();
                loadDevices();
              }}
              className="rounded-full h-9 px-3 text-xs font-bold gap-1.5"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", recentLoading && "animate-spin")} />
              Refresh
            </Button>
          </div>

          {recentLoading ? (
            <div className="py-6 flex justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : recent.length === 0 ? (
            <div className="py-6 text-center text-xs font-semibold text-muted-foreground flex flex-col items-center gap-2">
              <Smartphone className="h-6 w-6 opacity-50" />
              No Quick SMS sent yet
            </div>
          ) : (
            <ul className="divide-y divide-border/50">
              {recent.map((r) => (
                <li key={r.id} className="py-2.5 flex items-start gap-3 min-w-0">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold truncate">{r.recipient_phone}</p>
                    <p className="text-xs text-muted-foreground truncate">{r.message_body.replace(/\s+/g, " ")}</p>
                    {r.status === "failed" && r.error_message && (
                      <p className="text-[11px] text-rose-600 truncate">{r.error_message}</p>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide", statusClasses(r.status))}>
                      {r.status}
                    </span>
                    <span className="text-[10px] font-semibold text-muted-foreground whitespace-nowrap">
                      {formatMvt(r.delivered_at || r.sent_at || r.failed_at || r.queued_at)}
                    </span>
                    <div className="flex items-center gap-1 mt-0.5">
                      {r.status === "failed" && (
                        <button
                          type="button"
                          disabled={busyJobId === r.id}
                          onClick={() => handleRetryJob(r.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border border-border/60 bg-background hover:bg-muted text-foreground transition-colors"
                          title="Retry failed SMS"
                        >
                          <RotateCcw className="h-2.5 w-2.5" />
                          Retry
                        </button>
                      )}
                      {r.status === "queued" && (
                        <button
                          type="button"
                          disabled={busyJobId === r.id}
                          onClick={() => handleCancelJob(r.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/15 text-rose-600 dark:text-rose-300 transition-colors"
                          title="Cancel queued SMS"
                        >
                          <Ban className="h-2.5 w-2.5" />
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
          </div>
        </div>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="rounded-3xl max-w-[calc(100vw-2rem)] sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Send to {validCount} numbers?</AlertDialogTitle>
            <AlertDialogDescription>
              Send this message to {validCount} numbers via LeyHadhiya Gateway?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={doSend} className="rounded-full">Send</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminShell>
  );
}
