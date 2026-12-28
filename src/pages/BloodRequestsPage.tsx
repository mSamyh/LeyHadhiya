import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Heart, CheckCircle2, Clock } from "lucide-react";
import BloodRequests from "@/components/BloodRequests";
import { BottomNav } from "@/components/BottomNav";
import { AppHeader } from "@/components/AppHeader";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

const BloodRequestsPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const highlightId = searchParams.get("highlight");
  const [filter, setFilter] = useState<"active" | "fulfilled" | "expired">("active");
  const [stats, setStats] = useState({ active: 0, fulfilled: 0, expired: 0 });
  const [criticalCount, setCriticalCount] = useState(0);

  useEffect(() => {
    if (highlightId) {
      const timer = setTimeout(() => {
        navigate("/blood-requests", { replace: true });
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [highlightId, navigate]);

  useEffect(() => {
    fetchStats();
    const channel = supabase
      .channel("blood_requests_stats")
      .on("postgres_changes", { event: "*", schema: "public", table: "blood_requests" }, () => fetchStats())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const fetchStats = async () => {
    const { data } = await supabase.from("blood_requests").select("status, urgency").is("deleted_at", null);
    if (data) {
      setStats({
        active: data.filter((r) => r.status === "active").length,
        fulfilled: data.filter((r) => r.status === "fulfilled").length,
        expired: data.filter((r) => r.status === "expired").length,
      });
      setCriticalCount(
        data.filter(
          (r) =>
            r.status === "active" &&
            (r.urgency?.toLowerCase() === "critical" || r.urgency?.toLowerCase() === "emergency")
        ).length
      );
    }
  };

  const total = stats.active + stats.fulfilled + stats.expired;
  const fulfillmentRate = total > 0 ? Math.round((stats.fulfilled / total) * 100) : 0;

  const tabs = [
    { key: "active" as const, label: "Active", count: stats.active, icon: Heart },
    { key: "fulfilled" as const, label: "Fulfilled", count: stats.fulfilled, icon: CheckCircle2 },
    { key: "expired" as const, label: "Expired", count: stats.expired, icon: Clock },
  ];

  return (
    <div className="min-h-screen bg-background pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
      <AppHeader />

      <main className="mx-auto w-full max-w-lg lg:max-w-3xl px-4 pt-4 space-y-4">
        {/* Clean Minimal Summary Header Card */}
        <section className="flutter-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-display font-extrabold tracking-tight text-foreground">
                Blood Requests
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                Live emergency feed across Maldives
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => navigate("/request-blood")}
              className="rounded-full h-11 px-4 shrink-0 font-display font-bold"
            >
              <Plus className="h-4 w-4" />
              New
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl bg-muted/60 px-3 py-2.5">
              <p className="text-[11px] font-medium text-muted-foreground">Active</p>
              <p className="text-xl font-display font-extrabold tabular-nums text-foreground mt-0.5">{stats.active}</p>
            </div>
            <div className="rounded-2xl bg-rose-500/8 px-3 py-2.5">
              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">Critical</p>
              <p className="text-xl font-display font-extrabold tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">{criticalCount}</p>
            </div>
            <div className="rounded-2xl bg-emerald-500/8 px-3 py-2.5">
              <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Fulfilled</p>
              <p className="text-xl font-display font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">{fulfillmentRate}%</p>
            </div>
          </div>
        </section>

        {/* Status filter pills — equal-width segmented control, fits 320–430px screens */}
        <div className="grid grid-cols-3 gap-1 w-full rounded-full bg-muted/60 dark:bg-muted/30 border border-black/[0.06] dark:border-white/[0.08] p-1" role="tablist" aria-label="Request status">
          {tabs.map((tab) => {
            const active = filter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.key)}
                className={cn(
                  "inline-flex items-center justify-center gap-1 sm:gap-1.5 h-10 min-h-[40px] min-w-0 w-full px-1.5 rounded-full text-[12px] sm:text-sm font-display font-bold whitespace-nowrap transition-colors active:scale-[0.98]",
                  active
                    ? "bg-[#12151C] text-white dark:bg-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <tab.icon className="hidden min-[360px]:block h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
                <span
                  className={cn(
                    "min-w-[18px] px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums text-center shrink-0",
                    active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Requests Feed */}
        <BloodRequests filter={filter} highlightId={highlightId || undefined} />
      </main>

      <BottomNav />
    </div>
  );
};

export default BloodRequestsPage;
