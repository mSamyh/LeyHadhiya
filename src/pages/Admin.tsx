import { useEffect, useState, useMemo, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Edit, Trash2, Plus, Settings as SettingsIcon, History, Search, X, CalendarIcon, Heart, MapPin, MessageSquare, Radio, Sparkles } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import { AdminShell, ADMIN_TAB_ORDER, type AdminTabValue } from "@/components/admin/AdminShell";
import { AdminOverviewPanel, type OverviewExtraKpis } from "@/components/admin/AdminOverviewPanel";
import { AdminDonorsPanel } from "@/components/admin/AdminDonorsPanel";
import { AdminRequestsPanel } from "@/components/admin/AdminRequestsPanel";

import { UserRoleManager } from "@/components/UserRoleManager";
import { ListPagination, usePagedItems } from "@/components/ListPagination";
import { TelegramConfigManager } from "@/components/TelegramConfigManager";
import { NotificationMessagesManager } from "@/components/NotificationMessagesManager";
import { WellnessCheckHistory } from "@/components/WellnessCheckHistory";
import { RewardsAdminPanel } from "@/components/RewardsAdminPanel";
import { AchievementsAdminPanel } from "@/components/AchievementsAdminPanel";
import { MerchantAdminPanel } from "@/components/MerchantAdminPanel";
import { HospitalAdminPanel } from "@/components/HospitalAdminPanel";
import { HospitalNamesPanel } from "@/components/HospitalNamesPanel";
import { HospitalCombobox } from "@/components/HospitalCombobox";
import { RedemptionAuditPanel } from "@/components/RedemptionAuditPanel";
import { PointsAuditPanel } from "@/components/PointsAuditPanel";
import { StoryShareDialog } from "@/components/StoryShareDialog";
import { renderRequestStory, requestShareUrl } from "@/lib/storyShare";
import { getDonorDisplayStatus } from "@/lib/donorCooldown";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { format } from "date-fns";
import { awardDonationPoints, deductDonationPoints, syncLastDonationDate } from "@/lib/donationPoints";
import { cn } from "@/lib/utils";

interface DonorProfile {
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

const TAB_ORDER = ADMIN_TAB_ORDER;
type TabValue = AdminTabValue;

const Admin = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (() => {
    const q = searchParams.get("tab") as TabValue | null;
    return q && (TAB_ORDER as readonly string[]).includes(q) ? q : "overview";
  })();

  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [donors, setDonors] = useState<DonorProfile[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [donations, setDonations] = useState<any[]>([]);
  const [atolls, setAtolls] = useState<any[]>([]);
  const [islands, setIslands] = useState<any[]>([]);
  const [smsTemplate, setSmsTemplate] = useState("");
  const [newAtoll, setNewAtoll] = useState("");
  const [newIsland, setNewIsland] = useState("");
  const [selectedAtollForIsland, setSelectedAtollForIsland] = useState("");
  const [pointsPerDonation, setPointsPerDonation] = useState(100);
  const [activeTab, setActiveTab] = useState<TabValue>(initialTab);
  const [donorBloodGroupJump, setDonorBloodGroupJump] = useState<string>("all");
  const [donationSearch, setDonationSearch] = useState("");
  const [storyRequest, setStoryRequest] = useState<any | null>(null);
  const [hospitalSubTab, setHospitalSubTab] = useState<"portals" | "directory">("portals");
  const [rewardsSubTab, setRewardsSubTab] = useState<"rewards" | "achievements">("rewards");
  const [settingsSubTab, setSettingsSubTab] = useState<"locations" | "sms" | "telegram" | "wellness">("locations");

  const [extraKpis, setExtraKpis] = useState<OverviewExtraKpis>({
    totalPointsIssued: 0,
    activeHospitals: 0,
    vouchersRedeemed: 0,
    integrityIssues: 0,
    pushTokensCount: null,
    gatewayOnline: null,
    gatewayDeviceName: null,
    gatewayQueuedCount: 0,
  });

  // Dialog states
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [historyDialogOpen, setHistoryDialogOpen] = useState(false);
  const [editDonationDialogOpen, setEditDonationDialogOpen] = useState(false);
  const [editRequestDialogOpen, setEditRequestDialogOpen] = useState(false);
  const [selectedDonor, setSelectedDonor] = useState<DonorProfile | null>(null);
  const [selectedDonation, setSelectedDonation] = useState<any | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<any | null>(null);

  // AlertDialog states for deletions
  const [deleteDonorDialog, setDeleteDonorDialog] = useState<{ open: boolean; donor: DonorProfile | null }>({ open: false, donor: null });
  const [deleteDonationDialog, setDeleteDonationDialog] = useState<{ open: boolean; donationId: string; donorName: string }>({ open: false, donationId: "", donorName: "" });
  const [deleteRequestDialog, setDeleteRequestDialog] = useState<{ open: boolean; request: any | null }>({ open: false, request: null });

  // Edit form states
  const [editForm, setEditForm] = useState({
    full_name: "",
    blood_group: "",
    phone: "",
    district: "",
    address: "",
    title: "",
    title_color: "",
  });

  // History form states
  const [historyForm, setHistoryForm] = useState({
    donation_date: new Date(),
    hospital_name: "",
    units_donated: 1,
    notes: "",
  });

  // Edit donation form states
  const [editDonationForm, setEditDonationForm] = useState({
    donation_date: new Date(),
    hospital_name: "",
    units_donated: 1,
    notes: "",
  });

  // Edit request form states
  const [editRequestForm, setEditRequestForm] = useState({
    patient_name: "",
    blood_group: "",
    hospital_name: "",
    contact_name: "",
    contact_phone: "",
    units_needed: 1,
    urgency: "",
    notes: "",
  });

  const navigate = useNavigate();
  const { toast } = useToast();

  // Keep activeTab in sync with ?tab= query param
  useEffect(() => {
    const q = searchParams.get("tab") as TabValue | null;
    if (q && (TAB_ORDER as readonly string[]).includes(q) && q !== activeTab) {
      setActiveTab(q);
    }
  }, [searchParams]);

  const handleSelectTab = (tab: TabValue) => {
    setActiveTab(tab);
    setSearchParams(tab === "overview" ? {} : { tab }, { replace: true });
  };


  // Calculate active tab index for swipe
  const activeTabIndex = useMemo(() => TAB_ORDER.indexOf(activeTab), [activeTab]);

  const handleTabIndexChange = (newIndex: number) => {
    if (newIndex >= 0 && newIndex < TAB_ORDER.length) {
      setActiveTab(TAB_ORDER[newIndex]);
    }
  };

  useEffect(() => {
    checkAdminAccess();
  }, []);

  const checkAdminAccess = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    
    if (!user) {
      navigate("/auth");
      return;
    }

    const { data } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .single();

    if (!data) {
      toast({
        variant: "destructive",
        title: "Access denied",
        description: "You don't have admin permissions",
      });
      navigate("/");
      return;
    }

    setIsAdmin(true);
    fetchData();
  };

  const fetchData = async () => {
    const [donorsData, requestsData, donationsData, atollsData, islandsData, templateData, pointsData] = await Promise.all([
      supabase.from("profiles").select("*").order("created_at", { ascending: false }),
      supabase.from("blood_requests").select("*").order("created_at", { ascending: false }),
      supabase.from("donation_history").select("*, profiles(full_name)").order("created_at", { ascending: false }),
      supabase.from("atolls").select("*").order("name"),
      supabase.from("islands").select("*, atolls(name)").order("name"),
      supabase.from("sms_templates").select("*").eq("template_name", "blood_request_notification").maybeSingle(),
      supabase.from("reward_settings").select("setting_value").eq("setting_key", "points_per_donation").single(),
    ]);

    if (donorsData.data) setDonors(donorsData.data);
    
    if (requestsData.data) {
      const requestsWithProfiles = await Promise.all(
        requestsData.data.map(async (request) => {
          if (request.requested_by) {
            const { data: profile } = await supabase
              .from("profiles")
              .select("full_name")
              .eq("id", request.requested_by)
              .single();
            return { ...request, requester_name: profile?.full_name || "Unknown" };
          }
          return { ...request, requester_name: "Unknown" };
        })
      );
      setRequests(requestsWithProfiles);
    }
    
    if (donationsData.data) setDonations(donationsData.data);
    if (atollsData.data) setAtolls(atollsData.data);
    if (islandsData.data) setIslands(islandsData.data);
    if (templateData.data) setSmsTemplate(templateData.data.template_body);
    if (pointsData.data) setPointsPerDonation(parseInt(pointsData.data.setting_value));

    try {
      const db = supabase as any;
      const [dpRes, hospCountRes, redRes, intRes, pushRes, gwDevRes, gwQueueRes] = await Promise.all([
        supabase.from("donor_points").select("lifetime_points"),
        supabase.from("hospitals").select("id", { count: "exact", head: true }).eq("is_active", true),
        supabase.from("redemption_history").select("id", { count: "exact", head: true }).eq("status", "verified"),
        supabase.rpc("validate_points_integrity"),
        db.from("push_tokens").select("id", { count: "exact", head: true }).then((r: any) => r, () => ({ count: null })),
        db.from("sms_gateway_devices").select("name, last_seen_at, is_active").eq("is_active", true).order("last_seen_at", { ascending: false }).limit(5).then((r: any) => r, () => ({ data: null })),
        db.from("sms_gateway_queue").select("id", { count: "exact", head: true }).eq("status", "queued").then((r: any) => r, () => ({ count: 0 })),
      ]);
      const sumPts = (dpRes.data || []).reduce((acc: number, row: any) => acc + (row.lifetime_points || 0), 0);
      const gwList = Array.isArray(gwDevRes?.data) ? gwDevRes.data : [];
      const nowMs = Date.now();
      const onlineDev = gwList.find((d: any) => d.last_seen_at && nowMs - new Date(d.last_seen_at).getTime() < 120_000);
      setExtraKpis({
        totalPointsIssued: sumPts,
        activeHospitals: hospCountRes.count || 0,
        vouchersRedeemed: redRes.count || 0,
        integrityIssues: Array.isArray(intRes.data) ? intRes.data.length : 0,
        pushTokensCount: typeof pushRes?.count === "number" ? pushRes.count : null,
        gatewayOnline: gwDevRes?.data ? !!onlineDev : null,
        gatewayDeviceName: onlineDev?.name ?? gwList[0]?.name ?? null,
        gatewayQueuedCount: typeof gwQueueRes?.count === "number" ? gwQueueRes.count : 0,
      });
    } catch {
      // non-blocking KPIs
    }
    setLoading(false);
  };

  // Use shared utility functions for points management
  const awardPoints = async (donorId: string, donationId: string, hospitalName: string) => {
    await awardDonationPoints(donorId, donationId, hospitalName, pointsPerDonation);
  };

  const deductPoints = async (donorId: string, donationId: string, hospitalName: string) => {
    await deductDonationPoints(donorId, donationId, hospitalName, pointsPerDonation);
  };

  const openEditDialog = (donor: DonorProfile) => {
    setSelectedDonor(donor);
    setEditForm({
      full_name: donor.full_name,
      blood_group: donor.blood_group,
      phone: donor.phone,
      district: donor.district || "",
      address: donor.address || "",
      title: donor.title || "",
      title_color: donor.title_color || "",
    });
    setEditDialogOpen(true);
  };

  const openHistoryDialog = (donor: DonorProfile) => {
    setSelectedDonor(donor);
    setHistoryForm({
      donation_date: new Date(),
      hospital_name: "",
      units_donated: 1,
      notes: "",
    });
    setHistoryDialogOpen(true);
  };

  const handleEditSave = async () => {
    if (!selectedDonor) return;

    const { error } = await supabase
      .from("profiles")
      .update(editForm)
      .eq("id", selectedDonor.id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: error.message,
      });
    } else {
      toast({ title: "Donor updated successfully" });
      setEditDialogOpen(false);
      fetchData();
    }
  };

  const handleHistoryAdd = async () => {
    if (!selectedDonor) return;

    const { data: newDonation, error } = await supabase
      .from("donation_history")
      .insert({
        donor_id: selectedDonor.id,
        donation_date: format(historyForm.donation_date, "yyyy-MM-dd"),
        hospital_name: historyForm.hospital_name,
        units_donated: historyForm.units_donated,
        notes: historyForm.notes,
      })
      .select()
      .single();

    if (error) {
      toast({
        variant: "destructive",
        title: "Failed to add donation history",
        description: error.message,
      });
    } else {
      if (newDonation) {
        await awardPoints(selectedDonor.id, newDonation.id, historyForm.hospital_name);
      }

      await supabase
        .from("profiles")
        .update({ last_donation_date: format(historyForm.donation_date, "yyyy-MM-dd") })
        .eq("id", selectedDonor.id);

      toast({ title: "Donation history added successfully" });
      setHistoryDialogOpen(false);
      fetchData();
    }
  };


  const confirmDeleteDonor = async () => {
    const donor = deleteDonorDialog.donor;
    if (!donor) return;

    const { error } = await supabase.from("profiles").delete().eq("id", donor.id);
    
    if (error) {
      toast({
        variant: "destructive",
        title: "Delete failed",
        description: error.message,
      });
    } else {
      toast({ title: "Donor deleted successfully" });
      fetchData();
    }
    setDeleteDonorDialog({ open: false, donor: null });
  };

  const handleDeleteDonor = (donor: DonorProfile) => {
    setDeleteDonorDialog({ open: true, donor });
  };

  const openEditDonationDialog = (donation: any) => {
    setSelectedDonation(donation);
    setEditDonationForm({
      donation_date: new Date(donation.donation_date),
      hospital_name: donation.hospital_name,
      units_donated: donation.units_donated || 1,
      notes: donation.notes || "",
    });
    setEditDonationDialogOpen(true);
  };

  const handleEditDonationSave = async () => {
    if (!selectedDonation) return;

    const { error } = await supabase
      .from("donation_history")
      .update({
        donation_date: format(editDonationForm.donation_date, "yyyy-MM-dd"),
        hospital_name: editDonationForm.hospital_name,
        units_donated: editDonationForm.units_donated,
        notes: editDonationForm.notes,
      })
      .eq("id", selectedDonation.id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: error.message,
      });
    } else {
      toast({ title: "Donation updated successfully" });
      setEditDonationDialogOpen(false);
      fetchData();
    }
  };


  const confirmDeleteDonation = async () => {
    const { donationId, donorName } = deleteDonationDialog;
    if (!donationId) return;
    setDeleteDonationDialog({ open: false, donationId: "", donorName: "" });
    await executeDeleteDonation(donationId);
  };

  const handleDeleteDonation = (donationId: string, donorName: string) => {
    setDeleteDonationDialog({ open: true, donationId, donorName });
  };

  const executeDeleteDonation = async (donationId: string) => {

    const { data: donation } = await supabase
      .from("donation_history")
      .select("donor_id, hospital_name")
      .eq("id", donationId)
      .single();

    if (donation) {
      await deductPoints(donation.donor_id, donationId, donation.hospital_name);
    }

    const { error } = await supabase
      .from("donation_history")
      .delete()
      .eq("id", donationId);

    if (error) {
      toast({
        variant: "destructive",
        title: "Delete failed",
        description: error.message,
      });
    } else {
      if (donation) {
        const { data: remaining } = await supabase
          .from("donation_history")
          .select("donation_date")
          .eq("donor_id", donation.donor_id)
          .order("donation_date", { ascending: false })
          .limit(1);

        if (!remaining || remaining.length === 0) {
          await supabase
            .from("profiles")
            .update({ 
              last_donation_date: null,
              availability_status: 'available'
            })
            .eq("id", donation.donor_id);
        } else {
          await supabase
            .from("profiles")
            .update({ last_donation_date: remaining[0].donation_date })
            .eq("id", donation.donor_id);
        }
      }
      
      toast({ title: "Donation deleted successfully" });
      fetchData();
    }
  };

  const requestsTopRef = useRef<HTMLDivElement>(null);
  const {
    page: requestsPage,
    setPage: setRequestsPage,
    pageItems: pagedRequests,
  } = usePagedItems(requests, 15);
  const donationsByDonor = donations.reduce((acc: any, donation: any) => {
    const donorId = donation.donor_id;
    if (!acc[donorId]) {
      acc[donorId] = {
        donor: donation.profiles,
        donations: [],
      };
    }
    acc[donorId].donations.push(donation);
    return acc;
  }, {});

  const donationGroups = Object.entries(donationsByDonor);
  const donationsTopRef = useRef<HTMLDivElement>(null);
  const {
    page: donationsPage,
    setPage: setDonationsPage,
    pageItems: pagedDonationGroups,
  } = usePagedItems(donationGroups, 15);


  const updateRequestStatus = async (id: string, status: string) => {
    const request = requests.find(r => r.id === id);
    
    const { error } = await supabase
      .from("blood_requests")
      .update({ status })
      .eq("id", id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: error.message,
      });
    } else {
      if (request) {
        const { notifyBloodRequestUpdate } = await import("@/lib/telegramNotifications");
        await notifyBloodRequestUpdate({
          patient_name: request.patient_name,
          blood_group: request.blood_group,
          status
        });
      }
      
      toast({
        title: "Status updated",
        description: `Request marked as ${status}`,
      });
      fetchData();
    }
  };

  const openEditRequestDialog = (request: any) => {
    setSelectedRequest(request);
    setEditRequestForm({
      patient_name: request.patient_name,
      blood_group: request.blood_group,
      hospital_name: request.hospital_name,
      contact_name: request.contact_name,
      contact_phone: request.contact_phone,
      units_needed: request.units_needed,
      urgency: request.urgency,
      notes: request.notes || "",
    });
    setEditRequestDialogOpen(true);
  };

  const handleEditRequestSave = async () => {
    if (!selectedRequest) return;

    const { error } = await supabase
      .from("blood_requests")
      .update({
        patient_name: editRequestForm.patient_name,
        blood_group: editRequestForm.blood_group,
        hospital_name: editRequestForm.hospital_name,
        contact_name: editRequestForm.contact_name,
        contact_phone: editRequestForm.contact_phone,
        units_needed: editRequestForm.units_needed,
        urgency: editRequestForm.urgency,
        notes: editRequestForm.notes,
      })
      .eq("id", selectedRequest.id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: error.message,
      });
    } else {
      toast({
        title: "Request updated",
        description: "Blood request has been updated successfully",
      });
      setEditRequestDialogOpen(false);
      fetchData();
    }
  };


  const confirmDeleteRequest = async () => {
    const request = deleteRequestDialog.request;
    if (!request) return;
    setDeleteRequestDialog({ open: false, request: null });
    await executeDeleteRequest(request);
  };

  const handleDeleteRequest = (request: any) => {
    setDeleteRequestDialog({ open: true, request });
  };

  const executeDeleteRequest = async (request: any) => {

    const { error } = await supabase
      .from("blood_requests")
      .delete()
      .eq("id", request.id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Delete failed",
        description: error.message,
      });
    } else {
      const { data: { user } } = await supabase.auth.getUser();
      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user?.id)
        .single();

      const { notifyBloodRequestDeleted } = await import("@/lib/telegramNotifications");
      await notifyBloodRequestDeleted({
        patient_name: request.patient_name,
        blood_group: request.blood_group,
        hospital_name: request.hospital_name,
        deleted_by: profile?.full_name || "Admin",
      });

      toast({
        title: "Request deleted",
        description: "Blood request has been deleted successfully",
      });
      fetchData();
    }
  };

  const addAtoll = async () => {
    if (!newAtoll) return;

    const { error } = await supabase
      .from("atolls")
      .insert({ name: newAtoll });

    if (error) {
      toast({
        variant: "destructive",
        title: "Failed to add atoll",
        description: error.message,
      });
    } else {
      toast({ title: "Atoll added successfully" });
      setNewAtoll("");
      fetchData();
    }
  };

  const addIsland = async () => {
    if (!newIsland || !selectedAtollForIsland) return;

    const { error } = await supabase
      .from("islands")
      .insert({ 
        atoll_id: selectedAtollForIsland,
        name: newIsland 
      });

    if (error) {
      toast({
        variant: "destructive",
        title: "Failed to add island",
        description: error.message,
      });
    } else {
      toast({ title: "Island added successfully" });
      setNewIsland("");
      fetchData();
    }
  };

  const updateSmsTemplate = async () => {
    const { error } = await supabase
      .from("sms_templates")
      .update({ template_body: smsTemplate })
      .eq("template_name", "blood_request_notification");

    if (error) {
      toast({
        variant: "destructive",
        title: "Failed to update template",
        description: error.message,
      });
    } else {
      toast({ title: "SMS template updated successfully" });
    }
  };

  const deleteAtoll = async (id: string) => {
    const { error } = await supabase
      .from("atolls")
      .delete()
      .eq("id", id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Failed to delete atoll",
        description: error.message,
      });
    } else {
      toast({ title: "Atoll deleted successfully" });
      fetchData();
    }
  };

  const deleteIsland = async (id: string) => {
    const { error } = await supabase
      .from("islands")
      .delete()
      .eq("id", id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Failed to delete island",
        description: error.message,
      });
    } else {
      toast({ title: "Island deleted successfully" });
      fetchData();
    }
  };


  const handleToggleDonorAvailability = async (donor: DonorProfile) => {
    const currentlyAvailable = getDonorDisplayStatus(donor) === "available";
    const nextAvailable = !currentlyAvailable;
    const nextStatus = nextAvailable ? "available" : "unavailable";

    const { error } = await supabase
      .from("profiles")
      .update({
        is_available: nextAvailable,
        availability_status: nextStatus,
        ...(nextAvailable ? { unavailable_reason: null } : {}),
      })
      .eq("id", donor.id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Could not update availability",
        description: error.message,
      });
      return;
    }

    setDonors((prev) =>
      prev.map((d) =>
        d.id === donor.id
          ? {
              ...d,
              is_available: nextAvailable,
              availability_status: nextStatus,
              ...(nextAvailable ? { unavailable_reason: undefined } : {}),
            }
          : d
      )
    );
    toast({
      title: nextAvailable ? "Marked Available" : "Marked Unavailable",
      description: `${donor.full_name} is now ${nextStatus}.`,
    });
  };

  const filteredDonations = useMemo(() => {
    const q = donationSearch.trim().toLowerCase();
    if (!q) return donations;
    return donations.filter((d) => {
      const hay = [d.profiles?.full_name, d.hospital_name, d.notes, d.donation_date]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [donations, donationSearch]);

  const { page: donationPage, setPage: setDonationPage, pageItems: pagedDonations } = usePagedItems(filteredDonations, 15, donationSearch);
  const activeRequestsCount = useMemo(() => requests.filter((r) => r.status === "active").length, [requests]);

  if (loading || !isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 rounded-full border-[3px] border-[#BE001C] border-t-transparent animate-spin" />
          <p className="text-xs font-semibold text-muted-foreground">Loading Admin Portal…</p>
        </div>
      </div>
    );
  }

  return (
    <AdminShell
      activeSection={activeTab}
      onSelectTab={handleSelectTab}
      activeRequestsCount={activeRequestsCount}
      gatewayOnline={extraKpis.gatewayOnline}
      gatewayDeviceName={extraKpis.gatewayDeviceName}
    >
      <Tabs value={activeTab} onValueChange={(v) => handleSelectTab(v as TabValue)} className="space-y-5">
        {/* Executive Overview */}
        <TabsContent value="overview" className="mt-0">
          <AdminOverviewPanel
            donors={donors}
            requests={requests}
            donations={donations}
            extraKpis={extraKpis}
            onNavigateTab={handleSelectTab}
            onFilterDonorsByBloodGroup={(bg) => {
              setDonorBloodGroupJump(bg);
              handleSelectTab("donors");
            }}
            onMarkRequestFulfilled={(id) => updateRequestStatus(id, "fulfilled")}
            onShareRequestStory={(req) => setStoryRequest(req)}
          />
        </TabsContent>

        {/* Donors Directory */}
        <TabsContent value="donors" className="mt-0">
          <AdminDonorsPanel
            donors={donors}
            initialBloodGroup={donorBloodGroupJump}
            onClearInitialBloodGroup={() => setDonorBloodGroupJump("all")}
            onToggleAvailability={handleToggleDonorAvailability}
            onLogDonation={openHistoryDialog}
            onEditDonor={openEditDialog}
            onDeleteDonor={handleDeleteDonor}
          />
        </TabsContent>

        {/* Blood Requests Queue */}
        <TabsContent value="requests" className="mt-0">
          <AdminRequestsPanel
            requests={requests}
            onUpdateStatus={updateRequestStatus}
            onEditRequest={openEditRequestDialog}
            onDeleteRequest={handleDeleteRequest}
            onShareStory={(req) => setStoryRequest(req)}
          />
        </TabsContent>

        {/* Donations History */}
        <TabsContent value="donations" className="mt-0 space-y-4">
          <div ref={donationsTopRef} className="rounded-2xl border border-border/60 bg-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={donationSearch}
                onChange={(e) => {
                  setDonationSearch(e.target.value);
                  setDonationPage(1);
                }}
                placeholder="Search donor name, hospital, notes…"
                className="pl-9 pr-9 h-10 rounded-xl bg-background border-border/60 text-sm"
              />
              {donationSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setDonationSearch("");
                    setDonationPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <span className="text-xs font-semibold text-muted-foreground tabular-nums">
              Showing <strong className="text-foreground">{filteredDonations.length}</strong> of {donations.length} donations
            </span>
          </div>

          {filteredDonations.length === 0 ? (
            <div className="rounded-2xl border border-border/60 bg-card p-10 text-center">
              <History className="h-6 w-6 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-bold">No donations found</p>
              <p className="text-xs text-muted-foreground mt-1">Log a donation from the Donors tab or adjust your search.</p>
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {pagedDonations.map((donation) => (
                  <div key={donation.id} className="rounded-2xl border border-border/60 bg-card p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{donation.profiles?.full_name || "Unknown Donor"}</p>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">{donation.hospital_name || "—"}</p>
                      </div>
                      <span className="shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                        {donation.units_donated || 1} unit{(donation.units_donated || 1) > 1 ? "s" : ""}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>{donation.donation_date ? format(new Date(donation.donation_date), "MMM d, yyyy") : "—"}</span>
                      <div className="flex items-center gap-1">
                        <Button size="icon" variant="outline" className="h-8 w-8 rounded-lg border-border/60" onClick={() => openEditDonationDialog(donation)}>
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8 rounded-lg border-border/60 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => handleDeleteDonation(donation.id, donation.profiles?.full_name || "this donor")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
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
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider">Date</TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider">Hospital</TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider">Units</TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider">Notes</TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pagedDonations.map((donation) => (
                      <TableRow key={donation.id} className="border-b border-border/50 last:border-b-0">
                        <TableCell className="font-semibold text-sm">{donation.profiles?.full_name || "Unknown"}</TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {donation.donation_date ? format(new Date(donation.donation_date), "MMM d, yyyy") : "—"}
                        </TableCell>
                        <TableCell className="text-xs">{donation.hospital_name || "—"}</TableCell>
                        <TableCell>
                          <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                            {donation.units_donated || 1}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-[220px] truncate">
                          {donation.notes || "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button size="sm" variant="ghost" className="h-8 px-2 rounded-lg" onClick={() => openEditDonationDialog(donation)}>
                              <Edit className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2 rounded-lg text-destructive hover:text-destructive hover:bg-destructive/10"
                              onClick={() => handleDeleteDonation(donation.id, donation.profiles?.full_name || "this donor")}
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
                page={donationPage}
                pageSize={15}
                totalItems={filteredDonations.length}
                onPageChange={setDonationPage}
                scrollTargetRef={donationsTopRef}
              />
            </>
          )}
        </TabsContent>

        {/* Settings Tab */}
        <TabsContent value="settings" className="space-y-4 mt-0">
          {/* Top Compact Status Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-border/60 bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Locations</span>
                <div className="h-8 w-8 rounded-xl bg-[#BE001C]/10 text-[#BE001C] flex items-center justify-center shrink-0">
                  <MapPin className="h-4 w-4" />
                </div>
              </div>
              <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{atolls.length}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">{islands.length} islands configured</p>
            </div>

            <div className="rounded-2xl border border-border/60 bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">SMS Gateway</span>
                <div
                  className={cn(
                    "h-8 w-8 rounded-xl flex items-center justify-center shrink-0",
                    extraKpis.gatewayOnline
                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  )}
                >
                  <Radio className="h-4 w-4" />
                </div>
              </div>
              <p className="font-display font-extrabold text-xl tabular-nums mt-2">
                {extraKpis.gatewayOnline === null ? "Checking" : extraKpis.gatewayOnline ? "Online" : "Offline"}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                {extraKpis.gatewayDeviceName || "Android Gateway"}
              </p>
            </div>

            <div className="rounded-2xl border border-border/60 bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">SMS Template</span>
                <div className="h-8 w-8 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <MessageSquare className="h-4 w-4" />
                </div>
              </div>
              <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{smsTemplate.length}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                chars · {Math.max(1, Math.ceil(smsTemplate.length / 160))} SMS segment{smsTemplate.length > 160 ? "s" : ""}
              </p>
            </div>

            <div className="rounded-2xl border border-border/60 bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Donation Pts</span>
                <div className="h-8 w-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Sparkles className="h-4 w-4" />
                </div>
              </div>
              <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{pointsPerDonation}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">pts awarded per log</p>
            </div>
          </div>

          {/* Segmented Section Switcher */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {(
              [
                { key: "locations", label: "Locations" },
                { key: "sms", label: "SMS & Messaging" },
                { key: "telegram", label: "Telegram Bot" },
                { key: "wellness", label: "Wellness Logs" },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setSettingsSubTab(item.key)}
                className={cn(
                  "shrink-0 min-h-[38px] px-4 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap",
                  settingsSubTab === item.key
                    ? "bg-[#BE001C] text-white"
                    : "bg-card text-muted-foreground border border-border/60 hover:text-foreground"
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* 1. Locations (Atolls & Islands) */}
          {settingsSubTab === "locations" && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-border/60 bg-card p-5 space-y-4">
                <div>
                  <h3 className="font-display font-bold text-base flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[#BE001C]" />
                    Atolls ({atolls.length})
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Reference atolls available across registration & filters</p>
                </div>
                <div className="flex gap-2">
                  <Input
                    placeholder="New atoll name"
                    value={newAtoll}
                    onChange={(e) => setNewAtoll(e.target.value)}
                    className="flex-1 rounded-xl border-border/60 bg-background"
                  />
                  <Button onClick={addAtoll} className="shrink-0 rounded-xl bg-[#BE001C] hover:bg-[#A30018] text-white">
                    <Plus className="h-4 w-4 mr-1" /> Add
                  </Button>
                </div>
                <ScrollArea className="h-64 border border-border/60 rounded-xl p-2 bg-background">
                  <div className="space-y-1">
                    {atolls.map((atoll) => (
                      <div key={atoll.id} className="flex items-center justify-between px-3 py-2 hover:bg-muted/50 rounded-lg transition-colors">
                        <span className="text-sm font-medium">{atoll.name}</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => deleteAtoll(atoll.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </div>

              <div className="rounded-2xl border border-border/60 bg-card p-5 space-y-4">
                <div>
                  <h3 className="font-display font-bold text-base flex items-center gap-2">
                    <SettingsIcon className="h-4 w-4 text-[#BE001C]" />
                    Islands ({islands.length})
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Add or manage islands grouped by atoll</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Select value={selectedAtollForIsland} onValueChange={setSelectedAtollForIsland}>
                    <SelectTrigger className="w-full sm:w-36 rounded-xl border-border/60 bg-background">
                      <SelectValue placeholder="Select Atoll" />
                    </SelectTrigger>
                    <SelectContent>
                      {atolls.map((atoll) => (
                        <SelectItem key={atoll.id} value={atoll.id}>
                          {atoll.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex gap-2 flex-1">
                    <Input
                      placeholder="Island name"
                      value={newIsland}
                      onChange={(e) => setNewIsland(e.target.value)}
                      className="flex-1 rounded-xl border-border/60 bg-background"
                    />
                    <Button onClick={addIsland} className="shrink-0 rounded-xl bg-[#BE001C] hover:bg-[#A30018] text-white">
                      <Plus className="h-4 w-4 mr-1" /> Add
                    </Button>
                  </div>
                </div>
                <ScrollArea className="h-64 border border-border/60 rounded-xl px-3 py-1 bg-background">
                  <Accordion type="multiple" className="w-full">
                    {atolls.map((atoll) => {
                      const atollIslands = islands.filter((i: any) => i.atolls?.name === atoll.name);
                      return (
                        <AccordionItem key={atoll.id} value={atoll.id} className="border-b border-border/40 last:border-b-0">
                          <AccordionTrigger className="text-sm py-2.5 hover:no-underline">
                            <span className="flex items-center gap-2 font-semibold">
                              {atoll.name}
                              <Badge variant="secondary" className="text-[10px] rounded-full">{atollIslands.length}</Badge>
                            </span>
                          </AccordionTrigger>
                          <AccordionContent className="pt-0 pb-2.5">
                            {atollIslands.length === 0 ? (
                              <p className="text-xs text-muted-foreground pl-2">No islands</p>
                            ) : (
                              <div className="space-y-1 pl-2">
                                {atollIslands.map((island: any) => (
                                  <div key={island.id} className="flex items-center justify-between p-2 bg-card border border-border/50 rounded-lg">
                                    <span className="text-xs font-medium">{island.name}</span>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-6 w-6 p-0 text-destructive hover:text-destructive"
                                      onClick={() => deleteIsland(island.id)}
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </AccordionContent>
                        </AccordionItem>
                      );
                    })}
                  </Accordion>
                </ScrollArea>
              </div>
            </div>
          )}

          {/* 2. SMS & Messaging */}
          {settingsSubTab === "sms" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-border/60 bg-card p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display font-bold text-base">Blood Request SMS Template</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Default SMS template sent when alerting matching donors about a blood request
                    </p>
                  </div>
                  <span className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold bg-muted text-muted-foreground tabular-nums">
                    {smsTemplate.length} chars
                  </span>
                </div>
                <Textarea
                  value={smsTemplate}
                  onChange={(e) => setSmsTemplate(e.target.value)}
                  rows={5}
                  className="font-mono text-xs rounded-xl border-border/60 bg-background"
                />
                <Button
                  onClick={updateSmsTemplate}
                  className="w-full sm:w-auto rounded-xl h-10 px-5 text-xs font-semibold bg-[#BE001C] hover:bg-[#A30018] text-white"
                >
                  Save SMS Template
                </Button>
              </div>

              <NotificationMessagesManager />
            </div>
          )}

          {/* 3. Telegram Bot */}
          {settingsSubTab === "telegram" && <TelegramConfigManager />}

          {/* 4. Wellness Logs */}
          {settingsSubTab === "wellness" && <WellnessCheckHistory />}
        </TabsContent>

        {/* Rewards Tab */}
        <TabsContent value="rewards" className="space-y-4 mt-0">
          <div className="inline-flex items-center p-1 rounded-xl border border-border/60 bg-card">
            <button
              type="button"
              onClick={() => setRewardsSubTab("rewards")}
              className={cn(
                "px-3.5 py-2 rounded-lg text-xs font-bold transition-colors",
                rewardsSubTab === "rewards" ? "bg-[#BE001C] text-white" : "text-muted-foreground hover:text-foreground"
              )}
            >
              Rewards & Vouchers
            </button>
            <button
              type="button"
              onClick={() => setRewardsSubTab("achievements")}
              className={cn(
                "px-3.5 py-2 rounded-lg text-xs font-bold transition-colors",
                rewardsSubTab === "achievements" ? "bg-[#BE001C] text-white" : "text-muted-foreground hover:text-foreground"
              )}
            >
              Achievements & Badges
            </button>
          </div>
          {rewardsSubTab === "rewards" ? <RewardsAdminPanel /> : <AchievementsAdminPanel />}
        </TabsContent>

        {/* Merchants Tab */}
        <TabsContent value="merchants" className="mt-0">
          <MerchantAdminPanel />
        </TabsContent>

        {/* Hospitals Tab */}
        <TabsContent value="hospitals" className="mt-0 space-y-4">
          <div className="inline-flex items-center p-1 rounded-xl border border-border/60 bg-card">
            <button
              type="button"
              onClick={() => setHospitalSubTab("portals")}
              className={cn(
                "px-3.5 py-2 rounded-lg text-xs font-bold transition-colors",
                hospitalSubTab === "portals" ? "bg-[#BE001C] text-white" : "text-muted-foreground hover:text-foreground"
              )}
            >
              Portal Accounts
            </button>
            <button
              type="button"
              onClick={() => setHospitalSubTab("directory")}
              className={cn(
                "px-3.5 py-2 rounded-lg text-xs font-bold transition-colors",
                hospitalSubTab === "directory" ? "bg-[#BE001C] text-white" : "text-muted-foreground hover:text-foreground"
              )}
            >
              Hospital Directory
            </button>
          </div>
          {hospitalSubTab === "portals" ? <HospitalAdminPanel /> : <HospitalNamesPanel />}
        </TabsContent>

        {/* Audit Tab */}
        <TabsContent value="audit" className="mt-0 space-y-6">
          <PointsAuditPanel />
          <RedemptionAuditPanel />
        </TabsContent>

        {/* Admins Tab */}
        <TabsContent value="admins" className="mt-0">
          <UserRoleManager />
        </TabsContent>
      </Tabs>

      {/* Blood Request Story Card Share Dialog */}
      {storyRequest && (
        <StoryShareDialog
          open={!!storyRequest}
          onOpenChange={(open) => !open && setStoryRequest(null)}
          title="Share Blood Request Story"
          render={() =>
            renderRequestStory({
              id: storyRequest.id,
              patient_name: storyRequest.patient_name,
              blood_group: storyRequest.blood_group,
              units_needed: storyRequest.units_needed || 1,
              hospital_name: storyRequest.hospital_name,
              urgency: storyRequest.urgency || "urgent",
              status: storyRequest.status,
              needed_before: storyRequest.needed_before,
              contact_name: storyRequest.contact_name,
              contact_phone: storyRequest.contact_phone,
            })
          }
          renderKey={`${storyRequest.id}-${storyRequest.status}`}
          filename={`leyhadhiya-request-${storyRequest.blood_group || "blood"}.png`}
          shareTitle={`${storyRequest.blood_group} Blood Needed — LeyHadhiya`}
          shareText={`Urgent: ${storyRequest.blood_group} blood needed at ${storyRequest.hospital_name}. Help save a life via LeyHadhiya!`}
          link={requestShareUrl(storyRequest.id)}
        />
      )}

      {/* Edit Donor Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader className="pb-4 border-b">
            <DialogTitle className="flex items-center gap-2">
              <Edit className="h-5 w-5 text-primary" />
              Edit Donor
            </DialogTitle>
            <DialogDescription>Update donor information</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Personal Info Section */}
            <div className="dialog-section">
              <h4 className="text-sm font-medium text-muted-foreground mb-3">Personal Information</h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Full Name</Label>
                  <Input
                    value={editForm.full_name}
                    onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                    className="h-11 rounded-xl"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Blood Group</Label>
                  <Select
                    value={editForm.blood_group}
                    onValueChange={(value) => setEditForm({ ...editForm, blood_group: value })}
                  >
                    <SelectTrigger className="h-11 rounded-xl">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                        <SelectItem key={bg} value={bg}>{bg}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
            
            {/* Contact Section */}
            <div className="dialog-section">
              <h4 className="text-sm font-medium text-muted-foreground mb-3">Contact & Location</h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Phone</Label>
                  <Input
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="h-11 rounded-xl"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium">District</Label>
                  <Input
                    value={editForm.district}
                    onChange={(e) => setEditForm({ ...editForm, district: e.target.value })}
                    className="h-11 rounded-xl"
                  />
                </div>
              </div>
              <div className="space-y-2 mt-4">
                <Label className="text-sm font-medium">Address</Label>
                <Textarea
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  rows={2}
                  className="rounded-xl resize-none"
                />
              </div>
            </div>
            
            {/* Title Section */}
            <div className="dialog-section">
              <h4 className="text-sm font-medium text-muted-foreground mb-3">Title Badge (Optional)</h4>
              <div className="space-y-2">
                <Label className="text-sm font-medium">Title</Label>
                <Input
                  value={editForm.title}
                  onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                  placeholder="e.g., Founder, Volunteer"
                  className="h-11 rounded-xl"
                />
              </div>
              {editForm.title && (
                <div className="space-y-2 mt-3">
                  <Label className="text-sm font-medium">Title Badge Color</Label>
                  <div className="grid grid-cols-6 gap-2">
                    {[
                      { name: "Default", value: "", hex: "#6b7280" },
                      { name: "Red", value: "#ef4444", hex: "#ef4444" },
                      { name: "Blue", value: "#3b82f6", hex: "#3b82f6" },
                      { name: "Green", value: "#22c55e", hex: "#22c55e" },
                      { name: "Yellow", value: "#eab308", hex: "#eab308" },
                      { name: "Purple", value: "#a855f7", hex: "#a855f7" },
                      { name: "Pink", value: "#ec4899", hex: "#ec4899" },
                      { name: "Orange", value: "#f97316", hex: "#f97316" },
                      { name: "Teal", value: "#14b8a6", hex: "#14b8a6" },
                      { name: "Indigo", value: "#6366f1", hex: "#6366f1" },
                      { name: "Rose", value: "#f43f5e", hex: "#f43f5e" },
                      { name: "Gold", value: "#ca8a04", hex: "#ca8a04" },
                    ].map((color) => (
                      <button
                        key={color.name}
                        type="button"
                        onClick={() => setEditForm({ ...editForm, title_color: color.value })}
                        className={`w-8 h-8 rounded-full border-2 transition-[color,background-color,border-color,opacity,transform,box-shadow] hover:scale-110 ${
                          editForm.title_color === color.value ? "border-foreground ring-2 ring-offset-2 ring-primary" : "border-transparent"
                        }`}
                        style={{ backgroundColor: color.hex }}
                        title={color.name}
                      />
                    ))}
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">Preview:</span>
                    <Badge 
                      className="border-0"
                      style={{ 
                        backgroundColor: editForm.title_color ? `${editForm.title_color}20` : undefined,
                        color: editForm.title_color || undefined 
                      }}
                    >
                      {editForm.title}
                    </Badge>
                  </div>
                </div>
              )}
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0 pt-4 border-t">
            <Button variant="outline" onClick={() => setEditDialogOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleEditSave} className="rounded-xl">Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Donation History Dialog */}
      <Dialog open={historyDialogOpen} onOpenChange={setHistoryDialogOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader className="pb-4 border-b">
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-success" />
              Add Donation History
            </DialogTitle>
            <DialogDescription>
              Record a new donation for {selectedDonor?.full_name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="dialog-section">
              <div className="space-y-2">
                <Label className="text-sm font-medium">Donation Date</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="w-full justify-start text-left font-normal h-11 rounded-xl">
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {format(historyForm.donation_date, "PPP")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={historyForm.donation_date}
                      onSelect={(date) => date && setHistoryForm({ ...historyForm, donation_date: date })}
                      disabled={(date) => date > new Date()}
                      initialFocus
                      className="pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2 mt-4">
                <Label className="text-sm font-medium">Hospital</Label>
                <HospitalCombobox
                  value={historyForm.hospital_name}
                  onChange={(val) => setHistoryForm({ ...historyForm, hospital_name: val })}
                  placeholder="Select or search hospital"
                />
              </div>
              <div className="grid grid-cols-2 gap-4 mt-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Units Donated</Label>
                  <Input
                    type="number"
                    min="1"
                    value={historyForm.units_donated}
                    onChange={(e) => setHistoryForm({ ...historyForm, units_donated: parseInt(e.target.value) })}
                    className="h-11 rounded-xl"
                  />
                </div>
              </div>
              <div className="space-y-2 mt-4">
                <Label className="text-sm font-medium">Notes (Optional)</Label>
                <Textarea
                  value={historyForm.notes}
                  onChange={(e) => setHistoryForm({ ...historyForm, notes: e.target.value })}
                  rows={2}
                  className="rounded-xl resize-none"
                />
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0 pt-4 border-t">
            <Button variant="outline" onClick={() => setHistoryDialogOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleHistoryAdd} variant="success" className="rounded-xl">Add Donation</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Donation Dialog */}
      <Dialog open={editDonationDialogOpen} onOpenChange={setEditDonationDialogOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader className="pb-4 border-b">
            <DialogTitle className="flex items-center gap-2">
              <Edit className="h-5 w-5 text-primary" />
              Edit Donation Record
            </DialogTitle>
            <DialogDescription>Update donation details</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="dialog-section">
              <div className="space-y-2">
                <Label className="text-sm font-medium">Donation Date</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="w-full justify-start text-left font-normal h-11 rounded-xl">
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {format(editDonationForm.donation_date, "PPP")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={editDonationForm.donation_date}
                      onSelect={(date) => date && setEditDonationForm({ ...editDonationForm, donation_date: date })}
                      disabled={(date) => date > new Date()}
                      initialFocus
                      className="pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2 mt-4">
                <Label className="text-sm font-medium">Hospital</Label>
                <HospitalCombobox
                  value={editDonationForm.hospital_name}
                  onChange={(val) => setEditDonationForm({ ...editDonationForm, hospital_name: val })}
                  placeholder="Select or search hospital"
                />
              </div>
              <div className="grid grid-cols-2 gap-4 mt-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Units Donated</Label>
                  <Input
                    type="number"
                    min="1"
                    value={editDonationForm.units_donated}
                    onChange={(e) => setEditDonationForm({ ...editDonationForm, units_donated: parseInt(e.target.value) })}
                    className="h-11 rounded-xl"
                  />
                </div>
              </div>
              <div className="space-y-2 mt-4">
                <Label className="text-sm font-medium">Notes (Optional)</Label>
                <Textarea
                  value={editDonationForm.notes}
                  onChange={(e) => setEditDonationForm({ ...editDonationForm, notes: e.target.value })}
                  rows={2}
                  className="rounded-xl resize-none"
                />
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0 pt-4 border-t">
            <Button variant="outline" onClick={() => setEditDonationDialogOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleEditDonationSave} className="rounded-xl">Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Blood Request Dialog */}
      <Dialog open={editRequestDialogOpen} onOpenChange={setEditRequestDialogOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader className="pb-4 border-b">
            <DialogTitle className="flex items-center gap-2">
              <Heart className="h-5 w-5 text-primary" />
              Edit Blood Request
            </DialogTitle>
            <DialogDescription>Update blood request details</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="dialog-section">
              <h4 className="text-sm font-medium text-muted-foreground mb-3">Patient Details</h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Patient Name</Label>
                  <Input
                    value={editRequestForm.patient_name}
                    onChange={(e) => setEditRequestForm({ ...editRequestForm, patient_name: e.target.value })}
                    className="h-11 rounded-xl"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Blood Group</Label>
                  <Select
                    value={editRequestForm.blood_group}
                    onValueChange={(value) => setEditRequestForm({ ...editRequestForm, blood_group: value })}
                  >
                    <SelectTrigger className="h-11 rounded-xl">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                        <SelectItem key={bg} value={bg}>{bg}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2 mt-4">
                <Label className="text-sm font-medium">Hospital</Label>
                <HospitalCombobox
                  value={editRequestForm.hospital_name}
                  onChange={(val) => setEditRequestForm({ ...editRequestForm, hospital_name: val })}
                  placeholder="Select or search hospital"
                />
              </div>
            </div>
            
            <div className="dialog-section">
              <h4 className="text-sm font-medium text-muted-foreground mb-3">Contact Information</h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Contact Name</Label>
                  <Input
                    value={editRequestForm.contact_name}
                    onChange={(e) => setEditRequestForm({ ...editRequestForm, contact_name: e.target.value })}
                    className="h-11 rounded-xl"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Contact Phone</Label>
                  <Input
                    value={editRequestForm.contact_phone}
                    onChange={(e) => setEditRequestForm({ ...editRequestForm, contact_phone: e.target.value })}
                    className="h-11 rounded-xl"
                  />
                </div>
              </div>
            </div>
            
            <div className="dialog-section">
              <h4 className="text-sm font-medium text-muted-foreground mb-3">Request Details</h4>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Units Needed</Label>
                  <Input
                    type="number"
                    min="1"
                    value={editRequestForm.units_needed}
                    onChange={(e) => setEditRequestForm({ ...editRequestForm, units_needed: parseInt(e.target.value) })}
                    className="h-11 rounded-xl"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Urgency</Label>
                  <Select
                    value={editRequestForm.urgency}
                    onValueChange={(value) => setEditRequestForm({ ...editRequestForm, urgency: value })}
                  >
                    <SelectTrigger className="h-11 rounded-xl">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="critical">Critical</SelectItem>
                      <SelectItem value="urgent">Urgent</SelectItem>
                      <SelectItem value="routine">Routine</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2 mt-4">
                <Label className="text-sm font-medium">Notes (Optional)</Label>
                <Textarea
                  value={editRequestForm.notes}
                  onChange={(e) => setEditRequestForm({ ...editRequestForm, notes: e.target.value })}
                  rows={2}
                  className="rounded-xl resize-none"
                />
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0 pt-4 border-t">
            <Button variant="outline" onClick={() => setEditRequestDialogOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleEditRequestSave} className="rounded-xl">Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Donor AlertDialog */}
      <AlertDialog open={deleteDonorDialog.open} onOpenChange={(open) => !open && setDeleteDonorDialog({ open: false, donor: null })}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Donor</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <strong>{deleteDonorDialog.donor?.full_name}</strong>? This will also delete their donation history. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteDonor} className="rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Donation AlertDialog */}
      <AlertDialog open={deleteDonationDialog.open} onOpenChange={(open) => !open && setDeleteDonationDialog({ open: false, donationId: "", donorName: "" })}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Donation Record</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this donation record for <strong>{deleteDonationDialog.donorName}</strong>? Points will be deducted. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteDonation} className="rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Request AlertDialog */}
      <AlertDialog open={deleteRequestDialog.open} onOpenChange={(open) => !open && setDeleteRequestDialog({ open: false, request: null })}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Blood Request</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete the blood request for <strong>{deleteRequestDialog.request?.patient_name}</strong>? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteRequest} className="rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminShell>
  );
};

export default Admin;
