import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AgentChat from "@/pages/AgentChat";

const context = vi.hoisted(() => ({
  rpc: vi.fn(), userId: "admin", isAdmin: true, selectionConfirmed: true, loading: false,
  selectedClient: { id: "alpha", name: "Client A" },
}));
vi.mock("@/contexts/ClientContext", () => ({ useClient: () => context }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: context.rpc, auth: { getSession: async () => ({
    data: { session: { user: { id: context.userId }, access_token: "fake" } },
  }) } },
}));

const fetchMock = vi.fn<typeof fetch>();
const sessionId = "session_alpha";
const history = (messages: unknown[], has_more = false) => ({ data: { allowed: true, messages, has_more }, error: null });
const recent = [
  { seq: 6, role: "user", content: "Where did we leave off?" },
  { seq: 7, role: "assistant", content: "Review the draft." },
];
const unavailable = (code = "AGENT_ERROR", status = 410) => Response.json({ error: { code } }, { status });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock.mockReset());
  context.selectedClient = { id: "alpha", name: "Client A" };
  sessionStorage.clear();
  localStorage.clear();
  sessionStorage.setItem("agent-chat:v2:admin:alpha", sessionId);
  context.rpc.mockReset().mockResolvedValueOnce({ data: { allowed: true,
    conversations: [{ session_key: sessionId, title: "Planning" }] }, error: null });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([404, 409, 410])("shows saved text after HTTP %i and waits for explicit submission", async status => {
  fetchMock.mockResolvedValueOnce(unavailable("AGENT_ERROR", status));
  context.rpc.mockResolvedValueOnce(history(recent, true)).mockResolvedValueOnce(history([
    { seq: 1, role: "user", content: "Too far back" },
    { seq: 2, role: "assistant", content: "[sensitive content omitted]" },
    { seq: 3, role: "user", content: '<img src="https://example.test/x">' },
  ]));
  render(<AgentChat />);
  await screen.findByText("Review the draft.");
  expect(context.rpc).toHaveBeenLastCalledWith("eve_saved_messages", { _scope: "alpha", _session_key: sessionId, _before_seq: null });
  fireEvent.click(screen.getByText("Show earlier messages"));
  await screen.findByText("Too far back");
  expect(context.rpc).toHaveBeenLastCalledWith("eve_saved_messages", { _scope: "alpha", _session_key: sessionId, _before_seq: 6 });
  expect(screen.queryByText("Show earlier messages")).toBeNull();
  expect(document.querySelector('img[src="https://example.test/x"]')).toBeNull();
  fireEvent.click(screen.getByText("Continue in a new chat"));
  const input = screen.getByLabelText("Message the agent") as HTMLTextAreaElement;
  expect(input.value).toContain("Review the draft.");
  expect(input.value).toContain("Where did we leave off?");
  expect(input.value).not.toContain("sensitive content");
  expect(input.value).not.toContain("Too far back");
  expect(input.disabled).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(JSON.stringify([sessionStorage,localStorage])).not.toContain("Review the draft.");
  fireEvent.change(input,{target:{value:"Review the draft with me"}});
  fetchMock.mockResolvedValueOnce(Response.json({sessionId:"new_session",deliveryId:"new_delivery"}))
    .mockResolvedValueOnce(new Response('{"facts":[{"type":"delivery.settled","data":{"deliveryId":"new_delivery"}}]}\n'));
  fireEvent.click(screen.getByLabelText("Send"));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  const [url,options] = fetchMock.mock.calls[1];
  expect(String(url)).toMatch(/\/session$/);
  expect(new Headers(options?.headers).get("x-eve-scope")).toBe("alpha");
  expect(JSON.parse(String(options?.body))).toEqual({message:"Review the draft with me"});
});

it.each([[401,"UNAUTHORIZED"],[403,"DENIED"],[404,"NOT_AVAILABLE"]] as const)(
  "does not try saved history for %i %s", async (status,code) => {
    fetchMock.mockResolvedValueOnce(unavailable(code,status));
    render(<AgentChat />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText("Message the agent").getAttribute("placeholder")).not.toEqual("Reply to Eve"));
    expect(context.rpc).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Continue in a new chat")).toBeNull();
  });

it("keeps the original replay on a terminal stream and handles a missing saved copy",async () => {
  fetchMock.mockResolvedValueOnce(new Response('{"facts":[{"type":"content.completed","data":{"partId":"1","kind":"text","value":"Recorded answer"}}]}\n{"$eve":"stream.ended"}\n'));
  context.rpc.mockResolvedValueOnce(history([]));
  render(<AgentChat />);
  await screen.findByText("No saved messages are available for this chat.");
  expect(screen.getByText("Recorded answer")).toBeTruthy();
  expect(screen.queryByText("Continue in a new chat")).toBeNull();
});

it("drops a delayed saved copy after changing accounts", async () => {
  let finish!: (value: ReturnType<typeof history>) => void;
  fetchMock.mockResolvedValueOnce(unavailable());
  context.rpc.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({data:{allowed:true,conversations:[]},error:null});
  const page = render(<AgentChat />);
  await screen.findByText("Checking saved messages…");
  context.selectedClient = { id: "beta", name: "Client B" };
  page.rerender(<AgentChat />);
  await screen.findByText("What can I help with?");
  await act(async () => finish(history(recent)));
  expect(screen.queryByText("Review the draft.")).toBeNull();
  expect(screen.queryByText("Continue in a new chat")).toBeNull();
});

it("discards previously loaded pages if access is revoked before reading earlier messages", async () => {
  fetchMock.mockResolvedValueOnce(unavailable());
  context.rpc.mockResolvedValueOnce(history(recent,true)).mockResolvedValueOnce({
    data:{allowed:false,messages:recent,has_more:false},error:null,
  });
  render(<AgentChat />);
  fireEvent.click(await screen.findByText("Show earlier messages"));
  await screen.findByText("Try again");
  expect(screen.queryByText("Review the draft.")).toBeNull();
  expect(screen.queryByText("Continue in a new chat")).toBeNull();
});

it("leaves an older conversation reachable after starting a new one in a long history", async () => {
  sessionStorage.clear();
  const conversations = Array.from({length:121},(_,i) => ({session_key:"history_"+i,title:"Chat "+i}));
  context.rpc.mockReset().mockResolvedValueOnce({data:{allowed:true,conversations},error:null});
  fetchMock.mockResolvedValueOnce(Response.json({sessionId:"new_session",deliveryId:"new_delivery"}))
    .mockResolvedValueOnce(new Response('{"facts":[{"type":"delivery.settled","data":{"deliveryId":"new_delivery"}}]}\n'))
    .mockResolvedValueOnce(new Response('{"facts":[{"type":"content.completed","data":{"partId":"1","kind":"text","value":"Original answer"}}]}\n'));
  render(<AgentChat />);
  fireEvent.change(await screen.findByLabelText("Message the agent"),{target:{value:"A new question"}});
  fireEvent.click(screen.getByLabelText("Send"));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByText("Chat 120"));
  await screen.findByText("Original answer");
  expect(String(fetchMock.mock.calls[2][0])).toContain("/session/history_120/stream");
});
