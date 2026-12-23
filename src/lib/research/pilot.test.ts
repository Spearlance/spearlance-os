import { expect, it } from "vitest";
import { evidenceUrl, matched, pilotRows, summary, type Answer, type Business, type Snapshot } from "./pilot";

function sample(): Snapshot {
  const businesses = [1, 2, 3].map((id): Business => ({
    id, market_id: id === 2 ? 2 : 1, name: "Firm " + id, domain: "example.org", stars: 5, reviews: 22,
    eligibility: id === 3 ? "excluded" : "qualified", qualification_note: null, award: "unknown",
    award_note: null, award_urls: null, location_pages: "unknown", page_urls: null,
  }));
  const block = (market_id: number, round: number) => Array.from({ length: 10 }, (_, i): Answer => ({
    market_id, round, ordinal: i + 1, platform: "chatgpt", status: "ready", question: "Question " + i,
    mentions: [1, 3], citations: [2],
  }));
  return {
    study: { name: "Pilot", status: "running", cap_usd: 100, pilot_cap_usd: 15, spent_usd: 0, reserved_usd: 0,
      target: 100, rounds: 3, created_at: "2026-12-23" },
    businesses, markets: [],
    answers: [...block(1, 1), ...block(1, 2), ...block(2, 1)],
  };
}

it("weights businesses equally across complete rounds and excludes rejected candidates", () => {
  const data = sample();
  expect(summary(pilotRows(data), "chatgpt")).toEqual({ n: 2, mention: 0.5, citation: 0.5 });
  expect(summary(pilotRows(data, 2), "chatgpt")).toEqual({ n: 1, mention: 1, citation: 0 });
  expect(summary(pilotRows(data), "gemini")).toEqual({ n: 0, mention: null, citation: null });
});

it("keeps incomplete sets visible without scoring failures, duplicates or queued questions as misses", () => {
  const data = sample();
  data.answers[0].status = "pending";
  data.answers[10].status = "failed";
  data.answers.pop();
  data.answers.push(data.answers[20]);
  const rows = pilotRows(data);
  expect(rows[0].scores[0].answers).toHaveLength(20);
  expect(summary(rows, "chatgpt").n).toBe(0);
});

it("links only valid public web URLs with no embedded credentials", () => {
  expect(evidenceUrl("https://example.org/about")).toBe("https://example.org/about");
  expect(evidenceUrl("javascript:void(0)")).toBeNull();
  expect(evidenceUrl("https://user:password@example.org")).toBeNull();
  expect(evidenceUrl("not a URL")).toBeNull();
});

it("restricts matched comparisons to the same markets with complete answers", () => {
  const rows = pilotRows(sample());
  const control = { ...rows[1], b: { ...rows[1].b, market_id: 1 } };
  expect(matched([rows[0]], [rows[1]], "chatgpt")).toEqual({ n: 0, mention: null, citation: null });
  expect(matched([rows[0]], [rows[1], control], "chatgpt")).toEqual({ n: 1, mention: 1, citation: -1 });
});

