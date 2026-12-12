// Read-only Duda access for the orchestrator, through its own client assignments.
import { dudaReadTool } from "../lib/duda";

export default dudaReadTool("SLOS_ORCHESTRATOR_KEY");
