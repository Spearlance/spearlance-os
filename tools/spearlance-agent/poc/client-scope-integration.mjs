// Optional adapter for client-scope-smoke.mjs --integration.
// Loads the real browser transport, Edge handler, memory migration and scope RPCs.
// Auth, Supabase's HTTP client and Deno.serve are local stand-ins. No network credentials.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const ts = createRequire(new URL("../../../package.json", import.meta.url))("typescript");
import { PGlite } from "@electric-sql/pglite";
import { A, B, U, V, E, setup, callRelay, setActor, migration } from "../../../supabase/tests/eve-fixture.mjs";

export { A, B, U };
const project = "https://zlljsdaxsggkasvympku.supabase.co";
const origin = "https://local.test";

function compile(path) {
  const source = readFileSync("../../" + path, "utf8");
  return ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
}

export async function createBridge(bearer, base) {
  const db = new PGlite();
  await setup(db);
  await db.exec(await migration("migrations"));
  await db.exec(readFileSync("../../supabase/migrations/20261227120000_eve_permissions.sql", "utf8"));
  const config = {
    EVE_AGENT_BEARER: bearer, EVE_AGENT_URL: origin, SUPABASE_URL: project,
    SUPABASE_SERVICE_ROLE_KEY: "test-service", SUPABASE_ANON_KEY: "test-anon",
  };
  function createClient(url, key) {
    assert.equal(url, project);
    return {
      auth: { getUser: async token => ({ data: { user: { id: token } } }) },
      async rpc(fn, args) {
        if (fn === "has_role") return { data: [U, V].includes(args._user_id) && args._role === "admin" };
        assert.equal(key, "test-service");
        if (fn === "eve_recall_history") {
          const data = await db.transaction(async tx => {
            await tx.exec("set local role service_role");
            const res = await tx.query("select public.eve_recall_history($1,$2,$3,$4) as json",
              [args._user_id, args._scope, args._session_key, args._query]);
            return res.rows[0].json;
          });
          return { data };
        }
        assert.equal(fn, "eve_check_scope");
        return { data: await callRelay(db, args._user_id, args._scope, args._session_key, args._claim) };
      },
    };
  }
  let handler;
  const deno = { serve: h => { handler = h; }, env: { get: k => config[k] } };
  function remap(url, init) {
    const target = new URL(url);
    assert.equal(target.origin, origin);
    return fetch(new URL(target.pathname + target.search, base), init);
  }
  new Function("exports", "require", "Deno", "fetch", compile("supabase/functions/agent-chat/index.ts"))(
    {}, () => ({ createClient }), deno, remap,
  );
  const transport = {};
  const sb = { supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: U }, access_token: U } } }) } } };
  const code = compile("src/lib/agentChat/transport.ts").replaceAll("import.meta.env", "env");
  new Function("exports", "require", "env", "fetch", code)(
    transport, () => sb, { VITE_SUPABASE_URL: project, VITE_SUPABASE_PUBLISHABLE_KEY: "fake-anon" },
    (url, init) => handler(new Request(url, init)),
  );
  const view = scope => ({ userId: U, scope });
  async function read(id, scope) {
    const facts = [];
    const options = { startIndex: 0, follow: false, signal: AbortSignal.timeout(5000) };
    for await (const line of transport.streamLines(view(scope), id, options)) facts.push(...(line.facts ?? []));
    return facts;
  }
  async function history(scope, owner = U) {
    await setActor(db, owner);
    const r = await db.query("select public.eve_list_my_sessions($1) as json", [scope]);
    return r.rows[0].json.conversations.map(row => row.session_key);
  }
  const refused = request => request.then(() => false, error => error.status === 403);
  return {
    read,
    async configure(scope, changes) {
      return db.transaction(async tx => {
        await setActor(tx,U);
        await tx.exec("set local role authenticated");
        const res = await tx.query("select public.eve_save_permissions($1, public.eve_permission_settings($1)->>'revision', $2::jsonb) as data",
          [scope,JSON.stringify(changes)]);
        return res.rows[0].data;
      });
    },
    answer: (id, interaction, decision, scope) => transport.sendAnswer(view(scope), id, interaction, decision),
    send: (id, message, scope) => id ? transport.sendMessage(view(scope), id, message) : transport.startSession(view(scope), message),
    async callback(req, input) {
      const result = await handler(new Request(project + req.url, { headers: req.headers, method: "POST", body: JSON.stringify(input) }));
      return await result.json();
    },
    async append(input) {
      await setActor(db, E);
      const result = await db.query("select public.fulfillment_append_agent_messages($1,$2::jsonb) as json", [input.session_key, JSON.stringify(input.messages)]);
      return result.rows[0].json;
    },
    async feedback(input) {
      return db.transaction(async tx => {
        await setActor(tx, E);
        const res = await tx.query("select public.fulfillment_list_agent_feedback($1,$2,$3,$4,false) as json",
          [input.client_id ?? null, input.state, input.limit, input.include_agency]);
        return res.rows[0].json;
      });
    },
    async propose(input) {
      return db.transaction(async tx => {
        await setActor(tx, E);
        const res = await tx.query("select public.fulfillment_propose_agent_feedback($1,$2,$3,$4,$5) as json",
          [input.kind, input.text, input.reason, input.client_id, input.session_key]);
        return res.rows[0].json;
      });
    },
    async decide(decision) {
      await db.transaction(async tx => {
        await setActor(tx, U);
        const res = await tx.query("select public.eve_decide_feedback($1::text,id,$2) as json from public.agent_feedback where client_id=$1::text::uuid",
          [A,decision]);
        assert.equal(res.rows.length,1);
        assert.equal(res.rows[0].json.feedback.state,decision === "approve" ? "approved" : "retired");
      });
    },
    async verify(check, id, second, fresh) {
      check("A visible only under A", (await history(A)).sort().join() === [id, fresh].sort().join());
      check("B visible only under B", (await history(B)).join() === second);
      check("other staff history excludes A", !(await history(A, V)).includes(id));
      check("relay denies client switch on stream", await refused(read(id, B)));
      check("relay denies client switch on approval", await refused(transport.sendAnswer(view(B), id, "prompt", "approve")));
      check("relay denies client switch on cancel", await refused(transport.cancelTurn(view(B), id)));
      const result = await db.query(`
        select c.client_id,c.message_count,count(m.id) as messages,
          count(*) filter(where m.role='user' and m.content like '%Which page%') as page
        from agent_conversations c left join agent_messages m on c.id=m.conversation_id
        where c.session_key=$1 and c.owner_user_id=$2 group by c.id`, [id, U]);
      const row = result.rows[0];
      check("stored history has owner, client, correct count and one copy of follow-up",
        row?.client_id === A && row.messages === row.message_count && row.page === 1);
      const replay = await db.query(`select content from agent_messages m join agent_conversations c on c.id=m.conversation_id
        where c.session_key=$1 and m.role='user' and (m.content like '%[earlier discussion]%' or m.content like '%[approved feedback]%'
        or m.content like '%[client scope]%' or m.content like '%north canopy%')`, [fresh]);
      check("recalled notes never become new human messages", replay.rows.length === 0);
      await db.query("delete from public.fulfillment_agent_clients where client_id=$1", [A]);
      check("revocation blocks stream", await refused(read(id, A)));
      check("revocation blocks turn", await refused(transport.sendMessage(view(A), id, "scope Hello")));
      check("revoked history disappears", (await history(A)).length === 0);
      check("other client remains available", (await history(B)).includes(second));
    },
    close: () => db.close(),
  };
}
