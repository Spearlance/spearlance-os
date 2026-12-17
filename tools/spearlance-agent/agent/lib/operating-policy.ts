import type { ApprovalPolicy } from "eve/tools/approval";
import { scopedRead } from "./permissions.ts";

// First trial. A tool name must be explicitly reviewed before it can run.
// This policy can deny or require a decision. The connection and the scoped tool still have
// to authorize the user, session, client, task and enabled service.
// Read-only operations, checked against the Dev server's tools/list on 2026-12-11.
// Every one is refused by the Fulfillment API for a client the key is not assigned
// to, and for a module that is not active for that client. A name the server does
// not offer is simply never available.
export const READ_TOOLS = [
  // Clients and their records
  "list_clients",
  // The permanent log of website draft edits made by agents
  "list_site_edits",
  // Individual areas still require the scope and module checks.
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

const permitted = new Set([
  ...READ_TOOLS.map(op => "fulfillment__" + op),
  "content", "qa", "resolve_client", "web_fetch", "web_search",
  "duda_read", "duda_screenshot", "duda_schema",
  // A proposal goes into the review queue. There is no approve operation.
  "feedback__history", "feedback__propose",
]);

export function trialPolicy({ toolName }: { toolName: string }) {
  // Every call waits for a fresh decision. The tool can still refuse it.
  if (toolName === "duda_draft_text" || toolName === "clickup_create_task") return "user-approval" as const;
  return permitted.has(toolName) ? undefined : "denied" as const;
}

// The content specialist is a framework-managed subagent. Gate dispatch
// itself, before passing a brief, independently of the child's tool checks.
export const trialPolicyWithSettings: ApprovalPolicy = ctx =>
  ctx.toolName === "content" ? scopedRead(ctx) : trialPolicy(ctx);
