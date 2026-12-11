import { useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { csvFileName, downloadCsv, toCsv, type CsvValue } from "@/lib/fulfillment/csv";
import { todayISO } from "@/lib/fulfillment/modules";
import { ALL, matchesSearch, sortRows, type SortDirection, type SortValue } from "@/lib/fulfillment/records";
import { cn } from "@/lib/utils";

export interface Column<T> {
  key: string;
  label: string;
  /** What the cell shows. */
  cell: (row: T) => ReactNode;
  /** The value the column sorts by. Leave out for a column that cannot be sorted. */
  sort?: (row: T) => SortValue;
  /** The plain value written to the CSV. Defaults to the sort value. Use `false` to leave the column out. */
  csv?: ((row: T) => CsvValue) | false;
  numeric?: boolean;
  className?: string;
}

export interface TableFilter<T> {
  key: string;
  /** Accessible name of the control, for example "Filter by status". */
  label: string;
  /** The first option, for example "All statuses". */
  allLabel: string;
  value: (row: T) => string | null | undefined;
  options: { value: string; label: string }[];
}

interface Props<T> {
  /** Names the table for screen readers and the export file, for example "Keywords". */
  name: string;
  rows: T[];
  getId: (row: T) => string;
  columns: Column<T>[];
  /** The text the search box looks in. Leave out for a table without search. */
  searchText?: (row: T) => string;
  searchLabel?: string;
  filters?: TableFilter<T>[];
  initialSort?: { key: string; direction: SortDirection };
  /** Shows an "Export CSV" button that exports the rows as currently filtered and sorted. */
  exportable?: boolean;
  /** Shown when the table has no rows at all. */
  emptyText: string;
  /** When given, the first cell of each row opens this detail. */
  detail?: (row: T, onClose: () => void) => ReactNode;
  /** Names the detail region, for example "Keyword details". */
  detailLabel?: string;
  /** Always show the detail under the table, for a table that sits inside a narrow panel. */
  stackDetail?: boolean;
  /** How wide the detail beside the table is. "wide" gives a view with tabs and long text room to breathe. */
  detailWidth?: "default" | "wide";
  /** Extra controls beside the filters. */
  toolbar?: ReactNode;
}

const focusRing =
  "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/**
 * A read-only table with search, filters, sortable headers, CSV export and an
 * optional detail panel, built the same way as the Buyer Question table.
 * Tables scroll sideways inside their own box on a narrow screen.
 */
export function RecordTable<T>({
  name,
  rows,
  getId,
  columns,
  searchText,
  searchLabel,
  filters = [],
  initialSort,
  exportable,
  emptyText,
  detail,
  detailLabel,
  stackDetail,
  detailWidth = "default",
  toolbar,
}: Props<T>) {
  const [search, setSearch] = useState("");
  const [filterValues, setFilterValues] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ key: string; direction: SortDirection } | null>(initialSort ?? null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());

  const visible = useMemo(() => {
    const active = filters.filter((f) => (filterValues[f.key] ?? ALL) !== ALL);
    const filtered = rows.filter(
      (row) =>
        (!searchText || matchesSearch(searchText(row), search)) &&
        active.every((f) => (f.value(row) ?? "") === filterValues[f.key]),
    );
    const column = sort ? columns.find((c) => c.key === sort.key) : undefined;
    return column?.sort && sort ? sortRows(filtered, column.sort, sort.direction) : filtered;
  }, [rows, columns, filters, filterValues, search, searchText, sort]);

  const toggleSort = (key: string) =>
    setSort((s) =>
      s?.key === key ? { key, direction: s.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" },
    );

  const closeDetail = () => {
    // Send focus back to the row that opened the panel.
    if (selectedId) triggers.current.get(selectedId)?.focus();
    setSelectedId(null);
  };

  const exportCsv = () => {
    const exported = columns.filter((c) => c.csv !== false && (c.csv || c.sort));
    const value = (c: Column<T>, row: T): CsvValue => (c.csv ? c.csv(row) : c.sort ? c.sort(row) : "");
    downloadCsv(
      csvFileName(name, todayISO()),
      toCsv(
        exported.map((c) => c.label),
        visible.map((row) => exported.map((c) => value(c, row))),
      ),
    );
  };

  const hasActive = search.trim() !== "" || filters.some((f) => (filterValues[f.key] ?? ALL) !== ALL);
  const selected = selectedId ? (rows.find((row) => getId(row) === selectedId) ?? null) : null;
  const selectedHidden = !!selected && !visible.includes(selected);
  const hasControls = !!searchText || filters.length > 0 || !!exportable || !!toolbar;

  return (
    <div className="space-y-3">
      {hasControls && (
        <div className="flex flex-wrap items-center gap-2" role="search" aria-label={`Search and filter ${name.toLowerCase()}`}>
          {searchText && (
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label={searchLabel ?? `Search ${name.toLowerCase()}`}
                placeholder="Search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 pl-8"
              />
            </div>
          )}
          {filters.map((f) => (
            <Select
              key={f.key}
              value={filterValues[f.key] ?? ALL}
              onValueChange={(v) => setFilterValues((current) => ({ ...current, [f.key]: v }))}
            >
              <SelectTrigger aria-label={f.label} className="h-9 w-full sm:w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{f.allLabel}</SelectItem>
                {f.options.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ))}
          {hasActive && (
            <Button
              variant="ghost"
              size="sm"
              className="h-9 px-2"
              onClick={() => {
                setSearch("");
                setFilterValues({});
              }}
            >
              <X className="mr-1 h-4 w-4" aria-hidden="true" />
              Clear filters
            </Button>
          )}
          {toolbar}
          {exportable && (
            <Button
              variant="outline"
              size="sm"
              className="h-9 sm:ml-auto"
              onClick={exportCsv}
              disabled={visible.length === 0}
              aria-label={`Export ${name.toLowerCase()} as CSV`}
            >
              <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Export CSV
            </Button>
          )}
        </div>
      )}

      <p className="text-xs text-muted-foreground" aria-live="polite">
        {visible.length === rows.length ? `${rows.length} shown.` : `Showing ${visible.length} of ${rows.length}.`}
        {detail && rows.length > 0 ? " Select a row to see its details." : ""}
      </p>

      <div className={cn("grid items-start gap-4", selected && !stackDetail && (detailWidth === "wide" ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,44rem)]" : "xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]"))}>
        <div className="min-w-0 overflow-x-auto rounded-md border">
          <Table>
            <caption className="sr-only">
              {name}.{detail ? " Select a row to see its details." : ""}
            </caption>
            <TableHeader>
              <TableRow>
                {columns.map((col) => {
                  const active = sort?.key === col.key;
                  const Icon = !active ? ArrowUpDown : sort?.direction === "asc" ? ArrowUp : ArrowDown;
                  return (
                    <TableHead
                      key={col.key}
                      scope="col"
                      className={cn("h-10 whitespace-nowrap px-3", col.numeric && "text-right", col.className)}
                      aria-sort={
                        col.sort ? (active ? (sort?.direction === "asc" ? "ascending" : "descending") : "none") : undefined
                      }
                    >
                      {col.sort ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className={cn("inline-flex items-center gap-1 font-medium hover:text-foreground", focusRing)}
                        >
                          {col.label}
                          <Icon className={cn("h-3.5 w-3.5", !active && "opacity-50")} aria-hidden="true" />
                        </button>
                      ) : (
                        col.label
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.length === 0 && (
                <TableRow>
                  <TableCell colSpan={columns.length} className="py-8 text-center text-sm text-muted-foreground">
                    {rows.length === 0 ? emptyText : "Nothing matches the current search and filters."}
                  </TableCell>
                </TableRow>
              )}
              {visible.map((row) => {
                const id = getId(row);
                const isSelected = id === selectedId;
                const toggle = () => setSelectedId(isSelected ? null : id);
                return (
                  <TableRow
                    key={id}
                    data-state={isSelected ? "selected" : undefined}
                    className={cn("align-top", detail && "cursor-pointer")}
                    onClick={detail ? toggle : undefined}
                  >
                    {columns.map((col, index) => {
                      const className = cn("px-3 py-2.5 align-top", col.numeric && "text-right tabular-nums", col.className);
                      if (index > 0) {
                        return (
                          <TableCell key={col.key} className={className}>
                            {col.cell(row)}
                          </TableCell>
                        );
                      }
                      return (
                        <th key={col.key} scope="row" className={cn(className, "text-left font-medium")}>
                          {detail ? (
                            <button
                              type="button"
                              aria-pressed={isSelected}
                              ref={(el) => {
                                if (el) triggers.current.set(id, el);
                                else triggers.current.delete(id);
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggle();
                              }}
                              className={cn("text-left", focusRing)}
                            >
                              {col.cell(row)}
                            </button>
                          ) : (
                            col.cell(row)
                          )}
                        </th>
                      );
                    })}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {detail && selected && (
          <aside aria-label={detailLabel ?? `${name} details`} className={cn("min-w-0 space-y-2", !stackDetail && "xl:sticky xl:top-4")}>
            {selectedHidden && (
              <p className="text-xs text-muted-foreground">This row is hidden by the current search and filters.</p>
            )}
            <div key={getId(selected)}>{detail(selected, closeDetail)}</div>
          </aside>
        )}
      </div>
    </div>
  );
}
