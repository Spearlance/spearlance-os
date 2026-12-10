import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Form } from "@/components/ui/form";
import { useSaveAdsAccount } from "@/hooks/useGoogleAds";
import {
  ACCESS_STATES,
  accessStateLabel,
  accountFormDefaults,
  accountFormSchema,
  accountInput,
  customerIdLabel,
  type AccountFormValues,
  type AdsAccount,
} from "@/lib/fulfillment/googleAds";
import { NOTE_MAX } from "@/lib/fulfillment/localAdsForms";
import { NOT_RECORDED } from "@/lib/fulfillment/records";
import { Field, Fields, Provenance } from "../shared/DetailPanel";
import { VerificationBadge } from "../shared/badges";
import { EmptyCard } from "../shared/states";
import { FormActions, FormCard, FormGrid, SelectField, TextAreaField, TextField } from "../local-seo/common";
import { AccessStateBadge } from "./badges";

const accessOptions = ACCESS_STATES.map((value) => ({ value, label: accessStateLabel(value) }));

export function AccountForm({
  clientId,
  account,
  onDone,
}: {
  clientId: string | undefined;
  account: AdsAccount | null;
  onDone: () => void;
}) {
  const save = useSaveAdsAccount(clientId);
  const form = useForm<AccountFormValues>({
    resolver: zodResolver(accountFormSchema),
    defaultValues: accountFormDefaults(account),
    mode: "onTouched",
  });
  const busy = save.isPending;
  const title = account ? "Edit Google Ads account record" : "Add a Google Ads account record";

  const submit = (values: AccountFormValues) => {
    if (!clientId || busy) return;
    save.mutate(accountInput(clientId, values), {
      onSuccess: (result) => {
        toast.success(result.created ? "Account record added." : "Account record saved.");
        onDone();
      },
    });
  };

  return (
    <FormCard
      title={title}
      note="This saves a record of the account. It connects to nothing, and there is no box for a password, token or key: never enter one. Leave a box empty to keep what is already recorded."
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit(submit)} aria-label={title} className="min-w-0 space-y-4" noValidate>
          <FormGrid>
            <TextField
              control={form.control}
              name="customer_id"
              label="Customer id"
              description={account ? "The customer id identifies the account and cannot be changed here." : "Ten digits, for example 123-456-7890."}
              placeholder="123-456-7890"
              maxLength={12}
              readOnly={!!account}
              disabled={busy}
            />
            <TextField control={form.control} name="account_name" label="Account name" maxLength={200} disabled={busy} />
            <SelectField
              control={form.control}
              name="access_state"
              label="Access Spearlance has"
              description="What a person has confirmed. Saving this does not request or grant access."
              options={accessOptions}
              emptyLabel="Not stated"
              disabled={busy}
            />
            <TextField
              control={form.control}
              name="manager_customer_id"
              label="Manager account customer id (optional)"
              placeholder="123-456-7890"
              maxLength={12}
              disabled={busy}
            />
            <TextField control={form.control} name="currency_code" label="Currency (optional)" placeholder="USD" maxLength={3} disabled={busy} />
            <TextField control={form.control} name="time_zone" label="Time zone (optional)" placeholder="America/New_York" maxLength={64} disabled={busy} />
          </FormGrid>
          <TextAreaField control={form.control} name="notes" label="Notes (optional)" rows={3} maxLength={NOTE_MAX} disabled={busy} />
          <FormActions saveLabel={account ? "Save record" : "Add record"} pending={busy} error={save.isError ? save.error : null} onCancel={onDone} />
        </form>
      </Form>
    </FormCard>
  );
}

export function AccountTab({ clientId, accounts }: { clientId: string | undefined; accounts: AdsAccount[] }) {
  const [editing, setEditing] = useState<AdsAccount | "new" | null>(null);

  return (
    <div className="space-y-4">
      {editing ? (
        <AccountForm
          key={editing === "new" ? "new" : editing.id}
          clientId={clientId}
          account={editing === "new" ? null : editing}
          onDone={() => setEditing(null)}
        />
      ) : (
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Add an account record
        </Button>
      )}
      {accounts.length === 0 ? (
        <EmptyCard>
          No Google Ads account is recorded for this client yet. The account's customer id, name, currency, time zone
          and the access Spearlance has will appear here once a person adds it. Live collection from Google Ads is not
          connected yet.
        </EmptyCard>
      ) : (
        <ul aria-label="Google Ads accounts" className="grid gap-4 lg:grid-cols-2">
          {accounts.map((account) => (
            <li key={account.id}>
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-2">
                      <CardTitle className="break-words text-base">{account.account_name}</CardTitle>
                      <div className="flex flex-wrap gap-1.5">
                        <AccessStateBadge state={account.access_state} />
                        <VerificationBadge status={account.verification_status} />
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setEditing(account)}
                      aria-label={`Edit the record for ${account.account_name}`}
                    >
                      Edit
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-6">
                  <Fields>
                    <Field label="Customer id">{customerIdLabel(account.customer_id)}</Field>
                    <Field label="Manager account">
                      {account.manager_customer_id ? customerIdLabel(account.manager_customer_id) : NOT_RECORDED}
                    </Field>
                    <Field label="Currency">{account.currency_code || NOT_RECORDED}</Field>
                    <Field label="Time zone">{account.time_zone || NOT_RECORDED}</Field>
                    {account.notes && (
                      <Field label="Notes" wide>
                        <span className="whitespace-pre-wrap">{account.notes}</span>
                      </Field>
                    )}
                  </Fields>
                  <p className="text-xs text-muted-foreground">
                    The access state is what a person recorded. It is not a live check of the account.
                  </p>
                  <Provenance record={account} />
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
