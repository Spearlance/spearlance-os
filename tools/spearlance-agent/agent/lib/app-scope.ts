import type { SessionContext } from "eve/context";
import { CLIENT_ID } from "./client-match.ts";
import { fulfillmentTarget } from "./environment.ts";

export type Binding = { user: string; scope: string; session: string };
type Check = { allowed: true; modules: string[]; client_name: string | null; permissions?: Record<string, string> };
type Target = { task?: string; qa?: string; receipt?: string; client?: string };

export function principal(user: string, scope: string) {
  if (!CLIENT_ID.test(user) || (scope !== "agency" && !CLIENT_ID.test(scope))) throw new Error("Invalid account");
  return "app:" + user + ":" + scope;
}

// Runtime identity comes from channel authentication, including on local
// subagents. Never take the parent client from a model-generated brief.
export function bindingFor(session: Pick<SessionContext["session"], "id" | "parent" | "auth">): Binding {
  const { initiator, current, steeredBy } = session.auth;
  const user = initiator?.attributes.user;
  const scope = initiator?.attributes.scope;
  if (typeof user !== "string" || typeof scope !== "string" || !current ||
      initiator?.principalId !== principal(user, scope) || current.principalId !== initiator.principalId ||
      current.attributes.scope !== scope || current.attributes.user !== user || steeredBy?.length) {
    throw new Error("This action needs a verified account. Start a new chat in SpearlanceOS.");
  }
  return { user, scope, session: session.parent?.rootSessionId ?? session.id };
}

// The model cannot choose a caller, session, account or callback URL.
async function callback(path: "check" | "recall", binding: Binding, target: Target | { query: string }, signal?: AbortSignal): Promise<Response> {
  const token = process.env.POC_BEARER;
  if (!token) throw new Error("Account verification is unavailable");
  return fetch(fulfillmentTarget().apiUrl.replace(/fulfillment-api$/, "agent-chat/" + path), {
    method: "POST", redirect: "error",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ ...target, ...binding }),
    signal: AbortSignal.any([AbortSignal.timeout(5000), ...(signal ? [signal] : [])]),
  });
}

export async function priorMessages(binding: Binding, query: string, signal?: AbortSignal): Promise<unknown> {
  if (binding.scope === "agency") throw new Error("Select a client to recall earlier work.");
  const res = await callback("recall", binding, { query }, signal);
  if (!res.ok) throw new Error("Prior discussion unavailable.");
  return res.json();
}

// Permission and module checks never return the contents of an indirect target.
export async function checkAccess(binding: Binding, target: Target = {}, signal?: AbortSignal): Promise<Check> {
  const result = await callback("check", binding, target, signal);
  const data = result.ok ? await result.json() as Partial<Check> : null;
  if (data?.allowed !== true || !Array.isArray(data.modules)) throw new Error("Account access could not be verified");
  return data as Check;
}

// The HTTP session id is issued by Eve. On the very first turn the relay
// may still be committing the binding when the memory provider starts.
export async function firstAccess(binding: Binding, signal?: AbortSignal): Promise<Check> {
  for (const delay of [0, 100, 300, 700]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    try { return await checkAccess(binding, {}, signal); }
    catch (e) { if (signal?.aborted || delay === 700) throw e; }
  }
  throw new Error("Unbound conversation");
}

const tasks = new Set(["get_task_history", "get_run_status", "check_approval", "record_execution", "submit_for_qa",
  "request_approval", "request_app_approval", "update_client_task", "assign_client_task", "add_task_comment"]);
const globalReads = new Set(["list_task_assignees", "list_check_types"]);
const comparison = new Set(["get_client_context", "get_reporting_summary", "get_client_tasks", "list_website_pages",
  "list_buyer_questions", "get_seo_workbook", "get_authority_map", "get_website_health", "get_local_seo",
  "list_client_locations", "get_google_ads", "get_ai_visibility"]);
const modules: Record<string, string> = {
  get_seo_workbook:"seo", upsert_keyword:"seo", list_buyer_questions:"aeo",
  get_authority_map:"authority", list_authority_records:"authority", get_ai_visibility:"ai_visibility",
  get_google_ads:"google_ads", get_local_seo:"local_seo", save_client_location:"local_seo",
  find_google_listing:"local_seo", sync_google_listing:"local_seo", collect_local_rank_run:"local_seo",
  set_grid_monitor:"local_seo", list_client_locations:"local_seo", list_monitored_sites:"website",
  get_website_health:"website", get_health_reports:"website", get_website_overview:"website",
  list_site_edits:"website", duda_read:"website", duda_edit:"website", duda_screenshot:"website",
};
const scoped = new Set([...comparison, ...Object.keys(modules), "list_app_areas", "read_app_records",
  "write_app_record", "create_client_task", "list_routines", "get_routine_history", "get_record_history"]);
// Area and history RPCs accept multiple kinds of data. Only offer reviewed
// projections. Raw intake, global SOPs and new unknown areas stay unavailable.
const areas = new Map<string, string[]>([
  ...["tasks", "task_comments", "tickets", "ticket_messages", "meetings", "communications",
    "success_logs", "quarterly_goals", "business_model", "brand_guide", "brand_voice", "avatars",
    "mood_boards", "assets", "asset_folders", "social_posts", "social_strategy", "marketing_ideas",
    "marketing_flows", "reports", "daily_action_plans", "quick_links", "bug_reports"].map(k => [k, []] as [string, string[]]),
  ...["site_comments", "site_comment_messages", "lighthouse_audits", "cwv_metrics", "website_builds",
    "website_build_pages", "clarity_weekly", "conversion_events"].map(k => [k, ["website"]] as [string, string[]]),
  ...["blog_posts", "blog_topics", "blog_preferences", "blog_strategy"].map(k => [k, ["seo", "aeo", "website"]] as [string, string[]]),
  ["ai_reports", ["ai_visibility"]], ["seo_reports", ["seo"]], ["seo_keywords", ["seo"]],
  ["optimization_recommendations", ["seo", "website"]],
]);
const historyModules: Record<string, string> = {
  keyword:"seo", keyword_target_page:"seo", technical_seo_issue:"seo", website_page:"website",
  buyer_question:"aeo", maps_listing:"local_seo", client_domain:"website", business_citation:"authority",
  backlink:"authority", media_feature:"authority", expert_details:"authority", expert_image:"authority",
  expert_permission:"authority",
};
const uuid = (x: unknown): x is string => typeof x === "string" && CLIENT_ID.test(x);

export async function allowTool(binding: Binding, op: string, value: unknown, signal?: AbortSignal,
  verify = checkAccess): Promise<boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  const target: Target = {};
  if (binding.scope === "agency") {
    if (op !== "list_clients") {
      if (!comparison.has(op) || !uuid(input.client_id)) return false;
      target.client = input.client_id;
    }
  } else if (tasks.has(op)) {
    if (!uuid(input.task_id)) return false;
    target.task = input.task_id;
    if (op === "submit_for_qa") {
      if (!uuid(input.receipt_id)) return false;
      target.receipt = input.receipt_id;
    }
  } else if (op === "record_qa_result") {
    if (!uuid(input.qa_request_id)) return false;
    target.qa = input.qa_request_id;
  } else if (!globalReads.has(op) && (!scoped.has(op) || binding.scope !== input.client_id)) return false;

  if (input.client_id !== undefined && input.client_id !== (target.client ?? binding.scope)) return false;
  const areaOp = ["read_app_records", "write_app_record", "request_app_approval"].includes(op);
  const required = typeof input.area === "string" ? areas.get(input.area) : undefined;
  if (areaOp && !required) return false;
  if (op === "collect_local_rank_run" && input.repeat !== "none") return false;
  const access = await verify(binding, target, signal);
  if (op === "list_clients") return true;
  if (!access.modules.length || (modules[op] && !access.modules.includes(modules[op]))) return false;
  if (areaOp && required?.length && !required.some(m => access.modules.includes(m))) return false;
  if (op === "get_record_history") {
    const kind = String(input.record_type);
    const module = kind.startsWith("authority_") ? "authority" : historyModules[kind];
    if (!module || !access.modules.includes(module)) return false;
  }
  if (op === "list_website_pages" && !access.modules.some(m => ["seo", "aeo", "website"].includes(m))) return false;
  if (op === "create_client_task" || input.module_key !== undefined) {
    if (typeof input.module_key !== "string" || !access.modules.includes(input.module_key)) return false;
  }
  return true;
}
