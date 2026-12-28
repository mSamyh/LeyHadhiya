import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Gift,
  History,
  HelpCircle,
  Info,
  Sun,
  Moon,
  Shield,
  Building2,
  Store,
  ChevronRight,
  LogOut,
} from "lucide-react";
import { useDonor } from "@/contexts/DonorContext";
import { supabase } from "@/integrations/supabase/client";

export const ProfileMenuLinks = () => {
  const navigate = useNavigate();
  const { isAdmin, isHospital, isMerchant } = useDonor();
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
  };

  const links = [
    { to: "/rewards", label: "Rewards", icon: Gift },
    { to: "/history", label: "Donation History", icon: History },
    { to: "/faq", label: "FAQ", icon: HelpCircle },
    { to: "/about", label: "About LeyHadhiya", icon: Info },
  ];

  const portals = [
    isAdmin && { to: "/admin", label: "Admin", icon: Shield },
    isHospital && { to: "/hospital", label: "Hospital Portal", icon: Building2 },
    isMerchant && { to: "/merchant", label: "Merchant Portal", icon: Store },
  ].filter(Boolean) as { to: string; label: string; icon: typeof Shield }[];

  return (
    <section className="rounded-[22px] border border-border/80 bg-card overflow-hidden">
      <p className="px-4 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        More
      </p>
      <div className="divide-y divide-border/70">
        {links.map((item) => (
          <button
            key={item.to}
            type="button"
            onClick={() => navigate(item.to)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-muted/50 transition-colors"
          >
            <span className="flex items-center gap-3 min-w-0">
              <item.icon className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="text-sm font-semibold text-foreground truncate">{item.label}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
          </button>
        ))}

        {portals.map((item) => (
          <button
            key={item.to}
            type="button"
            onClick={() => navigate(item.to)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-muted/50 transition-colors"
          >
            <span className="flex items-center gap-3 min-w-0">
              <item.icon className="h-4 w-4 text-primary shrink-0" />
              <span className="text-sm font-semibold text-foreground truncate">{item.label}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
          </button>
        ))}

        <button
          type="button"
          onClick={toggleTheme}
          className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-muted/50 transition-colors"
        >
          <span className="flex items-center gap-3">
            {isDark ? <Sun className="h-4 w-4 text-muted-foreground" /> : <Moon className="h-4 w-4 text-muted-foreground" />}
            <span className="text-sm font-semibold text-foreground">{isDark ? "Light Mode" : "Dark Mode"}</span>
          </span>
        </button>

        <button
          type="button"
          onClick={async () => {
            await supabase.auth.signOut();
            navigate("/auth", { replace: true });
          }}
          className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-muted/50 transition-colors"
        >
          <LogOut className="h-4 w-4 text-destructive shrink-0" />
          <span className="text-sm font-semibold text-destructive">Sign Out</span>
        </button>
      </div>
    </section>
  );
};
