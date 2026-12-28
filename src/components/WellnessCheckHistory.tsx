import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
  Loader2,
  RefreshCw,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { format } from "date-fns";

interface WellnessLog {
  id: string;
  donor_id: string;
  notification_type: string;
  sent_at: string;
  sent_via: string;
  message_sent: string | null;
  status: string;
  error_message: string | null;
  profiles?: {
    full_name: string;
    phone: string;
    blood_group: string;
  };
}

const PAGE_SIZE = 10;

export function WellnessCheckHistory() {
  const [logs, setLogs] = useState<WellnessLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const { toast } = useToast();

  useEffect(() => {
    fetchLogs();
  }, [currentPage, typeFilter]);

  const fetchLogs = async () => {
    setLoading(true);
    let query = supabase
      .from("donor_wellness_logs")
      .select("*, profiles:donor_id (full_name, phone, blood_group)", { count: "exact" })
      .order("sent_at", { ascending: false })
      .range((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE - 1);

    if (typeFilter !== "all") {
      query = query.eq("notification_type", typeFilter);
    }

    const { data, error, count } = await query;
    if (error) {
      toast({ variant: "destructive", title: "Error loading logs", description: error.message });
    } else {
      setLogs((data as WellnessLog[]) || []);
      setTotalCount(count || 0);
    }
    setLoading(false);
  };

  const filteredLogs = logs.filter((log) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (log.profiles?.full_name || "").toLowerCase().includes(q) ||
      (log.profiles?.phone || "").toLowerCase().includes(q)
    );
  });

  const getTypeLabel = (type: string) => {
    if (type === "availability_restored") return "Ready to Donate";
    if (type === "wellness_check_first") return "First Check-in";
    if (type === "wellness_check_followup") return "Follow-up";
    return type;
  };

  const getTypeTone = (type: string) => {
    if (type === "availability_restored") return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
    if (type === "wellness_check_first") return "bg-sky-500/12 text-sky-700 dark:text-sky-300";
    if (type === "wellness_check_followup") return "bg-violet-500/12 text-violet-700 dark:text-violet-300";
    return "bg-muted text-muted-foreground";
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const typeChips = [
    { key: "all", label: "All Types" },
    { key: "availability_restored", label: "Ready" },
    { key: "wellness_check_first", label: "First Check-in" },
    { key: "wellness_check_followup", label: "Follow-up" },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <History className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-base leading-tight">Wellness Notification Logs</h3>
              <p className="text-xs text-muted-foreground">{totalCount} total automated messages recorded</p>
            </div>
          </div>
          <Button
            size="icon"
            variant="outline"
            onClick={fetchLogs}
            disabled={loading}
            className="h-9 w-9 rounded-xl border-border/60 shrink-0"
            aria-label="Refresh logs"
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </Button>
        </div>

        <div className="relative max-w-md">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by donor name or phone…"
            className="pl-9 pr-9 h-10 rounded-xl bg-background border-border/60 text-sm"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {typeChips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => {
                setTypeFilter(c.key);
                setCurrentPage(1);
              }}
              className={cn(
                "shrink-0 min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold transition-colors whitespace-nowrap",
                typeFilter === c.key
                  ? "bg-[#BE001C] text-white"
                  : "bg-background text-muted-foreground border border-border/60 hover:text-foreground"
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 flex justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 text-center">
          <History className="h-7 w-7 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm font-bold">No wellness logs found</p>
        </div>
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="grid grid-cols-1 gap-2.5 md:hidden">
            {filteredLogs.map((log) => (
              <div key={log.id} className="rounded-2xl border border-border/60 bg-card p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">{log.profiles?.full_name || "Donor"}</p>
                    <p className="text-xs text-muted-foreground">{log.profiles?.phone || "—"}</p>
                  </div>
                  <span className={cn("shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold", getTypeTone(log.notification_type))}>
                    {getTypeLabel(log.notification_type)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    {log.status === "sent" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-rose-500" />
                    )}
                    {log.status} · {log.sent_via}
                  </span>
                  <span>{log.sent_at ? format(new Date(log.sent_at), "MMM d, h:mm a") : "—"}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block rounded-2xl border border-border/60 bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40 border-b border-border/60">
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Donor</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Type</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Channel</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Status</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider text-right">Sent At</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLogs.map((log) => (
                  <TableRow key={log.id} className="border-b border-border/50 last:border-b-0">
                    <TableCell>
                      <p className="text-sm font-semibold">{log.profiles?.full_name || "Donor"}</p>
                      <p className="text-xs text-muted-foreground">{log.profiles?.phone || "—"}</p>
                    </TableCell>
                    <TableCell>
                      <span className={cn("px-2 py-0.5 rounded-full text-[11px] font-bold", getTypeTone(log.notification_type))}>
                        {getTypeLabel(log.notification_type)}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs uppercase font-semibold text-muted-foreground">{log.sent_via}</TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold">
                        {log.status === "sent" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 text-rose-500" />
                        )}
                        {log.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground whitespace-nowrap">
                      {log.sent_at ? format(new Date(log.sent_at), "MMM d, yyyy h:mm a") : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-muted-foreground font-semibold">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="h-9 px-3 rounded-xl border-border/60"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="h-9 px-3 rounded-xl border-border/60"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
