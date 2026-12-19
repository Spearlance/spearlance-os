import { defineMemory } from "eve/memory";
import { feedbackMemory } from "../../../lib/feedback-memory";

// Same record as the orchestrator, read only: the writer applies approved
// feedback but cannot propose any, and its working turns are not recorded.
export default defineMemory({
  description: "Approved Spearlance feedback to apply to this writing task.",
  provider: feedbackMemory({ keyEnv: "SLOS_MAKER_KEY", canPropose: false, recordConversation: false }),
  scope: ({ session }) => session.auth.initiator?.principalId ?? null,
  namespace: "spearlance-feedback",
  // Append, never hide. When the client scope or the approved feedback changes mid-conversation,
  // the default ("hide") removes the earlier note from the history. Claude ties its saved reasoning
  // to everything before it, so that edit makes the next request fail with
  // "Invalid signature in thinking block ... bound to a different conversation".
  supersede: "append",
});
