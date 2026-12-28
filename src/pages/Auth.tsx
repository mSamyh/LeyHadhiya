import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { AppHeader } from "@/components/AppHeader";
import { BottomNav } from "@/components/BottomNav";
import { MobileOtpVerifier, OtpVerifiedResult } from "@/components/MobileOtpVerifier";
import {
  Droplet,
  Mail,
  Lock,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  ShieldCheck,
  Heart,
  Loader2,
} from "lucide-react";

const Auth = () => {
  const [showEmailLogin, setShowEmailLogin] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) navigate("/", { replace: true });
    });
  }, [navigate]);

  const handleOtpSuccess = (res: OtpVerifiedResult) => {
    toast({
      title: res.isNewUser ? "Mobile verified!" : "Welcome back!",
      description: res.isDonor
        ? "Signed in to your LeyHadhiya donor account."
        : "Your verified mobile account is ready.",
    });
    navigate(res.isDonor ? "/" : "/profile", { replace: true });
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      toast({ title: "Welcome back!", description: "Signed in successfully." });
      navigate("/", { replace: true });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Sign in failed",
        description: err?.message || "Invalid email or password.",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <AppHeader />

      <main className="flex-1 container mx-auto px-4 pt-6 sm:pt-10 pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12 max-w-md flex flex-col justify-center">
        <div className="flutter-card rounded-[28px] overflow-hidden">
          {/* DailyFlutterUI Curved Brand Top Header */}
          <div className="bg-primary text-white px-6 pt-7 pb-6 rounded-b-[28px] text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/18 mb-3">
              <Droplet className="h-6 w-6 text-white fill-white/30" />
            </div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight">
              Welcome Back
            </h1>
            <p className="text-xs text-white/85 mt-1 leading-relaxed max-w-xs mx-auto">
              Sign in with your +960 mobile number and 6-digit OTP. No password needed.
            </p>
          </div>

          <div className="p-6 sm:p-7">
            {/* Primary Mobile + OTP Box */}
            <MobileOtpVerifier
              purpose="LeyHadhiya Sign In"
              sendButtonLabel="Continue with OTP"
              onVerified={handleOtpSuccess}
            />

            {/* Quick Trust Note */}
            <div className="mt-5 flex items-center justify-center gap-2 text-[11px] font-medium text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>Donors &amp; requesters sign in seamlessly</span>
            </div>

            {/* Divider + Subtle Email/Password Fallback */}
            <div className="mt-5 pt-4 border-t border-black/[0.06] dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => setShowEmailLogin((v) => !v)}
                className="w-full min-h-[44px] flex items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors py-2"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>Sign in with email &amp; password</span>
                {showEmailLogin ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {showEmailLogin && (
                <form onSubmit={handleEmailLogin} className="mt-4 space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="auth-email" className="text-xs font-semibold">
                      Email
                    </Label>
                    <div className="relative">
                      <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="auth-email"
                        type="email"
                        placeholder="name@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="pl-10"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="auth-password" className="text-xs font-semibold">
                        Password
                      </Label>
                      <Link
                        to="/reset-password"
                        className="text-[11px] font-semibold text-primary hover:underline"
                      >
                        Forgot password?
                      </Link>
                    </div>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="auth-password"
                        type="password"
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="pl-10"
                        required
                      />
                    </div>
                  </div>

                  <Button
                    type="submit"
                    variant="outline"
                    disabled={loading}
                    className="w-full h-12 rounded-full font-display font-bold"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Signing in...
                      </>
                    ) : (
                      "Sign in with Email"
                    )}
                  </Button>
                </form>
              )}
            </div>
          </div>
        </div>

        {/* Direct Blood Request shortcut */}
        <div className="mt-4 flutter-card p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Heart className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-display font-bold text-foreground">Need blood urgently?</p>
              <p className="text-[11px] text-muted-foreground truncate">
                Post a request with mobile OTP — no donor signup needed
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigate("/request-blood")}
            className="text-primary hover:text-primary hover:bg-primary/10 rounded-full font-display font-bold shrink-0 px-3 min-h-[40px]"
          >
            Request
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </main>
      <BottomNav />
    </div>
  );
};

export default Auth;
