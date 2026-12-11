import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRecordQaResult } from "@/hooks/useFulfillmentWork";
import { fulfillmentErrorMessage, type QaRequestRow } from "@/lib/fulfillment/work";
import { InlineError } from "./badges";

interface Props {
  clientId: string | undefined;
  qaRequest: QaRequestRow;
}

/** Pass / Send back for one pending check. Notes are required before either button works. */
export function QaDecision({ clientId, qaRequest }: Props) {
  const notesId = useId();
  const hintId = useId();
  const [notes, setNotes] = useState("");
  const record = useRecordQaResult(clientId);
  const ready = notes.trim().length > 0 && !record.isPending;

  const submit = (passed: boolean) => {
    if (!ready) return;
    record.mutate({ qaRequestId: qaRequest.id, passed, notes }, { onSuccess: () => setNotes("") });
  };

  return (
    <div className="space-y-2">
      <div className="space-y-1.5">
        <Label htmlFor={notesId}>Notes (required)</Label>
        <Textarea
          id={notesId}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={3}
          maxLength={4000}
          required
          aria-describedby={hintId}
          disabled={record.isPending}
        />
        <p id={hintId} className="text-xs text-muted-foreground">
          Say what you checked. Notes are needed to pass the work or send it back.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => submit(true)} disabled={!ready}>
          Pass
        </Button>
        <Button size="sm" variant="outline" onClick={() => submit(false)} disabled={!ready}>
          Send back
        </Button>
      </div>
      {record.isError && <InlineError message={fulfillmentErrorMessage(record.error)} />}
    </div>
  );
}
