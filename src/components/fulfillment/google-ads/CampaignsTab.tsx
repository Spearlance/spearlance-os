import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { useSaveAdsCampaign } from "@/hooks/useGoogleAds";
import type { RecordRefs } from "@/hooks/useLocalSeo";
import {
  CAMPAIGN_STATUSES,
  CAMPAIGN_TYPES,
  NO_VALUE,
  campaignFormDefaults,
  campaignFormSchema,
  campaignInput,
  campaignStatusLabel,
  campaignTypeLabel,
  formatCost,
  type AdsAccount,
  type AdsCampaign,
  type CampaignFormValues,
} from "@/lib/fulfillment/googleAds";
import { toNumber, pageOptions } from "@/lib/fulfillment/localAdsForms";
import { NOT_RECORDED, formatDate } from "@/lib/fulfillment/records";
import { DetailPanel, Field, Fields, Provenance, Section } from "../shared/DetailPanel";
import { RecordTable, type Column, type TableFilter } from "../shared/RecordTable";
import { VerificationBadge } from "../shared/badges";
import { EmptyCard } from "../shared/states";
import { CheckListField, FormActions, FormCard, FormGrid, PageLinks, SelectField, TextField } from "../local-seo/common";
import { CampaignStatusBadge } from "./badges";

interface Props {
  clientId: string | undefined;
  campaigns: AdsCampaign[];
  accounts: AdsAccount[];
  refs: RecordRefs | undefined;
}

const typeOptions = CAMPAIGN_TYPES.map((value) => ({ value, label: campaignTypeLabel(value) }));
const statusOptions = CAMPAIGN_STATUSES.map((value) => ({ value, label: campaignStatusLabel(value) }));

const budgetText = (c: AdsCampaign, fallbackCurrency: string | null | undefined) => {
  const amount = toNumber(c.campaign_daily_budget);
  return amount === null ? NO_VALUE : formatCost(amount, c.budget_currency ?? fallbackCurrency);
};

export function CampaignForm({
  clientId,
  campaign,
  accounts,
  refs,
  onDone,
}: {
  clientId: string | undefined;
  campaign: AdsCampaign | null;
  accounts: AdsAccount[];
  refs: RecordRefs | undefined;
  onDone: () => void;
}) {
  const save = useSaveAdsCampaign(clientId);
  const form = useForm<CampaignFormValues>({
    resolver: zodResolver(campaignFormSchema),
    defaultValues: campaignFormDefaults(campaign, accounts),
    mode: "onTouched",
  });
  const busy = save.isPending;
  const title = campaign ? "Edit campaign record" : "Add a campaign record";

  const submit = (values: CampaignFormValues) => {
    if (!clientId || busy) return;
    save.mutate(campaignInput(clientId, values, !!refs), {
      onSuccess: (result) => {
        toast.success(result.created ? "Campaign record added." : "Campaign record saved.");
        onDone();
      },
    });
  };

  return (
    <FormCard
      title={title}
      note="Status, budget and bidding here are what was seen in Google Ads, not settings. Saving changes nothing in Google Ads. To ask for a change, use Proposed changes. Leave a box empty to keep what is already recorded."
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit(submit)} aria-label={title} className="min-w-0 space-y-4" noValidate>
          <FormGrid>
            <SelectField
              control={form.control}
              name="account_id"
              label="Account"
              options={[{ value: "", label: "Choose an account" }, ...accounts.map((a) => ({ value: a.id, label: a.account_name }))]}
              disabled={busy || !!campaign}
            />
            <TextField
              control={form.control}
              name="google_ads_campaign_id"
              label="Campaign id from Google Ads"
              description={campaign ? "The campaign id identifies the campaign and cannot be changed here." : "Digits only."}
              maxLength={20}
              readOnly={!!campaign}
              disabled={busy}
            />
            <TextField control={form.control} name="campaign_name" label="Campaign name" maxLength={300} disabled={busy} className="sm:col-span-2" />
            <SelectField control={form.control} name="google_ads_campaign_type" label="Type" options={typeOptions} emptyLabel="Not stated" disabled={busy} />
            <SelectField
              control={form.control}
              name="google_ads_campaign_status"
              label="Status as observed"
              options={statusOptions}
              emptyLabel="Not stated"
              disabled={busy}
            />
            <TextField
              control={form.control}
              name="campaign_daily_budget"
              label="Daily budget as observed (optional)"
              description="In currency units: 40 means 40.00."
              placeholder="40.00"
              disabled={busy}
            />
            <TextField
              control={form.control}
              name="budget_currency"
              label="Budget currency (optional)"
              description="Left empty, the account's currency is used."
              placeholder="USD"
              maxLength={3}
              disabled={busy}
            />
            <TextField
              control={form.control}
              name="campaign_bid_strategy"
              label="Bid strategy as observed (optional)"
              maxLength={120}
              disabled={busy}
              className="sm:col-span-2"
            />
            <TextField control={form.control} name="start_date" label="Start date (optional)" type="date" disabled={busy} />
            <TextField control={form.control} name="end_date" label="End date (optional)" type="date" disabled={busy} />
          </FormGrid>
          {refs ? (
            <CheckListField
              control={form.control}
              name="landing_page_ids"
              label="Landing pages"
              options={pageOptions(refs.pages)}
              emptyText="No pages are recorded for this client."
              disabled={busy}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Pages could not be listed, so landing pages cannot be changed here. Existing links are kept.
            </p>
          )}
          <FormActions saveLabel={campaign ? "Save record" : "Add record"} pending={busy} error={save.isError ? save.error : null} onCancel={onDone} />
        </form>
      </Form>
    </FormCard>
  );
}

export function CampaignsTab({ clientId, campaigns, accounts, refs }: Props) {
  const [editing, setEditing] = useState<AdsCampaign | "new" | null>(null);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const currencyOf = (c: AdsCampaign) => accountById.get(c.account_id)?.currency_code;

  const columns: Column<AdsCampaign>[] = [
    { key: "name", label: "Campaign", cell: (c) => c.campaign_name, sort: (c) => c.campaign_name, className: "min-w-[12rem]" },
    {
      key: "type",
      label: "Type",
      cell: (c) => (c.google_ads_campaign_type ? campaignTypeLabel(c.google_ads_campaign_type) : NOT_RECORDED),
      sort: (c) => c.google_ads_campaign_type,
    },
    {
      key: "status",
      label: "Status",
      cell: (c) => <CampaignStatusBadge status={c.google_ads_campaign_status} />,
      sort: (c) => c.google_ads_campaign_status,
    },
    {
      key: "budget",
      label: "Daily budget",
      numeric: true,
      cell: (c) => budgetText(c, currencyOf(c)),
      sort: (c) => toNumber(c.campaign_daily_budget),
    },
    {
      key: "bidding",
      label: "Bid strategy",
      cell: (c) => c.campaign_bid_strategy || NOT_RECORDED,
      sort: (c) => c.campaign_bid_strategy,
    },
    {
      key: "pages",
      label: "Landing pages",
      cell: (c) => <PageLinks ids={c.landing_page_ids ?? []} pages={refs?.pages} />,
      csv: (c) => (c.landing_page_ids ?? []).length,
      className: "max-w-[16rem]",
    },
  ];

  const filters: TableFilter<AdsCampaign>[] = [
    {
      key: "status",
      label: "Filter by status",
      allLabel: "All statuses",
      value: (c) => c.google_ads_campaign_status,
      options: statusOptions,
    },
  ];

  return (
    <div className="space-y-4">
      {editing ? (
        <CampaignForm
          key={editing === "new" ? "new" : editing.id}
          clientId={clientId}
          campaign={editing === "new" ? null : editing}
          accounts={accounts}
          refs={refs}
          onDone={() => setEditing(null)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={() => setEditing("new")} disabled={accounts.length === 0}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Add a campaign record
          </Button>
          {accounts.length === 0 && (
            <span className="text-sm text-muted-foreground">Add an account record first; a campaign belongs to an account.</span>
          )}
        </div>
      )}
      {campaigns.length === 0 ? (
        <EmptyCard>
          No campaigns are recorded for this client yet. Each campaign will appear here with its type, status, daily
          budget, bid strategy and landing pages, as last observed. Live collection from Google Ads is not connected
          yet.
        </EmptyCard>
      ) : (
        <>
          <RecordTable
            name="Campaigns"
            rows={campaigns}
            getId={(c) => c.id}
            columns={columns}
            searchText={(c) => `${c.campaign_name} ${c.google_ads_campaign_id}`}
            filters={filters}
            initialSort={{ key: "name", direction: "asc" }}
            exportable
            emptyText="No campaigns are recorded."
            detailLabel="Campaign details"
            detail={(campaign, onClose) => (
              <DetailPanel
                eyebrow="Campaign record"
                title={campaign.campaign_name}
                onClose={onClose}
                badges={
                  <>
                    <CampaignStatusBadge status={campaign.google_ads_campaign_status} />
                    <VerificationBadge status={campaign.verification_status} />
                  </>
                }
              >
                <Button size="sm" variant="outline" onClick={() => setEditing(campaign)}>
                  Edit this record
                </Button>
                <Section title="As last observed">
                  <Fields>
                    <Field label="Account">{accountById.get(campaign.account_id)?.account_name ?? NOT_RECORDED}</Field>
                    <Field label="Campaign id">{campaign.google_ads_campaign_id}</Field>
                    <Field label="Type">
                      {campaign.google_ads_campaign_type ? campaignTypeLabel(campaign.google_ads_campaign_type) : NOT_RECORDED}
                    </Field>
                    <Field label="Daily budget">{budgetText(campaign, currencyOf(campaign))}</Field>
                    <Field label="Bid strategy" wide>
                      {campaign.campaign_bid_strategy || NOT_RECORDED}
                    </Field>
                    <Field label="Start date">{formatDate(campaign.start_date)}</Field>
                    <Field label="End date">{formatDate(campaign.end_date)}</Field>
                  </Fields>
                </Section>
                <Section title="Landing pages">
                  <div className="text-sm">
                    <PageLinks ids={campaign.landing_page_ids ?? []} pages={refs?.pages} />
                  </div>
                </Section>
                <Provenance record={campaign} />
              </DetailPanel>
            )}
          />
          <p className="text-xs text-muted-foreground">
            Status, budget and bid strategy are as last observed, not a live reading of Google Ads.
          </p>
        </>
      )}
    </div>
  );
}
