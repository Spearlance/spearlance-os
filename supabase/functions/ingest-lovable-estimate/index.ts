import { reportingClient } from "../_shared/reporting.ts";
import { receive } from "./estimate.ts";

// This webhook accepts only per-client tokens. Never pass the caller's
// Authorization header through to PostgREST or log a submitted estimate.
Deno.serve((req) => receive(req, async (tokenHash, lead) => {
  const { data, error } = await reportingClient().rpc("import_lovable_estimate", {
    p_token_hash: tokenHash, p_lead: lead,
  });
  if (error) throw new Error("Ingestion unavailable");
  return data;
}));
