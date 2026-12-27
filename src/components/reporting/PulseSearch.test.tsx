import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { requireScope, totals, type PulseSummary } from "@/lib/pulseSearch";
import { PulseResults } from "./PulseSearch";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const empty: PulseSummary = {
  client: "example", from: "2026-12-01", to: "2026-12-26", checked: 0, in_review: 0,
  engines: [], days: [], repeat: { pairs: 0, earlier: 0, latest: 0 },
  competitors: [], domains: [], referrals: { days: 0, sessions: 0 }, inquiries: null,
  coverage: { total: 0, adequate: 0, partial: 0, unanswered: 0, tested: 0 }, scans: [],
};

describe("Pulse search summary", () => {
  it("rejects stale ranges and changes of account", () => {
    const range = { clientId: "example", from: empty.from, to: empty.to };
    expect(requireScope(empty, range)).toBe(empty);
    expect(() => requireScope(empty, { ...range, clientId: "other" })).toThrow();
    expect(() => requireScope(empty, { ...range, to: "2026-12-16" })).toThrow();
    expect(() => requireScope(null, range)).toThrow();
  });

  it("distinguishes missing sources from measured zero", () => {
    expect(totals(empty).referrals).toBeNull();
    expect(totals({ ...empty, referrals: { sessions: 0, days: 3 } }).referrals).toBe(0);
    render(<PulseResults data={empty} name="Studio"/>);
    expect(screen.getByText(/No linked competitors/)).toBeTruthy();
    expect(screen.getByText(/No Clarity source rows/)).toBeTruthy();
    expect(screen.getByText(/No lead history/)).toBeTruthy();
  });

  it("compares matched samples only and counts each linked competitor separately", () => {
    const baseline = { ...empty, checked: 5,
      engines: [{ platform: "chatgpt", answers: 4, mentions: 3, recommendations: 1, citations: 2 }] };
    expect(totals(baseline).voiceBase).toBe(0);
    const next = { ...baseline, competitors: [{ name: "North", mentions: 2 }],
      repeat: { pairs: 1, earlier: 0, latest: 1 } };
    expect(totals(next).voiceBase).toBe(5);
    const view = render(<PulseResults data={baseline} name="Studio"/>);
    expect(screen.getByText(/Baseline only/)).toBeTruthy();
    view.rerender(<PulseResults data={next} name="Studio"/>);
    expect(screen.getByText("First check")).toBeTruthy();
    expect(screen.getByText("60%")).toBeTruthy();
    expect(screen.getByText("40%")).toBeTruthy();
    expect(screen.getByText(/4 usable answers from 5 saved/)).toBeTruthy();
  });

  it("preserves missing grid positions and lets the reader select another scan", () => {
    const scan = { keyword: "florist", market: "West", day: empty.to, width: 2, height: 2,
      top_three: 2, found: 3, cells: [1, 2, 15, null] };
    const data = { ...empty, scans: [scan, { ...scan, market: "East", keyword: "flowers" }] };
    render(<PulseResults data={data} name="Studio"/>);
    expect(screen.getByLabelText("Row 2, column 2, no listing returned")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
    expect(screen.getByText("flowers · East")).toBeTruthy();
  });
});

describe("Pulse funding status", () => {
  const budget = {
    month: "2026-12-01", cap: 50, prior: 45, remaining: 2.4559, committed: 2.5441, weekly: "2027-01-02",
    monthly: "2027-01-01", client_reserved: 0.2186, in_flight: 0, exceptions: 0,
    wallet_checked: "2026-12-27T12:00:00Z", wallet_usd: 7.26, maps_reserve: 5, full_estimate: 7.35,
  };
  it("keeps the prepaid balance separate from the cap and removes admin information on scope changes", () => {
    const view = render(<PulseResults data={{ ...empty, budget }} name="Studio"/>);
    expect(view.getByText(/next full scan needs more prepaid/i)).toBeTruthy();
    expect(view.getByText(/\$12.35 including \$5.00/)).toBeTruthy();
    expect(view.getByText(/\$2.46 left under the cap/)).toBeTruthy();
    view.rerender(<PulseResults data={{ ...empty, budget: { ...budget, wallet_usd: 20 } }} name="Studio"/>);
    expect(view.queryByText(/next full scan needs more prepaid/i)).toBeNull();
    view.rerender(<PulseResults data={{ ...empty, budget: { ...budget, wallet_held: 10 } }} name="Studio"/>);
    expect(view.getByText(/10 pending across all accounts/)).toBeTruthy();
    view.rerender(<PulseResults data={empty} name="Studio"/>);
    expect(view.queryByText(/monthly search budget/i)).toBeNull();
    expect(view.queryByText(/prepaid credit/i)).toBeNull();
    expect(view.queryByText(/waiting for funds/i)).toBeNull();
  });
});
