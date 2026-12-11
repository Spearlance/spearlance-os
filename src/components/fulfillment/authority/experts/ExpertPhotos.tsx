import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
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
import { Button } from "@/components/ui/button";
import { fulfillmentClientQueryKey } from "@/hooks/useFulfillmentEdits";
import { callFulfillmentApi } from "@/hooks/useTaskLifecycle";
import { editError } from "@/lib/fulfillment/edits";
import type { ExpertImage } from "@/lib/fulfillment/experts";
import { formatDate } from "@/lib/fulfillment/records";
import { TonePill, VerificationBadge } from "../../shared/badges";
import { Section, None } from "../../shared/DetailPanel";
import { RecordTools } from "../../shared/edit/RecordTools";
import { useEditScope } from "../../shared/edit/scope";

/**
 * The photos an expert uploaded through their approvals page. Staff see each with the shared verification control
 * and history. Removing one is for people on the team only (the file is deleted too). There is no upload here: photos
 * come from the expert.
 */
export function ExpertPhotos({ images, expertName }: { images: ExpertImage[]; expertName: string }) {
  const { clientId, canEdit } = useEditScope();
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState<ExpertImage | null>(null);

  const remove = useMutation({
    mutationFn: (image: ExpertImage) => callFulfillmentApi("remove_expert_image", { client_id: clientId, image_id: image.id }),
    onSuccess: () => {
      toast.success("Photo removed.");
      setRemoving(null);
      void queryClient.invalidateQueries({ queryKey: fulfillmentClientQueryKey(clientId) });
    },
    onError: (e) => toast.error(editError(e).message),
  });

  return (
    <Section title={`Photos (${images.length})`}>
      <p className="text-sm text-muted-foreground">
        Photos {expertName} uploaded. They are marked as self reported until a person on the team verifies them. Check each one before it is used.
      </p>
      {images.length === 0 ? (
        <None>This expert has not uploaded any photos.</None>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {images.map((img) => (
            <li key={img.id} className="min-w-0 space-y-2 rounded-md border p-2">
              {img.url ? (
                <img
                  src={img.url}
                  alt={img.alt_text || `Photo of ${expertName}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="aspect-[4/3] w-full rounded object-cover"
                />
              ) : (
                <div className="flex aspect-[4/3] w-full items-center justify-center rounded bg-muted text-sm text-muted-foreground">Preview not available</div>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <TonePill tone={img.image_kind === "main" ? "green" : "neutral"}>{img.image_kind === "main" ? "Main photo" : "Additional photo"}</TonePill>
                <VerificationBadge status={img.verification_status} />
              </div>
              {img.caption && <p className="break-words text-sm">{img.caption}</p>}
              {img.alt_text && <p className="break-words text-xs text-muted-foreground">Description: {img.alt_text}</p>}
              <p className="text-xs text-muted-foreground">
                {img.width && img.height ? `${img.width} by ${img.height}, ` : ""}
                uploaded {formatDate(img.created_at)}
              </p>
              <RecordTools recordType="expert_image" recordId={img.id} status={img.verification_status} lastVerifiedAt={img.last_verified_at} />
              {canEdit && (
                <Button type="button" size="sm" variant="outline" onClick={() => setRemoving(img)} aria-label={`Remove photo ${img.caption || img.id.slice(0, 8)}`}>
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this photo?</AlertDialogTitle>
            <AlertDialogDescription>
              The photo is taken off {expertName}&apos;s page and the file is deleted. The record of it and its history are kept. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (removing) remove.mutate(removing);
              }}
              disabled={remove.isPending}
            >
              {remove.isPending ? "Removing..." : "Remove photo"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
