import { useState, useEffect, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Users,
  CheckCircle2,
  Clock,
  Heart,
  Droplet,
  MapPin,
  BarChart3,
  AlertTriangle,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface BloodGroupStat {
  group: string;
  total: number;
  available: number;
  pct: number;
  isRare: boolean;
}

interface AtollStat {
  name: string;
  total: number;
  available: number;
}

interface DonorStats {
  totalDonors: number;
  registeredDonors: number;
  availableDonors: number;
  cooldownDonors: number;
  availabilityRate: number;
  totalDonations: number;
  livesSaved: number;
  atollsCovered: number;
  islandsCovered: number;
  bloodGroups: BloodGroupStat[];
  topAtolls: AtollStat[];
  monthlyDonations: { month: string; count: number }[];
}

const ORDERED_BLOOD_GROUPS = ["O+", "A+", "B+", "AB+", "O-", "A-", "B-", "AB-"] as const;

const GROUP_BAR_COLOR: Record<string, string> = {
  "O+": "bg-primary",
  "A+": "bg-rose-500",
  "B+": "bg-sky-500",
  "AB+": "bg-violet-500",
  "O-": "bg-amber-500",
  "A-": "bg-orange-500",
  "B-": "bg-indigo-500",
  "AB-": "bg-fuchsia-500",
};

const GROUP_PILL_STYLE: Record<string, string> = {
  "O+": "bg-primary/10 text-primary",
  "A+": "bg-rose-500/12 text-rose-600 dark:text-rose-400",
  "B+": "bg-sky-500/12 text-sky-600 dark:text-sky-400",
  "AB+": "bg-violet-500/12 text-violet-600 dark:text-violet-400",
  "O-": "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  "A-": "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  "B-": "bg-indigo-500/12 text-indigo-600 dark:text-indigo-400",
  "AB-": "bg-fuchsia-500/12 text-fuchsia-600 dark:text-fuchsia-400",
};

export const DonorStatsDashboard = () => {
  const [stats, setStats] = useState<DonorStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    const fetchStats = async () => {
      try {
        const { data, error } = await (supabase.rpc as any)("get_public_donor_insights");
        if (error) throw error;
        if (!isMounted || !data) return;

        const totalDonors = Number(data.total_donors) || 0;
        const registeredDonors = Number(data.registered_donors) || 0;
        const availableDonors = Number(data.available_donors) || 0;
        const cooldownDonors = Number(data.cooldown_donors) || 0;
        const totalDonations = Number(data.total_donations) || 0;
        const availabilityRate = totalDonors > 0 ? Math.round((availableDonors / totalDonors) * 100) : 0;

        const rawGroups = Array.isArray(data.blood_groups) ? data.blood_groups : [];
        const bloodGroups: BloodGroupStat[] = ORDERED_BLOOD_GROUPS.map((group) => {
          const found = rawGroups.find((g: any) => g.group === group) || { total: 0, available: 0 };
          const total = Number(found.total) || 0;
          const available = Number(found.available) || 0;
          const pct = totalDonors > 0 ? Math.round((total / totalDonors) * 1000) / 10 : 0;
          const isRare = group.endsWith("-") || total <= 3 || pct < 5;
          return { group, total, available, pct, isRare };
        });

        const topAtolls: AtollStat[] = (Array.isArray(data.top_atolls) ? data.top_atolls : []).map((a: any) => ({
          name: String(a.name || ""),
          total: Number(a.total) || 0,
          available: Number(a.available) || 0,
        }));

        const monthlyDonations: { month: string; count: number }[] = (
          Array.isArray(data.monthly_donations) ? data.monthly_donations : []
        ).map((m: any) => ({
          month: String(m.month || ""),
          count: Number(m.count) || 0,
        }));

        setStats({
          totalDonors,
          registeredDonors,
          availableDonors,
          cooldownDonors,
          availabilityRate,
          totalDonations,
          livesSaved: totalDonations * 3,
          atollsCovered: Number(data.atolls_covered) || 0,
          islandsCovered: Number(data.islands_covered) || 0,
          bloodGroups,
          topAtolls,
          monthlyDonations,
        });
      } catch (err) {
        console.error("Failed to fetch donor insights:", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchStats();
    return () => {
      isMounted = false;
    };
  }, []);

  const maxBloodGroupCount = useMemo(() => {
    if (!stats) return 1;
    return Math.max(1, ...stats.bloodGroups.map((b) => b.total));
  }, [stats]);

  const maxMonthlyCount = useMemo(() => {
    if (!stats) return 1;
    return Math.max(1, ...stats.monthlyDonations.map((m) => m.count));
  }, [stats]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-[112px] rounded-[24px]" />
          ))}
        </div>
        <Skeleton className="h-32 rounded-[24px]" />
        <Skeleton className="h-80 rounded-[24px]" />
      </div>
    );
  }

  if (!stats) return null;

  const rareTypes = stats.bloodGroups.filter((b) => b.isRare && b.available <= 2);

  return (
    <div className="space-y-4">
      {/* 2x2 Summary KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="h-10 w-10 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Users className="h-5 w-5" />
            </div>
            <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
              {stats.registeredDonors} app
            </span>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-display font-extrabold text-foreground tabular-nums leading-none">
              {stats.totalDonors.toLocaleString()}
            </p>
            <p className="text-xs font-medium text-muted-foreground mt-1">Total Donors</p>
          </div>
        </div>

        <div className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="h-10 w-10 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold tabular-nums">
              {stats.availabilityRate}% ready
            </span>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-display font-extrabold text-foreground tabular-nums leading-none">
              {stats.availableDonors.toLocaleString()}
            </p>
            <p className="text-xs font-medium text-muted-foreground mt-1">Available Now</p>
          </div>
        </div>

        <div className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="h-10 w-10 rounded-full bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Clock className="h-5 w-5" />
            </div>
            <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
              {100 - stats.availabilityRate}%
            </span>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-display font-extrabold text-foreground tabular-nums leading-none">
              {stats.cooldownDonors.toLocaleString()}
            </p>
            <p className="text-xs font-medium text-muted-foreground mt-1">On Cooldown</p>
          </div>
        </div>

        <div className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="h-10 w-10 rounded-full bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <Heart className="h-5 w-5 fill-rose-500/20" />
            </div>
            <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
              {stats.totalDonations} logged
            </span>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-display font-extrabold text-foreground tabular-nums leading-none">
              {stats.livesSaved.toLocaleString()}
            </p>
            <p className="text-xs font-medium text-muted-foreground mt-1">Lives Saved</p>
          </div>
        </div>
      </div>

      {/* Availability Breakdown Card */}
      <section className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-extrabold text-base text-foreground">
              Donor Readiness
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Live availability across the Maldives donor network
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-display font-extrabold text-xs tabular-nums shrink-0">
            {stats.availabilityRate}% Active
          </span>
        </div>

        <div className="h-3.5 w-full rounded-full bg-muted overflow-hidden flex">
          <div
            className="h-full bg-emerald-500 rounded-l-full transition-[width] duration-300"
            style={{ width: `${stats.availabilityRate}%` }}
          />
          <div
            className="h-full bg-amber-400/70 dark:bg-amber-500/50 transition-[width] duration-300"
            style={{ width: `${Math.max(0, 100 - stats.availabilityRate)}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-3 text-xs pt-0.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" />
            <span className="font-semibold text-foreground tabular-nums">
              {stats.availableDonors}
            </span>
            <span className="text-muted-foreground">Ready to donate</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shrink-0" />
            <span className="font-semibold text-foreground tabular-nums">
              {stats.cooldownDonors}
            </span>
            <span className="text-muted-foreground">Cooldown / Resting</span>
          </div>
        </div>
      </section>

      {/* Blood Group Distribution Card */}
      <section className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display font-extrabold text-base text-foreground flex items-center gap-2">
              <Droplet className="h-4 w-4 text-primary fill-primary/20" />
              Blood Group Distribution
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Exact counts, pool share, and currently ready donors per type
            </p>
          </div>
          {rareTypes.length > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 text-[10px] font-bold shrink-0">
              <AlertTriangle className="h-3 w-3" />
              {rareTypes.length} low supply
            </span>
          )}
        </div>

        <div className="space-y-3">
          {stats.bloodGroups.map((bg) => {
            const barWidth = Math.max(bg.total > 0 ? 6 : 0, Math.round((bg.total / maxBloodGroupCount) * 100));
            return (
              <div key={bg.group} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn(
                        "inline-flex items-center justify-center w-10 h-6 rounded-full font-display font-extrabold text-xs tabular-nums shrink-0",
                        GROUP_PILL_STYLE[bg.group] || "bg-primary/10 text-primary"
                      )}
                    >
                      {bg.group}
                    </span>
                    {bg.isRare && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 text-[10px] font-bold uppercase tracking-wide">
                        Rare
                      </span>
                    )}
                    <span className="text-[11px] text-muted-foreground tabular-nums truncate">
                      {bg.available} ready
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1.5 shrink-0 tabular-nums">
                    <span className="font-display font-extrabold text-sm text-foreground">
                      {bg.total}
                    </span>
                    <span className="text-[11px] text-muted-foreground w-10 text-right">
                      {bg.pct}%
                    </span>
                  </div>
                </div>
                <div className="h-2.5 w-full rounded-full bg-muted/80 overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width] duration-300",
                      GROUP_BAR_COLOR[bg.group] || "bg-primary"
                    )}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Atoll & Island Coverage Card */}
      <section className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-extrabold text-base text-foreground flex items-center gap-2">
              <MapPin className="h-4 w-4 text-primary" />
              Atoll &amp; Island Coverage
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Top active regions across the Maldives
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2.5 py-1 rounded-full bg-muted text-foreground text-[11px] font-bold tabular-nums">
              {stats.atollsCovered} atolls
            </span>
            <span className="px-2.5 py-1 rounded-full bg-primary/10 text-primary text-[11px] font-bold tabular-nums">
              {stats.islandsCovered} islands
            </span>
          </div>
        </div>

        {stats.topAtolls.length === 0 ? (
          <p className="text-xs text-muted-foreground py-3 text-center">
            Location coverage updates as donors complete their profiles.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {stats.topAtolls.map((atoll) => (
              <div
                key={atoll.name}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-muted/60 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.06]"
              >
                <span className="text-xs font-bold text-foreground">{atoll.name}</span>
                <span className="text-[11px] font-display font-extrabold text-primary tabular-nums">
                  {atoll.total}
                </span>
                <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  ({atoll.available} ready)
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 6-Month Donation Activity Card */}
      <section className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-extrabold text-base text-foreground flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              Recent Donation Activity
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Verified donations logged over the last 6 months
            </p>
          </div>
          <span className="text-xs font-bold text-muted-foreground tabular-nums">
            {stats.monthlyDonations.reduce((acc, m) => acc + m.count, 0)} total
          </span>
        </div>

        <div className="grid grid-cols-6 gap-2 items-end h-28 pt-2">
          {stats.monthlyDonations.map((m) => {
            const pct = m.count > 0 ? Math.max(14, Math.round((m.count / maxMonthlyCount) * 100)) : 6;
            return (
              <div key={m.month} className="flex flex-col items-center justify-end h-full gap-1.5">
                <span className="text-[11px] font-display font-bold text-foreground tabular-nums">
                  {m.count}
                </span>
                <div className="w-full max-w-[36px] flex-1 flex items-end">
                  <div
                    className={cn(
                      "w-full rounded-t-xl rounded-b-md transition-[height] duration-300",
                      m.count > 0 ? "bg-primary" : "bg-muted"
                    )}
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <span className="text-[10px] font-semibold text-muted-foreground">
                  {m.month}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
