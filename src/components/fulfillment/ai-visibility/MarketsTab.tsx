import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useMarketAnswer, useMarketObservations } from "@/hooks/useAiVisibility";
import {
  hasCitationData,
  percent,
  platformLabel,
  RESPONSE_STATUS_LABELS,
  summarizeAiMarkets,
  type AiMarketSummary,
} from "@/lib/fulfillment/aiVisibility";
import { formatDate } from "@/lib/fulfillment/records";
import { LoadErrorCard } from "../local-seo/common";
import { DetailPanel } from "../shared/DetailPanel";
import { RecordTable, type Column } from "../shared/RecordTable";
import { EmptyCard, LoadingCard } from "../shared/states";
import { ObservationDetail } from "./QuestionsTab";

type Client = { clientId: string | undefined };

function MarketAnswer({ clientId, id }: Client & { id: string }) {
  const { data, isLoading, isError, error, refetch, isFetching } = useMarketAnswer(clientId, id);
  if (isLoading) return <LoadingCard label="Loading the recorded answer" />;
  if (isError || !data) {
    return <LoadErrorCard title="Could not load this answer." error={error} onRetry={() => refetch()} retrying={isFetching} />;
  }
  return <ObservationDetail clientId={clientId} observation={data} />;
}

function MarketDetail({ clientId, row, onClose }: Client & { row: AiMarketSummary; onClose: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <DetailPanel eyebrow="AI visibility" title={row.market} closeLabel="Close market details" onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        {row.answers ? `${row.mentions} of ${row.answers} answers named the business.` : "No valid answers."}
      </p>
      <ul className="divide-y">
        {row.checks.map((check) => {
          const answered = check.response_status === "ok";
          const expanded = openId === check.id;
          return (
            <li key={check.id} className="space-y-2 py-3">
              <p className="break-words text-sm font-medium">{check.ai_prompt}</p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{platformLabel(check.ai_platform)}</span>
                <span>{formatDate(check.snapshot_date)}</span>
                {answered ? (
                  <>
                    <span className={check.client_mention ? "font-medium text-emerald-800 dark:text-emerald-300" : ""}>
                      {check.client_mention ? "Named" : "Not named"}
                    </span>
                    {hasCitationData(check) ? check.cited_in_answer && <span>Website cited</span> : <span>Duda · Citations unavailable</span>}
                    <Button
                      size="sm" variant="outline" aria-expanded={expanded}
                      onClick={() => setOpenId(expanded ? null : check.id)}
                    >
                      {expanded ? "Hide answer" : "Show answer"}
                    </Button>
                  </>
                ) : <span>{RESPONSE_STATUS_LABELS[check.response_status]}</span>}
              </div>
              {answered && expanded && <MarketAnswer clientId={clientId} id={check.id} />}
            </li>
          );
        })}
      </ul>
    </DetailPanel>
  );
}

const columns: Column<AiMarketSummary>[] = [
  { key: "market", label: "Market", cell: (r) => r.market, sort: (r) => r.market, className: "min-w-[9rem]" },
  { key: "answers", label: "Valid answers", cell: (r) => r.answers, sort: (r) => r.answers, numeric: true },
  { key: "named", label: "Mentions", cell: (r) => r.mentions, sort: (r) => r.mentions, numeric: true },
  { key: "rate", label: "Mention rate", cell: (r) => percent(r.mentionRate), sort: (r) => r.mentionRate, numeric: true },
  {
    key: "cited", label: "Website cited", numeric: true,
    cell: (r) => r.citationEligible ? `${r.citedAnswers} of ${r.citationEligible}` : "Unavailable",
    sort: (r) => r.citationEligible ? r.citedAnswers / r.citationEligible : null,
  },
];

export function MarketsTab({ clientId, range, platform }: Client & { range: { from: string; to: string }; platform: string | null }) {
  const { data, isLoading, isError, error, refetch, isFetching } = useMarketObservations(clientId, range, platform);
  const markets = useMemo(() => summarizeAiMarkets(data ?? []), [data]);
  if (isLoading) return <LoadingCard label="Loading market checks" />;
  if (isError || !data) {
    return <LoadErrorCard title="Could not load market checks." error={error} onRetry={() => refetch()} retrying={isFetching} />;
  }
  if (!markets.length) return <EmptyCard>No checks match this period and platform.</EmptyCard>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Select a market to see its questions and answers. Only valid answers count toward the mention rate.
        {markets.some((m) => m.market === "Unspecified") && " Unspecified means the check has no recorded market."}
        {markets.some((m) => m.citationEligible < m.answers) && " Citation totals exclude Duda answers because the import lacks page URLs."}
      </p>
      <RecordTable
        name="AI visibility by market"
        rows={markets}
        columns={columns}
        getId={(r) => r.market}
        searchText={(r) => r.market}
        searchLabel="Search markets"
        initialSort={{ key: "market", direction: "asc" }}
        emptyText="No matching markets."
        detailLabel="Market details"
        detail={(r, onClose) => <MarketDetail key={r.market} clientId={clientId} row={r} onClose={onClose} />}
      />
    </div>
  );
}
