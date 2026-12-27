import { describe, expect, it, vi } from "vitest";
import { midnight, readMetrics, series, windows } from "./liveMetrics";

const db = vi.hoisted(() => ({
  from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
  gte: vi.fn().mockReturnThis(), lt: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));

const now = new Date("2026-11-15T20:00:00Z");
const w = windows(now);
const daily = w.dates.map((date, index) => ({
  client_id: "site", account: "domain", date, clicks: index < 28 ? 1 : 3, impressions: index < 28 ? 10 : 0,
}));
describe("Pulse reporting periods", () => {
  it("uses two adjacent four-week windows with room for provider lag", () => {
    expect(w).toMatchObject({ start: "2026-09-17", from: "2026-10-15", to: "2026-11-11", until: "2026-11-12" });
    const result = series(daily, "site", w);
    expect(result.clicks).toEqual({ value: 84, previous: 28, weeks: [7,7,7,7,21,21,21,21] });
    expect(result.impressions.value).toBe(0);
  });
  it("omits missing history and rejects ambiguous or partial current data", () => {
    expect(series(daily.slice(1), "site", w).clicks.previous).toBeUndefined();
    expect(series(daily.slice(28), "site", w).impressions.weeks).toBeUndefined();
    expect(series(daily.slice(0,-1), "site", w)).toBeUndefined();
    expect(series([...daily, daily[33]], "site", w)).toBeUndefined();
    expect(series([...daily.slice(0,-1), { ...daily[55], account: "different" }], "site", w)).toBeUndefined();
    expect(() => series(daily, "another", w)).toThrow();
  });
  it("counts only the configured contact form, never downloads form contents, and adjusts for DST", async () => {
    expect(midnight("2026-11-01", "America/New_York")).toBe("2026-11-01T04:00:00.000Z");
    expect(midnight("2026-11-02", "America/New_York")).toBe("2026-11-02T05:00:00.000Z");
    expect(midnight("2026-11-02", "Australia/Brisbane")).toBe("2026-11-01T14:00:00.000Z");
    db.lt.mockResolvedValue({count: 3});
    const { metrics } = await readMetrics("site", "America/New_York", new Set(["website"]), now);
    expect(metrics).toEqual([{ label: "Form submissions", period: w.period, value: 12, previous: 12 }]);
    expect(db.from).toHaveBeenCalledTimes(8);
    expect(db.eq).toHaveBeenCalledWith("client_id", "site");
    expect(db.eq).toHaveBeenCalledWith("form_name", "Contact Form");
    expect(db.select).toHaveBeenCalledWith("id", { head: true, count: "exact" });
    expect(db.gte).toHaveBeenCalledWith("submitted_at", "2026-10-15T04:00:00.000Z");
    expect(db.lt).toHaveBeenCalledWith("submitted_at", "2026-11-12T05:00:00.000Z");
  });
  it("distinguishes a silent or disconnected form from a confirmed result", async () => {
    db.lt.mockResolvedValue({ count: 0 });
    const result = await readMetrics("site", "UTC", new Set(["website"]), now);
    expect(result.metrics).toEqual([]);
    expect(result.insights.missing).toHaveLength(1);
    db.lt.mockRejectedValueOnce(new Error("offline"));
    expect((await readMetrics("site", "UTC", new Set(["website"]), now)).metrics).toEqual([]);
  });
});
