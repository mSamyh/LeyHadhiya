import { ReactNode, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { BrandLockup } from "@/components/BrandLockup";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import {
  Activity,
  ArrowLeft,
  Building2,
  Droplet,
  Gift,
  Heart,
  History,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Send,
  Settings as SettingsIcon,
  Shield,
  Store,
  Users,
  type LucideIcon,
} from "lucide-react";

export const ADMIN_TAB_ORDER = [
  "overview",
  "donors",
  "requests",
  "donations",
  "hospitals",
  "rewards",
  "merchants",
  "audit",
  "settings",
  "admins",
] as const;

export type AdminTabValue = (typeof ADMIN_TAB_ORDER)[number];
export type AdminSectionKey = AdminTabValue | "quick-sms" | "sms";

export interface AdminNavItem {
  key: AdminSectionKey;
  label: string;
  shortLabel?: string;
  subtitle: string;
  icon: LucideIcon;
  href?: string;
}

export interface AdminNavGroup {
  label: string;
  items: AdminNavItem[];
}

export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    label: "Operations",
    items: [
      {
        key: "overview",
        label: "Overview",
        subtitle: "Live network health, blood supply & urgent actions",
        icon: LayoutDashboard,
      },
      {
        key: "donors",
        label: "Donors",
        subtitle: "Directory, availability, 90-day cooldowns & verification",
        icon: Users,
      },
      {
        key: "requests",
        label: "Blood Requests",
        shortLabel: "Requests",
        subtitle: "Active blood requests, urgency queue & story cards",
        icon: Heart,
      },
      {
        key: "donations",
        label: "Donations",
        subtitle: "Verified donation history & points ledger",
        icon: History,
      },
    ],
  },
  {
    label: "Messaging",
    items: [
      {
        key: "quick-sms",
        label: "Quick SMS & Gateway",
        shortLabel: "Quick SMS",
        subtitle: "LeyHadhiya SMS Gateway health, queue & direct SMS",
        icon: Send,
        href: "/admin/quick-sms",
      },
      {
        key: "sms",
        label: "SMS Broadcast",
        shortLabel: "Broadcast",
        subtitle: "Segmented donor campaigns & wellness check reminders",
        icon: MessageSquare,
        href: "/admin/sms",
      },
    ],
  },
  {
    label: "Network",
    items: [
      {
        key: "hospitals",
        label: "Hospitals",
        subtitle: "Hospital directory & blood stock portal accounts",
        icon: Building2,
      },
      {
        key: "merchants",
        label: "Merchants",
        subtitle: "Partner merchant accounts & voucher verification",
        icon: Store,
      },
      {
        key: "rewards",
        label: "Rewards",
        subtitle: "Donor rewards catalog & achievement badges",
        icon: Gift,
      },
    ],
  },
  {
    label: "System",
    items: [
      {
        key: "audit",
        label: "Activity & Audit",
        shortLabel: "Audit",
        subtitle: "Points integrity checks & redemption logs",
        icon: Activity,
      },
      {
        key: "settings",
        label: "Settings",
        subtitle: "Atolls, islands, SMS templates & notification rules",
        icon: SettingsIcon,
      },
      {
        key: "admins",
        label: "Admin Roles",
        shortLabel: "Roles",
        subtitle: "Manage portal administrators & permissions",
        icon: Shield,
      },
    ],
  },
];

export const ALL_ADMIN_NAV_ITEMS: AdminNavItem[] = ADMIN_NAV_GROUPS.flatMap((g) => g.items);

export interface AdminShellProps {
  activeSection: AdminSectionKey;
  onSelectTab?: (tab: AdminTabValue) => void;
  title?: string;
  subtitle?: string;
  headerRight?: ReactNode;
  activeRequestsCount?: number;
  gatewayOnline?: boolean | null;
  gatewayDeviceName?: string | null;
  children: ReactNode;
}

const HEARTBEAT_ONLINE_MS = 120_000;

export function AdminShell({
  activeSection,
  onSelectTab,
  title,
  subtitle,
  headerRight,
  activeRequestsCount: propRequestsCount,
  gatewayOnline: propGatewayOnline,
  gatewayDeviceName: propGatewayDeviceName,
  children,
}: AdminShellProps) {
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [fetchedRequestsCount, setFetchedRequestsCount] = useState<number>(0);
  const [fetchedGateway, setFetchedGateway] = useState<{ online: boolean | null; name: string | null }>({
    online: null,
    name: null,
  });

  // Fetch lightweight live shell badges if not supplied by parent
  useEffect(() => {
    let cancelled = false;
    const loadShellBadges = async () => {
      try {
        const db = supabase as any;
        const tasks: PromiseLike<void>[] = [];

        if (propRequestsCount === undefined) {
          tasks.push(
            supabase
              .from("blood_requests")
              .select("id", { count: "exact", head: true })
              .eq("status", "active")
              .then(({ count }) => {
                if (!cancelled && typeof count === "number") setFetchedRequestsCount(count);
              })
          );
        }

        if (propGatewayOnline === undefined) {
          tasks.push(
            db
              .from("sms_gateway_devices")
              .select("name, last_seen_at, is_active")
              .eq("is_active", true)
              .order("last_seen_at", { ascending: false })
              .limit(5)
              .then(({ data }: { data: any[] | null }) => {
                if (cancelled) return;
                const list = data || [];
                const now = Date.now();
                const onlineDev = list.find(
                  (d) => d.last_seen_at && now - new Date(d.last_seen_at).getTime() < HEARTBEAT_ONLINE_MS
                );
                setFetchedGateway({
                  online: !!onlineDev,
                  name: onlineDev?.name ?? list[0]?.name ?? null,
                });
              })
          );
        }

        await Promise.all(tasks);
      } catch {
        // Non-blocking shell badges
      }
    };

    loadShellBadges();
    const timer = window.setInterval(loadShellBadges, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [propRequestsCount, propGatewayOnline]);

  const activeRequestsCount = propRequestsCount ?? fetchedRequestsCount;
  const gatewayOnline = propGatewayOnline !== undefined ? propGatewayOnline : fetchedGateway.online;
  const gatewayDeviceName = propGatewayDeviceName !== undefined ? propGatewayDeviceName : fetchedGateway.name;

  const currentItem = useMemo(
    () => ALL_ADMIN_NAV_ITEMS.find((i) => i.key === activeSection) ?? ALL_ADMIN_NAV_ITEMS[0],
    [activeSection]
  );

  const handleNavClick = (item: AdminNavItem) => {
    setMobileNavOpen(false);
    if (item.href) {
      if (item.key !== activeSection) navigate(item.href);
      return;
    }
    const tabKey = item.key as AdminTabValue;
    if (onSelectTab) {
      onSelectTab(tabKey);
    } else {
      navigate(`/admin?tab=${tabKey}`);
    }
  };

  const renderBadge = (item: AdminNavItem, isActive: boolean) => {
    if (item.key === "requests" && activeRequestsCount > 0) {
      return (
        <span
          className={cn(
            "ml-auto inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold tabular-nums",
            isActive ? "bg-white/20 text-white" : "bg-[#BE001C]/12 text-[#BE001C] dark:text-rose-300"
          )}
        >
          {activeRequestsCount}
        </span>
      );
    }
    if (item.key === "quick-sms") {
      return (
        <span
          className={cn(
            "ml-auto inline-flex items-center gap-1 text-[10px] font-semibold",
            isActive
              ? "text-white/90"
              : gatewayOnline === null
                ? "text-muted-foreground"
                : gatewayOnline
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
          )}
          title={
            gatewayOnline === null
              ? "Checking gateway"
              : gatewayOnline
                ? `Gateway Online${gatewayDeviceName ? ` · ${gatewayDeviceName}` : ""}`
                : "Gateway Offline"
          }
        >
          <span
            className={cn(
              "h-2 w-2 rounded-full",
              gatewayOnline === null
                ? "bg-muted-foreground/40"
                : gatewayOnline
                  ? isActive
                    ? "bg-emerald-300"
                    : "bg-emerald-500"
                  : isActive
                    ? "bg-amber-300"
                    : "bg-amber-500"
            )}
          />
        </span>
      );
    }
    return null;
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex overflow-x-hidden">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-[252px] shrink-0 border-r border-border/60 bg-card sticky top-0 h-screen">
        <div className="h-16 px-4 border-b border-border/60 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleNavClick(ALL_ADMIN_NAV_ITEMS[0])}
            className="flex items-center gap-2 min-w-0 text-left focus:outline-none"
          >
            <BrandLockup variant="header" />
          </button>
          <span className="shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300">
            Admin
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Admin navigation">
          {ADMIN_NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/80">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const isActive = activeSection === item.key;
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleNavClick(item)}
                      className={cn(
                        "w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13px] font-semibold transition-colors text-left",
                        isActive
                          ? "bg-[#BE001C] text-white"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/70"
                      )}
                    >
                      <Icon className={cn("h-4 w-4 shrink-0", isActive ? "text-white" : "text-muted-foreground")} />
                      <span className="truncate">{item.label}</span>
                      {renderBadge(item, isActive)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer: Gateway Pulse + Return to App */}
        <div className="p-3 border-t border-border/60 space-y-2">
          <button
            type="button"
            onClick={() => navigate("/admin/quick-sms")}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-border/60 bg-background hover:bg-muted/50 transition-colors text-left"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={cn(
                  "h-2 w-2 rounded-full shrink-0",
                  gatewayOnline === null
                    ? "bg-muted-foreground/40"
                    : gatewayOnline
                      ? "bg-emerald-500"
                      : "bg-amber-500"
                )}
              />
              <div className="min-w-0">
                <p className="text-[11px] font-bold leading-tight truncate">
                  {gatewayOnline === null
                    ? "Checking Gateway"
                    : gatewayOnline
                      ? "Gateway Online"
                      : "Gateway Offline"}
                </p>
                {gatewayDeviceName && (
                  <p className="text-[10px] text-muted-foreground truncate">{gatewayDeviceName}</p>
                )}
              </div>
            </div>
            <Droplet className="h-3.5 w-3.5 text-[#BE001C] shrink-0 opacity-75" />
          </button>

          <Button
            variant="outline"
            onClick={() => navigate("/")}
            className="w-full justify-start gap-2 rounded-xl h-10 text-xs font-semibold border-border/60"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to App
          </Button>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-[288px] p-0 flex flex-col bg-card border-r border-border/60">
          <SheetHeader className="px-4 py-3.5 border-b border-border/60 text-left">
            <SheetTitle className="flex items-center justify-between gap-2 pr-6">
              <BrandLockup variant="header" />
              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300">
                Admin
              </span>
            </SheetTitle>
          </SheetHeader>

          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Mobile admin navigation">
            {ADMIN_NAV_GROUPS.map((group) => (
              <div key={group.label}>
                <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/80">
                  {group.label}
                </p>
                <div className="space-y-1">
                  {group.items.map((item) => {
                    const isActive = activeSection === item.key;
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleNavClick(item)}
                        className={cn(
                          "w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors text-left",
                          isActive
                            ? "bg-[#BE001C] text-white"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/70"
                        )}
                      >
                        <Icon className={cn("h-4 w-4 shrink-0", isActive ? "text-white" : "text-muted-foreground")} />
                        <span className="truncate">{item.label}</span>
                        {renderBadge(item, isActive)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className="p-3 border-t border-border/60">
            <Button
              variant="outline"
              onClick={() => {
                setMobileNavOpen(false);
                navigate("/");
              }}
              className="w-full justify-start gap-2 rounded-xl h-11 text-xs font-semibold border-border/60"
            >
              <ArrowLeft className="h-4 w-4" />
              Return to LeyHadhiya App
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-30 bg-card/95 backdrop-blur-md border-b border-border/60">
          <div className="px-4 sm:px-6 h-16 flex items-center justify-between gap-3 max-w-[1440px] w-full mx-auto">
            <div className="flex items-center gap-2.5 min-w-0">
              <Button
                variant="outline"
                size="icon"
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden h-11 w-11 rounded-xl shrink-0 border-border/60"
                aria-label="Open admin menu"
              >
                <Menu className="h-5 w-5" />
              </Button>

              {/* Mobile brand icon + section title */}
              <img
                src="/brand-icon.png"
                alt="LeyHadhiya"
                width={32}
                height={32}
                className="lg:hidden h-8 w-8 rounded-lg object-cover shrink-0"
              />

              <div className="min-w-0">
                <h1 className="font-display font-bold text-base sm:text-lg tracking-tight leading-tight truncate">
                  {title || currentItem.label}
                </h1>
                <p className="hidden sm:block text-xs text-muted-foreground truncate mt-0.5">
                  {subtitle || currentItem.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {headerRight}

              {activeSection !== "sms" && (
                <Button
                  size="sm"
                  onClick={() => navigate("/admin/sms")}
                  className="hidden sm:inline-flex rounded-xl h-9 px-3.5 text-xs font-semibold gap-1.5 bg-[#BE001C] hover:bg-[#A30018] text-white"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Broadcast
                </Button>
              )}

              {activeSection !== "quick-sms" && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate("/admin/quick-sms")}
                  className="hidden md:inline-flex rounded-xl h-9 px-3.5 text-xs font-semibold gap-1.5 border-border/60"
                >
                  <Send className="h-3.5 w-3.5 text-[#BE001C]" />
                  Quick SMS
                </Button>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate("/")}
                className="lg:hidden rounded-xl h-10 px-3 text-xs font-semibold gap-1 border-border/60"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                App
              </Button>
            </div>
          </div>

          {/* Mobile Horizontal Segmented Pill Switcher */}
          <div className="lg:hidden border-t border-border/50 bg-background/60">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-4 py-2">
              {ALL_ADMIN_NAV_ITEMS.map((item) => {
                const isActive = activeSection === item.key;
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleNavClick(item)}
                    className={cn(
                      "shrink-0 min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap",
                      isActive
                        ? "bg-[#BE001C] text-white"
                        : "bg-card text-muted-foreground border border-border/60 hover:text-foreground"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{item.shortLabel || item.label}</span>
                    {item.key === "requests" && activeRequestsCount > 0 && (
                      <span
                        className={cn(
                          "ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold tabular-nums",
                          isActive ? "bg-white/20 text-white" : "bg-[#BE001C]/12 text-[#BE001C]"
                        )}
                      >
                        {activeRequestsCount}
                      </span>
                    )}
                    {item.key === "quick-sms" && gatewayOnline !== null && (
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full shrink-0",
                          gatewayOnline
                            ? isActive
                              ? "bg-emerald-300"
                              : "bg-emerald-500"
                            : isActive
                              ? "bg-amber-300"
                              : "bg-amber-500"
                        )}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5 sm:py-6 pb-20">
          {children}
        </main>
      </div>
    </div>
  );
}

export default AdminShell;
