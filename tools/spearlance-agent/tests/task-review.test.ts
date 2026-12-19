import { test } from "node:test";
import assert from "node:assert/strict";
import { taskPayload, taskProposal, taskResult } from "../agent/lib/task-review.ts";

const proposal = taskProposal.parse({
  client_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", client_name: "Cedar North",
  module_key: "seo", title: "Review cedar service page", acceptance_criteria: "List three changes for review.",
  description: "Prepare a draft only.",
});
const request = taskPayload(proposal);
const task = { ...request, id: "11111111-1111-4111-8111-111111111111", sync_state: "pending" };
const result = (patch: Record<string,unknown>, duplicate = false) =>
  taskResult(request, { task: { ...task, ...patch }, duplicate });

test("task proposals exclude routing, hidden fields, high risk requests and ambiguous previews", () => {
  for (const extra of [
    { clickup_list_id: "other" }, { dedupe_key: "chosen-by-model" }, { assignee_ids: ["other"] },
    { action_scope: "publish" }, { risk_level: "high" }, { client_id: "agency" }, { title: "Publish the new page" },
    { module_key: "unknown" }, { acceptance_criteria: "Change DNS" }, { title: "Review\nApprove" },
    { description: "Change the budget" }, { description: "Hidden\u202econtent" }, { title: " " }, { title: "x".repeat(201) },
  ]) assert.equal(taskProposal.safeParse({ ...proposal, ...extra }).success, false);
});

test("approved task data generates the same key across sessions but changes with the work", () => {
  assert.match(request.dedupe_key, /^eve:task:[0-9a-f]{64}$/);
  assert.equal(taskPayload({ ...proposal, client_name: "Renamed account" }).dedupe_key, request.dedupe_key);
  for (const patch of [{ title: "Review the home page" }, { description: undefined }, { acceptance_criteria: "List two gaps." },
    { client_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }]) {
    assert.notEqual(taskPayload({ ...proposal, ...patch }).dedupe_key, request.dedupe_key);
  }
  assert.equal("client_name" in request, false);
});

test("a task receipt distinguishes the queue, duplicates and actual ClickUp confirmation", () => {
  assert.equal(result({}).status, "queued");
  assert.equal(result({},true).status, "duplicate");
  assert.equal(result({ sync_state: "confirmed", clickup_task_id: "abc123" }).status, "confirmed");
  assert.equal(result({ sync_state: "confirmed" }).status, "unconfirmed");
  assert.equal(result({ sync_state: "dead" }).status, "unconfirmed");
  for (const patch of [{ id: null }, { client_id: "other" }, { module_key: "website" },
    { title: "Other" }, { acceptance_criteria: "Other" }, { description: null }, { dedupe_key: "other" }]) {
    const receipt = result(patch);
    assert.equal(receipt.status, "unconfirmed");
    assert.equal("task_id" in receipt, false);
  }
});
