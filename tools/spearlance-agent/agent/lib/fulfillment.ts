import { allowTool, bindingFor } from "./app-scope";
import { defineMcpClientConnection } from "eve/connections";
import { fulfillmentTarget } from "./environment";

export const isProduction = () => fulfillmentTarget().isProduction;

// Read-only operations, checked against the Dev server's tools/list on 2026-12-11.
// Every one is refused by the Fulfillment API for a client the key is not assigned
// to, and for a module that is not active for that client. A name the server does
// not offer is simply never available.
export const READ_TOOLS = [
  // Clients and their records
  "list_clients",
  // The permanent log of website draft edits made by agents
  "list_site_edits",
  // The rest of a client's records in SpearlanceOS (tasks, blog, tickets, leads, meetings, brand...)
  "list_app_areas",
  "read_app_records",
  // The Reporting page as numbers: leads funnel, Search Console, Google Ads, recorded metrics.
  "get_reporting_summary",
  "get_client_context",
  "list_website_pages",
  "list_buyer_questions",
  "get_seo_workbook",
  "get_authority_map",
  "list_authority_records",
  "get_record_history",
  // Website Management
  "get_website_overview",
  "get_website_health",
  "list_monitored_sites",
  "find_monitored_site",
  "get_health_reports",
  "list_check_types",
  // Local SEO, Google Ads, AI Visibility (summaries; no account or spend operations)
  "get_local_seo",
  "list_client_locations",
  "get_google_ads",
  "get_ai_visibility",
  // Tasks, runs, routines, approvals
  "get_client_tasks",
  "get_task_history",
  "list_task_assignees",
  "get_run_status",
  "list_routines",
  "get_routine_history",
  "check_approval",
];
// get_run_status (above) is how an agent sees whether an approval was given and carried out.

// Task coordination through the existing task operations (outbox, worker, webhook).
// Dev only: on production the orchestrator stays read-only until a release is approved.
// Create and edit draft records across SpearlanceOS (blog drafts, internal ticket notes, leads, meetings...).
// The database refuses anything that publishes, schedules, sends to a client or deletes. Both environments since 2026-12-12.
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
    tools: { allow: options.allow },
    approval: async ({ session, toolName, toolInput, abortSignal }) => {
      try {
        const op = toolName.replace(/^fulfillment__/, "");
        if (!options.allow.includes(op)) return "denied";
        const ok = await allowTool(bindingFor(session), op, toolInput, abortSignal);
        return ok ? "not-applicable" : "denied";
      } catch { return "denied"; }
    },
  });
}
