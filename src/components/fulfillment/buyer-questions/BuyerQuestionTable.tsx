import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  NOT_RECORDED,
  humanize,
  sortQuestions,
  type BuyerQuestionMapModel,
  type QuestionNode,
  type SortDirection,
  type SortKey,
} from "@/lib/fulfillment/buyerQuestionMap";
import { CoverageBadge, evidenceLabel } from "./badges";

interface Props {
  model: BuyerQuestionMapModel;
  questions: QuestionNode[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const COLUMNS: { key: SortKey; label: string; className?: string }[] = [
  { key: "question", label: "Question", className: "min-w-[12rem]" },
  { key: "stage", label: "Stage" },
  { key: "coverage", label: "Coverage" },
  { key: "evidence", label: "Evidence" },
  { key: "pages", label: "Pages" },
  { key: "priority", label: "Priority" },
];

/** The same questions as the map, as rows. Sorting is local to the table. */
export function BuyerQuestionTable({ model, questions, selectedId, onSelect }: Props) {
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({ key: "stage", direction: "asc" });

  const rows = useMemo(() => sortQuestions(questions, sort.key, sort.direction), [questions, sort]);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, direction: s.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" }));

  const names = (ids: string[], lookup: Map<string, { name: string }>) =>
    ids.length === 0 ? "None linked" : ids.map((id) => lookup.get(id)?.name ?? NOT_RECORDED).join(", ");

  return (
    <div className="rounded-md border overflow-x-auto">
      <Table>
        <caption className="sr-only">Buyer questions. Select a question to see its details.</caption>
        <TableHeader>
          <TableRow>
            {COLUMNS.map((col) => {
              const active = sort.key === col.key;
              const Icon = !active ? ArrowUpDown : sort.direction === "asc" ? ArrowUp : ArrowDown;
              return (
                <TableHead
                  key={col.key}
                  className={cn("px-3", col.className)}
                  aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(col.key)}
                    className="inline-flex items-center gap-1 rounded-sm font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    {col.label}
                    <Icon className={cn("h-3.5 w-3.5", !active && "opacity-50")} aria-hidden="true" />
                  </button>
                </TableHead>
              );
            })}
            <TableHead className="px-3">Services</TableHead>
            <TableHead className="px-3">Markets</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={8} className="text-center text-sm text-muted-foreground py-8">
                No questions match the current filters.
              </TableCell>
            </TableRow>
          )}
          {rows.map((q) => {
            const selected = q.id === selectedId;
            return (
              <TableRow
                key={q.id}
                data-state={selected ? "selected" : undefined}
                className="cursor-pointer align-top"
                onClick={() => onSelect(q.id)}
              >
                <TableCell className="px-3 font-medium">
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(q.id);
                    }}
                    className="text-left rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    {q.text || NOT_RECORDED}
                  </button>
                </TableCell>
                <TableCell className="px-3">{q.stageLabel}</TableCell>
                <TableCell className="px-3">
                  <CoverageBadge state={q.coverage} />
                </TableCell>
                <TableCell className="px-3">{evidenceLabel(q.evidenceType)}</TableCell>
                <TableCell className="px-3 tabular-nums">{q.pageLinks.length}</TableCell>
                <TableCell className="px-3">{humanize(q.priority)}</TableCell>
                <TableCell className="px-3 text-muted-foreground">
                  {names(
                    q.serviceLinks.map((l) => l.serviceId),
                    model.serviceById,
                  )}
                </TableCell>
                <TableCell className="px-3 text-muted-foreground">
                  {names(
                    q.marketLinks.map((l) => l.marketId),
                    model.marketById,
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
