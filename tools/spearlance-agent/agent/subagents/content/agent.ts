import { defineAgent } from "eve";
import { trialPolicyWithSettings } from "../../lib/operating-policy";
import { modelFor } from "../../lib/model";

export default defineAgent({
  // No shell or file tools: this agent works through its connections and the tools in tools/.
  defaultTools: false,
  approval: trialPolicyWithSettings,
  description:
    "Writes blogs, website copy and emails for one client from the client's Fulfillment record and Spearlance's skills. Give it the client ID, the task, the audience and any constraints in one message.",
  model: modelFor("content", "claude-sonnet-5-5"),
});
