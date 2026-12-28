import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  Store,
  QrCode,
  CheckCircle,
  XCircle,
  Percent,
  User,
  Phone,
  AlertTriangle,
  Loader2,
  KeyRound,
  History,
  LogOut,
  ArrowLeft,
  ShieldCheck,
  Ticket,
  Clock,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { formatDistanceToNow } from "date-fns";
import { ListPagination, usePagedItems } from "@/components/ListPagination";
import { cn } from "@/lib/utils";

interface VerificationResult {
  success: boolean;
  error?: string;
  warning?: string;
  redemption?: any;
  profiles?: any;
  tier?: {
    name: string;
    discount: number;
    current_points: number;
  };
  reward_program_active?: boolean;
}

interface RedemptionRecord {
  id: string;
  voucher_code: string;
  verified_at: string;
  points_spent: number;
  profiles: { full_name: string };
  reward_catalog: { title: string };
}

interface DashboardStats {
  todayCount: number;
  weekCount: number;
  totalPoints: number;
  verifiedCount: number;
}

type MerchantTab = "verify" | "history";
const PAGE_SIZE = 10;

export default function MerchantPortal() {
  const [merchantPin, setMerchantPin] = useState("");
  const [merchantId, setMerchantId] = useState<string | null>(null);
  const [voucherCode, setVoucherCode] = useState("");
  const [isVerified, setIsVerified] = useState(false);
  const [merchantName, setMerchantName] = useState("");
  const [loading, setLoading] = useState(false);
  const [verifyingVoucher, setVerifyingVoucher] = useState(false);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [recentRedemptions, setRecentRedemptions] = useState<RedemptionRecord[]>([]);
  const [dashboardStats, setDashboardStats] = useState<DashboardStats>({ todayCount: 0, weekCount: 0, totalPoints: 0, verifiedCount: 0 });
  const [tab, setTab] = useState<MerchantTab>("verify");
  const { toast } = useToast();

  const pagedRedemptions = usePagedItems(recentRedemptions, PAGE_SIZE);

  // Fetch dashboard data when merchant is verified
  useEffect(() => {
    if (isVerified && merchantId) {
      fetchDashboardData();
    }
  }, [isVerified, merchantId]);

  const fetchDashboardData = async () => {
    if (!merchantId) return;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const weekAgo = new Date(today);
    weekAgo.setDate(weekAgo.getDate() - 7);

    // Fetch recent redemptions (full history so the list can paginate)
    const { data: redemptions } = await supabase
      .from("redemption_history")
      .select("id, voucher_code, verified_at, points_spent, profiles(full_name), reward_catalog(title)")
      .eq("verified_by_merchant_id", merchantId)
      .eq("status", "verified")
      .order("verified_at", { ascending: false })
      .limit(500);

    if (redemptions) {
      setRecentRedemptions(redemptions as unknown as RedemptionRecord[]);
    }

    // Calculate stats
    const { data: allRedemptions } = await supabase
      .from("redemption_history")
      .select("verified_at, points_spent")
      .eq("verified_by_merchant_id", merchantId)
      .eq("status", "verified");

    if (allRedemptions) {
      const todayCount = allRedemptions.filter(r => r.verified_at && new Date(r.verified_at) >= today).length;
      const weekCount = allRedemptions.filter(r => r.verified_at && new Date(r.verified_at) >= weekAgo).length;
      const totalPoints = allRedemptions.reduce((sum, r) => sum + (r.points_spent || 0), 0);
      setDashboardStats({ todayCount, weekCount, totalPoints, verifiedCount: allRedemptions.length });
    }
  };

  const verifyMerchantPin = async () => {
    if (merchantPin.length !== 6) {
      toast({ variant: "destructive", title: "Invalid PIN", description: "Please enter a 6-digit PIN" });
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("verify-merchant-pin", {
        body: { pin: merchantPin },
      });

      if (error) throw error;

      if (data.success) {
        setIsVerified(true);
        setMerchantName(data.merchant_name);
        setMerchantId(data.merchant_id);
        toast({ title: "Welcome!", description: `Logged in as ${data.merchant_name}` });
      } else {
        toast({ variant: "destructive", title: "Invalid PIN", description: data.error || "PIN not recognized" });
      }
    } catch (err: any) {
      toast({ variant: "destructive", title: "Error", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  const verifyVoucher = async () => {
    if (!voucherCode.trim()) {
      toast({ variant: "destructive", title: "Enter voucher code" });
      return;
    }

    setVerifyingVoucher(true);
    setResult(null);

    try {
      const { data, error } = await supabase.functions.invoke("verify-qr-code", {
        body: { voucher_code: voucherCode.trim(), merchant_id: merchantId },
      });

      if (error) throw error;

      setResult(data);

      if (data.success) {
        toast({ title: "Voucher Verified!", description: "Discount applied successfully" });
        setVoucherCode("");
        // Refresh dashboard data after successful verification
        fetchDashboardData();
      }
    } catch (err: any) {
      setResult({ success: false, error: err.message });
    } finally {
      setVerifyingVoucher(false);
    }
  };

  const tierPill = (tierName: string) => {
    switch (tierName) {
      case "Platinum": return "bg-violet-500/10 text-violet-700 dark:text-violet-300";
      case "Gold": return "bg-amber-500/10 text-amber-700 dark:text-amber-300";
      case "Silver": return "bg-slate-500/10 text-slate-600 dark:text-slate-300";
      default: return "bg-orange-500/10 text-orange-700 dark:text-orange-300";
    }
  };

  if (!isVerified) {
    return (
      <div className="min-h-screen bg-background overflow-x-hidden">
        <AppHeader />
        <main className="container mx-auto px-4 pt-6 pb-12 max-w-md">
          <div className="flutter-card rounded-[28px] overflow-hidden">
            <div className="bg-primary text-white px-6 pt-7 pb-6 rounded-b-[28px] text-center">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 mb-3">
                <Store className="h-6 w-6 text-white" />
              </div>
              <h1 className="font-display text-2xl font-extrabold tracking-tight">Merchant Portal</h1>
              <p className="text-xs text-white/85 mt-1 leading-relaxed max-w-xs mx-auto">
                Enter your 6-digit merchant PIN to verify and redeem donor vouchers.
              </p>
            </div>
            <div className="p-6 space-y-6">
              <div className="flex flex-col items-center gap-3">
                <Label className="text-xs font-semibold text-muted-foreground">Merchant PIN</Label>
                <InputOTP maxLength={6} value={merchantPin} onChange={setMerchantPin}>
                  <InputOTPGroup className="gap-1.5">
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <InputOTPSlot
                        key={i}
                        index={i}
                        className="h-12 w-10 sm:w-11 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[hsl(var(--surface-2))] text-base font-display font-bold first:rounded-xl last:rounded-xl"
                      />
                    ))}
                  </InputOTPGroup>
                </InputOTP>
              </div>

              <Button
                className="w-full rounded-full h-12 font-display font-bold btn-press"
                onClick={verifyMerchantPin}
                disabled={loading || merchantPin.length !== 6}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Verifying...
                  </>
                ) : (
                  <>
                    <KeyRound className="h-4 w-4" />
                    Verify PIN
                  </>
                )}
              </Button>

              <div className="flex items-center justify-center gap-2 text-[11px] font-medium text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>Authorized merchants only · Contact admin for a PIN</span>
              </div>

              <button
                type="button"
                onClick={() => window.history.back()}
                className="mx-auto flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary min-h-[40px]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Home
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const kpis = [
    { label: "Verified Vouchers", value: dashboardStats.verifiedCount, icon: CheckCircle, tone: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10" },
    { label: "Today", value: dashboardStats.todayCount, icon: Clock, tone: "text-amber-600 dark:text-amber-400 bg-amber-500/10" },
    { label: "Points Redeemed", value: dashboardStats.totalPoints, icon: Ticket, tone: "text-primary bg-primary/10" },
  ];

  return (
    <div className="min-h-screen bg-background overflow-x-hidden">
      <AppHeader />
      <main className="container mx-auto px-4 pt-4 pb-12 max-w-md space-y-4">
        {/* Merchant hero */}
        <section className="flutter-card p-5">
          <div className="flex items-center gap-3.5">
            <div className="relative shrink-0">
              <div className="h-14 w-14 rounded-full bg-primary/10 ring-4 ring-primary/15 flex items-center justify-center">
                <Store className="h-6 w-6 text-primary" />
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-emerald-500 ring-2 ring-card flex items-center justify-center">
                <ShieldCheck className="h-3 w-3 text-white" />
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2.5 py-0.5 text-[10px] font-display font-bold uppercase tracking-wide">
                Merchant
              </span>
              <h1 className="mt-1 font-display text-lg font-extrabold tracking-tight leading-tight truncate">{merchantName}</h1>
              <p className="text-[11px] text-muted-foreground">
                {dashboardStats.weekCount} redemption{dashboardStats.weekCount === 1 ? "" : "s"} in the last 7 days
              </p>
            </div>
            <button
              type="button"
              aria-label="Log out"
              onClick={() => {
                setIsVerified(false);
                setMerchantPin("");
                setMerchantId(null);
                setResult(null);
                setRecentRedemptions([]);
                setDashboardStats({ todayCount: 0, weekCount: 0, totalPoints: 0, verifiedCount: 0 });
                setTab("verify");
              }}
              className="flutter-icon-btn shrink-0 text-rose-600 dark:text-rose-400"
            >
              <LogOut className="h-[18px] w-[18px]" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            {kpis.map(({ label, value, icon: Icon, tone }) => (
              <div key={label} className="rounded-2xl bg-[hsl(var(--surface-2))] px-2 py-3 text-center min-w-0">
                <div className={cn("mx-auto mb-1.5 h-7 w-7 rounded-full flex items-center justify-center", tone)}>
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <p className="font-display text-xl font-extrabold tabular-nums leading-none">{value}</p>
                <p className="mt-1 text-[10px] font-semibold text-muted-foreground leading-tight">{label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Segmented tabs */}
        <div role="tablist" aria-label="Merchant sections" className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[hsl(var(--surface-2))] border border-black/[0.05] dark:border-white/[0.07]">
          {([
            { key: "verify", label: "Verify Voucher", count: null },
            { key: "history", label: "History", count: recentRedemptions.length },
          ] as { key: MerchantTab; label: string; count: number | null }[]).map((t) => {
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
                {t.count !== null && (
                  <span className={cn("shrink-0 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] leading-[18px] tabular-nums", active ? "bg-primary text-white" : "bg-black/[0.06] dark:bg-white/[0.08]")}>
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {tab === "verify" && (
          <>
            {/* Voucher lookup card */}
            <section className="flutter-card p-5">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <QrCode className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold">Verify Voucher</h2>
                  <p className="text-[11px] text-muted-foreground">Scan the QR or type the voucher code</p>
                </div>
              </div>
              <div className="mt-4 space-y-3">
                <Input
                  value={voucherCode}
                  onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === "Enter" && !verifyingVoucher && voucherCode.trim() && verifyVoucher()}
                  placeholder="VOUCHER CODE"
                  aria-label="Voucher code"
                  autoCapitalize="characters"
                  className="flutter-input h-14 text-center font-mono text-lg tracking-[0.18em] uppercase"
                />
                <Button
                  className="w-full rounded-full h-12 font-display font-bold"
                  onClick={verifyVoucher}
                  disabled={verifyingVoucher || !voucherCode.trim()}
                >
                  {verifyingVoucher ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Verifying...
                    </>
                  ) : (
                    <>
                      <CheckCircle className="h-4 w-4" />
                      Verify &amp; Redeem
                    </>
                  )}
                </Button>
              </div>
            </section>

            {/* Verification Result */}
            {result && (
              <section className="flutter-card overflow-hidden">
                <div className="p-5 text-center">
                  <div className={cn("w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-3", result.success ? "bg-emerald-500/10" : "bg-rose-500/10")}>
                    {result.success ? (
                      <CheckCircle className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <XCircle className="h-7 w-7 text-rose-600 dark:text-rose-400" />
                    )}
                  </div>
                  <h3 className="font-display text-lg font-extrabold">
                    {result.success ? "Voucher Verified!" : "Verification Failed"}
                  </h3>
                  <p className="mt-1 text-sm text-muted-foreground break-words">
                    {result.error || "Successfully verified and marked as redeemed"}
                  </p>
                  {result.warning && (
                    <div className="mt-3 p-3 bg-amber-500/10 rounded-2xl text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2 text-left">
                      <AlertTriangle className="h-4 w-4 flex-shrink-0" />
                      {result.warning}
                    </div>
                  )}
                </div>

                {result.tier && result.tier.discount > 0 && result.success && (
                  <div className="mx-5 mb-4 rounded-2xl bg-primary text-white p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                        <Percent className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-white/80 text-[11px] font-semibold">Apply Discount</p>
                        <p className="font-display text-3xl font-extrabold leading-none">{result.tier.discount}%</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="inline-flex rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-display font-bold">{result.tier.name} Tier</span>
                      <p className="text-white/80 text-[11px] mt-1">{result.tier.current_points} pts</p>
                    </div>
                  </div>
                )}

                {result.redemption && result.success && (
                  <div className="px-5 pb-5 space-y-2">
                    <div className="p-3 rounded-2xl bg-[hsl(var(--surface-2))] flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                        <User className="h-5 w-5 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-display text-sm font-bold truncate">{result.profiles?.full_name}</p>
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <Phone className="h-3 w-3" />
                          {result.profiles?.phone}
                        </p>
                      </div>
                      {result.tier && (
                        <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-display font-bold", tierPill(result.tier.name))}>
                          {result.tier.name}
                        </span>
                      )}
                    </div>
                    <div className="p-3 rounded-2xl bg-[hsl(var(--surface-2))]">
                      <p className="text-[10px] text-muted-foreground mb-0.5">Reward Redeemed</p>
                      <p className="font-display text-sm font-bold">{result.redemption?.reward_catalog?.title}</p>
                      <p className="text-xs text-muted-foreground">{result.redemption?.reward_catalog?.partner_name}</p>
                    </div>
                    <div className="p-3 rounded-2xl bg-emerald-500/10 text-center">
                      <p className="text-[10px] text-muted-foreground">Verified at</p>
                      <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{new Date().toLocaleString()}</p>
                    </div>
                  </div>
                )}

                <div className="px-5 pb-5">
                  <Button variant="outline" className="w-full h-11 rounded-full font-display font-bold" onClick={() => setResult(null)}>
                    Verify another voucher
                  </Button>
                </div>
              </section>
            )}
          </>
        )}

        {tab === "history" && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-display text-sm font-bold flex items-center gap-1.5">
                <History className="h-4 w-4 text-primary" />
                Redemption History
              </h2>
              <span className="text-[11px] text-muted-foreground tabular-nums">{recentRedemptions.length} total</span>
            </div>
            {recentRedemptions.length === 0 ? (
              <div className="flutter-card p-8 text-center">
                <div className="mx-auto h-12 w-12 rounded-full bg-[hsl(var(--surface-2))] flex items-center justify-center mb-3">
                  <Ticket className="h-6 w-6 text-muted-foreground" />
                </div>
                <p className="font-display text-sm font-bold">No redemptions yet</p>
                <p className="mt-1 text-xs text-muted-foreground">Verified vouchers will appear here.</p>
              </div>
            ) : (
              <>
                {pagedRedemptions.pageItems.map((redemption) => (
                  <article key={redemption.id} className="flutter-card rounded-[20px] p-3.5 flex items-center gap-3">
                    <div className="h-10 w-10 shrink-0 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                      <CheckCircle className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-sm font-bold truncate">{redemption.profiles?.full_name || "Customer"}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{redemption.reward_catalog?.title}</p>
                      <p className="text-[10px] font-mono text-muted-foreground truncate">{redemption.voucher_code}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="inline-flex rounded-full bg-primary/10 text-primary px-2 py-0.5 text-[10px] font-display font-bold tabular-nums">
                        −{redemption.points_spent} pts
                      </span>
                      <p className="text-[10px] text-muted-foreground mt-1">
                        {redemption.verified_at && formatDistanceToNow(new Date(redemption.verified_at), { addSuffix: true })}
                      </p>
                    </div>
                  </article>
                ))}
                <ListPagination
                  page={pagedRedemptions.page}
                  pageSize={PAGE_SIZE}
                  totalItems={pagedRedemptions.totalItems}
                  onPageChange={pagedRedemptions.setPage}
                />
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
