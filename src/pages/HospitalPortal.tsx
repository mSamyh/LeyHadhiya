import { useState, useEffect, useMemo } from "react";
import {
  Building2,
  LogOut,
  ArrowLeft,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Droplets,
  Package,
  AlertTriangle,
  Clock,
  Search,
  Bookmark,
  HeartPulse,
  Trash2,
  Pencil,
  RotateCcw,
  MoreVertical,
  ClipboardList,
  Minus,
  Plus,
  MapPin,
  ShieldCheck,
  Loader2,
  User,
  Calendar,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { toast as sonnerToast } from "sonner";
import { differenceInDays, parseISO, format, formatDistanceToNow } from "date-fns";
import AddBloodUnitSheet from "@/components/hospital/AddBloodUnitSheet";
import type { BloodUnit } from "@/components/hospital/BloodUnitCard";
import { ListPagination, usePagedItems } from "@/components/ListPagination";
import { cn } from "@/lib/utils";

interface Hospital {
  id: string;
  name: string;
  address: string | null;
  atoll: string | null;
  island: string | null;
  phone: string | null;
  email: string | null;
  logo_url: string | null;
}

interface StockRow {
  id: string;
  blood_group: string;
  units_available: number;
  units_reserved: number;
  status: string;
  last_updated: string;
}

interface RequestRow {
  id: string;
  blood_group: string;
  patient_name: string;
  units_needed: number;
  urgency: string;
  status: string | null;
  created_at: string | null;
  hospital_name: string;
}

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
const PAGE_SIZE = 10;

type TabKey = "stock" | "units" | "requests";
type UnitTab = "available" | "reserved" | "used";

const stockLevel = (units: number, bloodGroup: string, status?: string) => {
  const rare = ["AB-", "B-", "O-", "A-"].includes(bloodGroup);
  const criticalMax = rare ? 2 : 5;
  const lowMax = rare ? 5 : 15;
  const s = (status || "").toLowerCase();
  if (units <= 0 || s === "out_of_stock") return { key: "critical", label: "Critical" };
  if (s === "critical" || units <= criticalMax) return { key: "critical", label: "Critical" };
  if (s === "low" || units <= lowMax) return { key: "low", label: "Low" };
  if (units <= lowMax * 2) return { key: "adequate", label: "Adequate" };
  return { key: "high", label: "High" };
};

const levelStyles: Record<string, { pill: string; dot: string; bar: string }> = {
  critical: {
    pill: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
    dot: "bg-rose-500",
    bar: "bg-rose-500",
  },
  low: {
    pill: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    dot: "bg-amber-500",
    bar: "bg-amber-500",
  },
  adequate: {
    pill: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    dot: "bg-emerald-500",
    bar: "bg-emerald-500",
  },
  high: {
    pill: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
    dot: "bg-sky-500",
    bar: "bg-sky-500",
  },
};

const unitStatusStyles: Record<string, string> = {
  available: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  reserved: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  transfused: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  expired: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  discarded: "bg-muted text-muted-foreground",
};

const componentLabel = (type: string) => {
  const labels: Record<string, string> = {
    whole_blood: "Whole Blood",
    packed_rbc: "Packed RBC",
    plasma: "FFP",
    platelets: "Platelets",
    cryoprecipitate: "Cryo",
  };
  return labels[type] || type;
};

const urgencyStyle = (urgency: string) => {
  const u = (urgency || "").toLowerCase();
  if (u.includes("critical") || u.includes("emergency")) return "bg-rose-500/10 text-rose-600 dark:text-rose-400";
  if (u.includes("urgent") || u.includes("high")) return "bg-amber-500/10 text-amber-600 dark:text-amber-400";
  return "bg-muted text-muted-foreground";
};

const HospitalPortal = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [hospital, setHospital] = useState<Hospital | null>(null);

  // Dashboard data
  const [units, setUnits] = useState<BloodUnit[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [unitsLoading, setUnitsLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>("stock");
  const [unitTab, setUnitTab] = useState<UnitTab>("available");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterBloodGroup, setFilterBloodGroup] = useState<string>("all");
  const [editingUnit, setEditingUnit] = useState<BloodUnit | null>(null);
  const [adjusting, setAdjusting] = useState<string | null>(null);
  const [actionDialog, setActionDialog] = useState<{
    open: boolean;
    type: "reserve" | "transfuse" | "discard" | "unreserve" | null;
    unit: BloodUnit | null;
    patientName: string;
  }>({ open: false, type: null, unit: null, patientName: "" });

  useEffect(() => {
    checkExistingSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setHospital(null);
      } else if (event === 'SIGNED_IN' && session?.user?.user_metadata?.hospital_id) {
        fetchHospitalData(session.user.user_metadata.hospital_id);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const checkExistingSession = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();

      if (session?.user?.user_metadata?.hospital_id) {
        await fetchHospitalData(session.user.user_metadata.hospital_id);
      }
    } catch (error) {
      console.error("Error checking session:", error);
    } finally {
      setIsCheckingSession(false);
    }
  };

  const fetchHospitalData = async (hospitalId: string) => {
    try {
      const { data, error } = await supabase
        .from("hospitals")
        .select("*")
        .eq("id", hospitalId)
        .single();

      if (error) throw error;

      if (data) {
        setHospital(data);
      }
    } catch (error: any) {
      console.error("Error fetching hospital:", error);
      toast({ variant: "destructive", title: "Error", description: "Failed to load hospital data" });
    }
  };

  const handleLogin = async () => {
    if (!email || !password) {
      toast({ variant: "destructive", title: "Missing credentials", description: "Please enter email and password" });
      return;
    }

    setIsLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) throw error;

      // Verify this is a hospital account
      if (!data.user?.user_metadata?.hospital_id) {
        await supabase.auth.signOut();
        toast({ variant: "destructive", title: "Access denied", description: "This account is not authorized for hospital portal" });
        return;
      }

      await fetchHospitalData(data.user.user_metadata.hospital_id);
      toast({ title: "Welcome!" });
    } catch (error: any) {
      console.error("Login error:", error);
      toast({ variant: "destructive", title: "Login failed", description: error.message || "Login failed" });
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setHospital(null);
    setEmail("");
    setPassword("");
    toast({ title: "Logged out successfully" });
  };

  // ---- Dashboard data loading (same queries as the blood unit manager) ----
  const hospitalId = hospital?.id ?? null;
  const hospitalName = hospital?.name ?? null;

  const fetchUnits = async () => {
    if (!hospitalId) return;
    setUnitsLoading(true);
    const { data, error } = await supabase
      .from("blood_units")
      .select("*")
      .eq("hospital_id", hospitalId)
      .order("created_at", { ascending: false });

    if (error) {
      sonnerToast.error("Failed to load blood units");
      console.error(error);
    } else {
      setUnits((data || []) as BloodUnit[]);
    }
    setUnitsLoading(false);
  };

  const fetchStock = async () => {
    if (!hospitalId) return;
    const { data, error } = await supabase
      .from("blood_stock")
      .select("id, blood_group, units_available, units_reserved, status, last_updated")
      .eq("hospital_id", hospitalId);
    if (error) {
      console.error("Error loading blood stock:", error);
      return;
    }
    setStock((data || []) as StockRow[]);
  };

  const fetchRequests = async () => {
    if (!hospitalName) return;
    const { data, error } = await supabase
      .from("blood_requests")
      .select("id, blood_group, patient_name, units_needed, urgency, status, created_at, hospital_name")
      .eq("hospital_name", hospitalName)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) {
      console.error("Error loading hospital requests:", error);
      return;
    }
    setRequests((data || []) as RequestRow[]);
  };

  const refreshAll = () => {
    fetchUnits();
    fetchStock();
    fetchRequests();
  };

  useEffect(() => {
    if (!hospitalId) return;
    refreshAll();

    const channel = supabase
      .channel(`blood-units-${hospitalId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "blood_units", filter: `hospital_id=eq.${hospitalId}` },
        () => {
          fetchUnits();
          fetchStock();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hospitalId, hospitalName]);

  const stats = useMemo(() => {
    const available = units.filter((u) => u.status === "available");
    const reserved = units.filter((u) => u.status === "reserved");
    const expiringSoon = available.filter((u) => {
      const days = differenceInDays(parseISO(u.expiry_date), new Date());
      return days >= 0 && days <= 7;
    });
    const stockTotal = stock.reduce((sum, s) => sum + (s.units_available || 0), 0);
    const activeRequests = requests.filter((r) => (r.status || "active") === "active").length;
    return {
      totalAvailable: available.length,
      reserved: reserved.length,
      expiringSoon: expiringSoon.length,
      stockTotal: stock.length > 0 ? stockTotal : available.length,
      activeRequests,
      byBloodGroup: BLOOD_GROUPS.map((bg) => {
        const row = stock.find((s) => s.blood_group === bg);
        const unitCount = available.filter((u) => u.blood_group === bg).length;
        const count = row ? row.units_available : unitCount;
        return {
          bloodGroup: bg,
          count,
          reserved: row ? row.units_reserved : reserved.filter((u) => u.blood_group === bg).length,
          status: row?.status,
          level: stockLevel(count, bg, row?.status),
        };
      }),
    };
  }, [units, stock, requests]);

  const filteredUnits = useMemo(() => {
    return units.filter((u) => {
      if (filterBloodGroup !== "all" && u.blood_group !== filterBloodGroup) return false;
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        return (
          u.bag_number?.toLowerCase().includes(query) ||
          u.donor_name?.toLowerCase().includes(query) ||
          u.donor_id?.toLowerCase().includes(query) ||
          u.blood_group.toLowerCase().includes(query)
        );
      }
      return true;
    });
  }, [units, filterBloodGroup, searchQuery]);

  const availableUnits = filteredUnits.filter((u) => u.status === "available");
  const reservedUnits = filteredUnits.filter((u) => u.status === "reserved");
  const usedUnits = filteredUnits.filter((u) => ["transfused", "discarded", "expired"].includes(u.status));
  const visibleUnits = unitTab === "available" ? availableUnits : unitTab === "reserved" ? reservedUnits : usedUnits;

  const pagedUnits = usePagedItems(visibleUnits, PAGE_SIZE, `${unitTab}|${filterBloodGroup}|${searchQuery}`);
  const pagedRequests = usePagedItems(requests, PAGE_SIZE);

  const handleAction = async () => {
    const { type, unit, patientName } = actionDialog;
    if (!type || !unit || !hospitalId) return;

    try {
      const { error } = await supabase.functions.invoke("manage-blood-unit", {
        body: {
          action: type,
          hospital_id: hospitalId,
          unit_id: unit.id,
          patient_name: patientName || undefined,
        },
      });

      if (error) throw error;

      sonnerToast.success(
        type === "reserve"
          ? "Unit reserved"
          : type === "transfuse"
          ? "Unit marked as used"
          : type === "unreserve"
          ? "Reservation cancelled"
          : "Unit discarded"
      );
      fetchUnits();
      fetchStock();
    } catch (error: any) {
      sonnerToast.error(error.message || "Action failed");
    } finally {
      setActionDialog({ open: false, type: null, unit: null, patientName: "" });
    }
  };

  const openActionDialog = (type: "reserve" | "transfuse" | "discard" | "unreserve", unit: BloodUnit) => {
    setActionDialog({ open: true, type, unit, patientName: unit.reserved_for || "" });
  };

  // Quick adjust: + adds a new available unit of that group, − marks the earliest-expiring available unit as used.
  const quickAdjust = async (bloodGroup: string, direction: "add" | "remove") => {
    if (!hospitalId || adjusting) return;
    setAdjusting(`${bloodGroup}:${direction}`);
    try {
      if (direction === "add") {
        const today = new Date();
        const expiry = new Date(today);
        expiry.setDate(expiry.getDate() + 35);
        const { data, error } = await supabase.functions.invoke("manage-blood-unit", {
          body: {
            action: "add",
            hospital_id: hospitalId,
            blood_group: bloodGroup,
            collection_date: format(today, "yyyy-MM-dd"),
            expiry_date: format(expiry, "yyyy-MM-dd"),
            volume_ml: 450,
            component_type: "whole_blood",
            remarks: "Quick adjust (+1)",
          },
        });
        if (error) throw error;
        if (data?.error) throw new Error(data.error);
        sonnerToast.success(`${bloodGroup} stock increased by 1`);
      } else {
        const candidate = units
          .filter((u) => u.blood_group === bloodGroup && u.status === "available")
          .sort((a, b) => new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime())[0];
        if (!candidate) {
          sonnerToast.error(`No available ${bloodGroup} unit to remove`);
          return;
        }
        const { data, error } = await supabase.functions.invoke("manage-blood-unit", {
          body: { action: "transfuse", hospital_id: hospitalId, unit_id: candidate.id },
        });
        if (error) throw error;
        if (data?.error) throw new Error(data.error);
        sonnerToast.success(`${bloodGroup} stock decreased by 1`);
      }
      fetchUnits();
      fetchStock();
    } catch (error: any) {
      sonnerToast.error(error.message || "Adjustment failed");
    } finally {
      setAdjusting(null);
    }
  };

  // Loading state
  if (isCheckingSession) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <div className="mx-auto h-14 w-14 rounded-2xl bg-primary/10 flex items-center justify-center">
            <Building2 className="h-7 w-7 text-primary animate-pulse" />
          </div>
          <p className="mt-4 text-sm text-muted-foreground">Loading hospital portal...</p>
        </div>
      </div>
    );
  }

  // Login Screen
  if (!hospital) {
    return (
      <div className="min-h-screen bg-background flex flex-col overflow-x-hidden">
        <header className="sticky top-0 z-40 bg-background/90 backdrop-blur-md border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="mx-auto max-w-md flex items-center justify-between px-4 py-3">
            <button
              type="button"
              aria-label="Go back"
              onClick={() => navigate(-1)}
              className="flutter-icon-btn"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <h1 className="font-display text-base font-bold">Hospital Portal</h1>
            <div className="w-10" />
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-8">
          <div className="w-full max-w-md flutter-card rounded-[28px] overflow-hidden">
            <div className="bg-primary text-white px-6 pt-7 pb-6 rounded-b-[28px] text-center">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 mb-3">
                <Building2 className="h-6 w-6 text-white" />
              </div>
              <h2 className="font-display text-2xl font-extrabold tracking-tight">Hospital Portal</h2>
              <p className="text-xs text-white/85 mt-1 leading-relaxed max-w-xs mx-auto">
                Sign in with your hospital credentials to manage blood stock and units.
              </p>
            </div>
            <div className="p-6 space-y-5">
              <div className="space-y-1.5">
                <Label htmlFor="hospital-email" className="text-xs font-semibold">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="hospital-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="hospital@example.com"
                    className="flutter-input pl-10"
                    disabled={isLoading}
                    autoComplete="email"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="hospital-password" className="text-xs font-semibold">Password</Label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="hospital-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="flutter-input pl-10 pr-12"
                    disabled={isLoading}
                    autoComplete="current-password"
                    onKeyDown={(e) => e.key === "Enter" && handleLogin()}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground"
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <Button
                onClick={handleLogin}
                disabled={!email || !password || isLoading}
                className="w-full h-12 rounded-full font-display font-bold"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  "Sign in to Portal"
                )}
              </Button>

              <div className="flex items-center justify-center gap-2 text-[11px] font-medium text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>Authorized hospital accounts only · Contact admin for access</span>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const locationLabel = [hospital.island, hospital.atoll].filter(Boolean).join(", ");
  const tabs: { key: TabKey; label: string; count: number }[] = [
    { key: "stock", label: "Stock", count: BLOOD_GROUPS.length },
    { key: "units", label: "Units", count: units.length },
    { key: "requests", label: "Requests", count: stats.activeRequests },
  ];

  // Hospital Dashboard
  return (
    <div className="hospital-portal-shell min-h-screen bg-background overflow-x-hidden">
      {/* Keep the existing Add Unit button from covering inventory cards on phones */}
      <style>{`.hospital-portal-shell button.fixed.bottom-24.right-4{bottom:auto;top:calc(0.7rem + env(safe-area-inset-top, 0px));right:3.6rem;height:2.5rem;width:2.5rem;padding:0;font-size:0;gap:0;z-index:45;border-radius:9999px}.hospital-portal-shell button.fixed.bottom-24.right-4 svg{margin:0}`}</style>
      {/* Top bar */}
      <header className="sticky top-0 z-40 bg-background/90 backdrop-blur-md border-b border-black/[0.06] dark:border-white/[0.08]">
        <div className="mx-auto max-w-2xl flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button type="button" aria-label="Go back" onClick={() => navigate("/")} className="flutter-icon-btn shrink-0">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base font-bold truncate">Hospital Portal</h1>
              <p className="text-[11px] text-muted-foreground truncate">{hospital.name}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Sign out"
            onClick={handleLogout}
            className="flutter-icon-btn shrink-0 text-rose-600 dark:text-rose-400"
          >
            <LogOut className="h-[18px] w-[18px]" />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pt-4 pb-32 space-y-4">
        {/* Hero card */}
        <section className="flutter-card p-5">
          <div className="flex items-start gap-3.5">
            <div className="relative shrink-0">
              <div className="h-14 w-14 rounded-full bg-primary/10 ring-4 ring-primary/15 flex items-center justify-center overflow-hidden">
                {hospital.logo_url ? (
                  <img src={hospital.logo_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Building2 className="h-6 w-6 text-primary" />
                )}
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-emerald-500 ring-2 ring-card flex items-center justify-center">
                <ShieldCheck className="h-3 w-3 text-white" />
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2.5 py-0.5 text-[10px] font-display font-bold uppercase tracking-wide">
                <Building2 className="h-3 w-3" />
                Hospital
              </span>
              <h2 className="mt-1.5 font-display text-lg font-extrabold tracking-tight leading-tight break-words">
                {hospital.name}
              </h2>
              {locationLabel && (
                <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPin className="h-3 w-3 shrink-0" />
                  <span className="truncate">{locationLabel}</span>
                </p>
              )}
            </div>
          </div>

          {/* Quick stats strip */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              { label: "Blood Stock", value: stats.stockTotal, icon: Droplets, tone: "text-primary bg-primary/10" },
              { label: "Requests", value: stats.activeRequests, icon: ClipboardList, tone: "text-amber-600 dark:text-amber-400 bg-amber-500/10" },
              { label: "Units", value: units.length, icon: Package, tone: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10" },
            ].map(({ label, value, icon: Icon, tone }) => (
              <div key={label} className="rounded-2xl bg-[hsl(var(--surface-2))] px-2 py-3 text-center min-w-0">
                <div className={cn("mx-auto mb-1.5 h-7 w-7 rounded-full flex items-center justify-center", tone)}>
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <p className="font-display text-xl font-extrabold tabular-nums leading-none">{value}</p>
                <p className="mt-1 text-[10px] font-semibold text-muted-foreground truncate">{label}</p>
              </div>
            ))}
          </div>

          {(stats.expiringSoon > 0 || stats.reserved > 0) && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {stats.reserved > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 px-2.5 py-1 text-[11px] font-semibold">
                  <Clock className="h-3 w-3" /> {stats.reserved} reserved
                </span>
              )}
              {stats.expiringSoon > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 px-2.5 py-1 text-[11px] font-semibold">
                  <AlertTriangle className="h-3 w-3" /> {stats.expiringSoon} expiring in 7 days
                </span>
              )}
            </div>
          )}
        </section>

        {/* Segmented tabs */}
        <div role="tablist" aria-label="Hospital portal sections" className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[hsl(var(--surface-2))] border border-black/[0.05] dark:border-white/[0.07]">
          {tabs.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setTab(t.key)}
                className={cn(
                  "min-w-0 h-10 rounded-full px-2 text-xs font-display font-bold flex items-center justify-center gap-1.5 transition-colors",
                  active ? "bg-card text-foreground border border-black/[0.06] dark:border-white/[0.08]" : "text-muted-foreground"
                )}
              >
                <span className="truncate">{t.label}</span>
                <span
                  className={cn(
                    "shrink-0 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] leading-[18px] tabular-nums",
                    active ? "bg-primary text-white" : "bg-black/[0.06] dark:bg-white/[0.08] text-muted-foreground"
                  )}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* STOCK TAB */}
        {tab === "stock" && (
          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="font-display text-sm font-bold">Inventory by blood group</h3>
              <span className="text-[11px] text-muted-foreground">− / + quick adjust</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {stats.byBloodGroup.map(({ bloodGroup, count, reserved, level }) => {
                const style = levelStyles[level.key];
                const busy = adjusting?.startsWith(`${bloodGroup}:`);
                const pct = Math.min(100, Math.round((count / 30) * 100));
                return (
                  <div key={bloodGroup} className="flutter-card rounded-[20px] p-3.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="h-11 w-11 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center font-display font-extrabold text-sm">
                        {bloodGroup}
                      </div>
                      <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-display font-bold", style.pill)}>
                        <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} />
                        {level.label}
                      </span>
                    </div>
                    <div className="mt-3 flex items-baseline gap-1">
                      <span className="font-display text-2xl font-extrabold tabular-nums leading-none">{count}</span>
                      <span className="text-[11px] text-muted-foreground">units</span>
                      {reserved > 0 && (
                        <span className="ml-auto text-[10px] font-semibold text-amber-600 dark:text-amber-400">{reserved} rsv</span>
                      )}
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-[hsl(var(--surface-2))] overflow-hidden">
                      <div className={cn("h-full rounded-full", style.bar)} style={{ width: `${Math.max(pct, count > 0 ? 8 : 0)}%` }} />
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        aria-label={`Decrease ${bloodGroup} stock`}
                        disabled={!!adjusting || count <= 0}
                        onClick={() => quickAdjust(bloodGroup, "remove")}
                        className="h-9 w-9 rounded-full border border-black/[0.06] dark:border-white/[0.08] bg-card flex items-center justify-center text-foreground active:scale-95 disabled:opacity-40"
                      >
                        {busy && adjusting === `${bloodGroup}:remove` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Minus className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFilterBloodGroup(bloodGroup);
                          setTab("units");
                        }}
                        className="flex-1 h-9 rounded-full text-[11px] font-display font-bold text-muted-foreground hover:text-foreground"
                      >
                        Units
                      </button>
                      <button
                        type="button"
                        aria-label={`Increase ${bloodGroup} stock`}
                        disabled={!!adjusting}
                        onClick={() => quickAdjust(bloodGroup, "add")}
                        className="h-9 w-9 rounded-full bg-primary text-white flex items-center justify-center active:scale-95 disabled:opacity-50"
                      >
                        {busy && adjusting === `${bloodGroup}:add` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* UNITS TAB */}
        {tab === "units" && (
          <section className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search bag, donor..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="flutter-input pl-10"
                />
              </div>
              {filterBloodGroup !== "all" && (
                <button
                  type="button"
                  onClick={() => setFilterBloodGroup("all")}
                  className="shrink-0 h-12 px-3.5 rounded-2xl bg-primary/10 text-primary text-xs font-display font-bold"
                >
                  {filterBloodGroup} ✕
                </button>
              )}
            </div>

            <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1 py-0.5">
              {["all", ...BLOOD_GROUPS].map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => setFilterBloodGroup(bg)}
                  className={cn(
                    "shrink-0 h-8 px-3 rounded-full text-[11px] font-display font-bold border transition-colors",
                    filterBloodGroup === bg
                      ? "bg-primary text-white border-primary"
                      : "bg-card text-muted-foreground border-black/[0.06] dark:border-white/[0.08]"
                  )}
                >
                  {bg === "all" ? "All" : bg}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[hsl(var(--surface-2))] border border-black/[0.05] dark:border-white/[0.07]">
              {([
                { key: "available", label: "Available", count: availableUnits.length },
                { key: "reserved", label: "Reserved", count: reservedUnits.length },
                { key: "used", label: "Used", count: usedUnits.length },
              ] as { key: UnitTab; label: string; count: number }[]).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setUnitTab(t.key)}
                  className={cn(
                    "min-w-0 h-9 rounded-full px-1.5 text-[11px] font-display font-bold truncate transition-colors",
                    unitTab === t.key ? "bg-card text-foreground border border-black/[0.06] dark:border-white/[0.08]" : "text-muted-foreground"
                  )}
                >
                  {t.label} ({t.count})
                </button>
              ))}
            </div>

            {unitsLoading ? (
              <div className="flutter-card p-8 text-center text-sm text-muted-foreground">Loading units...</div>
            ) : visibleUnits.length === 0 ? (
              <div className="flutter-card p-8 text-center">
                <div className="mx-auto h-12 w-12 rounded-full bg-[hsl(var(--surface-2))] flex items-center justify-center mb-3">
                  <Package className="h-6 w-6 text-muted-foreground" />
                </div>
                <p className="font-display text-sm font-bold">No {unitTab} units</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {filterBloodGroup !== "all" ? `Nothing for ${filterBloodGroup} right now.` : "Units you add will appear here."}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {pagedUnits.pageItems.map((unit) => {
                  const daysUntilExpiry = differenceInDays(parseISO(unit.expiry_date), new Date());
                  const isExpiringSoon = daysUntilExpiry >= 0 && daysUntilExpiry <= 7;
                  const isExpired = daysUntilExpiry < 0;
                  const actionable = unit.status === "available" || unit.status === "reserved";
                  return (
                    <article key={unit.id} className="flutter-card rounded-[20px] p-4">
                      <div className="flex items-start gap-3">
                        <div className="h-11 w-11 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center font-display font-extrabold text-sm">
                          {unit.blood_group}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-display text-sm font-bold truncate">{unit.bag_number || "No Bag #"}</p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {componentLabel(unit.component_type)} · {unit.volume_ml}ml
                          </p>
                        </div>
                        <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-display font-bold capitalize", unitStatusStyles[unit.status] || "bg-muted text-muted-foreground")}>
                          {unit.status}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-xl bg-[hsl(var(--surface-2))] px-3 py-2 min-w-0">
                          <p className="text-[10px] text-muted-foreground flex items-center gap-1"><Calendar className="h-3 w-3" />Collected</p>
                          <p className="font-semibold truncate">{format(parseISO(unit.collection_date), "MMM d, yyyy")}</p>
                        </div>
                        <div className="rounded-xl bg-[hsl(var(--surface-2))] px-3 py-2 min-w-0">
                          <p className="text-[10px] text-muted-foreground flex items-center gap-1"><Clock className="h-3 w-3" />Expires</p>
                          <p className={cn("font-semibold truncate", isExpired && "text-rose-600", isExpiringSoon && !isExpired && "text-amber-600")}>
                            {format(parseISO(unit.expiry_date), "MMM d, yyyy")}
                            {isExpiringSoon && !isExpired && <span className="ml-1">({daysUntilExpiry}d)</span>}
                          </p>
                        </div>
                        {unit.donor_name && (
                          <div className="col-span-2 flex items-center gap-2 px-1 text-muted-foreground min-w-0">
                            <User className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate text-foreground">{unit.donor_name}</span>
                            {unit.donor_id && <span className="truncate">({unit.donor_id})</span>}
                          </div>
                        )}
                        {unit.reserved_for && unit.status === "reserved" && (
                          <div className="col-span-2 flex items-center gap-2 px-1 text-amber-600 dark:text-amber-400 min-w-0">
                            <Bookmark className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">Reserved for {unit.reserved_for}</span>
                          </div>
                        )}
                      </div>

                      {unit.remarks && (
                        <p className="mt-2 text-[11px] text-muted-foreground bg-[hsl(var(--surface-2))] px-3 py-2 rounded-xl break-words">{unit.remarks}</p>
                      )}

                      {actionable && (
                        <div className="mt-3 flex gap-2 pt-3 border-t border-black/[0.06] dark:border-white/[0.08]">
                          {unit.status === "available" ? (
                            <Button size="sm" variant="outline" className="flex-1 h-10 rounded-full font-display font-bold" onClick={() => openActionDialog("reserve", unit)}>
                              <Bookmark className="h-4 w-4" /> Reserve
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" className="flex-1 h-10 rounded-full font-display font-bold" onClick={() => openActionDialog("unreserve", unit)}>
                              <RotateCcw className="h-4 w-4" /> Unreserve
                            </Button>
                          )}
                          <Button size="sm" className="flex-1 h-10 rounded-full font-display font-bold" onClick={() => openActionDialog("transfuse", unit)}>
                            <HeartPulse className="h-4 w-4" /> Use
                          </Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button size="sm" variant="ghost" aria-label="More actions" className="h-10 w-10 p-0 rounded-full border border-black/[0.06] dark:border-white/[0.08]">
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="rounded-2xl">
                              <DropdownMenuItem onClick={() => setEditingUnit(unit)}>
                                <Pencil className="h-4 w-4 mr-2" /> Edit
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => openActionDialog("discard", unit)} className="text-destructive focus:text-destructive">
                                <Trash2 className="h-4 w-4 mr-2" /> Discard
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      )}
                    </article>
                  );
                })}
                <ListPagination
                  page={pagedUnits.page}
                  pageSize={PAGE_SIZE}
                  totalItems={pagedUnits.totalItems}
                  onPageChange={pagedUnits.setPage}
                />
              </div>
            )}
          </section>
        )}

        {/* REQUESTS TAB */}
        {tab === "requests" && (
          <section className="space-y-2.5">
            {requests.length === 0 ? (
              <div className="flutter-card p-8 text-center">
                <div className="mx-auto h-12 w-12 rounded-full bg-[hsl(var(--surface-2))] flex items-center justify-center mb-3">
                  <ClipboardList className="h-6 w-6 text-muted-foreground" />
                </div>
                <p className="font-display text-sm font-bold">No blood requests</p>
                <p className="mt-1 text-xs text-muted-foreground">Requests naming {hospital.name} will show up here.</p>
              </div>
            ) : (
              <>
                {pagedRequests.pageItems.map((r) => (
                  <article key={r.id} className="flutter-card rounded-[20px] p-4 flex items-center gap-3">
                    <div className="h-11 w-11 shrink-0 rounded-2xl bg-primary/10 text-primary flex items-center justify-center font-display font-extrabold text-sm">
                      {r.blood_group}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-sm font-bold truncate">{r.patient_name || "Patient"}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {r.units_needed} unit{r.units_needed === 1 ? "" : "s"}
                        {r.created_at ? ` · ${formatDistanceToNow(new Date(r.created_at), { addSuffix: true })}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0 flex flex-col items-end gap-1">
                      <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-display font-bold capitalize", urgencyStyle(r.urgency))}>
                        {r.urgency}
                      </span>
                      <span className="text-[10px] font-semibold text-muted-foreground capitalize">{r.status || "active"}</span>
                    </div>
                  </article>
                ))}
                <ListPagination
                  page={pagedRequests.page}
                  pageSize={PAGE_SIZE}
                  totalItems={pagedRequests.totalItems}
                  onPageChange={pagedRequests.setPage}
                />
              </>
            )}
          </section>
        )}
      </main>

      {/* Add Unit Sheet (existing component, unchanged) */}
      <AddBloodUnitSheet
        hospitalId={hospital.id}
        onAdd={refreshAll}
        editingUnit={editingUnit}
        onEditComplete={() => setEditingUnit(null)}
      />

      {/* Action Dialog */}
      <AlertDialog
        open={actionDialog.open}
        onOpenChange={(open) => !open && setActionDialog({ open: false, type: null, unit: null, patientName: "" })}
      >
        <AlertDialogContent className="rounded-3xl max-w-[calc(100vw-2rem)] sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {actionDialog.type === "reserve" && "Reserve Blood Unit"}
              {actionDialog.type === "transfuse" && "Mark as Transfused"}
              {actionDialog.type === "unreserve" && "Cancel Reservation"}
              {actionDialog.type === "discard" && "Discard Blood Unit"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {actionDialog.type === "reserve" && "Enter patient name to reserve this unit."}
              {actionDialog.type === "transfuse" && "This will mark the blood unit as used/transfused."}
              {actionDialog.type === "unreserve" && "This will make the unit available again."}
              {actionDialog.type === "discard" && "This will mark the unit as discarded. This action cannot be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {(actionDialog.type === "reserve" || actionDialog.type === "transfuse") && (
            <div className="py-4">
              <Input
                placeholder="Patient name"
                value={actionDialog.patientName}
                onChange={(e) => setActionDialog({ ...actionDialog, patientName: e.target.value })}
                className="flutter-input"
              />
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleAction}
              className={cn("rounded-full", actionDialog.type === "discard" && "bg-destructive hover:bg-destructive/90")}
            >
              {actionDialog.type === "reserve" && "Reserve"}
              {actionDialog.type === "transfuse" && "Confirm"}
              {actionDialog.type === "unreserve" && "Unreserve"}
              {actionDialog.type === "discard" && "Discard"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default HospitalPortal;
