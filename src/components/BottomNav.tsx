import { createPortal } from "react-dom";
import { NavLink as RouterNavLink, useNavigate, useLocation } from "react-router-dom";
import { Home, Droplet, User, Activity, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDonor } from "@/contexts/DonorContext";

export const BottomNav = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isLoggedIn } = useDonor();

  const leftItems = [
    { to: "/", icon: Home, label: "Home", end: true },
    { to: "/blood-requests", icon: Droplet, label: "Requests" },
  ];

  const rightItems = [
    { to: "/blood-stock", icon: Activity, label: "Stock" },
    { to: isLoggedIn ? "/profile" : "/auth", icon: User, label: isLoggedIn ? "Profile" : "Sign In" },
  ];

  const isRequestActive = location.pathname === "/request-blood";

  const bar = (
    <div
      data-bottom-nav=""
      className="fixed inset-x-0 bottom-0 z-50 lg:hidden pointer-events-none flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
    >
      <nav
        aria-label="Primary mobile navigation"
        className="pointer-events-auto w-full max-w-md bg-[#12151C] rounded-[30px] px-2 h-[70px] grid grid-cols-5 items-center relative border border-white/[0.08]"
      >
        {leftItems.map(({ to, icon: Icon, label, end }) => (
          <RouterNavLink
            key={to}
            to={to}
            end={end}
            className="flex flex-col items-center justify-center gap-1 h-full rounded-2xl transition-colors active:scale-95"
          >
            {({ isActive }) => (
              <>
                <div
                  className={cn(
                    "flex items-center justify-center h-8 rounded-full transition-colors",
                    isActive
                      ? "w-12 bg-primary text-white"
                      : "w-10 text-slate-400 hover:text-slate-200"
                  )}
                >
                  <Icon className={cn("h-[19px] w-[19px]", isActive && "stroke-[2.3]")} />
                </div>
                <span
                  className={cn(
                    "text-[11px] leading-none tracking-tight",
                    isActive ? "font-semibold text-white" : "font-medium text-slate-400"
                  )}
                >
                  {label}
                </span>
              </>
            )}
          </RouterNavLink>
        ))}

        {/* Raised Center Solid Crimson FAB — clean dark cutout ring, no neon glow */}
        <div className="flex flex-col items-center justify-end h-full pb-[9px] relative">
          <button
            type="button"
            onClick={() => navigate("/request-blood")}
            aria-label="Request Blood"
            className="absolute -top-6 h-14 w-14 rounded-full bg-primary text-white flex items-center justify-center ring-[5px] ring-[#12151C] transition-transform active:scale-95"
          >
            <Send className="h-[21px] w-[21px] -ml-0.5 mt-0.5 stroke-[2.2]" />
          </button>
          <span
            className={cn(
              "text-[11px] leading-none tracking-tight",
              isRequestActive ? "font-semibold text-white" : "font-medium text-slate-300"
            )}
          >
            Request
          </span>
        </div>

        {rightItems.map(({ to, icon: Icon, label }) => (
          <RouterNavLink
            key={to}
            to={to}
            className="flex flex-col items-center justify-center gap-1 h-full rounded-2xl transition-colors active:scale-95"
          >
            {({ isActive }) => (
              <>
                <div
                  className={cn(
                    "flex items-center justify-center h-8 rounded-full transition-colors",
                    isActive
                      ? "w-12 bg-primary text-white"
                      : "w-10 text-slate-400 hover:text-slate-200"
                  )}
                >
                  <Icon className={cn("h-[19px] w-[19px]", isActive && "stroke-[2.3]")} />
                </div>
                <span
                  className={cn(
                    "text-[11px] leading-none tracking-tight",
                    isActive ? "font-semibold text-white" : "font-medium text-slate-400"
                  )}
                >
                  {label}
                </span>
              </>
            )}
          </RouterNavLink>
        ))}
      </nav>
    </div>
  );

  if (typeof document === "undefined") return bar;
  return createPortal(bar, document.body);
};
