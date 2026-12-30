import { useRef, useState } from "react";
import { nodeConnections, nodeGroupLabel, type GraphNode } from "@/lib/fulfillment/authority";
import { publicUrl } from "@/lib/pulse/graph";
import type { PulseData } from "@/lib/pulse/types";
import { AuthorityNetwork } from "./AuthorityNetwork";
import "./strategy.css";

type Props = { data: PulseData };
const pageSize = 12;
const coverage = {
  adequate: ["Answered", "Your website answers this question in full."],
  partial: ["Partial answer", "Your website covers part of this question. A more specific answer could help visitors decide what to do next."],
  unanswered: ["Unanswered", "We couldn’t find an answer on your website. This could be a good addition to your FAQs."],
  needs_review: ["Needs review", "We found a possible answer and still need to check it for accuracy."],
  unknown: ["Not evaluated", "We haven’t checked your website for this answer yet."],
};

function Source({ title, url }: { title: string; url?: string | null }) {
  const href = publicUrl(url);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="ps-link">
    {title} <span aria-hidden>↗</span>
  </a> : <span>{title}</span>;
}

function Search({ label, value, change }: { label: string; value: string; change: (v: string) => void }) {
  return <label className="ps-search">
    <svg aria-hidden width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
      <circle cx="8" cy="8" r="6" /><path d="m13 13 5 5" />
    </svg>
    <input type="search" aria-label={label} placeholder={label} value={value} onChange={e => change(e.target.value)} />
  </label>;
}

function More({ count, limit, more }: { count: number; limit: number; more: () => void }) {
  return count > limit ? <button type="button" className="ps-action" onClick={more}>
    Show {Math.min(count - limit, pageSize)} more
  </button> : null;
}

function Count({ count, label, clear }: { count: number; label: string; clear?: () => void }) {
  return <div className="ps-count">
    <span role="status">{count || "No"} {label}{count === 1 ? "" : "s"}{count ? "" : " found"}</span>
    {clear && <button type="button" className="ps-action" onClick={clear}>Clear filters</button>}
  </div>;
}

export function Questions({ data: { questions } }: Props) {
  const [status, choose] = useState("");
  const [stage, setStage] = useState("");
  const [search, find] = useState("");
  const [limit, show] = useState(pageSize);
  const stages = [...new Set(questions.map(q => q.stage).filter(Boolean))];
  const totals = Object.keys(coverage).map(key => ({ key, count: questions.filter(q => q.coverage === key).length }))
    .filter(t => t.count);
  const list = questions.filter(q => (!status || status === q.coverage) && (!stage || stage === q.stage)
    && q.question.toLowerCase().includes(search.toLowerCase().trim()));
  const clear = () => { choose(""); setStage(""); find(""); show(pageSize); };
  if (!questions.length) return <p className="sl-note">No questions have been mapped yet.</p>;
  return <div className="ps-split">
    <section className="sl-panel ps-box">
      <h2 className="sl-title">Website coverage</h2>
      <p className="ps-big">{questions.filter(q => q.coverage === "adequate").length} <span>of {questions.length} answered</span></p>
      {questions.some(q => q.pendingReview) && <p className="sl-note">Preliminary coverage. Your team is still reviewing the answers.</p>}
      <div className="ps-track" aria-hidden>{totals.map(t =>
        <i className="ps-dot" data-kind={t.key} key={t.key} style={{ flex: t.count }} />)}</div>
      <div className="ps-menu" role="group" aria-label="Filter by answer status">
        {totals.map(({ key, count }) =>
          <button type="button" key={key} aria-pressed={status === key}
            onClick={() => { choose(status === key ? "" : key); show(pageSize); }}>
            <i className="ps-dot" data-kind={key} />{coverage[key as keyof typeof coverage][0]}<b>{count}</b>
          </button>)}
      </div>
    </section>
    <section className="sl-panel ps-box" aria-label="Buyer questions">
      <div className="ps-tools">
        <Search label="Find a question" value={search} change={v => { find(v); show(pageSize); }} />
        {stages.length > 1 && <select aria-label="Buyer stage" value={stage} onChange={e => { setStage(e.target.value); show(pageSize); }}>
          <option value="">All stages</option>
          {stages.map(s => <option key={s}>{s}</option>)}
        </select>}
      </div>
      <Count label="question" count={list.length} clear={status || search || stage ? clear : undefined} />
      {list.slice(0, limit).map((q, i) => <details key={q.question + i} className="ps-detail">
        <summary><span>{q.question}</span><small><i className="ps-dot" data-kind={q.coverage} />{coverage[q.coverage][0]}</small>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
        </summary>
        <div className="sl-note">
          {q.stage && <strong>{q.stage}</strong>}
          <p>{coverage[q.coverage][1]}</p>
          {publicUrl(q.page) && <Source title="See website page" url={q.page} />}
        </div>
      </details>)}
      <More count={list.length} limit={limit} more={() => show(limit + pageSize)} />
    </section>
  </div>;
}

const verified = (state: string) => state === "verified" || state === "ai_verified";

// Only direct links identify an owner. Shared evidence never transfers a credential.
function connections(graph: PulseData["graph"], owner: GraphNode, confirmedOnly = false) {
  if (!graph) return [];
  return nodeConnections(graph, owner.id).filter(c => c.direction === "out" && c.relation !== "shared_source"
    && c.node.kind !== "entity" && (!confirmedOnly || (verified(c.state) && verified(c.node.state)))).map(c => c.node);
}

type Row = PulseData["authority"][number];
function SourceDial({ rows }: { rows: Row[] }) {
  const total = rows.filter(r => r.verified).length;
  const size = rows.length;
  if (!size) return <p className="sl-note">No authority sources linked yet.</p>;
  if (total === size) return <div className="ps-verified">
    <p className="ps-big">{total} <span>source checks</span></p>
    <p className="sl-note">Showing verified records only.</p>
  </div>;
  return <div className="ps-dial">
    <svg aria-hidden viewBox="0 0 200 200">
      <circle cx="100" cy="100" r="87" pathLength="100" fill="none" stroke="var(--sl-line)" strokeWidth="12" />
      {!!size && <circle cx="100" cy="100" r="87" pathLength="100" fill="none" stroke="var(--sl-accent)"
        strokeWidth="12" strokeDasharray={100 * total / size + " 100"} transform="rotate(-90 100 100)" />}
    </svg>
    <span><b>{total}</b> of {size}<small>Sources verified</small></span>
  </div>;
}

export function Authority({ data }: Props) {
  const listRef = useRef<HTMLElement>(null);
  const [owner, select] = useState("");
  const [group, choose] = useState("");
  const [status, filter] = useState("");
  const [search, find] = useState("");
  const [limit, show] = useState(pageSize);
  const owners = data.graph?.nodes.filter(n => n.kind === "entity") ?? [];
  const person = owners.find(n => n.id === owner);
  const rows: Row[] = person ? connections(data.graph, person).map(n => ({
    name: n.label, group: nodeGroupLabel(n.kind), verified: verified(n.state), url: n.url ?? undefined,
  })) : data.authority;
  const groups = [...new Set(rows.map(r => r.group))];
  const matches = rows.filter(r => (!group || group === r.group) && (!status || r.verified === (status === "verified"))
    && (r.name + " " + r.group).toLowerCase().includes(search.toLowerCase().trim()));
  const clear = () => { filter(""); choose(""); find(""); show(pageSize); select(""); };
  return <>
    {data.graph && <AuthorityNetwork graph={data.graph} owner={owner} group={group}
      setFilter={(id, category) => { clear(); select(id); choose(category); }}
      browse={() => {
        listRef.current?.focus({ preventScroll: true });
        listRef.current?.scrollIntoView({ block: "start" });
      }} />}
    <div className="ps-split">
    <section className="sl-panel ps-box">
      <h2 className="sl-title">Source verification</h2>
      {owners.length > 0 && <select className="ps-select" aria-label="Sources linked to" value={owner}
        onChange={e => { clear(); select(e.target.value); }}>
        <option value="">Business and experts</option>
        {owners.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}
      </select>}
      <SourceDial rows={rows} />
      <div className="ps-menu" role="group" aria-label="Filter by source type">
        {groups.map(name => {
          const items = rows.filter(r => r.group === name);
          return <button type="button" key={name} aria-pressed={name === group}
            onClick={() => { choose(name === group ? "" : name); show(pageSize); }}>
            {name}<b>{items.every(r => r.verified) ? items.length : items.filter(r => r.verified).length + " / " + items.length}</b>
          </button>;
        })}
      </div>
    </section>
    <section ref={listRef} tabIndex={-1} className="sl-panel ps-box ps-sources" aria-label="Authority sources">
      <h2 className="sl-title">Source list</h2>
      <div className="ps-tools">
        <Search label="Search sources" value={search} change={v => { find(v); show(pageSize); }} />
        {data.authority.some(r => !r.verified) && <select aria-label="Verification" value={status} onChange={e => { filter(e.target.value); show(pageSize); }}>
          <option value="">All statuses</option><option value="verified">Verified</option><option value="review">Needs review</option>
        </select>}
      </div>
      <Count label="source" count={matches.length} clear={search || status || owner || group ? clear : undefined} />
      {matches.slice(0, limit).map((row, i) => <div className="ps-line" key={i}>
        <div><Source title={row.name} url={row.verified ? row.url : undefined} /><small>{row.group}</small></div>
        <small><i className="ps-dot" data-kind={row.verified ? "adequate" : "partial"} />{row.verified ? "Verified" : "Needs review"}</small>
      </div>)}
      <More count={matches.length} limit={limit} more={() => show(limit + pageSize)} />
    </section>
    </div>
  </>;
}

export function Experts({ data: { graph, experts, opportunities } }: Props) {
  const [index, choose] = useState(0);
  const [search, find] = useState("");
  const [limit, show] = useState(pageSize);
  const current = experts[index] ? index : 0;
  const person = experts[current];
  const nodes = graph?.nodes.filter(n => n.kind === "entity" && n.subtype === "expert" && n.label === person?.name);
  const records = nodes?.length === 1 ? connections(graph, nodes[0], true) : [];
  const coverage = records.filter(n => n.kind === "media_feature");
  const proof = records.filter(n => ["profile", "membership", "credential"].includes(n.kind));
  const matches = opportunities.filter(o => [o.title, o.outlet].join(" ").toLowerCase().includes(search.toLowerCase().trim()));
  if (!person && !opportunities.length) return <p className="sl-note">No expert profiles to show yet.</p>;
  return <div className="ps-split">
    {person && <section className="sl-panel ps-box">
      <h2 className="sl-title">Your team</h2>
      <div className="ps-menu" role="group" aria-label="Choose an expert">
        {experts.map((e, i) => <button type="button" key={i} aria-pressed={current === i} onClick={() => choose(i)}>
          <span className="ps-avatar" aria-hidden>{e.name.split(" ").slice(0, 2).map(word => word[0]).join("")}</span>{e.name}
        </button>)}
      </div>
    </section>}
    <div className="ps-stack">
      {person && <section className="sl-panel ps-box">
        <header aria-live="polite">
          <h2 className="ps-name">{person.name}</h2>
          <p className="sl-note">{person.role}</p>
        </header>
        {proof.length > 0 && <><h3 className="sl-title">Profiles and credentials</h3>
          {proof.map(r => <div key={r.id} className="ps-line"><Source title={r.label} url={r.url} />
            <small>{r.kind === "profile" ? "Public profile" : r.kind === "credential" ? "Credential" : "Membership"}</small></div>)}</>}
        <h3 className="sl-title">Media features</h3>
        {coverage.length ? coverage.map(r => <div key={r.id} className="ps-line">
          <Source title={r.label} url={r.url} /><small className="ps-format">{r.subtype?.replace(/_/g, " ")}</small>
        </div>) : <p className="sl-note">{person.features > 0 ? person.features + (person.features === 1 ? " feature" : " features") : "No media features listed yet."}</p>}
      </section>}
      {opportunities.length > 0 && <section className="sl-panel ps-box">
        <h2 className="sl-title">Media opportunities for your team</h2>
        {opportunities.length > 6 && <Search label="Search opportunities" value={search} change={v => { find(v); show(pageSize); }} />}
        {matches.slice(0, limit).map(({ title, outlet, deadline }, i) => {
          const date = deadline && Number.isFinite(Date.parse(deadline)) &&
            new Date(deadline).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
          return <div className="ps-line" key={i}><div>{title}<small>{[outlet, date && "Due " + date].filter(Boolean).join(" · ")}</small></div></div>;
        })}
        {!matches.length && <p role="status" className="sl-note">No matching opportunities.</p>}
        <More count={matches.length} limit={limit} more={() => show(limit + pageSize)} />
      </section>}
    </div>
  </div>;
}
