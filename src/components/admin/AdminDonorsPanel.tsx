import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ListPagination, usePagedItems } from "@/components/ListPagination";
import { FounderBadge, isFounderProfile } from "@/components/FounderBadge";
import { formatDateShort, getCooldownInfo, getDonorDisplayStatus } from "@/lib/donorCooldown";
import { cn } from "@/lib/utils";
import {
  Clock,
  Edit,
  ExternalLink,
  MapPin,
  Phone,
  Plus,
  QrCode,
  Search,
  Send,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
} from "lucide-react";

const BLOOD_GROUPS = ["O+", "A+", "B+", "AB+", "O-", "A-", "B-", "AB-"] as const;

type StatusFilter = "all" | "available" | "unavailable" | "cooldown" | "reserved" | "founder";

export interface AdminDonorRow {
  id: string;
  full_name: string;
  blood_group: string;
  phone: string;
  district?: string;
  atoll?: string;
  island?: string;
  is_available: boolean;
  last_donation_date?: string;
  available_date?: string;
  unavailable_reason?: string;
  reserved_until?: string;
  address?: string;
  availability_status?: string;
  title?: string;
  title_color?: string;
  user_type?: string;
}

interface AdminDonorsPanelProps {
  donors: AdminDonorRow[];
  initialBloodGroup?: string;
  onClearInitialBloodGroup?: () => void;
  onToggleAvailability: (donor: AdminDonorRow) => Promise<void> | void;
  onLogDonation: (donor: AdminDonorRow) => void;
  onEditDonor: (donor: AdminDonorRow) => void;
  onDeleteDonor: (donor: AdminDonorRow) => void;
}

export function AdminDonorsPanel({
  donors,
  initialBloodGroup = "all",
  onClearInitialBloodGroup,
  onToggleAvailability,
  onLogDonation,
  onEditDonor,
  onDeleteDonor,
}: AdminDonorsPanelProps) {
  const navigate = useNavigate();
  const listTopRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [bloodGroupFilter, setBloodGroupFilter] = useState<string>(initialBloodGroup || "all");
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Sync external blood group filter jump (e.g. clicking a blood group card on Overview)
  const effectiveBloodGroup = initialBloodGroup && initialBloodGroup !== "all" ? initialBloodGroup : bloodGroupFilter;

  const setBg = (bg: string) => {
    setBloodGroupFilter(bg);
    if (onClearInitialBloodGroup && initialBloodGroup !== "all") onClearInitialBloodGroup();
    setPage(1);
  };

  const counts = useMemo(() => {
    const c = { all: donors.length, available: 0, unavailable: 0, cooldown: 0, reserved: 0, founder: 0 };
    for (const d of donors) {
      const s = getDonorDisplayStatus(d);
      if (s === "available") c.available++;
      else if (s === "cooldown") c.cooldown++;
      else if (s === "reserved") c.reserved++;
      else c.unavailable++;
      if (isFounderProfile(d)) c.founder++;
    }
    return c;
  }, [donors]);

  const filteredDonors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return donors.filter((d) => {
      if (effectiveBloodGroup !== "all" && d.blood_group !== effectiveBloodGroup) return false;
      const disp = getDonorDisplayStatus(d);
      if (statusFilter === "available" && disp !== "available") return false;
      if (statusFilter === "unavailable" && disp !== "unavailable") return false;
      if (statusFilter === "cooldown" && disp !== "cooldown") return false;
      if (statusFilter === "reserved" && disp !== "reserved") return false;
      if (statusFilter === "founder" && !isFounderProfile(d)) return false;

      if (!q) return true;
      const hay = [
        d.full_name,
        d.phone,
        d.blood_group,
        d.atoll,
        d.island,
        d.district,
        d.address,
        d.id,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [donors, search, statusFilter, effectiveBloodGroup]);

  const { page, setPage, pageItems: pagedDonors } = usePagedItems(filteredDonors, 20, `${search}|${statusFilter}|${effectiveBloodGroup}`);

  const handleToggle = async (donor: AdminDonorRow) => {
    setTogglingId(donor.id);
    try {
      await onToggleAvailability(donor);
    } finally {
      setTogglingId(null);
    }
  };

  const renderStatusPill = (donor: AdminDonorRow) => {
    const disp = getDonorDisplayStatus(donor);
    const cd = getCooldownInfo(donor);

    if (disp === "available") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Available
        </span>
      );
    }
    if (disp === "cooldown") {
      return (
        <span
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/12 text-amber-700 dark:text-amber-300"
          title={cd.eligibleDate ? `Eligible on ${formatDateShort(cd.eligibleDate, true)}` : "90-day post-donation cooldown"}
        >
          <Clock className="h-3 w-3 shrink-0" />
          {cd.daysLeft > 0 ? `Cooldown · ${cd.daysLeft}d` : "90d Cooldown"}
          {cd.eligibleDate ? ` (${formatDateShort(cd.eligibleDate)})` : ""}
        </span>
      );
    }
    if (disp === "reserved") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-sky-500/12 text-sky-700 dark:text-sky-300">
          Reserved{donor.reserved_until ? ` · ${formatDateShort(donor.reserved_until)}` : ""}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-muted text-muted-foreground">
        <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/50" />
        Unavailable
      </span>
    );
  };

  const statusChips: { key: StatusFilter; label: string; count: number }[] = [
    { key: "all", label: "All", count: counts.all },
    { key: "available", label: "Available", count: counts.available },
    { key: "cooldown", label: "90-day Cooldown", count: counts.cooldown },
    { key: "reserved", label: "Reserved", count: counts.reserved },
    { key: "unavailable", label: "Unavailable", count: counts.unavailable },
    { key: "founder", label: "Founder", count: counts.founder },
  ];

  const hasActiveFilters = search.trim() !== "" || statusFilter !== "all" || effectiveBloodGroup !== "all";

  return (
    <div ref={listTopRef} className="space-y-4">
      {/* Search & Filter Toolbar */}
      <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, phone, island, atoll, or ID…"
              className="pl-9 pr-9 h-10 rounded-xl bg-background border-border/60 text-sm"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setPage(1);
                }}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 text-xs text-muted-foreground">
            <span className="font-semibold tabular-nums">
              Showing <strong className="text-foreground">{filteredDonors.length}</strong> of {donors.length}
            </span>
            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setStatusFilter("all");
                  setBg("all");
                }}
                className="h-8 px-2.5 rounded-xl text-xs font-semibold text-[#BE001C]"
              >
                Reset filters
              </Button>
            )}
          </div>
        </div>

        {/* Status Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {statusChips.map((chip) => {
            const active = statusFilter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => {
                  setStatusFilter(chip.key);
                  setPage(1);
                }}
                className={cn(
                  "shrink-0 min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors whitespace-nowrap",
                  active
                    ? "bg-[#BE001C] text-white"
                    : "bg-background text-muted-foreground border border-border/60 hover:text-foreground"
                )}
              >
                <span>{chip.label}</span>
                <span
                  className={cn(
                    "text-[10px] font-bold tabular-nums px-1.5 py-0.2 rounded-full",
                    active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
                  )}
                >
                  {chip.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Blood Group Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setBg("all")}
            className={cn(
              "shrink-0 h-8 px-3 rounded-lg text-xs font-bold transition-colors",
              effectiveBloodGroup === "all"
                ? "bg-foreground text-background"
                : "bg-muted/60 text-muted-foreground hover:text-foreground"
            )}
          >
            All Blood Groups
          </button>
          {BLOOD_GROUPS.map((bg) => {
            const active = effectiveBloodGroup === bg;
            return (
              <button
                key={bg}
                type="button"
                onClick={() => setBg(bg)}
                className={cn(
                  "shrink-0 h-8 min-w-[44px] px-2.5 rounded-lg text-xs font-bold transition-colors",
                  active
                    ? "bg-[#BE001C] text-white"
                    : "bg-muted/60 text-muted-foreground hover:text-foreground"
                )}
              >
                {bg}
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty State */}
      {filteredDonors.length === 0 ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 text-center">
          <p className="text-sm font-bold">No matching donors</p>
          <p className="text-xs text-muted-foreground mt-1">Try adjusting your search or filter chips.</p>
        </div>
      ) : (
        <>
          {/* Mobile Stacked Cards (< md) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {pagedDonors.map((donor) => {
              const disp = getDonorDisplayStatus(donor);
              const locationText = [donor.atoll, donor.island || donor.district].filter(Boolean).join(" · ");
              return (
                <div
                  key={donor.id}
                  className="rounded-2xl border border-border/60 bg-card p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="shrink-0 h-10 w-10 rounded-xl bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300 font-display font-extrabold text-xs flex items-center justify-center">
                        {donor.blood_group || "—"}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold truncate">{donor.full_name}</p>
                          {isFounderProfile(donor) && <FounderBadge size="xs" />}
                        </div>
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                          <Phone className="h-3 w-3 shrink-0" />
                          <span>{donor.phone}</span>
                        </p>
                        {locationText && (
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5 truncate">
                            <MapPin className="h-3 w-3 shrink-0" />
                            <span className="truncate">{locationText}</span>
                          </p>
                        )}
                      </div>
                    </div>
                    {renderStatusPill(donor)}
                  </div>

                  {donor.last_donation_date && (
                    <p className="text-[11px] text-muted-foreground">
                      Last donation: <strong className="text-foreground">{formatDateShort(donor.last_donation_date, true)}</strong>
                    </p>
                  )}

                  {/* Quick Actions Row */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/50">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={togglingId === donor.id}
                      onClick={() => handleToggle(donor)}
                      className="h-9 px-2.5 rounded-xl text-xs font-semibold gap-1 border-border/60"
                    >
                      {disp === "available" ? (
                        <ToggleRight className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <ToggleLeft className="h-3.5 w-3.5 text-muted-foreground" />
                      )}
                      {disp === "available" ? "Set Unavail" : "Set Avail"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onLogDonation(donor)}
                      className="h-9 px-2.5 rounded-xl text-xs font-semibold gap-1 border-border/60"
                    >
                      <Plus className="h-3.5 w-3.5" /> Donation
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        navigate(`/admin/quick-sms?phone=${encodeURIComponent(donor.phone)}&name=${encodeURIComponent(donor.full_name)}`)
                      }
                      className="h-9 px-2.5 rounded-xl text-xs font-semibold gap-1 border-border/60"
                    >
                      <Send className="h-3 w-3 text-[#BE001C]" /> SMS
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => window.open(`/verify-donor/${donor.id}`, "_blank")}
                      className="h-9 w-9 rounded-xl border-border/60"
                      title="View Donor QR / Profile"
                      aria-label="View Donor QR"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => onEditDonor(donor)}
                      className="h-9 w-9 rounded-xl border-border/60"
                      title="Edit Donor"
                      aria-label="Edit Donor"
                    >
                      <Edit className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => onDeleteDonor(donor)}
                      className="h-9 w-9 rounded-xl border-border/60 text-destructive hover:text-destructive hover:bg-destructive/10 ml-auto"
                      title="Delete Donor"
                      aria-label="Delete Donor"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Clean Table (md+) */}
          <div className="hidden md:block rounded-2xl border border-border/60 bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40 border-b border-border/60">
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Donor</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Blood</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Location</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Status</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Last Donated</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedDonors.map((donor) => {
                  const disp = getDonorDisplayStatus(donor);
                  const locationText = [donor.atoll, donor.island || donor.district].filter(Boolean).join(" · ");
                  return (
                    <TableRow key={donor.id} className="border-b border-border/50 last:border-b-0">
                      <TableCell className="py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-sm">{donor.full_name}</span>
                          {isFounderProfile(donor) && <FounderBadge size="xs" />}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">{donor.phone}</p>
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center justify-center h-7 min-w-[38px] px-2 rounded-lg bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300 font-display font-extrabold text-xs">
                          {donor.blood_group || "—"}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[180px] truncate">
                        {locationText || "—"}
                      </TableCell>
                      <TableCell>{renderStatusPill(donor)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {donor.last_donation_date ? formatDateShort(donor.last_donation_date, true) : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={togglingId === donor.id}
                            onClick={() => handleToggle(donor)}
                            className="h-8 px-2 rounded-lg text-xs font-semibold"
                            title={disp === "available" ? "Mark Unavailable" : "Mark Available"}
                          >
                            {disp === "available" ? (
                              <ToggleRight className="h-4 w-4 text-emerald-600" />
                            ) : (
                              <ToggleLeft className="h-4 w-4 text-muted-foreground" />
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onLogDonation(donor)}
                            className="h-8 px-2 rounded-lg text-xs font-semibold"
                            title="Log Donation"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              navigate(`/admin/quick-sms?phone=${encodeURIComponent(donor.phone)}&name=${encodeURIComponent(donor.full_name)}`)
                            }
                            className="h-8 px-2 rounded-lg text-xs font-semibold text-[#BE001C]"
                            title="Send Direct SMS"
                          >
                            <Send className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => window.open(`/verify-donor/${donor.id}`, "_blank")}
                            className="h-8 px-2 rounded-lg"
                            title="View Donor Profile & QR"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onEditDonor(donor)}
                            className="h-8 px-2 rounded-lg"
                            title="Edit Donor"
                          >
                            <Edit className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onDeleteDonor(donor)}
                            className="h-8 px-2 rounded-lg text-destructive hover:text-destructive hover:bg-destructive/10"
                            title="Delete Donor"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <ListPagination
            page={page}
            pageSize={20}
            totalItems={filteredDonors.length}
            onPageChange={setPage}
            scrollTargetRef={listTopRef}
          />
        </>
      )}
    </div>
  );
}

export default AdminDonorsPanel;
