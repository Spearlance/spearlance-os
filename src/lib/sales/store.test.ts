import { locationsFromGrid } from "./locations";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { blankProspect, type SalesRow } from "./types";
import { claimCsv, moveProspect, recoverCsv, saveResearch } from "./store";

const mock = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), insert: vi.fn(), update: vi.fn(), eq: vi.fn(), select: vi.fn(), single: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock }));

const approved: SalesRow = {
  ...blankProspect, map_coordinates: locationsFromGrid(43.20725, -71.5361, 1400), id: "abc", updated_at: "2026-01-03T01:00:00Z", stage: "approved",
  company: "Example", domain: "example.test", industry: "Engineering", market: "Concord",
  first_name: "Test", email: "test@example.test", expert: "Principal", credentials: "PE",
  expert_url: "https://example.test/about", scale: "Team", growth: "Hiring", keyword: "engineering",
  checked_on: "2025-01-01", maps: "1,2,3,4,5,6,7,8,X", organic: 4, mentions: 0, prompts: 5,
  evidence: "Private sources", opportunity: "Opportunity.", recommendation: "First change.",
  proof: "Approved result.", report_url: "https://example.test/report", verified: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  for (const method of [mock.from, mock.insert, mock.update, mock.eq, mock.select]) method.mockReturnValue(mock);
});

describe("sales transitions", () => {
  it("creates research only and normalizes duplicate keys", async () => {
    const { id, updated_at, ...input } = approved;
    mock.single.mockResolvedValue({ data: approved, error: null });
    await saveResearch({ ...input, domain: "https://WWW.EXAMPLE.test/contact", email: " TEST@example.test " });
    expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({
      domain: "example.test", email: "test@example.test", verified: false, stage: "research",
    }));
  });

  it("does not approve an unverified record or mutate approved content", async () => {
    await expect(moveProspect({ ...approved, stage: "research" }, "approved")).rejects.toThrow(/Review/);
    await expect(saveResearch(approved, approved)).rejects.toThrow(/Withdraw/);
    expect(mock.from).not.toHaveBeenCalled();
  });

  it("sends only reviewed row versions to claim and rejects stale or partial responses", async () => {
    mock.rpc.mockResolvedValueOnce({ error: { code: "P0001", message: "Queue changed" } })
      .mockResolvedValueOnce({ data: 0 }).mockResolvedValueOnce({ data: 1 });
    await expect(claimCsv([approved])).rejects.toThrow("Queue changed");
    await expect(claimCsv([approved])).rejects.toThrow(/Reload/);
    expect(await claimCsv([approved])).toContain(approved.email);
    expect(mock.rpc).toHaveBeenCalledWith("claim_sales_export", { batch: [{ id: approved.id, updated_at: approved.updated_at }] });
  });

  it("rechecks stage, identity and timestamp for a lost download", async () => {
    const row = { ...approved, stage: "exported" as const };
    await expect(recoverCsv({ ...row, stage: "suppressed" })).rejects.toThrow(/exported/);
    expect(mock.from).not.toHaveBeenCalled();
    mock.single.mockResolvedValueOnce({ error: { code: "PGRST116" } }).mockResolvedValueOnce({ data: row });
    await expect(recoverCsv(row)).rejects.toThrow(/Reload/);
    expect((await recoverCsv(row)).csv).toContain(row.email);
    expect(mock.update).toHaveBeenCalledWith({ stage: "exported" });
    expect(mock.eq).toHaveBeenCalledWith("stage", "exported");
    expect(mock.eq).toHaveBeenCalledWith("id", row.id);
    expect(mock.eq).toHaveBeenCalledWith("updated_at", row.updated_at);
  });
});
