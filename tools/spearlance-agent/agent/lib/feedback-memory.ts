import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { defineMemoryProvider } from "eve/memory";
import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

// PROOF OF CONCEPT STORE. A JSON file on local disk stands in for the Supabase
// table proposed in docs/fulfillment/SPEARLANCE-AGENT-EVE.md (section 6). It
// exists to prove the eve memory contract (recall, approval-gated save,
// survival across restarts) without adding a database table before approval.
// It is not client-isolated by the database and must not hold real client data.

type Entry = {
  id: string;
  partition: string;
  client_id: string | null;
  kind: "correction" | "approved_example" | "rejected_approach" | "preference";
  text: string;
  reason: string;
  approved_at: string;
};

const storePath = () => resolve(process.env.FEEDBACK_STORE ?? ".data/feedback.json");

function load(): Entry[] {
  const path = storePath();
  if (!existsSync(path)) return [];
  return JSON.parse(readFileSync(path, "utf8")) as Entry[];
}

function save(entries: Entry[]) {
  const path = storePath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(entries, null, 1));
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function feedbackMemory(options: { canSave: boolean }) {
  return defineMemoryProvider({
    recall: {
      async "turn.started"(ctx) {
        // Agency-wide feedback is always relevant. Client feedback is recalled
        // only for client IDs that appear in this turn's input, so one
        // client's feedback is not loaded into work for another.
        const mentioned = new Set(
          (JSON.stringify(ctx.turn.input).match(UUID) ?? []).map((id) => id.toLowerCase()),
        );
        const rows = load()
          .filter((e) => e.partition === ctx.memory.scope.key)
          .filter((e) => e.client_id === null || mentioned.has(e.client_id.toLowerCase()))
          .slice(-20);
        return {
          messages: rows.map((e) => ({
            id: e.id,
            content: `[approved ${e.kind}${e.client_id ? ` for client ${e.client_id}` : ", agency-wide"}] ${e.text} Reason: ${e.reason}`,
          })),
        };
      },
    },
    async tools(ctx) {
      if (!options.canSave) return null;
      return {
        save: defineTool({
          description:
            "Record feedback a person has given so future work applies it. A person must approve every save. Never use this to change a governing skill or agency policy.",
          inputSchema: z.object({
            client_id: z.string().uuid().nullable().describe("Client the feedback is about, or null for agency-wide."),
            kind: z.enum(["correction", "approved_example", "rejected_approach", "preference"]),
            text: z.string().min(10).max(4000),
            reason: z.string().min(5).max(1000).describe("Why the person gave this feedback, in their words where possible."),
          }),
          approval: always(),
          async execute(input) {
            const entries = load();
            const id = `fb_${Date.now().toString(36)}`;
            entries.push({ id, partition: ctx.memory.scope.key, ...input, approved_at: new Date().toISOString() });
            save(entries);
            return { saved: true, id };
          },
        }),
      };
    },
  });
}
