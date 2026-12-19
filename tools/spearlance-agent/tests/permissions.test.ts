import { test } from "node:test";
import assert from "node:assert/strict";
import { permission, readCapability } from "../agent/lib/permissions.ts";
import { trialPolicy } from "../agent/lib/operating-policy.ts";

test("missing, blocked or unrecognized settings refuse the managed call", () => {
  for (const key of ["content", "research", "reporting", "opportunities", "monitoring", "duda_draft", "clickup"] as const) {
    for (const settings of [undefined, {}, { [key]: "blocked" }, { [key]: "allow" }]) {
      assert.equal(permission(key, settings), "denied");
    }
    assert.equal(permission(key, { [key]: "ask" }), "user-approval");
    assert.equal(permission(key, { [key]: "automatic" }),
      ["clickup", "duda_draft"].includes(key) ? "denied" : "not-applicable");
  }
});

test("only the narrow task wrapper may request one-time approval", () => {
  assert.equal(trialPolicy({ toolName: "clickup_create_task" }), "user-approval");
  assert.equal(trialPolicy({ toolName: "fulfillment__create_client_task" }), "denied");
  assert.equal(trialPolicy({ toolName: "create_client_task" }), "denied");
});

test("generic records and Duda stats use the same controls as the dedicated reads", () => {
  for (const area of ["reports","ai_reports","seo_reports","clarity_weekly","conversion_events"]) {
    assert.equal(readCapability("read_app_records", { area }), "reporting");
  }
  assert.equal(readCapability("get_reporting_summary", {}), "reporting");
  assert.equal(readCapability("duda_read", { what:"stats" }), "reporting");
  assert.equal(readCapability("duda_read", { what:"outline" }), undefined);
  for (const area of ["seo_keywords","optimization_recommendations","marketing_ideas"]) {
    assert.equal(readCapability("read_app_records", { area }), "opportunities");
  }
  assert.equal(readCapability("get_record_history", { record_type:"buyer_question" }), "opportunities");
  assert.equal(readCapability("list_buyer_questions", {}), "opportunities");
  for (const area of ["cwv_metrics","lighthouse_audits"]) {
    assert.equal(readCapability("read_app_records", { area }), "monitoring");
  }
  assert.equal(readCapability("get_record_history", { record_type:"client_domain" }), "monitoring");
  assert.equal(readCapability("get_website_health", {}), "monitoring");
  assert.equal(readCapability("get_client_tasks", {}), undefined);
});
