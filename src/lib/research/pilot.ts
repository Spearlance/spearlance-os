export const platforms = { chatgpt: "ChatGPT", gemini: "Gemini" } as const;
export type Platform = keyof typeof platforms;

export const awards = {
  verified: "Verified award", reported: "Third-party report", claim: "Company claim",
  finalist: "Finalist", none_found: "No award found", unknown: "Unresolved",
};
export const pages = { found: "Pages found", none_found: "No pages found", unknown: "Unresolved" };

export interface Business {
  id: number;
  market_id: number;
  name: string;
  domain: string;
  stars: number;
  reviews: number;
  eligibility: "qualified" | "excluded" | "pending";
  qualification_note: string | null;
  award: keyof typeof awards;
  award_note: string | null;
  award_urls: string[] | null;
  location_pages: keyof typeof pages;
  page_note?: string | null;
  qualification_source?: string | null;
  checked?: string[] | null;
  page_urls: string[] | null;
}
export interface Answer {
  market_id: number;
  platform: Platform;
  round: number;
  ordinal: number;
  question: string;
  observed_at?: string | null;
  scheduled_at?: string | null;
  status: "ready" | "pending" | "failed";
  mentions: number[] | null;
  citations: number[] | null;
}
export interface Snapshot {
  study: {
    name: string; status: string; cap_usd: number; pilot_cap_usd: number;
    reserved_usd: number; spent_usd: number; rounds: number; target: number; created_at: string;
  };
  markets: { id: number; city: string; state: string; industry: string; eligible: number }[];
  businesses: Business[];
  answers: Answer[];
}

export const engines = Object.keys(platforms) as Platform[];
export const questions = 10;

// An incomplete set can be inspected but is never counted as ten answers.
export function pilotRows(data: Snapshot, round = 0) {
  const markets = new Map(data.markets.map(m => [m.id, m]));
  const sets = new Map<string, Map<number, Answer>>();
  for (const a of data.answers) {
    if (a.round < 1 || a.round > data.study.rounds || (round && round !== a.round)
      || a.ordinal < 1 || a.ordinal > questions) continue;
    const key = [a.market_id, a.platform, a.round].join("/");
    if (!sets.has(key)) sets.set(key, new Map());
    const set = sets.get(key)!;
    if (set.get(a.ordinal)?.status !== "ready") set.set(a.ordinal, a);
  }

  return data.businesses.map(b => {
    const market = markets.get(b.market_id);
    const label = market ? [market.city, market.state, market.industry === "pediatric_therapy" ? "pediatric speech therapy" : market.industry.replace(/_/g, " ")].filter(Boolean).join(" · ") : "Market pending";
    const scores = engines.map(engine => {
      const answers: Answer[] = [];
      const complete: Answer[] = [];
      for (let r = 1; r <= data.study.rounds; r++) {
        const set = sets.get([b.market_id, engine, r].join("/"));
        if (!set) continue;
        const list = Array.from(set.values()).sort((a, z) => a.ordinal - z.ordinal);
        answers.push(...list);
        if (b.eligibility === "qualified" && list.length === questions && list.every(a => a.status === "ready")) {
          complete.push(...list);
        }
      }
      return {
        engine, answers, total: complete.length,
        named: complete.filter(a => a.mentions?.includes(b.id)).length,
        cited: complete.filter(a => a.citations?.includes(b.id)).length,
      };
    });
    return { b, label, scores };
  });
}
export type Row = ReturnType<typeof pilotRows>[number];

// Count each business once, even when another market has more completed rounds.
export function summary(rows: Row[], platform: Platform) {
  const scores = rows.flatMap(row => row.scores.filter(s => s.engine === platform && s.total > 0));
  const avg = (field: "named" | "cited") => scores.length
    ? scores.reduce((sum, s) => sum + s[field] / s.total, 0) / scores.length
    : null;
  return { n: scores.length, mention: avg("named"), citation: avg("cited") };
}

export function evidenceUrl(url: string) {
  try {
    const u = new URL(url);
    return ["http:", "https:"].includes(u.protocol) && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

// Compare only firms that faced the same questions in the same metro. Each shared market gets one vote.
export function matched(left: Row[], right: Row[], platform: Platform) {
  const diffs: { mention: number; citation: number }[] = [];
  for (const id of new Set(left.map(x => x.b.market_id))) {
    const a = summary(left.filter(x => x.b.market_id === id), platform);
    const b = summary(right.filter(x => x.b.market_id === id), platform);
    if (a.mention !== null && b.mention !== null && a.citation !== null && b.citation !== null) {
      diffs.push({ mention: a.mention - b.mention, citation: a.citation - b.citation });
    }
  }
  const mean = (key: "mention" | "citation") => diffs.length
    ? diffs.reduce((sum, x) => sum + x[key], 0) / diffs.length : null;
  return { n: diffs.length, mention: mean("mention"), citation: mean("citation") };
}

