// App-wide write: create or edit ONE record in ONE area of SpearlanceOS for ONE
// client, beyond the Fulfillment records. Drafts and internal records only.
//
// The database function holds the rules (ff_app_write_rules): which areas, which
// fields, which values. Anything that publishes, sends to a client or finalises
// is refused there with APPROVAL_REQUIRED and goes through a task and a person's
// approval instead. Every write is recorded in the audit log. No deletes.

import { z } from "https://esm.sh/zod@3.23.8";
import { WRITE_TOOL } from "./opsKit.ts";
import type { OpsCaller, OpsFactory, OpsHelpers, OpsTool } from "./opsKit.ts";

const uuid = z.string().uuid();

const schemas = {
  write_app_record: z.object({
    area: z.string().regex(/^[a-z_]{2,40}$/),
    client_id: uuid,
    values: z.record(z.unknown()).refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= 40, "Give 1 to 40 fields."),
    record_id: uuid.optional(),
    parent_id: uuid.optional(),
  }).strict(),
  request_app_approval: z.object({
    task_id: uuid,
    area: z.string().regex(/^[a-z_]{2,40}$/),
    values: z.record(z.unknown()).refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= 10, "Give 1 to 10 fields."),
    record_id: uuid.optional(),
    parent_id: uuid.optional(),
    expires_in_minutes: z.number().int().min(5).max(10080).default(4320),
  }).strict(),
};
type In<K extends keyof typeof schemas> = z.infer<(typeof schemas)[K]>;

export const appWriteOps: OpsFactory = (h: OpsHelpers) => {
  const handlers = {
    write_app_record: (caller: OpsCaller, i: In<"write_app_record">) =>
      h.call(caller, "fulfillment_write_app_record", {
        _area: i.area, _client_id: i.client_id, _values: i.values, _record_id: i.record_id ?? null, _parent_id: i.parent_id ?? null,
      }),
    request_app_approval: (caller: OpsCaller, i: In<"request_app_approval">) =>
      h.call(caller, "fulfillment_request_app_approval", {
        _task_ref_id: i.task_id, _area: i.area, _values: i.values, _record_id: i.record_id ?? null, _parent_id: i.parent_id ?? null,
        _expires_in_minutes: i.expires_in_minutes,
      }),
  };

  const tools: OpsTool[] = [
    {
      name: "write_app_record",
      description: "Create or edit one record in SpearlanceOS for a client, outside the Fulfillment records. Without record_id it creates; with record_id it changes only the fields you give. Areas: blog_posts (drafts only), blog_topics, blog_preferences, ticket_messages (always an internal note the client does not see; parent_id is the ticket), tickets (priority, category, tags, owner), form_submissions (status, notes), leads (status, urgency, next action, notes), meetings, communications (a manual log entry), success_logs, quarterly_goals, marketing_ideas, social_posts (draft or pending_approval only), website_builds, website_build_pages (parent_id is the build), avatars, brand_voice, business_model, brand_guide, quick_links. It never publishes, schedules, sends to a client or deletes: those are refused with APPROVAL_REQUIRED and need a task and a person's approval. A field that cannot be set is refused with the list of fields that can. Read the record first; give full replacement text for a field, not a fragment.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          area: { type: "string", description: "An area name from list_app_areas." },
          client_id: { type: "string", format: "uuid", description: "Client id from list_clients." },
          values: { type: "object", description: "Field names and their new values, for example {\"title\": \"...\", \"content\": \"...\"}." },
          record_id: { type: "string", format: "uuid", description: "The record to change. Leave out to create a new one." },
          parent_id: { type: "string", format: "uuid", description: "For a new record that belongs to another: the ticket for ticket_messages, the build for website_build_pages." },
        },
        required: ["area", "client_id", "values"],
        additionalProperties: false,
      },
    },
    {
      name: "request_app_approval",
      description: "Ask a person to approve one exact action that write_app_record refuses, on a high-risk task. When the person approves it in SpearlanceOS the change is carried out at that moment, by the system, exactly as requested: you do not carry it out and do not need to come back. Actions: blog_posts {status: 'scheduled', scheduled_for: time} on a draft (task scope publish); social_posts {status: 'approved'} (publish); website_builds {status: 'launched'} (publish); website_build_pages {status: 'approved'} (publish); ticket_messages {body_richtext} with parent_id the ticket, which sends that reply to the client (task scope public_reply); tickets {status} (public_reply). Publish actions need a QA pass on the task first, and the record must not have changed since QA. Asking changes nothing. Check the outcome later with get_run_status on the task: the approval shows approved with executed_at, or rejected with the reason.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          task_id: { type: "string", format: "uuid", description: "The high-risk task this action belongs to." },
          area: { type: "string", description: "blog_posts, social_posts, website_builds, website_build_pages, ticket_messages or tickets." },
          values: { type: "object", description: "Exactly the fields the action sets." },
          record_id: { type: "string", format: "uuid", description: "The record to change. Not for ticket_messages." },
          parent_id: { type: "string", format: "uuid", description: "For ticket_messages: the ticket." },
          expires_in_minutes: { type: "integer", minimum: 5, maximum: 10080, default: 4320 },
        },
        required: ["task_id", "area", "values"],
        additionalProperties: false,
      },
    },
  ];

  return { schemas, handlers, tools };
};
