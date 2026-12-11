import { defineMemory } from "eve/memory";
import { feedbackMemory } from "../../../lib/feedback-memory";

// Same record as the orchestrator, read only: the writer applies approved
// feedback but cannot propose any, and its working turns are not recorded.
export default defineMemory({
  description: "Approved Spearlance feedback to apply to this writing task.",
  provider: feedbackMemory({ keyEnv: "SLOS_MAKER_KEY", canPropose: false, recordConversation: false }),
  scope: "spearlance-agency",
  namespace: "spearlance-feedback",
});
