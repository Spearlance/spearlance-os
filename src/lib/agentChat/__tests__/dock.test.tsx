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

it("drops an old panel and ignores a delayed first send after switching clients", async () => {
  let accept!: (response: Response) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }));
  const frame = render(<App />);
  click("Open Eve");
  await send("First account question");
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  access.selectedClient = second;
  frame.rerender(<App />);
  click("Open Eve");
  await input();
  await act(async () => accept(accepted()));
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("First account question")).toBeNull();
  expect(screen.getByText(second.name)).toBeInTheDocument();
  expect(sessionStorage.getItem("agent-chat:v2:admin-a:" + second.id)).toBeNull();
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
