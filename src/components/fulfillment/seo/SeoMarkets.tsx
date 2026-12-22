import { useMemo, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDate, humanize, optionsPresent } from "@/lib/fulfillment/records";
import { deviceLabel, engineLabel, marketLabel, type RankingPage } from "@/lib/fulfillment/seo";
import { ExternalAddress } from "../shared/DetailPanel";
import { RecordTable, type Column } from "../shared/RecordTable";

interface PickerProps {
  label: string;
  all: string;
  options: { key: string; label: string }[];
  value: string | null;
  onChange: (key: string | null) => void;
}

export function MarketPicker({ label, all, options, value, onChange }: PickerProps) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.key === value);
  function choose(next: string | null) {
    onChange(next);
    setOpen(false);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="h-10 w-full justify-between gap-2 sm:w-72" aria-expanded={open}>
          <span className="text-xs text-muted-foreground">{label}</span>
          <span className="min-w-0 truncate">{current?.label ?? all}</span>
          <ChevronsUpDown aria-hidden="true" className="h-4 w-4 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0">
        <Command>
          <CommandInput placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label.toLowerCase()}`} />
          <CommandList>
            <CommandEmpty>No matches found.</CommandEmpty>
            <CommandItem onSelect={() => choose(null)}>
              {all}
              {!current && <Check className="ml-auto h-4 w-4" aria-hidden="true" />}
            </CommandItem>
            {options.map((option) => (
              <CommandItem key={option.key} value={option.label} onSelect={() => choose(option.key)}>
                {option.label}
                {option.key === value && <Check className="ml-auto h-4 w-4" aria-hidden="true" />}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

const areaText = (row: RankingPage) => row.areas.map((a) => a.name + (a.proposed ? " (proposed)" : "")).join(", ");

const columns: Column<RankingPage>[] = [
  {
    key: "page",
    label: "Ranking page",
    className: "min-w-[12rem] max-w-[21rem]",
    cell: (r) => <ExternalAddress url={r.url} label={new URL(r.url).pathname} />,
    sort: (r) => r.url,
  },
  {
    key: "position",
    label: "Rank",
    numeric: true,
    cell: (r) => r.position,
    sort: (r) => r.position,
  },
  {
    key: "keyword",
    label: "Keyword",
    className: "min-w-[12rem]",
    cell: (r) => r.snapshot.keyword,
    sort: (r) => r.snapshot.keyword,
  },
  {
    key: "area",
    label: "Page area",
    className: "min-w-[10rem]",
    cell: (r) => areaText(r) || "Unassigned",
    sort: areaText,
  },
  {
    key: "market",
    label: "Keyword market",
    cell: (r) => marketLabel(r.market),
    sort: (r) => r.market,
  },
  {
    key: "location",
    label: "Search location",
    cell: (r) => r.snapshot.location || "Unknown",
    sort: (r) => r.snapshot.location,
  },
  {
    key: "date",
    label: "Last checked",
    cell: (r) => formatDate(r.snapshot.snapshot_date),
    sort: (r) => r.snapshot.snapshot_date,
  },
  { key: "match", label: "Target comparison", cell: (r) => r.match, sort: (r) => r.match },
  {
    key: "targets",
    label: "Target pages",
    className: "min-w-[12rem] max-w-[21rem]",
    cell: (r) =>
      r.targets.length
        ? r.targets.map((url) => (
            <div key={url}>
              <ExternalAddress url={url} />
            </div>
          ))
        : "None",
    sort: (r) => r.targets.join(", "),
  },
  { key: "type", label: "Page type", cell: (r) => humanize(r.pageType), sort: (r) => r.pageType },
  {
    key: "engine",
    label: "Search engine",
    cell: (r) => engineLabel(r.snapshot.search_engine),
    sort: (r) => r.snapshot.search_engine,
  },
  {
    key: "device",
    label: "Device",
    cell: (r) => deviceLabel(r.snapshot.device),
    sort: (r) => r.snapshot.device,
  },
];

export function RankingPagesTab({ pages }: { pages: RankingPage[] }) {
  const [area, setArea] = useState<string | null>(null);
  const areas = useMemo(
    () =>
      [...new Set(pages.flatMap((r) => r.areas.map((a) => a.name)))].sort().map((name) => ({ key: name, label: name })),
    [pages],
  );
  const selected = areas.some((a) => a.key === area) ? area : null;
  const rows = selected ? pages.filter((r) => r.areas.some((a) => a.name === selected)) : pages;
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <h3 className="font-medium">Which pages rank?</h3>
        <p className="text-sm text-muted-foreground">
          Each row shows an actual URL from the latest check for a keyword and search context. Page area describes where
          the page offers services. Search location tells you where the ranking was measured.
        </p>
      </div>
      <MarketPicker label="Page area" all="All areas" options={areas} value={selected} onChange={setArea} />
      <RecordTable
        name="Ranking pages"
        rows={rows}
        getId={(r) => r.id}
        columns={columns}
        initialSort={{ key: "position", direction: "asc" }}
        searchText={(r) =>
          [r.url, r.snapshot.keyword, r.market, r.snapshot.location, areaText(r), ...r.targets].join(" ")
        }
        filters={[
          {
            key: "type",
            label: "Filter by page type",
            allLabel: "All page types",
            value: (r) => r.pageType,
            options: optionsPresent(pages, (r) => r.pageType, humanize),
          },
          {
            key: "match",
            label: "Compare target pages",
            allLabel: "All comparisons",
            value: (r) => r.match,
            options: optionsPresent(
              pages,
              (r) => r.match,
              (v) => v,
            ),
          },
        ]}
        exportable
        emptyText="No ranking URLs recorded for this selection. Check Rankings for readings without a URL."
      />
    </div>
  );
}
