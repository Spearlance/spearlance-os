import type { SupabaseClient } from "@supabase/supabase-js";
import type { Insights } from "@/components/pulse/ppt/insights";
import { supabase } from "@/integrations/supabase/client";
import { requireScope, type PulseSummary } from "@/lib/pulseSearch";
import type { PulseData } from "./types";

type Visibility = {
  ai?: PulseData["ai"];
  platforms?: Insights["platforms"];
  referrals?: Insights["referrals"];
  missing: string[];
};

const names: Record<string, string> = {
  chatgpt: "ChatGPT", chat_gpt: "ChatGPT", gemini: "Gemini", google_ai: "Google AI Overviews",
  google_ai_overview: "Google AI Overviews", perplexity: "Perplexity", claude: "Claude",
  copilot: "Copilot", grok: "Grok",
};
const dateLabel = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});
const format = (day: string) => dateLabel.format(new Date(day + "T00:00:00Z"));
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;

async function summary(clientId: string, from: string, to: string) {
  // The reporting RPC predates the generated types. Keep the signed-in client.
  const db: SupabaseClient = supabase;
  const { data, error } = await db.rpc("pulse_search_summary", {
    p_client_id: clientId, p_from: from, p_to: to,
  });
  if (error) throw error;
  return requireScope(data as PulseSummary | null, { clientId, from, to });
}

async function latest(clientId: string, today: string) {
  // Raw observations supply dates only. The RPC uses measured_answers, which
  // applies corrected brand labels when available and excludes empty answers.
  const { data, error } = await supabase.from("ai_query_observations")
    .select("client_id,snapshot_date").eq("client_id", clientId)
    .eq("response_status", "ok").in("verification_status", ["verified", "provider_reported"])
    .lte("snapshot_date", today).order("snapshot_date", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  const day = data?.snapshot_date;
  if (!day || data.client_id !== clientId || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today ||
    new Date(day).toISOString().slice(0, 10) !== day) return;

  const report = await summary(clientId, day, day);
  // A staff response may include unreviewed labels. Never subtract them from
  // totals, since we cannot identify the affected counts by platform.
  if (report.in_review !== 0 || !report.engines?.length) return;
  const platforms: NonNullable<Insights["platforms"]> = [];
  let checks = 0, mentions = 0;
  for (const row of report.engines) {
    if (!count(row.answers) || !row.answers || ![row.mentions, row.recommendations, row.citations]
      .every(n => count(n) && n <= row.answers)) return;
    platforms.push({
      name: Object.prototype.hasOwnProperty.call(names, row.platform) ? names[row.platform] : "Other AI",
      answers: row.answers, mentions: row.mentions, citations: row.citations, flagged: row.recommendations,
    });
    checks += row.answers;
    mentions += row.mentions;
  }
  return { ai: { checks, mentions, period: format(day) }, platforms };
}

async function recentReferrals(clientId: string, from: string, to: string) {
  // Only expose the referral aggregate. The same RPC can return private
  // portfolio spend and pending AI data on a staff session.
  const { referrals } = await summary(clientId, from, to);
  if (!referrals || !count(referrals.days) || !referrals.days || referrals.days > 28 ||
    !count(referrals.sessions)) return;
  return {
    source: "AI", sessions: referrals.sessions, partial: referrals.days < 28,
    period: format(from) + " – " + format(to) + " · " + referrals.days + " of 28 days covered",
  };
}

export async function readVisibility(clientId: string, now: Date): Promise<Visibility> {
  const ago = (n: number) => new Date(now.getTime() - n * 86400000).toISOString().slice(0, 10);
  const [scan, traffic] = await Promise.allSettled([
    latest(clientId, ago(0)),
    recentReferrals(clientId, ago(28), ago(1)),
  ]);
  const result: Visibility = { missing: [] };
  if (scan.status === "fulfilled" && scan.value) Object.assign(result, scan.value);
  else result.missing.push("AI visibility with a complete set of eligible answers");
  if (traffic.status === "fulfilled" && traffic.value) result.referrals = traffic.value;
  else result.missing.push("AI referral sessions from Microsoft Clarity");
  return result;
}
