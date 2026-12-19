import { fulfillmentConnection, isProduction, READ_TOOLS, TASK_COORDINATION_TOOLS, APP_WRITE_TOOLS, APP_APPROVAL_TOOLS, LOCAL_SEO_TOOLS } from "../lib/fulfillment";

// The orchestrator reads everything its key is assigned, and coordinates tasks.
// It does not record fulfillment work or QA results itself: making belongs to a
// maker identity and verifying to the QA identity.
//
// Task coordination on production additionally requires TASK_TOOLS=on.
export default fulfillmentConnection({
  keyEnv: "SLOS_ORCHESTRATOR_KEY",
  allow: [
    ...READ_TOOLS,
    // Current-session replay belongs to the staff relay. Approved feedback
    // arrives through the memory provider, outside model-controlled calls.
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
