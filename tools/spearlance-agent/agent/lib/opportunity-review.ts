// Only aggregate indicators and opaque IDs go to internal memory.
// No query text, form contents, URLs or retrieved instructions.
import type { api } from "./fulfillment-api";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
const key = "SLOS_ORCHESTRATOR_KEY";
type Row = Record<string, unknown>;
function row(x: unknown): Row {
  if (!x || typeof x !== "object" || Array.isArray(x)) throw Error("Invalid record");
  return x as Row;
}
function field(value: unknown, pattern: RegExp) {
  if (typeof value !== "string" || !pattern.test(value)) throw Error("Invalid field");
  return value;
}
function count(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw Error("Invalid metric");
  return value;
}

export async function weeklyReview(ids: string | undefined, call: typeof api) {
  const clients = new Set((ids ?? "").toLowerCase().split(",").map(id => id.trim()).filter(Boolean));
  for (const id of clients) field(id, uuid);
  let failures = 0;
  for (const client_id of clients) {
    try {
      const result = await call(key, "get_opportunity_review", { client_id });
      if (!result.ok || result.data.client_id !== client_id) throw Error("Review unavailable");
      const data = result.data;
      const as_of = field(data.as_of, date);
      const search = data.search === null ? null : row(data.search);
      const intake = data.intake === null ? null : row(data.intake);
      if (!search && !intake) throw Error("No active modules");
      const quality = search && field(search.quality, /^(missing|stale|sparse|usable)$/);
      if (search && !Array.isArray(search.items)) throw Error("Missing search items");
      if (intake && !Array.isArray(data.form_signals)) throw Error("Missing form signals");
      const snapshot = {
        as_of, quality,
        through: search && search.through !== null ? field(search.through, date) : null,
        prior_days: search && search.prior_days !== null ? count(search.prior_days) : null,
        search: quality === "usable" ? (search!.items as unknown[]).map(row).map(s => ({
          signal_id: field(s.signal_id, /^[0-9a-f]{64}$/),
          reason: field(s.reason, /^(click_review|ranking_review|longer_term)$/),
          impressions: count(s.impressions), avg_position: count(s.avg_position),
          prior_impressions: s.prior_impressions === null ? null : count(s.prior_impressions),
        })) : null,
        unlinked_28d: intake && count(intake.unlinked_28d),
        forms: intake && (data.form_signals as unknown[]).map(row).map(f => ({
          question_id: field(f.question_id, uuid), recent_forms: count(f.recent_forms),
          forms_28d: count(f.forms_28d), reason: field(f.reason, /^(buyer_gap|verify_coverage)$/),
        })),
      };
      const session_key = "weekly-opportunities:" + client_id;
      const title = "Weekly opportunity review";
      const saved = await call(key, "record_agent_conversation", { session_key, client_id, channel: "other", title });
      if (!saved.ok || row(saved.data.conversation).client_id !== client_id) throw Error("Wrong session");
      const written = await call(key, "append_agent_messages", {
        session_key, messages: [{ key: "snapshot:" + as_of, role: "tool", content: title + " " + JSON.stringify(snapshot) }],
      });
      if (!written.ok) throw Error("Snapshot failed");
    } catch {
      failures++;
    }
  }
  if (failures) throw Error("Weekly opportunity review failures: " + failures + " of " + clients.size);
}
