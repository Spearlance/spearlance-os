import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchLivePulse } from "./live";

const db = vi.hoisted(() => ({
  from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(), fetchFulfillment: vi.fn(), readVisibility: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("@/hooks/useFulfillmentModules", () => ({ fetchFulfillment: db.fetchFulfillment }));
vi.mock("./liveVisibility", () => ({ readVisibility: db.readVisibility }));

const client = { id: "new", name: "Example Company", status: "active", access_locked: false };
describe("Automatic Pulse onboarding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.maybeSingle.mockResolvedValue({ data: client });
    db.fetchFulfillment.mockResolvedValue({modules: []});
  });
  it("works without enrollment, suggestions, sample rows or access links", async () => {
    const result = await fetchLivePulse("new");
    expect(result.report.name).toBe(client.name);
    expect(result.report.feed).toEqual([]);
    expect(result.report.data.metrics).toEqual([]);
    expect(result.insights.missing.join(" ")).toContain("Activate");
    expect(db.from.mock.calls).toEqual([["clients"]]);
    expect(db.readVisibility).not.toHaveBeenCalled();
  });
  it.each([{ status: "inactive" }, { access_locked: true }, {id: "other"}])("fails closed for %j", async change => {
    db.maybeSingle.mockResolvedValue({ data: { ...client, ...change } });
    expect(await fetchLivePulse(client.id)).toBeNull();
    expect(db.fetchFulfillment).not.toHaveBeenCalled();
  });
  it("starts and stops showing a service on refresh without provisioning a workspace", async () => {
    const ai = { checks: 3, mentions: 1, period: "Sep 5" };
    db.readVisibility.mockResolvedValue({ ai, missing: [] });
    db.fetchFulfillment.mockResolvedValueOnce({ modules: [{ key: "ai_visibility", entitled: true }] })
      .mockResolvedValueOnce({ modules: [{ key: "ai_visibility", entitled: false }] });
    expect((await fetchLivePulse(client.id)).report.data.ai).toEqual(ai);
    expect((await fetchLivePulse(client.id)).report.data.ai).toBeUndefined();
    expect(db.readVisibility).toHaveBeenCalledTimes(1);
    expect(db.from.mock.calls).toEqual([["clients"], ["clients"]]);
  });
});
