import { useState, useEffect, useMemo } from "react";
import {
  Droplets,
  Clock,
  RefreshCw,
  Building2,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Activity,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils";
import { AppHeader } from "@/components/AppHeader";
import { BottomNav } from "@/components/BottomNav";
import { BloodGroupFilter } from "@/components/BloodGroupFilter";
import { useReferenceData, FALLBACK_BLOOD_GROUPS } from "@/contexts/ReferenceDataContext";

interface Hospital {
  id: string;
  name: string;
  atoll: string | null;
  island: string | null;
}

interface BloodStockItem {
  id: string;
  hospital_id: string;
  blood_group: string;
  units_available: number;
  status: string;
  last_updated: string;
}

interface HospitalWithStock extends Hospital {
  stock: BloodStockItem[];
  lastUpdated: Date | null;
  totalUnits: number;
}

interface Atoll {
  id: string;
  name: string;
}

const getGaugeMeta = (units: number, status?: string) => {
  const s = (status || "").toLowerCase();
  if (units === 0 || s === "out_of_stock") {
    return {
      pct: 6,
      bar: "bg-slate-300 dark:bg-slate-700",
      text: "text-muted-foreground",
      badge: "bg-muted text-muted-foreground",
      label: "Empty",
    };
  }
  if (s === "critical" || units <= 2) {
    return {
      pct: Math.max(18, Math.min(30, units * 12)),
      bar: "bg-rose-500",
      text: "text-rose-600 dark:text-rose-400",
      badge: "bg-rose-500/12 text-rose-600 dark:text-rose-400",
      label: "Critical",
    };
  }
  if (s === "low" || units <= 5) {
    return {
      pct: Math.max(38, Math.min(55, units * 9)),
      bar: "bg-amber-500",
      text: "text-amber-600 dark:text-amber-400",
      badge: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
      label: "Low",
    };
  }
  if (s === "adequate" || units <= 12) {
    return {
      pct: Math.max(62, Math.min(80, units * 6)),
      bar: "bg-sky-500",
      text: "text-sky-600 dark:text-sky-400",
      badge: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
      label: "Adequate",
    };
  }
  return {
    pct: Math.min(100, Math.max(84, units * 4)),
    bar: "bg-emerald-500",
    text: "text-emerald-600 dark:text-emerald-400",
    badge: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    label: "Good",
  };
};

const BloodStock = () => {
  const { bloodGroupCodes } = useReferenceData();
  const BLOOD_GROUPS = bloodGroupCodes.length > 0 ? bloodGroupCodes : FALLBACK_BLOOD_GROUPS;
  const [hospitals, setHospitals] = useState<HospitalWithStock[]>([]);
  const [atolls, setAtolls] = useState<Atoll[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedAtoll, setSelectedAtoll] = useState<string>("all");
  const [selectedBloodGroup, setSelectedBloodGroup] = useState<string>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);

  const fetchData = async () => {
    try {
      const [{ data: hospitalsData, error: hErr }, { data: stockData, error: sErr }] = await Promise.all([
        supabase.from("hospitals").select("id, name, atoll, island").eq("is_active", true).order("name"),
        supabase.from("blood_stock").select("*"),
      ]);
      if (hErr) throw hErr;
      if (sErr) throw sErr;

      const stockByHospital = new Map<string, BloodStockItem[]>();
      (stockData || []).forEach((st: BloodStockItem) => {
        const list = stockByHospital.get(st.hospital_id) || [];
        list.push(st);
        stockByHospital.set(st.hospital_id, list);
      });

      const combined: HospitalWithStock[] = (hospitalsData || []).map((hospital) => {
        const stock = stockByHospital.get(hospital.id) || [];
        const lastUpdated =
          stock.length > 0
            ? new Date(Math.max(...stock.map((s) => new Date(s.last_updated).getTime())))
            : null;
        const totalUnits = stock.reduce((sum, s) => sum + (s.units_available || 0), 0);
        return { ...hospital, stock, lastUpdated, totalUnits };
      });

      setHospitals(combined);
    } catch (error) {
      console.error("Error fetching blood stock:", error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
    supabase
      .from("atolls")
      .select("id, name")
      .order("name")
      .then(({ data }) => setAtolls(data || []));

    const channel = supabase
      .channel("blood_stock_changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "blood_stock" }, () => fetchData())
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const filteredHospitals = useMemo(() => {
    return hospitals.filter((h) => {
      if (selectedAtoll !== "all" && h.atoll !== selectedAtoll) return false;
      if (selectedBloodGroup !== "all") {
        const item = h.stock.find((s) => s.blood_group === selectedBloodGroup);
        if (!item || item.units_available <= 0) return false;
      }
      return true;
    });
  }, [hospitals, selectedAtoll, selectedBloodGroup]);

  const summary = useMemo(() => {
    let totalUnits = 0;
    let critical = 0;
    let low = 0;
    filteredHospitals.forEach((h) => {
      totalUnits += h.totalUnits;
      h.stock.forEach((s) => {
        if (s.status === "critical" || (s.units_available > 0 && s.units_available <= 2)) critical++;
        else if (s.status === "low") low++;
      });
    });
    return { hospitals: filteredHospitals.length, totalUnits, critical, low };
  }, [filteredHospitals]);

  const activeAtolls = useMemo(() => {
    const present = new Set(hospitals.map((h) => h.atoll).filter(Boolean));
    return atolls.filter((a) => present.has(a.name));
  }, [hospitals, atolls]);

  return (
    <div className="min-h-screen bg-background pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
      <AppHeader />

      <main className="container mx-auto max-w-6xl px-4 pt-3 sm:pt-5 space-y-5">
        {/* Header Bar */}
        <section className="flex items-center justify-between gap-3 px-1">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-[11px] font-bold mb-1.5">
              <Activity className="h-3 w-3" />
              Live Blood Bank Telemetry
            </div>
            <h1 className="text-2xl sm:text-3xl font-display font-extrabold tracking-tight">
              Blood Stock Dashboard
            </h1>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setIsRefreshing(true);
              fetchData();
            }}
            className="rounded-full h-10 px-4 bg-card card-shadow"
          >
            <RefreshCw className={cn("h-4 w-4", isRefreshing && "animate-spin")} />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
        </section>

        {/* 4-Metric Bento Summary */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: "Hospitals", value: summary.hospitals, icon: Building2, color: "bg-sky-500/12 text-sky-600 dark:text-sky-400" },
            { label: "Total Units", value: summary.totalUnits, icon: Droplets, color: "bg-primary/12 text-primary" },
            { label: "Critical Alerts", value: summary.critical, icon: AlertTriangle, color: "bg-rose-500/12 text-rose-600 dark:text-rose-400" },
            { label: "Low Stock", value: summary.low, icon: CheckCircle2, color: "bg-amber-500/12 text-amber-600 dark:text-amber-400" },
          ].map((m) => (
            <div key={m.label} className="flutter-card p-4 flex items-center gap-3.5">
              <div className={cn("h-11 w-11 rounded-2xl flex items-center justify-center shrink-0", m.color)}>
                <m.icon className="h-5 w-5" />
              </div>
              <div>
                <p className="text-2xl font-display font-extrabold tabular-nums leading-none">{m.value}</p>
                <p className="text-xs font-semibold text-muted-foreground mt-1">{m.label}</p>
              </div>
            </div>
          ))}
        </section>

        {/* Filters: Blood Group Pills + Atoll Pills */}
        <section className="space-y-2.5">
          <BloodGroupFilter selectedGroup={selectedBloodGroup} onSelectGroup={setSelectedBloodGroup} />
          {activeAtolls.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
              <button
                onClick={() => setSelectedAtoll("all")}
                className={cn(
                  "shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow]",
                  selectedAtoll === "all"
                    ? "bg-foreground text-background"
                    : "bg-card text-muted-foreground border border-border/60 hover:text-foreground"
                )}
              >
                All Atolls
              </button>
              {activeAtolls.map((a) => (
                <button
                  key={a.id}
                  onClick={() => setSelectedAtoll(a.name)}
                  className={cn(
                    "shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow]",
                    selectedAtoll === a.name
                      ? "bg-foreground text-background"
                      : "bg-card text-muted-foreground border border-border/60 hover:text-foreground"
                  )}
                >
                  {a.name}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Hospital Visual Liquid-Gauge Cards */}
        {isLoading ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flutter-card p-5 space-y-4">
                <Skeleton className="h-6 w-48 rounded-lg" />
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                  {Array.from({ length: 8 }).map((_, j) => (
                    <Skeleton key={j} className="h-28 rounded-2xl" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : filteredHospitals.length === 0 ? (
          <div className="flutter-card p-10 text-center">
            <Droplets className="h-10 w-10 text-muted-foreground/40 mx-auto mb-3" />
            <h3 className="font-display font-bold text-base">No matching hospital blood stock</h3>
            <p className="text-sm text-muted-foreground mt-1">Try selecting "All" blood types or another atoll.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredHospitals.map((hospital) => {
              const stockMap = new Map(hospital.stock.map((s) => [s.blood_group, s]));
              return (
                <div key={hospital.id} className="flutter-card p-5 space-y-4">
                  {/* Hospital Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display font-extrabold text-base sm:text-lg text-foreground truncate">
                        {hospital.name}
                      </h2>
                      <div className="flex items-center gap-2.5 text-xs text-muted-foreground mt-1 flex-wrap">
                        {(hospital.island || hospital.atoll) && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {[hospital.island, hospital.atoll].filter(Boolean).join(", ")}
                          </span>
                        )}
                        {hospital.lastUpdated && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {formatDistanceToNow(hospital.lastUpdated, { addSuffix: true })}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-extrabold tabular-nums">
                      {hospital.totalUnits} units
                    </span>
                  </div>

                  {/* 8 Visual Liquid-Fill Vertical Gauges */}
                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                    {BLOOD_GROUPS.map((bg) => {
                      const entry = stockMap.get(bg);
                      const units = entry?.units_available ?? 0;
                      const meta = getGaugeMeta(units, entry?.status);
                      const highlighted = selectedBloodGroup === bg;

                      return (
                        <div
                          key={bg}
                          className={cn(
                            "rounded-2xl p-2 flex flex-col items-center gap-1.5 border transition-[color,background-color,border-color,opacity,transform,box-shadow]",
                            highlighted
                              ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                              : "border-border/50 bg-muted/30"
                          )}
                        >
                          <span className="text-xs font-extrabold tabular-nums text-foreground">{bg}</span>
                          {/* Vertical Liquid Tank */}
                          <div className="relative w-7 h-16 rounded-xl bg-muted/80 overflow-hidden flex items-end p-0.5">
                            <div
                              className={cn("w-full rounded-[8px] transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-500", meta.bar)}
                              style={{ height: `${meta.pct}%` }}
                            />
                          </div>
                          <span className={cn("text-xs font-extrabold tabular-nums leading-none", meta.text)}>
                            {units}
                          </span>
                          <span className="text-[9px] font-bold uppercase tracking-tight text-muted-foreground leading-none">
                            {meta.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <BottomNav />
    </div>
  );
};

export default BloodStock;
