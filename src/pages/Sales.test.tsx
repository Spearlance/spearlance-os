import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Sales from "./Sales";

const mock = vi.hoisted(() => ({
  flags: { isEnabled: vi.fn(), isLoading: false },
  getUser: vi.fn(),
  rpc: vi.fn(),
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  workspace: vi.fn(() => "Sales workspace"),
}));

vi.mock("@/contexts/FeatureFlagContext", () => ({ useFeatureFlags: () => mock.flags }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: mock.getUser, onAuthStateChange: mock.subscribe },
    rpc: mock.rpc,
  },
}));
vi.mock("@/components/sales/SalesWorkspace", () => ({ SalesWorkspace: mock.workspace }));

function App() {
  return (
    <MemoryRouter initialEntries={["/sales"]}>
      <Routes>
        <Route path="/sales" element={<Sales />} />
        <Route path="/" element={<p>Home</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("Sales access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.flags.isLoading = false;
    mock.flags.isEnabled.mockReturnValue(true);
    mock.getUser.mockResolvedValue({ data: { user: { id: "admin-id" } } });
    mock.rpc.mockResolvedValue({ data: true });
    mock.subscribe.mockReturnValue({ data: { subscription: { unsubscribe: mock.unsubscribe } } });
  });

  afterEach(cleanup);

  it("keeps Sales closed while loading or disabled, including direct navigation", async () => {
    mock.flags.isLoading = true;
    const { rerender } = render(<App />);
    expect(screen.getByRole("status")).toBeInTheDocument();
    mock.flags.isEnabled.mockReturnValue(false);
    mock.flags.isLoading = false;
    rerender(<App />);
    expect(await screen.findByText("Home")).toBeInTheDocument();
    expect(mock.flags.isEnabled).toHaveBeenCalledWith("outbound_sales");
    expect(mock.getUser).not.toHaveBeenCalled();
    expect(mock.workspace).not.toHaveBeenCalled();
  });

  it("requires a signed-in user before checking the role", async () => {
    mock.getUser.mockResolvedValue({ data: { user: null } });
    render(<App />);
    expect(await screen.findByText("Home")).toBeInTheDocument();
    expect(mock.rpc).not.toHaveBeenCalled();
    expect(mock.workspace).not.toHaveBeenCalled();
  });

  it("denies non-admins without mounting the workspace", async () => {
    mock.rpc.mockResolvedValue({ data: false });
    render(<App />);
    expect(await screen.findByText("Home")).toBeInTheDocument();
    expect(mock.rpc).toHaveBeenCalledWith("has_role", { _role: "admin", _user_id: "admin-id" });
    expect(mock.workspace).not.toHaveBeenCalled();
  });

  it("fails closed on a role lookup failure", async () => {
    mock.rpc.mockRejectedValue(new Error("Unavailable"));
    render(<App />);
    expect(await screen.findByText("Home")).toBeInTheDocument();
    expect(mock.workspace).not.toHaveBeenCalled();
  });

  it("removes the workspace when the rollout is disabled during use", async () => {
    const { rerender } = render(<App />);
    expect(await screen.findByText("Sales workspace")).toBeInTheDocument();
    mock.flags.isEnabled.mockReturnValue(false);
    rerender(<App />);
    expect(await screen.findByText("Home")).toBeInTheDocument();
    expect(screen.queryByText("Sales workspace")).not.toBeInTheDocument();
    expect(mock.unsubscribe).toHaveBeenCalledOnce();
  });

  it("removes the admitted workspace on sign-out and releases the listener", async () => {
    render(<App />);
    act(() => { mock.subscribe.mock.calls[0][0]("INITIAL_SESSION", { user: { id: "admin-id" } }); });
    expect(await screen.findByText("Sales workspace")).toBeInTheDocument();
    act(() => { mock.subscribe.mock.calls[0][0]("SIGNED_OUT", null); });
    expect(await screen.findByText("Home")).toBeInTheDocument();
    expect(screen.queryByText("Sales workspace")).not.toBeInTheDocument();
    expect(mock.unsubscribe).toHaveBeenCalledOnce();
  });

  it("discards a stale identity when the session changes before getUser resolves", async () => {
    let resolveUser!: (result: { data: { user: { id: string } } }) => void;
    mock.getUser.mockReturnValue(new Promise(resolve => { resolveUser = resolve; }));
    render(<App />);
    await waitFor(() => expect(mock.getUser).toHaveBeenCalledOnce());
    expect(mock.workspace).not.toHaveBeenCalled();
    await act(async () => {
      mock.subscribe.mock.calls[0][0]("SIGNED_IN", { user: { id: "different-user" } });
      resolveUser({ data: { user: { id: "admin-id" } } });
    });
    expect(await screen.findByText("Home")).toBeInTheDocument();
    expect(mock.workspace).not.toHaveBeenCalled();
  });

  it("discards an interrupted admin lookup if the user changes", async () => {
    let resolveRole!: (result: { data: boolean }) => void;
    mock.rpc.mockReturnValue(new Promise(resolve => { resolveRole = resolve; }));
    render(<App />);
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledOnce());
    expect(mock.workspace).not.toHaveBeenCalled();
    await act(async () => {
      mock.subscribe.mock.calls[0][0]("SIGNED_IN", { user: { id: "different-user" } });
      resolveRole({ data: true });
    });
    expect(await screen.findByText("Home")).toBeInTheDocument();
    expect(mock.workspace).not.toHaveBeenCalled();
  });
});
