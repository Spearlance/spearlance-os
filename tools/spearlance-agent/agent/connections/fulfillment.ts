import { fulfillmentConnection, isProduction, READ_TOOLS, TASK_COORDINATION_TOOLS, APP_WRITE_TOOLS, APP_APPROVAL_TOOLS } from "../lib/fulfillment";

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
    // Its own recorded conversations and approved feedback.
    "list_agent_conversations",
    "get_agent_conversation",
    "search_agent_messages",
    "list_agent_feedback",
    // Draft writes and approval requests: both environments (production approved 2026-12-12).
    ...APP_WRITE_TOOLS,
    ...APP_APPROVAL_TOOLS,
    // Task creation stays Dev only: production has no ClickUp mapping or worker yet, and switching it on is its own approval.
    ...(isProduction() ? [] : TASK_COORDINATION_TOOLS),
  ],
  description:
    "SpearlanceOS Fulfillment: the source of truth for clients, their active service modules, pages, buyer questions, SEO workbook, authority, website health, local SEO, ads and AI visibility summaries, tasks, routines and approvals.",
});
