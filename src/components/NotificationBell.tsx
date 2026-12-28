import { useState, useEffect } from "react";
import { Bell, Check, CheckCheck, Settings, Droplet, MessageCircle, HeartHandshake, Gift, Award, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { formatDistanceToNow } from "date-fns";
import { useNavigate } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface Notification {
  id: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  created_at: string;
  related_request_id: string | null;
}

interface NotificationPreferences {
  blood_requests: boolean;
  responses: boolean;
  fulfilled: boolean;
}

export const NotificationBell = () => {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [prefsDialogOpen, setPrefsDialogOpen] = useState(false);
  const [preferences, setPreferences] = useState<NotificationPreferences>({
    blood_requests: true,
    responses: true,
    fulfilled: true,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    checkUser();
  }, []);

  useEffect(() => {
    if (userId) {
      fetchNotifications();
      fetchPreferences();
      
      // Subscribe to realtime updates
      const channel = supabase
        .channel('notifications-channel')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'notifications',
            filter: `user_id=eq.${userId}`
          },
          () => {
            fetchNotifications();
          }
        )
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }
  }, [userId]);

  const checkUser = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      setUserId(user.id);
    }
  };

  const fetchNotifications = async () => {
    if (!userId) return;

    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(20);

    if (!error && data) {
      setNotifications(data);
      setUnreadCount(data.filter(n => !n.read).length);
    }
  };

  const fetchPreferences = async () => {
    if (!userId) return;

    const { data } = await supabase
      .from("profiles")
      .select("notification_preferences")
      .eq("id", userId)
      .single();

    if (data?.notification_preferences && typeof data.notification_preferences === 'object') {
      const prefs = data.notification_preferences as Record<string, unknown>;
      setPreferences({
        blood_requests: prefs.blood_requests !== false,
        responses: prefs.responses !== false,
        fulfilled: prefs.fulfilled !== false,
      });
    }
  };

  const savePreferences = async () => {
    if (!userId) return;
    setSavingPrefs(true);

    const prefsJson = {
      blood_requests: preferences.blood_requests,
      responses: preferences.responses,
      fulfilled: preferences.fulfilled,
    };

    const { error } = await supabase
      .from("profiles")
      .update({ notification_preferences: prefsJson })
      .eq("id", userId);

    setSavingPrefs(false);
    
    if (error) {
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to save preferences",
      });
    } else {
      toast({
        title: "Saved",
        description: "Notification preferences updated",
      });
      setPrefsDialogOpen(false);
    }
  };

  const markAsRead = async (notificationId: string) => {
    await supabase
      .from("notifications")
      .update({ read: true })
      .eq("id", notificationId);
    
    fetchNotifications();
  };

  const markAllAsRead = async () => {
    if (!userId) return;
    
    await supabase
      .from("notifications")
      .update({ read: true })
      .eq("user_id", userId)
      .eq("read", false);
    
    fetchNotifications();
  };

  const handleNotificationClick = (notification: Notification) => {
    markAsRead(notification.id);
    setIsOpen(false);
    
    // Navigate to blood requests page with the related request
    if (notification.related_request_id) {
      navigate(`/blood-requests?highlight=${notification.related_request_id}`);
    }
  };

  const getNotificationVisual = (type: string) => {
    const t = (type || "").toLowerCase();
    if (t.includes("blood_request") || t.includes("request"))
      return { Icon: Droplet, tone: "bg-rose-500/12 text-rose-600 dark:text-rose-400", label: "Blood request" };
    if (t.includes("response"))
      return { Icon: MessageCircle, tone: "bg-sky-500/12 text-sky-600 dark:text-sky-400", label: "Response" };
    if (t.includes("fulfilled"))
      return { Icon: Check, tone: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400", label: "Fulfilled" };
    if (t.includes("donation"))
      return { Icon: HeartHandshake, tone: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400", label: "Donation" };
    if (t.includes("reward") || t.includes("point") || t.includes("voucher") || t.includes("redeem"))
      return { Icon: Gift, tone: "bg-amber-500/14 text-amber-700 dark:text-amber-300", label: "Reward" };
    if (t.includes("badge") || t.includes("achievement"))
      return { Icon: Award, tone: "bg-amber-500/14 text-amber-700 dark:text-amber-300", label: "Badge" };
    return { Icon: Info, tone: "bg-slate-500/12 text-slate-600 dark:text-slate-300", label: "Update" };
  };

  if (!userId) return null;

  const prefRows: { key: keyof NotificationPreferences; label: string; hint: string; Icon: typeof Droplet; tone: string }[] = [
    { key: "blood_requests", label: "Blood Requests", hint: "New requests matching your blood type", Icon: Droplet, tone: "bg-rose-500/12 text-rose-600 dark:text-rose-400" },
    { key: "responses", label: "Responses", hint: "When donors respond to your requests", Icon: MessageCircle, tone: "bg-sky-500/12 text-sky-600 dark:text-sky-400" },
    { key: "fulfilled", label: "Fulfilled", hint: "When requests you responded to are fulfilled", Icon: Check, tone: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400" },
  ];

  return (
    <>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
            className="relative rounded-full hover:bg-primary/5"
          >
            <Bell className="h-5 w-5" />
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 h-[18px] min-w-[18px] px-1 rounded-full bg-primary text-white text-[10px] font-display font-bold tabular-nums leading-none flex items-center justify-center ring-2 ring-background">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="w-[calc(100vw-1.5rem)] max-w-[380px] p-0 overflow-hidden rounded-[22px] bg-card text-card-foreground border border-black/[0.06] dark:border-white/[0.08] shadow-[0_8px_30px_-12px_rgba(0,0,0,0.18)]"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="font-display font-extrabold text-[15px] tracking-tight text-foreground">Notifications</h2>
              {unreadCount > 0 && (
                <span className="inline-flex items-center h-5 px-2 rounded-full bg-primary/10 text-primary text-[10px] font-display font-bold tabular-nums">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllAsRead}
                  className="h-8 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-display font-bold text-primary hover:bg-primary/10 active:scale-[0.97] transition-colors"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
              <button
                type="button"
                aria-label="Notification preferences"
                onClick={() => {
                  setIsOpen(false);
                  setPrefsDialogOpen(true);
                }}
                className="h-8 w-8 rounded-full inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/70 active:scale-[0.97] transition-colors"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* List */}
          <div className="max-h-[min(60dvh,440px)] overflow-y-auto overscroll-contain">
            {notifications.length === 0 ? (
              <div className="flex flex-col items-center text-center px-6 py-10">
                <div className="h-14 w-14 rounded-full bg-[hsl(var(--surface-2))] border border-black/[0.05] dark:border-white/[0.06] flex items-center justify-center mb-3">
                  <Bell className="h-6 w-6 text-muted-foreground" />
                </div>
                <p className="font-display font-bold text-sm text-foreground">You're all caught up</p>
                <p className="text-xs text-muted-foreground mt-1 max-w-[240px] leading-relaxed">
                  Blood requests, donor responses and rewards will show up here.
                </p>
              </div>
            ) : (
              <ul className="p-2 space-y-1">
                {notifications.map((notification) => {
                  const { Icon, tone } = getNotificationVisual(notification.type);
                  const unread = !notification.read;
                  return (
                    <li key={notification.id}>
                      <button
                        type="button"
                        onClick={() => handleNotificationClick(notification)}
                        className={cn(
                          "w-full text-left flex items-start gap-3 rounded-2xl px-2.5 py-2.5 transition-colors active:scale-[0.995]",
                          unread
                            ? "bg-primary/[0.045] hover:bg-primary/[0.07]"
                            : "hover:bg-muted/50"
                        )}
                      >
                        <span className={cn("h-9 w-9 rounded-full flex items-center justify-center shrink-0", tone)}>
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="flex items-start justify-between gap-2">
                            <span
                              className={cn(
                                "text-[13px] leading-snug line-clamp-2 break-words",
                                unread ? "font-display font-bold text-foreground" : "font-semibold text-foreground/80"
                              )}
                            >
                              {notification.title}
                            </span>
                            {unread && (
                              <span className="mt-1.5 h-2 w-2 rounded-full bg-primary shrink-0" aria-label="Unread" />
                            )}
                          </span>
                          {notification.message && (
                            <span className="block text-xs text-muted-foreground leading-relaxed line-clamp-2 mt-0.5 break-words">
                              {notification.message}
                            </span>
                          )}
                          <span className="block text-[11px] font-medium text-muted-foreground/80 mt-1">
                            {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </PopoverContent>
      </Popover>

      {/* Notification Preferences Dialog */}
      <Dialog open={prefsDialogOpen} onOpenChange={setPrefsDialogOpen}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md rounded-[24px] border-black/[0.06] dark:border-white/[0.08] p-5 gap-4 shadow-none">
          <DialogHeader className="text-left">
            <DialogTitle className="font-display font-extrabold text-lg tracking-tight">Notification Preferences</DialogTitle>
            <DialogDescription className="text-xs">
              Choose which notifications you want to receive
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-[18px] border border-black/[0.06] dark:border-white/[0.08] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
            {prefRows.map(({ key, label, hint, Icon, tone }) => (
              <div key={key} className="flex items-center gap-3 px-3.5 py-3">
                <span className={cn("h-9 w-9 rounded-full flex items-center justify-center shrink-0", tone)}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="flex-1 min-w-0 space-y-0.5">
                  <Label htmlFor={`notif-pref-${key}`} className="text-sm font-display font-bold">{label}</Label>
                  <p className="text-[11px] text-muted-foreground leading-snug">{hint}</p>
                </div>
                <Switch
                  id={`notif-pref-${key}`}
                  checked={preferences[key]}
                  onCheckedChange={(checked) =>
                    setPreferences(prev => ({ ...prev, [key]: checked }))
                  }
                />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="rounded-full h-11 font-display font-bold" onClick={() => setPrefsDialogOpen(false)}>
              Cancel
            </Button>
            <Button className="rounded-full h-11 font-display font-bold" onClick={savePreferences} disabled={savingPrefs}>
              {savingPrefs ? "Saving..." : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
