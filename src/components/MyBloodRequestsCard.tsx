import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { CheckCircle2, Clock, Droplet, Plus, Building2, Loader2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface MyRequest {
  id: string;
  patient_name: string;
  blood_group: string;
  units_needed: number;
  hospital_name: string;
  urgency: string;
  status: string | null;
  created_at: string | null;
}

export function MyBloodRequestsCard({ userId }: { userId: string }) {
  const [requests, setRequests] = useState<MyRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const { data } = await supabase
        .from("blood_requests")
        .select("id, patient_name, blood_group, units_needed, hospital_name, urgency, status, created_at")
        .eq("requested_by", userId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(10);

      if (mounted) {
        setRequests((data as MyRequest[]) || []);
        setLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [userId]);

  const markFulfilled = async (id: string) => {
    setUpdatingId(id);
    try {
      const { error } = await supabase
        .from("blood_requests")
        .update({ status: "fulfilled" })
        .eq("id", id);
      if (error) throw error;
      setRequests((prev) => prev.map((r) => (r.id === id ? { ...r, status: "fulfilled" } : r)));
      toast({ title: "Marked as fulfilled", description: "Thank you for updating your blood request." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Update failed", description: err?.message || "Please retry." });
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="rounded-[24px] border border-border/80 bg-card card-shadow p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <Droplet className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display font-bold text-base text-foreground">My Blood Requests</h2>
            <p className="text-xs text-muted-foreground">Saved in your verified mobile account</p>
          </div>
        </div>
        <Button
          size="sm"
          variant="gradient"
          onClick={() => navigate("/request-blood")}
          className="rounded-xl h-9 px-3 font-semibold"
        >
          <Plus className="h-4 w-4" />
          <span>New</span>
        </Button>
      </div>

      {loading ? (
        <div className="space-y-2.5">
          <div className="h-16 rounded-xl skeleton-shimmer" />
          <div className="h-16 rounded-xl skeleton-shimmer" />
        </div>
      ) : requests.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/30 p-5 text-center">
          <p className="text-sm font-semibold text-foreground">No blood requests yet</p>
          <p className="text-xs text-muted-foreground mt-1 mb-3">
            Need blood for a patient? Post an urgent request and track responses here.
          </p>
          <Button size="sm" variant="outline" onClick={() => navigate("/request-blood")} className="rounded-xl">
            <Plus className="h-3.5 w-3.5" />
            Post Blood Request
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {requests.map((req) => {
            const isActive = req.status === "active";
            return (
              <div
                key={req.id}
                className="rounded-xl border border-border/80 bg-background/70 p-3.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-11 w-11 rounded-xl bg-primary/10 text-primary font-display font-extrabold text-sm flex items-center justify-center shrink-0 tabular-nums">
                    {req.blood_group}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-bold text-foreground truncate">{req.patient_name}</p>
                      <Badge
                        variant={isActive ? "default" : req.status === "fulfilled" ? "success" : "secondary"}
                        className="text-[10px] px-2 py-0"
                      >
                        {isActive ? "Active" : req.status === "fulfilled" ? "Fulfilled" : req.status || "Closed"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 truncate">
                      <Building2 className="h-3 w-3 shrink-0" />
                      <span className="truncate">{req.hospital_name}</span>
                      <span>·</span>
                      <span className="tabular-nums">{req.units_needed}u</span>
                    </p>
                    {req.created_at && (
                      <p className="text-[11px] text-muted-foreground/80 flex items-center gap-1 mt-0.5">
                        <Clock className="h-3 w-3" />
                        {formatDistanceToNow(new Date(req.created_at), { addSuffix: true })}
                      </p>
                    )}
                  </div>
                </div>

                {isActive && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={updatingId === req.id}
                    onClick={() => markFulfilled(req.id)}
                    className="rounded-xl h-8 px-2.5 text-xs font-semibold text-emerald-700 border-emerald-500/30 hover:bg-emerald-500/10 shrink-0"
                  >
                    {updatingId === req.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Fulfilled</span>
                      </>
                    )}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
