import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Building2, Edit, MapPin, Plus, Search, Trash2, X } from "lucide-react";

interface HospitalName {
  id: string;
  name: string;
  atoll: string | null;
  island: string | null;
  is_active: boolean;
  sort_order: number;
}

type StatusFilter = "all" | "active" | "inactive";

export const HospitalNamesPanel = () => {
  const [items, setItems] = useState<HospitalName[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [dialog, setDialog] = useState<{ open: boolean; editing: HospitalName | null }>({
    open: false,
    editing: null,
  });
  const [form, setForm] = useState({ name: "", atoll: "", island: "", is_active: true, sort_order: 100 });
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const { toast } = useToast();

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("hospital_names")
      .select("id, name, atoll, island, is_active, sort_order")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    if (error) {
      toast({ variant: "destructive", title: "Failed to load hospitals", description: error.message });
    } else {
      setItems((data as HospitalName[]) || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setForm({ name: "", atoll: "", island: "", is_active: true, sort_order: 100 });
    setDialog({ open: true, editing: null });
  };

  const openEdit = (h: HospitalName) => {
    setForm({
      name: h.name,
      atoll: h.atoll || "",
      island: h.island || "",
      is_active: h.is_active,
      sort_order: h.sort_order,
    });
    setDialog({ open: true, editing: h });
  };

  const save = async () => {
    if (!form.name.trim()) {
      toast({ variant: "destructive", title: "Name required" });
      return;
    }
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      atoll: form.atoll.trim() || null,
      island: form.island.trim() || null,
      is_active: form.is_active,
      sort_order: form.sort_order,
    };
    const res = dialog.editing
      ? await supabase.from("hospital_names").update(payload).eq("id", dialog.editing.id)
      : await supabase.from("hospital_names").insert(payload);
    setSaving(false);
    if (res.error) {
      toast({ variant: "destructive", title: "Error", description: res.error.message });
      return;
    }
    toast({ title: dialog.editing ? "Updated" : "Added", description: payload.name });
    setDialog({ open: false, editing: null });
    load();
  };

  const toggleActive = async (h: HospitalName) => {
    const next = !h.is_active;
    const { error } = await supabase.from("hospital_names").update({ is_active: next }).eq("id", h.id);
    if (error) {
      toast({ variant: "destructive", title: "Error", description: error.message });
      return;
    }
    setItems((prev) => prev.map((row) => (row.id === h.id ? { ...row, is_active: next } : row)));
  };

  const remove = async () => {
    if (!deleteId) return;
    const { error } = await supabase.from("hospital_names").delete().eq("id", deleteId);
    if (error) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    } else {
      toast({ title: "Removed" });
      load();
    }
    setDeleteId(null);
  };

  const counts = useMemo(() => {
    const active = items.filter((i) => i.is_active).length;
    return { all: items.length, active, inactive: items.length - active };
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((h) => {
      if (statusFilter === "active" && !h.is_active) return false;
      if (statusFilter === "inactive" && h.is_active) return false;
      if (!q) return true;
      return [h.name, h.atoll, h.island].filter(Boolean).join(" ").toLowerCase().includes(q);
    });
  }, [items, search, statusFilter]);

  const chips: { key: StatusFilter; label: string; count: number }[] = [
    { key: "all", label: "All", count: counts.all },
    { key: "active", label: "Active", count: counts.active },
    { key: "inactive", label: "Hidden", count: counts.inactive },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dropdown hospital name, atoll, island…"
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
          <Button
            onClick={openCreate}
            className="rounded-xl h-10 px-4 text-xs font-semibold gap-1.5 bg-[#BE001C] hover:bg-[#A30018] text-white shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add Directory Entry
          </Button>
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
            Showing <strong className="text-foreground">{filtered.length}</strong> of {items.length}
          </span>
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 text-center text-xs text-muted-foreground">
          Loading hospital directory…
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 text-center">
          <Building2 className="h-7 w-7 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm font-bold">No directory entries match</p>
        </div>
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {filtered.map((h) => (
              <div key={h.id} className="rounded-2xl border border-border/60 bg-card p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">{h.name}</p>
                    {(h.atoll || h.island) && (
                      <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 truncate">
                        <MapPin className="h-3 w-3 shrink-0" />
                        <span className="truncate">{[h.atoll, h.island].filter(Boolean).join(" · ")}</span>
                      </p>
                    )}
                  </div>
                  <Switch checked={h.is_active} onCheckedChange={() => toggleActive(h)} />
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-border/50">
                  <span className="text-[11px] text-muted-foreground font-semibold">Order #{h.sort_order}</span>
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="outline" className="h-8 px-2.5 rounded-lg text-xs border-border/60" onClick={() => openEdit(h)}>
                      <Edit className="h-3.5 w-3.5 mr-1" /> Edit
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-8 w-8 rounded-lg border-border/60 text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={() => setDeleteId(h.id)}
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
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Hospital Name</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Location</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Sort</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Visible</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((h) => (
                  <TableRow key={h.id} className="border-b border-border/50 last:border-b-0">
                    <TableCell className="py-3 font-semibold text-sm">{h.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {[h.atoll, h.island].filter(Boolean).join(" · ") || "—"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">{h.sort_order}</TableCell>
                    <TableCell>
                      <Switch checked={h.is_active} onCheckedChange={() => toggleActive(h)} />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button size="sm" variant="ghost" className="h-8 px-2 rounded-lg" onClick={() => openEdit(h)}>
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 px-2 rounded-lg text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setDeleteId(h.id)}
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

      <Dialog open={dialog.open} onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}>
        <DialogContent className="rounded-2xl max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display font-bold">
              {dialog.editing ? "Edit Hospital Entry" : "Add Hospital Entry"}
            </DialogTitle>
            <DialogDescription>Shown in the blood request & donation hospital dropdown.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Hospital Name *</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Indira Gandhi Memorial Hospital (IGMH)"
                className="rounded-xl border-border/60"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Atoll</Label>
                <Input
                  value={form.atoll}
                  onChange={(e) => setForm({ ...form, atoll: e.target.value })}
                  placeholder="e.g. Kaafu"
                  className="rounded-xl border-border/60"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Island</Label>
                <Input
                  value={form.island}
                  onChange={(e) => setForm({ ...form, island: e.target.value })}
                  placeholder="e.g. Malé"
                  className="rounded-xl border-border/60"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 items-center">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Sort Order</Label>
                <Input
                  type="number"
                  value={form.sort_order}
                  onChange={(e) => setForm({ ...form, sort_order: parseInt(e.target.value || "100", 10) })}
                  className="rounded-xl border-border/60"
                />
              </div>
              <div className="flex items-center justify-between pt-5 px-2">
                <Label className="text-xs font-semibold">Active</Label>
                <Switch checked={form.is_active} onCheckedChange={(v) => setForm({ ...form, is_active: v })} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog({ open: false, editing: null })} className="rounded-xl">
              Cancel
            </Button>
            <Button
              onClick={save}
              disabled={saving}
              className="rounded-xl bg-[#BE001C] hover:bg-[#A30018] text-white"
            >
              {saving ? "Saving…" : dialog.editing ? "Save Changes" : "Add Hospital"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove hospital from directory?</AlertDialogTitle>
            <AlertDialogDescription>Existing blood requests and donations keep their saved hospital name.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="rounded-xl bg-destructive text-destructive-foreground">
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
