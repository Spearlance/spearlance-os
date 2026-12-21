import { useState } from "react";
import { Award, Building2, Link2, UsersRound } from "lucide-react";
import { ExpertIdentity } from "@/components/expert-portal/ExpertIdentity";
import { ExpertSource, MediaFeatures } from "@/components/expert-portal/MediaFeatures";
import { BAND, Empty, Panel } from "@/components/expert-portal/ui";
import { nodeConnections, type AuthorityGraph } from "@/lib/fulfillment/authority";
import { publicUrl } from "@/lib/pulse/graph";
import type { PulseData } from "@/lib/pulse/types";
import { Searchable } from "./Insights";

const panel = "border-[#e1e7e3] p-4 sm:p-6";
const proofTypes = new Map([
  ["credential", { label: "Credential", icon: Award }],
  ["membership", { label: "Membership", icon: Building2 }],
  ["profile", { label: "Public profile", icon: Link2 }],
]);

function expertRecords(graph: AuthorityGraph | undefined, name: string) {
  if (!graph) return [];
  const experts = graph.nodes.filter(n => n.kind === "entity" && n.subtype === "expert" && n.label === name);
  // Ambiguous or missing names must never borrow another person's records.
  if (experts.length !== 1) return [];
  const verified = (state: string) => state === "verified" || state === "ai_verified";
  return nodeConnections(graph, experts[0].id)
    .filter(c => c.direction === "out" && c.relation !== "shared_source" && verified(c.state) && verified(c.node.state))
    .map(c => c.node);
}

function Opportunities({ rows }: { rows: PulseData["opportunities"] }) {
  if (!rows.length) return null;
  return (
    <Panel className={panel}>
      <h2 className="mb-2 text-base font-semibold tracking-tight">Media opportunities for your team</h2>
      <Searchable rows={rows} label="Search opportunities" terms={({ title, outlet }) => [title, outlet].join(" ")}>
        {visible => <ul className="divide-y divide-[#e1e7e3]">
          {visible.map(({ title, outlet, deadline }, i) => {
            const date = deadline && Number.isFinite(Date.parse(deadline)) ? new Date(deadline).toLocaleDateString("en-US", {
              month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
            }) : null;
            const detail = [outlet, date && "Due " + date].filter(Boolean).join(" · ");
            return <li key={i} className="py-3 last:pb-0">
              <h3 className="font-medium">{title}</h3>
              {detail && <p className="mt-1 text-sm text-stone-600">{detail}</p>}
            </li>;
          })}
        </ul>}
      </Searchable>
    </Panel>
  );
}

export function Experts({ data, portraits }: { data: PulseData; portraits?: Record<string, string> }) {
  const [selection, choose] = useState(0);
  const { experts, graph, opportunities } = data;
  const index = experts[selection] ? selection : 0;
  const person = experts[index];
  const records = person ? expertRecords(graph, person.name) : [];
  const proof = records.flatMap(record => {
    const type = proofTypes.get(record.kind);
    return type ? [<ExpertSource key={record.id} title={record.label} icon={type.icon} detail={type.label} url={publicUrl(record.url)} />] : [];
  });
  const features = records.filter(r => r.kind === "media_feature").map(r => ({
    publication: r.label, coverage_type: r.subtype || "feature", published_date: null, feature_url: publicUrl(r.url) || "",
  }));
  const portrait = person && publicUrl(portraits?.[person.name] ?? null);
  const business = graph?.nodes.find(n => n.id === graph.rootId)?.label;
  return <div className="space-y-4 text-[#10231d] [overflow-wrap:anywhere]">
    {experts.length === 2 && <div role="group" aria-label="Choose an expert" className="grid max-w-md grid-cols-2 gap-1 rounded-2xl bg-[#e6ece9] p-1">
      {experts.map((e, i) => <button type="button" key={i} aria-pressed={i === index} onClick={() => choose(i)}
        className="min-h-11 rounded-xl px-2 py-2 text-sm font-medium leading-snug text-[#50665c] aria-pressed:bg-white aria-pressed:text-[#10231d] aria-pressed:shadow-sm focus-visible:ring-2 focus-visible:ring-emerald-700">
        {e.name}
      </button>)}
    </div>}
    {experts.length > 2 && <label className="block max-w-md space-y-1 text-sm font-medium">
      <span>Choose an expert</span>
      <select value={index} onChange={e => choose(Number(e.target.value))} className="min-h-12 w-full max-w-full rounded-xl border border-[#e1e7e3] bg-white px-3 text-base">
        {experts.map((e, i) => <option key={i} value={i}>{e.name}</option>)}
      </select>
    </label>}
    {person ? <>
      <div className={BAND + " rounded-2xl p-5 text-white sm:p-7"} aria-live="polite">
        <ExpertIdentity heading="h2" name={person.name} roleTitle={person.role} business={business}
          photo={portrait ? { url: portrait, alt_text: null } : undefined} />
        {person.features > 0 && !features.length && <p className="mt-4 text-sm text-white/80">
          {person.features} media {person.features === 1 ? "feature" : "features"}
        </p>}
      </div>
      {(proof.length > 0 || features.length > 0) && <div className={proof.length && features.length ? "grid gap-4 lg:grid-cols-2" : ""}>
        {proof.length > 0 && <Panel className={panel}>
          <h3 className="mb-1 text-base font-semibold tracking-tight">Profiles and credentials</h3>
          <ul className="divide-y divide-[#e1e7e3]">{proof}</ul>
        </Panel>}
        {features.length > 0 && <Panel className={panel}>
          <h3 className="mb-1 text-base font-semibold tracking-tight">Featured in</h3>
          <MediaFeatures features={features} />
        </Panel>}
      </div>}
    </> : !opportunities.length && <Empty icon={UsersRound} title="No expert profiles to show yet" />}
    <Opportunities rows={opportunities} />
  </div>;
}
