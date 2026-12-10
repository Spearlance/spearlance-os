# ClickUp lifecycle check through the ClickUp connector (2026-12-10)

No ClickUp API token is available for the Dev worker, so the worker's own HTTP
calls to ClickUp are **not proven**. This check used the ClickUp connector
instead, in the synthetic folder only
(`ZZ SYNTHETIC | Demo Construction Co (SpearlanceOS test)`, Clients Sandbox).
It confirms the ids, link shapes and field behaviour the worker depends on.

Test task: `1k59juurnvp` in list `1800230000019534` (Website). Left in place,
closed, named "ZZ SYNTHETIC lifecycle check ... safe to delete".

| Step | Result |
|------|--------|
| Read the list | ok. Statuses: `to do` (open), `in progress` (custom), `complete` (closed). List URL is `https://app.clickup.com/<workspace>/v/l/li/<list>`, the shape `clickupLinks.ts` builds |
| Create task with markdown description and due date | ok |
| Edit name and due date, set status `in progress`, assign one person | ok |
| Add a comment carrying a marker line | ok, comment id returned |
| Remove assignees, set status `complete` | ok, `date_closed` set |
| Read task back | name, status, empty assignees, due date, folder and list ids all as expected |
| Read comments back | one comment, text returned with the marker intact |

## What this changed in the code

- ClickUp returned the task's markdown description with the marker's brackets
  escaped (`\[SpearlanceOS task ...\]`). The worker matched markers by exact
  text, so a retry after an uncertain create could have missed its own task and
  created a second one. Marker matching (task, comment and read-back) now
  ignores the backslashes; covered by a test.
- A date-only due date came back as 09:00 UTC on that day. The worker's
  read-back takes the UTC calendar day, which gives the right date for this
  workspace's timezone.

## Still open

- The worker's HTTP adapter against the real ClickUp API (authentication,
  `markdown_content` on update, assignee add/remove, comment listing, rate-limit
  answers). Needs `CLICKUP_API_TOKEN` in the Dev function secrets.
- Webhook registration and scheduling the worker: not approved, not done.
