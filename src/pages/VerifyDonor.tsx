import { useEffect, useState } from "react";
import { BrandLockup } from "@/components/BrandLockup";
import { useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Droplet,
  CheckCircle,
  XCircle,
  Clock,
  Calendar,
  Phone,
  MapPin,
  ArrowLeft,
  ShieldCheck,
  Heart,
  Lock,
  BadgeCheck,
} from "lucide-react";
import { format } from "date-fns";
import { FounderBadge, isFounderProfile } from "@/components/FounderBadge";
import { cn } from "@/lib/utils";

interface DonorProfile {
  id: string;
  full_name: string;
  blood_group: string;
  avatar_url: string | null;
  phone: string;
  last_donation_date: string | null;
  availability_status: string;
  district: string | null;
  atoll: string | null;
  island: string | null;
  title: string | null;
  title_color: string | null;
  is_founder?: boolean;
}

const VerifyDonor = () => {
  const { donorId } = useParams();
  const navigate = useNavigate();
  const [donor, setDonor] = useState<DonorProfile | null>(null);
  const [donationCount, setDonationCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSignedIn, setIsSignedIn] = useState(false);

  useEffect(() => {
    if (donorId) {
      fetchDonor();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [donorId]);

  const fetchDonor = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      setIsSignedIn(!!session);

      const { data: profileData, error: profileError } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", donorId)
        .maybeSingle();

      if (profileError) throw profileError;

      let resolved: DonorProfile | null = (profileData as DonorProfile | null) ?? null;
      let publicCount: number | null = null;

      // Signed-out visitors can't read profiles directly; fall back to the privacy-safe public donor list.
      if (!resolved) {
        const { data: publicDonors } = await (supabase.rpc as any)("get_public_donors");
        const match = ((publicDonors || []) as any[]).find((d) => d.id === donorId);
        if (match) {
          resolved = {
            id: match.id,
            full_name: match.full_name,
            blood_group: match.blood_group,
            avatar_url: match.avatar_url ?? null,
            phone: "",
            last_donation_date: match.last_donation_date ?? null,
            availability_status: match.availability_status || (match.is_available === false ? "unavailable" : "available"),
            district: match.district ?? null,
            atoll: match.atoll ?? null,
            island: match.island ?? null,
            title: match.title ?? null,
            title_color: match.title_color ?? null,
            is_founder: Boolean(match.is_founder),
          };
          if (match.donation_count !== undefined && match.donation_count !== null) {
            publicCount = Number(match.donation_count) || 0;
          }
        }
      }

      if (!resolved) {
        setError("Donor not found");
        setLoading(false);
        return;
      }

      setDonor(resolved);

      if (publicCount !== null) {
        setDonationCount(publicCount);
      } else {
        const { data: countData } = await supabase.rpc("get_donation_count", {
          donor_uuid: donorId,
        });
        setDonationCount(countData || 0);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load donor");
    } finally {
      setLoading(false);
    }
  };

  const getEligibility = () => {
    const status = donor?.availability_status || "available";
    const lastDonation = donor?.last_donation_date ? new Date(donor.last_donation_date) : null;
    const daysSince = lastDonation
      ? Math.floor((new Date().getTime() - lastDonation.getTime()) / (1000 * 60 * 60 * 24))
      : null;

    // Manual unavailable status — overrides 90-day calc (donor may be travelling/medical)
    if (status === "reserved") {
      return {
        eligible: false,
        status: "reserved",
        text: "Reserved",
        subtext: "This donor is reserved for an upcoming donation",
      };
    }

    if (status === "unavailable") {
      if (daysSince !== null && daysSince < 90) {
        return {
          eligible: false,
          status: "waiting",
          text: `Wait ${90 - daysSince} Days`,
          subtext: `Last donated ${daysSince} days ago`,
        };
      }
      return {
        eligible: false,
        status: "unavailable",
        text: "Currently Unavailable",
        subtext: "Donor has marked themselves unavailable",
      };
    }

    // Available — still enforce 90-day safety
    if (daysSince !== null && daysSince < 90) {
      return {
        eligible: false,
        status: "waiting",
        text: `Wait ${90 - daysSince} Days`,
        subtext: `Last donated ${daysSince} days ago`,
      };
    }

    return {
      eligible: true,
      status: "eligible",
      text: "Eligible to Donate",
      subtext: daysSince !== null ? `${daysSince} days since last donation` : "No previous donations recorded",
    };
  };

  const Brand = () => (
    <div className="flex items-center justify-center pt-5 pb-3">
      <BrandLockup />
    </div>
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center px-4 overflow-x-hidden">
        <Brand />
        <div className="w-full max-w-md flutter-card p-6 mt-2">
          <div className="animate-pulse flex flex-col items-center">
            <div className="h-20 w-20 bg-muted rounded-full mb-4" />
            <div className="h-5 bg-muted rounded-full w-2/3 mb-2" />
            <div className="h-4 bg-muted rounded-full w-1/2" />
          </div>
          <p className="text-center text-sm text-muted-foreground mt-4">Verifying donor...</p>
        </div>
      </div>
    );
  }

  if (error || !donor) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center px-4 overflow-x-hidden">
        <Brand />
        <div className="w-full max-w-md flutter-card p-7 mt-2 text-center">
          <div className="mx-auto h-16 w-16 rounded-full bg-rose-500/10 flex items-center justify-center mb-4">
            <XCircle className="h-8 w-8 text-rose-600 dark:text-rose-400" />
          </div>
          <h1 className="font-display text-xl font-extrabold tracking-tight">Donor not verified</h1>
          <p className="mt-1.5 text-sm text-muted-foreground break-words">
            {error === "Donor not found" || !error
              ? "This QR code doesn't match a registered LeyHadhiya donor."
              : error}
          </p>
          <Button onClick={() => navigate("/")} className="mt-6 w-full h-12 rounded-full font-display font-bold">
            <ArrowLeft className="h-4 w-4" />
            Back to LeyHadhiya
          </Button>
        </div>
      </div>
    );
  }

  const eligibility = getEligibility();
  const founder = isFounderProfile(donor);
  const ringColor =
    eligibility.status === "eligible"
      ? "ring-emerald-500"
      : eligibility.status === "unavailable"
      ? "ring-primary"
      : "ring-amber-500";
  const dotColor =
    eligibility.status === "eligible"
      ? "bg-emerald-500"
      : eligibility.status === "unavailable"
      ? "bg-primary"
      : "bg-amber-500";
  const statusPill =
    eligibility.status === "eligible"
      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      : eligibility.status === "unavailable"
      ? "bg-primary/10 text-primary"
      : "bg-amber-500/10 text-amber-700 dark:text-amber-300";
  const location =
    donor.atoll && donor.island
      ? `${donor.atoll} · ${donor.island}`
      : donor.atoll || donor.island || donor.district || null;
  const showPhone = isSignedIn && !!donor.phone;

  return (
    <div className="min-h-screen bg-background flex flex-col items-center px-4 pb-6 overflow-x-hidden">
      <Brand />

      <main className="w-full max-w-md">
        <section className="flutter-card rounded-[28px] overflow-hidden">
          {/* Verified status header */}
          <div className="bg-primary text-white px-5 pt-5 pb-12 text-center rounded-b-[28px]">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-[11px] font-display font-bold">
              <BadgeCheck className="h-3.5 w-3.5" />
              Verified LeyHadhiya Donor
            </span>
            <p className="mt-2 text-[11px] text-white/80">Digital Donor ID · {donor.id.slice(0, 8).toUpperCase()}</p>
          </div>

          <div className="px-5 pb-5 -mt-10">
            {/* Circular status-ringed avatar */}
            <div className="flex justify-center">
              <div className="relative">
                <div className={cn("rounded-full p-[3px] bg-card ring-[3px] ring-offset-2 ring-offset-card", ringColor)}>
                  <Avatar className="h-[76px] w-[76px] rounded-full">
                    <AvatarImage src={donor.avatar_url || undefined} className="object-cover" />
                    <AvatarFallback className="bg-primary/10 text-primary text-2xl font-display font-extrabold">
                      {donor.full_name?.charAt(0) || "D"}
                    </AvatarFallback>
                  </Avatar>
                </div>
                <span className={cn("absolute bottom-0 right-0 h-5 w-5 rounded-full ring-[3px] ring-card", dotColor)} />
                {founder && (
                  <FounderBadge variant="avatar" className="absolute -top-1 -right-1" />
                )}
              </div>
            </div>

            <div className="mt-3 text-center">
              <h1 className="font-display text-xl font-extrabold tracking-tight break-words">{donor.full_name}</h1>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2.5 py-1 text-[11px] font-display font-bold">
                  <Droplet className="h-3 w-3 fill-primary" />
                  {donor.blood_group}
                </span>
                <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-display font-bold", statusPill)}>
                  {eligibility.status === "eligible" ? <CheckCircle className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                  {eligibility.text}
                </span>
                {location && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--surface-2))] text-muted-foreground px-2.5 py-1 text-[11px] font-semibold max-w-full">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="truncate">{location}</span>
                  </span>
                )}
                {donor.title && (
                  <span
                    className="inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-display font-bold bg-muted text-foreground"
                    style={donor.title_color ? { backgroundColor: donor.title_color, color: "#fff" } : undefined}
                  >
                    {donor.title}
                  </span>
                )}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{eligibility.subtext}</p>
            </div>

            {/* Stats */}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-3 py-3 text-center min-w-0">
                <div className="mx-auto mb-1 h-7 w-7 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                  <Heart className="h-3.5 w-3.5" />
                </div>
                <p className="font-display text-xl font-extrabold tabular-nums leading-none">{donationCount}</p>
                <p className="mt-1 text-[10px] font-semibold text-muted-foreground">Donations</p>
              </div>
              <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-3 py-3 text-center min-w-0">
                <div className="mx-auto mb-1 h-7 w-7 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                  <Calendar className="h-3.5 w-3.5" />
                </div>
                <p className="font-display text-sm font-extrabold leading-none pt-1 truncate">
                  {donor.last_donation_date ? format(new Date(donor.last_donation_date), "MMM d, yyyy") : "No record"}
                </p>
                <p className="mt-1.5 text-[10px] font-semibold text-muted-foreground">Last Donation</p>
              </div>
            </div>

            {/* Contact — only for signed-in viewers */}
            {showPhone ? (
              <a
                href={`tel:${donor.phone}`}
                className="mt-2 flex items-center justify-between gap-3 rounded-2xl bg-[hsl(var(--surface-2))] px-4 py-3"
              >
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Phone className="h-4 w-4" />
                  Contact
                </span>
                <span className="font-display text-sm font-bold text-primary">{donor.phone}</span>
              </a>
            ) : (
              <div className="mt-2 flex items-center gap-2.5 rounded-2xl bg-[hsl(var(--surface-2))] px-4 py-3">
                <Lock className="h-4 w-4 text-muted-foreground shrink-0" />
                <p className="text-[11px] text-muted-foreground leading-snug">
                  Contact details are private. Use <span className="font-semibold text-foreground">Request Blood</span> to reach donors through LeyHadhiya.
                </p>
              </div>
            )}

            {/* CTAs */}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                onClick={() => navigate("/")}
                className="h-12 rounded-full font-display font-bold text-xs sm:text-sm px-3"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to LeyHadhiya
              </Button>
              <Button
                onClick={() => navigate(`/request-blood?blood_group=${encodeURIComponent(donor.blood_group || "")}`)}
                className="h-12 rounded-full font-display font-bold text-xs sm:text-sm px-3"
              >
                <Droplet className="h-4 w-4" />
                Request Blood
              </Button>
            </div>
          </div>
        </section>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
          Verified by LeyHadhiya · Blood Donor Network, Maldives
        </div>
      </main>
    </div>
  );
};

export default VerifyDonor;
