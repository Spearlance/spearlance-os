// Disposable PGlite. No network, credentials or live records.
// node --test supabase/tests/eve-permissions.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { A, B, U, V, E, F, setup, setActor, callRelay, migration } from "./eve-fixture.mjs";

const file = folder => readFile(new URL(`../${folder}/20261227120000_eve_permissions.sql`, import.meta.url), "utf8");
const db = new PGlite();
const one = async (expr, args = []) => (await db.query("select " + expr + " as result", args)).rows[0].result;
const admin = async (actor = U) => {
  await db.exec("reset role");
  await setActor(db, actor);
  await db.exec("set role authenticated");
};
const root = sql => db.exec("reset role; " + sql);
const read = scope => one("public.eve_permission_settings($1)", [scope]);
const save = (scope, revision, changes) => one("public.eve_save_permissions($1,$2,$3::jsonb)", [scope,revision,JSON.stringify(changes)]);
const patch = async (scope, changes) => save(scope, (await read(scope)).revision, changes);
const audit = async () => (await db.query("select * from eve_private.permission_revisions order by id")).rows;
const factory = {
  research:"automatic", reporting:"automatic", opportunities:"automatic", content:"automatic",
  monitoring:"automatic", duda_draft:"ask", clickup:"ask",
};
const session = "cedar_session_xyz";
const denied = { allowed:false };

test("Eve permission settings, relay checks and audit", async t => {
  t.after(() => db.close());
  await setup(db);
  await db.exec(await migration("migrations"));
  const up = await file("migrations");
  const down = await file("rollback");
  await db.exec(up);

  await t.test("only a human admin can manage permissions, even if an agent also holds admin", async () => {
    await root(`insert into user_roles values ('${E}','admin');
      insert into profiles values ('${E}','admin','{}');
      insert into user_roles values ('${B}','client');`);
    for (const uid of ["", F, B, E]) {
      await admin(uid);
      for (const scope of ["agency", A]) {
        await assert.rejects(read(scope), /FF\|FORBIDDEN/);
        await assert.rejects(save(scope,"stale",{reporting:"blocked"}), /FF\|FORBIDDEN/);
      }
    }
    assert.deepEqual(await callRelay(db,E,"agency","agent_adm",true),denied);
    await root(`delete from user_roles where user_id='${E}'; delete from profiles where id='${E}';`);
    await admin();
    for (const scope of ["", "Agency", A.toUpperCase(), E, null]) await assert.rejects(read(scope), /FF\|FORBIDDEN/);
    for (const role of ["anon","service_role"]) {
      await root("set role " + role);
      await assert.rejects(read(A),/permission denied/);
      await assert.rejects(save(A,"stale",{reporting:"blocked"}),/permission denied/);
    }
    await admin();
  });

  await t.test("no direct reads or writes to audit history, internal helpers or the relay", async () => {
    await assert.rejects(db.query("select * from eve_private.permission_revisions"),/permission denied/);
    await assert.rejects(db.query("delete from eve_private.permission_revisions"),/permission denied/);
    await assert.rejects(one("eve_private.permission_snapshot($1)",[A]),/permission denied/);
    await assert.rejects(one("eve_check_scope($1,$2)",[U,A]), /permission denied/);
    await root("set role service_role");
    await assert.rejects(one("eve_private.eve_check_scope($1,$2)",[U,A]),/permission denied/);
    await admin();
  });

  await t.test("all scopes get complete defaults, only the original user and client can reuse a binding",async () => {
    for (const scope of ["agency", A, B]) {
      const settings = await read(scope);
      assert.equal(typeof settings.revision, "string");
      assert.deepEqual(settings, { scope, revision:settings.revision, defaults:factory, overrides:{}, effective:factory });
      assert.deepEqual((await callRelay(db,U,scope)).permissions, factory);
    }
    assert.deepEqual(await callRelay(db,U,A,session,true), {
      allowed:true, modules:["aeo","seo","website"], client_name:"Cedar North", permissions:factory,
    });
    for (const args of [[V,A,session],[U,A,session,true],[U,"agency",session],[U,B,session],[U,A,"unknown_id"]]) {
      assert.deepEqual(await callRelay(db,...args),denied);
    }
  });

  await t.test("atomic validation rejects malformed input, new keys and automatic external writes",async () => {
    const start = await read("agency");
    for (const changes of [null,[],"ask",{}, {publishing:"automatic"}, {access:null}, {reporting:1},
      {reporting:{}}, {research:false}, {monitoring:["ask"]}, {content:"allow"},
      {reporting:"blocked", clickup:"automatic"}, {duda_draft:"automatic"}]) {
      await assert.rejects(save("agency",start.revision,changes), /FF\|INVALID_INPUT/);
    }
    await assert.rejects(patch(A,{duda_draft:"automatic"}), /FF\|INVALID_INPUT/);
    await assert.rejects(patch(A,{clickup:"automatic"}), /FF\|INVALID_INPUT/);
    assert.deepEqual(await read("agency"),start);
    await root("");
    assert.equal((await audit()).length,0);
    await admin();
  });

  await t.test("the newest defaults reach active sessions and invalidate open client forms", async () => {
    const before = await read(A);
    const defaults = await patch("agency",{reporting:"ask", clickup:"blocked"});
    assert.deepEqual(defaults.effective,{...factory,reporting:"ask",clickup:"blocked"});
    assert.deepEqual(defaults.defaults,defaults.effective);
    assert.deepEqual(defaults.overrides,{});
    assert.deepEqual((await callRelay(db,U,A,session)).permissions,defaults.effective);
    await assert.rejects(save(A,before.revision,{reporting:"automatic"}),/FF\|CONFLICT/);
    await assert.rejects(save(A,null,{reporting:"automatic"}),/FF\|CONFLICT/);
    await assert.rejects(save(B,(await read(A)).revision,{reporting:"automatic"}),/FF\|CONFLICT/);
  });

  await t.test("one admin cannot silently overwrite another, another client is unaffected", async () => {
    const first = await read(A);
    const sibling = await read(B);
    await admin(V);
    const second = await read(A);
    const saved = await save(A,second.revision,{reporting:"automatic",research:"blocked",content:"ask"});
    assert.deepEqual(saved.overrides,{reporting:"automatic",research:"blocked",content:"ask"});
    assert.deepEqual(saved.effective,{...first.defaults,...saved.overrides});
    assert.deepEqual((await callRelay(db,U,A,session)).permissions,saved.effective);
    await admin();
    await assert.rejects(save(A,first.revision,{content:"blocked"}),/FF\|CONFLICT/);
    assert.deepEqual(await read(A),saved);
    assert.deepEqual(await read(B),sibling);
    assert.deepEqual((await callRelay(db,U,B)).permissions,sibling.effective);
    await root("");
    const history = await audit();
    assert.equal(history.length,2);
    assert.equal(history[0].changed_by,U);
    assert.equal(history[1].changed_by,V);
    assert.equal(history[1].scope,A);
    assert.deepEqual(history[1].changes,saved.overrides);
    assert.ok(history[1].changed_at);
    await admin();
  });

  await t.test("an agency block overrides existing client exceptions and rejects attempts to loosen it",async () => {
    await patch("agency",{reporting:"blocked"});
    const masked = await read(A);
    assert.equal(masked.defaults.reporting,"blocked");
    assert.equal(masked.overrides.reporting,"automatic");
    assert.equal(masked.effective.reporting,"blocked");
    assert.equal((await callRelay(db,U,A,session)).permissions.reporting,"blocked");
    await assert.rejects(patch(A,{reporting:"ask"}),/FF\|INVALID_INPUT/);
    await assert.rejects(patch(B,{clickup:"ask"}),/FF\|INVALID_INPUT/);
    const cleared = await patch(A,{reporting:null});
    assert.equal(cleared.effective.reporting,"blocked");
    assert.deepEqual(cleared.overrides,{research:"blocked",content:"ask"});
    await patch("agency",{reporting:null,clickup:null});
    assert.deepEqual((await read("agency")).effective,factory);
    assert.equal((await read(A)).effective.reporting,"automatic");
    const reset = await patch(A,{research:null,content:null});
    assert.deepEqual(reset.effective,factory);
    assert.deepEqual(reset.overrides,{});
    await assert.rejects(save(A,masked.revision,{research:"ask"}),/FF\|CONFLICT/);
  });

  await t.test("revoking an account or admin blocks open forms, relay permissions and new claims",async () => {
    const prior = await read(A);
    for (const [revoke,restore] of [
      [`update clients set access_locked=true where id='${A}'`,"update clients set access_locked=false"],
      [`delete from fulfillment_agent_clients where client_id='${A}'`,`insert into fulfillment_agent_clients values ('${E}','${A}')`],
      ["update fulfillment_agents set status='revoked'","update fulfillment_agents set status='active'"],
      [`delete from user_roles where user_id='${U}'`,`insert into user_roles values ('${U}','admin')`],
    ]) {
      await root(revoke);
      await admin();
      await assert.rejects(read(A),/FF\|FORBIDDEN/);
      await assert.rejects(save(A,prior.revision,{research:"ask"}),/FF\|FORBIDDEN/);
      assert.deepEqual(await callRelay(db,U,A,session),denied);
      assert.deepEqual(await callRelay(db,U,A,"forbidden",true),denied);
      await root(restore);
      await admin();
      assert.deepEqual(await read(A),prior);
    }
  });

  await t.test("rollback restores original service-only scope checks, reapply retains sessions",async () => {
    await root(down);
    assert.deepEqual(await callRelay(db,U,A,session),{allowed:true,modules:["aeo","seo","website"],client_name:"Cedar North"});
    assert.equal(await one("to_regprocedure('public.eve_permission_settings(text)') is null"),true);
    assert.equal(await one("to_regprocedure('public.eve_save_permissions(text,text,jsonb)') is null"),true);
    await admin();
    await assert.rejects(one("eve_check_scope($1,$2)",[U,A]), /permission denied/);
    await root(up);
    assert.deepEqual((await callRelay(db,U,A,session)).permissions,factory);
    await root(down);
    await db.exec(await migration("rollback"));
  });
});
