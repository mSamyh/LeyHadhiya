import { cn } from "@/lib/utils";
import { Droplet } from "lucide-react";

interface BloodGroupFilterProps {
  selectedGroup: string;
  onSelectGroup: (group: string) => void;
  counts?: Record<string, number>;
}

const BLOOD_GROUPS = ["all", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

export const BloodGroupFilter = ({
  selectedGroup,
  onSelectGroup,
  counts,
}: BloodGroupFilterProps) => {
  return (
    <div
      className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 -mx-1 px-1"
      role="group"
      aria-label="Filter by blood group"
    >
      {BLOOD_GROUPS.map((group) => {
        const isActive = selectedGroup === group;
        const count = group !== "all" ? counts?.[group] : undefined;
        return (
          <button
            key={group}
            type="button"
            onClick={() => onSelectGroup(group)}
            aria-pressed={isActive}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-full text-xs sm:text-[13px] font-display font-bold whitespace-nowrap transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 active:scale-95 shrink-0 border",
              isActive
                ? "bg-primary text-white border-primary"
                : "bg-card text-foreground border-black/[0.06] dark:border-white/[0.08] hover:border-primary/40 hover:text-primary"
            )}
          >
            {group === "all" ? (
              <>
                <Droplet className={cn("h-3.5 w-3.5", isActive ? "fill-white/30" : "text-primary")} />
                All Types
              </>
            ) : (
              <>
                <span className="tabular-nums">{group}</span>
                {typeof count === "number" && (
                  <span
                    className={cn(
                      "text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded-full tabular-nums",
                      isActive ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
                    )}
                  >
                    {count}
                  </span>
                )}
              </>
            )}
          </button>
        );
      })}
    </div>
  );
};
