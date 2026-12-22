/** Types and small helpers for the AI Visibility screen. Stored records only: nothing here asks an AI platform anything. */

export const NO_FIGURE = "Not recorded";

export interface AiFigures {
  observations: number;
  prompts_tested: number;
  valid_responses: number;
  failed_responses: number;
  empty_responses: number;
  brand_mentions: number;
  explicit_recommendations: number;
  cited_answers: number;
  website_citations: number;
  total_citations: number;
  /** 0 to 1, or null when there were no valid responses. */
  mention_rate: number | null;
  /** 0 to 1, or null when nothing was cited. */
  citation_share: number | null;
  average_position: number | null;
}

export interface AiPlatformFigures extends AiFigures {
  ai_platform: string;
}

export interface AiEntityShare {
  entity_type: "client" | "competitor" | "other";
  competitor_id: string | null;
  name: string;
  mentions: number;
  mention_share: number | null;
  citations: number;
  citation_share: number | null;
}

export interface AiCostRow {
  source: string;
  unit_type: string;
  cost_currency: string | null;
  runs: number;
  unit_count: number | null;
  cost_amount: number | null;
}

export interface AiOverview {
  client_id: string;
  from: string;
  to: string;
  ai_platform: string;
  summary: AiFigures;
  previous_period: { from: string; to: string; summary: AiFigures };
  platforms: AiPlatformFigures[];
  shares: AiEntityShare[];
  costs: AiCostRow[];
}

export interface AiTrendPoint {
  period_start: string;
  /** "all" for every platform together, otherwise a platform key. */
  ai_platform: string;
  observations: number;
  valid_responses: number;
  failed_responses: number;
  brand_mentions: number;
  mention_rate: number | null;
  website_citations: number;
  total_citations: number;
  citation_share: number | null;
  average_position: number | null;
}

export interface AiLatestResult {
  ai_platform: string;
  ai_model: string;
  observation_id: string;
  snapshot_date: string;
  observed_at: string;
  response_status: "ok" | "failed" | "empty";
  client_mention: boolean;
  cited_in_answer: boolean;
  client_recommended: boolean;
  brand_position: number | null;
  prominence: string | null;
  sentiment: string | null;
}

export interface AiTrackedQuestion {
  id: string;
  prompt_text: string;
  status: string;
  locale: string;
  buyer_question_id: string | null;
  prompt_set_id: string | null;
  verification_status: string;
  observation_count: number;
  latest: AiLatestResult[];
}

export interface AiObservation {
  target_market?: string | null;
  data_source?: string | null;
  id: string;
  record_key: string;
  tracked_question_id: string | null;
  run_id: string | null;
  ai_platform: string;
  ai_model: string;
  ai_prompt: string;
  snapshot_date: string;
  observed_at: string;
  response_status: "ok" | "failed" | "empty";
  client_mention: boolean;
  cited_in_answer: boolean;
  client_recommended: boolean;
  client_citation_count: number;
  total_citation_count: number;
  brand_position: number | null;
  prominence: string | null;
  sentiment: string | null;
  ai_response?: string | null;
  verification_status: string;
}

export interface AiMention {
  id: string;
  observation_id: string;
  mentioned_name: string;
  client_mention: boolean;
  competitor_id: string | null;
  mention_position: number | null;
  is_recommendation: boolean;
  sentiment: string | null;
}

export interface AiCitation {
  id: string;
  observation_id: string;
  cited_url: string;
  cited_domain: string;
  cited_title: string | null;
  citation_position: number | null;
  client_citation: boolean;
  page_id: string | null;
  competitor_id: string | null;
}

export interface AiReport {
  id: string;
  reporting_month: string;
  ai_platform: string;
  prompt_set_version: string | null;
  prompts_tested: number;
  valid_responses: number;
  failed_responses: number;
  brand_mentions: number;
  explicit_recommendations: number;
  website_citations: number;
  total_citations: number;
  mention_rate: number | null;
  citation_share: number | null;
  average_position: number | null;
  report_status: "draft" | "reviewed" | "final";
  computed_at: string | null;
  reviewed_at: string | null;
}

export interface AiVisibilityData {
  overview: AiOverview;
  trend: AiTrendPoint[];
  questions: AiTrackedQuestion[];
  reports: AiReport[];
}

export const PLATFORM_LABELS: Record<string, string> = {
  all: "All platforms",
  chatgpt: "ChatGPT",
  google_ai: "Google AI Overviews",
  gemini: "Gemini",
  perplexity: "Perplexity",
  claude: "Claude",
  copilot: "Microsoft Copilot",
};

export const platformLabel = (key: string): string =>
  PLATFORM_LABELS[key] ?? key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** 0.4567 reads "46%". Null reads "Not recorded", never "0%". */
export const percent = (value: number | null | undefined): string =>
  value === null || value === undefined ? NO_FIGURE : `${Math.round(value * 100)}%`;

export const whole = (value: number | null | undefined): string =>
  value === null || value === undefined ? NO_FIGURE : value.toLocaleString("en-US");

/** "2026-09-01" reads "Sep 2026". */
export function monthName(date: string): string {
  const [y, m] = date.split("-").map(Number);
  if (!y || !m) return date;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

export const RESPONSE_STATUS_LABELS: Record<string, string> = { ok: "Answered", failed: "Failed", empty: "Empty answer" };
export const PROMINENCE_LABELS: Record<string, string> = {
  primary: "Main recommendation",
  listed: "One of several",
  passing: "Named in passing",
  absent: "Not named",
};
export const SENTIMENT_LABELS: Record<string, string> = { positive: "Positive", neutral: "Neutral", negative: "Negative", mixed: "Mixed" };
export const REPORT_STATUS_LABELS: Record<string, string> = { draft: "Draft", reviewed: "Reviewed", final: "Final" };

export interface PeriodChoice {
  value: string;
  label: string;
  days: number;
}

export const PERIODS: PeriodChoice[] = [
  { value: "90", label: "Last 90 days", days: 90 },
  { value: "180", label: "Last 6 months", days: 180 },
  { value: "365", label: "Last 12 months", days: 365 },
];

/** The period's first and last day, ending on `today` (YYYY-MM-DD, UTC). */
export function periodRange(days: number, today: string): { from: string; to: string } {
  const end = new Date(`${today}T00:00:00Z`);
  const start = new Date(end.getTime() - (days - 1) * 86_400_000);
  return { from: start.toISOString().slice(0, 10), to: today };
}

/** Change against the previous period in percentage points, or null when either side is not recorded. */
export function pointChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null) return null;
  return Math.round((current - previous) * 100);
}

export const changeLabel = (points: number | null): string =>
  points === null ? "No earlier figure to compare with" : points === 0 ? "No change from the previous period" : `${points > 0 ? "Up" : "Down"} ${Math.abs(points)} points from the previous period`;

export interface AiMarketSummary {
  market: string;
  checks: AiObservation[];
  answers: number;
  mentions: number;
  mentionRate: number | null;
  citedAnswers: number;
  citationEligible: number;
}

export const hasCitationData = (check: AiObservation) => check.data_source !== "duda_aeo";

/** A market belongs to a check. Never infer it from the prompt or a client's office list. */
export function summarizeAiMarkets(observations: AiObservation[]): AiMarketSummary[] {
  const markets = new Map<string, AiMarketSummary>();
  for (const check of observations) {
    const market = check.target_market?.trim().replace(/\s+/g, " ") || "Unspecified";
    const key = market.toLowerCase();
    let row = markets.get(key);
    if (!row) {
      row = { market, checks: [], answers: 0, mentions: 0, mentionRate: null, citedAnswers: 0, citationEligible: 0 };
      markets.set(key, row);
    }
    row.checks.push(check);
    if (check.response_status !== "ok") continue;
    row.answers++;
    if (check.client_mention) row.mentions++;
    row.mentionRate = row.mentions / row.answers;
    if (hasCitationData(check)) {
      row.citationEligible++;
      if (check.cited_in_answer) row.citedAnswers++;
    }
  }
  return Array.from(markets.values());
}
