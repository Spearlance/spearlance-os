// Fulfillment operations for expert pitches (module key authority).
//
// Our own agents run the pipeline through these operations (and the MCP tools): they read the pipeline, match an
// expert to an opportunity, draft the pitch, ask for the expert's approval, record that it was submitted and record
// the outcome. Each one calls one typed database function of migration 20261213140000, which holds every rule.
//
// Nothing here calls an outside provider (no Featured.com or any other), schedules anything or sends anything.
// "Submitted" means a person or an agent RECORDS that a pitch was sent; nothing is sent from here.
//
// Rules the database enforces (repeated here only where it saves a round trip):
//   * THE EXPERT approves each pitch on their password-protected page. An agent can never approve, by any path.
//   * Staff (admin or FMM, never an agent) can approve only under a recorded, active standing permission of type
//     quote_without_per_pitch_approval. That operation is PEOPLE ONLY and is not offered as an MCP tool.
//   * A pitch cannot be recorded as submitted unless it is approved, and the approval is for the exact wording:
//     any later change to the wording voids the approval and returns the pitch to awaiting approval.
//   * Withdrawing a pitch is PEOPLE ONLY and is not an MCP tool.
//   * A published placement becomes a media feature (never "verified"; a person verifies it afterwards).
//
// request_pitch_approval also tries to open a task for the pitch through the existing fulfillment_create_task path
// (source type expert_pitch, one task per pitch). That is best effort: it needs the client's verified ClickUp
// mapping, and when there is none the approval request still succeeds and the answer says why no task was made.
// Creating a task only queues an outbox row; no worker has to run for the request to succeed.

import { z } from "https://esm.sh/zod@3.23.8";
import { READ_TOOL, WRITE_TOOL } from "./opsKit.ts";
import type { OpsCaller, OpsFactory, OpsHelpers, OpsTool } from "./opsKit.ts";

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const httpUrl = z.string().trim().max(2000).regex(/^https?:\/\/[^\s]+$/i, "Use a full http or https URL.");
const expected = z.string().datetime({ offset: true });

const PITCH_STAGES = ["matched", "drafting", "awaiting_approval", "approved", "submitted", "selected", "published", "declined", "expired", "withdrawn"] as const;
const OPPORTUNITY_PROVIDERS = ["featured", "manual", "review_mining", "other"] as const;
const OPPORTUNITY_STAGES = ["proposed", "approved", "in_progress", "won", "lost", "dismissed", "discovered", "qualified", "closed"] as const;
const SUBMISSION_CHANNELS = ["featured", "email", "form", "other"] as const;
const OUTCOMES = ["selected", "declined", "expired", "published"] as const;
const COVERAGE = ["expert_quote", "earned_editorial"] as const;

const PEOPLE_ONLY = "This is done by a person, not by an agent account.";

const schemas = {
  list_pitch_pipeline: z.object({
    client_id: uuid,
    provider: z.enum(OPPORTUNITY_PROVIDERS).optional(),
    opportunity_stage: z.enum(OPPORTUNITY_STAGES).optional(),
    entity_id: uuid.optional(),
    opportunity_id: uuid.optional(),
    stages: z.array(z.enum(PITCH_STAGES)).max(10).optional(),
    only_overdue: z.boolean().optional(),
    include_without_pitches: z.boolean().optional(),
  }).strict(),
  get_pitch: z.object({ client_id: uuid, pitch_id: uuid }).strict(),
  propose_expert_match: z.object({
    client_id: uuid,
    opportunity_id: uuid,
    entity_id: uuid,
    match_score: z.number().int().min(0).max(100).optional(),
    match_rationale: z.string().trim().max(2000).optional(),
  }).strict(),
  save_pitch_draft: z.object({
    client_id: uuid,
    pitch_id: uuid,
    draft_text: z.string().trim().min(1).max(10000),
    expected_updated_at: expected.optional(),
    knowledge_item_ids: z.array(uuid).max(50).optional(),
  }).strict(),
  request_pitch_approval: z.object({ client_id: uuid, pitch_id: uuid, expected_updated_at: expected.optional() }).strict(),
  record_pitch_submission: z.object({
    client_id: uuid,
    pitch_id: uuid,
    submission_channel: z.enum(SUBMISSION_CHANNELS),
    provider_submission_id: z.string().trim().min(1).max(200).optional(),
    submitted_at: expected.optional(),
  }).strict(),
  record_pitch_outcome: z.object({
    client_id: uuid,
    pitch_id: uuid,
    outcome: z.enum(OUTCOMES),
    placement_url: httpUrl.optional(),
    published_date: isoDate.optional(),
    coverage_type: z.enum(COVERAGE).optional(),
    note: z.string().trim().max(2000).optional(),
  }).strict(),
  get_authority_building_summary: z.object({ client_id: uuid, from: isoDate.optional(), to: isoDate.optional() }).strict(),

  // PEOPLE ONLY. Not offered as MCP tools; refused for agent accounts here and again in the database.
  approve_pitch_under_permission: z.object({ client_id: uuid, pitch_id: uuid, expected_updated_at: expected.optional() }).strict(),
  withdraw_pitch: z.object({ client_id: uuid, pitch_id: uuid, reason: z.string().trim().max(2000).optional() }).strict(),
};

type In<K extends keyof typeof schemas> = z.infer<(typeof schemas)[K]>;
type Row = Record<string, unknown>;

export const pitchOps: OpsFactory = (h: OpsHelpers) => {
  const authority = (caller: OpsCaller, clientId: string) => h.requireModule(caller, clientId, "authority");
  // The client check comes first so an agent learns nothing about a client it does not hold.
  async function peopleOnly(caller: OpsCaller, clientId: string): Promise<void> {
    await h.assertClientAccess(caller, clientId);
    if (caller.role === "agent") h.fail("FORBIDDEN", PEOPLE_ONLY);
    await h.requireModule(caller, clientId, "authority");
  }

  async function pipeline(caller: OpsCaller, clientId: string, filters: Record<string, unknown>) {
    return await h.call(caller, "fulfillment_pitch_pipeline", { _client_id: clientId, _filters: filters });
  }

  // Opens the one task for a pitch that is waiting for approval. Best effort: see the file header.
  async function openApprovalTask(caller: OpsCaller, clientId: string, pitch: Row): Promise<Row> {
    const pitchId = String(pitch.id);
    const expert = String(pitch.expert_name ?? "the expert");
    const outlet = String(pitch.outlet ?? pitch.opportunity_title ?? "an opportunity");
    try {
      const created = await h.call(caller, "fulfillment_create_task", {
        _client_id: clientId,
        _module_key: "authority",
        _title: `Waiting for ${expert} to approve a pitch to ${outlet}`.slice(0, 300),
        _acceptance_criteria: "The expert has approved or declined this pitch on their approvals page. Nothing is submitted until they approve.",
        _dedupe_key: `expert-pitch-approval:${pitchId}`,
        _description: `A pitch for ${expert} to ${outlet} is waiting for the expert's approval. The wording is on their approvals page, not in this task.`,
        _source_type: "expert_pitch",
        _source_id: pitchId,
        _risk_level: "standard",
        _action_scope: null,
      });
      const task = (created.task ?? {}) as Row;
      if (typeof task.id === "string") {
        await h.call(caller, "fulfillment_link_pitch_task", { _client_id: clientId, _pitch_id: pitchId, _task_ref_id: task.id });
      }
      return { created: created.duplicate !== true, task_id: task.id ?? null };
    } catch (e) {
      const code = (e as { code?: string }).code ?? "ERROR";
      return { created: false, task_id: null, reason: code === "MAPPING_MISSING" ? "no verified ClickUp mapping for this client or module" : `task could not be created (${code})` };
    }
  }

  const handlers = {
    async list_pitch_pipeline(caller: OpsCaller, i: In<"list_pitch_pipeline">) {
      await authority(caller, i.client_id);
      const { client_id: _c, ...filters } = i;
      return await pipeline(caller, i.client_id, filters);
    },

    async get_pitch(caller: OpsCaller, i: In<"get_pitch">) {
      await authority(caller, i.client_id);
      const out = await pipeline(caller, i.client_id, { pitch_id: i.pitch_id });
      const opps = Array.isArray(out.opportunities) ? (out.opportunities as Row[]) : [];
      const opp = opps[0] ?? null;
      const pitches = opp && Array.isArray(opp.pitches) ? (opp.pitches as Row[]) : [];
      const pitch = pitches[0] ?? null;
      if (!opp || !pitch) h.fail("INVALID_INPUT", "The pitch was not found for this client.");
      const { pitches: _p, ...opportunity } = opp as Row;
      return { pitch, opportunity };
    },

    async propose_expert_match(caller: OpsCaller, i: In<"propose_expert_match">) {
      await authority(caller, i.client_id);
      return await h.call(caller, "fulfillment_propose_expert_match", {
        _client_id: i.client_id, _opportunity_id: i.opportunity_id, _entity_id: i.entity_id,
        _match_score: i.match_score ?? null, _match_rationale: i.match_rationale ?? null,
      });
    },

    async save_pitch_draft(caller: OpsCaller, i: In<"save_pitch_draft">) {
      await authority(caller, i.client_id);
      return await h.call(caller, "fulfillment_save_pitch_draft", {
        _client_id: i.client_id, _pitch_id: i.pitch_id, _draft_text: i.draft_text, _expected_updated_at: i.expected_updated_at ?? null,
        _knowledge_item_ids: i.knowledge_item_ids ?? null,
      });
    },

    async request_pitch_approval(caller: OpsCaller, i: In<"request_pitch_approval">) {
      await authority(caller, i.client_id);
      const out = await h.call(caller, "fulfillment_request_pitch_approval", {
        _client_id: i.client_id, _pitch_id: i.pitch_id, _expected_updated_at: i.expected_updated_at ?? null,
      });
      const pitch = (out.pitch ?? {}) as Row;
      const task = await openApprovalTask(caller, i.client_id, pitch);
      return { ...out, task };
    },

    async record_pitch_submission(caller: OpsCaller, i: In<"record_pitch_submission">) {
      await authority(caller, i.client_id);
      return await h.call(caller, "fulfillment_record_pitch_submission", {
        _client_id: i.client_id, _pitch_id: i.pitch_id, _submission_channel: i.submission_channel,
        _provider_submission_id: i.provider_submission_id ?? null, _submitted_at: i.submitted_at ?? null,
      });
    },

    async record_pitch_outcome(caller: OpsCaller, i: In<"record_pitch_outcome">) {
      await authority(caller, i.client_id);
      return await h.call(caller, "fulfillment_record_pitch_outcome", {
        _client_id: i.client_id, _pitch_id: i.pitch_id, _outcome: i.outcome, _placement_url: i.placement_url ?? null,
        _published_date: i.published_date ?? null, _coverage_type: i.coverage_type ?? null, _note: i.note ?? null,
      });
    },

    async get_authority_building_summary(caller: OpsCaller, i: In<"get_authority_building_summary">) {
      await authority(caller, i.client_id);
      return await h.call(caller, "fulfillment_authority_building_summary", { _client_id: i.client_id, _from: i.from ?? null, _to: i.to ?? null });
    },

    // PEOPLE ONLY. The database refuses agents again.
    async approve_pitch_under_permission(caller: OpsCaller, i: In<"approve_pitch_under_permission">) {
      await peopleOnly(caller, i.client_id);
      return await h.call(caller, "fulfillment_approve_pitch_under_permission", {
        _client_id: i.client_id, _pitch_id: i.pitch_id, _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async withdraw_pitch(caller: OpsCaller, i: In<"withdraw_pitch">) {
      await peopleOnly(caller, i.client_id);
      return await h.call(caller, "fulfillment_withdraw_pitch", { _client_id: i.client_id, _pitch_id: i.pitch_id, _reason: i.reason ?? null });
    },
  };

  // -------------------------------------------------------------------------
  // Tool definitions (what an agent sees). approve_pitch_under_permission and withdraw_pitch are people only
  // and are not listed.
  // -------------------------------------------------------------------------
  const clientIdProp = { type: "string", format: "uuid", description: "Client id from list_clients." };
  const idProp = (description: string) => ({ type: "string", format: "uuid", description });
  const expectedProp = { type: "string", format: "date-time", description: "The updated_at you read. The call is refused with CONFLICT if the pitch changed since." };
  const NEVER_APPROVE = " You can never approve a pitch: the expert approves on their approvals page.";

  const tools: OpsTool[] = [
    {
      name: "list_pitch_pipeline",
      description: "The authority pitch pipeline for a client: opportunities with their pitches (expert name, stage, match score, wording, approval evidence, deadline, days_until_deadline, is_overdue, standing_permission_active) and counts_by_stage. An unsubmitted pitch past its deadline reads is_overdue; its stage is never changed automatically. Filter by provider, opportunity_stage, entity_id, opportunity_id, stages or only_overdue. Includes internal_notes (the expert never sees them). Read-only. Needs an active Authority module.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          provider: { type: "string", enum: [...OPPORTUNITY_PROVIDERS] },
          opportunity_stage: { type: "string", enum: [...OPPORTUNITY_STAGES] },
          entity_id: idProp("Only pitches of this expert."),
          opportunity_id: idProp("Only this opportunity."),
          stages: { type: "array", maxItems: 10, items: { type: "string", enum: [...PITCH_STAGES] }, description: "Only pitches in these stages." },
          only_overdue: { type: "boolean", description: "Only unsubmitted pitches whose deadline has passed." },
          include_without_pitches: { type: "boolean", description: "Also list media opportunities that have no pitch yet (default true; ignored when another filter is given)." },
        },
        required: ["client_id"],
        additionalProperties: false,
      },
    },
    {
      name: "get_pitch",
      description: "ONE pitch with its opportunity: wording, the expert's own notes, approval evidence (who, when, how), submission, outcome, placement and linked media feature. Read-only.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: { client_id: clientIdProp, pitch_id: idProp("The pitch id, from list_pitch_pipeline.") },
        required: ["client_id", "pitch_id"],
        additionalProperties: false,
      },
    },
    {
      name: "propose_expert_match",
      description: "Match ONE expert to ONE opportunity: creates a pitch in stage 'matched' (the same pair again updates the score and the reason while the pitch is not yet approved). match_rationale is the reason we thought of this expert and IS SHOWN TO THE EXPERT; match_score (0 to 100) is for staff only. Refused for a closed or dismissed opportunity, for the business entity and for a former expert." + NEVER_APPROVE,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          opportunity_id: idProp("From list_authority_records (opportunities) or upsert_authority_opportunity."),
          entity_id: idProp("The expert's entity id, from list_experts."),
          match_score: { type: "integer", minimum: 0, maximum: 100, description: "Staff only; never shown to the expert." },
          match_rationale: { type: "string", maxLength: 2000, description: "Why we thought of this expert. Shown to the expert." },
        },
        required: ["client_id", "opportunity_id", "entity_id"],
        additionalProperties: false,
      },
    },
    {
      name: "save_pitch_draft",
      description: "Save the wording of the pitch or quote prepared for the expert (1 to 10,000 characters). The first draft moves matched to drafting. Changing the wording of an APPROVED pitch voids the approval and sends it back to awaiting approval (the expert must approve the new wording). The wording cannot change once submitted. You can also say which knowledge statements the wording relies on (knowledge_item_ids); the pitch then reports how many of them are not yet confirmed by both the team and the expert." + NEVER_APPROVE,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: { client_id: clientIdProp, pitch_id: idProp("The pitch id."), draft_text: { type: "string", minLength: 1, maxLength: 10000 }, expected_updated_at: expectedProp,
          knowledge_item_ids: { type: "array", maxItems: 50, items: { type: "string", format: "uuid" }, description: "The knowledge statements (from list_expert_knowledge) this wording relies on. Omit to keep the list; an empty list clears it. Prefer statements with is_usable true: the pitch reports unverified_knowledge_count for the ones that are not confirmed by both the team and the expert." } },
        required: ["client_id", "pitch_id", "draft_text"],
        additionalProperties: false,
      },
    },
    {
      name: "request_pitch_approval",
      description: "Ask the expert to approve the pitch (drafting to awaiting approval; it needs a saved draft). It then appears on the expert's approvals page. Also opens one task for the pitch when the client has a verified ClickUp mapping (the answer says if not). Asking again changes nothing." + NEVER_APPROVE,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: { client_id: clientIdProp, pitch_id: idProp("The pitch id."), expected_updated_at: expectedProp },
        required: ["client_id", "pitch_id"],
        additionalProperties: false,
      },
    },
    {
      name: "record_pitch_submission",
      description: "Record that an APPROVED pitch was submitted to the outlet (you or a person sent it; this tool sends nothing). Refused with APPROVAL_REQUIRED unless the expert approved exactly the current wording (and, for an approval under a standing permission, the permission is still active). Give the channel and the provider's submission id if there is one." + NEVER_APPROVE,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          pitch_id: idProp("The pitch id."),
          submission_channel: { type: "string", enum: [...SUBMISSION_CHANNELS] },
          provider_submission_id: { type: "string", maxLength: 200 },
          submitted_at: { type: "string", format: "date-time", description: "When it was sent. Defaults to now." },
        },
        required: ["client_id", "pitch_id", "submission_channel"],
        additionalProperties: false,
      },
    },
    {
      name: "record_pitch_outcome",
      description: "Record what happened to a submitted pitch: selected, declined (by the outlet), expired, then published (only after selected; needs placement_url). Publishing creates or links ONE media feature for the placement (coverage expert_quote or earned_editorial, status provider_reported, never verified: a person verifies it) and moves the opportunity to won. Recording the same outcome again changes nothing.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          pitch_id: idProp("The pitch id."),
          outcome: { type: "string", enum: [...OUTCOMES] },
          placement_url: { type: "string", maxLength: 2000, description: "Required for published: the address of the piece." },
          published_date: { type: "string", format: "date" },
          coverage_type: { type: "string", enum: [...COVERAGE], default: "expert_quote" },
          note: { type: "string", maxLength: 2000, description: "For declined: the outlet's reason, if known." },
        },
        required: ["client_id", "pitch_id", "outcome"],
        additionalProperties: false,
      },
    },
    {
      name: "get_authority_building_summary",
      description: "Simple counts for a date range (default the last 90 days), worked out from the records when you ask: opportunities recorded, pitches by stage, approvals (by the expert, and under a standing permission), submissions, selection rate, placements and how many placements a person has verified, plus overdue and waiting-for-expert right now. Read-only.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: { client_id: clientIdProp, from: { type: "string", format: "date" }, to: { type: "string", format: "date" } },
        required: ["client_id"],
        additionalProperties: false,
      },
    },
  ];

  return { schemas, handlers, tools };
};
