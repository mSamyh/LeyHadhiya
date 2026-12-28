import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Droplet,
  MapPin,
  Phone,
  Edit2,
  Settings,
  Gift,
  QrCode,
  LogOut,
  Calendar,
  Heart,
  ChevronRight,
  Check,
  Clock,
  User,
  Sparkles,
  Plus,
  Bell,
  ShieldCheck,
  Activity,
  Loader2,
  SlidersHorizontal,
} from "lucide-react";
import { FounderBadge, isFounderProfile } from "@/components/FounderBadge";
import { BottomNav } from "@/components/BottomNav";
import { AvatarUpload } from "@/components/AvatarUpload";
import { LocationSelector } from "@/components/LocationSelector";
import { AppHeader } from "@/components/AppHeader";
import { AvailabilityToggle } from "@/components/AvailabilityToggle";
import { DonorQRCard } from "@/components/DonorQRCard";
import { AchievementsPreview } from "@/components/AchievementsPreview";
import { HealthTimeline } from "@/components/health/HealthTimeline";
import { Skeleton } from "@/components/ui/skeleton";
import { MyBloodRequestsCard } from "@/components/MyBloodRequestsCard";
import { ProfileMenuLinks } from "@/components/ProfileMenuLinks";
import { RecordDonationSheet } from "@/components/RecordDonationSheet";
import { displayMaldivesPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { getCooldownInfo, formatDateShort } from "@/lib/donorCooldown";

interface NotificationPreferences {
  blood_requests?: boolean;
  wellness_checks?: boolean;
  sms_opt_out?: boolean;
  [key: string]: unknown;
}

interface ProfileRecord {
  id: string;
  full_name: string;
  phone: string;
  blood_group: string | null;
  is_donor?: boolean;
  is_founder?: boolean;
  district: string | null;
  atoll: string | null;
  island: string | null;
  address: string | null;
  is_available: boolean;
  avatar_url: string | null;
  availability_status: string;
  available_date: string | null;
  last_donation_date: string | null;
  user_type: string;
  title: string | null;
  title_color: string | null;
  bio: string | null;
  reserved_until: string | null;
  status_note: string | null;
  unavailable_reason?: string | null;
  phone_verified_at?: string | null;
  notification_preferences?: NotificationPreferences | null;
}

interface DonationItem {
  id: string;
  donation_date: string;
  hospital_name: string;
  units_donated: number;
}

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

type ProfileTab = "overview" | "rewards" | "history" | "settings";

const Profile = () => {
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [donationCount, setDonationCount] = useState(0);
  const [totalPoints, setTotalPoints] = useState(0);
  const [recentDonations, setRecentDonations] = useState<DonationItem[]>([]);

  const [availabilityStatus, setAvailabilityStatus] = useState("available");
  const [userType, setUserType] = useState("donor");
  const [editName, setEditName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editBloodGroup, setEditBloodGroup] = useState("");
  const [selectedAtoll, setSelectedAtoll] = useState("");
  const [selectedIsland, setSelectedIsland] = useState("");
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>({
    blood_requests: true,
    wellness_checks: true,
    sms_opt_out: false,
  });

  const [savingPersonal, setSavingPersonal] = useState(false);
  const [savedPersonalToast, setSavedPersonalToast] = useState(false);
  const [togglingAvailability, setTogglingAvailability] = useState(false);

  const [activeTab, setActiveTab] = useState<ProfileTab>("overview");
  const [showQRCard, setShowQRCard] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showStatusOptions, setShowStatusOptions] = useState(false);
  const [showRecordDonation, setShowRecordDonation] = useState(false);
  const [showHealthSheet, setShowHealthSheet] = useState(false);

  const navigate = useNavigate();
  const { toast } = useToast();

  const loadAll = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      navigate("/auth");
      return;
    }

    const [profRes, countRes, ptsRes, histRes] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).single(),
      supabase.rpc("get_donation_count", { donor_uuid: user.id }),
      supabase.from("donor_points").select("total_points, lifetime_points").eq("donor_id", user.id).maybeSingle(),
      supabase
        .from("donation_history")
        .select("id, donation_date, hospital_name, units_donated")
        .eq("donor_id", user.id)
        .order("donation_date", { ascending: false })
        .limit(8),
    ]);

    if (profRes.error) {
      toast({
        variant: "destructive",
        title: "Error loading profile",
        description: profRes.error.message,
      });
    } else if (profRes.data) {
      const d = profRes.data as ProfileRecord;
      setProfile(d);
      setAvailabilityStatus(d.availability_status || "available");
      setUserType(d.user_type || "donor");
      setEditName(d.full_name || "");
      setEditBio(d.bio || "");
      setEditBloodGroup(d.blood_group || "");
      setSelectedAtoll(d.atoll || "");
      setSelectedIsland(d.island || "");
      const prefs = (d.notification_preferences || {}) as NotificationPreferences;
      setNotifPrefs({
        blood_requests: prefs.blood_requests !== false,
        wellness_checks: prefs.wellness_checks !== false,
        sms_opt_out: prefs.sms_opt_out === true,
      });
    }

    setDonationCount(countRes.data || 0);
    setTotalPoints(ptsRes.data?.total_points || 0);
    if (histRes.data) setRecentDonations(histRes.data);
    setLoading(false);
  }, [navigate, toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const cooldownInfo = profile ? getCooldownInfo(profile) : null;
  const inCooldown = Boolean(cooldownInfo?.inCooldown) && availabilityStatus !== "reserved";

  const canSetAvailable = () => !(cooldownInfo?.inCooldown);

  const getDaysUntilAvailable = () => cooldownInfo?.daysLeft ?? 0;

  const updateAvailability = async (
    status: string,
    metadata?: { reservedUntil?: string; statusNote?: string; unavailableUntil?: string }
  ) => {
    if (!profile) return;
    if (status === "available" && !canSetAvailable()) {
      toast({
        variant: "destructive",
        title: "90-day recovery active",
        description: `You can donate again in ${getDaysUntilAvailable()} day${getDaysUntilAvailable() === 1 ? "" : "s"}.`,
      });
      return;
    }

    setTogglingAvailability(true);
    try {
      const updateData: Record<string, unknown> = { availability_status: status };
      if (status === "reserved" && metadata?.reservedUntil) {
        updateData.reserved_until = metadata.reservedUntil;
        updateData.status_note = metadata.statusNote || null;
      }
      if (status === "unavailable") {
        updateData.status_note = metadata?.statusNote || null;
        updateData.unavailable_until = metadata?.unavailableUntil || null;
      }

      const { error } = await supabase.from("profiles").update(updateData).eq("id", profile.id);
      if (error) {
        toast({ variant: "destructive", title: "Could not update status", description: error.message });
      } else {
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                availability_status: status,
                is_available: status === "available",
                reserved_until: status === "reserved" ? metadata?.reservedUntil || null : null,
                status_note: status === "unavailable" || status === "reserved" ? metadata?.statusNote || null : null,
              }
            : null
        );
        setAvailabilityStatus(status);
        toast({
          title: status === "available" ? "You're now Available" : status === "reserved" ? "Status set to Reserved" : "Status set to Unavailable",
        });
      }
    } finally {
      setTogglingAvailability(false);
    }
  };

  const savePersonalProfile = async (closeSheet = false) => {
    if (!profile) return;
    if (!editName.trim()) {
      toast({ variant: "destructive", title: "Name required", description: "Please enter your full name." });
      return;
    }

    setSavingPersonal(true);
    try {
      const updatePayload: Record<string, unknown> = {
        full_name: editName.trim(),
        bio: editBio.trim() || null,
      };
      if (editBloodGroup) updatePayload.blood_group = editBloodGroup;
      if (selectedAtoll && selectedIsland) {
        updatePayload.atoll = selectedAtoll;
        updatePayload.island = selectedIsland;
        updatePayload.district = `${selectedAtoll} - ${selectedIsland}`;
      }

      const { data, error } = await supabase
        .from("profiles")
        .update(updatePayload)
        .eq("id", profile.id)
        .select("*")
        .single();

      if (error) {
        toast({ variant: "destructive", title: "Save failed", description: error.message });
      } else if (data) {
        setProfile(data as ProfileRecord);
        setSavedPersonalToast(true);
        setTimeout(() => setSavedPersonalToast(false), 2200);
        toast({ title: "Profile updated" });
        if (closeSheet) setShowEditDialog(false);
      }
    } finally {
      setSavingPersonal(false);
    }
  };

  const updateUserType = async (type: string) => {
    if (!profile) return;
    const { error } = await supabase.from("profiles").update({ user_type: type }).eq("id", profile.id);
    if (error) {
      toast({ variant: "destructive", title: "Update failed", description: error.message });
    } else {
      setProfile((prev) => (prev ? { ...prev, user_type: type } : null));
      setUserType(type);
      toast({ title: "Account role updated" });
    }
  };

  const updateNotificationPref = async (key: keyof NotificationPreferences, value: boolean) => {
    if (!profile) return;
    const next: NotificationPreferences = {
      ...notifPrefs,
      [key]: value,
      ...(key === "sms_opt_out" && value ? { blood_requests: false, wellness_checks: false } : {}),
    };
    setNotifPrefs(next);

    const { error } = await supabase
      .from("profiles")
      .update({ notification_preferences: next as any })
      .eq("id", profile.id);

    if (error) {
      toast({ variant: "destructive", title: "Could not save preference", description: error.message });
    } else {
      setProfile((prev) => (prev ? { ...prev, notification_preferences: next } : null));
      toast({ title: "Alert preference saved" });
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    navigate("/auth");
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0A0C10] pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
        <AppHeader />
        <main className="container mx-auto max-w-2xl px-4 py-6 space-y-4">
          <Skeleton className="h-32 w-full rounded-[24px]" />
          <div className="flex items-end gap-4 -mt-10 px-2">
            <Skeleton className="h-[110px] w-[110px] rounded-full" />
            <Skeleton className="h-10 w-32 rounded-full" />
          </div>
          <Skeleton className="h-20 w-full rounded-[24px]" />
          <div className="grid grid-cols-3 gap-2.5">
            <Skeleton className="h-20 rounded-[20px]" />
            <Skeleton className="h-20 rounded-[20px]" />
            <Skeleton className="h-20 rounded-[20px]" />
          </div>
        </main>
        <BottomNav />
      </div>
    );
  }

  if (!profile) return null;

  const isDonor = Boolean(profile.blood_group) && (profile.user_type === "donor" || profile.user_type === "both");

  // Requester-only profile view (clean DailyFlutterUI)
  if (!isDonor) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0A0C10] pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
        <AppHeader />
        <main className="container mx-auto max-w-2xl px-4 pt-5 space-y-4">
          <div className="rounded-[24px] border border-border/60 bg-card p-5">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-full bg-primary/10 text-primary flex items-center justify-center font-display text-xl font-extrabold shrink-0">
                {(profile.full_name || "M").charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-display text-lg font-extrabold truncate">{profile.full_name}</h1>
                  {isFounderProfile(profile) && <FounderBadge variant="pill" />}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-primary" />
                  {displayMaldivesPhone(profile.phone)}
                </p>
              </div>
            </div>
          </div>

          <MyBloodRequestsCard userId={profile.id} />

          <div
            className="rounded-[24px] p-5 text-white"
            style={{
              background: "linear-gradient(145deg, hsl(351 78% 42%) 0%, hsl(350 78% 26%) 65%, hsl(345 65% 16%) 100%)",
            }}
          >
            <div className="flex items-start gap-3">
              <div className="h-11 w-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                <Heart className="h-5 w-5 text-white fill-white/30" />
              </div>
              <div className="flex-1">
                <h2 className="font-display text-base font-extrabold">Want to save lives too?</h2>
                <p className="text-xs text-white/85 mt-1 leading-relaxed">
                  Your mobile is already verified. Add your blood group &amp; island to join the Maldives donor directory in 10 seconds.
                </p>
                <Button
                  size="sm"
                  onClick={() => navigate("/register")}
                  className="mt-3.5 rounded-xl bg-white text-primary hover:bg-white/95 font-bold h-10 px-4"
                >
                  <Droplet className="h-4 w-4 mr-1.5" />
                  Become a Blood Donor
                </Button>
              </div>
            </div>
          </div>

          <ProfileMenuLinks />

          <Button
            variant="outline"
            onClick={handleSignOut}
            className="w-full h-12 rounded-2xl border-destructive/30 text-destructive hover:bg-destructive/10 font-bold"
          >
            <LogOut className="h-4 w-4 mr-2" />
            Sign Out
          </Button>
        </main>
        <BottomNav />
      </div>
    );
  }

  const daysUntilAvailable = getDaysUntilAvailable();
  const isEligibleNow = daysUntilAvailable === 0;
  const eligibilityPct = !isEligibleNow && cooldownInfo ? cooldownInfo.progressPct : 100;
  const nextEligibleLabel = cooldownInfo?.eligibleDate
    ? formatDateShort(cooldownInfo.eligibleDate, true)
    : null;

  const statusMeta =
    availabilityStatus === "available" && isEligibleNow
      ? {
          label: "Available to donate",
          dot: "bg-emerald-500",
          cover: "bg-emerald-700",
          ring: "bg-emerald-500",
          pill: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
        }
      : availabilityStatus === "reserved"
      ? {
          label: "Reserved",
          dot: "bg-amber-500",
          cover: "bg-amber-600",
          ring: "bg-amber-500",
          pill: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
        }
      : !isEligibleNow
      ? {
          label: `Cooldown · ${daysUntilAvailable}d left`,
          dot: "bg-amber-500",
          cover: "bg-amber-600",
          ring: "bg-amber-500",
          pill: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
        }
      : {
          label: "Unavailable",
          dot: "bg-rose-500",
          cover: "bg-slate-800",
          ring: "bg-primary",
          pill: "bg-rose-500/12 text-rose-700 dark:text-rose-300",
        };

  const milestones = [1, 5, 10, 25, 50, 100];
  const nextMilestone = milestones.find((m) => m > donationCount) || donationCount + 10;
  const prevMilestone = [...milestones].reverse().find((m) => m <= donationCount) || 0;
  const milestonePct = Math.min(
    100,
    Math.max(0, Math.round(((donationCount - prevMilestone) / (nextMilestone - prevMilestone)) * 100))
  );

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0A0C10] pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
      <AppHeader />

      <main className="container mx-auto max-w-2xl px-0 sm:px-4">
        {/* ============ HERO: COVER + EXACT 122x122 CIRCULAR AVATAR RING ============ */}
        <section className="relative">
          <div className={cn("relative h-32 overflow-hidden sm:rounded-b-[28px]", statusMeta.cover)}>
            <div className="absolute -top-10 -right-10 w-44 h-44 rounded-full bg-white/10" />
            <div className="absolute -bottom-12 -left-10 w-36 h-36 rounded-full bg-black/15" />

            {/* Blood Group Pill */}
            <div className="absolute top-3.5 left-4">
              <div className="px-3 py-1 rounded-full bg-white text-rose-600 flex items-center gap-1.5 shadow-sm">
                <Droplet className="h-3.5 w-3.5 fill-rose-500 text-rose-600" />
                <span className="text-xs font-black tabular-nums">{profile.blood_group}</span>
              </div>
            </div>

            {/* Status Pill */}
            <div className="absolute top-3.5 right-4">
              <div className="px-3 py-1 rounded-full bg-black/25 border border-white/20 flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-full", statusMeta.dot)} />
                <span className="text-white text-[11px] font-bold">{statusMeta.label}</span>
              </div>
            </div>
          </div>

          <div className="px-4 sm:px-5 -mt-14 relative">
            <div className="flex items-end justify-between gap-3">
              {/* Strictly square 122x122 circular status ring; Founder pill overlays outside */}
              <div className="relative inline-flex shrink-0">
                <div
                  className={cn(
                    "h-[122px] w-[122px] aspect-square shrink-0 flex items-center justify-center rounded-full",
                    statusMeta.ring
                  )}
                >
                  <div className="h-[116px] w-[116px] aspect-square shrink-0 flex items-center justify-center rounded-full bg-[#F7F8FA] dark:bg-[#0A0C10]">
                    <AvatarUpload
                      currentAvatarUrl={profile.avatar_url}
                      userName={profile.full_name}
                      onUploadComplete={(url) => setProfile((prev) => (prev ? { ...prev, avatar_url: url } : null))}
                      size="lg"
                    />
                  </div>
                </div>
                {isFounderProfile(profile) && (
                  <FounderBadge
                    variant="avatar-pill"
                    className="absolute -bottom-2 left-1/2 -translate-x-1/2 z-10"
                  />
                )}
              </div>

              {/* Hero quick actions */}
              <div className="flex items-center gap-2 pb-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => setShowQRCard(true)}
                  className="h-11 w-11 rounded-2xl border-border/70 bg-card hover:bg-muted"
                  aria-label="Donor QR ID Card"
                >
                  <QrCode className="h-5 w-5 text-foreground" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowEditDialog(true)}
                  className="h-11 rounded-2xl border-border/70 bg-card hover:bg-muted px-4 font-bold text-xs gap-1.5"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  Edit Profile
                </Button>
              </div>
            </div>

            {/* Name, Bio, Location & Phone pills */}
            <div className="mt-4">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display text-xl font-extrabold tracking-tight text-foreground">
                  {profile.full_name}
                </h1>
                {profile.title && !(isFounderProfile(profile) && profile.title.trim().toLowerCase() === "founder") && (
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[11px] font-bold text-white"
                    style={{ backgroundColor: profile.title_color || "hsl(351 78% 46%)" }}
                  >
                    {profile.title}
                  </span>
                )}
              </div>
              {profile.bio && (
                <p className="text-sm text-muted-foreground mt-1 leading-relaxed">{profile.bio}</p>
              )}
              <div className="flex flex-wrap items-center gap-2 mt-2.5">
                {(profile.atoll || profile.island || profile.district) && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-card border border-border/60 px-3 py-1 text-xs font-medium text-foreground">
                    <MapPin className="h-3.5 w-3.5 text-primary" />
                    {profile.atoll && profile.island
                      ? `${profile.atoll} · ${profile.island}`
                      : profile.district}
                  </span>
                )}
                {profile.phone && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-card border border-border/60 px-3 py-1 text-xs font-medium text-foreground tabular-nums">
                    <Phone className="h-3.5 w-3.5 text-primary" />
                    {displayMaldivesPhone(profile.phone)}
                    {profile.phone_verified_at && (
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    )}
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ============ CORE CONTROLS (AVAILABILITY + KPI + LOG DONATION) ============ */}
        <section className="px-4 sm:px-5 mt-5 space-y-3">
          {/* 1. Prominent One-Tap Availability Switch Card */}
          <div className="rounded-[24px] border border-border/60 bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={cn(
                    "h-11 w-11 rounded-2xl flex items-center justify-center shrink-0",
                    availabilityStatus === "reserved" || (!isEligibleNow && availabilityStatus !== "reserved")
                      ? "bg-amber-500/12 text-amber-600 dark:text-amber-400"
                      : availabilityStatus === "available"
                      ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                      : "bg-rose-500/12 text-rose-600 dark:text-rose-400"
                  )}
                >
                  <span className={cn("h-3 w-3 rounded-full", statusMeta.dot)} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-foreground leading-tight">
                    {statusMeta.label}
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
                    {availabilityStatus === "available" && isEligibleNow
                      ? "Visible in Smart Match & local urgent SMS"
                      : !isEligibleNow && availabilityStatus !== "reserved"
                      ? `90-day cooldown · ${daysUntilAvailable} day${daysUntilAvailable === 1 ? "" : "s"} left${nextEligibleLabel ? ` · eligible ${nextEligibleLabel}` : ""}`
                      : availabilityStatus === "reserved" && profile.reserved_until
                      ? `Reserved until ${format(new Date(profile.reserved_until), "MMM d, yyyy")}`
                      : "Paused from urgent blood request alerts"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Switch
                  checked={availabilityStatus === "available"}
                  disabled={togglingAvailability || (!isEligibleNow && availabilityStatus !== "available")}
                  onCheckedChange={(checked) => updateAvailability(checked ? "available" : "unavailable")}
                  aria-label="Toggle donor availability"
                />
                <button
                  type="button"
                  onClick={() => setShowStatusOptions((v) => !v)}
                  className="h-9 w-9 rounded-xl border border-border/60 bg-muted/40 hover:bg-muted flex items-center justify-center text-muted-foreground transition-colors"
                  aria-label="More status options"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </button>
              </div>
            </div>

            {showStatusOptions && (
              <div className="mt-3.5 pt-3.5 border-t border-border/50">
                <AvailabilityToggle
                  value={availabilityStatus}
                  onChange={updateAvailability}
                  canSetAvailable={canSetAvailable()}
                  daysUntilAvailable={daysUntilAvailable}
                  reservedUntil={profile.reserved_until}
                  statusNote={profile.status_note}
                />
              </div>
            )}
          </div>

          {/* 2. 3-Tile KPI Strip */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-[20px] border border-border/60 bg-card p-3.5 text-center">
              <p className="font-display text-2xl font-black tabular-nums text-foreground">
                {donationCount}
              </p>
              <p className="text-[11px] font-semibold text-muted-foreground mt-0.5">Donations</p>
            </div>
            <div className="rounded-[20px] border border-border/60 bg-card p-3.5 text-center">
              <p className="font-display text-2xl font-black tabular-nums text-primary">
                {totalPoints}
              </p>
              <p className="text-[11px] font-semibold text-muted-foreground mt-0.5">Points</p>
            </div>
            <div className="rounded-[20px] border border-border/60 bg-card p-3.5 text-center">
              <p className="font-display text-2xl font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                {donationCount}
              </p>
              <p className="text-[11px] font-semibold text-muted-foreground mt-0.5">Lives Saved</p>
            </div>
          </div>

          {/* 3. 90-Day Eligibility Card + Primary "Log Donation" CTA */}
          <div className="rounded-[24px] border border-border/60 bg-card p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                  <Clock className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <p className="text-xs font-bold text-foreground">{isEligibleNow ? "90-Day Eligibility" : "90-Day Cooldown"}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {isEligibleNow
                      ? "You're cleared to donate today"
                      : `${daysUntilAvailable} day${daysUntilAvailable === 1 ? "" : "s"} left · eligible ${nextEligibleLabel}`}
                  </p>
                </div>
              </div>
              <span
                className={cn(
                  "px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0",
                  isEligibleNow
                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                )}
              >
                {isEligibleNow ? "Ready" : `${eligibilityPct}%`}
              </span>
            </div>

            <div className="h-2 rounded-full bg-muted overflow-hidden">
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-300",
                  isEligibleNow ? "bg-emerald-500" : "bg-amber-500"
                )}
                style={{ width: `${eligibilityPct}%` }}
              />
            </div>

            <Button
              type="button"
              onClick={() => setShowRecordDonation(true)}
              className="w-full h-12 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm gap-2"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" />
              Log a Donation
            </Button>
          </div>
        </section>

        {/* ============ STREAMLINED 4-TAB SEGMENTED CONTROL ============ */}
        <section className="px-4 sm:px-5 mt-5">
          <div className="grid grid-cols-4 gap-1 rounded-2xl bg-muted/70 p-1 border border-border/40">
            {(
              [
                { id: "overview", label: "Overview", icon: Sparkles },
                { id: "rewards", label: "Rewards", icon: Gift },
                { id: "history", label: "History", icon: Calendar },
                { id: "settings", label: "Settings", icon: Settings },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "min-h-[48px] rounded-xl px-1.5 py-2 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-[11px] sm:text-xs font-bold transition-colors",
                    active
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* ---- TAB 1: OVERVIEW ---- */}
          {activeTab === "overview" && (
            <div className="mt-4 space-y-4">
              <AchievementsPreview
                donationCount={donationCount}
                totalPoints={totalPoints}
                userName={profile.full_name}
              />

              {/* Journey Milestone Card (fixed crisp crimson progress bar!) */}
              <div className="rounded-[24px] border border-border/60 bg-card p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="h-10 w-10 rounded-2xl bg-primary/10 flex items-center justify-center">
                      <Sparkles className="h-4 w-4 text-primary" />
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Donor Journey
                      </p>
                      <p className="text-sm font-extrabold text-foreground">
                        {donationCount === 0
                          ? "Log your first donation"
                          : `${donationCount} donation${donationCount === 1 ? "" : "s"} · ${donationCount} ${donationCount === 1 ? "life" : "lives"} saved`}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Next goal
                    </p>
                    <p className="font-display text-lg font-black tabular-nums text-primary">
                      {nextMilestone}
                    </p>
                  </div>
                </div>
                <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300"
                    style={{ width: `${milestonePct}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-2 text-center">
                  {nextMilestone - donationCount} more donation{nextMilestone - donationCount === 1 ? "" : "s"} to reach{" "}
                  <span className="font-bold text-foreground">{nextMilestone}</span>
                </p>
              </div>

              <MyBloodRequestsCard userId={profile.id} />

              {/* Quick Tools Card */}
              <div className="rounded-[24px] border border-border/60 bg-card overflow-hidden divide-y divide-border/50">
                <button
                  type="button"
                  onClick={() => setShowQRCard(true)}
                  className="w-full min-h-[56px] flex items-center justify-between px-4 py-3 hover:bg-muted/40 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-2xl bg-blue-500/12 flex items-center justify-center">
                      <QrCode className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div className="text-left">
                      <p className="text-sm font-bold text-foreground">Donor QR ID Card</p>
                      <p className="text-xs text-muted-foreground">Fast check-in at hospitals &amp; drives</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowHealthSheet(true)}
                  className="w-full min-h-[56px] flex items-center justify-between px-4 py-3 hover:bg-muted/40 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-2xl bg-emerald-500/12 flex items-center justify-center">
                      <Activity className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div className="text-left">
                      <p className="text-sm font-bold text-foreground">Health &amp; Wellness Timeline</p>
                      <p className="text-xs text-muted-foreground">Track hemoglobin &amp; recovery intervals</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </button>
              </div>
            </div>
          )}

          {/* ---- TAB 2: REWARDS ---- */}
          {activeTab === "rewards" && (
            <div className="mt-4 space-y-3">
              <div className="rounded-[24px] bg-gradient-to-br from-[#E11D48] via-[#C8163E] to-[#9F1239] text-white p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-white/80">
                      Donor Rewards &amp; Perks
                    </p>
                    <p className="text-3xl font-display font-extrabold tabular-nums mt-1 text-white">
                      {totalPoints.toLocaleString()} <span className="text-sm font-bold text-white/85">pts</span>
                    </p>
                  </div>
                  <div className="h-11 w-11 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
                    <Gift className="h-5 w-5 text-white" />
                  </div>
                </div>
                <p className="text-xs text-white/85 leading-relaxed">
                  Browse partner rewards, view your active QR vouchers, track donor badges, and review your full points history.
                </p>
                <Button
                  type="button"
                  onClick={() => navigate("/rewards")}
                  className="w-full h-11 rounded-full bg-white text-primary hover:bg-white/90 font-display font-bold text-sm"
                >
                  Open Rewards &amp; Benefits
                  <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
            </div>
          )}

          {/* ---- TAB 3: HISTORY ---- */}
          {activeTab === "history" && (
            <div className="mt-4 space-y-3">
              <div className="rounded-[24px] border border-border/60 bg-card p-4">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div>
                    <h2 className="font-display text-base font-extrabold text-foreground">Recent Donations</h2>
                    <p className="text-xs text-muted-foreground">
                      {donationCount} total recorded
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => navigate("/history")}
                    className="rounded-xl h-9 text-xs font-bold"
                  >
                    Full Timeline
                    <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>

                {recentDonations.length === 0 ? (
                  <div className="py-8 text-center">
                    <div className="h-12 w-12 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-3">
                      <Droplet className="h-6 w-6 text-primary" />
                    </div>
                    <p className="text-sm font-bold text-foreground">No donations logged yet</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Tap "Log a Donation" above to record your contribution and earn points.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {recentDonations.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-border/50 bg-background px-3.5 py-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                            <Droplet className="h-4 w-4 text-primary fill-primary/25" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-foreground truncate">{d.hospital_name}</p>
                            <p className="text-xs text-muted-foreground">
                              {format(new Date(d.donation_date), "MMM d, yyyy")}
                            </p>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-muted text-foreground text-[11px] font-bold shrink-0 tabular-nums">
                          {d.units_donated || 1} unit{(d.units_donated || 1) === 1 ? "" : "s"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ---- TAB 4: SETTINGS (GROUPED iOS / DAILYFLUTTERUI CARDS) ---- */}
          {activeTab === "settings" && (
            <div className="mt-4 space-y-4">
              {/* Group 1: Personal & Contact */}
              <div className="rounded-[24px] border border-border/60 bg-card p-5 space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center">
                    <User className="h-4 w-4 text-primary" />
                  </div>
                  <div>
                    <h2 className="font-display text-sm font-extrabold text-foreground">Personal &amp; Contact</h2>
                    <p className="text-xs text-muted-foreground">Keep your blood group &amp; island up to date</p>
                  </div>
                </div>

                <div className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-muted-foreground">Full Name</label>
                    <Input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="h-12 rounded-2xl bg-background border-border/70 text-sm font-medium"
                      placeholder="Your full name"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-muted-foreground">Bio</label>
                    <Textarea
                      value={editBio}
                      onChange={(e) => setEditBio(e.target.value)}
                      rows={2}
                      className="rounded-2xl bg-background border-border/70 text-sm resize-none"
                      placeholder="Short note (optional)"
                      maxLength={160}
                    />
                  </div>

                  {/* Blood Group Pill Selector */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-muted-foreground">Blood Group</label>
                    <div className="grid grid-cols-4 gap-2">
                      {BLOOD_GROUPS.map((bg) => {
                        const selected = editBloodGroup === bg;
                        return (
                          <button
                            key={bg}
                            type="button"
                            onClick={() => setEditBloodGroup(bg)}
                            className={cn(
                              "h-11 rounded-xl border text-sm font-extrabold tabular-nums transition-colors active:scale-[0.97]",
                              selected
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border/70 bg-background text-foreground hover:bg-muted/60"
                            )}
                          >
                            {bg}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Atoll & Island Picker */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-muted-foreground">Atoll &amp; Island</label>
                    <LocationSelector
                      selectedAtoll={selectedAtoll}
                      selectedIsland={selectedIsland}
                      onAtollChange={setSelectedAtoll}
                      onIslandChange={setSelectedIsland}
                    />
                  </div>

                  {/* Verified Phone Display */}
                  <div className="rounded-2xl bg-muted/40 border border-border/50 px-3.5 py-3 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Phone className="h-4 w-4 text-primary" />
                      <div>
                        <p className="text-xs font-bold text-foreground tabular-nums">
                          {displayMaldivesPhone(profile.phone)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">Mobile number</p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Verified
                    </span>
                  </div>

                  <Button
                    type="button"
                    onClick={() => savePersonalProfile(false)}
                    disabled={savingPersonal}
                    className="w-full h-12 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm"
                  >
                    {savingPersonal ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                        Saving...
                      </>
                    ) : savedPersonalToast ? (
                      <>
                        <Check className="h-4 w-4 mr-1.5" />
                        Saved!
                      </>
                    ) : (
                      "Save Personal Details"
                    )}
                  </Button>
                </div>
              </div>

              {/* Group 2: Availability & SMS Alerts */}
              <div className="rounded-[24px] border border-border/60 bg-card p-5 space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-amber-500/12 flex items-center justify-center">
                    <Bell className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  </div>
                  <div>
                    <h2 className="font-display text-sm font-extrabold text-foreground">Availability &amp; Alerts</h2>
                    <p className="text-xs text-muted-foreground">Control how &amp; when LeyHadhiya reaches you</p>
                  </div>
                </div>

                {/* Role selector pills */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-muted-foreground">Account Role</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: "donor", label: "Donor" },
                        { id: "both", label: "Donor & Req." },
                        { id: "receiver", label: "Requester" },
                      ] as const
                    ).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => updateUserType(r.id)}
                        className={cn(
                          "h-11 rounded-xl border text-xs font-bold transition-colors",
                          userType === r.id
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border/70 bg-background text-foreground hover:bg-muted/60"
                        )}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-border/50 rounded-2xl border border-border/50 bg-background overflow-hidden">
                  <div className="flex items-center justify-between gap-3 px-4 py-3.5 min-h-[60px]">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground">Urgent Blood Request SMS</p>
                      <p className="text-xs text-muted-foreground">Get alerted for compatible requests in your atoll</p>
                    </div>
                    <Switch
                      checked={!notifPrefs.sms_opt_out && notifPrefs.blood_requests !== false}
                      disabled={notifPrefs.sms_opt_out === true}
                      onCheckedChange={(v) => updateNotificationPref("blood_requests", v)}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 px-4 py-3.5 min-h-[60px]">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground">Eligibility &amp; Wellness SMS</p>
                      <p className="text-xs text-muted-foreground">90-day recovery &amp; occasional check-in reminders</p>
                    </div>
                    <Switch
                      checked={!notifPrefs.sms_opt_out && notifPrefs.wellness_checks !== false}
                      disabled={notifPrefs.sms_opt_out === true}
                      onCheckedChange={(v) => updateNotificationPref("wellness_checks", v)}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 px-4 py-3.5 min-h-[60px]">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground">Opt out of all SMS</p>
                      <p className="text-xs text-muted-foreground">Pause every automated SMS from LeyHadhiya</p>
                    </div>
                    <Switch
                      checked={notifPrefs.sms_opt_out === true}
                      onCheckedChange={(v) => updateNotificationPref("sms_opt_out", v)}
                    />
                  </div>
                </div>
              </div>

              {/* Group 3: Account & Security */}
              <ProfileMenuLinks />

              <Button
                type="button"
                variant="outline"
                onClick={handleSignOut}
                className="w-full h-12 rounded-2xl border-destructive/30 bg-card text-destructive hover:bg-destructive/10 font-bold text-sm"
              >
                <LogOut className="h-4 w-4 mr-2" />
                Sign Out
              </Button>
            </div>
          )}
        </section>
      </main>

      {/* ============ QUICK EDIT PROFILE SHEET ============ */}
      <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-[28px] p-0 overflow-hidden border-border/60 bg-card gap-0 max-h-[90dvh] flex flex-col">
          <DialogHeader className="px-5 pt-5 pb-4 border-b border-border/50 text-left shrink-0">
            <DialogTitle className="font-display text-lg font-extrabold">Edit Profile</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Update your photo, name, blood group, and island
            </DialogDescription>
          </DialogHeader>

          <div className="px-5 py-4 space-y-4 overflow-y-auto overscroll-contain flex-1">
            <div className="flex flex-col items-center gap-2 py-1">
              <AvatarUpload
                currentAvatarUrl={profile.avatar_url}
                userName={profile.full_name}
                onUploadComplete={(url) => setProfile((prev) => (prev ? { ...prev, avatar_url: url } : null))}
                size="lg"
              />
              <p className="text-xs text-muted-foreground">Tap photo to update</p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground">Full Name</label>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="h-12 rounded-2xl bg-background border-border/70 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground">Bio</label>
              <Textarea
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                rows={2}
                className="rounded-2xl bg-background border-border/70 text-sm resize-none"
                placeholder="Tell others a little about yourself..."
                maxLength={160}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground">Blood Group</label>
              <div className="grid grid-cols-4 gap-2">
                {BLOOD_GROUPS.map((bg) => (
                  <button
                    key={bg}
                    type="button"
                    onClick={() => setEditBloodGroup(bg)}
                    className={cn(
                      "h-11 rounded-xl border text-sm font-extrabold tabular-nums transition-colors",
                      editBloodGroup === bg
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border/70 bg-background text-foreground hover:bg-muted/60"
                    )}
                  >
                    {bg}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground">Atoll &amp; Island</label>
              <LocationSelector
                selectedAtoll={selectedAtoll}
                selectedIsland={selectedIsland}
                onAtollChange={setSelectedAtoll}
                onIslandChange={setSelectedIsland}
              />
            </div>
          </div>

          <div className="px-5 py-4 border-t border-border/50 bg-card shrink-0 flex items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowEditDialog(false)}
              className="h-12 rounded-2xl px-4 font-semibold"
              disabled={savingPersonal}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => savePersonalProfile(true)}
              disabled={savingPersonal}
              className="h-12 flex-1 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm"
            >
              {savingPersonal ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Check className="h-4 w-4 mr-1.5" />}
              Save Changes
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ============ HEALTH TIMELINE SHEET ============ */}
      <Dialog open={showHealthSheet} onOpenChange={setShowHealthSheet}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg rounded-[28px] max-h-[88dvh] overflow-y-auto overscroll-contain">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-extrabold">Health &amp; Wellness</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Your donation intervals and health metrics
            </DialogDescription>
          </DialogHeader>
          <HealthTimeline userId={profile.id} />
        </DialogContent>
      </Dialog>

      {/* ============ DONOR QR ID CARD ============ */}
      <DonorQRCard
        open={showQRCard}
        onOpenChange={setShowQRCard}
        donor={profile as any}
      />

      {/* ============ FAST 10-SECOND RECORD DONATION SHEET ============ */}
      <RecordDonationSheet
        open={showRecordDonation}
        onOpenChange={setShowRecordDonation}
        userId={profile.id}
        donorName={profile.full_name}
        onSuccess={() => loadAll()}
      />

      <BottomNav />
    </div>
  );
};

export default Profile;
