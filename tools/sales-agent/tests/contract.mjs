import assert from "node:assert/strict";
import { test } from "node:test";
import { permits, mode } from "../agent/lib/access.ts";
import { scriptedReply } from "../agent/lib/tasks.ts";

const practice = { company: "Acorn PT", market: "Concord, NH" };
const lookup = { ...practice, task: "research", paths: [], reason: "Unknown owner", canFindEmail: false };
const write = {
  ...practice, task: "write",
  angles: [{ id: "map", finding: "Map test" }],
  actions: [{ id: "organic", recommendation: "Page test" }, { id: "map", recommendation: "Map recommendation" }],
  openings: ["", "Other choice"],
};
const decide = value => JSON.parse(scriptedReply(JSON.stringify(value)));
const secret = "a".repeat(64);
const mock = { SALES_EVE_MOCK: "true", SALES_EVE_BEARER: secret };
const real = { ...mock, SALES_EVE_MOCK: "false", ANTHROPIC_API_KEY: "fixture", SALES_EVE_MODEL: "fixture" };
const post = (input, mode = "mock", extra = {}) => new Request("http://localhost/eve/v1/session", {
  headers: { Authorization: "Bearer " + secret, "X-Sales-Eve-Mode": mode },
  method: "POST", body: JSON.stringify({ message: JSON.stringify(input), ...extra }),
});

test("only explicit, matching Dev configurations work", async () => {
  assert.equal(mode({}), undefined);
  assert.equal(mode({ ...real, SALES_EVE_MOCK: undefined }), undefined);
  assert.equal(mode({ ...real, ANTHROPIC_API_KEY: undefined }), undefined);
  assert.equal(mode({ ...real, SALES_EVE_MODEL: " " }), undefined);
  assert.equal(mode({ ...real, VERCEL_ENV: "production" }), undefined);
  assert.equal(mode({ ...mock, VERCEL_TARGET_ENV: "production" }), undefined);
  assert.equal(await permits(post(lookup), mock), true);
  assert.equal(await permits(post(write, "model"), real), true);
  assert.equal(await permits(post(lookup), real), false);
  assert.equal(await permits(post(write, "model"), mock), false);
  assert.equal(await permits(post(lookup), { ...mock, SALES_EVE_BEARER: "short" }), false);
});

test("rejects excessive, unknown or injected request fields", async () => {
  for (const invalid of [
    { ...lookup, task: "deliver" }, { ...lookup, paths: Array(25).fill("/") },
    { ...lookup, canFindEmail: "false" }, { ...lookup, email: "office@example.com" },
    { ...write, openings: [] }, { ...write, angles: [{ id: "a" }] },
    { ...write, angles: Array(12).fill({ id: "a", finding: "é".repeat(900) }) },
  ]) assert.equal(await permits(post(invalid), mock), false);
  assert.equal(await permits(post(lookup, "mock", { stubs: {} }), mock), false);
});

test("mock returns bounded choices, never expanding its access", () => {
  assert.deepEqual(decide(lookup), { action: "hold", indices: [] });
  assert.deepEqual(decide({ ...lookup, canFindEmail: true }), { action: "find", indices: [] });
  assert.deepEqual(decide({ ...lookup, paths: ["/a", "/b", "/c", "/d"] }), { action: "inspect", indices: [0,1,2] });
  assert.deepEqual(decide(write), { angle: "map", action: "map", opening: "" });
  assert.deepEqual(decide({ task: "send" }), { action: "hold", indices: [] });
});
