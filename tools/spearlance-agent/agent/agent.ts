import { defineAgent } from "eve";
import { modelFor } from "./lib/model";

// Orchestrator. A direct provider model, not AI Gateway: in local development
// it uses the `/login` credential, in a deployment it needs ANTHROPIC_API_KEY.
export default defineAgent({
  model: modelFor("orchestrator", "claude-sonnet-5-5"),
});
