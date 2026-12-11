import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Loader2, Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  useCancelAdsChange,
  useDecideAdsChange,
  useProposeAdsChange,
  useRecordAdsChangeApplied,
} from "@/hooks/useGoogleAds";
import {
  CHANGE_STATES,
  CHANGE_TYPES,
  appliedFormSchema,
  appliedInput,
  canCancelChange,
  canDecideChange,
  canRecordApplied,
  changeRows,
  changeStateLabel,
  changeTypeLabel,
  decisionInput,
  proposalFormDefaults,
  proposalFormSchema,
  proposalInput,
  proposerLabel,
  type AdsAccount,
  type AdsCampaign,
  type AdsChangeProposal,
  type AppliedFormValues,
  type ProposalFormValues,
} from "@/lib/fulfillment/googleAds";
import { NOTE_MAX, newRecordKey, withoutEmpty } from "@/lib/fulfillment/localAdsForms";
import { todayISO } from "@/lib/fulfillment/modules";
import { ALL, formatDate } from "@/lib/fulfillment/records";
import { formatDateTime, fulfillmentErrorMessage } from "@/lib/fulfillment/work";
import { cn } from "@/lib/utils";
import { ExternalAddress, Field, Fields } from "../shared/DetailPanel";
import { EmptyCard } from "../shared/states";
import { InlineError } from "../work/badges";
import {
  CheckListField,
  FormActions,
  FormCard,
  FormGrid,
  SelectField,
  TextAreaField,
  TextField,
  selectClass,
} from "../local-seo/common";
import { AffectsSpendBadge, ChangeStateBadge } from "./badges";

interface Props {
  clientId: string | undefined;
  proposals: AdsChangeProposal[];
  accounts: AdsAccount[];
  campaigns: AdsCampaign[];
  /** Whether the signed-in person may approve, reject or record a change as applied. The server checks again. */
  canDecide: boolean;
}

const NOT_APPLIED =
  "Approving does not change anything in Google Ads. A person makes the change in Google Ads and then records it here.";

const typeOptions = [
  { value: "", label: "Choose a kind of change" },
  ...CHANGE_TYPES.map((value) => ({ value, label: changeTypeLabel(value) })),
];

export function ProposalForm({
  clientId,
  accounts,
  campaigns,
  onDone,
}: {
  clientId: string | undefined;
  accounts: AdsAccount[];
  campaigns: AdsCampaign[];
  onDone: () => void;
}) {
  // Made once per opened form, so pressing Save twice cannot create two proposals.
  const [recordKey] = useState(() => newRecordKey("ads-change"));
  const propose = useProposeAdsChange(clientId);
  const form = useForm<ProposalFormValues>({
    resolver: zodResolver(proposalFormSchema),
    defaultValues: proposalFormDefaults(accounts),
    mode: "onTouched",
  });
  const busy = propose.isPending;
  const accountId = form.watch("account_id");
  const title = "Propose a change";

  const submit = (values: ProposalFormValues) => {
    if (!clientId || busy) return;
    propose.mutate(proposalInput(clientId, recordKey, values), {
      onSuccess: (result) => {
        toast.success(result.created ? "Change proposed. Nothing was changed in Google Ads." : "This proposal already exists. Nothing was changed.");
        onDone();
      },
    });
  };

  return (
    <FormCard
      title={title}
      note="A proposal asks a person to decide. It changes nothing in Google Ads. A proposal cannot be edited after it is saved; withdraw it and propose again instead."
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit(submit)} aria-label={title} className="min-w-0 space-y-4" noValidate>
          <FormGrid>
            <SelectField
              control={form.control}
              name="account_id"
              label="Account"
              options={[{ value: "", label: "Choose an account" }, ...accounts.map((a) => ({ value: a.id, label: a.account_name }))]}
              disabled={busy}
            />
            <SelectField control={form.control} name="ads_change_type" label="Kind of change" options={typeOptions} disabled={busy} />
          </FormGrid>
          <TextField
            control={form.control}
            name="title"
            label="Title"
            description="One line a person can scan."
            maxLength={200}
            disabled={busy}
          />
          <TextAreaField
            control={form.control}
            name="rationale"
            label="Why"
            description="The reason, with the figures it rests on."
            rows={4}
            maxLength={4000}
            disabled={busy}
          />
          <FormGrid>
            <TextAreaField
              control={form.control}
              name="before"
              label="As it is now (optional)"
              description='One setting per line, written as "setting: value". For example daily_budget: 40'
              rows={4}
              placeholder="daily_budget: 40"
              disabled={busy}
            />
            <TextAreaField
              control={form.control}
              name="after"
              label="As proposed"
              description='The same settings with their new values. For example daily_budget: 55'
              rows={4}
              placeholder="daily_budget: 55"
              disabled={busy}
            />
          </FormGrid>
          <CheckListField
            control={form.control}
            name="campaign_ids"
            label="Campaigns affected (optional)"
            options={campaigns.filter((c) => c.account_id === accountId).map((c) => ({ value: c.id, label: c.campaign_name }))}
            emptyText={accountId ? "No campaigns are recorded for this account." : "Choose an account to list its campaigns."}
            disabled={busy}
          />
          <FormField
            control={form.control}
            name="affects_spend"
            render={({ field }) => (
              <FormItem className="flex items-start gap-2 space-y-0">
                <FormControl>
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 shrink-0 accent-primary"
                    checked={field.value}
                    onChange={(e) => field.onChange(e.target.checked)}
                    onBlur={field.onBlur}
                    disabled={busy}
                  />
                </FormControl>
                <div className="min-w-0 space-y-1">
                  <FormLabel>This change can raise or start spend</FormLabel>
                  <FormDescription>
                    Budget, bidding and most other changes are flagged automatically. Ticking this adds the flag; it can
                    never remove it.
                  </FormDescription>
                </div>
              </FormItem>
            )}
          />
          <FormActions saveLabel="Propose change" pending={busy} error={propose.isError ? propose.error : null} onCancel={onDone} />
        </form>
      </Form>
    </FormCard>
  );
}

/** What a person fills in after making an approved change in Google Ads themselves. */
function AppliedForm({
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  pending: boolean;
  error: unknown;
  onSubmit: (values: AppliedFormValues) => void;
  onCancel: () => void;
}) {
  const form = useForm<AppliedFormValues>({
    resolver: zodResolver(appliedFormSchema),
    defaultValues: { completion_date: todayISO(), evidence_notes: "", evidence_url: "" },
    mode: "onTouched",
  });
  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        aria-label="Record that this change was applied"
        className="min-w-0 space-y-4 rounded-md border bg-muted/30 p-3"
        noValidate
      >
        <p className="text-sm">
          Use this after you have made the change in Google Ads yourself. It only records that fact; it does not change
          anything in Google Ads.
        </p>
        <FormGrid>
          <TextField control={form.control} name="completion_date" label="Date the change was made" type="date" disabled={pending} />
          <TextField control={form.control} name="evidence_url" label="Link that shows it (optional)" type="url" placeholder="https://" disabled={pending} />
        </FormGrid>
        <TextAreaField
          control={form.control}
          name="evidence_notes"
          label="What was changed, and what shows it"
          description="At least 10 characters."
          rows={3}
          maxLength={4000}
          disabled={pending}
        />
        <FormActions saveLabel="Record as applied" pending={pending} error={error} onCancel={onCancel} />
      </form>
    </Form>
  );
}

type Asking = "approve" | "reject" | "cancel" | "applied" | null;

function ProposalCard({
  clientId,
  proposal,
  accountName,
  campaignNames,
  canDecide,
}: {
  clientId: string | undefined;
  proposal: AdsChangeProposal;
  accountName: string | undefined;
  campaignNames: string[];
  canDecide: boolean;
}) {
  const noteId = useId();
  const confirmId = useId();
  const headingId = useId();
  const decide = useDecideAdsChange(clientId);
  const cancel = useCancelAdsChange(clientId);
  const applied = useRecordAdsChangeApplied(clientId);
  const [asking, setAsking] = useState<Asking>(null);
  const [note, setNote] = useState("");
  const [confirmSpend, setConfirmSpend] = useState(false);

  const busy = decide.isPending || cancel.isPending || applied.isPending;
  const rows = changeRows(proposal.ads_change_before, proposal.ads_change_after);
  const spend = proposal.requires_spend_approval;

  const open = (next: Asking) => {
    decide.reset();
    cancel.reset();
    applied.reset();
    setNote("");
    setConfirmSpend(false);
    setAsking(next);
  };
  const close = () => open(null);

  const confirmDecision = (approve: boolean) => {
    if (!clientId || busy) return;
    decide.mutate(decisionInput(clientId, proposal.id, approve, note, confirmSpend), {
      onSuccess: (result) => {
        toast.success(
          !result.changed
            ? "Nothing needed to change."
            : approve
              ? "Change approved. Nothing was changed in Google Ads."
              : "Change rejected.",
        );
        setAsking(null);
      },
    });
  };

  const confirmCancel = () => {
    if (!clientId || busy) return;
    cancel.mutate(
      { client_id: clientId, proposal_id: proposal.id, ...withoutEmpty({ note }) },
      {
        onSuccess: () => {
          toast.success("Proposal withdrawn.");
          setAsking(null);
        },
      },
    );
  };

  const recordApplied = (values: AppliedFormValues) => {
    if (!clientId || busy) return;
    applied.mutate(appliedInput(clientId, proposal.id, values), {
      onSuccess: () => {
        toast.success("Recorded as applied. Nothing was changed in Google Ads from here.");
        setAsking(null);
      },
    });
  };

  const decisionError = decide.isError ? decide.error : cancel.isError ? cancel.error : null;
  const showDecide = canDecide && canDecideChange(proposal.state);
  const showApplied = canDecide && canRecordApplied(proposal.state);
  const showCancel = canCancelChange(proposal.state);

  return (
    <li>
      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="space-y-2">
            <h3 id={headingId} className="break-words text-base font-semibold leading-snug">
              {proposal.title}
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <ChangeStateBadge state={proposal.state} />
              {spend && <AffectsSpendBadge />}
              <span className="text-sm text-muted-foreground">
                {changeTypeLabel(proposal.ads_change_type)}
                {accountName ? ` · ${accountName}` : ""} · Proposed {formatDateTime(proposal.created_at)}
                {proposal.proposed_by_kind ? ` by ${proposerLabel(proposal.proposed_by_kind).toLowerCase()}` : ""}
              </span>
            </div>
          </div>

          {rows.length > 0 && (
            <div className="min-w-0 overflow-x-auto rounded-md border">
              <table className="w-full text-sm" aria-label={`What would change: ${proposal.title}`}>
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                    <th scope="col" className="px-3 py-2 font-medium">Setting</th>
                    <th scope="col" className="px-3 py-2 font-medium">Now</th>
                    <th scope="col" className="w-6 px-0 py-2" aria-hidden="true" />
                    <th scope="col" className="px-3 py-2 font-medium">Proposed</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.field} className="border-b last:border-0 align-top">
                      <th scope="row" className="px-3 py-2 text-left font-medium">{row.label}</th>
                      <td className="break-words px-3 py-2 text-muted-foreground">{row.before}</td>
                      <td className="px-0 py-2" aria-hidden="true">
                        <ArrowRight className="mt-0.5 h-4 w-4 text-muted-foreground" />
                      </td>
                      <td className={cn("break-words px-3 py-2", row.changed && "font-semibold")}>
                        {row.after}
                        {!row.changed && <span className="font-normal text-muted-foreground"> (unchanged)</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <Fields>
            {proposal.rationale && (
              <Field label="Why" wide>
                <span className="whitespace-pre-wrap">{proposal.rationale}</span>
              </Field>
            )}
            {campaignNames.length > 0 && (
              <Field label="Campaigns affected" wide>
                {campaignNames.join(", ")}
              </Field>
            )}
            {proposal.decided_at && (
              <Field label={proposal.state === "rejected" ? "Rejected" : "Decided"}>{formatDateTime(proposal.decided_at)}</Field>
            )}
            {proposal.spend_confirmed && <Field label="Spend">Confirmed by the approver</Field>}
            {proposal.decision_note && (
              <Field label="Decision note" wide>
                {proposal.decision_note}
              </Field>
            )}
            {proposal.state === "applied" && (
              <>
                <Field label="Change made on">{formatDate(proposal.completion_date)}</Field>
                <Field label="Evidence link">
                  <ExternalAddress url={proposal.evidence_url} />
                </Field>
                <Field label="What was changed" wide>
                  <span className="whitespace-pre-wrap">{proposal.evidence_notes}</span>
                </Field>
              </>
            )}
            {proposal.cancelled_at && <Field label="Withdrawn">{formatDateTime(proposal.cancelled_at)}</Field>}
          </Fields>

          {proposal.state === "approved" && (
            <p className="text-sm text-muted-foreground">
              Approved, but nothing has been changed in Google Ads from here. A person makes the change in Google Ads,
              then records it below.
            </p>
          )}
          {proposal.state === "applied" && (
            <p className="text-xs text-muted-foreground">A person made this change in Google Ads and recorded it here.</p>
          )}

          {asking === null && (showDecide || showApplied || showCancel) && (
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby={headingId}>
              {showDecide && (
                <>
                  <Button size="sm" onClick={() => open("approve")} disabled={busy}>
                    Approve
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => open("reject")} disabled={busy}>
                    Reject
                  </Button>
                </>
              )}
              {showApplied && (
                <Button size="sm" onClick={() => open("applied")} disabled={busy}>
                  Mark as applied
                </Button>
              )}
              {showCancel && (
                <Button size="sm" variant="ghost" onClick={() => open("cancel")} disabled={busy}>
                  Withdraw
                </Button>
              )}
            </div>
          )}
          {asking === null && canDecideChange(proposal.state) && !canDecide && (
            <p className="text-sm text-muted-foreground">Only an admin or account manager can approve or reject this change.</p>
          )}

          {(asking === "approve" || asking === "reject" || asking === "cancel") && (
            <div className="space-y-3 rounded-md border bg-muted/30 p-3">
              <p className="text-sm">
                {asking === "approve"
                  ? NOT_APPLIED
                  : asking === "reject"
                    ? "Rejecting records that this change should not be made."
                    : "Withdrawing closes this proposal without a decision. It changes nothing in Google Ads."}
              </p>
              {asking === "approve" && spend && (
                <div className="flex items-start gap-2 rounded-md border border-red-300 bg-background p-2 dark:border-red-800">
                  <input
                    id={confirmId}
                    type="checkbox"
                    className="mt-1 h-4 w-4 shrink-0 accent-primary"
                    checked={confirmSpend}
                    onChange={(e) => setConfirmSpend(e.target.checked)}
                    disabled={busy}
                  />
                  <Label htmlFor={confirmId} className="leading-snug">
                    I confirm that this change can raise or start spend, and I approve that spend.
                  </Label>
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor={noteId}>Note (optional)</Label>
                <Textarea id={noteId} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={NOTE_MAX} disabled={busy} />
              </div>
              {!!decisionError && <InlineError message={fulfillmentErrorMessage(decisionError)} />}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant={asking === "approve" ? "default" : "destructive"}
                  onClick={() => (asking === "cancel" ? confirmCancel() : confirmDecision(asking === "approve"))}
                  disabled={busy}
                >
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  {asking === "approve" ? "Yes, approve" : asking === "reject" ? "Yes, reject" : "Yes, withdraw"}
                </Button>
                <Button size="sm" variant="outline" onClick={close} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {asking === "applied" && (
            <AppliedForm pending={busy} error={applied.isError ? applied.error : null} onSubmit={recordApplied} onCancel={close} />
          )}
        </CardContent>
      </Card>
    </li>
  );
}

export function ProposalsTab({ clientId, proposals, accounts, campaigns, canDecide }: Props) {
  const filterId = useId();
  const [filter, setFilter] = useState<string>(ALL);
  const [adding, setAdding] = useState(false);

  const accountNames = new Map(accounts.map((a) => [a.id, a.account_name]));
  const campaignNames = new Map(campaigns.map((c) => [c.id, c.campaign_name]));
  const counts = new Map<string, number>();
  for (const p of proposals) counts.set(p.state, (counts.get(p.state) ?? 0) + 1);
  const visible = filter === ALL ? proposals : proposals.filter((p) => p.state === filter);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{NOT_APPLIED}</p>
      {adding ? (
        <ProposalForm clientId={clientId} accounts={accounts} campaigns={campaigns} onDone={() => setAdding(false)} />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={() => setAdding(true)} disabled={accounts.length === 0}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Propose a change
          </Button>
          {accounts.length === 0 && (
            <span className="text-sm text-muted-foreground">Add an account record first; a change belongs to an account.</span>
          )}
          {proposals.length > 0 && (
            <div className="flex items-center gap-2 sm:ml-auto">
              <Label htmlFor={filterId} className="whitespace-nowrap">
                Show
              </Label>
              <select id={filterId} value={filter} onChange={(e) => setFilter(e.target.value)} className={`${selectClass} h-9 w-64 py-1`}>
                <option value={ALL}>All changes ({proposals.length})</option>
                {CHANGE_STATES.map((state) => (
                  <option key={state} value={state}>
                    {changeStateLabel(state)} ({counts.get(state) ?? 0})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {proposals.length === 0 ? (
        <EmptyCard>
          No changes have been proposed for this client yet. Each proposed change will appear here with what it is now,
          what is proposed, why, and whether it affects spend, for a person to approve or reject. Nothing is changed in
          Google Ads from here, and live collection is not connected yet.
        </EmptyCard>
      ) : visible.length === 0 ? (
        <EmptyCard>No changes are in this state right now.</EmptyCard>
      ) : (
        <ul aria-label="Proposed changes" className="space-y-3">
          {visible.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              clientId={clientId}
              proposal={proposal}
              accountName={accountNames.get(proposal.account_id)}
              campaignNames={(proposal.campaign_ids ?? []).map((id) => campaignNames.get(id)).filter((n): n is string => !!n)}
              canDecide={canDecide}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
