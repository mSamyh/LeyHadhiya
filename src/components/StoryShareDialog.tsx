import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Share2, Download, Copy, Check, Loader2, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { copyText, downloadBlob, shareStoryFile } from "@/lib/storyShare";

interface StoryShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Builds the 1080×1920 PNG. Called whenever the dialog opens. */
  render: () => Promise<Blob>;
  /** Changes to this key re-render the preview while open. */
  renderKey?: string;
  filename: string;
  shareTitle: string;
  shareText: string;
  link: string;
  /** When rendered inside another dialog, show a back arrow instead of relying on close. */
  onBack?: () => void;
}

export function StoryShareDialog({
  open,
  onOpenChange,
  title,
  render,
  renderKey,
  filename,
  shareTitle,
  shareText,
  link,
  onBack,
}: StoryShareDialogProps) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let url = "";
    setBlob(null);
    setPreviewUrl("");
    setError(false);
    render()
      .then((b) => {
        if (cancelled) return;
        url = URL.createObjectURL(b);
        setBlob(b);
        setPreviewUrl(url);
      })
      .catch((err) => {
        console.error("Story render failed:", err);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, renderKey]);

  const handleShare = async () => {
    if (!blob || busy) return;
    setBusy(true);
    try {
      const outcome = await shareStoryFile({ blob, filename, title: shareTitle, text: shareText, url: link });
      if (outcome === "downloaded") {
        toast.success("Story PNG saved", { description: "Open Instagram and add it to your Story." });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = () => {
    if (!blob) return;
    downloadBlob(blob, filename);
    toast.success("Story PNG downloaded", { description: "1080 × 1920 · ready for Instagram Stories" });
  };

  const handleCopy = async () => {
    const ok = await copyText(link);
    if (ok) {
      setCopied(true);
      toast.success("Link copied", { description: link.replace(/^https:\/\//, "") });
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error("Could not copy link");
    }
  };

  const displayLink = link.replace(/^https:\/\//, "");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[calc(100vw-1.25rem)] max-w-[380px] max-h-[calc(100dvh-1rem)] p-0 gap-0 overflow-hidden rounded-[28px] border border-black/[0.08] dark:border-white/[0.1] bg-card shadow-2xl flex flex-col"
        data-story-dialog={title}
      >
        <div className="px-5 pt-4 pb-3 pr-12 flex items-center gap-2.5 shrink-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="h-9 w-9 -ml-1 rounded-full bg-muted/70 flex items-center justify-center shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div className="h-9 w-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Share2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <DialogTitle className="font-display font-extrabold text-[15px] leading-tight text-foreground truncate">
              {title}
            </DialogTitle>
            <p className="text-[11px] text-muted-foreground mt-0.5">Instagram Story · 1080 × 1920</p>
          </div>
        </div>

        <div className="px-4 flex justify-center items-center min-h-0 shrink">
          <div
            className="relative aspect-[9/16] rounded-[20px] overflow-hidden bg-[#140A0E] shadow-lg ring-1 ring-black/10"
            style={{ height: "min(54dvh, 480px)", maxWidth: "100%" }}
            data-story-preview
          >
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={`${title} story preview`}
                className="absolute inset-0 h-full w-full object-contain"
                data-story-preview-img
              />
            ) : error ? (
              <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-xs text-white/80">
                Could not create the story image. Please try again.
              </div>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-white/70" />
              </div>
            )}
          </div>
        </div>

        <div className="px-4 pt-3 pb-4 space-y-2 shrink-0">
          <button
            type="button"
            onClick={handleShare}
            disabled={!blob || busy}
            className="w-full h-12 rounded-2xl bg-primary text-white font-display font-bold text-sm flex items-center justify-center gap-2 transition-transform active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
            Share to Story
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleDownload}
              disabled={!blob}
              className="h-11 rounded-2xl bg-muted/80 dark:bg-white/[0.08] text-foreground font-display font-bold text-xs flex items-center justify-center gap-1.5 transition-transform active:scale-[0.98] disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              Download PNG
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="h-11 rounded-2xl bg-muted/80 dark:bg-white/[0.08] text-foreground font-display font-bold text-xs flex items-center justify-center gap-1.5 transition-transform active:scale-[0.98]"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy Link"}
            </button>
          </div>
          <p className="text-center text-[11px] text-muted-foreground truncate px-2" data-story-link>
            {displayLink}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
