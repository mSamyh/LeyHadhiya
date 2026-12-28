import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AdminShell } from "@/components/admin/AdminShell";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { ListPagination, usePagedItems } from "@/components/ListPagination";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Clock,
  History,
  Loader2,
  MapPin,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Shield,
  Users,
  X,
  XCircle,
  AlertTriangle,
  Droplet,
  UserPlus,
} from "lucide-react";

interface SmsProfile {
  id: string;
  full_name: string | null;
  phone: string | null;
  blood_group: string | null;
  user_type: string | null;
  is_donor: boolean | null;
  availability_status: string | null;
  atoll: string | null;
  island: string | null;
  district: string | null;
  notification_preferences: Record<string, unknown> | null;
  unavailable_reason?: string | null;
  last_donation_date?: string | null;
  reserved_until?: string | null;
}

interface SmsLogRow {
  id: string;
  batch_id: string | null;
  recipient_phone: string;
  recipient_name: string | null;
  message_body: string;
  status: string;
  blood_request_id: string | null;
  created_at: string | null;
  sent_at: string | null;
  error_message: string | null;
}

type DonorGroup = "all" | "donors" | "non_donors" | "none";
type StatusKey = "available" | "unavailable" | "cooldown";

const BLOOD_GROUPS = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const STATUS_OPTIONS: { key: StatusKey; label: string }[] = [
  { key: "available", label: "Available" },
  { key: "unavailable", label: "Unavailable" },
  { key: "cooldown", label: "On Cooldown / Reserved" },
];
const DONOR_GROUPS: { key: DonorGroup; label: string; hint: string }[] = [
  { key: "all", label: "All Users", hint: "Everyone with a profile" },
  { key: "donors", label: "Registered Donors", hint: "Donor accounts" },
  { key: "non_donors", label: "Non-Donor Accounts", hint: "Receivers only" },
  { key: "none", label: "Only Selected People", hint: "Skip group filters" },
];

const TEMPLATES: { label: string; text: string }[] = [
  {
    label: "Unavailable Donor Reminder",
    text: "Hi from LeyHadhiya! Your donor status is set to Unavailable. If you're able to donate again, please update your status at leyhadhiya.com. Thank you!",
  },
  {
    label: "Urgent Blood Appeal",
    text: "URGENT: Blood needed! A patient urgently needs blood donors. If you are able to donate, please check leyhadhiya.com or contact us. Thank you for saving lives!",
  },
  {
    label: "Donation Drive / Update",
    text: "Hi from LeyHadhiya! A blood donation drive is coming up. Your donation can save up to 3 lives. Visit leyhadhiya.com for details. Thank you!",
  },
];

const MAX_RECIPIENTS = 500;

/** Maldives (UTC+5) calendar date as YYYY-MM-DD. */
export function maldivesToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function daysBetweenDates(fromDate: string, toDate: string): number {
  const a = Date.parse(fromDate.slice(0, 10) + "T00:00:00Z");
  const b = Date.parse(toDate.slice(0, 10) + "T00:00:00Z");
  return Math.round((b - a) / 86_400_000);
}

/**
 * The "Unavailable Donor Reminder" check-up SMS asks unavailable / reserved donors to
 * update their status if they can donate again. Mirrors broadcast-sms detection.
 */
export function isCheckupReminderMessage(message: string): boolean {
  const n = message
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc\u0060]/g, "'")
    .replace(/\s+/g, " ");
  return n.includes("able to donate again") && n.includes("update your status");
}

/**
 * Why a donor is excluded from a check-up SMS (mirrors broadcast-sms):
 * - cooldown_90: donated fewer than 90 days ago, or flagged donation_cooldown.
 * - reserved_not_due: reserved and reserved_until is today or later (a month reservation
 *   is stored as the last day of that month).
 */
export function checkupExclusion(
  p: SmsProfile,
  today: string = maldivesToday()
): "cooldown_90" | "reserved_not_due" | null {
  const status = p.availability_status;
  if (status !== "unavailable" && status !== "reserved") return null;
  if (p.last_donation_date && daysBetweenDates(p.last_donation_date, today) < 90) return "cooldown_90";
  if (p.unavailable_reason === "donation_cooldown") return "cooldown_90";
  if (status === "reserved" && p.reserved_until && p.reserved_until.slice(0, 10) >= today) return "reserved_not_due";
  return null;
}

/** Mirrors normalizeMaldivesE164 in the broadcast-sms Edge Function. */
export function normalizeMaldivesPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = String(raw).replace(/\D/g, "");
  if (digits.startsWith("00960")) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("960")) {
    const local = digits.slice(3);
    return /^[79]\d{6}$/.test(local) ? "+960" + local : null;
  }
  if (digits.length === 7 && /^[79]\d{6}$/.test(digits)) return "+960" + digits;
  return null;
}

function formatPhone(e164: string | null, raw?: string | null) {
  if (!e164) return raw || "No phone";
  const local = e164.replace("+960", "");
  return `+960 ${local.slice(0, 3)} ${local.slice(3)}`;
}

function maskPhone(e164: string | null, raw?: string | null) {
  if (!e164) return raw ? "Invalid number" : "No phone";
  const local = e164.replace("+960", "");
  return `+960 ${local.slice(0, 2)}• ••${local.slice(5)}`;
}

function isDonorProfile(p: SmsProfile) {
  return p.is_donor === true || p.user_type === "donor" || p.user_type === "both";
}

function statusKeyOf(p: SmsProfile): StatusKey {
  const s = p.availability_status;
  if (s === "available") return "available";
  if (s === "unavailable") return "unavailable";
  if (s === "reserved" || s === "available_soon" || s === "cooldown") return "cooldown";
  return "unavailable";
}

function statusLabel(p: SmsProfile) {
  const s = p.availability_status;
  if (s === "available") return "Available";
  if (s === "reserved") return "Reserved";
  if (s === "available_soon") return "Cooldown";
  return "Unavailable";
}

function statusTone(p: SmsProfile) {
  const k = statusKeyOf(p);
  if (k === "available") return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  if (k === "cooldown") return "bg-amber-500/12 text-amber-700 dark:text-amber-300";
  return "bg-rose-500/12 text-rose-600 dark:text-rose-400";
}

function locationOf(p: SmsProfile) {
  if (p.atoll && p.island) return `${p.atoll} - ${p.island}`;
  return p.district || p.island || p.atoll || "";
}

function isOptedOut(p: SmsProfile) {
  const prefs = p.notification_preferences;
  return !!prefs && typeof prefs === "object" && (prefs as any).sms_opt_out === true;
}

// GSM 03.38 character set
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
  if (!gsm) units = text.length; // UTF-16 code units
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  const segments = units === 0 ? 0 : units <= single ? 1 : Math.ceil(units / multi);
  const limit = segments <= 1 ? single : segments * multi;
  return { encoding: gsm ? "GSM-7" : "Unicode", units, segments, limit, chars: text.length };
}

function timeAgo(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Indian/Maldives" });
}

interface HistoryGroup {
  key: string;
  message: string;
  at: string | null;
  total: number;
  sent: number;
  failed: number;
  pending: number;
  delivered: number;
  kind: "broadcast" | "request";
}

const Pill = ({
  active,
  onClick,
  children,
  className,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    className={cn(
      "min-h-[44px] px-4 rounded-full text-sm font-bold border transition-colors inline-flex items-center justify-center gap-1.5",
      active
        ? "bg-primary text-primary-foreground border-primary shadow-sm"
        : "bg-card text-foreground border-border/70 hover:bg-muted/60",
      className
    )}
  >
    {children}
  </button>
);

const AdminSmsBroadcast = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const [authState, setAuthState] = useState<"loading" | "admin" | "denied">("loading");
  const [profiles, setProfiles] = useState<SmsProfile[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(true);

  // Targeting
  const [donorGroup, setDonorGroup] = useState<DonorGroup>("donors");
  const [bloodSel, setBloodSel] = useState<string[]>([]);
  const [statusSel, setStatusSel] = useState<StatusKey[]>([]);
  const [atollSel, setAtollSel] = useState<string>("all");
  const [islandSel, setIslandSel] = useState<string>("all");
  const [picked, setPicked] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [previewOpen, setPreviewOpen] = useState(false);

  // Composer
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; sent: number; failed: number; text: string } | null>(null);

  // History
  const [history, setHistory] = useState<HistoryGroup[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const historyTopRef = useRef<HTMLDivElement>(null);
  const previewTopRef = useRef<HTMLDivElement>(null);
  const {
    page: historyPage,
    setPage: setHistoryPage,
    pageItems: pagedHistory,
  } = usePagedItems(history, 10);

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

  const loadProfiles = useCallback(async () => {
    setLoadingProfiles(true);
    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, phone, blood_group, user_type, is_donor, availability_status, atoll, island, district, notification_preferences, unavailable_reason, last_donation_date, reserved_until")
      .order("full_name");
    if (error) {
      toast({ variant: "destructive", title: "Could not load users", description: error.message });
    }
    setProfiles(((data as any[]) || []) as SmsProfile[]);
    setLoadingProfiles(false);
  }, [toast]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    const { data } = await supabase
      .from("sms_logs")
      .select("id, batch_id, recipient_phone, recipient_name, message_body, status, blood_request_id, created_at, sent_at, error_message")
      .order("created_at", { ascending: false })
      .limit(5000);
    const rows = ((data as any[]) || []) as SmsLogRow[];
    const map = new Map<string, HistoryGroup>();
    for (const r of rows) {
      const t = r.created_at ? new Date(r.created_at).getTime() : 0;
      const bucket = Math.floor(t / (3 * 60 * 1000)); // group legacy per-recipient rows sent within ~3 min
      const key = r.batch_id ? `b:${r.batch_id}` : `m:${r.message_body}|${bucket}`;
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          message: r.message_body,
          at: r.created_at,
          total: 0,
          sent: 0,
          failed: 0,
          pending: 0,
          delivered: 0,
          kind: r.blood_request_id ? "request" : "broadcast",
        };
        map.set(key, g);
      }
      g.total++;
      if (r.status === "delivered") g.delivered++;
      else if (r.status === "sent") g.sent++;
      else if (r.status === "failed") g.failed++;
      else g.pending++;
    }
    setHistory(Array.from(map.values()));
    setHistoryLoading(false);
  }, []);

  useEffect(() => {
    if (authState !== "admin") return;
    loadProfiles();
    loadHistory();
  }, [authState, loadProfiles, loadHistory]);

  const atolls = useMemo(() => Array.from(new Set(profiles.map((p) => p.atoll).filter(Boolean) as string[])).sort(), [profiles]);
  const islands = useMemo(
    () =>
      Array.from(
        new Set(
          profiles
            .filter((p) => atollSel === "all" || p.atoll === atollSel)
            .map((p) => p.island)
            .filter(Boolean) as string[]
        )
      ).sort(),
    [profiles, atollSel]
  );

  // Group-filter matches (before phone validation / exclusions)
  const groupMatches = useMemo(() => {
    if (donorGroup === "none") return [] as SmsProfile[];
    return profiles.filter((p) => {
      if (donorGroup === "donors" && !isDonorProfile(p)) return false;
      if (donorGroup === "non_donors" && isDonorProfile(p)) return false;
      if (bloodSel.length > 0 && !bloodSel.includes(p.blood_group || "")) return false;
      if (statusSel.length > 0 && !statusSel.includes(statusKeyOf(p))) return false;
      if (atollSel !== "all" && p.atoll !== atollSel) return false;
      if (islandSel !== "all" && p.island !== islandSel) return false;
      return true;
    });
  }, [profiles, donorGroup, bloodSel, statusSel, atollSel, islandSel]);

  const pickedProfiles = useMemo(() => picked.map((id) => profiles.find((p) => p.id === id)).filter(Boolean) as SmsProfile[], [picked, profiles]);

  // Check-up reminder: exclude donors in their 90-day waiting period and reserved donors
  // whose reserved date/month has not passed yet.
  const checkupMode = useMemo(() => isCheckupReminderMessage(message), [message]);

  // Union of group matches + individually picked people, deduplicated by id then by phone
  const { audience, checkupSkippedCooldown, checkupSkippedReserved } = useMemo(() => {
    const byId = new Map<string, SmsProfile>();
    for (const p of groupMatches) byId.set(p.id, p);
    for (const p of pickedProfiles) byId.set(p.id, p);
    let list = Array.from(byId.values());
    let checkupSkippedCooldown = 0;
    let checkupSkippedReserved = 0;
    if (checkupMode) {
      const today = maldivesToday();
      list = list.filter((p) => {
        const reason = checkupExclusion(p, today);
        if (reason === "cooldown_90") {
          checkupSkippedCooldown++;
          return false;
        }
        if (reason === "reserved_not_due") {
          checkupSkippedReserved++;
          return false;
        }
        return true;
      });
    }
    return { audience: list, checkupSkippedCooldown, checkupSkippedReserved };
  }, [groupMatches, pickedProfiles, checkupMode]);

  const { ready, invalidCount, optedOutCount, duplicateCount } = useMemo(() => {
    const seen = new Set<string>();
    const ready: (SmsProfile & { e164: string })[] = [];
    let invalidCount = 0;
    let optedOutCount = 0;
    let duplicateCount = 0;
    for (const p of audience) {
      const e164 = normalizeMaldivesPhone(p.phone);
      if (!e164) {
        invalidCount++;
        continue;
      }
      if (isOptedOut(p)) {
        optedOutCount++;
        continue;
      }
      if (seen.has(e164)) {
        duplicateCount++;
        continue;
      }
      seen.add(e164);
      ready.push({ ...p, e164 });
    }
    return { ready, invalidCount, optedOutCount, duplicateCount };
  }, [audience]);

  const previewResetKey = [donorGroup, bloodSel.join(","), statusSel.join(","), atollSel, islandSel, picked.join(","), ready.length].join("|");
  const {
    page: previewPage,
    setPage: setPreviewPage,
    pageItems: pagedReady,
  } = usePagedItems(ready, 12, previewResetKey);

  const finalRecipients = useMemo(() => ready.filter((p) => !excluded.has(p.id)), [ready, excluded]);
  const recipientCount = finalRecipients.length;

  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [] as SmsProfile[];
    const qDigits = q.replace(/\D/g, "");
    return profiles
      .filter((p) => {
        const hay = [p.full_name, p.blood_group, p.island, p.atoll, p.district].filter(Boolean).join(" ").toLowerCase();
        if (hay.includes(q)) return true;
        if (qDigits.length >= 2 && (p.phone || "").replace(/\D/g, "").includes(qDigits)) return true;
        return false;
      })
      .slice(0, 8);
  }, [profiles, search]);

  const smsInfo = useMemo(() => analyzeSms(message), [message]);

  const targetingSummary = useMemo(() => {
    const parts: string[] = [];
    if (donorGroup !== "none") {
      parts.push(DONOR_GROUPS.find((g) => g.key === donorGroup)?.label || "");
      parts.push(bloodSel.length ? `Blood: ${bloodSel.join(", ")}` : "All blood groups");
      parts.push(statusSel.length ? `Status: ${statusSel.map((s) => STATUS_OPTIONS.find((o) => o.key === s)?.label).join(", ")}` : "All statuses");
      if (atollSel !== "all") parts.push(`Atoll: ${atollSel}`);
      if (islandSel !== "all") parts.push(`Island: ${islandSel}`);
    }
    if (pickedProfiles.length) parts.push(`${pickedProfiles.length} individually selected`);
    if (excluded.size) parts.push(`${ready.filter((p) => excluded.has(p.id)).length} unchecked in preview`);
    return parts.filter(Boolean);
  }, [donorGroup, bloodSel, statusSel, atollSel, islandSel, pickedProfiles, excluded, ready]);

  const toggleIn = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const togglePick = (id: string) => {
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setExcluded((prev) => {
      if (!prev.has(id)) return prev;
      const n = new Set(prev);
      n.delete(id);
      return n;
    });
  };

  const toggleExclude = (id: string) =>
    setExcluded((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const resetTargeting = () => {
    setDonorGroup("donors");
    setBloodSel([]);
    setStatusSel([]);
    setAtollSel("all");
    setIslandSel("all");
    setPicked([]);
    setExcluded(new Set());
    setSearch("");
  };

  const canSend = recipientCount > 0 && message.trim().length > 0 && !sending && recipientCount <= MAX_RECIPIENTS;

  const handleSend = async () => {
    setConfirmOpen(false);
    if (!canSend) return;
    setSending(true);
    setResult(null);
    const ids = finalRecipients.map((p) => p.id);
    try {
      const { data, error } = await supabase.functions.invoke("broadcast-sms", {
        body: { message: message.trim(), user_ids: ids, checkup: isCheckupReminderMessage(message) },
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
      if (error || !payload || payload.success === false) {
        const msg = payload?.error || (error as any)?.message || "Broadcast failed";
        setResult({ ok: false, sent: payload?.sentCount ?? 0, failed: payload?.failedCount ?? ids.length, text: msg });
        toast({ variant: "destructive", title: "Broadcast failed", description: msg });
      } else {
        const sent = payload.sentCount ?? 0;
        const failed = payload.failedCount ?? 0;
        setResult({
          ok: true,
          sent,
          failed,
          text: sent === 0 ? payload.message || "No eligible recipients" : `Broadcast sent to ${sent} recipient${sent === 1 ? "" : "s"}`,
        });
        toast({ title: "Broadcast complete", description: `Sent: ${sent} · Failed: ${failed}` });
        loadHistory();
      }
    } catch (e: any) {
      setResult({ ok: false, sent: 0, failed: ids.length, text: e?.message || "Broadcast failed" });
    } finally {
      setSending(false);
    }
  };

  if (authState !== "admin") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="h-12 w-12 rounded-full border-4 border-primary border-t-transparent animate-spin" />
      </div>
    );
  }

  return (
    <AdminShell
      activeSection="sms"
      title="SMS Broadcast"
      subtitle="Segmented donor campaigns & wellness check reminders"
    >
      <div className="pb-[calc(7.5rem+env(safe-area-inset-bottom))] lg:pb-6">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 lg:gap-5 items-start">
          {/* LEFT: Audience */}
          <section className="flutter-card p-4 sm:p-5 space-y-5 min-w-0" aria-labelledby="audience-heading">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-10 w-10 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Users className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2 id="audience-heading" className="font-display font-extrabold text-base leading-tight">To: Recipients</h2>
                  <p className="text-xs text-muted-foreground">Pick groups, or add specific people</p>
                </div>
              </div>
              <Button variant="ghost" size="sm" onClick={resetTargeting} className="rounded-full text-xs font-bold h-10 px-3">
                Reset
              </Button>
            </div>

            {/* Donor groups */}
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">1 · Donor group</p>
              <div className="grid grid-cols-2 gap-2">
                {DONOR_GROUPS.map((g) => {
                  const active = donorGroup === g.key;
                  return (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() => setDonorGroup(g.key)}
                      aria-pressed={active}
                      className={cn(
                        "min-h-[52px] rounded-2xl border px-3 py-2 text-left transition-colors",
                        active ? "border-primary bg-primary/8 ring-1 ring-primary/40" : "border-border/70 bg-card hover:bg-muted/50"
                      )}
                    >
                      <span className={cn("block text-sm font-bold leading-tight", active && "text-primary")}>{g.label}</span>
                      <span className="block text-[11px] text-muted-foreground mt-0.5">{g.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {donorGroup !== "none" && (
              <>
                {/* Blood groups */}
                <div className="space-y-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Droplet className="h-3.5 w-3.5" /> 2 · Blood group
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Pill active={bloodSel.length === 0} onClick={() => setBloodSel([])}>All</Pill>
                    {BLOOD_GROUPS.map((bg) => (
                      <Pill key={bg} active={bloodSel.includes(bg)} onClick={() => setBloodSel((s) => toggleIn(s, bg))} className="min-w-[52px]">
                        {bg}
                      </Pill>
                    ))}
                  </div>
                </div>

                {/* Status */}
                <div className="space-y-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" /> 3 · Profile status
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Pill active={statusSel.length === 0} onClick={() => setStatusSel([])}>All</Pill>
                    {STATUS_OPTIONS.map((s) => (
                      <Pill key={s.key} active={statusSel.includes(s.key)} onClick={() => setStatusSel((v) => toggleIn(v, s.key))}>
                        {s.label}
                      </Pill>
                    ))}
                  </div>
                  {checkupMode && (
                    <p className="text-[11px] text-muted-foreground leading-snug" data-testid="checkup-exclusion-note">
                      Check-up reminder: donors still in their 90-day waiting period after donating, and reserved donors whose reserved date or month has not passed yet, are automatically excluded.
                      {(checkupSkippedCooldown > 0 || checkupSkippedReserved > 0) && (
                        <span className="font-bold text-foreground">
                          {" "}Excluded now: {checkupSkippedCooldown} in 90-day waiting period, {checkupSkippedReserved} reserved (not yet due).
                        </span>
                      )}
                    </p>
                  )}
                </div>

                {/* Location */}
                <div className="space-y-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" /> Location (optional)
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <Select
                      value={atollSel}
                      onValueChange={(v) => {
                        setAtollSel(v);
                        setIslandSel("all");
                      }}
                    >
                      <SelectTrigger className="h-11 rounded-2xl" aria-label="Atoll filter">
                        <SelectValue placeholder="All atolls" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All atolls</SelectItem>
                        {atolls.map((a) => (
                          <SelectItem key={a} value={a}>{a}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={islandSel} onValueChange={setIslandSel}>
                      <SelectTrigger className="h-11 rounded-2xl" aria-label="Island filter">
                        <SelectValue placeholder="All islands" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All islands</SelectItem>
                        {islands.map((i) => (
                          <SelectItem key={i} value={i}>{i}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </>
            )}

            {/* Individuals */}
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <UserPlus className="h-3.5 w-3.5" /> {donorGroup === "none" ? "2" : "4"} · Individual users
              </p>
              {pickedProfiles.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {pickedProfiles.map((p) => (
                    <span key={p.id} className="inline-flex items-center gap-1.5 pl-3 pr-1 py-1 rounded-full bg-primary/10 text-primary text-xs font-bold max-w-full">
                      <span className="truncate max-w-[160px]">{p.full_name || "Unnamed"}</span>
                      {p.blood_group && <span className="opacity-80">{p.blood_group}</span>}
                      <button
                        type="button"
                        onClick={() => togglePick(p.id)}
                        aria-label={`Remove ${p.full_name || "recipient"}`}
                        className="h-8 w-8 rounded-full inline-flex items-center justify-center hover:bg-primary/15"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, phone, blood group, island"
                  className="flutter-input pl-10"
                  aria-label="Search individual users"
                />
              </div>
              {search.trim() && (
                <div className="rounded-2xl border border-border/70 divide-y divide-border/60 overflow-hidden">
                  {searchResults.length === 0 ? (
                    <p className="px-3 py-3 text-sm text-muted-foreground">No users match "{search.trim()}"</p>
                  ) : (
                    searchResults.map((p) => {
                      const isPicked = picked.includes(p.id);
                      const e164 = normalizeMaldivesPhone(p.phone);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => togglePick(p.id)}
                          className={cn("w-full min-h-[52px] flex items-center gap-3 px-3 py-2 text-left hover:bg-muted/50", isPicked && "bg-primary/6")}
                        >
                          <div className="h-9 w-9 rounded-full bg-primary/10 text-primary font-bold text-sm flex items-center justify-center shrink-0">
                            {(p.full_name || "?").charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold truncate">{p.full_name || "Unnamed"}</p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {formatPhone(e164, p.phone)}
                              {locationOf(p) ? ` · ${locationOf(p)}` : ""}
                            </p>
                          </div>
                          {p.blood_group && (
                            <Badge variant="secondary" className="rounded-full text-[11px] font-extrabold shrink-0">{p.blood_group}</Badge>
                          )}
                          <span className={cn("text-[11px] font-bold shrink-0", isPicked ? "text-primary" : "text-muted-foreground")}>
                            {isPicked ? "Added" : "Add"}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Live recipient preview */}
            <div className="rounded-[20px] bg-primary/6 border border-primary/15 p-3.5 space-y-3" data-testid="recipient-summary">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-2xl font-display font-extrabold tabular-nums leading-none" data-testid="recipient-count">
                    {loadingProfiles ? "…" : recipientCount}
                    <span className="text-sm font-bold text-muted-foreground ml-1.5">
                      recipient{recipientCount === 1 ? "" : "s"} ready
                    </span>
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1.5 truncate">{targetingSummary.join(" · ") || "No audience selected"}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPreviewOpen((v) => !v)}
                  className="rounded-full h-10 px-3 text-xs font-bold shrink-0"
                  aria-expanded={previewOpen}
                >
                  Preview recipients
                  <ChevronDown className={cn("h-3.5 w-3.5 ml-1 transition-transform", previewOpen && "rotate-180")} />
                </Button>
              </div>
              {(invalidCount > 0 || optedOutCount > 0 || duplicateCount > 0 || recipientCount > MAX_RECIPIENTS) && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold">
                  {[
                    invalidCount > 0 ? `${invalidCount} without a valid Maldives mobile skipped` : "",
                    optedOutCount > 0 ? `${optedOutCount} opted out of SMS skipped` : "",
                    duplicateCount > 0 ? `${duplicateCount} duplicate number${duplicateCount === 1 ? "" : "s"} merged` : "",
                    recipientCount > MAX_RECIPIENTS ? `Max ${MAX_RECIPIENTS} recipients per broadcast` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              {previewOpen && (
                <div ref={previewTopRef} className="scroll-mt-24 rounded-2xl bg-card border border-border/60 divide-y divide-border/50">
                  {ready.length === 0 ? (
                    <p className="px-3 py-4 text-sm text-muted-foreground text-center">No recipients match yet.</p>
                  ) : (
                    pagedReady.map((p) => {
                      const off = excluded.has(p.id);
                      return (
                        <label key={p.id} className={cn("flex items-center gap-3 px-3 py-2 min-h-[52px] cursor-pointer", off && "opacity-50")}>
                          <Checkbox checked={!off} onCheckedChange={() => toggleExclude(p.id)} aria-label={`Include ${p.full_name || "recipient"}`} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className={cn("text-sm font-bold truncate min-w-0", off && "line-through")}>{p.full_name || "Unnamed"}</p>
                              {p.blood_group && <Badge variant="secondary" className="rounded-full text-[10.5px] font-extrabold shrink-0 px-1.5">{p.blood_group}</Badge>}
                            </div>
                            <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                              <p className="text-[11px] text-muted-foreground truncate min-w-0">
                                {maskPhone(p.e164)}
                                {locationOf(p) ? ` · ${locationOf(p)}` : ""}
                              </p>
                              <span className={cn("px-1.5 py-0.5 rounded-full text-[10px] font-extrabold shrink-0", statusTone(p))}>{statusLabel(p)}</span>
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              )}
              {previewOpen && ready.length > 12 && (
                <ListPagination
                  page={previewPage}
                  pageSize={12}
                  totalItems={ready.length}
                  onPageChange={setPreviewPage}
                  scrollTargetRef={previewTopRef}
                />
              )}
              {excluded.size > 0 && (
                <button type="button" onClick={() => setExcluded(new Set())} className="text-[11px] font-bold text-primary underline-offset-2 hover:underline">
                  Re-include all unchecked
                </button>
              )}
            </div>
          </section>

          {/* RIGHT: Composer */}
          <div className="space-y-4 lg:space-y-5 min-w-0">
            <section className="flutter-card p-4 sm:p-5 space-y-4" aria-labelledby="composer-heading">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Send className="h-5 w-5" />
                </div>
                <div>
                  <h2 id="composer-heading" className="font-display font-extrabold text-base leading-tight">Message</h2>
                  <p className="text-xs text-muted-foreground">Write your SMS or start from a template</p>
                </div>
              </div>

              <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.label}
                    type="button"
                    onClick={() => setMessage(t.text)}
                    className={cn(
                      "shrink-0 min-h-[44px] px-3.5 rounded-full border text-xs font-bold transition-colors",
                      message === t.text ? "border-primary bg-primary/10 text-primary" : "border-border/70 bg-card hover:bg-muted/60"
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <Textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Type your SMS message…"
                rows={6}
                maxLength={1000}
                className="rounded-2xl bg-[hsl(var(--surface-2))] border-transparent focus-visible:border-primary/40 focus-visible:bg-card focus-visible:ring-0 text-[15px] leading-relaxed resize-none min-h-[150px]"
                aria-label="SMS message"
              />
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-muted-foreground">
                <span data-testid="sms-counter">
                  {smsInfo.segments || 1} SMS · {smsInfo.units}/{smsInfo.segments <= 1 ? (smsInfo.encoding === "GSM-7" ? 160 : 70) : smsInfo.limit} chars
                </span>
                <span className={cn("px-2 py-0.5 rounded-full", smsInfo.encoding === "Unicode" ? "bg-amber-500/12 text-amber-700 dark:text-amber-300" : "bg-muted")}>
                  {smsInfo.encoding}
                  {smsInfo.encoding === "Unicode" ? " · 70/segment" : ""}
                </span>
              </div>

              {result && (
                <div
                  role="status"
                  className={cn(
                    "rounded-2xl border p-3.5 flex items-start gap-3",
                    result.ok ? "border-emerald-500/25 bg-emerald-500/8" : "border-rose-500/25 bg-rose-500/8"
                  )}
                >
                  {result.ok ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold">Sent: {result.sent} · Failed: {result.failed}</p>
                    <p className="text-xs text-muted-foreground mt-0.5 break-words">{result.text}</p>
                  </div>
                </div>
              )}
              {sending && (
                <div className="rounded-2xl border border-primary/20 bg-primary/6 p-3.5 flex items-center gap-3">
                  <Loader2 className="h-5 w-5 text-primary animate-spin" />
                  <p className="text-sm font-bold">Sending to {recipientCount} recipient{recipientCount === 1 ? "" : "s"}…</p>
                </div>
              )}

              <Button
                onClick={() => setConfirmOpen(true)}
                disabled={!canSend}
                className="w-full h-13 min-h-[52px] rounded-2xl text-[15px] font-extrabold gap-2 shadow-glow-primary"
                data-testid="send-broadcast"
              >
                {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
                Send Broadcast to {recipientCount} Recipient{recipientCount === 1 ? "" : "s"}
              </Button>
              {!message.trim() && recipientCount > 0 && (
                <p className="text-[11px] text-muted-foreground text-center -mt-2">Write a message to enable sending.</p>
              )}
            </section>

            {/* History */}
            <section className="flutter-card p-4 sm:p-5 space-y-3" aria-labelledby="history-heading">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="h-10 w-10 rounded-2xl bg-muted text-foreground flex items-center justify-center shrink-0">
                    <History className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 id="history-heading" className="font-display font-extrabold text-base leading-tight">Recent SMS Activity</h2>
                    <p className="text-xs text-muted-foreground">Broadcasts & alerts from SMS logs</p>
                  </div>
                </div>
                <Button variant="ghost" size="icon" onClick={loadHistory} className="h-10 w-10 rounded-full" aria-label="Refresh history">
                  <RefreshCw className={cn("h-4 w-4", historyLoading && "animate-spin")} />
                </Button>
              </div>
              {historyLoading ? (
                <div className="space-y-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-16 rounded-2xl skeleton-shimmer" />
                  ))}
                </div>
              ) : history.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">No SMS activity yet.</p>
              ) : (
                <>
                <div ref={historyTopRef} className="scroll-mt-24" />
                <ul className="divide-y divide-border/50">
                  {pagedHistory.map((h) => {
                    const okCount = h.sent + h.delivered;
                    const tone =
                      h.failed > 0 && okCount === 0
                        ? "bg-rose-500/12 text-rose-600 dark:text-rose-400"
                        : h.failed > 0
                        ? "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                        : h.pending > 0 && okCount === 0
                        ? "bg-muted text-muted-foreground"
                        : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
                    const label =
                      h.failed > 0 && okCount === 0
                        ? "Failed"
                        : h.failed > 0
                        ? "Partial"
                        : h.pending > 0 && okCount === 0
                        ? "Pending"
                        : h.delivered > 0 && h.sent === 0
                        ? "Delivered"
                        : "Sent";
                    return (
                      <li key={h.key} className="py-2.5 flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold line-clamp-2 break-words">{h.message}</p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            {h.total} recipient{h.total === 1 ? "" : "s"} · {timeAgo(h.at)}
                            {h.failed > 0 ? ` · ${h.failed} failed` : ""}
                          </p>
                        </div>
                        <span className={cn("px-2 py-0.5 rounded-full text-[10.5px] font-extrabold shrink-0", tone)}>{label}</span>
                      </li>
                    );
                  })}
                </ul>
                <ListPagination
                  page={historyPage}
                  pageSize={10}
                  totalItems={history.length}
                  onPageChange={setHistoryPage}
                  scrollTargetRef={historyTopRef}
                />
                </>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* Confirmation */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="rounded-[24px] max-w-[calc(100vw-2rem)] sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-primary" />
              Send SMS to {recipientCount} recipient{recipientCount === 1 ? "" : "s"}?
            </AlertDialogTitle>
            <AlertDialogDescription>This sends a real SMS to every recipient below. Please double-check before confirming.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 text-left">
            <div className="rounded-2xl bg-muted/60 p-3">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">Targeting</p>
              <p className="text-sm font-semibold mt-1 break-words">{targetingSummary.join(" · ") || "—"}</p>
              <p className="text-xs text-muted-foreground mt-1">{recipientCount} unique Maldives mobile number{recipientCount === 1 ? "" : "s"}</p>
            </div>
            <div className="rounded-2xl bg-muted/60 p-3">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">Message preview</p>
              <p className="text-sm mt-1 whitespace-pre-wrap break-words">{message.trim()}</p>
              <p className="text-[11px] text-muted-foreground mt-1.5">
                {smsInfo.segments || 1} SMS · {smsInfo.encoding}
              </p>
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-2xl h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleSend} className="rounded-2xl h-11 font-bold">
              Confirm & Send
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminShell>
  );
};

export default AdminSmsBroadcast;
