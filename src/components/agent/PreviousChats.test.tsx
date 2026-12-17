import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PreviousChats } from "./PreviousChats";

const db = vi.hoisted(() => ({ from: vi.fn(), auth: { getUser: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));

const view = { userId: "staff", scope: "client-A" };
const open = () => fireEvent.click(screen.getByRole("button", { name: "Previous assistant chats" }));
const query = {
  select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
  gt: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), abortSignal: vi.fn(), single: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  db.auth.getUser.mockResolvedValue({ data: { user: { id: view.userId } } });
  db.from.mockReturnValue(query);
  query.abortSignal.mockReturnValueOnce({ data: [{ id: "thread", title: "Old chat", updated_at: "2026-12-10" }] })
    .mockReturnValue(query);
  query.single.mockResolvedValue({ data: { chat_messages: [{ id: "system", role: "system", content: "Internal details" }, { id: "one", role: "user", content: "<img src='remote'>" }] } });
});
afterEach(() => { cleanup(); query.abortSignal.mockReset(); });

it("reads on request and checks owner, account and retention again when opening a thread", async () => {
  render(<PreviousChats view={view} />);
  expect(db.auth.getUser).not.toHaveBeenCalled();
  open();
  fireEvent.click(await screen.findByText("Old chat"));
  await screen.findByText("<img src='remote'>");
  expect(screen.queryByText("Internal details")).toBeNull();
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(db.auth.getUser).toHaveBeenCalledTimes(2);
  expect(db.from.mock.calls).toEqual([["chat_conversations"], ["chat_conversations"]]);
  expect(query.eq.mock.calls).toEqual([
    ["user_id", view.userId], ["client_id", view.scope],
    ["id", "thread"], ["user_id", view.userId], ["client_id", view.scope],
  ]);
  expect(query.is.mock.calls).toEqual(Array(2).fill(["archived_at", null]));
  expect(query.gt.mock.calls).toEqual(Array(2).fill(["auto_delete_at", expect.any(String)]));
});

it("never retrieves a transcript after a change of identity", async () => {
  render(<PreviousChats view={view} />);
  open();
  const thread = await screen.findByText("Old chat");
  db.auth.getUser.mockResolvedValue({ data: { user: { id: "different" } } });
  fireEvent.click(thread);
  await screen.findByRole("alert");
  expect(db.from).toHaveBeenCalledTimes(1);
});

it("closes the dialog and aborts a pending read on client switch, with no agency archive", async () => {
  query.single.mockImplementationOnce(() => new Promise(() => {}));
  const page = render(<PreviousChats view={view} />);
  open();
  fireEvent.click(await screen.findByText("Old chat"));
  await waitFor(() => expect(query.single).toHaveBeenCalled());
  const [signal] = query.abortSignal.mock.calls[1];
  page.rerender(<PreviousChats view={{ ...view, scope: "client-B" }} />);
  expect(signal.aborted).toBe(true);
  expect(screen.queryByRole("dialog")).toBeNull();
  page.rerender(<PreviousChats view={{ ...view, scope: "agency" }} />);
  expect(screen.queryByRole("button")).toBeNull();
});
