import { useState, type ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useForm, type DefaultValues, type FieldValues } from "react-hook-form";
import { toast } from "sonner";
import type { ZodType } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { fulfillmentClientQueryKey, useFulfillmentMutation } from "@/hooks/useFulfillmentEdits";
import { editError } from "@/lib/fulfillment/edits";
import { InlineError } from "../../work/badges";
import { useEditScope } from "./scope";
import { FormFields, type FieldSpec } from "./fields";

export interface EditDialogProps<V extends FieldValues> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** For example "Edit page" or "Add keyword". */
  title: string;
  description?: ReactNode;
  /** The Fulfillment API operation the form saves through. */
  operation: string;
  schema: ZodType<V>;
  defaultValues: V;
  fields: FieldSpec<V>[];
  /**
   * Turns the form into the operation's input (without the client, which is
   * added here). Return null when there is nothing to save.
   */
  toInput: (values: V) => Record<string, unknown> | null;
  /** Shown as a toast after a save. */
  saved: string;
  /** A short warning above the fields. */
  caution?: ReactNode;
  submitLabel?: string;
  /** For records that are not verified (for example a permission), where the verification note would mislead. */
  hideVerificationNote?: boolean;
}

/** Shown in every edit dialog: what saving does to a verified record. */
export const VERIFICATION_RESET_NOTE =
  "If this record is verified and you change what it says, it goes back to needs review. Changes to internal notes and bookkeeping do not.";

export const NOTHING_TO_SAVE = "Nothing has been changed yet, so there is nothing to save.";

function EditForm<V extends FieldValues>({
  onOpenChange,
  title,
  operation,
  schema,
  defaultValues,
  fields,
  toInput,
  saved,
  caution,
  submitLabel = "Save",
}: EditDialogProps<V>) {
  const { clientId } = useEditScope();
  const queryClient = useQueryClient();
  const mutation = useFulfillmentMutation(clientId, operation);
  const [nothing, setNothing] = useState(false);
  const [reloading, setReloading] = useState(false);
  const form = useForm<V>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues as DefaultValues<V>,
    mode: "onTouched",
  });

  const failure = mutation.isError ? editError(mutation.error) : null;
  const busy = mutation.isPending || reloading;

  const save = (values: V) => {
    if (busy) return;
    const input = toInput(values);
    if (!input) {
      setNothing(true);
      return;
    }
    setNothing(false);
    mutation.mutate(input, {
      onSuccess: () => {
        toast.success(saved);
        onOpenChange(false);
      },
    });
  };

  // The record changed underneath the form: fetch the latest and close, so the next edit starts from it.
  const reload = async () => {
    setReloading(true);
    try {
      await queryClient.refetchQueries({ queryKey: fulfillmentClientQueryKey(clientId) });
      toast.success("Reloaded. The latest version is on screen. Open it again to make your change.");
      onOpenChange(false);
    } finally {
      setReloading(false);
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(save)} aria-label={title} className="min-w-0 space-y-4" noValidate>
        {caution && (
          <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
            {caution}
          </p>
        )}
        <FormFields control={form.control} fields={fields} disabled={busy} />

        {nothing && !failure && (
          <p role="status" className="text-sm text-muted-foreground">
            {NOTHING_TO_SAVE}
          </p>
        )}
        {failure && (
          <div className="space-y-2">
            <InlineError message={failure.message} />
            {failure.conflict && (
              <Button type="button" variant="outline" size="sm" onClick={reload} disabled={reloading}>
                {reloading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                Reload the latest version
              </Button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={busy}>
            {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            {submitLabel}
          </Button>
          {/* Keeping focus where it is on press stops the field's on-blur check from
              shifting the layout under the pointer, which swallowed the first click. */}
          <Button type="button" size="sm" variant="outline" onMouseDown={(e) => e.preventDefault()} onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            Cancel
          </Button>
        </div>
      </form>
    </Form>
  );
}

/**
 * The one dialog every record form uses: fields from a list, the same limits
 * as the server, save and cancel, the server's own words on a refusal, and a
 * reload when the record changed while the form was open. Saving never marks
 * a record verified (that is a separate, deliberate step), but a change to what
 * a verified record says sends it back to needs review (see VERIFICATION-RULES.md).
 */
export function EditDialog<V extends FieldValues>(props: EditDialogProps<V>) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription>
            {props.description ?? "Saving does not mark the record as verified. Every change is recorded in its history."}{" "}
            {!props.hideVerificationNote && <span data-testid="verification-reset-note">{VERIFICATION_RESET_NOTE}</span>}
          </DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so the form always starts from the record as it is now. */}
        {props.open && <EditForm {...props} />}
      </DialogContent>
    </Dialog>
  );
}
