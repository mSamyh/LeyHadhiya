import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Trophy, Target, Flame, Award, Star, Heart, Zap, Crown, Medal, Sparkles, Share2, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface DonorMilestonesProps {
  donorId: string;
  totalDonations: number;
  currentPoints: number;
  lifetimePoints: number;
}

interface Achievement {
  id: string;
  title: string;
  description: string;
  icon_name: string;
  color: string;
  requirement_type: "donations" | "points";
  requirement_value: number;
  is_active: boolean;
  sort_order: number;
}

interface ProcessedAchievement extends Achievement {
  unlocked: boolean;
  icon: React.ReactNode;
}

const iconMap: { [key: string]: React.ComponentType<{ className?: string }> } = {
  Heart, Star, Award, Trophy, Crown, Zap, Target, Medal, Sparkles, Flame
};

export function DonorMilestones({ donorId, totalDonations, currentPoints, lifetimePoints }: DonorMilestonesProps) {
  const [donationStreak, setDonationStreak] = useState(0);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [selectedBadge, setSelectedBadge] = useState<ProcessedAchievement | null>(null);
  const [donorName, setDonorName] = useState("");
  const [achievements, setAchievements] = useState<ProcessedAchievement[]>([]);
  const { toast } = useToast();

  useEffect(() => {
    fetchDonationStreak();
    fetchDonorName();
    fetchAchievements();
  }, [donorId, totalDonations, lifetimePoints]);

  const fetchAchievements = async () => {
    const { data } = await supabase
      .from("achievements")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    if (data) {
      const processed = data.map((a) => {
        const IconComponent = iconMap[a.icon_name] || Award;
        const reqType = a.requirement_type as "donations" | "points";
        const unlocked = reqType === "donations" 
          ? totalDonations >= a.requirement_value
          : lifetimePoints >= a.requirement_value;
        
        return {
          ...a,
          requirement_type: reqType,
          unlocked,
          icon: <IconComponent className="h-4 w-4" />
        };
      });
      setAchievements(processed);
    }
  };

  const fetchDonorName = async () => {
    const { data } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", donorId)
      .single();
    if (data) {
      setDonorName(data.full_name);
    }
  };

  const fetchDonationStreak = async () => {
    const { data } = await supabase
      .from("donation_history")
      .select("donation_date")
      .eq("donor_id", donorId)
      .order("donation_date", { ascending: false });

    if (data && data.length > 0) {
      const currentYear = new Date().getFullYear();
      const donationsThisYear = data.filter(d => 
        new Date(d.donation_date).getFullYear() === currentYear
      ).length;
      setDonationStreak(donationsThisYear);
    }
  };

  const unlockedAchievements = achievements.filter(m => m.unlocked);
  const lockedAchievements = achievements.filter(m => !m.unlocked);
  const nextAchievement = lockedAchievements[0];

  const handleShareBadge = (achievement: ProcessedAchievement) => {
    setSelectedBadge(achievement);
    setShareDialogOpen(true);
  };

  const generateShareText = (achievement: ProcessedAchievement) => {
    return `🎉 I just earned the "${achievement.title}" badge! ${achievement.description}. Join me in saving lives! 💉❤️ #BloodDonation #SaveLives`;
  };

  const shareToWhatsApp = () => {
    if (!selectedBadge) return;
    const text = generateShareText(selectedBadge);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };

  const shareToTwitter = () => {
    if (!selectedBadge) return;
    const text = generateShareText(selectedBadge);
    window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`, '_blank');
  };

  const handleNativeShare = async () => {
    if (!selectedBadge) return;
    const text = generateShareText(selectedBadge);
    
    if (navigator.share) {
      try {
        await navigator.share({ title: `${selectedBadge.title} Badge`, text });
      } catch (error) {
        if ((error as Error).name !== 'AbortError') {
          await navigator.clipboard.writeText(text);
          toast({ title: "Copied to clipboard!" });
        }
      }
    } else {
      await navigator.clipboard.writeText(text);
      toast({ title: "Copied to clipboard!" });
    }
  };

  const getProgressValue = () => {
    if (!nextAchievement) return 100;
    const current = nextAchievement.requirement_type === "donations" ? totalDonations : lifetimePoints;
    return Math.min((current / nextAchievement.requirement_value) * 100, 100);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-full bg-amber-500/12 flex items-center justify-center shrink-0">
            <Flame className="h-5 w-5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="min-w-0">
            <p className="font-display font-extrabold text-sm text-foreground leading-tight">This Year</p>
            <p className="text-[11px] text-muted-foreground">Donations logged in {new Date().getFullYear()}</p>
          </div>
        </div>
        <span className="text-2xl font-display font-extrabold tabular-nums text-foreground">{donationStreak}</span>
      </div>

      {nextAchievement ? (
        <div className="rounded-2xl bg-[hsl(var(--surface-2))] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-full bg-card border border-black/[0.06] dark:border-white/[0.08] text-primary flex items-center justify-center shrink-0">
                <Target className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-display font-bold uppercase tracking-wider text-muted-foreground">Next badge</p>
                <p className="text-sm font-display font-bold text-foreground truncate">{nextAchievement.title}</p>
              </div>
            </div>
            <span className="text-xs font-display font-bold tabular-nums text-muted-foreground shrink-0">
              {nextAchievement.requirement_type === "donations" ? totalDonations : lifetimePoints}/{nextAchievement.requirement_value}
            </span>
          </div>
          {nextAchievement.description && (
            <p className="text-xs text-muted-foreground leading-relaxed">{nextAchievement.description}</p>
          )}
          <div className="h-2 w-full rounded-full bg-card overflow-hidden">
            <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${getProgressValue()}%` }} />
          </div>
        </div>
      ) : achievements.length > 0 ? (
        <div className="rounded-2xl bg-emerald-500/10 p-4 flex items-center gap-3">
          <Trophy className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <p className="text-sm font-display font-bold text-foreground">All badges unlocked — thank you for every donation.</p>
        </div>
      ) : null}
    </div>
  );
}
