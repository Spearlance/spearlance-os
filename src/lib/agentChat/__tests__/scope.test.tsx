import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import AgentChat from "@/pages/AgentChat";

const mock = vi.hoisted(() => ({
  rpc: vi.fn(), isAdmin: true, userId: "staff-A", sessionUser: "staff-A", loading: false, selectionConfirmed: true,
  selectedClient: { id: "", name: "" }, setSelectedClient: vi.fn(),
}));
vi.mock("@/contexts/ClientContext", () => ({ useClient: () => mock }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: mock.rpc, auth: { getSession: async () => ({
    data: { session: { user: { id: mock.sessionUser }, access_token: "test" } },
  }) } },
}));

const first = { id: "11111111-1111-4111-8111-111111111111", name: "Test Northwest" };
const second = { id: "22222222-2222-4222-8222-222222222222", name: "Test Northwest Snow" };
const sessionId = "session-1";
const request = vi.fn<typeof fetch>();
const scopeAt = (index: number) => new Headers(request.mock.calls[index][1]?.headers).get("x-eve-scope");
const stream = (detail: string, deliveryId = "delivery-1") => new Response(JSON.stringify({ facts: [
  { type: "content.completed", data: { kind: "text", partId: detail, value: detail } },
  { type: "delivery.settled", data: { deliveryId } },
] }) + "\n");
const accepted = (deliveryId = "delivery-1") => Response.json({ sessionId, deliveryId });
const submit = async (question: string) => {
  fireEvent.change(await screen.findByLabelText("Message the agent"), { target: { value: question } });
  fireEvent.click(screen.getByLabelText("Send"));
};
beforeEach(() => {
  Object.assign(mock, { isAdmin: true, userId: "staff-A", sessionUser: "staff-A", selectedClient: first, selectionConfirmed: true, loading: false });
  mock.rpc.mockReset().mockResolvedValue({ data: { allowed: true, conversations: [] }, error: null });
  request.mockReset();
  vi.stubGlobal("fetch", request);
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("sends the selected client with the first unnamed question, reply stream and follow-up", async () => {
  request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(stream("Review /services"))
    .mockResolvedValueOnce(accepted("delivery-2")).mockResolvedValueOnce(stream("The service page", "delivery-2"));
  render(<AgentChat />);
  await submit("What should we work on next?");
  await screen.findByText("Review /services");
  await submit("Which page would you change?");
  await screen.findByText("The service page");
  expect(request.mock.calls.map((_, i) => scopeAt(i))).toEqual(Array(4).fill(first.id));
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ message: "What should we work on next?" });
  expect(String(request.mock.calls[2][0])).toMatch(/\/session\/session-1$/);
});

it("restores each pre-send draft only after checking the selected client", async () => {
  const page = render(<AgentChat />);
  fireEvent.change(await screen.findByLabelText("Message the agent"), { target: { value: "First account draft" } });
  mock.selectedClient = second;
  page.rerender(<AgentChat />);
  expect((await screen.findByLabelText("Message the agent") as HTMLTextAreaElement).value).toBe("");
  expect(screen.getByText(second.name)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Message the agent"), { target: { value: "Other account draft" } });
  mock.selectedClient = first;
  page.rerender(<AgentChat />);
  expect(screen.queryByDisplayValue("Other account draft")).toBeNull();
  expect(await screen.findByLabelText("Message the agent")).toHaveValue("First account draft");
  expect(mock.rpc).toHaveBeenCalledTimes(3);
  expect(mock.rpc).toHaveBeenLastCalledWith("eve_list_my_sessions", { _scope: first.id });
  expect(JSON.stringify([sessionStorage, localStorage])).not.toContain("draft");
  expect(request).not.toHaveBeenCalled();
});

it("discards an unlisted thread and its draft when rechecking a client", async () => {
  request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(stream("Answer"));
  const page = render(<AgentChat />);
  await submit("Original question");
  await screen.findByText("Answer");
  fireEvent.change(screen.getByLabelText("Message the agent"), { target: { value: "Restricted reply" } });
  mock.selectedClient = second;
  page.rerender(<AgentChat />);
  await screen.findByLabelText("Message the agent");
  mock.selectedClient = first;
  page.rerender(<AgentChat />);
  expect(await screen.findByLabelText("Message the agent")).toHaveValue("");
  expect(screen.queryByText("Answer")).toBeNull();
  expect(sessionStorage.getItem(`agent-chat:v2:staff-A:${first.id}`)).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});

it("forgets pre-send drafts after a failed access check", async () => {
  const page = render(<AgentChat />);
  fireEvent.change(await screen.findByLabelText("Message the agent"), { target: { value: "Private" } });
  for (const allowed of [false, true]) {
    mock.selectedClient = second;
    page.rerender(<AgentChat />);
    await screen.findByLabelText("Message the agent");
    mock.rpc.mockResolvedValueOnce({ data: { allowed, conversations: [] } });
    mock.selectedClient = first;
    page.rerender(<AgentChat />);
    if (allowed) expect(await screen.findByLabelText("Message the agent")).toHaveValue("");
    else await screen.findByRole("alert");
    expect(screen.queryByDisplayValue("Private")).toBeNull();
  }
});

it("requires confirmation before using an automatic selection, and exits agency mode on client change", async () => {
  mock.loading = true;
  mock.selectionConfirmed = false;
  const page = render(<AgentChat />);
  expect(screen.queryByLabelText("Message the agent")).toBeNull();
  mock.loading = false;
  page.rerender(<AgentChat />);
  expect(screen.queryByLabelText("Message the agent")).toBeNull();
  expect(mock.rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(`Use ${first.name}`));
  expect(mock.setSelectedClient).toHaveBeenCalledWith(first);
  fireEvent.click(screen.getByText("Agency-wide chat"));
  request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(stream("Portfolio"));
  await submit("Compare accounts");
  await screen.findByText("Portfolio");
  expect(scopeAt(0)).toBe("agency");
  mock.selectedClient = second;
  mock.selectionConfirmed = true;
  page.rerender(<AgentChat />);
  await screen.findByLabelText("Message the agent");
  expect(screen.queryByText("Portfolio")).toBeNull();
  expect(mock.rpc).toHaveBeenLastCalledWith("eve_list_my_sessions", { _scope: second.id });
});

it("restores only an authorized session after refresh and returns to it without sharing it with the next client", async () => {
  localStorage.setItem("agent-chat:v1:staff-A", JSON.stringify([{ sessionId, title: "Old title", updatedAt: "2025" }]));
  request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(stream("First reply"));
  const initial = render(<AgentChat />);
  await submit("Only one account");
  await screen.findByText("First reply");
  expect(screen.queryByText("Old title")).toBeNull();
  expect(JSON.stringify(sessionStorage)).not.toContain("Only one account");
  initial.unmount();
  mock.rpc.mockImplementation(async (_fn, args) => ({
    data: { allowed: true, conversations: args._scope === first.id ? [{ session_key: sessionId, title: "Authorized" }] : [] }, error: null,
  }));
  request.mockResolvedValueOnce(stream("Replayed"));
  const page = render(<AgentChat />);
  await screen.findByText("Replayed");
  expect(String(request.mock.calls[2][0])).toContain("follow=false");
  expect(scopeAt(2)).toBe(first.id);
  mock.selectedClient = second;
  page.rerender(<AgentChat />);
  await screen.findByLabelText("Message the agent");
  expect(screen.queryByText("Replayed")).toBeNull();
  expect(screen.queryByText("Authorized")).toBeNull();
  expect(request).toHaveBeenCalledTimes(3);
  mock.selectedClient = first;
  request.mockResolvedValueOnce(stream("Resumed"));
  page.rerender(<AgentChat />);
  await screen.findByText("Resumed");
  expect(scopeAt(3)).toBe(first.id);
  expect(screen.getByText("Authorized")).toBeTruthy();
});

it("does not load stale or unverified history on a failed check", async () => {
  sessionStorage.setItem(`agent-chat:v2:staff-A:${first.id}`, sessionId);
  mock.rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } });
  render(<AgentChat />);
  await screen.findByRole("alert");
  expect(request).not.toHaveBeenCalled();
});

it("clears a pending decision and does not replay the previous user's thread after sign-in changes", async () => {
  request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(new Response(JSON.stringify({ facts: [
    { type: "interaction.opened", data: { interactionId: "decision", request: { prompt: "Review request", options: [{id: "approve", label: "Approve"}] } } },
    { type: "turn.paused", data: {} }, { type: "delivery.settled", data: { deliveryId: "delivery-1" } },
  ] }) + "\n"));
  const page = render(<AgentChat />);
  await submit("Propose change");
  await screen.findByText("Approve");
  mock.userId = mock.sessionUser = "staff-B";
  page.rerender(<AgentChat />);
  await screen.findByLabelText("Message the agent");
  expect(screen.queryByText("Approve")).toBeNull();
  expect(screen.queryByText("Propose change")).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});

it("rejects a stale page that acquires another staff session token before the send", async () => {
  render(<AgentChat />);
  mock.sessionUser = "staff-B";
  await submit("Check the draft");
  await screen.findByText("Your account changed. Reload to continue.");
  expect(request).not.toHaveBeenCalled();
});

it("aborts a stream on client switch and never displays its late answer", async () => {
  let finish: (value: Response) => void;
  request.mockResolvedValueOnce(accepted()).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const page = render(<AgentChat />);
  await submit("Get this page");
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  const signal = request.mock.calls[1][1]?.signal;
  mock.selectedClient = second;
  page.rerender(<AgentChat />);
  expect(signal?.aborted).toBe(true);
  finish!(stream("Stale reply"));
  request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(stream("Fresh reply"));
  await submit("What now?");
  await screen.findByText("Fresh reply");
  expect(scopeAt(2)).toBe(second.id);
  expect(String(request.mock.calls[2][0])).toMatch(/\/session$/);
  expect(screen.queryByText("Stale reply")).toBeNull();
});

it("checks scope for manual reopens and suppresses controls when access has been revoked", async () => {
  mock.rpc.mockResolvedValueOnce({ data: { allowed: true, conversations: [{ session_key: sessionId, title: "Open this session" }] }, error: null });
  request.mockResolvedValueOnce(Response.json({}, { status: 403 }));
  render(<AgentChat />);
  fireEvent.click(await screen.findByText("Open this session"));
  await screen.findByRole("alert");
  expect(scopeAt(0)).toBe(first.id);
  expect((screen.getByLabelText("Message the agent") as HTMLTextAreaElement).disabled).toBe(true);
});

it("sends the selected account with approvals and cancellations", async () => {
  const { sendAnswer, cancelTurn } = await import("../transport");
  const view = { userId: mock.userId, scope: first.id };
  request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(accepted());
  await sendAnswer(view, sessionId, "interaction", "approve");
  await cancelTurn(view, sessionId);
  expect(scopeAt(0)).toBe(first.id);
  expect(scopeAt(1)).toBe(first.id);
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ answers: [{ interactionId: "interaction", optionId: "approve" }] });
  expect(String(request.mock.calls[1][0])).toMatch(/session-1\/cancel$/);
});

it("lists feedback for the selected account only and keeps agency feedback separate", async () => {
  const { listFeedback } = await import("../memory");
  const items = [{ client_id: first.id }, { client_id: second.id }, { client_id: null }];
  mock.rpc.mockResolvedValue({ data: { feedback: items }, error: null });
  expect(await listFeedback("proposed", second.id)).toEqual([items[1]]);
  expect(mock.rpc).toHaveBeenCalledWith("fulfillment_list_agent_feedback", {
    _state: "proposed", _limit: 100, _client_id: second.id, _all_clients: false, _include_agency: false,
  });
  expect(await listFeedback("approved", "agency")).toEqual([items[2]]);
});


it("removes the admin page when the authenticated user changes to a non-admin", async () => {
  const App = () => <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AgentChat /></MemoryRouter>;
  const page = render(<App />);
  await screen.findByLabelText("Message the agent");
  mock.userId = mock.sessionUser = "non-admin";
  mock.isAdmin = false;
  page.rerender(<App />);
  expect(screen.queryByLabelText("Message the agent")).toBeNull();
  expect(screen.queryByText("Agency-wide chat")).toBeNull();
  expect(screen.getByText("Page not available")).toBeTruthy();
  expect(mock.rpc).toHaveBeenCalledTimes(1);
});

it.each([false, undefined])("blocks the composer, memory and history when server authorization is %s", async (allowed) => {
  mock.rpc.mockResolvedValueOnce({ data: { allowed, conversations: [{ session_key: sessionId, title: "Never load this" }] }, error: null });
  render(<AgentChat />);
  await screen.findByRole("alert");
  expect(screen.queryByLabelText("Message the agent")).toBeNull();
  expect(screen.queryByText("Memory")).toBeNull();
  expect(screen.queryByText("Never load this")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it("submits the selected scope for the server to check again on feedback approval", async () => {
  const { decideFeedback } = await import("../memory");
  await decideFeedback(first.id, "pending", "approve");
  expect(mock.rpc).toHaveBeenCalledWith("eve_decide_feedback", {
    _scope: first.id, _feedback_id: "pending", _decision: "approve",
  });
});

it("hides a saved thread's draft until replay is authorized and clears it on denial", async () => {
  let respond!: (response: Response) => void;
  sessionStorage.setItem(`agent-chat:v2:staff-A:${first.id}`, sessionId);
  mock.rpc.mockResolvedValue({ data: { allowed: true, conversations: [{ session_key: sessionId, title: "Listed" }] } });
  request.mockResolvedValueOnce(stream("Initial answer"))
    .mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }))
    .mockResolvedValueOnce(stream("Restored access"));
  const page = render(<AgentChat />);
  await screen.findByText("Initial answer");
  fireEvent.change(screen.getByLabelText("Message the agent"), { target: { value: "Private draft" } });
  const switchBack = async () => {
    mock.selectedClient = second;
    page.rerender(<AgentChat />);
    await screen.findByLabelText("Message the agent");
    mock.selectedClient = first;
    page.rerender(<AgentChat />);
  };
  await switchBack();
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(screen.queryByDisplayValue("Private draft")).toBeNull();
  respond(Response.json({}, { status: 403 }));
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Message the agent")).toHaveValue("");
  await switchBack();
  await screen.findByText("Restored access");
  expect(screen.getByLabelText("Message the agent")).toHaveValue("");
});
