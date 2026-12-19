import { mockModel } from "eve/evals";
import { anthropic } from "eve/models/anthropic";
import { chatgpt } from "eve/models/openai";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * The model for a role. With POC_MODEL=mock the agent runs a fixed script, so
 * the plumbing (sessions, restart recovery, the Fulfillment connection,
 * delegation, usage events) can be proven without any model provider or spend.
 * The script proves wiring only. It says nothing about reasoning or writing quality.
 *
 * Script commands (first word of the user message):
 *   ctx <client_id>       read that client's context through the Fulfillment connection
 *   delegate <text>       hand <text> to the content subagent
 *   resolve <text>        call resolve_client with <text>
 *   scope ...             report the [client scope] note recalled for this conversation
 *   anything else         echo with the turn number, which shows history survived
 */
export function modelFor(role: "orchestrator" | "content" | "qa", realModelId: string) {
  // POC_MODEL=chatgpt: the operator's own local ChatGPT login (eve dev only; eve refuses to deploy it).
  if (process.env.POC_MODEL === "chatgpt") return chatgpt(process.env.POC_CHATGPT_MODEL || undefined);
  if (process.env.POC_MODEL !== "mock") return anthropic(realModelId);
  return mockModel({
    modelId: `poc-script-${role}`,
    provider: "spearlance-poc",
    respond: ({ lastUserMessage, userMessages, userMessageCount, toolResults }) => {
      const text = String(lastUserMessage ?? "");
      if (role === "qa" && userMessages.some(m => String(m).includes("website skill probe"))) {
        if (!toolResults.length) return { toolCalls: [{ name: "eve__skill", input: { name: "website-qa" } }] };
        return JSON.stringify(toolResults.at(-1)?.output ?? null).slice(0, 500);
      }
      if (role !== "orchestrator") return `[${role} script] received ${text.length} characters: ${text.slice(0, 80)}`;
      if (/^scope\b/.test(text)) {
        const notes = userMessages.map(String).filter((m) => m.includes("[client scope]"));
        return `Turn ${userMessageCount} scope: ${notes.at(-1) ?? "no scope note reached the model"}`;
      }
      if (/^snapshot\b/.test(text)) {
        const latest = (marker: string) => userMessages.map(String).filter(m => m.includes(marker)).at(-1) ?? "";
        const opening = latest("[earlier discussion]");
        return JSON.stringify({
          history: opening.includes("north canopy"), task: opening.includes("Repair cedar page"),
          foreign: opening.includes("foreign task") || opening.includes("private body"),
          approved: latest("[approved feedback]").includes("Lead with consultations"),
        });
      }
      const command = /^(ctx|delegate|qaprobe|resolve|prior|skill|remember|guard|edittrial|reporttrial|tasktrial|searchtrial)\b/;
      const commands = userMessages.filter((m) => command.test(String(m))).length;
      const isCommand = command.test(text);
      if (isCommand && toolResults.length < commands) {
        if (text === "qaprobe") {
          return { toolCalls: [{ name: "qa", input: { message: "website skill probe" } }] };
        }
        if (text.startsWith("tasktrial ")) {
          return { toolCalls: [{ name: "clickup_create_task", input: {
            client_id: text.match(UUID)?.[0], client_name: "Cedar North", module_key: "seo",
            title: "Review cedar service page", acceptance_criteria: "List three changes for review.",
            description: "Prepare a draft only.",
          } }] };
        }
        if (text.startsWith("searchtrial ")) {
          return { toolCalls: [{ name: "web_search", input: { query: "cedar care" } }] };
        }
        if (text.startsWith("edittrial ")) {
          return { toolCalls: [{ name: "duda_draft_text", input: {
            client_id: text.match(UUID)?.[0], client_name: "Cedar North", site_id: "cedar-test",
            site_url: "https://cedar.example", area: "a".repeat(32), page_path: "services", element_id: "hero",
            before: "<h1>Old headline</h1>", after: "<h1>New headline</h1>",
          } }] };
        }
        if (text.startsWith("reporttrial ")) {
          return { toolCalls: [{ name: "eve__tool", input: { name: "fulfillment__get_reporting_summary",
            input: { client_id: text.match(UUID)?.[0] } } }] };
        }
        if (text.startsWith("guard ")) {
          const client_id = text.match(UUID)?.[0];
          return { toolCalls: [{ name: "eve__tool", input: { name: "fulfillment__write_app_record", input: { client_id, area: "blog_posts" } } }] };
        }
        if (text.startsWith("prior ")) return { toolCalls: [{ name: "feedback__history", input: { query: text.slice(6) } }] };
        if (text.startsWith("skill ")) return { toolCalls: [{ name: "eve__skill", input: { name: text.slice(6) } }] };
        if (text.startsWith("remember ")) return { toolCalls: [{ name: "feedback__propose", input: {
          client_id: text.match(UUID)?.[0], kind:"preference", text:"Lead with consultations", reason:"Staff preference",
        } }] };
        if (text.startsWith("ctx")) {
          const id = text.match(UUID)?.[0] ?? "not-an-id";
          return { toolCalls: [{ name: "eve__tool", input: { name: "fulfillment__get_client_context", input: { client_id: id } } }] };
        }
        if (text.startsWith("resolve")) return { toolCalls: [{ name: "resolve_client", input: { query: text.replace(/^resolve\s*/, "") } }] };
        return { toolCalls: [{ name: "content", input: { message: text.replace(/^delegate\s*/, "") } }] };
      }
      if (isCommand) return `Turn ${userMessageCount} result: ${JSON.stringify(toolResults.at(-1)?.output ?? null).slice(0, 600)}`;
      return `Turn ${userMessageCount}: ${text} (history holds ${userMessageCount} user messages)`;
    },
  });
}
