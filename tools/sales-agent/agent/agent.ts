import { defineAgent } from "eve";
import { mockModel } from "eve/evals";
import { defineDynamic } from "eve/models";
import { anthropic } from "eve/models/anthropic";
import { mode } from "./lib/access";
import { scriptedReply } from "./lib/tasks";

export default defineAgent({
  defaultTools: false,
  tool: false,
  model: defineDynamic(ctx => {
    const current = mode(process.env);
    if (ctx.session.auth.initiator?.attributes.mode !== current) throw new Error("Session mode changed.");
    switch (current) {
      case "mock":
        return {
          model: mockModel(({ lastUserMessage }) => scriptedReply(String(lastUserMessage))),
          modelContextWindowTokens: 32_768,
        };
      case "model":
        return { model: anthropic(process.env.SALES_EVE_MODEL!.trim()), modelContextWindowTokens: 32_768 };
      default:
        throw new Error("Dev sales decisions are disabled.");
    }
  }),
  // Each independent decision ends after one reply. Refuse further calls
  // once the model reports usage. No channel can approve a continuation.
  limits: {
    sessionUsage: ({ total }) => total.inputTokens > 0 || total.outputTokens > 0,
    sessionTimeoutMs: 120_000,
  },
  experimental: { workflow: { retention: 0 } },
});
