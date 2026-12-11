import { fulfillmentConnection, READ_TOOLS } from "../lib/fulfillment";

// The orchestrator reads. It does not write fulfillment records itself:
// writing belongs to the maker subagent and verifying to the QA subagent.
export default fulfillmentConnection({
  keyEnv: "SLOS_ORCHESTRATOR_KEY",
  allow: READ_TOOLS,
  description:
    "SpearlanceOS Fulfillment (Dev): the source of truth for clients, their active service modules, pages, buyer questions, SEO workbook, tasks and routines. Read only.",
});
