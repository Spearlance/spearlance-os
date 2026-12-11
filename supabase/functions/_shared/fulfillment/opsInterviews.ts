// Fulfillment operations for expert interviews, transcripts and the verified knowledge base (module key authority).
//
// Our own agents read the transcripts of the clients they are assigned to and PROPOSE knowledge statements from them. Each
// operation calls one typed database function of migration 20261213150000, which holds every rule.
//
// Nothing here calls a transcription service or any AI provider, schedules anything or sends anything. A transcript is TEXT
// that a person or an agent supplies. An audio or video file is only stored (private bucket expert-interviews, deleted after
// 90 days) with transcript_status awaiting_transcription; no operation turns it into text.
//
// Rules the database enforces (repeated here only where it saves a round trip):
//   * A statement is usable in a pitch only when a person on the Spearlance team AND the expert have both confirmed it. An agent
//     can never confirm, reject or ask the expert (review_knowledge_item is PEOPLE ONLY and is not an MCP tool).
//   * Changing the words of a statement clears both confirmations.
//   * Recordings are stored only where the expert has an active interview_recording permission, and only by a person.
//   * Storage paths never leave this layer: people get a short-lived signed URL, nobody gets the path.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";
import { z } from "https://esm.sh/zod@3.23.8";
import { READ_TOOL, WRITE_TOOL } from "./opsKit.ts";
import type { OpsCaller, OpsFactory, OpsHelpers, OpsTool } from "./opsKit.ts";

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const expected = z.string().datetime({ offset: true });

const FORMATS = ["call", "video", "in_person", "written", "other"] as const;
const INTERVIEW_STATUSES = ["scheduled", "completed", "cancelled"] as const;
const TRANSCRIPT_SOURCES = ["pasted", "uploaded_file", "transcribed"] as const;
const ITEM_TYPES = ["fact", "opinion", "story", "statistic", "process", "quote"] as const;
const SENSITIVITIES = ["public", "ask_first", "never"] as const;
const TEAM_STATUSES = ["proposed", "confirmed", "rejected"] as const;
const EXPERT_STATUSES = ["not_asked", "awaiting", "confirmed", "rejected"] as const;
const MEDIA_MIMES = ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/wav", "audio/x-wav", "audio/webm", "audio/ogg", "audio/aac", "video/mp4", "video/quicktime", "video/webm"] as const;

const BUCKET = "expert-interviews";
const MAX_MEDIA_BYTES = 524288000;
const LISTEN_URL_SECONDS = 600;
const PEOPLE_ONLY = "This is done by a person, not by an agent account.";

const knowledgeItem = z.object({
  statement: z.string().trim().min(1).max(4000),
  topic: z.string().trim().max(200).optional(),
  item_type: z.enum(ITEM_TYPES).optional(),
  source_excerpt: z.string().trim().max(4000).optional(),
  source_offset: z.number().int().min(0).optional(),
  sensitivity: z.enum(SENSITIVITIES).optional(),
}).strict();

const schemas = {
  list_expert_interviews: z.object({ client_id: uuid, entity_id: uuid.optional() }).strict(),
  get_expert_interview: z.object({ client_id: uuid, interview_id: uuid }).strict(),
  save_expert_interview: z.object({
    client_id: uuid,
    entity_id: uuid,
    interview_id: uuid.optional(),
    title: z.string().trim().min(1).max(300).optional(),
    interview_date: isoDate.optional(),
    clear_interview_date: z.boolean().optional(),
    interviewer_name: z.string().trim().max(200).optional(),
    format: z.enum(FORMATS).optional(),
    topics: z.array(z.string().trim().max(100)).max(30).optional(),
    status: z.enum(INTERVIEW_STATUSES).optional(),
    notes: z.string().trim().max(10000).optional(),
    expected_updated_at: expected.optional(),
  }).strict(),
  set_interview_transcript: z.object({
    client_id: uuid,
    interview_id: uuid,
    transcript: z.string().min(1).max(500000),
    source: z.enum(TRANSCRIPT_SOURCES).optional(),
    expected_updated_at: expected.optional(),
  }).strict(),
  propose_knowledge_items: z.object({
    client_id: uuid,
    entity_id: uuid,
    interview_id: uuid.optional(),
    items: z.array(knowledgeItem).min(1).max(50),
  }).strict(),
  list_expert_knowledge: z.object({
    client_id: uuid,
    entity_id: uuid.optional(),
    interview_id: uuid.optional(),
    team_status: z.enum(TEAM_STATUSES).optional(),
    expert_status: z.enum(EXPERT_STATUSES).optional(),
    item_type: z.enum(ITEM_TYPES).optional(),
    topic: z.string().trim().max(200).optional(),
    usable_only: z.boolean().optional(),
  }).strict(),
  update_knowledge_item: z.object({
    client_id: uuid,
    item_id: uuid,
    statement: z.string().trim().min(1).max(4000).optional(),
    topic: z.string().trim().max(200).optional(),
    item_type: z.enum(ITEM_TYPES).optional(),
    sensitivity: z.enum(SENSITIVITIES).optional(),
    source_excerpt: z.string().trim().max(4000).optional(),
    source_offset: z.number().int().min(0).optional(),
    expected_updated_at: expected.optional(),
  }).strict(),

  // PEOPLE ONLY. Not offered as MCP tools; refused for agent accounts here and again in the database.
  review_knowledge_item: z.object({
    client_id: uuid,
    item_id: uuid,
    action: z.enum(["confirm", "reject", "ask_expert"]),
    reason: z.string().trim().max(2000).optional(),
    expected_updated_at: expected.optional(),
  }).strict(),
  begin_interview_media_upload: z.object({
    client_id: uuid,
    interview_id: uuid,
    mime_type: z.enum(MEDIA_MIMES),
    size_bytes: z.number().int().min(1).max(MAX_MEDIA_BYTES),
  }).strict(),
  confirm_interview_media_upload: z.object({ client_id: uuid, interview_id: uuid }).strict(),
  remove_interview_media: z.object({ client_id: uuid, interview_id: uuid }).strict(),
  get_interview_media_url: z.object({ client_id: uuid, interview_id: uuid }).strict(),
  purge_expired_interview_media: z.object({ client_id: uuid }).strict(),
};

type In<K extends keyof typeof schemas> = z.infer<(typeof schemas)[K]>;
type Row = Record<string, unknown>;

function storageClient() {
  return createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function dropFiles(paths: string[]): Promise<number> {
  const clean = paths.filter((p) => typeof p === "string" && p.length > 0);
  if (clean.length === 0) return 0;
  try {
    const { error } = await storageClient().storage.from(BUCKET).remove(clean);
    if (error) {
      console.error("[fulfillment] interview file cleanup failed");
      return clean.length;
    }
    return 0;
  } catch {
    console.error("[fulfillment] interview file cleanup failed");
    return clean.length;
  }
}

/** What Storage itself says about the object at a path (size and type), or null when there is none. */
async function objectInfo(path: string): Promise<{ size: number; mime: string | null } | null> {
  const slash = path.lastIndexOf("/");
  const { data, error } = await storageClient().storage.from(BUCKET).list(path.slice(0, slash), { limit: 5, search: path.slice(slash + 1) });
  if (error || !Array.isArray(data)) return null;
  const hit = data.find((o: { name: string }) => o.name === path.slice(slash + 1)) as { metadata?: { size?: number; mimetype?: string } } | undefined;
  const size = hit?.metadata?.size;
  if (typeof size !== "number") return null;
  return { size, mime: typeof hit?.metadata?.mimetype === "string" ? hit.metadata.mimetype : null };
}

export const interviewOps: OpsFactory = (h: OpsHelpers) => {
  const authority = (caller: OpsCaller, clientId: string) => h.requireModule(caller, clientId, "authority");
  // The client check comes first so an agent learns nothing about a client it does not hold.
  async function peopleOnly(caller: OpsCaller, clientId: string): Promise<void> {
    await h.assertClientAccess(caller, clientId);
    if (caller.role === "agent") h.fail("FORBIDDEN", PEOPLE_ONLY);
    await h.requireModule(caller, clientId, "authority");
  }

  const handlers = {
    async list_expert_interviews(caller: OpsCaller, i: In<"list_expert_interviews">) {
      await authority(caller, i.client_id);
      return await h.call(caller, "fulfillment_list_expert_interviews", { _client_id: i.client_id, _entity_id: i.entity_id ?? null });
    },

    async get_expert_interview(caller: OpsCaller, i: In<"get_expert_interview">) {
      await authority(caller, i.client_id);
      return await h.call(caller, "fulfillment_get_expert_interview", { _client_id: i.client_id, _interview_id: i.interview_id });
    },

    async save_expert_interview(caller: OpsCaller, i: In<"save_expert_interview">) {
      await authority(caller, i.client_id);
      if (caller.role === "agent" && i.notes !== undefined) h.fail("FORBIDDEN", "Interview notes are for people on the Spearlance team. " + PEOPLE_ONLY);
      return await h.call(caller, "fulfillment_save_expert_interview", {
        _client_id: i.client_id, _entity_id: i.entity_id, _interview_id: i.interview_id ?? null, _title: i.title ?? null,
        _interview_date: i.interview_date ?? null, _clear_interview_date: i.clear_interview_date ?? false,
        _interviewer_name: i.interviewer_name ?? null, _format: i.format ?? null, _topics: i.topics ?? null, _status: i.status ?? null,
        _notes: i.notes ?? null, _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async set_interview_transcript(caller: OpsCaller, i: In<"set_interview_transcript">) {
      await authority(caller, i.client_id);
      return await h.call(caller, "fulfillment_set_interview_transcript", {
        _client_id: i.client_id, _interview_id: i.interview_id, _transcript: i.transcript, _source: i.source ?? "pasted",
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async propose_knowledge_items(caller: OpsCaller, i: In<"propose_knowledge_items">) {
      await authority(caller, i.client_id);
      return await h.call(caller, "fulfillment_propose_knowledge_items", {
        _client_id: i.client_id, _entity_id: i.entity_id, _items: i.items, _interview_id: i.interview_id ?? null,
      });
    },

    async list_expert_knowledge(caller: OpsCaller, i: In<"list_expert_knowledge">) {
      await authority(caller, i.client_id);
      const { client_id: _c, entity_id: _e, ...filters } = i;
      return await h.call(caller, "fulfillment_list_expert_knowledge", { _client_id: i.client_id, _entity_id: i.entity_id ?? null, _filters: filters });
    },

    async update_knowledge_item(caller: OpsCaller, i: In<"update_knowledge_item">) {
      await authority(caller, i.client_id);
      return await h.call(caller, "fulfillment_update_knowledge_item", {
        _client_id: i.client_id, _item_id: i.item_id, _statement: i.statement ?? null, _topic: i.topic ?? null, _item_type: i.item_type ?? null,
        _sensitivity: i.sensitivity ?? null, _source_excerpt: i.source_excerpt ?? null, _source_offset: i.source_offset ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    // ---- PEOPLE ONLY. The database refuses agents again. ----
    async review_knowledge_item(caller: OpsCaller, i: In<"review_knowledge_item">) {
      await peopleOnly(caller, i.client_id);
      return await h.call(caller, "fulfillment_review_knowledge_item", {
        _client_id: i.client_id, _item_id: i.item_id, _action: i.action, _reason: i.reason ?? null, _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    // Step 1: the database checks the recording permission and chooses the path; this layer makes a ONE-TIME signed upload URL for exactly that path.
    async begin_interview_media_upload(caller: OpsCaller, i: In<"begin_interview_media_upload">) {
      await peopleOnly(caller, i.client_id);
      const out = await h.call(caller, "fulfillment_begin_interview_media_upload", {
        _client_id: i.client_id, _interview_id: i.interview_id, _mime_type: i.mime_type, _size_bytes: i.size_bytes,
      });
      if (typeof out.stale_path === "string") await dropFiles([out.stale_path]);
      const path = String(out.storage_path);
      const { data, error } = await storageClient().storage.from(BUCKET).createSignedUploadUrl(path);
      if (error || !data?.signedUrl) {
        console.error("[fulfillment] interview signed upload url failed");
        await h.call(caller, "fulfillment_remove_interview_media", { _client_id: i.client_id, _interview_id: i.interview_id });
        throw h.upstream("interview upload url", error);
      }
      return { interview_id: i.interview_id, upload_url: data.signedUrl, max_bytes: MAX_MEDIA_BYTES, mime_type: i.mime_type };
    },

    // Step 2: look at what Storage actually holds before the database activates the recording.
    async confirm_interview_media_upload(caller: OpsCaller, i: In<"confirm_interview_media_upload">) {
      await peopleOnly(caller, i.client_id);
      const found = await h.call(caller, "fulfillment_get_interview_media_pending", { _client_id: i.client_id, _interview_id: i.interview_id }).catch(() => null);
      // The pending path is read through the remove/confirm pair: the database knows it, this layer only needs the stored object.
      const path = found && typeof found.storage_path === "string" ? found.storage_path : null;
      if (!path) h.fail("INVALID_INPUT", "No upload was started for this interview.");
      const info = await objectInfo(path as string);
      const refuse = async (message: string): Promise<never> => {
        await dropFiles([path as string]);
        await h.call(caller, "fulfillment_remove_interview_media", { _client_id: i.client_id, _interview_id: i.interview_id });
        return h.fail("INVALID_INPUT", message);
      };
      if (!info || info.size < 1) return await refuse("The recording was not uploaded. Start the upload again.");
      if (info.size > MAX_MEDIA_BYTES) return await refuse("The recording is larger than 500 MB.");
      const declared = String(found?.mime_type ?? "");
      if (info.mime && info.mime !== declared) return await refuse("The stored file is not the type that was announced.");
      return await h.call(caller, "fulfillment_confirm_interview_media_upload", {
        _client_id: i.client_id, _interview_id: i.interview_id, _actual_size: info.size, _actual_mime: declared,
      });
    },

    async remove_interview_media(caller: OpsCaller, i: In<"remove_interview_media">) {
      await peopleOnly(caller, i.client_id);
      const out = await h.call(caller, "fulfillment_remove_interview_media", { _client_id: i.client_id, _interview_id: i.interview_id });
      const failed = typeof out.storage_path === "string" ? await dropFiles([out.storage_path]) : 0;
      return { interview_id: i.interview_id, removed: typeof out.storage_path === "string", file_delete_failed: failed };
    },

    // A short-lived link to listen. The path is never returned.
    async get_interview_media_url(caller: OpsCaller, i: In<"get_interview_media_url">) {
      await peopleOnly(caller, i.client_id);
      const out = await h.call(caller, "fulfillment_get_interview_media_path", { _client_id: i.client_id, _interview_id: i.interview_id });
      const { data, error } = await storageClient().storage.from(BUCKET).createSignedUrl(String(out.storage_path), LISTEN_URL_SECONDS);
      if (error || !data?.signedUrl) throw h.upstream("interview listen url", error);
      return { interview_id: i.interview_id, url: data.signedUrl, mime_type: out.mime_type ?? null, url_expires_at: new Date(Date.now() + LISTEN_URL_SECONDS * 1000 - 5000).toISOString() };
    },

    // Removes every recording of the client past its date and deletes the stored files. Nothing runs this on a schedule.
    async purge_expired_interview_media(caller: OpsCaller, i: In<"purge_expired_interview_media">) {
      await peopleOnly(caller, i.client_id);
      const out = await h.call(caller, "fulfillment_purge_expired_interview_media", { _client_id: i.client_id });
      const paths = Array.isArray(out.storage_paths) ? (out.storage_paths as unknown[]).filter((p): p is string => typeof p === "string") : [];
      const failed = await dropFiles(paths);
      return { purged: out.purged ?? paths.length, file_delete_failed: failed };
    },
  };

  // -------------------------------------------------------------------------
  // Tool definitions (what an agent sees). The people-only operations are not listed.
  // -------------------------------------------------------------------------
  const clientIdProp = { type: "string", format: "uuid", description: "Client id from list_clients." };
  const idProp = (description: string) => ({ type: "string", format: "uuid", description });
  const expectedProp = { type: "string", format: "date-time", description: "The updated_at you read. The call is refused with CONFLICT if the record changed since." };
  const NEVER_CONFIRM = " You can never confirm a statement: a person on the Spearlance team and the expert both do, and only then is it usable.";

  const tools: OpsTool[] = [
    {
      name: "list_expert_interviews",
      description: "Interviews recorded for a client's experts: title, date, format, topics, status, transcript status and length (never the transcript text), whether a recording is stored and when it will be deleted, and counts of the statements proposed from it. Optionally one expert. Read-only. Needs an active Authority module.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: { client_id: clientIdProp, entity_id: idProp("Only this expert's interviews.") },
        required: ["client_id"],
        additionalProperties: false,
      },
    },
    {
      name: "get_expert_interview",
      description: "ONE interview WITH its transcript text (when there is one). Only for clients you are assigned to. No notes (those are for people) and never the storage path. Read-only.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: { client_id: clientIdProp, interview_id: idProp("The interview id, from list_expert_interviews.") },
        required: ["client_id", "interview_id"],
        additionalProperties: false,
      },
    },
    {
      name: "save_expert_interview",
      description: "Create an interview for an expert (give entity_id and a title), or change one (also give interview_id; only what you send changes). Format call, video, in_person, written or other; status scheduled, completed or cancelled. You cannot write notes and you cannot store a recording: people do that. Pasting a transcript is a separate tool, set_interview_transcript.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          entity_id: idProp("The expert's entity id, from list_experts."),
          interview_id: idProp("Omit to create a new interview."),
          title: { type: "string", minLength: 1, maxLength: 300 },
          interview_date: { type: "string", format: "date" },
          clear_interview_date: { type: "boolean" },
          interviewer_name: { type: "string", maxLength: 200 },
          format: { type: "string", enum: [...FORMATS] },
          topics: { type: "array", maxItems: 30, items: { type: "string", maxLength: 100 } },
          status: { type: "string", enum: [...INTERVIEW_STATUSES] },
          expected_updated_at: expectedProp,
        },
        required: ["client_id", "entity_id"],
        additionalProperties: false,
      },
    },
    {
      name: "set_interview_transcript",
      description: "Set (or replace) the transcript of an interview. Text only, 1 to 500,000 characters, from any tool (pasted text, or the text of a .txt, .vtt, .srt or .md file). Nothing is transcribed or sent anywhere. Source is pasted (default), uploaded_file or transcribed. Marks the transcript ready. The text is kept; it is not copied into the audit log.",
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          interview_id: idProp("The interview id."),
          transcript: { type: "string", minLength: 1, maxLength: 500000 },
          source: { type: "string", enum: [...TRANSCRIPT_SOURCES], default: "pasted" },
          expected_updated_at: expectedProp,
        },
        required: ["client_id", "interview_id", "transcript"],
        additionalProperties: false,
      },
    },
    {
      name: "propose_knowledge_items",
      description: "Propose up to 50 statements the expert said or holds (fact, opinion, story, statistic, process or quote), usually from one interview's transcript. Each: statement (the words as they would be used), optional topic, item_type, sensitivity (public default, ask_first, never), and source_excerpt (the passage of the transcript it came from; when you give an interview_id the passage MUST appear in that transcript, whitespace and case ignored) with source_offset. The same statement again is not added twice (answered under existing). Invalid statements are skipped with a reason; the rest are added as proposed." + NEVER_CONFIRM,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          entity_id: idProp("The expert's entity id."),
          interview_id: idProp("The interview the statements come from (recommended)."),
          items: {
            type: "array", minItems: 1, maxItems: 50,
            items: {
              type: "object",
              properties: {
                statement: { type: "string", minLength: 1, maxLength: 4000 },
                topic: { type: "string", maxLength: 200 },
                item_type: { type: "string", enum: [...ITEM_TYPES], default: "fact" },
                source_excerpt: { type: "string", maxLength: 4000 },
                source_offset: { type: "integer", minimum: 0 },
                sensitivity: { type: "string", enum: [...SENSITIVITIES], default: "public" },
              },
              required: ["statement"],
              additionalProperties: false,
            },
          },
        },
        required: ["client_id", "entity_id", "items"],
        additionalProperties: false,
      },
    },
    {
      name: "list_expert_knowledge",
      description: "Knowledge statements with their state: team_status (proposed, confirmed, rejected), expert_status (not_asked, awaiting, confirmed, rejected), is_usable (true only when both confirmed and sensitivity is not never), the passage it came from, and the reason if rejected. Filter by expert, interview, status, type, topic or usable_only. Also returns counts. Read-only. Use usable_only before relying on a statement in a pitch.",
      annotations: READ_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          entity_id: idProp("Only this expert's statements."),
          interview_id: idProp("Only statements from this interview."),
          team_status: { type: "string", enum: [...TEAM_STATUSES] },
          expert_status: { type: "string", enum: [...EXPERT_STATUSES] },
          item_type: { type: "string", enum: [...ITEM_TYPES] },
          topic: { type: "string", maxLength: 200, description: "Contains this text." },
          usable_only: { type: "boolean", description: "Only statements both the team and the expert confirmed." },
        },
        required: ["client_id"],
        additionalProperties: false,
      },
    },
    {
      name: "update_knowledge_item",
      description: "Change a statement's words, topic, type, sensitivity or source passage (only what you send changes). Changing the WORDS clears both confirmations: the statement is proposed again and nobody has confirmed it. You can make a statement more restricted (public to ask_first to never) but never loosen it: a person decides that." + NEVER_CONFIRM,
      annotations: WRITE_TOOL,
      inputSchema: {
        type: "object",
        properties: {
          client_id: clientIdProp,
          item_id: idProp("The statement id, from list_expert_knowledge."),
          statement: { type: "string", minLength: 1, maxLength: 4000 },
          topic: { type: "string", maxLength: 200, description: "An empty string clears it." },
          item_type: { type: "string", enum: [...ITEM_TYPES] },
          sensitivity: { type: "string", enum: [...SENSITIVITIES] },
          source_excerpt: { type: "string", maxLength: 4000 },
          source_offset: { type: "integer", minimum: 0 },
          expected_updated_at: expectedProp,
        },
        required: ["client_id", "item_id"],
        additionalProperties: false,
      },
    },
  ];

  return { schemas, handlers, tools };
};
