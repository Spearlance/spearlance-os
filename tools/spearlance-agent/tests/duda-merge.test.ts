import assert from "node:assert/strict";
import { test } from "node:test";
import { changedLeaves, deepMerge, headingLevelChange, parsePath, setPath, unsafeMarkup } from "../agent/lib/duda-merge.ts";

const current = { data: { content: "<h1>Old</h1>", skip_replace: null, items: [{ title: "a", desc: "<p>x</p>" }, { title: "b", desc: "<p>y</p>" }] }, style: { alignment: "CENTER", spacing: { margin_top: "10px", margin_bottom: "20px" } } };

test("a partial change keeps everything it did not name", () => {
  const merged = deepMerge(current, { style: { spacing: { margin_top: "33px" } } }) as typeof current;
  assert.equal(merged.data.content, "<h1>Old</h1>");
  assert.equal(merged.style.alignment, "CENTER");
  assert.deepEqual(merged.style.spacing, { margin_top: "33px", margin_bottom: "20px" });
  assert.equal(current.style.spacing.margin_top, "10px");
});

test("arrays replace, null clears", () => {
  const merged = deepMerge(current, { data: { items: [{ title: "only" }] }, style: { spacing: null } }) as any;
  assert.equal(merged.data.items.length, 1);
  assert.equal(merged.style.spacing, null);
  assert.equal(merged.style.alignment, "CENTER");
});

test("a path changes one list item and nothing else", () => {
  const next = setPath(current, "props.data.items[1].desc", "<p>new</p>") as typeof current;
  assert.equal(next.data.items[1].desc, "<p>new</p>");
  assert.equal(next.data.items[0].desc, "<p>x</p>");
  assert.equal(current.data.items[1].desc, "<p>y</p>");
});

test("a path cannot extend a list, leave props, or reach prototypes", () => {
  assert.throws(() => setPath(current, "data.items[5].desc", "x"));
  assert.throws(() => parsePath("element_type"));
  assert.throws(() => parsePath("data.__proto__.x"));
  assert.throws(() => parsePath("data.items[1].desc; drop"));
});

test("scripts, handlers and script URLs are refused; ordinary copy is not", () => {
  assert.equal(unsafeMarkup({ data: { content: '<h2 class="a">Roofing in Concord NH</h2><p>Call <a href="/contact">us</a> on 603-555-0100.</p>' } }).length, 0);
  assert.equal(unsafeMarkup({ data: { link: { href: "mailto:a@example.com" } } }).length, 0);
  assert.ok(unsafeMarkup({ data: { content: "<p>x</p><script>alert(1)</script>" } }).length);
  assert.ok(unsafeMarkup({ data: { content: '<h2 onclick="x()">x</h2>' } }).length);
  assert.ok(unsafeMarkup({ data: { link: { href: "javascript:alert(1)" } } }).length);
  assert.ok(unsafeMarkup({ data: { items: [{ desc: "<iframe src=x></iframe>" }] } }).length);
});

test("a diff ignores Duda's wrapper rewrite and reports real changes", () => {
  const stored = { data: { content: '<h1><span style="display:unset;">Old</span></h1>' } };
  assert.deepEqual(changedLeaves({ data: { content: "<h1>Old</h1>" } }, stored), []);
  const d = changedLeaves(current, deepMerge(current, { data: { content: "<h1>New</h1>" } }));
  assert.deepEqual(d.map((x) => x.path), ["data.content"]);
});

test("a heading keeps its level", () => {
  assert.equal(headingLevelChange("<h1>Old</h1>", "<h1>New</h1>"), null);
  assert.ok(headingLevelChange("<h1>Old</h1>", "<p>New</p>"));
  assert.ok(headingLevelChange("<p>Old</p>", "<h2>New</h2>"));
});

test("a link target change with the same words is a change; Duda's wrappers are not", () => {
  assert.equal(changedLeaves({ data: { content: '<p>See <a href="/a">this</a></p>' } }, { data: { content: '<p>See <a href="/b">this</a></p>' } }).length, 1);
  assert.equal(changedLeaves({ data: { content: "<p>One</p>" } }, { data: { content: '<p no_space_b="true" no_space_e="true"><span style="display:unset;">One</span></p>' } }).length, 0);
  assert.equal(changedLeaves({ data: { content: "<p>One</p>" } }, { data: { content: "<h2>One</h2>" } }).length, 1);
  assert.equal(changedLeaves({ data: { text: "Call us" } }, { data: { text: "Call us" } }).length, 0);
});
