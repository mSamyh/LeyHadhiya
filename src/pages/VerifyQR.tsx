import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import {
  CheckCircle,
  XCircle,
  Clock,
  Percent,
  Store,
  User,
  Phone,
  AlertTriangle,
  ShieldCheck,
  Loader2,
  Ticket,
  Calendar,
  ArrowLeft,
  Gift,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface PreviewData {
  is_valid: boolean;
  status: 'pending' | 'verified' | 'expired';
  voucher_code: string;
  expires_at: string;
  verified_at: string | null;
  verified_by_merchant: string | null;
  reward: {
    id: string;
    title: string;
    description: string;
    partner_name: string;
    points_required: number;
  };
  customer: {
    full_name: string;
    phone: string;
  };
  tier: {
    name: string;
    discount: number;
    current_points: number;
  };
  reward_program_active: boolean;
}

interface VerificationResult {
  success: boolean;
  warning?: string;
  redemption: any;
  profiles: any;
  tier: {
    name: string;
    discount: number;
    current_points: number;
  };
  verified_by_merchant: string;
  reward_program_active: boolean;
}

type Step = 'loading' | 'preview' | 'verifying' | 'verified' | 'error';

const tierPill = (tierName: string) => {
  switch (tierName) {
    case "Platinum": return "bg-violet-500/10 text-violet-700 dark:text-violet-300";
    case "Gold": return "bg-amber-500/10 text-amber-700 dark:text-amber-300";
    case "Silver": return "bg-slate-500/10 text-slate-600 dark:text-slate-300";
    default: return "bg-orange-500/10 text-orange-700 dark:text-orange-300";
  }
};

const CodeChip = ({ code }: { code?: string | null }) =>
  code ? (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[hsl(var(--surface-2))] border border-black/[0.06] dark:border-white/[0.08] px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-foreground">
      <Ticket className="h-3 w-3 text-primary shrink-0" />
      <span className="truncate">{code}</span>
    </span>
  ) : null;

export default function VerifyQR() {
  const { voucherCode } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [step, setStep] = useState<Step>('loading');
  const [previewData, setPreviewData] = useState<PreviewData | null>(null);
  const [verificationResult, setVerificationResult] = useState<VerificationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [merchantPin, setMerchantPin] = useState("");
  const [merchantId, setMerchantId] = useState<string | null>(null);
  const [merchantName, setMerchantName] = useState<string | null>(null);

  useEffect(() => {
    fetchPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voucherCode]);

  const fetchPreview = async () => {
    if (!voucherCode) {
      setError("Invalid voucher code");
      setStep('error');
      return;
    }

    try {
      const { data, error: invokeError } = await supabase.functions.invoke("preview-voucher", {
        body: { voucher_code: voucherCode },
      });

      if (invokeError) throw invokeError;

      if (data.error) {
        setError(data.error);
        setStep('error');
        return;
      }

      setPreviewData(data);

      // If already verified or expired, show error state
      if (data.status === 'verified') {
        setError(`This voucher has already been redeemed${data.verified_by_merchant ? ` by ${data.verified_by_merchant}` : ''}`);
        setStep('error');
      } else if (data.status === 'expired') {
        setError("This voucher has expired");
        setStep('error');
      } else {
        setStep('preview');
      }
    } catch (err: any) {
      // Expected when voucher code does not exist
      const errorMessage = err?.context?.body?.error || err.message || "Failed to load voucher details";
      setError(errorMessage);
      setStep('error');
    }
  };

  const handlePinVerify = async () => {
    if (merchantPin.length !== 6) {
      toast({ variant: "destructive", title: "Invalid PIN", description: "Please enter a 6-digit PIN" });
      return;
    }

    setStep('verifying');

    try {
      // Step 1: Verify merchant PIN
      const { data: pinData, error: pinError } = await supabase.functions.invoke("verify-merchant-pin", {
        body: { pin: merchantPin },
      });

      if (pinError) {
        console.error("PIN verification error:", pinError);
        const errorMsg = pinError?.context?.body?.error || pinError.message || "Failed to verify PIN";
        setError(errorMsg);
        setStep('preview');
        toast({ variant: "destructive", title: "Verification failed", description: errorMsg });
        setMerchantPin("");
        return;
      }

      if (!pinData.success) {
        setError(pinData.error || "Invalid PIN");
        setStep('preview');
        toast({ variant: "destructive", title: "Invalid PIN", description: pinData.error || "PIN not recognized" });
        setMerchantPin("");
        return;
      }

      setMerchantId(pinData.merchant_id);
      setMerchantName(pinData.merchant_name);

      // Step 2: Verify the voucher with merchant_id
      const { data: verifyData, error: verifyError } = await supabase.functions.invoke("verify-qr-code", {
        body: {
          voucher_code: voucherCode,
          merchant_id: pinData.merchant_id
        },
      });

      if (verifyError) {
        console.error("QR verification error:", verifyError);
        const errorMsg = verifyError?.context?.body?.error || verifyError.message || "Failed to verify voucher";
        setError(errorMsg);
        setStep('preview');
        toast({ variant: "destructive", title: "Verification failed", description: errorMsg });
        setMerchantPin("");
        return;
      }

      if (verifyData.error) {
        setError(verifyData.error);
        setStep('preview');
        toast({ variant: "destructive", title: "Verification failed", description: verifyData.error });
        setMerchantPin("");
        return;
      }

      // Success!
      setVerificationResult(verifyData);
      setStep('verified');
      toast({ title: "Voucher verified!", description: "Voucher verified successfully" });

    } catch (err: any) {
      console.error("Verification error:", err);
      setError(err.message || "Failed to verify voucher");
      setStep('preview');
      toast({ variant: "destructive", title: "Verification failed", description: "Please try again." });
      setMerchantPin("");
    }
  };

  const Shell = ({ children }: { children: React.ReactNode }) => (
    <div className="min-h-screen bg-background overflow-x-hidden">
      <AppHeader />
      <main className="container mx-auto px-4 pt-4 pb-12 max-w-md space-y-3">
        <h1 className="sr-only">Verify Reward Voucher</h1>
        {children}
      </main>
    </div>
  );

  // Loading state
  if (step === 'loading') {
    return (
      <Shell>
        <div className="flutter-card p-8 text-center">
          <div className="mx-auto w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
          <p className="mt-4 font-display text-base font-bold">Loading voucher...</p>
          <p className="mt-1 text-xs text-muted-foreground">Please wait a moment</p>
        </div>
      </Shell>
    );
  }

  // Error state (invalid/expired/already verified)
  if (step === 'error') {
    const redeemed = previewData?.status === 'verified';
    const expired = previewData?.status === 'expired';
    const title = redeemed ? "Already Redeemed" : expired ? "Expired" : "Invalid Code";
    const tone = redeemed || expired
      ? { bg: "bg-amber-500/10", fg: "text-amber-600 dark:text-amber-400", pill: "bg-amber-500/10 text-amber-700 dark:text-amber-300" }
      : { bg: "bg-rose-500/10", fg: "text-rose-600 dark:text-rose-400", pill: "bg-rose-500/10 text-rose-700 dark:text-rose-300" };
    return (
      <Shell>
        <section className="flutter-card p-6 text-center">
          <div className={cn("mx-auto w-16 h-16 rounded-full flex items-center justify-center", tone.bg)}>
            {redeemed || expired ? <Clock className={cn("h-8 w-8", tone.fg)} /> : <XCircle className={cn("h-8 w-8", tone.fg)} />}
          </div>
          <span className={cn("mt-4 inline-flex rounded-full px-3 py-1 text-[11px] font-display font-bold", tone.pill)}>
            {title}
          </span>
          <h2 className="mt-2 font-display text-xl font-extrabold tracking-tight">{title === "Invalid Code" ? "Voucher not found" : title}</h2>
          <p className="mt-1.5 text-sm text-muted-foreground break-words">{error}</p>
          <div className="mt-3 flex justify-center">
            <CodeChip code={previewData?.voucher_code || voucherCode} />
          </div>
        </section>

        {previewData && (
          <section className="flutter-card p-5 space-y-2.5">
            <h3 className="font-display text-sm font-bold flex items-center gap-2">
              <Gift className="h-4 w-4 text-primary" />
              Voucher Details
            </h3>
            <div className="p-3.5 rounded-2xl bg-[hsl(var(--surface-2))]">
              <p className="text-[10px] text-muted-foreground mb-0.5">Reward</p>
              <p className="font-display text-sm font-bold break-words">{previewData.reward?.title}</p>
              <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                <Store className="h-3 w-3" />
                {previewData.reward?.partner_name}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="p-3 rounded-2xl bg-[hsl(var(--surface-2))] min-w-0">
                <p className="text-[10px] text-muted-foreground mb-0.5">Customer</p>
                <p className="font-display text-sm font-bold truncate">{previewData.customer?.full_name}</p>
              </div>
              <div className="p-3 rounded-2xl bg-[hsl(var(--surface-2))] min-w-0">
                <p className="text-[10px] text-muted-foreground mb-0.5">Points spent</p>
                <p className="font-display text-sm font-bold tabular-nums">{previewData.reward?.points_required ?? "—"} pts</p>
              </div>
            </div>
            {previewData.verified_at && (
              <div className="p-3 rounded-2xl bg-[hsl(var(--surface-2))] text-center">
                <p className="text-[10px] text-muted-foreground">Redeemed at</p>
                <p className="text-xs font-semibold">{new Date(previewData.verified_at).toLocaleString()}</p>
              </div>
            )}
          </section>
        )}

        <Button variant="outline" onClick={() => navigate("/")} className="w-full h-12 rounded-full font-display font-bold">
          <ArrowLeft className="h-4 w-4" />
          Back to LeyHadhiya
        </Button>
      </Shell>
    );
  }

  // Verifying state (spinner while checking PIN and verifying)
  if (step === 'verifying') {
    return (
      <Shell>
        <div className="flutter-card p-8 text-center">
          <div className="mx-auto w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
          <p className="mt-4 font-display text-base font-bold">Verifying...</p>
          <p className="mt-1 text-xs text-muted-foreground">Authenticating merchant and verifying voucher</p>
        </div>
      </Shell>
    );
  }

  // Verified state (success)
  if (step === 'verified' && verificationResult) {
    const tierInfo = verificationResult.tier;
    const result = verificationResult.redemption;

    return (
      <Shell>
        <section className="flutter-card overflow-hidden">
          <div className="bg-emerald-600 text-white px-5 pt-6 pb-5 text-center">
            <div className="mx-auto w-14 h-14 rounded-full bg-white/20 flex items-center justify-center mb-3">
              <CheckCircle className="h-7 w-7 text-white" />
            </div>
            <span className="inline-flex rounded-full bg-white/20 px-3 py-1 text-[11px] font-display font-bold">Redeemed</span>
            <h2 className="mt-2 font-display text-xl font-extrabold tracking-tight">Voucher Verified!</h2>
            <p className="mt-1 text-xs text-white/85 break-words">
              Successfully verified by {verificationResult.verified_by_merchant || merchantName}
            </p>
          </div>
          {verificationResult.warning && (
            <div className="mx-5 mt-4 p-3 bg-amber-500/10 rounded-2xl text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 flex-shrink-0" />
              {verificationResult.warning}
            </div>
          )}

          {tierInfo && tierInfo.discount > 0 && (
            <div className="mx-5 mt-4 rounded-2xl bg-primary text-white p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  <Percent className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-white/80 text-[11px] font-semibold">Apply Discount</p>
                  <p className="font-display text-3xl font-extrabold leading-none">{tierInfo.discount}%</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="inline-flex rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-display font-bold">{tierInfo.name} Tier</span>
                <p className="text-white/80 text-[11px] mt-1">{tierInfo.current_points} pts</p>
              </div>
            </div>
          )}

          <div className="p-5 space-y-2.5">
            <div className="p-3.5 rounded-2xl bg-[hsl(var(--surface-2))]">
              <p className="text-[10px] text-muted-foreground mb-0.5">Reward</p>
              <p className="font-display text-base font-bold break-words">{result?.reward_catalog?.title}</p>
              <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                <Store className="h-3 w-3" />
                {result?.reward_catalog?.partner_name}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-[hsl(var(--surface-2))] flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                <User className="h-5 w-5 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] text-muted-foreground">Customer</p>
                <p className="font-display text-sm font-bold truncate">{verificationResult.profiles?.full_name}</p>
                <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                  <Phone className="h-3 w-3" />
                  {verificationResult.profiles?.phone}
                </p>
              </div>
              {tierInfo && (
                <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-display font-bold", tierPill(tierInfo.name))}>
                  {tierInfo.name}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="p-3 rounded-2xl bg-emerald-500/10 text-center min-w-0">
                <p className="text-[10px] text-muted-foreground">Verified at</p>
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 break-words">
                  {result?.verified_at ? new Date(result.verified_at).toLocaleString() : new Date().toLocaleString()}
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-[hsl(var(--surface-2))] text-center min-w-0 flex flex-col items-center justify-center gap-1">
                <p className="text-[10px] text-muted-foreground">Voucher Code</p>
                <p className="text-[11px] font-mono font-semibold truncate max-w-full">{result?.voucher_code || voucherCode}</p>
              </div>
            </div>
          </div>
        </section>
      </Shell>
    );
  }

  // Preview state - show voucher details and PIN input
  return (
    <Shell>
      {/* Status hero */}
      <section className="flutter-card rounded-[28px] overflow-hidden">
        <div className="bg-primary text-white px-5 pt-6 pb-5 text-center rounded-b-[28px]">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center mb-3">
            <Gift className="h-7 w-7 text-white" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-[11px] font-display font-bold">
            <ShieldCheck className="h-3.5 w-3.5" />
            Valid Voucher
          </span>
          <h2 className="mt-2 font-display text-xl font-extrabold tracking-tight break-words">
            {previewData?.reward?.title || "Reward Voucher"}
          </h2>
          {previewData?.reward?.partner_name && (
            <p className="mt-1 text-xs text-white/85 flex items-center justify-center gap-1">
              <Store className="h-3 w-3" />
              {previewData.reward.partner_name}
            </p>
          )}
        </div>

        {previewData && (
          <div className="p-5 space-y-2.5">
            <div className="flex justify-center">
              <CodeChip code={previewData.voucher_code || voucherCode} />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-2 py-2.5 text-center min-w-0">
                <p className="text-[10px] text-muted-foreground">Status</p>
                <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[10px] font-display font-bold">
                  <Clock className="h-3 w-3" />
                  Pending
                </span>
              </div>
              <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-2 py-2.5 text-center min-w-0">
                <p className="text-[10px] text-muted-foreground flex items-center justify-center gap-1"><Calendar className="h-3 w-3" />Expires</p>
                <p className="mt-1 text-xs font-display font-bold truncate">
                  {previewData.expires_at ? new Date(previewData.expires_at).toLocaleDateString() : "—"}
                </p>
              </div>
              <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-2 py-2.5 text-center min-w-0">
                <p className="text-[10px] text-muted-foreground">Points spent</p>
                <p className="mt-1 text-xs font-display font-bold tabular-nums">{previewData.reward?.points_required ?? "—"}</p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[hsl(var(--surface-2))] flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                <User className="h-5 w-5 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] text-muted-foreground">Customer</p>
                <p className="font-display text-sm font-bold truncate">{previewData.customer?.full_name}</p>
                {previewData.customer?.phone && (
                  <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                    <Phone className="h-3 w-3" />
                    {previewData.customer.phone}
                  </p>
                )}
              </div>
              {previewData.tier && (
                <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-display font-bold", tierPill(previewData.tier.name))}>
                  {previewData.tier.name}
                </span>
              )}
            </div>

            {previewData.tier && previewData.tier.discount > 0 && (
              <div className="p-3.5 rounded-2xl border border-primary/15 bg-primary/5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Percent className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] text-muted-foreground">Eligible discount</p>
                    <p className="font-display text-lg font-extrabold leading-none text-primary">{previewData.tier.discount}%</p>
                  </div>
                </div>
                <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-display font-bold", tierPill(previewData.tier.name))}>
                  {previewData.tier.name}
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Merchant PIN Input Card */}
      <section className="flutter-card p-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-sm font-bold">Merchant Verification</h3>
            <p className="text-[11px] text-muted-foreground">Enter your 6-digit merchant PIN to redeem</p>
          </div>
        </div>

        {error && (
          <div className="mt-3 p-3 bg-rose-500/10 rounded-2xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 flex-shrink-0" />
            <span className="break-words">{error}</span>
          </div>
        )}

        <div className="mt-4 flex justify-center">
          <InputOTP maxLength={6} value={merchantPin} onChange={(value) => setMerchantPin(value)}>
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
          onClick={handlePinVerify}
          disabled={merchantPin.length !== 6}
          className="mt-4 w-full h-12 rounded-full font-display font-bold"
        >
          <CheckCircle className="h-4 w-4" />
          Verify &amp; Redeem
        </Button>

        <p className="mt-3 text-[11px] text-center text-muted-foreground">
          Only authorized merchants can verify vouchers
        </p>
      </section>
    </Shell>
  );
}
