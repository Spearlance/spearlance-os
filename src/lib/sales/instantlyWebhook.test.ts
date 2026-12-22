// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { receive } from "../../../supabase/functions/sales-instantly/receive";

const secret = "a".repeat(64);
const data = { workspace: "test-workspace", campaign_id: "test-campaign", event_type: "reply_received",
  timestamp: "2026-12-01T11:00:00Z", lead_email: "demo@example.test", reply_text: "Private content" };
function request(payload = JSON.stringify(data), token = secret) {
  return new Request("https://example.test/hook", { method: "POST", headers: { "X-Sales-Webhook": token }, body: payload });
}
describe("Instantly webhook", () => {
  it("blocks missing credentials, malformed and oversized bodies before database access", async () => {
    const record = vi.fn();
    expect((await receive(request("{}", ""), record)).status).toBe(401);
    expect((await receive(request("["), record)).status).toBe(400);
    expect((await receive(request("a".repeat(132000)), record)).status).toBe(413);
    expect(record).not.toHaveBeenCalled();
  });
  it("keeps retries stable without storing message content, addresses or raw tokens", async () => {
    const record = vi.fn().mockResolvedValue("accepted");
    expect((await receive(request(), record)).status).toBe(200);
    await receive(request(), record);
    const row = record.mock.calls[0][0];
    expect(row).toEqual(record.mock.calls[1][0]);
    expect(row).toMatchObject({ source_workspace: data.workspace, source_campaign: data.campaign_id,
      kind: data.event_type, event_time: "2026-12-01T11:00:00.000Z" });
    expect(row.event_key).toMatch(/^[0-9a-f]{64}$/);
    for (const privateText of [data.lead_email, data.reply_text, secret])
      expect(JSON.stringify(row)).not.toContain(privateText);
    await receive(request(JSON.stringify({ ...data, lead_email: "other@example.test" })), record);
    expect(row.event_key).not.toEqual(record.mock.calls[2][0].event_key);
  });
  it("distinguishes bad credentials and transient failures from a successful probe", async () => {
    expect((await receive(request(), async () => "denied")).status).toBe(403);
    expect((await receive(request(), async () => "probe")).status).toBe(200);
    expect((await receive(request(), async () => { throw Error(); })).status).toBe(503);
  });
});
