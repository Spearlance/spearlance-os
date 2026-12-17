---
name: fulfillment-review
description: "Use to resume a specific deliverable, check ClickUp sync, identify task owners and blockers, or verify whether work passed QA, approval and execution."
metadata:
  version: "1.0"
---

# Check what actually happened

This is a read-only review in the verified client scope. Respect active modules and available tools. A status question never triggers a write, a retry, a new assignment or an approval request.

1. Read `get_client_context` and find the work through `get_client_tasks`. Match service, location, source record, page and acceptance criteria. Follow returned cursors as needed. Resolve IDs yourself. If two tasks still match, ask which title the person means.
2. Check the task's sync state separately from its work state. Only confirmed sync establishes that the linked task reached ClickUp. Pending means queued and dead means sync failed. An empty list covers only linked Fulfillment work. Flag missing ClickUp visibility before recommending a new task.
3. Read `get_run_status` for the resolved task ID. Use `get_task_history` to check ownership changes, conflicting reports or a stalled handoff. Treat past chat as a lead. Confirm the latest owner and due date from records, or mark them unknown.
4. Compare acceptance criteria to the saved artifact and execution receipt. Verify which version the independent reviewer checked and whether it changed afterward. A missing receipt, failed check or later edit leaves verification open. For content fixes, propose returning the specific finding to `content`, followed by a fresh check from `qa`. Keep the maker and reviewer separate.
5. For an action requiring approval, match the exact requested action, target and version to the recorded decision and check for execution evidence including `executed_at` where applicable. A QA pass, approval or scheduled date alone cannot prove delivery. Check the actual outcome when accessible. Never repeat an action to see if it worked.

Lead with the furthest confirmed result. Give the task reference, dated evidence, any conflicting status, and the next responsible person or agent with one concrete next step. State what remains unverified.
