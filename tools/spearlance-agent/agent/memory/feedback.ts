import { defineMemory } from "eve/memory";
import { feedbackMemory } from "../lib/feedback-memory";

export default defineMemory({
  description:
    "Feedback Spearlance staff have approved: corrections, approved writing examples, rejected approaches and preferences.",
  provider: feedbackMemory({ canSave: true }),
  // One shared agency partition for the proof of concept.
  scope: "spearlance-agency",
  namespace: "spearlance-feedback",
});
