import type { ReactElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

type Reply = { data: unknown; error: unknown };

const api = vi.hoisted(() => ({
  interviews: { data: null as unknown, error: null as unknown },
  interview: { data: null as unknown, error: null as unknown },
  knowledge: { data: null as unknown, error: null as unknown },
  handlers: {} as Record<string, (input: Record<string, unknown>) => Reply>,
  calls: [] as { operation: string; input: Record<string, unknown> }[],
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const invoke = async (_name: string, options: { body: { operation: string; input: Record<string, unknown> } }) => {
    api.calls.push({ operation: options.body.operation, input: options.body.input });
    const h = api.handlers[options.body.operation];
    return h ? h(options.body.input) : ({ data: { ok: true, data: {} }, error: null } as Reply);
  };
  const rpc = (name: string) => {
    if (name === "fulfillment_list_expert_interviews") return Promise.resolve(api.interviews);
    if (name === "fulfillment_get_expert_interview") return Promise.resolve(api.interview);
    if (name === "fulfillment_list_expert_knowledge") return Promise.resolve(api.knowledge);
    return Promise.resolve({ data: null, error: null });
  };
  return { supabase: { from: () => ({}), rpc, functions: { invoke } } };
});

import { EditScopeValue } from "../shared/edit/EditScope";
import { InterviewsTab } from "../authority/experts/InterviewsTab";
import { KnowledgeTab } from "../authority/experts/KnowledgeTab";
import {
  cleanCaptions, groupOf, knowledgeActionsFor, knowledgeStatusLine, parseKnowledge, retentionLine, type InterviewRow, type KnowledgeRow,
} from "@/lib/fulfillment/interviews";

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

const CLIENT = "c1";
const ENTITY = "e1";
const iv = (over: Partial<InterviewRow> = {}): InterviewRow => ({
  id: "i1", client_id: CLIENT, entity_id: ENTITY, title: "Interview about permits", interview_date: "2026-12-01", interviewer_name: "Fiona", format: "call",
  topics: ["permits"], status: "completed", transcript_status: "ready", transcript_source: "pasted", transcript_chars: 1200, has_media: false, media_pending: false,
  media_expired: false, media_mime: null, media_bytes: null, media_delete_after: null, media_purged_at: null, days_until_media_deleted: null,
  knowledge_counts: { total: 3, proposed: 1, waiting_expert: 1, usable: 1, rejected: 0 }, updated_at: "2026-12-10T10:00:00Z", created_at: "2026-12-01T10:00:00Z", ...over,
});
const kn = (over: Partial<KnowledgeRow> = {}): KnowledgeRow => ({
  id: "k1", client_id: CLIENT, entity_id: ENTITY, interview_id: "i1", interview_title: "Interview about permits", interview_date: "2026-12-01",
  statement: "Always check county rules before pulling a permit.", topic: "permits", item_type: "fact", source_excerpt: "Always check the county rules first", source_offset: 55,
  sensitivity: "public", team_status: "proposed", team_confirmed_by_name: null, team_confirmed_at: null, expert_status: "not_asked", expert_confirmed_at: null,
  expert_confirmed_name: null, reject_reason: null, rejected_by: null, proposed_by_kind: "agent", is_usable: false, updated_at: "2026-12-10T10:00:00Z", ...over,
});
const setInterviews = (rows: InterviewRow[]) => { api.interviews = { data: { interviews: rows }, error: null }; };
const setKnowledge = (rows: KnowledgeRow[]) => {
  api.knowledge = { data: { items: rows, counts: { total: rows.length, proposed: 0, waiting_expert: 0, usable: 0, rejected: 0 } }, error: null };
};
const ok = (data: unknown = {}): Reply => ({ data: { ok: true, data }, error: null });

function show(ui: ReactElement, canEdit = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><EditScopeValue value={{ clientId: CLIENT, canEdit }}>{ui}</EditScopeValue></QueryClientProvider>);
}
const calls = (op: string) => api.calls.filter((c) => c.operation === op).map((c) => c.input);

beforeEach(() => {
  api.calls = []; api.handlers = {};
  setInterviews([iv()]);
  api.interview = { data: { interview: { ...iv(), transcript_text: "Q: Permits?\nA: Check the county rules first.", notes: "Call back" } }, error: null };
  setKnowledge([]);
});

describe("interview and knowledge rules for the screen", () => {
  it("groups a statement by where it stands", () => {
    expect(groupOf({ team_status: "proposed", expert_status: "not_asked" })).toBe("proposed");
    expect(groupOf({ team_status: "proposed", expert_status: "confirmed" })).toBe("proposed");
    expect(groupOf({ team_status: "confirmed", expert_status: "awaiting" })).toBe("waiting_expert");
    expect(groupOf({ team_status: "confirmed", expert_status: "not_asked" })).toBe("waiting_expert");
    expect(groupOf({ team_status: "confirmed", expert_status: "confirmed" })).toBe("usable");
    expect(groupOf({ team_status: "confirmed", expert_status: "rejected" })).toBe("rejected");
    expect(groupOf({ team_status: "rejected", expert_status: "not_asked" })).toBe("rejected");
  });
  it("offers, per state, only what the server would accept", () => {
    const a = (team: KnowledgeRow["team_status"], expert: KnowledgeRow["expert_status"], sensitivity: KnowledgeRow["sensitivity"] = "public") => knowledgeActionsFor({ team_status: team, expert_status: expert, sensitivity });
    expect(a("proposed", "not_asked")).toEqual(["confirm", "reject", "edit"]);
    expect(a("confirmed", "not_asked")).toEqual(["ask_expert", "reject", "edit"]);
    expect(a("confirmed", "awaiting")).toEqual(["reject", "edit"]);
    expect(a("confirmed", "rejected")).toEqual(["ask_expert", "reject", "edit"]);
    expect(a("confirmed", "not_asked", "never")).toEqual(["reject", "edit"]);
    expect(a("rejected", "not_asked")).toEqual(["edit"]);
    expect(a("confirmed", "confirmed")).toEqual(["reject", "edit"]);
  });
  it("words where a statement stands", () => {
    expect(knowledgeStatusLine(kn())).toMatch(/Proposed by an agent. Nobody has confirmed it/);
    expect(knowledgeStatusLine(kn({ team_status: "confirmed", expert_status: "awaiting" }))).toMatch(/Waiting for the expert/);
    expect(knowledgeStatusLine(kn({ expert_status: "confirmed", team_status: "proposed" }))).toMatch(/team still has to confirm/);
    expect(knowledgeStatusLine(kn({ team_status: "confirmed", expert_status: "rejected", reject_reason: "wrong number" }))).toMatch(/not right: wrong number/);
  });
  it("words the 90-day rule, and what became of the audio", () => {
    const f = (d: string) => `on ${d}`;
    expect(retentionLine({ has_media: true, media_pending: false, media_expired: false, media_delete_after: "2027-03-01", media_purged_at: null, days_until_media_deleted: 80 }, f))
      .toBe("Audio is deleted after 90 days (due on 2027-03-01).");
    expect(retentionLine({ has_media: true, media_pending: false, media_expired: true, media_delete_after: "2026-12-01", media_purged_at: null, days_until_media_deleted: -10 }, f)).toMatch(/It was due on 2026-12-01: remove it now/);
    expect(retentionLine({ has_media: false, media_pending: false, media_expired: false, media_delete_after: "2026-12-01", media_purged_at: "2026-12-05T00:00:00Z", days_until_media_deleted: null }, f)).toMatch(/transcript is kept/);
    expect(retentionLine({ has_media: false, media_pending: false, media_expired: false, media_delete_after: null, media_purged_at: null, days_until_media_deleted: null }, f)).toBeNull();
  });
  it("keeps only the words of a caption file", () => {
    const vtt = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\nHello <b>there</b>\n\n2\n00:00:04.000 --> 00:00:05.000\nSecond line\n";
    expect(cleanCaptions("call.vtt", vtt)).toBe("Hello there\nSecond line");
    expect(cleanCaptions("call.srt", "1\n00:00:01,000 --> 00:00:03,000\nOne\n")).toBe("One");
    expect(cleanCaptions("notes.txt", "  keep 00:00:01.000 --> as is \n")).toBe("keep 00:00:01.000 --> as is");
  });
  it("parses empty answers", () => {
    expect(parseKnowledge(null)).toEqual({ items: [], counts: { total: 0, proposed: 0, waiting_expert: 0, usable: 0, rejected: 0 } });
  });
});

describe("Interviews tab", () => {
  it("lists the interview with its transcript status, counts and the 90-day line", async () => {
    setInterviews([iv({ has_media: true, media_mime: "audio/mpeg", media_bytes: 2_000_000, media_delete_after: "2027-03-01", days_until_media_deleted: 80 })]);
    show(<InterviewsTab clientId={CLIENT} entityId={ENTITY} />);
    expect(await screen.findByText("Interview about permits")).toBeInTheDocument();
    expect(screen.getByText("Transcript ready")).toBeInTheDocument();
    expect(screen.getByText(/3 statements: 1 proposed, 1 waiting for the expert, 1 usable/)).toBeInTheDocument();
    expect(screen.getByText(/Audio is deleted after 90 days \(due Mar 1, 2027\)/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove expired audio/ })).toBeNull();
  });

  it("offers Remove expired audio only when a recording is past its date, and runs the purge", async () => {
    api.handlers.purge_expired_interview_media = () => ok({ purged: 1, file_delete_failed: 0 });
    setInterviews([iv({ has_media: true, media_expired: true, media_delete_after: "2026-12-01", days_until_media_deleted: -10 })]);
    show(<InterviewsTab clientId={CLIENT} entityId={ENTITY} />);
    expect(await screen.findByText(/It was due Dec 1, 2026: remove it now/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove expired audio (1)" }));
    await waitFor(() => expect(calls("purge_expired_interview_media")).toHaveLength(1));
    expect(calls("purge_expired_interview_media")[0]).toEqual({ client_id: CLIENT });
  });

  it("gives a read-only viewer no way to add, edit or purge", async () => {
    setInterviews([iv({ has_media: true, media_expired: true, media_delete_after: "2026-12-01" })]);
    show(<InterviewsTab clientId={CLIENT} entityId={ENTITY} />, false);
    await screen.findByText("Interview about permits");
    for (const label of [/Add interview/, /Edit interview/, /Remove expired audio/]) expect(screen.queryByRole("button", { name: label })).toBeNull();
  });

  it("adds an interview", async () => {
    api.handlers.save_expert_interview = () => ok({ interview: iv() });
    show(<InterviewsTab clientId={CLIENT} entityId={ENTITY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add interview" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Kickoff call" } });
    fireEvent.change(screen.getByLabelText(/Topics/), { target: { value: "permits, roofing" } });
    fireEvent.click(within(screen.getByRole("form", { name: "Add an interview" })).getByRole("button", { name: "Add interview" }));
    await waitFor(() => expect(calls("save_expert_interview")).toHaveLength(1));
    expect(calls("save_expert_interview")[0]).toMatchObject({ client_id: CLIENT, entity_id: ENTITY, title: "Kickoff call", format: "call", topics: ["permits", "roofing"] });
  });

  it("opens an interview, shows the transcript and replaces it with pasted text", async () => {
    api.handlers.set_interview_transcript = () => ok({ interview: iv() });
    show(<InterviewsTab clientId={CLIENT} entityId={ENTITY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open interview Interview about permits" }));
    const text = await screen.findByLabelText("Transcript text");
    expect(text).toHaveTextContent("Check the county rules first.");
    expect(screen.getByText(/Audio is deleted after|No recording/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Replace the transcript" }));
    fireEvent.change(screen.getByLabelText("Transcript text"), { target: { value: "A new transcript." } });
    fireEvent.click(screen.getByRole("button", { name: "Save transcript" }));
    await waitFor(() => expect(calls("set_interview_transcript")).toHaveLength(1));
    expect(calls("set_interview_transcript")[0]).toMatchObject({ interview_id: "i1", transcript: "A new transcript.", source: "pasted" });
  });

  it("says plainly that a recording needs the expert's permission, and still allows pasted notes", async () => {
    api.handlers.begin_interview_media_upload = () => ({ data: null, error: { message: "x", context: { json: async () => ({ ok: false, error: { code: "APPROVAL_REQUIRED", message: "This expert has not given permission to be recorded." } }) } } });
    setInterviews([iv({ transcript_status: "none", transcript_chars: 0 })]);
    api.interview = { data: { interview: { ...iv({ transcript_status: "none", transcript_chars: 0 }), transcript_text: null } }, error: null };
    show(<InterviewsTab clientId={CLIENT} entityId={ENTITY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open interview Interview about permits" }));
    await screen.findByLabelText("Transcript text");
    const input = screen.getByLabelText("Upload an audio or video recording") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["abc"], "call.mp3", { type: "audio/mpeg" })] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/has not given permission to be recorded/);
    expect(screen.getByRole("button", { name: "Save transcript" })).toBeInTheDocument();
    expect(calls("confirm_interview_media_upload")).toHaveLength(0);
  });

  it("refuses an image where a recording is expected, before asking the server", async () => {
    show(<InterviewsTab clientId={CLIENT} entityId={ENTITY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open interview Interview about permits" }));
    await screen.findByLabelText("Transcript text");
    fireEvent.click(screen.getByRole("button", { name: "Replace the transcript" }));
    fireEvent.change(screen.getByLabelText("Upload an audio or video recording"), { target: { files: [new File(["x"], "pic.png", { type: "image/png" })] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/file type is not accepted/);
    expect(calls("begin_interview_media_upload")).toHaveLength(0);
  });
});

describe("Knowledge tab", () => {
  const all = () => [
    kn({ id: "k1", statement: "Proposed one." }),
    kn({ id: "k2", statement: "Waiting one.", team_status: "confirmed", team_confirmed_at: "2026-12-05T10:00:00Z", team_confirmed_by_name: "Fiona", expert_status: "awaiting" }),
    kn({ id: "k3", statement: "Usable one.", team_status: "confirmed", team_confirmed_at: "2026-12-05T10:00:00Z", team_confirmed_by_name: "Fiona", expert_status: "confirmed", expert_confirmed_at: "2026-12-06T10:00:00Z", expert_confirmed_name: "Sam Sample", is_usable: true }),
    kn({ id: "k4", statement: "Rejected one.", team_status: "rejected", reject_reason: "Not for publication", rejected_by: "team" }),
  ];

  it("groups the statements by status with their counts", async () => {
    setKnowledge(all());
    show(<KnowledgeTab clientId={CLIENT} entityId={ENTITY} />);
    for (const [name, text] of [["Proposed", "Proposed one."], ["Confirmed by team, waiting for expert", "Waiting one."], ["Confirmed by both (usable)", "Usable one."], ["Rejected", "Rejected one."]]) {
      const group = await screen.findByRole("region", { name });
      expect(within(group).getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByText(/Team: Fiona, Dec 5, 2026. Expert: typed "Sam Sample", Dec 6, 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Rejected by the team: Not for publication/)).toBeInTheDocument();
  });

  it("shows the passage a statement came from, expandable", async () => {
    setKnowledge([kn()]);
    show(<KnowledgeTab clientId={CLIENT} entityId={ENTITY} />);
    expect(await screen.findByText("Show the passage it came from")).toBeInTheDocument();
    expect(screen.getByText("Always check the county rules first")).toBeInTheDocument();
  });

  it("offers only the actions that fit, and sends the version it opened", async () => {
    setKnowledge(all());
    show(<KnowledgeTab clientId={CLIENT} entityId={ENTITY} />);
    const proposed = (await screen.findByText("Proposed one.")).closest("li")!;
    expect(within(proposed).getByRole("button", { name: "Confirm" })).toBeInTheDocument();
    expect(within(proposed).queryByRole("button", { name: "Ask the expert" })).toBeNull();
    const waiting = screen.getByText("Waiting one.").closest("li")!;
    expect(within(waiting).queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(within(waiting).queryByRole("button", { name: "Ask the expert" })).toBeNull();
    const rejected = screen.getByText("Rejected one.").closest("li")!;
    expect(within(rejected).getAllByRole("button").map((b) => b.textContent)).toEqual(["Edit"]);
    fireEvent.click(within(proposed).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(calls("review_knowledge_item")).toHaveLength(1));
    expect(calls("review_knowledge_item")[0]).toEqual({ client_id: CLIENT, item_id: "k1", action: "confirm", expected_updated_at: "2026-12-10T10:00:00Z" });
  });

  it("asks the expert about a statement the team confirmed", async () => {
    setKnowledge([kn({ team_status: "confirmed", team_confirmed_at: "2026-12-05T10:00:00Z" })]);
    show(<KnowledgeTab clientId={CLIENT} entityId={ENTITY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask the expert" }));
    await waitFor(() => expect(calls("review_knowledge_item")).toHaveLength(1));
    expect(calls("review_knowledge_item")[0]).toMatchObject({ action: "ask_expert", item_id: "k1" });
  });

  it("rejects with a reason", async () => {
    setKnowledge([kn()]);
    show(<KnowledgeTab clientId={CLIENT} entityId={ENTITY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    fireEvent.change(screen.getByLabelText("Why? (optional)"), { target: { value: "Not what he said" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject statement" }));
    await waitFor(() => expect(calls("review_knowledge_item")).toHaveLength(1));
    expect(calls("review_knowledge_item")[0]).toMatchObject({ action: "reject", reason: "Not what he said" });
  });

  it("warns that changing the words clears both confirmations, and edits through update_knowledge_item", async () => {
    setKnowledge([kn({ team_status: "confirmed", team_confirmed_at: "2026-12-05T10:00:00Z", expert_status: "confirmed", expert_confirmed_at: "2026-12-06T10:00:00Z", expert_confirmed_name: "Sam Sample", is_usable: true })]);
    show(<KnowledgeTab clientId={CLIENT} entityId={ENTITY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(screen.queryByRole("note")).toBeNull();
    fireEvent.change(screen.getByLabelText("Statement"), { target: { value: "Always check the county rules, then apply." } });
    expect(screen.getByRole("note")).toHaveTextContent(/clears both confirmations/);
    fireEvent.click(screen.getByRole("button", { name: "Save statement" }));
    await waitFor(() => expect(calls("update_knowledge_item")).toHaveLength(1));
    expect(calls("update_knowledge_item")[0]).toMatchObject({ item_id: "k1", statement: "Always check the county rules, then apply." });
  });

  it("gives a read-only viewer no actions and no Add", async () => {
    setKnowledge(all());
    show(<KnowledgeTab clientId={CLIENT} entityId={ENTITY} />, false);
    await screen.findByText("Proposed one.");
    for (const label of ["Confirm", "Ask the expert", "Reject", "Edit", "Add a statement"]) expect(screen.queryByRole("button", { name: label })).toBeNull();
  });

  it("shows the server's refusal", async () => {
    api.handlers.review_knowledge_item = () => ({ data: null, error: { message: "x", context: { json: async () => ({ ok: false, error: { code: "FORBIDDEN", message: "Only a person on the team can confirm." } }) } } });
    setKnowledge([kn()]);
    show(<KnowledgeTab clientId={CLIENT} entityId={ENTITY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Only a person on the team can confirm/);
  });

  it("says so when there are no statements", async () => {
    show(<KnowledgeTab clientId={CLIENT} entityId={ENTITY} />);
    expect(await screen.findByText(/No statements yet/)).toBeInTheDocument();
  });
});
