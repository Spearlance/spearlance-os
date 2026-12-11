import { useState } from "react";
import { z } from "zod";
import { useLinkOptions } from "@/hooks/useFulfillmentEdits";
import {
  CONTENT_STATUSES,
  INDEX_STATUSES,
  LINK_SET_NOTE,
  PAGE_TYPES,
  changedValues,
  expectedVersion,
  filledValues,
  idList,
  optionalText,
  optionalUrl,
  options,
  requiredUrl,
} from "@/lib/fulfillment/edits";
import { PAGE_TYPE_LABELS, type WebsitePageRow } from "@/lib/fulfillment/website";
import { EditDialog } from "../shared/edit/EditDialog";
import { useEditScope } from "../shared/edit/scope";
import type { FieldSpec } from "../shared/edit/fields";

const fieldsSchema = {
  url: requiredUrl,
  page_type: z.string(),
  page_title: optionalText(500),
  h1: optionalText(500),
  content_status: z.string(),
  index_status: z.string(),
  canonical_url: optionalUrl,
  content_topic: optionalText(500),
  notes: optionalText(8000),
  service_ids: idList(50, "services"),
  service_area_ids: idList(50, "service areas"),
};
const addSchema = z.object(fieldsSchema);
/** A page found by a crawl may have no full address yet, so an edit does not demand one. */
const editSchema = z.object({ ...fieldsSchema, url: optionalUrl });
type Values = z.infer<typeof addSchema>;

interface Props {
  /** Mount the form only while it is open. */
  onOpenChange: (open: boolean) => void;
  /** The page to edit. Left out to add a page. */
  page?: WebsitePageRow;
  /** Ids of the services and service areas linked to the page now. */
  serviceIds?: string[];
  serviceAreaIds?: string[];
}

/** Adds a page to the inventory or corrects one. It changes the record only, never the live website. */
export function WebsitePageForm({ onOpenChange, page, serviceIds = [], serviceAreaIds = [] }: Props) {
  const { clientId } = useEditScope();
  const links = useLinkOptions(clientId);

  // The page as it was when the form was opened. Changes are measured against this, and the save is refused
  // if the page has changed since, so a change made by someone else in the meantime is never overwritten.
  const [opened] = useState(page);
  const [initial] = useState<Values>(() => ({
    url: page?.url ?? "",
    page_type: page?.page_type ?? "",
    page_title: page?.page_title ?? "",
    h1: page?.h1 ?? "",
    content_status: page?.content_status ?? "",
    index_status: page?.index_status ?? "",
    canonical_url: page?.canonical_url ?? "",
    content_topic: page?.content_topic ?? "",
    notes: "",
    service_ids: serviceIds,
    service_area_ids: serviceAreaIds,
  }));

  const fields: FieldSpec<Values>[] = [
    {
      name: "url",
      label: "Page address",
      kind: "url",
      max: 2000,
      wide: true,
      description: page ? "If you correct the address, the old one is kept as a former address of this page." : undefined,
    },
    { name: "page_title", label: "Title", kind: "text", max: 500, wide: true },
    { name: "h1", label: "Main heading", kind: "text", max: 500, wide: true },
    { name: "page_type", label: "Page type", kind: "select", options: options(PAGE_TYPES, PAGE_TYPE_LABELS), emptyLabel: "Not set" },
    {
      name: "content_status",
      label: "Content",
      kind: "select",
      options: options(CONTENT_STATUSES),
      emptyLabel: "Not set",
      description: "\"Archived\" retires the page record. Nothing is deleted.",
    },
    { name: "index_status", label: "In search index", kind: "select", options: options(INDEX_STATUSES), emptyLabel: "Not set" },
    { name: "content_topic", label: "Topic", kind: "text", max: 500 },
    { name: "canonical_url", label: "Preferred address", kind: "url", max: 2000, wide: true },
    {
      name: "notes",
      label: page ? "Replace the staff note" : "Staff note",
      kind: "textarea",
      max: 8000,
      description: page
        ? "Not shown to the client. Leave empty to keep the note the page has now."
        : "Not shown to the client.",
    },
    {
      name: "service_ids",
      label: "Services this page is about",
      kind: "multi",
      options: (links.data?.services ?? []).map((s) => ({ value: s.id, label: s.name })),
      emptyText: links.isLoading ? "Loading services" : "No services are recorded for this client.",
      description: LINK_SET_NOTE,
    },
    {
      name: "service_area_ids",
      label: "Service areas this page is about",
      kind: "multi",
      options: (links.data?.serviceAreas ?? []).map((s) => ({ value: s.id, label: s.name })),
      emptyText: links.isLoading ? "Loading service areas" : "No service areas are recorded for this client.",
      description: LINK_SET_NOTE,
    },
  ];

  const toInput = (values: Values) => {
    if (!opened) return filledValues(values);
    const changes = changedValues(initial, values);
    // An enum cannot be cleared, and an empty note means "keep the note".
    for (const key of ["page_type", "content_status", "index_status", "notes", "url"] as const) {
      if (changes[key] === "") delete changes[key];
    }
    if (Object.keys(changes).length === 0) return null;
    return { page_id: opened.id, ...changes, ...expectedVersion(opened.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={page ? "Edit page" : "Add page"}
      description="This changes the page record only. It does not change the live website, and it does not mark the page as verified."
      operation="save_website_page"
      schema={page ? editSchema : addSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved={page ? "Page saved." : "Page added. It needs review until someone verifies it."}
      submitLabel={page ? "Save changes" : "Add page"}
    />
  );
}
