import { defineTool } from "eve/tools";
import { z } from "zod";
import { bindingFor, checkAccess } from "../lib/app-scope";
import { CLIENT_ID } from "../lib/client-match";
import { explicitDecision, reviewableText } from "../lib/draft-review";
import { areaPath, dudaGet, dudaSitesFor, type Element, find, PAGE_UUID, SITE_ID } from "../lib/duda";
import { applyReviewedText } from "../lib/duda-edit";
import { unsafeMarkup } from "../lib/duda-merge";
import { fulfillmentTarget } from "../lib/environment";

const line = z.string().min(1).max(400).regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u);
const change = z.object({
  client_id: z.string().regex(CLIENT_ID), client_name: line,
  site_id: z.string().regex(SITE_ID), site_url: line,
  area: z.string().regex(PAGE_UUID).describe("The page UUID"), page_path: line,
  element_id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  before: line.describe("Exact current props.data.content, including the original tags"),
  after: line.describe("Full replacement with identical surrounding tags"),
}).strict();

export default defineTool({
  availableInSubagents: false,
  description: "Development only. Ask the signed-in user to approve one Duda draft paragraph or heading text change. Read the exact page and element first. Use only for a requested edit. Never publishes.",
  inputSchema: change,
  approval: {
    async request({ session, toolInput, abortSignal }) {
      try {
        const input = change.parse(toolInput);
        if (session.parent || fulfillmentTarget().isProduction || process.env.VERCEL_ENV === "production" ||
            process.env.DUDA_EDITING !== "on" ||
            !process.env.DUDA_WRITE_SITES?.split(",").some(id => id.trim() === input.site_id) ||
            !reviewableText(input.before, input.after) || unsafeMarkup(input.after).length) return "denied";

        // Check every label on the card against current records, before
        // presenting it and on the framework's post-decision policy recheck.
        const binding = bindingFor(session);
        if (binding.scope !== input.client_id) return "denied";
        const access = await checkAccess(binding, {}, abortSignal);
        if (access.permissions?.duda_draft !== "ask" || access.client_name !== input.client_name || !access.modules.includes("website")) return "denied";
        const sites = await dudaSitesFor("SLOS_MAKER_KEY", input.client_id, abortSignal);
        if (!sites.some(site => site.site_id === input.site_id && site.site_url === input.site_url)) return "denied";
        const page = await dudaGet("/" + input.site_id + "/pages/" + input.area, abortSignal) as
          { path: string; type: string; client_locked?: boolean };
        if (page.path !== input.page_path || page.type === "DYNAMIC" || page.path.includes("~") || page.client_locked) return "denied";
        const tree = await dudaGet(areaPath(input.site_id, input.area), abortSignal) as { results: Element[] };
        const el = find(tree.results, input.element_id);
        if (!el || el.client_locked || el.element_type !== "PARAGRAPH" || Object.keys(el.connected_data ?? {}).length ||
            el.props?.data?.content !== input.before) return "denied";
        return "user-approval";
      } catch { return "denied"; }
    },
    prompt: ({ input }) => [
      "Change one Duda draft element for " + input.client_name + "?",
      "Site  " + input.site_url + " (" + input.site_id + ")",
      "Page  " + input.page_path + "   ·   Element  " + input.element_id,
      "", "Current", input.before, "", "Proposed", input.after, "",
      "This saves one draft change after a backup. The published site stays unchanged.",
    ].join("\n"),
    response: ({ session, request, response }) => {
      const who = response.principal;
      const same = request.principal && who.authenticator === "spearlance-relay" && who.principalType === "user" &&
        who.principalId === request.principal.principalId && who.attributes.scope === request.toolInput?.client_id;
      return same && explicitDecision(session.id, request.interactionId, response.decision, who.attributes.decision)
        ? { status: "allowed" }
        : { status: "rejected", reason: "Use the approval buttons in the original client conversation." };
    },
  },
  async execute(input, ctx) {
    if (!ctx.approval?.responder) return { ok: false, changed: false, reason: "A decision is required." };
    return applyReviewedText(input, ctx);
  },
});
