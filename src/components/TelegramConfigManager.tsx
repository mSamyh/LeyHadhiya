import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Bot, Eye, EyeOff, Link, Plus, Save, Send, X } from "lucide-react";

interface TelegramConfig {
  id: string;
  bot_token: string;
  admin_chat_ids: string[];
  is_enabled: boolean;
}

export const TelegramConfigManager = () => {
  const [config, setConfig] = useState<TelegramConfig | null>(null);
  const [botToken, setBotToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [chatIds, setChatIds] = useState<string[]>([]);
  const [newChatId, setNewChatId] = useState("");
  const [isEnabled, setIsEnabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [settingWebhook, setSettingWebhook] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    fetchConfig();
  }, []);

  const fetchConfig = async () => {
    try {
      const { data, error } = await supabase.from("telegram_config").select("*").maybeSingle();
      if (error && error.code !== "PGRST116") throw error;
      if (data) {
        setConfig(data);
        setBotToken(data.bot_token);
        setChatIds(Array.isArray(data.admin_chat_ids) ? data.admin_chat_ids : []);
        setIsEnabled(data.is_enabled);
      }
    } catch (error: any) {
      console.error("Error fetching Telegram config:", error);
    }
  };

  const addChatId = () => {
    const trimmed = newChatId.trim();
    if (trimmed && !chatIds.includes(trimmed)) {
      setChatIds([...chatIds, trimmed]);
      setNewChatId("");
    }
  };

  const removeChatId = (id: string) => {
    setChatIds(chatIds.filter((chatId) => chatId !== id));
  };

  const saveConfig = async () => {
    if (!botToken.trim()) {
      toast({ title: "Error", description: "Bot token is required", variant: "destructive" });
      return;
    }
    if (chatIds.length === 0) {
      toast({ title: "Error", description: "At least one admin chat ID is required", variant: "destructive" });
      return;
    }

    setLoading(true);
    try {
      const configData = {
        bot_token: botToken.trim(),
        admin_chat_ids: chatIds,
        is_enabled: isEnabled,
      };
      if (config) {
        const { error } = await supabase.from("telegram_config").update(configData).eq("id", config.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("telegram_config").insert([configData]);
        if (error) throw error;
      }
      toast({ title: "Saved", description: "Telegram configuration updated." });
      fetchConfig();
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const testNotification = async () => {
    setTesting(true);
    try {
      const { error } = await supabase.functions.invoke("send-telegram-notification", {
        body: {
          eventType: "Test Notification",
          message: "This is a test notification from LeyHadhiya Admin Portal",
          details: {
            "Test Time": new Date().toLocaleString("en-US", { timeZone: "Indian/Maldives" }) + " MVT",
            Status: "Testing",
          },
        },
      });
      if (error) throw error;
      toast({ title: "Test Sent", description: "Check your Telegram admin chat for the test message." });
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setTesting(false);
    }
  };

  const setupWebhook = async () => {
    if (!botToken.trim()) {
      toast({ title: "Error", description: "Please save the bot token first", variant: "destructive" });
      return;
    }
    setSettingWebhook(true);
    try {
      const webhookUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/telegram-bot-webhook`;
      const response = await fetch(`https://api.telegram.org/bot${botToken.trim()}/setWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: webhookUrl }),
      });
      const result = await response.json();
      if (result.ok) {
        toast({ title: "Webhook Set", description: "Bot webhook configured. Send /start in Telegram to verify." });
      } else {
        throw new Error(result.description || "Failed to set webhook");
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setSettingWebhook(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border/60 bg-card p-5 space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 pb-4 border-b border-border/50">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Bot className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-base leading-tight">Telegram Bot Alerts</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Real-time admin alerts for new blood requests, donations & role changes
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={cn(
              "hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold",
              isEnabled
                ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                : "bg-muted text-muted-foreground"
            )}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", isEnabled ? "bg-emerald-500" : "bg-muted-foreground/50")} />
            {isEnabled ? "Enabled" : "Disabled"}
          </span>
          <Switch checked={isEnabled} onCheckedChange={setIsEnabled} aria-label="Toggle Telegram alerts" />
        </div>
      </div>

      {/* Bot Token (masked by default) */}
      <div className="space-y-1.5">
        <Label htmlFor="tg-bot-token" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Bot Token
        </Label>
        <div className="flex gap-2">
          <Input
            id="tg-bot-token"
            type={showToken ? "text" : "password"}
            value={botToken}
            onChange={(e) => setBotToken(e.target.value)}
            placeholder="Paste token from @BotFather"
            className="flex-1 rounded-xl border-border/60 font-mono text-xs bg-background"
            autoComplete="off"
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setShowToken((v) => !v)}
            className="h-10 w-10 rounded-xl border-border/60 shrink-0"
            aria-label={showToken ? "Hide bot token" : "Show bot token"}
          >
            {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">Stored securely in Supabase; masked by default.</p>
      </div>

      {/* Admin Chat IDs */}
      <div className="space-y-2">
        <Label htmlFor="tg-chat-id" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Admin Chat IDs ({chatIds.length})
        </Label>
        <div className="flex gap-2">
          <Input
            id="tg-chat-id"
            value={newChatId}
            onChange={(e) => setNewChatId(e.target.value)}
            placeholder="Enter Telegram Chat ID"
            className="flex-1 rounded-xl border-border/60 bg-background"
            onKeyDown={(e) => e.key === "Enter" && addChatId()}
          />
          <Button type="button" variant="outline" onClick={addChatId} className="rounded-xl border-border/60 shrink-0">
            <Plus className="h-4 w-4 mr-1" /> Add
          </Button>
        </div>
        {chatIds.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {chatIds.map((id) => (
              <span
                key={id}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-semibold bg-background border border-border/60"
              >
                {id}
                <button
                  type="button"
                  onClick={() => removeChatId(id)}
                  className="text-muted-foreground hover:text-destructive"
                  aria-label={`Remove chat ID ${id}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
        <Button
          onClick={saveConfig}
          disabled={loading}
          className="rounded-xl h-10 px-4 text-xs font-semibold gap-1.5 bg-[#BE001C] hover:bg-[#A30018] text-white"
        >
          <Save className="h-3.5 w-3.5" />
          {loading ? "Saving…" : "Save Configuration"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={testNotification}
          disabled={testing || !config}
          className="rounded-xl h-10 px-4 text-xs font-semibold gap-1.5 border-border/60"
        >
          <Send className="h-3.5 w-3.5" />
          {testing ? "Sending…" : "Send Test"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={setupWebhook}
          disabled={settingWebhook || !botToken.trim()}
          className="rounded-xl h-10 px-4 text-xs font-semibold gap-1.5 border-border/60"
        >
          <Link className="h-3.5 w-3.5" />
          {settingWebhook ? "Configuring…" : "Set Webhook"}
        </Button>
      </div>
    </div>
  );
};
