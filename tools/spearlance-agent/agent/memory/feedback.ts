import { defineMemory } from "eve/memory";
import { feedbackMemory } from "../lib/feedback-memory";

export default defineMemory({
  description:
    "Feedback Spearlance staff have approved: corrections, approved writing examples, rejected approaches and preferences.",
  provider: feedbackMemory({ keyEnv: "SLOS_ORCHESTRATOR_KEY", canPropose: true, recordConversation: true }),
  // One shared agency partition. Client isolation is enforced by the Fulfillment API, per key.
  scope: "spearlance-agency",
  namespace: "spearlance-feedback",
});
