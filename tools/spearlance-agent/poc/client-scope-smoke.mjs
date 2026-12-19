// Run from tools/spearlance-agent: node poc/client-scope-smoke.mjs (Node 26, npm ci).
// Add --integration for PGlite with real transport and Edge handler. Install @electric-sql/pglite@0.6.3 in the repo root.
// Builds a disposable copy and exercises Eve's channel, model recall, MCP,
// delegation, capture and restart. No .env files, provider keys or external services.
// The fake Fulfillment service permits BOTH accounts so it cannot mask scope bugs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const sql = process.argv.includes("--integration") ? await import("./client-scope-integration.mjs") : null;
const [a, b, user] = sql ? [sql.A, sql.B, sql.U] : [randomUUID(), randomUUID(), randomUUID()];
let bridge;
const modules = ["seo", "aeo", "website"];
const clients = [{ id: a, name: "Cedar North" }, { id: b, name: "Cedar Snowfighters" }];
const calls = [];
const recorded = [];
const claims = new Map();
const tools = ["get_client_context", "get_reporting_summary", "write_app_record", "request_app_approval"].map(name => ({
  name, description: "Synthetic " + name, inputSchema: { type: "object", properties: { client_id: { type: "string" }, area: { type: "string" } }, required: ["client_id"] },
}));
const bearer = randomUUID();
const host = "127.0.0.1";

async function stub(req, body) {
  const client = clients.find(c => c.id === (body.scope ?? body.input?.client_id ?? body.params?.arguments?.client_id));
  const role = req.headers.authorization?.split(" ")[1];
  const { operation, input, id, method, params } = body;
  const context = { client, modules: modules.map(module_key => ({ module_key, active: true })) };
  if (req.url.endsWith("/agent-chat/check") || req.url.endsWith("/agent-chat/recall")) {
    const recall = req.url.endsWith("/recall");
    calls.push({ role: "relay", operation: recall ? "recall" : "check", input: body });
    if (bridge) return bridge.callback(req, body);
    const allowed = role === bearer && body.user === user && claims.get(body.session) === body.scope;
    if (recall) return { allowed, messages: [] };
    return { allowed, modules, client_name: client?.name ?? null, permissions: {content: "automatic"} };
  }
  if (operation) {
    calls.push({ role, operation, input });
    if (operation === "create_client_task" && input.client_id === a && role === "root") {
      const duplicate = calls.filter(c=>c.operation===operation && c.input.dedupe_key===input.dedupe_key).length > 1;
      return {ok:true, data:{task:{...input,id:"12345678-aaaa-4aaa-8aaa-aaaaaaaaaaaa",sync_state:"pending"}, duplicate}};
    }
    if (operation === "list_monitored_sites" && input.client_id === a && role === "maker") {
      return { ok:true, data:{sites:[{platform:"duda", monitoring_state:"active", platform_site_id:"cedar-test",site_url:"https://cedar.example"}]} };
    }
    if (operation === "record_site_edit" && role === "maker" && input.client_id === a) {
      edits.push(input.phase);
      return {ok:true, data:{}};
    }
    if (operation === "list_clients") return { ok: true, data: { clients } };
    if (operation === "get_client_tasks") {
      const task = {client_id:a, module_key:"seo", work_state:"open", sync_state:"confirmed", updated_at:"2026-12-10T12:00:00Z"};
      return {ok:true, data:{tasks:[{...task,title:"Repair cedar page",description:"private body"},{...task,client_id:b,title:"foreign task"}]}};
    }
    if (bridge && operation === "propose_agent_feedback") return { ok:true, data:await bridge.propose(input) };
    if (operation === "list_agent_feedback") return { ok: true, data: bridge ? await bridge.feedback(input) : { feedback: client ? [{
      id: "pref-" + client.id, client_id: client.id, kind: "preference", state:"approved", text: "Example for " + client.name, reason: "Test",
    }] : [] } };
    if (operation === "append_agent_messages") {
      const data = bridge ? await bridge.append(input) : { appended: input.messages.length };
      recorded.push(input);
      return { ok: true, data };
    }
    if (operation === "get_client_context" && client) return { ok: true, data: context };
    return { ok: false, error: { code: "FORBIDDEN", message: "Unexpected operation" } };
  }
  if (id == null) return null;
  const rpc = result => ({ jsonrpc: "2.0", id, result });
  if (method === "initialize") return rpc({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "stub", version: "1.0.0" } });
  if (method === "tools/list") return rpc({ tools });
  if (method === "tools/call") {
    calls.push({ role, operation: params.name, input: params.arguments, mcp: true });
    return rpc({ content: [{ type: "text", text: JSON.stringify(context) }], structuredContent: context, isError: false });
  }
  return rpc({});
}
const edits = [];
let changeDuringBackup = false;
let headline = "<h1>Old headline</h1>";
const page = "/cedar-test/pages/" + "a".repeat(32);
const elements = "/v2" + page + "/elements";
async function duda(req,res) {
  const reply = value => res.writeHead(200, {"content-type":"application/json"}).end(JSON.stringify(value));
  const path = req.url.slice("/duda".length);
  if (req.method === "GET") {
    if (path === page) return reply({path:"services",type:"REGULAR"});
    if (path === elements) return reply({results:[{element_id:"hero",element_type:"PARAGRAPH",
      props:{data:{content:headline},style:{color:"navy"}}}]});
    if (path === "/backups/cedar-test") return reply([]);
  }
  if (req.method === "POST" && path === "/backups/cedar-test/create") {
    edits.push("backup");
    if (changeDuringBackup) headline = "<h1>Concurrent edit</h1>";
    return reply({backup_name:"agent_pre_edit_test"});
  }
  if (req.method === "PUT" && path === elements + "/batch") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const {updates} = JSON.parse(body);
    assert.deepEqual(updates,[{element_id:"hero",element_type:"PARAGRAPH",
      props:{data:{content:"<h1>New headline</h1>"},style:{color:"navy"}}}]);
    headline = updates[0].props.data.content;
    edits.push("write");
    return reply({results:[{element_id:"hero",success:true}]});
  }
  throw new Error("Unexpected Duda request " + req.method + " " + path);
}
const api = createServer(async (req, res) => {
  if (req.url.startsWith("/duda/")) return duda(req,res);
  if (req.method !== "POST") return res.writeHead(405).end();
  let text = "";
  for await (const chunk of req) text += chunk;
  const body = JSON.parse(text);
  if (req.url === "/research") {
    calls.push({operation:"public_search",input:body});
    return res.writeHead(200, {"content-type":"application/json"}).end(JSON.stringify({
      content: [{type:"web_search_tool_result", content:[{type:"web_search_result",title:"Public result",
        url:"https://example.com/cedar",encrypted_content:"do not include"}]}],
    }));
  }
  const result = Array.isArray(body) ? (await Promise.all(body.map(item => stub(req, item)))).filter(Boolean) : await stub(req, body);
  res.writeHead(result ? 200 : 202, { "content-type": "application/json" }).end(result ? JSON.stringify(result) : "");
});
async function listen(server) {
  server.listen(0, host);
  await once(server, "listening");
  return server.address().port;
}
const dir = mkdtempSync(join(tmpdir(), "eve-smoke-"));
const apiPort = await listen(api);
const probe = createServer();
const port = await listen(probe);
probe.close();
const base = "http://" + host + ":" + port + "/eve/v1";
const env = {
  HOME: dir, PATH: dirname(process.execPath) + delimiter + process.env.PATH, PORT: String(port), WORKFLOW_LOCAL_BASE_URL: base.split("/eve/")[0],
  TASK_TOOLS:"on", ANTHROPIC_API_KEY:"fake", DUDA_API_KEY:"fake", DUDA_WRITE_SITES:"cedar-test", DUDA_EDITING:"on",
  POC_MODEL: "mock", POC_BEARER: bearer, SLOS_ORCHESTRATOR_KEY: "root", SLOS_MAKER_KEY: "maker", SLOS_VERIFIER_KEY: "qa",
  DO_NOT_TRACK: "1", EVE_TELEMETRY_DISABLED: "1", NODE_OPTIONS: '--require="' + join(dir, "local.cjs") + '"',
};
const headers = (scope = a, owner = user) => ({
  authorization: "Bearer " + bearer, "content-type": "application/json", "x-eve-project": "zlljsdaxsggkasvympku", "x-eve-user": owner, "x-eve-scope": scope,
});
let child, log = "";
async function boot(...args) {
  child = spawn(process.execPath, [resolve("node_modules/eve/bin/eve.js"), ...args], { cwd: dir, env });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { log = (log + chunk).slice(-3000); });
  if (args[0] === "build") return assert.equal((await once(child, "exit"))[0], 0);
  for (let n = 0; n < 100 && child.exitCode === null; n++) {
    if ((await fetch(base + "/health").catch(() => null))?.ok) return;
    await sleep(100);
  }
  throw new Error("Eve failed to start");
}
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode) return;
  child.kill();
  await once(child, "exit");
}
const stream = (id, h) => fetch(base + "/session/" + id + "/stream?follow=false", { headers: h, signal: AbortSignal.timeout(5000) });
async function read(id, h) {
  if (bridge) return bridge.read(id, h["x-eve-scope"]);
  const res = await stream(id, h);
  assert.equal(res.status, 200);
  return (await res.text()).trim().split("\n").filter(Boolean).flatMap(line => JSON.parse(line).facts ?? []);
}
async function direct(id, message, h) {
  const res = await fetch(base + "/session" + (id ? "/" + id : ""), { method: "POST", headers: h, body: JSON.stringify({ message }) });
  assert.ok(res.ok, "send " + res.status);
  return await res.json();
}
async function send(id, message, scope = a) {
  const h = headers(scope);
  const { sessionId, deliveryId } = bridge ? await bridge.send(id, message, scope) : await direct(id, message, h);
  if (!id) claims.set(sessionId, scope);
  for (let n = 0; n < 150; n++) {
    await sleep(100);
    const facts = await read(sessionId, h);
    if (!facts.some(f => f.type === "delivery.settled" && f.data.deliveryId === deliveryId)) continue;
    const turn = facts.find(f => f.type === "delivery.consumed" && f.data.deliveryId === deliveryId)?.data.turnId;
    const reply = facts.filter(f => f.scope?.turnId === turn && f.type === "content.completed" && f.data.phase === "reply").map(f => f.data.value).join("\n");
    return { sessionId, reply, facts };
  }
  throw new Error("Timed out waiting for " + message);
}

// The model's delivery can settle before the memory hook finishes. Wait for
// the actual append before stopping the process or revoking the test account.
async function waitForCapture(id, question) {
  for (let i = 0; i < 100; i++) {
    if (recorded.some(r => r.session_key === id && r.messages.some(m => m.role === "user" && m.content === question))) return;
    await sleep(100);
  }
  throw new Error("The completed turn did not reach conversation storage.");
}

let failed = 0, total = 0;
function check(name, pass) {
  total++;
  if (!pass) failed++;
  console.log(pass ? "PASS" : "FAIL", name);
}
try {
  for (const file of ["agent", "package.json", "tsconfig.json"]) cpSync(file, join(dir, file), { recursive: true });
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"), "junction");
  const target = join(dir, "agent/lib/environment.ts");
  const url = "https://${ref}.supabase.co/functions/v1/";
  const source = readFileSync(target, "utf8");
  assert.ok(source.includes(url));
  writeFileSync(target, source.replace(url, "http://" + host + ":" + apiPort + "/functions/v1/"));
  const searchFile = join(dir, "agent/lib/public-research.ts");
  writeFileSync(searchFile, readFileSync(searchFile,"utf8").replace("https://api.anthropic.com/v1/messages",
    "http://" + host + ":" + apiPort + "/research"));
  const dudaFile = join(dir, "agent/lib/duda.ts");
  writeFileSync(dudaFile, readFileSync(dudaFile, "utf8").replace("https://api.duda.co/api/sites/multiscreen",
    "http://" + host + ":" + apiPort + "/duda"));
  writeFileSync(join(dir, "local.cjs"), `
    const net = require("node:net"), connect = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function(...args) {
      const addr = Array.isArray(args[0]) ? args[0][0] : args[0];
      const host = typeof addr === "object" ? addr.host : typeof args[1] === "string" ? args[1] : null;
      if (host && !["127.0.0.1", "::1", "localhost"].includes(host)) throw new Error("Loopback only");
      return connect.apply(this, args);
    };
  `);
  if (sql) bridge = await sql.createBridge(bearer, base);
  await boot("build");
  await boot("start", "--host", host);
  const denied = async h => {
    const res = await fetch(base + "/session", { method: "POST", headers: h, body: JSON.stringify({ message: "scope denied" }) });
    await res.body?.cancel();
    return [401, 403].includes(res.status);
  };
  check("missing scope fails closed", await denied(headers("")));
  check("wrong project fails closed", await denied({ ...headers(), "x-eve-project": "other" }));
  const { sessionId: id, reply } = await send(null, "scope What should we work on next?");
  check("unnamed start uses selected client", reply.includes(a));
  check("unnamed follow-up", (await send(id, "scope Which page would you change?")).reply.includes(a));
  check("selected client read reaches MCP", (await send(id, "ctx " + a)).reply.includes("Cedar North") &&
    calls.some(c => c.mcp && c.operation === "get_client_context" && c.input.client_id === a));
  const other = await send(id, "ctx " + b);
  check("second assigned client blocked before MCP", other.reply.includes("denied") && !calls.some(c => c.mcp && c.input.client_id === b));
  const conflict = await send(id, "resolve Cedar Snowfighters");
  check("name conflict requests clarification", conflict.reply.includes('"resolved":false'));
  check("name conflict cannot switch accounts", (await send(id, "scope Have we already done that?")).reply.includes(a));
  await send(id, "delegate Write a note for this client.");
  let childReturned = false;
  for (let i = 0; i < 80 && !childReturned; i++) {
    await sleep(100);
    childReturned = JSON.stringify(await read(id, headers())).includes("[content script] received");
  }
  check("maker receives scoped feedback and returns", childReturned && calls.some(c => c.role === "maker" && c.operation === "list_agent_feedback" && c.input.client_id === a));
  check("no foreign feedback fetched", !calls.some(c => c.operation === "list_agent_feedback" && c.input.client_id === b));
  check("another user cannot reopen", [401, 403, 404].includes((await stream(id, headers(a, randomUUID()))).status));
  check("another account cannot reopen", [401, 403, 404].includes((await stream(id, headers(b))).status));
  check("agency cannot reopen client session", [401, 403, 404].includes((await stream(id, headers("agency"))).status));
  const second = await send(null, "scope What should we work on next?", b);
  check("separate B thread", second.sessionId !== id && second.reply.includes(b) && !second.reply.includes(a));
  await waitForCapture(second.sessionId, "scope What should we work on next?");
  await stop();
  await boot("start", "--host", host);
  const resumed = await send(id, "scope Has this already been done?");
  check("scope and history survive server restart", resumed.reply.includes(a) && JSON.stringify(resumed.facts).includes("Which page would you change?"));
  await waitForCapture(id, "scope Has this already been done?");
  const saved = recorded.filter(r => r.session_key === id).flatMap(r => r.messages);
  check("capture records the right conversation", saved.some(m => m.content.includes("Which page would you change?")) && !saved.some(m => m.content.includes("Example for Cedar Snowfighters")));
  check("no system task messages saved as staff input", !saved.some(m => m.role === "user" && /^(?:\[Tasks\]|<task_result |Tasks\n- A call)/.test(m.content)));
  if (bridge) {
    check("root alone loads opening work once per session", calls.filter(c => c.operation === "get_client_tasks").length === 2 &&
      !calls.some(c => c.operation === "get_client_tasks" && c.role !== "root"));
    const proposed = await send(id, "remember " + a);
    check("model proposes a preference for a person's review", proposed.reply.includes("proposed"));
    await send(id, "We chose the north canopy page. Start there next time.");
    await waitForCapture(id, "We chose the north canopy page. Start there next time.");
    const fresh = await send(null, "snapshot Pick up where we left off");
    const snapshot = JSON.parse(fresh.reply);
    check("new session sees previous direction without another client ID", snapshot.history);
    check("only selected linked work reaches the model", snapshot.task && !snapshot.foreign);
    check("unapproved feedback excluded", !snapshot.approved);
    await bridge.decide("approve");
    check("approval reaches the next turn", JSON.parse((await send(fresh.sessionId,"snapshot next")).reply).approved);
    check("other client does not inherit decision or feedback", !(await send(second.sessionId,"prior canopy",b)).reply.includes("north canopy") &&
      !JSON.parse((await send(second.sessionId,"snapshot next",b)).reply).approved);
    await bridge.decide("retire");
    check("retirement replaces the active feedback snapshot", !JSON.parse((await send(fresh.sessionId,"snapshot next")).reply).approved);
    const found = await send(fresh.sessionId,"prior page");
    check("keyword search finds an older exchange outside the opening excerpts", found.reply.includes("Which page would you change?"));
    check("only a new session or an explicit search reads history", calls.filter(c => c.operation === "recall").length === 5);
    await waitForCapture(fresh.sessionId,"prior page");
    for (const name of ["client-continuity","account-review","fulfillment-review","seo-aeo-strategy","reporting-review","pm-brief","production-plan","search-watch","campaign-review","website-review","authority-review"]) {
      const source = readFileSync("agent/skills/" + name + "/SKILL.md", "utf8");
      const heading = source.match(/^# (.+)$/m)?.[1];
      const loaded = await send(fresh.sessionId, "skill " + name);
      check("built orchestrator loads " + name, heading && loaded.reply.includes(heading));
    }
    await waitForCapture(fresh.sessionId,"skill authority-review");
    await send(fresh.sessionId, "qaprobe");
    const qaHeading = readFileSync("agent/subagents/qa/skills/website-qa/SKILL.md","utf8").match(/^# (.+)$/m)?.[1];
    let qaReturned = false;
    for (let i = 0; i < 80 && !qaReturned; i++) {
      await sleep(100);
      const history = await read(fresh.sessionId, headers());
      qaReturned = !!qaHeading && JSON.stringify(history).includes(qaHeading);
    }
    check("independent QA loads website-qa", qaReturned && calls.some(c => c.role === "qa" && c.operation === "list_agent_feedback" && c.input.client_id === a));
    // The fake MCP server offers this write and would accept it for this client.
    const blocked = await send(fresh.sessionId,"guard " + a);
    // A filtered method is absent from the dispatcher schema. A policy refusal also prevents execution.
    check("trial prevents a matching client write before MCP", !calls.some(c => c.mcp && c.operation === "write_app_record") &&
      /denied|InvalidToolInputError|unknown tool|not available|not allowed/i.test(blocked.reply));
    await waitForCapture(fresh.sessionId,"guard " + a);
    const session = fresh.sessionId;
    await send(session, "reporttrial " + a);
    check("reporting reads run without a prompt", calls.some(c => c.mcp && c.operation === "get_reporting_summary" && c.input.client_id === a));
    await approvalTrial(session);
    await send(session, "scope Finish approval trial");
    await waitForCapture(session, "scope Finish approval trial");
    await bridge.verify(check, id, second.sessionId, fresh.sessionId);
  }
  console.log(total - failed + "/" + total + " checks passed");
  if (failed) process.exitCode = 1;
} catch (error) {
  console.error(log);
  throw error;
} finally {
  await stop();
  api.close();
  await bridge?.close();
  rmSync(dir, { recursive: true, force: true });
}

async function approvalTrial(session) {
  const facts = () => bridge.read(session, a);
  const waitFor = async (label, find) => {
    for (let n = 0; n < 65; n++) {
      await sleep(100);
      const seen = await facts();
      const hit = find(seen);
      if (hit) return hit;
      if (n === 64) console.error(seen.slice(-9).map(f=>[f.type,JSON.stringify(f.data).slice(0,240)]));
    }
    throw new Error("Timed out on " + label);
  };
  const open = async (command = "edittrial") => {
    const start = (await facts()).length;
    await bridge.send(session, command + " " + a, a);
    const batch = await waitFor("open " + command, all => {
      const part = all.slice(start);
      return part.some(f => f.type === "turn.paused") && part;
    });
    const event = batch.find(f => f.type === "interaction.opened");
    assert.equal(event.data.request.kind, "approval");
    return event.data;
  };
  const finish = async (request, option) => {
    const start = (await facts()).length;
    await bridge.answer(session, request.interactionId, option, a);
    const batch = await waitFor(option, all => {
      const part = all.slice(start);
      return part.some(f => f.type === "turn.settled") && part;
    });
    return batch;
  };
  const count = op => calls.filter(c=>c.operation === op).length;
  await bridge.configure(a,{reporting:"blocked"});
  const before = count("get_reporting_summary");
  const blockedReport = await send(session,"reporttrial " + a);
  check("blocking reporting affects the next call in an existing chat", before === count("get_reporting_summary") && blockedReport.reply.includes("denied"));
  await bridge.configure(a,{reporting:"ask"});
  const report = await open("reporttrial");
  check("a report approval describes the requested read", /reporting/i.test(report.request.prompt));
  await finish(report,"approve");
  check("one approved read reaches the reporting service", count("get_reporting_summary") === before + 1);
  const secondReport = await open("reporttrial");
  await bridge.configure("agency",{reporting:"blocked"});
  await finish(secondReport,"approve");
  check("an agency block cancels an outstanding client approval", count("get_reporting_summary") === before + 1);
  await bridge.configure("agency",{reporting:null});
  await bridge.configure(a,{reporting:null,research:"ask"});
  await finish(await open("searchtrial"),"deny");
  check("denial prevents sending the web query", count("public_search") === 0);
  const results = await finish(await open("searchtrial"),"approve");
  const search = calls.find(c=>c.operation==="public_search")?.input;
  check("the approved search receives only the public query", count("public_search") === 1 &&
    JSON.stringify(search.messages) === JSON.stringify([{role:"user",content:"cedar care"}]) &&
    !JSON.stringify(search).includes("Cedar North") && JSON.stringify(results).includes("Public result") &&
    !JSON.stringify(results).includes("do not include"));
  await bridge.configure(a,{research:"blocked"});
  check("blocking public research prevents provider access", (await send(session,"searchtrial " + a)).reply.includes("denied") && count("public_search") === 1);
  const task = await open("tasktrial");
  check("ClickUp shows the exact task before queuing", ["Cedar North","Review cedar service page","List three changes for review."].every(t=>task.request.prompt.includes(t)));
  await finish(task, "deny");
  check("reject never queues work", count("create_client_task") === 0);
  const revokedTask = await open("tasktrial");
  await bridge.configure(a,{clickup:"blocked"});
  await finish(revokedTask, "approve");
  check("revoked ClickUp permission stops pending work", count("create_client_task") === 0);
  await bridge.configure(a,{clickup:null});
  const created = await finish(await open("tasktrial"), "approve");
  check("approved task is queued, never reported as synced", count("create_client_task") === 1 &&
    created.some(f=>f.type==="call.settled" && f.data.output?.status === "queued"));
  const duplicate = await finish(await open("tasktrial"), "approve");
  check("identical work uses the same key and reports duplicate",duplicate.some(f=>f.type==="call.settled" && f.data.output?.status === "duplicate"));
  const revoked = await open();
  await bridge.configure(a,{duda_draft:"blocked"});
  await finish(revoked,"approve");
  check("pending Duda request respects a new client block",edits.length===0);
  await bridge.configure(a,{duda_draft:null});
  await bridge.configure(a,{content:"ask"});
  const delegation = await open("delegate");
  const refusedDelegation = await finish(delegation,"deny");
  check("rejecting content delegation closes the pending request", refusedDelegation.some(f=>
    f.type==="interaction.settled" && f.data.interactionId===delegation.interactionId && f.data.outcome==="declined"));
  const pendingDelegation = await open("delegate");
  const followup = await send(session, "1");
  check("a typed option cannot dispatch a specialist", !followup.reply.includes("[content script]") &&
    !(await facts()).some(f=>f.type==="interaction.settled" &&
      f.data.interactionId===pendingDelegation.interactionId && f.data.outcome==="accepted"));
  await bridge.configure(a,{content:"blocked"});
  check("a content block prevents delegation", (await send(session,"delegate " + a)).reply.includes("denied"));
  await bridge.configure(a,{content:null});
  const refused = await open();
  check("decision shows verified client, site, element and complete change",
    ["Cedar North","cedar.example","services","hero","Old headline","New headline"].every(x=>refused.request.prompt.includes(x)));
  check("waiting for review has no side effects", edits.length===0);
  await assert.rejects(bridge.answer(session, refused.interactionId, "approve", b), e=>e.status===403);
  check("other account cannot approve a pending edit", edits.length===0);
  for (const text of ["approve", "1"]) {
    const start = (await facts()).length;
    const { deliveryId } = await bridge.send(session, text, a);
    const batch = await waitFor("refuse typed decision", all => {
      const part = all.slice(start);
      return part.some(f=>f.type==="delivery.settled" && f.data.deliveryId===deliveryId) && part;
    });
    check("typing " + text + " never authorizes a change",
      !edits.length && !batch.some(f => f.type === "interaction.settled" && f.data.outcome === "accepted"));
  }
  const decision = await finish(refused,"deny");
  check("reject closes the correct approval", decision.some(f=>f.type==="interaction.settled" &&
    f.data.interactionId===refused.interactionId && f.data.outcome==="declined"));
  check("reject performs no backup, log or edit", edits.length===0);
  const stale = await open();
  headline = "<h1>A colleague changed this</h1>";
  await finish(stale,"approve");
  check("changed source stops execution even after approval", edits.length===0);
  headline = "<h1>Old headline</h1>";
  const racing = await open();
  changeDuringBackup = true;
  await finish(racing,"approve");
  check("an edit during backup is preserved and the aborted change is logged",
    headline === "<h1>Concurrent edit</h1>" && edits.join() === "backup,intent,result");
  changeDuringBackup = false;
  edits.length = 0;
  headline = "<h1>Old headline</h1>";
  const approved = await open();
  check("approvals are specific to one request", new Set([refused, stale, approved].map(r=>r.interactionId)).size === 3);
  await stop();
  await boot("start", "--host", host);
  check("the same decision survives a server restart", (await facts()).some(f =>
    f.type === "interaction.opened" && f.data.interactionId === approved.interactionId) && !edits.length);
  await finish(approved,"approve");
  check("approve executes just the reviewed draft with backup and both logs",
    edits.join() === "backup,intent,write,result" && headline === "<h1>New headline</h1>");
  const replay = await bridge.answer(session, approved.interactionId, "approve", a).catch(e=>{
    if (![400,404,409,422].includes(e.status)) throw e;
    return null;
  });
  if (replay) await waitFor("replayed decision", all => all.some(f => f.type==="delivery.settled" && f.data.deliveryId===replay.deliveryId));
  check("replay cannot repeat an approved edit", edits.join() === "backup,intent,write,result");
  check("the edit was read back and verified",calls.some(c=>c.operation==="record_site_edit" && c.input.phase==="result" && c.input.details?.all_verified));
}
