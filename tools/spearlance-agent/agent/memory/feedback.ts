import { defineMemory } from "eve/memory";
import { feedbackMemory } from "../lib/feedback-memory";

export default defineMemory({
  description:
    "Client continuity. Earlier discussions are unverified background. Only reviewed feedback sets preferences.",
  provider: feedbackMemory({ keyEnv: "SLOS_ORCHESTRATOR_KEY", canPropose: true, recordConversation: true }),
  scope: ({ session }) => session.auth.initiator?.principalId ?? null,
  namespace: "spearlance-feedback",
  // Append, never hide. When the client scope or the approved feedback changes mid-conversation,
  // the default ("hide") removes the earlier note from the history. Claude ties its saved reasoning
  // to everything before it, so that edit makes the next request fail with
  // "Invalid signature in thinking block ... bound to a different conversation".
  supersede: "append",
});
