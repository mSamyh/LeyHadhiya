import { useCallback } from "react";
import { StoryShareDialog } from "@/components/StoryShareDialog";
import { formatUnits, renderRequestStory, requestShareUrl } from "@/lib/storyShare";

interface BloodRequestShareCardProps {
  request: {
    id: string;
    patient_name: string;
    blood_group: string;
    units_needed: number;
    hospital_name: string;
    urgency: string;
    status?: string | null;
    needed_before?: string | null;
    contact_name: string;
    contact_phone: string;
  };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const BloodRequestShareCard = ({ request, open, onOpenChange }: BloodRequestShareCardProps) => {
  const link = requestShareUrl(request.id);
  const render = useCallback(() => renderRequestStory(request), [request]);
  const units = formatUnits(request.units_needed);

  return (
    <StoryShareDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Share Blood Request"
      render={render}
      renderKey={`${request.id}-${request.status ?? ""}-${request.units_needed}`}
      filename={`leyhadhiya-story-${request.blood_group.replace("+", "pos").replace("-", "neg")}-${request.id.slice(0, 8)}.png`}
      shareTitle={`${request.blood_group} blood needed · LeyHadhiya`}
      shareText={`🩸 ${request.blood_group} blood needed (${units}) at ${request.hospital_name}. Help save a life: ${link}`}
      link={link}
    />
  );
};
