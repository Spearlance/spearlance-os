import { fulfillmentConnection, READ_TOOLS } from "../lib/fulfillment";

// The orchestrator reads. It does not write fulfillment records itself:
// writing belongs to the maker subagent and verifying to the QA subagent.
export default fulfillmentConnection({
  keyEnv: "SLOS_ORCHESTRATOR_KEY",
  // The orchestrator also reads its own recorded conversations and approved feedback.
  allow: [...READ_TOOLS, "list_agent_conversations", "get_agent_conversation", "search_agent_messages", "list_agent_feedback"],
  description:
    "SpearlanceOS Fulfillment (Dev): the source of truth for clients, their active service modules, pages, buyer questions, SEO workbook, tasks and routines. Read only.",
});
