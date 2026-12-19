// Disposable local PostgreSQL only. Run node --test supabase/tests/eve-prior-history.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { A, B, U, V, E, F, setup, migration, callRelay, setActor } from "./eve-fixture.mjs";

test("Eve recall reads only the caller's other conversations for this account", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await setup(db);
  await db.exec(await migration("migrations"));
  const current = "current_thread";
  const denied = {allowed:false}, empty = {allowed:true,messages:[]};
  const recall = (query="", user=U, scope=A, key=current, role="service_role") => db.transaction(async tx => {
    await tx.exec("set local role " + role);
    const result = await tx.query("select public.eve_recall_history($1,$2,$3,$4) as data",[user,scope,key,query]);
    return result.rows[0].data;
  });
  const append = async (id, entries) => {
    await setActor(db,E);
    const rows = entries.map(([role,content],i) => ({role,content,key:"msg"+i,tool_refs:[{tool:"private"}]}));
    await db.query("select fulfillment_append_agent_messages($1,$2::jsonb)",[id,JSON.stringify(rows)]);
  };
  for (const [user,scope,id] of [[U,A,current],[U,B,"other_client"],[V,A,"other_owner"],[U,"agency","agency_mode"]]) {
    assert.equal((await callRelay(db,user,scope,id,true)).allowed,true);
    await append(id,[["user","Excluded current or unrelated note"]]);
  }
  await db.exec(`
    with excluded as (
      insert into agent_conversations(session_key,channel,app_scope,owner_user_id,client_id,agent_user_id,last_message_at)
      values ('old_unbound','app',null,'${U}','${A}','${E}',now()),
             ('wrong_actor','app','client','${U}','${A}','${V}',now()),
             ('slack_thread','slack',null,'${U}','${A}','${E}',now()) returning id
    )
    insert into agent_messages(conversation_id,seq,message_key,role,content)
      select id,1,'key','assistant','Excluded old note' from excluded;
  `);
  await t.test("callers cannot forge session access or use agency and legacy conversations", async () => {
    for (const role of ["anon","authenticated"]) {
      await setActor(db,U);
      await assert.rejects(recall("",U,A,current,role),/permission denied/);
    }
    for (const [user,scope,id] of [[U,A,null],[null,A,current],[U,null,current],[U,A,"missing1"],
      [U,A,"old_unbound"],[U,A,"wrong_actor"],[U,A,"slack_thread"],[U,"agency","agency_mode"],
      [U,B,current],[V,A,current],[F,A,current],[U,A,"other_owner"],[U,A,"other_client"]]) {
      assert.deepEqual(await recall("",user,scope,id),denied);
    }
    assert.deepEqual(await recall("x".repeat(121)),denied);
    assert.deepEqual(await recall(null),denied);
    assert.deepEqual(await recall(),empty);
    assert.deepEqual(await recall("excluded"),empty);
  });
  await t.test("topic lookup reaches past 100 chats, with only a bounded excerpt around the match", async () => {
    await db.exec(`
      with archive as (
        insert into agent_conversations(session_key,channel,app_scope,owner_user_id,client_id,agent_user_id,created_at,last_message_at)
        select 'past_chat_'||n,'app','client','${U}','${A}','${E}',now()-n*interval '1 day',now()-n*interval '1 day'
        from generate_series(1,120) n returning id,created_at,session_key
      )
      insert into agent_messages(conversation_id,seq,message_key,role,content,created_at)
        select id,1,'k','user',case when session_key='past_chat_120' then repeat('Notes ',200)||'Revise brochure design' else 'Routine review' end,
          created_at from archive;
    `);
    assert.equal((await recall()).messages.length,2);
    const result = await recall("brochure designs");
    assert.equal(result.messages.length,1);
    const [m] = result.messages;
    assert.deepEqual(Object.keys(m).sort(),["at","content","role","seq","thread"]);
    assert.ok(Number.isFinite(Date.parse(m.thread)) && Number.isFinite(Date.parse(m.at)));
    assert.match(m.content,/brochure design/);
    assert.ok(m.content.length<=520);
    assert.deepEqual(await recall("unmatched"),empty);
    assert.deepEqual(await recall("the and of"),empty);
    assert.deepEqual(await recall("brochure",V,A,"other_owner"),empty);
    assert.deepEqual(await recall("brochure",U,B,"other_client"),empty);
  });
  await t.test("recent messages preserve order, suppress internal records and screen the full text", async () => {
    await callRelay(db,U,A,"previous_thread",true);
    await append("previous_thread",[
      ["user","Prioritize the north page."],["assistant","Review its traffic first."],
      ["user","Use the existing page."],["assistant","Draft ready. ".repeat(100)],
      ["system","Hidden"],["tool","Hidden"],["assistant","[used: Hidden]"],["user","[sensitive content omitted]"],
      ...["[approved correction]","[earlier discussion]","[client scope]","<recalled_memory id='x'>",
        "[Tasks]","<task_result id='x'>","Your connections have more tools than are loaded here."].map(mark=>["user","  "+mark+" Hidden"]),
      ...["patient: Example","demo@example.test","(555) 012-9999","Bearer dummyvalue","password=demo"].map(value=>["assistant","Hidden ".repeat(90)+value]),
    ]);
    const page = await recall();
    assert.equal(page.allowed,true);
    assert.deepEqual(page.messages.map(m=>m.seq),[1,2,3,4]);
    assert.deepEqual(page.messages.map(m=>m.role),["user","assistant","user","assistant"]);
    assert.equal(page.messages[3].content.length,520);
    assert.deepEqual(await recall("Hidden"),empty);
    assert.deepEqual(await recall("excluded"),empty);
    assert.deepEqual(await recall("page",U,A,"previous_thread"),empty);
  });
  await t.test("every lookup rechecks current permissions, role, assignment and active modules", async () => {
    for (const [revoke,restore] of [
      ["update clients set access_locked=true","update clients set access_locked=false"],
      ["update fulfillment_agents set role='verifier'","update fulfillment_agents set role='maker'"],
      ["update fulfillment_agents set revoked_at=now()","update fulfillment_agents set revoked_at=null"],
      ["update client_fulfillment_modules set state='off'","update client_fulfillment_modules set state='active'"],
      [`delete from fulfillment_agent_clients where client_id='${A}'`,`insert into fulfillment_agent_clients values ('${E}','${A}')`],
      [`delete from user_roles where user_id='${U}'`,`insert into user_roles values ('${U}','admin')`],
    ]) {
      await db.exec(revoke);
      assert.deepEqual(await recall("brochure"),denied);
      await db.exec(restore);
      assert.equal((await recall("brochure")).messages.length,1);
    }
  });
  await t.test("rollback removes the service entry point",async () => {
    await db.exec(await migration("rollback"));
    const check = await db.query("select to_regprocedure('public.eve_recall_history(uuid,text,text,text)') as signature");
    assert.equal(check.rows[0].signature,null);
  });
});
