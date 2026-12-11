import { useMemo, useState } from "react";
import type { LinkedTasksState } from "@/hooks/useLinkedTasks";
import { NOT_RECORDED, formatNumber, groupBy, verificationLabel } from "@/lib/fulfillment/records";
import { deviceLabel, issueTypeLabel } from "@/lib/fulfillment/seo";
import {
  pageAddress,
  pageStatusLabel,
  pageTypeLabel,
  type WebsiteManagementRaw,
  type WebsitePageRow,
} from "@/lib/fulfillment/website";
import { formatDateTime } from "@/lib/fulfillment/work";
import { LinkStateBadge, VerificationBadge } from "../shared/badges";
import { DetailPanel, ExternalAddress, Field, Fields, None, Provenance, Section } from "../shared/DetailPanel";
import { AddButton, EditActions, EditButton, RecordTools } from "../shared/edit/RecordTools";
import { LinkedTasks } from "../shared/LinkedTasks";
import { RecordTable, type Column } from "../shared/RecordTable";
import { optionsPresent } from "@/lib/fulfillment/records";
import { IssueStateBadge, SeverityBadge } from "../seo/badges";
import { WebsitePageForm } from "./WebsitePageForm";

const muted = (text: string) => <span className="text-muted-foreground">{text}</span>;

const COLUMNS: Column<WebsitePageRow>[] = [
  {
    key: "address",
    label: "Page",
    className: "min-w-[14rem] max-w-[24rem]",
    cell: (p) => <span className="break-all">{pageAddress(p)}</span>,
    sort: (p) => p.page_path,
    csv: (p) => pageAddress(p),
  },
  {
    key: "title",
    label: "Title",
    className: "min-w-[12rem] max-w-[20rem]",
    cell: (p) => p.page_title || muted("No title recorded"),
    sort: (p) => p.page_title,
  },
  { key: "type", label: "Type", cell: (p) => pageTypeLabel(p.page_type), sort: (p) => pageTypeLabel(p.page_type) },
  {
    key: "content",
    label: "Content",
    cell: (p) => (p.content_status ? pageStatusLabel(p.content_status) : muted(NOT_RECORDED)),
    sort: (p) => p.content_status,
  },
  {
    key: "index",
    label: "In search index",
    cell: (p) => (p.index_status ? pageStatusLabel(p.index_status) : muted("Not checked")),
    sort: (p) => p.index_status,
  },
  {
    key: "http",
    label: "Response code",
    numeric: true,
    cell: (p) => p.http_status ?? muted("Not checked"),
    sort: (p) => p.http_status,
  },
  {
    key: "words",
    label: "Words",
    numeric: true,
    cell: (p) => (p.word_count === null ? muted("Not counted") : formatNumber(p.word_count)),
    sort: (p) => p.word_count,
  },
  {
    key: "crawled",
    label: "Last crawled",
    cell: (p) => (p.last_crawled_at ? formatDateTime(p.last_crawled_at) : muted("Never")),
    sort: (p) => p.last_crawled_at,
  },
  {
    key: "verification",
    label: "Verification",
    cell: (p) => <VerificationBadge status={p.verification_status} />,
    sort: (p) => verificationLabel(p.verification_status),
  },
];

interface Props {
  data: WebsiteManagementRaw;
  linked: LinkedTasksState;
}

/**
 * The canonical page inventory. The page text itself is never loaded here.
 * People on the team can add a page and correct one; saving changes the
 * record only, never the live website.
 */
export function WebsitePagesTab({ data, linked }: Props) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const lookup = useMemo(
    () => ({
      services: groupBy(data.pageServices, (l) => l.page_id),
      areas: groupBy(data.pageServiceAreas, (l) => l.page_id),
      keywords: groupBy(data.pageKeywords, (l) => l.page_id),
      issues: groupBy(data.pageIssues, (l) => l.page_id),
      serviceName: new Map(data.services.map((s) => [s.id, s.name])),
      areaName: new Map(data.serviceAreas.map((s) => [s.id, s.name])),
    }),
    [data],
  );

  const detail = (page: WebsitePageRow, onClose: () => void) => {
    const services = lookup.services.get(page.id) ?? [];
    const areas = lookup.areas.get(page.id) ?? [];
    const keywords = lookup.keywords.get(page.id) ?? [];
    const issues = lookup.issues.get(page.id) ?? [];
    return (
      <DetailPanel
        eyebrow="Selected page"
        title={page.page_title || pageAddress(page)}
        onClose={onClose}
        badges={<VerificationBadge status={page.verification_status} />}
      >
        <EditActions>
          <EditButton label="Edit page" onClick={() => setEditingId(page.id)} />
        </EditActions>
        <Section title="Page">
          <Fields>
            <Field label="Address" wide>
              {page.url ? <ExternalAddress url={page.url} /> : page.page_path}
            </Field>
            <Field label="Type">{pageTypeLabel(page.page_type)}</Field>
            <Field label="Content">{pageStatusLabel(page.content_status)}</Field>
            <Field label="In search index">{page.index_status ? pageStatusLabel(page.index_status) : "Not checked"}</Field>
            <Field label="Can be indexed">
              {page.is_indexable === null ? "Not checked" : page.is_indexable ? "Yes" : "No"}
            </Field>
            <Field label="Response code">{page.http_status ?? "Not checked"}</Field>
            <Field label="Words">{page.word_count === null ? "Not counted" : formatNumber(page.word_count)}</Field>
            <Field label="Last crawled">{page.last_crawled_at ? formatDateTime(page.last_crawled_at) : "Never"}</Field>
            <Field label="Topic">{page.content_topic || NOT_RECORDED}</Field>
            <Field label="Main heading" wide>
              {page.h1 || NOT_RECORDED}
            </Field>
            <Field label="Search description" wide>
              {page.meta_description || NOT_RECORDED}
            </Field>
            {page.canonical_url && page.canonical_url !== page.url && (
              <Field label="Preferred address" wide>
                <span className="break-all">{page.canonical_url}</span>
              </Field>
            )}
          </Fields>
        </Section>

        <Section title={`Services (${services.length})`}>
          {services.length === 0 ? (
            <None>No services are linked to this page.</None>
          ) : (
            <ul className="space-y-1.5">
              {services.map((link) => (
                <li key={link.ref_id} className="flex flex-wrap items-center gap-1.5 text-sm">
                  <span className="break-words">{lookup.serviceName.get(link.ref_id) ?? NOT_RECORDED}</span>
                  <LinkStateBadge state={link.relation_state} />
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={`Service areas (${areas.length})`}>
          {areas.length === 0 ? (
            <None>No service areas are linked to this page.</None>
          ) : (
            <ul className="space-y-1.5">
              {areas.map((link) => (
                <li key={link.ref_id} className="flex flex-wrap items-center gap-1.5 text-sm">
                  <span className="break-words">{lookup.areaName.get(link.ref_id) ?? NOT_RECORDED}</span>
                  <LinkStateBadge state={link.relation_state} />
                </li>
              ))}
            </ul>
          )}
        </Section>

        {keywords.length > 0 && (
          <Section title={`Keywords aimed at this page (${keywords.length})`}>
            <ul className="space-y-1.5">
              {keywords.map((k) => (
                <li key={k.keyword_id} className="flex flex-wrap items-center gap-1.5 text-sm">
                  <span className="break-words">{k.keyword}</span>
                  <span className="text-xs text-muted-foreground">{deviceLabel(k.device)}</span>
                  <LinkStateBadge state={k.relation_state} />
                </li>
              ))}
            </ul>
          </Section>
        )}

        {issues.length > 0 && (
          <Section title={`Open technical issues (${issues.length})`}>
            <ul className="space-y-1.5">
              {issues.map((i) => (
                <li key={i.issue_id} className="flex flex-wrap items-center gap-1.5 text-sm">
                  <span className="break-words">{issueTypeLabel(i.issue_type)}</span>
                  <SeverityBadge severity={i.seo_severity} />
                  <IssueStateBadge state={i.issue_state} />
                </li>
              ))}
            </ul>
          </Section>
        )}

        <LinkedTasks linked={linked} sourceType="website_page" sourceId={page.id} />
        <Provenance record={page} />
        <RecordTools
          recordType="website_page"
          recordId={page.id}
          status={page.verification_status}
          lastVerifiedAt={page.last_verified_at}
        />
      </DetailPanel>
    );
  };

  const editing = editingId ? data.pages.find((p) => p.id === editingId) : undefined;

  return (
    <>
    <RecordTable
      name="Pages"
      toolbar={<AddButton label="Add page" onClick={() => setAdding(true)} />}
      rows={data.pages}
      getId={(p) => p.id}
      columns={COLUMNS}
      searchText={(p) => `${pageAddress(p)} ${p.page_title ?? ""} ${p.h1 ?? ""}`}
      initialSort={{ key: "address", direction: "asc" }}
      filters={[
        {
          key: "type",
          label: "Filter by page type",
          allLabel: "All page types",
          value: (p) => p.page_type,
          options: optionsPresent(data.pages, (p) => p.page_type, pageTypeLabel),
        },
      ]}
      exportable
      emptyText="No pages have been recorded for this client yet."
      detailLabel="Page details"
      detail={detail}
    />
    {adding && <WebsitePageForm onOpenChange={setAdding} />}
    {editing && (
      <WebsitePageForm
        onOpenChange={(open) => !open && setEditingId(null)}
        page={editing}
        serviceIds={(lookup.services.get(editing.id) ?? []).map((l) => l.ref_id)}
        serviceAreaIds={(lookup.areas.get(editing.id) ?? []).map((l) => l.ref_id)}
      />
    )}
    </>
  );
}
