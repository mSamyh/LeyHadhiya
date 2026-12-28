import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  MapPin, Phone, Calendar, Edit, Save, X, Check, Clock, Droplet, Heart,
  ChevronRight, MessageCircle, Sparkles, Activity, Award, Share2, ShieldCheck,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { LocationSelector } from "./LocationSelector";
import { TopDonorBadge, getTopDonorRank } from "./TopDonorBadge";
import { FounderBadge, isFounderProfile } from "./FounderBadge";
import { format, formatDistanceToNow } from "date-fns";
import { getCooldownInfo, getDonorDisplayStatus, formatDateShort } from "@/lib/donorCooldown";

interface Donor {
  id: string;
  full_name: string;
  phone: string;
  blood_group: string;
  district: string;
  address: string | null;
  avatar_url: string | null;
  availability_status: string;
  available_date: string | null;
  last_donation_date: string | null;
  donation_count?: number;
  source?: string;
  is_registered?: boolean;
  title?: string | null;
  title_color?: string | null;
  bio?: string | null;
  reserved_until?: string | null;
  status_note?: string | null;
  is_founder?: boolean;
  unavailable_reason?: string | null;
}

interface DonorProfileDialogProps {
  donor: Donor;
  isOpen: boolean;
  onClose: () => void;
  topDonors?: any[];
  onUpdate?: () => void;
}

export const DonorProfileDialog = ({ donor, isOpen, onClose, topDonors = [], onUpdate }: DonorProfileDialogProps) => {
  const [donationHistory, setDonationHistory] = useState<any[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editedDonor, setEditedDonor] = useState(donor);
  const [selectedAtoll, setSelectedAtoll] = useState("");
  const [selectedIsland, setSelectedIsland] = useState("");
  const [isOwnProfile, setIsOwnProfile] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();
  const contentRef = useRef<HTMLDivElement>(null);

  // Always open at the top so the avatar/header is never clipped on mobile.
  useEffect(() => {
    if (!isOpen) return;
    const reset = () => { if (contentRef.current) contentRef.current.scrollTop = 0; };
    reset();
    const raf = requestAnimationFrame(reset);
    const t = setTimeout(reset, 120);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [isOpen, donor.id, isEditing]);

  useEffect(() => {
    if (isOpen) {
      setEditedDonor(donor);
      setIsEditing(false);

      if (donor.district && donor.district.includes(' - ')) {
        const [atoll, island] = donor.district.split(' - ');
        setSelectedAtoll(atoll);
        setSelectedIsland(island);
      }

      checkOwnProfile();
      checkAdmin();
    }
  }, [isOpen, donor]);

  const checkOwnProfile = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setIsOwnProfile(false); return; }
    const own = user.id === donor.id;
    setIsOwnProfile(own);
    if (own) {
      fetchDonationHistory();
    } else {
      setDonationHistory([]);
    }
  };

  const fetchDonationHistory = async () => {
    if (donor.source === 'profile') {
      const { data } = await supabase
        .from("donation_history")
        .select("*")
        .eq("donor_id", donor.id)
        .order("donation_date", { ascending: false })
        .limit(5);
      setDonationHistory(data || []);
    } else {
      const { data } = await supabase
        .from("donor_directory_history")
        .select("*")
        .eq("donor_id", donor.id)
        .order("donation_date", { ascending: false })
        .limit(5);
      setDonationHistory(data || []);
    }
  };

  const checkAdmin = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .single();
    setIsAdmin(!!data);
  };

  const status = donor.availability_status || 'available';
  const displayStatus = getDonorDisplayStatus(donor);
  const cooldown = getCooldownInfo(donor);
  const isCooldown = displayStatus === 'cooldown';

  const statusGradient = {
    available: 'from-emerald-400 via-success to-teal-500',
    reserved: 'from-amber-400 via-warning to-orange-500',
    available_soon: 'from-amber-400 via-warning to-orange-500',
    unavailable: 'from-rose-400 via-destructive to-red-500',
  }[status] || 'from-rose-400 via-destructive to-red-500';

  const statusDot = {
    available: 'bg-success',
    reserved: 'bg-warning',
    available_soon: 'bg-warning',
    unavailable: 'bg-destructive',
  }[status] || 'bg-destructive';

  const getStatusText = () => {
    if (displayStatus === 'cooldown') {
      const days = cooldown.daysLeft;
      const eligible = cooldown.eligibleDate ? ` · eligible ${formatDateShort(cooldown.eligibleDate)}` : '';
      return `Cooldown · ${days} day${days === 1 ? '' : 's'} left${eligible}`;
    }
    if (displayStatus === 'available') return 'Available to donate';
    if (displayStatus === 'unavailable') return 'Currently unavailable';
    if (status === 'reserved' && donor.reserved_until) {
      return `Reserved for ${new Date(donor.reserved_until + (donor.reserved_until.length === 10 ? 'T00:00:00' : '')).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`;
    }
    if (displayStatus === 'reserved') return 'Reserved';
    return 'Currently unavailable';
  };

  const isFirstTimeDonor = !donor.last_donation_date && donationHistory.length === 0;
  const totalDonations = donor.donation_count || 0;
  const livesSaved = totalDonations;
  const rank = getTopDonorRank(donor.id, topDonors);

  const handleSaveProfile = async () => {
    if (!donor.source || donor.source !== 'profile') {
      toast({ variant: "destructive", title: "Cannot edit", description: "Can only edit registered users" });
      return;
    }
    const updateData: any = {
      full_name: editedDonor.full_name,
      phone: editedDonor.phone,
      blood_group: editedDonor.blood_group,
      availability_status: editedDonor.availability_status,
    };
    if (selectedAtoll && selectedIsland) {
      updateData.atoll = selectedAtoll;
      updateData.island = selectedIsland;
      updateData.district = `${selectedAtoll} - ${selectedIsland}`;
    }
    const { error } = await supabase.from("profiles").update(updateData).eq("id", donor.id);
    if (error) {
      toast({ variant: "destructive", title: "Update failed", description: error.message });
    } else {
      toast({ title: "Profile updated", description: "Donor profile has been updated successfully" });
      setIsEditing(false);
      onUpdate?.();
      onClose();
    }
  };

  const handleCancelEdit = () => { setEditedDonor(donor); setIsEditing(false); };
  const handleCall = () => { window.location.href = `tel:${donor.phone}`; };
  const handleSMS = () => { window.location.href = `sms:${donor.phone}`; };
  const handleWhatsApp = () => {
    const phone = donor.phone.replace(/\D/g, "");
    window.open(`https://wa.me/${phone.startsWith("960") ? phone : "960" + phone}`, "_blank");
  };

  const hasPhone = Boolean(donor.phone && String(donor.phone).trim());
  const [islandName, atollName] = (() => {
    if (!donor.district) return ["", ""];
    if (donor.district.includes(" - ")) {
      const [a, i] = donor.district.split(" - ");
      return [i, a];
    }
    return [donor.district, ""];
  })();
  const ringColor =
    displayStatus === "available" ? "ring-emerald-500" : displayStatus === "unavailable" ? "ring-primary" : "ring-amber-500";
  const statusPill =
    displayStatus === "available"
      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
      : displayStatus === "unavailable"
      ? "bg-primary/10 text-primary"
      : "bg-amber-500/14 text-amber-700 dark:text-amber-300";
  const badgeDot =
    displayStatus === "available" ? "bg-emerald-500" : displayStatus === "unavailable" ? "bg-destructive" : "bg-amber-500";

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent
        ref={contentRef}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="w-[calc(100vw-1.5rem)] max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain bg-background border-black/[0.06] dark:border-white/[0.08] p-0 gap-0 rounded-[26px] shadow-none [&>button.absolute]:hidden"
      >
        <DialogTitle className="sr-only">Donor Profile</DialogTitle>

        {/* Header */}
        <div className="sticky top-0 z-20 bg-background/95 backdrop-blur-md border-b border-black/[0.05] dark:border-white/[0.06] px-2.5 py-1.5 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-full hover:bg-muted/60 active:scale-95 transition-colors flex items-center justify-center"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
          <span className="font-display font-bold text-sm text-foreground">Donor Profile</span>
          {isAdmin && donor.source === "profile" && !isEditing ? (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="h-9 px-3 rounded-full text-xs font-display font-bold text-primary hover:bg-primary/10 transition-colors inline-flex items-center gap-1"
            >
              <Edit className="h-3.5 w-3.5" />
              Edit
            </button>
          ) : (
            <div className="w-9" />
          )}
        </div>

        <div className="px-4 pt-3.5 pb-4 space-y-3">
          {/* Identity */}
          <div className="flex flex-col items-center text-center">
            <div className="relative">
              <div className={"rounded-full p-[2px] ring-2 ring-offset-2 ring-offset-background " + ringColor}>
                <Avatar className="h-16 w-16 rounded-full">
                  <AvatarImage src={donor.avatar_url || undefined} className="object-cover rounded-full" />
                  <AvatarFallback className="text-2xl bg-primary/10 text-primary font-display font-extrabold rounded-full">
                    {donor.full_name?.charAt(0)}
                  </AvatarFallback>
                </Avatar>
              </div>
              <span
                className={"absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full ring-2 ring-background flex items-center justify-center " + badgeDot}
                aria-hidden
              >
                {displayStatus === "available" && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3.5} />}
                {(displayStatus === "reserved" || displayStatus === "cooldown") && <Clock className="h-2.5 w-2.5 text-white" strokeWidth={3.5} />}
                {displayStatus === "unavailable" && <X className="h-2.5 w-2.5 text-white" strokeWidth={3.5} />}
              </span>
              {isFounderProfile(donor) && (
                <FounderBadge variant="avatar-pill" className="absolute -bottom-2 left-1/2 -translate-x-1/2" />
              )}
            </div>

            <div className={(isFounderProfile(donor) ? "mt-4 " : "mt-2.5 ") + "flex items-center justify-center gap-1.5 flex-wrap"}>
              <h2 className="font-display font-extrabold text-lg text-foreground leading-tight">{donor.full_name}</h2>
            </div>
            {donor.title && !isFounderProfile(donor) && (
              <span
                className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-display font-bold"
                style={{
                  backgroundColor: donor.title_color ? donor.title_color + "22" : "hsl(var(--primary) / 0.12)",
                  color: donor.title_color || "hsl(var(--primary))",
                }}
              >
                {donor.title}
              </span>
            )}

            {/* Pills: blood group, availability, location */}
            <div className="mt-2 flex items-center justify-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary text-white text-[11px] font-display font-extrabold tabular-nums">
                <Droplet className="h-3 w-3 fill-white/30" />
                {donor.blood_group}
              </span>
              <span className={"inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-display font-bold " + statusPill}>
                <span className={"h-1.5 w-1.5 rounded-full " + badgeDot} />
                {getStatusText()}
              </span>
              {islandName && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[hsl(var(--surface-2))] text-foreground text-[11px] font-semibold">
                  <MapPin className="h-3 w-3 text-muted-foreground" />
                  {islandName}{atollName ? " · " + atollName : ""}
                </span>
              )}
              {rank > 0 && rank <= 3 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 text-[11px] font-display font-bold">
                  <Award className="h-3 w-3" />
                  Top #{rank} Donor
                </span>
              )}
            </div>

            {(status === "unavailable" || status === "reserved") && donor.status_note && (
              <p className="mt-2 text-[11px] text-muted-foreground bg-[hsl(var(--surface-2))] rounded-xl px-3 py-1.5 max-w-full line-clamp-2">
                {donor.status_note}
              </p>
            )}
            {donor.bio && <p className="mt-2 text-xs text-foreground/80 leading-snug line-clamp-2">{donor.bio}</p>}
          </div>

          {/* Donation stats */}
          {!isEditing && (
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-2 py-2.5 text-center">
                <p className="text-lg font-display font-extrabold tabular-nums text-foreground leading-none">{totalDonations}</p>
                <p className="text-[10px] font-display font-bold uppercase tracking-wider text-muted-foreground mt-1">Donations</p>
              </div>
              <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-2 py-2.5 text-center">
                <p className="text-lg font-display font-extrabold tabular-nums text-primary leading-none">{donor.blood_group}</p>
                <p className="text-[10px] font-display font-bold uppercase tracking-wider text-muted-foreground mt-1">Blood Type</p>
              </div>
              <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-2 py-2.5 text-center">
                <p className="text-lg font-display font-extrabold tabular-nums text-foreground leading-none">
                  {donor.last_donation_date ? format(new Date(donor.last_donation_date), "MMM yy") : "—"}
                </p>
                <p className="text-[10px] font-display font-bold uppercase tracking-wider text-muted-foreground mt-1">Last Donation</p>
              </div>
            </div>
          )}

          {/* Actions */}
          {!isEditing && (
            hasPhone ? (
              <div className="grid grid-cols-3 gap-2">
                <Button onClick={handleCall} className="rounded-full h-10 font-display font-bold">
                  <Phone className="h-4 w-4 mr-1.5" />
                  Call
                </Button>
                <Button onClick={handleSMS} variant="secondary" className="rounded-full h-10 font-display font-bold">
                  <MessageCircle className="h-4 w-4 mr-1.5" />
                  SMS
                </Button>
                <Button onClick={handleWhatsApp} variant="outline" className="rounded-full h-10 font-display font-bold border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10">
                  <Share2 className="h-4 w-4 mr-1.5" />
                  Chat
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-3.5 py-2 flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
                  <p className="text-[11px] text-muted-foreground leading-snug">
                    Donor contact details are private. Post a blood request and compatible donors nearby are alerted by SMS.
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate("/request-blood?blood_group=" + encodeURIComponent(donor.blood_group || ""));
                  }}
                  className="w-full rounded-full h-10 font-display font-bold"
                >
                  <Droplet className="h-4 w-4 mr-1.5" />
                  Request {donor.blood_group} Blood
                </Button>
              </div>
            )
          )}

          {/* Edit form */}
          {isEditing && (
            <Card className="rounded-2xl border-border/50">
              <CardContent className="p-4 space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs">Full Name</Label>
                  <Input value={editedDonor.full_name} onChange={(e) => setEditedDonor({ ...editedDonor, full_name: e.target.value })} className="h-10 rounded-xl" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Blood Group</Label>
                    <Select value={editedDonor.blood_group} onValueChange={(v) => setEditedDonor({ ...editedDonor, blood_group: v })}>
                      <SelectTrigger className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((g) => (
                          <SelectItem key={g} value={g}>{g}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Phone</Label>
                    <Input value={editedDonor.phone} onChange={(e) => setEditedDonor({ ...editedDonor, phone: e.target.value })} className="h-10 rounded-xl" />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Location</Label>
                  <LocationSelector
                    selectedAtoll={selectedAtoll}
                    selectedIsland={selectedIsland}
                    onAtollChange={setSelectedAtoll}
                    onIslandChange={setSelectedIsland}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Availability Status</Label>
                  <Select value={editedDonor.availability_status} onValueChange={(v) => setEditedDonor({ ...editedDonor, availability_status: v })}>
                    <SelectTrigger className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="available">Available</SelectItem>
                      <SelectItem value="unavailable">Unavailable</SelectItem>
                      <SelectItem value="reserved">Reserved</SelectItem>
                      <SelectItem value="available_soon">Available Soon</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex gap-2 pt-2">
                  <Button variant="outline" size="sm" onClick={handleCancelEdit} className="flex-1 rounded-xl">Cancel</Button>
                  <Button size="sm" onClick={handleSaveProfile} className="flex-1 rounded-xl">
                    <Save className="h-4 w-4 mr-2" />Save
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Details */}
          {!isEditing && (donor.district || donor.last_donation_date || hasPhone) && (
            <div className="rounded-[18px] border border-black/[0.06] dark:border-white/[0.08] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
              {hasPhone && (
                <a href={`tel:${donor.phone}`} className="flex items-center gap-3 px-3.5 py-2 hover:bg-muted/40 transition-colors">
                  <div className="h-8 w-8 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Phone className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-display font-bold text-muted-foreground uppercase tracking-wider">Phone</p>
                    <p className="text-sm font-semibold tabular-nums text-foreground">{donor.phone}</p>
                  </div>
                </a>
              )}
              {donor.district && (
                <div className="flex items-center gap-3 px-3.5 py-2">
                  <div className="h-8 w-8 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <MapPin className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-display font-bold text-muted-foreground uppercase tracking-wider">Location</p>
                    <p className="text-sm font-semibold text-foreground truncate">{donor.district}</p>
                  </div>
                </div>
              )}
              {donor.last_donation_date && (
                <div className="flex items-center gap-3 px-3.5 py-2">
                  <div className="h-8 w-8 rounded-full bg-sky-500/12 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                    <Calendar className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-display font-bold text-muted-foreground uppercase tracking-wider">Last Donation</p>
                    <p className="text-sm font-semibold text-foreground">
                      {format(new Date(donor.last_donation_date), "MMM d, yyyy")}
                      <span className="text-xs text-muted-foreground font-normal ml-1.5">
                        · {formatDistanceToNow(new Date(donor.last_donation_date), { addSuffix: true })}
                      </span>
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Recent donations timeline */}
          {!isEditing && isOwnProfile && donationHistory.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2 px-1">
                <h3 className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                  <div className="h-5 w-5 rounded-md bg-primary/15 flex items-center justify-center">
                    <Activity className="h-3 w-3 text-primary" />
                  </div>
                  Recent Donations
                </h3>
                <span className="text-[10px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                  Last {donationHistory.length}
                </span>
              </div>
              <div className="space-y-2">
                {donationHistory.map((d, i) => {
                  const date = new Date(d.donation_date);
                  const isLatest = i === 0;
                  return (
                    <div
                      key={d.id}
                      className={`relative flex items-stretch gap-2.5 rounded-2xl overflow-hidden border transition-[color,background-color,border-color,opacity,transform,box-shadow] hover:-translate-y-0.5 hover:shadow-md ${
                        isLatest
                          ? "border-primary/30 bg-primary/[0.06] shadow-sm"
                          : "border-border/50 bg-card"
                      }`}
                    >
                      {/* Date block */}
                      <div className={`shrink-0 w-14 flex flex-col items-center justify-center py-2 ${
                        isLatest
                          ? "bg-primary text-white"
                          : "bg-muted/60 text-foreground"
                      }`}>
                        <span className={`text-[8px] font-black uppercase tracking-widest ${isLatest ? "text-white/80" : "text-muted-foreground"}`}>
                          {date.toLocaleDateString("en-US", { month: "short" })}
                        </span>
                        <span className="text-xl font-black tabular-nums leading-none mt-0.5">
                          {date.getDate()}
                        </span>
                        <span className={`text-[8px] font-bold uppercase tracking-wider mt-1 ${isLatest ? "text-white/60" : "text-muted-foreground/60"}`}>
                          {date.toLocaleDateString("en-US", { weekday: "short" })}
                        </span>
                      </div>
                      {/* Hospital + meta */}
                      <div className="flex-1 min-w-0 py-2 pr-2 flex flex-col justify-center">
                        <p className="text-sm font-bold text-foreground leading-tight line-clamp-1">
                          {d.hospital_name}
                        </p>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className="text-[10px] font-semibold text-muted-foreground">
                            {formatDistanceToNow(date, { addSuffix: true })}
                          </span>
                          {isLatest && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[9px] font-black uppercase tracking-wider">
                              <Sparkles className="h-2 w-2" />Latest
                            </span>
                          )}
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[9px] font-black uppercase tracking-wider">
                            <Droplet className="h-2 w-2" />{d.units_donated || 1}u
                          </span>
                        </div>
                      </div>
                      {/* Lives chip */}
                      <div className="shrink-0 flex flex-col items-center justify-center px-2.5 border-l border-dashed border-border/50">
                        <Heart className="h-3 w-3 text-rose-500 fill-rose-500 mb-0.5" />
                        <span className="text-sm font-black tabular-nums leading-none text-rose-600 dark:text-rose-400">
                          {(d.units_donated || 1)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        </div>
      </DialogContent>
    </Dialog>
  );
};
