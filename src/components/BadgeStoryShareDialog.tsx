import { useCallback } from "react";
import { StoryShareDialog } from "@/components/StoryShareDialog";
import { renderBadgeStory, SITE_ORIGIN } from "@/lib/storyShare";

export interface BadgeShareData {
  title: string;
  description?: string | null;
  icon_name?: string | null;
}

interface BadgeStoryShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  badge: BadgeShareData | null;
  donorName?: string | null;
  bloodGroup?: string | null;
  donations?: number | null;
}

export function BadgeStoryShareDialog({
  open,
  onOpenChange,
  badge,
  donorName,
  bloodGroup,
  donations,
}: BadgeStoryShareDialogProps) {
  const render = useCallback(
    () =>
      renderBadgeStory({
        title: badge?.title || "Badge",
        description: badge?.description,
        iconName: badge?.icon_name,
        donorName,
        bloodGroup,
        donations,
      }),
    [badge, donorName, bloodGroup, donations],
  );

  const slug = (badge?.title || "badge").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  return (
    <StoryShareDialog
      open={open && !!badge}
      onOpenChange={onOpenChange}
      title="Share Badge"
      render={render}
      renderKey={`${badge?.title ?? ""}-${donorName ?? ""}-${donations ?? ""}`}
      filename={`leyhadhiya-badge-${slug || "badge"}-story.png`}
      shareTitle={`${badge?.title ?? "Badge"} · LeyHadhiya`}
      shareText={`🏆 I just earned the "${badge?.title ?? "badge"}" badge on LeyHadhiya. Join the Maldives Blood Donor Network: ${SITE_ORIGIN}`}
      link={SITE_ORIGIN}
    />
  );
}
