import { checkedGrid } from "./grids";
import { defaultCadence, type PulseCadence } from "./cadence";
import { authorityRows, displayLabel, publicUrl, pulseGraph } from "./graph";
import type { PulseData } from "./types";

export const categories = ["Performance", "Discovery", "Authority", "Expert question", "Opportunity", "Check-in", "Update"] as const;
export type Category = typeof categories[number];
export type Entry = { category: Category; body: string; assignee?: string };
export type Draft = Entry & { id: string; approved: boolean; date: string; source?: string };
export const sections = ["Performance", "Strategy", "Experts"] as const;
export type Section = typeof sections[number];
export type PulseReport = {
  name: string;
  asOf: string;
  feed: (Entry & { date: string })[];
  data: PulseData;
  sections: Section[];
};
export type Settings = { cadence: PulseCadence; drafts: Draft[]; sections: Section[] };
export const initialSettings: Settings = { cadence: defaultCadence, drafts: [], sections: [...sections] };

export function needsReply(entry: Entry) {
  return ["Expert question", "Check-in", "Opportunity"].includes(entry.category);
}

// Derived on demand from stored facts. No background process, messages or writes.
// Keep suggestions separate from the durable review queue until a person chooses one.
export function suggestions(data: PulseData): Entry[] {
  const result: Entry[] = [];
  const metric = data.metrics[0];
  if (metric) {
    const comparison = metric.previous == null ? "" : ` The previous period had ${metric.previous.toLocaleString("en-US")}.`;
    result.push({ category: "Performance", body: `${metric.label} totaled ${metric.value.toLocaleString("en-US")} for ${metric.period}.${comparison}` });
  }
  const rank = data.ranks.find(r => r.previous != null && r.current !== r.previous) ?? data.ranks[0];
  if (rank) {
    const show = (n: number) => rank.channel === "Maps" ? `in the top three at ${n} of ${rank.points} points` : `at #${n}`;
    result.push({ category: "Performance", body: `On ${rank.date}, you appeared ${show(rank.current)} for “${rank.keyword}”${rank.location ? " in " + rank.location : ""} on Google ${rank.channel}.` });
  }
  if (data.questions.length) {
    const covered = data.questions.filter(q => q.coverage === "adequate").length;
    result.push({ category: "Discovery", body: `We've mapped ${data.questions.length} buyer questions. Your website fully answers ${covered} of them.` });
  }
  const verified = data.authority.filter(item => item.verified).length;
  if (verified) result.push({ category: "Authority", body: `We've verified ${verified} of the ${data.authority.length} sources on your Business Authority Map.` });
  const questions = data.questions.filter(q => q.coverage === "unanswered" || q.coverage === "partial");
  for (const q of questions.slice(0, 3)) result.push({ category: "Expert question", body: q.question });
  for (const o of data.opportunities.slice(0, 5)) {
    const detail = [o.outlet, o.title, o.deadline && "Due " + o.deadline].filter(Boolean).join(" · ");
    result.push({ category: "Opportunity", body: `${detail}. Would you like to contribute?` });
  }
  result.push({ category: "Check-in", body: "How well have recent inquiries matched the services you want to grow?" });
  return result.filter(row => row.body.length <= 500);
}

// A public link is a frozen approval, never a live read of drafts or replies.
// Strip private opportunity lists, IDs, internal drafts, cadence and unrelated fields.
export function buildReport(name: string, source: PulseData, settings: Settings, now = new Date()): PulseReport {
  const has = (section: Section) => settings.sections.includes(section);
  const experts = has("Experts") ? source.experts.filter(e => displayLabel(e.name)).map(({name, role, features}) =>
    ({name: displayLabel(name), role: displayLabel(role) || undefined, features})) : [];
  const graph = has("Strategy") && source.graph ? pulseGraph(source.graph, experts) : undefined;
  const feed = settings.drafts.filter(d => d.approved && d.body.trim())
    .map(({ category, body, date, assignee }) => ({ category, body, date, assignee }));
  return {
    name, asOf: now.toISOString(), sections: [...settings.sections], feed,
    data: {
      questions: has("Strategy") ? source.questions.map(({question, stage, coverage, page, pendingReview}) => ({question, stage, coverage, page, pendingReview})) : [],
      graph,
      authority: graph ? authorityRows(graph) : has("Strategy") ? source.authority.map(({group, name, verified, url}) =>
        ({group, name, verified, url: verified ? publicUrl(url) : undefined})) : [],
      metrics: has("Performance") ? source.metrics.map(({label, value, previous, period}) => ({label, value, previous, period})) : [],
      ai: has("Performance") && source.ai ? { checks: source.ai.checks, mentions: source.ai.mentions, period: source.ai.period } : undefined,
      ranks: has("Performance") ? source.ranks.map(({keyword, location, channel, date, current, previous, previousDate, points, grid}) =>
        ({keyword, location, channel, date, current, previous, previousDate, points,
          grid: channel === "Maps" ? checkedGrid(grid, points, current) : undefined})) : [],
      experts,
      opportunities: has("Experts") ? feed.filter(e => e.category === "Opportunity").map(e => ({title: e.body})) : [],
    },
  };
}
