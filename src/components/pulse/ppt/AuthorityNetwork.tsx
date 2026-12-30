import { useRef, useState, type KeyboardEvent } from "react";
import { nodeConnections, nodeGroupLabel, nodeKindLabel, relationLabel, type AuthorityGraph, type GraphNode } from "@/lib/fulfillment/authority";
import { publicUrl } from "@/lib/pulse/graph";
import "./authority-network.css";

type Props = {
  graph: AuthorityGraph;
  owner: string;
  group: string;
  setFilter: (owner: string, group: string) => void;
  browse: () => void;
};

const colors: Record<string, string> = {
  citation: "#00755f", profile: "#377ac5", maps_listing: "#c4830f",
  membership: "#c85c43", credential: "#7860ba", media_feature: "#138a99",
};
const categories = Object.keys(colors);
const checked = (node: GraphNode) => ["verified", "ai_verified"].includes(node.state);

function direct(graph: AuthorityGraph, owner: GraphNode) {
  const links = nodeConnections(graph, owner.id).filter(c =>
    c.direction === "out" && c.relation !== "shared_source" && c.node.kind !== "entity");
  return [...new Map(links.map(c => [c.node.id, c.node])).values()].sort((a, b) =>
    categories.indexOf(a.kind) - categories.indexOf(b.kind) || a.label.localeCompare(b.label));
}

// Each spoke is an actual direct relationship. The empty sector between the
// clusters leaves room for the employer/expert connection when it exists.
function positions(nodes: GraphNode[], side: number) {
  const gap = Math.max(0.45, 2 * Math.PI / Math.max(1, nodes.length));
  const groups = new Set(nodes.map(n => n.kind)).size;
  const extra = 0.54;
  const step = (2 * Math.PI - gap) / Math.max(1, nodes.length - 1 + Math.max(0, groups - 1) * extra);
  const offset = side * Math.PI + gap / 2;
  let spacing = 0;
  return nodes.map((node, i) => {
    if (i > 0 && nodes[i - 1].kind !== node.kind) spacing += extra;
    const angle = offset + step * (i + spacing);
    const radius = nodes.length > 42 && i % 2 ? 151 : 175;
    return { node, x: 200 + radius * Math.cos(angle), y: 200 + radius * Math.sin(angle) };
  });
}

type Cluster = { center: GraphNode; nodes: GraphNode[] };

function Branch({ center, nodes, side, owner, group, focusId, highlight, inspect, filter }: Cluster & {
  side: number;
  owner: string;
  group: string;
  focusId: string;
  highlight: (node?: GraphNode) => void;
  inspect: (node: GraphNode) => void;
  filter: () => void;
}) {
  const [page, setPage] = useState(0);
  const [cursor, move] = useState(0);
  const size = 56;
  const total = Math.ceil(nodes.length / size);
  const current = Math.min(page, Math.max(0, total - 1));
  const visible = nodes.slice(current * size, current * size + size);
  const matches = (node: GraphNode) => (!group || nodeGroupLabel(node.kind) === group) && (!owner || owner === center.id);
  function navigate(e: KeyboardEvent<SVGGElement>, index: number) {
    const delta: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      inspect(visible[index]);
      return;
    }
    if (!delta[e.key]) return;
    e.preventDefault();
    const next = (index + delta[e.key] + visible.length) % visible.length;
    (e.currentTarget.parentElement?.children[next] as SVGGElement)?.focus();
  }
  const points = positions(visible, side);
  return <div className="pn-branch">
    <svg
      viewBox="0 0 400 400" role="group" aria-label={center.label + " connections. Use arrow keys to explore."}>
      <circle cx="200" cy="200" r="175" fill="none" stroke="#9bb8ac" strokeDasharray="2 6" opacity=".4" />
      {points.map(({ node, x, y }) => <line key={node.id} x1="200" y1="200" x2={x} y2={y}
        stroke={colors[node.kind]} opacity={node.id === focusId ? 1 : matches(node) ? .34 : .06}
        strokeWidth={node.id === focusId ? 3 : 1.5} />)}
      <g>{points.map(({ node, x, y }, i) => {
        const color = colors[node.kind] || "#366855";
        const state = checked(node) ? "Verified" : "Needs review";
        return <g role="button" key={node.id} className="pn-point"
          aria-label={`${node.label}, ${nodeKindLabel(node)}, ${state}`}
          data-active={focusId === node.id} data-muted={!matches(node)}
          tabIndex={i === Math.min(cursor, visible.length - 1) ? 0 : -1}
          onKeyDown={e => navigate(e, i)} onFocus={() => { move(i); highlight(node); }}
          onBlur={() => highlight()} onClick={() => { move(i); inspect(node); }}
          onMouseEnter={() => highlight(node)} onMouseLeave={() => highlight()}>
          <title>{node.label}</title>
          <circle cx={x} cy={y} r="12" fill="transparent" />
          <circle cx={x} cy={y} r="7.6" fill={checked(node) ? color : "white"} stroke={color} strokeWidth="2.2" />
        </g>;
      })}</g>
    </svg>
    <button type="button" className="pn-center" data-expert={center.subtype === "expert"}
      aria-label={"Filter sources for " + center.label} aria-pressed={owner === center.id} onClick={filter}>
      <small>{nodeKindLabel(center)}</small>
      <strong title={center.label}>{center.label}</strong>
      <span>{nodes.length} {nodes.length === 1 ? "source" : "sources"}</span>
    </button>
    {total > 1 && <button className="pn-next" onClick={() => {setPage((current + 1) % total); move(0);}}>
      More · {current + 1}/{total}
    </button>}
  </div>;
}

export function AuthorityNetwork({ graph, owner, group, setFilter, browse }: Props) {
  const [expert, choose] = useState("");
  const [hover, highlight] = useState<GraphNode>();
  const [selectedId, select] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const entities = graph.nodes.filter(n => n.kind === "entity");
  const business = entities.find(n => n.id === graph.rootId && n.subtype === "business")
    ?? entities.find(n => n.subtype === "business");
  const experts = entities.filter(n => n.subtype === "expert" && n !== business);
  const person = experts.find(n => n.id === owner) ?? experts.find(n => n.id === expert) ?? experts[0];
  const branches: Cluster[] = [];
  if (business) branches.push({ center: business, nodes: direct(graph, business) });
  if (person) branches.push({ center: person, nodes: direct(graph, person) });
  const linked = graph.edges.some(e => e.source === business?.id && e.target === person?.id && e.relation === "has_expert");
  const shown = [...new Map(branches.flatMap(b => b.nodes).map(n => [n.id, n])).values()];
  if (!shown.length && experts.length < 2) return null;
  const kinds = categories.filter(k => shown.some(n => n.kind === k));
  const node = graph.nodes.find(n => n.id === selectedId);
  const url = node && checked(node) ? publicUrl(node.url) : undefined;
  const links = node ? nodeConnections(graph, node.id) : [];
  function inspect(n: GraphNode) {
    select(n.id);
    if (!dialog.current?.open) dialog.current?.showModal();
  }
  return <section className="sl-panel pn-map" aria-label="Business authority map">
    <header className="pn-head">
      <div><h2 className="sl-title">Authority map</h2>
        <p className="sl-note">Select a dot to inspect its source or a name to filter the list.</p></div>
      {experts.length > 1 && <select aria-label="Expert on the map" value={person.id}
        onChange={e => {choose(e.target.value); setFilter("", "");}}>
        {experts.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}
      </select>}
      <button type="button" className="pn-list" onClick={browse}>Browse sources</button>
    </header>
    <div className="pn-canvas">
      <div className="pn-network" data-pair={branches.length === 2}>
        {linked && <div className="pn-bridge"><span>{relationLabel("has_expert")}</span></div>}
        {branches.map(({ center, nodes }, side) => <Branch key={center.id} center={center} nodes={nodes} side={side}
          owner={owner} group={group} focusId={hover?.id || ""} highlight={highlight} inspect={inspect}
          filter={() => setFilter(center.id === owner ? "" : center.id, "")} />)}
      </div>
      <div className="pn-caption" aria-live="polite">{hover ? <><b>{nodeKindLabel(hover)}</b> · {hover.label}</> :
        <>{shown.length} connected {shown.length === 1 ? "source" : "sources"} on this map{shown.some(n => !checked(n)) && " · Hollow dots need review"}</>}
      </div>
    </div>
    <div className="pn-legend" role="group" aria-label="Highlight sources by type">
      {kinds.map(kind => {
        const label = nodeGroupLabel(kind);
        return <button key={kind} type="button" aria-pressed={group === label}
          onClick={() => setFilter("", group === label ? "" : label)}>
          <i style={{backgroundColor:colors[kind]}} />{label}<b>{shown.filter(n => n.kind === kind).length}</b>
        </button>;
      })}
      {(group || owner) && <button className="pn-clear" type="button" onClick={() => setFilter("", "")}>Clear</button>}
    </div>
    <dialog ref={dialog} className="pn-dialog" aria-label="Source details" onClose={() => select("")}>
      {node && <>
        <div className="pn-topline"><span>{nodeKindLabel(node)} · {node.state === "ai_verified" ? "AI verified" : checked(node) ? "Verified" : "Needs review"}</span>
          <button type="button" onClick={() => dialog.current?.close()}>Close</button>
        </div>
        <h3>{node.label}</h3>
        {links.map((link, i) => {
          const incoming = link.direction === "in";
          const other = link.node;
          return <div key={i} className="pn-relation">
            <b>{incoming ? other.label : node.label}</b>
            <span>{relationLabel(link.relation).toLowerCase()}</span>
            <b>{incoming ? node.label : other.label}</b>
            {other.kind !== "entity" && <button onClick={() => inspect(other)}>Inspect related record</button>}
          </div>;
        })}
        {url && <a className="sl-btn" href={url} rel="noopener noreferrer" target="_blank">Open source</a>}
      </>}
    </dialog>
  </section>;
}
