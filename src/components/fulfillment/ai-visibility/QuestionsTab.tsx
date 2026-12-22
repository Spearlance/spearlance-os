import { useState } from "react";
import { Check, Minus, X } from "lucide-react";
import { useObservationDetail, useQuestionObservations } from "@/hooks/useAiVisibility";
import {
  hasCitationData,
  PROMINENCE_LABELS,
  RESPONSE_STATUS_LABELS,
  SENTIMENT_LABELS,
  platformLabel,
  type AiLatestResult,
  type AiObservation,
  type AiTrackedQuestion,
} from "@/lib/fulfillment/aiVisibility";
import { formatDate } from "@/lib/fulfillment/records";
import { Button } from "@/components/ui/button";
import { VerificationBadge, TonePill } from "../shared/badges";
import { DetailPanel, ExternalAddress, Field, Fields, None, Section } from "../shared/DetailPanel";
import { RecordTable, type Column } from "../shared/RecordTable";
import { EmptyCard } from "../shared/states";

interface Range {
  from: string;
  to: string;
}

/** One platform's latest result as a short phrase: the words carry the meaning, the icon only supports them. */
export function ResultCell({ result }: { result: AiLatestResult | undefined }) {
  if (!result) return <span className="text-muted-foreground">No check yet</span>;
  if (result.response_status !== "ok") {
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
        {RESPONSE_STATUS_LABELS[result.response_status]}
      </span>
    );
  }
  return result.client_mention ? (
    <span className="inline-flex items-center gap-1 text-emerald-800 dark:text-emerald-300">
      <Check className="h-3.5 w-3.5" aria-hidden="true" />
      Named{result.brand_position ? ` (position ${result.brand_position})` : ""}
      {result.cited_in_answer ? ", cited" : ""}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <X className="h-3.5 w-3.5" aria-hidden="true" />
      Not named{result.cited_in_answer ? ", cited" : ""}
    </span>
  );
}

export function ObservationDetail({ clientId, observation }: { clientId: string | undefined; observation: AiObservation }) {
  const supportsCitations = hasCitationData(observation);
  const detail = useObservationDetail(clientId, observation.id, supportsCitations);
  return (
    <div className="space-y-3 rounded-md border p-3" data-testid="observation-detail">
      <p className="text-xs text-muted-foreground">
        {platformLabel(observation.ai_platform)} ({observation.ai_model}), {formatDate(observation.snapshot_date)}
      </p>
      {observation.ai_response ? (
        <p className="whitespace-pre-wrap break-words text-sm">{observation.ai_response}</p>
      ) : (
        <None>No answer text was recorded.</None>
      )}
      {detail.isLoading ? (
        <p className="text-sm text-muted-foreground" aria-busy="true">Loading the brands and links…</p>
      ) : detail.isError || !detail.data ? (
        <p className="text-sm text-destructive" role="alert">The brands and links could not be loaded.</p>
      ) : (
        <>
          <div>
            <p className="text-xs font-medium">Brands the answer named</p>
            {detail.data.mentions.length === 0 ? (
              <None>None recorded.</None>
            ) : (
              <ul className="mt-1 space-y-0.5 text-sm">
                {detail.data.mentions.map((m) => (
                  <li key={m.id}>
                    {m.mentioned_name}
                    <span className="text-muted-foreground">
                      {" "}
                      ({m.client_mention ? "the client" : m.competitor_id ? "a tracked competitor" : "another brand"}
                      {m.mention_position ? `, position ${m.mention_position}` : ""}
                      {m.is_recommendation ? ", recommended" : ""})
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="text-xs font-medium">Links the answer cited</p>
            {!supportsCitations ? (
              <None>The Duda import does not include cited page URLs.</None>
            ) : detail.data.citations.length === 0 ? (
              <None>None recorded.</None>
            ) : (
              <ul className="mt-1 space-y-0.5 text-sm">
                {detail.data.citations.map((c) => (
                  <li key={c.id} className="break-words">
                    <ExternalAddress url={c.cited_url} label={c.cited_title ?? c.cited_domain} />
                    <span className="text-muted-foreground">
                      {" "}
                      ({c.client_citation ? "the client's own page" : c.competitor_id ? "a tracked competitor" : "another site"})
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function QuestionDetail({
  clientId,
  question,
  range,
  onClose,
}: {
  clientId: string | undefined;
  question: AiTrackedQuestion;
  range: Range;
  onClose: () => void;
}) {
  const observations = useQuestionObservations(clientId, question.id, range);
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <DetailPanel
      eyebrow="Selected question"
      title={question.prompt_text}
      closeLabel="Close question details"
      onClose={onClose}
      badges={
        <>
          <TonePill tone={question.status === "active" ? "green" : "neutral"}>{question.status}</TonePill>
          <VerificationBadge status={question.verification_status} />
        </>
      }
    >
      <Section title="Latest result on each platform">
        {question.latest.length === 0 ? (
          <None>No check of this question is recorded yet.</None>
        ) : (
          <Fields>
            {question.latest.map((l) => (
              <Field key={`${l.ai_platform}:${l.ai_model}`} label={platformLabel(l.ai_platform)}>
                <ResultCell result={l} /> <span className="text-xs text-muted-foreground">on {formatDate(l.snapshot_date)}</span>
              </Field>
            ))}
          </Fields>
        )}
      </Section>
      <Section title="Checks in the selected period">
        {observations.isLoading ? (
          <p className="text-sm text-muted-foreground" aria-busy="true">Loading the checks…</p>
        ) : observations.isError ? (
          <p className="text-sm text-destructive" role="alert">The checks could not be loaded.</p>
        ) : (observations.data ?? []).length === 0 ? (
          <None>No checks of this question in this period.</None>
        ) : (
          <ul className="space-y-2">
            {(observations.data ?? []).map((o) => (
              <li key={o.id} className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="tabular-nums">{formatDate(o.snapshot_date)}</span>
                  <span>{platformLabel(o.ai_platform)}</span>
                  <span className="text-muted-foreground">
                    {o.response_status !== "ok"
                      ? RESPONSE_STATUS_LABELS[o.response_status]
                      : [
                          o.client_mention ? "named" : "not named",
                          o.prominence ? PROMINENCE_LABELS[o.prominence] : null,
                          o.sentiment ? SENTIMENT_LABELS[o.sentiment] : null,
                          hasCitationData(o) ? `${o.client_citation_count} of ${o.total_citation_count} links the client's` : "citation data unavailable",
                        ]
                          .filter(Boolean)
                          .join(", ")}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setOpenId(openId === o.id ? null : o.id)}
                    aria-expanded={openId === o.id}
                    aria-label={`${openId === o.id ? "Hide" : "Show"} the answer and links for ${platformLabel(o.ai_platform)} on ${o.snapshot_date}`}
                  >
                    {openId === o.id ? "Hide answer" : "Show answer"}
                  </Button>
                </div>
                {openId === o.id && <ObservationDetail clientId={clientId} observation={o} />}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </DetailPanel>
  );
}

/** Each tracked question with its latest result per platform; a row opens the checks and cited links. */
export function QuestionsTab({ clientId, questions, range }: { clientId: string | undefined; questions: AiTrackedQuestion[]; range: Range }) {
  if (questions.length === 0) {
    return (
      <EmptyCard>
        No questions are tracked for this client yet. A tracked question is something a buyer might ask an AI assistant.
        It is added through the Fulfillment API; this screen only shows records.
      </EmptyCard>
    );
  }
  const platforms = Array.from(new Set(questions.flatMap((q) => q.latest.map((l) => l.ai_platform)))).sort();
  const columns: Column<AiTrackedQuestion>[] = [
    { key: "question", label: "Question", cell: (q) => q.prompt_text, sort: (q) => q.prompt_text, className: "min-w-[16rem]" },
    ...platforms.map(
      (p): Column<AiTrackedQuestion> => ({
        key: `p-${p}`,
        label: platformLabel(p),
        cell: (q) => <ResultCell result={q.latest.find((l) => l.ai_platform === p)} />,
        sort: (q) => {
          const l = q.latest.find((x) => x.ai_platform === p);
          return l ? (l.response_status !== "ok" ? 0 : l.client_mention ? 2 : 1) : null;
        },
        csv: (q) => {
          const l = q.latest.find((x) => x.ai_platform === p);
          return l ? (l.response_status !== "ok" ? RESPONSE_STATUS_LABELS[l.response_status] : l.client_mention ? "Named" : "Not named") : "No check yet";
        },
      }),
    ),
    { key: "checks", label: "Checks", cell: (q) => q.observation_count, sort: (q) => q.observation_count, numeric: true },
  ];
  return (
    <RecordTable
      name="AI visibility questions"
      rows={questions}
      getId={(q) => q.id}
      columns={columns}
      searchText={(q) => q.prompt_text}
      searchLabel="Search tracked questions"
      exportable
      initialSort={{ key: "question", direction: "asc" }}
      emptyText="No tracked question matches."
      detailLabel="Question details"
      detail={(q, onClose) => <QuestionDetail clientId={clientId} question={q} range={range} onClose={onClose} />}
    />
  );
}
