# Worker's own ClickUp calls, Dev, 2026-12-11

Closes the "not proven" part of the Phase 5 ClickUp round trip: until now the lifecycle had only been shown through the ClickUp connector, because Dev had no ClickUp API token.

## Setup

- Secret `CLICKUP_API_TOKEN` set on Dev (`zlljsdaxsggkasvympku`) only. It is Garrett's personal token (`pk_`, user "Garrett Handley", workspace `1800230000000800`), so it can reach every folder in the workspace. A dedicated, restricted integration user (D9) should replace it before any real client folder is mapped.
- Destination checked by reading ClickUp before the run: Dev's only mapping is Demo Construction Co, folder `1800230000017927`, "ZZ SYNTHETIC | Demo Construction Co (SpearlanceOS test)" in Clients Sandbox, six lists, all empty of open tasks.
- Queue before the run: 36 pending rows, all for Demo Construction Co, across 10 test tasks, none with an assignee.
- The worker was called as the synthetic admin `zz-ff-admin-tmp@fulfillment-test.invalid` (a one-time sign-in link exchanged for a session; nothing emailed).

## Runs

| Run | Claimed | Result |
|---|---:|---|
| 1 | 36 | 4 `create_task` confirmed; 6 `create_task` blocked (401, see below); 26 follow-ups blocked "waiting for the task to be created" |
| 2, 3 | 0 | Follow-up rows not yet due (60-second delay); read-back of the 4 tasks succeeded |
| 4 | 26 | 12 `update_task`, 8 `set_assignees`, 4 `add_comment` confirmed; 2 `close_task` still blocked (their tasks were never created) |

Queue after these runs: 28 confirmed, 8 pending. After the close below: 29 confirmed, 8 pending.

## Checked in ClickUp (read directly from the API, not from the worker's answer)

Website list `1800230000019534` holds the four tasks `1k59juury3e`, `1k59juury3f`, `1k59juury3g`, `1k59juury3j` ("zz p5 lifecycle by manager ..."), status "to do", no assignees, one comment each attributed "Viktor (synthetic test account) (via SpearlanceOS)". The same IDs and URLs are stored on the four `fulfillment_task_refs` rows. The fifth task in the list is the closed connector test from Phase 5.

## Proven

- Create with the wrong-board check passing, edit, assignee set (to none), comment, close, and read-back of status, all by the worker with a real token.
- Close: task `f4efddd9` was completed the proper way (receipt and QA request by the synthetic Viktor account, QA pass by the synthetic admin), the worker sent the queued close, and ClickUp shows `1k59juury3e` as "complete" (closed). Dev shows `work_state` and the read-back status both "complete".
- A follow-up queued before its task exists waits and is sent on a later run.

## Not proven

- Assigning a real ClickUp member (deliberately avoided: it would notify a person).
- The webhook path. The webhook is not registered and the worker is not scheduled.
- The tasks are created as Garrett, because the token is his.

## Found

Six test tasks from Phase 3 point at list `900000000000011`, which does not exist. ClickUp answers 401 for a list the token cannot see, and the worker reports "ClickUp refused the credential" and leaves the row pending with zero attempts, retrying about every five minutes without end. The wrong-board guard only fires when the list exists in a different folder. A missing or inaccessible list should not look like a credential fault.

## Fixed the same day

ClickUp's two 401 answers differ in the body: `OAUTH_027` "Team not authorized" for an item the token cannot see, `OAUTH_025` "Token invalid" for a bad token (both checked against the live API). The adapter now raises a separate "unreachable" error for the first. On task creation the worker then reads the client's folder: if the folder is reachable the row ends dead as a wrong board; if not, the row waits with "The ClickUp token cannot reach this client's list or task", because a token that lost workspace access should not kill the queue. Edits, closes and comments on an unreachable task wait with the same message.

Deployed to Dev and run: the six rows now carry the new message. They still wait rather than die, correctly, because their folder ID (`900000000000002`) is fake too. The dead wrong-board path is covered by unit tests only.

## Left in place

The four synthetic tasks in ClickUp (three open, one closed), the synthetic receipt and QA request, the eight pending rows in Dev, and the Dev secret.
