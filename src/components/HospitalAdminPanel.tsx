import { useState, useEffect, useMemo } from "react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Building2, Plus, Pencil, Trash2, Copy, Eye, EyeOff, RefreshCw, MapPin, Phone, Mail, Key } from "lucide-react";
import { Search, X, CheckCircle2, Globe } from "lucide-react";

interface Hospital {
  id: string;
  name: string;
  address: string | null;
  atoll: string | null;
  island: string | null;
  phone: string | null;
  email: string | null;
  login_email: string | null;
  is_active: boolean;
  created_at: string;
}

interface Atoll {
  id: string;
  name: string;
}

interface Island {
  id: string;
  name: string;
  atoll_id: string;
}

export const HospitalAdminPanel = () => {
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [editingHospital, setEditingHospital] = useState<Hospital | null>(null);
  const [showPasswords, setShowPasswords] = useState<Record<string, boolean>>({});
  const [hospitalPasswords, setHospitalPasswords] = useState<Record<string, string>>({});
  const [atolls, setAtolls] = useState<Atoll[]>([]);
  const [islands, setIslands] = useState<Island[]>([]);
  const [filteredIslands, setFilteredIslands] = useState<Island[]>([]);
  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    email: "",
    password: "",
    atoll: "",
    island: "",
    address: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [atollFilter, setAtollFilter] = useState<string>("all");
  
  // Password reset dialog state
  const [resetPasswordDialog, setResetPasswordDialog] = useState<{
    open: boolean;
    hospital: Hospital | null;
    newPassword: string;
    isSubmitting: boolean;
  }>({ open: false, hospital: null, newPassword: "", isSubmitting: false });

  // Delete confirmation dialog state
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    hospital: Hospital | null;
    isDeleting: boolean;
  }>({ open: false, hospital: null, isDeleting: false });

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    if (formData.atoll) {
      const atoll = atolls.find(a => a.name === formData.atoll);
      if (atoll) {
        setFilteredIslands(islands.filter(i => i.atoll_id === atoll.id));
      } else {
        setFilteredIslands([]);
      }
    } else {
      setFilteredIslands([]);
    }
  }, [formData.atoll, atolls, islands]);

  const fetchData = async () => {
    setLoading(true);
    const [hospitalsRes, atollsRes, islandsRes] = await Promise.all([
      supabase.from("hospitals").select("*").order("created_at", { ascending: false }),
      supabase.from("atolls").select("*").order("name"),
      supabase.from("islands").select("*").order("name"),
    ]);

    if (hospitalsRes.error) {
      toast({ variant: "destructive", title: "Error", description: hospitalsRes.error.message });
    } else {
      setHospitals(hospitalsRes.data || []);
    }
    
    if (atollsRes.data) setAtolls(atollsRes.data);
    if (islandsRes.data) setIslands(islandsRes.data);
    setLoading(false);
  };

  const generatePassword = (forReset = false) => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
    let password = '';
    for (let i = 0; i < 12; i++) {
      password += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    if (forReset) {
      setResetPasswordDialog(prev => ({ ...prev, newPassword: password }));
    } else {
      setFormData({ ...formData, password });
    }
  };

  const handleSubmit = async () => {
    if (!formData.name || !formData.email) {
      toast({ variant: "destructive", title: "Error", description: "Name and email are required" });
      return;
    }

    if (!editingHospital && !formData.password) {
      toast({ variant: "destructive", title: "Error", description: "Password is required for new hospitals" });
      return;
    }

    if (formData.password && formData.password.length < 8) {
      toast({ variant: "destructive", title: "Error", description: "Password must be at least 8 characters" });
      return;
    }

    setSubmitting(true);

    try {
      if (editingHospital) {
        // Update existing hospital via edge function
        const { data, error } = await supabase.functions.invoke("create-hospital", {
          body: {
            action: "update",
            hospitalId: editingHospital.id,
            name: formData.name,
            phone: formData.phone || null,
            email: formData.email,
            password: formData.password || undefined, // Only send if provided
            atoll: formData.atoll || null,
            island: formData.island || null,
            address: formData.address || null,
          },
        });

        if (error) throw error;

        toast({ title: "Updated", description: "Hospital updated successfully" });
        // Store the password for display if new one was set
        if (formData.password) {
          setHospitalPasswords(prev => ({ ...prev, [editingHospital.id]: formData.password }));
        }
      } else {
        // Create new hospital via edge function
        const { data, error } = await supabase.functions.invoke("create-hospital", {
          body: {
            action: "create",
            name: formData.name,
            phone: formData.phone || null,
            email: formData.email,
            password: formData.password,
            atoll: formData.atoll || null,
            island: formData.island || null,
            address: formData.address || null,
          },
        });

        if (error) throw error;

        toast({ title: "Created", description: "Hospital created successfully" });
        // Store the password for display
        if (data?.hospital?.id) {
          setHospitalPasswords(prev => ({ ...prev, [data.hospital.id]: formData.password }));
        }
      }

      setShowAddDialog(false);
      setEditingHospital(null);
      resetForm();
      fetchData();
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message || "Failed to save hospital" });
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setFormData({ name: "", phone: "", email: "", password: "", atoll: "", island: "", address: "" });
  };

  const handleEdit = (hospital: Hospital) => {
    setEditingHospital(hospital);
    setFormData({
      name: hospital.name,
      phone: hospital.phone || "",
      email: hospital.login_email || hospital.email || "",
      password: "", // Don't populate password - let them set new one if needed
      atoll: hospital.atoll || "",
      island: hospital.island || "",
      address: hospital.address || "",
    });
    setShowAddDialog(true);
  };

  const handleDelete = async (hospital: Hospital) => {
    setDeleteDialog({ open: true, hospital, isDeleting: false });
  };

  const confirmDelete = async () => {
    const hospital = deleteDialog.hospital;
    if (!hospital) return;

    setDeleteDialog(prev => ({ ...prev, isDeleting: true }));

    try {
      const { data, error } = await supabase.functions.invoke("delete-hospital", {
        body: { hospital_id: hospital.id },
      });

      if (error) throw error;

      toast({ title: "Deleted", description: "Hospital deleted successfully" });
      setDeleteDialog({ open: false, hospital: null, isDeleting: false });
      fetchData();
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message || "Failed to delete hospital" });
      setDeleteDialog(prev => ({ ...prev, isDeleting: false }));
    }
  };

  const toggleActive = async (id: string, isActive: boolean) => {
    const { error } = await supabase
      .from("hospitals")
      .update({ is_active: !isActive })
      .eq("id", id);

    if (error) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    } else {
      fetchData();
    }
  };

  const copyCredentials = (email: string, password: string) => {
    navigator.clipboard.writeText(`Email: ${email}\nPassword: ${password}`);
    toast({ title: "Copied", description: "Credentials copied to clipboard" });
  };

  const handleResetPassword = (hospital: Hospital) => {
    setResetPasswordDialog({ open: true, hospital, newPassword: "", isSubmitting: false });
  };

  const confirmResetPassword = async () => {
    const { hospital, newPassword } = resetPasswordDialog;
    if (!hospital || !newPassword) return;

    if (newPassword.length < 8) {
      toast({ variant: "destructive", title: "Error", description: "Password must be at least 8 characters" });
      return;
    }

    setResetPasswordDialog(prev => ({ ...prev, isSubmitting: true }));

    try {
      const { error } = await supabase.functions.invoke("create-hospital", {
        body: {
          action: "reset_password",
          hospitalId: hospital.id,
          email: hospital.login_email || hospital.email,
          password: newPassword,
          name: hospital.name,
        },
      });

      if (error) throw error;

      toast({ title: "Success", description: "Password reset successfully" });
      setHospitalPasswords(prev => ({ ...prev, [hospital.id]: newPassword }));
      setResetPasswordDialog({ open: false, hospital: null, newPassword: "", isSubmitting: false });
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message || "Failed to reset password" });
      setResetPasswordDialog(prev => ({ ...prev, isSubmitting: false }));
    }
  };


  const hospitalStats = useMemo(() => {
    const active = hospitals.filter((h) => h.is_active).length;
    const atollSet = new Set(hospitals.map((h) => h.atoll).filter(Boolean) as string[]);
    const islandSet = new Set(hospitals.map((h) => h.island).filter(Boolean) as string[]);
    return {
      total: hospitals.length,
      active,
      inactive: hospitals.length - active,
      atollCount: atollSet.size,
      islandCount: islandSet.size,
      atollNames: Array.from(atollSet).sort(),
    };
  }, [hospitals]);

  const filteredHospitals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hospitals.filter((h) => {
      if (statusFilter === "active" && !h.is_active) return false;
      if (statusFilter === "inactive" && h.is_active) return false;
      if (atollFilter !== "all" && h.atoll !== atollFilter) return false;
      if (!q) return true;
      return [h.name, h.atoll, h.island, h.phone, h.login_email, h.address]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [hospitals, search, statusFilter, atollFilter]);

  const statusChips: { key: "all" | "active" | "inactive"; label: string; count: number }[] = [
    { key: "all", label: "All", count: hospitalStats.total },
    { key: "active", label: "Active", count: hospitalStats.active },
    { key: "inactive", label: "Inactive", count: hospitalStats.inactive },
  ];

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Portal Hospitals</span>
            <div className="h-8 w-8 rounded-xl bg-[#BE001C]/10 text-[#BE001C] flex items-center justify-center shrink-0">
              <Building2 className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{hospitalStats.total}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Blood stock portals</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Active Portals</span>
            <div className="h-8 w-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2 text-emerald-600 dark:text-emerald-400">
            {hospitalStats.active}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">{hospitalStats.inactive} inactive</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Atolls Covered</span>
            <div className="h-8 w-8 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Globe className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{hospitalStats.atollCount}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Across Maldives</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Islands Covered</span>
            <div className="h-8 w-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <MapPin className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{hospitalStats.islandCount}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">With stock access</p>
        </div>
      </div>

      {/* Search, Filter Chips & Add Button */}
      <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search hospital, atoll, island, phone, email…"
              className="pl-9 pr-9 h-10 rounded-xl bg-background border-border/60 text-sm"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <Dialog
            open={showAddDialog}
            onOpenChange={(open) => {
              setShowAddDialog(open);
              if (!open) {
                setEditingHospital(null);
                resetForm();
              }
            }}
          >
            <DialogTrigger asChild>
              <Button className="rounded-xl h-10 px-4 text-xs font-semibold gap-1.5 bg-[#BE001C] hover:bg-[#A30018] text-white shrink-0">
                <Plus className="h-4 w-4" />
                Add Hospital
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md rounded-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{editingHospital ? "Edit" : "Add"} Hospital</DialogTitle>
                <DialogDescription>
                  {editingHospital ? "Update hospital details" : "Create a new hospital with login credentials"}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 pt-4">
                <div className="space-y-2">
                  <Label>Hospital Name *</Label>
                  <Input
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="e.g. IGMH"
                    className="rounded-xl"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>Atoll</Label>
                    <Select
                      value={formData.atoll}
                      onValueChange={(value) => setFormData({ ...formData, atoll: value, island: "" })}
                    >
                      <SelectTrigger className="rounded-xl">
                        <SelectValue placeholder="Select atoll" />
                      </SelectTrigger>
                      <SelectContent>
                        {atolls.map((atoll) => (
                          <SelectItem key={atoll.id} value={atoll.name}>{atoll.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Island</Label>
                    <Select
                      value={formData.island}
                      onValueChange={(value) => setFormData({ ...formData, island: value })}
                      disabled={!formData.atoll}
                    >
                      <SelectTrigger className="rounded-xl">
                        <SelectValue placeholder="Select island" />
                      </SelectTrigger>
                      <SelectContent>
                        {filteredIslands.map((island) => (
                          <SelectItem key={island.id} value={island.name}>{island.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Address</Label>
                  <Input
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    placeholder="Street address"
                    className="rounded-xl"
                  />
                </div>

                <div className="space-y-2">
                  <Label>Phone</Label>
                  <Input
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="3xxxxxx"
                    className="rounded-xl"
                  />
                </div>

                {/* Login Credentials Section */}
                <div className="border-t pt-4 mt-4">
                  <h4 className="font-medium mb-3 flex items-center gap-2">
                    <Key className="h-4 w-4" />
                    Login Credentials
                  </h4>
                  
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label>Login Email *</Label>
                      <Input
                        type="email"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        placeholder="hospital@example.com"
                        className="rounded-xl"
                      />
                    </div>
                    
                    <div className="space-y-2">
                      <Label>Password {!editingHospital && "*"}</Label>
                      <div className="flex gap-2">
                        <Input
                          type="text"
                          value={formData.password}
                          onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                          placeholder={editingHospital ? "Leave empty to keep current" : "Min 8 characters"}
                          className="rounded-xl font-mono"
                        />
                        <Button variant="outline" size="icon" onClick={() => generatePassword(false)} className="rounded-xl shrink-0">
                          <RefreshCw className="h-4 w-4" />
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {editingHospital 
                          ? "Leave empty to keep current password, or enter new password to change it"
                          : "Share these credentials with hospital staff to access the portal"
                        }
                      </p>
                    </div>
                  </div>
                </div>

                <Button onClick={handleSubmit} className="w-full rounded-xl" disabled={submitting}>
                  {submitting ? "Saving..." : (editingHospital ? "Update" : "Create")} Hospital
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        {/* Status Chips */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {statusChips.map((c) => {
              const active = statusFilter === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setStatusFilter(c.key)}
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
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            Showing <strong className="text-foreground">{filteredHospitals.length}</strong> of {hospitals.length}
          </span>
        </div>

        {/* Atoll Filter Chips (when multiple atolls exist) */}
        {hospitalStats.atollNames.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setAtollFilter("all")}
              className={cn(
                "shrink-0 h-8 px-3 rounded-lg text-xs font-bold transition-colors",
                atollFilter === "all"
                  ? "bg-foreground text-background"
                  : "bg-muted/60 text-muted-foreground hover:text-foreground"
              )}
            >
              All Atolls
            </button>
            {hospitalStats.atollNames.map((a) => {
              const active = atollFilter === a;
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() => setAtollFilter(a)}
                  className={cn(
                    "shrink-0 h-8 px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap",
                    active
                      ? "bg-[#BE001C] text-white"
                      : "bg-muted/60 text-muted-foreground hover:text-foreground"
                  )}
                >
                  {a}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Content */}
      {loading ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 text-center text-xs text-muted-foreground">
          Loading hospitals…
        </div>
      ) : filteredHospitals.length === 0 ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 text-center">
          <Building2 className="h-7 w-7 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm font-bold">No hospitals found</p>
          <p className="text-xs text-muted-foreground mt-1">
            {hospitals.length === 0 ? "Add a hospital portal account to enable live blood stock updates." : "Try clearing your search or filter chips."}
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Stacked Cards (< md) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {filteredHospitals.map((hospital) => (
              <div key={hospital.id} className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="h-10 w-10 rounded-xl bg-[#BE001C]/10 text-[#BE001C] flex items-center justify-center shrink-0">
                      <Building2 className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold truncate">{hospital.name}</p>
                      {(hospital.island || hospital.atoll) && (
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 truncate">
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span className="truncate">{[hospital.island, hospital.atoll].filter(Boolean).join(", ")}</span>
                        </p>
                      )}
                      <span
                        className={cn(
                          "mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold",
                          hospital.is_active
                            ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            hospital.is_active ? "bg-emerald-500" : "bg-muted-foreground/50"
                          )}
                        />
                        {hospital.is_active ? "Active Portal" : "Inactive"}
                      </span>
                    </div>
                  </div>
                  <Switch
                    checked={hospital.is_active}
                    onCheckedChange={() => toggleActive(hospital.id, hospital.is_active)}
                  />
                </div>

                <div className="space-y-1 text-xs text-muted-foreground">
                  {hospital.phone && (
                    <p className="flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 shrink-0" /> {hospital.phone}
                    </p>
                  )}
                  {hospital.login_email && (
                    <p className="flex items-center gap-1.5 truncate">
                      <Mail className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{hospital.login_email}</span>
                    </p>
                  )}
                  {hospitalPasswords[hospital.id] && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background px-3 py-1.5 mt-1">
                      <code className="text-xs font-mono font-bold truncate">
                        {showPasswords[hospital.id] ? hospitalPasswords[hospital.id] : "••••••••"}
                      </code>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => setShowPasswords({ ...showPasswords, [hospital.id]: !showPasswords[hospital.id] })}
                        >
                          {showPasswords[hospital.id] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => copyCredentials(hospital.login_email!, hospitalPasswords[hospital.id])}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 pt-2 border-t border-border/50">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleEdit(hospital)}
                    className="flex-1 h-9 rounded-xl text-xs font-semibold gap-1 border-border/60"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleResetPassword(hospital)}
                    className="h-9 px-3 rounded-xl text-xs font-semibold gap-1 border-border/60"
                  >
                    <Key className="h-3.5 w-3.5" /> Reset PW
                  </Button>
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={() => handleDelete(hospital)}
                    className="h-9 w-9 rounded-xl border-border/60 text-destructive hover:text-destructive hover:bg-destructive/10 shrink-0"
                    aria-label="Delete Hospital"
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
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Hospital</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Location</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Phone</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Portal Login</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Status</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredHospitals.map((hospital) => (
                  <TableRow key={hospital.id} className="border-b border-border/50 last:border-b-0">
                    <TableCell className="py-3 font-semibold text-sm">{hospital.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {[hospital.island, hospital.atoll].filter(Boolean).join(", ") || "—"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {hospital.phone || "—"}
                    </TableCell>
                    <TableCell>
                      {hospital.login_email ? (
                        <div className="space-y-1">
                          <p className="text-xs text-muted-foreground flex items-center gap-1">
                            <Mail className="h-3 w-3 shrink-0" /> {hospital.login_email}
                          </p>
                          {hospitalPasswords[hospital.id] && (
                            <div className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-background px-2 py-0.5">
                              <code className="text-xs font-mono">
                                {showPasswords[hospital.id] ? hospitalPasswords[hospital.id] : "••••••••"}
                              </code>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                onClick={() => setShowPasswords({ ...showPasswords, [hospital.id]: !showPasswords[hospital.id] })}
                              >
                                {showPasswords[hospital.id] ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                onClick={() => copyCredentials(hospital.login_email!, hospitalPasswords[hospital.id])}
                              >
                                <Copy className="h-3 w-3" />
                              </Button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not set</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={hospital.is_active}
                          onCheckedChange={() => toggleActive(hospital.id, hospital.is_active)}
                        />
                        <span
                          className={cn(
                            "text-xs font-semibold",
                            hospital.is_active ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                          )}
                        >
                          {hospital.is_active ? "Active" : "Off"}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button variant="ghost" size="sm" className="h-8 px-2 rounded-lg" onClick={() => handleEdit(hospital)} title="Edit">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" className="h-8 px-2 rounded-lg" onClick={() => handleResetPassword(hospital)} title="Reset Password">
                          <Key className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 rounded-lg text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => handleDelete(hospital)}
                          title="Delete"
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
        </>
      )}

      {/* Reset Password Dialog */}
      <Dialog
        open={resetPasswordDialog.open}
        onOpenChange={(open) => {
          if (!open) setResetPasswordDialog({ open: false, hospital: null, newPassword: "", isSubmitting: false });
        }}
      >
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Key className="h-5 w-5" />
              Reset Password
            </DialogTitle>
            <DialogDescription>
              Set a new password for <span className="font-medium">{resetPasswordDialog.hospital?.name}</span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>New Password</Label>
              <div className="flex gap-2">
                <Input
                  type="text"
                  value={resetPasswordDialog.newPassword}
                  onChange={(e) => setResetPasswordDialog(prev => ({ ...prev, newPassword: e.target.value }))}
                  placeholder="Min 8 characters"
                  className="rounded-xl font-mono"
                />
                <Button variant="outline" size="icon" onClick={() => generatePassword(true)} className="rounded-xl shrink-0">
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              className="rounded-xl"
              onClick={() => setResetPasswordDialog({ open: false, hospital: null, newPassword: "", isSubmitting: false })}
            >
              Cancel
            </Button>
            <Button
              className="rounded-xl"
              onClick={confirmResetPassword}
              disabled={resetPasswordDialog.isSubmitting || !resetPasswordDialog.newPassword || resetPasswordDialog.newPassword.length < 8}
            >
              {resetPasswordDialog.isSubmitting ? "Resetting..." : "Reset Password"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={deleteDialog.open}
        onOpenChange={(open) => {
          if (!open) setDeleteDialog({ open: false, hospital: null, isDeleting: false });
        }}
      >
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Hospital</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <span className="font-medium">{deleteDialog.hospital?.name}</span>? 
              This will permanently remove all blood stock records, blood unit history, and the login account.
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl" disabled={deleteDialog.isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-xl bg-destructive hover:bg-destructive/90"
              onClick={confirmDelete}
              disabled={deleteDialog.isDeleting}
            >
              {deleteDialog.isDeleting ? "Deleting..." : "Delete Hospital"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
        </div>
  );
};
