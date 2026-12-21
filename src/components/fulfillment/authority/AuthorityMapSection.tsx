import { useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  GRAPH_STATE_DESCRIPTIONS,
  GRAPH_STATE_LABELS,
  nodeConnections,
  nodeKindLabel,
  nodeSubtypeLabel,
  ratingLabel,
  relationLabel,
  type AuthorityGraph,
  type GraphNode,
  type GraphState,
} from "@/lib/fulfillment/authority";
import { formatDateTime } from "@/lib/fulfillment/work";
import { formatNumber } from "@/lib/fulfillment/records";
import { TonePill } from "../shared/badges";
import { DetailPanel, ExternalAddress, Field, Fields, None, Section } from "../shared/DetailPanel";
import { RecordTable, type Column } from "../shared/RecordTable";
import { AuthorityGraphView, AuthorityLegend } from "./AuthorityGraphView";

/** Solid, dashed and dotted outlines repeat the line styles of the map. */
export function GraphStateBadge({ state }: { state: GraphState }) {
  if (state === "ai_verified") return <TonePill tone="sky">{GRAPH_STATE_LABELS[state]}</TonePill>;
  if (state === "verified") {
    return (
      <TonePill tone="neutral" className="border-foreground/60 text-foreground">
        {GRAPH_STATE_LABELS[state]}
      </TonePill>
    );
  }
  return (
    <TonePill tone="dashed" className={state === "proposed" ? "border-dotted italic" : undefined}>
      {GRAPH_STATE_LABELS[state]}
    </TonePill>
  );
}

function Totals({ graph }: { graph: AuthorityGraph }) {
  const t = graph.totals;
  const tiles: [string, string, string][] = [
    ["backlinks", "Backlinks", formatNumber(t.backlinks)],
    ["referring-domains", "Referring domains", formatNumber(t.referringDomains)],
    ["reviews", "Reviews", formatNumber(t.reviews)],
    ["average-rating", "Average rating", ratingLabel(t.averageRating)],
    ["competitor-listings", "Competitor listings", formatNumber(t.competitorListings)],
  ];
  return (
    <ul aria-label="Totals" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {tiles.map(([key, label, value]) => (
        <li key={key} className="rounded-md border bg-card p-3">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-semibold leading-none tabular-nums" data-testid={`authority-total-${key}`}>
            {value}
          </p>
          {key === "average-rating" && t.averageRating === null && (
            <p className="mt-2 text-xs text-muted-foreground">No rated reviews yet.</p>
          )}
        </li>
      ))}
    </ul>
  );
}

function NodeDetail({ graph, node, onClose, clientView }: {
  graph: AuthorityGraph; node: GraphNode; onClose: () => void; clientView?: boolean;
}) {
  const connections = nodeConnections(graph, node.id);
  const subtype = nodeSubtypeLabel(node);
  const detail = (
    <DetailPanel
      eyebrow={`Selected ${nodeKindLabel(node).toLowerCase()}`}
      title={node.label}
      onClose={onClose}
      badges={<GraphStateBadge state={node.state} />}
    >
      <Section title="On the map">
        {node.state === "proposed" && (
          <p className="rounded-md border border-dotted border-muted-foreground/60 p-2 text-sm text-muted-foreground">
            This is a proposed opportunity. It is an idea to pursue and does not exist yet.
          </p>
        )}
        <Fields>
          <Field label="Kind">{nodeKindLabel(node)}</Field>
          {subtype && <Field label="Detail">{subtype}</Field>}
          <Field label="Status" wide>
            {GRAPH_STATE_LABELS[node.state]}. {GRAPH_STATE_DESCRIPTIONS[node.state]}
          </Field>
          {!clientView && node.reviewedAt && <Field label="AI source check" wide>{formatDateTime(node.reviewedAt)}</Field>}
          {!clientView && node.reviewNote && <Field label="What was checked" wide>{node.reviewNote}</Field>}
          {!clientView && node.evidenceUrl && node.evidenceUrl !== node.url && (
            <Field label="Evidence" wide><ExternalAddress url={node.evidenceUrl} /></Field>
          )}
          {node.url && (
            <Field label="Link" wide>
              <ExternalAddress url={node.url} label={clientView ? "Open source" : undefined} />
            </Field>
          )}
        </Fields>
      </Section>
      <Section title={`Connections (${connections.length})`}>
        {connections.length === 0 ? (
          <None>Nothing is linked to this record.</None>
        ) : (
          <ul className="space-y-2">
            {connections.map((c) => (
              <li key={`${c.direction}:${c.node.id}:${c.relation}`} className="space-y-1 rounded-md border p-2">
                <p className="break-words text-sm">
                  <span className="text-muted-foreground">
                    {c.direction === "out" || c.relation === "shared_source" ? `${relationLabel(c.relation)}: ` : `${relationLabel(c.relation)}, from: `}
                  </span>
                  <span className="font-medium">{c.node.label}</span>
                </p>
                <GraphStateBadge state={c.state} />
              </li>
            ))}
          </ul>
        )}
      </Section>
      {!clientView && <p className="text-xs text-muted-foreground">The full record is in the tables further down this page.</p>}
    </DetailPanel>
  );
  if (!clientView) return detail;
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#10231d]/50" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={event => event.preventDefault()}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[85dvh] max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] shadow-xl outline-none sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-3xl [&>div]:border-none [&>div>div:first-child]:sticky [&>div>div:first-child]:top-0 [&>div>div:first-child]:bg-white [&_a]:text-emerald-800 [&_button]:h-11 [&_button]:w-11"
        >
          <Dialog.Title className="sr-only">{node.label}</Dialog.Title>
          {detail}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface NodeRow {
  node: GraphNode;
  /** The record this one hangs from, when there is one. */
  parentLabel: string | null;
  relation: string | null;
}

const NODE_COLUMNS: Column<NodeRow>[] = [
  { key: "name", label: "Name", className: "min-w-[14rem]", cell: (r) => r.node.label, sort: (r) => r.node.label },
  { key: "kind", label: "Kind", cell: (r) => nodeKindLabel(r.node), sort: (r) => nodeKindLabel(r.node) },
  {
    key: "detail",
    label: "Detail",
    cell: (r) => nodeSubtypeLabel(r.node) ?? "",
    sort: (r) => nodeSubtypeLabel(r.node),
  },
  {
    key: "status",
    label: "Status",
    cell: (r) => <GraphStateBadge state={r.node.state} />,
    sort: (r) => GRAPH_STATE_LABELS[r.node.state],
  },
  {
    key: "relation",
    label: "Link",
    cell: (r) => (r.relation ? relationLabel(r.relation) : ""),
    sort: (r) => (r.relation ? relationLabel(r.relation) : null),
  },
  {
    key: "parent",
    label: "Linked from",
    cell: (r) => r.parentLabel ?? <span className="text-muted-foreground">Centre of the map</span>,
    sort: (r) => r.parentLabel,
    csv: (r) => r.parentLabel ?? "",
  },
];

// Keep the phone table readable without horizontal scrolling. The sheet shows all fields.
const CLIENT_COLUMNS = NODE_COLUMNS.map(column => ({
  ...column,
  className: column.key === "name" ? "break-words [overflow-wrap:anywhere]"
    : column.key === "status" ? "w-32" : "hidden lg:table-cell",
}));

/** The totals strip, the relationship map and the same records as a table. */
export function AuthorityMapSection({ graph, clientView = false }: { graph: AuthorityGraph; clientView?: boolean }) {
  const [view, setView] = useState("map");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);

  const rows = useMemo<NodeRow[]>(() => {
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    return graph.nodes.map((node) => {
      const incoming = graph.edges.find((e) => e.target === node.id && e.relation !== "shared_source");
      return {
        node,
        parentLabel: incoming ? (byId.get(incoming.source)?.label ?? null) : null,
        relation: incoming?.relation ?? null,
      };
    });
  }, [graph]);

  const selected = selectedId ? (graph.nodes.find((n) => n.id === selectedId) ?? null) : null;

  const closeMapDetail = () => {
    // Send focus back to the record on the map that opened the panel.
    const id = selectedId;
    setSelectedId(null);
    if (!id || !mapRef.current) return;
    const nodes = Array.from(mapRef.current.querySelectorAll<SVGGElement>("[data-node-id]"));
    nodes.find((el) => el.getAttribute("data-node-id") === id)?.focus();
  };

  return (
    <section aria-labelledby="authority-map-title" className="space-y-4">
      {!clientView && <Totals graph={graph} />}

      <div className={clientView ? "sr-only" : "space-y-1"}>
        <h2 id="authority-map-title" className="text-lg font-semibold">
          Relationship map
        </h2>
        <p className="text-sm text-muted-foreground">
          Select a dot to see the source and its connections. Zoom in and drag to explore the network.
        </p>
      </div>

      {graph.nodes.length === 0 ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Nothing has been recorded for the map yet.
          </CardContent>
        </Card>
      ) : (
        <Tabs value={view} onValueChange={setView} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TabsList aria-label="Map view" className={clientView ? "h-auto rounded-2xl bg-[#e6ece9] [&>button]:min-h-11 [&>button]:rounded-xl" : undefined}>
              <TabsTrigger value="map">Map</TabsTrigger>
              <TabsTrigger value="table" aria-label="View as table">{clientView ? "Table" : "View as table"}</TabsTrigger>
            </TabsList>
            {clientView ? (view === "map" && <p className="text-sm text-[#50665c]">Tap a dot to see its connections.</p>)
              : <AuthorityLegend graph={graph} />}
          </div>
          <TabsContent value="map" className="mt-0">
            <div className={selected && !clientView ? "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]" : undefined}>
              <div className="min-w-0 space-y-2">
                {!graph.rootId && (
                  <p className="text-sm text-muted-foreground">
                    No business record has been set as the centre of the map yet, so the centre is empty.
                  </p>
                )}
                <div ref={mapRef}>
                  <AuthorityGraphView
                    graph={graph}
                    clientView={clientView}
                    selectedId={selectedId}
                    onSelect={(id) => setSelectedId((current) => (current === id ? null : id))}
                  />
                </div>
                {clientView ? <div className="px-1 pt-2"><AuthorityLegend graph={graph} /></div> : <p className="text-xs text-muted-foreground sm:hidden">
                  Choose “View as table” to read the full list.
                </p>}
              </div>
              {selected && (clientView ? (
                <NodeDetail key={selected.id} graph={graph} node={selected} onClose={closeMapDetail} clientView />
              ) : (
                <aside aria-label="Record details" className="min-w-0 max-h-[65vh] overflow-y-auto xl:sticky xl:top-4">
                  <NodeDetail key={selected.id} graph={graph} node={selected} onClose={closeMapDetail} />
                </aside>
              ))}
            </div>
          </TabsContent>
          <TabsContent value="table" className={clientView ? "mt-0 [&_input]:h-11 [&_input]:text-base [&_table]:bg-white" : "mt-0"}>
            <RecordTable
              name="Records on the map"
              rows={rows}
              getId={(r) => r.node.id}
              columns={clientView ? CLIENT_COLUMNS : NODE_COLUMNS}
              searchText={(r) => `${r.node.label} ${nodeKindLabel(r.node)} ${r.parentLabel ?? ""}`}
              initialSort={{ key: "kind", direction: "asc" }}
              exportable={!clientView}
              stackDetail={clientView}
              emptyText="Nothing has been recorded for the map yet."
              detailLabel="Record details"
              detail={(row, onClose) => <NodeDetail graph={graph} node={row.node} onClose={onClose} clientView={clientView} />}
            />
          </TabsContent>
        </Tabs>
      )}
      {clientView && <Totals graph={graph} />}
    </section>
  );
}
