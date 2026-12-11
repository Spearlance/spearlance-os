import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApprovalsPanel } from "../Approvals";
import { PortalError, dueText, daysUntil, type Call, type PortalPitch, type PortalProfile } from "@/lib/expertPortal";

const TODAY = new Date();
const ymd = (offset: number) => {
  const d = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const pitch = (over: Partial<PortalPitch> = {}): PortalPitch => ({
  id: "p1", stage: "needs_approval", outlet: "NH Builders Review (synthetic)", kind: "media_query",
  request_summary: "A reporter wants a contractor's view on rising costs.", request_detail: "Three questions. Reply in 150 words.",
  source_link: "https://outlet.invalid/query/1", deadline: ymd(2), is_overdue: false, match_rationale: "You have re-roofed 120 homes.",
  draft_text: "Costs are up 12% this year.", expert_input: null, approved_at: null, approved_name: null, approved_by_standing_permission: false,
  declined_at: null, declined_by: null, decline_reason: null, submitted_at: null, outcome_recorded_at: null, placement_url: null,
  updated_at: "2026-12-10T10:00:00Z", ...over,
});
const profile = (over: Partial<PortalProfile> = {}) => ({ approvals: [], waiting_count: 1 } as unknown as PortalProfile & typeof over);

let list: PortalPitch[] = [];
let calls: { action: string; fields: Record<string, unknown> }[] = [];
let replies: Record<string, (f: Record<string, unknown>) => unknown>;
const call: Call = (async (action: string, fields: Record<string, unknown> = {}) => {
  calls.push({ action, fields });
  if (action === "list_pitches") return { ok: true, pitches: list, waiting_count: list.filter((p) => p.stage === "needs_approval").length };
  const r = replies[action];
  if (!r) throw new Error("no reply");
  return r(fields);
}) as Call;

beforeEach(() => { list = []; calls = []; replies = {}; });

const show = async (onProfile = vi.fn()) => {
  render(<ApprovalsPanel profile={profile()} call={call} onProfile={onProfile} />);
  await waitFor(() => expect(calls.some((c) => c.action === "list_pitches")).toBe(true));
  return onProfile;
};

describe("due text", () => {
  it("counts whole days and says overdue, today, tomorrow", () => {
    const now = new Date(2026, 11, 10, 15, 0);
    expect(daysUntil("2026-12-13", now)).toBe(3);
    expect(dueText("2026-12-13", now)).toEqual({ text: "Due in 3 days", tone: "soon" });
    expect(dueText("2026-12-30", now)).toEqual({ text: "Due in 20 days", tone: "calm" });
    expect(dueText("2026-12-11", now)?.text).toBe("Due tomorrow");
    expect(dueText("2026-12-10", now)?.text).toBe("Due today");
    expect(dueText("2026-12-08", now)).toEqual({ text: "Overdue by 2 days", tone: "overdue" });
    expect(dueText(null, now)).toBeNull();
  });
});

describe("Approvals tab", () => {
  it("keeps the empty state when there is nothing", async () => {
    await show();
    expect(await screen.findByText("Nothing is waiting for your approval")).toBeInTheDocument();
  });

  it("says so, with a retry, when the list cannot be loaded", async () => {
    replies = {};
    const failing: Call = (async () => { throw new PortalError("unavailable"); }) as Call;
    render(<ApprovalsPanel profile={profile()} call={failing} onProfile={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load your approvals");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("shows a card to decide on: outlet, kind, summary, due indicator, why us, the wording and the notes area", async () => {
    list = [pitch()];
    await show();
    expect(await screen.findByText("Needs your approval")).toBeInTheDocument();
    expect(screen.getByText("NH Builders Review (synthetic)")).toBeInTheDocument();
    expect(screen.getByText("Press request")).toBeInTheDocument();
    expect(screen.getByText(/A reporter wants/)).toBeInTheDocument();
    expect(screen.getByText("Due in 2 days")).toBeInTheDocument();
    expect(screen.getByText("Why we thought of you")).toBeInTheDocument();
    expect(screen.getByText("You have re-roofed 120 homes.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Your quote/)).toHaveValue("Costs are up 12% this year.");
    expect(screen.getByLabelText("Add your own notes or quote")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Learn more/ })).toHaveAttribute("href", "https://outlet.invalid/query/1");
    expect(screen.getByRole("link", { name: /Learn more/ })).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(screen.getByRole("button", { name: /Approve/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not for me" })).toBeInTheDocument();
  });

  it("marks an overdue request clearly", async () => {
    list = [pitch({ deadline: ymd(-3), is_overdue: true })];
    await show();
    expect(await screen.findByText("Overdue by 3 days")).toBeInTheDocument();
  });

  it("never turns a javascript: address into a link", async () => {
    list = [pitch({ source_link: "javascript:alert(1)" })];
    await show();
    await screen.findByText("Needs your approval");
    expect(screen.queryByRole("link", { name: /Learn more/ })).toBeNull();
  });

  it("saves the expert's edit and notes", async () => {
    list = [pitch()];
    replies.save_pitch_input = (f) => ({ ok: true, pitch: pitch({ draft_text: (f.draft_text as string) ?? "Costs are up 12% this year.", expert_input: (f.expert_input as string) ?? null }), waiting_count: 1 });
    await show();
    const quote = await screen.findByLabelText(/Your quote/);
    fireEvent.change(quote, { target: { value: "Costs are up about 12%." } });
    fireEvent.click(screen.getByRole("button", { name: "Save my edit" }));
    await waitFor(() => expect(calls.find((c) => c.action === "save_pitch_input" && c.fields.draft_text)).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Add your own notes or quote"), { target: { value: "Mention 22 years." } });
    fireEvent.click(screen.getByRole("button", { name: "Save my notes" }));
    await waitFor(() => expect(calls.find((c) => c.action === "save_pitch_input" && c.fields.expert_input === "Mention 22 years.")).toBeTruthy());
  });

  it("approving needs a second step that shows the exact words and asks for a typed name", async () => {
    list = [pitch()];
    replies.approve_pitch = () => ({ ok: true, pitch: pitch({ stage: "approved", approved_at: "2026-12-11T10:00:00Z", approved_name: "Ann Expert" }), waiting_count: 0 });
    const onProfile = await show();
    fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));
    const group = await screen.findByRole("group", { name: "Confirm your approval" });
    expect(within(group).getByText("Costs are up 12% this year.")).toBeInTheDocument();
    expect(within(group).getByText(/We will submit this in your name/)).toBeInTheDocument();
    const go = within(group).getByRole("button", { name: /Approve and send it in my name/ });
    expect(go).toBeDisabled();
    expect(calls.some((c) => c.action === "approve_pitch")).toBe(false);
    fireEvent.change(within(group).getByLabelText("Type your full name to approve"), { target: { value: "A" } });
    expect(go).toBeDisabled();
    fireEvent.change(within(group).getByLabelText("Type your full name to approve"), { target: { value: "Ann Expert" } });
    expect(go).toBeEnabled();
    fireEvent.click(go);
    await waitFor(() => expect(calls.find((c) => c.action === "approve_pitch")).toBeTruthy());
    const sent = calls.find((c) => c.action === "approve_pitch")!;
    expect(sent.fields).toEqual({ pitch_id: "p1", typed_name: "Ann Expert", shown_text: "Costs are up 12% this year." });
    await waitFor(() => expect(onProfile).toHaveBeenCalledWith(expect.objectContaining({ waiting_count: 0 })));
    expect(await screen.findByText("You approved it", { exact: false })).toBeInTheDocument();
  });

  it("saves an unsaved edit before showing the words to approve, and approves exactly the saved words", async () => {
    list = [pitch()];
    replies.save_pitch_input = (f) => ({ ok: true, pitch: pitch({ draft_text: f.draft_text as string }), waiting_count: 1 });
    await show();
    fireEvent.change(await screen.findByLabelText(/Your quote/), { target: { value: "My own wording." } });
    fireEvent.click(screen.getByRole("button", { name: /^Approve$/ }));
    const group = await screen.findByRole("group", { name: "Confirm your approval" });
    expect(within(group).getByText("My own wording.")).toBeInTheDocument();
    expect(calls.find((c) => c.action === "save_pitch_input")?.fields.draft_text).toBe("My own wording.");
  });

  it("goes back from the confirm step without approving", async () => {
    list = [pitch()];
    await show();
    fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Go back" }));
    expect(screen.getByLabelText(/Your quote/)).toBeInTheDocument();
    expect(calls.some((c) => c.action === "approve_pitch")).toBe(false);
  });

  it("tells the expert, and reloads, when the wording changed under them", async () => {
    list = [pitch()];
    replies.approve_pitch = () => { throw new PortalError("changed"); };
    await show();
    fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));
    fireEvent.change(await screen.findByLabelText("Type your full name to approve"), { target: { value: "Ann Expert" } });
    list = [pitch({ draft_text: "Staff changed this.", updated_at: "2026-12-11T11:00:00Z" })];
    fireEvent.click(screen.getByRole("button", { name: /Approve and send it in my name/ }));
    expect(await screen.findByText(/The wording changed while you were looking at it/)).toBeInTheDocument();
    await waitFor(() => expect(calls.filter((c) => c.action === "list_pitches").length).toBe(2));
    expect(await screen.findByDisplayValue("Staff changed this.")).toBeInTheDocument();
  });

  it("declines with an optional reason", async () => {
    list = [pitch()];
    replies.decline_pitch = (f) => ({ ok: true, pitch: pitch({ stage: "declined", declined_by: "expert", decline_reason: (f.reason as string) ?? null }), waiting_count: 0 });
    await show();
    fireEvent.click(await screen.findByRole("button", { name: "Not for me" }));
    fireEvent.change(screen.getByLabelText(/Tell us why/), { target: { value: "Travelling." } });
    fireEvent.click(screen.getByRole("button", { name: "Decline this one" }));
    await waitFor(() => expect(calls.find((c) => c.action === "decline_pitch")?.fields).toEqual({ pitch_id: "p1", reason: "Travelling." }));
    expect(await screen.findByText("Not going ahead")).toBeInTheDocument();
    expect(screen.getByText(/Your reason: "Travelling."/)).toBeInTheDocument();
  });

  it("shows a pitch being prepared without any wording", async () => {
    list = [pitch({ id: "p2", stage: "preparing", draft_text: null })];
    await show();
    expect(await screen.findByText("In progress")).toBeInTheDocument();
    expect(screen.getByText(/We're preparing something for you/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Approve$/ })).toBeNull();
  });

  it("shows a timeline for what is approved and submitted, and a link for what is published", async () => {
    list = [
      pitch({ id: "p3", stage: "submitted", approved_at: "2026-12-05T10:00:00Z", approved_name: "Ann Expert", submitted_at: "2026-12-06T10:00:00Z" }),
      pitch({ id: "p4", stage: "published", outlet: "Daily Gazette (synthetic)", approved_at: "2026-12-01T10:00:00Z", submitted_at: "2026-12-02T10:00:00Z", outcome_recorded_at: "2026-12-08T10:00:00Z", placement_url: "https://gazette.invalid/story" }),
    ];
    await show();
    expect(await screen.findByText("In progress")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Published" })).toBeInTheDocument();
    const submitted = screen.getAllByRole("list", { name: "Progress" })[0];
    expect(within(submitted).getByText(/Submitted/)).toBeInTheDocument();
    expect(within(submitted).getByText(/You approved it/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Read it live/ })).toHaveAttribute("href", "https://gazette.invalid/story");
  });

  it("shows closed requests quietly", async () => {
    list = [pitch({ id: "p5", stage: "declined", declined_by: "outlet" }), pitch({ id: "p6", stage: "expired" })];
    await show();
    expect(await screen.findByText("The outlet chose someone else this time.")).toBeInTheDocument();
    expect(screen.getByText("The outlet did not take it up in time.")).toBeInTheDocument();
  });
});
