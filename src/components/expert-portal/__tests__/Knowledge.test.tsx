import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { KnowledgePanel } from "../Knowledge";
import { Overview, waitingKnowledge, waitingPitches } from "../Sections";
import { PortalError, mergeWaiting, type Call, type PortalKnowledge, type PortalProfile } from "@/lib/expertPortal";

const item = (over: Partial<PortalKnowledge> = {}): PortalKnowledge => ({
  id: "k1", statement: "Always check county rules before pulling a permit.", topic: "permits", item_type: "fact",
  source_excerpt: "Always check the county rules first", interview_title: "Interview about permits", interview_date: "2026-12-01",
  state: "needs_you", team_review_pending: false, confirmed_at: null, reject_reason: null, updated_at: "2026-12-10T10:00:00Z", ...over,
});
const baseProfile = (over: Partial<PortalProfile> = {}) =>
  ({ approvals: [], waiting_count: 2, waiting_pitches: 0, waiting_knowledge: 2, ...over } as unknown as PortalProfile);

let list: PortalKnowledge[] = [];
let calls: { action: string; fields: Record<string, unknown> }[] = [];
let replies: Record<string, (f: Record<string, unknown>) => unknown>;
const call: Call = (async (action: string, fields: Record<string, unknown> = {}) => {
  calls.push({ action, fields });
  if (action === "list_knowledge") return { ok: true, items: list, waiting_count: list.filter((i) => i.state === "needs_you").length, waiting_pitches: 0, waiting_knowledge: list.filter((i) => i.state === "needs_you").length };
  const r = replies[action];
  if (!r) throw new Error("no reply");
  return r(fields);
}) as Call;

beforeEach(() => { list = []; calls = []; replies = {}; });

const show = async (onProfile = vi.fn()) => {
  render(<KnowledgePanel profile={baseProfile()} call={call} onProfile={onProfile} />);
  await waitFor(() => expect(calls.some((c) => c.action === "list_knowledge")).toBe(true));
  return onProfile;
};

describe("Your knowledge tab", () => {
  it("invites the expert to wait when there is nothing", async () => {
    await show();
    expect(await screen.findByText("Nothing to check yet")).toBeInTheDocument();
  });

  it("says so, with a retry, when the list cannot be loaded", async () => {
    call.length; // keep the helper referenced
    const failing: Call = (async () => { throw new Error("down"); }) as Call;
    render(<KnowledgePanel profile={baseProfile()} call={failing} onProfile={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load your statements.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("shows each statement to check with the interview and the passage it came from", async () => {
    list = [item()];
    await show();
    const group = await screen.findByRole("region", { name: "Please check these" });
    expect(within(group).getByText("Always check county rules before pulling a permit.")).toBeInTheDocument();
    expect(within(group).getByText(/From your interview on Dec 1, 2026: Interview about permits/)).toBeInTheDocument();
    expect(within(group).getByText("Always check the county rules first")).toBeInTheDocument();
    for (const name of ["This is right", "Correct the wording", "That's not right"]) expect(within(group).getByRole("button", { name })).toBeInTheDocument();
  });

  it("confirms with a typed name and the exact words shown", async () => {
    list = [item()];
    replies.review_knowledge = () => ({ ok: true, item: item({ state: "confirmed", confirmed_at: "2026-12-11T10:00:00Z" }), waiting_count: 0, waiting_pitches: 0, waiting_knowledge: 0 });
    const onProfile = await show();
    fireEvent.click(await screen.findByRole("button", { name: "This is right" }));
    const confirm = screen.getByRole("button", { name: "Confirm this statement" });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Type your full name to confirm"), { target: { value: "Sam Sample" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(calls.some((c) => c.action === "review_knowledge")).toBe(true));
    expect(calls.find((c) => c.action === "review_knowledge")!.fields).toEqual({
      item_id: "k1", decision: "confirm", typed_name: "Sam Sample", shown_text: "Always check county rules before pulling a permit.",
    });
    expect(await screen.findByRole("region", { name: "Confirmed" })).toBeInTheDocument();
    expect(onProfile).toHaveBeenCalledWith(expect.objectContaining({ waiting_count: 0, waiting_knowledge: 0 }));
  });

  it("sends the corrected wording with the old wording it was shown", async () => {
    list = [item()];
    replies.review_knowledge = (f) => ({ ok: true, item: item({ statement: f.statement as string, state: "confirmed", team_review_pending: true, confirmed_at: "2026-12-11T10:00:00Z" }), waiting_count: 0, waiting_pitches: 0, waiting_knowledge: 0 });
    await show();
    fireEvent.click(await screen.findByRole("button", { name: "Correct the wording" }));
    const save = screen.getByRole("button", { name: "Save my wording" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Your wording"), { target: { value: "Always check county rules and keep copies." } });
    fireEvent.change(screen.getByLabelText("Type your full name to confirm your wording"), { target: { value: "Sam Sample" } });
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.action === "review_knowledge")).toBe(true));
    expect(calls.find((c) => c.action === "review_knowledge")!.fields).toMatchObject({
      decision: "correct", statement: "Always check county rules and keep copies.", shown_text: "Always check county rules before pulling a permit.", typed_name: "Sam Sample",
    });
    expect(await screen.findByText(/Our team is checking your wording before we use it/)).toBeInTheDocument();
  });

  it("rejects with an optional reason", async () => {
    list = [item()];
    replies.review_knowledge = () => ({ ok: true, item: item({ state: "not_right", reject_reason: "Not how I would put it" }), waiting_count: 0, waiting_pitches: 0, waiting_knowledge: 0 });
    await show();
    fireEvent.click(await screen.findByRole("button", { name: "That's not right" }));
    fireEvent.change(screen.getByLabelText(/What is wrong with it/), { target: { value: "Not how I would put it" } });
    fireEvent.click(screen.getByRole("button", { name: "Say it is not right" }));
    await waitFor(() => expect(calls.some((c) => c.action === "review_knowledge")).toBe(true));
    expect(calls.find((c) => c.action === "review_knowledge")!.fields).toEqual({ item_id: "k1", decision: "reject", reason: "Not how I would put it" });
    expect(await screen.findByText(/Your reason: "Not how I would put it"/)).toBeInTheDocument();
  });

  it("tells the expert when the wording changed under them, and reloads", async () => {
    list = [item()];
    replies.review_knowledge = () => { throw new PortalError("changed", []); };
    await show();
    fireEvent.click(await screen.findByRole("button", { name: "This is right" }));
    fireEvent.change(screen.getByLabelText("Type your full name to confirm"), { target: { value: "Sam Sample" } });
    list = [item({ statement: "Always check the county rules, and call first." })];
    fireEvent.click(screen.getByRole("button", { name: "Confirm this statement" }));
    expect(await screen.findByText(/nothing was confirmed/i)).toBeInTheDocument();
    expect(await screen.findByText("Always check the county rules, and call first.")).toBeInTheDocument();
    expect(calls.filter((c) => c.action === "list_knowledge").length).toBe(2);
  });

  it("never shows an internal field", async () => {
    list = [item(), item({ id: "k2", statement: "Second one.", state: "confirmed", confirmed_at: "2026-12-11T10:00:00Z" })];
    await show();
    await screen.findByText("Second one.");
    expect(document.body.textContent).not.toMatch(/team_status|expert_status|sensitivity|proposed_by|statement_hash|is_usable/);
  });
});

describe("waiting counts", () => {
  it("splits the total into pitches and statements, and tolerates an older answer", () => {
    expect(waitingPitches(baseProfile({ waiting_count: 3, waiting_pitches: 1, waiting_knowledge: 2 }))).toBe(1);
    expect(waitingKnowledge(baseProfile({ waiting_count: 3, waiting_pitches: 1, waiting_knowledge: 2 }))).toBe(2);
    const old = { approvals: [], waiting_count: 2 } as unknown as PortalProfile;
    expect(waitingPitches(old)).toBe(2);
    expect(waitingKnowledge(old)).toBe(0);
  });
  it("merges counts from an answer, and returns the same profile when nothing changed", () => {
    const p = baseProfile({ waiting_count: 2, waiting_pitches: 0, waiting_knowledge: 2 });
    expect(mergeWaiting(p, { waiting_count: 1, waiting_pitches: 0, waiting_knowledge: 1 })).toEqual(expect.objectContaining({ waiting_count: 1, waiting_knowledge: 1 }));
    expect(mergeWaiting(p, { waiting_count: 2, waiting_pitches: 0, waiting_knowledge: 2 })).toBe(p);
    expect(mergeWaiting(p, {})).toBe(p);
  });
  it("the Overview card counts both kinds and says which", () => {
    const profile = {
      expert: { name: "Sam Sample", role_title: null, description: null, review: "awaiting_review" },
      details: { short_bio: null, long_bio: null, headshot_url: null, preferred_topics: [], availability_notes: null, review: "awaiting_review" },
      credentials: [], memberships: [], profile_links: [], permissions: [], media_features: [], images: [], approvals: [],
      waiting_count: 3, waiting_pitches: 1, waiting_knowledge: 2,
    } as unknown as PortalProfile;
    const goTo = vi.fn();
    render(<Overview profile={profile} goTo={goTo} />);
    const card = screen.getByText("Waiting for you").closest("section") ?? document.body;
    expect(within(card).getByText("3")).toBeInTheDocument();
    expect(within(card).getByText("1 pitch needs your approval.")).toBeInTheDocument();
    expect(within(card).getByText("2 statements need you to check it.")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Check your statements" }));
    expect(goTo).toHaveBeenCalledWith("knowledge");
    fireEvent.click(within(card).getByRole("button", { name: "See the pitches" }));
    expect(goTo).toHaveBeenCalledWith("approvals");
  });
});
