import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Droplet,
  Plus,
  Heart,
  Calendar,
  Award,
  CheckCircle2,
  Clock,
  Sparkles,
} from "lucide-react";
import { BottomNav } from "@/components/BottomNav";
import { AppHeader } from "@/components/AppHeader";
import { DonationHistoryByYear } from "@/components/DonationHistoryByYear";
import { RecordDonationSheet } from "@/components/RecordDonationSheet";
import { addDays, differenceInDays, format } from "date-fns";
import { cn } from "@/lib/utils";

interface DonationRecord {
  id: string;
  donation_date: string;
  hospital_name: string;
  units_donated: number;
  notes?: string | null;
}

interface ProfileSummary {
  id: string;
  full_name: string;
  last_donation_date: string | null;
  user_type: string;
}

const History = () => {
  const [donations, setDonations] = useState<DonationRecord[]>([]);
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [donationCount, setDonationCount] = useState(0);
  const [totalPoints, setTotalPoints] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showRecordSheet, setShowRecordSheet] = useState(false);

  const navigate = useNavigate();

  const loadData = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      navigate("/auth");
      return;
    }
    setUserId(user.id);

    const [profRes, countRes, ptsRes, histRes] = await Promise.all([
      supabase.from("profiles").select("id, full_name, last_donation_date, user_type").eq("id", user.id).single(),
      supabase.rpc("get_donation_count", { donor_uuid: user.id }),
      supabase.from("donor_points").select("total_points").eq("donor_id", user.id).maybeSingle(),
      supabase.from("donation_history").select("*").eq("donor_id", user.id).order("donation_date", { ascending: false }),
    ]);

    if (profRes.data) setProfile(profRes.data);
    setDonationCount(countRes.data || 0);
    setTotalPoints(ptsRes.data?.total_points || 0);
    if (histRes.data) setDonations(histRes.data);
    setLoading(false);
  }, [navigate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const actualDonationCount = donations.length || donationCount;
  const totalUnits = donations.reduce((sum, d) => sum + (d.units_donated || 1), 0);
  const lastDonationDateStr = donations[0]?.donation_date || profile?.last_donation_date || null;

  const daysUntilEligible = lastDonationDateStr
    ? Math.max(0, differenceInDays(addDays(new Date(lastDonationDateStr), 90), new Date()))
    : 0;
  const daysSinceLast = lastDonationDateStr
    ? Math.max(0, differenceInDays(new Date(), new Date(lastDonationDateStr)))
    : 90;
  const progress = lastDonationDateStr ? Math.min(100, Math.round((daysSinceLast / 90) * 100)) : 100;
  const isEligible = daysUntilEligible === 0;
  const nextEligibleDate = lastDonationDateStr ? addDays(new Date(lastDonationDateStr), 90) : null;

  // SVG Ring
  const RING_SIZE = 128;
  const STROKE = 10;
  const RADIUS = (RING_SIZE - STROKE) / 2;
  const CIRC = 2 * Math.PI * RADIUS;
  const dashOffset = CIRC - (progress / 100) * CIRC;

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0A0C10] pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
        <AppHeader />
        <main className="container mx-auto max-w-2xl px-4 py-6 space-y-4">
          <Skeleton className="h-44 w-full rounded-[24px]" />
          <div className="grid grid-cols-3 gap-2.5">
            <Skeleton className="h-20 rounded-[20px]" />
            <Skeleton className="h-20 rounded-[20px]" />
            <Skeleton className="h-20 rounded-[20px]" />
          </div>
          <Skeleton className="h-64 w-full rounded-[24px]" />
        </main>
        <BottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0A0C10] pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
      <AppHeader />

      <main className="container mx-auto max-w-2xl px-4 pt-5 space-y-4">
        {/* Page Heading + Quick CTA */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-foreground">
              Donation History
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Every donation saves a life across the Maldives
            </p>
          </div>
          <Button
            type="button"
            onClick={() => setShowRecordSheet(true)}
            className="h-11 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs px-4 gap-1.5 shrink-0"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            Log Donation
          </Button>
        </div>

        {/* Eligibility & Impact Hero Card */}
        <div className="rounded-[24px] border border-border/60 bg-card p-5">
          <div className="flex items-center gap-5">
            {/* Compact 90-day SVG ring */}
            <div className="relative shrink-0" style={{ width: RING_SIZE, height: RING_SIZE }}>
              <svg width={RING_SIZE} height={RING_SIZE} className="-rotate-90">
                <circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={STROKE}
                  className="text-muted/60"
                />
                <circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={STROKE}
                  strokeLinecap="round"
                  strokeDasharray={CIRC}
                  strokeDashoffset={dashOffset}
                  className={cn(
                    "transition-[stroke-dashoffset] duration-500",
                    isEligible ? "text-emerald-500" : "text-primary"
                  )}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
                {isEligible ? (
                  <>
                    <CheckCircle2 className="h-6 w-6 text-emerald-500 mb-0.5" />
                    <span className="text-xs font-extrabold text-foreground leading-tight">Eligible</span>
                    <span className="text-[10px] text-muted-foreground">Ready now</span>
                  </>
                ) : (
                  <>
                    <span className="font-display text-2xl font-black tabular-nums text-foreground leading-none">
                      {daysUntilEligible}
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mt-1">
                      days left
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex-1 min-w-0 space-y-2">
              <div
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold",
                  isEligible
                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                )}
              >
                {isEligible ? <Sparkles className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                {isEligible ? "Cleared to donate" : "90-day recovery window"}
              </div>
              <p className="font-display text-base font-extrabold text-foreground leading-snug">
                {actualDonationCount === 0
                  ? "Ready to start your impact"
                  : `${actualDonationCount} donation${actualDonationCount === 1 ? "" : "s"} recorded`}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {lastDonationDateStr
                  ? isEligible
                    ? `Last donated ${format(new Date(lastDonationDateStr), "MMM d, yyyy")}.`
                    : `Next eligible on ${nextEligibleDate ? format(nextEligibleDate, "MMM d, yyyy") : ""}.`
                  : "Log a past or recent donation to start tracking your 90-day schedule."}
              </p>
            </div>
          </div>

          {/* 3 KPI tiles */}
          <div className="grid grid-cols-3 gap-2.5 mt-5 pt-4 border-t border-border/50">
            <div className="rounded-2xl bg-background border border-border/50 p-3 text-center">
              <Droplet className="h-4 w-4 text-primary mx-auto mb-1" />
              <p className="font-display text-lg font-black tabular-nums text-foreground">
                {totalUnits}
              </p>
              <p className="text-[11px] font-semibold text-muted-foreground">Units</p>
            </div>
            <div className="rounded-2xl bg-background border border-border/50 p-3 text-center">
              <Heart className="h-4 w-4 text-rose-500 mx-auto mb-1" />
              <p className="font-display text-lg font-black tabular-nums text-foreground">
                {actualDonationCount}
              </p>
              <p className="text-[11px] font-semibold text-muted-foreground">Lives Saved</p>
            </div>
            <div className="rounded-2xl bg-background border border-border/50 p-3 text-center">
              <Award className="h-4 w-4 text-amber-500 mx-auto mb-1" />
              <p className="font-display text-lg font-black tabular-nums text-foreground">
                {totalPoints}
              </p>
              <p className="text-[11px] font-semibold text-muted-foreground">Points</p>
            </div>
          </div>
        </div>

        {/* Yearly Timeline or Crisp Empty State */}
        {donations.length > 0 && userId ? (
          <DonationHistoryByYear key={donations.length} donorId={userId} variant="card" />
        ) : (
          <div className="rounded-[24px] border border-border/60 bg-card p-8 text-center">
            <div className="h-14 w-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-3">
              <Calendar className="h-7 w-7 text-primary" />
            </div>
            <h2 className="font-display text-base font-extrabold text-foreground">No donations logged yet</h2>
            <p className="text-xs text-muted-foreground mt-1 max-w-xs mx-auto leading-relaxed">
              Record your blood donations to unlock badges, earn reward points, and get automatic 90-day reminders.
            </p>
            <Button
              type="button"
              onClick={() => setShowRecordSheet(true)}
              className="mt-4 h-11 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs px-5 gap-1.5"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" />
              Log Your First Donation
            </Button>
          </div>
        )}
      </main>

      {userId && profile && (
        <RecordDonationSheet
          open={showRecordSheet}
          onOpenChange={setShowRecordSheet}
          userId={userId}
          donorName={profile.full_name}
          onSuccess={() => loadData()}
        />
      )}

      <BottomNav />
    </div>
  );
};

export default History;
