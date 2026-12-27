import { useState } from "react";
import { Panel, CountChange } from "@/design/Primitives";
import type { PulseData } from "@/lib/pulse/types";
import { num, pct, type Insights } from "./insights";

type Props = { data: PulseData; insights: Insights };
export function Outcomes({ data, insights }: Props) {
  const { search, comparison } = insights;
  const ctr = search && search.impressions ? search.clicks / search.impressions : null;
  const prev = search?.previousClicks != null && search.previousImpressions ? search.previousClicks / search.previousImpressions : null;
  if (!data.metrics.length) return null;
  return <Panel label="Search and website activity" className="pr-period">
    <div className="pr-head">
      <h2 className="sl-title">{data.metrics[0].period}</h2>
      {data.metrics.some(m => m.previous != null) && <span className="sl-note">Compared with {comparison}</span>}
    </div>
    <div className="pr-outcomes">
      {data.metrics.map(({ value, previous, label }, i) => <div key={i}>
        <h3>{label}</h3><p className="pr-number">{num(value)}</p>
        {previous != null && <p><CountChange value={value} previous={previous} /> from {num(previous)}</p>}
      </div>)}
      {ctr !== null && <div><h3>Click-through rate</h3><p className="pr-number">{pct(ctr, 1, 2)}</p>
        {prev != null && <p>Previously {pct(prev, 1, 2)}</p>}</div>}
    </div>
    <p className="sl-note">{search && "Google Search Console measures clicks and impressions. "}
      {data.metrics.some(m => m.label === "Form submissions") && "Duda counts contact form submissions, which may include repeats and spam."}</p>
  </Panel>;
}

export function Answers({ data, insights }: Props) {
  const { platforms, emptyAnswers } = insights;
  const [field, set] = useState<"mentions" | "citations" | "flagged">("mentions");
  if (!platforms?.length || !data.ai?.checks) return null;
  const options = { mentions: "Mentions", citations: "Citations", flagged: "Recommendations" };
  const count = platforms.reduce((n, r) => n + (r[field] ?? 0), 0);
  const n = platforms.reduce((sum, r) => sum + r.answers, 0);
  if (!n) return null;
  return <Panel className="pr-ai">
    <div className="pr-head">
      <div><h2 tabIndex={-1} className="sl-title">AI visibility</h2><small>Search checks · {data.ai.period}</small></div>
      <div className="pr-switch" role="group" aria-label="Choose AI measurement">
        {(Object.keys(options) as (keyof typeof options)[]).map(k => platforms.every(r => r[k] != null) &&
          <button key={k} aria-pressed={k === field} onClick={() => set(k)}>{options[k]}</button>)}
      </div>
    </div>
    <div className="pr-breakdown">
      <div aria-live="polite">
        <p className="pr-number">{pct(count, n)}</p>
        <p>{count} of {n} answers {field === "mentions" ? "mentioned you." : field === "citations" ? "cited your website." : "were flagged as explicit recommendations."}</p>
      </div>
      <div>{platforms.map(p => <div key={p.name} className="pr-bar">
        <div><span>{p.name}</span><span>{p[field]} of {p.answers} · <b>{pct(p[field] ?? 0, p.answers, 0)}</b></span></div>
        <div><i style={{ width: pct(p[field] ?? 0, p.answers, 2) }} /></div>
      </div>)}</div>
    </div>
    <small>{emptyAnswers ? `${emptyAnswers} checks returned no answer and are excluded. ` : ""}Each answer counts once per measure. {field === "flagged" ? "This count uses explicit recommendation flags. Some recommendations may go undetected." : "A trend needs another scan of the same questions."}</small>
  </Panel>;
}

export function Traffic({ insights }: { insights: Insights }) {
  const { search: s, referrals: ref } = insights;
  if (s?.aiClicks == null && !ref) return null;
  return <Panel className="pr-traffic">
    <h2 className="sl-title">Traffic from AI</h2>
    {s?.aiClicks != null && <div>
      <div><b>Google AI search</b><small>Search Console · Same 28 days</small></div>
      <div><strong>{num(s.aiClicks)} clicks</strong>{s.previousAiClicks != null && <small>Previously {num(s.previousAiClicks)}</small>}</div>
      {s.aiImpressions != null && <div><strong>{num(s.aiImpressions)} impressions</strong>{s.previousAiImpressions != null && <small>Previously {num(s.previousAiImpressions)}</small>}</div>}
    </div>}
    {ref && <div>
      <div><b>{ref.source} referrals</b><small>Microsoft Clarity · {ref.period}</small></div>
      <div><strong>{num(ref.sessions)} sessions</strong>{ref.partial && <small>Partial coverage</small>}</div>
    </div>}
    <p className="sl-note">Google AI clicks may overlap with Search totals. Referral sessions count visits from identifiable links. We keep these measures separate.</p>
  </Panel>;
}

export function Pages({ pages }: { pages: NonNullable<Insights["search"]>["pages"] }) {
  if (!pages?.length) return null;
  return <Panel className="pr-organic">
    <h2 className="sl-title">Top pages from Google Search</h2>
    <small>Search Console · Ranked by clicks over the same 28 days</small>
    <table><thead><tr><th scope="col">Page</th><th scope="col">Clicks</th><th scope="col">Impressions</th></tr></thead>
      <tbody>{pages.map(row => <tr key={row.path}>
        <th scope="row">{row.path === "/" ? "Homepage" : row.path}</th>
        <td>{num(row.clicks)}</td><td>{num(row.impressions)}</td>
      </tr>)}</tbody>
    </table>
  </Panel>;
}

export function Ratings({ insights }: { insights: Insights }) {
  if (!insights.reviews?.length) return null;
  return <Panel className="pr-traffic">
    <h2 className="sl-title">Google Business Profile reviews</h2>
    <small>{insights.profileMonth} · Recorded totals for each profile</small>
    {insights.reviews.map((row, i) => <div key={row.city + i}>
      <b>{row.city}</b><span>{row.rating.toFixed(1)} out of 5</span><span>{num(row.count)} reviews</span>
    </div>)}
  </Panel>;
}
