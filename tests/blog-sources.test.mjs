// Offline with Node 22.18+ or 24: node --test tests/blog-sources.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSources, renderSources, sourceInstructions } from "../supabase/functions/blog-generate-article/sources.ts";

const source = {
  name: 'County & State <Guide>',
  url: "https://town.example/guide?year=2024&details=yes",
  claim: "The office opens at nine.",
  checked_on: "2024-02-29",
};

test("only checked source titles and facts reach the writer, never their URLs", () => {
  const instructions = sourceInstructions(readSources([source]));
  assert.ok(instructions.includes(source.claim));
  assert.ok(instructions.includes("[[SOURCE_1]]"));
  assert.ok(!instructions.includes(source.url));
});

test("checked citations render inline with one dated entry per used source", () => {
  const { content, review, cited } = renderSources(
    '<p>See [[SOURCE_1]] and [[SOURCE_1]].</p><!--IMAGE_PLACEHOLDER_2--><a href="/contact">Contact us</a>',
    readSources([source]), ["contact"]
  );
  assert.equal(review, "");
  assert.deepEqual(cited, [source]);
  assert.equal(content.split('<a href="https://town.example/guide?year=2024&amp;details=yes">County &amp; State &lt;Guide&gt;</a>').length - 1, 3);
  assert.ok(content.includes('<!--IMAGE_PLACEHOLDER_2--><a href="/contact">Contact us</a>'));
  assert.equal(content.split("Checked 2024-02-29").length - 1, 1);
  assert.ok(content.includes("<h2>Sources</h2>"));
});

test("bad, future, missing or duplicate records fail before generation", () => {
  for (const patch of [
    { claim: " " }, { name: "" }, { checked_on: "" }, { checked_on: "2025-02-29" },
    { checked_on: "2999-01-01" }, { url: "javascript:void(0)" }, { url: "//bad.example" },
    { url: "https://user:pass@bad.example/" }, { url: "https://bad.example/\" onload=\"x" },
  ]) assert.throws(() => readSources([{ ...source, ...patch }]));
  assert.throws(() => readSources([source, source]));
});

test("unverified destinations and unsupported markers cannot create links", () => {
  const result = renderSources(
    '<a href="https://invented.example/">Outside</a><a href="//bad.example/">Host</a>' +
    '<a href="/unknown">Unknown</a><a href="/contact" onclick="alert()">Event</a>' +
    '<a href="javascript:alert(1)">Bad</a>[[SOURCE_7]][[SOURCE_UNKNOWN]]', readSources(), ["/contact"]
  );
  assert.equal(result.content, "OutsideHostUnknownEventBad");
  assert.deepEqual(result.cited, []);
  assert.match(result.review, /No external sources/);
});

test("no verified sources keeps existing navigation and image placeholders intact", () => {
  const html = '<p>See <a href="/fees?year=2025&amp;type=city">our fees</a>.</p><!--IMAGE_PLACEHOLDER_1-->';
  const result = renderSources(html, [], ["/fees?year=2025&type=city"]);
  assert.equal(result.content, html);
  assert.match(result.review, /No external sources/);
});

test("drafts can proceed without evidence but never display an invented bibliography", () => {
  const result = renderSources("<p>Draft.</p>", readSources(), []);
  assert.equal(result.content, "<p>Draft.</p>");
  assert.match(result.review, /Check claims/);
});

test("unused evidence is excluded from the bibliography and flagged", () => {
  const sources = readSources([source, { ...source, url: "https://elsewhere.example/" }]);
  const result = renderSources("<p>See [[SOURCE_1]].</p>", sources, []);
  assert.deepEqual(result.cited, [source]);
  assert.ok(!result.content.includes("elsewhere"));
  assert.match(result.review, /unused/);
});
