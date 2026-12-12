// Pure helpers for editing Duda elements. No eve, no network: unit tested.
//
// Why this exists (verified live on 2026-12-11): Duda's REST update REPLACES an
// element's props. Sending only `style.spacing.margin_top` blanked the element's
// text and the rest of its style. So every edit is read, merge, write: the full
// current props with the change applied. The REST API also stores <script> and
// on* handlers as given, so unsafe markup is refused here.

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Objects merge key by key, arrays and scalars replace, null clears. `base` is not modified. */
export function deepMerge(base: Json, patch: Json): Json {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return patch;
  const out: { [k: string]: Json } = base && typeof base === "object" && !Array.isArray(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(patch)) out[k] = deepMerge(out[k] ?? null, v);
  return out;
}

/** "data.items_data[1].desc" -> ["data", "items_data", 1, "desc"]. Throws on anything else. */
export function parsePath(path: string): (string | number)[] {
  const clean = path.replace(/^props\./, "");
  if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*|\[\d+\])*$/.test(clean)) throw new Error(`Not a valid path: ${path}`);
  const out: (string | number)[] = [];
  for (const m of clean.matchAll(/([A-Za-z_][A-Za-z0-9_]*)|\[(\d+)\]/g)) out.push(m[1] ?? Number(m[2]));
  if (out[0] !== "data" && out[0] !== "style") throw new Error(`A path must start with data or style: ${path}`);
  if (out.some((k) => k === "__proto__" || k === "constructor" || k === "prototype")) throw new Error(`Not a valid path: ${path}`);
  return out;
}

/** Set one value by path on a copy. An array index must already exist: lists are never extended by a path. */
export function setPath(root: Json, path: string, value: Json): Json {
  const keys = parsePath(path);
  const copy = structuredClone(root ?? {}) as Json;
  let node = copy as any;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (typeof k === "number") {
      if (!Array.isArray(node) || k >= node.length) throw new Error(`No item ${k} at ${path}`);
    } else if (node[k] === null || node[k] === undefined) {
      if (typeof keys[i + 1] === "number") throw new Error(`No list at ${path}`);
      node[k] = {};
    }
    node = node[k];
    if (node === null || typeof node !== "object") throw new Error(`Cannot set inside a value at ${path}`);
  }
  const last = keys[keys.length - 1];
  if (typeof last === "number" && (!Array.isArray(node) || last >= node.length)) throw new Error(`No item ${last} at ${path}`);
  node[last] = value;
  return copy;
}

/** Every string leaf with its path. */
export function stringLeaves(value: Json, path = "", out: [string, string][] = []): [string, string][] {
  if (typeof value === "string") out.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => stringLeaves(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) stringLeaves(v, path ? `${path}.${k}` : k, out);
  return out;
}

const UNSAFE: [RegExp, string][] = [
  [/<\s*script\b/i, "a <script> tag"],
  [/<\s*(iframe|object|embed|style|link|meta|base|form)\b/i, "an embedded or structural tag"],
  [/\son[a-z]+\s*=/i, "an inline event handler"],
  [/(javascript|vbscript)\s*:/i, "a script URL"],
  [/data\s*:\s*text\/html/i, "an HTML data URL"],
];

/** Reasons a props tree must not be sent, empty when it is safe. */
export function unsafeMarkup(props: Json): string[] {
  const out: string[] = [];
  for (const [path, text] of stringLeaves(props)) for (const [re, what] of UNSAFE) if (re.test(text)) out.push(`${path} contains ${what}`);
  return out;
}

export const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** What matters in a piece of HTML: its words, its tags in order (spans aside) and its link targets. Duda's own wrapper spans and markers drop out. */
export function htmlSignature(html: string): string {
  if (!/<[a-z]/i.test(html)) return textOf(html);
  const tags = [...html.matchAll(/<\s*([a-z][a-z0-9]*)\b([^>]*)>/gi)]
    .filter((m) => m[1].toLowerCase() !== "span")
    .map((m) => { const href = m[2].match(/\bhref\s*=\s*["']([^"']*)["']/i)?.[1]; return href !== undefined ? `${m[1].toLowerCase()}:${href}` : m[1].toLowerCase(); });
  return `${textOf(html)}\u0000${tags.join(",")}`;
}

/** Changed leaves between two props trees: [path, before, after]. Compared as visible text, because Duda rewrites HTML wrappers on save. */
export function changedLeaves(before: Json, after: Json): { path: string; before: Json; after: Json }[] {
  const flat = (v: Json, p = "", o = new Map<string, Json>()) => {
    if (Array.isArray(v)) { if (!v.length) o.set(p, []); v.forEach((x, i) => flat(x, `${p}[${i}]`, o)); }
    else if (v && typeof v === "object") { const e = Object.entries(v); if (!e.length) o.set(p, {}); for (const [k, x] of e) flat(x, p ? `${p}.${k}` : k, o); }
    else o.set(p, v);
    return o;
  };
  const a = flat(before), b = flat(after);
  const norm = (v: Json | undefined) => (typeof v === "string" ? htmlSignature(v) || null : v === undefined ? null : v);
  const out: { path: string; before: Json; after: Json }[] = [];
  for (const path of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(path), y = b.get(path);
    if (JSON.stringify(norm(x)) !== JSON.stringify(norm(y))) out.push({ path, before: x ?? null, after: y ?? null });
  }
  return out.sort((m, n) => m.path.localeCompare(n.path));
}

/** A heading edit must keep its heading level: <h1>Old</h1> -> <h1>New</h1>, never <p>New</p>. */
export function headingLevelChange(beforeHtml: string, afterHtml: string): string | null {
  const level = (h: string) => h.match(/<\s*(h[1-6])\b/i)?.[1]?.toLowerCase() ?? null;
  const a = level(beforeHtml), b = level(afterHtml);
  return a !== b ? `heading level would change from ${a ?? "body text"} to ${b ?? "body text"}` : null;
}
