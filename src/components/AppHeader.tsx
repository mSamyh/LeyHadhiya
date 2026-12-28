import { FounderBadge, isFounderProfile } from "@/components/FounderBadge";
import { DonorQRCard } from "@/components/DonorQRCard";
import { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  LogIn,
  Plus,
  Sun,
  Moon,
  Shield,
  Building2,
  Store,
  Sparkles,
  QrCode,
  CheckCircle2,
} from "lucide-react";
import { TopDonorBadge, getTopDonorRank } from "@/components/TopDonorBadge";
import { useDonor } from "@/contexts/DonorContext";
import { NotificationBell } from "@/components/NotificationBell";
import { cn } from "@/lib/utils";
import { BrandLockup } from "@/components/BrandLockup";

const desktopNavLinks = [
  { to: "/", label: "Home" },
  { to: "/blood-requests", label: "Requests" },
  { to: "/blood-stock", label: "Blood Stock" },
  { to: "/rewards", label: "Rewards" },
  { to: "/history", label: "History" },
  { to: "/faq", label: "FAQ" },
];

export const AppHeader = () => {
  const { profile, topDonors, isLoggedIn, isAdmin, isHospital, isMerchant, totalPoints } = useDonor();
  const navigate = useNavigate();
  const location = useLocation();
  const [isDark, setIsDark] = useState(false);
  const [qrCardOpen, setQrCardOpen] = useState(false);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
  };

  return (
    <>
      <header className="sticky top-0 z-40 safe-area-pt w-full bg-background/95 border-b border-border/50 lg:bg-transparent lg:border-b-0 lg:pt-2.5 lg:pb-1.5">
        {/* MOBILE TOP BAR — full-width, balanced against the 70px bottom nav */}
        <div className="lg:hidden flex items-center justify-between gap-3 w-full min-h-[68px] px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate("/")}
              aria-label="LeyHadhiya Home"
              className="flex items-center rounded-xl pr-1 py-0.5 active:scale-95 transition-transform"
            >
              <BrandLockup />
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            {isLoggedIn ? (
              <>
                <button
                  type="button"
                  onClick={() => (profile ? setQrCardOpen(true) : navigate("/profile"))}
                  aria-label="Donor QR ID"
                  className="h-11 w-11 rounded-full bg-card border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center text-foreground transition-transform active:scale-95"
                >
                  <QrCode className="h-5 w-5" />
                </button>
                <div className="h-11 w-11 rounded-full bg-card border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center">
                  <NotificationBell />
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/profile")}
                  aria-label="Open profile"
                  className="relative h-11 w-11 rounded-full p-0.5 bg-card border border-black/[0.06] dark:border-white/[0.08] transition-transform active:scale-95"
                >
                  <Avatar className="h-full w-full">
                    <AvatarImage src={profile?.avatar_url || undefined} />
                    <AvatarFallback className="bg-primary text-white text-xs font-extrabold">
                      {(profile?.full_name || "U").charAt(0)}
                    </AvatarFallback>
                  </Avatar>
                  {profile && isFounderProfile(profile) ? (
                    <FounderBadge variant="avatar" size="xs" className="absolute -bottom-0.5 -right-0.5" />
                  ) : (
                    <span className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full bg-sky-500 border-2 border-card flex items-center justify-center">
                      <CheckCircle2 className="h-2.5 w-2.5 text-white stroke-[3]" />
                    </span>
                  )}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Toggle theme"
                  className="h-11 w-11 rounded-full bg-card border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center text-muted-foreground active:scale-95"
                >
                  {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
                <Button
                  variant="gradient"
                  size="sm"
                  onClick={() => navigate("/auth")}
                  className="rounded-full h-10 px-4 text-xs font-bold"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign in
                </Button>
              </>
            )}
          </div>
        </div>

        {/* DESKTOP TOP BAR — Sleek floating frosted pill header */}
        <div className="hidden lg:block container mx-auto max-w-6xl">
          <div className="flutter-dock rounded-full px-4 h-16 flex items-center justify-between gap-2">
            <button
              onClick={() => navigate("/")}
              className="flex items-center gap-2.5 group rounded-xl px-1 py-1 focus-minimal"
              aria-label="LeyHadhiya Home"
            >
              <BrandLockup className="transition-transform duration-200 group-hover:scale-[1.03]" />
            </button>

            <nav className="flex items-center gap-1 bg-muted/65 p-1 rounded-full border border-border/50">
              {desktopNavLinks.map((link) => {
                const active =
                  link.to === "/"
                    ? location.pathname === "/"
                    : location.pathname.startsWith(link.to);
                return (
                  <button
                    key={link.to}
                    onClick={() => navigate(link.to)}
                    className={cn(
                      "min-h-[40px] px-4 py-2 rounded-full text-sm font-semibold transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200",
                      active
                        ? "bg-card text-primary shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {link.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2">
              {isAdmin && (
                <button
                  onClick={() => navigate("/admin")}
                  className={cn(
                    "inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-full text-xs font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95",
                    location.pathname.startsWith("/admin")
                      ? "bg-foreground text-background"
                      : "bg-foreground/8 text-foreground hover:bg-foreground/15"
                  )}
                >
                  <Shield className="h-3.5 w-3.5" />
                  Admin
                </button>
              )}
              {isHospital && (
                <button
                  onClick={() => navigate("/hospital")}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-full text-xs font-bold bg-info/12 text-info hover:bg-info/20 transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95"
                >
                  <Building2 className="h-3.5 w-3.5" />
                  Hospital
                </button>
              )}
              {isMerchant && (
                <button
                  onClick={() => navigate("/merchant")}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-full text-xs font-bold bg-warning/15 text-warning hover:bg-warning/25 transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95"
                >
                  <Store className="h-3.5 w-3.5" />
                  Merchant
                </button>
              )}

              {isLoggedIn && totalPoints > 0 && (
                <button
                  onClick={() => navigate("/rewards")}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 text-xs font-bold tabular-nums hover:bg-amber-500/20 transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {totalPoints.toLocaleString()} pts
                </button>
              )}

              <Button
                variant="gradient"
                size="sm"
                onClick={() => navigate("/request-blood")}
                className="rounded-full h-9 px-4 text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5" />
                Request Blood
              </Button>

              <button
                onClick={toggleTheme}
                aria-label="Toggle theme"
                className="h-9 w-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors"
              >
                {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              {isLoggedIn && profile ? (
                <>
                  <NotificationBell />
                  <button
                    onClick={() => navigate("/profile")}
                    className="relative rounded-full p-0.5 hover:bg-primary/5 transition-colors focus-minimal"
                    aria-label="Open profile"
                  >
                    <Avatar className="h-9 w-9 ring-2 ring-primary/25 ring-offset-2 ring-offset-card">
                      <AvatarImage src={profile.avatar_url || undefined} />
                      <AvatarFallback className="bg-primary/12 text-primary text-sm font-bold">
                        {(profile.full_name || "U").charAt(0)}
                      </AvatarFallback>
                    </Avatar>
                    {isFounderProfile(profile) ? (
                      <FounderBadge variant="avatar" size="xs" className="absolute -bottom-0.5 -right-0.5" />
                    ) : (() => {
                      const rank = getTopDonorRank(profile.id, topDonors);
                      return rank > 0 && <TopDonorBadge rank={rank} className="absolute -top-0.5 -right-0.5" />;
                    })()}
                  </button>
                </>
              ) : (
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => navigate("/auth")}
                  className="rounded-full h-9 px-4 text-xs font-bold"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Sign in</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      </header>
      <DonorQRCard open={qrCardOpen} onOpenChange={setQrCardOpen} donor={profile} />
    </>
  );
};
