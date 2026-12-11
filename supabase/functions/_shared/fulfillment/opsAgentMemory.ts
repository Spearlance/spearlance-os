// Fulfillment operations for agent memory: conversations, messages and feedback
// (migration 20261214110000).
//
// Not tied to a client module: memory belongs to the agency. Every rule is in
// the database functions; this file only shapes the input and names the tools.
//
// People-only operation (not offered as an agent tool, and refused again in the
// database): decide_agent_feedback. An agent proposes feedback; a person
// approves, rejects or retires it. Only approved feedback is recalled.

import { z } from "https://esm.sh/zod@3.23.8";
import { READ_TOOL, WRITE_TOOL } from "./opsKit.ts";
import type { OpsCaller, OpsFactory, OpsHelpers, OpsTool } from "./opsKit.ts";

const uuid = z.string().uuid();
const sessionKey = z.string().trim().min(8).max(200).regex(/^[A-Za-z0-9._:\-]+$/, "Use letters, digits, dot, colon, dash or underscore.");
const KINDS = ["correction", "approved_example", "rejected_approach", "preference"] as const;
const CHANNELS = ["app", "slack", "terminal", "other"] as const;
const ROLES = ["user", "assistant", "tool", "system"] as const;

const message = z.object({
  key: z.string().trim().min(1).max(200),
  role: z.enum(ROLES),
  content: z.string().max(60000),
  tool_refs: z.array(z.record(z.unknown())).max(50).optional(),
}).strict();

const schemas = {
  record_agent_conversation: z.object({
    session_key: sessionKey,
    channel: z.enum(CHANNELS).optional(),
    title: z.string().trim().min(1).max(200).optional(),
    client_id: uuid.optional(),
    slack_channel_id: z.string().trim().min(1).max(64).optional(),
    slack_thread_ts: z.string().trim().min(1).max(64).optional(),
  }).strict(),
  append_agent_messages: z.object({
    session_key: sessionKey,
    messages: z.array(message).min(1).max(200),
  }).strict(),
  list_agent_conversations: z.object({
    scope: z.enum(["mine", "all"]).default("mine"),
    limit: z.number().int().min(1).max(200).default(50),
  }).strict(),
  get_agent_conversation: z.object({
    session_key: sessionKey,
    after_seq: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(200).default(100),
  }).strict(),
  search_agent_messages: z.object({
    query: z.string().trim().min(2).max(300),
    client_id: uuid.optional(),
    limit: z.number().int().min(1).max(50).default(20),
  }).strict(),
  propose_agent_feedback: z.object({
    kind: z.enum(KINDS),
    text: z.string().trim().min(10).max(4000),
    reason: z.string().trim().min(5).max(1000),
    client_id: uuid.optional(),
    session_key: sessionKey.optional(),
  }).strict(),
  list_agent_feedback: z.object({
    client_id: uuid.optional(),
    state: z.enum(["proposed", "approved", "rejected", "retired"]).default("approved"),
    limit: z.number().int().min(1).max(200).default(50),
    include_agency: z.boolean().default(true),
    all_clients: z.boolean().default(false),
  }).strict(),
  decide_agent_feedback: z.object({
    feedback_id: uuid,
    decision: z.enum(["approve", "reject", "retire"]),
    note: z.string().trim().min(1).max(1000).optional(),
  }).strict(),
};
type In<K extends keyof typeof schemas> = z.infer<(typeof schemas)[K]>;

export const agentMemoryOps: OpsFactory = (h: OpsHelpers) => {
  const handlers = {
    record_agent_conversation: (caller: OpsCaller, i: In<"record_agent_conversation">) =>
      h.call(caller, "fulfillment_record_agent_conversation", {
        _session_key: i.session_key, _channel: i.channel ?? null, _title: i.title ?? null, _client_id: i.client_id ?? null,
        _slack_channel_id: i.slack_channel_id ?? null, _slack_thread_ts: i.slack_thread_ts ?? null,
      }),
    append_agent_messages: (caller: OpsCaller, i: In<"append_agent_messages">) =>
      h.call(caller, "fulfillment_append_agent_messages", { _session_key: i.session_key, _messages: i.messages }),
    list_agent_conversations: (caller: OpsCaller, i: In<"list_agent_conversations">) =>
      h.call(caller, "fulfillment_list_agent_conversations", { _scope: i.scope, _limit: i.limit }),
    get_agent_conversation: (caller: OpsCaller, i: In<"get_agent_conversation">) =>
      h.call(caller, "fulfillment_get_agent_conversation", { _session_key: i.session_key, _after_seq: i.after_seq, _limit: i.limit }),
    search_agent_messages: (caller: OpsCaller, i: In<"search_agent_messages">) =>
      h.call(caller, "fulfillment_search_agent_messages", { _query: i.query, _client_id: i.client_id ?? null, _limit: i.limit }),
    propose_agent_feedback: (caller: OpsCaller, i: In<"propose_agent_feedback">) =>
      h.call(caller, "fulfillment_propose_agent_feedback", {
        _kind: i.kind, _text: i.text, _reason: i.reason, _client_id: i.client_id ?? null, _session_key: i.session_key ?? null,
      }),
    list_agent_feedback: (caller: OpsCaller, i: In<"list_agent_feedback">) =>
      h.call(caller, "fulfillment_list_agent_feedback", {
        _client_id: i.client_id ?? null, _state: i.state, _limit: i.limit, _include_agency: i.include_agency, _all_clients: i.all_clients,
      }),
    decide_agent_feedback: (caller: OpsCaller, i: In<"decide_agent_feedback">) => {
      if (caller.role === "agent") h.fail("FORBIDDEN", "Only a person on the Spearlance team can decide agent feedback.");
      return h.call(caller, "fulfillment_decide_agent_feedback", { _feedback_id: i.feedback_id, _decision: i.decision, _note: i.note ?? null });
    },
  };

  const sessionProp = { type: "string", minLength: 8, maxLength: 200, description: "The agent session id this conversation belongs to." };
  const clientProp = { type: "string", format: "uuid", description: "Client id from list_clients." };
  const tools: OpsTool[] = [
    {
      name: "list_agent_conversations",
      description: "List earlier conversations this agent recorded, newest first: session key, title, client, message count and last message time.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: { scope: { type: "string", enum: ["mine", "all"], default: "mine" }, limit: { type: "integer", minimum: 1, maximum: 200, default: 50 } },
        additionalProperties: false,
      },
    },
    {
      name: "get_agent_conversation",
      description: "Read the messages of one earlier conversation, oldest first. Use after_seq to continue from a position.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          session_key: sessionProp,
          after_seq: { type: "integer", minimum: 0, default: 0 },
          limit: { type: "integer", minimum: 1, maximum: 200, default: 100 },
        },
        required: ["session_key"],
        additionalProperties: false,
      },
    },
    {
      name: "search_agent_messages",
      description: "Search the text of earlier conversations for words or a quoted phrase. Returns matching excerpts with their session key and position. Use this when someone refers to something discussed before.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", minLength: 2, maxLength: 300 },
          client_id: { ...clientProp, description: "Only conversations tagged with this client." },
          limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
    {
      name: "list_agent_feedback",
      description: "List feedback the Spearlance team has approved: corrections, approved examples, rejected approaches and preferences. With a client_id it returns that client's feedback plus agency-wide feedback. state 'proposed' lists this agent's own proposals still waiting for a person.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientProp,
          state: { type: "string", enum: ["approved", "proposed"], default: "approved" },
          limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
          include_agency: { type: "boolean", default: true },
        },
        additionalProperties: false,
      },
    },
    {
      name: "propose_agent_feedback",
      description: "Propose feedback a person has given, so future work applies it. It is stored as 'proposed' and has no effect until a person approves it in SpearlanceOS. Never use this to change a governing skill or agency policy.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: [...KINDS] },
          text: { type: "string", minLength: 10, maxLength: 4000 },
          reason: { type: "string", minLength: 5, maxLength: 1000, description: "Why the person gave this feedback, in their words where possible." },
          client_id: { ...clientProp, description: "The client the feedback is about. Leave out for agency-wide feedback." },
          session_key: sessionProp,
        },
        required: ["kind", "text", "reason"],
        additionalProperties: false,
      },
    },
    {
      name: "record_agent_conversation",
      description: "Create or update the record of an agent conversation: its title, client or Slack thread.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          session_key: sessionProp,
          channel: { type: "string", enum: [...CHANNELS] },
          title: { type: "string", maxLength: 200 },
          client_id: clientProp,
          slack_channel_id: { type: "string", maxLength: 64 },
          slack_thread_ts: { type: "string", maxLength: 64 },
        },
        required: ["session_key"],
        additionalProperties: false,
      },
    },
    {
      name: "append_agent_messages",
      description: "Add messages to the record of an agent conversation, in order. Each message has a key unique within the conversation; sending one again adds nothing.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          session_key: sessionProp,
          messages: {
            type: "array", minItems: 1, maxItems: 200,
            items: {
              type: "object",
              properties: {
                key: { type: "string", minLength: 1, maxLength: 200 },
                role: { type: "string", enum: [...ROLES] },
                content: { type: "string", maxLength: 60000 },
                tool_refs: { type: "array", maxItems: 50, items: { type: "object" } },
              },
              required: ["key", "role", "content"],
              additionalProperties: false,
            },
          },
        },
        required: ["session_key", "messages"],
        additionalProperties: false,
      },
    },
  ];

  return { schemas, handlers, tools };
};
