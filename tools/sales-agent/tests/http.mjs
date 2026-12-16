import assert from "node:assert/strict";
import { test } from "node:test";

const { SALES_EVE_BEARER: bearer, SALES_EVE_URL: base } = process.env;
if (process.env.SALES_EVE_MOCK !== "true" || base !== "http://127.0.0.1:4359" || !bearer)
  throw new Error("Use the local test wrapper.");
const sessions = base + "/eve/v1/session";
const headers = { "X-Sales-Eve-Mode": "mock", Authorization: "Bearer " + bearer, "Content-Type": "application/json" };
const post = (input, h = headers, path = sessions) => fetch(path, {
  method: "POST", headers: h, body: JSON.stringify({ message: JSON.stringify(input) }),
  signal: AbortSignal.timeout(15_000),
});
const demo = {task:"research", company:"Acorn", market:"Concord", reason:"No owner", paths:["/team"], canFindEmail:false};

test("rejects invalid credentials and out-of-scope tasks", async () => {
  assert.equal((await post(demo, {})).status, 401);
  assert.equal((await post(demo, { ...headers, Authorization: "Bearer " + "0".repeat(64) })).status, 401);
  assert.equal((await post(demo, { ...headers, "X-Sales-Eve-Mode": "model" })).status, 401);
  assert.equal((await post({ ...demo, task: "send" })).status, 401);
});

async function decide(input) {
  const accepted = await post(input);
  assert.ok(accepted.ok, String(accepted.status));
  const { sessionId, deliveryId } = await accepted.json();
  assert.ok(sessionId && deliveryId);
  const session = sessions + "/" + sessionId;
  const response = await fetch(session + "/stream", { headers, signal: AbortSignal.timeout(35_000) });
  assert.ok(response.ok, String(response.status));
  let pending = "", settled = false;
  const seen = [];
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (pending + chunk).split("\n");
    pending = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const { facts = [] } = JSON.parse(line);
      seen.push(...facts);
      settled ||= facts.some(f => f.type === "delivery.settled" && f.data.deliveryId === deliveryId);
    }
    if (settled) break;
  }
  const turnId = seen.find(f => f.type === "delivery.consumed" && f.data.deliveryId === deliveryId)?.data.turnId;
  assert.ok(settled && turnId);
  const replies = seen.filter(f => f.scope?.turnId === turnId && f.type === "content.completed" && f.data.phase === "reply");
  assert.equal(replies.length, 1, seen.map(f => f.type).join(", "));
  assert.equal((await post(demo, headers, session)).status, 401);
  return JSON.parse(replies[0].data.value);
}

test("research travels over an authenticated, single-use Eve session", async () => {
  assert.deepEqual(await decide(demo), { action: "inspect", indices: [0] });
});

test("writing selects from the supplied copy", async () => {
  const input = {
    task: "write", company: "Acorn", market: "Concord",
    angles: [{ id: "organic", finding: "Outside ten results." }],
    actions: [{ id: "organic", recommendation: "Check the service page." }],
    openings: ["", "Other test"],
  };
  assert.deepEqual(await decide(input), { angle: "organic", action: "organic", opening: "" });
});
