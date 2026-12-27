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
