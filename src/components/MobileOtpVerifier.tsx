import { useState, useRef, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  normalizeMaldivesPhone,
  isValidMaldivesPhone,
  displayMaldivesPhone,
} from "@/lib/phone";
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from "lucide-react";

interface OtpFunctionErrorBody {
  error?: string;
  retry_after?: number;
  code?: string;
  success?: boolean;
}

/**
 * supabase-js puts non-2xx responses (e.g. 429) on error.context (a Response),
 * so read the JSON body from there to get the server's message and retry_after.
 */
async function readOtpFunctionError(
  data: unknown,
  fnErr: unknown
): Promise<OtpFunctionErrorBody | null> {
  if (data && typeof data === "object" && (data as OtpFunctionErrorBody).error) {
    return data as OtpFunctionErrorBody;
  }
  const ctx = (fnErr as { context?: unknown } | null)?.context;
  if (ctx && typeof (ctx as Response).json === "function") {
    try {
      const res = ctx as Response;
      const body = await (typeof res.clone === "function" ? res.clone() : res).json();
      if (body && typeof body === "object") return body as OtpFunctionErrorBody;
    } catch {
      // ignore parse errors and fall back to generic message
    }
  }
  return null;
}

function normalizeRetryAfter(value: unknown): number {
  const n = Math.ceil(Number(value));
  if (!Number.isFinite(n) || n <= 0) return 0;
  // Cap at 24h so a bad value can never lock the UI indefinitely.
  return Math.min(n, 24 * 60 * 60);
}

function formatCountdown(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return s ? `${m}m ${s}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return rm ? `${h}h ${rm}m` : `${h}h`;
}

export interface OtpVerifiedResult {
  userId: string;
  phone: string;
  isNewUser: boolean;
  isDonor: boolean;
}

interface MobileOtpVerifierProps {
  /** Optional prefilled phone number (e.g. from contactPhone on RequestBlood) */
  initialPhone?: string;
  /** Optional display name to save if creating a new mobile account */
  fullName?: string;
  /** Optional donor profile details if registering directly as a donor */
  donorDetails?: {
    full_name: string;
    blood_group: string;
    atoll?: string;
    island?: string;
    district?: string;
  };
  /** Purpose label sent to send-otp */
  purpose?: string;
  /** Custom primary button label for the phone step */
  sendButtonLabel?: string;
  /** Compact inline mode for embedding inside RequestBlood */
  compact?: boolean;
  /** Called once the Supabase JWT session is active */
  onVerified: (result: OtpVerifiedResult) => void;
  /** Optional callback when phone input changes */
  onPhoneChange?: (normalizedPhone: string) => void;
}

export function MobileOtpVerifier({
  initialPhone = "",
  fullName,
  donorDetails,
  purpose = "Mobile Login",
  sendButtonLabel = "Send Verification Code",
  compact = false,
  onVerified,
  onPhoneChange,
}: MobileOtpVerifierProps) {
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [phone, setPhone] = useState(() => normalizeMaldivesPhone(initialPhone));
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [verifyLock, setVerifyLock] = useState(0);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    const norm = normalizeMaldivesPhone(initialPhone);
    if (norm && !phone) setPhone(norm);
  }, [initialPhone]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  useEffect(() => {
    if (verifyLock <= 0) return;
    const t = setInterval(() => setVerifyLock((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [verifyLock]);

  const handlePhoneInput = (val: string) => {
    const norm = normalizeMaldivesPhone(val);
    setPhone(norm);
    setError(null);
    onPhoneChange?.(norm);
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    if (!isValidMaldivesPhone(phone)) {
      setError("Enter a valid 7-digit Maldives mobile number starting with 7 or 9.");
      return;
    }

    setLoading(true);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke("send-otp", {
        body: { phone, purpose },
      });

      if (fnErr || !data?.success) {
        const body = await readOtpFunctionError(data, fnErr);
        const status = ((fnErr as any)?.context as Response | undefined)?.status;
        if (status === 429 || body?.code === "RATE_LIMITED") {
          const retry = normalizeRetryAfter(body?.retry_after) || 60;
          setCooldown((c) => Math.max(c, retry));
          setError(body?.error || `Too many OTP requests. Please wait ${retry} seconds before trying again.`);
          return;
        }
        const msg =
          body?.error ||
          fnErr?.message ||
          "Could not send SMS code. Please try again.";
        setError(msg);
        return;
      }

      setStep("otp");
      setDigits(["", "", "", "", "", ""]);
      setVerifyLock(0);
      setCooldown(normalizeRetryAfter(data?.retry_after) || 60);
      setTimeout(() => inputRefs.current[0]?.focus(), 80);
    } catch (err: any) {
      setError(err?.message || "Could not send verification code.");
    } finally {
      setLoading(false);
    }
  };

  const submitOtpCode = async (code: string) => {
    if (code.length !== 6 || loading || verifyLock > 0) return;
    setLoading(true);
    setError(null);

    try {
      const { data, error: fnErr } = await supabase.functions.invoke("verify-otp", {
        body: {
          phone,
          otp: code,
          mode: "auth",
          full_name: fullName,
          donor_details: donorDetails,
        },
      });

      if (fnErr || !data?.success || !data?.token_hash) {
        const body = await readOtpFunctionError(data, fnErr);
        const status = ((fnErr as any)?.context as Response | undefined)?.status;
        if (status === 429 || body?.code === "RATE_LIMITED") {
          const retry = normalizeRetryAfter(body?.retry_after) || 900;
          setVerifyLock(retry);
          setError(
            body?.error ||
              `Too many failed attempts. Please wait ${retry} seconds before trying again.`
          );
          setDigits(["", "", "", "", "", ""]);
          return;
        }
        const msg = body?.error || fnErr?.message || "Invalid or expired code. Please try again.";
        setError(msg);
        setDigits(["", "", "", "", "", ""]);
        setTimeout(() => inputRefs.current[0]?.focus(), 50);
        return;
      }

      // Establish real Supabase JWT session
      const { error: sessionErr } = await supabase.auth.verifyOtp({
        token_hash: data.token_hash,
        type: "magiclink",
      });

      if (sessionErr) {
        setError(sessionErr.message || "Verified mobile, but could not start session. Please retry.");
        return;
      }

      onVerified({
        userId: data.user_id,
        phone: data.phone || phone,
        isNewUser: Boolean(data.is_new_user),
        isDonor: Boolean(data.is_donor),
      });
    } catch (err: any) {
      setError(err?.message || "Verification failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleDigitChange = (index: number, value: string) => {
    const clean = value.replace(/\D/g, "");
    if (!clean) {
      const next = [...digits];
      next[index] = "";
      setDigits(next);
      return;
    }

    // Handle paste or autofill of full 6-digit OTP
    if (clean.length > 1) {
      const next = ["", "", "", "", "", ""];
      for (let i = 0; i < Math.min(6, clean.length); i++) {
        next[i] = clean[i];
      }
      setDigits(next);
      setError(null);
      const joined = next.join("");
      if (joined.length === 6) {
        submitOtpCode(joined);
      } else {
        inputRefs.current[Math.min(5, clean.length)]?.focus();
      }
      return;
    }

    const next = [...digits];
    next[index] = clean[0];
    setDigits(next);
    setError(null);

    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    } else {
      const joined = next.join("");
      if (joined.length === 6) submitOtpCode(joined);
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  if (step === "phone") {
    return (
      <form onSubmit={handleSendOtp} className={cn("space-y-4", compact && "space-y-3")}>
        <div className="space-y-2">
          <Label htmlFor="mobile-otp-phone" className="text-sm font-semibold text-foreground">
            Maldives Mobile Number
          </Label>
          <div className="relative flex items-center">
            <div className="absolute left-3 flex items-center gap-1.5 text-sm font-bold text-foreground/80 border-r border-border pr-2.5 select-none">
              <Smartphone className="h-4 w-4 text-primary" />
              <span>+960</span>
            </div>
            <Input
              id="mobile-otp-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="7XX XXXX"
              value={phone}
              onChange={(e) => handlePhoneInput(e.target.value)}
              maxLength={10}
              className="h-12 pl-[5.5rem] pr-10 rounded-xl text-base font-semibold tracking-wider tabular-nums bg-background border-border focus-visible:ring-primary/25"
              required
            />
            {isValidMaldivesPhone(phone) && (
              <CheckCircle2 className="absolute right-3 h-4 w-4 text-emerald-600 animate-scale-in" />
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            We&apos;ll send a 6-digit SMS code. Your verified number becomes your LeyHadhiya account.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/8 px-3.5 py-2.5 text-xs font-medium text-destructive">
            {error}
          </div>
        )}

        <Button
          type="submit"
          variant="gradient"
          size="lg"
          disabled={loading || cooldown > 0 || !isValidMaldivesPhone(phone)}
          className="w-full h-12 rounded-xl font-bold text-sm sm:text-base btn-press"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Sending code...
            </>
          ) : cooldown > 0 ? (
            <>
              <RefreshCw className="h-4 w-4" />
              Try again in {formatCountdown(cooldown)}
            </>
          ) : (
            <>
              <MessageSquare className="h-4 w-4" />
              {sendButtonLabel}
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>
      </form>
    );
  }

  return (
    <div className={cn("space-y-4 animate-fade-in", compact && "space-y-3")}>
      <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/60 border border-border/70 px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-muted-foreground">Code sent via SMS to</p>
          <p className="text-sm font-bold tabular-nums text-foreground">{displayMaldivesPhone(phone)}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setStep("phone");
            setError(null);
          }}
          className="h-8 px-2.5 text-xs font-semibold text-primary hover:text-primary"
        >
          Change
        </Button>
      </div>

      <div className="space-y-2">
        <Label className="text-sm font-semibold text-foreground block text-center">
          Enter 6-digit verification code
        </Label>
        <div className="grid grid-cols-6 gap-2 max-w-[320px] mx-auto">
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => {
                inputRefs.current[i] = el;
              }}
              type="text"
              inputMode="numeric"
              autoComplete={i === 0 ? "one-time-code" : "off"}
              maxLength={6}
              value={d}
              disabled={loading || verifyLock > 0}
              onChange={(e) => handleDigitChange(i, e.target.value)}
              onKeyDown={(e) => handleKeyDown(i, e)}
              className={cn(
                "h-12 w-full rounded-xl border bg-background text-center text-xl font-extrabold tabular-nums transition-[color,background-color,border-color,opacity,transform,box-shadow] focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary",
                d ? "border-primary/60 bg-primary/[0.03]" : "border-border"
              )}
              aria-label={`Digit ${i + 1}`}
            />
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/8 px-3.5 py-2.5 text-xs font-medium text-destructive text-center">
          {error}
        </div>
      )}

      <Button
        type="button"
        variant="gradient"
        size="lg"
        disabled={loading || verifyLock > 0 || digits.join("").length !== 6}
        onClick={() => submitOtpCode(digits.join(""))}
        className="w-full h-12 rounded-xl font-bold text-sm sm:text-base btn-press"
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Verifying...
          </>
        ) : (
          <>
            <ShieldCheck className="h-4 w-4" />
            Verify &amp; Continue
          </>
        )}
      </Button>

      <div className="flex items-center justify-center">
        <button
          type="button"
          disabled={cooldown > 0 || loading}
          onClick={() => handleSendOtp()}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary disabled:opacity-50 transition-colors py-1"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {cooldown > 0 ? `Resend code in ${formatCountdown(cooldown)}` : "Resend verification code"}
        </button>
      </div>
    </div>
  );
}
