# Task consumer inventory

**Phase 0 deliverable. Read-only audit, 2026-12-09, branch `claude/adoring-fermi-qtfo7a`.**
Everything that reads or writes the internal task system, so that a later phase can route new work to ClickUp without breaking a consumer. Nothing here was changed. Items marked *unverified* could not be confirmed from the repository or the Dev database.

## Summary

- The internal task system is 10 tables, 13 foreign keys into `tasks.id`, 11 database triggers, 12 Edge Functions and about 30 frontend files.
- Every insert or update on `tasks` fires side effects: notifications, knowledge embedding, QA dispatch and marketing-flow progress. A task created only in ClickUp triggers none of them.
- Nine readers query `tasks` directly and would not see ClickUp work: Dashboard, Success Hub, Designer Workload, both email summaries, the chat assistant, task recommendations, the daily action plan and the knowledge embeddings.
- `tasks.external_source` and `tasks.external_ref` already exist (used for Duda comments) and are a ready-made pattern for an external reference.
- Conclusion for Phase 3: keep the legacy system running and add ClickUp beside it. Cut over one consumer at a time. No consumer below is safe to switch off today.

## Tables

`tasks`, `task_assignees`, `task_columns`, `task_comments`, `task_comment_mentions`, `task_qa_runs`, `task_recurrence_history`, `task_tag_links`, `task_tags`, `task_watchers`.

Link tables keyed on `tasks.id`: `meeting_tasks`, `marketing_flow_task_links`, `website_build_tasks`, and `duda_conversations.linked_task_id`.

RPCs: `task_qa_reap`, `task_qa_resolve_credential`, `task_qa_supersede_run`.

## Foreign keys into `tasks.id`

| Referencing column | On delete | Migration |
|---|---|---|
| `tasks.parent_task_id` | CASCADE | `20251029170416` |
| `tasks.parent_recurring_task_id` | CASCADE | `20251031152815` |
| `meeting_tasks.task_id` | CASCADE | `20251011164405` |
| `task_comments.task_id` | CASCADE | `20251011164405` |
| `marketing_flow_task_links.task_id` | CASCADE | `20251013192255` |
| `task_assignees.task_id` | CASCADE | `20251029170416` |
| `task_tag_links.task_id` | CASCADE | `20251029170416` |
| `task_recurrence_history.recurring_task_id`, `.generated_task_id` | CASCADE | `20251031152815` |
| `task_watchers.task_id` | CASCADE | `20251224153158` |
| `website_build_tasks.task_id` | CASCADE | `20260113150305` |
| `duda_conversations.linked_task_id` | SET NULL | `20260630160000` |
| `task_qa_runs.task_id` | CASCADE | `20260902100002` |

`notifications.payload_json.task_id` and `action_url` (`/tasks?selected=`) point at tasks without a foreign key.

**Consequence:** `task_qa_runs.task_id` is a NOT NULL uuid FK. A ClickUp task ID cannot go in that column. Phase 3 needs a separate execution/QA reference, not a change to this FK.

## Database triggers

| Trigger | Fires on | Effect | Latest migration |
|---|---|---|---|
| `update_tasks_updated_at` | UPDATE | Timestamp | `20251011164405` |
| `set_task_timestamps_trigger` | UPDATE | `started_at`, `completed_at` | `20260106150044` |
| `trigger_update_channel_progress` | UPDATE of status | Marketing-flow channel progress | `20260902120002` |
| `task_assignment_notification` | INSERT, UPDATE of assignee | Inserts `notifications` | `20251023155147` |
| `task_completion_notification` | UPDATE of status | Notifies creator and watchers | `20251224153158` |
| `embed_knowledge_tasks` | INSERT, UPDATE | Calls `embed-knowledge` via pg_net (OpenAI cost) | `20260902140001` |
| `tasks_stamp_qa_state` | UPDATE of qa_state | QA timestamps | `20260910100002` |
| `task_qa_dispatch` | UPDATE of qa_state | Calls `task-qa-dispatch` via pg_net | `20260902140000` |
| `tasks_clear_qa_on_close` | UPDATE of status | Clears QA, closes open runs | `20260910100003` |
| `task_qa_runs_set_client` | INSERT on runs | Copies client_id | `20260902100002` |
| `task_qa_runs_reset_attempts` | INSERT/UPDATE on runs | Resets attempt counter | `20260910100002` |

Also `trigger_auto_initialize_task_columns` on `clients`: every new client gets default task columns.

## Scheduled jobs (Dev database, read 2026-12-09)

| Job | Schedule | Note |
|---|---|---|
| `task-qa-reap` | every 5 min | Re-queues stalled QA runs |
| `windsor-sync-nightly` | 09:00 UTC daily | Not task-related |
| `lighthouse-weekly-audit` | Sun 03:00 UTC | Not task-related |
| `check-trial-expirations-daily` | 10:00 UTC daily | **Dev job posts to the production project URL.** See AUDIT.md risk R3 |

No cron in the repository or in Dev schedules `generate-recurring-tasks`, `send-daily-task-summary` or `send-weekly-task-summary`. If they run in production, the schedule lives outside the repo (*unverified*; needs the Viktor routine inventory or an approved production metadata read).

## Edge Functions

| Function | Trigger | Gateway JWT | In-function auth | Tasks access | External |
|---|---|---|---|---|---|
| `recommend-tasks` | `Tasks.tsx:288` | on | **None.** Service role, `client_id` from body | Read | LLM (OpenRouter) |
| `generate-recurring-tasks` | No caller in repo (*unverified*) | on | None, service role | Read/write | None |
| `send-daily-task-summary` | No caller in repo (*unverified*) | **off** | **None** | Read | Resend email |
| `send-weekly-task-summary` | No caller in repo (*unverified*) | **off** | **None** | Read | Resend email |
| `task-qa-dispatch` | DB trigger via pg_net | on | Service-role JWT required | Read/write runs, `qa_state` | Posts to QA agent webhook |
| `task-qa-agent` | External QA agent (Viktor) | off | `x-qa-secret` shared secret | Read/write runs, tasks | None |
| `duda-comments-webhook` | Duda/Zapier webhook | off | Per-client token (`client_webhook_tokens`) | Creates, updates, resolves, reopens tasks | None |
| `generate-daily-action-plan` | `Dashboard.tsx:228` | on | **None.** Service role, `client_id` from body | Read | LLM |
| `chat-assistant` | Chatbot, Launchpad | on | User JWT + `has_client_access`, RLS applies | Read/write via tools | LLM |
| `embed-knowledge` | DB trigger via pg_net | on (default) | None | Reads comments, writes embeddings | OpenAI embeddings |
| `backfill-knowledge` | Manual | on (default) | None | Read | OpenAI |

Outside this repository: the Campfire bridge reads tasks for digests, per `docs/task-qa-migration-audit.md` (*unverified*).

## Frontend

| Area | Files | Access |
|---|---|---|
| Task board | `src/pages/Tasks.tsx`, `src/components/tasks/*` (`TaskDrawer`, `CreateTaskDialog`, `SubtaskList`, `TaskColumnManager`, `RecommendedTasksDialog`, `WeeklyPlanView`) | Read/write |
| My Tasks | `src/pages/MyTasks.tsx`, `src/hooks/useMyTasks.ts`, `src/hooks/useTasksRealtime.ts`, `src/lib/taskCompletion.ts` | Read/write |
| QA | `src/components/tasks/task-drawer/QaTab.tsx` | Read/write runs, `qa_state` |
| Marketing flow | `src/pages/MarketingFlowchart.tsx`, `src/components/marketing/CreateChannelTaskDialog.tsx`, `ApplyTemplateDialog.tsx`, `ChannelDrawer.tsx` | Read/write |
| Website builds | `src/components/website-builds/BuildLinkedTasksTab.tsx`, `PageTasksTab.tsx`, `LinkTaskDialog.tsx`, `src/pages/WebsiteBuilds.tsx` | Read/write |
| Meetings | `src/pages/MeetingDetail.tsx:120-139` | Write |
| Site comments | `src/pages/SiteCommentDetail.tsx:72,195` | Write link |
| Dashboard | `src/pages/Dashboard.tsx:60` | Read |
| Success Hub | `src/hooks/useSuccessHub.ts:291,309` | Read |
| Designer workload | `src/pages/admin/DesignerWorkload.tsx:116,178` | Read |
| Notifications | `src/components/notifications/NotificationItem.tsx`, `src/hooks/useNotifications.ts` | Read |
| Chatbot | `src/components/chatbot/useChatbot.ts`, `src/components/launchpad/ChatOnboarding.tsx` | Via `chat-assistant` |

## Row-level security

All task tables use `has_client_access(auth.uid(), client_id)`. `task_qa_runs` is append-only for app users (SELECT and INSERT policies only; the service role updates). The `tasks` UPDATE policy has no WITH CHECK, so a user with access to two clients could move a task between them.

## Existing tests

- Unit: `src/lib/__tests__/taskCompletion.test.ts`, `taskStatus.test.ts`, `taskQa.test.ts`, `src/hooks/__tests__/useMyTasks.grouping.test.ts`, four component tests under `src/components/tasks/`.
- End to end: `e2e/tasks-assets.spec.ts`, seeded by `e2e/seed.setup.ts`.
- No Edge Function has tests.

## Existing documentation

- `docs/task-qa-migration-audit.md` (2026-09-02): QA state lives in `tasks.qa_state`, not in status. Terminal statuses are `done` and `cancelled`.
- `docs/task-qa-agent-integration.md`: the QA loop is live on prod and Dev since 2026-09-09. An external agent acks, checks the page and appends a verdict to `task_qa_runs`. Auth is one shared secret.

## Pre-existing defects found (not caused by this project, not fixed)

| # | Defect | Location |
|---|---|---|
| T1 | Email summary functions can be triggered by anyone with the URL | `send-daily-task-summary`, `send-weekly-task-summary` |
| T2 | Any logged-in user can pass another client's ID and get that client's data in AI output | `recommend-tasks`, `generate-daily-action-plan` |
| T3 | Task created from a meeting sets `client_id` to the meeting ID | `src/pages/MeetingDetail.tsx:121` |
| T4 | Column manager counts and updates tasks by status without a client filter (RLS is the only guard) | `src/components/tasks/TaskColumnManager.tsx:236,307` |
| T5 | Page task link picks the client's latest task and can race | `src/components/website-builds/PageTasksTab.tsx:168` |

## Cutover order proposed for Phase 3 and 5

1. Add the external task reference and the Open ClickUp board link. Change no consumer.
2. Create new Fulfillment tasks in ClickUp only. Legacy task creation paths stay as they are.
3. Decide per consumer whether it reads ClickUp, keeps reading legacy tasks, or is retired: summaries, Dashboard, Success Hub, Designer Workload, chat assistant, recommendations, action plan.
4. Build the QA adapter so a ClickUp task can open a QA run without touching `task_qa_runs.task_id`.
5. Only then stop creating internal tasks, per client, behind a flag.
