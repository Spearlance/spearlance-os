import { useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  COVERAGE_DESCRIPTIONS,
  NOT_RECORDED,
  PAGE_RELATION_LABELS,
  formatDate,
  humanize,
  orNotRecorded,
  type BuyerQuestionMapModel,
  type QuestionNode,
} from "@/lib/fulfillment/buyerQuestionMap";
import { EditActions, EditButton, RecordTools } from "../shared/edit/RecordTools";
import { CoverageBadge, RelationStateBadge, evidenceLabel } from "./badges";
import { AnswerCoverageForm, BuyerQuestionForm } from "./BuyerQuestionForms";

interface Props {
  model: BuyerQuestionMapModel;
  question: QuestionNode | null;
  /** True when the selected question is not in the current filtered list. */
  hiddenByFilters?: boolean;
  onClose: () => void;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 min-w-0">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

const pageStatus = (httpStatus: number | null, indexStatus: string | null, contentStatus: string | null) =>
  [
    `HTTP ${httpStatus ?? NOT_RECORDED.toLowerCase()}`,
    `Index: ${indexStatus ? humanize(indexStatus) : NOT_RECORDED.toLowerCase()}`,
    `Content: ${contentStatus ? humanize(contentStatus) : NOT_RECORDED.toLowerCase()}`,
  ].join(" · ");

/**
 * Detail for one question, used beside the map and the table alike. People on
 * the team can correct the question, record how well the site answers it, and
 * set its verification status from here.
 */
export function BuyerQuestionDetail({ model, question, hiddenByFilters, onClose }: Props) {
  const [form, setForm] = useState<"question" | "coverage" | null>(null);
  const closeForm = (open: boolean) => !open && setForm(null);

  if (!question) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          Select a question to see its evaluation, evidence and linked pages, services and markets.
        </CardContent>
      </Card>
    );
  }

  const q = question;
  const method = q.evaluationMethod
    ? `${q.evaluationMethod}${q.evaluationMethodVersion ? ` (${q.evaluationMethodVersion})` : ""}`
    : NOT_RECORDED;

  return (
    <Card aria-labelledby="bq-detail-title">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-2 min-w-0">
            <p className="text-xs text-muted-foreground">Selected question</p>
            <CardTitle id="bq-detail-title" className="text-base leading-snug break-words">
              {q.text || NOT_RECORDED}
            </CardTitle>
            <CoverageBadge state={q.coverage} />
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={onClose} aria-label="Close details">
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
        {hiddenByFilters && (
          <p className="text-xs text-muted-foreground">This question is hidden by the current filters.</p>
        )}
        <EditActions>
          <EditButton label="Edit question" onClick={() => setForm("question")} />
          <EditButton label="Record answer coverage" onClick={() => setForm("coverage")} />
        </EditActions>
        {form === "question" && <BuyerQuestionForm key={q.id} model={model} question={q} onOpenChange={closeForm} />}
        {form === "coverage" && <AnswerCoverageForm key={q.id} question={q} onOpenChange={closeForm} />}
      </CardHeader>
      <CardContent className="grid items-start gap-6 xl:grid-cols-2 2xl:grid-cols-1">
        <Section title="Question">
          <dl className="grid grid-cols-2 gap-3">
            <Field label="Stage">{q.stageLabel}</Field>
            <Field label="Client's stage wording">{orNotRecorded(q.clientStageText)}</Field>
            <Field label="Intent">{humanize(q.intent)}</Field>
            <Field label="Topic">{orNotRecorded(q.topic)}</Field>
            <Field label="Priority">{humanize(q.priority)}</Field>
            <Field label="Status">{humanize(q.status)}</Field>
          </dl>
        </Section>

        <Section title="Latest evaluation">
          <p className="text-sm text-muted-foreground">{COVERAGE_DESCRIPTIONS[q.coverage]}</p>
          <dl className="grid grid-cols-2 gap-3">
            <Field label="Coverage">
              <CoverageBadge state={q.coverage} />
            </Field>
            <Field label="Answer score">{q.answerScore === null ? NOT_RECORDED : `${q.answerScore} of 4`}</Field>
            <Field label="Evaluated on">{formatDate(q.lastEvaluatedAt)}</Field>
            <Field label="Method">{method}</Field>
            <div className="col-span-2">
              <Field label="Rationale">{orNotRecorded(q.evaluationRationale)}</Field>
            </div>
            <div className="col-span-2">
              <Field label="Current answer">{orNotRecorded(q.currentAnswer)}</Field>
            </div>
            <div className="col-span-2">
              <Field label="Recommended answer">{orNotRecorded(q.recommendedAnswer)}</Field>
            </div>
          </dl>
        </Section>

        <Section title="Evidence">
          <dl className="grid grid-cols-2 gap-3">
            <Field label="Strongest evidence type">{q.evidenceType ? evidenceLabel(q.evidenceType) : NOT_RECORDED}</Field>
            <Field label="Evidence records">{q.evidenceCount}</Field>
            <Field label="Last observed">{formatDate(q.lastObservedOn)}</Field>
          </dl>
        </Section>

        <Section title="Provenance">
          <dl className="grid grid-cols-2 gap-3">
            <Field label="Data source">{orNotRecorded(q.dataSource)}</Field>
            <Field label="Verification status">{humanize(q.verificationStatus)}</Field>
            <Field label="Last verified">{formatDate(q.lastVerifiedAt)}</Field>
          </dl>
        </Section>

        <Section title={`Linked pages (${q.pageLinks.length})`}>
          {q.pageLinks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pages are linked to this question.</p>
          ) : (
            <ul className="space-y-2">
              {q.pageLinks.map((link) => {
                const page = model.pageById.get(link.pageId);
                if (!page) return null;
                return (
                  <li
                    key={link.pageId}
                    className={`rounded-md border p-2 space-y-1 ${link.relationState === "proposed" ? "border-dashed" : ""}`}
                  >
                    <p className="text-sm font-medium break-words">{page.title ?? NOT_RECORDED}</p>
                    <p className="text-xs text-muted-foreground break-all">{page.url ?? NOT_RECORDED}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs">{PAGE_RELATION_LABELS[link.relationType]}</span>
                      {page.pageType && <span className="text-xs">{page.pageType.replace(/_/g, " ")}</span>}
                      {link.answerFormat && <span className="text-xs">{link.answerFormat === "faq" ? "FAQ" : link.answerFormat}</span>}
                      {link.answerLocator && <span className="text-xs break-words">{link.answerLocator}</span>}
                      <RelationStateBadge state={link.relationState} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {pageStatus(page.httpStatus, page.indexStatus, page.contentStatus)}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <div className="space-y-6 min-w-0">
          <Section title={`Linked services (${q.serviceLinks.length})`}>
            {q.serviceLinks.length === 0 ? (
              <p className="text-sm text-muted-foreground">No services are linked to this question.</p>
            ) : (
              <ul className="space-y-1.5">
                {q.serviceLinks.map((link) => (
                  <li key={link.serviceId} className="flex flex-wrap items-center gap-1.5 text-sm">
                    <span className="break-words">{model.serviceById.get(link.serviceId)?.name ?? NOT_RECORDED}</span>
                    <RelationStateBadge state={link.relationState} />
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Linked markets (${q.marketLinks.length})`}>
            {q.marketLinks.length === 0 ? (
              <p className="text-sm text-muted-foreground">No markets are linked to this question.</p>
            ) : (
              <ul className="space-y-1.5">
                {q.marketLinks.map((link) => (
                  <li key={link.marketId} className="flex flex-wrap items-center gap-1.5 text-sm">
                    <span className="break-words">{model.marketById.get(link.marketId)?.name ?? NOT_RECORDED}</span>
                    <RelationStateBadge state={link.relationState} />
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <RecordTools
          key={q.id}
          recordType="buyer_question"
          recordId={q.id}
          status={q.verificationStatus}
          lastVerifiedAt={q.lastVerifiedAt}
        />
      </CardContent>
    </Card>
  );
}
