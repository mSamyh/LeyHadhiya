import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { AppHeader } from "@/components/AppHeader";
import { BottomNav } from "@/components/BottomNav";
import { LocationSelector } from "@/components/LocationSelector";
import { MobileOtpVerifier, OtpVerifiedResult } from "@/components/MobileOtpVerifier";
import { useReferenceData, FALLBACK_BLOOD_GROUPS } from "@/contexts/ReferenceDataContext";
import { displayMaldivesPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import {
  Droplet,
  CheckCircle2,
  User,
  MapPin,
  ShieldCheck,
  Loader2,
  ArrowRight,
} from "lucide-react";

const Register = () => {
  const { bloodGroupCodes } = useReferenceData();
  const bloodGroups = bloodGroupCodes.length > 0 ? bloodGroupCodes : FALLBACK_BLOOD_GROUPS;

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [existingUserId, setExistingUserId] = useState<string | null>(null);
  const [existingPhone, setExistingPhone] = useState<string>("");
  const [alreadyDonor, setAlreadyDonor] = useState(false);

  const [fullName, setFullName] = useState("");
  const [bloodGroup, setBloodGroup] = useState("");
  const [atoll, setAtoll] = useState("");
  const [island, setIsland] = useState("");
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<"details" | "verify">("details");

  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    let mounted = true;
    const loadSession = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!mounted) return;
      if (user) {
        setExistingUserId(user.id);
        const { data: prof } = await supabase
          .from("profiles")
          .select("full_name, phone, blood_group, atoll, island, user_type, is_donor")
          .eq("id", user.id)
          .maybeSingle();

        const profAny = prof as any;
        if (mounted && profAny) {
          const prof = profAny;
          setExistingPhone(prof.phone || "");
          if (prof.full_name && !prof.full_name.startsWith("Member ")) {
            setFullName(prof.full_name);
          }
          if (prof.blood_group) setBloodGroup(prof.blood_group);
          if (prof.atoll) setAtoll(prof.atoll);
          if (prof.island) setIsland(prof.island);
          if (prof.is_donor || prof.user_type === "donor" || prof.user_type === "both") {
            setAlreadyDonor(true);
          }
        }
      }
      setCheckingAuth(false);
    };
    loadSession();
    return () => {
      mounted = false;
    };
  }, []);

  const canContinue = Boolean(fullName.trim() && bloodGroup && atoll && island);

  const handleActivateDonor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canContinue) {
      toast({
        variant: "destructive",
        title: "Missing details",
        description: "Please enter your name, blood group, atoll, and island.",
      });
      return;
    }

    // If user is already mobile-verified, activate donor profile directly!
    if (existingUserId) {
      setSaving(true);
      try {
        const { error } = await supabase
          .from("profiles")
          .update({
            full_name: fullName.trim(),
            blood_group: bloodGroup,
            atoll,
            island,
            district: `${atoll} - ${island}`,
            user_type: "both",
            is_donor: true,
            is_available: true,
            availability_status: "available",
          })
          .eq("id", existingUserId);

        if (error) throw error;

        toast({
          title: "You're now a registered donor!",
          description: "Thank you for joining the Maldives blood donor network.",
        });
        navigate("/profile", { replace: true });
      } catch (err: any) {
        toast({
          variant: "destructive",
          title: "Could not save donor profile",
          description: err?.message || "Please try again.",
        });
      } finally {
        setSaving(false);
      }
      return;
    }

    // Otherwise proceed to inline Mobile + OTP verification
    setStep("verify");
  };

  const handleOtpVerified = (res: OtpVerifiedResult) => {
    toast({
      title: "Welcome to LeyHadhiya!",
      description: `Your donor account (${displayMaldivesPhone(res.phone)}) is now active.`,
    });
    navigate("/profile", { replace: true });
  };

  return (
    <div className="min-h-screen bg-background pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
      <AppHeader />

      <main className="container mx-auto px-4 py-6 sm:py-8 max-w-lg">
        <div className="rounded-[26px] border border-border/80 bg-card card-shadow p-5 sm:p-7 animate-fade-in">
          {/* Top badge & heading */}
          <div className="flex items-center gap-3 mb-5">
            <div className="h-12 w-12 rounded-2xl bg-gradient-primary flex items-center justify-center shrink-0">
              <Droplet className="h-6 w-6 text-white fill-white/25" />
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight">
                {alreadyDonor ? "Update Donor Profile" : "Become a Blood Donor"}
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {existingUserId
                  ? "Your mobile is already verified — just confirm your donor details."
                  : "Quick 2-step mobile verification — no password needed."}
              </p>
            </div>
          </div>

          {checkingAuth ? (
            <div className="space-y-3 py-4">
              <div className="h-11 rounded-xl skeleton-shimmer" />
              <div className="h-20 rounded-xl skeleton-shimmer" />
              <div className="h-11 rounded-xl skeleton-shimmer" />
            </div>
          ) : step === "details" ? (
            <form onSubmit={handleActivateDonor} className="space-y-5">
              {existingPhone && (
                <div className="flex items-center gap-2.5 rounded-xl bg-emerald-500/8 border border-emerald-500/20 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>Verified mobile: {displayMaldivesPhone(existingPhone)}</span>
                </div>
              )}

              {/* Full Name */}
              <div className="space-y-1.5">
                <Label htmlFor="donor-name" className="text-sm font-semibold flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-primary" />
                  Full Name
                </Label>
                <Input
                  id="donor-name"
                  placeholder="e.g. Mohamed Ali"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="h-12 rounded-xl text-base"
                  required
                />
              </div>

              {/* Blood Group Selector Pills */}
              <div className="space-y-2">
                <Label className="text-sm font-semibold flex items-center gap-1.5">
                  <Droplet className="h-3.5 w-3.5 text-primary" />
                  Your Blood Group
                </Label>
                <div className="grid grid-cols-4 gap-2">
                  {bloodGroups.map((bg) => {
                    const active = bloodGroup === bg;
                    return (
                      <button
                        key={bg}
                        type="button"
                        onClick={() => setBloodGroup(bg)}
                        className={cn(
                          "h-12 rounded-xl border text-sm font-extrabold tabular-nums transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95",
                          active
                            ? "bg-primary text-primary-foreground border-primary shadow-sm shadow-primary/25"
                            : "bg-background text-foreground border-border hover:border-primary/40 hover:text-primary"
                        )}
                      >
                        {bg}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Location Selector */}
              <div className="space-y-2">
                <Label className="text-sm font-semibold flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-primary" />
                  Atoll &amp; Island
                </Label>
                <LocationSelector
                  selectedAtoll={atoll}
                  selectedIsland={island}
                  onAtollChange={setAtoll}
                  onIslandChange={setIsland}
                />
              </div>

              <Button
                type="submit"
                variant="gradient"
                size="lg"
                disabled={saving || !canContinue}
                className="w-full h-12 rounded-xl font-bold text-sm sm:text-base btn-press"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving donor profile...
                  </>
                ) : existingUserId ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Activate Donor Profile
                  </>
                ) : (
                  <>
                    Continue to Mobile Verification
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </form>
          ) : (
            <div className="space-y-4 animate-fade-in">
              <div className="rounded-xl bg-muted/60 border border-border/70 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="text-xs">
                  <span className="font-bold text-foreground">{fullName}</span>
                  <span className="mx-1.5 text-muted-foreground">•</span>
                  <span className="font-extrabold text-primary">{bloodGroup}</span>
                  <span className="mx-1.5 text-muted-foreground">•</span>
                  <span className="text-muted-foreground">{atoll} - {island}</span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setStep("details")}
                  className="h-7 px-2 text-xs font-semibold text-primary"
                >
                  Edit
                </Button>
              </div>

              <MobileOtpVerifier
                purpose="Donor Registration"
                sendButtonLabel="Verify Mobile & Register"
                donorDetails={{
                  full_name: fullName.trim(),
                  blood_group: bloodGroup,
                  atoll,
                  island,
                  district: `${atoll} - ${island}`,
                }}
                onVerified={handleOtpVerified}
              />
            </div>
          )}
        </div>
      </main>

      <BottomNav />
    </div>
  );
};

export default Register;
