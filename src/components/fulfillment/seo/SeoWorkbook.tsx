import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLinkedTasks } from "@/hooks/useLinkedTasks";
import { useSeoWorkbook } from "@/hooks/useSeoWorkbook";
import { EditScopeProvider } from "../shared/edit/EditScope";
import { AddButton } from "../shared/edit/RecordTools";
import { EmptyCard, ErrorCard, LoadingCard } from "../shared/states";
import { KeywordForm } from "./KeywordForms";
import { SeoOverview } from "./SeoOverview";
import { CompetitorsTab, KeywordGapsTab, KeywordsTab, RankingsTab, ReportsTab, TechnicalIssuesTab } from "./SeoTabs";

const LINKED_SOURCES = ["keyword", "technical_seo_issue"];

const TABS = [
  ["overview", "Overview"],
  ["keywords", "Keywords"],
  ["rankings", "Rankings"],
  ["competitors", "Competitors"],
  ["gaps", "Keyword gaps"],
  ["issues", "Technical issues"],
  ["reports", "Reports"],
] as const;

/** With no SEO data at all there is no table to add from, so the first keyword is added here. */
function EmptyWorkbook() {
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-3">
      <EmptyCard>No SEO data recorded for this client yet.</EmptyCard>
      <AddButton label="Add keyword" onClick={() => setAdding(true)} />
      {adding && <KeywordForm onOpenChange={setAdding} />}
    </div>
  );
}

/**
 * SEO Workbook for one client. One query, one model; every tab reads it.
 * People on the team can add and correct keywords and their target pages;
 * everything else on the screen is read-only.
 */
export function SeoWorkbook({ clientId }: { clientId: string | undefined }) {
  return (
    <EditScopeProvider clientId={clientId}>
      <SeoWorkbookContent clientId={clientId} />
    </EditScopeProvider>
  );
}

function SeoWorkbookContent({ clientId }: { clientId: string | undefined }) {
  const { model, isLoading, isError, refetch, isFetching } = useSeoWorkbook(clientId);
  const linked = useLinkedTasks(clientId, LINKED_SOURCES);
  const [tab, setTab] = useState<string>("overview");

  if (isLoading) return <LoadingCard label="Loading the SEO workbook" />;
  if (isError || !model) {
    return <ErrorCard title="The SEO workbook could not be loaded." onRetry={() => refetch()} retrying={isFetching} />;
  }
  if (model.isEmpty) return <EmptyWorkbook />;

  return (
    <Tabs value={tab} onValueChange={setTab} className="space-y-4">
      <TabsList aria-label="SEO workbook sections" className="h-auto max-w-full flex-wrap justify-start">
        {TABS.map(([value, label]) => (
          <TabsTrigger key={value} value={value}>
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="overview" className="mt-0">
        <SeoOverview stats={model.overview} />
      </TabsContent>
      <TabsContent value="keywords" className="mt-0">
        <KeywordsTab model={model} linked={linked} />
      </TabsContent>
      <TabsContent value="rankings" className="mt-0">
        <RankingsTab model={model} />
      </TabsContent>
      <TabsContent value="competitors" className="mt-0">
        <CompetitorsTab model={model} />
      </TabsContent>
      <TabsContent value="gaps" className="mt-0">
        <KeywordGapsTab model={model} />
      </TabsContent>
      <TabsContent value="issues" className="mt-0">
        <TechnicalIssuesTab model={model} linked={linked} />
      </TabsContent>
      <TabsContent value="reports" className="mt-0">
        <ReportsTab model={model} />
      </TabsContent>
    </Tabs>
  );
}
