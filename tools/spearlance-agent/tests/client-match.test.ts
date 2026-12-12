// Run with: npm test   (node --test, no model, no network)
import assert from "node:assert/strict";
import { test } from "node:test";
import { CLIENT_ID, matchClients, resolveScope, scopeFromMessages, searchClients, type ClientRef } from "../agent/lib/client-match.ts";

// Invented clients. None of these is a real Spearlance client record.
const clients: ClientRef[] = [
  { id: "00000000-0000-0000-0000-0000000000a1", name: "O'Hanlon Construction LLC", website_url: "https://www.ohanlon-example.com/" },
  { id: "00000000-0000-0000-0000-0000000000a2", name: "Sunshine Dental", website_url: "https://sunshinedental.example" },
  { id: "00000000-0000-0000-0000-0000000000a3", name: "Granite State Roofing", website_url: null },
  { id: "00000000-0000-0000-0000-0000000000a4", name: "Granite Peak Plumbing", website_url: "http://granitepeak.example" },
  { id: "00000000-0000-0000-0000-0000000000a5", name: "Demo Construction Co", website_url: "https://demo-construction.invalid" },
];
const names = (found: ClientRef[]) => found.map((c) => c.name);

test("a short name with or without the apostrophe resolves", () => {
  assert.deepEqual(names(matchClients("What needs attention with O'Hanlon?", clients)), ["O'Hanlon Construction LLC"]);
  assert.deepEqual(names(matchClients("what needs attention with ohanlon", clients)), ["O'Hanlon Construction LLC"]);
  assert.deepEqual(names(matchClients("What needs attention with O’Hanlon?", clients)), ["O'Hanlon Construction LLC"]);
});

test("a domain or an ID resolves", () => {
  assert.deepEqual(names(matchClients("check sunshinedental.example please", clients)), ["Sunshine Dental"]);
  assert.deepEqual(names(matchClients("see https://www.ohanlon-example.com/services", clients)), ["O'Hanlon Construction LLC"]);
  assert.deepEqual(names(matchClients("ctx 00000000-0000-0000-0000-0000000000A3", clients)), ["Granite State Roofing"]);
});

test("a full name resolves even when its words are generic", () => {
  assert.deepEqual(names(matchClients("write a blog for Demo Construction Co", clients)), ["Demo Construction Co"]);
  assert.deepEqual(names(matchClients("what is open for demo construction?", clients)), ["Demo Construction Co"]);
});

test("generic words alone resolve nothing", () => {
  assert.deepEqual(matchClients("write an email about our construction services", clients), []);
  assert.deepEqual(matchClients("what is on the roofing calendar", clients), []);
});

test("a word two clients share resolves nothing; the rest of the name decides", () => {
  assert.deepEqual(matchClients("how is granite doing", clients), []);
  assert.deepEqual(names(matchClients("how is Granite State Roofing doing", clients)), ["Granite State Roofing"]);
  assert.deepEqual(names(matchClients("how is granite peak doing", clients)), ["Granite Peak Plumbing"]);
});

test("a name inside another word does not match", () => {
  assert.deepEqual(matchClients("the sunshinedentalcare.example site", clients), []);
  assert.deepEqual(matchClients("notsunshinedental.example", clients), []);
});

test("scope follows the latest message that names a client", () => {
  const thread = ["What needs attention with O'Hanlon?", "ok, draft the email", "and make it shorter"];
  assert.deepEqual(names(scopeFromMessages(thread, clients)), ["O'Hanlon Construction LLC"]);
  assert.deepEqual(names(scopeFromMessages([...thread, "now do the same for Sunshine Dental"], clients)), ["Sunshine Dental"]);
  assert.deepEqual(scopeFromMessages(["hello", "what can you do?"], clients), []);
});

test("a multi-client message is capped", () => {
  const all = "compare O'Hanlon, Sunshine Dental, Granite State Roofing and Granite Peak Plumbing";
  assert.equal(scopeFromMessages([all], clients).length, 3);
});

test("a client the key cannot see never resolves", () => {
  const visible = clients.filter((c) => c.name !== "Sunshine Dental");
  assert.deepEqual(matchClients("Sunshine Dental and 00000000-0000-0000-0000-0000000000a2", visible), []);
  assert.deepEqual(searchClients("sunshine", visible), []);
});

test("search finds partial and misspelled-prefix names, and lists candidates when ambiguous", () => {
  assert.deepEqual(names(searchClients("hanlon", clients)), ["O'Hanlon Construction LLC"]);
  assert.deepEqual(names(searchClients("sunshine", clients)), ["Sunshine Dental"]);
  assert.deepEqual(names(searchClients("granite", clients)).sort(), ["Granite Peak Plumbing", "Granite State Roofing"]);
  assert.deepEqual(searchClients("construction", clients), []);
});

test("a pinned alias holds for follow-ups, and yields to a later message that names a client", () => {
  const pin = { query: "hanlon", clients: [{ id: clients[0].id, name: clients[0].name }] };
  const thread = ["how is Sunshine Dental doing", "ok now look at hanlon"];
  assert.deepEqual(resolveScope(thread, clients, pin).map((c) => c.name), ["O'Hanlon Construction LLC"]);
  assert.deepEqual(resolveScope([...thread, "draft the email"], clients, pin).map((c) => c.name), ["O'Hanlon Construction LLC"]);
  assert.deepEqual(resolveScope([...thread, "back to Sunshine Dental"], clients, pin).map((c) => c.name), ["Sunshine Dental"]);
  assert.deepEqual(resolveScope([...thread, "back to Sunshine Dental", "shorter"], clients, pin).map((c) => c.name), ["Sunshine Dental"]);
});

test("a pin for a client the key no longer holds is ignored", () => {
  const pin = { query: "hanlon", clients: [{ id: "00000000-0000-0000-0000-0000000000ff", name: "Gone" }] };
  assert.deepEqual(resolveScope(["look at hanlon"], clients, pin), []);
});

test("the client ID format accepts synthetic Dev IDs and real UUIDs, and nothing else", () => {
  assert.ok(CLIENT_ID.test("00000000-0000-0000-0000-0000000000c2"));
  assert.ok(CLIENT_ID.test("3F2504E0-4F89-41D3-9A0C-0305E82C3301"));
  assert.ok(!CLIENT_ID.test("00000000-0000-0000-0000-0000000000c2/../x"));
  assert.ok(!CLIENT_ID.test("not-an-id"));
});
