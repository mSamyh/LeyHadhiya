import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
  Gift,
  QrCode,
  Trophy,
  Clock,
  CheckCircle2,
  Crown,
  Sparkles,
  Store,
  Trash2,
  History,
  Ticket,
  Loader2,
  ArrowUpRight,
  LogIn,
  Award,
  Star,
  Flame,
  Heart,
  Lock,
  Share2,
} from "lucide-react";
import QRCode from "qrcode";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getUserTier, TierInfo } from "@/lib/tierSystem";
import { PointsHistoryPanel } from "@/components/PointsHistoryPanel";
import { ListPagination, usePagedItems } from "@/components/ListPagination";
import { DonorMilestones } from "@/components/DonorMilestones";
import { BadgeStoryShareDialog, BadgeShareData } from "@/components/BadgeStoryShareDialog";
import { BottomNav } from "@/components/BottomNav";
import { AppHeader } from "@/components/AppHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { useDonor } from "@/contexts/DonorContext";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";

interface DonorPoints {
  total_points: number;
  lifetime_points: number;
}

interface Reward {
  id: string;
  title: string;
  description: string;
  points_required: number;
  partner_name: string;
  partner_logo_url: string | null;
  category: string;
}

interface Redemption {
  id: string;
  voucher_code: string;
  qr_code_data: string;
  expires_at: string;
  status: string;
  verified_at: string | null;
  points_spent: number;
  reward_catalog: {
    title: string;
    partner_name: string;
    partner_logo_url: string | null;
  } | null;
}

interface Achievement {
  id: string;
  title: string;
  description: string;
  icon_name: string;
  color: string;
  requirement_type: string;
  requirement_value: number;
}

const ACHIEVEMENT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Award,
  Trophy,
  Star,
  Flame,
  Heart,
};

const Rewards = () => {
  const { session, refreshProfile, profile } = useDonor();
  const userId = session?.user?.id ?? null;

  const [points, setPoints] = useState<DonorPoints>({ total_points: 0, lifetime_points: 0 });
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [loading, setLoading] = useState(true);

  const [qrDialogOpen, setQrDialogOpen] = useState(false);
  const [selectedRedemption, setSelectedRedemption] = useState<Redemption | null>(null);
  const [qrCodeUrl, setQrCodeUrl] = useState("");

  const [userTier, setUserTier] = useState<TierInfo | null>(null);
  const [nextTier, setNextTier] = useState<{ name: string; minPoints: number } | null>(null);
  const [totalDonations, setTotalDonations] = useState(0);

  const [shareBadge, setShareBadge] = useState<BadgeShareData | null>(null);
  const [activeTab, setActiveTab] = useState<"catalog" | "vouchers" | "badges" | "history">("catalog");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [redeemingId, setRedeemingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    fetchRewardsData();
  }, [userId]);

  const fetchRewardsData = async () => {
    setLoading(true);
    try {
      const [catalogRes, achievementsRes] = await Promise.all([
        supabase
          .from("reward_catalog")
          .select("*")
          .eq("is_active", true)
          .order("points_required", { ascending: true }),
        supabase
          .from("achievements")
          .select("id, title, description, icon_name, color, requirement_type, requirement_value")
          .eq("is_active", true)
          .order("sort_order"),
      ]);

      setRewards((catalogRes.data as Reward[]) || []);
      setAchievements((achievementsRes.data as Achievement[]) || []);

      if (!userId) {
        setLoading(false);
        return;
      }

      const [pointsRes, settingsRes, redemptionsRes, countRes] = await Promise.all([
        supabase
          .from("donor_points")
          .select("total_points, lifetime_points")
          .eq("donor_id", userId)
          .maybeSingle(),
        supabase
          .from("reward_settings")
          .select("setting_key, setting_value")
          .in("setting_key", ["tier_silver_min", "tier_gold_min", "tier_platinum_min"]),
        supabase
          .from("redemption_history")
          .select("*, reward_catalog(title, partner_name, partner_logo_url)")
          .eq("donor_id", userId)
          .order("created_at", { ascending: false }),
        supabase.rpc("get_donation_count", { donor_uuid: userId }),
      ]);

      const dp = pointsRes.data ?? { total_points: 0, lifetime_points: 0 };
      setPoints(dp);
      setRedemptions((redemptionsRes.data as any[]) || []);
      setTotalDonations(Number(countRes.data) || 0);

      const tier = await getUserTier(dp.lifetime_points);
      setUserTier(tier);

      const map: Record<string, number> = {};
      (settingsRes.data || []).forEach((s: any) => {
        map[s.setting_key] = parseInt(s.setting_value, 10) || 0;
      });
      const silverMin = map.tier_silver_min || 500;
      const goldMin = map.tier_gold_min || 1000;
      const platMin = map.tier_platinum_min || 2000;

      if (dp.lifetime_points < silverMin) setNextTier({ name: "Silver", minPoints: silverMin });
      else if (dp.lifetime_points < goldMin) setNextTier({ name: "Gold", minPoints: goldMin });
      else if (dp.lifetime_points < platMin) setNextTier({ name: "Platinum", minPoints: platMin });
      else setNextTier(null);
    } catch (error) {
      console.error("Failed loading rewards:", error);
    } finally {
      setLoading(false);
    }
  };

  const tierDiscountPct = userTier?.discount ?? 0;

  const getDiscountedCost = (basePoints: number) => {
    if (tierDiscountPct <= 0) return basePoints;
    return Math.max(1, Math.floor((basePoints * (100 - tierDiscountPct)) / 100));
  };

  const handleRedeem = async (reward: Reward) => {
    if (!userId) {
      navigate("/auth");
      return;
    }
    if (redeemingId) return;
    setRedeemingId(reward.id);
    try {
      const { data, error } = await (supabase.rpc as any)("redeem_reward_secure", {
        p_reward_id: reward.id,
      });

      if (error) throw error;
      if (!data?.success) {
        toast({
          title: "Cannot redeem reward",
          description: data?.error || "Insufficient points or reward unavailable.",
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Voucher ready",
        description: `Spent ${data.points_spent} pts. Show your QR voucher to ${reward.partner_name}.`,
      });

      await fetchRewardsData();
      refreshProfile();
      setActiveTab("vouchers");
    } catch (err: any) {
      toast({
        title: "Redemption failed",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setRedeemingId(null);
    }
  };

  const openQrVoucher = async (redemption: Redemption) => {
    setSelectedRedemption(redemption);
    const verifyUrl = `${window.location.origin}/verify-qr/${redemption.voucher_code}`;
    const url = await QRCode.toDataURL(verifyUrl, {
      width: 280,
      margin: 3,
      color: { dark: "#0A0C10", light: "#FFFFFF" },
    });
    setQrCodeUrl(url);
    setQrDialogOpen(true);
  };

  const handleCancelVoucher = async (redemption: Redemption) => {
    if (deletingId) return;
    setDeletingId(redemption.id);
    try {
      const { data, error } = await supabase.functions.invoke("delete-voucher", {
        body: { redemption_id: redemption.id },
      });
      if (error || !data?.success) {
        throw new Error(data?.error || error?.message || "Failed to cancel voucher");
      }
      toast({
        title: "Voucher cancelled",
        description: `${data.points_refunded} points refunded to your wallet.`,
      });
      setQrDialogOpen(false);
      await fetchRewardsData();
      refreshProfile();
    } catch (err: any) {
      toast({
        title: "Could not cancel voucher",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setDeletingId(null);
    }
  };

  const categories = useMemo(
    () => ["all", ...Array.from(new Set(rewards.map((r) => r.category).filter(Boolean)))],
    [rewards]
  );

  const uniqueCategoryCount = Math.max(0, categories.length - 1);
  const filteredRewards =
    selectedCategory === "all" ? rewards : rewards.filter((r) => r.category === selectedCategory);
  const pendingVouchers = redemptions.filter((r) => r.status === "pending");
  const voucherListRef = useRef<HTMLDivElement>(null);
  const {
    page: voucherPage,
    setPage: setVoucherPage,
    pageItems: pagedVouchers,
  } = usePagedItems(redemptions, 10, activeTab);

  const tierProgressPct = nextTier
    ? Math.min(100, Math.round((points.lifetime_points / nextTier.minPoints) * 100))
    : 100;

  const isBadgeUnlocked = (a: Achievement) => {
    if (a.requirement_type === "donations") return totalDonations >= a.requirement_value;
    if (a.requirement_type === "points") return points.lifetime_points >= a.requirement_value;
    return false;
  };

  const unlockedBadgeCount = achievements.filter(isBadgeUnlocked).length;

  return (
    <div className="min-h-screen bg-background pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
      <AppHeader />

      <main className="mx-auto w-full max-w-lg lg:max-w-4xl px-4 pt-4 space-y-5">
        {/* Page Header */}
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-extrabold tracking-tight text-foreground">
            Rewards &amp; Benefits
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Earn points on every verified donation and redeem QR perks at partner merchants
          </p>
        </div>

        {/* Crimson Points & Tier Hero Card */}
        {userId ? (
          <section className="rounded-[24px] bg-gradient-to-br from-[#E11D48] via-[#C8163E] to-[#9F1239] text-white p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2.5 min-w-0">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 text-white text-[11px] font-bold">
                  <Crown className="h-3.5 w-3.5 text-white shrink-0" />
                  <span>{userTier?.name || "Bronze"} Member</span>
                  {tierDiscountPct > 0 && (
                    <span className="text-white/90 font-extrabold">· {tierDiscountPct}% off</span>
                  )}
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-white/80">
                    Available Points
                  </p>
                  {loading ? (
                    <Skeleton className="h-10 w-32 bg-white/20 rounded-xl mt-1" />
                  ) : (
                    <div className="flex items-baseline gap-1.5 mt-0.5">
                      <span className="text-3xl sm:text-4xl font-display font-extrabold tabular-nums tracking-tight text-white">
                        {points.total_points.toLocaleString()}
                      </span>
                      <span className="text-sm font-bold text-white/85">pts</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl bg-white/15 px-3.5 py-2.5 text-right shrink-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-white/80">
                  Lifetime
                </p>
                <p className="text-base font-display font-extrabold tabular-nums text-white mt-0.5">
                  {points.lifetime_points.toLocaleString()}
                </p>
              </div>
            </div>

            {/* Tier Progress Bar (based on lifetime_points) */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs font-semibold text-white">
                <span>
                  {nextTier
                    ? `${Math.max(0, nextTier.minPoints - points.lifetime_points).toLocaleString()} pts to ${nextTier.name}`
                    : `Top tier unlocked · ${userTier?.name || "Platinum"}`}
                </span>
                <span className="tabular-nums font-bold">{tierProgressPct}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-white/25 overflow-hidden">
                <div
                  className="h-full rounded-full bg-white transition-[width] duration-300"
                  style={{ width: `${tierProgressPct}%` }}
                />
              </div>
            </div>

            {tierDiscountPct > 0 && (
              <div className="rounded-2xl bg-white/15 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-white">
                <Sparkles className="h-4 w-4 text-white shrink-0" />
                <span>
                  Your {userTier?.name} status saves {tierDiscountPct}% on every reward redemption.
                </span>
              </div>
            )}
          </section>
        ) : (
          <section className="rounded-[24px] bg-gradient-to-br from-[#E11D48] via-[#C8163E] to-[#9F1239] text-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/20 text-white text-[11px] font-bold">
                <Crown className="h-3.5 w-3.5" />
                Donor Loyalty Program
              </div>
              <h2 className="font-display font-extrabold text-lg text-white pt-1">
                Sign in to unlock your points &amp; vouchers
              </h2>
              <p className="text-xs text-white/85">
                Earn +100 points per verified blood donation and climb from Bronze to Platinum.
              </p>
            </div>
            <Button
              type="button"
              onClick={() => navigate("/auth")}
              className="rounded-full h-11 px-5 bg-white text-primary hover:bg-white/90 font-display font-bold shrink-0"
            >
              <LogIn className="h-4 w-4 mr-1.5" />
              Sign In
            </Button>
          </section>
        )}

        {/* Segmented Tab Bar */}
        <div className="flutter-segment w-full grid grid-cols-4 gap-1">
          {[
            { id: "catalog", label: "Rewards", icon: Gift },
            {
              id: "vouchers",
              label: pendingVouchers.length > 0 ? `Vouchers (${pendingVouchers.length})` : "Vouchers",
              icon: Ticket,
            },
            { id: "badges", label: "Badges", icon: Trophy },
            { id: "history", label: "History", icon: History },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={cn(
                "flex items-center justify-center gap-1 min-h-[40px] px-1.5 py-2 rounded-full text-[11px] sm:text-xs font-display font-bold whitespace-nowrap transition-[color,background-color] duration-150",
                activeTab === tab.id
                  ? "bg-[#12151C] text-white dark:bg-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <tab.icon className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* ============ TAB 1: AVAILABLE REWARDS ============ */}
        {activeTab === "catalog" && (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                  <Gift className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-display font-extrabold text-base text-foreground leading-tight">
                    Available Rewards
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    {rewards.length} {rewards.length === 1 ? "reward" : "rewards"} •{" "}
                    {uniqueCategoryCount} {uniqueCategoryCount === 1 ? "category" : "categories"}
                  </p>
                </div>
              </div>
            </div>

            {categories.length > 2 && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={cn(
                      "px-3.5 py-2 rounded-full text-xs font-display font-bold capitalize whitespace-nowrap border transition-colors",
                      selectedCategory === cat
                        ? "bg-[#12151C] text-white border-[#12151C] dark:bg-primary dark:border-primary"
                        : "bg-card text-muted-foreground border-black/[0.06] dark:border-white/[0.08] hover:text-foreground"
                    )}
                  >
                    {cat === "all" ? "All Categories" : cat}
                  </button>
                ))}
              </div>
            )}

            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {[1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-52 rounded-[24px]" />
                ))}
              </div>
            ) : filteredRewards.length === 0 ? (
              <div className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-8 text-center space-y-2">
                <div className="h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
                  <Gift className="h-6 w-6" />
                </div>
                <p className="font-display font-bold text-sm text-foreground">No rewards available yet</p>
                <p className="text-xs text-muted-foreground">
                  New partner perks are added regularly — check back soon.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {filteredRewards.map((reward) => {
                  const finalCost = getDiscountedCost(reward.points_required);
                  const hasDiscount = finalCost < reward.points_required;
                  const canAfford = points.total_points >= finalCost;

                  return (
                    <div
                      key={reward.id}
                      className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            {reward.partner_logo_url ? (
                              <img
                                src={reward.partner_logo_url}
                                alt={reward.partner_name}
                                className="h-11 w-11 rounded-2xl object-cover border border-black/[0.06] shrink-0"
                              />
                            ) : (
                              <div className="h-11 w-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                                <Gift className="h-5 w-5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-muted-foreground flex items-center gap-1 truncate">
                                <Store className="h-3 w-3 shrink-0" />
                                <span className="truncate">{reward.partner_name}</span>
                              </p>
                              {reward.category && (
                                <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-muted text-muted-foreground text-[10px] font-bold capitalize">
                                  {reward.category}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <p className="font-display font-extrabold text-base text-primary tabular-nums leading-none">
                              {finalCost.toLocaleString()} pts
                            </p>
                            {hasDiscount && (
                              <p className="text-[11px] text-muted-foreground line-through tabular-nums mt-0.5">
                                {reward.points_required.toLocaleString()} pts
                              </p>
                            )}
                          </div>
                        </div>

                        <div>
                          <h3 className="font-display font-extrabold text-base text-foreground leading-snug">
                            {reward.title}
                          </h3>
                          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                            {reward.description}
                          </p>
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant={!userId || canAfford ? "default" : "secondary"}
                        disabled={!!userId && (!canAfford || redeemingId === reward.id)}
                        onClick={() => handleRedeem(reward)}
                        className="w-full h-11 rounded-full font-display font-bold text-xs sm:text-sm"
                      >
                        {redeemingId === reward.id ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                            Generating voucher...
                          </>
                        ) : !userId ? (
                          <>
                            Sign in to Redeem
                            <ArrowUpRight className="h-4 w-4 ml-1" />
                          </>
                        ) : canAfford ? (
                          <>
                            Redeem Now
                            <ArrowUpRight className="h-4 w-4 ml-1" />
                          </>
                        ) : (
                          `Need ${(finalCost - points.total_points).toLocaleString()} more pts`
                        )}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ============ TAB 2: MY VOUCHERS ============ */}
        {activeTab === "vouchers" && (
          <section className="space-y-3.5">
            {!userId ? (
              <div className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-8 text-center space-y-3">
                <Ticket className="h-8 w-8 text-primary mx-auto" />
                <p className="font-display font-bold text-sm text-foreground">Sign in to view your vouchers</p>
                <Button type="button" onClick={() => navigate("/auth")} className="rounded-full h-10 px-5 font-display font-bold text-xs">
                  Sign In
                </Button>
              </div>
            ) : redemptions.length === 0 ? (
              <div className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-8 text-center space-y-3">
                <div className="h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
                  <Ticket className="h-6 w-6" />
                </div>
                <div>
                  <p className="font-display font-bold text-sm text-foreground">No vouchers yet</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Redeem any reward to generate an instant QR voucher.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveTab("catalog")}
                  className="rounded-full h-10 px-5 font-display font-bold text-xs"
                >
                  Browse Rewards
                </Button>
              </div>
            ) : (
              <>
              <div ref={voucherListRef} className="scroll-mt-24" />
              {pagedVouchers.map((r) => {
                const isPending = r.status === "pending";
                const isVerified = r.status === "verified" || r.status === "redeemed";
                return (
                  <div
                    key={r.id}
                    className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-4 sm:p-5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide",
                            isPending
                              ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                              : isVerified
                              ? "bg-sky-500/12 text-sky-700 dark:text-sky-300"
                              : "bg-muted text-muted-foreground"
                          )}
                        >
                          {isPending ? <Clock className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                          {r.status}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-muted-foreground">
                          {r.voucher_code}
                        </span>
                      </div>
                      <h3 className="font-display font-extrabold text-sm sm:text-base text-foreground truncate">
                        {r.reward_catalog?.title || "Partner Reward"}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {r.reward_catalog?.partner_name || "Partner"} · {r.points_spent} pts
                        {isPending && r.expires_at
                          ? ` · Expires ${formatDistanceToNow(new Date(r.expires_at), { addSuffix: true })}`
                          : ""}
                      </p>
                    </div>

                    {isPending && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openQrVoucher(r)}
                        className="rounded-full h-10 px-4 font-display font-bold text-xs shrink-0"
                      >
                        <QrCode className="h-4 w-4 mr-1.5" />
                        Show QR
                      </Button>
                    )}
                  </div>
                );
              })}
              <ListPagination
                page={voucherPage}
                pageSize={10}
                totalItems={redemptions.length}
                onPageChange={setVoucherPage}
                scrollTargetRef={voucherListRef}
              />
              </>
            )}
          </section>
        )}

        {/* ============ TAB 3: BADGES & ACHIEVEMENTS ============ */}
        {activeTab === "badges" && (
          <section className="space-y-4">
            {/* Collection summary */}
            <div className="flutter-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-11 w-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Trophy className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display font-extrabold text-base text-foreground leading-tight">Badge Collection</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {userId
                        ? `${unlockedBadgeCount} of ${achievements.length} unlocked`
                        : "Sign in to track your badge progress"}
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-display font-extrabold tabular-nums shrink-0">
                  {achievements.length > 0 ? Math.round((unlockedBadgeCount / achievements.length) * 100) : 0}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[hsl(var(--surface-2))] overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${achievements.length > 0 ? Math.round((unlockedBadgeCount / achievements.length) * 100) : 0}%` }}
                />
              </div>
            </div>

            {achievements.length === 0 ? (
              <div className="flutter-card px-6 py-10 text-center space-y-3">
                <div className="h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
                  <Award className="h-6 w-6" />
                </div>
                <p className="font-display font-bold text-sm text-foreground">No badges yet</p>
                <p className="text-xs text-muted-foreground">Badges appear here as you log verified donations.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {achievements.map((a) => {
                  const unlocked = !!userId && isBadgeUnlocked(a);
                  const IconComp = ACHIEVEMENT_ICONS[a.icon_name] || Award;
                  const current = a.requirement_type === "donations" ? totalDonations : points.lifetime_points;
                  const pct = userId ? Math.min(100, Math.round((current / Math.max(1, a.requirement_value)) * 100)) : 0;
                  const unit = a.requirement_type === "donations" ? "donations" : "pts";
                  return (
                    <div key={a.id} className="flutter-card p-4 flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div
                          className={cn(
                            "h-12 w-12 rounded-full flex items-center justify-center shrink-0",
                            unlocked
                              ? "bg-primary text-white"
                              : "bg-[hsl(var(--surface-2))] text-muted-foreground"
                          )}
                        >
                          <IconComp className="h-5 w-5" />
                        </div>
                        {unlocked ? (
                          <button
                            type="button"
                            onClick={() => setShareBadge({ title: a.title, description: a.description, icon_name: a.icon_name })}
                            aria-label={`Share ${a.title} badge`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-primary/10 text-primary text-[10px] font-display font-bold uppercase tracking-wide active:scale-95 transition-transform"
                          >
                            <Share2 className="h-3 w-3" />
                            Share
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-muted text-muted-foreground text-[10px] font-display font-bold uppercase tracking-wide">
                            <Lock className="h-3 w-3" />
                            Locked
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-display font-extrabold text-sm text-foreground leading-snug break-words">
                          {a.title}
                        </p>
                        {a.description && (
                          <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed line-clamp-2">
                            {a.description}
                          </p>
                        )}
                      </div>
                      <div className="mt-auto space-y-1.5">
                        <div className="h-1.5 w-full rounded-full bg-[hsl(var(--surface-2))] overflow-hidden">
                          <div
                            className={cn("h-full rounded-full transition-[width] duration-300", unlocked ? "bg-primary" : "bg-primary/50")}
                            style={{ width: `${unlocked ? 100 : pct}%` }}
                          />
                        </div>
                        <p className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                          {unlocked
                            ? a.requirement_value + " " + (a.requirement_type === "donations" && a.requirement_value === 1 ? "donation" : unit)
                            : userId
                            ? Math.min(current, a.requirement_value).toLocaleString() + " / " + a.requirement_value.toLocaleString() + " " + unit
                            : a.requirement_value + " " + (a.requirement_type === "donations" && a.requirement_value === 1 ? "donation" : unit)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {userId && (
              <div className="flutter-card p-5">
                <DonorMilestones
                  donorId={userId}
                  totalDonations={totalDonations}
                  currentPoints={points.total_points}
                  lifetimePoints={points.lifetime_points}
                />
              </div>
            )}
          </section>
        )}

        {/* ============ TAB 4: POINTS HISTORY ============ */}
        {activeTab === "history" && (
          <section>
            {userId ? (
              <PointsHistoryPanel userId={userId} />
            ) : (
              <div className="rounded-[24px] bg-card border border-black/[0.06] dark:border-white/[0.08] p-8 text-center space-y-3">
                <History className="h-8 w-8 text-primary mx-auto" />
                <p className="font-display font-bold text-sm text-foreground">
                  Sign in to view your points history
                </p>
                <Button type="button" onClick={() => navigate("/auth")} className="rounded-full h-10 px-5 font-display font-bold text-xs">
                  Sign In
                </Button>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Voucher QR Scanner Dialog */}
      <Dialog open={qrDialogOpen} onOpenChange={setQrDialogOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-[360px] rounded-[28px] p-5">
          <DialogHeader>
            <DialogTitle className="font-display font-extrabold text-lg text-center">
              {selectedRedemption?.reward_catalog?.title || "Reward Voucher"}
            </DialogTitle>
            <DialogDescription className="text-xs text-center">
              Show this QR code to {selectedRedemption?.reward_catalog?.partner_name || "the merchant"} to redeem
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-[22px] bg-white border border-black/[0.08] p-4 flex flex-col items-center">
            {qrCodeUrl && (
              <img src={qrCodeUrl} alt="Voucher QR Code" className="w-52 h-52 object-contain" />
            )}
            <p className="font-mono font-bold text-xs tracking-[0.16em] text-slate-900 mt-2">
              {selectedRedemption?.voucher_code}
            </p>
          </div>

          {selectedRedemption?.status === "pending" && (
            <Button
              type="button"
              variant="outline"
              disabled={deletingId === selectedRedemption.id}
              onClick={() => handleCancelVoucher(selectedRedemption)}
              className="w-full h-11 rounded-full text-xs font-bold text-destructive border-destructive/30 hover:bg-destructive/10"
            >
              {deletingId === selectedRedemption.id ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
              ) : (
                <Trash2 className="h-4 w-4 mr-1.5" />
              )}
              Cancel Voucher &amp; Refund Points
            </Button>
          )}
        </DialogContent>
      </Dialog>

            <BadgeStoryShareDialog
        open={!!shareBadge}
        onOpenChange={(o) => !o && setShareBadge(null)}
        badge={shareBadge}
        donorName={profile?.full_name}
        bloodGroup={profile?.blood_group}
        donations={totalDonations}
      />

<BottomNav />
    </div>
  );
};

export default Rewards;
