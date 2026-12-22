import { receive } from "./receive.ts";

// This endpoint accepts Instantly's custom header. The service-only RPC verifies
// the per-campaign key digest, feature switch, workspace and campaign binding.
Deno.serve((req: Request) => receive(req, async args => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Missing server configuration");
  const result = await fetch(url + "/rest/v1/rpc/receive_sales_instantly", {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: key, Authorization: "Bearer " + key },
    body: JSON.stringify(args), redirect: "error", signal: AbortSignal.timeout(8000),
  });
  if (!result.ok) throw new Error("Could not record event");
  return await result.json();
}));

