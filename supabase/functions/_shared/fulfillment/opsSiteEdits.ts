// Site edit log: the permanent record of website draft edits made by agents.
//
// record_site_edit is called by the agent's own edit tool (plain HTTP with the
// agent's key), once before a change is sent to the site and once after it. It
// is deliberately NOT offered as a model-callable tool: a model must not be able
// to write its own log entries. list_site_edits is the read side, for people
// and agents.
//
// The database function checks the caller, the client and that the site is an
// active site of that client, and the table refuses UPDATE, DELETE and TRUNCATE.

import { z } from "https://esm.sh/zod@3.23.8";
import { READ_TOOL } from "./opsKit.ts";
import type { OpsCaller, OpsFactory, OpsHelpers, OpsTool } from "./opsKit.ts";

const uuid = z.string().uuid();
const siteId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

const schemas = {
  record_site_edit: z.object({
    client_id: uuid,
    site_id: siteId,
    edit_key: uuid,
    phase: z.enum(["intent", "result", "restore"]),
    operation: z.string().regex(/^[a-z_]{2,40}$/),
    summary: z.string().trim().min(3).max(2000),
    outcome: z.enum(["applied", "partial", "failed", "restored"]).optional(),
    page_ref: z.string().trim().max(200).optional(),
    page_path: z.string().trim().max(500).optional(),
    backup_name: z.string().trim().max(200).optional(),
    details: z.record(z.unknown()).optional(),
    session_key: z.string().trim().max(200).optional(),
    environment: z.string().trim().max(40).optional(),
  }).strict(),
  list_site_edits: z.object({
    client_id: uuid,
    site_id: siteId.optional(),
    limit: z.number().int().min(1).max(200).default(50),
    before: z.string().datetime({ offset: true }).optional(),
    with_details: z.boolean().default(false),
  }).strict(),
};
type In<K extends keyof typeof schemas> = z.infer<(typeof schemas)[K]>;

export const siteEditOps: OpsFactory = (h: OpsHelpers) => {
  const handlers = {
    record_site_edit: (caller: OpsCaller, i: In<"record_site_edit">) => {
      if (caller.role === "fmm") h.fail("FORBIDDEN", "Only an agent or an admin records site edits.");
      return h.call(caller, "fulfillment_record_site_edit", {
        _client_id: i.client_id, _site_id: i.site_id, _edit_key: i.edit_key, _phase: i.phase, _operation: i.operation,
        _summary: i.summary, _outcome: i.outcome ?? null, _page_ref: i.page_ref ?? null, _page_path: i.page_path ?? null,
        _backup_name: i.backup_name ?? null, _details: i.details ?? null, _session_key: i.session_key ?? null,
        _environment: i.environment ?? null,
      });
    },
    list_site_edits: (caller: OpsCaller, i: In<"list_site_edits">) =>
      h.call(caller, "fulfillment_list_site_edits", {
        _client_id: i.client_id, _site_id: i.site_id ?? null, _limit: i.limit, _before: i.before ?? null, _with_details: i.with_details,
      }),
  };

  const tools: OpsTool[] = [
    {
      name: "list_site_edits",
      description: "Read the permanent log of website draft edits agents have made for a client, newest first: when, which agent, which site and page, what was done, the backup taken first, and the outcome. An entry of phase 'intent' with no later 'result' for the same edit_key means an edit was started and its result was never recorded. Set with_details for the before and after values (at most 20 entries). Read-only; the log cannot be changed.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: { type: "string", format: "uuid", description: "Client id from list_clients." },
          site_id: { type: "string", maxLength: 64, description: "Only this site." },
          limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
          before: { type: "string", format: "date-time", description: "Only entries older than this time, to page back." },
          with_details: { type: "boolean", default: false },
        },
        required: ["client_id"],
        additionalProperties: false,
      },
    },
  ];

  return { schemas, handlers, tools };
};
