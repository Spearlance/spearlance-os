// Plumbing test for the proof of concept. Runs against a built server started
// with POC_MODEL=mock, so no model provider is called and nothing is spent.
// It proves wiring (sessions, restart recovery, the Dev Fulfillment connection,
// client isolation, delegation, usage events). It does not test reasoning or
// writing quality: that needs a real model.
//
//   node poc/plumbing_test.mjs phase1   -> creates a session, writes poc-state.json
//   (stop and start the server)
//   node poc/plumbing_test.mjs phase2   -> continues the same session
//
// Env: POC_BASE (default http://localhost:4317), POC_BEARER, POC_STATE (file path).
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const base = process.env.POC_BASE ?? "http://localhost:4317";
const bearer = process.env.POC_BEARER ?? "";
const statePath = process.env.POC_STATE ?? "poc-state.json";
const ASSIGNED = "00000000-0000-0000-0000-0000000000c2"; // Demo Construction Co (synthetic)
const NOT_ASSIGNED = "00000000-0000-0000-0000-0000000000c3"; // Sunshine Dental (synthetic)
const headers = { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" };

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ check: name, pass: !!pass });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${pass ? "" : `  -> ${String(detail).slice(0, 500)}`}`);
};

async function post(path, body, h = headers) {
  const res = await fetch(base + path, { method: "POST", headers: h, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}

// Reads the session's event stream from the start until the given delivery settles.
async function waitFor(sessionId, deliveryId, timeoutMs = 90_000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const facts = [];
  try {
    const res = await fetch(`${base}/eve/v1/session/${sessionId}/stream`, { headers, signal: ctrl.signal });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        let row;
        try { row = JSON.parse(line); } catch { continue; }
        for (const f of row.facts ?? []) {
          facts.push(f);
          if (f.type === "delivery.settled" && f.data?.deliveryId === deliveryId) { ctrl.abort(); return facts; }
        }
      }
    }
  } catch (e) {
    if (e.name !== "AbortError") throw e;
  } finally {
    clearTimeout(timer);
  }
  return facts;
}

const turnOf = (facts, deliveryId) => facts.find((f) => f.type === "delivery.consumed" && f.data.deliveryId === deliveryId)?.data.turnId;
const inTurn = (facts, turnId) => facts.filter((f) => f.scope?.turnId === turnId);
const replyText = (facts, turnId) =>
  inTurn(facts, turnId).filter((f) => f.type === "content.completed" && f.data.phase === "reply").map((f) => f.data.value).join("\n");

async function say(sessionId, message) {
  const r = await post(`/eve/v1/session/${sessionId}`, { message });
  if (!r.json?.deliveryId) throw new Error(`follow-up refused: ${r.status} ${JSON.stringify(r.json)}`);
  const facts = await waitFor(sessionId, r.json.deliveryId);
  const turnId = turnOf(facts, r.json.deliveryId);
  return { facts, turnFacts: inTurn(facts, turnId), reply: replyText(facts, turnId) };
}

const phase = process.argv[2];

if (phase === "phase1") {
  const anon = await post("/eve/v1/session", null, {});
  check("a request with no credential is refused", anon.status === 401, anon.status);
  const wrong = await post("/eve/v1/session", null, { Authorization: "Bearer wrong" });
  check("a request with a wrong credential is refused", wrong.status === 401, wrong.status);

  const created = await post("/eve/v1/session", { message: "first message" });
  check("a session is created", created.json?.ok && created.json.sessionId, JSON.stringify(created.json));
  const sessionId = created.json.sessionId;
  const first = await waitFor(sessionId, created.json.deliveryId);
  const firstReply = replyText(first, turnOf(first, created.json.deliveryId));
  check("the first turn completes with a reply", /first message/.test(firstReply), firstReply);
  const usage = first.filter((f) => f.type === "usage.recorded");
  check("token usage is recorded as a session event", usage.length > 0 && usage[0].data.usage.inputTokens > 0, JSON.stringify(usage[0]));

  const own = await say(sessionId, `ctx ${ASSIGNED}`);
  const ownText = JSON.stringify(own.turnFacts);
  check("the agent reads an assigned client's context through the Dev Fulfillment MCP server",
    /Demo Construction Co/.test(ownText) && /modules/.test(ownText), own.reply);
  check("the tool call is reported under the connection tool's own name", /fulfillment__get_client_context/.test(ownText), "");

  const other = await say(sessionId, `ctx ${NOT_ASSIGNED}`);
  const otherText = JSON.stringify(other.turnFacts);
  check("another client's context is refused by the Fulfillment API", /FORBIDDEN|do not have access/i.test(otherText), other.reply);
  check("nothing about the other client is returned", !/Sunshine Dental/.test(otherText), "");

  const del = await say(sessionId, "delegate Write a two-sentence test note for the synthetic client.");
  check("the orchestrator starts the content subagent as a task", /Started task content-/.test(del.reply), del.reply);
  // A subagent runs as a background task; its result arrives in the session afterwards.
  let delText = "";
  for (let i = 0; i < 6 && !/content script/.test(delText); i++) {
    delText = JSON.stringify(await waitFor(sessionId, "none", 5_000));
  }
  check("the content subagent's result comes back into the orchestrator's session", /content script\] received/.test(delText), delText.slice(-600));

  const before = await say(sessionId, "last message before restart");
  const n = Number(before.reply.match(/Turn (\d+)/)?.[1]);
  check("the session holds its history across turns", Number.isFinite(n), before.reply);
  writeFileSync(statePath, JSON.stringify({ sessionId, turnBeforeRestart: n, results }, null, 1));
  console.log(`\nsession ${sessionId} saved; restart the server, then run phase2`);
} else if (phase === "phase2") {
  if (!existsSync(statePath)) throw new Error("run phase1 first");
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  results.push(...state.results);
  const after = await say(state.sessionId, "first message after restart");
  const n = Number(after.reply.match(/Turn (\d+)/)?.[1]);
  check("the same session ID accepts a message after the server process was restarted", !!after.reply, JSON.stringify(after.facts.slice(-3)));
  check("the conversation history survived the restart (turn count continues)", n === state.turnBeforeRestart + 1, `${state.turnBeforeRestart} -> ${n}`);
  const again = await say(state.sessionId, `ctx ${ASSIGNED}`);
  check("the Fulfillment connection works after the restart", /Demo Construction Co/.test(JSON.stringify(again.turnFacts)), again.reply);
  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  if (process.env.POC_OUT) writeFileSync(process.env.POC_OUT, JSON.stringify({ ran: new Date().toISOString(), eve: "1.11.0", model: "scripted (no provider)", passed, total: results.length, results }, null, 1));
  process.exit(passed === results.length ? 0 : 1);
} else if (phase === "v2") {
  // Client scope by name, with no client ID typed. Needs the built server in mock mode, as above.
  const open = async (message) => {
    const created = await post("/eve/v1/session", { message });
    const facts = await waitFor(created.json.sessionId, created.json.deliveryId);
    return { sessionId: created.json.sessionId, reply: replyText(facts, turnOf(facts, created.json.deliveryId)) };
  };
  const named = await open("scope what is open for Demo Construction?");
  check("a client named without its ID is resolved into the conversation's scope", named.reply.includes(`client_id ${ASSIGNED}`), named.reply);
  const follow = await say(named.sessionId, "scope and what about the tasks?");
  check("a follow-up that names no client keeps the scope", follow.reply.includes(`client_id ${ASSIGNED}`), follow.reply);

  const none = await open("scope hello there");
  check("a conversation that names no client has no scope", /No client resolved/.test(none.reply), none.reply);
  const other = await say(none.sessionId, "scope what about Sunshine Dental?");
  check("a client this agent is not assigned never enters the scope", /No client resolved/.test(other.reply) && !other.reply.includes(NOT_ASSIGNED), other.reply);

  const partial = await say(none.sessionId, "resolve constr");
  const partialText = JSON.stringify(partial.turnFacts);
  check("resolve_client resolves a partial name to the assigned client", /"resolved":true/.test(partialText) && partialText.includes(ASSIGNED), partial.reply);
  const pinned = await say(none.sessionId, "scope now carry on");
  check("the resolved client stays in scope on the next turn", pinned.reply.includes(`client_id ${ASSIGNED}`), pinned.reply);
  const refused = await say(none.sessionId, "resolve sunshine");
  const refusedText = JSON.stringify(refused.turnFacts);
  check("resolve_client finds nothing for a client this agent is not assigned", /"resolved":false/.test(refusedText) && !/Sunshine Dental/.test(refusedText), refused.reply);

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
} else {
  console.error("usage: node poc/plumbing_test.mjs phase1|phase2|v2");
  process.exit(2);
}
