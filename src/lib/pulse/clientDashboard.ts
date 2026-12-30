import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Insights } from "@/components/pulse/ppt/insights";
import { requireScope, type PulseSummary } from "@/lib/pulseSearch";
import { parseGoogleAds, type GoogleAdsTotals } from "@/lib/pulseLeadReporting";
import { buildReport, initialSettings } from "./model";
import type { PulseData } from "./types";

export type LeadSummary = { submissions: number; unreviewed: number; sales: number; revenue: number; googleAds?: GoogleAdsTotals };
type Payload = {
  client: string; from: string; to: string; asOf: string;
  strategy: Pick<PulseData, "questions" | "authority" | "experts" | "graph" | "opportunities">;
  performance: { metrics: PulseData["metrics"]; insights: Insights };
  ranks: PulseData["ranks"]; search: PulseSummary;
  hasFit: boolean; leads: LeadSummary | null;
};
const platformNames: Record<string, string> = {
  chatgpt: "ChatGPT", chat_gpt: "ChatGPT", gemini: "Gemini", google_ai: "Google AI Overviews",
  google_ai_overview: "Google AI Overviews", perplexity: "Perplexity", claude: "Claude", copilot: "Copilot", grok: "Grok",
};
const format = (day: string) => new Date(day + "T00:00:00Z").toLocaleDateString("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});
export function projectDashboard(clientId: string, name: string, payload: Payload) {
  if (!payload || payload.client !== clientId || !payload.from || !payload.to ||
      Date.parse(payload.to) - Date.parse(payload.from) !== 89 * 86400000 ||
      new Date(payload.asOf).toISOString().slice(0,10) !== payload.to) throw new Error("Unexpected dashboard scope");
  const { from, to, leads, hasFit, ranks, strategy, performance } = payload;
  const scope = { clientId, from, to };
  const s = requireScope(payload.search, scope);
  if ("budget" in s || s.in_review !== 0 || typeof hasFit !== "boolean" ||
      (leads && ("rows" in leads || ![leads.submissions, leads.unreviewed, leads.sales, leads.revenue]
        .every(n => Number.isFinite(n) && n >= 0)))) throw new Error("Unexpected client data");
  const period = format(from) + " – " + format(to);
  const platforms = s.engines.filter(e => e.answers > 0).map(e => ({
    name: Object.prototype.hasOwnProperty.call(platformNames, e.platform) ? platformNames[e.platform] : e.platform,
    answers: e.answers, mentions: e.mentions, flagged: e.recommendations, citations: e.citations,
  }));
  const checks = platforms.reduce((n, e) => n + e.answers, 0);
  const mentions = platforms.reduce((n, e) => n + e.mentions, 0);
  const { metrics, insights } = performance;
  const report = buildReport(name, {
    ...strategy, metrics, ranks, ai: checks ? { checks, mentions, period } : undefined,
  }, initialSettings, new Date(payload.asOf));
  const activity: Insights = {
    ...insights, platforms, emptyAnswers: Math.max(0, s.checked - checks),
    referrals: s.referrals.days > 0 ? { source: "AI", sessions: s.referrals.sessions,
      period: period + " · " + s.referrals.days + " of 90 days covered", partial: s.referrals.days < 90 } : undefined,
  };
  const summary = leads && { submissions: leads.submissions, unreviewed: leads.unreviewed,
    sales: leads.sales, revenue: leads.revenue, googleAds: parseGoogleAds(leads.googleAds, from, to) };
  return { report, insights: activity, hasFit, scope, leads: summary, search: s, period };
}
export type DashboardData = ReturnType<typeof projectDashboard>;

export async function readDashboard(clientId: string, name: string, signal: AbortSignal) {
  const { data, error } = await (supabase as SupabaseClient).rpc("pulse_client_dashboard", {
    p_client_id: clientId,
  }).abortSignal(signal);
  if (error) throw error;
  return projectDashboard(clientId, name, data);
}
