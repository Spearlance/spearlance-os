import { useState } from "react";
import { ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRecordHistory } from "@/hooks/useFulfillmentEdits";
import { historyActor, historySentence, isForbidden, mainTableOf, type HistoryType } from "@/lib/fulfillment/edits";
import { verificationLabel } from "@/lib/fulfillment/records";
import { formatDateTime } from "@/lib/fulfillment/work";
import { InlineError } from "../../work/badges";
import { ExternalAddress, None, Section } from "../DetailPanel";
import { useEditScope } from "./scope";

interface Props {
  recordType: HistoryType;
  recordId: string;
}

/**
 * Who changed one record and when, and every verification decision with its
 * note. Loaded only when opened. If the person may not read the history, the
 * section disappears without a message.
 */
export function RecordHistory({ recordType, recordId }: Props) {
  const { clientId, canEdit } = useEditScope();
  const [open, setOpen] = useState(false);
  const history = useRecordHistory(clientId, recordType, recordId, canEdit && open);

  if (!canEdit) return null;
  if (history.isError && isForbidden(history.error)) return null;

  const mainTable = history.data ? mainTableOf(recordType, history.data.entries) : null;
  const Icon = open ? ChevronDown : ChevronRight;

  return (
    <Section title="History">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="-ml-2 h-8 px-2"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon className="mr-1 h-4 w-4" aria-hidden="true" />
        {open ? "Hide history" : "Show history"}
      </Button>

      {open && history.isLoading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-busy="true">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading history
        </p>
      )}
      {open && history.isError && (
        <InlineError message="The history could not be loaded, so none is shown." />
      )}
      {open && history.data && (
        <div className="space-y-3">
          {history.data.verifications.length > 0 && (
            <ul aria-label="Verification decisions" className="space-y-2">
              {history.data.verifications.map((v) => (
                <li key={v.id} className="min-w-0 space-y-1 rounded-md border p-2 text-sm">
                  <p className="break-words">
                    {historyActor(v.actor_kind)} set this to "{verificationLabel(v.verification_status)}".
                  </p>
                  {v.note && <p className="whitespace-pre-wrap break-words text-muted-foreground">{v.note}</p>}
                  {v.source_url && (
                    <p>
                      <ExternalAddress url={v.source_url} />
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">{formatDateTime(v.at)}</p>
                </li>
              ))}
            </ul>
          )}
          {history.data.entries.length === 0 ? (
            history.data.verifications.length === 0 && <None>No changes have been recorded for this record yet.</None>
          ) : (
            <ul aria-label="Changes" className="divide-y rounded-md border text-sm">
              {history.data.entries.map((entry) => (
                <li key={entry.id} className="min-w-0 space-y-0.5 px-3 py-2">
                  <p className="break-words">{historySentence(entry, mainTable)}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(entry.at)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}
