import assert from "node:assert/strict";
import { test } from "node:test";
import { allowTool, bindingFor, principal } from "../agent/lib/app-scope.ts";

const user = "10000000-0000-0000-0000-000000000001";
const a = "20000000-0000-0000-0000-000000000001";
const b = "20000000-0000-0000-0000-000000000002";
const binding = { user, scope: a, session: "root_123" };
const admin = { ...binding, scope: "agency" };
const actor = (scope: string) => ({
  principalId: principal(user, scope), principalType: "user" as const,
  attributes: { user, scope }, authenticator: "spearlance-relay",
});
const authorize = (modules = ["website", "seo"]) => async () =>
  ({ allowed: true as const, modules, client_name: "Example" });

test("scope is fixed to the initiating principal and a child's root session", () => {
  const session = { id: binding.session, auth: { current: actor(a), initiator: actor(a) } };
  assert.deepEqual(bindingFor(session), binding);
  assert.throws(() => bindingFor({ ...session, auth: { ...session.auth, current: actor(b) } }));
  assert.throws(() => bindingFor({ ...session, auth: { ...session.auth, current: null } }));
  assert.throws(() => principal(user, "unknown"));
});

test("deny clientless, off-account and unknown tools before any access check", async () => {
  const never = async () => { throw new Error("Must not hit the backend"); };
  for (const op of ["get_client_context", "read_app_records", "write_app_record", "list_monitored_sites", "list_agent_conversations",
    "get_agent_conversation", "search_agent_messages", "list_clients", "find_monitored_site", "duda_edit",
    "duda_screenshot", "duda_read", "list_agent_feedback", "unknown_tool", "create_client_task"]) {
    for (const args of [{}, {client_id:b,area:"blog_posts"}]) {
      assert.equal(await allowTool(binding, op, args, undefined, never), false, op);
    }
  }
});
test("matching client is necessary for both reading and writing, and still needs the right module", async () => {
  const check = (op: string, args: object, modules?: string[]) =>
    allowTool(binding, op, { client_id:a, ...args }, undefined, authorize(modules));
  assert.ok(await check("write_app_record", {area:"blog_posts"}));
  assert.ok(await check("get_client_context", {}));
  assert.ok(await check("duda_edit", {}));
  assert.ok(!(await check("duda_edit", {}, ["seo"])));
  assert.ok(!(await check("get_local_seo", {})));
  assert.ok(!(await check("create_client_task", {module_key:"aeo"})));
  assert.ok(!(await check("get_record_history", {record_type:"buyer_question"})));
  assert.ok(!(await check("get_client_context", {}, [])));
  for (const area of ["seo_reports","ai_reports","seo_keywords","leads","form_submissions","launchpad","sop_articles","unknown"]) {
    assert.equal(await check("read_app_records", {area}, ["website"]), false, area);
  }
  assert.ok(await check("read_app_records", {area:"seo_reports"}));
  assert.equal(await check("read_app_records", {area:["reports"]}), false);
  for (const repeat of ["weekly","monthly",undefined]) assert.ok(!(await check("collect_local_rank_run",{repeat},["local_seo"])));
  assert.ok(await check("collect_local_rank_run", {repeat:"none"}, ["local_seo"]));
});
test("explicit comparisons allow scoped reads and prohibit writes", async () => {
  const calls: object[] = [];
  const verify = async (_: unknown, target = {}) => { calls.push(target); return authorize()(); };
  assert.ok(await allowTool(admin,"get_client_context",{client_id:b},undefined,verify));
  assert.deepEqual(calls,[{client:b}]);
  for (const op of ["duda_edit","request_app_approval","create_client_task","write_app_record","record_qa_result","collect_local_rank_run"]) {
    assert.equal(await allowTool(admin,op,{client_id:b,area:"blog_posts",task_id:a},undefined,verify),false);
  }
  assert.equal(calls.length,1);
});
test("indirect records must be checked with the exact account and task, receipt or QA identity", async () => {
  const calls: object[] = [];
  const verify = async (view: unknown, target = {}) => {
    assert.deepEqual(view, binding);
    calls.push(target);
    if (Object.values(target).includes(b)) throw new Error("forbidden");
    return authorize()();
  };
  for (const op of ["request_app_approval","check_approval","update_client_task","record_execution"]) {
    const args = {task_id:a, area:"blog_posts"};
    assert.ok(await allowTool(binding,op,args,undefined,verify));
    await assert.rejects(allowTool(binding,op,{...args,task_id:b},undefined,verify));
  }
  await assert.rejects(allowTool(binding,"submit_for_qa",{task_id:a,receipt_id:b},undefined,verify));
  await assert.rejects(allowTool(binding,"record_qa_result",{qa_request_id:b},undefined,verify));
  assert.deepEqual(calls.slice(-2),[{task:a,receipt:b},{qa:b}]);
});
