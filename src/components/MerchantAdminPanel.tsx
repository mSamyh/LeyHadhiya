import { useState, useEffect, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Store,
  Ticket,
  Trash2,
  X,
} from "lucide-react";

interface Merchant {
  id: string;
  name: string;
  pin: string;
  email: string | null;
  phone: string | null;
  is_active: boolean;
  created_at: string;
}

type StatusFilter = "all" | "active" | "inactive";

export const MerchantAdminPanel = () => {
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [rewardCountsByMerchant, setRewardCountsByMerchant] = useState<Record<string, number>>({});
  const [totalLinkedRewards, setTotalLinkedRewards] = useState(0);
  const [totalRedemptions, setTotalRedemptions] = useState(0);
  const [loading, setLoading] = useState(true);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [editingMerchant, setEditingMerchant] = useState<Merchant | null>(null);
  const [showPins, setShowPins] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    pin: "",
  });
  const { toast } = useToast();

  useEffect(() => {
    fetchMerchants();
  }, []);

  const fetchMerchants = async () => {
    setLoading(true);
    const [merchRes, rewardsRes, redRes] = await Promise.all([
      supabase.from("merchant_accounts").select("*").order("created_at", { ascending: false }),
      supabase.from("reward_catalog").select("id, partner_name"),
      supabase.from("redemption_history").select("id", { count: "exact", head: true }).eq("status", "verified"),
    ]);

    if (merchRes.error) {
      toast({ variant: "destructive", title: "Error", description: merchRes.error.message });
    } else {
      setMerchants(merchRes.data || []);
    }

    if (rewardsRes.data && merchRes.data) {
      const byName: Record<string, number> = {};
      for (const r of rewardsRes.data) {
        const key = (r.partner_name || "").trim().toLowerCase();
        if (key) byName[key] = (byName[key] || 0) + 1;
      }
      const map: Record<string, number> = {};
      for (const m of merchRes.data) {
        map[m.id] = byName[(m.name || "").trim().toLowerCase()] || 0;
      }
      setRewardCountsByMerchant(map);
      setTotalLinkedRewards(rewardsRes.data.length);
    }

    setTotalRedemptions(redRes.count || 0);
    setLoading(false);
  };

  const generatePin = () => {
    const pin = Math.floor(100000 + Math.random() * 900000).toString();
    setFormData((prev) => ({ ...prev, pin }));
  };

  const handleSubmit = async () => {
    if (!formData.name.trim() || !formData.pin.trim()) {
      toast({ variant: "destructive", title: "Error", description: "Name and PIN are required" });
      return;
    }

    if (formData.pin.length !== 6) {
      toast({ variant: "destructive", title: "Error", description: "PIN must be 6 digits" });
      return;
    }

    if (editingMerchant) {
      const { error } = await supabase
        .from("merchant_accounts")
        .update({
          name: formData.name.trim(),
          email: formData.email.trim() || null,
          phone: formData.phone.trim() || null,
          pin: formData.pin.trim(),
        })
        .eq("id", editingMerchant.id);

      if (error) {
        toast({ variant: "destructive", title: "Error", description: error.message });
      } else {
        toast({ title: "Updated", description: "Merchant updated successfully" });
        setShowAddDialog(false);
        setEditingMerchant(null);
        resetForm();
        fetchMerchants();
      }
    } else {
      const { error } = await supabase.from("merchant_accounts").insert({
        name: formData.name.trim(),
        email: formData.email.trim() || null,
        phone: formData.phone.trim() || null,
        pin: formData.pin.trim(),
      });

      if (error) {
        if (error.message.includes("duplicate")) {
          toast({ variant: "destructive", title: "Error", description: "PIN already exists" });
        } else {
          toast({ variant: "destructive", title: "Error", description: error.message });
        }
      } else {
        toast({ title: "Created", description: "Merchant created successfully" });
        setShowAddDialog(false);
        resetForm();
        fetchMerchants();
      }
    }
  };

  const resetForm = () => {
    setFormData({ name: "", email: "", phone: "", pin: "" });
  };

  const handleEdit = (merchant: Merchant) => {
    setEditingMerchant(merchant);
    setFormData({
      name: merchant.name,
      email: merchant.email || "",
      phone: merchant.phone || "",
      pin: merchant.pin,
    });
    setShowAddDialog(true);
  };

  const handleDelete = (id: string) => {
    setDeleteTargetId(id);
  };

  const confirmDeleteMerchant = async () => {
    if (!deleteTargetId) return;
    const { error } = await supabase.from("merchant_accounts").delete().eq("id", deleteTargetId);
    setDeleteTargetId(null);
    if (error) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    } else {
      toast({ title: "Deleted", description: "Merchant deleted" });
      fetchMerchants();
    }
  };

  const toggleActive = async (id: string, isActive: boolean) => {
    const { error } = await supabase.from("merchant_accounts").update({ is_active: !isActive }).eq("id", id);
    if (error) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    } else {
      setMerchants((prev) => prev.map((m) => (m.id === id ? { ...m, is_active: !isActive } : m)));
      toast({ title: !isActive ? "Merchant Activated" : "Merchant Deactivated" });
    }
  };

  const copyPin = (pin: string) => {
    navigator.clipboard.writeText(pin);
    toast({ title: "Copied", description: "Merchant portal PIN copied to clipboard" });
  };

  const toggleShowPin = (id: string) => {
    setShowPins((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const stats = useMemo(() => {
    const active = merchants.filter((m) => m.is_active).length;
    return {
      total: merchants.length,
      active,
      inactive: merchants.length - active,
    };
  }, [merchants]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return merchants.filter((m) => {
      if (statusFilter === "active" && !m.is_active) return false;
      if (statusFilter === "inactive" && m.is_active) return false;
      if (!q) return true;
      return [m.name, m.email, m.phone, m.pin].filter(Boolean).join(" ").toLowerCase().includes(q);
    });
  }, [merchants, search, statusFilter]);

  const chips: { key: StatusFilter; label: string; count: number }[] = [
    { key: "all", label: "All", count: stats.total },
    { key: "active", label: "Active", count: stats.active },
    { key: "inactive", label: "Inactive", count: stats.inactive },
  ];

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Total Merchants</span>
            <div className="h-8 w-8 rounded-xl bg-[#BE001C]/10 text-[#BE001C] flex items-center justify-center shrink-0">
              <Store className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{stats.total}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">{stats.inactive} inactive</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Active Partners</span>
            <div className="h-8 w-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2 text-emerald-600 dark:text-emerald-400">
            {stats.active}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">PIN portal enabled</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Linked Rewards</span>
            <div className="h-8 w-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Gift className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{totalLinkedRewards}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Across partner catalog</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Redemptions</span>
            <div className="h-8 w-8 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Ticket className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{totalRedemptions}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Verified vouchers</p>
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
              placeholder="Search merchant name, email, phone…"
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
                setEditingMerchant(null);
                resetForm();
              }
            }}
          >
            <DialogTrigger asChild>
              <Button className="rounded-xl h-10 px-4 text-xs font-semibold gap-1.5 bg-[#BE001C] hover:bg-[#A30018] text-white shrink-0">
                <Plus className="h-4 w-4" />
                Add Merchant
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md rounded-2xl">
              <DialogHeader>
                <DialogTitle className="font-display font-bold">
                  {editingMerchant ? "Edit Merchant" : "Add Merchant"}
                </DialogTitle>
                <DialogDescription>
                  {editingMerchant
                    ? "Update merchant partner details and portal PIN"
                    : "Create a partner merchant with a 6-digit QR verification PIN"}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 pt-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Merchant Name *</Label>
                  <Input
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="e.g. Cafe Bean"
                    className="rounded-xl border-border/60"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">6-Digit Portal PIN *</Label>
                  <div className="flex gap-2">
                    <Input
                      value={formData.pin}
                      onChange={(e) =>
                        setFormData({ ...formData, pin: e.target.value.replace(/\D/g, "").slice(0, 6) })
                      }
                      placeholder="123456"
                      maxLength={6}
                      className="rounded-xl font-mono tracking-widest border-border/60"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={generatePin}
                      className="rounded-xl shrink-0 border-border/60"
                      title="Generate random 6-digit PIN"
                    >
                      <RefreshCw className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Email</Label>
                    <Input
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      placeholder="merchant@example.com"
                      className="rounded-xl border-border/60"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Phone</Label>
                    <Input
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      placeholder="7xxxxxx"
                      className="rounded-xl border-border/60"
                    />
                  </div>
                </div>
                <Button
                  onClick={handleSubmit}
                  className="w-full rounded-xl h-11 font-semibold bg-[#BE001C] hover:bg-[#A30018] text-white"
                >
                  {editingMerchant ? "Save Changes" : "Create Merchant"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {chips.map((c) => {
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
            Showing <strong className="text-foreground">{filtered.length}</strong> of {merchants.length}
          </span>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 text-center text-xs text-muted-foreground">
          Loading merchants…
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 text-center">
          <Store className="h-7 w-7 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm font-bold">No merchants found</p>
          <p className="text-xs text-muted-foreground mt-1">
            {merchants.length === 0 ? "Add your first partner merchant to enable QR redemptions." : "Try clearing your search or filter."}
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Stacked Cards (< md) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {filtered.map((merchant) => {
              const linked = rewardCountsByMerchant[merchant.id] || 0;
              return (
                <div key={merchant.id} className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="h-10 w-10 rounded-xl bg-[#BE001C]/10 text-[#BE001C] flex items-center justify-center shrink-0">
                        <Store className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{merchant.name}</p>
                        <div className="flex items-center gap-1.5 flex-wrap mt-1">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold",
                              merchant.is_active
                                ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                : "bg-muted text-muted-foreground"
                            )}
                          >
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                merchant.is_active ? "bg-emerald-500" : "bg-muted-foreground/50"
                              )}
                            />
                            {merchant.is_active ? "Active" : "Inactive"}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/12 text-amber-700 dark:text-amber-300">
                            {linked} reward{linked === 1 ? "" : "s"}
                          </span>
                        </div>
                      </div>
                    </div>
                    <Switch
                      checked={merchant.is_active}
                      onCheckedChange={() => toggleActive(merchant.id, merchant.is_active)}
                      aria-label={`Toggle ${merchant.name}`}
                    />
                  </div>

                  {/* Contact & PIN */}
                  <div className="space-y-1.5 text-xs text-muted-foreground">
                    {merchant.phone && (
                      <p className="flex items-center gap-1.5 truncate">
                        <Phone className="h-3.5 w-3.5 shrink-0" />
                        <span>{merchant.phone}</span>
                      </p>
                    )}
                    {merchant.email && (
                      <p className="flex items-center gap-1.5 truncate">
                        <Mail className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{merchant.email}</span>
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background px-3 py-2 mt-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <KeyRound className="h-3.5 w-3.5 text-[#BE001C] shrink-0" />
                        <span className="text-[11px] font-semibold text-muted-foreground">Portal PIN</span>
                        <code className="text-xs font-mono font-bold text-foreground tracking-widest ml-1">
                          {showPins[merchant.id] ? merchant.pin : "••••••"}
                        </code>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 rounded-lg"
                          onClick={() => toggleShowPin(merchant.id)}
                          aria-label="Toggle PIN visibility"
                        >
                          {showPins[merchant.id] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 rounded-lg"
                          onClick={() => copyPin(merchant.pin)}
                          aria-label="Copy PIN"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleEdit(merchant)}
                      className="flex-1 h-9 rounded-xl text-xs font-semibold gap-1.5 border-border/60"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => handleDelete(merchant.id)}
                      className="h-9 w-9 rounded-xl border-border/60 text-destructive hover:text-destructive hover:bg-destructive/10 shrink-0"
                      aria-label="Delete Merchant"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table (md+) */}
          <div className="hidden md:block rounded-2xl border border-border/60 bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40 border-b border-border/60">
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Merchant</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Portal PIN</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Contact</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Rewards</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Status</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((merchant) => {
                  const linked = rewardCountsByMerchant[merchant.id] || 0;
                  return (
                    <TableRow key={merchant.id} className="border-b border-border/50 last:border-b-0">
                      <TableCell className="py-3 font-semibold text-sm">{merchant.name}</TableCell>
                      <TableCell>
                        <div className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-background px-2.5 py-1">
                          <code className="text-xs font-mono font-bold tracking-wider">
                            {showPins[merchant.id] ? merchant.pin : "••••••"}
                          </code>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 rounded-md"
                            onClick={() => toggleShowPin(merchant.id)}
                          >
                            {showPins[merchant.id] ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 rounded-md"
                            onClick={() => copyPin(merchant.pin)}
                          >
                            <Copy className="h-3 w-3" />
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        <p>{merchant.phone || "—"}</p>
                        {merchant.email && <p className="text-[11px] truncate max-w-[180px]">{merchant.email}</p>}
                      </TableCell>
                      <TableCell>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/12 text-amber-700 dark:text-amber-300">
                          {linked}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={merchant.is_active}
                            onCheckedChange={() => toggleActive(merchant.id, merchant.is_active)}
                          />
                          <span
                            className={cn(
                              "text-xs font-semibold",
                              merchant.is_active ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                            )}
                          >
                            {merchant.is_active ? "Active" : "Off"}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 px-2 rounded-lg"
                            onClick={() => handleEdit(merchant)}
                            title="Edit Merchant"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 px-2 rounded-lg text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => handleDelete(merchant.id)}
                            title="Delete Merchant"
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
        </>
      )}

      <ConfirmDialog
        open={!!deleteTargetId}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete merchant?"
        description="This merchant account and its portal PIN will be permanently removed."
        confirmLabel="Delete"
        onConfirm={confirmDeleteMerchant}
      />
    </div>
  );
};
