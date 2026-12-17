import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { READ_TOOLS, trialPolicy } from "../agent/lib/operating-policy.ts";

const decide = (toolName: string) => trialPolicy({ toolName });

test("reads, research, specialist drafts and proposed feedback still require their normal account checks", () => {
  for (const op of ["get_client_context","get_client_tasks","get_run_status","get_reporting_summary",
    "list_buyer_questions","get_seo_workbook","check_approval","get_local_seo","read_app_records"]) {
    assert.equal(decide("fulfillment__"+op),undefined,op);
  }
  for (const op of ["content","qa","resolve_client","duda_read","duda_screenshot","duda_schema",
    "web_fetch","web_search","feedback__history","feedback__propose"]) assert.equal(decide(op),undefined,op);
});

test("the trial refuses operational changes and paid tools even for a verified account", () => {
  for (const op of ["write_app_record","create_client_task","assign_client_task","add_task_comment",
    "update_client_task","upsert_keyword","record_execution","submit_for_qa","record_qa_result",
    "request_app_approval","request_approval","decide_agent_feedback","save_client_location",
    "find_google_listing","sync_google_listing","collect_local_rank_run","set_grid_monitor","save_routine",
    "fulfillment_task_readback","send_message","publish","delete_record","get_unreviewed_tool"]) {
    assert.equal(decide("fulfillment__"+op),"denied",op);
    assert.equal(decide(op),"denied",op);
  }
  for (const op of ["duda_edit","feedback__approve","feedback__retire","other__get_client_tasks",
    "fulfillment__get_client_tasks__write","eve__tool","", "bash", "write_file"]) assert.equal(decide(op),"denied",op);
  assert.equal(new Set(READ_TOOLS).size,READ_TOOLS.length);
});

test("all three roles load the same standing rules and the same execution limit", () => {
  const read = (file: string) => readFileSync(new URL("../agent/"+file,import.meta.url),"utf8");
  for (const root of ["","subagents/content/","subagents/qa/"]) {
    assert.match(read(root+"agent.ts"),/approval: trialPolicy/);
    assert.match(read(root+"instructions/rules.ts"),/lib\/standing-rules/);
  }
  assert.match(read("lib/standing-rules.ts"),/RULES\.md\?raw/);
  assert.match(read("lib/standing-rules.ts"),/role: "system"/);
  assert.match(read("RULES.md"),/First trial/);
});

test("a separate per-call decision is mandatory for the narrow Duda tool", () => {
  assert.equal(decide("duda_draft_text"), "user-approval");
  assert.equal(decide("duda_edit"), "denied");
  assert.equal(decide("fulfillment__duda_draft_text"), "denied");
  assert.equal(decide("fulfillment__get_reporting_summary"), undefined);
});
