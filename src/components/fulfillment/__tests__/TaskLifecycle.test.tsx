import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

type Row = Record<string, unknown>;
type Reply = { data: unknown; error: unknown };

const api = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  /** One handler per operation; each returns what functions.invoke would resolve to. */
  handlers: {} as Record<string, (input: Record<string, unknown>) => { data: unknown; error: unknown }>,
  calls: [] as { operation: string; input: Record<string, unknown> }[],
  toastSuccess: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: api.toastSuccess, error: vi.fn() } }));

vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    const filters: Record<string, unknown> = {};
    const chain = {
      select: () => chain,
      order: () => chain,
      range: () => chain,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return chain;
      },
      then: (resolve: (result: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({
          data: (api.tables[table] ?? []).filter((row) =>
            Object.entries(filters).every(([column, value]) => row[column] === value),
          ),
          error: null,
        }).then(resolve, reject),
    };
    return chain;
  };
  const invoke = async (name: string, options: { body: { operation: string; input: Record<string, unknown> } }) => {
    if (name !== "fulfillment-api") throw new Error(`unexpected function ${name}`);
    const { operation, input } = options.body;
    api.calls.push({ operation, input });
    const handler = api.handlers[operation];
    if (!handler) throw new Error(`no handler for ${operation}`);
    return handler(input);
  };
  return { supabase: { from: (table: string) => builder(table), rpc: vi.fn(), functions: { invoke } } };
});

import { WorkPanel } from "../work/WorkPanel";

const CLIENT = "c1";

const ok = (data: unknown): Reply => ({ data: { ok: true, data }, error: null });

/** A refusal as supabase-js reports it: a non-2xx answer whose JSON body sits on the error's response. */
const refused = (code: string, message: string): Reply => ({
  data: null,
  error: {
    name: "FunctionsHttpError",
    message: "Edge Function returned a non-2xx status code",
    context: { json: async () => ({ ok: false, error: { code, message } }) },
  },
});

function task(overrides: Row = {}): Row {
  return {
    id: "t1",
    client_id: CLIENT,
    module_key: "aeo",
    title: "Write the permit answer",
    description: "Cover the town permit rules.",
    acceptance_criteria: "Answer is on the page.",
    risk_level: "standard",
    action_scope: null,
    sync_state: "confirmed",
    work_state: "open",
    clickup_task_url: "https://app.clickup.com/t/abc123",
    due_date: "2026-12-20",
    assignee_ids: ["101"],
    revision: 3,
    clickup_synced_at: "2026-12-05T10:00:00Z",
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

const PEOPLE = [
  { clickup_user_id: "101", display_name: "Dana Reyes" },
  { clickup_user_id: "102", display_name: "Sam Okafor" },
];

function seed(taskOverrides: Row = {}, outbox: Row[] = []) {
  api.tables = {
    fulfillment_task_refs: [task(taskOverrides)],
    execution_receipts: [],
    fulfillment_qa_requests: [],
    approval_records: [],
    fulfillment_outbox: outbox,
  };
  api.handlers = {
    list_task_assignees: () => ok({ assignees: PEOPLE, note: "An admin keeps it." }),
    get_task_history: () => ok({ task_id: "t1", clickup_synced_at: "2026-12-05T10:00:00Z", events: [] }),
  };
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <WorkPanel clientId={CLIENT} moduleKey="aeo" />
    </QueryClientProvider>,
  );
  return { invalidate };
}

async function openTask() {
  fireEvent.click(await screen.findByRole("button", { name: /Write the permit answer/ }));
  const detail = screen.getByRole("complementary", { name: "Task details" });
  await within(detail).findByRole("region", { name: "Approvals" });
  return detail;
}

async function openEditForm() {
  const detail = await openTask();
  fireEvent.click(within(detail).getByRole("button", { name: "Edit task" }));
  return { detail, form: within(detail).getByRole("form", { name: "Edit task" }) };
}

const callsTo = (operation: string) => api.calls.filter((call) => call.operation === operation).map((call) => call.input);

describe("Task editing, assignees, comments and history", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.calls.length = 0;
    seed();
  });

  it("sends only the changed fields with the revision the form was opened on", async () => {
    api.handlers.update_client_task = () => ok({ task: task({ revision: 4 }), changed: true });
    const { invalidate } = setup();
    const { detail, form } = await openEditForm();

    expect(within(form).getByLabelText("Title")).toHaveValue("Write the permit answer");
    expect(within(form).getByLabelText("Acceptance criteria")).toHaveValue("Answer is on the page.");
    expect(within(form).getByLabelText("Description (optional)")).toHaveValue("Cover the town permit rules.");
    expect(within(form).getByLabelText("Due date (optional)")).toHaveValue("2026-12-20");
    const save = within(form).getByRole("button", { name: "Save changes" });
    expect(save).toBeDisabled();

    fireEvent.change(within(form).getByLabelText("Title"), { target: { value: "  Write the permit answer for Concord  " } });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);

    await waitFor(() => expect(callsTo("update_client_task")).toHaveLength(1));
    expect(callsTo("update_client_task")[0]).toEqual({
      task_id: "t1",
      title: "Write the permit answer for Concord",
      expected_revision: 3,
    });
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["fulfillment", CLIENT, "work"] }));
    // The form closes and the success message does not claim ClickUp has the change.
    await waitFor(() => expect(within(detail).queryByRole("form", { name: "Edit task" })).not.toBeInTheDocument());
    expect(api.toastSuccess).toHaveBeenCalledWith("Saved. Your changes are waiting to be sent to ClickUp.");
  });

  it("clears the due date with clear_due_date rather than an empty date", async () => {
    api.handlers.update_client_task = () => ok({ task: task({ due_date: null, revision: 4 }), changed: true });
    setup();
    const { form } = await openEditForm();
    fireEvent.change(within(form).getByLabelText("Due date (optional)"), { target: { value: "" } });
    const save = within(form).getByRole("button", { name: "Save changes" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(callsTo("update_client_task")).toHaveLength(1));
    expect(callsTo("update_client_task")[0]).toEqual({ task_id: "t1", clear_due_date: true, expected_revision: 3 });
  });

  it("refuses an empty title or over-long text before anything is sent", async () => {
    api.handlers.update_client_task = () => ok({ task: task(), changed: true });
    setup();
    const { form } = await openEditForm();
    fireEvent.change(within(form).getByLabelText("Title"), { target: { value: "   " } });
    fireEvent.change(within(form).getByLabelText("Acceptance criteria"), { target: { value: "x".repeat(4001) } });
    fireEvent.submit(form);
    expect(await within(form).findByText("Give the task a title.")).toBeInTheDocument();
    expect(within(form).getByText("Keep this to 4000 characters or fewer.")).toBeInTheDocument();
    expect(callsTo("update_client_task")).toHaveLength(0);
  });

  it("says the task changed and reloads it when the server reports a conflict", async () => {
    api.handlers.update_client_task = () =>
      refused("CONFLICT", "The task changed since you read it. Read it again and retry.");
    const { invalidate } = setup();
    const { form } = await openEditForm();
    fireEvent.change(within(form).getByLabelText("Title"), { target: { value: "My title" } });
    const save = within(form).getByRole("button", { name: "Save changes" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);

    const alert = await within(form).findByRole("alert");
    expect(alert).toHaveTextContent("Someone else changed this task while you were editing");
    expect(alert).toHaveTextContent("your changes were not saved");
    expect(alert.textContent).not.toContain("CONFLICT");
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["fulfillment", CLIENT, "work"] }));
    expect(save).toBeDisabled();
    expect(api.toastSuccess).not.toHaveBeenCalled();

    // Someone else's version is now on the server; reloading shows it and edits from its revision.
    api.tables.fulfillment_task_refs = [task({ title: "Their title", revision: 4 })];
    api.handlers.update_client_task = () => ok({ task: task({ revision: 5 }), changed: true });
    fireEvent.click(within(form).getByRole("button", { name: "Reload task" }));
    await waitFor(() => expect(within(form).getByLabelText("Title")).toHaveValue("Their title"));
    expect(within(form).queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText("Title"), { target: { value: "Our title" } });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(callsTo("update_client_task")).toHaveLength(2));
    expect(callsTo("update_client_task")[1]).toEqual({ task_id: "t1", title: "Our title", expected_revision: 4 });
  });

  it("shows the server's own words for any other refusal", async () => {
    api.handlers.update_client_task = () => refused("FORBIDDEN", "You do not have access to this task.");
    setup();
    const { form } = await openEditForm();
    fireEvent.change(within(form).getByLabelText("Title"), { target: { value: "My title" } });
    const save = within(form).getByRole("button", { name: "Save changes" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    const alert = await within(form).findByRole("alert");
    expect(alert).toHaveTextContent("You do not have access to this task.");
    expect(within(form).queryByRole("button", { name: "Reload task" })).not.toBeInTheDocument();
  });

  it("shows who is assigned and sends the exact new set of people", async () => {
    api.handlers.assign_client_task = () => ok({ task: task({ assignee_ids: ["101", "102"] }), changed: true });
    const { invalidate } = setup();
    const detail = await openTask();
    const assigned = within(detail).getByRole("region", { name: "Assigned to" });
    const dana = await within(assigned).findByRole("checkbox", { name: "Dana Reyes" });
    const sam = within(assigned).getByRole("checkbox", { name: "Sam Okafor" });
    expect(dana).toBeChecked();
    expect(sam).not.toBeChecked();
    const save = within(assigned).getByRole("button", { name: "Save assignees" });
    expect(save).toBeDisabled();

    fireEvent.click(sam);
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() => expect(callsTo("assign_client_task")).toHaveLength(1));
    expect(callsTo("assign_client_task")[0]).toEqual({ task_id: "t1", assignee_ids: ["101", "102"] });
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["fulfillment", CLIENT, "work"] }));
    await waitFor(() =>
      expect(api.toastSuccess).toHaveBeenCalledWith("Saved. The assignees are waiting to be sent to ClickUp."),
    );
  });

  it("explains that no one can be assigned when the list of people is empty", async () => {
    api.handlers.list_task_assignees = () => ok({ assignees: [], note: "An admin keeps it." });
    seed({ assignee_ids: [] });
    api.handlers.list_task_assignees = () => ok({ assignees: [], note: "An admin keeps it." });
    setup();
    const detail = await openTask();
    const assigned = within(detail).getByRole("region", { name: "Assigned to" });
    expect(await within(assigned).findByText(/No assignable people have been set up yet/)).toBeInTheDocument();
    expect(assigned).toHaveTextContent("An admin keeps the list.");
    expect(assigned).toHaveTextContent("No one is assigned.");
    expect(within(assigned).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(assigned).getByRole("button", { name: "Save assignees" })).toBeDisabled();
  });

  it("posts a comment with an idempotency key and clears the box on success", async () => {
    const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValue("11111111-2222-4333-8444-555555555555");
    api.handlers.add_task_comment = () => ok({ comment: { id: "cm1" }, duplicate: false });
    const { invalidate } = setup();
    const detail = await openTask();
    const comments = within(detail).getByRole("region", { name: "Comments" });
    const box = within(comments).getByLabelText("Add a comment");
    const post = within(comments).getByRole("button", { name: "Post comment" });
    expect(post).toBeDisabled();

    fireEvent.change(box, { target: { value: "  Checked with the town clerk.  " } });
    fireEvent.click(post);

    await waitFor(() => expect(callsTo("add_task_comment")).toHaveLength(1));
    expect(callsTo("add_task_comment")[0]).toEqual({
      task_id: "t1",
      body: "Checked with the town clerk.",
      idempotency_key: "11111111-2222-4333-8444-555555555555",
    });
    await waitFor(() => expect(box).toHaveValue(""));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["fulfillment", CLIENT, "work"] }));
    expect(api.toastSuccess).toHaveBeenCalledWith("Comment saved. It is waiting to be sent to ClickUp.");
    uuid.mockRestore();
  });

  it("keeps the text and reuses the same key when a failed comment is sent again", async () => {
    const uuid = vi.spyOn(crypto, "randomUUID");
    api.handlers.add_task_comment = () => refused("UPSTREAM_UNAVAILABLE", "The service is busy. Try again.");
    setup();
    const detail = await openTask();
    const comments = within(detail).getByRole("region", { name: "Comments" });
    const box = within(comments).getByLabelText("Add a comment");
    fireEvent.change(box, { target: { value: "Second look done." } });
    fireEvent.click(within(comments).getByRole("button", { name: "Post comment" }));

    expect(await within(comments).findByRole("alert")).toHaveTextContent("The service is busy. Try again.");
    expect(box).toHaveValue("Second look done.");

    api.handlers.add_task_comment = () => ok({ comment: { id: "cm1" }, duplicate: true });
    fireEvent.click(within(comments).getByRole("button", { name: "Post comment" }));
    await waitFor(() => expect(callsTo("add_task_comment")).toHaveLength(2));
    const [first, second] = callsTo("add_task_comment");
    expect(String(first.idempotency_key).length).toBeGreaterThanOrEqual(8);
    expect(second.idempotency_key).toBe(first.idempotency_key);
    expect(uuid).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(box).toHaveValue(""));
    uuid.mockRestore();
  });

  it("renders the task history and its comments in plain words, newest first", async () => {
    api.handlers.get_task_history = () =>
      ok({
        task_id: "t1",
        clickup_synced_at: "2026-12-05T10:00:00Z",
        events: [
          {
            at: "2026-12-01T10:00:00Z",
            event: "task_created",
            actor_id: "u1",
            actor_kind: "agent",
            actor_label: "AEO agent",
            detail: { title: "Write the permit answer", module_key: "aeo", risk_level: "standard" },
          },
          {
            at: "2026-12-02T10:00:00Z",
            event: "task_changed",
            actor_id: "u2",
            actor_kind: "fmm",
            actor_label: null,
            detail: {
              due_date: { from: null, to: "2026-12-20" },
              assignee_ids: { from: [], to: ["101"] },
              work_state: { from: "open", to: "in_qa" },
            },
          },
          {
            at: "2026-12-03T10:00:00Z",
            event: "comment",
            actor_id: "u2",
            actor_kind: "fmm",
            actor_label: null,
            detail: {
              comment_id: "cm1",
              origin: "spearlanceos",
              author_kind: "fmm",
              author_label: "Account manager",
              body: "Checked with the town clerk.",
              sync_state: "pending",
            },
          },
          {
            at: "2026-12-04T10:00:00Z",
            event: "clickup_sync",
            actor_id: null,
            actor_kind: "system",
            actor_label: null,
            detail: { kind: "update_task", state: "dead", attempts: 5, last_error: "ClickUp refused the change." },
          },
        ],
      });
    setup();
    const detail = await openTask();
    const history = within(detail).getByRole("region", { name: "History" });
    const list = await within(history).findByRole("list", { name: "Task history, newest first" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(4);

    expect(items[0]).toHaveTextContent("ClickUp update · Automatic");
    expect(items[0]).toHaveTextContent("Send the task edits to ClickUp: could not be sent to ClickUp");
    expect(items[0]).toHaveTextContent("Error: ClickUp refused the change.");
    expect(items[1]).toHaveTextContent("Comment · Account manager");
    expect(items[1]).toHaveTextContent("Checked with the town clerk.");
    expect(items[1]).toHaveTextContent("Waiting to send to ClickUp");
    expect(items[2]).toHaveTextContent("Task changed · Account manager");
    expect(items[2]).toHaveTextContent("Due date set to Dec 20, 2026");
    expect(items[2]).toHaveTextContent("Assigned to Dana Reyes");
    expect(items[2]).toHaveTextContent("Status changed from Open to Being checked");
    expect(items[3]).toHaveTextContent("Task created · AEO agent");
    expect(history).toHaveTextContent("This task was last read from ClickUp");

    // The same comment is listed under Comments with its honest ClickUp state.
    const comments = within(detail).getByRole("region", { name: "Comments" });
    const comment = within(within(comments).getByRole("list", { name: "Comments on this task" })).getByRole("listitem");
    expect(comment).toHaveTextContent("Checked with the town clerk.");
    expect(comment).toHaveTextContent("Waiting to send to ClickUp");
    expect(comment).not.toHaveTextContent("In ClickUp");
  });

  it("says when changes made here have not reached ClickUp yet", async () => {
    seed({}, [
      { id: "o1", client_id: CLIENT, task_ref_id: "t1", kind: "update_task", state: "pending", attempts: 0, max_attempts: 5, last_error: null, updated_at: "2026-12-02T08:00:00Z" },
      { id: "o2", client_id: CLIENT, task_ref_id: "t1", kind: "add_comment", state: "dead", attempts: 5, max_attempts: 5, last_error: "No such task.", updated_at: "2026-12-02T09:00:00Z" },
      { id: "o3", client_id: CLIENT, task_ref_id: "t1", kind: "set_assignees", state: "confirmed", attempts: 1, max_attempts: 5, last_error: null, updated_at: "2026-12-02T07:00:00Z" },
    ]);
    setup();
    const detail = await openTask();
    const notice = within(detail).getByRole("region", { name: "Changes made here" });
    expect(notice).toHaveTextContent("1 change made here is waiting to be sent to ClickUp.");
    expect(notice).toHaveTextContent("ClickUp still shows the earlier version.");
    expect(within(notice).getByRole("alert")).toHaveTextContent("1 change made here could not be sent to ClickUp.");
    expect(within(detail).getByRole("region", { name: "ClickUp sync" })).toHaveTextContent(
      "Send the task edits to ClickUp · Waiting to send",
    );
  });

  it.each([
    ["complete", "complete"],
    ["cancelled", "cancelled"],
  ])("hides editing and reassigning on a %s task", async (workState, word) => {
    seed({ work_state: workState });
    setup();
    const detail = await openTask();
    await within(detail).findByText("Dana Reyes");
    expect(within(detail).queryByRole("button", { name: "Edit task" })).not.toBeInTheDocument();
    expect(within(detail).queryByRole("form", { name: "Edit task" })).not.toBeInTheDocument();
    expect(within(detail).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(detail).queryByRole("button", { name: "Save assignees" })).not.toBeInTheDocument();
    expect(detail).toHaveTextContent(`This task is ${word}, so it can no longer be edited or reassigned here.`);
  });
});
