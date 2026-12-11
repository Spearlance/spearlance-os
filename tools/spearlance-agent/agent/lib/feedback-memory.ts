import { createHash } from "node:crypto";
import { defineMemoryProvider } from "eve/memory";
import { defineTool } from "eve/tools";
import { z } from "zod";

// Memory backed by SpearlanceOS (docs/fulfillment/SPEARLANCE-AGENT-EVE.md, section 6).
// The record lives in Supabase tables agent_conversations, agent_messages and
// agent_feedback; this provider only calls the Fulfillment API with the agent's
// own key, so client isolation and "only a person approves" are enforced there.
//
//   recall   approved feedback: agency-wide, plus any client whose ID is in the turn's input
//   capture  the finished conversation, appended to the record after each turn
//   tools    propose (store feedback as 'proposed'; a person approves it in SpearlanceOS)

const DEV_PROJECT_REF = "zlljsdaxsggkasvympku";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

function apiUrl(): string {
  const mcp = process.env.SLOS_MCP_URL ?? `https://${DEV_PROJECT_REF}.supabase.co/functions/v1/fulfillment-mcp`;
  if (!mcp.includes(DEV_PROJECT_REF)) throw new Error("Memory refused: this agent is Dev only.");
  return mcp.replace(/fulfillment-mcp\/?$/, "fulfillment-api");
}

const HARNESS_NOTES = ["Your connections have more tools than are loaded here."];

type ApiResult = { ok: true; data: Record<string, unknown> } | { ok: false; code: string; message: string };

async function api(keyEnv: string, operation: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<ApiResult> {
  const token = process.env[keyEnv];
  if (!token) throw new Error(`${keyEnv} is not set.`);
  const res = await fetch(apiUrl(), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ operation, input }),
    signal,
  });
  const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: Record<string, unknown>; error?: { code?: string; message?: string } } | null;
  if (json?.ok && json.data) return { ok: true, data: json.data };
  return { ok: false, code: json?.error?.code ?? `HTTP_${res.status}`, message: json?.error?.message ?? "The memory store did not answer." };
}

type Feedback = { id: string; client_id: string | null; kind: string; text: string; reason: string };

/** One stored message from a model message: text, plus the names of any tools it used. */
function flatten(message: { role: string; content: unknown }): { role: string; content: string; tool_refs: { tool: string }[] } | null {
  if (!["user", "assistant", "tool"].includes(message.role)) return null;
  const refs: { tool: string }[] = [];
  let text = "";
  if (typeof message.content === "string") {
    text = message.content;
  } else if (Array.isArray(message.content)) {
    for (const part of message.content as Array<Record<string, unknown>>) {
      if (part?.type === "text" && typeof part.text === "string") text += (text ? "\n" : "") + part.text;
      else if ((part?.type === "tool-call" || part?.type === "tool-result") && typeof part.toolName === "string") refs.push({ tool: part.toolName });
    }
  }
  // Tool results are not copied into memory: the Fulfillment record is the source, and it is read live.
  if (message.role === "tool") text = refs.length ? `[tool result: ${refs.map((r) => r.tool).join(", ")}]` : "";
  if (!text.trim() && message.role === "assistant" && refs.length) text = `[used: ${refs.map((r) => r.tool).join(", ")}]`;
  if (!text.trim()) return null;
  // Notes the harness adds in the user role are not part of what anyone said.
  if (message.role === "user" && HARNESS_NOTES.some((p) => text.startsWith(p))) return null;
  return { role: message.role, content: text.slice(0, 60000), tool_refs: refs.slice(0, 50) };
}

async function record(keyEnv: string, sessionId: string, messages: readonly { role: string; content: unknown }[], signal?: AbortSignal) {
  // A message's key is its content hash plus how many identical ones came before it,
  // so a retry, or a later turn that sends the whole history again, adds nothing twice.
  const seen = new Map<string, number>();
  const rows = [];
  for (const m of messages) {
    const flat = flatten(m);
    if (!flat) continue;
    const hash = createHash("sha256").update(`${flat.role}\n${flat.content}`).digest("hex").slice(0, 32);
    const n = seen.get(hash) ?? 0;
    seen.set(hash, n + 1);
    rows.push({ key: `${hash}:${n}`, ...flat });
  }
  for (let i = 0; i < rows.length; i += 200) {
    const out = await api(keyEnv, "append_agent_messages", { session_key: sessionId, messages: rows.slice(i, i + 200) }, signal);
    if (!out.ok) throw new Error(`Conversation not recorded: ${out.code} ${out.message}`);
  }
}

export function feedbackMemory(options: { keyEnv: string; canPropose: boolean; recordConversation: boolean }) {
  return defineMemoryProvider({
    recall: {
      async "turn.started"(ctx) {
        // Client feedback is recalled only for client IDs that appear in this turn's
        // input, and only if this agent's key may read that client.
        const mentioned = [...new Set((JSON.stringify(ctx.turn.input).match(UUID) ?? []).map((id) => id.toLowerCase()))].slice(0, 3);
        const rows = new Map<string, Feedback>();
        const calls = mentioned.length ? mentioned.map((client_id) => ({ client_id })) : [{}];
        for (const input of calls) {
          const out = await api(options.keyEnv, "list_agent_feedback", { ...input, limit: 20 }, ctx.abortSignal);
          if (!out.ok) {
            if (out.code === "FORBIDDEN" && "client_id" in input) {
              // Not a client this agent holds (or not a client ID at all): agency-wide feedback still applies.
              const agency = await api(options.keyEnv, "list_agent_feedback", { limit: 20 }, ctx.abortSignal);
              if (agency.ok) for (const f of agency.data.feedback as Feedback[]) rows.set(f.id, f);
              continue;
            }
            throw new Error(`Feedback not recalled: ${out.code} ${out.message}`);
          }
          for (const f of out.data.feedback as Feedback[]) rows.set(f.id, f);
        }
        return {
          messages: [...rows.values()].map((f) => ({
            id: `feedback:${f.id}`,
            content: `[approved ${f.kind}${f.client_id ? ` for client ${f.client_id}` : ", agency-wide"}] ${f.text} Reason: ${f.reason}`,
          })),
        };
      },
    },
    capture: options.recordConversation
      ? {
          async "turn.completed"(ctx) {
            await record(options.keyEnv, ctx.session.id, ctx.messages, ctx.abortSignal);
          },
          async "compaction.requested"(ctx) {
            await record(options.keyEnv, ctx.session.id, ctx.messages, ctx.abortSignal);
          },
        }
      : undefined,
    async tools(ctx) {
      if (!options.canPropose) return null;
      return {
        propose: defineTool({
          description:
            "Propose feedback a person has given so future work applies it. It is stored as 'proposed' and takes effect only after a person approves it in SpearlanceOS (Agent page, Memory). Never use this to change a governing skill or agency policy.",
          inputSchema: z.object({
            client_id: z.string().uuid().nullable().describe("Client the feedback is about, or null for agency-wide."),
            kind: z.enum(["correction", "approved_example", "rejected_approach", "preference"]),
            text: z.string().min(10).max(4000),
            reason: z.string().min(5).max(1000).describe("Why the person gave this feedback, in their words where possible."),
          }),
          async execute(input) {
            const out = await api(options.keyEnv, "propose_agent_feedback", {
              kind: input.kind,
              text: input.text,
              reason: input.reason,
              ...(input.client_id ? { client_id: input.client_id } : {}),
              session_key: ctx.session.id,
            });
            if (!out.ok) return { proposed: false, error: out.message };
            const f = out.data.feedback as { id: string; state: string };
            return { proposed: true, id: f.id, state: f.state, note: f.state === "proposed" ? "Waiting for a person to approve it in SpearlanceOS." : undefined };
          },
        }),
      };
    },
  });
}
