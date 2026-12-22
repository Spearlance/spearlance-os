import { z } from "zod";
import { StopResearch } from "../../src/lib/sales/runDiscovery";
import type { Deliberate } from "../../src/lib/sales/salesBrain";

// One authenticated session per decision. Neither the source HTML nor the
// prospective recipient, mailbox, credentials or existing clients enter Eve.
const created = z.object({
  ok: z.literal(true), sessionId: z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/),
  deliveryId: z.string().min(1),
});
const frame = z.object({ facts: z.array(z.object({
  type: z.string(), data: z.unknown(), scope: z.object({ turnId: z.string().optional() }).passthrough().nullish(),
})).optional() });
const event = z.object({
  deliveryId: z.string().optional(), turnId: z.string().optional(), phase: z.string().optional(),
  value: z.unknown().optional(),
});

async function readReply(body: ReadableStream<Uint8Array>, id: string) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "", turn: string | undefined, reply: string | undefined, length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done && !buffer.trim()) break;
      length += value?.length ?? 0;
      if (length > 2_000_000) break;
      const lines = (buffer + (value ?? "") + (done ? "\n" : "")).split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        for (const fact of frame.parse(JSON.parse(line)).facts ?? []) {
          if (!["delivery.consumed","content.completed","delivery.settled"].includes(fact.type)) continue;
          const data = event.parse(fact.data);
          if (fact.type === "delivery.consumed" && data.deliveryId === id) turn = data.turnId;
          if (turn && fact.scope?.turnId === turn && fact.type === "content.completed" && data.phase === "reply") {
            if (reply !== undefined) throw new Error("Ambiguous reply");
            reply = z.string().max(4096).parse(data.value);
          }
          if (fact.type === "delivery.settled" && data.deliveryId === id) {
            if (!turn || !reply) throw new Error("Missing reply");
            return JSON.parse(reply);
          }
        }
      }
      if (done) break;
    }
    throw new Error("Incomplete reply");
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export function eveClient(origin: string, bearer: string, fetcher = fetch, mode: "model" | "mock" = "model"): Deliberate {
  // A single trusted, operator-configured endpoint. Never accept an agent URL
  // from the browser, a listing, a prompt, or an HTTP redirect.
  if (!/^https:\/\/[a-z0-9.-]+$/.test(origin) && !/^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(origin) ||
      bearer.trim().length < 32) throw new StopResearch("Invalid Sales Eve settings.");
  return async task => {
    const url = origin + "/eve/v1/session";
    const options: RequestInit = { headers: { Authorization: "Bearer " + bearer, "X-Sales-Eve-Mode": mode, "Content-Type": "application/json" },
      credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(120_000) };
    try {
      const body = JSON.stringify({ message: JSON.stringify(task) });
      if (Buffer.byteLength(body) > 16_384) throw new Error("Oversized input");
      const start = await fetcher(url, { ...options, method: "POST", body });
      if (!start.ok) throw new Error("Invalid session");
      const { sessionId, deliveryId } = created.parse(await start.json());
      const stream = await fetcher(url + "/" + sessionId + "/stream", options);
      if (!stream.ok || !stream.body) throw new Error("Invalid stream");
      return await readReply(stream.body, deliveryId);
    } catch {
      throw new StopResearch("Sales Eve did not return a complete decision. Check the private run ledger.");
    }
  };
}
