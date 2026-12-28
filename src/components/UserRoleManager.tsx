import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { useToast } from "@/hooks/use-toast";
import { ListPagination, usePagedItems } from "@/components/ListPagination";
import { FounderBadge, isFounderProfile } from "@/components/FounderBadge";
import { cn } from "@/lib/utils";
import {
  Crown,
  MapPin,
  Phone,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  UserPlus,
  Users,
  X,
} from "lucide-react";

type RoleFilter = "all" | "admin" | "founder" | "user";

export const UserRoleManager = () => {
  const listTopRef = useRef<HTMLDivElement>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [grantDialogOpen, setGrantDialogOpen] = useState(false);
  const [grantSearch, setGrantSearch] = useState("");
  const [confirmAction, setConfirmAction] = useState<{
    user: any;
    makeAdmin: boolean;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    setLoading(true);
    const [{ data: authData }, profilesRes, rolesRes] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from("profiles").select("*").order("created_at", { ascending: false }),
      supabase.from("user_roles").select("user_id").eq("role", "admin"),
    ]);

    setCurrentUserId(authData?.user?.id ?? null);

    if (profilesRes.error) {
      toast({
        variant: "destructive",
        title: "Failed to fetch users",
        description: profilesRes.error.message,
      });
      setLoading(false);
      return;
    }

    if (rolesRes.error) {
      toast({
        variant: "destructive",
        title: "Failed to fetch roles",
        description: rolesRes.error.message,
      });
      setLoading(false);
      return;
    }

    const adminUserIds = new Set((rolesRes.data || []).map((r) => r.user_id));
    const usersWithRoles = (profilesRes.data || []).map((profile) => ({
      ...profile,
      isAdmin: adminUserIds.has(profile.id),
    }));

    // Sort admins & founders first so leadership is always easy to review
    usersWithRoles.sort((a, b) => {
      if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
      const aF = isFounderProfile(a) ? 1 : 0;
      const bF = isFounderProfile(b) ? 1 : 0;
      return bF - aF;
    });

    setUsers(usersWithRoles);
    setLoading(false);
  };

  const executeRoleChange = async () => {
    if (!confirmAction) return;
    const { user, makeAdmin } = confirmAction;

    if (!makeAdmin && user.id === currentUserId) {
      toast({
        variant: "destructive",
        title: "Action blocked",
        description: "You cannot revoke your own admin access from this session.",
      });
      setConfirmAction(null);
      return;
    }

    setBusyId(user.id);
    setConfirmAction(null);

    if (!makeAdmin) {
      const { error } = await supabase
        .from("user_roles")
        .delete()
        .eq("user_id", user.id)
        .eq("role", "admin");

      if (error) {
        toast({
          variant: "destructive",
          title: "Failed to remove admin",
          description: error.message,
        });
      } else {
        toast({
          title: "Admin access revoked",
          description: `${user.full_name} is now a regular user.`,
        });
        try {
          const { notifyAdminRoleChange } = await import("@/lib/telegramNotifications");
          await notifyAdminRoleChange({
            full_name: user.full_name,
            email: user.email,
            action: "removed",
          });
        } catch {
          // non-blocking
        }
        await fetchUsers();
      }
    } else {
      const { error } = await supabase
        .from("user_roles")
        .insert({ user_id: user.id, role: "admin" });

      if (error) {
        toast({
          variant: "destructive",
          title: "Failed to grant admin",
          description: error.message,
        });
      } else {
        toast({
          title: "Admin access granted",
          description: `${user.full_name} now has admin portal permissions.`,
        });
        try {
          const { notifyAdminRoleChange } = await import("@/lib/telegramNotifications");
          await notifyAdminRoleChange({
            full_name: user.full_name,
            email: user.email,
            action: "added",
          });
        } catch {
          // non-blocking
        }
        setGrantDialogOpen(false);
        setGrantSearch("");
        await fetchUsers();
      }
    }

    setBusyId(null);
  };

  const stats = useMemo(() => {
    const admins = users.filter((u) => u.isAdmin).length;
    const founders = users.filter((u) => isFounderProfile(u)).length;
    const regular = users.length - admins;
    return { total: users.length, admins, founders, regular };
  }, [users]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter === "admin" && !u.isAdmin) return false;
      if (roleFilter === "founder" && !isFounderProfile(u)) return false;
      if (roleFilter === "user" && u.isAdmin) return false;
      if (!q) return true;
      return [u.full_name, u.phone, u.email, u.blood_group, u.atoll, u.island, u.district]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [users, search, roleFilter]);

  const { page, setPage, pageItems } = usePagedItems(filtered, 20, `${search}|${roleFilter}`);

  const nonAdminCandidates = useMemo(() => {
    const q = grantSearch.trim().toLowerCase();
    return users
      .filter((u) => !u.isAdmin)
      .filter((u) => {
        if (!q) return true;
        return [u.full_name, u.phone, u.email, u.blood_group].filter(Boolean).join(" ").toLowerCase().includes(q);
      })
      .slice(0, 12);
  }, [users, grantSearch]);

  const chips: { key: RoleFilter; label: string; count: number }[] = [
    { key: "all", label: "All Users", count: stats.total },
    { key: "admin", label: "Admins", count: stats.admins },
    { key: "founder", label: "Founders", count: stats.founders },
    { key: "user", label: "Regular Users", count: stats.regular },
  ];

  return (
    <div ref={listTopRef} className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Total Admins</span>
            <div className="h-8 w-8 rounded-xl bg-[#BE001C]/10 text-[#BE001C] flex items-center justify-center shrink-0">
              <ShieldCheck className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2 text-[#BE001C] dark:text-rose-300">
            {stats.admins}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Full portal access</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Founders</span>
            <div className="h-8 w-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Crown className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{stats.founders}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Verified leadership</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Regular Users</span>
            <div className="h-8 w-8 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{stats.regular}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Standard accounts</p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Total Accounts</span>
            <div className="h-8 w-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Shield className="h-4 w-4" />
            </div>
          </div>
          <p className="font-display font-extrabold text-2xl tabular-nums mt-2">{stats.total}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Registered profiles</p>
        </div>
      </div>

      {/* Search, Filter Chips & Grant Admin CTA */}
      <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, email, island…"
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
            onClick={() => setGrantDialogOpen(true)}
            className="rounded-xl h-10 px-4 text-xs font-semibold gap-1.5 bg-[#BE001C] hover:bg-[#A30018] text-white shrink-0"
          >
            <UserPlus className="h-4 w-4" />
            Grant Admin
          </Button>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {chips.map((c) => {
              const active = roleFilter === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setRoleFilter(c.key)}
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
            Showing <strong className="text-foreground">{filtered.length}</strong> of {users.length}
          </span>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 text-center text-xs text-muted-foreground">
          Loading user roles…
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-border/60 bg-card p-10 text-center">
          <Shield className="h-7 w-7 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm font-bold">No matching accounts</p>
          <p className="text-xs text-muted-foreground mt-1">Try adjusting your search or role filter.</p>
        </div>
      ) : (
        <>
          {/* Mobile Stacked Cards (< md) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {pageItems.map((user) => {
              const isSelf = user.id === currentUserId;
              const loc = [user.atoll, user.island || user.district].filter(Boolean).join(" · ");
              return (
                <div key={user.id} className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="shrink-0 h-10 w-10 rounded-xl bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300 font-display font-extrabold text-xs flex items-center justify-center">
                        {user.blood_group || "—"}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold truncate">{user.full_name}</p>
                          {isFounderProfile(user) && <FounderBadge size="xs" />}
                          {isSelf && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-muted text-muted-foreground">
                              You
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                          <Phone className="h-3 w-3 shrink-0" />
                          <span>{user.phone || "—"}</span>
                        </p>
                        {loc && (
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5 truncate">
                            <MapPin className="h-3 w-3 shrink-0" />
                            <span className="truncate">{loc}</span>
                          </p>
                        )}
                      </div>
                    </div>

                    {user.isAdmin ? (
                      <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#BE001C] text-white">
                        <Shield className="h-3 w-3" />
                        Admin
                      </span>
                    ) : (
                      <span className="shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-muted text-muted-foreground">
                        User
                      </span>
                    )}
                  </div>

                  <div className="pt-2 border-t border-border/50">
                    {user.isAdmin ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isSelf || busyId === user.id}
                        onClick={() => setConfirmAction({ user, makeAdmin: false })}
                        className="w-full h-9 rounded-xl text-xs font-semibold gap-1.5 border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10"
                      >
                        <ShieldOff className="h-3.5 w-3.5" />
                        {isSelf ? "Current Session (Protected)" : "Revoke Admin"}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === user.id}
                        onClick={() => setConfirmAction({ user, makeAdmin: true })}
                        className="w-full h-9 rounded-xl text-xs font-semibold gap-1.5 border-border/60"
                      >
                        <Shield className="h-3.5 w-3.5 text-[#BE001C]" />
                        Grant Admin
                      </Button>
                    )}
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
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">User</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Blood</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Location</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider">Role</TableHead>
                  <TableHead className="text-[11px] font-bold uppercase tracking-wider text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageItems.map((user) => {
                  const isSelf = user.id === currentUserId;
                  const loc = [user.atoll, user.island || user.district].filter(Boolean).join(" · ");
                  return (
                    <TableRow key={user.id} className="border-b border-border/50 last:border-b-0">
                      <TableCell className="py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-sm">{user.full_name}</span>
                          {isFounderProfile(user) && <FounderBadge size="xs" />}
                          {isSelf && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-muted text-muted-foreground">
                              You
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground tabular-nums mt-0.5">{user.phone || "—"}</p>
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center justify-center h-7 min-w-[38px] px-2 rounded-lg bg-[#BE001C]/10 text-[#BE001C] dark:text-rose-300 font-display font-extrabold text-xs">
                          {user.blood_group || "—"}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[180px] truncate">
                        {loc || "—"}
                      </TableCell>
                      <TableCell>
                        {user.isAdmin ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#BE001C] text-white">
                            <Shield className="h-3 w-3" />
                            Admin
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-muted text-muted-foreground">
                            User
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {user.isAdmin ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isSelf || busyId === user.id}
                            onClick={() => setConfirmAction({ user, makeAdmin: false })}
                            className="h-8 px-3 rounded-lg text-xs font-semibold gap-1 border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10"
                          >
                            <ShieldOff className="h-3.5 w-3.5" />
                            {isSelf ? "Protected" : "Revoke"}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === user.id}
                            onClick={() => setConfirmAction({ user, makeAdmin: true })}
                            className="h-8 px-3 rounded-lg text-xs font-semibold gap-1 border-border/60"
                          >
                            <Shield className="h-3.5 w-3.5 text-[#BE001C]" />
                            Grant Admin
                          </Button>
                        )}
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
            totalItems={filtered.length}
            onPageChange={setPage}
            scrollTargetRef={listTopRef}
          />
        </>
      )}

      {/* Quick Grant Admin Modal */}
      <Dialog open={grantDialogOpen} onOpenChange={setGrantDialogOpen}>
        <DialogContent className="rounded-2xl max-w-md max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="font-display font-bold flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-[#BE001C]" />
              Grant Admin Access
            </DialogTitle>
            <DialogDescription>Search a registered user to promote to portal administrator.</DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={grantSearch}
              onChange={(e) => setGrantSearch(e.target.value)}
              placeholder="Search name or phone…"
              className="pl-9 rounded-xl border-border/60"
            />
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-border/50 mt-1 max-h-[340px]">
            {nonAdminCandidates.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-8">No matching non-admin users.</p>
            ) : (
              nonAdminCandidates.map((u) => (
                <div key={u.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{u.full_name}</p>
                    <p className="text-xs text-muted-foreground">{u.phone} · {u.blood_group || "—"}</p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => setConfirmAction({ user: u, makeAdmin: true })}
                    className="h-8 px-3 rounded-lg text-xs font-semibold bg-[#BE001C] hover:bg-[#A30018] text-white shrink-0"
                  >
                    Promote
                  </Button>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Role Change Confirmation Dialog */}
      <AlertDialog open={!!confirmAction} onOpenChange={(open) => !open && setConfirmAction(null)}>
        <AlertDialogContent className="rounded-2xl max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction?.makeAdmin ? "Grant Admin Access?" : "Revoke Admin Access?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction?.makeAdmin
                ? `${confirmAction.user.full_name} will receive full access to the LeyHadhiya Admin Portal, SMS tools, and donor management.`
                : `${confirmAction?.user.full_name} will lose access to the Admin Portal and return to a standard account.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={executeRoleChange}
              className={cn(
                "rounded-xl",
                confirmAction?.makeAdmin
                  ? "bg-[#BE001C] hover:bg-[#A30018] text-white"
                  : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
              )}
            >
              {confirmAction?.makeAdmin ? "Grant Admin" : "Revoke Admin"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
