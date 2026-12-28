import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useCustomerFitMap } from "@/hooks/useCustomerFitMap";
import type { BuyerQuestionMapModel, QuestionNode } from "@/lib/fulfillment/buyerQuestionMap";
import { brief, buildAnswerPlan, FORMATS, placementFor, type AnswerFormat } from "@/lib/fulfillment/verifiedAnswerPlan";
import { CoverageBadge } from "./badges";

interface Props {
  clientId: string | undefined;
  model: BuyerQuestionMapModel;
  questions: QuestionNode[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function downloadPlan(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "verified-answer-briefs.txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function VerifiedAnswerPlan({ clientId, model, questions, selectedId, onSelect }: Props) {
  const fit = useCustomerFitMap(clientId);
  const [formats, setFormats] = useState<Record<string, AnswerFormat>>({});
  const [filter, setFilter] = useState("All");
  const [limit, setLimit] = useState(25);
  const items = useMemo(() => clientId ? buildAnswerPlan(clientId, model, questions, fit.data ?? []) : [],
    [clientId, model, questions, fit.data]);

  if (fit.isLoading) return <p aria-busy="true">Loading customer fit…</p>;
  if (fit.isError) return (
    <div role="alert" className="space-y-2">
      <p>Customer fit could not be loaded. Briefs are on hold.</p>
      <Button size="sm" variant="outline" onClick={() => fit.refetch()}>Try again</Button>
    </div>
  );

  const shown = items.filter((item) => filter === "All" || filter === (formats[item.question.id] ?? item.format));
  const open = shown.filter((item) => !item.reviewCoverage);
  const exportBriefs = () => downloadPlan([
    "Verified Answer Content Plan • internal review only",
    "Client ID • " + clientId,
    ...open.map((item) => brief(item, model, formats[item.question.id])),
  ].join("\n\n"));

  return (
    <section className="space-y-3 text-sm" aria-label="Verified Answer Content Plan">
      <h3 className="text-base font-semibold">Verified Answer Content Plan</h3>
      <p className="text-muted-foreground">
        Formats are suggestions based on each question and its linked customer fit. Adjust them for this download.
        Only partial and unanswered questions go into the file. These briefs still need source and owner review.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select aria-label="Filter by format" className="rounded-md border bg-background p-2" value={filter}
          onChange={(e) => setFilter(e.target.value)}>
          {["All", ...FORMATS].map((name) => (
            <option key={name} value={name}>{name === "All" ? "All formats" : name}</option>
          ))}
        </select>
        <Button size="sm" variant="outline" onClick={exportBriefs} disabled={!open.length}>
          Download briefs ({open.length})
        </Button>
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {open.length} open · {shown.length - open.length} awaiting a coverage check
      </p>
      {!shown.length && <p>No matching questions. Add a buyer question or check the filters.</p>}
      {fit.data?.some((s) => !s.question_id && s.client_id === clientId) && (
        <p className="rounded-md border p-3 text-muted-foreground">
          Some scenarios have no buyer question. Link them under Customer fit to include their details in a brief.
        </p>
      )}
      {shown.slice(0, limit).map((item) => {
        const q = item.question;
        const format = formats[q.id] ?? item.format;
        return (
          <article key={q.id} className="space-y-2 rounded-md border bg-card p-3">
            <button type="button" aria-pressed={q.id === selectedId} onClick={() => onSelect(q.id)}
              className="text-left font-semibold hover:underline aria-pressed:text-primary">
              {q.text}
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <CoverageBadge state={q.coverage} />
              <select aria-label={"Format for " + q.text} value={format} className="rounded border bg-background p-1"
                onChange={(event) => setFormats({ ...formats, [q.id]: event.target.value as AnswerFormat })}>
                {FORMATS.map((name) => <option key={name}>{name}</option>)}
              </select>
            </div>
            <p className="text-muted-foreground">{placementFor(item, format)}</p>
            <details>
              <summary className="cursor-pointer font-medium">Review brief</summary>
              <p className="mt-2 whitespace-pre-line break-words leading-relaxed">{brief(item, model, format)}</p>
            </details>
          </article>
        );
      })}
      {shown.length > limit && <Button variant="outline" size="sm" onClick={() => setLimit(limit + 25)}>
        Show more ({shown.length - limit} remaining)
      </Button>}
    </section>
  );
}
