import { useMemo, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FulfillmentApiError } from "@/hooks/useTaskLifecycle";
import { useAiVisibility } from "@/hooks/useAiVisibility";
import { PERIODS, periodRange, platformLabel } from "@/lib/fulfillment/aiVisibility";
import { todayISO } from "@/lib/fulfillment/modules";
import { RecordsOnlyNotice, LoadErrorCard } from "../local-seo/common";
import { EmptyCard, LoadingCard } from "../shared/states";
import { CostNote, PlatformCard, ShareCard, SummaryTiles, TrendCard } from "./AiOverview";
import { MarketsTab } from "./MarketsTab";
import { QuestionsTab } from "./QuestionsTab";
import { ReportsTab } from "./ReportsTab";

const TABS = [
  ["overview", "Overview"],
  ["markets", "By market"],
  ["questions", "Questions"],
  ["reports", "Monthly reports"],
] as const;

const selectClass =
  "h-9 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/**
 * AI Visibility for one client: how often AI assistants name the business and
 * cite its pages, over time and against competitors. Stored records only:
 * nothing on this screen asks an AI platform anything. Read-only: records are
 * added through the Fulfillment API by a person or an agent, and a monthly
 * report is reviewed there too.
 */
export function AiVisibility({ clientId }: { clientId: string | undefined }) {
  const [days, setDays] = useState("180");
  const [platform, setPlatform] = useState<string>("all");
  const [tab, setTab] = useState<string>("overview");
  const today = useMemo(() => todayISO(), []);
  const range = useMemo(() => periodRange(Number(days), today), [days, today]);
  const { data, isLoading, isError, error, refetch, isFetching, isPlaceholderData } = useAiVisibility(clientId, range, platform === "all" ? null : platform);

  const moduleOff = error instanceof FulfillmentApiError && error.code === "MODULE_DISABLED";
  // Platforms to choose from: those seen on the tracked questions, plus any chosen already.
  const platforms = useMemo(() => {
    const seen = new Set<string>(data?.questions.flatMap((q) => q.latest.map((l) => l.ai_platform)) ?? []);
    for (const p of data?.overview.platforms ?? []) seen.add(p.ai_platform);
    if (platform !== "all") seen.add(platform);
    return Array.from(seen).sort();
  }, [data, platform]);

  return (
    <div className="space-y-4">
      <RecordsOnlyNotice>
        Records only. Nothing here asks ChatGPT, Google, Perplexity or any other AI platform anything, and no collection is
        scheduled. The figures are worked out from answers that were recorded.
      </RecordsOnlyNotice>

      {isLoading ? (
        <LoadingCard label="Loading the AI Visibility records" />
      ) : moduleOff ? (
        <EmptyCard>AI Visibility is not active for this client, so there is nothing to show. An admin can switch it on.</EmptyCard>
      ) : isError || !data ? (
        <LoadErrorCard title="The AI Visibility records could not be loaded." error={error} onRetry={() => refetch()} retrying={isFetching} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Period</span>
              <select className={selectClass} value={days} onChange={(e) => setDays(e.target.value)} aria-label="Period">
                {PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Platform</span>
              <select className={selectClass} value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform">
                <option value="all">All platforms</option>
                {platforms.map((p) => (
                  <option key={p} value={p}>
                    {platformLabel(p)}
                  </option>
                ))}
              </select>
            </label>
            <span className="text-xs text-muted-foreground">
              {range.from} to {range.to}
            </span>
          </div>

          {isPlaceholderData ? (
            <LoadingCard label="Loading the selected AI Visibility records" />
          ) : data.overview.summary.observations === 0 && data.questions.length === 0 && data.reports.length === 0 ? (
            <EmptyCard>
              Nothing is recorded for AI Visibility yet. Once questions are tracked and answers are recorded, the summary,
              trend, share against competitors and monthly reports appear here.
            </EmptyCard>
          ) : (
            <Tabs value={tab} onValueChange={setTab} className="space-y-4">
              <TabsList aria-label="AI Visibility sections" className="h-auto max-w-full flex-wrap justify-start">
                {TABS.map(([value, label]) => (
                  <TabsTrigger key={value} value={value}>
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value="overview" className="mt-0 space-y-4">
                {data.overview.summary.observations === 0 ? (
                  <EmptyCard>No checks are recorded in this period. Choose a longer period, or record a check.</EmptyCard>
                ) : (
                  <>
                    <SummaryTiles overview={data.overview} />
                    <TrendCard points={data.trend} />
                    <ShareCard shares={data.overview.shares} />
                    <PlatformCard overview={data.overview} />
                  </>
                )}
                <CostNote overview={data.overview} />
              </TabsContent>
              <TabsContent value="markets" className="mt-0">
                <MarketsTab
                  key={JSON.stringify([clientId, range.from, range.to, platform])}
                  clientId={clientId}
                  range={range}
                  platform={platform === "all" ? null : platform}
                />
              </TabsContent>
              <TabsContent value="questions" className="mt-0">
                <QuestionsTab clientId={clientId} questions={data.questions} range={range} />
              </TabsContent>
              <TabsContent value="reports" className="mt-0">
                <ReportsTab reports={data.reports} />
              </TabsContent>
            </Tabs>
          )}
        </>
      )}
    </div>
  );
}
