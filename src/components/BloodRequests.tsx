import { useState, useEffect, useRef } from "react";
import { ListPagination, usePagedItems } from "@/components/ListPagination";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Clock, Droplet, MapPin, Phone, User, MessageSquare, Edit, Trash, CheckCircle, Share2, XCircle, RotateCcw, ArrowRightLeft, Heart } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { CountdownTimer } from "@/components/CountdownTimer";
import { BloodRequestShareCard } from "@/components/BloodRequestShareCard";
import { useReferenceData, FALLBACK_BLOOD_GROUPS } from "@/contexts/ReferenceDataContext";
import { MatchStats } from "@/components/MatchStats";
import { auditLog } from "@/lib/auditLog";

interface BloodRequest {
  id: string;
  patient_name: string;
  blood_group: string;
  units_needed: number;
  hospital_name: string;
  contact_name: string;
  contact_phone: string;
  urgency: string;
  emergency_type: string | null;
  notes: string | null;
  status: string;
  created_at: string;
  requested_by: string | null;
  needed_before: string | null;
  poster_name?: string;
  notified_donor_count?: number | null;
}

interface Response {
  id: string;
  donor_id: string;
  status: string;
  message: string;
  created_at: string;
  profiles: {
    full_name: string;
    phone: string;
    blood_group: string;
  };
}

interface BloodRequestsProps {
  status?: string;
  /** Alias used by BloodRequestsPage's tab control. */
  filter?: string;
  highlightId?: string | null;
  onStatusChange?: (newStatus: string) => void;
}

const BloodRequests = ({ status: statusProp, filter, highlightId, onStatusChange }: BloodRequestsProps) => {
  const status = filter ?? statusProp ?? "active";
  const { bloodGroupCodes } = useReferenceData();
  const bloodGroups = bloodGroupCodes.length > 0 ? bloodGroupCodes : FALLBACK_BLOOD_GROUPS;
  
  const [requests, setRequests] = useState<BloodRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<BloodRequest | null>(null);
  const [responses, setResponses] = useState<Response[]>([]);
  const [showResponseDialog, setShowResponseDialog] = useState(false);
  const [responseMessage, setResponseMessage] = useState("");
  const [shareRequest, setShareRequest] = useState<BloodRequest | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const listTopRef = useRef<HTMLDivElement>(null);
  const PAGE_SIZE = 10;
  const { page, setPage, pageItems: pagedRequests } = usePagedItems(requests, PAGE_SIZE, status);
  const { toast } = useToast();

  // Scroll to highlighted request
  useEffect(() => {
    if (highlightId && highlightRef.current) {
      setTimeout(() => {
        highlightRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 300);
    }
  }, [highlightId, requests]);

  // If a highlighted request is on a later page, jump to that page first.
  useEffect(() => {
    if (!highlightId) return;
    const index = requests.findIndex((r) => r.id === highlightId);
    if (index >= 0) setPage(Math.floor(index / PAGE_SIZE) + 1);
  }, [highlightId, requests, setPage]);

  useEffect(() => {
    getCurrentUser();
    setLoading(true);
    fetchRequests();
    checkAndExpireRequests();

    const channel = supabase
      .channel('blood_requests_changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'blood_requests'
        },
        () => {
          fetchRequests();
        }
      )
      .subscribe();

    // Check for expired requests every minute
    const expiryInterval = setInterval(checkAndExpireRequests, 60000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(expiryInterval);
    };
  }, [status]);

  const getCurrentUser = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    setCurrentUser(user?.id || null);
    
    if (user) {
      const { data: roleData } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .single();
      setIsAdmin(!!roleData);
    }
  };

  // Auto-expire check - now uses database function for server-side expiration
  const checkAndExpireRequests = async () => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData?.session) return;
      const { data, error } = await supabase.rpc('auto_expire_blood_requests');
      
      if (error) {
        console.error("Auto-expire check failed:", error);
        return;
      }
      
      const expiredCount = data as number;
      if (expiredCount > 0) {
        toast({
          title: `${expiredCount} request${expiredCount > 1 ? 's' : ''} expired`,
          description: "Moved to Expired tab",
        });
        await fetchRequests();
        // If we're on active tab and requests expired, notify parent
        if (status === "active") {
          onStatusChange?.("expired");
        }
      }
    } catch (err) {
      console.error("Auto-expire RPC error:", err);
    }
  };

  const fetchRequests = async () => {
    try {
      const { data, error } = await supabase
        .from("blood_requests")
        .select("*")
        .eq("status", status)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });

      if (error) throw error;
      if (!data) {
        setRequests([]);
        return;
      }

      // Collect unique requested_by IDs and batch fetch profiles
      const uniqueRequestedByIds = [...new Set(data.filter(r => r.requested_by).map(r => r.requested_by as string))];
      
      let profilesMap = new Map<string, string>();
      if (uniqueRequestedByIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", uniqueRequestedByIds);
        
        if (profiles) {
          profilesMap = new Map(profiles.map(p => [p.id, p.full_name]));
        }
      }

      // Map poster names using the batch-fetched data
      const requestsWithPosters = data.map(request => ({
        ...request,
        poster_name: request.requested_by ? profilesMap.get(request.requested_by) : undefined
      }));

      setRequests(requestsWithPosters);
    } catch (error) {
      console.error("Error fetching blood requests:", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchResponses = async (requestId: string) => {
    const { data } = await supabase
      .from("request_responses")
      .select("*, profiles(full_name, phone, blood_group)")
      .eq("request_id", requestId)
      .order("created_at", { ascending: false });

    setResponses(data || []);
  };

  const handleRespond = async (request: BloodRequest) => {
    setSelectedRequest(request);
    setShowResponseDialog(true);
  };

  const submitResponse = async () => {
    if (!selectedRequest || !currentUser) return;

    const { error } = await supabase
      .from("request_responses")
      .insert({
        request_id: selectedRequest.id,
        donor_id: currentUser,
        message: responseMessage,
        status: "pending"
      });

    if (error) {
      toast({
        variant: "destructive",
        title: "Failed to send response",
        description: error.message,
      });
    } else {
      // Create notification for requestor if they exist
      if (selectedRequest.requested_by) {
        await supabase
          .from("notifications")
          .insert({
            user_id: selectedRequest.requested_by,
            type: "response_update",
            title: "New Response to Your Blood Request",
            message: `A donor has responded to your request for ${selectedRequest.blood_group}`,
            related_request_id: selectedRequest.id,
          });
      }

      // Send Telegram notification for donor response
      const { data: donorProfile } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", currentUser)
        .single();

      if (donorProfile) {
        const { notifyDonorResponse } = await import("@/lib/telegramNotifications");
        await notifyDonorResponse({
          donor_name: donorProfile.full_name,
          patient_name: selectedRequest.patient_name,
          blood_group: selectedRequest.blood_group,
          status: "pending",
          message: responseMessage
        });
      }

      toast({
        title: "Response sent",
        description: "The requestor will see your response",
      });
      setShowResponseDialog(false);
      setResponseMessage("");
    }
  };

  const viewResponses = async (request: BloodRequest) => {
    setSelectedRequest(request);
    await fetchResponses(request.id);
    setShowResponseDialog(true);
  };

  const updateResponseStatus = async (responseId: string, status: string) => {
    const { error } = await supabase
      .from("request_responses")
      .update({ status })
      .eq("id", responseId);

    if (!error) {
      toast({
        title: "Response updated",
        description: `Response ${status}`,
      });
      if (selectedRequest) {
        fetchResponses(selectedRequest.id);
      }
    }
  };

  const deleteRequest = async (requestId: string) => {
    if (actionLoading) return;
    setActionLoading(requestId);
    
    const request = requests.find(r => r.id === requestId);
    
    // Soft-delete: set deleted_at instead of hard delete (preserves analytics)
    const { error } = await supabase
      .from("blood_requests")
      .update({ deleted_at: new Date().toISOString() } as never)
      .eq("id", requestId);

    if (error) {
      console.error("Failed to delete request:", error);
      toast({
        variant: "destructive",
        title: "Failed to delete request",
        description: error.message,
      });
    } else {
      // Audit log (admin actions only)
      if (isAdmin && request) {
        await auditLog({
          action: "request_delete",
          entityType: "blood_request",
          entityId: requestId,
          before: request as unknown as Record<string, unknown>,
        });
      }

      // Send Telegram notification for deletion
      if (request) {
        const { data: { user } } = await supabase.auth.getUser();
        const { data: profile } = await supabase
          .from("profiles")
          .select("full_name")
          .eq("id", user?.id || "")
          .single();

        const { notifyBloodRequestDeleted } = await import("@/lib/telegramNotifications");
        await notifyBloodRequestDeleted({
          patient_name: request.patient_name,
          blood_group: request.blood_group,
          hospital_name: request.hospital_name,
          deleted_by: profile?.full_name || "Unknown"
        });
      }

      toast({
        title: "Request deleted",
      });
      fetchRequests();
    }
    setActionLoading(null);
  };

  const markAsFulfilled = async (requestId: string) => {
    if (actionLoading) return;
    setActionLoading(requestId);
    
    const request = requests.find(r => r.id === requestId);
    
    const { error } = await supabase
      .from("blood_requests")
      .update({ status: "fulfilled" })
      .eq("id", requestId);

    if (error) {
      console.error("Failed to mark as fulfilled:", error);
      toast({
        variant: "destructive",
        title: "Failed to mark as fulfilled",
        description: error.message,
      });
    } else {
      if (request) {
        const { notifyBloodRequestFulfilled } = await import("@/lib/telegramNotifications");
        await notifyBloodRequestFulfilled({
          patient_name: request.patient_name,
          blood_group: request.blood_group,
          hospital_name: request.hospital_name,
          units_needed: request.units_needed
        });
      }

      toast({
        title: "Request fulfilled",
        description: "Moved to Fulfilled tab",
      });
      await fetchRequests();
      onStatusChange?.("fulfilled");
    }
    setActionLoading(null);
  };

  const markAsExpired = async (requestId: string) => {
    if (actionLoading) return;
    setActionLoading(requestId);
    
    const { data, error } = await supabase
      .from("blood_requests")
      .update({ status: "expired" })
      .eq("id", requestId)
      .select();

    if (error) {
      toast({
        variant: "destructive",
        title: "Failed to expire request",
        description: error.message,
      });
    } else if (!data || data.length === 0) {
      toast({
        variant: "destructive",
        title: "Failed to expire request",
        description: "Unable to update request. You may not have permission.",
      });
    } else {
      toast({
        title: "Request expired",
        description: "Moved to Expired tab",
      });
      await fetchRequests();
      onStatusChange?.("expired");
    }
    setActionLoading(null);
  };

  // Admin: change status to any value
  const changeRequestStatus = async (requestId: string, newStatus: string) => {
    if (actionLoading) return;
    setActionLoading(requestId);

    const previousRequest = requests.find(r => r.id === requestId);

    const { data, error } = await supabase
      .from("blood_requests")
      .update({ status: newStatus })
      .eq("id", requestId)
      .select();

    if (error || !data?.length) {
      toast({
        variant: "destructive",
        title: "Failed to update status",
        description: error?.message || "You may not have permission.",
      });
    } else {
      // Audit log
      if (isAdmin && previousRequest) {
        await auditLog({
          action: "request_status_change",
          entityType: "blood_request",
          entityId: requestId,
          before: { status: previousRequest.status },
          after: { status: newStatus },
        });
      }

      const labels: Record<string, string> = { active: "Active", fulfilled: "Fulfilled", expired: "Expired" };
      toast({
        title: `Request moved to ${labels[newStatus] || newStatus}`,
      });
      await fetchRequests();
      onStatusChange?.(newStatus);
    }
    setActionLoading(null);
  };

  const isRequestor = (request: BloodRequest) => {
    return request.requested_by === currentUser;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="animate-spin h-6 w-6 border-2 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  // Group requests by blood group (using context data)
  const requestsByBloodGroup = [...new Set([...bloodGroups, ...requests.map(r => r.blood_group)])].reduce((acc, group) => {
    acc[group] = requests.filter(r => r.blood_group === group);
    return acc;
  }, {} as Record<string, BloodRequest[]>);

  const renderRequestCard = (request: BloodRequest) => {
    const isHighlighted = highlightId === request.id;
    const canManage = isRequestor(request) || isAdmin;
    const urgencyKey = (request.urgency || "").toLowerCase();
    const isEmergency = urgencyKey === "emergency" || urgencyKey === "critical";
    const isUrgent = urgencyKey === "urgent" || isEmergency;
    const location = [(request as any).atoll, (request as any).island].filter(Boolean).join(" · ");

    const urgencyBadge =
      status !== "active" ? (
        <span
          className={cn(
            "inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-display font-bold uppercase tracking-wide",
            status === "fulfilled"
              ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
              : "bg-muted text-muted-foreground"
          )}
        >
          {status === "fulfilled" ? <CheckCircle className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
          {status === "fulfilled" ? "Fulfilled" : "Expired"}
        </span>
      ) : isEmergency ? (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-display font-bold uppercase tracking-wide bg-primary text-white">
          <span className="h-1.5 w-1.5 rounded-full bg-white" />
          Emergency
        </span>
      ) : isUrgent ? (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-display font-bold uppercase tracking-wide bg-amber-500/14 text-amber-700 dark:text-amber-300">
          Urgent
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-display font-bold uppercase tracking-wide bg-muted text-muted-foreground">
          Standard
        </span>
      );

    const actionBtn =
      "h-10 min-h-[40px] px-3.5 rounded-full text-xs font-display font-bold border-black/[0.08] dark:border-white/[0.1]";

    return (
      <article
        key={request.id}
        ref={isHighlighted ? highlightRef : null}
        className={cn(
          "flutter-card p-4 sm:p-5 space-y-3.5 transition-colors",
          isHighlighted && "ring-2 ring-primary/40 border-primary/40",
          status === "expired" && "opacity-90"
        )}
      >
        {/* Header: blood group pill + patient + urgency */}
        <div className="flex items-start gap-3">
          <div
            className={cn(
              "h-12 w-12 rounded-2xl flex items-center justify-center shrink-0 font-display font-extrabold text-base tabular-nums",
              status === "active"
                ? "bg-primary/10 text-primary"
                : "bg-muted text-muted-foreground"
            )}
          >
            {request.blood_group}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-display font-extrabold text-[15px] sm:text-base text-foreground truncate leading-tight">
                  {request.patient_name}
                </h3>
                <p className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1">
                  <Clock className="h-3 w-3 shrink-0" />
                  {formatDistanceToNow(new Date(request.created_at), { addSuffix: true })}
                  <span aria-hidden>·</span>
                  <span className="truncate">by {request.poster_name || "Anonymous"}</span>
                </p>
              </div>
              <div className="shrink-0">{urgencyBadge}</div>
            </div>
            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-[11px] font-display font-bold tabular-nums">
                <Droplet className="h-3 w-3" />
                {request.blood_group}
              </span>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-muted text-foreground text-[11px] font-semibold tabular-nums">
                {request.units_needed} unit{request.units_needed !== 1 ? "s" : ""}
              </span>
              {request.emergency_type && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-black/[0.06] dark:border-white/[0.08] text-muted-foreground text-[11px] font-semibold">
                  {request.emergency_type}
                </span>
              )}
            </div>
          </div>
        </div>

        {request.needed_before && status === "active" && (
          <CountdownTimer neededBefore={request.needed_before} compact />
        )}

        {/* Metadata */}
        <div className="rounded-2xl bg-[hsl(var(--surface-2))] px-3.5 py-3 space-y-2">
          <button
            type="button"
            className="flex items-center gap-2.5 text-sm text-foreground w-full text-left min-h-[28px]"
            onClick={() => window.open(`https://maps.google.com/?q=${encodeURIComponent(request.hospital_name)}`, "_blank")}
          >
            <MapPin className="h-4 w-4 text-muted-foreground shrink-0" />
            <span className="min-w-0">
              <span className="block truncate font-semibold">{request.hospital_name}</span>
              {location && <span className="block truncate text-[11px] text-muted-foreground">{location}</span>}
            </span>
          </button>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm text-muted-foreground min-w-0">
              <User className="h-4 w-4 shrink-0" />
              <span className="truncate">{request.contact_name}</span>
            </div>
            <a
              href={`tel:${request.contact_phone}`}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-card border border-black/[0.06] dark:border-white/[0.08] text-xs font-display font-bold text-primary tabular-nums shrink-0"
            >
              <Phone className="h-3.5 w-3.5" />
              {request.contact_phone}
            </a>
          </div>
        </div>

        {status === "active" && (
          <MatchStats requestId={request.id} notifiedCount={request.notified_donor_count} />
        )}

        {request.notes && (
          <p className="text-xs text-muted-foreground leading-relaxed px-1 line-clamp-3">
            “{request.notes}”
          </p>
        )}

        {/* Actions */}
        <div className="flex items-center gap-2 flex-wrap pt-0.5">
          <Button size="sm" variant="outline" className={actionBtn} onClick={() => setShareRequest(request)}>
            <Share2 className="h-3.5 w-3.5 mr-1.5" />
            Share
          </Button>

          {canManage ? (
            <>
              {isRequestor(request) && (
                <Button size="sm" variant="outline" className={actionBtn} onClick={() => viewResponses(request)}>
                  <MessageSquare className="h-3.5 w-3.5 mr-1.5" />
                  Responses
                </Button>
              )}

              {status === "active" && (
                <>
                  <Button size="sm" variant="outline" className={cn(actionBtn, "text-emerald-700 dark:text-emerald-300")} onClick={() => markAsFulfilled(request.id)} disabled={actionLoading === request.id}>
                    {actionLoading === request.id ? <div className="h-3 w-3 mr-1.5 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <CheckCircle className="h-3.5 w-3.5 mr-1.5" />}
                    Fulfilled
                  </Button>
                  <Button size="sm" variant="outline" className={cn(actionBtn, "text-amber-700 dark:text-amber-300")} onClick={() => markAsExpired(request.id)} disabled={actionLoading === request.id}>
                    <XCircle className="h-3.5 w-3.5 mr-1.5" />
                    Expire
                  </Button>
                  <Button size="sm" variant="ghost" className={cn(actionBtn, "text-destructive hover:text-destructive")} onClick={() => deleteRequest(request.id)} disabled={actionLoading === request.id}>
                    <Trash className="h-3.5 w-3.5 mr-1.5" />
                    Delete
                  </Button>
                </>
              )}

              {status === "fulfilled" && isAdmin && (
                <>
                  <Button size="sm" variant="outline" className={actionBtn} onClick={() => changeRequestStatus(request.id, "active")} disabled={actionLoading === request.id}>
                    <RotateCcw className="h-3.5 w-3.5 mr-1.5" />Reactivate
                  </Button>
                  <Button size="sm" variant="outline" className={actionBtn} onClick={() => changeRequestStatus(request.id, "expired")} disabled={actionLoading === request.id}>
                    <XCircle className="h-3.5 w-3.5 mr-1.5" />Expire
                  </Button>
                  <Button size="sm" variant="ghost" className={cn(actionBtn, "text-destructive hover:text-destructive")} onClick={() => deleteRequest(request.id)}>
                    <Trash className="h-3.5 w-3.5 mr-1.5" />Delete
                  </Button>
                </>
              )}

              {status === "expired" && isAdmin && (
                <>
                  <Button size="sm" variant="outline" className={actionBtn} onClick={() => changeRequestStatus(request.id, "active")} disabled={actionLoading === request.id}>
                    <RotateCcw className="h-3.5 w-3.5 mr-1.5" />Reactivate
                  </Button>
                  <Button size="sm" variant="outline" className={cn(actionBtn, "text-emerald-700 dark:text-emerald-300")} onClick={() => changeRequestStatus(request.id, "fulfilled")} disabled={actionLoading === request.id}>
                    <CheckCircle className="h-3.5 w-3.5 mr-1.5" />Fulfill
                  </Button>
                  <Button size="sm" variant="ghost" className={cn(actionBtn, "text-destructive hover:text-destructive")} onClick={() => deleteRequest(request.id)}>
                    <Trash className="h-3.5 w-3.5 mr-1.5" />Delete
                  </Button>
                </>
              )}
            </>
          ) : status === "active" && (
            <Button size="sm" className="h-10 min-h-[40px] px-4 rounded-full text-xs font-display font-bold ml-auto" onClick={() => handleRespond(request)}>
              <Heart className="h-3.5 w-3.5 mr-1.5 fill-white" />
              I can donate
            </Button>
          )}
        </div>
      </article>
    );
  };

  const emptyCopy: Record<string, { title: string; body: string }> = {
    active: { title: "No active requests", body: "There are no open blood requests right now. New requests will appear here instantly." },
    fulfilled: { title: "No fulfilled requests yet", body: "Requests that have been met will be listed here." },
    expired: { title: "No expired requests", body: "Requests that pass their needed-by time will be listed here." },
  };
  const empty = emptyCopy[status] || emptyCopy.active;

  return (
    <>
      {requests.length === 0 ? (
        <div className="flutter-card px-6 py-10 flex flex-col items-center justify-center text-center space-y-3">
          <div className="h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
            {status === "fulfilled" ? <CheckCircle className="h-6 w-6" /> : status === "expired" ? <Clock className="h-6 w-6" /> : <Droplet className="h-6 w-6" />}
          </div>
          <div>
            <p className="font-display font-bold text-sm text-foreground">{empty.title}</p>
            <p className="text-xs text-muted-foreground mt-1 max-w-[260px] mx-auto leading-relaxed">{empty.body}</p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <p className="text-xs font-display font-bold text-muted-foreground">
              {requests.length} {status} {requests.length === 1 ? "request" : "requests"}
            </p>
          </div>
          <div ref={listTopRef} className="scroll-mt-24" />
          {pagedRequests.map(renderRequestCard)}
          <ListPagination
            page={page}
            pageSize={PAGE_SIZE}
            totalItems={requests.length}
            onPageChange={setPage}
            scrollTargetRef={listTopRef}
          />
        </div>
      )}

      <Dialog open={showResponseDialog} onOpenChange={setShowResponseDialog}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg">
              {selectedRequest
                ? isRequestor(selectedRequest)
                  ? "Responses"
                  : "Respond to Request"
                : "Blood Request"}
            </DialogTitle>
          </DialogHeader>
          
          {selectedRequest && isRequestor(selectedRequest) ? (
            <div className="space-y-3 max-h-[60vh] overflow-y-auto">
              {responses.map((response) => (
                <div key={response.id} className="p-3 rounded-xl border border-border bg-muted/30">
                  <div className="flex items-start justify-between mb-2">
                    <div>
                      <p className="font-semibold text-sm">{response.profiles.full_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {response.profiles.blood_group} • {response.profiles.phone}
                      </p>
                    </div>
                    <Badge 
                      variant={
                        response.status === "accepted" ? "default" : 
                        response.status === "rejected" ? "destructive" : 
                        "outline"
                      }
                      className="text-xs"
                    >
                      {response.status}
                    </Badge>
                  </div>
                  {response.message && (
                    <p className="text-xs text-muted-foreground mb-3">{response.message}</p>
                  )}
                  {response.status === "pending" && (
                    <div className="flex gap-2">
                      <Button size="sm" className="h-7 text-xs rounded-lg" onClick={() => updateResponseStatus(response.id, "accepted")}>
                        Accept
                      </Button>
                      <Button size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => updateResponseStatus(response.id, "rejected")}>
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {responses.length === 0 && (
                <div className="flex flex-col items-center justify-center py-8">
                  <MessageSquare className="h-8 w-8 text-muted-foreground mb-2" />
                  <p className="text-sm text-muted-foreground">No responses yet</p>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label className="text-sm">Your Message (Optional)</Label>
                <Textarea
                  value={responseMessage}
                  onChange={(e) => setResponseMessage(e.target.value)}
                  placeholder="Add a message for the requestor..."
                  rows={4}
                  className="rounded-xl resize-none"
                />
              </div>
              <Button onClick={submitResponse} className="w-full rounded-xl" disabled={!selectedRequest}>
                Send Response
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Share Card Dialog */}
      {shareRequest && (
        <BloodRequestShareCard
          request={shareRequest}
          open={!!shareRequest}
          onOpenChange={(open) => !open && setShareRequest(null)}
        />
      )}
    </>
  );
};

export default BloodRequests;
