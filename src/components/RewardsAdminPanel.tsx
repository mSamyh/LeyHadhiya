import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useState, useEffect, useRef, useMemo } from "react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Edit, Trash2, Plus, Gift, Settings, Trophy, Award, Users, Upload, X, ImageIcon } from "lucide-react";
import { Search, Ticket, Sparkles } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { TierManagement } from "./TierManagement";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getUserTier } from "@/lib/tierSystem";
import { PointsAuditPanel } from "./PointsAuditPanel";
import { PagedList } from "@/components/ListPagination";

interface Reward {
  id: string;
  title: string;
  description: string | null;
  points_required: number;
  partner_name: string;
  partner_logo_url: string | null;
  category: string;
  is_active: boolean;
  terms_conditions: string | null;
}

interface Merchant {
  id: string;
  name: string;
  pin: string;
  partner_id: string | null;
  is_active: boolean;
}

interface RewardSettings {
  points_per_donation: string;
  qr_expiry_hours: string;
  rewards_enabled: string;
}

export function RewardsAdminPanel() {
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [redemptions, setRedemptions] = useState<any[]>([]);
  const [allDonorPoints, setAllDonorPoints] = useState<any[]>([]);
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [settings, setSettings] = useState<RewardSettings>({
    points_per_donation: "100",
    qr_expiry_hours: "24",
    rewards_enabled: "true",
  });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingReward, setEditingReward] = useState<Reward | null>(null);
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    points_required: 100,
    partner_name: "",
    partner_logo_url: "",
    category: "",
    is_active: true,
    terms_conditions: "",
    merchant_id: "",
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [pointsEditDialogOpen, setPointsEditDialogOpen] = useState(false);
  const [editingDonorPoints, setEditingDonorPoints] = useState<any>(null);
  const [pointsFormData, setPointsFormData] = useState({
    total_points: 0,
    lifetime_points: 0,
  });
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    destructive?: boolean;
    action: () => void;
  } | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    fetchRewardsData();
  }, []);

  const fetchRewardsData = async () => {
    // Fetch rewards
    const { data: rewardsData } = await supabase
      .from("reward_catalog")
      .select("*")
      .order("points_required");
    
    setRewards(rewardsData || []);

    // Fetch merchants
    const { data: merchantsData } = await supabase
      .from("merchant_accounts")
      .select("id, name, pin, partner_id, is_active")
      .order("name");
    
    setMerchants(merchantsData || []);

    // Fetch ALL redemptions for complete audit trail
    const { data: redemptionsData, error: redemptionsError } = await supabase
      .from("redemption_history")
      .select(`
        *,
        reward_catalog (
          title,
          partner_name
        ),
        profiles (
          full_name,
          phone
        )
      `)
      .order("created_at", { ascending: false });
    
    if (redemptionsError) {
      console.error("Error fetching redemptions:", redemptionsError);
    }
    
    setRedemptions(redemptionsData || []);

    // Fetch all donor points
    const { data: donorPointsData } = await supabase
      .from("donor_points")
      .select("*")
      .order("lifetime_points", { ascending: false });
    
    // Fetch all profiles
    const { data: profilesData } = await supabase
      .from("profiles")
      .select("id, full_name, phone, blood_group");
    
    // Fetch all donors with donation history from profiles
    const { data: donorsWithDonations } = await supabase
      .from("donation_history")
      .select("donor_id");
    
    // Fetch directory donors with linked profiles
    const { data: directoryDonors } = await supabase
      .from("donor_directory")
      .select("id, linked_profile_id")
      .not("linked_profile_id", "is", null);
    
    // Fetch directory donation history
    const { data: directoryDonations } = await supabase
      .from("donor_directory_history")
      .select("donor_id");
    
    // Create a set of unique donor IDs who have donations
    const donorIdsWithDonations = new Set(
      donorsWithDonations?.map(d => d.donor_id) || []
    );
    
    // Add linked profile IDs from directory donors who have donation history
    const directoryDonorIds = new Set(directoryDonations?.map(d => d.donor_id) || []);
    directoryDonors?.forEach(dd => {
      if (dd.linked_profile_id && directoryDonorIds.has(dd.id)) {
        donorIdsWithDonations.add(dd.linked_profile_id);
      }
    });
    
    // Fetch tier info for each donor and match with profiles
    if (profilesData) {
      const pointsMap = new Map(donorPointsData?.map(p => [p.donor_id, p]) || []);
      const profilesMap = new Map(profilesData.map(p => [p.id, p]));
      
      // Get all donors who have either points, donations, or simply exist as profiles
      const allDonorIds = new Set([
        ...(donorPointsData?.map(d => d.donor_id) || []),
        ...Array.from(donorIdsWithDonations),
        ...profilesData.map(p => p.id),
      ]);
      
      const donorsWithTiers = await Promise.all(
        Array.from(allDonorIds).map(async (donorId) => {
          const pointsRecord = pointsMap.get(donorId);
          const profile = profilesMap.get(donorId);
          
          // If no points record exists, create a default one
          const lifetimePoints = pointsRecord?.lifetime_points || 0;
          const totalPoints = pointsRecord?.total_points || 0;
          
          return {
            donor_id: donorId,
            total_points: totalPoints,
            lifetime_points: lifetimePoints,
            created_at: pointsRecord?.created_at || new Date().toISOString(),
            updated_at: pointsRecord?.updated_at || new Date().toISOString(),
            id: pointsRecord?.id || donorId,
            profiles: profile,
            // Tier is now based on CURRENT points (total_points), not lifetime
            tier: await getUserTier(totalPoints)
          };
        })
      );
      
      // Sort by current points descending (tier-relevant)
      donorsWithTiers.sort((a, b) => b.total_points - a.total_points);
      setAllDonorPoints(donorsWithTiers);
    }

    // Fetch settings
    const { data: settingsData } = await supabase
      .from("reward_settings")
      .select("*");
    
    if (settingsData) {
      const settingsObj: any = {};
      settingsData.forEach(setting => {
        settingsObj[setting.setting_key] = setting.setting_value;
      });
      setSettings(settingsObj);
    }
  };

  const openDialog = (reward?: Reward) => {
    if (reward) {
      setEditingReward(reward);
      // Find merchant linked to this reward
      const linkedMerchant = merchants.find(m => m.partner_id === reward.id);
      setFormData({
        title: reward.title,
        description: reward.description || "",
        points_required: reward.points_required,
        partner_name: reward.partner_name,
        partner_logo_url: reward.partner_logo_url || "",
        category: reward.category,
        is_active: reward.is_active,
        terms_conditions: reward.terms_conditions || "",
        merchant_id: linkedMerchant?.id || "",
      });
      setLogoPreview(reward.partner_logo_url || null);
    } else {
      setEditingReward(null);
      setFormData({
        title: "",
        description: "",
        points_required: 100,
        partner_name: "",
        partner_logo_url: "",
        category: "",
        is_active: true,
        terms_conditions: "",
        merchant_id: "",
      });
      setLogoPreview(null);
    }
    setLogoFile(null);
    setDialogOpen(true);
  };

  const handleLogoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        toast({
          variant: "destructive",
          title: "File too large",
          description: "Logo must be less than 2MB",
        });
        return;
      }
      setLogoFile(file);
      const reader = new FileReader();
      reader.onload = (e) => setLogoPreview(e.target?.result as string);
      reader.readAsDataURL(file);
    }
  };

  const uploadLogo = async (): Promise<string | null> => {
    if (!logoFile) return formData.partner_logo_url || null;

    setUploadingLogo(true);
    try {
      const fileExt = logoFile.name.split(".").pop();
      const fileName = `partner-logos/${Date.now()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(fileName, logoFile);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from("avatars")
        .getPublicUrl(fileName);

      return publicUrl;
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Upload failed",
        description: error.message,
      });
      return null;
    } finally {
      setUploadingLogo(false);
    }
  };

  const removeLogo = () => {
    setLogoFile(null);
    setLogoPreview(null);
    setFormData({ ...formData, partner_logo_url: "" });
    if (logoInputRef.current) logoInputRef.current.value = "";
  };

  const handleSave = async () => {
    if (!formData.title || !formData.partner_name || !formData.category) {
      toast({
        variant: "destructive",
        title: "Missing fields",
        description: "Please fill in all required fields",
      });
      return;
    }

    // Upload logo if new file selected
    const logoUrl = await uploadLogo();
    const { merchant_id, ...rewardData } = formData;
    const saveData = {
      ...rewardData,
      partner_logo_url: logoUrl,
    };

    let rewardId: string | null = null;

    if (editingReward) {
      const { error } = await supabase
        .from("reward_catalog")
        .update(saveData)
        .eq("id", editingReward.id);

      if (error) {
        toast({
          variant: "destructive",
          title: "Update failed",
          description: error.message,
        });
        return;
      }
      rewardId = editingReward.id;
    } else {
      const { data, error } = await supabase
        .from("reward_catalog")
        .insert(saveData)
        .select("id")
        .single();

      if (error) {
        toast({
          variant: "destructive",
          title: "Creation failed",
          description: error.message,
        });
        return;
      }
      rewardId = data.id;
    }

    // Update merchant association
    if (rewardId) {
      // First, unlink any merchants previously linked to this reward
      await supabase
        .from("merchant_accounts")
        .update({ partner_id: null })
        .eq("partner_id", rewardId);

      // Then link the selected merchant
      if (merchant_id) {
        await supabase
          .from("merchant_accounts")
          .update({ partner_id: rewardId })
          .eq("id", merchant_id);
      }
    }

    toast({ title: editingReward ? "Reward updated successfully" : "Reward created successfully" });
    setDialogOpen(false);
    fetchRewardsData();
  };

  const handleDelete = (id: string) => {
    setConfirmState({
      title: "Delete reward?",
      description: "Delete this reward? This will not affect existing redemptions.",
      confirmLabel: "Delete",
      destructive: true,
      action: () => void executeDelete(id),
    });
  };

  const executeDelete = async (id: string) => {

    const { error } = await supabase
      .from("reward_catalog")
      .delete()
      .eq("id", id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Delete failed",
        description: error.message,
      });
    } else {
      toast({ title: "Reward deleted successfully" });
      fetchRewardsData();
    }
  };

  const handleSettingUpdate = async (key: string, value: string) => {
    const { error } = await supabase
      .from("reward_settings")
      .update({ setting_value: value })
      .eq("setting_key", key);

    if (error) {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: error.message,
      });
    } else {
      toast({ title: "Setting updated successfully" });
      fetchRewardsData();
    }
  };

  const cancelRedemption = (id: string) => {
    setConfirmState({
      title: "Cancel redemption?",
      description: "Cancel this redemption? Points will be refunded to the donor.",
      confirmLabel: "Cancel & Refund",
      destructive: true,
      action: () => void executeCancelRedemption(id),
    });
  };

  const executeCancelRedemption = async (id: string) => {

    const redemption = redemptions.find(r => r.id === id);
    if (!redemption) return;

    // Update redemption status
    const { error: redemptionError } = await supabase
      .from("redemption_history")
      .update({ status: "cancelled" })
      .eq("id", id);

    if (redemptionError) {
      toast({
        variant: "destructive",
        title: "Cancel failed",
        description: redemptionError.message,
      });
      return;
    }

    // Refund points
    const { data: pointsData } = await supabase
      .from("donor_points")
      .select("total_points")
      .eq("donor_id", redemption.donor_id)
      .single();

    if (pointsData) {
      await supabase
        .from("donor_points")
        .update({ 
          total_points: pointsData.total_points + redemption.points_spent 
        })
        .eq("donor_id", redemption.donor_id);

      // Record transaction
      await supabase
        .from("points_transactions")
        .insert({
          donor_id: redemption.donor_id,
          points: redemption.points_spent,
          transaction_type: "adjusted",
          description: `Refund for cancelled redemption: ${redemption.reward_catalog.title}`,
        });
    }

    toast({ title: "Redemption cancelled and points refunded" });
    fetchRewardsData();
  };

  const runCleanup = () => {
    setConfirmState({
      title: "Run expired voucher cleanup?",
      description: "This will refund points for expired pending vouchers and delete vouchers older than 7 days.",
      confirmLabel: "Run Cleanup",
      destructive: false,
      action: () => void executeRunCleanup(),
    });
  };

  const executeRunCleanup = async () => {

    toast({ title: "Running cleanup...", description: "This may take a few moments" });

    try {
      const { data, error } = await supabase.functions.invoke("cleanup-expired-vouchers");

      if (error) throw error;

      toast({
        title: "Cleanup completed",
        description: `Expired: ${data.expired_and_refunded || 0}, Deleted: ${data.deleted_old_vouchers || 0}`,
      });

      fetchRewardsData();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Cleanup failed",
        description: error.message || "Failed to run cleanup",
      });
    }
  };

  const openPointsEditDialog = (donor: any) => {
    setEditingDonorPoints(donor);
    setPointsFormData({
      total_points: donor.total_points,
      lifetime_points: donor.lifetime_points,
    });
    setPointsEditDialogOpen(true);
  };

  const handlePointsSave = async () => {
    if (!editingDonorPoints) return;

    // Update donor_points record (we know it exists since we're editing)
    const { error } = await supabase
      .from("donor_points")
      .update({
        total_points: pointsFormData.total_points,
        lifetime_points: pointsFormData.lifetime_points,
        updated_at: new Date().toISOString(),
      })
      .eq("donor_id", editingDonorPoints.donor_id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: error.message,
      });
      return;
    }

    // Record transaction for manual adjustment
    await supabase
      .from("points_transactions")
      .insert({
        donor_id: editingDonorPoints.donor_id,
        points: pointsFormData.total_points - editingDonorPoints.total_points,
        transaction_type: "adjusted",
        description: `Manual points adjustment by admin`,
      });

    toast({ title: "Points updated successfully" });
    setPointsEditDialogOpen(false);
    fetchRewardsData();
  };


  const [activeSubTab, setActiveSubTab] = useState<"rewards" | "redemptions" | "users" | "settings" | "audit">("rewards");
  const [rewardSearch, setRewardSearch] = useState("");
  const [rewardStatusFilter, setRewardStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [rewardCatFilter, setRewardCatFilter] = useState<string>("all");
  const [redemptionSearch, setRedemptionSearch] = useState("");
  const [redemptionStatusFilter, setRedemptionStatusFilter] = useState<string>("all");
  const [userSearch, setUserSearch] = useState("");
  const [userBgFilter, setUserBgFilter] = useState<string>("all");

  const toggleRewardActive = async (reward: Reward) => {
    const next = !reward.is_active;
    const { error } = await supabase
      .from("reward_catalog")
      .update({ is_active: next })
      .eq("id", reward.id);
    if (error) {
      toast({ variant: "destructive", title: "Error", description: error.message });
      return;
    }
    setRewards((prev) => prev.map((r) => (r.id === reward.id ? { ...r, is_active: next } : r)));
    toast({ title: next ? "Reward Activated" : "Reward Deactivated" });
  };

  const rewardStats = useMemo(() => {
    const active = rewards.filter((r) => r.is_active).length;
    const pts = rewards.map((r) => r.points_required).filter((n) => typeof n === "number");
    const minPts = pts.length ? Math.min(...pts) : 0;
    const maxPts = pts.length ? Math.max(...pts) : 0;
    const categories = Array.from(new Set(rewards.map((r) => r.category).filter(Boolean))).sort();
    const verifiedRed = redemptions.filter((r) => r.status === "verified").length;
    const pendingRed = redemptions.filter((r) => r.status === "pending").length;
    return { active, total: rewards.length, inactive: rewards.length - active, minPts, maxPts, categories, verifiedRed, pendingRed };
  }, [rewards, redemptions]);

  const filteredRewards = useMemo(() => {
    const q = rewardSearch.trim().toLowerCase();
    return rewards.filter((r) => {
      if (rewardStatusFilter === "active" && !r.is_active) return false;
      if (rewardStatusFilter === "inactive" && r.is_active) return false;
      if (rewardCatFilter !== "all" && r.category !== rewardCatFilter) return false;
      if (!q) return true;
      return [r.title, r.partner_name, r.category, r.description].filter(Boolean).join(" ").toLowerCase().includes(q);
    });
  }, [rewards, rewardSearch, rewardStatusFilter, rewardCatFilter]);

  const filteredRedemptions = useMemo(() => {
    const q = redemptionSearch.trim().toLowerCase();
    return redemptions.filter((r) => {
      if (redemptionStatusFilter !== "all" && r.status !== redemptionStatusFilter) return false;
      if (!q) return true;
      return [r.profiles?.full_name, r.profiles?.phone, r.reward_catalog?.title, r.reward_catalog?.partner_name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [redemptions, redemptionSearch, redemptionStatusFilter]);

  const filteredDonorPoints = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return allDonorPoints.filter((d) => {
      if (userBgFilter !== "all" && d.profiles?.blood_group !== userBgFilter) return false;
      if (!q) return true;
      return [d.profiles?.full_name, d.profiles?.phone, d.profiles?.blood_group, d.current_tier]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [allDonorPoints, userSearch, userBgFilter]);


  const subTabs: { key: "rewards" | "redemptions" | "users" | "settings" | "audit"; label: string; count?: number }[] = [
    { key: "rewards", label: "Catalog", count: rewards.length },
    { key: "redemptions", label: "Redemptions", count: redemptions.length },
    { key: "users", label: "Donor Points", count: allDonorPoints.length },
    { key: "settings", label: "Points Rules" },
    { key: "audit", label: "Audit" },
  ];

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Active Rewards</span>
            <div className="h-8 w-8 rounded-xl bg-[#BE001C]/10 text-[#BE001C] flex items-center justify-center shrink-0">
              <Gift className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2">
            {rewardStats.active}
            <span className="text-sm font-semibold text-muted-foreground"> / {rewardStats.total}</span>
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">{rewardStats.inactive} paused</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Vouchers Redeemed</span>
            <div className="h-8 w-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Ticket className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2 text-emerald-600 dark:text-emerald-400">
            {rewardStats.verifiedRed}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">{rewardStats.pendingRed} pending verification</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Points Range</span>
            <div className="h-8 w-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Trophy className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-xl sm:text-2xl tabular-nums mt-2 truncate">
            {rewardStats.total > 0 ? `${rewardStats.minPts}–${rewardStats.maxPts}` : "—"}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">pts per reward</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Per Donation</span>
            <div className="h-8 w-8 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{settings.points_per_donation}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {settings.rewards_enabled === "true" ? "Rewards active" : "Rewards paused"} · {settings.qr_expiry_hours}h QR
          </p>
        </div>
      </div>

      {/* Segmented Sub-View Switcher */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {subTabs.map((t) => {
          const active = activeSubTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveSubTab(t.key)}
              className={cn(
                "shrink-0 min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap",
                active
                  ? "bg-[#BE001C] text-white"
                  : "bg-card text-muted-foreground border border-border/60 hover:text-foreground"
              )}
            >
              <span>{t.label}</span>
              {typeof t.count === "number" && (
                <span
                  className={cn(
                    "text-[10px] font-bold tabular-nums px-1.5 rounded-full",
                    active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
                  )}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 1. Rewards Catalog */}
      {activeSubTab === "rewards" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={rewardSearch}
                  onChange={(e) => setRewardSearch(e.target.value)}
                  placeholder="Search reward title, partner, category…"
                  className="pl-9 pr-9 h-10 rounded-xl bg-background border-border/60 text-sm"
                />
                {rewardSearch && (
                  <button
                    type="button"
                    onClick={() => setRewardSearch("")}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <Button
                onClick={() => openDialog()}
                className="rounded-xl h-10 px-4 text-xs font-semibold gap-1.5 bg-[#BE001C] hover:bg-[#A30018] text-white shrink-0"
              >
                <Plus className="h-4 w-4" />
                Add Reward
              </Button>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { key: "all", label: "All", count: rewardStats.total },
                    { key: "active", label: "Active", count: rewardStats.active },
                    { key: "inactive", label: "Paused", count: rewardStats.inactive },
                  ] as const
                ).map((c) => {
                  const active = rewardStatusFilter === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setRewardStatusFilter(c.key)}
                      className={cn(
                        "shrink-0 min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors whitespace-nowrap",
                        active
                          ? "bg-[#BE001C] text-white"
                          : "bg-background text-muted-foreground border border-border/60 hover:text-foreground"
                      )}
                    >
                      <span>{c.label}</span>
                      <span
                        className={cn(
                          "text-[10px] font-bold tabular-nums px-1.5 rounded-full",
                          active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
                        )}
                      >
                        {c.count}
                      </span>
                    </button>
                  );
                })}
              </div>
              <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                Showing <strong className="text-foreground">{filteredRewards.length}</strong> of {rewards.length}
              </span>
            </div>

            {rewardStats.categories.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setRewardCatFilter("all")}
                  className={cn(
                    "shrink-0 h-8 px-3 rounded-lg text-xs font-bold transition-colors",
                    rewardCatFilter === "all"
                      ? "bg-foreground text-background"
                      : "bg-muted/60 text-muted-foreground hover:text-foreground"
                  )}
                >
                  All Categories
                </button>
                {rewardStats.categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setRewardCatFilter(cat)}
                    className={cn(
                      "shrink-0 h-8 px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap",
                      rewardCatFilter === cat
                        ? "bg-[#BE001C] text-white"
                        : "bg-muted/60 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>

          {filteredRewards.length === 0 ? (
            <div className="rounded-2xl border border-border/60 bg-card p-10 text-center">
              <Gift className="h-7 w-7 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-bold">No rewards found</p>
              <p className="text-xs text-muted-foreground mt-1">Add a new partner reward or clear your filters.</p>
            </div>
          ) : (
            <>
              {/* Mobile Cards (< md) */}
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {filteredRewards.map((reward) => (
                  <div key={reward.id} className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {reward.partner_logo_url ? (
                          <img
                            src={reward.partner_logo_url}
                            alt={reward.partner_name}
                            className="h-11 w-11 rounded-xl object-cover border border-border/60 shrink-0"
                          />
                        ) : (
                          <div className="h-11 w-11 rounded-xl bg-[#BE001C]/10 text-[#BE001C] flex items-center justify-center shrink-0">
                            <Gift className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">{reward.title}</p>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">{reward.partner_name}</p>
                          <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300 tabular-nums">
                              {reward.points_required} pts
                            </span>
                            {reward.category && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-muted text-muted-foreground">
                                {reward.category}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <Switch checked={reward.is_active} onCheckedChange={() => toggleRewardActive(reward)} />
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openDialog(reward)}
                        className="flex-1 h-9 rounded-xl text-xs font-semibold gap-1.5 border-border/60"
                      >
                        <Edit className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => handleDelete(reward.id)}
                        className="h-9 w-9 rounded-xl border-border/60 text-destructive hover:text-destructive hover:bg-destructive/10 shrink-0"
                        aria-label="Delete Reward"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table (md+) */}
              <div className="hidden md:block rounded-2xl border border-border/60 bg-card overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40 border-b border-border/60">
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider">Reward</TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider">Partner</TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider">Category</TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider">Points</TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider">Status</TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRewards.map((reward) => (
                      <TableRow key={reward.id} className="border-b border-border/50 last:border-b-0">
                        <TableCell className="py-3">
                          <div className="flex items-center gap-2.5">
                            {reward.partner_logo_url ? (
                              <img
                                src={reward.partner_logo_url}
                                alt=""
                                className="h-8 w-8 rounded-lg object-cover border border-border/60 shrink-0"
                              />
                            ) : (
                              <div className="h-8 w-8 rounded-lg bg-[#BE001C]/10 text-[#BE001C] flex items-center justify-center shrink-0">
                                <Gift className="h-4 w-4" />
                              </div>
                            )}
                            <span className="font-semibold text-sm">{reward.title}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{reward.partner_name}</TableCell>
                        <TableCell>
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-muted text-muted-foreground">
                            {reward.category || "General"}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300 tabular-nums">
                            {reward.points_required} pts
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Switch checked={reward.is_active} onCheckedChange={() => toggleRewardActive(reward)} />
                            <span
                              className={cn(
                                "text-xs font-semibold",
                                reward.is_active ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                              )}
                            >
                              {reward.is_active ? "Active" : "Off"}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button size="sm" variant="ghost" className="h-8 px-2 rounded-lg" onClick={() => openDialog(reward)}>
                              <Edit className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2 rounded-lg text-destructive hover:text-destructive hover:bg-destructive/10"
                              onClick={() => handleDelete(reward.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
      )}

      {/* 2. Redemptions History */}
      {activeSubTab === "redemptions" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
            <div className="relative max-w-md">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={redemptionSearch}
                onChange={(e) => setRedemptionSearch(e.target.value)}
                placeholder="Search donor, reward, partner…"
                className="pl-9 pr-9 h-10 rounded-xl bg-background border-border/60 text-sm"
              />
              {redemptionSearch && (
                <button
                  type="button"
                  onClick={() => setRedemptionSearch("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {[
                { key: "all", label: "All", count: redemptions.length },
                { key: "pending", label: "Pending", count: redemptions.filter((r) => r.status === "pending").length },
                { key: "verified", label: "Verified", count: redemptions.filter((r) => r.status === "verified").length },
                { key: "expired", label: "Expired", count: redemptions.filter((r) => r.status === "expired").length },
                { key: "cancelled", label: "Cancelled", count: redemptions.filter((r) => r.status === "cancelled").length },
              ].map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setRedemptionStatusFilter(c.key)}
                  className={cn(
                    "shrink-0 min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors whitespace-nowrap",
                    redemptionStatusFilter === c.key
                      ? "bg-[#BE001C] text-white"
                      : "bg-background text-muted-foreground border border-border/60 hover:text-foreground"
                  )}
                >
                  <span>{c.label}</span>
                  <span
                    className={cn(
                      "text-[10px] font-bold tabular-nums px-1.5 rounded-full",
                      redemptionStatusFilter === c.key ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
                    )}
                  >
                    {c.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <PagedList items={filteredRedemptions} pageSize={15} resetKey={`${redemptionSearch}|${redemptionStatusFilter}`}>
            {(pageRedemptions) =>
              pageRedemptions.length === 0 ? (
                <div className="rounded-2xl border border-border/60 bg-card p-10 text-center text-xs text-muted-foreground">
                  No redemptions match this filter.
                </div>
              ) : (
                <>
                  {/* Mobile Cards */}
                  <div className="grid grid-cols-1 gap-3 md:hidden">
                    {pageRedemptions.map((redemption: any) => (
                      <div key={redemption.id} className="rounded-2xl border border-border/60 bg-card p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold truncate">{redemption.reward_catalog?.title || "Reward"}</p>
                            <p className="text-xs text-muted-foreground truncate">{redemption.profiles?.full_name || "Donor"}</p>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase",
                              redemption.status === "verified"
                                ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                : redemption.status === "pending"
                                  ? "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                                  : "bg-muted text-muted-foreground"
                            )}
                          >
                            {redemption.status}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span className="font-bold text-[#BE001C] tabular-nums">{redemption.points_spent} pts</span>
                          <span>{new Date(redemption.created_at).toLocaleDateString()}</span>
                        </div>
                        {redemption.status === "pending" && (
                          <div className="pt-2 border-t border-border/50">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => cancelRedemption(redemption.id)}
                              className="w-full h-8 rounded-xl text-xs font-semibold text-destructive border-destructive/30"
                            >
                              Cancel Voucher
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden md:block rounded-2xl border border-border/60 bg-card overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/40 hover:bg-muted/40 border-b border-border/60">
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider">Date</TableHead>
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider">Donor</TableHead>
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider">Reward</TableHead>
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider">Points</TableHead>
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider">Status</TableHead>
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pageRedemptions.map((redemption: any) => (
                          <TableRow key={redemption.id} className="border-b border-border/50 last:border-b-0">
                            <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                              {new Date(redemption.created_at).toLocaleDateString()}
                            </TableCell>
                            <TableCell>
                              <p className="text-sm font-semibold">{redemption.profiles?.full_name || "Donor"}</p>
                              <p className="text-[11px] text-muted-foreground">{redemption.profiles?.phone}</p>
                            </TableCell>
                            <TableCell>
                              <p className="text-sm font-semibold">{redemption.reward_catalog?.title}</p>
                              <p className="text-[11px] text-muted-foreground">{redemption.reward_catalog?.partner_name}</p>
                            </TableCell>
                            <TableCell className="text-xs font-bold tabular-nums">{redemption.points_spent}</TableCell>
                            <TableCell>
                              <span
                                className={cn(
                                  "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase",
                                  redemption.status === "verified"
                                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                    : redemption.status === "pending"
                                      ? "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                                      : "bg-muted text-muted-foreground"
                                )}
                              >
                                {redemption.status}
                              </span>
                            </TableCell>
                            <TableCell className="text-right">
                              {redemption.status === "pending" && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 px-2.5 text-xs text-destructive hover:text-destructive"
                                  onClick={() => cancelRedemption(redemption.id)}
                                >
                                  Cancel
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )
            }
          </PagedList>
        </div>
      )}

      {/* 3. Donor Points */}
      {activeSubTab === "users" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
            <div className="relative max-w-md">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search donor name, phone, tier…"
                className="pl-9 pr-9 h-10 rounded-xl bg-background border-border/60 text-sm"
              />
              {userSearch && (
                <button
                  type="button"
                  onClick={() => setUserSearch("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setUserBgFilter("all")}
                className={cn(
                  "shrink-0 h-8 px-3 rounded-lg text-xs font-bold transition-colors",
                  userBgFilter === "all"
                    ? "bg-foreground text-background"
                    : "bg-muted/60 text-muted-foreground hover:text-foreground"
                )}
              >
                All Groups
              </button>
              {["O+", "A+", "B+", "AB+", "O-", "A-", "B-", "AB-"].map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => setUserBgFilter(bg)}
                  className={cn(
                    "shrink-0 h-8 min-w-[42px] px-2.5 rounded-lg text-xs font-bold transition-colors",
                    userBgFilter === bg
                      ? "bg-[#BE001C] text-white"
                      : "bg-muted/60 text-muted-foreground hover:text-foreground"
                  )}
                >
                  {bg}
                </button>
              ))}
            </div>
          </div>

          <PagedList items={filteredDonorPoints} pageSize={15} resetKey={`${userSearch}|${userBgFilter}`}>
            {(pageDonors) =>
              pageDonors.length === 0 ? (
                <div className="rounded-2xl border border-border/60 bg-card p-10 text-center text-xs text-muted-foreground">
                  No donor points records match.
                </div>
              ) : (
                <>
                  {/* Mobile Cards */}
                  <div className="grid grid-cols-1 gap-3 md:hidden">
                    {pageDonors.map((donor: any) => (
                      <div key={donor.id} className="rounded-2xl border border-border/60 bg-card p-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="shrink-0 h-9 w-9 rounded-xl bg-[#BE001C]/10 text-[#BE001C] font-display font-extrabold text-xs flex items-center justify-center">
                            {donor.profiles?.blood_group || "—"}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold truncate">{donor.profiles?.full_name || "Donor"}</p>
                            <p className="text-xs text-muted-foreground tabular-nums">
                              <strong className="text-foreground">{donor.total_points}</strong> pts · {donor.lifetime_points} lifetime
                            </p>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openPointsEditDialog(donor)}
                          className="h-9 px-3 rounded-xl text-xs font-semibold border-border/60 shrink-0"
                        >
                          <Edit className="h-3.5 w-3.5 mr-1" /> Edit
                        </Button>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden md:block rounded-2xl border border-border/60 bg-card overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/40 hover:bg-muted/40 border-b border-border/60">
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider">Donor</TableHead>
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider">Blood</TableHead>
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider">Current Points</TableHead>
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider">Lifetime Points</TableHead>
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider">Tier</TableHead>
                          <TableHead className="text-[11px] font-bold uppercase tracking-wider text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pageDonors.map((donor: any) => (
                          <TableRow key={donor.id} className="border-b border-border/50 last:border-b-0">
                            <TableCell className="font-semibold text-sm">{donor.profiles?.full_name || "Donor"}</TableCell>
                            <TableCell>
                              <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-[#BE001C]/10 text-[#BE001C]">
                                {donor.profiles?.blood_group || "—"}
                              </span>
                            </TableCell>
                            <TableCell className="font-bold text-sm tabular-nums">{donor.total_points}</TableCell>
                            <TableCell className="text-xs text-muted-foreground tabular-nums">{donor.lifetime_points}</TableCell>
                            <TableCell>
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-muted text-muted-foreground capitalize">
                                {donor.current_tier || "Bronze"}
                              </span>
                            </TableCell>
                            <TableCell className="text-right">
                              <Button size="sm" variant="ghost" className="h-8 px-2.5 rounded-lg text-xs" onClick={() => openPointsEditDialog(donor)}>
                                <Edit className="h-3.5 w-3.5 mr-1" /> Edit
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )
            }
          </PagedList>
        </div>
      )}

      {/* 4. Points Rules & Settings */}
      {activeSubTab === "settings" && (
        <div className="rounded-2xl border border-border/60 bg-card p-5 space-y-5">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-border/50">
            <div>
              <h3 className="font-display font-bold text-base">Rewards Program Rules</h3>
              <p className="text-xs text-muted-foreground">Configure donation points, voucher expiry, and system status</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">
                {settings.rewards_enabled === "true" ? "Enabled" : "Paused"}
              </span>
              <Switch
                checked={settings.rewards_enabled === "true"}
                onCheckedChange={(checked) => handleSettingUpdate("rewards_enabled", checked.toString())}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2 rounded-xl border border-border/60 bg-background p-4">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Points per Donation</Label>
              <div className="flex gap-2">
                <Input
                  type="number"
                  value={settings.points_per_donation}
                  onChange={(e) => setSettings({ ...settings, points_per_donation: e.target.value })}
                  className="rounded-xl border-border/60"
                />
                <Button
                  onClick={() => handleSettingUpdate("points_per_donation", settings.points_per_donation)}
                  className="rounded-xl bg-[#BE001C] hover:bg-[#A30018] text-white shrink-0"
                >
                  Save
                </Button>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-border/60 bg-background p-4">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Voucher QR Expiry (Hours)</Label>
              <div className="flex gap-2">
                <Input
                  type="number"
                  value={settings.qr_expiry_hours}
                  onChange={(e) => setSettings({ ...settings, qr_expiry_hours: e.target.value })}
                  className="rounded-xl border-border/60"
                />
                <Button
                  onClick={() => handleSettingUpdate("qr_expiry_hours", settings.qr_expiry_hours)}
                  className="rounded-xl bg-[#BE001C] hover:bg-[#A30018] text-white shrink-0"
                >
                  Save
                </Button>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border/60 bg-background p-4">
            <div>
              <p className="text-sm font-bold">Cleanup Expired Vouchers</p>
              <p className="text-xs text-muted-foreground">Refund points for unverified vouchers past their expiry window.</p>
            </div>
            <Button variant="outline" onClick={runCleanup} className="rounded-xl border-border/60 shrink-0">
              Run Cleanup
            </Button>
          </div>
        </div>
      )}

      {/* 5. Audit */}
      {activeSubTab === "audit" && <PointsAuditPanel />}


      {/* Reward Dialog - Mobile optimized with scroll */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-0">
          <DialogHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-2 flex-shrink-0">
            <DialogTitle>{editingReward ? "Edit Reward" : "Add New Reward"}</DialogTitle>
            <DialogDescription>
              Configure reward details and partner information
            </DialogDescription>
          </DialogHeader>
          
          {/* Scrollable form area */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-2">
            <div className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="title">Title *</Label>
                <Input
                  id="title"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="description">Description</Label>
                <Textarea
                  id="description"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="min-h-[80px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="partner">Partner Name *</Label>
                  <Input
                    id="partner"
                    value={formData.partner_name}
                    onChange={(e) => setFormData({ ...formData, partner_name: e.target.value })}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="points">Points Required *</Label>
                  <Input
                    id="points"
                    type="number"
                    value={formData.points_required}
                    onChange={(e) => setFormData({ ...formData, points_required: parseInt(e.target.value) })}
                  />
                </div>
              </div>
              {/* Partner Logo Upload */}
              <div className="grid gap-2">
                <Label>Partner Logo</Label>
                <div className="flex items-center gap-3">
                  {logoPreview ? (
                    <div className="relative flex-shrink-0">
                      <img 
                        src={logoPreview} 
                        alt="Partner logo" 
                        className="w-14 h-14 sm:w-16 sm:h-16 rounded-lg object-cover border"
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="destructive"
                        className="absolute -top-2 -right-2 h-5 w-5 rounded-full"
                        onClick={removeLogo}
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    </div>
                  ) : (
                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-lg border-2 border-dashed border-muted-foreground/30 flex items-center justify-center bg-muted/30 flex-shrink-0">
                      <ImageIcon className="h-5 w-5 sm:h-6 sm:w-6 text-muted-foreground/50" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleLogoSelect}
                      className="hidden"
                      id="logo-upload"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => logoInputRef.current?.click()}
                      disabled={uploadingLogo}
                    >
                      <Upload className="h-4 w-4 mr-2" />
                      {logoPreview ? "Change" : "Upload"}
                    </Button>
                    <p className="text-xs text-muted-foreground mt-1">
                      Max 2MB. JPG, PNG.
                    </p>
                  </div>
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="category">Category *</Label>
                <Select
                  value={formData.category}
                  onValueChange={(value) => setFormData({ ...formData, category: value })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Healthcare">Healthcare</SelectItem>
                    <SelectItem value="Fitness">Fitness</SelectItem>
                    <SelectItem value="Restaurant">Restaurant</SelectItem>
                    <SelectItem value="Retail">Retail</SelectItem>
                    <SelectItem value="Entertainment">Entertainment</SelectItem>
                    <SelectItem value="Transportation">Transportation</SelectItem>
                    <SelectItem value="Education">Education</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {/* Merchant PIN Selector */}
              <div className="grid gap-2">
                <Label htmlFor="merchant">Merchant PIN (for verification)</Label>
                <Select
                  value={formData.merchant_id || "none"}
                  onValueChange={(value) => setFormData({ ...formData, merchant_id: value === "none" ? "" : value })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select merchant to link" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No merchant</SelectItem>
                    {merchants.filter(m => m.is_active).map((merchant) => (
                      <SelectItem key={merchant.id} value={merchant.id}>
                        {merchant.name} (PIN: {merchant.pin})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Link a merchant PIN that can verify QR codes for this reward
                </p>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="terms">Terms & Conditions</Label>
                <Textarea
                  id="terms"
                  value={formData.terms_conditions}
                  onChange={(e) => setFormData({ ...formData, terms_conditions: e.target.value })}
                  className="min-h-[80px]"
                />
              </div>
              <div className="flex items-center space-x-2">
                <Switch
                  checked={formData.is_active}
                  onCheckedChange={(checked) => setFormData({ ...formData, is_active: checked })}
                />
                <Label>Active</Label>
              </div>
            </div>
          </div>
          
          {/* Sticky footer with buttons */}
          <div className="flex-shrink-0 px-4 sm:px-6 py-4 border-t bg-background">
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button variant="outline" onClick={() => setDialogOpen(false)} className="w-full sm:w-auto">
                Cancel
              </Button>
              <Button onClick={handleSave} disabled={uploadingLogo} className="w-full sm:w-auto">
                {uploadingLogo ? "Uploading..." : "Save Reward"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Points Edit Dialog */}
      <Dialog open={pointsEditDialogOpen} onOpenChange={setPointsEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Points - {editingDonorPoints?.profiles?.full_name}</DialogTitle>
            <DialogDescription>
              Manually adjust donor's reward points. This will create a transaction record.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="total_points">Current Points</Label>
              <Input
                id="total_points"
                type="number"
                value={pointsFormData.total_points}
                onChange={(e) => setPointsFormData({ ...pointsFormData, total_points: parseInt(e.target.value) || 0 })}
              />
              <p className="text-xs text-muted-foreground">
                Points available for redemption
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lifetime_points">Lifetime Points</Label>
              <Input
                id="lifetime_points"
                type="number"
                value={pointsFormData.lifetime_points}
                onChange={(e) => setPointsFormData({ ...pointsFormData, lifetime_points: parseInt(e.target.value) || 0 })}
              />
              <p className="text-xs text-muted-foreground">
                Total points earned (affects tier status)
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPointsEditDialogOpen(false)}>Cancel</Button>
            <Button onClick={handlePointsSave}>Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!confirmState}
        onOpenChange={(open) => !open && setConfirmState(null)}
        title={confirmState?.title ?? ""}
        description={confirmState?.description ?? ""}
        confirmLabel={confirmState?.confirmLabel ?? "Confirm"}
        destructive={confirmState?.destructive ?? true}
        onConfirm={() => { if (confirmState) { const fn = confirmState.action; setConfirmState(null); fn(); } }}
      />
    </div>
  );
}