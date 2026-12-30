import { fulfillmentConnection, isProduction, READ_TOOLS, TASK_COORDINATION_TOOLS, APP_WRITE_TOOLS, APP_APPROVAL_TOOLS, LOCAL_SEO_TOOLS } from "../lib/fulfillment";

// The orchestrator reads everything its key is assigned, and coordinates tasks.
// It does not record fulfillment work or QA results itself: making belongs to a
// maker identity and verifying to the QA identity.
//
// Production: read only (approved 2026-12-11). Task coordination is offered on Dev
// only until its own production release is approved.
export default fulfillmentConnection({
  keyEnv: "SLOS_ORCHESTRATOR_KEY",
  allow: [
    ...READ_TOOLS,
    "get_opportunity_review",
    // Its own recorded conversations and approved feedback.
    "list_agent_conversations",
    "get_agent_conversation",
    "search_agent_messages",
    "list_agent_feedback",
    // Draft writes and approval requests: both environments (production approved 2026-12-12).
    ...APP_WRITE_TOOLS,
    ...APP_APPROVAL_TOOLS,
    ...LOCAL_SEO_TOOLS,
    // Tasks: always on Dev. In production only when TASK_TOOLS=on is set on the production deployment,
    // which is done once the ClickUp worker, schedule and webhook are live there.
    ...(isProduction() && process.env.TASK_TOOLS !== "on" ? [] : TASK_COORDINATION_TOOLS),
  ],
  description:
    "SpearlanceOS Fulfillment: the source of truth for clients, their active service modules, pages, buyer questions, SEO workbook, authority, website health, local SEO, ads and AI visibility summaries, tasks, routines and approvals.",
});
