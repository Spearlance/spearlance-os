import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const TOKEN = "L".repeat(43);
const CODE = "ABCDEFGHJK";

const api = vi.hoisted(() => ({
  calls: [] as { operation: string; input: Record<string, unknown> }[],
  replies: {} as Record<string, () => unknown>,
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("sonner", () => ({ toast: api.toast }));
vi.mock("@/hooks/useTaskLifecycle", () => ({
  callFulfillmentApi: async (operation: string, input: Record<string, unknown>) => {
    api.calls.push({ operation, input });
    const reply = api.replies[operation];
    if (!reply) throw new Error(`no reply for ${operation}`);
    return reply();
  },
}));

import { ApprovalsLinkCard, toStatus } from "../authority/experts/ApprovalsLinkCard";
import { EditScopeValue } from "../shared/edit/EditScope";

const link = (over: Record<string, unknown> = {}) => ({
  link: {
    token: TOKEN, setup_code: CODE, created_at: "2026-12-10T10:00:00Z", last_used_at: "2026-12-11T09:30:00Z", use_count: 7,
    password_set: false, password_set_at: null, last_signin_at: null, failed_attempts: 2, locked_until: null, ...over,
  },
});

const clipboard = { writeText: vi.fn(async () => undefined) };
const show = (canEdit = true) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <EditScopeValue value={{ clientId: "c1", canEdit }}>
        <ApprovalsLinkCard entityId="e2" expertName="Alex Example" />
      </EditScopeValue>
    </QueryClientProvider>,
  );
};
const ops = (name: string) => api.calls.filter((c) => c.operation === name);

beforeEach(() => {
  api.calls.length = 0;
  api.replies = { get_expert_portal_link: () => link() };
  vi.clearAllMocks();
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
});
afterEach(() => vi.useRealTimers());

describe("toStatus", () => {
  it("drops the token and the setup code, keeping only what is safe to hold", () => {
    const s = toStatus(link());
    expect(JSON.stringify(s)).not.toContain(TOKEN);
    expect(JSON.stringify(s)).not.toContain(CODE);
    expect(s.hasSetupCode).toBe(true);
    expect(s.failedAttempts).toBe(2);
    expect(s.useCount).toBe(7);
  });
  it("reads a missing link as 'no link'", () => {
    expect(toStatus({ link: null }).exists).toBe(false);
  });
});

describe("ApprovalsLinkCard", () => {
  it("renders nothing and asks for nothing when the viewer cannot edit (an agent or a read-only viewer)", () => {
    const { container } = show(false);
    expect(container).toBeEmptyDOMElement();
    expect(api.calls).toHaveLength(0);
  });

  it("shows password status, last sign-in, last use, failed attempts and the lock, and never the link or the setup code", async () => {
    api.replies.get_expert_portal_link = () => link({ password_set: true, password_set_at: "2026-12-10T12:00:00Z", last_signin_at: "2026-12-11T09:00:00Z", setup_code: null, locked_until: "2099-01-01T00:00:00Z" });
    const { container } = show();
    expect(await screen.findByText(/^Set on /)).toBeInTheDocument();
    expect(screen.getByText("Failed attempts")).toBeInTheDocument();
    expect(screen.getByText("Locked until")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Show setup code/ })).toBeNull();
    expect(container.innerHTML).not.toContain(TOKEN);
    expect(container.innerHTML).not.toContain(CODE);
  });

  it("says 'Not set' for a password that has not been chosen and offers the setup code", async () => {
    show();
    expect(await screen.findByText("Not set")).toBeInTheDocument();
    expect(screen.getByText("Not locked")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Show setup code/ })).toBeInTheDocument();
  });

  it("copies the full link to the clipboard on demand, without putting it on the page", async () => {
    const { container } = show();
    await screen.findByText("Not set");
    fireEvent.click(screen.getByRole("button", { name: /Copy link/ }));
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith(`${window.location.origin}/expert#${TOKEN}`));
    expect(api.toast.success).toHaveBeenCalled();
    expect(container.innerHTML).not.toContain(TOKEN);
  });

  it("shows the setup code only when asked, labelled as one-time, then hides it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { container } = show();
    await screen.findByText("Not set");
    expect(container.innerHTML).not.toContain(CODE);
    fireEvent.click(screen.getByRole("button", { name: /Show setup code/ }));
    expect(await screen.findByTestId("setup-code")).toHaveTextContent(CODE);
    expect(screen.getByText(/One-time setup code\. Send it separately from the link/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Copy setup code/ }));
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith(CODE));
    await act(async () => { vi.advanceTimersByTime(61_000); });
    expect(screen.queryByTestId("setup-code")).toBeNull();
  });

  it("explains what replacing the link does and only replaces after confirming", async () => {
    api.replies.regenerate_expert_portal_link = () => link();
    show();
    await screen.findByText("Not set");
    fireEvent.click(screen.getByRole("button", { name: /Replace link/ }));
    expect(await screen.findByText(/The old link stops working at once/)).toBeInTheDocument();
    expect(ops("regenerate_expert_portal_link")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Replace link" }));
    await waitFor(() => expect(ops("regenerate_expert_portal_link")).toHaveLength(1));
    expect(ops("regenerate_expert_portal_link")[0].input).toEqual({ client_id: "c1", entity_id: "e2" });
  });

  it("resets the password only after confirming", async () => {
    api.replies.reset_expert_portal_password = () => link();
    show();
    await screen.findByText("Not set");
    fireEvent.click(screen.getByRole("button", { name: /Reset password/ }));
    expect(await screen.findByText(/new one-time setup code is made/)).toBeInTheDocument();
    expect(ops("reset_expert_portal_password")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    await waitFor(() => expect(ops("reset_expert_portal_password")).toHaveLength(1));
  });

  it("says so when there is no active link", async () => {
    api.replies.get_expert_portal_link = () => ({ link: null });
    show();
    expect(await screen.findByText(/has no active link/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy link/ })).toBeDisabled();
  });

  it("never logs the link", async () => {
    const spies = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
    show();
    await screen.findByText("Not set");
    fireEvent.click(screen.getByRole("button", { name: /Copy link/ }));
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalled());
    for (const s of spies) expect(JSON.stringify(s.mock.calls)).not.toContain(TOKEN);
    spies.forEach((s) => s.mockRestore());
  });
});
