import { useState } from "react";
import { z } from "zod";
import { useLinkOptions } from "@/hooks/useFulfillmentEdits";
import {
  COVERAGE_LABELS,
  COVERAGE_STATES,
  EVIDENCE_LABELS,
  EVIDENCE_TYPES,
  type BuyerQuestionMapModel,
  type QuestionNode,
} from "@/lib/fulfillment/buyerQuestionMap";
import {
  LINK_SET_NOTE,
  PRIORITIES,
  QUESTION_INTENTS,
  QUESTION_STATUSES,
  changedValues,
  expectedVersion,
  filledValues,
  idList,
  optionalText,
  optionalUrl,
  options,
  requiredText,
} from "@/lib/fulfillment/edits";
import { EditDialog } from "../shared/edit/EditDialog";
import { useEditScope } from "../shared/edit/scope";
import type { FieldSpec } from "../shared/edit/fields";

const questionSchema = z
  .object({
    question_text: requiredText(1000, "Write the question."),
    stage_key: z.string(),
    intent: z.string(),
    topic: optionalText(200),
    priority: z.string(),
    status: z.string(),
    client_stage_text: optionalText(200),
    evidence_type: z.string(),
    evidence_note: optionalText(2000),
    evidence_source_url: optionalUrl,
    service_ids: idList(50, "services"),
    service_area_ids: idList(50, "markets"),
    page_ids: idList(50, "pages"),
  })
  .refine((v) => v.evidence_type !== "" || (v.evidence_note === "" && v.evidence_source_url === ""), {
    path: ["evidence_type"],
    message: "Choose the kind of evidence, or clear the evidence note and link.",
  });
type QuestionValues = z.infer<typeof questionSchema>;

interface QuestionFormProps {
  /** Mount the form only while it is open. */
  onOpenChange: (open: boolean) => void;
  model: BuyerQuestionMapModel | null;
  /** The question to edit. Left out to add one. */
  question?: QuestionNode;
}

/** Adds a buyer question or corrects one, and can add one piece of evidence that buyers really ask it. */
export function BuyerQuestionForm({ onOpenChange, model, question }: QuestionFormProps) {
  const { clientId } = useEditScope();
  const links = useLinkOptions(clientId);
  // The question as it was when the form was opened; changes are measured against it.
  const [opened] = useState(question);
  const [initial] = useState<QuestionValues>(() => ({
    question_text: question?.text ?? "",
    stage_key: question?.stageKey ?? "",
    intent: question?.intent ?? "",
    topic: question?.topic ?? "",
    priority: question?.priority ?? "",
    status: question?.status ?? "",
    client_stage_text: question?.clientStageText ?? "",
    evidence_type: "",
    evidence_note: "",
    evidence_source_url: "",
    service_ids: question?.serviceLinks.map((l) => l.serviceId) ?? [],
    service_area_ids: question?.marketLinks.map((l) => l.marketId) ?? [],
    page_ids: question?.pageLinks.map((l) => l.pageId) ?? [],
  }));

  const loading = links.isLoading;
  const fields: FieldSpec<QuestionValues>[] = [
    { name: "question_text", label: "Question", kind: "textarea", max: 1000, rows: 2 },
    {
      name: "stage_key",
      label: "Stage of the buyer's journey",
      kind: "select",
      options: (model?.stages ?? []).map((s) => ({ value: s.key, label: s.label })),
      emptyLabel: "Not set",
    },
    { name: "client_stage_text", label: "Client's own name for the stage", kind: "text", max: 200 },
    { name: "intent", label: "Intent", kind: "select", options: options(QUESTION_INTENTS), emptyLabel: "Not set" },
    { name: "priority", label: "Priority", kind: "select", options: options(PRIORITIES), emptyLabel: "Not set" },
    { name: "topic", label: "Topic", kind: "text", max: 200 },
    ...(opened
      ? [
          {
            name: "status",
            label: "Status",
            kind: "select",
            options: options(QUESTION_STATUSES),
            emptyLabel: "Not set",
            description: "\"Archived\" retires the question. Nothing is deleted.",
          } satisfies FieldSpec<QuestionValues>,
        ]
      : []),
    {
      name: "evidence_type",
      label: "Add evidence that buyers ask this",
      kind: "select",
      options: options(EVIDENCE_TYPES, EVIDENCE_LABELS),
      emptyLabel: "No new evidence",
      wide: true,
      description: "Heard: from a real buyer. Searched: from search data. Community: link to a question someone asked in a public discussion. Inferred: a reasoned guess.",
    },
    { name: "evidence_note", label: "Evidence note", kind: "textarea", max: 2000, rows: 2 },
    { name: "evidence_source_url", label: "Evidence link", kind: "url", max: 2000, wide: true },
    {
      name: "page_ids",
      label: "Pages that may answer it",
      kind: "multi",
      options: (links.data?.pages ?? []).map((p) => ({
        value: p.id,
        label: p.page_title ? `${p.page_title} (${p.url ?? p.page_path})` : (p.url ?? p.page_path),
      })),
      emptyText: loading ? "Loading pages" : "No pages are recorded for this client.",
      description: LINK_SET_NOTE,
    },
    {
      name: "service_ids",
      label: "Services the question is about",
      kind: "multi",
      options: (links.data?.services ?? []).map((s) => ({ value: s.id, label: s.name })),
      emptyText: loading ? "Loading services" : "No services are recorded for this client.",
      description: LINK_SET_NOTE,
    },
    {
      name: "service_area_ids",
      label: "Markets the question is about",
      kind: "multi",
      options: (links.data?.serviceAreas ?? []).map((s) => ({ value: s.id, label: s.name })),
      emptyText: loading ? "Loading markets" : "No markets are recorded for this client.",
      description: LINK_SET_NOTE,
    },
  ];

  const toInput = (values: QuestionValues) => {
    if (!opened) return filledValues(values);
    const changes = changedValues(initial, values);
    // A choice cannot be cleared, and empty evidence fields mean "no new evidence".
    for (const key of ["stage_key", "intent", "priority", "status", "evidence_type", "evidence_note", "evidence_source_url"] as const) {
      if (changes[key] === "") delete changes[key];
    }
    if (Object.keys(changes).length === 0) return null;
    return { question_id: opened.id, ...changes, ...expectedVersion(opened.updatedAt) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit buyer question" : "Add buyer question"}
      operation="save_buyer_question"
      schema={questionSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved={opened ? "Question saved." : "Question added. It needs review until someone verifies it."}
      submitLabel={opened ? "Save changes" : "Add question"}
    />
  );
}

const coverageSchema = z
  .object({
    coverage: z.enum(COVERAGE_STATES),
    answer_score: z.string(),
    answer_page_id: z.string(),
    rationale: optionalText(4000),
    current_answer: optionalText(8000),
    recommended_answer: optionalText(8000),
    method: optionalText(120),
    verified: z.boolean(),
  })
  .refine((v) => !v.verified || !["partial", "adequate"].includes(v.coverage) || v.answer_page_id !== "", {
    path: ["answer_page_id"],
    message: "To confirm that the site answers the question, choose the page that answers it.",
  });
type CoverageValues = z.infer<typeof coverageSchema>;

const SCORES = ["0", "1", "2", "3", "4"].map((value) => ({ value, label: `${value} of 4` }));

/** Records a new judgement of how well the site answers one question. Earlier judgements are kept. */
export function AnswerCoverageForm({ onOpenChange, question }: { onOpenChange: (open: boolean) => void; question: QuestionNode }) {
  const { clientId } = useEditScope();
  const links = useLinkOptions(clientId);
  const [opened] = useState(question);
  const [initial] = useState<CoverageValues>(() => ({
    coverage: question.coverage,
    answer_score: question.answerScore === null ? "" : String(question.answerScore),
    answer_page_id: "",
    rationale: question.evaluationRationale ?? "",
    current_answer: question.currentAnswer ?? "",
    recommended_answer: question.recommendedAnswer ?? "",
    method: "",
    verified: false,
  }));

  const fields: FieldSpec<CoverageValues>[] = [
    { name: "coverage", label: "Coverage", kind: "select", options: options(COVERAGE_STATES, COVERAGE_LABELS) },
    { name: "answer_score", label: "Answer score", kind: "select", options: SCORES, emptyLabel: "No score" },
    {
      name: "answer_page_id",
      label: "Page that answers (or should answer) it",
      kind: "select",
      wide: true,
      options: (links.data?.pages ?? []).map((p) => ({
        value: p.id,
        label: p.page_title ? `${p.page_title} (${p.url ?? p.page_path})` : (p.url ?? p.page_path),
      })),
      emptyLabel: links.isLoading ? "Loading pages" : "No page chosen",
    },
    { name: "rationale", label: "Why you judged it this way", kind: "textarea", max: 4000 },
    { name: "current_answer", label: "What the site says today", kind: "textarea", max: 8000 },
    { name: "recommended_answer", label: "Recommended answer", kind: "textarea", max: 8000 },
    { name: "method", label: "How the judgement was made", kind: "text", max: 120, wide: true, placeholder: "Read the page myself" },
    {
      name: "verified",
      label: "I checked this myself. Record this evaluation as verified.",
      kind: "checkbox",
      description: "Leave this unticked to record the evaluation as needing review.",
    },
  ];

  const toInput = (values: CoverageValues) => ({
    question_id: opened.id,
    coverage: values.coverage,
    ...(values.answer_score !== "" ? { answer_score: Number(values.answer_score) } : {}),
    ...(values.answer_page_id ? { answer_page_id: values.answer_page_id } : {}),
    ...filledValues({
      rationale: values.rationale,
      current_answer: values.current_answer,
      recommended_answer: values.recommended_answer,
      method: values.method,
    }),
    ...(values.verified ? { verified: true } : {}),
  });

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title="Record answer coverage"
      description="This adds a new evaluation of how well the site answers the question. Earlier evaluations are kept."
      operation="set_answer_coverage"
      schema={coverageSchema}
      defaultValues={initial}
      fields={fields}
      toInput={toInput}
      saved="Evaluation recorded."
      submitLabel="Record evaluation"
    />
  );
}
