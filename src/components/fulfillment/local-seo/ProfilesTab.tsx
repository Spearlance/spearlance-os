import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { useSaveGbpProfile, type RecordRefs } from "@/hooks/useLocalSeo";
import { newRecordKey, pageOptions } from "@/lib/fulfillment/localAdsForms";
import {
  BUSINESS_NAME_MAX,
  GBP_STATUSES,
  HOURS_DAYS,
  HOURS_DAY_LABELS,
  MAX_ADDITIONAL_CATEGORIES,
  addressLines,
  gbpStatusLabel,
  hoursRows,
  profileFormDefaults,
  profileFormSchema,
  profileInput,
  type GbpProfile,
  type ProfileFormValues,
} from "@/lib/fulfillment/localSeo";
import { NOT_RECORDED, VERIFICATION_STATUSES, verificationLabel } from "@/lib/fulfillment/records";
import { DetailPanel, ExternalAddress, Field, Fields, None, Provenance, Section } from "../shared/DetailPanel";
import { RecordTable, type Column } from "../shared/RecordTable";
import { VerificationBadge } from "../shared/badges";
import { EmptyCard } from "../shared/states";
import { GbpStatusBadge } from "./badges";
import { CheckListField, FormActions, FormCard, FormGrid, PageLinks, SelectField, TextAreaField, TextField } from "./common";

interface Props {
  clientId: string | undefined;
  profiles: GbpProfile[];
  refs: RecordRefs | undefined;
}

const cityLine = (p: GbpProfile) => [p.city, p.region].filter(Boolean).join(", ");

const COLUMNS: Column<GbpProfile>[] = [
  { key: "name", label: "Business", cell: (p) => p.business_name, sort: (p) => p.business_name, className: "min-w-[12rem]" },
  { key: "city", label: "Location", cell: (p) => cityLine(p) || NOT_RECORDED, sort: cityLine },
  { key: "phone", label: "Phone", cell: (p) => p.phone || NOT_RECORDED, sort: (p) => p.phone },
  {
    key: "category",
    label: "Primary category",
    cell: (p) => p.gbp_primary_category || NOT_RECORDED,
    sort: (p) => p.gbp_primary_category,
  },
  {
    key: "listing",
    label: "Listing state",
    cell: (p) => <GbpStatusBadge status={p.gbp_management_status} />,
    sort: (p) => gbpStatusLabel(p.gbp_management_status ?? "unknown"),
  },
  {
    key: "verification",
    label: "Our record",
    cell: (p) => <VerificationBadge status={p.verification_status} />,
    sort: (p) => verificationLabel(p.verification_status),
  },
];

function AreaNames({ ids, refs }: { ids: string[]; refs: RecordRefs | undefined }) {
  if (ids.length === 0) return <None>None linked</None>;
  const byId = new Map((refs?.areas ?? []).map((a) => [a.id, a]));
  const names = ids.map((id) => byId.get(id)?.name).filter((n): n is string => !!n);
  const unknown = ids.length - names.length;
  return (
    <p className="text-sm">
      {names.join(", ")}
      {unknown > 0 && (
        <span className="text-muted-foreground">
          {names.length ? "; " : ""}
          {unknown} {unknown === 1 ? "area" : "areas"} linked (name not available)
        </span>
      )}
    </p>
  );
}

function ProfileDetail({
  profile,
  refs,
  onEdit,
  onClose,
}: {
  profile: GbpProfile;
  refs: RecordRefs | undefined;
  onEdit: () => void;
  onClose: () => void;
}) {
  const address = addressLines(profile);
  const hours = hoursRows(profile.hours_observed);
  const note = typeof profile.hours_observed?.note === "string" ? profile.hours_observed.note : null;
  const extra = profile.gbp_additional_categories ?? [];
  return (
    <DetailPanel
      eyebrow="Business Profile record"
      title={profile.business_name}
      onClose={onClose}
      badges={
        <>
          <GbpStatusBadge status={profile.gbp_management_status} />
          <VerificationBadge status={profile.verification_status} />
        </>
      }
    >
      <Button size="sm" variant="outline" onClick={onEdit}>
        Edit this record
      </Button>
      <Section title="Listing details">
        <Fields>
          <Field label="Address" wide>
            {address.length ? address.map((line) => <span key={line} className="block">{line}</span>) : NOT_RECORDED}
          </Field>
          <Field label="Phone">{profile.phone || NOT_RECORDED}</Field>
          <Field label="Country">{profile.country || NOT_RECORDED}</Field>
          <Field label="Website" wide>
            <ExternalAddress url={profile.website_url} />
          </Field>
          <Field label="Listing on Google Maps" wide>
            <ExternalAddress url={profile.profile_url} />
          </Field>
          <Field label="Primary category">{profile.gbp_primary_category || NOT_RECORDED}</Field>
          <Field label="Other categories">{extra.length ? extra.join(", ") : NOT_RECORDED}</Field>
        </Fields>
      </Section>
      <Section title="Hours as observed">
        {hours.length === 0 ? (
          <None>No hours recorded.</None>
        ) : (
          <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
            {hours.map((row) => (
              <div key={row.day} className="contents">
                <dt className="text-muted-foreground">{row.day}</dt>
                <dd className="break-words">{row.text}</dd>
              </div>
            ))}
          </dl>
        )}
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </Section>
      <Section title="Service areas">
        <AreaNames ids={profile.service_area_ids ?? []} refs={refs} />
      </Section>
      <Section title="Linked pages">
        <div className="text-sm">
          <PageLinks ids={profile.page_ids ?? []} pages={refs?.pages} />
        </div>
      </Section>
      <Provenance record={profile} />
    </DetailPanel>
  );
}

const statusOptions = GBP_STATUSES.map((value) => ({ value, label: gbpStatusLabel(value) }));
const verificationOptions = VERIFICATION_STATUSES.map((value) => ({ value, label: verificationLabel(value) }));

export function ProfileForm({
  clientId,
  profile,
  refs,
  onDone,
}: {
  clientId: string | undefined;
  profile: GbpProfile | null;
  refs: RecordRefs | undefined;
  onDone: () => void;
}) {
  // Made once per opened form, so pressing Save twice cannot create two profiles.
  const [recordKey] = useState(() => profile?.record_key ?? newRecordKey("gbp-profile"));
  const save = useSaveGbpProfile(clientId);
  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: profileFormDefaults(profile),
    mode: "onTouched",
  });
  const busy = save.isPending;
  const title = profile ? "Edit Business Profile record" : "Add a Business Profile record";

  const submit = (values: ProfileFormValues) => {
    if (!clientId || busy) return;
    save.mutate(profileInput(clientId, recordKey, values, { areas: !!refs, pages: !!refs }), {
      onSuccess: (result) => {
        toast.success(result.created ? "Business Profile record added." : "Business Profile record saved.");
        onDone();
      },
    });
  };

  return (
    <FormCard
      title={title}
      note="This saves what we know about the listing. It does not claim, verify or edit the profile on Google. Leave a box empty to keep what is already recorded."
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit(submit)} aria-label={title} className="min-w-0 space-y-4" noValidate>
          <FormGrid>
            <TextField control={form.control} name="business_name" label="Business name" maxLength={BUSINESS_NAME_MAX} disabled={busy} />
            <TextField control={form.control} name="phone" label="Phone (optional)" maxLength={40} disabled={busy} />
            <TextField control={form.control} name="address_line1" label="Address line 1 (optional)" maxLength={200} disabled={busy} />
            <TextField control={form.control} name="address_line2" label="Address line 2 (optional)" maxLength={200} disabled={busy} />
            <TextField control={form.control} name="city" label="City (optional)" maxLength={120} disabled={busy} />
            <TextField control={form.control} name="region" label="State or region (optional)" maxLength={120} disabled={busy} />
            <TextField control={form.control} name="postal_code" label="Postal code (optional)" maxLength={20} disabled={busy} />
            <TextField
              control={form.control}
              name="country"
              label="Country code (optional)"
              maxLength={2}
              placeholder="US"
              disabled={busy}
            />
            <TextField control={form.control} name="website_url" label="Website shown on the listing (optional)" type="url" disabled={busy} />
            <TextField control={form.control} name="profile_url" label="Google Maps address of the listing (optional)" type="url" disabled={busy} />
            <TextField control={form.control} name="gbp_primary_category" label="Primary category (optional)" maxLength={120} disabled={busy} />
            <TextField control={form.control} name="google_place_id" label="Google place id (optional)" maxLength={300} disabled={busy} />
            <TextAreaField
              control={form.control}
              name="additional_categories"
              label="Other categories (optional)"
              description={`One per line, at most ${MAX_ADDITIONAL_CATEGORIES}.`}
              rows={3}
              disabled={busy}
              className="sm:col-span-2"
            />
            <SelectField
              control={form.control}
              name="gbp_management_status"
              label="Listing state on Google, as observed"
              options={statusOptions}
              emptyLabel="Not stated"
              disabled={busy}
            />
            <SelectField
              control={form.control}
              name="verification_status"
              label="How far this record is checked"
              options={verificationOptions}
              emptyLabel="Not stated"
              disabled={busy}
            />
          </FormGrid>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Hours as shown on the listing (optional)</legend>
            <p className="text-sm text-muted-foreground">For example 07:00-17:00, or closed.</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {HOURS_DAYS.map((day) => (
                <TextField
                  key={day}
                  control={form.control}
                  name={`hours_${day}`}
                  label={HOURS_DAY_LABELS[day]}
                  maxLength={300}
                  disabled={busy}
                />
              ))}
            </div>
          </fieldset>

          {refs ? (
            <FormGrid>
              <CheckListField
                control={form.control}
                name="service_area_ids"
                label="Service areas"
                options={refs.areas.map((a) => ({ value: a.id, label: a.region ? `${a.name}, ${a.region}` : a.name }))}
                emptyText="No service areas are recorded for this client."
                disabled={busy}
              />
              <CheckListField
                control={form.control}
                name="page_ids"
                label="Linked pages"
                options={pageOptions(refs.pages)}
                emptyText="No pages are recorded for this client."
                disabled={busy}
              />
            </FormGrid>
          ) : (
            <p className="text-sm text-muted-foreground">
              Service areas and pages could not be listed, so links cannot be changed here. Existing links are kept.
            </p>
          )}

          <FormActions
            saveLabel={profile ? "Save record" : "Add record"}
            pending={busy}
            error={save.isError ? save.error : null}
            onCancel={onDone}
          />
        </form>
      </Form>
    </FormCard>
  );
}

export function ProfilesTab({ clientId, profiles, refs }: Props) {
  const [editing, setEditing] = useState<GbpProfile | "new" | null>(null);

  return (
    <div className="space-y-4">
      {editing ? (
        <ProfileForm
          key={editing === "new" ? "new" : editing.id}
          clientId={clientId}
          profile={editing === "new" ? null : editing}
          refs={refs}
          onDone={() => setEditing(null)}
        />
      ) : (
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Add a Business Profile record
        </Button>
      )}
      {profiles.length === 0 ? (
        <EmptyCard>
          No Business Profile is recorded for this client yet. A profile's name, address, phone, categories, hours and
          listing state will appear here once a person adds it or a collector records it. Live collection from Google
          is not connected yet.
        </EmptyCard>
      ) : (
        <RecordTable
          name="Business Profiles"
          rows={profiles}
          getId={(p) => p.id}
          columns={COLUMNS}
          emptyText="No Business Profile is recorded."
          detailLabel="Business Profile details"
          detail={(profile, onClose) => (
            <ProfileDetail profile={profile} refs={refs} onClose={onClose} onEdit={() => setEditing(profile)} />
          )}
        />
      )}
    </div>
  );
}
