import type { ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { HistoryType, VerifiableType } from "@/lib/fulfillment/edits";
import { useEditScope } from "./scope";
import { RecordHistory } from "./RecordHistory";
import { VerificationControl } from "./VerificationControl";

/** "Add ..." beside a table. Shown to people only. */
export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  const { canEdit } = useEditScope();
  if (!canEdit) return null;
  return (
    <Button type="button" size="sm" className="h-9" onClick={onClick}>
      <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
      {label}
    </Button>
  );
}

/** "Edit ..." inside a detail panel. Shown to people only. */
/** `short` shows a brief word on the button while `label` stays its full accessible name. */
export function EditButton({ label, onClick, short }: { label: string; onClick: () => void; short?: string }) {
  const { canEdit } = useEditScope();
  if (!canEdit) return null;
  return (
    <Button type="button" size="sm" variant="outline" onClick={onClick} aria-label={short ? label : undefined} title={short ? label : undefined}>
      <Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />
      {short ?? label}
    </Button>
  );
}

/** A row of edit buttons at the top of a detail panel. Renders nothing at all for a read-only viewer. */
export function EditActions({ children }: { children: ReactNode }) {
  const { canEdit } = useEditScope();
  if (!canEdit) return null;
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

interface Props {
  recordType: HistoryType;
  recordId: string;
  status?: string | null;
  lastVerifiedAt?: string | null;
}

const NOT_VERIFIABLE: readonly HistoryType[] = ["expert_permission", "expert_pitch", "client_contact", "business_info"];

/** The verification control and the history of one record, for the foot of a detail panel. */
export function RecordTools({ recordType, recordId, status, lastVerifiedAt }: Props) {
  const { canEdit } = useEditScope();
  if (!canEdit) return null;
  return (
    <>
      {!NOT_VERIFIABLE.includes(recordType) && (
        <VerificationControl
          recordType={recordType as VerifiableType}
          recordId={recordId}
          status={status}
          lastVerifiedAt={lastVerifiedAt}
        />
      )}
      <RecordHistory recordType={recordType} recordId={recordId} />
    </>
  );
}
