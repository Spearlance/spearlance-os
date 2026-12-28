import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { PulseCustomerFit } from "./PulseCustomerFit";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from } }));

const draft = { id: "1", service: "Design", segment: "Owners", situation: "An extra bedroom", confirmed: false, answers: null };
const confirmed = { ...draft, id: "2", situation: "A new office", confirmed: true, answers: 0 };
const report = { client: "one", from: "2026-12-01", to: "2026-12-22", rows: [draft, confirmed] };

function respond(data: unknown, error: unknown = null) {
  rpc.mockReturnValueOnce({ abortSignal: () => Promise.resolve({ data, error }) });
}

function setup(allowDraftPreview = false) {
  const cache = new QueryClient();
  const view = (id: string) => <QueryClientProvider client={cache}>
    <PulseCustomerFit clientId={id} allowDraftPreview={allowDraftPreview} clientName="Acme" from={report.from} to={report.to} />
  </QueryClientProvider>;
  const { rerender } = render(view("one"));
  return { cache, change: (id: string) => rerender(view(id)) };
}

afterEach(() => { cleanup(); rpc.mockReset(); from.mockReset(); });

describe("Signed-in Pulse Customer Fit Map", () => {
  it("shows the graph, separates drafts from owner confirmation and keeps only the safe projection", async () => {
    respond({ ...report, rows: [{ ...draft, evidence: "Internal notes" }, confirmed] });
    const { cache } = setup();
    fireEvent.click(await screen.findByRole("button", { name: /An extra bedroom/ }));
    expect(rpc).toHaveBeenCalledWith("pulse_customer_fit_map",
      { p_client_id: "one", p_from: report.from, p_to: report.to });
    const panel = within(screen.getByRole("region", { name: "Situation details" }));
    expect(panel.getByText("Draft · To confirm")).toBeTruthy();
    expect(panel.getByText(/No active AI test/)).toBeTruthy();
    expect(JSON.stringify(cache.getQueriesData({}))).not.toContain("Internal notes");
    fireEvent.click(screen.getByRole("button", { name: /A new office/ }));
    expect(panel.getByText("Owner confirmed")).toBeTruthy();
    expect(panel.getByText(/Test linked · No usable AI answers/)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("labels a situation tested only when the period has a usable answer", async () => {
    respond({ ...report, rows: [{ ...draft, answers: 1 }] });
    setup();
    fireEvent.click(await screen.findByRole("button", { name: /An extra bedroom/ }));
    expect(screen.getByText(/Tested · 1 usable AI answer from/)).toBeTruthy();
    expect(screen.getByText("Draft · To confirm")).toBeTruthy();
  });

  it("does not leave another client's map visible while loading or after denial", async () => {
    respond(report);
    const { change } = setup();
    await screen.findByText("An extra bedroom");
    respond(null, { message: "private reason" });
    change("two");
    expect(screen.queryByText("An extra bedroom")).toBeNull();
    await screen.findByRole("alert");
    expect(screen.queryByText("An extra bedroom")).toBeNull();
    expect(screen.queryByText(/private reason/)).toBeNull();
  });

  it.each([
    { ...report, client: "other" },
    { ...report, from: "2024-02-01" },
    { ...report, to: "2026-12-23" },
    { ...report, rows: [draft, draft] },
    { ...report, rows: [{ ...draft, confirmed: "false" }] },
    { ...report, rows: [{ ...draft, answers: -1 }] },
  ])("rejects stale or malformed responses", async response => {
    respond(response);
    setup();
    await screen.findByRole("alert");
    expect(screen.queryByText("An extra bedroom")).toBeNull();
  });

  it("loads a private map only on admin request and closes it on account change", async () => {
    const select = vi.fn().mockReturnThis();
    const eq = vi.fn().mockReturnThis();
    const order = vi.fn().mockReturnThis();
    from.mockReturnValue({ select, eq, order, abortSignal: () => Promise.resolve({ data: [
      { client_id: "one", service: "Planning", segment: "", situation: "An early inquiry", verified_at: null },
    ] }) });
    respond({ ...report, rows: [] });
    const { change } = setup(true);
    const open = await screen.findByText(/Preview onboarding/);
    expect(from).not.toHaveBeenCalled();
    fireEvent.click(open);
    await screen.findByText("An early inquiry");
    expect(eq).toHaveBeenCalledWith("client_id", "one");
    expect(select).toHaveBeenCalledWith("client_id,service,segment,situation,verified_at");
    respond({ ...report, client: "two", rows: [] });
    change("two");
    await screen.findByText(/Preview onboarding/);
    expect(screen.queryByText("An early inquiry")).toBeNull();
    expect(from).toHaveBeenCalledTimes(1);
  });

  it("distinguishes an empty map from a failed request", async () => {
    respond({ ...report, rows: [] });
    setup();
    await screen.findByText(/No situations have been shared/);
    expect(screen.queryByText(/Preview onboarding/)).toBeNull();
    expect(from).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
