import { Crown } from "lucide-react";
import { cn } from "@/lib/utils";

export const FOUNDER_PROFILE_ID = "cc6af075-7eb6-48bf-93bc-dad7ba834ce6";

export interface FounderCheckable {
  id?: string | null;
  is_founder?: boolean | null;
  full_name?: string | null;
}

export function isFounderProfile(profile?: FounderCheckable | null): boolean {
  if (!profile) return false;
  if (profile.is_founder) return true;
  if (profile.id === FOUNDER_PROFILE_ID) return true;
  return false;
}

interface FounderBadgeProps {
  /**
   * "pill" — Refined horizontal micro-badge with Crown icon + "Founder" text, placed right near the avatar/name.
   * "avatar" — Compact crown emblem anchored to the corner of an avatar circle.
   * "avatar-pill" — Compact pill anchored at the bottom edge of an avatar circle.
   */
  variant?: "pill" | "avatar" | "avatar-pill";
  size?: "xs" | "sm" | "md";
  className?: string;
}

export const FounderBadge = ({
  variant = "pill",
  size = "sm",
  className,
}: FounderBadgeProps) => {
  if (variant === "avatar") {
    const dim = size === "xs" ? "h-4 w-4" : size === "md" ? "h-6 w-6" : "h-5 w-5";
    const iconDim = size === "xs" ? "h-2.5 w-2.5" : size === "md" ? "h-3.5 w-3.5" : "h-3 w-3";
    return (
      <span
        title="Founder of LeyHadhiya"
        aria-label="Founder"
        className={cn(
          "inline-flex items-center justify-center rounded-full bg-[#12151C] text-amber-400 ring-2 ring-card shrink-0",
          dim,
          className
        )}
      >
        <Crown className={cn(iconDim, "fill-amber-400/25 stroke-[2.3]")} />
      </span>
    );
  }

  if (variant === "avatar-pill") {
    return (
      <span
        title="Founder of LeyHadhiya"
        aria-label="Founder"
        className={cn(
          "inline-flex items-center gap-0.5 px-1.5 py-[2px] rounded-full bg-[#12151C] text-amber-300 ring-2 ring-card text-[9px] font-display font-bold uppercase tracking-wider leading-none shrink-0",
          className
        )}
      >
        <Crown className="h-2.5 w-2.5 fill-amber-400/30 text-amber-400 stroke-[2.3]" />
        Founder
      </span>
    );
  }

  const sizeStyles = {
    xs: "px-2 py-0.5 text-[10px] gap-1",
    sm: "px-2.5 py-0.5 text-[11px] gap-1",
    md: "px-3 py-1 text-xs gap-1.5",
  }[size];

  const iconSize = {
    xs: "h-2.5 w-2.5",
    sm: "h-3 w-3",
    md: "h-3.5 w-3.5",
  }[size];

  return (
    <span
      title="Founder of LeyHadhiya"
      className={cn(
        "inline-flex items-center rounded-full font-display font-bold tracking-tight shrink-0",
        "bg-[#12151C] text-amber-300 dark:bg-amber-400/15 dark:text-amber-300 border border-[#12151C] dark:border-amber-400/30",
        sizeStyles,
        className
      )}
    >
      <Crown className={cn(iconSize, "fill-amber-400/30 text-amber-400 stroke-[2.2]")} />
      Founder
    </span>
  );
};
