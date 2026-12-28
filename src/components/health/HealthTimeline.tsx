import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Plus,
  Activity,
  Calendar,
  TrendingUp,
  Droplets,
  Apple,
  Moon,
  HeartPulse,
  CheckCircle2,
  Clock,
  ShieldCheck,
} from "lucide-react";
import { differenceInDays, addDays, format } from "date-fns";
import { HemoglobinChart } from "./HemoglobinChart";
import { HealthTimelineEntry } from "./HealthTimelineEntry";
import { AddHealthRecordSheet } from "./AddHealthRecordSheet";
import { logger } from "@/lib/logger";
import { cn } from "@/lib/utils";
import { PagedList } from "@/components/ListPagination";

export interface HealthRecord {
  id: string;
  donor_id: string;
  donation_id: string | null;
  record_date: string;
  hemoglobin_level: number | null;
  blood_pressure_systolic: number | null;
  blood_pressure_diastolic: number | null;
  pulse_rate: number | null;
  weight_kg: number | null;
  deferral_reason: string | null;
  deferral_duration_days: number | null;
  health_notes: string | null;
  recorded_by: string;
  created_at: string;
  updated_at: string;
}

interface HealthTimelineProps {
  userId: string;
}

const RECOVERY_DAYS = 90;

const TIPS = [
  { icon: Droplets, title: "Hydrate well", body: "Drink plenty of water the day before and on donation day." },
  { icon: Apple, title: "Eat iron-rich food", body: "Leafy greens, beans, and lean meat help rebuild iron stores." },
  { icon: Moon, title: "Rest & recover", body: "Sleep well the night before and avoid heavy lifting afterwards." },
  { icon: HeartPulse, title: "Regular checkups", body: "Log hemoglobin and blood pressure to follow your trends." },
];

export const HealthTimeline = ({ userId }: HealthTimelineProps) => {
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [donations, setDonations] = useState<{ donation_date: string }[]>([]);

  useEffect(() => {
    let isMounted = true;

    const fetchData = async () => {
      try {
        const { data: healthData, error: healthError } = await supabase
          .from("donor_health_records")
          .select("*")
          .eq("donor_id", userId)
          .order("record_date", { ascending: false });

        if (healthError) {
          logger.error("Failed to fetch health records:", healthError);
        }

        const { data: donationData, error: donationError } = await supabase
          .from("donation_history")
          .select("donation_date")
          .eq("donor_id", userId)
          .order("donation_date", { ascending: false });

        if (donationError) {
          logger.error("Failed to fetch donations:", donationError);
        }

        if (isMounted) {
          setRecords((healthData as HealthRecord[]) || []);
          setDonations(donationData || []);
          setLoading(false);
        }
      } catch (error) {
        logger.error("Error fetching health data:", error);
        if (isMounted) setLoading(false);
      }
    };

    fetchData();

    return () => {
      isMounted = false;
    };
  }, [userId]);

  const handleRecordAdded = (newRecord: HealthRecord) => {
    setRecords(prev => [newRecord, ...prev]);
    setShowAddSheet(false);
  };

  const handleRecordDeleted = (recordId: string) => {
    setRecords(prev => prev.filter(r => r.id !== recordId));
  };

  const hemoglobinRecords = records.filter(r => r.hemoglobin_level !== null);
  const deferralCount = records.filter(r => r.deferral_reason !== null).length;
  const latestHemoglobin = hemoglobinRecords[0]?.hemoglobin_level;

  const getHemoglobinStatus = (level: number | null | undefined) => {
    if (!level) return { color: "text-muted-foreground", label: "No data" };
    if (level < 12.0) return { color: "text-red-600 dark:text-red-400", label: "Low" };
    if (level < 12.5) return { color: "text-amber-600 dark:text-amber-400", label: "Borderline" };
    return { color: "text-emerald-600 dark:text-emerald-400", label: "Normal" };
  };
  const hemoglobinStatus = getHemoglobinStatus(latestHemoglobin);

  // Eligibility / recovery
  const lastDonation = donations[0]?.donation_date ? new Date(donations[0].donation_date) : null;
  const daysSince = lastDonation ? differenceInDays(new Date(), lastDonation) : null;
  const recovering = daysSince !== null && daysSince < RECOVERY_DAYS;
  const daysLeft = recovering ? RECOVERY_DAYS - (daysSince as number) : 0;
  const nextEligible = lastDonation ? addDays(lastDonation, RECOVERY_DAYS) : null;
  const recoveryPct = recovering ? Math.min(100, Math.round(((daysSince as number) / RECOVERY_DAYS) * 100)) : 100;

  // Average interval between donations
  const averageInterval = (() => {
    if (donations.length < 2) return null;
    const sorted = [...donations].sort((a, b) => new Date(a.donation_date).getTime() - new Date(b.donation_date).getTime());
    let total = 0;
    for (let i = 1; i < sorted.length; i++) {
      total += differenceInDays(new Date(sorted[i].donation_date), new Date(sorted[i - 1].donation_date));
    }
    return Math.round(total / (sorted.length - 1));
  })();

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-36 w-full rounded-[24px]" />
        <Skeleton className="h-20 w-full rounded-[24px]" />
        <Skeleton className="h-40 w-full rounded-[24px]" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Eligibility & recovery status */}
      <section className="rounded-[24px] border border-black/[0.06] dark:border-white/[0.08] bg-card p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={cn(
                "h-12 w-12 rounded-full flex items-center justify-center shrink-0",
                recovering ? "bg-amber-500/12 text-amber-600 dark:text-amber-400" : "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
              )}
            >
              {recovering ? <Clock className="h-6 w-6" /> : <CheckCircle2 className="h-6 w-6" />}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-display font-bold uppercase tracking-wider text-muted-foreground">Donation eligibility</p>
              <h3 className="font-display font-extrabold text-lg text-foreground leading-tight">
                {recovering ? "Recovering" : "Eligible to donate"}
              </h3>
            </div>
          </div>
          <Button
            onClick={() => setShowAddSheet(true)}
            size="sm"
            variant="outline"
            className="rounded-full h-10 px-3.5 shrink-0 font-display font-bold text-xs"
          >
            <Plus className="h-4 w-4 mr-1" />
            Record
          </Button>
        </div>

        {recovering ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-foreground">
                Eligible in <span className="tabular-nums">{daysLeft}</span> day{daysLeft === 1 ? "" : "s"}
              </span>
              {nextEligible && <span className="text-muted-foreground tabular-nums">{format(nextEligible, "MMM d, yyyy")}</span>}
            </div>
            <div className="h-2 w-full rounded-full bg-[hsl(var(--surface-2))] overflow-hidden">
              <div className="h-full rounded-full bg-amber-500 transition-[width] duration-300" style={{ width: recoveryPct + "%" }} />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Whole-blood donors rest about {RECOVERY_DAYS} days between donations.
            </p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground leading-relaxed flex items-start gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            {lastDonation
              ? "Your recovery window is complete. Final eligibility is confirmed at the donation centre screening."
              : "No donations logged yet. Final eligibility is confirmed at the donation centre screening."}
          </p>
        )}
      </section>

      {/* Quick stats */}
      <section className="grid grid-cols-3 gap-2.5">
        <div className="rounded-[20px] border border-black/[0.06] dark:border-white/[0.08] bg-card px-3 py-3">
          <p className="text-[11px] font-medium text-muted-foreground">Hemoglobin</p>
          <p className="text-lg font-display font-extrabold tabular-nums text-foreground mt-0.5 leading-none">
            {latestHemoglobin ?? "—"}
            {latestHemoglobin ? <span className="text-[10px] font-semibold text-muted-foreground ml-0.5">g/dL</span> : null}
          </p>
          <p className={cn("text-[10px] font-semibold mt-1", hemoglobinStatus.color)}>{hemoglobinStatus.label}</p>
        </div>
        <div className="rounded-[20px] border border-black/[0.06] dark:border-white/[0.08] bg-card px-3 py-3">
          <p className="text-[11px] font-medium text-muted-foreground">Avg. interval</p>
          <p className="text-lg font-display font-extrabold tabular-nums text-foreground mt-0.5 leading-none">
            {averageInterval ?? "—"}
            {averageInterval ? <span className="text-[10px] font-semibold text-muted-foreground ml-0.5">days</span> : null}
          </p>
          <p className={cn("text-[10px] font-semibold mt-1", averageInterval !== null && averageInterval < 56 ? "text-amber-600" : "text-muted-foreground")}>
            {donations.length} donation{donations.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="rounded-[20px] border border-black/[0.06] dark:border-white/[0.08] bg-card px-3 py-3">
          <p className="text-[11px] font-medium text-muted-foreground">Records</p>
          <p className="text-lg font-display font-extrabold tabular-nums text-foreground mt-0.5 leading-none">{records.length}</p>
          <p className={cn("text-[10px] font-semibold mt-1", deferralCount > 0 ? "text-amber-600" : "text-muted-foreground")}>
            {deferralCount} deferral{deferralCount === 1 ? "" : "s"}
          </p>
        </div>
      </section>

      {/* Hemoglobin trend */}
      <section className="rounded-[24px] border border-black/[0.06] dark:border-white/[0.08] bg-card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-full bg-primary/10 text-primary flex items-center justify-center">
              <TrendingUp className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display font-extrabold text-sm text-foreground leading-tight">Hemoglobin Trend</h3>
              <p className="text-[11px] text-muted-foreground">Last {Math.min(12, hemoglobinRecords.length)} readings</p>
            </div>
          </div>
        </div>
        {hemoglobinRecords.length > 0 ? (
          <HemoglobinChart records={hemoglobinRecords} />
        ) : (
          <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-4 py-6 text-center space-y-2">
            <Activity className="h-6 w-6 text-muted-foreground mx-auto" />
            <p className="text-sm font-display font-bold text-foreground">No hemoglobin data yet</p>
            <p className="text-xs text-muted-foreground">Add a record after your next screening to see trends.</p>
            <Button variant="outline" size="sm" className="rounded-full h-10 px-4 font-display font-bold text-xs" onClick={() => setShowAddSheet(true)}>
              <Plus className="h-4 w-4 mr-1" />
              Add first record
            </Button>
          </div>
        )}
      </section>

      {/* Wellness tips */}
      <section className="space-y-2.5">
        <h3 className="px-1 text-[11px] font-display font-bold uppercase tracking-wider text-muted-foreground">Wellness tips</h3>
        <div className="grid grid-cols-2 gap-2.5">
          {TIPS.map((tip) => (
            <div key={tip.title} className="rounded-[20px] border border-black/[0.06] dark:border-white/[0.08] bg-card p-3.5 space-y-2">
              <div className="h-9 w-9 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                <tip.icon className="h-4 w-4" />
              </div>
              <p className="text-sm font-display font-bold text-foreground leading-tight">{tip.title}</p>
              <p className="text-[11px] text-muted-foreground leading-relaxed">{tip.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Health records timeline */}
      <section className="rounded-[24px] border border-black/[0.06] dark:border-white/[0.08] bg-card p-4 sm:p-5">
        <h3 className="font-display font-extrabold text-sm text-foreground mb-4 flex items-center gap-2">
          <Calendar className="h-4 w-4 text-muted-foreground" />
          Health Records
        </h3>
        {records.length > 0 ? (
          <PagedList items={records} pageSize={10}>
            {(pageRecords) => (
          <div className="space-y-0">
            {pageRecords.map((record, index) => (
              <HealthTimelineEntry
                key={record.id}
                record={record}
                isLast={index === pageRecords.length - 1}
                onDelete={handleRecordDeleted}
              />
            ))}
          </div>
            )}
          </PagedList>
        ) : (
          <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-4 py-6 text-center space-y-1.5">
            <p className="text-sm font-display font-bold text-foreground">No health records yet</p>
            <p className="text-xs text-muted-foreground">Track your donation health metrics to monitor your wellbeing.</p>
          </div>
        )}
      </section>

      <AddHealthRecordSheet
        open={showAddSheet}
        onOpenChange={setShowAddSheet}
        userId={userId}
        onRecordAdded={handleRecordAdded}
      />
    </div>
  );
};
