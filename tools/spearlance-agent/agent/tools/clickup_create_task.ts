import { defineTool } from "eve/tools";
import { bindingFor, checkAccess } from "../lib/app-scope";
import { explicitDecision } from "../lib/draft-review";
import { fulfillmentTarget } from "../lib/environment";
import { api } from "../lib/fulfillment-api";
import { taskPayload, taskProposal, taskResult, uncertainTask, type TaskProposal } from "../lib/task-review";

async function canQueue(session: Parameters<typeof bindingFor>[0], input: TaskProposal, signal: AbortSignal) {
  try {
    if (session.parent || process.env.TASK_TOOLS !== "on" ||
        process.env.VERCEL_ENV === "production" || fulfillmentTarget().isProduction) return false;
    const binding = bindingFor(session);
    if (binding.scope !== input.client_id) return false;
    const access = await checkAccess(binding, {}, signal);
    return access.permissions?.clickup === "ask" && access.client_name === input.client_name &&
      access.modules.includes(input.module_key);
  } catch { return false; }
}

export default defineTool({
  availableInSubagents: false,
  description: "Development only. Ask for a one-time decision to queue one requested routine internal task for the client's mapped ClickUp list. Check for duplicates first. Never assign, publish, spend or initiate the work.",
  inputSchema: taskProposal,
  approval: {
    async request({ session, toolInput, abortSignal }) {
      const parsed = taskProposal.safeParse(toolInput);
      return parsed.success && await canQueue(session, parsed.data, abortSignal) ? "user-approval" : "denied";
    },
    prompt: ({ input }) => [
      "Queue one ClickUp task for " + input.client_name + "?",
      "Module  " + input.module_key,
      "", "Title", input.title,
      ...(input.description ? ["", "Description", input.description] : []),
      "", "Acceptance criteria", input.acceptance_criteria, "",
      "This queues one task for the client's verified list. It does not authorize execution.",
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
    if (!ctx.approval?.responder || !(await canQueue(ctx.session, input, ctx.abortSignal))) {
      return { ok: false, status: "blocked", note: "Check access and request a new decision." };
    }
    // Fulfillment checks the assigned client, active service and verified
    // ClickUp mapping and inserts an outbox entry in the same transaction.
    const request = taskPayload(input);
    try {
      const result = await api("SLOS_ORCHESTRATOR_KEY", "create_client_task", request, ctx.abortSignal);
      if (!result.ok) {
        if (["MAPPING_MISSING", "FORBIDDEN", "MODULE_DISABLED", "INVALID_INPUT"].includes(result.code)) {
          return { ok: false, status: "blocked", code: result.code, note: result.code === "MAPPING_MISSING"
            ? "No verified ClickUp destination. Keep the proposal in chat."
            : "The service refused the request. No task was queued." };
        }
        return { ...uncertainTask, code: result.code };
      }
      return taskResult(request, result.data);
    } catch { return uncertainTask; }
  },
});
