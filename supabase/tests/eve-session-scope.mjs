// Local only: npm install --no-save --package-lock=false @electric-sql/pglite@0.6.3
// node --test supabase/tests/eve-session-scope.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { A,B,U,V,E,F,setup,setActor,callRelay,migration } from "./eve-fixture.mjs";

const db = new PGlite();
const relay = (...args) => callRelay(db,...args);
const one = async (expr,params=[]) => (await db.query("select "+expr+" as result",params)).rows[0].result;
const staff = async uid => { await db.exec("reset role"); await setActor(db,uid); await db.exec("set role authenticated"); };
const root = async sql => { await db.exec("reset role"); if (sql) await db.exec(sql); };
const list = scope => one("eve_list_my_sessions($1)",[scope]);
const saved = (scope,id,before=null) => one("eve_saved_messages($1,$2,$3)",[scope,id,before]);
const hidden = {allowed:false,has_more:false,messages:[]};
const read = key => one("fulfillment_get_agent_conversation($1)",[key]);
const record = (key,scope) => one("fulfillment_record_agent_conversation($1,'app',null,$2)",[key,scope]);
const append = key => one("fulfillment_append_agent_messages($1,$2::jsonb)",[key,JSON.stringify([
  {key:"1",role:"user",content:"Which page?"},{key:"2",role:"assistant",content:"Synthetic drilldown",tool_refs:[{tool:"pages"}]}
])]);
const feedback = (key,scope) => one("fulfillment_propose_agent_feedback('correction','Keep this location separate','Two accounts',$1,$2)",[scope,key]);
const search = scope => one("fulfillment_search_agent_messages('drilldown',$1)",[scope]);
const denied = {allowed:false};
const key = "test_alpha1", other = "test_beta22", agency = "agency_mode", legacy = "old_thread1";

test("client-bound Eve memory using PostgreSQL in memory",async t => {
  t.after(() => db.close());
  await setup(db);
  const up = await migration("migrations");
  await t.test("before fix: reproduce null client, relabel, unclaimed and cross-admin history", async () => {
    await staff(U);
    const data = await record(legacy,null);
    assert.equal(data.conversation.client_id,null);
    assert.equal(await one("fulfillment_agent_session_access('missing_id')"),"unclaimed");
    await staff(E);
    assert.equal((await append(legacy)).appended,2);
    assert.equal((await append("orphan_agent")).appended,2);
    await staff(V);
    assert.equal((await read(legacy)).messages.length,2);
    assert.equal((await record("other_old",A)).conversation.client_id,A);
    assert.equal((await record("other_old",B)).conversation.client_id,B);
    await root(up);
  });
  await t.test("private grants: no browser-side claim, table, original RPC or anonymous list",async () => {
    await staff(U);
    await assert.rejects(one("eve_check_scope($1,$2,$3,true)",[U,A,key]),/permission denied/);
    await assert.rejects(one("eve_private.fulfillment_record_agent_conversation($1)",[key]),/permission denied/);
    await assert.rejects(db.query("select * from agent_conversations"),/permission denied/);
    await db.exec("reset role; set role anon");
    await assert.rejects(list(A),/permission denied/);
    await assert.rejects(saved(A,key),/permission denied/);
    await root();
  });
  await t.test("invalid or missing scope, unknown or unowned session, stale client and wrong role",async () => {
    for (const s of [null,"","Cedar",A.toUpperCase()," agency",E]) assert.deepEqual(await relay(U,s),denied);
    for (const actor of [null,F,E]) for (const scope of [A,"agency"]) assert.deepEqual(await relay(actor,scope),denied);
    assert.deepEqual(await relay(U,A,null,true),denied);
    assert.deepEqual(await relay(U,A,"short",true),denied);
    assert.deepEqual(await relay(U,A,key),denied);
    assert.deepEqual(await relay(U,"agency",legacy),denied);
    for (const k of [legacy,"orphan_agent","other_old"]) {
      assert.deepEqual(await relay(U,A,k,true),denied);
      await staff(U);
      await assert.rejects(read(k),/FORBIDDEN/);
      await assert.rejects(record(k,A),/FORBIDDEN/);
      assert.equal(await one("fulfillment_agent_session_access($1)",[k]),"other");
    }
    await staff(E);
    await assert.rejects(append(key),/FORBIDDEN/);
    await assert.rejects(append(legacy),/FORBIDDEN/);
    await root();
  });
  await t.test("separate client and agency sessions. No duplicate claims or moves",async () => {
    assert.deepEqual(await relay(U,A),{allowed:true,modules:["aeo","seo","website"],client_name:"Cedar North"});
    assert.deepEqual(await relay(U,"agency",agency,true),{allowed:true,client_name:null,modules:[]});
    assert.equal((await relay(U,A,key,true)).allowed,true);
    assert.equal((await relay(U,B,other,true)).client_name,"Cedar Snowfighters");
    assert.equal((await relay(V,A,"test_alpha2",true)).allowed,true);
    assert.equal((await relay(U,A,key)).allowed,true);
    for (const args of [[U,A,key,true],[U,B,key,true],[V,A,key,true],[V,A,key],[U,B,key],[U,"agency",key],[U,A,agency]]) {
      assert.deepEqual(await relay(...args),denied);
    }
    await staff(U);
    await assert.rejects(record(key,B),/FORBIDDEN/);
    await assert.rejects(one("fulfillment_record_agent_conversation($1,'slack')",[key]),/FORBIDDEN/);
    await assert.rejects(append(key),/FORBIDDEN/);
    for (const [scope,id] of [[A,key],[B,other],["agency",agency]]) {
      const sessions = await list(scope);
      assert.equal(sessions.allowed,true);
      assert.deepEqual(sessions.conversations.map(x=>x.session_key),[id]);
      assert.equal(sessions.conversations[0].title,null);
    }
    assert.deepEqual(await list(""),{allowed:false,conversations:[]});
    assert.equal(await one("fulfillment_agent_session_access($1)",[key]),"owner");
    await root();
  });
  await t.test("append, de-duplicate, reopen and search with exact scope and owner", async () => {
    await staff(E);
    assert.equal((await append(key)).appended,2);
    assert.equal((await append(key)).skipped,2);
    await assert.rejects(record(key,B),/FORBIDDEN/);
    await assert.rejects(read(key),/FORBIDDEN/);
    assert.deepEqual((await search(A)).matches,[]);
    await staff(U);
    const reopened = await read(key);
    assert.equal(reopened.conversation.client_id,A);
    assert.equal(reopened.conversation.owner_user_id,U);
    assert.equal(reopened.conversation.agent_user_id,E);
    assert.deepEqual(reopened.messages.map(m=>m.content),["Which page?","Synthetic drilldown"]);
    assert.equal((await list(A)).conversations[0].title,"Which page?");
    assert.deepEqual(await saved(A,key),{allowed:true,has_more:false,messages:[
      {seq:1,role:"user",content:"Which page?"},{seq:2,role:"assistant",content:"Synthetic drilldown"},
    ]});
    for (const [scope,id] of [[A,legacy],["agency",legacy],[B,key],["agency",key],[A,agency],[A,other],[A,"unknown1"],[null,key]]) {
      assert.deepEqual(await saved(scope,id),hidden);
    }
    assert.deepEqual(await saved("agency",agency),{...hidden,allowed:true});
    assert.deepEqual((await read(other)).messages,[]);
    assert.equal((await search(A)).matches[0].session_key,key);
    for (const scope of [B,null]) assert.deepEqual((await search(scope)).matches,[]);
    for (const actor of [V,F]) {
      await staff(actor);
      await assert.rejects(read(key),/FORBIDDEN/);
      assert.deepEqual(await saved(A,key),hidden);
      assert.equal(await one("fulfillment_agent_session_access($1)",[key]),"other");
      assert.deepEqual((await one("fulfillment_list_agent_conversations('mine')")).conversations,[]);
    }
    await staff(V);
    assert.deepEqual((await one("fulfillment_list_agent_conversations('all')")).conversations,[]);
    assert.deepEqual((await search(A)).matches,[]);
    await root();
  });
  await t.test("older sessions remain reachable and saved messages page without tool or approval events",async () => {
    await root(`begin;
      insert into agent_conversations(session_key,channel,app_scope,owner_user_id,client_id,agent_user_id,created_at)
        select 'past_session_'||n,'app','client','${U}','${A}','${E}',now()-n*interval '1 day' from generate_series(1,120) n;`);
    const oldest = "past_session_120";
    await staff(E);
    const messages = [
      ["system","Hidden"],["user","[client scope] internal"],["assistant","[used: list_tasks]"],
      ["user","[approved example] internal"],["tool","Hidden too"],["user","[sensitive content omitted]"],
      ...Array.from({length:52},(_,i)=>[i % 2 ? "assistant" : "user","Saved "+i]),
    ].map(([role,content],i)=>({role,content,key:"k"+i}));
    await one("fulfillment_append_agent_messages($1,$2::jsonb)",[oldest,JSON.stringify(messages)]);
    await root("update agent_conversations set last_message_at=created_at where session_key='past_session_120'");
    await staff(U);
    const index = (await list(A)).conversations;
    assert.equal(index.length,121);
    assert.equal(index.at(-1).session_key,oldest);
    assert.equal(index.at(-1).title,"Saved 0");
    const end = await saved(A,oldest);
    const middle = await saved(A,oldest,end.messages[0].seq);
    const start = await saved(A,oldest,middle.messages[0].seq);
    assert.deepEqual([end.has_more,middle.has_more,start.has_more],[true,true,false]);
    assert.deepEqual([...start.messages,...middle.messages,...end.messages].map(m=>m.content),messages.slice(5).map(m=>m.content));
    assert.deepEqual(await saved(B,oldest,end.messages[0].seq),hidden);
    await root("rollback");
  });
  await t.test("feedback remains proposed and bound to the correct active account",async () => {
    await staff(E);
    assert.equal((await feedback(key,A)).feedback.state,"proposed");
    for (const [k,s] of [[key,B],[key,null],[other,A],[agency,A],[legacy,null],["missing_key",A],[null,A]]) {
      await assert.rejects(feedback(k,s),/FORBIDDEN/);
    }
    await staff(V);
    await assert.rejects(feedback(key,A),/FORBIDDEN/);
    await root();
    assert.equal(await one("(select count(*)::int from agent_feedback)"),1);
  });
  await t.test("a moderation click cannot transfer to another client, agency or staff member",async () => {
    const id = await one("(select id from agent_feedback where state='proposed')");
    const decide = scope => one("eve_decide_feedback($1,$2,'approve')",[scope,id]);
    for (const actor of [V,E,F]) {
      await staff(actor);
      await assert.rejects(decide(A),/FORBIDDEN/);
    }
    await staff(U);
    for (const scope of [B,"agency",null]) await assert.rejects(decide(scope),/FORBIDDEN/);
    await root("update clients set access_locked=true");
    await staff(U);
    await assert.rejects(decide(A),/FORBIDDEN/);
    await root("update clients set access_locked=false");
    await staff(U);
    assert.equal((await decide(A)).feedback.state,"approved");
    await assert.rejects(decide(A),/CONFLICT/);
    await root();
  });
  await t.test("revocations stop preflight, history, feedback, append and new turns",async () => {
    const scenarios = [
      [`delete from fulfillment_agent_clients where client_id='${A}'`,`insert into fulfillment_agent_clients values ('${E}','${A}')`],
      ["update fulfillment_agents set status='revoked'","update fulfillment_agents set status='active'"],
      ["update fulfillment_agents set revoked_at=now()","update fulfillment_agents set revoked_at=null"],
      ["update fulfillment_agents set role='verifier'","update fulfillment_agents set role='maker'"],
      ["update clients set status='inactive'","update clients set status='active'"],
      ["update clients set access_locked=true","update clients set access_locked=false"],
      ["update profiles set role='client'","update profiles set role='admin' where id in (select user_id from user_roles where role='admin')"],
      [`delete from user_roles where user_id='${U}'`,`insert into user_roles values ('${U}','admin')`],
      ["update client_fulfillment_modules set state='configured'","update client_fulfillment_modules set state='active'"],
      ["update client_fulfillment_modules set effective_from=current_date+1","update client_fulfillment_modules set effective_from=null"],
      ["update client_fulfillment_modules set effective_to=current_date-1","update client_fulfillment_modules set effective_to=null"],
    ];
    for (const [revoke,restore] of scenarios) {
      await root(revoke);
      assert.deepEqual(await relay(U,A),denied,revoke);
      assert.deepEqual(await relay(U,A,key),denied,revoke);
      await staff(U);
      assert.deepEqual(await list(A),{allowed:false,conversations:[]});
      assert.deepEqual(await saved(A,key,5),hidden);
      await assert.rejects(read(key),/FORBIDDEN/);
      await staff(E);
      await assert.rejects(append(key),/FORBIDDEN/);
      await assert.rejects(feedback(key,A),/FORBIDDEN/);
      await root(restore);
      assert.equal((await relay(U,A,key)).allowed,true,restore);
    }
  });
  await t.test("widget archival metadata can change but ownership and message parents cannot",async () => {
    await db.exec("update chat_conversations set title='Renamed'");
    await assert.rejects(db.exec(`update chat_conversations set client_id='${B}'`),/cannot move/);
    await assert.rejects(db.exec(`update chat_conversations set user_id='${V}'`),/cannot move/);
    await assert.rejects(db.exec(`update chat_messages set conversation_id='${B}'`),/cannot move/);
  });
  await t.test("an explicitly pinned synthetic identity is required on Dev",async () => {
    await root("update fulfillment_agents set agent_key='zz-claude'");
    assert.deepEqual(await relay(U,A,key),denied);
    // Only on a disposable Dev database after verifying the synthetic identity.
    // Never add this override to a production migration or accept an agent key from the browser.
    await db.exec("create or replace function eve_private.agent_key() returns text language sql immutable set search_path='' as $$ select 'zz-claude'::text $$");
    assert.equal((await relay(U,A,key)).allowed,true);
  });
  await t.test("non-app recording still works, and deleting a client never grants agency access",async () => {
    await staff(E);
    assert.equal((await one("fulfillment_record_agent_conversation('other_chat','slack')")).created,true);
    assert.equal((await append("other_chat")).appended,2);
    assert.equal((await one("fulfillment_list_agent_conversations('mine')")).conversations.length,1);
    await root(`delete from clients where id='${B}'`);
    assert.deepEqual(await relay(U,"agency",other),denied);
    assert.deepEqual(await relay(U,B,other),denied);
  });
  await t.test("disposable rollback restores the old RPCs. Reapplying quarantines prior rows",async () => {
    await root(await migration("rollback"));
    assert.equal(await one("to_regprocedure('public.eve_check_scope(uuid,text,text,boolean)') is null"),true);
    assert.equal(await one("to_regprocedure('public.eve_saved_messages(text,text,integer)') is null"),true);
    await staff(U);
    assert.equal((await read(key)).messages.length,2);
    await root("update fulfillment_agents set agent_key='spearlance-agent'");
    await db.exec(up);
    assert.equal((await relay(U,A)).allowed,true);
    assert.deepEqual(await relay(U,A,key),denied);
  });
});
