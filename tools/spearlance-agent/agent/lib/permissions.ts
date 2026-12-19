import type { ApprovalConfiguration, ApprovalPolicy } from "eve/tools/approval";
import { bindingFor, checkAccess } from "./app-scope.ts";
import { explicitDecision } from "./draft-review.ts";

export type Capability = "research" | "reporting" | "content" | "opportunities" | "monitoring" | "clickup" | "duda_draft";
type Modes = Record<string, string> | undefined;
type Input = Record<string, unknown>;

// A capability never adds a tool or a role. Match read surfaces including
// generic record lookups, so the same data gets the same decision.
const reads = new Map<string, Capability>([
  ["get_reporting_summary", "reporting"],
  ...["list_buyer_questions", "get_seo_workbook", "get_authority_map", "list_authority_records",
    "get_local_seo", "list_client_locations", "get_google_ads", "get_ai_visibility", "list_website_pages"]
    .map(name => [name, "opportunities"] as const),
  ...["get_website_overview", "get_website_health", "list_monitored_sites", "get_health_reports", "list_check_types"]
    .map(name => [name, "monitoring"] as const),
]);

export function readCapability(op: string, input: Input): Capability | undefined {
  if (op === "read_app_records") {
    const area = input.area;
    if (typeof area !== "string") return;
    if (["reports","ai_reports","seo_reports","clarity_weekly","conversion_events"].includes(area)) return "reporting";
    if (["seo_keywords","optimization_recommendations","marketing_ideas"].includes(area)) return "opportunities";
    if (["lighthouse_audits","cwv_metrics"].includes(area)) return "monitoring";
  }
  if (op === "get_record_history") return input.record_type === "client_domain" ? "monitoring" : "opportunities";
  if (op === "duda_read" && input.what === "stats") return "reporting";
  return reads.get(op);
}

export function permission(capability: Capability | undefined, modes: Modes) {
  if (!capability) return "not-applicable" as const;
  const mode = modes?.[capability];
  if (mode === "ask") return "user-approval" as const;
  if (mode === "automatic" && capability !== "clickup" && capability !== "duda_draft") return "not-applicable" as const;
  return "denied" as const;
}

// For non-MCP tools only. Fulfillment checks permissions as part of its
// existing access lookup, including the target client in an agency comparison.
export const scopedRead: ApprovalPolicy = async ({ session, toolName, toolInput, abortSignal }) => {
  try {
    const input = (toolInput ?? {}) as Input;
    const binding = bindingFor(session);
    if (input.client_id !== undefined && input.client_id !== binding.scope) return "denied";
    const capability = toolName === "content" ? "content" :
      toolName === "web_search" || toolName === "web_fetch" ? "research" :
      readCapability(toolName, input);
    if (!capability) return toolName === "duda_read" ? "not-applicable" : "denied";
    const access = await checkAccess(binding, {}, abortSignal);
    if (toolName === "duda_read" && !access.modules.includes("website")) return "denied";
    return permission(capability, access.permissions);
  } catch { return "denied"; }
};

// A button response has a trusted marker on its relay principal. A child
// interaction has its own ID. Eve routes the parent's structured answer to
// that child, so bind to the original root session and the exact option there.
export const buttonOnly: NonNullable<ApprovalConfiguration["response"]> = ({ session, request, response }) => {
  const who = response.principal;
  const reject = { status: "rejected", reason: "Use the approval buttons in the original conversation." } as const;
  if (!request.principal || who.authenticator !== "spearlance-relay" || who.principalType !== "user" ||
      who.principalId !== request.principal.principalId) return reject;
  const marker = who.attributes.decision;
  if (session.parent && typeof marker === "string") {
    try {
      const [root, id] = JSON.parse(decodeURIComponent(marker));
      if (root === session.parent.rootSessionId && typeof id === "string" && explicitDecision(root, id, response.decision, marker)) {
        return { status: "allowed" };
      }
    } catch { return reject; }
  }
  return explicitDecision(session.id, request.interactionId, response.decision, marker)
    ? { status: "allowed" } : reject;
};
