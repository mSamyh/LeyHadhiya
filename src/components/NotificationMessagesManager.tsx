import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Bell, Edit, Eye, Loader2, RefreshCw, Save } from "lucide-react";

interface NotificationMessage {
  id: string;
  message_key: string;
  message_title: string;
  message_template: string;
  description: string | null;
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export function NotificationMessagesManager() {
  const [messages, setMessages] = useState<NotificationMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [editingMessage, setEditingMessage] = useState<NotificationMessage | null>(null);
  const [editForm, setEditForm] = useState({ message_title: "", message_template: "" });
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewMessage, setPreviewMessage] = useState<NotificationMessage | null>(null);
  const { toast } = useToast();

  const sampleDonor = {
    full_name: "Ahmed Ibrahim",
    blood_group: "O+",
    phone: "7915563",
  };

  useEffect(() => {
    fetchMessages();
  }, []);

  const fetchMessages = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("notification_messages")
      .select("*")
      .order("message_key");

    if (error) {
      toast({ variant: "destructive", title: "Error loading messages", description: error.message });
    } else {
      setMessages(data || []);
    }
    setLoading(false);
  };

  const toggleEnabled = async (message: NotificationMessage) => {
    setSaving(message.id);
    const { error } = await supabase
      .from("notification_messages")
      .update({ is_enabled: !message.is_enabled })
      .eq("id", message.id);

    if (error) {
      toast({ variant: "destructive", title: "Error updating message", description: error.message });
    } else {
      setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, is_enabled: !m.is_enabled } : m)));
      toast({ title: message.is_enabled ? "Message disabled" : "Message enabled" });
    }
    setSaving(null);
  };

  const openEditDialog = (message: NotificationMessage) => {
    setEditingMessage(message);
    setEditForm({
      message_title: message.message_title,
      message_template: message.message_template,
    });
  };

  const handleSave = async () => {
    if (!editingMessage) return;
    setSaving(editingMessage.id);
    const { error } = await supabase
      .from("notification_messages")
      .update({
        message_title: editForm.message_title,
        message_template: editForm.message_template,
      })
      .eq("id", editingMessage.id);

    if (error) {
      toast({ variant: "destructive", title: "Error saving message", description: error.message });
    } else {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === editingMessage.id
            ? { ...m, message_title: editForm.message_title, message_template: editForm.message_template }
            : m
        )
      );
      toast({ title: "Notification message saved" });
      setEditingMessage(null);
    }
    setSaving(null);
  };

  const replaceVariables = (template: string) =>
    template
      .replace(/{full_name}/g, sampleDonor.full_name)
      .replace(/{blood_group}/g, sampleDonor.blood_group)
      .replace(/{phone}/g, sampleDonor.phone);

  const openPreview = (message: NotificationMessage) => {
    setPreviewMessage(message);
    setPreviewOpen(true);
  };

  return (
    <div className="rounded-2xl border border-border/60 bg-card p-5 space-y-4">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-border/50">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Bell className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-base leading-tight">Automated Donor Messages</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Customize wellness check-ins and availability restoration messages
            </p>
          </div>
        </div>
        <Button
          size="icon"
          variant="outline"
          onClick={fetchMessages}
          disabled={loading}
          className="h-9 w-9 rounded-xl border-border/60 shrink-0"
          aria-label="Refresh messages"
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
        </Button>
      </div>

      {loading ? (
        <div className="py-8 flex justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : messages.length === 0 ? (
        <p className="text-xs text-muted-foreground text-center py-6">No automated message templates configured.</p>
      ) : (
        <div className="space-y-3">
          {messages.map((msg) => (
            <div key={msg.id} className="rounded-xl border border-border/60 bg-background p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-bold truncate">{msg.message_title}</p>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-muted text-muted-foreground">
                      {msg.message_key}
                    </span>
                  </div>
                  {msg.description && <p className="text-xs text-muted-foreground mt-0.5">{msg.description}</p>}
                </div>
                <Switch
                  checked={msg.is_enabled}
                  disabled={saving === msg.id}
                  onCheckedChange={() => toggleEnabled(msg)}
                  aria-label={`Toggle ${msg.message_title}`}
                />
              </div>

              <p className="text-xs text-muted-foreground bg-card border border-border/50 rounded-lg p-2.5 line-clamp-3 whitespace-pre-wrap">
                {msg.message_template}
              </p>

              <div className="flex items-center gap-2 pt-1">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openEditDialog(msg)}
                  className="h-8 px-3 rounded-lg text-xs font-semibold gap-1 border-border/60"
                >
                  <Edit className="h-3 w-3" /> Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => openPreview(msg)}
                  className="h-8 px-3 rounded-lg text-xs font-semibold gap-1"
                >
                  <Eye className="h-3 w-3" /> Preview
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Edit Dialog */}
      <Dialog open={!!editingMessage} onOpenChange={(open) => !open && setEditingMessage(null)}>
        <DialogContent className="rounded-2xl max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display font-bold">Edit Message Template</DialogTitle>
            <DialogDescription>
              Use {"{full_name}"}, {"{blood_group}"}, and {"{phone}"} as dynamic placeholders.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Title</Label>
              <Input
                value={editForm.message_title}
                onChange={(e) => setEditForm({ ...editForm, message_title: e.target.value })}
                className="rounded-xl border-border/60"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Message Body</Label>
              <Textarea
                value={editForm.message_template}
                onChange={(e) => setEditForm({ ...editForm, message_template: e.target.value })}
                rows={5}
                className="rounded-xl border-border/60 text-sm"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingMessage(null)} className="rounded-xl">
              Cancel
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving !== null}
              className="rounded-xl bg-[#BE001C] hover:bg-[#A30018] text-white gap-1.5"
            >
              <Save className="h-3.5 w-3.5" /> Save Template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preview Dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="rounded-2xl max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display font-bold">{previewMessage?.message_title}</DialogTitle>
            <DialogDescription>Rendered with sample donor ({sampleDonor.full_name}, {sampleDonor.blood_group})</DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-border/60 bg-muted/40 p-4 text-sm whitespace-pre-wrap">
            {previewMessage ? replaceVariables(previewMessage.message_template) : ""}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
