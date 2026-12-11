import { defineMcpClientConnection } from "eve/connections";

// Dev project only. The proof of concept must never reach production, so the
// URL is checked against the Dev project ref before any request is made.
const DEV_PROJECT_REF = "zlljsdaxsggkasvympku";

export const READ_TOOLS = [
  "list_clients",
  "get_client_context",
  "list_website_pages",
  "list_buyer_questions",
  "get_client_tasks",
  "get_run_status",
  "get_seo_workbook",
  "list_routines",
];

/**
 * One Fulfillment MCP connection for one agent identity.
 *
 * Each identity (orchestrator, maker, verifier) has its own `slos_` key, so the
 * Fulfillment API sees distinct accounts and keeps its maker/verifier rule.
 * The key is read from the environment at connect time and never reaches the
 * model or the session state.
 */
export function fulfillmentConnection(options: {
  keyEnv: string;
  allow: string[];
  description: string;
}) {
  const url =
    process.env.SLOS_MCP_URL ??
    `https://${DEV_PROJECT_REF}.supabase.co/functions/v1/fulfillment-mcp`;
  if (!url.includes(DEV_PROJECT_REF)) {
    throw new Error("Fulfillment connection refused: this agent is Dev only.");
  }
  return defineMcpClientConnection({
    url,
    description: options.description,
    auth: {
      principalType: "app",
      getToken: async () => {
        const token = process.env[options.keyEnv];
        if (!token) throw new Error(`${options.keyEnv} is not set.`);
        return { token };
      },
    },
    tools: { allow: options.allow },
  });
}
