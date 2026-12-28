import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  User,
  Building2,
  Phone,
  AlertTriangle,
  FileText,
  Droplet,
  ShieldCheck,
  Loader2,
  Send,
  Users,
  Check,
  Pencil,
  MapPin,
} from "lucide-react";
import { HospitalCombobox } from "@/components/HospitalCombobox";
import { LocationSelector } from "@/components/LocationSelector";
import { AppHeader } from "@/components/AppHeader";
import { BottomNav } from "@/components/BottomNav";
import { MobileOtpVerifier, OtpVerifiedResult } from "@/components/MobileOtpVerifier";
import { addHours } from "date-fns";
import {
  useReferenceData,
  FALLBACK_BLOOD_GROUPS,
  FALLBACK_URGENCY_OPTIONS,
  FALLBACK_EMERGENCY_TYPES,
} from "@/contexts/ReferenceDataContext";
import { normalizeMaldivesPhone, isValidMaldivesPhone, displayMaldivesPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { logger } from "@/lib/logger";

type WizardStep = 1 | 2 | 3;

const WIZARD_STEPS: { step: WizardStep; label: string; title: string }[] = [
  { step: 1, label: "1. Blood", title: "Blood needed" },
  { step: 2, label: "2. Location", title: "Patient & location" },
  { step: 3, label: "3. Contact", title: "Contact & publish" },
];

const URGENCY_PILLS = [
  { value: "normal", label: "Standard", activeClass: "bg-foreground text-background border-foreground" },
  { value: "urgent", label: "Urgent", activeClass: "bg-amber-500 text-white border-amber-500" },
  { value: "Emergency", label: "Emergency", activeClass: "bg-primary text-white border-primary" },
];

const RequestBlood = () => {
  const { bloodGroupCodes, urgencyOptions, emergencyTypes } = useReferenceData();
  const bloodGroups = bloodGroupCodes.length > 0 ? bloodGroupCodes : FALLBACK_BLOOD_GROUPS;
  const neededBeforeOptions =
    urgencyOptions.length > 0
      ? urgencyOptions.map((opt) => ({ value: opt.value, label: opt.label }))
      : FALLBACK_URGENCY_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label }));
  const emergencyTypesList = emergencyTypes.length > 0 ? emergencyTypes : FALLBACK_EMERGENCY_TYPES;

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [verifiedPhone, setVerifiedPhone] = useState<string>("");
  const [showInlineOtp, setShowInlineOtp] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedAtoll, setSelectedAtoll] = useState("");
  const [selectedIsland, setSelectedIsland] = useState("");
  const [matchPreview, setMatchPreview] = useState<{ total_compatible: number; same_island: number; same_atoll: number } | null>(null);
  const [neededBeforeOption, setNeededBeforeOption] = useState("6");
  const [customDateTime, setCustomDateTime] = useState("");
  const [formData, setFormData] = useState({
    patientName: "",
    bloodGroup: typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("blood_group") || "" : "",
    unitsNeeded: "1",
    hospitalName: "",
    contactName: "",
    contactPhone: "",
    urgency: "urgent",
    emergencyType: "",
    customEmergency: "",
    notes: "",
  });

  const navigate = useNavigate();
  const { toast } = useToast();

  // Check if user is already signed in (do NOT redirect guests — let them fill & verify inline!)
  useEffect(() => {
    let mounted = true;
    const loadUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!mounted || !user) return;
      setCurrentUserId(user.id);

      const { data: prof } = await supabase
        .from("profiles")
        .select("full_name, phone")
        .eq("id", user.id)
        .maybeSingle();

      if (mounted && prof) {
        setVerifiedPhone(prof.phone || "");
        setFormData((prev) => ({
          ...prev,
          contactName:
            prev.contactName ||
            (prof.full_name && !prof.full_name.startsWith("Member ") ? prof.full_name : ""),
          contactPhone: prev.contactPhone || prof.phone || "",
        }));
      }
    };
    loadUser();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!formData.bloodGroup) {
      setMatchPreview(null);
      return;
    }
    (supabase.rpc as any)("preview_matching_donor_count", {
      p_blood_group: formData.bloodGroup,
      p_atoll: selectedAtoll || null,
      p_island: selectedIsland || null,
    }).then(({ data, error }: any) => {
      if (!active || error || !data) return;
      const row = Array.isArray(data) ? data[0] : data;
      if (row) setMatchPreview(row);
    });
    return () => {
      active = false;
    };
  }, [formData.bloodGroup, selectedAtoll, selectedIsland]);



  const submitBloodRequest = async (userId: string, verifiedLocalPhone?: string) => {
    setIsSubmitting(true);
    try {
      const emergencyTypeValue =
        formData.emergencyType === "custom" ? formData.customEmergency : formData.emergencyType;
      const district = [selectedAtoll, selectedIsland].filter(Boolean).join(" - ") || formData.hospitalName;
      const normalizedContactPhone =
        normalizeMaldivesPhone(formData.contactPhone) || verifiedLocalPhone || "";

      let neededBefore: string | null = null;
      if (neededBeforeOption && neededBeforeOption !== "custom") {
        neededBefore = addHours(new Date(), parseInt(neededBeforeOption)).toISOString();
      } else if (neededBeforeOption === "custom" && customDateTime) {
        neededBefore = new Date(customDateTime).toISOString();
      }

      const { data: insertedRequest, error: requestError } = await supabase
        .from("blood_requests")
        .insert({
          patient_name: formData.patientName.trim(),
          blood_group: formData.bloodGroup,
          units_needed: Math.max(1, parseInt(formData.unitsNeeded) || 1),
          hospital_name: formData.hospitalName,
          atoll: selectedAtoll || null,
          island: selectedIsland || null,
          contact_name: formData.contactName.trim(),
          contact_phone: normalizedContactPhone,
          urgency: formData.urgency,
          emergency_type: emergencyTypeValue || "General",
          notes: formData.notes.trim() || null,
          requested_by: userId,
          needed_before: neededBefore,
        } as any)
        .select("id")
        .single();

      if (requestError || !insertedRequest?.id) throw requestError || new Error("Failed to save request");

      // Dispatch donor SMS bound to saved request_id and surface any dispatch error clearly
      const { data: smsData, error: smsError } = await supabase.functions.invoke("send-blood-request-sms", {
        body: { request_id: insertedRequest.id },
      });

      if (smsError || smsData?.success === false) {
        logger.error("SMS notification error:", smsError || smsData?.error);
        toast({
          title: "Blood request posted",
          description: "Your request is live, though SMS alerts could not be delivered right now.",
        });
      } else {
        const count = smsData?.notifiedCount ?? 0;
        toast({
          title: "Blood request posted!",
          description:
            count > 0
              ? `Your request is live and SMS alerts were sent to ${count} compatible local donor${count === 1 ? "" : "s"}.`
              : "Your request is live and visible to all donors.",
        });
      }
      navigate("/blood-requests", { replace: true });
    } catch (err: any) {
      logger.error("Error submitting blood request:", err);
      toast({
        variant: "destructive",
        title: "Could not submit request",
        description: err?.message || "Please check the fields and try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    // Enter key inside earlier steps should advance the wizard, never publish
    if (step < 3) {
      handleNext();
      return;
    }
    if (!validateStep1()) {
      goToStep(1);
      return;
    }
    if (!validateStep2()) {
      goToStep(2);
      return;
    }
    if (!formData.contactName.trim()) {
      setStepErrors({ contactName: "Contact person name is required." });
      return;
    }

    if (!formData.bloodGroup) {
      toast({ variant: "destructive", title: "Select blood group", description: "Choose the required blood type." });
      return;
    }
    if (!formData.hospitalName) {
      toast({ variant: "destructive", title: "Select hospital", description: "Please pick the hospital." });
      return;
    }
    if (!isValidMaldivesPhone(formData.contactPhone)) {
      setStepErrors({ contactPhone: "Enter a 7-digit Maldives mobile starting with 7 or 9." });
      toast({
        variant: "destructive",
        title: "Valid Maldives mobile required",
        description: "Enter a 7-digit mobile number starting with 7 or 9.",
      });
      return;
    }

    if (currentUserId) {
      await submitBloodRequest(currentUserId, verifiedPhone);
    } else {
      // Open inline Mobile + OTP verification step right here — no donor signup needed!
      setShowInlineOtp(true);
    }
  };

  const handleInlineOtpVerified = async (res: OtpVerifiedResult) => {
    setCurrentUserId(res.userId);
    setVerifiedPhone(res.phone);
    setShowInlineOtp(false);
    await submitBloodRequest(res.userId, res.phone);
  };


  // ---- 3-step wizard state ----
  const hospitalAutoLoc = useRef<{ atoll: string; island: string } | null>(null);
  const hospitalAutoRestores = useRef(0);
  const [step, setStep] = useState<WizardStep>(1);
  const [maxStepReached, setMaxStepReached] = useState<WizardStep>(1);
  const [stepErrors, setStepErrors] = useState<Record<string, string>>({});
  const topRef = useRef<HTMLDivElement | null>(null);

  const goToStep = (next: WizardStep) => {
    setStepErrors({});
    setStep(next);
    setMaxStepReached((prev) => (next > prev ? next : prev));
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  };

  const validateStep1 = () => {
    const errs: Record<string, string> = {};
    if (!formData.bloodGroup) errs.bloodGroup = "Please choose the blood group needed.";
    const units = parseInt(formData.unitsNeeded);
    if (!formData.unitsNeeded || isNaN(units) || units < 1) errs.unitsNeeded = "Enter at least 1 unit.";
    if (neededBeforeOption === "custom" && !customDateTime) errs.neededBefore = "Pick the date & time needed.";
    setStepErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const validateStep2 = () => {
    const errs: Record<string, string> = {};
    if (!formData.patientName.trim()) errs.patientName = "Patient name is required.";
    if (!formData.hospitalName) errs.hospitalName = "Please pick the hospital or health center.";
    if (!selectedAtoll || !selectedIsland) errs.location = "Select the atoll and island.";
    if (formData.emergencyType === "custom" && !formData.customEmergency.trim())
      errs.customEmergency = "Please specify the case type.";
    setStepErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleNext = () => {
    if (step === 1 && validateStep1()) goToStep(2);
    else if (step === 2 && validateStep2()) goToStep(3);
  };

  const handleBack = () => {
    if (showInlineOtp) {
      setShowInlineOtp(false);
      return;
    }
    if (step > 1) goToStep((step - 1) as WizardStep);
    else navigate(-1);
  };

  // LocationSelector can clear a pre-filled island before its island list loads; restore the hospital's island once.
  useEffect(() => {
    const auto = hospitalAutoLoc.current;
    if (!auto || !auto.island) return;
    if (selectedAtoll !== auto.atoll) return;
    if (!selectedIsland && hospitalAutoRestores.current < 3) {
      hospitalAutoRestores.current += 1;
      const t = setTimeout(() => {
        setSelectedIsland((prev) => prev || auto.island);
      }, 350);
      return () => clearTimeout(t);
    }
  }, [selectedAtoll, selectedIsland]);

  const clearError = (key: string) =>
    setStepErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });

  const urgencyLabel =
    URGENCY_PILLS.find((u) => u.value.toLowerCase() === formData.urgency.toLowerCase())?.label || formData.urgency;

  const fieldError = (key: string) =>
    stepErrors[key] ? (
      <p role="alert" className="text-[11px] font-semibold text-destructive mt-1">
        {stepErrors[key]}
      </p>
    ) : null;

  const summaryParts = [
    formData.bloodGroup,
    `${formData.unitsNeeded || 1} unit${Number(formData.unitsNeeded) > 1 ? "s" : ""}`,
    urgencyLabel,
    formData.hospitalName,
    [selectedAtoll, selectedIsland].filter(Boolean).join(" · "),
  ].filter(Boolean);

  return (
    <div
      ref={topRef}
      className="min-h-screen bg-background pb-[calc(7.5rem+env(safe-area-inset-bottom))] lg:pb-12"
    >
      <AppHeader />

      <main className="container mx-auto px-4 pt-2 pb-3 max-w-xl">
        {/* Wizard step header */}
        <div className="flex items-center justify-between gap-3 mb-2">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground tap-target -ml-1 px-1"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{showInlineOtp ? "Back to form" : "Back"}</span>
          </button>
          <span className="inline-flex items-center rounded-full bg-primary/10 text-primary px-3 py-1 text-[11px] font-extrabold tabular-nums">
            Step {step} of 3
          </span>
        </div>

        {/* 3-segment progress bar */}
        <div className="grid grid-cols-3 gap-2 mb-3" aria-label="Request progress">
          {WIZARD_STEPS.map((s) => {
            const done = s.step < step;
            const current = s.step === step;
            const reachable = s.step <= maxStepReached && s.step < step && !showInlineOtp;
            return (
              <button
                key={s.step}
                type="button"
                disabled={!reachable}
                onClick={() => reachable && goToStep(s.step)}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex flex-col gap-1.5 text-left disabled:cursor-default",
                  reachable && "cursor-pointer active:opacity-70"
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-full rounded-full transition-colors duration-300",
                    done ? "bg-primary/60" : current ? "bg-primary" : "bg-muted"
                  )}
                />
                <span
                  className={cn(
                    "flex items-center gap-1 text-[11px] font-bold truncate transition-colors",
                    current ? "text-foreground" : done ? "text-primary" : "text-muted-foreground"
                  )}
                >
                  {done && <Check className="h-3 w-3 shrink-0" strokeWidth={3} />}
                  {s.label}
                </span>
              </button>
            );
          })}
        </div>

        {showInlineOtp ? (
          /* Inline Mobile + OTP Verification Step (No donor registration required!) */
          <div className="flutter-card p-5 sm:p-7 animate-fade-in space-y-5">
            <div className="flex items-start gap-3">
              <div className="h-11 w-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-display text-xl font-extrabold text-foreground">
                  Verify Mobile to Post Request
                </h1>
                <p className="text-xs sm:text-sm text-muted-foreground mt-1 leading-relaxed">
                  Quick 6-digit SMS verification confirms your request and saves it in your account so you can update or mark it fulfilled anytime — no donor registration required.
                </p>
              </div>
            </div>

            {/* Summary pill of pending request */}
            <div className="rounded-xl bg-muted/60 border border-border/70 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 rounded-md bg-primary text-primary-foreground font-extrabold tabular-nums">
                  {formData.bloodGroup}
                </span>
                <span className="font-semibold text-foreground truncate">
                  {formData.unitsNeeded} unit{Number(formData.unitsNeeded) > 1 ? "s" : ""} · {formData.hospitalName}
                </span>
              </div>
            </div>

            <MobileOtpVerifier
              compact
              initialPhone={formData.contactPhone}
              fullName={formData.contactName.trim()}
              purpose="Blood Request Verification"
              sendButtonLabel="Send SMS Code & Post"
              onPhoneChange={(p) => setFormData((prev) => ({ ...prev, contactPhone: p }))}
              onVerified={handleInlineOtpVerified}
            />
          </div>
        ) : (
          <form onSubmit={handleFormSubmit} noValidate className="space-y-2.5">
            <div key={step} className="flutter-card p-3.5 sm:p-6 animate-fade-in">
              {/* Step title */}
              <div className="flex items-center gap-2.5 mb-3">
                <span className="h-7 w-7 rounded-full bg-[#12151C] text-white dark:bg-primary text-[12px] font-display font-extrabold flex items-center justify-center shrink-0">
                  {step}
                </span>
                <div className="min-w-0">
                  <h1 className="font-display font-extrabold text-base text-foreground leading-tight">
                    {WIZARD_STEPS[step - 1].title}
                  </h1>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {step === 1
                      ? "Choose the blood group, units and urgency"
                      : step === 2
                      ? "Who needs blood and where"
                      : currentUserId
                      ? `Posting as verified account (${displayMaldivesPhone(verifiedPhone) || "Signed in"})`
                      : "Verify your mobile with OTP to publish instantly"}
                  </p>
                </div>
              </div>

              {step === 1 && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label className="text-sm font-semibold flex items-center gap-1.5">
                      <Droplet className="h-4 w-4 text-primary" />
                      Blood Group Needed *
                    </Label>
                    <div className="grid grid-cols-4 gap-2">
                      {bloodGroups.map((bg) => {
                        const active = formData.bloodGroup === bg;
                        return (
                          <button
                            key={bg}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setFormData((p) => ({ ...p, bloodGroup: bg }));
                              clearError("bloodGroup");
                            }}
                            className={cn(
                              "h-11 rounded-xl border text-sm font-extrabold tabular-nums transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95",
                              active
                                ? "bg-primary text-primary-foreground border-primary shadow-sm"
                                : "bg-background text-foreground border-border hover:border-primary/40",
                              stepErrors.bloodGroup && !active && "border-destructive/50"
                            )}
                          >
                            {bg}
                          </button>
                        );
                      })}
                    </div>
                    {fieldError("bloodGroup")}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <Label htmlFor="units" className="text-xs font-semibold">
                        Units Needed *
                      </Label>
                      <Input
                        id="units"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={20}
                        value={formData.unitsNeeded}
                        onChange={(e) => {
                          setFormData((p) => ({ ...p, unitsNeeded: e.target.value }));
                          clearError("unitsNeeded");
                        }}
                        className="h-11 rounded-xl font-bold tabular-nums"
                      />
                      {fieldError("unitsNeeded")}
                    </div>
                    <div className="space-y-1.5 min-w-0">
                      <Label className="text-xs font-semibold flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-primary" />
                        Needed Within
                      </Label>
                      <Select
                        value={neededBeforeOption}
                        onValueChange={(v) => {
                          setNeededBeforeOption(v);
                          clearError("neededBefore");
                        }}
                      >
                        <SelectTrigger className="h-11 rounded-xl">
                          <SelectValue placeholder="Select timeframe" />
                        </SelectTrigger>
                        <SelectContent>
                          {neededBeforeOptions.map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {o.label}
                            </SelectItem>
                          ))}
                          <SelectItem value="custom">Custom date &amp; time</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {neededBeforeOption === "custom" && (
                    <div>
                      <Input
                        type="datetime-local"
                        value={customDateTime}
                        onChange={(e) => {
                          setCustomDateTime(e.target.value);
                          clearError("neededBefore");
                        }}
                        className="h-11 rounded-xl"
                      />
                      {fieldError("neededBefore")}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5 text-primary" />
                      Urgency Level *
                    </Label>
                    <div className="grid grid-cols-3 gap-2">
                      {URGENCY_PILLS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={formData.urgency === opt.value}
                          onClick={() => setFormData((p) => ({ ...p, urgency: opt.value }))}
                          className={cn(
                            "h-10 rounded-full border text-xs font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95",
                            formData.urgency === opt.value
                              ? opt.activeClass
                              : "bg-background text-muted-foreground border-border hover:text-foreground"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-1.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="patient-name" className="text-xs font-semibold flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 text-primary" />
                      Patient Name *
                    </Label>
                    <Input
                      id="patient-name"
                      placeholder="Patient full name"
                      value={formData.patientName}
                      onChange={(e) => {
                        setFormData((p) => ({ ...p, patientName: e.target.value }));
                        clearError("patientName");
                      }}
                      className={cn("h-11 rounded-xl", stepErrors.patientName && "border-destructive")}
                    />
                    {fieldError("patientName")}
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 text-primary" />
                      Hospital / Health Center *
                    </Label>
                    <HospitalCombobox
                      value={formData.hospitalName}
                      onChange={(val) => {
                        setFormData((p) => ({ ...p, hospitalName: val }));
                        clearError("hospitalName");
                      }}
                      onHospitalSelect={(hosp) => {
                        if (hosp) {
                          hospitalAutoLoc.current = { atoll: hosp.atoll || "", island: hosp.island || "" };
                          hospitalAutoRestores.current = 0;
                          setSelectedAtoll(hosp.atoll || "");
                          setSelectedIsland(hosp.island || "");
                          clearError("location");
                        }
                      }}
                    />
                    {fieldError("hospitalName")}
                  </div>

                  <div className="space-y-1.5">
                    {/* Side-by-side on mobile to keep the step on one screen */}
                    <div
                      className="[&>div]:!grid-cols-2 [&>div]:!gap-2 [&>div>div]:!space-y-1 [&_label]:text-[11px] [&_label]:text-muted-foreground [&_button]:rounded-xl [&_button]:h-10"
                      onClick={() => clearError("location")}
                    >
                      <LocationSelector
                        selectedAtoll={selectedAtoll}
                        selectedIsland={selectedIsland}
                        onAtollChange={(a) => {
                          hospitalAutoLoc.current = null;
                          setSelectedAtoll(a);
                          setSelectedIsland("");
                        }}
                        onIslandChange={(i) => {
                          // Ignore spurious clears emitted while a hospital's island is being auto-filled
                          if (!i && hospitalAutoLoc.current && hospitalAutoLoc.current.island) return;
                          setSelectedIsland(i);
                          clearError("location");
                        }}
                      />
                    </div>
                    {fieldError("location")}
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">
                      Reason / Case Type <span className="font-normal text-muted-foreground">(optional)</span>
                    </Label>
                    <Select
                      value={formData.emergencyType}
                      onValueChange={(val) => setFormData((p) => ({ ...p, emergencyType: val }))}
                    >
                      <SelectTrigger className="h-11 rounded-xl">
                        <SelectValue placeholder="e.g. Surgery, Thalassemia" />
                      </SelectTrigger>
                      <SelectContent>
                        {emergencyTypesList.map((et) => (
                          <SelectItem key={(et as any).value ?? (et as any).code} value={(et as any).value ?? (et as any).code}>
                            {et.label}
                          </SelectItem>
                        ))}
                        <SelectItem value="custom">Other</SelectItem>
                      </SelectContent>
                    </Select>
                    {formData.emergencyType === "custom" && (
                      <Input
                        placeholder="Specify case type"
                        value={formData.customEmergency}
                        onChange={(e) => {
                          setFormData((p) => ({ ...p, customEmergency: e.target.value }));
                          clearError("customEmergency");
                        }}
                        className="h-11 rounded-xl mt-2"
                      />
                    )}
                    {fieldError("customEmergency")}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="notes" className="text-xs font-semibold flex items-center gap-1">
                      <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                      Additional Notes <span className="font-normal text-muted-foreground">(optional)</span>
                    </Label>
                    <Textarea
                      id="notes"
                      rows={1}
                      placeholder="Ward number or special instructions..."
                      value={formData.notes}
                      onChange={(e) => setFormData((p) => ({ ...p, notes: e.target.value }))}
                      className="rounded-xl resize-none min-h-[42px] py-2 overflow-hidden"
                    />
                  </div>

                  
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  {/* Compact review summary of steps 1–2 */}
                  <div className="flex items-center gap-2 rounded-2xl bg-muted/60 border border-border/70 pl-2 pr-1.5 py-1.5">
                    <span className="h-8 min-w-8 px-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-extrabold tabular-nums flex items-center justify-center shrink-0">
                      {formData.bloodGroup || "?"}
                    </span>
                    <span className="flex-1 min-w-0 text-xs font-semibold text-foreground leading-snug line-clamp-2 break-words">
                      {summaryParts.slice(1).join(" · ")}
                    </span>
                    <button
                      type="button"
                      onClick={() => goToStep(1)}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 h-8 text-[11px] font-bold text-primary hover:bg-primary/10 shrink-0"
                    >
                      <Pencil className="h-3 w-3" />
                      Edit
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="contact-name" className="text-xs font-semibold flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 text-primary" />
                      Contact Person *
                    </Label>
                    <Input
                      id="contact-name"
                      placeholder="Your name"
                      autoComplete="name"
                      value={formData.contactName}
                      onChange={(e) => {
                        setFormData((p) => ({ ...p, contactName: e.target.value }));
                        clearError("contactName");
                      }}
                      className={cn("h-11 rounded-xl", stepErrors.contactName && "border-destructive")}
                    />
                    {fieldError("contactName")}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="contact-phone" className="text-xs font-semibold flex items-center gap-1">
                      <Phone className="h-3.5 w-3.5 text-primary" />
                      Mobile *
                    </Label>
                    <div
                      className={cn(
                        "flex items-center h-11 rounded-xl border border-input bg-background overflow-hidden focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-0",
                        stepErrors.contactPhone && "border-destructive"
                      )}
                    >
                      <span className="px-3 h-full flex items-center text-sm font-bold tabular-nums text-muted-foreground bg-muted/60 border-r border-border/70 shrink-0">
                        +960
                      </span>
                      <input
                        id="contact-phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel-national"
                        placeholder="7XX XXXX"
                        value={formData.contactPhone}
                        onChange={(e) => {
                          setFormData((p) => ({ ...p, contactPhone: normalizeMaldivesPhone(e.target.value) }));
                          clearError("contactPhone");
                        }}
                        className="flex-1 min-w-0 h-full bg-transparent px-3 text-sm font-semibold tabular-nums outline-none placeholder:text-muted-foreground placeholder:font-normal"
                      />
                    </div>
                    {fieldError("contactPhone")}
                  </div>

                  {!currentUserId && (
                    <div className="flex items-start gap-2.5 rounded-2xl border border-primary/15 bg-primary/5 px-3.5 py-2.5 text-xs text-muted-foreground">
                      <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                      <span className="leading-relaxed">
                        Next, we'll send a 6-digit SMS code to verify this mobile before your request goes live — no donor registration needed.
                      </span>
                    </div>
                  )}

                  {matchPreview && (
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-2 text-xs">
                      <span className="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-400 min-w-0">
                        <Users className="h-4 w-4 shrink-0" />
                        <span className="truncate">
                          {matchPreview.same_island > 0
                            ? `${matchPreview.same_island} eligible donor${matchPreview.same_island === 1 ? "" : "s"} on ${selectedIsland || "this island"}`
                            : matchPreview.same_atoll > 0
                            ? `${matchPreview.same_atoll} eligible donor${matchPreview.same_atoll === 1 ? "" : "s"} in ${selectedAtoll || "this atoll"}`
                            : `${matchPreview.total_compatible} compatible donor${matchPreview.total_compatible === 1 ? "" : "s"} nationwide`}
                        </span>
                      </span>
                      <span className="text-[11px] text-muted-foreground tabular-nums shrink-0">
                        {matchPreview.total_compatible} total
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Step action bar */}
            <div className="flex items-center gap-2.5 pt-0.5">
              {step > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleBack}
                  disabled={isSubmitting}
                  className="h-[52px] min-h-[52px] px-5 rounded-full font-bold text-sm shrink-0"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
              )}

              {step < 3 ? (
                <Button
                  type="button"
                  onClick={handleNext}
                  className="flex-1 h-[52px] min-h-[52px] rounded-full font-bold text-[15px] bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  {step === 1 ? "Next · Patient & Location" : "Next · Contact Details"}
                  <ArrowRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="lg"
                  disabled={isSubmitting}
                  className="flex-1 h-[52px] min-h-[52px] rounded-full font-bold text-[15px] bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      Publishing request...
                    </>
                  ) : currentUserId ? (
                    <>
                      <Send className="h-4 w-4" />
                      Post Blood Request
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-5 w-5" />
                      Post Blood Request
                    </>
                  )}
                </Button>
              )}
            </div>
          </form>
        )}
      </main>

      <BottomNav />
    </div>
  );
};

export default RequestBlood;
