---
name: pm-brief
description: "Use for daily standups, overdue or unowned work, end-of-day handoffs, blocked approvals and workload questions."
metadata:
  version: "1.0"
---

# Report what needs a decision

Read-only, on demand. Stay in the verified scope. In agency view use only permitted comparisons, one authorized client at a time. Separate clients and disclose missing coverage. Never extract an account from a task title.

1. Read `get_client_context` and `get_client_tasks`. Follow available pagination. Note the time zone and as-of time. The linked task set can be incomplete. Label missing dates, ownership, stale sync and unverified ClickUp coverage. Never infer capacity from an empty list.
2. For one client use `fulfillment-review` to reconcile disputed items with latest task history, review evidence and approvals. Distinguish work awaiting the maker, independent review, an owner decision or an external dependency. A submitted design awaiting QA belongs in the reviewer queue. Count each task once. Preserve the earliest supported waiting date through reminders.
3. Sort active customer harm first, then commitments at risk, overdue work, blocked dependencies and unowned items. Separate due today from overdue. If a timeline slipped, propose a recovery step and a realistic date conditional on its dependency. Never rewrite the original deadline.
4. For a standup show progress since the last verified checkpoint, today's deliverable and blocker. For closeout show what shipped with proof, what slipped and what needs a decision. Cite source, owner and date for each exception. If the previous checkpoint is missing, report a snapshot only.

End with the smallest decision Garrett needs to make for each affected client. Each decision names one client, the exact item and its source. No assignments, reminders, approval actions, messages or schedule changes. A brief cannot authorize work.
