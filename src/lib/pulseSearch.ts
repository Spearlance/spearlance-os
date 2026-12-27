// Pulse consumes aggregate data only. Keep this independent of the publishable snapshot model.
export type PulseRange = { clientId: string; from: string; to: string };
export type Scan = {
  keyword: string; market: string; day: string; width: number; height: number;
  top_three: number; found: number; cells: (number | null)[];
};
type Counts = { answers: number; mentions: number; recommendations: number; citations: number };
export type PulseSummary = {
  budget?: { month: string; cap: number; prior: number; remaining: number; committed: number; client_reserved: number; in_flight: number; exceptions: number; weekly: string | null;
    monthly?: string | null; wallet_checked?: string | null; wallet_usd?: number | null; maps_reserve?: number;
    wallet_held?: number; wallet_retry?: string | null; expired?: number; full_estimate?: number | null } | null;
  client: string; from: string; to: string; checked: number; in_review: number;
  engines: (Counts & { platform: string })[];
  days: { platform: string; day: string; answers: number; mentions: number }[];
  repeat: { pairs: number; earlier: number; latest: number };
  competitors: { name: string; mentions: number }[];
  domains: { domain: string; answers: number; own: boolean }[];
  coverage: { total: number; adequate: number; partial: number; unanswered: number; tested: number };
  scans: Scan[];
  referrals: { days: number; sessions: number };
  inquiries: number | null;
};

export function requireScope(value: PulseSummary | null, range: PulseRange): PulseSummary {
  if (!value || value.client !== range.clientId || value.from !== range.from || value.to !== range.to) {
    throw new Error("Unexpected report scope");
  }
  return value;
}

export function percentage(n: number, total: number) {
  return total > 0
    ? new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 }).format(n / total)
    : "N/A";
}

export function totals(summary: PulseSummary) {
  const counts = summary.engines.reduce<Counts>((sum, e) => ({
    answers: sum.answers + e.answers,
    mentions: sum.mentions + e.mentions,
    recommendations: sum.recommendations + e.recommendations,
    citations: sum.citations + e.citations,
  }), { answers: 0, mentions: 0, recommendations: 0, citations: 0 });
  const mentions = summary.competitors.reduce((n, x) => n + x.mentions, counts.mentions);
  return {
    ...counts,
    // Never claim 100% share without a matched competitor.
    voiceBase: summary.competitors.length > 0 ? mentions : 0,
    referrals: summary.referrals.days ? summary.referrals.sessions : null,
    points: summary.scans.reduce((n, x) => n + x.cells.length, 0),
    topThree: summary.scans.reduce((n, x) => n + x.top_three, 0),
  };
}
