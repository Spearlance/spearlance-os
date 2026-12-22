// Incoming campaign telemetry only. No email content, addresses or secrets in logs.
type Args = Record<string, string | null>;
type RecordEvent = (args: Args) => Promise<string>;
const maxBytes = 128 * 1024;
const field = (x: unknown, n = 128) => typeof x === "string" && x.length <= n ? x : "";
const response = (status: number) => new Response(null, { status });

async function digest(value: string) {
  const bytes = new TextEncoder().encode(value);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
    .map(x => x.toString(16).padStart(2, "0")).join("");
}

export async function receive(req: Request, record: RecordEvent) {
  if (req.method !== "POST") return response(405);
  const token = req.headers.get("x-sales-webhook") ?? "";
  if (!/^[0-9a-f]{64}$/.test(token)) return response(401);
  if (!req.body || Number(req.headers.get("content-length")) > maxBytes) return response(413);
  let data: Record<string, unknown>;
  try {
    const reader = req.body.getReader();
    const decoder = new TextDecoder();
    let raw = "";
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        return response(413);
      }
      raw += decoder.decode(value, { stream: true });
    }
    data = JSON.parse(raw + decoder.decode());
    if (!data || typeof data !== "object" || Array.isArray(data)) return response(400);
  } catch { return response(400); }
  const workspace = field(data.workspace ?? data.workspace_id);
  const campaign = field(data.campaign_id);
  const kind = field(data.event_type, 60);
  const time = Date.parse(field(data.timestamp));
  const occurred = Number.isFinite(time) ? new Date(time).toISOString() : null;
  const dedup = [workspace, campaign, kind, occurred, field(data.lead_email, 320).toLowerCase(),
    field(data.email_account, 320), field(data.email_id), field(data.event_id),
    typeof data.step === "number" ? data.step : field(data.step)];
  try {
    const result = await record({
      token_digest: await digest(token), source_workspace: workspace, source_campaign: campaign,
      kind, event_time: occurred, event_key: await digest(token + JSON.stringify(dedup)),
    });
    if (result === "denied") return response(403);
    return response(["probe", "accepted", "ignored"].includes(result) ? 200 : 503);
  } catch { return response(503); }
}

