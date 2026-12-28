import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ListPagination, usePagedItems } from "@/components/ListPagination";
import { cn } from "@/lib/utils";
import { Building2, Clock, Edit, Phone, Search, Share2, Trash2, X } from "lucide-react";

type RequestStatusFilter = "active" | "fulfilled" | "closed" | "all";

interface AdminRequestsPanelProps {
  requests: any[];
  onUpdateStatus: (id: string, status: string) => void;
  onEditRequest: (req: any) => void;
  onDeleteRequest: (req: any) => void;
  onShareStory: (req: any) => void;
}

function formatMvt(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "Indian/Maldives",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "—";
  }
}

export function AdminRequestsPanel({
  requests,
  onUpdateStatus,
  onEditRequest,
  onDeleteRequest,
  onShareStory,
}: AdminRequestsPanelProps) {
  const listTopRef = useRef<HTMLDivElement>(null);
  const [statusFilter, setStatusFilter] = useState<RequestStatusFilter>("active");
  const [search, setSearch] = useState("");

  const counts = useMemo(() => {
    const c = { all: requests.length, active: 0, fulfilled: 0, closed: 0 };
    for (const r of requests) {
      if (r.status === "active") c.active++;
      else if (r.status === "fulfilled") c.fulfilled++;
      else c.closed++;
    }
    return c;
  }, [requests]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter === "active" && r.status !== "active") return false;
      if (statusFilter === "fulfilled" && r.status !== "fulfilled") return false;
      if (statusFilter === "closed" && (r.status === "active" || r.status === "fulfilled")) return false;

      if (!q) return true;
      const hay = [
        r.patient_name,
        r.blood_group,
        r.hospital_name,
        r.contact_name,
        r.contact_phone,
        r.requester_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [requests, statusFilter, search]);

  const { page, setPage, pageItems: paged } = usePagedItems(filtered, 15, `${search}|${statusFilter}`);

  const urgencyBadge = (urgency?: string) => {
    const u = (urgency || "normal").toLowerCase();
    if (u === "critical" || u === "emergency") {
      return <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-[#BE001C] text-white">{u}</span>;
    }
    if (u === "urgent") {
      return <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-500/15 text-amber-700 dark:text-amber-300">Urgent</span>;
    }
    return <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-muted text-muted-foreground">{u}</span>;
  };

  const chips: { key: RequestStatusFilter; label: string; count: number }[] = [
    { key: "active", label: "Open", count: counts.active },
    { key: "fulfilled", label: "Fulfilled", count: counts.fulfilled },
    { key: "closed", label: "Expired / Closed", count: counts.closed },
    { key: "all", label: "All", count: counts.all },
  ];

  return (
    <div ref={listTopRef} className="space-y-4">
      {/* Filter Toolbar */}
      <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search patient, hospital, contact, blood group…"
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
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            Showing <strong className="text-foreground">{filtered.length}</strong> of {requests.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {chips.map((c) => {
            const active = statusFilter === c.key;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => {
                  setStatusFilter(c.key);
                  setPage(1);
                }}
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
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 text-center">
          <p className="text-sm font-bold">No blood requests in this view</p>
          <p className="text-xs text-muted-foreground mt-1">Switch status filter or clear search to see more.</p>
        </div>
      ) : (
        <>
          {/* Mobile Stacked Cards (< md) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {paged.map((req) => (
              <div key={req.id} className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="shrink-0 h-10 w-10 rounded-xl bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300 font-display font-extrabold text-xs flex items-center justify-center">
                      {req.blood_group}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-bold truncate">{req.patient_name}</p>
                        {urgencyBadge(req.urgency)}
                      </div>
                      <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 truncate">
                        <Building2 className="h-3 w-3 shrink-0" />
                        <span className="truncate">{req.hospital_name} · {req.units_needed || 1}u</span>
                      </p>
                      <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
                        <Phone className="h-3 w-3 shrink-0" />
                        <span>{req.contact_name} ({req.contact_phone})</span>
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" /> {formatMvt(req.created_at)} MVT
                  </span>
                  <span>By {req.requester_name || "Unknown"}</span>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                  <Select value={req.status} onValueChange={(v) => onUpdateStatus(req.id, v)}>
                    <SelectTrigger className="h-9 flex-1 rounded-xl text-xs font-semibold border-border/60">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Open</SelectItem>
                      <SelectItem value="fulfilled">Fulfilled</SelectItem>
                      <SelectItem value="cancelled">Cancelled</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={() => onShareStory(req)}
                    className="h-9 w-9 rounded-xl border-border/60 shrink-0"
                    title="Share Story Card"
                    aria-label="Share Story Card"
                  >
                    <Share2 className="h-3.5 w-3.5 text-[#BE001C]" />
                  </Button>
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={() => onEditRequest(req)}
                    className="h-9 w-9 rounded-xl border-border/60 shrink-0"
                    title="Edit Request"
                    aria-label="Edit Request"
                  >
                    <Edit className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={() => onDeleteRequest(req)}
                    className="h-9 w-9 rounded-xl border-border/60 shrink-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                    title="Delete Request"
                    aria-label="Delete Request"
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
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Patient & Hospital</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Blood</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Urgency</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Contact</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Created (MVT)</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Status</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paged.map((req) => (
                  <TableRow key={req.id} className="border-b border-border/50 last:border-b-0">
                    <TableCell className="py-3">
                      <p className="font-semibold text-sm">{req.patient_name}</p>
                      <p className="text-xs text-muted-foreground">{req.hospital_name} · {req.units_needed || 1} unit{(req.units_needed || 1) > 1 ? "s" : ""}</p>
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center justify-center h-7 min-w-[38px] px-2 rounded-lg bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300 font-display font-extrabold text-xs">
                        {req.blood_group}
                      </span>
                    </TableCell>
                    <TableCell>{urgencyBadge(req.urgency)}</TableCell>
                    <TableCell>
                      <p className="text-xs font-medium">{req.contact_name}</p>
                      <p className="text-[11px] text-muted-foreground tabular-nums">{req.contact_phone}</p>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {formatMvt(req.created_at)}
                    </TableCell>
                    <TableCell>
                      <Select value={req.status} onValueChange={(v) => onUpdateStatus(req.id, v)}>
                        <SelectTrigger className="h-8 w-[112px] rounded-lg text-xs font-semibold border-border/60">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="active">Open</SelectItem>
                          <SelectItem value="fulfilled">Fulfilled</SelectItem>
                          <SelectItem value="cancelled">Cancelled</SelectItem>
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onShareStory(req)}
                          className="h-8 px-2 rounded-lg text-[#BE001C]"
                          title="Share Story Card"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onEditRequest(req)}
                          className="h-8 px-2 rounded-lg"
                          title="Edit Request"
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onDeleteRequest(req)}
                          className="h-8 px-2 rounded-lg text-destructive hover:text-destructive hover:bg-destructive/10"
                          title="Delete Request"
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

          <ListPagination
            page={page}
            pageSize={15}
            totalItems={filtered.length}
            onPageChange={setPage}
            scrollTargetRef={listTopRef}
          />
        </>
      )}
    </div>
  );
}

export default AdminRequestsPanel;
