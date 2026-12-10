import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { BadgeCheck, CircleHelp, Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { useFulfillmentMutation } from "@/hooks/useFulfillmentEdits";
import { NOTE_MAX, editError, verificationSchema, type VerifiableType, type VerificationValues } from "@/lib/fulfillment/edits";
import { formatDateTime } from "@/lib/fulfillment/work";
import { InlineError } from "../../work/badges";
import { VerificationBadge } from "../badges";
import { Section } from "../DetailPanel";
import { VERIFICATION_RESET_NOTE } from "./EditDialog";
import { useEditScope } from "./scope";
import { FormFields, type FieldSpec } from "./fields";

interface Props {
  recordType: VerifiableType;
  recordId: string;
  /** Left out when the screen's data does not carry the status. */
  status?: string | null;
  lastVerifiedAt?: string | null;
}

type Decision = "verified" | "needs_review";

const FIELDS: FieldSpec<VerificationValues>[] = [
  {
    name: "source_url",
    label: "Evidence link (optional)",
    kind: "url",
    max: 2000,
    wide: true,
    description: "A web address that shows what you checked.",
  },
  { name: "note", label: "Note (optional)", kind: "textarea", max: NOTE_MAX, rows: 2 },
];

const WORDING: Record<Decision, { title: string; confirm: string; done: string }> = {
  verified: {
    title: "Mark as verified",
    confirm: "Confirm: I have checked this",
    done: "Marked as verified.",
  },
  needs_review: {
    title: "Mark as needs review",
    confirm: "Confirm: this needs review",
    done: "Marked as needs review.",
  },
};

/**
 * The only place a record's verification status changes. A person presses a
 * button, may add an evidence link and a note, and confirms. Saving a form
 * never does this, and neither does an agent. Shown to people only.
 */
export function VerificationControl({ recordType, recordId, status, lastVerifiedAt }: Props) {
  const { clientId, canEdit } = useEditScope();
  const [decision, setDecision] = useState<Decision | null>(null);
  const mutation = useFulfillmentMutation(clientId, "set_verification");
  const form = useForm<VerificationValues>({
    resolver: zodResolver(verificationSchema),
    defaultValues: { source_url: "", note: "" },
    mode: "onTouched",
  });

  if (!canEdit) return null;

  const start = (next: Decision) => {
    mutation.reset();
    form.reset({ source_url: "", note: "" });
    setDecision(next);
  };

  const confirm = (values: VerificationValues) => {
    if (!decision || mutation.isPending) return;
    mutation.mutate(
      {
        record_type: recordType,
        record_id: recordId,
        verification_status: decision,
        ...(values.source_url ? { source_url: values.source_url } : {}),
        ...(values.note ? { note: values.note } : {}),
      },
      {
        onSuccess: () => {
          toast.success(WORDING[decision].done);
          setDecision(null);
        },
      },
    );
  };

  const current = status || "needs_review";

  return (
    <Section title="Verification">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {status !== undefined && <VerificationBadge status={status} />}
        <span className="text-xs text-muted-foreground">
          {lastVerifiedAt ? `Last verified ${formatDateTime(lastVerifiedAt)}.` : "Never verified by a person."}
        </span>
      </div>

      {decision === null && status === "verified" && (
        <p className="text-xs text-muted-foreground">{VERIFICATION_RESET_NOTE}</p>
      )}

      {decision === null ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => start("verified")}>
            <BadgeCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {status === "verified" ? "Verify again" : "Mark as verified"}
          </Button>
          {(status === undefined || current !== "needs_review") && (
            <Button type="button" size="sm" variant="outline" onClick={() => start("needs_review")}>
              <CircleHelp className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Needs review
            </Button>
          )}
        </div>
      ) : (
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(confirm)}
            aria-label={WORDING[decision].title}
            className="min-w-0 space-y-3 rounded-md border p-3"
            noValidate
          >
            <p className="text-sm font-medium">{WORDING[decision].title}</p>
            {decision === "verified" && (
              <p className="text-sm text-muted-foreground">
                Only do this when you have checked the record yourself against a real source.
              </p>
            )}
            <FormFields control={form.control} fields={FIELDS} disabled={mutation.isPending} />
            {mutation.isError && <InlineError message={editError(mutation.error).message} />}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" size="sm" disabled={mutation.isPending}>
                {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                {WORDING[decision].confirm}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setDecision(null)} disabled={mutation.isPending}>
                Cancel
              </Button>
            </div>
          </form>
        </Form>
      )}
    </Section>
  );
}
