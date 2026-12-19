import { defineAgent } from "eve";
import { trialPolicyWithSettings } from "../../lib/operating-policy";
import { modelFor } from "../../lib/model";

// A different model from the maker, and a different Fulfillment account.
export default defineAgent({
  // No shell or file tools: this agent works through its connections and the tools in tools/.
  defaultTools: false,
  approval: trialPolicyWithSettings,
  description:
    "Independently checks a piece of work against its brief, the client's Fulfillment record and the SEO Doctrine. Give it the brief and the work, not an opinion of the work.",
  model: modelFor("qa", "claude-opus-5-5"),
});
