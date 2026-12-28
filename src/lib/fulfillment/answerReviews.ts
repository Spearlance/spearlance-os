import type { AiObservation } from "./aiVisibility";

export type Review = {
  verdict: "recorded" | "no" | "yes" | "first";
  accuracy: "unknown" | "accurate" | "incorrect";
  customer_fit: "unknown" | "fits" | "mismatch";
  alternative: string;
  reason: string;
  evidence: string;
  correction: string;
};

export type Answer = Pick<
  AiObservation,
  | "id"
  | "ai_prompt"
  | "ai_model"
  | "ai_platform"
  | "snapshot_date"
  | "observed_at"
  | "client_mention"
  | "cited_in_answer"
  | "client_recommended"
  | "prominence"
  | "brand_position"
> & { [K in keyof Review]: Review[K] | null } & {
  client_id: string;
  reviewed_at: string | null;
  has_text: boolean;
  other_picks: string[];
  locale: string;
  target_market: string | null;
};

export function reviewDraft(a: Answer): Review {
  return {
    verdict: a.verdict ?? "recorded",
    accuracy: a.accuracy ?? "unknown",
    customer_fit: a.customer_fit ?? "unknown",
    alternative: a.alternative ?? "",
    reason: a.reason ?? "",
    evidence: a.evidence ?? "",
    correction: a.correction ?? "",
  };
}

// Position is order of appearance. An explicit endorsement and primary
// prominence are both required for a recorded first choice.
export function endorsement(a: Answer, verdict = a.verdict) {
  if (verdict && verdict !== "recorded") return verdict;
  if (!a.client_recommended) return "no";
  return a.prominence === "primary" ? "first" : "yes";
}
export function conflict(a: Answer) {
  return (
    (!a.verdict || a.verdict === "recorded") &&
    ((!a.client_recommended && a.prominence === "primary") || (a.client_recommended && !a.client_mention))
  );
}

export function status(a: Answer) {
  if (!a.has_text) return "Missing text";
  if (conflict(a)) return "Check labels";
  if (!a.reviewed_at) return "Unreviewed";
  if (a.accuracy === "incorrect" || a.customer_fit === "mismatch") return "Needs attention";
  if (
    (a.client_mention && a.accuracy === "unknown") ||
    (endorsement(a) !== "no" && (a.customer_fit === "unknown" || a.accuracy === "unknown"))
  )
    return "Partial review";
  return "Reviewed";
}

export function alternative(a: Answer) {
  return a.alternative || a.other_picks.join(", ");
}

export function repeatKey(a: Answer) {
  return JSON.stringify([a.ai_prompt.trim(), a.locale, a.target_market, a.ai_platform, a.ai_model]);
}

export function repeatCounts(rows: Answer[]) {
  const totals = new Map<string, { tests: number; picks: number }>();
  for (const row of rows) {
    const key = repeatKey(row);
    const tally = totals.get(key) ?? { tests: 0, picks: 0 };
    tally.tests++;
    if (endorsement(row) !== "no") tally.picks++;
    totals.set(key, tally);
  }
  return totals;
}

export function reviewSummary(rows: Answer[]) {
  const count = (test: (a: Answer) => boolean) => rows.filter(test).length;
  const accuracy = rows.filter((a) => a.reviewed_at && (a.accuracy === "accurate" || a.accuracy === "incorrect"));
  const fit = rows.filter(
    (a) => a.reviewed_at && endorsement(a) !== "no" && (a.customer_fit === "fits" || a.customer_fit === "mismatch"),
  );
  return {
    recommended: count((a) => endorsement(a) !== "no"),
    first: count((a) => endorsement(a) === "first"),
    accurate: accuracy.filter((a) => a.accuracy === "accurate").length,
    checked: accuracy.length,
    fits: fit.filter((a) => a.customer_fit === "fits").length,
    evaluated: fit.length,
    conflicts: count(conflict),
    missing: count((a) => !a.has_text),
    reviewed: count((a) => !!a.reviewed_at),
  };
}
