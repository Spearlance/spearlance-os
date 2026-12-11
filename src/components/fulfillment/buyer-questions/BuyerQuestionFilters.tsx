import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ALL,
  COVERAGE_LABELS,
  COVERAGE_STATES,
  EMPTY_FILTERS,
  EVIDENCE_LABELS,
  EVIDENCE_TYPES,
  NO_EVIDENCE_KEY,
  NO_EVIDENCE_LABEL,
  UNSTAGED_KEY,
  UNSTAGED_LABEL,
  hasActiveFilters,
  type BuyerQuestionFilters as Filters,
  type BuyerQuestionMapModel,
} from "@/lib/fulfillment/buyerQuestionMap";

interface Props {
  model: BuyerQuestionMapModel;
  filters: Filters;
  onChange: (next: Filters) => void;
}

interface Option {
  value: string;
  label: string;
}

function FilterSelect({
  label,
  allLabel,
  value,
  options,
  onValueChange,
}: {
  label: string;
  allLabel: string;
  value: string;
  options: Option[];
  onValueChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger aria-label={label} className="h-9 w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Shared by the map and the table. Service and market options come from the join rows in the model. */
export function BuyerQuestionFilters({ model, filters, onChange }: Props) {
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });

  const stageOptions: Option[] = model.stages.map((s) => ({ value: s.key, label: s.label }));
  if (model.unstagedQuestionIds.length > 0) stageOptions.push({ value: UNSTAGED_KEY, label: UNSTAGED_LABEL });

  return (
    <div className="space-y-2" role="search" aria-label="Filter buyer questions">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search question text"
            placeholder="Search"
            value={filters.search}
            onChange={(e) => set({ search: e.target.value })}
            className="h-9 pl-8"
          />
        </div>
        <FilterSelect
          label="Filter by stage"
          allLabel="All stages"
          value={filters.stage}
          options={stageOptions}
          onValueChange={(stage) => set({ stage })}
        />
        <FilterSelect
          label="Filter by coverage"
          allLabel="All coverage"
          value={filters.coverage}
          options={COVERAGE_STATES.map((c) => ({ value: c, label: COVERAGE_LABELS[c] }))}
          onValueChange={(coverage) => set({ coverage: coverage as Filters["coverage"] })}
        />
        <FilterSelect
          label="Filter by evidence type"
          allLabel="All evidence"
          value={filters.evidence}
          options={[
            ...EVIDENCE_TYPES.map((e) => ({ value: e as string, label: EVIDENCE_LABELS[e] })),
            { value: NO_EVIDENCE_KEY, label: NO_EVIDENCE_LABEL },
          ]}
          onValueChange={(evidence) => set({ evidence })}
        />
        <FilterSelect
          label="Filter by service"
          allLabel="All services"
          value={filters.serviceId}
          options={model.services.map((s) => ({ value: s.id, label: s.name }))}
          onValueChange={(serviceId) => set({ serviceId })}
        />
        <FilterSelect
          label="Filter by market"
          allLabel="All markets"
          value={filters.marketId}
          options={model.markets.map((m) => ({ value: m.id, label: m.name }))}
          onValueChange={(marketId) => set({ marketId })}
        />
      </div>
      {hasActiveFilters(filters) && (
        <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => onChange(EMPTY_FILTERS)}>
          <X className="mr-1 h-4 w-4" aria-hidden="true" />
          Clear filters
        </Button>
      )}
    </div>
  );
}
