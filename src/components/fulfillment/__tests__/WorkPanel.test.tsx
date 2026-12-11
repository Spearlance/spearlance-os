import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

type Rows = Record<string, unknown>[];
type Result = { data: Rows | null; error: { message: string } | null };

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  failing: new Set<string>(),
  calls: [] as { table: string; filters: Record<string, unknown> }[],
  rpc: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  /** A chainable, awaitable stand-in for the query builder that applies eq filters to the fake rows. */
  const builder = (table: string) => {
    const filters: Record<string, unknown> = {};
    db.calls.push({ table, filters });
    const chain = {
      select: () => chain,
      order: () => chain,
      range: () => chain,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return chain;
      },
      then: (resolve: (result: Result) => unknown, reject?: (reason: unknown) => unknown) => {
        const result: Result = db.failing.has(table)
          ? { data: null, error: { message: "boom" } }
          : {
              data: (db.tables[table] ?? []).filter((row) =>
                Object.entries(filters).every(([column, value]) => row[column] === value),
              ),
              error: null,
            };
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return chain;
  };
  /** The task detail also reads the assignable people and the task history from the Fulfillment API. */
  const invoke = async (_name: string, options: { body: { operation: string } }) => ({
    data: {
      ok: true,
      data:
        options.body.operation === "list_task_assignees"
          ? { assignees: [] }
          : { task_id: "t", clickup_synced_at: null, events: [] },
    },
    error: null,
  });
  return { supabase: { from: (table: string) => builder(table), rpc: db.rpc, functions: { invoke } } };
});

import { WorkPanel } from "../work/WorkPanel";

const CLIENT = "c1";
const HOUR = 60 * 60 * 1000;
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

function task(id: string, title: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    client_id: CLIENT,
    module_key: "aeo",
    title,
    description: null,
    acceptance_criteria: `Criteria for ${title}`,
    source_type: "none",
    source_id: null,
    dedupe_key: `key-${id}`,
    risk_level: "standard",
    action_scope: null,
    sync_state: "pending",
    work_state: "open",
    clickup_list_id: "901",
    clickup_folder_id: null,
    clickup_task_id: null,
    clickup_task_url: null,
    mapping_version: 1,
    cached_status: null,
    cached_status_type: null,
    cached_at: null,
    created_by: null,
    completed_at: null,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

function approval(id: string, taskId: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    client_id: CLIENT,
    task_ref_id: taskId,
    action_scope: "publish",
    target: "https://example.test/roof-cost",
    payload_hash: "hash",
    state: "pending",
    requested_by: "u-agent",
    decided_by: null,
    decided_at: null,
    reason: null,
    expires_at: iso(2 * HOUR),
    created_at: "2026-12-02T10:00:00Z",
    ...overrides,
  };
}

const TASKS = [
  task("t1", "Publish the roof cost answer", {
    risk_level: "high",
    action_scope: "publish",
    work_state: "awaiting_approval",
    sync_state: "confirmed",
    clickup_task_url: "https://app.clickup.com/t/abc123",
    description: "Answer the cost question on the roofing page.",
  }),
  task("t2", "Fix the DNS record", { risk_level: "high", action_scope: "dns", work_state: "in_qa" }),
  task("t3", "Write the permit answer", { sync_state: "dead", work_state: "qa_failed" }),
  task("t4", "Other module task", { module_key: "seo" }),
  task("t5", "Other client task", { client_id: "c2" }),
];

function seed(overrides: Record<string, Rows> = {}) {
  db.tables = {
    fulfillment_task_refs: TASKS,
    execution_receipts: [
      {
        id: "r1",
        client_id: CLIENT,
        task_ref_id: "t1",
        actor_kind: "agent",
        result: "succeeded",
        summary: "Drafted the answer.",
        created_at: "2026-12-02T09:00:00Z",
      },
    ],
    fulfillment_qa_requests: [
      {
        id: "q1",
        client_id: CLIENT,
        task_ref_id: "t1",
        state: "passed",
        result_notes: "Reads well.",
        checks: [{ name: "Links work", passed: true }],
        decided_at: "2026-12-02T09:30:00Z",
        created_at: "2026-12-02T09:10:00Z",
      },
      {
        id: "q2",
        client_id: CLIENT,
        task_ref_id: "t2",
        state: "pending",
        result_notes: null,
        checks: [],
        decided_at: null,
        created_at: "2026-12-02T09:10:00Z",
      },
    ],
    approval_records: [approval("a1", "t1")],
    fulfillment_outbox: [
      {
        id: "o1",
        client_id: CLIENT,
        task_ref_id: "t3",
        kind: "create_task",
        state: "dead",
        attempts: 5,
        max_attempts: 5,
        last_error: "ClickUp said the list does not exist.",
        updated_at: "2026-12-02T08:00:00Z",
        created_at: "2026-12-02T07:00:00Z",
      },
    ],
    ...overrides,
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

const taskButton = (title: string) => screen.findByRole("button", { name: new RegExp(title) });

async function openTask(title: string) {
  fireEvent.click(await taskButton(title));
  const detail = screen.getByRole("complementary", { name: "Task details" });
  await within(detail).findByRole("region", { name: "Approvals" });
  return detail;
}

describe("WorkPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.failing.clear();
    db.calls.length = 0;
    seed();
  });

  it("shows the empty state when no task is recorded", async () => {
    seed({ fulfillment_task_refs: [] });
    setup();
    expect(await screen.findByText("No tasks have been recorded for this module yet.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Tasks" })).not.toBeInTheDocument();
  });

  it("shows an error state without inventing data", async () => {
    db.failing.add("fulfillment_task_refs");
    setup();
    expect(await screen.findByRole("alert")).toHaveTextContent("Tasks could not be loaded.");
    expect(screen.queryByText("No tasks have been recorded for this module yet.")).not.toBeInTheDocument();
  });

  it("asks only for this client and module", async () => {
    setup();
    const list = await screen.findByRole("list", { name: "Tasks" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.queryByText("Other module task")).not.toBeInTheDocument();
    expect(screen.queryByText("Other client task")).not.toBeInTheDocument();
    expect(db.calls[0]).toEqual({ table: "fulfillment_task_refs", filters: { client_id: CLIENT, module_key: "aeo" } });
  });

  it("labels work state, ClickUp state and high risk in plain language", async () => {
    setup();
    const publish = await taskButton("Publish the roof cost answer");
    expect(publish).toHaveTextContent("Needs your approval");
    expect(publish).toHaveTextContent("In ClickUp");
    expect(publish).toHaveTextContent("High risk: publishing");

    const dns = await taskButton("Fix the DNS record");
    expect(dns).toHaveTextContent("Being checked");
    expect(dns).toHaveTextContent("Waiting to be sent to ClickUp");
    expect(dns).toHaveTextContent("High risk: DNS change");

    const permit = await taskButton("Write the permit answer");
    expect(permit).toHaveTextContent("Sent back");
    expect(permit).toHaveTextContent("Could not be sent to ClickUp");
    expect(permit).not.toHaveTextContent("High risk");
  });

  it("links a confirmed task to ClickUp in a new tab with rel=noopener", async () => {
    setup();
    await taskButton("Publish the roof cost answer");
    const links = screen.getAllByRole("link", { name: /in ClickUp/ });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "https://app.clickup.com/t/abc123");
    expect(links[0]).toHaveAttribute("target", "_blank");
    expect(links[0].getAttribute("rel")).toContain("noopener");
  });

  it("opens the detail for the selected task from a keyboard-focusable button", async () => {
    setup();
    const button = await taskButton("Publish the roof cost answer");
    expect(button).toHaveAttribute("aria-pressed", "false");
    const detail = await openTask("Publish the roof cost answer");
    expect(button).toHaveAttribute("aria-pressed", "true");

    expect(within(detail).getByText("Criteria for Publish the roof cost answer")).toBeInTheDocument();
    expect(within(detail).getByText("Answer the cost question on the roofing page.")).toBeInTheDocument();

    const work = within(detail).getByRole("region", { name: "Work done" });
    expect(work).toHaveTextContent("Succeeded · by AI agent");
    expect(work).toHaveTextContent("Drafted the answer.");

    const checks = within(detail).getByRole("region", { name: "Checks" });
    expect(checks).toHaveTextContent("Passed");
    expect(checks).toHaveTextContent("Reads well.");
    expect(checks).toHaveTextContent("Links work: Passed");
    expect(within(checks).queryByRole("button")).not.toBeInTheDocument();

    const approvals = within(detail).getByRole("region", { name: "Approvals" });
    expect(approvals).toHaveTextContent("Waiting for a decision · publishing");
    expect(approvals).toHaveTextContent("https://example.test/roof-cost");

    expect(db.calls.filter((call) => call.table !== "fulfillment_task_refs").map((call) => call.filters)).toEqual(
      Array(4).fill({ client_id: CLIENT, task_ref_id: "t1" }),
    );
  });

  it("shows the ClickUp error for a task that could not be sent", async () => {
    setup();
    const detail = await openTask("Write the permit answer");
    expect(within(detail).getByRole("region", { name: "Why it could not be sent to ClickUp" })).toHaveTextContent(
      "ClickUp said the list does not exist.",
    );
    const sync = within(detail).getByRole("region", { name: "ClickUp sync" });
    expect(sync).toHaveTextContent("Create the ClickUp task · Gave up");
    expect(sync).toHaveTextContent("5 of 5 attempts");
  });

  it("marks an expired approval Expired and offers no buttons", async () => {
    seed({ approval_records: [approval("a1", "t1", { expires_at: iso(-HOUR) })] });
    setup();
    const detail = await openTask("Publish the roof cost answer");
    const approvals = within(detail).getByRole("region", { name: "Approvals" });
    expect(approvals).toHaveTextContent("Expired");
    expect(within(approvals).queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers no buttons on an approval that was already decided", async () => {
    seed({ approval_records: [approval("a1", "t1", { state: "approved", decided_at: iso(-HOUR) })] });
    setup();
    const detail = await openTask("Publish the roof cost answer");
    const approvals = within(detail).getByRole("region", { name: "Approvals" });
    expect(approvals).toHaveTextContent("Approved");
    expect(within(approvals).queryByRole("button")).not.toBeInTheDocument();
  });

  it("approves only after a confirm step that restates the action and target, then refreshes", async () => {
    db.rpc.mockResolvedValue({ data: { task_work_state: "complete" }, error: null });
    const { invalidate } = setup();
    const detail = await openTask("Publish the roof cost answer");
    const approvals = within(detail).getByRole("region", { name: "Approvals" });
    expect(within(approvals).getByRole("button", { name: "Reject" })).toBeInTheDocument();

    fireEvent.click(within(approvals).getByRole("button", { name: "Approve" }));
    expect(db.rpc).not.toHaveBeenCalled();

    const dialog = screen.getByRole("alertdialog", { name: "Approve this action?" });
    expect(dialog).toHaveTextContent("publishing");
    expect(dialog).toHaveTextContent("https://example.test/roof-cost");
    expect(dialog).toHaveTextContent("Publish the roof cost answer");

    fireEvent.change(within(dialog).getByLabelText("Reason (optional)"), { target: { value: "  Looks right  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, approve" }));

    await waitFor(() =>
      expect(db.rpc).toHaveBeenCalledWith("fulfillment_decide_approval", {
        _approval_id: "a1",
        _approve: true,
        _reason: "Looks right",
      }),
    );
    expect(db.rpc).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["fulfillment", CLIENT, "work"] }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("sends nothing when the confirm step is cancelled", async () => {
    setup();
    const detail = await openTask("Publish the roof cost answer");
    fireEvent.click(within(detail).getByRole("button", { name: "Reject" }));
    const dialog = screen.getByRole("alertdialog", { name: "Reject this action?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("rejects with no reason when none is typed", async () => {
    db.rpc.mockResolvedValue({ data: {}, error: null });
    setup();
    const detail = await openTask("Publish the roof cost answer");
    fireEvent.click(within(detail).getByRole("button", { name: "Reject" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, reject" }));
    await waitFor(() =>
      expect(db.rpc).toHaveBeenCalledWith("fulfillment_decide_approval", {
        _approval_id: "a1",
        _approve: false,
        _reason: undefined,
      }),
    );
  });

  it("shows only the human part of a refusal", async () => {
    db.rpc.mockResolvedValue({
      data: null,
      error: { message: "FF|CONFLICT|You cannot approve your own request.", code: "P0001" },
    });
    const { invalidate } = setup();
    const detail = await openTask("Publish the roof cost answer");
    fireEvent.click(within(detail).getByRole("button", { name: "Approve" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, approve" }));

    const alert = await within(detail).findByRole("alert");
    expect(alert).toHaveTextContent("You cannot approve your own request.");
    expect(alert.textContent).not.toContain("FF|");
    expect(alert.textContent).not.toContain("CONFLICT");
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("needs notes before a check can be passed or sent back, then calls the function", async () => {
    db.rpc.mockResolvedValue({ data: { task_work_state: "qa_failed" }, error: null });
    const { invalidate } = setup();
    const detail = await openTask("Fix the DNS record");
    const checks = within(detail).getByRole("region", { name: "Checks" });
    const pass = within(checks).getByRole("button", { name: "Pass" });
    const sendBack = within(checks).getByRole("button", { name: "Send back" });
    expect(pass).toBeDisabled();
    expect(sendBack).toBeDisabled();

    fireEvent.change(within(checks).getByLabelText("Notes (required)"), { target: { value: "   " } });
    expect(sendBack).toBeDisabled();

    fireEvent.change(within(checks).getByLabelText("Notes (required)"), { target: { value: " Wrong record type " } });
    expect(pass).toBeEnabled();
    fireEvent.click(sendBack);

    await waitFor(() =>
      expect(db.rpc).toHaveBeenCalledWith("fulfillment_record_qa_result", {
        _qa_request_id: "q2",
        _passed: false,
        _notes: "Wrong record type",
        _checks: [],
      }),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["fulfillment", CLIENT, "work"] }));
  });

  it("offers no create or delete controls", async () => {
    setup();
    await openTask("Publish the roof cost answer");
    expect(screen.queryByRole("button", { name: /new|create|delete|remove/i })).not.toBeInTheDocument();
  });
});
