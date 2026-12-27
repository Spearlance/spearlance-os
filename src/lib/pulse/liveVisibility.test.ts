import { beforeEach, describe, expect, it, vi } from "vitest";
import { readVisibility } from "./liveVisibility";

const db = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), lte: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), maybeSingle: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));

const now = new Date("2026-05-01T12:00:00Z");
const scan = {
  client: "clinic", from: "2026-04-29", to: "2026-04-29", in_review: 0,
  engines: [{ platform: "gemini", answers: 4, mentions: 3, citations: 2, recommendations: 1 }],
  budget: { internal: true },
};
const traffic = {
  client: "clinic", from: "2026-04-03", to: "2026-04-30",
  in_review: 5, referrals: { days: 7, sessions: 3 }, inquiries: 55,
};
function respond(day = {}, range = {}) {
  db.rpc.mockImplementation((_name, args) => ({
    data: args.p_from === args.p_to ? { ...scan, ...day } : { ...traffic, ...range },
  }));
}

describe("Pulse visibility read model", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.maybeSingle.mockResolvedValue({ data: { client_id: "clinic", snapshot_date: scan.from } });
    respond();
  });
  it("separates a single scan from the prior 28 complete days and projects aggregates only", async () => {
    expect(await readVisibility("clinic", now)).toEqual({
      ai: { period: "Apr 29, 2026", checks: 4, mentions: 3 },
      platforms: [{ name: "Gemini", answers: 4, mentions: 3, citations: 2, flagged: 1 }],
      referrals: {
        source: "AI", sessions: 3, partial: true,
        period: "Apr 3, 2026 – Apr 30, 2026 · 7 of 28 days covered",
      },
      missing: [],
    });
    expect(db.select).toHaveBeenCalledWith("client_id,snapshot_date");
    expect(db.eq).toHaveBeenCalledWith("client_id", "clinic");
    expect(db.rpc).toHaveBeenCalledWith("pulse_search_summary", {
      p_client_id: "clinic", p_from: traffic.from, p_to: traffic.to,
    });
  });
  it("does not expose staff answers awaiting review or mistake missing coverage for zero", async () => {
    respond({ in_review: 1 }, { referrals: { days: 0, sessions: 0 } });
    const result = await readVisibility("clinic", now);
    expect(result).toEqual({ missing: [expect.any(String), expect.any(String)] });
  });
  it("drops mismatched scopes without discarding the other channel", async () => {
    respond({ client: "other" }, { referrals: { days: 28, sessions: 0 } });
    const result = await readVisibility("clinic", now);
    expect(result.ai).toBeUndefined();
    expect(result.referrals).toMatchObject({ sessions: 0, partial: false });
    respond({}, { from: "2026-04-01" });
    const changed = await readVisibility("clinic", now);
    expect(changed.referrals).toBeUndefined();
    expect(changed.ai?.checks).toBe(4);
  });
  it("keeps referrals when the date lookup fails", async () => {
    db.maybeSingle.mockRejectedValueOnce(new Error("Unavailable"));
    const result = await readVisibility("clinic", now);
    expect(result.ai).toBeUndefined();
    expect(result.referrals?.sessions).toBe(3);
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });
});
