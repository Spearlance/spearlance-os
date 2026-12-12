// Which SpearlanceOS environment this deployment talks to.
//
// Dev is the default. Production is used only when SLOS_PROJECT_REF names the
// production project AND this is Vercel's production deployment, so a preview
// or a local run can never reach real client records, whatever its variables say.
const DEV_PROJECT_REF = "zlljsdaxsggkasvympku";
const PROD_PROJECT_REF = "chikljxwgiskyjsnjelf";

export function fulfillmentTarget(): { ref: string; isProduction: boolean; label: string; mcpUrl: string; apiUrl: string } {
  const ref = process.env.SLOS_PROJECT_REF ?? DEV_PROJECT_REF;
  if (ref !== DEV_PROJECT_REF && ref !== PROD_PROJECT_REF) {
    throw new Error("Fulfillment refused: SLOS_PROJECT_REF is not a SpearlanceOS project.");
  }
  const isProduction = ref === PROD_PROJECT_REF;
  if (isProduction && process.env.VERCEL_ENV !== "production") {
    throw new Error("Fulfillment refused: production records are reachable only from the production deployment.");
  }
  const base = `https://${ref}.supabase.co/functions/v1/`;
  const mcpUrl = process.env.SLOS_MCP_URL ?? `${base}fulfillment-mcp`;
  if (mcpUrl !== `${base}fulfillment-mcp`) {
    throw new Error("Fulfillment refused: SLOS_MCP_URL does not belong to this deployment's environment.");
  }
  return { ref, isProduction, label: isProduction ? "production" : "Dev", mcpUrl, apiUrl: `${base}fulfillment-api` };
}
