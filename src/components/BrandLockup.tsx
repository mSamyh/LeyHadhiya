import { cn } from "@/lib/utils";

interface BrandLockupProps {
  /** "header" = compact horizontal lockup for the top bar; "stacked" = centered splash-style lockup. */
  variant?: "header" | "stacked";
  /** Use on crimson backgrounds: white Thaana + white English label. */
  onCrimson?: boolean;
  className?: string;
}

/**
 * LeyHadhiya bilingual brand lockup:
 * Crimson heart icon + ލޭ ހަދިޔާ (Mv Izyan reethi Bold) + LeyHadhiya.
 */
export const BrandLockup = ({ variant = "header", onCrimson = false, className }: BrandLockupProps) => {
  if (variant === "stacked") {
    return (
      <div className={cn("flex flex-col items-center text-center", className)}>
        <img
          src="/brand-icon.png"
          alt=""
          width={64}
          height={64}
          className="h-16 w-16 rounded-[18px] object-cover"
          draggable={false}
        />
        <span
          dir="rtl"
          lang="dv"
          className={cn(
            "font-thaana-brand mt-3 text-[30px] leading-[1.35] whitespace-nowrap",
            onCrimson ? "text-white" : "text-[#BE001C] dark:text-white"
          )}
        >
          ލޭ ހަދިޔާ
        </span>
        <span
          lang="en"
          className={cn(
            "font-display text-[13px] font-semibold tracking-[0.14em] pl-[0.14em] whitespace-nowrap",
            onCrimson ? "text-white/90" : "text-foreground/80"
          )}
        >
          LeyHadhiya
        </span>
      </div>
    );
  }

  return (
    <span className={cn("flex items-center gap-2 sm:gap-2.5 min-w-0", className)}>
      <img
        src="/brand-icon.png"
        alt=""
        width={40}
        height={40}
        className="h-9 w-9 sm:h-10 sm:w-10 shrink-0 rounded-[10px] object-cover"
        draggable={false}
      />
      <span className="flex flex-col items-start text-left leading-none min-w-0">
        <span
          dir="rtl"
          lang="dv"
          className={cn(
            "font-thaana-brand block text-[19px] sm:text-[21px] leading-[1.3] whitespace-nowrap",
            onCrimson ? "text-white" : "text-[#BE001C] dark:text-white"
          )}
        >
          ލޭ ހަދިޔާ
        </span>
        <span
          lang="en"
          className={cn(
            "font-display block text-[10px] sm:text-[10.5px] font-semibold tracking-[0.08em] leading-none mt-[1px] whitespace-nowrap",
            onCrimson ? "text-white/90" : "text-muted-foreground"
          )}
        >
          LeyHadhiya
        </span>
      </span>
    </span>
  );
};

export default BrandLockup;
