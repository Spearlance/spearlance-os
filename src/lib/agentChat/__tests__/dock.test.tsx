import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useMatch } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChatbotWidget } from "@/components/chatbot/ChatbotWidget";

const access = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), isAdmin: true, loading: false, userId: "admin-a",
  selectedClient: { id: "a", name: "Cedar" }, selectionConfirmed: true,
}));
vi.mock("@/contexts/ClientContext", () => ({ useClient: () => access }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: access.rpc, from: access.from,
  auth: { getSession: async () => ({ data: { session: { user: { id: access.userId }, access_token: "stub" } } }) },
} }));

const first = { id: "11111111-1111-4111-8111-111111111111", name: "Cedar North" };
const second = { id: "22222222-2222-4222-8222-222222222222", name: "Cedar North Snow" };
const request = vi.fn<typeof fetch>();
const chatId = "thread-123";
const accepted = (deliveryId = "one") => Response.json({ sessionId: chatId, deliveryId });
const line = (...facts: unknown[]) => new Response(JSON.stringify({ facts }) + "\n");
const settled = (deliveryId = "one") => ({ type: "delivery.settled", data: { deliveryId } });
const answer = (value: string, id = "one") => line(
  { type: "content.completed", data: { kind: "text", value, partId: id } }, settled(id),
);
const history = { data: { allowed: true, conversations: [{ session_key: chatId, title: "Scoped history" }] } };
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const input = () => screen.findByLabelText("Message the agent");
const type = async (value: string) => fireEvent.change(await input(), { target: { value } });
const send = async (text: string) => { await type(text); click("Send"); };
const path = (index: number) => String(request.mock.calls[index][0]);
const scope = (index: number) => new Headers(request.mock.calls[index][1]?.headers).get("x-eve-scope");
function Host() {
  return <ChatbotWidget fullPage={!!useMatch("/agent")} />;
}
function App({ path = "/" }: { path?: string }) {
  return <MemoryRouter initialEntries={[path]} future={{ v7_relativeSplatPath: true, v7_startTransition: true }}><Host /></MemoryRouter>;
}

beforeEach(() => {
  Object.assign(access, { userId: "admin-a", selectedClient: first, isAdmin: true, loading: false, selectionConfirmed: true });
  access.rpc.mockReset().mockResolvedValue({ data: { allowed: true, conversations: [] } });
  access.from.mockReset();
  vi.stubGlobal("fetch", request.mockReset());
  sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("keeps one stream and draft across expansion, follow-up and minimize", async () => {
  render(<App />);
  expect(access.rpc).not.toHaveBeenCalled();
  click("Open Eve");
  request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(answer("First result"))
    .mockResolvedValueOnce(accepted("two")).mockResolvedValueOnce(answer("Second result", "two"));
  await send("What should we do next?");
  await screen.findByText("First result");
  await type("Why that page?");
  click("Open full chat");
  await screen.findByLabelText("Minimize Eve");
  expect(screen.getByDisplayValue("Why that page?")).toBeInTheDocument();
  expect(screen.getAllByText("First result")).toHaveLength(1);
  click("Send");
  await screen.findByText("Second result");
  click("Minimize Eve");
  await screen.findByLabelText("Close Eve");
  expect(screen.getByText("Second result")).toBeInTheDocument();
  expect(access.rpc).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(4);
  expect(path(0)).toMatch(/agent-chat\/session$/);
  expect(path(2)).toMatch(/agent-chat\/session\/thread-123$/);
  expect([0, 1, 2, 3].map(scope)).toEqual(Array(4).fill(first.id));
  expect(access.from).not.toHaveBeenCalled();
  expect(JSON.stringify(sessionStorage)).not.toContain("Why that page?");
});

it("keeps a pending first send attached across close and revalidates the resulting thread before replay", async () => {
  let accept!: (response: Response) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }))
    .mockResolvedValueOnce(answer("Original response")).mockResolvedValueOnce(answer("Stored response"));
  render(<App />);
  click("Open Eve");
  await send("Check delivery");
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  click("Close Eve");
  expect(button("Open Eve")).toHaveFocus();
  await act(async () => accept(accepted()));
  await waitFor(() => expect(screen.queryByLabelText("Message the agent")).toBeNull());
  access.rpc.mockResolvedValueOnce(history);
  click("Open Eve");
  await screen.findByText("Stored response");
  expect(access.rpc).toHaveBeenCalledTimes(2);
  expect(request.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
  expect(path(2)).toContain("follow=false");
});

it("does not fall back to the old assistant or show a cached chat after access is withdrawn", async () => {
  access.rpc.mockResolvedValueOnce(history).mockResolvedValueOnce({ data: { allowed: false } });
  request.mockResolvedValueOnce(answer("Client only"));
  sessionStorage.setItem("agent-chat:v2:admin-a:" + first.id, chatId);
  render(<App />);
  click("Open Eve");
  await screen.findByText("Client only");
  click("Close Eve");
  click("Open Eve");
  await screen.findByRole("alert");
  expect(screen.queryByText("Client only")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByTitle("Open SpearlanceAI")).toBeNull();
  expect(access.from).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
});

it("carries the same explicit comparison to full view, then forgets it on account change", async () => {
  const frame = render(<App />);
  click("Open Eve");
  await input();
  click("Agency-wide chat");
  request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(answer("Comparison"));
  await send("Compare these two");
  await screen.findByText("Comparison");
  expect(scope(0)).toBe("agency");
  click("Open full chat");
  await screen.findByLabelText("Minimize Eve");
  expect(screen.getByText("Comparison")).toBeInTheDocument();
  expect(screen.queryByText("Previous assistant chats")).toBeNull();
  access.selectedClient = second;
  frame.rerender(<App />);
  await input();
  expect(screen.queryByText("Comparison")).toBeNull();
  expect(screen.getByText(second.name)).toBeInTheDocument();
  expect(access.rpc).toHaveBeenLastCalledWith("eve_list_my_sessions", { _scope: second.id });
});

it.each(["before", "after"])("keeps the panel open when the first POST settles %s returning to its client", async when => {
  let accept!: (response: Response) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }))
    .mockResolvedValueOnce(new Response(""))
    .mockResolvedValueOnce(answer("First account result"));
  const frame = render(<App />);
  click("Open Eve");
  await send("First account question");
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  access.selectedClient = second;
  frame.rerender(<App />);
  await type("Second account draft");
  if (when === "before") await act(async () => accept(accepted()));
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("First account question")).toBeNull();
  expect(screen.getByText(second.name)).toBeInTheDocument();
  expect(sessionStorage.getItem("agent-chat:v2:admin-a:" + second.id)).toBeNull();

  access.rpc.mockResolvedValueOnce(history);
  access.selectedClient = first;
  frame.rerender(<App />);
  if (when === "after") {
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(access.rpc).toHaveBeenCalledTimes(2);
    await act(async () => accept(accepted()));
  }
  await screen.findByText("First account result");
  expect(access.rpc).toHaveBeenLastCalledWith("eve_list_my_sessions", { _scope: first.id });
  expect(path(1)).toContain("thread-123/stream?startIndex=0&follow=false");
  expect(path(2)).toContain("thread-123/stream?startIndex=0");
  expect(path(2)).not.toContain("follow=false");
  expect([0, 1, 2].map(scope)).toEqual([first.id, first.id, first.id]);
  expect(sessionStorage.getItem("agent-chat:v2:admin-a:" + first.id)).toBe(chatId);
  expect(request.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
  expect(await input()).toHaveValue("");

  access.selectedClient = second;
  frame.rerender(<App />);
  expect(await input()).toHaveValue("Second account draft");
  expect(screen.queryByText("First account result")).toBeNull();
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
});

it("keeps each thread's draft separate and respects New chat across clients", async () => {
  access.rpc.mockResolvedValue(history);
  request.mockResolvedValueOnce(answer("One")).mockResolvedValueOnce(answer("Reopened"));
  sessionStorage.setItem("agent-chat:v2:admin-a:" + first.id, chatId);
  const frame = render(<App />);
  click("Open Eve");
  await screen.findByText("One");
  await type("Unsent reply");
  click("New chat");
  await type("Separate question");
  access.selectedClient = second;
  frame.rerender(<App />);
  expect(await input()).toHaveValue("");
  access.selectedClient = first;
  frame.rerender(<App />);
  expect(await input()).toHaveValue("Separate question");
  expect(request).toHaveBeenCalledTimes(1);
  click("Open chat history");
  click("Scoped history");
  await screen.findByText("Reopened");
  expect(await input()).toHaveValue("Unsent reply");
  click("New chat");
  expect(await input()).toHaveValue("Separate question");
  expect(JSON.stringify(sessionStorage)).not.toMatch(/Unsent reply|Separate question/);
});

it.each(["signout", "role", "identity"])("clears the dock, drafts and tab pointers on %s change", async reason => {
  const frame = render(<App path="/agent" />);
  await type("Admin draft");
  sessionStorage.setItem("agent-chat:v2:admin-a:" + second.id, chatId);
  if (reason === "role") access.isAdmin = false;
  else access.userId = reason === "signout" ? "" : "admin-b";
  frame.rerender(<App path="/agent" />);
  expect(screen.queryByDisplayValue("Admin draft")).toBeNull();
  expect(sessionStorage.getItem("agent-chat:v2:admin-a:" + second.id)).toBeNull();
  Object.assign(access, { userId: "admin-a", isAdmin: true });
  frame.rerender(<App path="/agent" />);
  expect(await input()).toHaveValue("");
});

it("keeps an approval attached to its session even after the panel expands", async () => {
  request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(line(
    { type: "interaction.opened", data: { interactionId: "decision", request: { prompt: "Review", options: [{ id: "approve", label: "Approve" }] } } },
    { type: "turn.paused", data: {} }, settled(),
  )).mockResolvedValueOnce(accepted("two")).mockResolvedValueOnce(answer("Acknowledged", "two"));
  render(<App />);
  click("Open Eve");
  await send("Review this");
  await screen.findByText("Approve");
  click("Open full chat");
  await screen.findByLabelText("Minimize Eve");
  click("Approve");
  await screen.findByText("Acknowledged");
  expect(path(2)).toMatch(/agent-chat\/session\/thread-123$/);
  expect(scope(2)).toBe(first.id);
  expect(JSON.parse(String(request.mock.calls[2][1]?.body))).toEqual({ answers: [{ interactionId: "decision", optionId: "approve" }] });
});

it.each([
  ["Approve once", "approve", "accepted", "Approved once. Check the result separately."],
  ["Reject", "deny", "declined", "Rejected. This action will not run."],
])("requires a button for a native approval after a client switch (%s)", async (label, optionId, outcome, result) => {
  const showRequest = () => line(
    { type: "turn.started", data: { turnId: "t" } },
    { type: "interaction.opened", data: { interactionId: "change", request: {
      kind: "approval", prompt: "Update Cedar North draft?\nBefore: Welcome\nAfter: Welcome home",
      options: [{ id: "approve", label: "Approve" }, { id: "deny", label: "Deny" }],
    } } },
    { type: "turn.paused", data: { awaiting: [{ interactionId: "change" }] } }, settled(),
  );
  access.rpc.mockResolvedValue(history);
  sessionStorage.setItem("agent-chat:v2:admin-a:" + first.id, chatId);
  request.mockResolvedValueOnce(showRequest()).mockResolvedValueOnce(showRequest())
    .mockResolvedValueOnce(accepted("two")).mockResolvedValueOnce(line(
      { type: "interaction.settled", data: { interactionId: "change", outcome } },
      { type: "turn.settled", data: { turnId: "t", outcome: "completed" } }, settled("two"),
    ));
  const frame = render(<App />);
  click("Open Eve");
  await screen.findByText("Approval required");
  expect(await input()).toBeDisabled();
  expect(button("Send")).toBeDisabled();
  expect(button("Approve once")).toBeEnabled();
  expect(button("Reject")).toBeEnabled();
  access.selectedClient = second;
  frame.rerender(<App />);
  expect(await input()).toBeEnabled();
  expect(screen.queryByText("Approval required")).toBeNull();
  access.selectedClient = first;
  frame.rerender(<App />);
  await screen.findByText("Approval required");
  expect(await input()).toBeDisabled();
  expect(request).toHaveBeenCalledTimes(2);
  click(label);
  await screen.findByText(result);
  expect(scope(2)).toBe(first.id);
  expect(JSON.parse(String(request.mock.calls[2][1]?.body))).toEqual({ answers: [{ interactionId: "change", optionId }] });
  expect(await input()).toBeEnabled();
  expect(screen.queryByRole("button", { name: label })).toBeNull();
});

it("keeps ordinary questions separate from approval and execution", async () => {
  request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(line(
    { type: "interaction.opened", data: { interactionId: "q", request: {
      kind: "question", prompt: "Which version?", options: [{ id: "approve", label: "First draft" }],
    } } },
    { type: "turn.paused", data: {} }, settled(),
  )).mockResolvedValueOnce(accepted("two")).mockResolvedValueOnce(line(
    { type: "interaction.settled", data: { interactionId: "q", outcome: "accepted" } }, settled("two"),
  ));
  render(<App />);
  click("Open Eve");
  await send("Show the options");
  await screen.findByText("Which version?");
  expect(screen.queryByText("Approval required")).toBeNull();
  expect(await input()).toBeEnabled();
  click("First draft");
  await screen.findByText("Answered.");
  expect(screen.queryByText(/Approved/)).toBeNull();
});

it("blocks non-admin access on the direct Eve route", async () => {
  access.isAdmin = false;
  render(<App path="/agent" />);
  await screen.findByText("Page not available");
  expect(access.rpc).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it.each(["reply", "approval"])("can close and immediately reopen during a slow %s on a restored thread", async kind => {
  let accept!: (response: Response) => void;
  sessionStorage.setItem("agent-chat:v2:admin-a:" + first.id, chatId);
  access.rpc.mockResolvedValue(history);
  const initial = kind === "approval" ? line(
    { type: "interaction.opened", data: { interactionId: "decision", request: { prompt: "Review", options: [{ id: "approve", label: "Approve" }] } } },
    { type: "turn.paused", data: {} }, settled(),
  ) : answer("Initial");
  request.mockResolvedValueOnce(initial)
    .mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }))
    .mockResolvedValueOnce(line(
      { type: "interaction.settled", data: { interactionId: "decision", outcome: "accepted" } },
      { type: "content.completed", data: { kind: "text", value: "Follow-up received", partId: "two" } }, settled("two"),
    ));
  render(<App />);
  click("Open Eve");
  if (kind === "approval") fireEvent.click(await screen.findByText("Approve"));
  else { await screen.findByText("Initial"); await send("Follow-up"); }
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  click("Close Eve");
  click("Open Eve");
  expect(access.rpc).toHaveBeenCalledTimes(1);
  await act(async () => accept(accepted("two")));
  await screen.findByText("Follow-up received");
  expect(request).toHaveBeenCalledTimes(3);
  expect(path(2)).toContain("thread-123/stream?startIndex=1");
  expect(scope(2)).toBe(first.id);
});

it.each(["reply", "approval"])("replays a pending %s after switching clients without duplicating it", async kind => {
  let accept!: (response: Response) => void;
  sessionStorage.setItem("agent-chat:v2:admin-a:" + first.id, chatId);
  access.rpc.mockResolvedValue(history);
  const recorded = () => kind === "approval" ? line(
    { type: "interaction.opened", data: { interactionId: "decision", request: { prompt: "Review", options: [{ id: "approve", label: "Approve" }] } } },
    { type: "turn.paused", data: {} }, settled(),
  ) : answer("Initial");
  request.mockResolvedValueOnce(recorded())
    .mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }))
    .mockResolvedValueOnce(recorded())
    .mockResolvedValueOnce(line(
      { type: "interaction.settled", data: { interactionId: "decision", outcome: "accepted" } },
      { type: "content.completed", data: { kind: "text", value: "Finished once", partId: "two" } }, settled("two"),
    ));
  const frame = render(<App />);
  click("Open Eve");
  if (kind === "approval") fireEvent.click(await screen.findByText("Approve"));
  else { await screen.findByText("Initial"); await send("Follow-up"); }
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  access.selectedClient = second;
  frame.rerender(<App />);
  expect(await input()).toHaveValue("");
  expect(screen.queryByText("Approve")).toBeNull();
  expect(screen.queryByText("Initial")).toBeNull();
  access.selectedClient = first;
  frame.rerender(<App />);
  expect(screen.queryByRole("textbox")).toBeNull();
  await act(async () => accept(accepted("two")));
  await screen.findByText("Finished once");
  expect(path(2)).toContain("thread-123/stream?startIndex=0&follow=false");
  expect(path(3)).toContain("thread-123/stream?startIndex=1");
  expect([0, 1, 2, 3].map(scope)).toEqual(Array(4).fill(first.id));
  expect(request.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
  expect(screen.queryByText("Approve")).toBeNull();
});

it("restores an accepted first send after refreshing while another client is visible", async () => {
  let accept!: (response: Response) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }))
    .mockResolvedValueOnce(answer("Recorded in the first account"));
  const frame = render(<App />);
  click("Open Eve");
  await send("Refresh after acceptance");
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  access.selectedClient = second;
  frame.rerender(<App />);
  await input();
  await act(async () => accept(accepted()));
  expect(sessionStorage.getItem("agent-chat:v2:admin-a:" + first.id)).toBe(chatId);
  expect(JSON.stringify(sessionStorage)).not.toContain("Refresh after acceptance");
  frame.unmount();

  const reload = render(<App />);
  click("Open Eve");
  expect(await input()).toHaveValue("");
  access.rpc.mockResolvedValueOnce(history);
  access.selectedClient = first;
  reload.rerender(<App />);
  await screen.findByText("Recorded in the first account");
  expect(request).toHaveBeenCalledTimes(2);
  expect(path(1)).toContain("follow=false");
  expect(scope(1)).toBe(first.id);
});

it.each(["New chat", "other thread", "signout"])("does not overwrite %s with a detached first receipt", async change => {
  let accept!: (response: Response) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }))
    .mockResolvedValueOnce(answer("Existing conversation"));
  access.rpc.mockResolvedValueOnce({ data: { allowed: true, conversations: [{ session_key: "other-123", title: "Another" }] } });
  const frame = render(<App />);
  click("Open Eve");
  await send("First message");
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  if (change === "New chat") {
    click("New chat");
    await type("A fresh start");
  } else if (change === "signout") {
    access.userId = "";
    frame.rerender(<App />);
  } else {
    click("Open chat history");
    click("Another");
    await screen.findByText("Existing conversation");
  }
  await act(async () => accept(accepted()));
  expect(sessionStorage.getItem("agent-chat:v2:admin-a:" + first.id)).toBe(change === "other thread" ? "other-123" : null);
  if (change === "New chat") expect(await input()).toHaveValue("A fresh start");
  expect(request).toHaveBeenCalledTimes(change === "other thread" ? 2 : 1);
});

it("waits for a follow-up receipt when reopening the same thread from history", async () => {
  let accept!: (response: Response) => void;
  sessionStorage.setItem("agent-chat:v2:admin-a:" + first.id, chatId);
  access.rpc.mockResolvedValueOnce({ data: { allowed: true, conversations: [
    { session_key: chatId, title: "First" }, { session_key: "other-123", title: "Second" },
  ] } });
  request.mockResolvedValueOnce(answer("Original")).mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }))
    .mockResolvedValueOnce(answer("Second answer")).mockResolvedValueOnce(answer("First follow-up", "two"));
  render(<App />);
  click("Open Eve");
  await screen.findByText("Original");
  await send("Follow up here");
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  click("Open chat history");
  click("Second");
  await screen.findByText("Second answer");
  click("Open chat history");
  click("First");
  expect(await input()).toBeDisabled();
  expect(request).toHaveBeenCalledTimes(3);
  await act(async () => accept(accepted("two")));
  await screen.findByText("First follow-up");
  expect(path(3)).toContain("thread-123/stream?startIndex=0&follow=false");
  expect(request.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
});
