import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  Search,
  X,
  Users,
  BarChart3,
  GitCompare,
  SlidersHorizontal,
  ChevronRight,
} from "lucide-react";
import { DonorTable } from "@/components/DonorTable";
import { DonorStatsDashboard } from "@/components/DonorStatsDashboard";
import BloodCompatibilityChecker from "@/components/BloodCompatibilityChecker";
import { BottomNav } from "@/components/BottomNav";
import { BloodGroupFilter } from "@/components/BloodGroupFilter";
import { AppHeader } from "@/components/AppHeader";
import { DonorFilterSheet } from "@/components/DonorFilterSheet";
import { formatDistanceToNow } from "date-fns";

interface UrgentRequest {
  id: string;
  patient_name: string;
  blood_group: string;
  hospital_name: string;
  urgency: string;
  units_needed: number;
  created_at: string;
}

const Index = () => {
  const [selectedBloodGroup, setSelectedBloodGroup] = useState(() => {
    if (typeof window === "undefined") return "all";
    return new URLSearchParams(window.location.search).get("bloodGroup") || "all";
  });
  const [searchTerm, setSearchTerm] = useState("");
  const [activeTab, setActiveTab] = useState<"donors" | "insights" | "compatibility">("donors");

  const [selectedAtoll, setSelectedAtoll] = useState("all");
  const [selectedIsland, setSelectedIsland] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [atolls, setAtolls] = useState<{ id: string; name: string }[]>([]);
  const [urgentRequests, setUrgentRequests] = useState<UrgentRequest[]>([]);

  const navigate = useNavigate();

  useEffect(() => {
    let mounted = true;
    const loadInitial = async () => {
      try {
        const [atollsRes, reqRes] = await Promise.all([
          supabase.from("atolls").select("id, name").order("name"),
          supabase
            .from("blood_requests")
            .select("id, patient_name, blood_group, hospital_name, urgency, units_needed, status, created_at")
            .eq("status", "active")
            .order("created_at", { ascending: false })
            .limit(6),
        ]);

        if (!mounted) return;
        if (atollsRes.data) setAtolls(atollsRes.data);
        if (reqRes.data) setUrgentRequests(reqRes.data as UrgentRequest[]);
      } catch (err) {
        console.error("Failed loading home data:", err);
      }
    };
    loadInitial();
    return () => {
      mounted = false;
    };
  }, []);

  const activeFilterCount =
    (selectedAtoll !== "all" ? 1 : 0) +
    (selectedIsland !== "all" ? 1 : 0) +
    (selectedStatus !== "all" ? 1 : 0);

  return (
    <div className="min-h-screen bg-background pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
      <AppHeader />

      <main className="container mx-auto max-w-6xl px-4 pt-4 sm:pt-5 space-y-5">
        {/* Urgent Blood Requests Horizontal Strip */}
        {urgentRequests.length > 0 && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-primary animate-pulse-soft" />
                <h2 className="text-sm sm:text-base font-display font-bold">Urgent Requests</h2>
              </div>
              <button
                type="button"
                onClick={() => navigate("/blood-requests")}
                className="text-xs font-semibold text-primary inline-flex items-center gap-0.5 hover:underline min-h-[40px]"
              >
                See All <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
              {urgentRequests.map((req) => (
                <button
                  key={req.id}
                  type="button"
                  onClick={() => navigate("/blood-requests")}
                  className="flutter-card-interactive shrink-0 w-[250px] p-3.5 text-left flex items-center gap-3"
                >
                  <div className="h-12 w-12 rounded-[16px] bg-primary text-white flex flex-col items-center justify-center shrink-0">
                    <span className="font-display font-extrabold text-base tabular-nums leading-none">
                      {req.blood_group}
                    </span>
                    <span className="text-[9.5px] font-semibold opacity-85 mt-0.5 tabular-nums">
                      {req.units_needed}u
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "inline-block px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase",
                        req.urgency === "critical"
                          ? "bg-rose-500/12 text-rose-600 dark:text-rose-400"
                          : "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                      )}
                    >
                      {req.urgency}
                    </span>
                    <p className="font-display font-bold text-xs sm:text-sm truncate mt-0.5">
                      {req.hospital_name}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {formatDistanceToNow(new Date(req.created_at), { addSuffix: true })}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* DailyFlutterUI Segmented Pill Switcher */}
        <section className="space-y-4">
          <div className="flutter-segment w-full sm:w-fit overflow-x-auto no-scrollbar">
            {[
              { id: "donors", label: "Donors", icon: Users },
              { id: "insights", label: "Insights", icon: BarChart3 },
              { id: "compatibility", label: "Match", icon: GitCompare },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={cn(
                  "flex-1 sm:flex-initial flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-full text-xs sm:text-sm font-display font-bold whitespace-nowrap transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150",
                  activeTab === tab.id
                    ? "bg-[#12151C] text-white dark:bg-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <tab.icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === "donors" && (
            <div className="space-y-4">
              {/* DailyFlutterUI Pill Search + Circular Filter Bar */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search donor name, island, atoll..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="h-12 pl-11 pr-10 rounded-full bg-card border-black/[0.06] dark:border-white/[0.08] text-sm"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm("")}
                      aria-label="Clear search"
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setFilterSheetOpen(true)}
                  aria-label="Open donor filters"
                  className="h-12 px-4 rounded-full bg-card border-black/[0.06] dark:border-white/[0.08] gap-1.5 shrink-0"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  <span className="hidden sm:inline font-semibold">Filters</span>
                  {activeFilterCount > 0 && (
                    <span className="h-5 min-w-[20px] px-1 rounded-full bg-primary text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {activeFilterCount}
                    </span>
                  )}
                </Button>
              </div>

              {/* Horizontal Blood Group Pill Strip */}
              <BloodGroupFilter selectedGroup={selectedBloodGroup} onSelectGroup={setSelectedBloodGroup} />

              {/* Tactile DailyFlutterUI Donor Cards */}
              <DonorTable
                bloodGroupFilter={selectedBloodGroup}
                searchTerm={searchTerm}
                atollFilter={selectedAtoll}
                islandFilter={selectedIsland}
                statusFilter={selectedStatus}
              />
            </div>
          )}

          {activeTab === "insights" && <DonorStatsDashboard />}

          {activeTab === "compatibility" && (
            <BloodCompatibilityChecker
              onViewMatchingDonors={(bloodGroup) => {
                setSelectedBloodGroup(bloodGroup);
                setActiveTab("donors");
                window.scrollTo({ top: 0, behavior: "auto" });
              }}
            />
          )}
        </section>
      </main>

      <DonorFilterSheet
        open={filterSheetOpen}
        onOpenChange={setFilterSheetOpen}
        atolls={atolls}
        selectedAtoll={selectedAtoll}
        selectedIsland={selectedIsland}
        selectedStatus={selectedStatus}
        onAtollChange={(v) => {
          setSelectedAtoll(v);
          setSelectedIsland("all");
        }}
        onIslandChange={setSelectedIsland}
        onStatusChange={setSelectedStatus}
        onReset={() => {
          setSelectedAtoll("all");
          setSelectedIsland("all");
          setSelectedStatus("all");
        }}
      />

      <BottomNav />
    </div>
  );
};

export default Index;
