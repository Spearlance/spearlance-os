import { allowTool, bindingFor } from "./app-scope";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { CLIENT_ID } from "./client-match";
import { areaPath, capped, DUDA_BASE, dudaGet, dudaSitesFor, type Element, find, PAGE_UUID, SITE_ID } from "./duda";
import { changedLeaves, deepMerge, headingLevelChange, type Json, setPath, unsafeMarkup } from "./duda-merge";
import { readManagedCss, unsafeCss, writeManagedCss } from "./duda-render";
import { isProduction } from "./fulfillment";
import { api } from "./fulfillment-api";

// Draft editing of a client's Duda site.
//
// Hard limits, enforced here and not in a prompt:
//   - Permission is the client's site record: the agent may edit a site only when it is an ACTIVE
//     Duda site of a client this agent's key is assigned, read with the maker's own key.
//     Production additionally needs DUDA_EDITING=on, set when production editing is approved.
//   - Every write is logged twice in the permanent site edit log: the intent before it is sent
//     and the result after. No log entry, no write.
//   - Restore: only to a backup this tool made, at most three hours old, with a reason, after a
//     safety backup of the current state.
//   - No publish, no delete, no theme, no path change, no raw HTML or custom widget edits.
//   - A named backup exists before any write (made here, reused for an hour). No backup, no write.
//   - Every update is read, merge, write, then read back: Duda's REST update replaces an
//     element's props, so a partial body would erase the rest of the element.
//   - Scripts, event handlers and script URLs are refused before anything is sent.
//   - dry_run is the default. A real write has to be asked for.

const NO_EDIT_TYPES = new Set(["HTML", "CUSTOM_WIDGET", "UNKNOWN"]);
const MAX_UPDATES = 50;
const RESTORE_MAX_AGE_MS = 3 * 60 * 60 * 1000;
/** Keeps a log entry inside the log's size limit. */
const fit = (v: unknown): Record<string, unknown> => { const t = JSON.stringify(v ?? {}); return t.length <= 150_000 ? ((v ?? {}) as Record<string, unknown>) : { truncated: true, size: t.length, preview: t.slice(0, 100_000) }; };

async function dudaSend(method: "PUT" | "POST", path: string, body: unknown, signal?: AbortSignal, allowRestore = false): Promise<{ status: number; json: any; text: string }> {
  const isRestore = allowRestore && method === "POST" && /^\/backups\/[A-Za-z0-9_-]+\/restore\/agent_pre_edit_[A-Za-z0-9_]{1,60}$/.test(path);
  if (!isRestore && (/publish|\/delete|restore|reset|switchTemplate/i.test(path) || (/backups/i.test(path) && !/^\/backups\/[A-Za-z0-9_-]+\/create$/.test(path)))) throw new Error("Refused: this tool has no publish, delete or site-level operation.");
  const key = process.env.DUDA_API_KEY;
  if (!key) throw new Error("Duda is not connected in this environment (no credential is configured).");
  const res = await fetch(`${DUDA_BASE}${path}`, { method, headers: { Authorization: `Bearer ${key}`, Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (res.status === 429) throw new Error("Duda rate limit reached. Wait before writing again; do not loop.");
  return { status: res.status, json, text: text.slice(0, 400) };
}

// Garrett's standing rule (2026-09-24): no Duda write without a named backup, and report its name.
// A backup made by this tool in the last hour is reused, so one piece of work does not use up the
// site's 50 manual backups. If the backup cannot be made, nothing is written.
const BACKUP_REUSE_MS = 60 * 60 * 1000;
async function ensureBackup(site: string, signal?: AbortSignal, fresh?: string): Promise<{ ok: true; name: string; reused: boolean } | { ok: false; reason: string }> {
  try {
    const list = (await dudaGet(`/backups/${site}`, signal)) as unknown as { date?: string; name?: string }[];
    const recent = (Array.isArray(list) ? list : []).filter((b) => b.name?.startsWith("agent_pre_edit_") && b.date && Date.now() - Date.parse(`${b.date}Z`) < BACKUP_REUSE_MS).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    if (recent?.name && !fresh) return { ok: true, name: recent.name, reused: true };
    const name = `${fresh ?? "agent_pre_edit"}_${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}`;
    const res = await dudaSend("POST", `/backups/${site}/create`, { name }, signal);
    if (res.status >= 300 || !res.json?.backup_name) return { ok: false, reason: `Duda could not create a backup (HTTP ${res.status}). ${res.text}` };
    return { ok: true, name: res.json.backup_name, reused: false };
  } catch (e) {
    return { ok: false, reason: `Backup failed: ${(e as Error).message}` };
  }
}

const propsOf = (el: Element): Json => ({ data: (el.props?.data ?? {}) as Json, style: (el.props?.style ?? null) as Json });
const clip = (v: Json): Json => (typeof v === "string" && v.length > 400 ? `${v.slice(0, 400)}... (${v.length} chars)` : v);
const flatten = (els: Element[], out: Element[] = []): Element[] => { for (const e of els) { out.push(e); flatten(e.children ?? [], out); } return out; };

const elementNode: z.ZodType<any> = z.lazy(() =>
  z.object({
    element_type: z.string().regex(/^[A-Z_]{3,40}$/),
    name: z.string().max(120).optional(),
    props: z.object({ data: z.record(z.string(), z.any()).optional(), style: z.record(z.string(), z.any()).optional() }).optional(),
    connected_data: z.record(z.string(), z.any()).optional(),
    custom_class_names: z.array(z.string().regex(/^[a-z][a-z0-9-]{1,40}$/)).max(8).optional(),
    children: z.array(elementNode).max(40).optional(),
  }).strict(),
);

const editSchema = z.object({
  client_id: z.string().regex(CLIENT_ID),
  site_id: z.string().regex(SITE_ID).optional().describe("Only when the client has more than one Duda site."),
  op: z.enum(["update", "insert", "duplicate", "move", "page_settings", "page_css", "restore"]),
  area: z.string().describe("A page UUID, or 'header' or 'footer'. For page_settings: the page UUID. For restore: 'site'."),
  backup_name: z.string().max(80).optional().describe("For op restore: the backup this tool named in the edit's result (agent_pre_edit_...)."),
  reason: z.string().min(10).max(600).optional().describe("For op restore: what the edit broke, in a sentence."),
  dry_run: z.boolean().default(true).describe("true = show exactly what would change and send nothing. false = write the draft change."),
  updates: z.array(z.object({
    element_id: z.string().max(64),
    props: z.object({ data: z.record(z.string(), z.any()).optional(), style: z.record(z.string(), z.any()).nullable().optional() }).optional().describe("Partial props. Objects merge, arrays replace, null clears."),
    set: z.array(z.object({ path: z.string().max(200), value: z.any() })).max(20).optional().describe("Change one value by path, e.g. data.items_data[1].desc. Use this for one entry of a list."),
    custom_class_names: z.array(z.string().regex(/^[a-z][a-z0-9-]{1,40}$/)).max(8).optional().describe("The element's complete list of custom classes (the editor's Edit CSS class). This replaces the list: include classes already there that should stay. Leave out to keep the list as it is."),
  })).max(MAX_UPDATES).optional().describe("For op update."),
  element: elementNode.optional().describe("For op insert: the element to add. A SECTION may carry COLUMN children, which carry widgets."),
  element_id: z.string().max(64).optional().describe("For duplicate and move."),
  parent_id: z.string().max(64).optional().describe("For insert and move: the container id, or 'body' / 'header' / 'footer' for a new section."),
  next_sibling_id: z.string().max(64).optional().describe("For insert and move: place before this element. Omit to place last."),
  page: z.object({ title: z.string().min(1).max(200).optional(), seo: z.object({ title: z.string().max(600).optional(), description: z.string().max(2000).optional(), no_index: z.boolean().optional() }).optional() }).optional().describe("For op page_settings. The page path cannot be changed here."),
  css: z.string().max(20_000).optional().describe("For op page_css: the page's complete agent stylesheet. Every rule must start with a custom class. No '>' combinator. Empty string removes it."),
  allow_heading_level_change: z.boolean().default(false).describe("Set true only when the brief asks to change a heading's level (for example to fix the H1 count)."),
  acknowledge_template: z.boolean().default(false).describe("Required to edit a dynamic page template: one edit changes every item page built from it."),
});

/** The draft editing tool for the maker identity. Mounted for the maker (content) subagent only. */
export function dudaEditTool(keyEnv: string) {
  return defineTool({
    description:
      "Change a client's Duda site IN DRAFT: update elements (content, every Design value, custom classes), insert a new element or whole section, duplicate or move an element, set a page's title and SEO fields, or set the page's custom CSS for those classes. It never publishes and cannot delete. Always run with dry_run true first (the default), read the preview, then repeat with dry_run false. Read the page with duda_read before any change and load duda_schema for the element types you touch. Updates are merged into the element for you: send only what changes. One page at a time; never run two edits on the same page at once. Every write takes a backup first and is recorded in the permanent edit log. op restore returns the whole site draft to a backup this tool made in the last three hours: use it only when an edit damaged the page and cannot be fixed forward, with backup_name and reason, area 'site'.",
    inputSchema: editSchema,
    execute: draftEditor(keyEnv),
  });
}

type EditContext = { session: Parameters<typeof bindingFor>[0]; abortSignal?: AbortSignal };
type ReviewedText = { site_url: string; page_path: string; before: string };

// Only the narrow, approval-gated tool supplies a reviewed change. Derive
// the complete write from that request. No other patch fields are accepted.
export function applyReviewedText(
  change: ReviewedText & { client_id: string; site_id: string; area: string; element_id: string; after: string },
  ctx: EditContext,
) {
  return draftEditor("SLOS_MAKER_KEY", change)({
    client_id: change.client_id, site_id: change.site_id, area: change.area,
    op: "update", dry_run: false, allow_heading_level_change: false, acknowledge_template: false,
    updates: [{ element_id: change.element_id, props: { data: { content: change.after } } }],
  }, ctx);
}

function draftEditor(keyEnv: string, reviewed?: ReviewedText) {
    return async function execute(input: z.infer<typeof editSchema>, ctx: EditContext) {
      if (!(await allowTool(bindingFor(ctx.session), "duda_edit", input, ctx.abortSignal))) {
        return { ok: false as const, changed: false, reason: "Select the authorized website account in SpearlanceOS." };
      }
      const signal = ctx.abortSignal;
      const refuse = (reason: string, extra: Record<string, unknown> = {}) => ({ ok: false, changed: false, reason, ...extra });
      if (process.env.DUDA_EDITING !== "on") return refuse("Duda editing is not switched on in this environment. Return a proposed change instead.");
      const sites = await dudaSitesFor(keyEnv, input.client_id, signal);
      if (!sites.length) return refuse("No active Duda site is recorded for this client. A person has to add or activate the mapping.");
      const site = input.site_id ? sites.find((s) => s.site_id === input.site_id) : sites.length === 1 ? sites[0] : null;
      if (!site) return refuse(input.site_id ? "That site is not recorded for this client." : "This client has more than one Duda site. Pass site_id.", { sites });
      if (reviewed && (isProduction() || process.env.VERCEL_ENV === "production" || site.site_url !== reviewed.site_url)) {
        return refuse("The reviewed development site is unavailable.");
      }
      const s = site.site_id;
      if (!isProduction() && !(process.env.DUDA_WRITE_SITES ?? "").split(",").map(id => id.trim()).includes(s)) {
        return refuse("This site is not on the development site allowlist.");
      }
      const draftNote = "Draft only. Nothing is live until a person publishes the site. Anyone with the editor open must reload before editing, or their save can overwrite this.";

      let pageInfo: Record<string, any> | null = null;
      // One edit = one key in the permanent log: an intent row before the write, a result row after.
      const editKey = crypto.randomUUID();
      let logged: { summary: string; backup: string } | null = null;
      const logRow = (phase: "intent" | "result" | "restore", summary: string, backup: string, details: unknown, outcome?: string) =>
        api(keyEnv, "record_site_edit", {
          client_id: input.client_id, site_id: s, edit_key: editKey, phase, operation: input.op, summary: summary.slice(0, 1900),
          ...(outcome ? { outcome } : {}), page_ref: input.area, ...(pageInfo?.path !== undefined ? { page_path: String(pageInfo.path) } : {}),
          backup_name: backup, details: fit(details), ...(ctx.session?.id ? { session_key: String(ctx.session.id) } : {}),
          environment: isProduction() ? "production" : "dev",
        }, signal);
      const backupGate = async (what: { summary: string; details?: unknown }, fresh?: string) => {
        const b = await ensureBackup(s, signal, fresh);
        if (!b.ok) return { refusal: refuse(`No backup, no write. ${b.reason} Stop and report this.`) };
        const rec = await logRow("intent", what.summary, b.name, what.details ?? {});
        if (!rec.ok) return { refusal: refuse(`No log entry, no write. The edit log did not accept the entry (${rec.code}: ${rec.message}). Stop and report this.`, { backup: { name: b.name, reused: b.reused } }) };
        logged = { summary: what.summary, backup: b.name };
        return { backup: { name: b.name, reused: b.reused } };
      };

      const run = async (): Promise<Record<string, any>> => {
      // ---- restore ---------------------------------------------------------
      if (input.op === "restore") {
        if (!input.backup_name || !/^agent_pre_edit_[A-Za-z0-9_]{1,60}$/.test(input.backup_name)) return refuse("Restore goes only to a backup this tool made before an edit (agent_pre_edit_...). For any other backup, ask a person.");
        if (!input.reason) return refuse("Pass reason: what the edit broke.");
        const list = (await dudaGet(`/backups/${s}`, signal)) as unknown as { date?: string; name?: string }[];
        const b = (Array.isArray(list) ? list : []).find((x) => x.name === input.backup_name);
        if (!b?.date) return refuse("That backup is not on this site.", { backups: (Array.isArray(list) ? list : []).filter((x) => x.name?.startsWith("agent_pre_edit_")).slice(0, 10) });
        const age = Date.now() - Date.parse(`${b.date}Z`);
        if (!(age >= 0 && age <= RESTORE_MAX_AGE_MS)) return refuse("That backup is more than three hours old. Restoring it would undo too much other work. Ask a person.");
        const warning = `A restore returns the WHOLE site draft to ${b.date} UTC (${Math.round(age / 60000)} minutes ago). Every change made since then by anyone, on any page, is undone, including your own earlier edits. The published site is not touched.`;
        if (input.dry_run) return { ok: true, changed: false, dry_run: true, site, would_restore: { backup: b.name, made_at_utc: b.date }, warning, note: "Nothing was sent. Repeat with dry_run false to restore." };
        const gate = await backupGate({ summary: `Restore site draft to backup ${b.name}: ${input.reason}`, details: { restore_to: b.name, backup_made_at_utc: b.date, reason: input.reason } }, "agent_pre_restore");
        if (gate.refusal) return gate.refusal;
        const res = await dudaSend("POST", `/backups/${s}/restore/${b.name}`, {}, signal, true);
        if (res.status >= 300) return refuse(`Duda refused the restore (HTTP ${res.status}). Nothing was restored. ${res.text}`);
        return { ok: true, changed: true, restored: true, site, restored_to: { backup: b.name, made_at_utc: b.date }, state_before_restore_saved_as: gate.backup.name, warning, note: "The site draft is back to that backup. Read the page again before any further work: every element id and value may differ from what you read earlier. Report the restore, the reason and both backup names." };
      }

      const area = input.area;
      const isPage = PAGE_UUID.test(area);
      if (!isPage && area !== "header" && area !== "footer") return refuse("area must be a page UUID, 'header' or 'footer'.");

      if (isPage) {
        pageInfo = (await dudaGet(`/${s}/pages/${area}`, signal)) as Record<string, any>;
        if (reviewed && pageInfo.path !== reviewed.page_path) return refuse("Page changed. Review again.");
        if (pageInfo.client_locked) return refuse("This page is locked. Report it; do not unlock.");
        if (pageInfo.type === "DYNAMIC" && !input.acknowledge_template) return refuse(`This is a dynamic page template (collection "${pageInfo.collection_name}"). One edit changes every item page built from it. Confirm that is intended, then repeat with acknowledge_template true.`);
      }

      // ---- page settings ---------------------------------------------------
      if (input.op === "page_settings") {
        if (!isPage || !pageInfo) return refuse("page_settings needs a page UUID.");
        if (!input.page || (!input.page.title && !input.page.seo)) return refuse("Pass page with a title and/or seo.");
        const bad = unsafeMarkup(input.page as Json);
        if (bad.length) return refuse("Unsafe content refused.", { problems: bad });
        const before = { title: pageInfo.title ?? null, seo: { title: pageInfo.seo?.title ?? null, description: pageInfo.seo?.description ?? null, no_index: pageInfo.seo?.no_index ?? false } };
        const next = deepMerge(before as Json, input.page as Json) as typeof before;
        const diff = changedLeaves(before as Json, next as Json);
        if (!diff.length) return { ok: true, changed: false, reason: "Nothing to change: the page already has these values." };
        if (input.dry_run) return { ok: true, changed: false, dry_run: true, site, page: { uuid: area, path: pageInfo.path }, would_change: diff, note: "Nothing was sent. Repeat with dry_run false to write the draft." };
        const gate = await backupGate({ summary: `Page settings on /${pageInfo.path}`, details: { changes: diff } });
        if (gate.refusal) return gate.refusal;
        // Duda replaces the whole seo object: send every existing key (og_image and others) or it is cleared.
        const res = await dudaSend("PUT", `/${s}/pages/${area}`, { title: next.title, seo: { ...(pageInfo.seo ?? {}), title: next.seo.title ?? "", description: next.seo.description ?? "", no_index: next.seo.no_index } }, signal);
        if (res.status >= 300) return refuse(`Duda refused the page update (HTTP ${res.status}). ${res.text}`);
        const after = (await dudaGet(`/${s}/pages/${area}`, signal)) as Record<string, any>;
        const stored = { title: after.title ?? null, seo: { title: after.seo?.title ?? null, description: after.seo?.description ?? null, no_index: after.seo?.no_index ?? false } };
        const off = changedLeaves(next as Json, stored as Json);
        const lost = Object.keys(pageInfo.seo ?? {}).filter((k) => !["title", "description", "no_index"].includes(k) && JSON.stringify(pageInfo!.seo[k]) !== JSON.stringify(after.seo?.[k]));
        for (const k of lost) off.push({ path: `seo.${k}`, before: pageInfo.seo[k] as Json, after: (after.seo?.[k] ?? null) as Json });
        return { ok: true, changed: true, verified: off.length === 0, backup: gate.backup, site, page: { uuid: area, path: after.path }, changes: diff, not_as_intended: off, note: draftNote };
      }

      // ---- page css ------------------------------------------------------------
      if (input.op === "page_css") {
        if (!isPage || !pageInfo) return refuse("page_css needs a page UUID.");
        if (input.css === undefined) return refuse("Pass css.");
        const bad = unsafeCss(input.css);
        if (bad.length) return refuse("CSS refused.", { problems: bad });
        const header = String(pageInfo.header_html ?? "");
        const before = readManagedCss(header);
        const nextHeader = writeManagedCss(header, input.css);
        if ((before ?? "") === input.css.trim()) return { ok: true, changed: false, reason: "Nothing to change: the page already has this CSS." };
        if (input.dry_run) return capped({ ok: true, changed: false, dry_run: true, site, page: { uuid: area, path: pageInfo.path }, would_change: { before, after: input.css.trim() || null, other_head_code_kept: header.length - (before ? before.length : 0) > 80 }, note: "Nothing was sent. Repeat with dry_run false to write the draft." });
        const gate = await backupGate({ summary: `Page CSS on /${pageInfo.path}`, details: { css_before: before, css_after: input.css.trim() || null } });
        if (gate.refusal) return gate.refusal;
        const res = await dudaSend("PUT", `/${s}/pages/${area}`, { header_html: nextHeader }, signal);
        if (res.status >= 300) return refuse(`Duda refused the page update (HTTP ${res.status}). ${res.text}`);
        const after = (await dudaGet(`/${s}/pages/${area}`, signal)) as Record<string, any>;
        const stored = readManagedCss(String(after.header_html ?? ""));
        const squash = (t: string | null) => (t ?? "").replace(/\s+/g, " ").trim();
        const seoKept = JSON.stringify(after.seo ?? {}) === JSON.stringify(pageInfo.seo ?? {});
        return capped({ ok: true, changed: true, verified: squash(stored) === squash(input.css) && seoKept, backup: gate.backup, site, page: { uuid: area, path: after.path }, css_before: before, css_stored: stored, seo_unchanged: seoKept, note: `${draftNote} This CSS applies to this page only. A design used on several pages needs the same block on each, or a person adds it to the site's CSS in the editor.` });
      }

      const read = async () => ((await dudaGet(areaPath(s, area), signal)) as { results?: Element[] }).results ?? [];
      const tree = await read();
      const base = areaPath(s, area);

      // ---- update ----------------------------------------------------------
      if (input.op === "update") {
        const updates = input.updates ?? [];
        if (!updates.length) return refuse("Pass updates.");
        if (new Set(updates.map((u) => u.element_id)).size !== updates.length) return refuse("Each element may appear once per call.");
        const plan: { el: Element; before: Json; next: Json; diff: ReturnType<typeof changedLeaves>; classes?: string[] }[] = [];
        const problems: string[] = [];
        for (const u of updates) {
          const el = find(tree, u.element_id);
          if (!el) { problems.push(`${u.element_id}: no such element in this area. Read the outline again.`); continue; }
          if (NO_EDIT_TYPES.has(el.element_type)) { problems.push(`${u.element_id}: ${el.element_type} elements cannot be edited by this tool. Propose the change instead.`); continue; }
          if (el.client_locked) { problems.push(`${u.element_id}: locked. Report it; do not unlock.`); continue; }
          if (reviewed && (el.element_type !== "PARAGRAPH" || el.props?.data?.content !== reviewed.before)) {
            return refuse("The original text changed. Read the page and request a new decision.");
          }
          const before = propsOf(el);
          let next: Json;
          try {
            next = u.props ? deepMerge(before, u.props as Json) : before;
            for (const sv of u.set ?? []) next = setPath(next, sv.path, sv.value as Json);
          } catch (e) { problems.push(`${u.element_id}: ${(e as Error).message}`); continue; }
          for (const p of unsafeMarkup(next)) problems.push(`${u.element_id}: ${p}`);
          if (el.element_type === "PARAGRAPH" && String((next as any).data?.content ?? "") !== String((before as any).data?.content ?? "") && /style\s*=\s*["'][^"']*\bmargin(-[a-z]+)?\s*:/i.test(String((next as any).data?.content ?? ""))) problems.push(`${u.element_id}: inline margin inside text is rejected by Duda. Remove it from the HTML and use style.spacing on the element.`);
          const diff = changedLeaves(before, next);
          const hadClasses = el.custom_class_names ?? [];
          const classes = u.custom_class_names && JSON.stringify(u.custom_class_names) !== JSON.stringify(hadClasses) ? u.custom_class_names : undefined;
          if (classes) diff.push({ path: "custom_class_names", before: hadClasses, after: classes });
          if (!diff.length) { problems.push(`${u.element_id}: nothing would change.`); continue; }
          if (el.element_type === "PARAGRAPH" && !input.allow_heading_level_change) {
            const lvl = headingLevelChange(String((before as any).data?.content ?? ""), String((next as any).data?.content ?? ""));
            if (lvl) problems.push(`${u.element_id}: ${lvl}. Keep the existing tag and change the words inside it, or set allow_heading_level_change when the brief asks for it.`);
          }
          const bound = el.connected_data && Object.keys(el.connected_data as object).length > 0;
          if (bound && diff.some((d) => d.path.startsWith("data."))) problems.push(`${u.element_id}: this element is bound to site data, so its stored text is not what the live page shows. Change the source data, not the element.`);
          plan.push({ el, before, next, diff, classes });
        }
        if (problems.length) return refuse("Nothing was sent. Fix these and try again.", { problems });
        const preview = plan.map((p) => ({ element_id: p.el.element_id, element_type: p.el.element_type, changes: p.diff.map((d) => ({ path: d.path, before: clip(d.before), after: clip(d.after) })) }));
        if (input.dry_run) return capped({ ok: true, changed: false, dry_run: true, site, area, would_change: preview, note: "Nothing was sent. Repeat with dry_run false to write the draft." });
        const body = { updates: plan.map((p) => ({
          element_id: p.el.element_id,
          element_type: p.el.element_type,
          props: p.next,
          ...(p.el.name ? { name: p.el.name } : {}),
          ...(p.classes ? { custom_class_names: p.classes } : {}),
          ...(p.el.connected_data && Object.keys(p.el.connected_data as object).length ? { connected_data: p.el.connected_data } : {}),
        })) };
        const gate = await backupGate({ summary: `Update ${plan.length} element(s): ${plan.map((p) => `${p.el.element_type} ${p.el.element_id}`).join(", ")}`, details: { changes: preview } });
        if (gate.refusal) return gate.refusal;
        if (reviewed) {
          // A backup can take time. Avoid overwriting another editor's changes
          // to the element (including styling) while the backup was running.
          const current = find(await read(), plan[0].el.element_id);
          if (!current || JSON.stringify(current) !== JSON.stringify(plan[0].el)) {
            return refuse("The element changed during backup. Review the latest version before asking again.");
          }
        }
        const res = await dudaSend("PUT", `${base}/batch`, body, signal);
        if (res.status >= 300) return refuse(`Duda refused the update (HTTP ${res.status}). Nothing was changed. ${res.text}`);
        const failed = ((res.json?.results ?? []) as { element_id: string; success: boolean; error_message?: string }[]).filter((r) => !r.success);
        const after = await read();
        const results = plan.map((p) => {
          const now = find(after, p.el.element_id);
          const off = now ? changedLeaves(p.next, propsOf(now)).filter((d) => d.after !== null || d.before !== "") : [];
          if (now && p.classes && JSON.stringify(now.custom_class_names ?? []) !== JSON.stringify(p.classes)) off.push({ path: "custom_class_names", before: p.classes, after: (now.custom_class_names ?? []) as Json });
          return { element_id: p.el.element_id, element_type: p.el.element_type, written: !failed.some((f) => f.element_id === p.el.element_id), verified: !!now && off.length === 0, changes: p.diff.map((d) => ({ path: d.path, before: clip(d.before), after: clip(d.after) })), not_as_intended: off.map((d) => ({ path: d.path, intended: clip(d.before), stored: clip(d.after) })) };
        });
        return capped({ ok: failed.length === 0, changed: results.some((r) => r.written), backup: gate.backup, site, area, success_count: res.json?.success_count ?? null, failures: failed, results, all_verified: results.every((r) => r.verified), note: draftNote });
      }

      // ---- insert ----------------------------------------------------------
      const roots = new Set(["body", "header", "footer", "hamburger_menu"]);
      const parentOk = (id: string | undefined) => !!id && (roots.has(id) || !!find(tree, id));
      if (input.op === "insert") {
        if (!input.element) return refuse("Pass element.");
        if (!parentOk(input.parent_id)) return refuse("parent_id must be 'body' (or 'header' / 'footer') for a section, or a container id from this area's outline.");
        if (input.next_sibling_id && !find(tree, input.next_sibling_id)) return refuse("next_sibling_id is not in this area.");
        const types: string[] = [];
        const walk = (n: any) => { types.push(n.element_type); (n.children ?? []).forEach(walk); };
        walk(input.element);
        const banned = types.filter((t) => NO_EDIT_TYPES.has(t) || ["HEADER", "FOOTER", "HAMBURGER_MENU", "ADVANCED_GRID"].includes(t));
        if (banned.length) return refuse(`These element types cannot be inserted by this tool: ${[...new Set(banned)].join(", ")}.`);
        if ((input.element.element_type === "SECTION") !== roots.has(input.parent_id as string)) return refuse("A SECTION goes under 'body', 'header' or 'footer'; anything else goes inside a container.");
        const bad = unsafeMarkup(input.element as Json);
        if (bad.length) return refuse("Unsafe content refused.", { problems: bad });
        if (input.dry_run) return capped({ ok: true, changed: false, dry_run: true, site, area, would_insert: { parent_id: input.parent_id, before: input.next_sibling_id ?? "(last)", element_types: types }, note: "Nothing was sent. Repeat with dry_run false to write the draft." });
        const gate = await backupGate({ summary: `Insert ${input.element.element_type} (${types.length} element(s)) under ${input.parent_id}`, details: { parent_id: input.parent_id, next_sibling_id: input.next_sibling_id ?? null, element: input.element } });
        if (gate.refusal) return gate.refusal;
        const res = await dudaSend("POST", base, { ...input.element, parent_id: input.parent_id, ...(input.next_sibling_id ? { next_sibling_id: input.next_sibling_id } : {}) }, signal);
        if (res.status >= 300 || !res.json?.element_id) return refuse(`Duda refused the insert (HTTP ${res.status}). Nothing was added. ${res.text}`);
        const now = find(await read(), res.json.element_id);
        const ids = now ? flatten([now]).map((e) => ({ id: e.element_id, type: e.element_type })) : [];
        return capped({ ok: true, changed: true, verified: !!now && ids.length === types.length, backup: gate.backup, site, area, inserted: { element_id: res.json.element_id, elements: ids, expected_count: types.length }, note: `${draftNote} To remove an insert, tell a person: this tool cannot delete.` });
      }

      // ---- duplicate / move -------------------------------------------------
      const el = input.element_id ? find(tree, input.element_id) : null;
      if (!el) return refuse("element_id is not in this area. Read the outline again.");
      if (el.client_locked) return refuse("This element is locked. Report it; do not unlock.");
      if (input.op === "duplicate") {
        if (input.parent_id && !parentOk(input.parent_id)) return refuse("parent_id is not in this area.");
        if (input.dry_run) return { ok: true, changed: false, dry_run: true, site, area, would_duplicate: { element_id: el.element_id, element_type: el.element_type, elements: flatten([el]).length }, note: "Nothing was sent." };
        const gate = await backupGate({ summary: `Duplicate ${el.element_type} ${el.element_id}`, details: { element_id: el.element_id, parent_id: input.parent_id ?? null } });
        if (gate.refusal) return gate.refusal;
        const res = await dudaSend("POST", `${base}/${el.element_id}/duplicate`, input.parent_id ? { parent_id: input.parent_id } : {}, signal);
        if (res.status >= 300 || !res.json?.element_id) return refuse(`Duda refused the duplicate (HTTP ${res.status}). ${res.text}`);
        const now = find(await read(), res.json.element_id);
        return capped({ ok: true, changed: true, verified: !!now, backup: gate.backup, site, area, copy: { element_id: res.json.element_id, elements: now ? flatten([now]).map((e) => ({ id: e.element_id, type: e.element_type, text: typeof e.props?.data?.content === "string" ? clip(e.props.data.content as string) : undefined })) : [] }, note: `${draftNote} The copy sits right after the original unless you move it.` });
      }
      // move
      if (!parentOk(input.parent_id)) return refuse("move needs parent_id: a container in this area, or 'body' / 'header' / 'footer' for a section.");
      if (input.next_sibling_id && !find(tree, input.next_sibling_id)) return refuse("next_sibling_id is not in this area.");
      if (input.dry_run) return { ok: true, changed: false, dry_run: true, site, area, would_move: { element_id: el.element_id, to_parent: input.parent_id, before: input.next_sibling_id ?? "(last)" }, note: "Nothing was sent." };
      const gate = await backupGate({ summary: `Move ${el.element_type} ${el.element_id} to ${input.parent_id}`, details: { element_id: el.element_id, from_parent: el.parent_id ?? null, to_parent: input.parent_id, before: input.next_sibling_id ?? null } });
      if (gate.refusal) return gate.refusal;
      const res = await dudaSend("POST", `${base}/${el.element_id}/move`, { parent_id: input.parent_id, ...(input.next_sibling_id ? { next_sibling_id: input.next_sibling_id } : {}) }, signal);
      if (res.status >= 300) return refuse(`Duda refused the move (HTTP ${res.status}). ${res.text}`);
      const now = find(await read(), el.element_id);
      return { ok: true, changed: true, verified: !!now && now.parent_id === input.parent_id, backup: gate.backup, site, area, moved: { element_id: el.element_id, parent_id: now?.parent_id ?? null, next_sibling_id: (now as any)?.next_sibling_id ?? null }, note: `${draftNote} Positions shifted: read the outline again before another positional change.` };
      };

      let result: Record<string, any>;
      try { result = await run(); }
      catch (e) {
        if (!logged) throw e;
        result = { ok: false, changed: null, reason: `The tool failed after the edit was started: ${(e as Error).message}. Read the page to see what was written.` };
      }
      const started = logged as { summary: string; backup: string } | null;
      if (started) {
        const outcome = result.restored ? "restored" : result.changed === false ? "failed" : result.ok && (result.verified ?? result.all_verified ?? true) ? "applied" : "partial";
        const { note: _note, ...kept } = result;
        const rec = await logRow(input.op === "restore" ? "restore" : "result", started.summary, started.backup, kept, outcome).catch((e) => ({ ok: false as const, code: "ERROR", message: String((e as Error).message) }));
        result.log = rec.ok ? { edit_key: editKey, recorded: true } : { edit_key: editKey, recorded: false, warning: `The result was NOT recorded in the edit log (${rec.code}). The intent entry exists. Report this.` };
      }
      return result;
    };
}
