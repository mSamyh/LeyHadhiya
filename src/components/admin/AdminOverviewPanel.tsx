import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getDonorDisplayStatus } from "@/lib/donorCooldown";
import type { AdminTabValue } from "@/components/admin/AdminShell";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Building2,
  CheckCircle2,
  Droplet,
  Heart,
  History,
  HeartPulse,
  MessageSquare,
  Radio,
  Send,
  Share2,
  ShieldCheck,
  Store,
  Ticket,
  Users,
} from "lucide-react";

const BLOOD_GROUPS = ["O+", "A+", "B+", "AB+", "O-", "A-", "B-", "AB-"] as const;

export interface OverviewDonor {
  id: string;
  full_name: string;
  blood_group: string;
  is_available: boolean;
  availability_status?: string;
  last_donation_date?: string;
  available_date?: string;
  unavailable_reason?: string;
  reserved_until?: string;
}

export interface OverviewExtraKpis {
  totalPointsIssued: number;
  activeHospitals: number;
  vouchersRedeemed: number;
  integrityIssues: number;
  pushTokensCount: number | null;
  gatewayOnline: boolean | null;
  gatewayDeviceName: string | null;
  gatewayQueuedCount: number;
}

interface AdminOverviewPanelProps {
  donors: OverviewDonor[];
  requests: any[];
  donations: any[];
  extraKpis: OverviewExtraKpis;
  onNavigateTab: (tab: AdminTabValue) => void;
  onFilterDonorsByBloodGroup: (bloodGroup: string) => void;
  onMarkRequestFulfilled: (requestId: string) => void;
  onShareRequestStory: (request: any) => void;
}

function formatMvtShort(iso?: string | null): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "Indian/Maldives",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

export function AdminOverviewPanel({
  donors,
  requests,
  donations,
  extraKpis,
  onNavigateTab,
  onFilterDonorsByBloodGroup,
  onMarkRequestFulfilled,
  onShareRequestStory,
}: AdminOverviewPanelProps) {
  const navigate = useNavigate();

  const stats = useMemo(() => {
    let available = 0;
    let cooldown = 0;
    let reserved = 0;
    let unavailable = 0;

    const byBg: Record<string, { total: number; available: number }> = {};
    for (const bg of BLOOD_GROUPS) byBg[bg] = { total: 0, available: 0 };

    for (const d of donors) {
      const status = getDonorDisplayStatus(d);
      if (status === "available") available++;
      else if (status === "cooldown") cooldown++;
      else if (status === "reserved") reserved++;
      else unavailable++;

      const bg = d.blood_group;
      if (bg && byBg[bg]) {
        byBg[bg].total++;
        if (status === "available") byBg[bg].available++;
      }
    }

    const activeRequests = requests.filter((r) => r.status === "active");
    const criticalRequests = activeRequests.filter(
      (r) => r.urgency === "critical" || r.urgency === "emergency" || r.urgency === "urgent"
    );

    const maxBgTotal = Math.max(1, ...BLOOD_GROUPS.map((bg) => byBg[bg].total));
    const readyPct = donors.length > 0 ? Math.round((available / donors.length) * 100) : 0;

    return {
      available,
      cooldown,
      reserved,
      unavailable,
      readyPct,
      activeRequests,
      criticalRequests,
      byBg,
      maxBgTotal,
    };
  }, [donors, requests]);

  const urgentOpenRequests = useMemo(() => {
    const rank = (u?: string) => {
      const v = (u || "").toLowerCase();
      if (v === "critical" || v === "emergency") return 0;
      if (v === "urgent") return 1;
      return 2;
    };
    return [...stats.activeRequests]
      .sort((a, b) => rank(a.urgency) - rank(b.urgency))
      .slice(0, 5);
  }, [stats.activeRequests]);

  const recentActivity = useMemo(() => {
    const items: {
      id: string;
      kind: "donation" | "request";
      title: string;
      subtitle: string;
      badge: string;
      tone: string;
      createdAt: string;
    }[] = [];

    for (const d of donations.slice(0, 6)) {
      items.push({
        id: `don-${d.id}`,
        kind: "donation",
        title: d.profiles?.full_name || "Donor",
        subtitle: `Donated ${d.units_donated || 1} unit${(d.units_donated || 1) > 1 ? "s" : ""} · ${d.hospital_name || "Hospital"}`,
        badge: "Donation",
        tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
        createdAt: d.created_at || d.donation_date || "",
      });
    }

    for (const r of requests.slice(0, 6)) {
      const isOpen = r.status === "active";
      items.push({
        id: `req-${r.id}`,
        kind: "request",
        title: `${r.blood_group} · ${r.patient_name}`,
        subtitle: `${r.hospital_name} · ${r.units_needed || 1} unit${(r.units_needed || 1) > 1 ? "s" : ""}`,
        badge: isOpen ? (r.urgency || "Open") : (r.status || "Closed"),
        tone: isOpen
          ? "bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300"
          : "bg-muted text-muted-foreground",
        createdAt: r.created_at || "",
      });
    }

    return items
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 7);
  }, [donations, requests]);

  const quickActions = [
    {
      label: "Quick SMS",
      hint: "Direct or CSV",
      icon: Send,
      accent: "bg-[#BE001C] text-white",
      onClick: () => navigate("/admin/quick-sms"),
    },
    {
      label: "Broadcast",
      hint: "Segmented blast",
      icon: MessageSquare,
      accent: "bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300",
      onClick: () => navigate("/admin/sms"),
    },
    {
      label: "Wellness",
      hint: "90-day safe",
      icon: HeartPulse,
      accent: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      onClick: () => navigate("/admin/sms?preset=checkup"),
    },
    {
      label: "Hospitals",
      hint: `${extraKpis.activeHospitals} active`,
      icon: Building2,
      accent: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
      onClick: () => onNavigateTab("hospitals"),
    },
    {
      label: "Merchants",
      hint: "Partners & QR",
      icon: Store,
      accent: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
      onClick: () => onNavigateTab("merchants"),
    },
  ];

  return (
    <div className="space-y-5">
      {/* 1. Live KPI Command Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        {/* Total Donors */}
        <button
          type="button"
          onClick={() => onNavigateTab("donors")}
          className="text-left rounded-2xl border border-border/60 bg-card p-4 sm:p-5 hover:border-border transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Total Donors</span>
            <div className="h-9 w-9 rounded-xl bg-[#BE001C]/10 text-[#BE001C] flex items-center justify-center shrink-0">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight tabular-nums mt-2.5">
            {donors.length.toLocaleString()}
          </p>
          <p className="text-xs text-muted-foreground mt-1 truncate">
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">{stats.readyPct}% ready</span> · {stats.unavailable} unavailable
          </p>
        </button>

        {/* Available Now */}
        <button
          type="button"
          onClick={() => onNavigateTab("donors")}
          className="text-left rounded-2xl border border-border/60 bg-card p-4 sm:p-5 hover:border-border transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Available Now</span>
            <div className="h-9 w-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Droplet className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight tabular-nums mt-2.5 text-emerald-600 dark:text-emerald-400">
            {stats.available.toLocaleString()}
          </p>
          <p className="text-xs text-muted-foreground mt-1 truncate">
            {stats.cooldown} in 90d cooldown · {stats.reserved} reserved
          </p>
        </button>

        {/* Active Blood Requests */}
        <button
          type="button"
          onClick={() => onNavigateTab("requests")}
          className="text-left rounded-2xl border border-border/60 bg-card p-4 sm:p-5 hover:border-border transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Active Requests</span>
            <div className="h-9 w-9 rounded-xl bg-[#BE001C]/10 text-[#BE001C] flex items-center justify-center shrink-0">
              <Heart className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight tabular-nums mt-2.5">
            {stats.activeRequests.length}
          </p>
          <p className="text-xs text-muted-foreground mt-1 truncate">
            {stats.criticalRequests.length > 0 ? (
              <span className="font-semibold text-[#BE001C] dark:text-rose-300">
                {stats.criticalRequests.length} urgent / critical
              </span>
            ) : (
              "No critical alerts"
            )}{" "}
            · {requests.length} total
          </p>
        </button>

        {/* Donations Logged */}
        <button
          type="button"
          onClick={() => onNavigateTab("donations")}
          className="text-left rounded-2xl border border-border/60 bg-card p-4 sm:p-5 hover:border-border transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Donations Logged</span>
            <div className="h-9 w-9 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <History className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight tabular-nums mt-2.5">
            {donations.length.toLocaleString()}
          </p>
          <p className="text-xs text-muted-foreground mt-1 truncate">
            {extraKpis.totalPointsIssued.toLocaleString()} pts issued
          </p>
        </button>

        {/* SMS Gateway Pulse */}
        <button
          type="button"
          onClick={() => navigate("/admin/quick-sms")}
          className="text-left rounded-2xl border border-border/60 bg-card p-4 sm:p-5 hover:border-border transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">SMS Gateway</span>
            <div
              className={cn(
                "h-9 w-9 rounded-xl flex items-center justify-center shrink-0",
                extraKpis.gatewayOnline
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
              )}
            >
              <Radio className="h-4 w-4" />
            </div>
          </div>
          <div className="flex items-center gap-2 mt-2.5">
            <span
              className={cn(
                "h-2.5 w-2.5 rounded-full shrink-0",
                extraKpis.gatewayOnline === null
                  ? "bg-muted-foreground/40"
                  : extraKpis.gatewayOnline
                    ? "bg-emerald-500"
                    : "bg-amber-500"
              )}
            />
            <p className="font-display font-extrabold text-xl sm:text-2xl tracking-tight truncate">
              {extraKpis.gatewayOnline === null
                ? "Checking"
                : extraKpis.gatewayOnline
                  ? "Online"
                  : "Offline"}
            </p>
          </div>
          <p className="text-xs text-muted-foreground mt-1 truncate">
            {extraKpis.gatewayDeviceName || "Android Gateway"} · {extraKpis.gatewayQueuedCount} queued
          </p>
        </button>

        {/* Push Devices / Network */}
        <button
          type="button"
          onClick={() => onNavigateTab("audit")}
          className="text-left rounded-2xl border border-border/60 bg-card p-4 sm:p-5 hover:border-border transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {extraKpis.pushTokensCount !== null ? "Push Devices" : "Network & Vouchers"}
            </span>
            <div className="h-9 w-9 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
              {extraKpis.pushTokensCount !== null ? <Bell className="h-4 w-4" /> : <Ticket className="h-4 w-4" />}
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight tabular-nums mt-2.5">
            {extraKpis.pushTokensCount !== null
              ? extraKpis.pushTokensCount.toLocaleString()
              : extraKpis.vouchersRedeemed.toLocaleString()}
          </p>
          <p className="text-xs text-muted-foreground mt-1 truncate">
            {extraKpis.activeHospitals} hospitals · {extraKpis.vouchersRedeemed} vouchers
          </p>
        </button>
      </div>

      {/* Integrity Alert Banner (only if issues detected) */}
      {extraKpis.integrityIssues > 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <p className="text-xs sm:text-sm font-semibold text-amber-800 dark:text-amber-200 truncate">
              {extraKpis.integrityIssues} points ledger integrity issue{extraKpis.integrityIssues > 1 ? "s" : ""} detected.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onNavigateTab("audit")}
            className="rounded-xl h-8 px-3 text-xs font-semibold shrink-0 border-amber-500/30"
          >
            Review Audit
          </Button>
        </div>
      )}

      {/* 2. 1-Tap Quick Actions */}
      <div className="rounded-2xl border border-border/60 bg-card p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Quick Actions</h2>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            {extraKpis.integrityIssues === 0 ? "Ledger healthy" : `${extraKpis.integrityIssues} audit alerts`}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {quickActions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.label}
                type="button"
                onClick={act.onClick}
                className="min-h-[56px] flex items-center gap-2.5 p-2.5 sm:p-3 rounded-xl border border-border/60 bg-background hover:bg-muted/60 transition-colors text-left"
              >
                <div className={cn("h-9 w-9 rounded-xl flex items-center justify-center shrink-0", act.accent)}>
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold leading-tight truncate">{act.label}</p>
                  <p className="text-[11px] text-muted-foreground truncate mt-0.5">{act.hint}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Blood Group Availability Breakdown */}
      <div className="rounded-2xl border border-border/60 bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="font-display font-bold text-base tracking-tight">Blood Group Availability</h2>
            <p className="text-xs text-muted-foreground">Available donors vs total registered — tap any group to filter</p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-semibold text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#BE001C]" /> Available
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-muted-foreground/25" /> Total
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {BLOOD_GROUPS.map((bg) => {
            const { total, available } = stats.byBg[bg];
            const totalPct = Math.round((total / stats.maxBgTotal) * 100);
            const availPct = total > 0 ? Math.round((available / total) * 100) : 0;
            const isLow = available <= 2;

            return (
              <button
                key={bg}
                type="button"
                onClick={() => onFilterDonorsByBloodGroup(bg)}
                className="group text-left rounded-xl border border-border/60 bg-background hover:border-[#BE001C]/40 p-3 transition-colors"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center justify-center h-7 min-w-[36px] px-2 rounded-lg bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300 font-display font-extrabold text-xs">
                    {bg}
                  </span>
                  <span className="text-xs font-bold tabular-nums">
                    <span className={cn(isLow ? "text-[#BE001C] dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")}>
                      {available}
                    </span>
                    <span className="text-muted-foreground font-medium"> / {total}</span>
                  </span>
                </div>

                {/* Layered flat progress bar */}
                <div className="mt-2.5 h-2 w-full rounded-full bg-muted overflow-hidden relative">
                  <div
                    className="h-full rounded-full bg-muted-foreground/20 absolute left-0 top-0"
                    style={{ width: `${Math.max(total > 0 ? 8 : 0, totalPct)}%` }}
                  />
                  <div
                    className={cn(
                      "h-full rounded-full relative z-10",
                      isLow ? "bg-[#BE001C]" : "bg-emerald-500"
                    )}
                    style={{ width: `${total > 0 ? Math.max(available > 0 ? 6 : 0, Math.round((available / stats.maxBgTotal) * 100)) : 0}%` }}
                  />
                </div>

                <div className="mt-1.5 flex items-center justify-between text-[10px] font-semibold text-muted-foreground">
                  <span>{availPct}% available</span>
                  <ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-[#BE001C]" />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Urgent Open Requests + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Urgent Open Requests */}
        <div className="rounded-2xl border border-border/60 bg-card p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <div>
              <h2 className="font-display font-bold text-base tracking-tight">Urgent Open Requests</h2>
              <p className="text-xs text-muted-foreground">Live blood requests needing attention</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigateTab("requests")}
              className="rounded-xl h-8 px-2.5 text-xs font-semibold text-[#BE001C]"
            >
              View all
            </Button>
          </div>

          {urgentOpenRequests.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
              <div className="h-10 w-10 rounded-full bg-emerald-500/10 text-emerald-600 flex items-center justify-center mb-2">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold">All clear</p>
              <p className="text-xs text-muted-foreground mt-0.5">No open blood requests right now.</p>
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {urgentOpenRequests.map((req) => {
                const isCrit = req.urgency === "critical" || req.urgency === "emergency";
                return (
                  <div key={req.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="shrink-0 h-9 w-9 rounded-xl bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300 font-display font-extrabold text-xs flex items-center justify-center">
                        {req.blood_group}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold truncate">{req.patient_name}</p>
                          <span
                            className={cn(
                              "px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase",
                              isCrit
                                ? "bg-[#BE001C] text-white"
                                : req.urgency === "urgent"
                                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                  : "bg-muted text-muted-foreground"
                            )}
                          >
                            {req.urgency || "active"}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {req.hospital_name} · {req.units_needed || 1} unit{(req.units_needed || 1) > 1 ? "s" : ""}
                        </p>
                        <p className="text-[11px] text-muted-foreground/80 mt-0.5">
                          {formatMvtShort(req.created_at)} MVT
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => onShareRequestStory(req)}
                        className="h-9 w-9 rounded-xl border-border/60"
                        title="Share Story Card"
                        aria-label="Share Story Card"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onMarkRequestFulfilled(req.id)}
                        className="h-9 px-2.5 rounded-xl text-xs font-semibold border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10"
                      >
                        Fulfilled
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Activity Stream */}
        <div className="rounded-2xl border border-border/60 bg-card p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <div>
              <h2 className="font-display font-bold text-base tracking-tight">Recent Activity</h2>
              <p className="text-xs text-muted-foreground">Latest donations logged & blood requests</p>
            </div>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </div>

          {recentActivity.length === 0 ? (
            <p className="text-xs text-muted-foreground py-8 text-center">No recent activity yet.</p>
          ) : (
            <div className="divide-y divide-border/50">
              {recentActivity.map((item) => (
                <div key={item.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{item.title}</p>
                    <p className="text-xs text-muted-foreground truncate">{item.subtitle}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-bold uppercase", item.tone)}>
                      {item.badge}
                    </span>
                    <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                      {formatMvtShort(item.createdAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default AdminOverviewPanel;
