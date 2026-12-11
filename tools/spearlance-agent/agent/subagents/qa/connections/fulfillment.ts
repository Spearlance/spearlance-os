import { fulfillmentConnection, READ_TOOLS } from "../../../lib/fulfillment";

// The verifier identity: a different Fulfillment account from the maker.
// The Fulfillment API itself refuses a QA result from the account that did the work.
export default fulfillmentConnection({
  keyEnv: "SLOS_VERIFIER_KEY",
  allow: [...READ_TOOLS, "record_qa_result"],
  description:
    "SpearlanceOS Fulfillment (Dev): read client context and records to check work against, and record a QA result.",
});
