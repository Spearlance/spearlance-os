import { useState } from "react";
import { z } from "zod";
import { useLinkOptions } from "@/hooks/useFulfillmentEdits";
import {
  DEVICES,
  ENGINES,
  KEYWORD_INTENTS,
  KEYWORD_STATUSES,
  LINK_SET_NOTE,
  changedValues,
  expectedVersion,
  filledValues,
  idList,
  optionalText,
  options,
  requiredText,
} from "@/lib/fulfillment/edits";
import {
  DEVICE_LABELS,
  ENGINE_LABELS,
  INTENT_LABELS,
  KEYWORD_STATUS_LABELS,
  type KeywordRow,
  type KeywordView,
} from "@/lib/fulfillment/seo";
import { EditDialog } from "../shared/edit/EditDialog";
import { useEditScope } from "../shared/edit/scope";
import type { FieldSpec } from "../shared/edit/fields";

const LOCALE_MESSAGE = "Use a language and region such as en-US.";
const keywordFields = {
  keyword: requiredText(300, "Enter the keyword."),
  search_engine: z.string(),
  device: z.string(),
  locale: z.string().trim().regex(/^[a-z]{2}(-[A-Z]{2})?$/, LOCALE_MESSAGE),
  target_market: optionalText(120),
  keyword_intent: z.string(),
  status: z.string(),
};
const addKeywordSchema = z.object(keywordFields);
/** An older keyword may carry a locale in another form, so an edit only checks its length (as the server does). */
const editKeywordSchema = z.object({ ...keywordFields, locale: z.string().trim().min(2, LOCALE_MESSAGE).max(20, LOCALE_MESSAGE) });
type KeywordValues = z.infer<typeof addKeywordSchema>;

const KEYWORD_FIELDS: FieldSpec<KeywordValues>[] = [
  { name: "keyword", label: "Keyword", kind: "text", max: 300, wide: true },
  { name: "search_engine", label: "Search engine", kind: "select", options: options(ENGINES, ENGINE_LABELS) },
  { name: "device", label: "Device", kind: "select", options: options(DEVICES, DEVICE_LABELS) },
  {
    name: "target_market",
    label: "Market",
    kind: "text",
    max: 120,
    placeholder: "Concord, NH",
    description: "Leave empty when the keyword is not about one place.",
  },
  { name: "locale", label: "Language and region", kind: "text", max: 20, placeholder: "en-US" },
  { name: "keyword_intent", label: "Intent", kind: "select", options: options(KEYWORD_INTENTS, INTENT_LABELS), emptyLabel: "Not set" },
  {
    name: "status",
    label: "Status",
    kind: "select",
    options: options(KEYWORD_STATUSES, KEYWORD_STATUS_LABELS),
    emptyLabel: "Not set",
    description: "\"Retired\" archives the keyword. Nothing is deleted.",
  },
];

interface KeywordFormProps {
  /** Mount the form only while it is open. */
  onOpenChange: (open: boolean) => void;
  /** The keyword to edit. Left out to add one. */
  keyword?: KeywordRow;
  defaultMarket?: string;
}

/** Adds a keyword or corrects one. Target pages are set in their own form. */
export function KeywordForm({ onOpenChange, keyword, defaultMarket }: KeywordFormProps) {
  // The keyword as it was when the form was opened; changes are measured against it.
  const [opened] = useState(keyword);
  const [initial] = useState<KeywordValues>(() => ({
    keyword: keyword?.keyword ?? "",
    search_engine: keyword?.search_engine ?? "google",
    device: keyword?.device ?? "desktop",
    locale: keyword?.locale ?? "en-US",
    target_market: keyword?.target_market ?? defaultMarket ?? "",
    keyword_intent: keyword?.keyword_intent ?? "",
    status: keyword?.status ?? (defaultMarket ? "tracked" : ""),
  }));

  const toInput = (values: KeywordValues) => {
    if (!opened) return filledValues(values);
    const changes = changedValues(initial, values);
    for (const key of ["keyword_intent", "status"] as const) if (changes[key] === "") delete changes[key];
    if (Object.keys(changes).length === 0) return null;
    return { keyword_id: opened.id, ...changes, ...expectedVersion(opened.updated_at) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit keyword" : "Add keyword"}
      operation={opened ? "update_keyword" : "upsert_keyword"}
      schema={opened ? editKeywordSchema : addKeywordSchema}
      defaultValues={initial}
      fields={KEYWORD_FIELDS}
      toInput={toInput}
      saved={opened ? "Keyword saved." : "Keyword added. It needs review until someone verifies it."}
      submitLabel={opened ? "Save changes" : "Add keyword"}
    />
  );
}

const MAX_TARGETS = 20;
const targetsSchema = z.object({ page_ids: idList(MAX_TARGETS, "pages") });
type TargetValues = z.infer<typeof targetsSchema>;

/** Chooses the pages meant to rank for one keyword. A person's choice replaces the list and is saved as confirmed. */
export function KeywordTargetPagesForm({ onOpenChange, keyword }: { onOpenChange: (open: boolean) => void; keyword: KeywordView }) {
  const { clientId } = useEditScope();
  const links = useLinkOptions(clientId);
  const [opened] = useState(keyword);
  const [initial] = useState<TargetValues>(() => ({ page_ids: keyword.targets.map((t) => t.pageId) }));

  const fields: FieldSpec<TargetValues>[] = [
    {
      name: "page_ids",
      label: "Target pages",
      kind: "multi",
      options: (links.data?.pages ?? []).map((p) => ({
        value: p.id,
        label: p.page_title ? `${p.page_title} (${p.url ?? p.page_path})` : (p.url ?? p.page_path),
      })),
      emptyText: links.isLoading ? "Loading pages" : "No pages are recorded for this client. Add the page first.",
      description: `Up to ${MAX_TARGETS} pages. ${LINK_SET_NOTE}`,
    },
  ];

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title="Set target pages"
      description={`The pages meant to rank for "${opened.row.keyword}".`}
      operation="set_keyword_target_pages"
      schema={targetsSchema}
      defaultValues={initial}
      fields={fields}
      toInput={(values) =>
        changedValues(initial, values).page_ids === undefined
          ? null
          : { keyword_id: opened.id, page_ids: values.page_ids, ...expectedVersion(opened.row.updated_at) }
      }
      saved="Target pages saved."
      submitLabel="Save target pages"
    />
  );
}
