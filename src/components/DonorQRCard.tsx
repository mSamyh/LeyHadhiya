import { useState, useEffect, useCallback } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { FounderBadge, isFounderProfile } from "./FounderBadge";
import { getUserTier, TierInfo } from "@/lib/tierSystem";
import {
  Download,
  Share2,
  Copy,
  Check,
  ShieldCheck,
  MapPin,
  Crown,
} from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { StoryShareDialog } from "@/components/StoryShareDialog";
import { donorVerifyUrl, renderDonorIdStory, SITE_ORIGIN } from "@/lib/storyShare";
import { ImageDown } from "lucide-react";

interface DonorQRCardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  donor: {
    id: string;
    full_name: string;
    blood_group?: string | null;
    avatar_url: string | null;
    phone?: string | null;
    last_donation_date?: string | null;
    availability_status?: string | null;
    atoll?: string | null;
    island?: string | null;
    district?: string | null;
    is_founder?: boolean | null;
  } | null;
  tierName?: string;
}

export const DonorQRCard = ({ open, onOpenChange, donor, tierName }: DonorQRCardProps) => {
  const [qrCodeUrl, setQrCodeUrl] = useState<string>("");
  const [tier, setTier] = useState<TierInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const [donationCount, setDonationCount] = useState<number | null>(null);

  useEffect(() => {
    if (!donor || !open) return;

    const verificationUrl = `${SITE_ORIGIN}/verify-donor/${donor.id}`;
    QRCode.toDataURL(verificationUrl, {
      width: 280,
      margin: 3,
      color: {
        dark: "#0A0C10",
        light: "#FFFFFF",
      },
      errorCorrectionLevel: "M",
    })
      .then((url) => setQrCodeUrl(url))
      .catch((err) => console.error("Failed to generate QR code:", err));

    supabase
      .from("donation_history")
      .select("id", { count: "exact", head: true })
      .eq("donor_id", donor.id)
      .then(({ count, error }) => {
        if (!error && typeof count === "number") setDonationCount(count);
      });

    if (!tierName) {
      getUserTier(donor.id)
        .then((t) => setTier(t))
        .catch(() => {});
    }
  }, [donor, open, tierName]);

  const renderStory = useCallback(
    () =>
      renderDonorIdStory({
        id: donor?.id || "",
        full_name: donor?.full_name || "Donor",
        blood_group: donor?.blood_group,
        avatar_url: donor?.avatar_url,
        isFounder: isFounderProfile(donor),
        tierName: tierName || tier?.name || "Bronze",
        donations: donationCount,
        location: [donor?.island, donor?.atoll].filter(Boolean).join(", ") || donor?.district || "Maldives",
      }),
    [donor, tierName, tier, donationCount],
  );

  if (!donor) return null;

  const verificationUrl = `${SITE_ORIGIN}/verify-donor/${donor.id}`;
  const donorCode = `LH-${donor.id.slice(0, 8).toUpperCase()}`;
  const resolvedTier = tierName || tier?.name || "Bronze";
  const isFounder = isFounderProfile(donor);

  const locationLabel = (() => {
    const parts = [donor.island, donor.atoll].filter(Boolean);
    if (parts.length > 0) return parts.join(", ");
    if (donor.district) return donor.district;
    return "Maldives";
  })();

  const eligibility = (() => {
    const status = donor.availability_status || "available";
    if (status === "reserved") {
      return {
        label: "Reserved",
        ringClass: "ring-sky-500",
        pillClass: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
        dotClass: "bg-sky-500",
      };
    }
    if (donor.last_donation_date) {
      const daysSince = Math.floor(
        (Date.now() - new Date(donor.last_donation_date).getTime()) / (1000 * 60 * 60 * 24)
      );
      if (daysSince < 90) {
        return {
          label: `${90 - daysSince}d cooldown`,
          ringClass: "ring-amber-500",
          pillClass: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
          dotClass: "bg-amber-500",
        };
      }
    }
    if (status === "unavailable") {
      return {
        label: "Unavailable",
        ringClass: "ring-rose-500",
        pillClass: "bg-rose-500/12 text-rose-700 dark:text-rose-300",
        dotClass: "bg-rose-500",
      };
    }
    return {
      label: "Eligible",
      ringClass: "ring-emerald-500",
      pillClass: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
      dotClass: "bg-emerald-500",
    };
  })();

  const tierPillStyle = (() => {
    switch (resolvedTier.toLowerCase()) {
      case "platinum":
        return "bg-slate-900 text-white dark:bg-white dark:text-slate-900";
      case "gold":
        return "bg-amber-500/15 text-amber-800 dark:text-amber-300";
      case "silver":
        return "bg-slate-500/15 text-slate-700 dark:text-slate-200";
      default:
        return "bg-orange-500/15 text-orange-800 dark:text-orange-300";
    }
  })();

  const handleDownload = () => {
    if (!qrCodeUrl) return;
    const link = document.createElement("a");
    link.download = `leyhadhiya-donor-id-${donor.full_name.replace(/\s+/g, "-").toLowerCase()}.png`;
    link.href = qrCodeUrl;
    link.click();
    toast.success("Donor QR pass saved");
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(verificationUrl);
      setCopied(true);
      toast.success("Verification link copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy link");
    }
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: "LeyHadhiya Digital Donor ID",
          text: `${donor.full_name} · Blood Group ${donor.blood_group || "Verified Donor"}`,
          url: verificationUrl,
        });
        return;
      } catch {
        // User cancelled share sheet
        return;
      }
    }
    await handleCopyLink();
  };

  const initials = donor.full_name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-[380px] p-0 overflow-hidden rounded-[28px] bg-card border border-black/[0.08] dark:border-white/[0.1] shadow-2xl [&>button]:text-white/80 [&>button]:hover:text-white">
        <DialogTitle className="sr-only">Digital Blood Donor ID Card</DialogTitle>

        {/* Top Apple-Wallet Header Strip */}
        <div className="bg-gradient-to-br from-[#12151C] via-[#1B1F2A] to-[#2B121B] text-white px-5 pt-5 pb-4">
          <div className="flex items-center justify-between gap-3 pr-7">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/brand-icon.png"
                alt=""
                width={40}
                height={40}
                className="h-10 w-10 shrink-0 rounded-[11px] object-cover"
                draggable={false}
              />
              <div className="min-w-0 flex flex-col items-start leading-none">
                <span
                  dir="rtl"
                  lang="dv"
                  className="font-thaana-brand block text-[20px] leading-[1.3] text-white whitespace-nowrap"
                >
                  ލެ ހަދިޔިޔާ
                </span>
                <span className="font-display block text-[10px] font-semibold tracking-[0.06em] text-white/75 mt-[1px] whitespace-nowrap">
                  LeyHadhiya <span className="text-white/45">·</span>{" "}
                  <span className="uppercase tracking-[0.14em]">Digital Donor ID</span>
                </span>
              </div>
            </div>

            {donor.blood_group && (
              <div className="px-3.5 py-1.5 rounded-2xl bg-primary text-white font-display font-extrabold text-lg leading-none tabular-nums shrink-0 shadow-sm">
                {donor.blood_group}
              </div>
            )}
          </div>
        </div>

        {/* Pass Body */}
        <div className="p-5 space-y-4">
          {/* Donor Identity Row */}
          <div className="flex items-center gap-3.5">
            <Avatar
              className={cn(
                "h-16 w-16 aspect-square shrink-0 rounded-full ring-[3px] ring-offset-2 ring-offset-card",
                eligibility.ringClass
              )}
            >
              <AvatarImage
                src={donor.avatar_url || undefined}
                alt={donor.full_name}
                className="object-cover"
              />
              <AvatarFallback className="bg-primary text-white font-display font-extrabold text-lg">
                {initials || "D"}
              </AvatarFallback>
            </Avatar>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="font-display font-extrabold text-base sm:text-lg text-foreground leading-tight truncate">
                  {donor.full_name}
                </h2>
                {isFounder && <FounderBadge variant="pill" size="xs" />}
              </div>

              <p className="text-xs text-muted-foreground flex items-center gap-1 truncate">
                <MapPin className="h-3 w-3 shrink-0 text-primary" />
                <span className="truncate">{locationLabel}</span>
              </p>

              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold",
                    eligibility.pillClass
                  )}
                >
                  <span className={cn("h-1.5 w-1.5 rounded-full", eligibility.dotClass)} />
                  {eligibility.label}
                </span>

                <span
                  className={cn(
                    "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold",
                    tierPillStyle
                  )}
                >
                  <Crown className="h-2.5 w-2.5" />
                  {resolvedTier}
                </span>

                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-bold">
                  <ShieldCheck className="h-2.5 w-2.5" />
                  Verified
                </span>
              </div>
            </div>
          </div>

          {/* Pure White High-Contrast QR Scanner Panel */}
          <div className="rounded-[22px] bg-white border border-black/[0.08] p-4 flex flex-col items-center justify-center">
            {qrCodeUrl ? (
              <img
                src={qrCodeUrl}
                alt={`Donor verification QR for ${donor.full_name}`}
                className="w-48 h-48 sm:w-52 sm:h-52 object-contain"
              />
            ) : (
              <div className="w-48 h-48 sm:w-52 sm:h-52 rounded-xl bg-slate-100 animate-pulse" />
            )}
            <div className="mt-2.5 text-center">
              <p className="font-mono font-bold text-xs tracking-[0.16em] text-slate-900">
                {donorCode}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Scan at hospital or partner merchant to verify
              </p>
            </div>
          </div>

          {/* Compact Action Row */}
          <button
            type="button"
            onClick={() => setStoryOpen(true)}
            className="w-full min-h-[44px] rounded-2xl bg-foreground text-background font-display font-bold text-xs flex items-center justify-center gap-1.5 transition-transform active:scale-95"
          >
            <ImageDown className="h-3.5 w-3.5" />
            Share Story · 9:16
          </button>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleShare}
              className="min-h-[44px] rounded-2xl bg-primary text-white font-display font-bold text-xs flex items-center justify-center gap-1.5 transition-transform active:scale-95"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share
            </button>

            <button
              type="button"
              onClick={handleCopyLink}
              className="min-h-[44px] rounded-2xl bg-muted/80 dark:bg-white/[0.08] text-foreground font-display font-bold text-xs flex items-center justify-center gap-1.5 transition-transform active:scale-95"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>

            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[44px] rounded-2xl bg-muted/80 dark:bg-white/[0.08] text-foreground font-display font-bold text-xs flex items-center justify-center gap-1.5 transition-transform active:scale-95"
            >
              <Download className="h-3.5 w-3.5" />
              Save QR
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
      <StoryShareDialog
        open={storyOpen}
        onOpenChange={setStoryOpen}
        title="Share Donor ID Story"
        render={renderStory}
        renderKey={`${donor.id}-${donationCount ?? ""}-${resolvedTier}`}
        filename={`leyhadhiya-donor-id-${donor.full_name.replace(/\s+/g, "-").toLowerCase()}-story.png`}
        shareTitle="My LeyHadhiya Donor ID"
        shareText={`${donor.full_name} · Verified Blood Donor${donor.blood_group ? ` · ${donor.blood_group}` : ""} · leyhadhiya.com`}
        link={donorVerifyUrl(donor.id)}
      />
    </>
  );
};
