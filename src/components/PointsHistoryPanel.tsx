import { useState, useEffect, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Droplets, Gift, RefreshCw, History, SlidersHorizontal } from "lucide-react";
import { format, isToday, isYesterday } from "date-fns";
import { cn } from "@/lib/utils";
import { ListPagination, usePagedItems } from "@/components/ListPagination";

const PAGE_SIZE = 10;

interface PointsTransaction {
  id: string;
  points: number;
  transaction_type: string;
  description: string;
  created_at: string;
  related_donation_id: string | null;
  related_redemption_id: string | null;
}

interface PointsHistoryPanelProps {
  userId: string;
}

type Filter = "all" | "earned" | "spent";

export function PointsHistoryPanel({ userId }: PointsHistoryPanelProps) {
  const [transactions, setTransactions] = useState<PointsTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [stats, setStats] = useState({ earned: 0, spent: 0, refunded: 0 });

  useEffect(() => {
    let isMounted = true;

    const fetchTransactions = async () => {
      setLoading(true);
      // Load the full ledger (Supabase caps a single response at 1000 rows).
      const data: PointsTransaction[] = [];
      let error: { message: string } | null = null;
      const chunk = 1000;
      for (let from = 0; ; from += chunk) {
        const res = await supabase
          .from("points_transactions")
          .select("*")
          .eq("donor_id", userId)
          .order("created_at", { ascending: false })
          .range(from, from + chunk - 1);
        if (res.error) {
          error = res.error;
          break;
        }
        const rows = (res.data || []) as PointsTransaction[];
        data.push(...rows);
        if (rows.length < chunk) break;
      }

      if (!isMounted) return;

      if (!error) {
        setTransactions(data);

        const earned = data.filter(t => t.points > 0 && t.transaction_type === "earned")
          .reduce((sum, t) => sum + t.points, 0);
        const spent = Math.abs(data.filter(t => t.points < 0 && t.transaction_type === "redeemed")
          .reduce((sum, t) => sum + t.points, 0));
        const refunded = data.filter(t =>
          t.points > 0 &&
          (t.transaction_type === "adjusted" || t.transaction_type === "expired" || t.transaction_type === "refunded")
        ).reduce((sum, t) => sum + t.points, 0);

        setStats({ earned, spent, refunded });
      }
      setLoading(false);
    };

    fetchTransactions();
    return () => { isMounted = false; };
  }, [userId]);

  const meta = (t: PointsTransaction) => {
    const type = t.transaction_type;
    if (type === "earned") return { label: "Donation", Icon: Droplets, tone: "bg-primary/10 text-primary" };
    if (type === "redeemed") return { label: "Redeemed", Icon: Gift, tone: "bg-amber-500/12 text-amber-700 dark:text-amber-300" };
    if (type === "refunded") return { label: "Refunded", Icon: RefreshCw, tone: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" };
    if (type === "expired") return { label: "Expired refund", Icon: RefreshCw, tone: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" };
    if (type === "adjusted")
      return t.points > 0
        ? { label: "Refund", Icon: RefreshCw, tone: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" }
        : { label: "Adjustment", Icon: SlidersHorizontal, tone: "bg-muted text-muted-foreground" };
    return { label: type, Icon: History, tone: "bg-muted text-muted-foreground" };
  };

  const visible = useMemo(() => {
    if (filter === "earned") return transactions.filter((t) => t.points > 0);
    if (filter === "spent") return transactions.filter((t) => t.points < 0);
    return transactions;
  }, [transactions, filter]);

  const listTopRef = useRef<HTMLDivElement>(null);
  const { page, setPage, pageItems } = usePagedItems(visible, PAGE_SIZE, filter);

  const groups = useMemo(() => {
    const map = new Map<string, PointsTransaction[]>();
    pageItems.forEach((t) => {
      const d = new Date(t.created_at);
      const key = isToday(d) ? "Today" : isYesterday(d) ? "Yesterday" : format(d, "MMMM yyyy");
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(t);
    });
    return Array.from(map.entries());
  }, [pageItems]);

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2.5">
          {[1, 2, 3].map((i) => <div key={i} className="h-[72px] rounded-2xl skeleton-shimmer" />)}
        </div>
        {[1, 2, 3].map((i) => <div key={i} className="h-16 rounded-2xl skeleton-shimmer" />)}
      </div>
    );
  }

  const statCards = [
    { label: "Earned", value: "+" + stats.earned.toLocaleString(), tone: "text-emerald-700 dark:text-emerald-300" },
    { label: "Spent", value: "−" + stats.spent.toLocaleString(), tone: "text-primary" },
    { label: "Refunded", value: "+" + stats.refunded.toLocaleString(), tone: "text-foreground" },
  ];

  return (
    <div className="space-y-4">
      {/* Summary */}
      <section className="flutter-card p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-full bg-primary/10 text-primary flex items-center justify-center">
            <History className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display font-extrabold text-base text-foreground leading-tight">Points History</h2>
            <p className="text-[11px] text-muted-foreground">
              {transactions.length} {transactions.length === 1 ? "transaction" : "transactions"}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {statCards.map((s) => (
            <div key={s.label} className="rounded-2xl bg-[hsl(var(--surface-2))] px-3 py-2.5">
              <p className="text-[11px] font-medium text-muted-foreground">{s.label}</p>
              <p className={cn("text-lg font-display font-extrabold tabular-nums mt-0.5", s.tone)}>{s.value}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Filter pills */}
      {transactions.length > 0 && (
        <div className="flex gap-2" role="tablist" aria-label="Filter transactions">
          {([
            { id: "all", label: "All" },
            { id: "earned", label: "Earned" },
            { id: "spent", label: "Spent" },
          ] as { id: Filter; label: string }[]).map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "h-10 min-h-[40px] px-4 rounded-full text-xs font-display font-bold border transition-colors",
                filter === f.id
                  ? "bg-[#12151C] text-white border-[#12151C] dark:bg-primary dark:border-primary"
                  : "bg-card text-muted-foreground border-black/[0.06] dark:border-white/[0.08] hover:text-foreground"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {/* Ledger */}
      {transactions.length === 0 ? (
        <div className="flutter-card px-6 py-10 text-center space-y-3">
          <div className="h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
            <History className="h-6 w-6" />
          </div>
          <div>
            <p className="font-display font-bold text-sm text-foreground">No points activity yet</p>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              Points you earn from verified donations and spend on rewards will show up here.
            </p>
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="flutter-card px-6 py-8 text-center">
          <p className="font-display font-bold text-sm text-foreground">Nothing here yet</p>
          <p className="text-xs text-muted-foreground mt-1">No {filter} transactions in your history.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div ref={listTopRef} className="scroll-mt-24" />
          {groups.map(([label, items]) => (
            <section key={label} className="space-y-2">
              <p className="px-1 text-[11px] font-display font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
              <div className="flutter-card divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
                {items.map((t) => {
                  const m = meta(t);
                  const positive = t.points > 0;
                  return (
                    <div key={t.id} className="flex items-center gap-3 px-4 py-3.5">
                      <div className={cn("h-10 w-10 rounded-full flex items-center justify-center shrink-0", m.tone)}>
                        <m.Icon className="h-4 w-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-display font-bold text-foreground truncate">
                          {t.description || m.label}
                        </p>
                        <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                          {m.label} · {format(new Date(t.created_at), "MMM d, h:mm a")}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-xs font-display font-extrabold tabular-nums",
                          positive
                            ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                            : "bg-primary/10 text-primary"
                        )}
                      >
                        {positive ? "+" : "−"}{Math.abs(t.points).toLocaleString()}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          <ListPagination
            page={page}
            pageSize={PAGE_SIZE}
            totalItems={visible.length}
            onPageChange={setPage}
            scrollTargetRef={listTopRef}
          />
        </div>
      )}
    </div>
  );
}
