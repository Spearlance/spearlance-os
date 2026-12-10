// Connects to fulfillment-mcp in Dev with the official MCP client library,
// the same way Claude, ChatGPT or Viktor's runner would: one URL and one
// bearer key. Synthetic agent and client only.
//
// Usage: SLOS_URL=https://<dev-project>.supabase.co/functions/v1/fulfillment-mcp \
//        SLOS_KEY_FILE=/path/to/file/holding/the/key  node mcp_client_test.mjs
// Run it from a folder where @modelcontextprotocol/sdk is installed.
// The key is read from a file and never printed.
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = process.env.SLOS_URL ?? "";
if (!url.includes("zlljsdaxsggkasvympku")) throw new Error("Dev only");
const key = readFileSync(process.env.SLOS_KEY_FILE, "utf8").trim();
const C2 = "00000000-0000-0000-0000-0000000000c2";
const C3 = "00000000-0000-0000-0000-0000000000c3";

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ check: name, pass: !!pass });
  console.log((pass ? "PASS " : "FAIL ") + name + (pass ? "" : `  -> ${String(detail).slice(0, 400)}`));
};
const connect = async (bearer) => {
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${bearer}` } },
  });
  const client = new Client({ name: "slos-p5-client-test", version: "1.0.0" });
  await client.connect(transport);
  return client;
};

const client = await connect(key);
const info = client.getServerVersion();
check("the client library connects and completes the handshake", info?.name && info?.version === "0.5.0", JSON.stringify(info));
check("the server sends its usage instructions", (client.getInstructions() ?? "").length > 100);

const { tools } = await client.listTools();
const names = tools.map((t) => t.name);
check("tools are listed", names.length >= 30, names.length);
check("every tool has an input schema and read/write hints", tools.every((t) => t.inputSchema?.type === "object" && t.annotations), "");
check("no generic or raw-access tool is offered", !names.some((n) => ["update_record", "execute_sql", "run_sql"].includes(n)), names.join(","));

const clients = await client.callTool({ name: "list_assigned_clients", arguments: {} });
const list = clients.structuredContent?.clients ?? [];
const ids = list.map((c) => c.client_id ?? c.id);
check("a read tool returns structured data", !clients.isError && ids.includes(C2), JSON.stringify(clients).slice(0, 300));
check("only the agent's assigned clients are returned", !ids.includes(C3), ids.join(","));

const ctx = await client.callTool({ name: "get_client_context", arguments: { client_id: C2 } });
check("client context is returned for an assigned client", !ctx.isError && ctx.structuredContent, JSON.stringify(ctx).slice(0, 300));

const other = await client.callTool({ name: "get_client_context", arguments: { client_id: C3 } });
check("another client's context is refused as a tool error", other.isError === true && JSON.stringify(other).includes("NOT_FOUND"), JSON.stringify(other).slice(0, 300));

const bad = await client.callTool({ name: "get_client_context", arguments: { client_id: "not-an-id" } });
check("bad input comes back as a clear tool error", bad.isError === true && JSON.stringify(bad).includes("INVALID_INPUT"), JSON.stringify(bad).slice(0, 300));

let unknownRefused = false;
try {
  const r = await client.callTool({ name: "update_record", arguments: { table: "clients", payload: {} } });
  unknownRefused = r.isError === true;
} catch { unknownRefused = true; }
check("an unknown tool is refused", unknownRefused);
await client.close();

let wrongRefused = false;
try { await connect("slos_" + "0".repeat(64)); } catch { wrongRefused = true; }
check("a wrong key cannot connect", wrongRefused);

const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} checks passed`);
if (process.env.SLOS_OUT) (await import("node:fs")).writeFileSync(process.env.SLOS_OUT, JSON.stringify({ passed, total: results.length, results }, null, 1));
process.exit(passed === results.length ? 0 : 1);
