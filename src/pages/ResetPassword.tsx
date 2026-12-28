import { useState, useEffect } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Droplet, Loader2, Lock, Eye, EyeOff, ArrowLeft, CheckCircle2, Circle, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

const ResetPassword = () => {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();

  const token = searchParams.get("token");

  useEffect(() => {
    const verifyToken = async () => {
      if (!token) {
        toast({
          variant: "destructive",
          title: "Invalid reset link",
          description: "No reset token found in the URL.",
        });
        navigate("/auth");
        return;
      }

      try {
        const response = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/reset-password?action=verify`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token }),
          }
        );

        const data = await response.json();

        if (!response.ok || data.error) {
          throw new Error(data?.error || "Invalid token");
        }

        if (data?.valid) {
          setTokenValid(true);
        } else {
          throw new Error(data?.error || "Invalid or expired token");
        }
      } catch (error: any) {
        toast({
          variant: "destructive",
          title: "Invalid reset link",
          description: error.message || "This password reset link is invalid or has expired.",
        });
        navigate("/auth");
      } finally {
        setVerifying(false);
      }
    };

    verifyToken();
  }, [token, navigate, toast]);

  const longEnough = password.length >= 6;
  const matches = confirmPassword.length > 0 && password === confirmPassword;
  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();

    if (password !== confirmPassword) {
      toast({
        variant: "destructive",
        title: "Passwords don't match",
        description: "Please make sure both passwords are the same.",
      });
      return;
    }

    if (password.length < 6) {
      toast({
        variant: "destructive",
        title: "Password too short",
        description: "Password must be at least 6 characters long.",
      });
      return;
    }

    setLoading(true);

    try {
      const response = await supabase.functions.invoke("reset-password", {
        body: { token, newPassword: password },
      });

      if (response.error) throw response.error;

      const data = response.data;
      if (data?.error) throw new Error(data.error);

      toast({
        title: "Password updated!",
        description: "Your password has been successfully reset. You can now login.",
      });
      navigate("/auth");
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Password reset failed",
        description: error.message || "An error occurred. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  if (verifying) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4 overflow-x-hidden">
        <div className="w-full max-w-md flutter-card p-8 flex flex-col items-center justify-center">
          <div className="h-14 w-14 rounded-full bg-primary/10 flex items-center justify-center mb-4">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
          <p className="text-sm text-muted-foreground font-medium">Verifying reset link...</p>
        </div>
      </div>
    );
  }

  if (!tokenValid) {
    return null;
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background px-4 py-8 overflow-x-hidden">
      <div className="w-full max-w-md flutter-card rounded-[28px] overflow-hidden">
        {/* DailyFlutterUI curved brand header, matching /auth */}
        <div className="bg-primary text-white px-6 pt-7 pb-6 rounded-b-[28px] text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 mb-3">
            <Droplet className="h-6 w-6 text-white fill-white/30" />
          </div>
          <p className="text-[11px] font-display font-bold uppercase tracking-wider text-white/80">Account recovery</p>
          <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight">Reset Password</h1>
          <p className="text-xs text-white/85 mt-1 leading-relaxed max-w-xs mx-auto">
            Choose a new password for your LeyHadhiya account.
          </p>
        </div>

        <div className="p-6">
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="password" className="text-xs font-semibold">New Password</Label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter new password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  className="flutter-input pl-10 pr-12"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirm-password" className="text-xs font-semibold">Confirm Password</Label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="confirm-password"
                  type={showConfirm ? "text" : "password"}
                  placeholder="Confirm new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  aria-invalid={mismatch}
                  className={cn("flutter-input pl-10 pr-12", mismatch && "border-rose-500/50")}
                />
                <button
                  type="button"
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                  onClick={() => setShowConfirm((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Validation feedback */}
            <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-3.5 py-3 space-y-1.5">
              <p className={cn("flex items-center gap-2 text-[11px] font-semibold", longEnough ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
                {longEnough ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
                At least 6 characters
              </p>
              <p
                className={cn(
                  "flex items-center gap-2 text-[11px] font-semibold",
                  matches ? "text-emerald-600 dark:text-emerald-400" : mismatch ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground"
                )}
              >
                {matches ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
                {mismatch ? "Passwords don't match" : "Both passwords match"}
              </p>
            </div>

            <Button
              type="submit"
              className="w-full h-12 rounded-full font-display font-bold btn-press"
              disabled={loading || !longEnough || !matches}
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Updating...
                </>
              ) : (
                "Update Password"
              )}
            </Button>
          </form>

          <div className="mt-4 flex items-center justify-center gap-2 text-[11px] font-medium text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>Your reset link is verified and secure</span>
          </div>

          <div className="mt-3 pt-3 border-t border-black/[0.06] dark:border-white/[0.08] text-center">
            <Link
              to="/auth"
              className="inline-flex items-center gap-1.5 min-h-[40px] text-xs font-display font-bold text-primary hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ResetPassword;
