import { useState } from "react";
import { z } from "zod";
import { useBusinessInfo, type BusinessClientRow, type BusinessLocationRow } from "@/hooks/useFulfillmentEdits";
import { changedValues, expectedVersion, optionalEmail, optionalText, requiredText } from "@/lib/fulfillment/edits";
import { NOT_RECORDED } from "@/lib/fulfillment/records";
import { Field, Fields, None, Section } from "../shared/DetailPanel";
import { EditDialog } from "../shared/edit/EditDialog";
import { useEditScope } from "../shared/edit/scope";
import type { FieldSpec } from "../shared/edit/fields";
import { EditActions, EditButton, RecordTools } from "../shared/edit/RecordTools";
import { ErrorCard, LoadingCard } from "../shared/states";

type Close = (open: boolean) => void;

export const BUSINESS_INFO_CAUTION =
  "The business name, address and phone number appear on listings across the web. Confirm a change with the client before you save it.";

const reason = z
  .string()
  .trim()
  .min(5, "Say why this is changing, in at least 5 characters.")
  .max(500, "Keep the reason to 500 characters or fewer.");
const REASON_FIELD = {
  name: "reason",
  label: "Why is this changing?",
  kind: "textarea",
  max: 500,
  rows: 2,
  description: "Required. It is kept in the history, for example \"Client moved office on 1 March, confirmed by email\".",
} as const;

/* ------------------------------------------------------------------ */
/* The business itself                                                 */
/* ------------------------------------------------------------------ */

const businessSchema = z.object({
  brand_name: optionalText(200),
  legal_name: optionalText(200),
  industry: optionalText(120),
  hq_city: optionalText(120),
  timezone: optionalText(64),
  reason,
});
type BusinessValues = z.infer<typeof businessSchema>;

const BUSINESS_FIELDS: FieldSpec<BusinessValues>[] = [
  { name: "brand_name", label: "Brand name", kind: "text", max: 200 },
  { name: "legal_name", label: "Legal name", kind: "text", max: 200 },
  { name: "industry", label: "Industry", kind: "text", max: 120 },
  { name: "hq_city", label: "Head office city", kind: "text", max: 120 },
  { name: "timezone", label: "Time zone", kind: "text", max: 64, wide: true, placeholder: "America/New_York" },
  REASON_FIELD,
];

export function BusinessDetailsForm({ onOpenChange, client }: { onOpenChange: Close; client: BusinessClientRow }) {
  const [opened] = useState(client);
  const [initial] = useState<BusinessValues>(() => ({
    brand_name: client.brand_name ?? "",
    legal_name: client.legal_name ?? "",
    industry: client.industry ?? "",
    hq_city: client.hq_city ?? "",
    timezone: client.timezone ?? "",
    reason: "",
  }));

  const toInput = (values: BusinessValues) => {
    const { reason: why, ...changes } = changedValues(initial, values);
    if (Object.keys(changes).length === 0) return null;
    return { reason: why ?? values.reason.trim(), ...changes, ...expectedVersion(opened.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title="Edit business details"
      description="Only a person on the team can change business information. The reason is kept with the change."
      operation="update_business_info"
      schema={businessSchema}
      defaultValues={initial}
      fields={BUSINESS_FIELDS}
      toInput={toInput}
      caution={BUSINESS_INFO_CAUTION}
      saved="Business details saved."
      submitLabel="Save changes"
    />
  );
}

/* ------------------------------------------------------------------ */
/* One location                                                        */
/* ------------------------------------------------------------------ */

const locationSchema = z.object({
  location_label: requiredText(120, "Give the location a short name, for example Main office."),
  business_name: optionalText(200),
  phone: optionalText(40),
  email: optionalEmail,
  address_line1: optionalText(200),
  address_line2: optionalText(200),
  city: optionalText(120),
  state: optionalText(60),
  postal_code: optionalText(20),
  country: requiredText(60, "Enter the country, for example US."),
  hours_note: optionalText(500),
  reason,
});
type LocationValues = z.infer<typeof locationSchema>;

const LOCATION_FIELDS: FieldSpec<LocationValues>[] = [
  { name: "location_label", label: "Location name", kind: "text", max: 120 },
  { name: "business_name", label: "Business name at this location", kind: "text", max: 200 },
  { name: "phone", label: "Phone", kind: "text", max: 40 },
  { name: "email", label: "Email", kind: "email", max: 254 },
  { name: "address_line1", label: "Address line 1", kind: "text", max: 200, wide: true },
  { name: "address_line2", label: "Address line 2", kind: "text", max: 200, wide: true },
  { name: "city", label: "City", kind: "text", max: 120 },
  { name: "state", label: "State", kind: "text", max: 60 },
  { name: "postal_code", label: "Postal code", kind: "text", max: 20 },
  { name: "country", label: "Country", kind: "text", max: 60 },
  { name: "hours_note", label: "Note about opening hours", kind: "text", max: 500, wide: true },
  REASON_FIELD,
];

/** Corrects one location, or adds the client's main location when it has none. */
export function LocationForm({ onOpenChange, location }: { onOpenChange: Close; location?: BusinessLocationRow }) {
  const [opened] = useState(location);
  const [initial] = useState<LocationValues>(() => ({
    location_label: location?.label ?? "Main location",
    business_name: location?.business_name ?? "",
    phone: location?.phone ?? "",
    email: location?.email ?? "",
    address_line1: location?.address_line1 ?? "",
    address_line2: location?.address_line2 ?? "",
    city: location?.city ?? "",
    state: location?.state ?? "",
    postal_code: location?.postal_code ?? "",
    country: location?.country ?? "US",
    hours_note: location?.hours_note ?? "",
    reason: "",
  }));

  const toInput = (values: LocationValues) => {
    const why = values.reason.trim();
    if (!opened) {
      // With no location yet, the server creates the main one from what is given.
      const { reason: _r, ...rest } = values;
      const filled = Object.fromEntries(Object.entries(rest).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, v.trim()]));
      return { reason: why, ...filled };
    }
    const { reason: _r, ...changes } = changedValues(initial, values);
    if (Object.keys(changes).length === 0) return null;
    return {
      reason: why,
      location_id: opened.id,
      ...changes,
      ...(opened.updated_at ? { expected_location_updated_at: opened.updated_at } : {}),
    };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit location" : "Add main location"}
      description="Only a person on the team can change business information. The reason is kept with the change."
      operation="update_business_info"
      schema={locationSchema}
      defaultValues={initial}
      fields={LOCATION_FIELDS}
      toInput={toInput}
      caution={BUSINESS_INFO_CAUTION}
      saved={opened ? "Location saved." : "Main location added."}
      submitLabel={opened ? "Save changes" : "Add location"}
    />
  );
}

/* ------------------------------------------------------------------ */
/* The tab                                                             */
/* ------------------------------------------------------------------ */

const shown = (value: string | null | undefined) => value || NOT_RECORDED;

/**
 * The client's name, industry and locations as the team holds them, with a
 * form to correct them. Every change needs a reason and is recorded.
 */
export function BusinessInfoTab() {
  const { clientId } = useEditScope();
  const { data, isLoading, isError, refetch, isFetching } = useBusinessInfo(clientId);
  const [form, setForm] = useState<{ kind: "business" } | { kind: "location"; id: string | null } | null>(null);
  const close: Close = (open) => !open && setForm(null);

  if (isLoading) return <LoadingCard label="Loading business information" />;
  if (isError || !data || !data.client) {
    return <ErrorCard title="Business information could not be loaded." onRetry={() => refetch()} retrying={isFetching} />;
  }

  const { client, locations } = data;
  const editingLocation = form?.kind === "location" && form.id ? locations.find((l) => l.id === form.id) : undefined;

  return (
    <div className="max-w-3xl space-y-6">
      <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
        {BUSINESS_INFO_CAUTION}
      </p>

      <Section title="Business details">
        <Fields>
          <Field label="Account name">{client.name}</Field>
          <Field label="Brand name">{shown(client.brand_name)}</Field>
          <Field label="Legal name">{shown(client.legal_name)}</Field>
          <Field label="Industry">{shown(client.industry)}</Field>
          <Field label="Head office city">{shown(client.hq_city)}</Field>
          <Field label="Time zone">{shown(client.timezone)}</Field>
        </Fields>
        <EditActions>
          <EditButton label="Edit business details" onClick={() => setForm({ kind: "business" })} />
        </EditActions>
      </Section>

      <Section title={`Locations (${locations.length})`}>
        {locations.length === 0 ? (
          <>
            <None>No location has been recorded for this client yet.</None>
            <EditActions>
              <EditButton label="Add main location" onClick={() => setForm({ kind: "location", id: null })} />
            </EditActions>
          </>
        ) : (
          <ul className="space-y-3">
            {locations.map((location) => (
              <li key={location.id} className="min-w-0 space-y-3 rounded-md border p-3">
                <p className="text-sm font-medium">
                  {location.label}
                  {location.is_primary && <span className="ml-1.5 text-xs font-normal text-muted-foreground">Main location</span>}
                </p>
                <Fields>
                  <Field label="Business name">{shown(location.business_name)}</Field>
                  <Field label="Phone">{shown(location.phone)}</Field>
                  <Field label="Email">{shown(location.email)}</Field>
                  <Field label="Country">{shown(location.country)}</Field>
                  <Field label="Address" wide>
                    {[location.address_line1, location.address_line2, location.city, location.state, location.postal_code]
                      .filter(Boolean)
                      .join(", ") || NOT_RECORDED}
                  </Field>
                  <Field label="Note about opening hours" wide>
                    {shown(location.hours_note)}
                  </Field>
                </Fields>
                <EditActions>
                  <EditButton
                    label={`Edit location: ${location.label}`}
                    onClick={() => setForm({ kind: "location", id: location.id })}
                  />
                </EditActions>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {form?.kind === "business" && <BusinessDetailsForm client={client} onOpenChange={close} />}
      {form?.kind === "location" && (form.id === null || editingLocation) && (
        <LocationForm location={editingLocation} onOpenChange={close} />
      )}

      <RecordTools recordType="business_info" recordId={client.id} />
    </div>
  );
}
