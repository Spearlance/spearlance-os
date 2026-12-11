# Phase 3 evidence: work coordination and QA (Dev only)

> Screenshots named in this file are stored in Google Drive, not in the repository. See [`../SCREENSHOTS.md`](../SCREENSHOTS.md).

Date: 2026-12-10. Environment: Dev Supabase `zlljsdaxsggkasvympku`. Production was not contacted. Nothing was written to ClickUp.

## What was built

| Piece | Where |
|---|---|
| Agent accounts (one per agent, revocable, assigned to named clients) | `fulfillment_agents`, `fulfillment_agent_clients` |
| ClickUp list per client per module (`Active Clients` structure, decision D6) | `client_clickup_lists` |
| Task references, outbox, receipts, QA requests, approvals, webhook events | migration `20261210160000_fulfillment_work_coordination` (+ rollback, + test) |
| Typed write functions (create task, record receipt, submit for QA, record QA result, request / decide / check approval) | same migration |
| API and MCP operations | `supabase/functions/_shared/fulfillment/core.ts`, `fulfillment-api` v2, `fulfillment-mcp` v2 |
| Outbox worker (run by an admin on demand, not scheduled) | `fulfillment-worker` v1, logic in `_shared/fulfillment/outboxWorker.ts` |
| ClickUp webhook receiver (signature checked; refuses everything until a secret is set) | `clickup-webhook` v1 |
| Work panel on each module page | `src/components/fulfillment/work/` |

MCP tools now offered (12): the four Phase 2 read tools plus `get_client_tasks`, `create_client_task`, `record_execution`, `submit_for_qa`, `record_qa_result`, `request_approval`, `check_approval`, `get_run_status`. There is no approve tool, no generic update tool and no SQL tool.

## Rules the database enforces

- An agent is its own sign-in. It sees only clients assigned to it, and never the `clients` table itself (which holds billing fields). Revoking the account cuts access at once.
- A task can only be created for an active module, on a client with a verified mapping and a list for that module. The caller cannot choose the list.
- The same `dedupe_key` returns the same task. The same receipt key is stored once. Receipts cannot be edited or deleted.
- The account that did the work cannot pass it. A pass completes standard work only.
- High-risk work (publish, spend, DNS, public reply) waits for a person. Agents cannot approve. Nobody approves their own request. An approval covers one exact action, target and payload and expires.
- A webhook can only refresh a task's displayed ClickUp status. It never changes the work state.

## Checks run

| Check | Result |
|---|---|
| Database behaviour and isolation test (`supabase/migrations/tests/20261210160000_...test.sql`), run in a transaction and rolled back | 83 of 83 passed |
| Worker, ClickUp adapter and webhook unit tests (`src/lib/fulfillment/__tests__/outboxWorker.test.ts`), fake ClickUp | 23 of 23 passed |
| API, MCP, worker and webhook tests against the deployed Dev functions (`api_tests.py`, results in `api-results.json`) | 80 of 80 passed |
| Whole front-end test suite (includes 35 new Work panel tests) | 42 files, 373 passed |
| Type check | 36 errors before and after (none in new files) |
| Browser, signed in as the synthetic account manager | Work panel, task detail and the approval confirm step render with Dev data: `01-work-panel.png`, `01b-full-page.png`, `02-task-detail.png`, `03-approval-confirm.png`. No Approve, Reject, Pass or Send back was clicked in the browser; those buttons are covered by mocked tests and the same database functions by the API tests |

Required failure cases and where each is covered:

| Case | Database test | Worker unit test | Deployed API test |
|---|---|---|---|
| Replay | receipt key, settled outbox row, webhook event | confirmed row re-run sends nothing | receipt replay returns the first receipt |
| Duplicate | same `dedupe_key`, one task and one outbox row | one ClickUp task | API then MCP with the same key give the same task |
| Timeout | row moves to reconciling | finds the existing task by its marker, or creates once if none | not testable without ClickUp |
| Wrong board | no list mapped, list mapped to two clients | list outside the client's folder, moved list, missing list: nothing sent | `MAPPING_MISSING`; caller cannot pass a list id |
| Cross-client | create, read, receipt, QA | n/a | create, read, receipt, QA, approval, MCP |
| Failed QA | task sent back, no close queued | n/a | same |
| Expired approval | cannot be approved; an approved one stops working at expiry | n/a | not testable through the API (needs time to pass) |

The first database run failed on one check because the test read a value in the same statement that changed it. The test was corrected; no change to the migration was needed.

## Not done or not verified

- **No end-to-end run against ClickUp.** Dev has no ClickUp API token (decision D9) and `Active Clients` has no synthetic client folder. The worker was run by a temporary synthetic admin with ClickUp not connected: all rows were held, no attempt used, nothing sent. The HTTP adapter for ClickUp is written from the API documentation and tested only against fakes.
- **Demo mapping is fake.** Demo Construction Co points at made-up ClickUp ids labelled synthetic, so its tasks can be created and displayed. They must be replaced before a token is added.
- **Webhook:** not registered with ClickUp; no secret set; only refusal paths were tested live (signature check is unit tested).
- **Not scheduled.** No cron job was added for the worker.
- **`update_client_task` not built.** State changes go through receipts, QA and approvals. Editing a task's text after creation would also need a ClickUp update path.
- **Agent credential is email and password** with a one-hour token. No long-lived key exists; MCP clients that cannot refresh a token will need one designed.
- No real MCP client was connected. No rate limiting or request log on the API. Vercel Preview not checked.
- One of the two re-deployed and one of the two new functions were verified byte-for-byte against the repository; the other two by reading the deployed source.

## Legacy task entry points (reviewed, none changed)

Every path that creates a row in the old `tasks` table still works exactly as before. Phase 3 writes to new tables only.

| Entry point | File | Proposed later treatment (needs Garrett's decision) |
|---|---|---|
| New task dialog | `src/components/tasks/CreateTaskDialog.tsx` | Keep for internal work; client fulfillment work moves to ClickUp per client at pilot |
| Recommended tasks | `src/components/tasks/RecommendedTasksDialog.tsx`, `recommend-tasks` | Candidate to create Fulfillment tasks instead, per module |
| Marketing channel tasks and templates | `src/components/marketing/CreateChannelTaskDialog.tsx`, `ApplyTemplateDialog.tsx` | Keep |
| Meeting action items | `src/pages/MeetingDetail.tsx` | Keep |
| Website build task links | `src/components/website-builds/LinkTaskDialog.tsx` | Keep until Website module (Phase 4) |
| Recurring tasks | `generate-recurring-tasks` | Keep; no schedule found for it in either database |
| Duda comment to task | `duda-comments-webhook` | Keep until Website module (Phase 4) |
| Task QA | `task-qa-dispatch`, `task-qa-agent`, `task-qa-reap` | Keep. New QA requests are separate and do not reuse `task_qa_runs` |
| Daily and weekly summaries, daily action plan, chat assistant | read `tasks` only | Keep |

## Left in Dev

- Three synthetic agent accounts (`zz-ff-agent-viktor`, `-claude`, `-chatgpt` at `fulfillment-test.invalid`), the two earlier synthetic users, the fake mapping for Demo Construction Co, and six synthetic tasks titled "ZZ test:".
- Temporary synthetic admin: created for the worker test, then deleted (verified).
