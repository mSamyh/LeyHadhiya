import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Droplet,
  Sparkles,
  Users,
  ArrowRight,
  CheckCircle2,
  Send,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";

const BLOOD_TYPES = ["O+", "A+", "B+", "AB+", "O-", "A-", "B-", "AB-"] as const;
type BloodType = (typeof BLOOD_TYPES)[number];

/**
 * Medically accurate RBC / Whole Blood compatibility map:
 * - receiveFrom: donor blood groups that can safely donate RBCs to the selected recipient
 * - donateTo: recipient blood groups that can safely receive RBCs from the selected donor
 */
const COMPATIBILITY: Record<BloodType, { receiveFrom: BloodType[]; donateTo: BloodType[] }> = {
  "O-": {
    receiveFrom: ["O-"],
    donateTo: ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
  },
  "O+": {
    receiveFrom: ["O+", "O-"],
    donateTo: ["O+", "A+", "B+", "AB+"],
  },
  "A-": {
    receiveFrom: ["A-", "O-"],
    donateTo: ["A-", "A+", "AB-", "AB+"],
  },
  "A+": {
    receiveFrom: ["A+", "A-", "O+", "O-"],
    donateTo: ["A+", "AB+"],
  },
  "B-": {
    receiveFrom: ["B-", "O-"],
    donateTo: ["B-", "B+", "AB-", "AB+"],
  },
  "B+": {
    receiveFrom: ["B+", "B-", "O+", "O-"],
    donateTo: ["B+", "AB+"],
  },
  "AB-": {
    receiveFrom: ["AB-", "A-", "B-", "O-"],
    donateTo: ["AB-", "AB+"],
  },
  "AB+": {
    receiveFrom: ["AB+", "AB-", "A+", "A-", "B+", "B-", "O+", "O-"],
    donateTo: ["AB+"],
  },
};

interface PoolCount {
  total: number;
  available: number;
}

interface BloodCompatibilityCheckerProps {
  onViewMatchingDonors?: (bloodGroup: string) => void;
}

const BloodCompatibilityChecker = ({ onViewMatchingDonors }: BloodCompatibilityCheckerProps) => {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"receive" | "donate">("receive");
  const [selectedType, setSelectedType] = useState<BloodType>("O+");
  const [poolCounts, setPoolCounts] = useState<Record<string, PoolCount>>({});
  const [poolLoaded, setPoolLoaded] = useState(false);

  useEffect(() => {
    let mounted = true;
    const fetchPool = async () => {
      try {
        const { data, error } = await (supabase.rpc as any)("get_public_donor_insights");
        if (error) throw error;
        if (!mounted || !data) return;

        const counts: Record<string, PoolCount> = {};
        BLOOD_TYPES.forEach((t) => {
          counts[t] = { total: 0, available: 0 };
        });

        const rawGroups = Array.isArray(data.blood_groups) ? data.blood_groups : [];
        rawGroups.forEach((g: any) => {
          if (g.group && counts[g.group]) {
            counts[g.group] = {
              total: Number(g.total) || 0,
              available: Number(g.available) || 0,
            };
          }
        });

        setPoolCounts(counts);
        setPoolLoaded(true);
      } catch (err) {
        console.error("Failed to fetch donor pool counts:", err);
      }
    };

    fetchPool();
    return () => {
      mounted = false;
    };
  }, []);

  const compatibleTypes = useMemo(() => {
    return mode === "receive"
      ? COMPATIBILITY[selectedType].receiveFrom
      : COMPATIBILITY[selectedType].donateTo;
  }, [mode, selectedType]);

  const otherCompatibleTypes = useMemo(
    () => compatibleTypes.filter((t) => t !== selectedType),
    [compatibleTypes, selectedType]
  );

  const exactPool = poolCounts[selectedType] || { total: 0, available: 0 };

  const totalCompatibleAvailable = useMemo(
    () => compatibleTypes.reduce((sum, t) => sum + (poolCounts[t]?.available || 0), 0),
    [compatibleTypes, poolCounts]
  );

  const totalCompatibleDonors = useMemo(
    () => compatibleTypes.reduce((sum, t) => sum + (poolCounts[t]?.total || 0), 0),
    [compatibleTypes, poolCounts]
  );

  const handleViewDonors = (bloodGroup: string) => {
    if (onViewMatchingDonors) {
      onViewMatchingDonors(bloodGroup);
    } else {
      navigate(`/?bloodGroup=${encodeURIComponent(bloodGroup)}`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Selector Card */}
      <section className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-4">
        <div>
          <h2 className="font-display font-extrabold text-lg text-foreground tracking-tight">
            Compatibility Match
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Instant red blood cell compatibility with live donor availability
          </p>
        </div>

        {/* Mode Toggle */}
        <div className="grid grid-cols-2 p-1 rounded-full bg-muted/80 dark:bg-white/[0.06] gap-1">
          <button
            type="button"
            onClick={() => setMode("receive")}
            className={cn(
              "min-h-[42px] px-3 py-2 rounded-full text-xs font-display font-bold transition-[color,background-color,box-shadow] duration-150",
              mode === "receive"
                ? "bg-[#12151C] text-white dark:bg-primary shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Recipient Needs
          </button>
          <button
            type="button"
            onClick={() => setMode("donate")}
            className={cn(
              "min-h-[42px] px-3 py-2 rounded-full text-xs font-display font-bold transition-[color,background-color,box-shadow] duration-150",
              mode === "donate"
                ? "bg-[#12151C] text-white dark:bg-primary shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Donor Can Give To
          </button>
        </div>

        {/* 4x2 Blood Type Pill Grid */}
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {mode === "receive" ? "Select Recipient Blood Type" : "Select Donor Blood Type"}
          </p>
          <div className="grid grid-cols-4 gap-2">
            {BLOOD_TYPES.map((type) => {
              const isSelected = selectedType === type;
              const avail = poolCounts[type]?.available ?? 0;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => setSelectedType(type)}
                  className={cn(
                    "min-h-[52px] rounded-2xl flex flex-col items-center justify-center border transition-[color,background-color,border-color,transform] duration-150 active:scale-95",
                    isSelected
                      ? "bg-primary text-white border-primary shadow-sm"
                      : "bg-background text-foreground border-black/[0.06] dark:border-white/[0.08] hover:border-primary/40"
                  )}
                >
                  <span className="font-display font-extrabold text-sm leading-none tabular-nums">
                    {type}
                  </span>
                  {poolLoaded && (
                    <span
                      className={cn(
                        "text-[10px] font-semibold mt-1 tabular-nums leading-none",
                        isSelected ? "text-white/85" : "text-muted-foreground"
                      )}
                    >
                      {avail} ready
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Universal Donor / Recipient Callouts */}
      {selectedType === "O-" && (
        <div className="rounded-[22px] bg-emerald-500/10 border border-emerald-500/20 px-4 py-3.5 flex items-start gap-3">
          <div className="h-9 w-9 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="font-display font-bold text-xs sm:text-sm text-emerald-800 dark:text-emerald-300">
              Universal Red Cell Donor (O-)
            </p>
            <p className="text-xs text-emerald-700/90 dark:text-emerald-300/80 mt-0.5 leading-relaxed">
              O- red blood cells can safely be transfused to all 8 blood types in emergencies. O- recipients can only receive O-.
            </p>
          </div>
        </div>
      )}

      {selectedType === "AB+" && (
        <div className="rounded-[22px] bg-violet-500/10 border border-violet-500/20 px-4 py-3.5 flex items-start gap-3">
          <div className="h-9 w-9 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="font-display font-bold text-xs sm:text-sm text-violet-800 dark:text-violet-300">
              Universal Red Cell Recipient (AB+)
            </p>
            <p className="text-xs text-violet-700/90 dark:text-violet-300/80 mt-0.5 leading-relaxed">
              AB+ recipients can safely receive red blood cells from all 8 blood types. AB+ donors can donate red cells to AB+.
            </p>
          </div>
        </div>
      )}

      {/* Exact Match Highlight Card */}
      <section className="rounded-[24px] bg-card border border-primary/25 p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-14 w-14 rounded-[18px] bg-primary text-white flex flex-col items-center justify-center shrink-0">
              <span className="font-display font-extrabold text-xl leading-none tabular-nums">
                {selectedType}
              </span>
              <span className="text-[9px] font-bold uppercase tracking-wider text-white/80 mt-0.5">
                Exact
              </span>
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold uppercase tracking-wide">
                <CheckCircle2 className="h-3 w-3" />
                Best Match
              </div>
              <h3 className="font-display font-extrabold text-base text-foreground mt-1">
                {mode === "receive"
                  ? `${selectedType} Exact Donor Match`
                  : `${selectedType} Exact Recipient Match`}
              </h3>
              <p className="text-xs text-muted-foreground">
                {poolLoaded
                  ? `${exactPool.available} available now · ${exactPool.total} registered`
                  : "Preferred first-choice transfusion match"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleViewDonors(selectedType)}
            className="h-10 px-3.5 rounded-full bg-primary/10 text-primary font-display font-bold text-xs inline-flex items-center gap-1 shrink-0 hover:bg-primary/15 transition-colors active:scale-95"
          >
            View
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Compatible Types Grid */}
        <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-foreground">
              {mode === "receive"
                ? `All Compatible Donor Types (${compatibleTypes.length})`
                : `All Compatible Recipients (${compatibleTypes.length})`}
            </p>
            {poolLoaded && (
              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {totalCompatibleAvailable} ready · {totalCompatibleDonors} pool
              </span>
            )}
          </div>

          {otherCompatibleTypes.length === 0 ? (
            <div className="rounded-2xl bg-muted/50 px-4 py-3 text-xs text-muted-foreground">
              {mode === "receive"
                ? `${selectedType} can only receive from exact ${selectedType} donors.`
                : `${selectedType} red blood cells can only be donated to ${selectedType} recipients.`}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {otherCompatibleTypes.map((type) => {
                const count = poolCounts[type] || { total: 0, available: 0 };
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => handleViewDonors(type)}
                    className="rounded-2xl bg-background border border-black/[0.06] dark:border-white/[0.08] p-3 text-left flex items-center justify-between gap-2 hover:border-primary/40 transition-colors active:scale-[0.98]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-9 w-9 rounded-xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-display font-extrabold text-xs flex items-center justify-center shrink-0 tabular-nums">
                        {type}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground leading-tight">
                          {poolLoaded ? `${count.available} ready` : "Compatible"}
                        </p>
                        <p className="text-[10px] text-muted-foreground tabular-nums">
                          {poolLoaded ? `${count.total} total` : "RBC match"}
                        </p>
                      </div>
                    </div>
                    <Droplet className="h-3.5 w-3.5 text-emerald-500 fill-emerald-500/20 shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* One-Tap Action Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <Button
            type="button"
            onClick={() => handleViewDonors(selectedType)}
            className="h-12 rounded-full font-display font-bold text-sm"
          >
            <Users className="h-4 w-4 mr-1.5" />
            View {selectedType} Donors{poolLoaded ? ` (${exactPool.available})` : ""}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate(`/request-blood?blood_group=${encodeURIComponent(selectedType)}`)}
            className="h-12 rounded-full font-display font-bold text-sm border-black/[0.1] dark:border-white/[0.12]"
          >
            <Send className="h-4 w-4 mr-1.5" />
            Request {selectedType} Blood
          </Button>
        </div>
      </section>
    </div>
  );
};

export default BloodCompatibilityChecker;
