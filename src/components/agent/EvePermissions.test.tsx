import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import AgentChat from "@/pages/AgentChat";
import { EvePermissions } from "./EvePermissions";
import type { Permissions } from "@/lib/agentChat/permissions";

const state = vi.hoisted(() => ({
  rpc: vi.fn(), getUser: vi.fn(), isAdmin: true, userId: "staff", loading: false, selectionConfirmed: true,
  selectedClient: { id: "11111111-1111-4111-8111-111111111111", name: "Cedar North" },
}));
vi.mock("@/contexts/ClientContext", () => ({ useClient: () => state }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc, auth: { getUser: state.getUser } } }));

const view = { userId: state.userId, scope: state.selectedClient.id };
const label = state.selectedClient.name;
const defaults: Permissions["defaults"] = {
  research: "automatic", reporting: "automatic", opportunities: "automatic", content: "automatic",
  monitoring: "automatic", duda_draft: "ask", clickup: "ask",
};
const client: Permissions = { scope: view.scope, revision: "v1", defaults, overrides: {}, effective: defaults };
const agency = { ...client, scope: "agency" };
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const field = (name: string) => screen.getByRole("combobox", { name });
const change = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
function answer(data: unknown, error: { message: string } | null = null) {
  const abortSignal = vi.fn().mockResolvedValue({ data, error });
  state.rpc.mockReturnValueOnce({ abortSignal });
  return abortSignal;
}
async function open(data: Permissions = client) {
  answer(data);
  const page = render(<EvePermissions view={view} label={label} />);
  click("Permissions");
  await screen.findByLabelText("Internal reporting");
  return page;
}

beforeEach(() => {
  state.rpc.mockReset();
  state.isAdmin = true;
  state.getUser.mockReset().mockResolvedValue({ data: { user: { id: view.userId } } });
  vi.stubEnv("VITE_SUPABASE_URL", "https://zlljsdaxsggkasvympku.supabase.co");
  sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

it.each([true, false])("opens directly from the existing Eve workspace without losing the draft (compact %s)", async compact => {
  state.rpc.mockResolvedValueOnce({ data: { allowed: true, conversations: [] } });
  answer(client);
  render(<AgentChat compact={compact} />);
  fireEvent.change(await screen.findByLabelText("Message the agent"), { target: { value: "Current draft" } });
  expect(state.getUser).not.toHaveBeenCalled();
  click("Permissions");
  await screen.findByLabelText("Internal reporting");
  expect(state.rpc).toHaveBeenLastCalledWith("eve_permission_settings", { _scope: view.scope });
  click("Close");
  expect(screen.getByLabelText("Message the agent")).toHaveValue("Current draft");
});
it("never loads or shows controls to non-admin staff", async () => {
  state.isAdmin = false;
  render(<MemoryRouter future={{ v7_relativeSplatPath: true, v7_startTransition: true }}><AgentChat /></MemoryRouter>);
  expect(screen.queryByText("Permissions")).toBeNull();
  expect(state.rpc).not.toHaveBeenCalled();
});
it("reviews a sparse client patch, requires confirmation, and uses the returned revision", async () => {
  await open();
  expect(field("Internal reporting")).toHaveValue("inherit");
  expect(field("Duda draft edits")).toHaveValue("inherit");
  expect(within(field("ClickUp task creation")).queryByText("Automatic")).toBeNull();
  expect(within(field("Duda draft edits")).queryByText("Automatic")).toBeNull();
  change("Internal reporting", "ask");
  change("ClickUp task creation", "blocked");
  expect(button("Agency defaults")).toBeDisabled();
  click("Review 2 changes");
  expect(state.rpc).toHaveBeenCalledTimes(1);
  expect(screen.getByText("ClickUp task creation")).toBeVisible();
  expect(screen.getByText(label)).toBeVisible();
  click("Back");
  change("ClickUp task creation", "inherit");
  click("Review 1 change");
  answer({ ...client, revision: "v2", overrides: { reporting: "ask" }, effective: { ...defaults, reporting: "ask" } });
  click("Save client settings");
  await screen.findByText("Permissions saved.");
  expect(state.rpc).toHaveBeenLastCalledWith("eve_save_permissions", { _scope: view.scope, _revision: "v1", _changes: { reporting: "ask" } });
  expect(field("Internal reporting")).toHaveValue("ask");
  change("Internal reporting", "inherit");
  click("Review 1 change");
  answer(client);
  click("Save client settings");
  await screen.findByText("Permissions saved.");
  expect(state.rpc).toHaveBeenLastCalledWith("eve_save_permissions", { _scope: view.scope, _revision: "v2", _changes: { reporting: null } });
});
it("requires a separate agency review for resetting an agency default", async () => {
  await open();
  const blocked = { ...defaults, research: "blocked" };
  answer({ ...agency, defaults: blocked, effective: blocked, revision: "agency-v2" });
  click("Agency defaults");
  await screen.findByLabelText("Web research");
  expect(field("Web research")).toHaveValue("blocked");
  click("Reset Web research to Automatic");
  click("Review 1 change");
  expect(screen.getByText(/pauses every client override/)).toBeVisible();
  answer(agency);
  click("Save agency defaults");
  await screen.findByText("Permissions saved.");
  expect(state.rpc).toHaveBeenLastCalledWith("eve_save_permissions", { _scope: "agency", _revision: "agency-v2", _changes: { research: null } });
});
it("shows a paused client override during an agency block and only offers removal", async () => {
  const blocked = { ...defaults, content: "blocked" as const };
  await open({ ...client, defaults: blocked, effective: blocked, overrides: { content: "automatic" } });
  expect(screen.getByText("Blocked by agency")).toBeVisible();
  expect(screen.queryByLabelText("Content drafting")).toBeNull();
  click("Clear Content drafting override");
  click("Review 1 change");
  answer({ ...client, defaults: blocked, effective: blocked, revision: "v2" });
  click("Save client settings");
  await screen.findByText("Permissions saved.");
  expect(state.rpc).toHaveBeenLastCalledWith("eve_save_permissions", { _scope: view.scope, _revision: "v1", _changes: { content: null } });
});
it("never enables development write controls on production or unknown projects", async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://app.os.spearlance.com");
  await open();
  expect(screen.queryByLabelText("Duda draft edits")).toBeNull();
  expect(screen.queryByLabelText("ClickUp task creation")).toBeNull();
  expect(screen.getAllByText("Unavailable here")).toHaveLength(2);
});
it("reloads a fresh revision after a concurrent edit instead of overwriting it", async () => {
  await open();
  change("Website monitoring", "blocked");
  click("Review 1 change");
  answer(null, { message: "FF|CONFLICT|Changed" });
  click("Save client settings");
  expect(await screen.findByRole("alert")).toHaveTextContent("Permissions changed");
  expect(screen.queryByText("Save client settings")).toBeNull();
  answer(client);
  click("Reload settings");
  expect(await screen.findByLabelText("Website monitoring")).toHaveValue("inherit");
  expect(state.rpc).toHaveBeenCalledTimes(3);
});
it("refuses to save under another identity and clears the panel on a client switch", async () => {
  const page = await open();
  change("Website monitoring", "blocked");
  click("Review 1 change");
  state.getUser.mockResolvedValueOnce({ data: { user: { id: "other" } } });
  click("Save client settings");
  await screen.findByRole("alert");
  expect(state.rpc).toHaveBeenCalledTimes(1);
  page.rerender(<EvePermissions view={{ ...view, scope: "client-2" }} label="Client 2" />);
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("aborts pending reads when the account changes", async () => {
  const abortSignal = vi.fn().mockImplementation(() => new Promise(() => {}));
  state.rpc.mockReturnValueOnce({ abortSignal });
  const page = render(<EvePermissions view={view} label={label} />);
  click("Permissions");
  await waitFor(() => expect(abortSignal).toHaveBeenCalled());
  page.rerender(<EvePermissions view={{ ...view, scope: "client-2" }} label="Client 2" />);
  expect(abortSignal.mock.calls[0][0].aborted).toBe(true);
  expect(screen.queryByRole("dialog")).toBeNull();
});
it.each([
  { ...client, scope: "another" }, { ...client, effective: { ...defaults, clickup: "automatic" } },
  { ...client, overrides: { content: "blocked" } }, { ...client, defaults: {} },
])("fails closed on an invalid snapshot %#", async data => {
  answer(data);
  render(<EvePermissions view={view} label={label} />);
  click("Permissions");
  await screen.findByRole("alert");
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("never presents an unchanged response as a successful save", async () => {
  await open();
  change("Web research", "blocked");
  click("Review 1 change");
  answer(client);
  click("Save client settings");
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm the save");
  expect(screen.queryByText("Permissions saved.")).toBeNull();
});
it("keeps unsaved changes local and asks before discarding", async () => {
  await open();
  change("Web research", "blocked");
  click("Close");
  click("Keep editing");
  expect(field("Web research")).toHaveValue("blocked");
  click("Close");
  click("Discard changes");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(state.rpc).toHaveBeenCalledTimes(1);
});
