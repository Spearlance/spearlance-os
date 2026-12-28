import { useCallback, useMemo, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBuyerQuestionMap } from "@/hooks/useBuyerQuestionMap";
import {
  COVERAGE_DESCRIPTIONS,
  COVERAGE_STATES,
  EMPTY_FILTERS,
  countCoverage,
  filterQuestions,
  type BuyerQuestionFilters as Filters,
} from "@/lib/fulfillment/buyerQuestionMap";
import { EditScopeProvider } from "../shared/edit/EditScope";
import { AddButton } from "../shared/edit/RecordTools";
import { CoverageBadge } from "./badges";
import { BuyerQuestionForm } from "./BuyerQuestionForms";
import { BuyerQuestionDetail } from "./BuyerQuestionDetail";
import { BuyerQuestionFilters } from "./BuyerQuestionFilters";
import { BuyerQuestionMapView } from "./BuyerQuestionMapView";
import { BuyerQuestionTable } from "./BuyerQuestionTable";
import { CustomerFitMap } from "./CustomerFitMap";
import { VerifiedAnswerPlan } from "./VerifiedAnswerPlan";

type View = "map" | "table" | "fit" | "plan";

/**
 * Buyer Question Map for one client. The map, the table, the plan
 * and the detail panel all read it. Filters and the selected question live
 * here so switching view keeps both. People on the team can add and correct
 * questions and record answer coverage.
 */
export function BuyerQuestionMap({ clientId, businessName }: { clientId: string | undefined; businessName?: string }) {
  return (
    <EditScopeProvider clientId={clientId}>
      <BuyerQuestionMapContent key={clientId} clientId={clientId} businessName={businessName} />
    </EditScopeProvider>
  );
}

function BuyerQuestionMapContent({ clientId, businessName }: { clientId: string | undefined; businessName?: string }) {
  const [adding, setAdding] = useState(false);
  const { model, isLoading, isError, refetch, isFetching } = useBuyerQuestionMap(clientId);
  const [view, setView] = useState<View>(() => window.location.hash === "#customer-fit" ? "fit" : "map");
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => (model ? filterQuestions(model, filters) : []), [model, filters]);
  const counts = useMemo(() => countCoverage(filtered), [filtered]);
  const toggleSelected = useCallback((id: string) => setSelectedId((current) => (current === id ? null : id)), []);
  const clearSelected = useCallback(() => setSelectedId(null), []);

  const selected = selectedId ? (model?.questionById.get(selectedId) ?? null) : null;
  const selectedHidden = !!selected && !filtered.includes(selected);

  let panel;
  if (view === "fit") {
    panel = <TabsContent value="fit"><CustomerFitMap clientId={clientId} businessName={businessName} model={model} /></TabsContent>;
  } else if (isLoading) {
    panel = (
      <Card>
        <CardContent className="flex items-center gap-2 pt-6 text-sm text-muted-foreground" aria-busy="true">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading buyer questions
        </CardContent>
      </Card>
    );
  } else if (isError || !model) {
    panel = (
      <Card>
        <CardContent className="space-y-3 pt-6 text-sm" role="alert">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 text-destructive" aria-hidden="true" />
            Buyer questions could not be loaded.
          </p>
          <p className="text-muted-foreground">Nothing is shown because the data did not load. Try again.</p>
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  } else if (model.total === 0 && view !== "plan") {
    panel = (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          No buyer questions recorded for this client yet.
        </CardContent>
      </Card>
    );
  } else {
    panel = (
      <>
        <section aria-label="Coverage summary" className="space-y-2">
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {COVERAGE_STATES.map((state) => (
              <li key={state} className="rounded-md border bg-card p-3" title={COVERAGE_DESCRIPTIONS[state]}>
                <p className="text-2xl font-semibold tabular-nums leading-none" data-testid={`coverage-count-${state}`}>
                  {counts[state]}
                </p>
                <CoverageBadge state={state} className="mt-2" />
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            {filtered.length === model.total
              ? `${model.total} questions.`
              : `Showing ${filtered.length} of ${model.total} questions.`}{" "}
            "Not evaluated" means no evaluation is recorded; it is not counted as unanswered.
          </p>
        </section>

        <BuyerQuestionFilters model={model} filters={filters} onChange={setFilters} />

        <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="min-w-0">
            <TabsContent value="map" className="mt-0">
              <BuyerQuestionMapView
                model={model}
                questions={filtered}
                selectedId={selectedId}
                onSelect={toggleSelected}
              />
            </TabsContent>
            <TabsContent value="plan" className="mt-0">
              <VerifiedAnswerPlan
                clientId={clientId}
                model={model}
                questions={filtered}
                selectedId={selectedId}
                onSelect={toggleSelected}
              />
            </TabsContent>
            <TabsContent value="table" className="mt-0">
              <BuyerQuestionTable
                model={model}
                questions={filtered}
                selectedId={selectedId}
                onSelect={toggleSelected}
              />
            </TabsContent>
          </div>
          <aside aria-label="Question details" className="min-w-0 2xl:sticky 2xl:top-4">
            <BuyerQuestionDetail
              model={model}
              question={selected}
              hiddenByFilters={selectedHidden}
              onClose={clearSelected}
            />
          </aside>
        </div>
      </>
    );
  }

  return (
    <Tabs value={view} onValueChange={(v) => setView(v as View)} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabsList aria-label="View" className="h-auto flex-wrap">
          <TabsTrigger value="map">Map</TabsTrigger>
          <TabsTrigger value="table">Table</TabsTrigger>
          <TabsTrigger value="fit">Customer fit</TabsTrigger>
          <TabsTrigger value="plan">Content plan</TabsTrigger>
        </TabsList>
        {model && !isError && view !== "fit" && <AddButton label="Add question" onClick={() => setAdding(true)} />}
      </div>
      {adding && model && !isError && <BuyerQuestionForm model={model} onOpenChange={setAdding} />}
      {panel}
    </Tabs>
  );
}
