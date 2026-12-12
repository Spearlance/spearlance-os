import { createHash } from "node:crypto";
import { defineMemoryProvider } from "eve/memory";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { CLIENT_ID, resolveScope } from "./client-match";
import { readPinnedScope, visibleClients } from "./client-scope";
import { api } from "./fulfillment-api";

// Memory backed by SpearlanceOS (docs/fulfillment/SPEARLANCE-AGENT-EVE.md, section 6).
// The record lives in Supabase tables agent_conversations, agent_messages and
// agent_feedback; this provider only calls the Fulfillment API with the agent's
// own key, so client isolation and "only a person approves" are enforced there.
//
//   recall   the conversation's client scope, and approved feedback: agency-wide plus the clients in scope
//   capture  the finished conversation, appended to the record after each turn
//   tools    propose (store feedback as 'proposed'; a person approves it in SpearlanceOS)

const HARNESS_NOTES = ["Your connections have more tools than are loaded here."];

// Text this provider itself puts in front of the model. It is not something a person said.
const RECALL_MARKS = ["[approved ", "[client scope]"];

type Feedback = { id: string; client_id: string | null; kind: string; text: string; reason: string };

/** What people wrote in a conversation, oldest first: user-role text, without harness notes or this provider's own recall. */
function personTexts(messages: readonly { role: string; content: unknown }[] | undefined): string[] {
  const out: string[] = [];
  for (const m of messages ?? []) {
    if (m?.role !== "user") continue;
    let text = "";
    if (typeof m.content === "string") text = m.content;
    else if (Array.isArray(m.content)) {
      for (const part of m.content as Array<Record<string, unknown>>) {
        if (part?.type === "text" && typeof part.text === "string") text += (text ? "\n" : "") + part.text;
      }
    }
    if (!text.trim()) continue;
    if (HARNESS_NOTES.some((p) => text.startsWith(p)) || RECALL_MARKS.some((p) => text.trimStart().startsWith(p))) continue;
    out.push(text);
  }
  return out;
}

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
        // The scope is the clients named in the latest message from a person that names any:
        // by name, domain or ID, matched only against the clients this agent's key may read.
        // A follow-up that names nobody keeps the earlier scope. No model call, and no
        // other client's feedback is ever requested.
        const said = personTexts(ctx.messages);
        const clients = await visibleClients(options.keyEnv, ctx.abortSignal);
        // A scope pinned by `resolve_client` (an alias or partial name) is weighed in by resolveScope.
        const scope = resolveScope(said.length ? said : [JSON.stringify(ctx.turn.input ?? "")], clients, readPinnedScope());

        const rows = new Map<string, Feedback>();
        const calls = scope.length ? scope.map((c) => ({ client_id: c.id })) : [{}];
        for (const call of calls) {
          const out = await api(options.keyEnv, "list_agent_feedback", { ...call, limit: 20 }, ctx.abortSignal);
          if (!out.ok) throw new Error(`Feedback not recalled: ${out.code} ${out.message}`);
          for (const f of out.data.feedback as Feedback[]) rows.set(f.id, f);
        }
        const names = new Map(scope.map((c) => [c.id, c.name]));
        return {
          messages: [
            {
              id: "client-scope",
              content: scope.length
                ? `[client scope] This conversation is about: ${scope.map((c) => `${c.name} (client_id ${c.id})`).join("; ")}. Resolved from what the person wrote, against the clients you are assigned. Use these IDs. Client feedback applies only to the client it names.`
                : "[client scope] No client resolved from the conversation. If the request concerns a client, resolve it before reading or writing its records, and never guess an ID.",
            },
            ...[...rows.values()].map((f) => ({
              id: `feedback:${f.id}`,
              content: `[approved ${f.kind}${f.client_id ? ` for client ${names.get(f.client_id) ?? ""} ${f.client_id}`.replace("  ", " ") : ", agency-wide"}] ${f.text} Reason: ${f.reason}`,
            })),
          ],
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
            client_id: z.string().regex(CLIENT_ID).nullable().describe("Client the feedback is about, or null for agency-wide."),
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
