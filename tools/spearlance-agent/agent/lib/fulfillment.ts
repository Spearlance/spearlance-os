import { buttonOnly, permission, readCapability } from "./permissions";
import { allowTool, bindingFor, checkAccess } from "./app-scope";
import { defineMcpClientConnection } from "eve/connections";
import { fulfillmentTarget } from "./environment";
import { READ_TOOLS, trialPolicy } from "./operating-policy";
export { READ_TOOLS };
export const isProduction = () => fulfillmentTarget().isProduction;

// Existing role capabilities are the upper bound. The trial exposes only
// their intersection with the read list, regardless of environment flags.
export const APP_WRITE_TOOLS = ["write_app_record"];

// Client locations and Google Maps: add a location, look a listing up, record it, measure a rank grid.
// The lookups are paid; the service caps them and refuses the QA account. Orchestrator only.
export const LOCAL_SEO_TOOLS = ["save_client_location", "find_google_listing", "sync_google_listing", "collect_local_rank_run", "set_grid_monitor"];

// Ask a person to approve one exact publish or client-facing action. The system carries it out when they approve.
export const APP_APPROVAL_TOOLS = ["request_app_approval"];

export const TASK_COORDINATION_TOOLS = ["create_client_task", "update_client_task", "assign_client_task", "add_task_comment", "request_approval"];

/**
 * One Fulfillment MCP connection for one agent identity.
 *
 * Each identity (orchestrator, maker, verifier) has its own `slos_` key, so the
 * Fulfillment API sees distinct accounts and keeps its maker/verifier rule.
 * The key is read from the environment at connect time and never reaches the
 * model or the session state.
 */
export function fulfillmentConnection(options: {
  keyEnv: string;
  allow: string[];
  description: string;
}) {
  // Dev unless this is the production deployment (see environment.ts).
  const url = fulfillmentTarget().mcpUrl;
  const allowed = options.allow.filter(op => trialPolicy({ toolName: "fulfillment__" + op }) !== "denied");
  return defineMcpClientConnection({
    url,
    description: options.description,
    auth: {
      principalType: "app",
      getToken: async () => {
        const token = process.env[options.keyEnv];
        if (!token) throw new Error(`${options.keyEnv} is not set.`);
        return { token };
      },
    },
    tools: { allow: allowed },
    approval: {
      async request({ session, toolName, toolInput, abortSignal }) {
        try {
          const op = toolName.replace(/^fulfillment__/, "");
          if (!allowed.includes(op)) return "denied";
          let modes: Record<string, string> | undefined;
          const ok = await allowTool(bindingFor(session), op, toolInput, abortSignal, async (...args) => {
            const access = await checkAccess(...args);
            modes = access.permissions;
            return access;
          });
          if (!ok) return "denied";
          return permission(readCapability(op, toolInput as Record<string, unknown>), modes);
        } catch { return "denied"; }
      },
      prompt: ({ toolName, input }) => {
        const op = toolName.replace(/^fulfillment__/, "").replaceAll("_", " ");
        const args = input as Record<string, unknown>;
        const fields = ["client_id", "area", "from", "to", "record_type"].filter(k => typeof args[k] === "string");
        return ["Allow Eve to read " + op.replace(/^(get|list|read) /, "") + " once?",
          ...fields.map(k => k.replaceAll("_"," ") + "  " + JSON.stringify(args[k]))].join("\n");
      },
      response: buttonOnly,
    },
  });
}
