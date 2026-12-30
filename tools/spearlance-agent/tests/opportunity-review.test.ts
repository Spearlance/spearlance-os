import { test } from "node:test";
import assert from "node:assert/strict";
import { weeklyReview } from "../agent/lib/opportunity-review.ts";

const client = "10000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";
function mock(quality = "usable") {
  const writes: Record<string, unknown>[] = [];
  const call: Parameters<typeof weeklyReview>[1] = async (_, op, input) => {
    if (op === "get_opportunity_review") return { ok: true, data: {
      client_id: client, as_of: "2026-12-16",
      search: { through: "2026-12-14", prior_days: 28, quality, items: [{
        signal_id: "a".repeat(64), sample_term: "private query", reason: "click_review",
        impressions: 250, avg_position: 7.4, prior_impressions: null,
      }] },
      intake: { unlinked_28d: 3 }, form_signals: [{
        question_id: other, question_text: "private text", reason: "verify_coverage", recent_forms: 2, forms_28d: 1,
      }],
    }};
    writes.push(input);
    if (op === "record_agent_conversation") return { ok: true, data: { conversation: { client_id: client } } };
    assert.equal(op, "append_agent_messages");
    return { ok: true, data: { appended: 1 } };
  };
  return { call, writes };
}

test("no default targets, all IDs checked before the first call", async () => {
  let calls = 0;
  const fail = async () => { calls++; throw Error("unexpected call"); };
  await weeklyReview(undefined, fail);
  await assert.rejects(weeklyReview(client + ",bad", fail));
  assert.equal(calls, 0);
});

test("one snapshot per client with a stable retry key and no free text", async () => {
  const { call, writes } = mock();
  await weeklyReview(client + "," + client, call);
  assert.equal(writes.length, 2);
  const output = JSON.stringify(writes);
  assert.doesNotMatch(output, /private/);
  assert.match(output, /snapshot:2026-12-16/);
  assert.match(output, /click_review/);
  assert.match(output, /verify_coverage/);
});

test("wrong client fails closed and other reviews continue, stale terms suppressed", async () => {
  const { call, writes } = mock("stale");
  await assert.rejects(weeklyReview(other + "," + client, call), /1 of 2/);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].client_id, client);
  assert.doesNotMatch(JSON.stringify(writes), /click_review/);
  assert.match(JSON.stringify(writes), /stale/);
});
