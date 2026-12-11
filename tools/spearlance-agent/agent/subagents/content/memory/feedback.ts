import { defineMemory } from "eve/memory";
import { feedbackMemory } from "../../../lib/feedback-memory";

// Same store and partition as the orchestrator, read only: the writer applies
// approved feedback but cannot add to it.
export default defineMemory({
  description: "Approved Spearlance feedback to apply to this writing task.",
  provider: feedbackMemory({ canSave: false }),
  scope: "spearlance-agency",
  namespace: "spearlance-feedback",
});
