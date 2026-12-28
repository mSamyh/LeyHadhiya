import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import { HospitalCombobox } from "@/components/HospitalCombobox";
import { useToast } from "@/hooks/use-toast";
import {
  awardDonationPoints,
  getPointsPerDonation,
  syncLastDonationDate,
} from "@/lib/donationPoints";
import { addDays, differenceInDays, format, subDays } from "date-fns";
import {
  AlertTriangle,
  Building2,
  Calendar as CalendarIcon,
  Check,
  Droplet,
  Loader2,
  Minus,
  Plus,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface RecordDonationSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  donorName: string;
  onSuccess?: (result: { pointsAwarded: number; donationDate: string; hospitalName: string }) => void;
}

type DateQuickMode = "today" | "yesterday" | "custom";

export function RecordDonationSheet({
  open,
  onOpenChange,
  userId,
  donorName,
  onSuccess,
}: RecordDonationSheetProps) {
  const { toast } = useToast();
  const [dateMode, setDateMode] = useState<DateQuickMode>("today");
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [hospitalName, setHospitalName] = useState("");
  const [units, setUnits] = useState(1);
  const [notes, setNotes] = useState("");
  const [pointsPerDonation, setPointsPerDonation] = useState(100);
  const [existingDates, setExistingDates] = useState<{ donation_date: string; hospital_name: string }[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !userId) return;
    let active = true;
    setDateMode("today");
    setSelectedDate(new Date());
    setUnits(1);
    setNotes("");

    Promise.all([
      getPointsPerDonation(),
      supabase
        .from("donation_history")
        .select("donation_date, hospital_name")
        .eq("donor_id", userId)
        .order("donation_date", { ascending: false }),
    ]).then(([pts, histRes]) => {
      if (!active) return;
      setPointsPerDonation(Number(pts) || 100);
      if (histRes.data) setExistingDates(histRes.data);
    });

    return () => {
      active = false;
    };
  }, [open, userId]);

  const conflictInfo = useMemo(() => {
    if (!selectedDate || existingDates.length === 0) return null;
    for (const d of existingDates) {
      const existing = new Date(d.donation_date);
      const diff = Math.abs(differenceInDays(selectedDate, existing));
      if (diff < 90) {
        return {
          date: existing,
          hospital: d.hospital_name,
          waitDays: Math.max(0, 90 - diff),
        };
      }
    }
    return null;
  }, [selectedDate, existingDates]);

  const nextEligibleDate = useMemo(() => addDays(selectedDate, 90), [selectedDate]);

  const pickQuickMode = (mode: DateQuickMode) => {
    setDateMode(mode);
    if (mode === "today") setSelectedDate(new Date());
    else if (mode === "yesterday") setSelectedDate(subDays(new Date(), 1));
  };

  const handleSave = async () => {
    if (!hospitalName.trim()) {
      toast({
        variant: "destructive",
        title: "Hospital required",
        description: "Pick or type the hospital where you donated.",
      });
      return;
    }
    if (conflictInfo) {
      toast({
        variant: "destructive",
        title: "Too soon to log",
        description: `Donations must be at least 90 days apart. Your donation on ${format(conflictInfo.date, "MMM d, yyyy")} is within 90 days.`,
      });
      return;
    }

    setSaving(true);
    try {
      const formattedDate = format(selectedDate, "yyyy-MM-dd");
      const { data: newDonation, error: historyError } = await supabase
        .from("donation_history")
        .insert({
          donor_id: userId,
          donation_date: formattedDate,
          hospital_name: hospitalName.trim(),
          units_donated: units,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        } as any)
        .select()
        .single();

      if (historyError) {
        if (historyError.code === "23505") {
          toast({
            variant: "destructive",
            title: "Already recorded",
            description: "You already logged a donation on this date.",
          });
        } else {
          toast({
            variant: "destructive",
            title: "Could not save donation",
            description: historyError.message,
          });
        }
        return;
      }

      let awarded = false;
      if (newDonation) {
        awarded = await awardDonationPoints(userId, newDonation.id, hospitalName.trim(), pointsPerDonation);
      }
      await syncLastDonationDate(userId);

      try {
        const { notifyNewDonation } = await import("@/lib/telegramNotifications");
        await notifyNewDonation({
          donor_name: donorName,
          hospital_name: hospitalName.trim(),
          donation_date: formattedDate,
          units_donated: units,
        });
      } catch {
        // non-blocking admin notification
      }

      toast({
        title: "Donation logged!",
        description: awarded
          ? `You earned +${pointsPerDonation} points. Next eligible ${format(nextEligibleDate, "MMM d, yyyy")}.`
          : `Saved! Next eligible ${format(nextEligibleDate, "MMM d, yyyy")}.`,
      });

      const savedHospital = hospitalName.trim();
      setHospitalName("");
      setNotes("");
      onOpenChange(false);
      onSuccess?.({
        pointsAwarded: awarded ? pointsPerDonation : 0,
        donationDate: formattedDate,
        hospitalName: savedHospital,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-[28px] p-0 overflow-hidden border-border/60 bg-card gap-0 max-h-[90dvh] flex flex-col">
        {/* Crisp header */}
        <DialogHeader className="px-5 pt-5 pb-4 border-b border-border/50 text-left shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-primary/10 flex items-center justify-center shrink-0">
              <Droplet className="h-5 w-5 text-primary fill-primary/25" />
            </div>
            <div>
              <DialogTitle className="font-display text-lg font-extrabold tracking-tight text-foreground">
                Log a Donation
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Takes under 10 seconds · updates your 90-day timer &amp; points
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Scrollable body */}
        <div className="px-5 py-4 space-y-5 overflow-y-auto overscroll-contain flex-1">
          {/* 1. Quick Date Picker */}
          <div className="space-y-2.5">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              When did you donate?
            </Label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "today", label: "Today", sub: format(new Date(), "MMM d") },
                  { id: "yesterday", label: "Yesterday", sub: format(subDays(new Date(), 1), "MMM d") },
                  { id: "custom", label: "Pick Date", sub: dateMode === "custom" ? format(selectedDate, "MMM d") : "Calendar" },
                ] as const
              ).map((chip) => {
                const active = dateMode === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => pickQuickMode(chip.id)}
                    className={cn(
                      "min-h-[54px] rounded-2xl border px-3 py-2 text-left transition-colors active:scale-[0.98]",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border/70 bg-muted/30 text-foreground hover:bg-muted/60"
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">{chip.label}</span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </div>
                    <p
                      className={cn(
                        "text-[11px] mt-0.5 tabular-nums",
                        active ? "text-primary-foreground/85" : "text-muted-foreground"
                      )}
                    >
                      {chip.sub}
                    </p>
                  </button>
                );
              })}
            </div>

            {dateMode === "custom" && (
              <div className="rounded-2xl border border-border/60 bg-background p-2 flex justify-center">
                <Calendar
                  mode="single"
                  selected={selectedDate}
                  onSelect={(d) => d && setSelectedDate(d)}
                  disabled={(d) => d > new Date()}
                  initialFocus
                />
              </div>
            )}
          </div>

          {/* 2. Hospital */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-primary" />
              Hospital or Blood Bank
            </Label>
            <HospitalCombobox
              value={hospitalName}
              onChange={setHospitalName}
              placeholder="Search hospital (e.g. IGMH, ADK, Treetop)..."
              triggerClassName="h-12 rounded-2xl border-border/70 bg-background text-sm font-medium"
              allowCustom
            />
          </div>

          {/* 3. Units + Notes (compact row) */}
          <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-3">
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Units
              </Label>
              <div className="h-12 rounded-2xl border border-border/70 bg-background flex items-center justify-between px-2">
                <button
                  type="button"
                  onClick={() => setUnits((u) => Math.max(1, u - 1))}
                  className="h-8 w-8 rounded-xl bg-muted/60 hover:bg-muted flex items-center justify-center text-foreground transition-colors"
                  aria-label="Decrease units"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="text-sm font-extrabold tabular-nums">{units}</span>
                <button
                  type="button"
                  onClick={() => setUnits((u) => Math.min(2, u + 1))}
                  className="h-8 w-8 rounded-xl bg-muted/60 hover:bg-muted flex items-center justify-center text-foreground transition-colors"
                  aria-label="Increase units"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Note <span className="font-normal normal-case">(optional)</span>
              </Label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Whole blood, emergency drive"
                className="h-12 rounded-2xl border-border/70 bg-background text-sm"
                maxLength={120}
              />
            </div>
          </div>

          {/* 4. Conflict Warning OR Live Impact Preview */}
          {conflictInfo ? (
            <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-3.5 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed text-destructive">
                <p className="font-bold">90-day safety gap required</p>
                <p className="mt-0.5 opacity-90">
                  You already logged a donation on {format(conflictInfo.date, "MMM d, yyyy")} at{" "}
                  {conflictInfo.hospital}. Wait {conflictInfo.waitDays} more day
                  {conflictInfo.waitDays === 1 ? "" : "s"}.
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/8 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-emerald-500/15 flex items-center justify-center shrink-0">
                  <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground">
                    +{pointsPerDonation} Reward Points
                  </p>
                  <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
                    <CalendarIcon className="h-3 w-3 shrink-0" />
                    Next eligible {format(nextEligibleDate, "MMM d, yyyy")}
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold shrink-0">
                +1 life
              </span>
            </div>
          )}
        </div>

        {/* Sticky Footer CTA */}
        <div className="px-5 py-4 border-t border-border/50 bg-card shrink-0 flex items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-12 rounded-2xl px-4 font-semibold"
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={saving || !!conflictInfo || !hospitalName.trim()}
            className="h-12 flex-1 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Saving...
              </>
            ) : (
              <>
                <Check className="h-4 w-4 mr-1.5" />
                Save Donation
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
