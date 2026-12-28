import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ChevronLeft,
  ChevronRight,
  Phone,
  MessageCircle,
  MapPin,
  Droplet,
  Award,
  Sparkles,
} from "lucide-react";
import { DonorProfileDialog } from "./DonorProfileDialog";
import { TopDonorBadge, getTopDonorRank } from "./TopDonorBadge";
import { FounderBadge, isFounderProfile } from "./FounderBadge";
import { cn } from "@/lib/utils";
import { getCooldownInfo, getDonorDisplayStatus } from "@/lib/donorCooldown";

interface Donor {
  id: string;
  full_name: string;
  phone: string;
  blood_group: string;
  district: string | null;
  address: string | null;
  atoll?: string | null;
  island?: string | null;
  is_available: boolean;
  avatar_url: string | null;
  availability_status: string;
  available_date: string | null;
  last_donation_date: string | null;
  donation_count?: number;
  source?: string;
  is_registered?: boolean;
  title?: string | null;
  reserved_until?: string | null;
  status_note?: string | null;
  unavailable_reason?: string | null;
}

interface DonorTableProps {
  bloodGroupFilter?: string;
  searchTerm?: string;
  atollFilter?: string;
  islandFilter?: string;
  statusFilter?: string;
}

const ITEMS_PER_PAGE = 12;

export const DonorTable = ({
  bloodGroupFilter = "all",
  searchTerm = "",
  atollFilter = "all",
  islandFilter = "all",
  statusFilter = "all",
}: DonorTableProps) => {
  const [donors, setDonors] = useState<Donor[]>([]);
  const [filteredDonors, setFilteredDonors] = useState<Donor[]>([]);
  const [paginatedDonors, setPaginatedDonors] = useState<Donor[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDonor, setSelectedDonor] = useState<Donor | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    let isMounted = true;

    const loadDonors = async () => {
      try {
        const { data, error } = await (supabase.rpc as any)("get_public_donors");
        if (error) throw error;
        if (!isMounted) return;

        const allDonors: Donor[] = ((data || []) as any[]).map((d) => ({
          id: d.id,
          full_name: d.full_name,
          phone: d.phone || "",
          blood_group: d.blood_group,
          district: d.district ?? null,
          address: d.address ?? null,
          atoll: d.atoll ?? null,
          island: d.island ?? null,
          is_available: Boolean(d.is_available),
          avatar_url: d.avatar_url ?? null,
          availability_status: d.availability_status || "available",
          available_date: d.available_date ?? null,
          last_donation_date: d.last_donation_date ?? null,
          donation_count: Number(d.donation_count) || 0,
          source: d.source || "profile",
          is_registered: Boolean(d.is_registered),
          is_founder: Boolean(d.is_founder),
          title: d.title ?? null,
          reserved_until: d.reserved_until ?? null,
          status_note: d.status_note ?? null,
          unavailable_reason: d.unavailable_reason ?? null,
        }));

        setDonors(allDonors);
      } catch (error) {
        console.error("Error fetching donors:", error);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadDonors();
    return () => {
      isMounted = false;
    };
  }, []);

  const getEffectiveStatus = (donor: Donor): "available" | "cooldown" | "reserved" | "unavailable" =>
    getDonorDisplayStatus(donor);

  useEffect(() => {
    let result = [...donors];

    if (bloodGroupFilter !== "all") {
      result = result.filter((d) => d.blood_group === bloodGroupFilter);
    }

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      result = result.filter(
        (d) =>
          d.full_name?.toLowerCase().includes(q) ||
          d.phone?.toLowerCase().includes(q) ||
          d.blood_group?.toLowerCase().includes(q) ||
          d.atoll?.toLowerCase().includes(q) ||
          d.island?.toLowerCase().includes(q) ||
          d.district?.toLowerCase().includes(q)
      );
    }

    if (atollFilter !== "all") {
      result = result.filter((d) => (d.atoll || d.district || "").toLowerCase() === atollFilter.toLowerCase());
    }

    if (islandFilter !== "all") {
      result = result.filter((d) => (d.island || d.address || "").toLowerCase() === islandFilter.toLowerCase());
    }

    if (statusFilter !== "all") {
      result = result.filter((d) => getEffectiveStatus(d) === statusFilter);
    }

    const rank: Record<string, number> = { available: 0, cooldown: 1, reserved: 2, unavailable: 3 };
    result.sort((a, b) => {
      const diff = rank[getEffectiveStatus(a)] - rank[getEffectiveStatus(b)];
      if (diff !== 0) return diff;
      return (b.donation_count || 0) - (a.donation_count || 0);
    });

    setFilteredDonors(result);
    setCurrentPage(1);
  }, [donors, searchTerm, bloodGroupFilter, atollFilter, islandFilter, statusFilter]);

  useEffect(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    setPaginatedDonors(filteredDonors.slice(start, start + ITEMS_PER_PAGE));
  }, [filteredDonors, currentPage]);

  const topDonors = [...donors]
    .sort((a, b) => (b.donation_count || 0) - (a.donation_count || 0))
    .slice(0, 5);

  const totalPages = Math.max(1, Math.ceil(filteredDonors.length / ITEMS_PER_PAGE));

  const formatPhoneHref = (phone: string) => {
    const digits = String(phone || "").replace(/\D/g, "");
    return digits.startsWith("960") ? `+${digits}` : `+960${digits}`;
  };

  const formatWhatsAppHref = (phone: string, name: string, group: string) => {
    const digits = String(phone || "").replace(/\D/g, "");
    const intl = digits.startsWith("960") ? digits : `960${digits}`;
    const msg = encodeURIComponent(`Assalaamu Alaikum ${name}, I found your profile on LeyHadhiya and am reaching out regarding a ${group} blood need.`);
    return `https://wa.me/${intl}?text=${msg}`;
  };

  const getStatusMeta = (donor: Donor) => {
    const eff = getEffectiveStatus(donor);
    if (eff === "available") {
      return {
        dot: "bg-emerald-500 ring-emerald-500/30",
        pill: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
        label: "Available Now",
      };
    }
    if (eff === "cooldown") {
      const { daysLeft } = getCooldownInfo(donor);
      return {
        dot: "bg-amber-500 ring-amber-500/30",
        pill: "bg-amber-500/14 text-amber-700 dark:text-amber-300",
        label: daysLeft > 0 ? `Cooldown · ${daysLeft}d left` : "Cooldown",
      };
    }
    if (eff === "reserved") {
      return {
        dot: "bg-sky-500 ring-sky-500/30",
        pill: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
        label: "Reserved",
      };
    }
    return {
      dot: "bg-rose-500 ring-rose-500/30",
      pill: "bg-muted text-muted-foreground",
      label: "Unavailable",
    };
  };

  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {[...Array(6)].map((_, i) => (
          <div key={i} className="flutter-card p-4 flex items-center gap-3.5">
            <Skeleton className="h-12 w-12 rounded-2xl shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-32 rounded-lg" />
              <Skeleton className="h-3 w-24 rounded-lg" />
            </div>
            <Skeleton className="h-10 w-12 rounded-2xl" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Compact Results Bar */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-card border border-border/60 text-xs font-bold tabular-nums card-shadow">
            <Droplet className="h-3.5 w-3.5 text-primary fill-primary/20" />
            {filteredDonors.length} donors
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-semibold text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Ready
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Cooldown
          </span>
        </div>
      </div>

      {paginatedDonors.length === 0 ? (
        <div className="flutter-card p-10 text-center">
          <div className="h-14 w-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-3">
            <Droplet className="h-7 w-7" />
          </div>
          <h3 className="font-display font-bold text-base">No donors match these filters</h3>
          <p className="text-sm text-muted-foreground mt-1">Try clearing your search or selecting "All" blood groups.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {paginatedDonors.map((donor) => {
            const rank = getTopDonorRank(donor.id, topDonors);
            const status = getStatusMeta(donor);
            const locationLabel = [donor.island || donor.address, donor.atoll || donor.district].filter(Boolean).join(", ");

            return (
              <div
                key={donor.id}
                onClick={() => setSelectedDonor(donor)}
                className="flutter-card-interactive p-4 flex flex-col justify-between gap-3.5 cursor-pointer group"
              >
                <div className="flex items-start gap-3.5">
                  {/* Avatar + Glowing Status Dot */}
                  <div className="relative shrink-0">
                    <Avatar className="h-12 w-12 rounded-[18px] ring-2 ring-border/60">
                      <AvatarImage src={donor.avatar_url || undefined} className="object-cover" />
                      <AvatarFallback className="rounded-[18px] bg-primary/12 text-primary font-display font-extrabold text-base">
                        {(donor.full_name || "D").charAt(0)}
                      </AvatarFallback>
                    </Avatar>
                    <span
                      className={cn(
                        "absolute -bottom-1 -right-1 h-4 w-4 rounded-full border-2 border-card ring-2",
                        status.dot
                      )}
                    />
                    {rank > 0 && <TopDonorBadge rank={rank} className="absolute -top-2 -left-2" />}
                    {isFounderProfile(donor) && (
                      <FounderBadge variant="avatar" size="sm" className="absolute -top-1.5 -right-1.5" />
                    )}
                  </div>

                  {/* Name + Status + Location */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h4 className="font-display font-bold text-[15px] leading-snug text-foreground truncate">
                        {donor.full_name}
                      </h4>
                      {(donor.donation_count ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 text-[10.5px] font-bold tabular-nums">
                          <Award className="h-3 w-3" />
                          {donor.donation_count}x
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                      <span className={cn("inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold", status.pill)}>
                        {status.label}
                      </span>
                      {donor.title && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/8 text-primary text-[10.5px] font-semibold">
                          <Sparkles className="h-2.5 w-2.5" />
                          {donor.title}
                        </span>
                      )}
                    </div>

                    {locationLabel && (
                      <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1 truncate">
                        <MapPin className="h-3 w-3 shrink-0 text-muted-foreground/70" />
                        <span className="truncate">{locationLabel}</span>
                      </p>
                    )}
                  </div>

                  {/* Oversized Blood Group Pill */}
                  <div className="shrink-0 h-12 min-w-[52px] px-2.5 rounded-[16px] bg-primary/10 border border-primary/20 flex flex-col items-center justify-center">
                    <span className="font-display font-extrabold text-base text-primary tabular-nums leading-none">
                      {donor.blood_group}
                    </span>
                    <span className="text-[9px] font-bold uppercase tracking-wider text-primary/70 mt-0.5">
                      Type
                    </span>
                  </div>
                </div>

                {/* Status note if any */}
                {donor.status_note && (
                  <p className="text-xs text-muted-foreground bg-muted/50 rounded-xl px-3 py-1.5 line-clamp-1">
                    “{donor.status_note}”
                  </p>
                )}

                {/* Quick Actions Footer */}
                <div className="flex items-center gap-2 pt-2 border-t border-border/40">
                  {donor.phone ? (
                    <>
                      <a
                        href={`tel:${formatPhoneHref(donor.phone)}`}
                        onClick={(e) => e.stopPropagation()}
                        className="flex-1 h-9 rounded-xl bg-primary/10 hover:bg-primary hover:text-white text-primary text-xs font-bold flex items-center justify-center gap-1.5 transition-colors active:scale-95"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        Call
                      </a>
                      <a
                        href={formatWhatsAppHref(donor.phone, donor.full_name, donor.blood_group)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="flex-1 h-9 rounded-xl bg-emerald-500/12 hover:bg-emerald-600 hover:text-white text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors active:scale-95"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                      </a>
                    </>
                  ) : (
                    <span className="text-xs text-muted-foreground flex-1">Tap to view profile</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-2 pb-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage === 1}
            className="rounded-full h-9 px-3"
          >
            <ChevronLeft className="h-4 w-4" />
            Prev
          </Button>
          <span className="text-xs font-bold tabular-nums text-muted-foreground px-3">
            Page {currentPage} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={currentPage === totalPages}
            className="rounded-full h-9 px-3"
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Donor Profile Dialog */}
      {selectedDonor && (
        <DonorProfileDialog
          donor={selectedDonor}
          isOpen={!!selectedDonor}
          onClose={() => setSelectedDonor(null)}
          topDonors={topDonors}
        />
      )}
    </div>
  );
};
