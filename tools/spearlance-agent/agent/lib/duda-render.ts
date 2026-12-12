// Pure helpers that read Duda's server-rendered preview HTML. No eve, no network: unit tested.
//
// Verified on 2026-12-12 against the preview of widget-test: Editor 2.0 pages are server
// rendered as one responsive document. Duda writes each element's layout CSS into <style>
// blocks whose id starts with grid-styles-common / -tablet / -mobile, keyed by the element id,
// and puts custom class names on the element's wrapper (for a SECTION, on the outer
// [data-layout-section] wrapper). So the real cascade inputs are readable without a browser.

const decode = (s: string) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const text = (html: string) => decode(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** A CSS id selector as Duda writes it: an id that starts with a digit is escaped (#\39 72521bd). */
export function cssId(id: string): string {
  return /^\d/.test(id) ? `#\\3${id[0]} ${id.slice(1)}` : `#${id}`;
}

export type Breakpoint = "desktop" | "tablet" | "mobile";

/** The layout CSS Duda generated for one element, per breakpoint. "desktop" is the base that the others override. */
export function elementCss(html: string, id: string): Record<Breakpoint, Record<string, string>> {
  const out: Record<Breakpoint, Record<string, string>> = { desktop: {}, tablet: {}, mobile: {} };
  const sel = cssId(id);
  for (const m of html.matchAll(/<style\b[^>]*\bid="grid-styles-(common|desktop|tablet|mobile)-[^"]*"[^>]*>([\s\S]*?)<\/style>/gi)) {
    const bp: Breakpoint = m[1] === "tablet" ? "tablet" : m[1] === "mobile" ? "mobile" : "desktop";
    const css = m[2];
    let at = 0;
    for (;;) {
      const i = css.indexOf(sel, at);
      if (i === -1) break;
      at = i + sel.length;
      const open = css.indexOf("{", at);
      if (open === -1) break;
      const between = css.slice(at, open);
      // Only the element's own rule: "#id {" or "#id.flex-element... > [data-element-type] {". Not a longer id.
      if (/^[A-Za-z0-9_-]/.test(between)) continue;
      const close = css.indexOf("}", open);
      if (close === -1) break;
      const suffix = between.trim();
      for (const decl of css.slice(open + 1, close).split(";")) {
        const c = decl.indexOf(":");
        if (c === -1) continue;
        const prop = decl.slice(0, c).trim();
        const value = decl.slice(c + 1).trim();
        if (prop && value) out[bp][suffix ? `${prop} (${suffix})` : prop] = value;
      }
      at = close;
    }
  }
  return out;
}

/** Headings in document order as rendered, with their visible text. */
export function renderedHeadings(html: string): { tag: string; text: string }[] {
  return [...html.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => ({ tag: m[1].toLowerCase(), text: text(m[2]).slice(0, 160) }));
}

/** The opening tag of the wrapper that carries an element id, and its classes. */
export function wrapperOf(html: string, id: string): { classes: string[]; widget_type: string | null } | null {
  const m = html.match(new RegExp(`<[a-z0-9]+\\b[^>]*\\bid="${id.replace(/[^A-Za-z0-9_-]/g, "")}"[^>]*>`, "i"));
  if (!m) return null;
  return { classes: (m[0].match(/\bclass="([^"]*)"/i)?.[1] ?? "").split(/\s+/).filter(Boolean), widget_type: m[0].match(/data-widget-type="([^"]*)"/i)?.[1] ?? null };
}

/** Elements that carry a given custom class, by tag. */
export function classUse(html: string, cls: string): number {
  const safe = cls.replace(/[^A-Za-z0-9_-]/g, "");
  return [...html.matchAll(new RegExp(`\\bclass="[^"]*(?<![A-Za-z0-9_-])${safe}(?![A-Za-z0-9_-])[^"]*"`, "g"))].length;
}

export function jsonLdTypes(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1]);
      for (const node of Array.isArray(j) ? j : [j]) out.push(String(node?.["@type"] ?? "unknown"));
    } catch { out.push("unparseable"); }
  }
  return out;
}

export function headMeta(html: string): { title: string | null; description: string | null; robots: string | null } {
  const meta = (name: string) => decode(html.match(new RegExp(`<meta\\b[^>]*name="${name}"[^>]*content="([^"]*)"`, "i"))?.[1] ?? "") || null;
  return { title: decode(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? "") || null, description: meta("description"), robots: meta("robots") };
}

// ---- the managed page CSS block --------------------------------------------

export const CSS_START = "/* agent:css:start */";
export const CSS_END = "/* agent:css:end */";

/** Why a stylesheet must not be stored, empty when it is acceptable. */
export function unsafeCss(css: string): string[] {
  const out: string[] = [];
  if (css.length > 20_000) out.push("CSS is over 20,000 characters.");
  if (/[<]/.test(css)) out.push("CSS must not contain '<'.");
  if (/>/.test(css)) out.push("Do not use the child combinator '>'. Duda stores it escaped and the rule silently breaks. Use a descendant selector.");
  if (/@import|expression\s*\(|javascript\s*:|behavior\s*:|-moz-binding/i.test(css)) out.push("CSS contains an import, expression or script URL.");
  if (/url\s*\(\s*['"]?\s*(?!https:\/\/|['"]?\s*\))/i.test(css)) out.push("url() must be an https address.");
  if (/(^|[},])\s*(html|body|\*|#dm)\s*[{,]/i.test(css)) out.push("Do not style html, body, * or #dm directly. Scope every rule to a custom class.");
  const selectors = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{/g, "").split("}").map((r) => r.split("{")[0].trim()).filter(Boolean);
  for (const s of selectors) for (const one of s.split(",")) if (!/^\s*\.[a-z][a-z0-9-]*/i.test(one)) out.push(`Selector "${one.trim().slice(0, 60)}" must start with a custom class.`);
  return [...new Set(out)];
}

/** The agent's CSS currently stored in a page's header_html, or null. */
export function readManagedCss(headerHtml: string): string | null {
  const a = headerHtml.indexOf(CSS_START), b = headerHtml.indexOf(CSS_END);
  return a !== -1 && b > a ? headerHtml.slice(a + CSS_START.length, b).trim() : null;
}

/** header_html with the agent's block set to css (empty css removes the block). Everything else is kept as it was. */
export function writeManagedCss(headerHtml: string, css: string): string {
  const block = css.trim() ? `<style>\n${CSS_START}\n${css.trim()}\n${CSS_END}\n</style>` : "";
  const re = /<style>\s*\/\* agent:css:start \*\/[\s\S]*?\/\* agent:css:end \*\/\s*<\/style>/;
  if (re.test(headerHtml)) return headerHtml.replace(re, block).trim();
  return [headerHtml.trim(), block].filter(Boolean).join("\n");
}
