import assert from "node:assert/strict";
import { test } from "node:test";
import { classUse, cssId, elementCss, headMeta, jsonLdTypes, readManagedCss, renderedHeadings, unsafeCss, wrapperOf, writeManagedCss } from "../agent/lib/duda-render.ts";

const html = `<html><head><title>Test | Co</title><meta name="description" content="Desc &amp; more">
<style id="grid-styles-common-4b-c6">@media all { #eaefd0a2 { min-height: 240px; column-gap: 4%; } #eaefd0a2b { color: red; } #\\39 72521bd { width: 100%; } #ae082ad3.flex-element.widget-wrapper > [data-element-type] { padding: 4px; } #ae082ad3 { } }</style>
<style id="grid-styles-tablet-4b-c6">@media (min-width: 768px) and (max-width: 1024px) { #eaefd0a2 { padding-left: 2%; } }</style>
<style id="grid-styles-mobile-4b-c6">@media (max-width: 767px) { #eaefd0a2 { min-height: unset; flex-direction: column; } }</style></head>
<body><div data-layout-section="" class="zz-faq"><div id="eaefd0a2" class="flex-element group">
<div id="972521bd" class="flex-element widget-wrapper zz-faq-title" data-widget-type="paragraph"><h2 class="x"><span>Frequently asked&nbsp;questions</span></h2></div>
<div id="ae082ad3" class="flex-element widget-wrapper" data-widget-type="ssraccordion"><script type="application/ld+json">{"@type":"FAQPage"}</script><h3>Q1</h3></div>
</div></div></body></html>`;

test("an id that starts with a digit is escaped the way Duda writes it", () => {
  assert.equal(cssId("972521bd"), "#\\39 72521bd");
  assert.equal(cssId("eaefd0a2"), "#eaefd0a2");
});

test("element CSS is read per breakpoint and never from a longer id", () => {
  const css = elementCss(html, "eaefd0a2");
  assert.deepEqual(css.desktop, { "min-height": "240px", "column-gap": "4%" });
  assert.deepEqual(css.tablet, { "padding-left": "2%" });
  assert.deepEqual(css.mobile, { "min-height": "unset", "flex-direction": "column" });
  assert.deepEqual(elementCss(html, "972521bd").desktop, { width: "100%" });
  assert.equal(Object.keys(elementCss(html, "ae082ad3").desktop).length, 1);
});

test("rendered headings, wrapper classes, class use, schema and head", () => {
  assert.deepEqual(renderedHeadings(html), [{ tag: "h2", text: "Frequently asked questions" }, { tag: "h3", text: "Q1" }]);
  assert.deepEqual(wrapperOf(html, "972521bd"), { classes: ["flex-element", "widget-wrapper", "zz-faq-title"], widget_type: "paragraph" });
  assert.equal(classUse(html, "zz-faq"), 1);
  assert.equal(classUse(html, "zz-faq-title"), 1);
  assert.deepEqual(jsonLdTypes(html), ["FAQPage"]);
  assert.deepEqual(headMeta(html), { title: "Test | Co", description: "Desc & more", robots: null });
});

test("CSS must be scoped to a custom class and free of traps", () => {
  assert.deepEqual(unsafeCss(".sl-card { padding: 24px; }\n@media (max-width: 767px) { .sl-card .sl-title { font-size: 20px; } }"), []);
  assert.ok(unsafeCss(".a > .b { color: red; }").length);
  assert.ok(unsafeCss("body { margin: 0; }").length);
  assert.ok(unsafeCss("h2 { color: red; }").length);
  assert.ok(unsafeCss(".a { background: url(javascript:x); }").length);
  assert.ok(unsafeCss(".a { color: red; }</style><script>").length);
  assert.ok(unsafeCss("@import 'x.css'; .a { color: red; }").length);
});

test("the managed block is replaced in place and other head code is kept", () => {
  const before = '<script type="application/ld+json">{"@type":"Service"}</script>';
  const one = writeManagedCss(before, ".a { color: red; }");
  assert.ok(one.startsWith(before));
  assert.equal(readManagedCss(one), ".a { color: red; }");
  const two = writeManagedCss(one, ".b { color: blue; }");
  assert.equal(readManagedCss(two), ".b { color: blue; }");
  assert.equal(two.match(/agent:css:start/g)?.length, 1);
  assert.equal(writeManagedCss(two, ""), before);
});
