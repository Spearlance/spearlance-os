import type { ReactElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

type Reply = { data: unknown; error: unknown };

const api = vi.hoisted(() => ({
  pipeline: { data: null as unknown, error: null as unknown },
  summary: { data: null as unknown, error: null as unknown },
  calls: [] as { operation: string; input: Record<string, unknown> }[],
  rpcCalls: [] as string[],
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const invoke = async (_name: string, options: { body: { operation: string; input: Record<string, unknown> } }) => {
    api.calls.push({ operation: options.body.operation, input: options.body.input });
    return { data: { ok: true, data: {} }, error: null } as Reply;
  };
  const rpc = (name: string) => {
    api.rpcCalls.push(name);
    if (name === "fulfillment_pitch_pipeline") return Promise.resolve(api.pipeline);
    if (name === "fulfillment_authority_building_summary") return Promise.resolve(api.summary);
    return Promise.resolve({ data: null, error: null });
  };
  return { supabase: { from: () => ({}), rpc, functions: { invoke } } };
});

import { EditScopeValue } from "../shared/edit/EditScope";
import { PitchesView } from "../authority/pitches/PitchesView";
import { OpportunityForm } from "../authority/AuthorityForms";
import { actionsFor, approvalEvidence, dueLabel, outcomesFor, parsePipeline, PITCH_STAGES, type PitchRow } from "@/lib/fulfillment/pitches";

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

const CLIENT = "c1";
const pitch = (over: Partial<PitchRow> = {}): PitchRow => ({
  id: "p1", client_id: CLIENT, opportunity_id: "o1", entity_id: "e1", expert_name: "Alex Example", stage: "awaiting_approval", match_score: 88,
  match_rationale: "Runs the crew.", draft_text: "Costs are up.", draft_last_edited_by: "agent", expert_input: "My note.", approved_at: null, approved_via: null,
  approved_name: null, approved_by: null, approved_by_name: null, approval_permission_id: null, approval_valid: false, standing_permission_active: false,
  standing_permission_id: null, declined_at: null, declined_by: null, decline_reason: null, withdrawn_at: null, withdrawn_reason: null, submitted_at: null,
  submitted_by_kind: null, submission_channel: null, provider_submission_id: null, outcome_recorded_at: null, placement_url: null, media_feature_id: null,
  media_feature_verification: null, task_ref_id: null, deadline: "2026-12-14", days_until_deadline: 3, is_overdue: false, outlet: "NH Builders Review (synthetic)",
  opportunity_title: "Rising costs", opportunity_kind: "media_query", provider: "featured", updated_at: "2026-12-10T10:00:00Z", created_at: "2026-12-09T10:00:00Z", ...over,
});
const opp = (pitches: PitchRow[]) => ({
  id: "o1", title: "Rising costs", outlet: "NH Builders Review (synthetic)", provider: "featured", provider_result_id: "FEAT-1", opportunity_kind: "media_query",
  opportunity_stage: "qualified", opportunity_deadline: "2026-12-14", request_summary: "A reporter wants a contractor.", request_detail: "Three questions.",
  internal_notes: "STAFF ONLY NOTE", source_link: "https://outlet.invalid/q", pitches,
});
const setPipeline = (pitches: PitchRow[]) => {
  api.pipeline = { data: { opportunities: [opp(pitches)], counts_by_stage: Object.fromEntries(pitches.map((p) => [p.stage, 1])), as_of: "2026-12-11" }, error: null };
};
const summary = {
  from: "2026-09-12", to: "2026-12-11", opportunities_recorded: 6, pitches_by_stage: { awaiting_approval: 2 }, approvals: { total: 3, by_expert: 2, under_standing_permission: 1 },
  submissions: 2, selected: 1, with_outcome: 2, selection_rate: 0.5, placements: 1, placements_verified: 0, overdue_now: 1, waiting_for_expert_now: 2,
};

function show(ui: ReactElement, canEdit = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><EditScopeValue value={{ clientId: CLIENT, canEdit }}>{ui}</EditScopeValue></QueryClientProvider>);
}
const open = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /Alex Example/ }));
  return screen.findByText("The opportunity");
};
const calls = (op: string) => api.calls.filter((c) => c.operation === op).map((c) => c.input);

beforeEach(() => {
  api.calls = []; api.rpcCalls = [];
  api.summary = { data: summary, error: null };
  setPipeline([pitch()]);
});

describe("pitch rules for the screen", () => {
  it("offers, per stage, only what the server would accept", () => {
    const a = (stage: PitchRow["stage"], extra: Partial<PitchRow> = {}) => actionsFor({ stage, draft_text: "x", standing_permission_active: false, ...extra });
    expect(a("matched")).toEqual(["save_draft", "withdraw"]);
    expect(a("drafting")).toEqual(["save_draft", "request_approval", "withdraw"]);
    expect(actionsFor({ stage: "drafting", draft_text: "", standing_permission_active: false })).toEqual(["save_draft", "withdraw"]);
    expect(a("awaiting_approval")).toEqual(["save_draft", "withdraw"]);
    expect(a("awaiting_approval", { standing_permission_active: true })).toEqual(["save_draft", "approve_under_permission", "withdraw"]);
    expect(a("approved", { standing_permission_active: true })).toEqual(["save_draft", "record_submission", "withdraw"]);
    expect(a("submitted")).toEqual(["record_outcome"]);
    expect(a("selected")).toEqual(["record_outcome"]);
    for (const s of ["published", "declined", "expired", "withdrawn"] as const) expect(a(s)).toEqual([]);
    expect(PITCH_STAGES.every((s) => !actionsFor({ stage: s, draft_text: "x", standing_permission_active: true }).includes("approve_under_permission" as never) || s === "awaiting_approval")).toBe(true);
  });
  it("only offers published after selected", () => {
    expect(outcomesFor("submitted").map((o) => o.value)).toEqual(["selected", "declined", "expired"]);
    expect(outcomesFor("selected").map((o) => o.value)).toEqual(["published"]);
    expect(outcomesFor("approved")).toEqual([]);
  });
  it("words the deadline and the approval evidence", () => {
    expect(dueLabel({ deadline: "2026-12-09", days_until_deadline: -2, is_overdue: true })).toBe("Overdue by 2 days");
    expect(dueLabel({ deadline: "2026-12-12", days_until_deadline: 1, is_overdue: false })).toBe("Due tomorrow");
    expect(dueLabel({ deadline: null, days_until_deadline: null, is_overdue: false })).toBeNull();
    const f = (iso: string) => `on ${iso.slice(0, 10)}`;
    expect(approvalEvidence({ approved_at: "2026-12-10T10:00:00Z", approved_via: "expert_portal", approved_name: "Sam Sample", approved_by_name: null, approval_valid: true }, f)).toContain('signing as "Sam Sample"');
    expect(approvalEvidence({ approved_at: "2026-12-10T10:00:00Z", approved_via: "standing_permission", approved_name: null, approved_by_name: "Fiona", approval_valid: true }, f)).toContain("Fiona approved it under the expert's standing permission");
    expect(approvalEvidence({ approved_at: null, approved_via: null, approved_name: null, approved_by_name: null, approval_valid: false }, f)).toBeNull();
  });
  it("parses an empty answer to an empty pipeline", () => {
    expect(parsePipeline(null)).toEqual({ opportunities: [], countsByStage: {} });
  });
});

describe("Pitches view", () => {
  it("shows the summary strip and the pitches with stage, provider and deadline", async () => {
    show(<PitchesView clientId={CLIENT} />);
    expect(await screen.findByRole("region", { name: "Authority building summary" })).toBeInTheDocument();
    expect(screen.getByText("Selection rate").nextSibling).toHaveTextContent("50%");
    expect(screen.getByText("0 verified by a person")).toBeInTheDocument();
    const row = (await screen.findByRole("button", { name: /Alex Example/ })).closest("tr")!;
    expect(within(row).getByText("Awaiting expert approval")).toBeInTheDocument();
    expect(within(row).getByText("Featured")).toBeInTheDocument();
    expect(within(row).getByText(/Due in 3 days/)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Filter by stage" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Filter by provider" })).toBeInTheDocument();
  });

  it("marks an overdue pitch", async () => {
    setPipeline([pitch({ is_overdue: true, days_until_deadline: -2 })]);
    show(<PitchesView clientId={CLIENT} />);
    expect(await screen.findByText(/Overdue by 2 days/)).toBeInTheDocument();
  });

  it("says so when there are none", async () => {
    api.pipeline = { data: { opportunities: [], counts_by_stage: {} }, error: null };
    show(<PitchesView clientId={CLIENT} />);
    expect(await screen.findByText(/No pitches yet/)).toBeInTheDocument();
  });

  it("says so, with a retry, when the pipeline cannot be loaded", async () => {
    api.pipeline = { data: null, error: { message: "x" } };
    show(<PitchesView clientId={CLIENT} />);
    expect(await screen.findByText("The pitches could not be loaded.")).toBeInTheDocument();
  });

  it("opens a panel with the request, internal notes labelled staff-only, the match and the expert's own notes (read only)", async () => {
    show(<PitchesView clientId={CLIENT} />);
    await open();
    expect(screen.getByText("A reporter wants a contractor.")).toBeInTheDocument();
    expect(screen.getByText("STAFF ONLY NOTE")).toBeInTheDocument();
    expect(screen.getByText(/Internal notes \(staff and agents only; the expert never sees these\)/)).toBeInTheDocument();
    expect(screen.getByText("88 of 100")).toBeInTheDocument();
    expect(screen.getByText("My note.")).toBeInTheDocument();
    expect(screen.getByText(/Not approved\. Nothing is submitted until the expert approves/)).toBeInTheDocument();
    expect(screen.getByLabelText("Pitch or quote prepared for the expert")).toHaveValue("Costs are up.");
  });

  it("has no approve button for the expert's own approval, and none under permission without an active permission", async () => {
    show(<PitchesView clientId={CLIENT} />);
    await open();
    expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeInTheDocument();
  });

  it("approves under an active standing permission only after a confirmation", async () => {
    setPipeline([pitch({ standing_permission_active: true })]);
    show(<PitchesView clientId={CLIENT} />);
    await open();
    expect(screen.getByText(/active standing permission/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve under standing permission" }));
    const group = screen.getByRole("group", { name: "Approve under standing permission" });
    expect(within(group).getByText(/recorded in your name/)).toBeInTheDocument();
    expect(calls("approve_pitch_under_permission")).toHaveLength(0);
    fireEvent.click(within(group).getByRole("button", { name: "Confirm approval" }));
    await waitFor(() => expect(calls("approve_pitch_under_permission")).toHaveLength(1));
    expect(calls("approve_pitch_under_permission")[0]).toMatchObject({ client_id: CLIENT, pitch_id: "p1", expected_updated_at: "2026-12-10T10:00:00Z" });
  });

  it("warns that editing an approved pitch voids the approval, and shows the evidence", async () => {
    setPipeline([pitch({ stage: "approved", approved_at: "2026-12-10T10:00:00Z", approved_via: "expert_portal", approved_name: "Alex Example", approval_valid: true })]);
    show(<PitchesView clientId={CLIENT} />);
    await open();
    expect(screen.getByText(/Editing an approved pitch voids the approval/)).toBeInTheDocument();
    expect(screen.getByText(/signing as "Alex Example"/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Pitch or quote prepared for the expert"), { target: { value: "Costs are up a lot." } });
    fireEvent.click(screen.getByRole("button", { name: "Save wording" }));
    await waitFor(() => expect(calls("save_pitch_draft")).toHaveLength(1));
    expect(calls("save_pitch_draft")[0]).toMatchObject({ pitch_id: "p1", draft_text: "Costs are up a lot." });
  });

  it("requests approval for a drafted pitch, but not while the wording is unsaved", async () => {
    setPipeline([pitch({ stage: "drafting" })]);
    show(<PitchesView clientId={CLIENT} />);
    await open();
    fireEvent.change(screen.getByLabelText("Pitch or quote prepared for the expert"), { target: { value: "Changed" } });
    expect(screen.getByRole("button", { name: "Request approval" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Pitch or quote prepared for the expert"), { target: { value: "Costs are up." } });
    fireEvent.click(screen.getByRole("button", { name: "Request approval" }));
    await waitFor(() => expect(calls("request_pitch_approval")).toHaveLength(1));
  });

  it("records a submission with a channel", async () => {
    setPipeline([pitch({ stage: "approved", approved_at: "2026-12-10T10:00:00Z", approved_via: "expert_portal", approved_name: "Alex Example", approval_valid: true })]);
    show(<PitchesView clientId={CLIENT} />);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Record submission" }));
    const group = screen.getByRole("group", { name: "Record submission" });
    fireEvent.change(within(group).getByLabelText(/Provider submission id/), { target: { value: "SUB-9" } });
    fireEvent.click(within(group).getByRole("button", { name: "Record submission" }));
    await waitFor(() => expect(calls("record_pitch_submission")).toHaveLength(1));
    expect(calls("record_pitch_submission")[0]).toMatchObject({ pitch_id: "p1", submission_channel: "email", provider_submission_id: "SUB-9" });
  });

  it("records 'selected' for a submitted pitch, and needs a real address to record 'published'", async () => {
    setPipeline([pitch({ stage: "selected", submitted_at: "2026-12-10T10:00:00Z", submitted_by_kind: "agent", submission_channel: "email", approved_at: "2026-12-09T10:00:00Z", approved_via: "expert_portal", approved_name: "A B", approval_valid: true })]);
    show(<PitchesView clientId={CLIENT} />);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Record outcome" }));
    const group = screen.getByRole("group", { name: "Record outcome" });
    const go = within(group).getByRole("button", { name: "Record outcome" });
    expect(go).toBeDisabled();
    fireEvent.change(within(group).getByLabelText("Address of the placement"), { target: { value: "not a url" } });
    expect(go).toBeDisabled();
    fireEvent.change(within(group).getByLabelText("Address of the placement"), { target: { value: "https://news.invalid/story" } });
    expect(within(group).getByText(/Needs review/)).toBeInTheDocument();
    fireEvent.click(go);
    await waitFor(() => expect(calls("record_pitch_outcome")).toHaveLength(1));
    expect(calls("record_pitch_outcome")[0]).toMatchObject({ pitch_id: "p1", outcome: "published", placement_url: "https://news.invalid/story" });
  });

  it("withdraws after a confirmation with an optional reason", async () => {
    show(<PitchesView clientId={CLIENT} />);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
    const group = screen.getByRole("group", { name: "Withdraw pitch" });
    fireEvent.change(within(group).getByLabelText(/Reason/), { target: { value: "Expert unavailable" } });
    fireEvent.click(within(group).getByRole("button", { name: "Withdraw pitch" }));
    await waitFor(() => expect(calls("withdraw_pitch")).toHaveLength(1));
    expect(calls("withdraw_pitch")[0]).toMatchObject({ pitch_id: "p1", reason: "Expert unavailable" });
  });

  it("shows a published pitch with its placement and no actions", async () => {
    setPipeline([pitch({ stage: "published", placement_url: "https://news.invalid/story", media_feature_id: "m1", media_feature_verification: "provider_reported", submitted_at: "2026-12-10T10:00:00Z", submitted_by_kind: "agent", submission_channel: "featured" })]);
    show(<PitchesView clientId={CLIENT} />);
    await open();
    expect(screen.getByText(/Recorded/)).toBeInTheDocument();
    expect(screen.queryByText("Actions")).toBeNull();
  });

  it("gives a read-only viewer no controls at all", async () => {
    setPipeline([pitch({ stage: "approved", approved_at: "2026-12-10T10:00:00Z", approved_via: "expert_portal", approved_name: "A B", approval_valid: true, standing_permission_active: true })]);
    show(<PitchesView clientId={CLIENT} />, false);
    await open();
    expect(screen.queryByRole("button", { name: /Record submission|Withdraw|Save wording|Approve/ })).toBeNull();
    expect(screen.queryByLabelText("Pitch or quote prepared for the expert")).toBeNull();
  });

  it("limits the list to one expert on the expert's own page, without the summary", async () => {
    api.pipeline = { data: { opportunities: [opp([pitch(), pitch({ id: "p2", entity_id: "e2", expert_name: "Sam Sample" })]), ], counts_by_stage: {} }, error: null };
    show(<PitchesView clientId={CLIENT} entityId="e2" />);
    // The expert column is left out here, so count the rows: the header and Sam Sample's one pitch.
    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(2));
    expect(screen.queryByText("Alex Example")).toBeNull();
    expect(api.rpcCalls).not.toContain("fulfillment_authority_building_summary");
  });
});

describe("Opportunity form: pitch fields", () => {
  it("shows provider, kind, outlet, request and internal notes only behind the flag", () => {
    const { unmount } = show(<OpportunityForm entities={[]} onOpenChange={() => undefined} pitchFields />);
    expect(screen.getByLabelText(/Internal notes \(staff and agents only/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Outlet/)).toBeInTheDocument();
    expect(screen.getByLabelText(/What is being asked/)).toBeInTheDocument();
    unmount();
    show(<OpportunityForm entities={[]} onOpenChange={() => undefined} />);
    expect(screen.queryByLabelText(/Internal notes/)).toBeNull();
  });
});

describe("Pitch panel: the statements a wording relies on", () => {
  it("lists them and warns when any is not confirmed by both the team and the expert", async () => {
    setPipeline([pitch({
      unverified_knowledge_count: 1,
      knowledge_items: [
        { id: "k1", statement: "Alex has re-roofed 120 homes.", topic: null, team_status: "confirmed", expert_status: "confirmed", is_usable: true },
        { id: "k2", statement: "Spring brings delays.", topic: null, team_status: "confirmed", expert_status: "awaiting", is_usable: false },
      ],
    })]);
    show(<PitchesView clientId={CLIENT} />);
    await open();
    const group = screen.getByRole("group", { name: "Statements this wording relies on" });
    expect(within(group).getByRole("note")).toHaveTextContent("1 statement is not confirmed by both the team and the expert.");
    expect(within(group).getByText("Confirmed by both")).toBeInTheDocument();
    expect(within(group).getByText("Not confirmed by both")).toBeInTheDocument();
    expect(within(group).getByText("Spring brings delays.")).toBeInTheDocument();
  });

  it("shows no warning when every statement is usable, and nothing when there are none", async () => {
    setPipeline([pitch({ unverified_knowledge_count: 0, knowledge_items: [{ id: "k1", statement: "Fine.", topic: null, team_status: "confirmed", expert_status: "confirmed", is_usable: true }] })]);
    const { unmount } = show(<PitchesView clientId={CLIENT} />);
    await open();
    expect(within(screen.getByRole("group", { name: "Statements this wording relies on" })).queryByRole("note")).toBeNull();
    unmount();
    setPipeline([pitch()]);
    show(<PitchesView clientId={CLIENT} />);
    await open();
    expect(screen.queryByRole("group", { name: "Statements this wording relies on" })).toBeNull();
  });
});
