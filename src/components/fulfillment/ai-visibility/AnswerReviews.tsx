import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useUserRole } from "@/hooks/useUserRole";
import { useAnswerReviews, useRecordedText, useSaveReview } from "@/hooks/useAnswerReviews";
import { useObservationDetail } from "@/hooks/useAiVisibility";
import { useCustomerFitMap } from "@/hooks/useCustomerFitMap";
import { percent, platformLabel, whole } from "@/lib/fulfillment/aiVisibility";
import {
  alternative,
  conflict,
  endorsement,
  repeatCounts,
  repeatKey,
  reviewDraft,
  reviewSummary,
  status,
  type Answer,
  type Review,
} from "@/lib/fulfillment/answerReviews";
import { formatDate } from "@/lib/fulfillment/records";
import { DetailPanel, ExternalAddress } from "../shared/DetailPanel";
import { RecordTable, type Column } from "../shared/RecordTable";

const select = "block w-full rounded-md border bg-background px-2 py-2 text-sm";
const label = { first: "First choice", yes: "Recommended", no: "No endorsement" };

function Rate({ name, n, total, unit }: { name: string; n: number; total: number; unit: string }) {
  return (
    <div className="rounded-md border bg-card p-3">
      <dt className="text-xs text-muted-foreground">{name}</dt>
      <dd className="my-1 text-xl font-semibold tabular-nums">{total ? percent(n / total) : "Not scored"}</dd>
      <dd className="text-xs text-muted-foreground">
        {whole(n)} of {whole(total)} {unit}
      </dd>
    </div>
  );
}

function Rates({ rows }: { rows: Answer[] }) {
  const summary = reviewSummary(rows);
  return (
    <section aria-label="Recommendation quality" className="space-y-2">
      <dl className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-5">
        <Rate
          name="Citation rate"
          n={rows.filter((a) => a.cited_in_answer).length}
          total={rows.length}
          unit="answers link to the client"
        />
        <Rate name="Recommendation rate" n={summary.recommended} total={rows.length} unit="answers" />
        <Rate name="First-choice rate" n={summary.first} total={rows.length} unit="answers" />
        <Rate name="Factual accuracy" n={summary.accurate} total={summary.checked} unit="fact-checked answers" />
        <Rate name="Customer fit" n={summary.fits} total={summary.evaluated} unit="assessed recommendations" />
      </dl>
      <p className="text-xs text-muted-foreground">
        First choice requires an explicit main recommendation. The first name in a list alone doesn’t qualify. Reviewer
        decisions take precedence over recorded labels. Only graded answers count toward accuracy and fit.
      </p>
      <p className="text-xs text-muted-foreground">
        {whole(summary.reviewed)} reviews saved · {whole(summary.conflicts)} label conflicts · {whole(summary.missing)}{" "}
        answers without text
      </p>
    </section>
  );
}

function FitReference({ clientId }: { clientId: string }) {
  const fit = useCustomerFitMap(clientId);
  const confirmed = fit.data?.filter((f) => f.verified_at);
  return (
    <details className="rounded-md border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Check owner-confirmed customer fit</summary>
      {fit.isLoading ? (
        "Loading…"
      ) : !confirmed?.length ? (
        <p className="mt-2">No confirmed scenarios available. Use a documented source or leave fit ungraded.</p>
      ) : (
        confirmed.map((f) => (
          <div className="mt-3 space-y-1 break-words" key={f.id}>
            <p className="font-semibold">
              {f.service} · {f.situation}
            </p>
            <p>{f.ideal_fit}</p>
            <p>Exclusions · {f.exclusions}</p>
            <p>Limits · {f.limits}</p>
            <p>Budget · {f.budget}</p>
            <p>Alternatives · {f.alternatives}</p>
            <p>Source · {f.evidence}</p>
          </div>
        ))
      )}
    </details>
  );
}

function ReviewForm({ row }: { row: Answer }) {
  const [value, setValue] = useState(() => reviewDraft(row));
  const save = useSaveReview(row);
  const recommended = endorsement(row, value.verdict) !== "no";
  const discussed = row.client_mention || recommended;
  const update = (key: keyof Review, text: string) => {
    save.reset();
    setValue((prev) => ({ ...prev, [key]: text }));
  };
  return (
    <form
      className="space-y-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({
          ...value,
          accuracy: discussed ? value.accuracy : "unknown",
          customer_fit: recommended ? value.customer_fit : "unknown",
        });
      }}
    >
      <fieldset disabled={save.isPending} className="min-w-0 space-y-3">
        <legend className="font-semibold">Review this answer</legend>
        <label className="block">
          Did it recommend the client?
          <select className={select} value={value.verdict} onChange={(e) => update("verdict", e.target.value)}>
            <option value="recorded" disabled={conflict(row)}>
              Use recorded result ({label[endorsement(row, "recorded")]})
            </option>
            <option value="no">No</option>
            <option value="yes">Yes, one option</option>
            <option value="first">Yes, the main recommendation</option>
          </select>
        </label>
        {conflict(row) && value.verdict === "recorded" && (
          <p role="alert">The original labels disagree. Choose a result after reading the answer.</p>
        )}
        {discussed && (
          <label className="block">
            Facts about the client
            <select className={select} value={value.accuracy} onChange={(e) => update("accuracy", e.target.value)}>
              <option value="unknown">Unverified</option>
              <option value="accurate">Accurate</option>
              <option value="incorrect">Contains an error</option>
            </select>
          </label>
        )}
        {recommended && (
          <>
            <FitReference clientId={row.client_id} />
            <label className="block">
              Fit for this buyer
              <select
                className={select}
                value={value.customer_fit}
                onChange={(e) => update("customer_fit", e.target.value)}
              >
                <option value="unknown">Unverified</option>
                <option value="fits">Good fit</option>
                <option value="mismatch">Mismatch</option>
              </select>
            </label>
          </>
        )}
        <label className="block">
          Other providers recommended
          <Input
            maxLength={300}
            value={value.alternative}
            onChange={(e) => update("alternative", e.target.value)}
            placeholder="Names, if any"
          />
        </label>
        <label className="block">
          Why did the answer recommend each provider?
          <Textarea
            required={recommended || !!value.alternative.trim()}
            maxLength={2000}
            value={value.reason}
            onChange={(e) => update("reason", e.target.value)}
            placeholder="Use the stated reason for each name. If none was given, say so."
          />
        </label>
        <label className="block">
          Evidence or source checked
          <Textarea
            required
            maxLength={2000}
            value={value.evidence}
            onChange={(e) => update("evidence", e.target.value)}
            placeholder="Quote the answer. Cite an owner response or current page for any accuracy or fit rating."
          />
        </label>
        <label className="block">
          Correction or next step
          <Textarea
            required={discussed && value.accuracy === "incorrect"}
            maxLength={2000}
            value={value.correction}
            onChange={(e) => update("correction", e.target.value)}
            placeholder="What should change, and where?"
          />
        </label>
        <Button type="submit" disabled={conflict(row) && value.verdict === "recorded"}>
          {save.isPending ? "Saving…" : "Save review"}
        </Button>
        {save.isError && (
          <p className="text-destructive" role="alert">
            {save.error.message}
          </p>
        )}
        {row.reviewed_at && <p role="status">Review saved {formatDate(row.reviewed_at.slice(0, 10))}</p>}
      </fieldset>
    </form>
  );
}

function Inspect({ row, close }: { row: Answer; close: () => void }) {
  const answer = useRecordedText(row);
  const detail = useObservationDetail(row.client_id, row.id);
  const user = useUserRole();
  return (
    <DetailPanel
      eyebrow={platformLabel(row.ai_platform) + " · " + row.ai_model + " · " + formatDate(row.snapshot_date)}
      title={row.ai_prompt}
      onClose={close}
    >
      <div className="space-y-3 break-words text-sm">
        <p>
          Recorded result · {label[endorsement(row, "recorded")]}
          {row.brand_position ? " · Named #" + row.brand_position : ""}
        </p>
        {!row.has_text ? (
          <p>The original answer was not saved. No review can be made.</p>
        ) : answer.isError ? (
          <p role="alert">Could not load the original answer.</p>
        ) : (
          <p className="max-h-80 overflow-auto whitespace-pre-wrap">{answer.data ?? "Loading…"}</p>
        )}
        {row.other_picks.length > 0 && <p>Other recorded recommendations · {row.other_picks.join(", ")}</p>}
        {detail.isError ? (
          <p>Could not load sources.</p>
        ) : (
          detail.data && (
            <details>
              <summary className="cursor-pointer">Cited sources ({detail.data.citations.length})</summary>
              {detail.data.citations.map((c) => (
                <ExternalAddress key={c.id} url={c.cited_url} label={c.cited_title || c.cited_url} />
              ))}
            </details>
          )
        )}
        {answer.data && user.isAdminOrFMM && <ReviewForm key={row.reviewed_at ?? "new"} row={row} />}
      </div>
    </DetailPanel>
  );
}

function ReviewTable({ rows }: { rows: Answer[] }) {
  const counts = useMemo(() => repeatCounts(rows), [rows]);
  function repeated(row: Answer) {
    const t = counts.get(repeatKey(row))!;
    return t.picks + " of " + t.tests;
  }
  const columns: Column<Answer>[] = [
    {
      key: "prompt",
      label: "Question",
      cell: (a) => a.ai_prompt,
      sort: (a) => a.ai_prompt,
      className: "min-w-[14rem]",
    },
    { key: "date", label: "Checked", cell: (a) => formatDate(a.snapshot_date), sort: (a) => a.observed_at },
    {
      key: "platform",
      label: "Platform",
      cell: (a) => platformLabel(a.ai_platform),
      sort: (a) => a.ai_platform,
      csv: (a) => platformLabel(a.ai_platform) + " / " + a.ai_model,
    },
    { key: "review", label: "Review", cell: status, sort: status },
    { key: "result", label: "Client", cell: (a) => label[endorsement(a)], sort: (a) => label[endorsement(a)] },
    { key: "repeat", label: "Picks across checks", cell: repeated, csv: repeated },
    { key: "other", label: "Other picks", cell: (a) => alternative(a) || "None recorded", sort: alternative },
    {
      key: "why",
      label: "Reason",
      cell: (a) => a.reason || "Unknown",
      sort: (a) => a.reason,
      className: "min-w-[10rem] break-words",
    },
    { key: "facts", label: "Accuracy", cell: (a) => a.accuracy || "Unknown", sort: (a) => a.accuracy },
    { key: "fit", label: "Customer fit", cell: (a) => a.customer_fit || "Unknown", sort: (a) => a.customer_fit },
    {
      key: "source",
      label: "Evidence",
      cell: (a) => a.evidence || "Pending",
      csv: (a) => a.evidence,
      className: "min-w-[10rem] break-words",
    },
    {
      key: "fix",
      label: "Correction or next step",
      cell: (a) => a.correction,
      csv: (a) => a.correction,
      className: "min-w-[10rem] break-words",
    },
  ];
  return (
    <>
      <p className="text-sm">
        Open a question to check the answer and sources. Picks across checks counts recommendations for the same
        wording, market, language, platform and model in this period. Aim for three checks on priority questions.
      </p>
      <RecordTable
        name="AI answer reviews"
        rows={rows}
        columns={columns}
        getId={(a) => a.id}
        searchText={(a) => [a.ai_prompt, a.ai_model, alternative(a), a.reason, a.correction].join(" ")}
        filters={[
          {
            key: "status",
            label: "Review status",
            allLabel: "All reviews",
            value: status,
            options: Array.from(new Set(rows.map(status)))
              .sort()
              .map((value) => ({ value, label: value })),
          },
          {
            key: "result",
            label: "Recommendation",
            allLabel: "All results",
            value: (a) => endorsement(a),
            options: Object.entries(label).map(([value, label]) => ({ value, label })),
          },
          {
            key: "other",
            label: "Other providers",
            allLabel: "All providers",
            value: (a) => (alternative(a) ? "yes" : "no"),
            options: [
              { value: "yes", label: "Others recommended" },
              { value: "no", label: "No other picks recorded" },
            ],
          },
        ]}
        exportable
        detailWidth="wide"
        detailLabel="Answer review"
        detail={(row, close) => <Inspect row={row} close={close} />}
        emptyText="No answers match."
      />
    </>
  );
}

export function AnswerReviews({
  clientId,
  range,
  platform,
  table = false,
}: {
  clientId: string;
  range: { from: string; to: string };
  platform: string;
  table?: boolean;
}) {
  const query = useAnswerReviews(clientId, range, platform);
  if (query.isLoading) return <p aria-busy="true">Loading answer reviews…</p>;
  if (query.isError || !query.data)
    return (
      <p role="alert" className="text-sm">
        Answer reviews could not be loaded.{" "}
        <Button variant="link" onClick={() => query.refetch()}>
          Retry reviews
        </Button>
      </p>
    );
  if (!query.data.length) return <p className="text-sm">No valid answers in this period.</p>;
  return (
    <div className="space-y-3">
      <Rates rows={query.data} />
      {table && <ReviewTable rows={query.data} />}
    </div>
  );
}
