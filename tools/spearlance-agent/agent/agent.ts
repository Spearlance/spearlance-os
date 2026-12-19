import { defineAgent } from "eve";
import { trialPolicyWithSettings } from "./lib/operating-policy";
import { modelFor } from "./lib/model";

// Orchestrator. A direct provider model, not AI Gateway: in local development
// it uses the `/login` credential, in a deployment it needs ANTHROPIC_API_KEY.
export default defineAgent({
  // No shell or file tools: this agent works through its connections and the tools in tools/.
  defaultTools: false,
  approval: trialPolicyWithSettings,
  // The screenshot tool's headless browser loads files from its own package folder, so it cannot be bundled.
  build: { externalDependencies: ["@sparticuz/chromium", "playwright-core"] },
  model: modelFor("orchestrator", "claude-sonnet-5-5"),
});
