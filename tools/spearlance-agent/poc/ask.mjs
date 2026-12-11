// Send one message to the local agent and print what happened.
//   node poc/ask.mjs "<message>" [--session <id>] [--quiet-ms 20000] [--max-ms 600000] [--approve]
// Listens until the session has been quiet for --quiet-ms after the turn settles,
// so background subagent tasks and the turns they trigger are included.
// --approve answers any approval request with "approve" (use only when a person has approved).
// Env: POC_BASE (default http://127.0.0.1:4318), POC_BEARER (optional on localhost).
const args = process.argv.slice(2);
const flag = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const has = (name) => { const i = args.indexOf(name); if (i >= 0) args.splice(i, 1); return i >= 0; };
let sessionId = flag("--session", null);
const quietMs = Number(flag("--quiet-ms", 20000));
const maxMs = Number(flag("--max-ms", 600000));
const autoApprove = has("--approve");
const message = args.join(" ");
const base = process.env.POC_BASE ?? "http://127.0.0.1:4318";
const headers = { "Content-Type": "application/json", ...(process.env.POC_BEARER ? { Authorization: `Bearer ${process.env.POC_BEARER}` } : {}) };

const post = async (path, body) => {
  const res = await fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) });
  const json = await res.json();
  if (!json.ok) throw new Error(`${res.status} ${JSON.stringify(json)}`);
  return json;
};

const started = new Date().toISOString();
const sent = await post(sessionId ? `/eve/v1/session/${sessionId}` : "/eve/v1/session", { message });
sessionId ??= sent.sessionId;
console.log(`session ${sessionId}`);

const usage = {};
const calls = [];
let settled = false;
let lastFact = Date.now();
const ctrl = new AbortController();
const stop = setInterval(() => {
  if ((settled && Date.now() - lastFact > quietMs) || Date.now() - Date.parse(started) > maxMs) ctrl.abort();
}, 500);

try {
  const res = await fetch(`${base}/eve/v1/session/${sessionId}/stream`, { headers, signal: ctrl.signal });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop();
    for (const line of lines) {
      let row;
      try { row = JSON.parse(line); } catch { continue; }
      if (!row.facts || row.at < started) continue; // only this message onward
      lastFact = Date.now();
      for (const f of row.facts) {
        const d = f.data ?? {};
        if (f.type === "model.started") usage[d.modelId] ??= { calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
        if (f.type === "model.started") usage[d.modelId].calls++, (usage._last = d.modelId);
        if (f.type === "usage.recorded" && d.usage && usage._last) {
          const u = usage[usage._last];
          u.inputTokens += d.usage.inputTokens ?? 0; u.outputTokens += d.usage.outputTokens ?? 0; u.cacheReadTokens += d.usage.cacheReadTokens ?? 0;
        }
        if (f.type === "call.requested") {
          const name = d.capability?.name ?? d.name ?? d.toolName ?? "?";
          calls.push(`${d.capability?.kind ?? "tool"}:${name}`);
          console.log(`  -> ${d.capability?.kind ?? "tool"} ${name} ${JSON.stringify(d.input ?? "").slice(0, 160)}`);
        }
        if (f.type === "call.settled" && (d.outcome === "failed" || d.error)) console.log(`  !! call failed ${JSON.stringify(d).slice(0, 300)}`);
        if (f.type === "content.completed" && d.phase === "reply") console.log(`\n--- reply (${f.scope?.turnId}) ---\n${d.value}\n`);
        if (f.type === "interaction.opened" || f.type === "turn.paused") {
          console.log(`  ?? ${f.type} ${JSON.stringify(d).slice(0, 400)}`);
          const id = d.interactionId ?? d.interaction?.id;
          if (autoApprove && id) await post(`/eve/v1/session/${sessionId}`, { answers: [{ interactionId: id, optionId: "approve" }] });
        }
        if (f.type === "turn.settled") { settled = true; if (d.outcome !== "completed") console.log(`  !! turn ${d.outcome} ${JSON.stringify(d).slice(0, 400)}`); }
        if (f.type === "turn.started") settled = false;
      }
    }
  }
} catch (e) {
  if (e.name !== "AbortError") throw e;
} finally {
  clearInterval(stop);
}
delete usage._last;
console.log("calls:", calls.join(", ") || "none");
console.log("usage:", JSON.stringify(usage));
