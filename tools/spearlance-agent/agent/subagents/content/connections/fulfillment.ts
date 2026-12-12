import { APP_WRITE_TOOLS, fulfillmentConnection, isProduction, READ_TOOLS } from "../../../lib/fulfillment";

// The maker identity. It can record its own work; it cannot record a QA result.
export default fulfillmentConnection({
  keyEnv: "SLOS_MAKER_KEY",
  allow: [...READ_TOOLS, "upsert_keyword", "record_execution", "submit_for_qa", ...(isProduction() ? [] : APP_WRITE_TOOLS)],
  description:
    "SpearlanceOS Fulfillment: read client context, pages, buyer questions and the SEO workbook, and record the work you did.",
});
