// node --test supabase/functions/agent-chat/tests/relay.test.mjs (Node 24+).
// Exercise the actual entry point without a Supabase project or a live model.
import { registerHooks } from "node:module";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
const user = "10000000-0000-0000-0000-000000000001";
const a = "20000000-0000-0000-0000-000000000001";
const b = "20000000-0000-0000-0000-000000000002";
const sid = "test_session_1234";
let handler, state;
globalThis.Deno = {
  serve(fn) { handler = fn; },
  env: { get(name) { return ({
    SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "anon",
    SUPABASE_SERVICE_ROLE_KEY: "service", EVE_AGENT_URL: "https://example.invalid",
    EVE_AGENT_BEARER: "test-only",
  })[name]; } },
};
globalThis.mockDb = (url,key) => ({
  auth: {getUser: async () => ({ data: {user: {id: state.user}} })},
  rpc: async (name, args) => {
    if (name === "has_role") return {data: state.admin};
    if (state.error) return {error:{code:"PGRST202"}};
    if (name === "eve_recall_history") {
      assert.equal(key,"service");
      state.calls.push(args);
      return {data: {allowed:state.active && args._user_id===user && args._scope===a && args._session_key===sid,
        messages:[{role:"user",content:"Start with the north page",at:"2026-12-03",thread:"2026-12-01",seq:2,private:"discard"}]}};
    }
    if (name === "fulfillment_agent_session_access") return {data:"unknown"};
    assert.equal(name, "eve_check_scope");
    assert.equal(key, "service");
    state.calls.push(args);
    const allowed = state.active && args._user_id === user && [a,"agency"].includes(args._scope)
      && (!args._session_key || (args._session_key === sid && args._scope === a))
      && (!args._claim || !state.claimFails);
    return {data:{allowed,modules:["website"],client_name:"Example",permissions:state.permissions}};
  },
  from() {
    return {select(){return this},eq(){return this},async maybeSingle(){return {data:state.record}}};
  },
});
registerHooks({resolve(url, context, next) {
  if (url.startsWith("https://esm.sh/@supabase/")) return {shortCircuit:true,
    url:"data:text/javascript,export const createClient=globalThis.mockDb"};
  return next(url, context);
}});
await import("../index.ts");
beforeEach(() => {
  state = {calls:[], sent:[], admin:true, active:true, user};
  globalThis.fetch = async (url, options) => {
    state.sent.push(options);
    return Response.json({sessionId:state.returnId ?? sid, deliveryId:"delivery"}, {status:202});
  };
});
const request = (suffix, scope=a, body={message:"Which page?"}, token="staff") =>
  handler(new Request("https://example.invalid/agent-chat"+suffix, {
    method:body === null?"GET":"POST",
    headers:{"authorization":"Bearer "+token,"x-eve-scope":scope,"x-eve-user":"forged"},
    body:body===null?undefined:JSON.stringify(body),
  }));
test("RPC outage blocks a follow-up", async()=>{
  state.error=true;
  assert.equal((await request("/session/"+sid)).status,503);
  assert.equal(state.sent.length,0);
});
test("missing scope, legacy session, switched account and forged scope cannot dispatch", async()=>{
  for (const args of [["/session",""],["/session/not_saved"],["/session/"+sid,b],["/session",a,{message:"test",client_id:b}]])
    assert.ok((await request(...args)).status >= 400);
  assert.equal(state.sent.length,0);
});
test("start passes only authenticated context and claims the exact returned key",async()=>{
  assert.equal((await request("/session")).status,202);
  const {headers,body}=state.sent[0];
  assert.equal(headers["x-eve-user"], user);
  assert.equal(headers["x-eve-scope"], a);
  assert.equal(headers["x-eve-project"], "example");
  assert.deepEqual(JSON.parse(body),{message:"Which page?"});
  assert.equal(state.calls[1]._claim,true);
  assert.equal(state.calls[1]._session_key,sid);
});
test("unclaimed or malformed upstream session is never handed out",async()=>{
  state.claimFails=true;
  assert.ok((await request("/session")).status>=400);
  state.returnId="invalid";
  assert.ok((await request("/session")).status>=400);
});
test("staff with another identity, revoked access and non-admin are refused",async()=>{
  for(const change of [{user:b},{user,active:false},{admin:false,active:true}]){
    Object.assign(state,change);
    assert.equal((await request("/session/"+sid)).status,403);
  }
  assert.equal(state.sent.length,0);
});
test("answers, replay, live stream and cancel all require the original binding",async()=>{
  for (const [path,body] of [["",{answers:[{interactionId:"i",optionId:"approve"}]}],["/stream?follow=false",null],["/stream",null],["/cancel",undefined]]) {
    const send=(scope)=>path==="/cancel"?handler(new Request("https://example.invalid/agent-chat/session/"+sid+path,{method:"POST",headers:{"authorization":"Bearer staff","x-eve-scope":scope}})):request("/session/"+sid+path,scope,body);
    assert.equal((await send(b)).status,403);
    assert.equal((await send("agency")).status,403);
    assert.equal((await send(a)).status,202);
  }
  assert.equal(state.sent.length,4);
});
test("internal guards require the relay credential, session and matching record",async()=>{
  const payload={user,scope:a,session:sid,task:b};
  assert.ok((await request("/check",a,payload)).status>=400);
  const check=async (p)=> (await request("/check",a,p,"test-only")).json();
  assert.ok(!(await check({...payload,session:null})).allowed);
  state.record={client_id:b,module_key:"website"};
  assert.ok(!(await check(payload)).allowed);
  state.record={client_id:a,module_key:"seo"};
  assert.ok(!(await check(payload)).allowed);
  state.record={client_id:a,module_key:"website"};
  assert.equal((await check(payload)).allowed,true);
});

test("history callback is server-only, strictly bound, minimal and never cached", async()=>{
  const body = {user,scope:a,session:sid,query:"  north  "};
  assert.equal((await request("/recall",a,body)).status,403);
  const run = changes => request("/recall",a,{...body,...changes},"test-only");
  for (const change of [{scope:"agency"},{session:null},{user:""},{client:b},{query:null},{query:"x".repeat(121)}]) {
    assert.equal((await run(change)).status,403);
  }
  assert.deepEqual(state.calls,[]);
  const ok = await run({});
  assert.equal(ok.headers.get("cache-control"),"no-store");
  assert.deepEqual((await ok.json()).messages,[{role:"user",content:"Start with the north page",at:"2026-12-03",thread:"2026-12-01",seq:2}]);
  assert.deepEqual(state.calls[0],{_user_id:user,_scope:a,_session_key:sid,_query:"north"});
  for(const change of [{scope:b},{user:b},{session:"different_session"}]) {
    const res = await run(change);
    assert.equal(res.status,403);
    assert.ok(!(await res.text()).includes("north page"));
  }
  state.error = true;
  assert.equal((await run({})).status,503);
  assert.equal(state.sent.length,0);
});
test("only a validated button response supplies a decision, never text or browser headers", async () => {
  for (const message of ["1", "approve", "Approve", "yes", "deny"]) {
    const res = await handler(new Request("https://example.invalid/agent-chat/session/"+sid, {
      method:"POST", headers:{"authorization":"Bearer staff","x-eve-scope":a,"x-eve-decision":"forged"},
      body:JSON.stringify({message}),
    }));
    assert.equal(res.status,202);
    assert.equal(state.sent.at(-1).headers["x-eve-decision"], undefined);
  }
  for (const optionId of ["approve","deny"]) {
    assert.equal((await request("/session/"+sid,a,{answers:[{interactionId:"i",optionId}]})).status,202);
    assert.deepEqual(JSON.parse(decodeURIComponent(state.sent.at(-1).headers["x-eve-decision"])),[sid,"i",optionId]);
  }
  assert.equal((await request("/session/"+sid,a,{answers:[{interactionId:"i",optionId:"approve",input:{}}]})).status,400);
});

test("specialist consent accepts structured answers and keeps numbers and option names as chat text", async () => {
  state.permissions = {content:"ask"};
  for (const message of ["Approve", " DENY ", "1", "1e0", "0x2", "Approve once"]) {
    assert.equal((await request("/session/"+sid, a, {message})).status, 202);
    assert.equal(JSON.parse(state.sent.at(-1).body).message, JSON.stringify(message));
    assert.equal(state.sent.at(-1).headers["x-eve-decision"], undefined);
  }
  for (const message of ["Approve this?", "3", "Step 1"]) {
    await request("/session/"+sid, a, {message});
    assert.equal(JSON.parse(state.sent.at(-1).body).message, message);
  }
  const answers = [{interactionId:"id", optionId:"approve"}];
  await request("/session/"+sid, a, {answers});
  assert.deepEqual(JSON.parse(state.sent.at(-1).body), {answers});
});
