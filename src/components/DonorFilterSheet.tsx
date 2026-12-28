import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Check, Ban, Clock, MapPin } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface Island {
  id: string;
  atoll_id: string;
  name: string;
}

interface DonorFilterSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedAtoll: string;
  onAtollChange: (atoll: string) => void;
  selectedIsland: string;
  onIslandChange: (island: string) => void;
  selectedStatus: string;
  onStatusChange: (status: string) => void;
  onReset?: () => void;
  atolls: { id: string; name: string }[];
}

export const DonorFilterSheet = ({
  open,
  onOpenChange,
  selectedAtoll,
  onAtollChange,
  selectedIsland,
  onIslandChange,
  selectedStatus,
  onStatusChange,
  onReset,
  atolls,
}: DonorFilterSheetProps) => {
  const [islands, setIslands] = useState<Island[]>([]);

  const safeAtolls = (atolls || []).filter((a) => a && typeof a.name === "string" && a.name.trim().length > 0);
  const safeIslands = (islands || []).filter((i) => i && typeof i.name === "string" && i.name.trim().length > 0);

  // Fetch islands when atoll changes
  useEffect(() => {
    let active = true;
    const fetchIslands = async () => {
      if (selectedAtoll && selectedAtoll !== "all") {
        const selectedAtollData = safeAtolls.find((a) => a.name === selectedAtoll);
        if (selectedAtollData) {
          const { data } = await supabase
            .from("islands")
            .select("*")
            .eq("atoll_id", selectedAtollData.id)
            .order("name");
          if (active && Array.isArray(data)) setIslands(data);
        }
      } else {
        if (active) setIslands([]);
      }
    };
    fetchIslands();
    return () => {
      active = false;
    };
  }, [selectedAtoll, atolls]);

  const clearFilters = () => {
    if (onReset) {
      onReset();
    } else {
      onAtollChange("all");
      onIslandChange("all");
      onStatusChange("all");
    }
  };

  const handleAtollChange = (atoll: string) => {
    onAtollChange(atoll || "all");
    onIslandChange("all");
  };

  const hasActiveFilters = selectedAtoll !== "all" || selectedIsland !== "all" || selectedStatus !== "all";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-[28px] px-5 pb-8 pt-6">
        <SheetHeader className="pb-4 text-left">
          <SheetTitle className="text-lg font-display font-bold">Filter Donors</SheetTitle>
        </SheetHeader>

        <div className="space-y-6">
          {/* Availability Status */}
          <div className="space-y-3">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Availability
            </Label>
            <ToggleGroup
              type="single"
              value={selectedStatus}
              onValueChange={(value) => {
                if (value) onStatusChange(value);
              }}
              className="flex flex-wrap gap-2 justify-start"
            >
              <ToggleGroupItem
                value="all"
                className="h-10 px-4 rounded-full border border-black/[0.08] dark:border-white/[0.1] data-[state=on]:bg-[#12151C] data-[state=on]:text-white dark:data-[state=on]:bg-primary data-[state=on]:border-transparent text-xs font-semibold"
              >
                All
              </ToggleGroupItem>
              <ToggleGroupItem
                value="available"
                className="h-10 px-4 rounded-full border border-black/[0.08] dark:border-white/[0.1] data-[state=on]:bg-emerald-600 data-[state=on]:text-white data-[state=on]:border-emerald-600 gap-1.5 text-xs font-semibold"
              >
                <Check className="h-3.5 w-3.5" />
                Available
              </ToggleGroupItem>
              <ToggleGroupItem
                value="cooldown"
                className="h-10 px-4 rounded-full border border-black/[0.08] dark:border-white/[0.1] data-[state=on]:bg-amber-500 data-[state=on]:text-white data-[state=on]:border-amber-500 gap-1.5 text-xs font-semibold"
              >
                <Clock className="h-3.5 w-3.5" />
                Cooldown
              </ToggleGroupItem>
              <ToggleGroupItem
                value="unavailable"
                className="h-10 px-4 rounded-full border border-black/[0.08] dark:border-white/[0.1] data-[state=on]:bg-rose-600 data-[state=on]:text-white data-[state=on]:border-rose-600 gap-1.5 text-xs font-semibold"
              >
                <Ban className="h-3.5 w-3.5" />
                Unavailable
              </ToggleGroupItem>
              <ToggleGroupItem
                value="reserved"
                className="h-10 px-4 rounded-full border border-black/[0.08] dark:border-white/[0.1] data-[state=on]:bg-sky-600 data-[state=on]:text-white data-[state=on]:border-sky-600 gap-1.5 text-xs font-semibold"
              >
                <Clock className="h-3.5 w-3.5" />
                Reserved
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          {/* Location: Atoll & Island */}
          <div className="space-y-3">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5" />
              Location
            </Label>
            <div className="grid grid-cols-2 gap-3">
              <Select value={selectedAtoll} onValueChange={handleAtollChange}>
                <SelectTrigger className="h-12 rounded-2xl bg-[hsl(var(--surface-2))] border-transparent">
                  <SelectValue placeholder="All Atolls" />
                </SelectTrigger>
                <SelectContent className="z-[100] max-h-[280px] rounded-2xl">
                  <SelectItem value="all">All Atolls</SelectItem>
                  {safeAtolls.map((atoll) => (
                    <SelectItem key={atoll.id} value={atoll.name}>
                      {atoll.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={selectedIsland}
                onValueChange={(v) => onIslandChange(v || "all")}
                disabled={selectedAtoll === "all"}
              >
                <SelectTrigger className="h-12 rounded-2xl bg-[hsl(var(--surface-2))] border-transparent">
                  <SelectValue placeholder="All Islands" />
                </SelectTrigger>
                <SelectContent className="z-[100] max-h-[280px] rounded-2xl">
                  <SelectItem value="all">All Islands</SelectItem>
                  {safeIslands.map((island) => (
                    <SelectItem key={island.id} value={island.name}>
                      {island.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3 pt-5 mt-6 border-t border-black/[0.06] dark:border-white/[0.08]">
          <Button
            variant="outline"
            onClick={clearFilters}
            className="flex-1 h-12 rounded-full font-display font-semibold"
            disabled={!hasActiveFilters}
          >
            Clear All
          </Button>
          <Button
            onClick={() => onOpenChange(false)}
            className="flex-1 h-12 rounded-full font-display font-bold"
          >
            Apply Filters
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
};
