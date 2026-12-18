# Fulfillment change log

Newest first. Records what changed in the repository and in any environment.

## 2026-12-16: Rank grids repeat by themselves and show who else ranks

- **Repeats:** measuring a grid now also sets it to run again every month (or weekly, or just once: `repeat` on `collect_local_rank_run`). The repeat uses the same Google Maps measurement, centre, size and spacing, so months compare point for point.
- **Migration `20261224100000`:** `local_grid_monitors`, `local_grid_attempts`, `local_grid_point_results`, `local_rank_runs.monitor_id`, and a 5-minute cron that calls out only when a grid is due.
- **New Edge Function `local-grid-collector`** (service role only). A run that measures under 80% of its points is not saved: the reason is kept on the grid and it is tried again in a day. Scheduled runs stop for the month once they cost `GRID_MONTHLY_BUDGET_USD` (default 25). A client without active Local SEO is skipped.
- **Competitors:** the first 20 listings at each point are kept, at no extra cost. Rankings lists who else ranks, and choosing one puts it on the map. Runs measured before this have none.
- **Agent:** `set_grid_monitor` pauses or resumes a grid; `get_local_seo` gains the sections `grid_monitors` and `competitors`.
- **Supersedes the unmerged branch `feat/local-seo-geo-grid`.** Its tables on Dev were empty and were removed with its own down script.
- **Production, data only (approved by Garrett 2026-12-16):** the Mor Sports Group location now has its Estero address.
- **Production (approved by Garrett 2026-12-16, PR #96):** migration run; `local-grid-collector`, `fulfillment-api` and `fulfillment-mcp` deployed; site and agent deployed; the 35 existing grids set to monthly, first repeat 2027-01-16 10:00 UTC (about $1.75 a month). Checked: the collector answers the scheduler's key and found nothing due. No scheduled grid has been measured in production yet, and the new agent tool has not been tried in chat.

## 2026-12-16: Rank grids are shown on a street map

- **Local SEO, Rankings:** each measured point is drawn at its own coordinates on an OpenStreetMap map (Leaflet, loaded only when a grid is shown). The plain grid stays under "Show as a plain grid".
- **Location column** in the run list, and in the grid title, when a client has more than one location.
- **Map tiles** come from OpenStreetMap's public server: no key and no cost, meant for light use. The site sends no referrer and that server refuses such requests, so the tiles alone send the site's address (not the page). The area being viewed is visible to OpenStreetMap.

## 2026-12-16: The agent can manage locations and measure local rankings

- **New operations, on `fulfillment-api` and `fulfillment-mcp`:** `list_client_locations`, `save_client_location`, `find_google_listing`, `sync_google_listing`. `collect_local_rank_run`, people-only until now, is also an agent tool.
- **Migration `20261223100000`:** two functions, no table change. An agent may add a location or fill blank fields for a client it is assigned. Replacing a value on record is refused (APPROVAL_REQUIRED); it cannot delete, clear or change the primary location. A QA agent can read only.
- **Spend limits for an agent:** grids up to 7 by 7, and 500 measured points a day per agent account, on top of 500 a client. The caps cover grids only: `find_google_listing` ($0.002) and `sync_google_listing` ($0.005) have no daily cap.
- **`sync_google_listing`** records the Google listing as a Business Profile record, and this month's review count and average rating.
- **Agent:** the orchestrator has the new tools; the content and QA agents can only read locations. Checked on Dev in chat: it added a location, found its Place ID, recorded the listing, measured a 3 by 3 grid, and reported a refused phone change correctly. Test records removed.
- **Production (approved by Garrett 2026-12-16, PR #93):** migration applied, `fulfillment-api`, `fulfillment-mcp` and the agent deployed. Loaded for the seven locations of Sunshine State, PPT4kids, Mor Sports Group, O'Hanlon and Oliveira: 35 rank grids (5 by 5, 875 points), 7 Business Profile records, December review counts and ratings, and blank phone, address and hours fields filled from Google. Mor Sports' address is left blank with a note (Google shows Estero, the website also shows Fort Myers); O'Hanlon publishes none. Loaded by SQL, so `created_by` is empty. The production agent has not been checked in chat with the new tools.

## 2026-12-16: Local rank grids measured through DataForSEO (Dev)

- **New operation `collect_local_rank_run`** (`fulfillment-api`): searches Google Maps for one keyword from every point of a 3, 5, 7 or 9 square grid and stores the result with the existing rank run writer. No migration.
- **Screen:** Local SEO, Rankings, "Measure a rank grid". The button states the price before the run.
- **Cost:** $0.002 a point (5 by 5 is about $0.05, 9 by 9 about $0.16), plus one lookup when the business has to be located first. Limits: people only (agent accounts are refused, and it is not an agent tool), one full run per keyword and grid a day, 500 points a client a day. No retries and no schedule.
- **Google Place ID on the client account:** editable in the admin Edit Client window, beside the Site ID. The field in Marketing Profile, Locations is now shown on the card, available before Discovery is done, checked when saved, and can be saved alone. The column (`client_locations.google_place_id`) already existed. A grid can be started from such a location; no Business Profile record is needed.
- **Matching:** by Google Place ID, looked up directly ($0.0054, first run only). A Business Profile record without one uses its linked location's, or the client's only location's. With none anywhere, the business is found by website, phone or exact name, and refused when several listings match.
- **Failed searches** are stored as "not measured", never as "not found".
- **Setting that matters:** `search_this_area: false`. With the provider's default, only places inside the visible map come back, and the first live run showed a business ranking third as "not found".
- **Dev:** secrets `DATAFORSEO_EMAIL` and `DATAFORSEO_API_KEY` set; `fulfillment-api` redeployed. Checked with a live 5 by 5 grid for a real Concord business (25 of 25 points, 17 seconds, $0.052), then the test records were removed.
- **Production (approved by Garrett 2026-12-16, PR #92):** the two secrets set, `fulfillment-api` and the site deployed, then `fulfillment_modules.is_available` set to true for `local_seo`. Then, also approved: seven `client_locations` rows holding a label and Google Place ID, and Local SEO set to active, for Sunshine State, PPT4kids (Boca Raton, West Palm Beach, Lake Worth), Mor Sports Group, O'Hanlon Construction and Oliveira Painting & Carpentry. M&P Consulting Engineers has no Google listing yet. O'Hanlon's listing hides its address and Google places it in San Francisco Bay, so its first grid needs a typed centre. No grid has been run in production.

## 2026-12-14: Agent fixes and wider reach

- **Thinking-signature error fixed (PR #88, production agent):** the memory slots now append changed recall notes (`supersede: "append"`) instead of replacing the earlier one, which broke the second message of a conversation on Claude Sonnet 5.5.
- **Duda statistics (PR #89, production agent):** `duda_read` gains `what: stats` (visitors, visits, page views, click-to-call, click-to-email, form submissions for a date range). The guide says website call numbers come from Duda.
- **Reporting read (PR #90):** migration `20261222100000` adds `fulfillment_get_reporting_summary` and the service gains `get_reporting_summary`: leads by status, channel and source, Search Console, Google Ads and recorded metrics for one client and a date range. Counts and totals only. Applied to Dev; `fulfillment-api` and `fulfillment-mcp` redeployed on Dev; Dev preview agent redeployed. Checked on Dev against direct totals; an unassigned agent and a signed-out caller are refused.
- **Reporting read on production (approved by Garrett 2026-12-14):** `20261222100000` run, `fulfillment-api` and `fulfillment-mcp` deployed, agent redeployed. Checked read-only as the agent's own account: the lead count for one client matched a direct count. Not tested through the agent chat.

## 2026-12-13: Tasks switched on in production (approved by Garrett)

- **Functions:** `fulfillment-worker` and `clickup-webhook` deployed to production from `main`.
- **Webhook:** registered on the Clients space (`1800230000007350`) for the same seven task events as Dev, pointing at production's `clickup-webhook`; its signing secret is stored as `CLICKUP_WEBHOOK_SECRET`. An unsigned delivery is refused (401).
- **Database:** `20261221100000` run (recorded on Dev without running there): all 39 ClickUp mappings are `verified`, after each was checked against ClickUp (list exists, not archived, in the mapped folder and space, board view present); `verified_by` is empty because no signed-in person ran it. The Website module is active for the 27 clients with a Duda site on record. `20261214100000` run: the worker is scheduled every two minutes. Its first run answered 200 with ClickUp connected and nothing to send.
- **Agent:** `TASK_TOOLS=on` set on the production deployment and the agent redeployed; the task tools sit behind that setting (PR #86).
- **Why the agent could not read Duda before this:** it finds a client's site through `list_monitored_sites`, which needs the client's Website module active, and no client had it.
- **Not tested:** creating a real task, and a Duda read by the production agent. Both need an agent key or a signed-in admin; the production keys are held only in Vercel and cannot be read back.
- **Not changed:** other modules. Only Sunshine State has SEO, AEO, authority and AI visibility. The 12 mapped clients with no Duda site on record have no module, so no task can be created for them yet.

## 2026-12-12: Verified Experts in main and on production; 11 ClickUp client folders; writer and QA clients, Duda sites and Duda editing in production

Directed by Garrett 2026-12-12; the production database changes and deploys approved by him the same day.

- **Verified Experts (Phases 7 to 11):** PR #66 merged to `main` after bringing `main` into the branch (two conflicts, both kept: the operation list in `core.ts` and this file). Typecheck at the 36-error baseline, 1,082 tests pass, build passes. `fulfillment-api`, `fulfillment-mcp` and `expert-portal` redeployed to Dev from `main`. Its five migrations define no function that a later migration also defines. **Production:** migrations `20261213100000` to `20261213150000` applied in order; `expert-portal` (new), `fulfillment-api` and `fulfillment-mcp` deployed from `main`; front end deployed to os.spearlance.com. Flag `fulfillment_experts` exists and is off, so nothing shows. After: 8 expert tables as on Dev, and every Fulfillment function matches Dev apart from two comment lines in `fulfillment_record_qa_result` that already differed.
- **ClickUp:** 11 client folders created in the Clients space, each with a `Tasks` list, the rollout's eight statuses and the Board, List and Approvals views: Grounded Columbus, JNA Builds, Mor-Paving & Grading, Neologic, Palladini, Inc., Robyn Langevin, Team Ryan Automotive, Titanium Construction, Trophy Excavation, Veteran Vibes, WishWell. Folders for Creekmore Marketing and Lyon Brand were created and removed the same hour, empty, when Garrett said they are no longer clients (Solea Aesthetics likewise; its shared folder was not touched).
- **Duda in production:** the hosted agent's production deployment now has a Duda credential (both keys in `.env` were tested with a read and work) and `DUDA_EDITING=on`, and was redeployed. Publishing stays gated.
- **Production data load, run:** `20261220100000_prod_agent_setup.sql` (recorded on Dev without running there). Production now has 39 ClickUp mappings, all unverified (273 list rows); the writer and QA accounts have 45 clients each (the orchestrator's 48 less the three former clients); 27 Duda sites are recorded as active sites of their clients. Not loaded: Perry Construction Management's site (its record holds a different site id) and the 13 sites with no client record.
- **Not tested:** a real edit by the production writer, and the expert page with a real link. Checked only that the site, the service and the new function answer.
- **Found:** production has active modules for one client only, so a task can be created for no one else whatever the mapping says. The three former clients are still `active` in production and still assigned to the orchestrator.

## 2026-12-12: ClickUp mappings loaded into production, unverified (approved by Garrett)

- From the ClickUp rollout map dated 2026-12-11: 28 clients (24 exact name matches, 4 near matches Garrett confirmed) now have their ClickUp folder, primary list, board view and link in `client_clickup_mappings`, all `unverified`. The rollout has one list per client, so each of the seven modules points at that list (196 rows in `client_clickup_lists`). Migration `20261219100000`, run on production only and recorded without running on Dev.
- Nothing is switched on by this. A task still needs the mapping verified by a person and an active module for the client, and production still has no ClickUp token, worker schedule or webhook.
- **Not loaded:** 7 folders with no matching client (CC Evans-Puglise, Comfort ADU, Kassthetics / Solea Aesthetics & Wellness, Kathleen Thompson, M&P Consulting Engineers PLLC, Michael Tougias, Trevie Research). 20 clients in the app have no folder in the map.

## 2026-12-12: Production agent redeployed with app-wide read, draft writes and approval requests (approved by Garrett)

- The hosted agent's production deployment now offers `list_app_areas`, `read_app_records`, `list_site_edits`, `write_app_record` and `request_app_approval`.
- **Works in production now:** reading every area for the orchestrator's assigned clients, and draft writes by the orchestrator.
- **Does not work yet, and why:** approval requests need a task, and tasks cannot be created in production (no client has a verified ClickUp mapping there, and the worker is not scheduled). Task operations stay off in the production agent. The content and QA accounts have no clients assigned in production, so the writer cannot save and QA cannot read there.
- **Unchanged:** Duda editing is off in production.

## 2026-12-12: Promoted to production (approved by Garrett)

- **Database (`chikljxwgiskyjsnjelf`):** migrations `20261215100000` (site edit log), `20261216100000` (app read), `20261217100000` (app write), `20261218100000` (approval loop, roles) and `20261218110000` (QA account role) applied in order. Before applying: no tasks, approvals or QA requests existed there, and the two existing functions the loop migration changes matched what it expects. After: all objects present, all 158 writable field names match production's tables, the log table and the internal functions are closed to signed-in callers.
- **Fulfillment service:** `fulfillment-api` and `fulfillment-mcp` deployed to production from main.
- **Frontend:** deployed to production from main (approval panel on the task screen).
- **Agent accounts:** `spearlance-agent-qa` is verifier; the orchestrator and content accounts are makers.
- **Not changed:** the hosted agent's production deployment. It still runs the earlier build, so it does not yet offer the new read operations, and its write and Duda edit tools stay off in production by design. `20261214100000` (worker schedule) is still not applied in production, as before.

## 2026-12-12: Approval loop closed, QA made a database rule, last two areas connected (Dev)

Decided by Garrett 2026-12-12: close the loop so an approval gets back to the work; close the QA gap, because QA is essential to building websites and campaigns; connect what was not connected.

- **How the loop closes.** The agent asks with `request_app_approval`: one exact change on a high-risk task. The request stores the change. When a person approves it on the task in Fulfillment, Work, the database makes that exact change in the same step, in the approver's name. Nothing waits for the agent to come back, and the agent cannot make the change itself. If the change cannot be made, the approval is not recorded and the person sees why. The agent reads the outcome with `get_run_status` (approved and carried out, or rejected with the reason).
- **Actions that can be approved:** schedule a blog post; approve a social post; mark a build launched; mark a build page approved; send a ticket reply to the client; change a ticket's status.
- **What the approver sees.** The task screen now shows what approving will do, which record, and the new values (for a reply, the text), before the buttons.
- **QA is in the path, by rule.** A publish action cannot be put to a person until QA has passed on its task. If the record is edited after the QA pass, it needs QA again. If it is edited after the request, approving is refused. Ticket replies do not need QA; they need the approval.
- **Roles are now in the database.** `fulfillment_agents.role` is maker or verifier. A verifier cannot write app records or request approvals. An agent that is not a verifier cannot record a QA result. Before this, QA was kept out only by not being shown the tool. On Dev the QA account is set to verifier.
- **Newly writable:** an internal reply on a site comment thread and a site comment's status; an unpublished knowledge base article (a published one cannot be edited, and publishing stays with a person).
- **Schema:** no new tables. One column on `fulfillment_agents` (role), three on `approval_records` (payload, executed_at, execution). Migration `20261218100000`.
- **Tested on Dev:** loop test 35 checks; earlier tests re-run and passing (work coordination 83, access and lifecycle 93, app read 32, app write 45). One older test changed: a maker passing its own work is now refused as "not a QA agent" instead of "your own work".
- **Limits:** blog publishing after approval relies on the app's existing scheduled-post job, which I did not run. Approving a social post sets it to approved; what posts it afterwards is the app's existing flow. The agent is not woken when a person decides; it finds out when it next reads the task. A person can still record a QA result.
- **Not done:** production.

## 2026-12-12: App-wide draft writes for the agent, step 2 (Dev)

Decided by Garrett 2026-12-12: the agent should be able to do just about anything; final approval for publishing, sending to a client and the like stays with a person. Tasks and project management move to ClickUp; the in-app task board is no longer used.

- **One write operation**, `write_app_record`: create or edit one record in one area for one assigned client. 20 areas: blog posts, topics and preferences; ticket notes and ticket triage fields; form submissions; leads; meetings; communication log; Success Hub; quarterly goals; marketing ideas; social posts; website builds and pages; avatars; brand voice; brand guide; business model; quick links. Given to the orchestrator and the content agent on Dev; not to QA.
- **No new tables.** Migration `20261217100000` adds two functions. The areas, fields and allowed values are a constant inside the database.
- **The approval line is enforced in the database, not in the prompt.** Refused with APPROVAL_REQUIRED: creating or setting a blog post to anything but draft, editing a scheduled or published post, scheduling a social post or editing one that is approved, scheduled or posted, marking a build launched or a build page approved. Not settable at all: a ticket's status (it notifies the client), publish links, schedule times, the client a record belongs to, a lead's contact details. A ticket message from this operation is always an internal note: the client is not notified and the ticket is not marked answered (tested).
- **No deletes anywhere.**
- **Every write is in `fulfillment_audit_log`** with the actor and before and after values.
- **Old task board:** readable for history, not writable. The agent's guide says tasks live in ClickUp.
- **Not enforced by the database:** which of the three agents may write. QA is kept out by not being offered the operation; its key would be accepted if it called the service directly. The service has no per-agent role to check yet.
- **Tested:** database test, 45 checks pass on Dev.
- **Not done:** the approved half (a person approves, then the agent publishes or sends); site comment replies; knowledge base edits; production.

## 2026-12-12: App-wide read for the agent, step 1 of running the whole app (Dev)

Decided by Garrett 2026-12-12: the agent is to run the whole app, not only Fulfillment. This is the first step: reading everything. Writing comes area by area.

- **Two read operations** in the Fulfillment service: `list_app_areas` and `read_app_records`, offered to all three agents. 43 areas: tasks and comments, blog posts, topics, schedule and preferences, tickets and messages, site comments, form submissions, leads, meetings, communication logs, Success Hub, quarterly goals, Launchpad, business model, brand guide and voice, avatars, mood boards, assets, social posts and schedule, marketing ideas and flows, reports, SEO reports and rankings, optimization recommendations, speed audits, Clarity weekly reports, conversion events, website builds and pages, daily action plans, quick links, bug reports, and the published knowledge base and SOPs.
- **No new tables.** Migration `20261216100000` adds four functions. The list of areas is a constant inside the database; a caller cannot name a table.
- **Limits:** one assigned client per read (the knowledge base is the only area without a client). Not readable at all: accounts, roles, billing, pricing, keys, webhook tokens, invitations, admin audit logs, tool logins (`marketing_tools`), client contacts, domain accounts, integration configs. Fields whose names look like credentials, tokens, embeddings, IP address, browser, ad click ids or cost are removed from every row.
- **A choice to confirm:** leads and website form submissions are readable, including the lead's or submitter's own name, email and phone. The agent cannot work a lead without them, but it puts those details in front of the model.
- **Tested:** database test, 32 checks pass on Dev (isolation between clients, refused areas, field removal, literal search). Every area read with the Dev agent key. `fulfillment-api` and `fulfillment-mcp` redeployed to Dev.
- **Not done:** any write outside Fulfillment; production.

## 2026-12-12: Site edit log, permission by site record, guarded restore, blog skills (Dev)

Decided by Garrett 2026-12-12: an agent may edit a Duda site when it has access to it; back up before, check the preview after, restore the backup if the edit was destructive; keep an immutable log of edits.

- **Edit log (new table, Dev only so far):** `site_edit_log`, migration `20261215100000`. One row before each write (intent) and one after (result); a restore is its own row. No role can write the table directly; rows are written only by `fulfillment_record_site_edit`, which checks the caller, the client, and that the site is an active site of that client. UPDATE, DELETE and TRUNCATE are refused by trigger for every role, including the database owner (tested). A database owner could still drop the trigger or the table; nothing in Postgres prevents that. `record_site_edit` is not offered to models as a tool; `list_site_edits` is, for all three agents. Database test: 24 checks pass on Dev. `fulfillment-api` and `fulfillment-mcp` redeployed to Dev.
- **Permission:** `DUDA_WRITE_SITES` is gone. The content agent may edit any active Duda site of a client its key is assigned. Production still refuses until `DUDA_EDITING=on` is set there, which is a separate approval (and production has no Duda credential yet).
- **No log, no write:** the edit tool records the intent after the backup and before sending. If the log refuses, nothing is sent.
- **Restore:** `duda_edit` op `restore`, only to a backup the tool made (`agent_pre_edit_*`), at most three hours old, with a reason, after a safety backup (`agent_pre_restore_*`). Tested on the test site: a heading edit was written, restored, and read back as the original. A restore returns the whole site draft, so it also undoes anyone else's changes since the backup; the tool says so in its dry run. This replaces the earlier rule to ask Garrett before any restore, for the agent's own just-made backups only.
- **Blog writing:** `blog-writing` skill for the writer and `blog-qa` for QA, built from `docs/skills/blog-quality-system.md`. Two calls made where the sources disagreed, both mine and open to correction: length follows the client's plan, else 1,500 to 2,000 words, never padded; the "spoken language, nothing that sounds like AI" rule now applies to client blogs by default.
- **Skills in the repo:** the 15 skill documents from the shared Drive folder are copied to `docs/skills/` (reference copies; Drive stays the source of truth).
- **Not done:** promotion of the migration and functions to production; a screen in SpearlanceOS to read the log; any real-model run of the blog skills.

## 2026-12-12: Duda editor study; writer-to-QA screenshot loop proved on Dev

- **Loop proved (real models, test site):** the writer fixed the FAQ layout defect as a draft (column width 100%, heading matched to the accordion's 820px block), checked itself with screenshots, and QA independently passed it at desktop, laptop, tablet and mobile. Backup `agent_pre_edit_css_test_1797037838203` was reused under the one-hour rule. PR #75 merged.
- **Editor study (signed in by Garrett, test site only, nothing changed):** findings in `docs/duda-api/README.md`. The one that changes behaviour: CSS styling is invisible in the Design panel, so both guides now say Design settings first, CSS only for what the panel cannot do, and every new section gets a name.
- **Still open on the test page:** the FAQ's background still comes from the `sl-faq` class and should move to a style property; unsupported FAQ claims; the calendar embed forces sideways scroll on tablet and phone.

## 2026-12-12: Screenshot tool for the writer and QA agents (Dev preview only)

- **What:** `duda_screenshot` opens Duda's preview of a page's saved draft in a headless browser on the agent's own server and returns pictures at desktop 1440, laptop 1024, tablet 820, mobile 390 and small mobile 360, for one element or the whole page, plus measured facts (sideways scroll, elements past the edge, broken images, tiny text, small tap targets). Read only: one address, host taken from Duda's site record, other navigation and all non-GET requests blocked, nothing clicked or submitted.
- **Time and visitor dependent content:** the browser is on a server in another place and time zone. Countdowns, counters, dates, opening hours, maps, cookie banners and third-party frames are listed under `time_or_visitor_dependent` and both guides say they are never a failure, only "needs a person to confirm".
- **Proved on Dev:** PR #74's styling tools were deployed to the Dev preview first. Then, on the screenshot build, QA (real model) took screenshots of the test FAQ section at all five widths and failed it for a real defect the text-only checks had missed: the column has no width, so on desktop, laptop and tablet the FAQ sits in the left ~45% of the section. It passed mobile, and did not fail the calendar frame's content.
- **Build notes:** `playwright-core` and `@sparticuz/chromium` must be listed in `build.externalDependencies` on the root agent or the browser cannot find its files. Images go back to the model as `{type:"file", data:{type:"data", data: base64}, mediaType}` parts.
- **Not covered:** hover, animation, open accordions and menus, form submission. Listed as open for a person.
- **State:** Dev `EVE_AGENT_URL` points at the preview built from this branch. Production agent unchanged.

## 2026-12-12: Duda styling, layers and rendered checks (built, not deployed)

Asked for by Garrett on 2026-12-11 after the first real edit showed the agents could not see or match a site's styling.

- Earlier the same day, on Garrett's approval: PR #73 merged, `DUDA_WRITE_SITES=9e0e44f4` added for Vercel **Preview only**, Dev preview redeployed and Dev's `EVE_AGENT_URL` pointed at it. First real edit by the Dev agent: an FAQ section on the `test` page of `widget-test`, backup first, not published. It is still there.
- `duda_read`: new `layers` (the editor's Layers panel with layout, spacing, size, device overrides, classes), `element` now returns every style value that is set, new `rendered` (Duda's preview output: heading tags, classes on wrappers, the CSS Duda generated per element at desktop, tablet and mobile, schema types). No browser involved.
- `duda_edit`: `custom_class_names` on update and insert, and `page_css` (one managed block in the page's head code; every rule must start with a custom class; other head code is kept).
- Instructions: the main agent passes the maker's full report to QA, waits for delegated work, and stops looking for a feedback tool.
- Tested live on `widget-test` only (style values, classes, page CSS, rendered read-back). Test leftovers on the `test` page: the FAQ section with classes `sl-faq` and `sl-faq-title`, a small page CSS block, a placeholder social-share image.
- Still open: a real visual check (screenshots at three widths) and reading CSS that was written in the editor's own CSS panels.

## 2026-12-11: Duda draft editing built and tested on the test site (not deployed)

Asked for by Garrett on 2026-12-11 ("know the Duda API inside and out").

- Full Duda developer docs read into `docs/duda-api/` (five reference files plus a README of what the live API actually does).
- Live write tests on `widget-test` (`9e0e44f4`) only: insert, update, batch, duplicate, move, delete, page SEO fields. Every test element was removed; the test page is back to its original 8 elements. The site was not published.
- Key finding: Duda's REST update replaces an element's props. A partial body erases the rest. The new tool always reads, merges, writes and reads back.
- New: `duda_edit` (content agent only) and `duda_schema` (content and QA). Refused on production, refused on any site not in `DUDA_WRITE_SITES`, dry run by default, no publish, no delete, no theme, no custom code, scripts and event handlers refused.
- Viktor's Duda package (skills, rules, memories) reconciled the same day into `docs/duda-api/06-field-notes-viktor.md`. Taken into the tool after live confirmation on the test site: a named backup before any write (Garrett's rule of 2026-09-24; reused for an hour, no backup means no write), the complete page SEO object on every page update (a description-only update clears the title), inline margin in text refused, link and heading-tag changes caught on read-back. Left on the test page: a placeholder social-share image on `test`, which the API cannot clear.
- Not changed: no Vercel variable, no deployment, no Supabase change. `DUDA_WRITE_SITES` is not set anywhere, so no deployed agent can edit.
- Open: the approval records only cover publish, spend, dns and public_reply. A recorded approval for draft edits needs a new scope (Dev first). Until then the edit list is the gate and holds only the test site.

## 2026-12-11: Duda read tool live on the Dev agent

Approved by Garrett on 2026-12-11 (merge PR #71, Preview-only Duda key, redeploy the Dev preview; `widget-test` as the disposable site).

- PR #71 merged. Vercel `spearlance-agent`: `DUDA_API_KEY` added for **Preview only** (production has none), new preview deployed, Dev's `EVE_AGENT_URL` points at it.
- Dev Supabase: the monitored site mapping Demo Construction Co to Duda site `9e0e44f4` (`widget-test`) set to active by SQL through the Management API, on Garrett's instruction.
- Bug found by the first real run and fixed: the tool's client ID check rejected synthetic Dev IDs (no UUID version digit). Now a plain 8-4-4-4-12 hex check.
- Tested with a real model on the Dev preview: the agent resolved the client by name, read the test site's home page through `duda_read`, reported 0 H1s, quoted the first paragraph and proposed a fix against an element id, and said plainly that it changed nothing. About 71,000 input tokens for the turn.
- Production: unchanged since the V2 deploy. No Duda access.

## 2026-12-11: Agent V2 deployed; Duda read tool built (branch `feat/agent-duda-read`)

Approved by Garrett on 2026-12-11 ("Soul is approved", "Deploy it, yes").

**Deployed:** PR #70 merged to `main`. Vercel project `spearlance-agent`: a new preview (wired to Dev) and a production deployment at `https://spearlance-agent.vercel.app`. Dev's `EVE_AGENT_URL` secret points at the new preview. Production's orchestrator now reads 24 kinds of record instead of 8 and is still read-only. Tested: one real conversation on the preview resolved "Demo Construction" by name and answered from Dev records (about 84,000 input tokens for that one turn). Production: the deployment is ready and refuses callers without its secret; no production conversation was run.

**Duda read tool (repository only, not deployed):** `duda_read` for the orchestrator, writer and QA. GET only against Duda's v2 Elements API. The site is looked up from the client's active monitored site with the agent's own key; a site an agent proposed does not count, so an agent cannot map itself onto a site. Tested directly against Dev and Duda: an arbitrary site id, an agent-proposed site and an unassigned client are refused; with the mapping stubbed to the unpublished `widget-test` site, all eight read modes return correct, trimmed results (a 90 KB page becomes a 4.7 KB outline).

**Dev Supabase:** one monitored site added for the synthetic Demo Construction Co, pointing at Duda site `9e0e44f4` (`widget-test`, unpublished), state proposed. It does nothing until a person makes it active.

**Not done:** no Duda credential is set on Vercel; nothing can edit a Duda site; production has no Duda access.

## 2026-12-11: Agent V2, first slice (repository only, branch `feat/agent-v2-operator`)

Requested by Garrett on 2026-12-11 (Soul.md and the Agent V2 implementation brief). Repository only. Nothing deployed, no production contact, no paid model run. Dev was read with the three Dev agent keys (`tools/list`, `list_clients`) and used by the mock-mode wiring test.

**Agent (`tools/spearlance-agent`):**
- Identity: `agent/instructions.md` is now the Soul (version 1.0), the one canonical copy. `agent/instructions/capabilities.md` states what is connected today, so the Soul never claims a tool that does not exist (Duda, ClickUp direct, Slack and Drive are listed as not connected).
- Client scope without an ID: the memory provider resolves the client from what the person wrote (name, distinctive word, domain or ID) against the clients the agent's own key is assigned, recalls that client's approved feedback, and tells the model the scope. Follow-ups keep it; naming another client switches it. New tool `resolve_client` handles partial names and aliases. No model call, no new table, no wider memory read.
- Tools: default shell and file tools are off for all three agents; web fetch and web search remain (QA: web fetch only). Read allow list widened from 8 to 24 operations for every role. Orchestrator gains task create, update, assign, comment and approval request **on Dev only**; production stays read-only.
- Content and QA instructions separate website pages, blog posts, email and strategy notes. QA no longer applies website SEO rules to an email.

**Found while checking:** Dev's `fulfillment-mcp` offers 74 tools, not the 92 the manifest records (the Verified Experts tools are on a branch, not on `main`). The README still described file-backed memory and Dev-only connections; corrected.

**Not done:** Duda tools, brand voice and history reads (gaps G1, G2), skills from the Drive folder, evals with a real model, Slack. See the PR description for the order.

## 2026-12-11: Agent memory and the agent itself on production

Approved by Garrett on 2026-12-11 ("do what you gotta do", "make all the Dev keys work on Prod"), after being shown the steps.

**Production Supabase (`chikljxwgiskyjsnjelf`):**
- Migration `20261214110000_fulfillment_agent_memory` applied (three new tables, nothing existing altered).
- Functions deployed from `main`: `agent-chat`, `fulfillment-api`, `fulfillment-mcp`.
- Three agent accounts created (they cannot sign in; no password is kept): `spearlance-agent` (orchestrator), `spearlance-agent-content`, `spearlance-agent-qa`. One key each, 90 days (expires about 2027-03-11), stored only as Vercel production variables.
- **The orchestrator is assigned every client that existed that day (48) and uses read tools only. The content and QA accounts are assigned no clients**, so nothing can write to a real client's records yet. A client added later is not assigned automatically.
- Secrets `EVE_AGENT_URL` (now the stable address `https://spearlance-agent.vercel.app`) and `EVE_AGENT_BEARER` (new value) updated.

**Vercel project `spearlance-agent`:** production variables set and a production deployment made. The agent now picks its environment from the deployment: production records are reachable only from the production deployment; previews and local runs stay on Dev (`agent/lib/environment.ts`).

**Not done:** the ClickUp worker schedule and webhook are still Dev only. No client import, no module activation, no flag change.

**Not tested by me:** a real conversation on production (I hold no production sign-in). The production agent refuses callers without its secret.

## 2026-12-11: ClickUp webhook and worker schedule on Dev; agent memory tables on Dev

Requested by Garrett on 2026-12-11: "make sure clickup is integrated (can be my account) and then agent memory table YES". No client work, and nothing on production.

**ClickUp, Dev only.** Uses Garrett's personal token, as he allowed.
- A ClickUp webhook is registered for the synthetic folder only (`1800230000017927`, seven task events), pointing at Dev's `clickup-webhook`. Its signing secret is stored as `CLICKUP_WEBHOOK_SECRET` on Dev. Tested: a status change made in ClickUp on a synthetic task arrived, passed the signature check, and the task's cached status in Dev changed to match.
- Migration `20261214100000_fulfillment_worker_schedule`: pg_cron job `fulfillment-worker-run` calls `fulfillment-worker` every two minutes with the service role key from Vault. The worker now accepts that caller as well as admins. The first scheduled run was refused (the Vault key is not the same string as the function's own key); the check now proves the key by use. Runs since return 200.
- Known noise: eight synthetic rows that point at a list that does not exist are retried on every run and stay pending. Harmless in Dev.

**Agent memory, Dev only.** Migration `20261214110000_fulfillment_agent_memory`: tables `agent_conversations`, `agent_messages`, `agent_feedback`, and nine functions. No table is readable directly. A conversation belongs to the person who started it. An agent proposes feedback; only a person approves it; client feedback is returned only to a caller who holds that client. Database test: 60 checks pass.
- API and MCP: eight operations (`opsAgentMemory.ts`). `decide_agent_feedback` is people-only.
- Agent (`tools/spearlance-agent`): the file-backed stand-in is replaced. Approved feedback is recalled each turn, each finished turn is recorded, and the agent can propose feedback and search earlier conversations. Redeployed as a Vercel preview; Dev's `EVE_AGENT_URL` points at it.
- Chat relay (`agent-chat`, Dev): a new session is recorded as the caller's conversation, and a session recorded for someone else is refused. Where the tables do not exist the relay behaves as before.
- Agent page: a Memory panel to approve, reject or retire feedback, and the conversation list now includes conversations recorded on the server.

**Tested on Dev with the hosted agent:** a code word given in one conversation was found and quoted in a second, new conversation after a redeploy. The agent proposed a preference; it stayed "proposed"; after the test admin approved it, a third conversation quoted it; it was then retired. Not tested: the Memory panel in a browser (its database calls were exercised directly), and a non-admin being refused by the relay.

**Production is unchanged.** Its relay still points at the earlier agent deployment, which has no lasting memory. Left on Dev: four test conversations and two test feedback rows (one retired, one rejected), all synthetic.

## 2026-12-11: Spearlance agent hosted on Vercel; Agent chat page live for admins

Requested by Garrett on 2026-12-11, step by step in one session: host the agent on Vercel as a preview wired to Dev with an Anthropic API key, build a chat page in SpearlanceOS, put the same connection secrets on production and deploy.

**Vercel:** new project `spearlance-agent` (team Spearlance). Preview deployment of `tools/spearlance-agent/` with Preview-only variables: the Dev MCP URL, the three Dev `slos_` keys, an access secret, `ANTHROPIC_API_KEY`, and a `/tmp` feedback file (feedback does not persist). A protection-bypass secret was generated for the project. Vercel also promoted the first build to the project's production address; it has no variables and refuses every caller. Paid model use began (Sonnet 5.5, direct Anthropic key).

**Dev Supabase (`zlljsdaxsggkasvympku`) and production (`chikljxwgiskyjsnjelf`):** new edge function `agent-chat` deployed to both, with secrets `EVE_AGENT_URL`, `EVE_AGENT_BEARER` and `EVE_AGENT_VERCEL_BYPASS`. It accepts signed-in admins only and relays four session routes to the agent. No schema change, no flag change.

**Repository (PR #64, merged and deployed to os.spearlance.com):** page `/agent`, sidebar link for admins, the relay function and its stream reader with 12 unit tests. It does not depend on the `fulfillment` flag.

**What it is not:** the agent reads the Dev Fulfillment server and synthetic clients only, in every environment. No real client data, no Slack, no lasting memory, no per-user ownership of conversations, no rate limit on the relay. The agent's address changes on each deploy, so `EVE_AGENT_URL` must be updated on both projects afterwards. The Dev agent keys expire about 2026-12-25.

**Tested:** a full conversation in a browser against Dev (tool calls, table, reload, reopen). Production relay refuses callers without a valid token; Garrett confirmed the page on production. Not tested: a signed-in non-admin being refused.

Next steps are ordered in `FINISH-PLAN.md`.

## 2026-12-11: Worker's own ClickUp calls proven in Dev

Requested by Garrett on 2026-12-11 (ClickUp key added to `.env`; approved storing it on Dev and running the worker against the synthetic folder). Dev only.

**Dev Supabase (`zlljsdaxsggkasvympku`):** secret `CLICKUP_API_TOKEN` added (Garrett's personal ClickUp token; a dedicated integration user is still to come, D9). `fulfillment-worker` run by the synthetic admin `zz-ff-admin-tmp`; 28 of 36 queued rows confirmed. `fulfillment-worker` then redeployed with the reachability fix below. One synthetic task taken through receipt, QA request and QA pass (maker: synthetic Viktor account; verifier: synthetic admin), which queued its close; the worker sent it. Eight rows stay pending (six creates aimed at the fake Phase 3 list and folder IDs, and their two closes). No other function changed. No schedule added.

**Repository:** `outboxWorker.ts` tells ClickUp's 401 "Team not authorized" (`OAUTH_027`: the token cannot see the item) apart from a bad token. On task creation it then checks the client's folder: reachable means a dead wrong-board row, unreachable means the row waits with a message that the token cannot reach the client's list. Four unit tests added (44 pass in the file).

**ClickUp:** four synthetic tasks created, edited and commented on, and one of them closed, in the Website list of "ZZ SYNTHETIC | Demo Construction Co (SpearlanceOS test)" in Clients Sandbox. No assignee, so no notification. No real client folder touched. No webhook registered.

**Production and Vercel:** not touched.

Results and limits: `evidence/2026-12-11-clickup-worker/README.md`.

## 2026-12-11: Phase 11 built in Dev (expert interviews, transcripts and the verified knowledge base)

Requested by Garrett. Dev only. Production not contacted. No transcription or AI provider, email, cron job or schedule.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261213150000_fulfillment_expert_interviews`: permission type `interview_recording` (superset; `fulfillment_record_expert_permission` re-created from its latest definition); private bucket `expert-interviews` (500 MB, audio and video, no policy for any client role); tables `expert_interviews` (notes and storage path not readable from the table) and `expert_knowledge_items` (generated `is_usable`, guard trigger, one writer `ff_knowledge_apply`); `expert_pitches.knowledge_item_ids`; typed functions for interviews, transcripts, recordings (people only), knowledge proposals, edits, review (people only), lists and purge of expired recordings (people only); `fulfillment_save_pitch_draft` gained an optional list of statements (one signature); `ff_pitch_view` and the pipeline return `knowledge_items` and `unverified_knowledge_count`; portal functions `expert_portal_list_knowledge` and `expert_portal_review_knowledge` (`service_role` only); `ff_portal_profile.waiting_count` now counts pitches plus statements (with `waiting_pitches` and `waiting_knowledge`); record types `expert_interview` and `expert_knowledge_item`; `fulfillment_audit()` no longer copies the transcript or the storage path.
- Deployed `expert-portal` (`list_knowledge`, `review_knowledge`), `fulfillment-api` and `fulfillment-mcp` (seven new MCP tools; `save_pitch_draft` accepts `knowledge_item_ids`; six people-only operations that are not tools).
- Seeded the synthetic interview and knowledge demo (`evidence/2026-12-11-phase11/seed_interviews.sql`). Neither expert's link or password was touched.

**Repository:** migration, rollback and tests, `opsInterviews.ts`, the staff expert panel as tabs (Interviews and Knowledge tabs, wider detail for the Experts table), the pitch panel's statements and warning, the expert page tab "Your knowledge", HTTP tests, unit tests. Three earlier database tests were adjusted: portal (profile keys), images (counts only its own clients) and pitches (new function signature).

**Found on the way:** the images database test and the standalone Phase 9 rollback assume Dev holds no real photo; Alex Example's own photo now exists in Dev (not touched). The standalone Phase 10 rollback is refused while Phase 11 is applied, by design (use the chain).

**Not done:** production; transcription of recordings (the founder-story path is described in `VERIFIED-EXPERTS.md` but not wired up); a schedule for purging expired audio (a person presses the button).

## 2026-12-11: Phase 10 built in Dev (opportunities, pitches and expert approvals)

Requested by Garrett. Dev only. Production not contacted. No external provider (no Featured.com connection of any kind), email, cron job or schedule.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261213140000_fulfillment_expert_pitches`: new opportunity columns (provider, kind, outlet, request summary and detail, internal notes, learn-more link) with a partial unique index on (client, provider, provider id) and three new stages (discovered, qualified, closed); table `expert_pitches` with a stage guard trigger, audit, RLS read under Authority; `media_features.pitch_id` and `backlink_id`; task source type `expert_pitch`; the opportunity functions re-created with the new fields (earlier signatures dropped); typed functions to propose a match, save a draft, request approval, approve under a standing permission (people only), record submission and outcome, withdraw (people only), link a task, read the pipeline and read a summary; four portal functions (`service_role` only); `ff_portal_profile` gained `waiting_count`; record type `expert_pitch` for history.
- Deployed `expert-portal` (actions `list_pitches`, `save_pitch_input`, `approve_pitch`, `decline_pitch`; new answer 409 `changed`), `fulfillment-api` and `fulfillment-mcp` (eight new MCP tools; `approve_pitch_under_permission` and `withdraw_pitch` are not tools).
- Seeded the synthetic pitch demo for Demo Construction Co (`evidence/2026-12-10-phase10/seed_pitches.sql`). Neither expert's link or password was touched.

**Repository:** migration, rollback and tests (154 checks; rollback 14; chain 5), `opsPitches.ts`, the expert Approvals tab (`src/components/expert-portal/Approvals.tsx`), the staff Pitches view and opportunity fields, HTTP tests (122 checks), unit tests. The earlier portal database test now expects `waiting_count` in the profile.

**Found and fixed on the way:** the first draft of the migration re-created the edit-guard trigger function from an older definition and broke the people-edit rule of `20261212100000`; the verification-rules test caught it and the migration now extends the latest definition.

**Not done:** production; a browser check of the staff screens (no working Dev staff login); delivery of the link to experts; any provider connection. Details and limits: `evidence/2026-12-10-phase10/README.md`.

## 2026-12-10: Phase 9 built in Dev (expert page redesign with tabs, and photo upload)

Requested by Garrett on 2026-12-10 ("needs tabs, needs a main image and additional images, should look prettier"). Dev only. Production not contacted. No external provider, email, cron job or schedule.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261213130000_fulfillment_expert_images`: private Storage bucket `expert-media` (10 MB, jpeg/png/webp, no policy for any client role), table `authority_expert_images` (RLS read under the Authority module, no write grant, audit trigger, agent edit guard, updated_at, partial unique index for one active main photo), five portal functions (`expert_portal_begin_image_upload`, `_get_image_path`, `_confirm_image_upload`, `_update_image`, `_remove_image`; `service_role` only), people function `fulfillment_remove_expert_image`, record type `expert_image` (verification control and history), and supersets of `ff_portal_profile` and `fulfillment_expert_overview` that list the active images.
- Deployed `expert-portal` (new actions `begin_image_upload`, `confirm_image_upload`, `update_image`, `remove_image`; `get_profile` carries `images` with one-hour signed read URLs), `fulfillment-api` and `fulfillment-mcp` (`get_expert` returns signed image URLs; people-only `remove_expert_image`, not an MCP tool).

**Repository:** migration, rollback and tests (90 checks; rollback 9), HTTP tests (77), the redesigned page (`src/pages/ExpertPortal.tsx`, `src/components/expert-portal/*`, `src/lib/expertPortalImages.ts`, `expertPortalProgress.ts`), staff Photos section on the expert page, unit tests. The earlier portal database test was adjusted in two places (the profile now has an `images` section; a link whose expert already chose a password is allowed).

**Not done:** staff upload of photos; production. Details and limits: `evidence/2026-12-10-phase9/README.md`.

## 2026-12-10: Phase 8 built in Dev (expert approvals link, password and profile: Step 3 of Verified Expert and Authority Building)

Requested by Garrett on 2026-12-10. Dev only. Production not contacted. No external provider, email or SMS, no routine, schedule, cron job or webhook started.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261213110000_fulfillment_expert_portal`. New closed tables (row-level security on, no policy, no grant to any API role): `expert_portal_links` (token, SHA-256 of the token, one-time setup code, bcrypt password hash, counters), `expert_portal_sessions`, `expert_portal_attempts`, `expert_portal_link_hits`. A trigger creates a link for every new expert; the migration backfilled one for each existing expert.
- Ten public functions (`expert_portal_*`, executable by `service_role` only) and four people functions (`fulfillment_get/regenerate/revoke_expert_portal_link`, `fulfillment_reset_expert_portal_password`, admin or FMM for the client; refused for agents).
- Changed existing objects (additive): `fulfillment_audit()` learned the actor kind `expert` (only with no signed-in user and only when a portal function says so); `fulfillment_expert_overview` also returns `has_portal_link` and `portal_last_used_at`.
- Deployed `expert-portal` (new, no gateway JWT check, service role used only to call the portal functions), `fulfillment-api` and `fulfillment-mcp` (four people-only link operations, not tools).

**Repository:** migration, rollback and tests (123 checks; rollback 7), `supabase/functions/expert-portal`, the public page `/expert`, the staff Approvals link card on the expert page, HTTP tests (93 checks), unit tests (35 new), `VERIFIED-EXPERTS.md` (Expert approvals link, threat model), `vercel.json` headers for `/expert`.

**Production, ClickUp and Vercel deploys:** not touched. Details and limits: `evidence/2026-12-10-phase8/README.md`.

## 2026-12-10: Phase 7 built in Dev (expert records: Step 2 of Verified Expert and Authority Building)

Requested by Garrett on 2026-12-10. Dev only. Production not contacted. No external provider, AI platform or ClickUp call, no routine, schedule, cron job or webhook started.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261213100000_fulfillment_expert_records`.
- New: tables `authority_expert_details` (one row per expert), `expert_permissions`, `authority_expert_services`; function set for details, credentials, memberships, media features, expert services, permissions (record and revoke are people only) and two reads (`fulfillment_expert_overview`, `fulfillment_expert_has_permission`); feature flag `fulfillment_experts` (inserted as off, then switched on in Dev).
- Changed existing objects (all additive): `authority_credentials` gained `evidence_url`; the profile-type list gained `author_bio`, `official_bio`, `podcast_profile`, `expert_platform` and the media-coverage list gained `earned_editorial` and `expert_quote` (supersets; existing rows comply); three partial unique indexes on `(client_id, record_key)`; `ff_record_type_info()` and `ff_record_type_for_table()` re-created as supersets so the verification control and the history cover expert details and the history covers permissions; seven administrative-column rules for expert details in `fulfillment_verification_rules`; a trigger on `authority_entities` that stops an expert with expert records from becoming a business. No column, row or policy was removed or rewritten.
- Deployed `fulfillment-api` v8 and `fulfillment-mcp` v8: twelve operations, ten of them MCP tools (recording and revoking a permission are people only and not tools). The profile, verification and history enums were widened to match.
- Seeded synthetic expert records for Demo Construction Co (details, permissions in every state, services, credentials with evidence, a membership, two profiles and two media features of the new types).

**Rules decided in the brief:** an agent can save expert records but never verifies and never sets the client-contact link; only a person records or revokes a permission; a permission is in force only while granted, not revoked, started and not past its end date; a client contact's email and phone are never returned with an expert.

**Repository:** migration with rollback and tests (130 checks; rollback test 13), `opsExperts.ts`, the Experts view and expert page behind `fulfillment_experts` (the Authority screen is unchanged with the flag off), add and edit forms for credentials, memberships and media features, hooks and library with tests (66 new), regenerated `src/integrations/supabase/types.ts`, `VERIFIED-EXPERTS.md`, API tests (126 checks) and seed under `evidence/2026-12-10-phase7/`.

**Production, ClickUp and Vercel:** not touched.

Results and limits: `evidence/2026-12-10-phase7/README.md`.

## 2026-12-10: Phase 6 built in Dev (verification rules for edits, AI Visibility Tracking)

Requested by Garrett on 2026-12-10 (owner decisions on editing and verification; AI Visibility wanted before the AEO pilot). Dev only. Production not contacted. No external provider or AI platform called, no routine, schedule, cron job or webhook started, nothing activated.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261212100000_fulfillment_verification_rules` and `20261212110000_fulfillment_ai_visibility`.
- Changed existing objects: `ff_agent_edit_demotes_verified()` replaced (same name and triggers; it now also resets a verified record when a person makes a substantive change, and writes each reset to `fulfillment_verifications`; an agent's rule is the same). `ff_record_type_for_table()` is new. Two existing database test fixtures were adjusted (one no longer depends on row order). No column, policy or row was removed.
- New: nine tables (`fulfillment_verification_rules`, `ai_platforms`, `ai_prompt_sets`, `ai_tracked_questions`, `ai_visibility_runs`, `ai_query_observations`, `ai_brand_mentions`, `ai_citations`, `ai_visibility_reports`), ten typed write and read functions, two internal figure functions. Observations, mentions and citations cannot be updated.
- Deployed `fulfillment-api` v7 and `fulfillment-mcp` v7 (six AI Visibility tools added; the other two AI operations are people-only and not offered as tools). `fulfillment-worker` unchanged. No secret added. No schedule added.
- Seeded synthetic AI Visibility data for Demo Construction Co (96 observations, four months, four platforms, three competitors) and switched the module on for it. Six platform rows seeded, none approved for paid collection.

**Rules decided:** a person's substantive edit to a verified record resets it to needs review and keeps the earlier verification history; an administrative change does not; the list is one table. FMMs with access to the client may already change business name, address and phone (with a reason); tests added. See `VERIFICATION-RULES.md`.

**Repository:** two migrations with rollbacks and tests, `opsAiVisibility.ts`, the `/fulfillment/ai-visibility` screen (read only) with hook and tests, regenerated `src/integrations/supabase/types.ts`, `VERIFICATION-RULES.md`, API tests and seed under `evidence/2026-12-10-phase6/`. Existing files touched: `core.ts` (one import and one registration), `FulfillmentModule.tsx` and its test, `EditDialog.tsx`, `VerificationControl.tsx`, `RecordEdits.test.tsx`, `types.ts`.

**Production, ClickUp and Vercel:** not touched.

Results and limits: `evidence/2026-12-10-phase6/README.md`.
## 2026-12-10: PR #62 opened as a draft and cleaned up; review decisions recorded

Requested by Garrett on 2026-12-10 (open the PR, then the review instructions of the same day). Dev only.

**Repository (branch `claude/adoring-fermi-qtfo7a`, draft PR #62):**

- 89 screenshots (about 69 MB) removed from `docs/fulfillment/evidence/` and stored in Google Drive; `evidence/SCREENSHOTS.md` lists them and links the folders. Text evidence, test scripts and results stay in the repository.
- Client names in `seed_routine_inventory.sql` and `MONITORING-ARCHITECTURE.md` replaced with "Client A" to "Client G" (12 routines). The Duda mapping dry run still names real clients and sites: it is the review document for D13.
- `src/integrations/supabase/types.ts` regenerated from Dev with the Supabase CLI. Five test fixtures and the website page column list updated for columns the hand-edited file had missed.
- Test run made clean: `src/test/setup.ts` supplies an in-memory storage where the runtime's own is unusable (Node 25), which removes four unhandled errors; the per-test time limit is 20 seconds, because the largest screen tests took 6 to 10 seconds on a busy machine. 832 of 832 pass with exit code 0, two runs in a row after the change.
- A compiled Python file removed from the Phase 4 evidence.
- Decisions D9, D10 and D12 to D19 recorded in `AUDIT.md` section 12.

**Dev Supabase (`zlljsdaxsggkasvympku`):** the same 12 routines in `automation_routines` relabelled in place to match the seed (key, name and descriptive fields). They had no run history. The audit log keeps the earlier values.

**Google Drive:** new folder "SpearlanceOS Fulfillment Evidence" in Garrett's My Drive with five subfolders and the 89 screenshots. Not shared with anyone.

**Vercel:** one Preview deployment of the branch. Its environment and built bundle reference only the Dev project. Production deployment not touched.

**Production Supabase and ClickUp:** not touched.

## 2026-12-11: Phase 5 built in Dev (agent access, editing, Local SEO and Ads, monitoring and registry)

Requested by Garrett on 2026-12-10 (Phase 5 decisions and the monitoring inventory message). Dev only. Production: one read-only query of the client list for the Duda mapping dry run; no writes. No routine started, scheduled or changed.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261211090000`, `20261211100000_fulfillment_access_and_lifecycle`, `20261211110000_fulfillment_manual_edits`, `20261211120000_fulfillment_local_seo_google_ads` and `20261211130000_fulfillment_monitoring_registry`.
- Changed existing objects: `fulfillment_audit()` replaced (records whether a person or an agent acted; hides sensitive columns); `fulfillment_audit_log` gained `actor_kind`; audit triggers added to 30 tables, including the older `website_pages`, `marketing_tools` and `client_locations` (these three use a non-blocking variant that skips bookkeeping-only updates); edit-guard triggers on 17 tables; `verified_by` added to 17 tables; verification columns added to `marketing_tools`; `buyer_question_evaluations` columns and constraints; view `buyer_question_current`; `keyword_target_pages` gained `id`; `website_health_checks` gained coverage, collection and recovery columns; `automation_routines` gained 20 registry columns; `fulfillment_record_health_check` and `fulfillment_report_routine_run` replaced with wider signatures (old inputs still accepted). The `duda-daily-monitor` entry now documents its real schedule (7:30 AM Eastern daily); `website-health-daily` is marked superseded and stays proposed. No existing column, policy or row was removed.
- Deployed `fulfillment-api` and `fulfillment-mcp` (now with editing, Local SEO, Google Ads and monitoring operations; both check their own keys and tokens). `fulfillment-worker` stays on version 2. No secret added. No schedule added.
- Seeded synthetic Local SEO and Google Ads data for Demo Construction Co and switched those two modules on for it; all seven modules are now available in the Dev catalogue. Loaded the routine inventory (32 routines; none verified active).
- Demo Construction Co's ClickUp mapping now points at the real synthetic folder in Clients Sandbox. One ClickUp member row added for task assignment. A temporary synthetic admin exists until Phase 5 testing ends.

**ClickUp:** one synthetic test task (closed) in the synthetic folder in Clients Sandbox. No real client folder touched. No webhook registered.

**Repository:** five migrations with rollbacks and tests; three operation modules; health rules for entry points, coverage and collection; the reporting step under `tools/site-check-reporter/` (not installed); edit forms, Local SEO, Google Ads, monitoring and registry screens; documents `AGENT-CONNECTION.md`, `MONITORING-ARCHITECTURE.md`, `HEALTH-REPORTING-CONTRACT.md` (revision 2), `TYPESCRIPT-ERRORS.md`. Existing files touched: `core.ts`, `healthEvaluator.ts`, `outboxWorker.ts`, `fulfillment-api/index.ts` (CORS), `App.tsx` (one route), `FulfillmentModule.tsx`, `FulfillmentOverview.tsx`, the Work panel and the Website, SEO, Buyer Question and Authority screens (edit controls added), four earlier database tests (fixtures only).

**Production and Vercel:** not changed.

Results and limits: `evidence/2026-12-11-phase5/README.md`.

## 2026-12-10: Phase 4 built in Dev (SEO Workbook, Authority Map, Website Management)

Requested by Garrett on 2026-12-10 ("Let's do Phase 4"), which also approved the Phase 3 gate. Dev only; production not contacted; nothing written to ClickUp; no routine started or scheduled.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261210180000_fulfillment_seo_workbook`, `20261210190000_fulfillment_authority_map` and `20261210200000_fulfillment_website_management`: 32 new tables, typed write functions, one graph function, 12 routines listed in the register.
- Changed existing objects: nullable columns, constraints and indexes added to `serp_snapshots`, `competitors`, `seo_reports` and `marketing_tools`; three added read policies (competitors, SEO reports, SERP snapshots) for fulfillment SEO callers; the `fulfillment_task_refs_source` check widened to the new record types; `fulfillment_create_task` replaced with the same signature (it now checks the source record belongs to the client). No existing column, policy or row was removed.
- Deployed `fulfillment-api` v3 and `fulfillment-mcp` v3 (13 operations added). No other function changed. No secret added. No schedule added.
- Seeded synthetic SEO, authority and website records for Demo Construction Co and switched its Authority module to active. Rows left by the API test were removed afterwards, and a test-written "last run" on the Daily Duda monitor register entry was reset.

**Repository:** three migrations with rollbacks and a test, health rules with unit tests, service operations, three read-only screens, hand-added types, a draft skills manifest. Existing files touched: `core.ts`, `fulfillment-mcp/index.ts`, `types.ts`, `FulfillmentModule.tsx` (new branches only) and `useBuyerQuestionMap.ts` (two helpers exported).

**Not built:** Local SEO and Google Ads (gated on API access and contract scope).

**Production, ClickUp and Vercel:** not touched.

Results and limits: `evidence/2026-12-10-phase4/README.md`.

## 2026-12-10: Phase 3 built in Dev (work coordination and QA)

Requested by Garrett on 2026-12-10 ("move on to Phase 3. Use Active Clients"). Dev only; production not contacted; nothing written to ClickUp.

**Decision recorded:** D6, ClickUp destination is the `Active Clients` structure (one folder per client, one list per service).

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261210160000_fulfillment_work_coordination`: nine new tables, typed write functions, worker functions. Changed existing objects: `can_access_fulfillment` now also accepts an active agent assigned to the client; two read policies (module catalogue, journey stages) now also admit agents; two added read policies let agents read assigned clients' pages and services.
- Deployed `fulfillment-api` v2 and `fulfillment-mcp` v2 (work operations added) and two new functions, `fulfillment-worker` and `clickup-webhook`. No other function changed. No secret added. No schedule added.
- Created three synthetic agent accounts, a fake (labelled) ClickUp mapping for Demo Construction Co and six synthetic tasks. A temporary synthetic admin was created and deleted.

**Repository:** migration, rollback, test, service layer, worker logic with unit tests, two new functions, `config.toml` entries, the Work panel, hand-added types.

**Production, ClickUp and Vercel:** not touched.

Results and limits: `evidence/2026-12-10-phase3/README.md`.

## 2026-12-10: agent sign-in decided (D11)

Garrett agreed: one separate, revocable account per agent; no shared key. Recorded in `AUDIT.md` section 12. Nothing built or changed in any environment.

## 2026-12-10: Phase 2 built in Dev (canonical data, read-only API and MCP, Buyer Question Map)

Requested by Garrett on 2026-12-10. Dev only; production not contacted.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Applied and recorded `20261210140000_fulfillment_canonical_data`: new nullable columns and keys on `website_pages`, `services`, `client_locations`; 12 new tables and one view for service areas, buyer questions, evidence, evaluations and relations. Existing columns, policies and triggers unchanged.
- Loaded synthetic data (`supabase/seeds/fulfillment_phase2_synthetic.sql`).
- Deployed two new Edge Functions: `fulfillment-api` and `fulfillment-mcp` (read-only, sign-in required). No existing function changed.
- Temporary: a synthetic admin and client user (created, then deleted); the AEO module on Demo Construction Co paused for one test run, then set back to active.

**Repository:** migration, rollback, test, seed, service layer and two functions, the Buyer Question Map screen, hand-added types, two `config.toml` entries. `FulfillmentModule.tsx` now shows the new screen for the AEO module only. The Phase 1 isolation test fixture now sets roles through app metadata.

**Production and Vercel:** not touched.

Results and limits: `evidence/2026-12-10-phase2/README.md`.

## 2026-12-10: security fix released to production

Approved by Garrett on 2026-12-10 (read-only production checks, then apply).

**Production Supabase (`chikljxwgiskyjsnjelf`):**

- Read-only: catalog queries, role counts, API log queries, function source reads.
- Deployed `create-user` and `invite-team-member` (version 12 to 13).
- Applied `20261210120000_security_hardening` and recorded it in the migration history. Two check users were created and deleted inside the migration transaction.
- Nothing else changed: no data, no flags, no schedules, no other functions. The Fulfillment tables and flag are **not** in production.

**Repository:** migration moved from `gated/` to `supabase/migrations/`; `SECURITY-FIX-PROPOSED.md` and `PHASE-CHECKLIST.md` updated.

**Vercel:** not touched. The fix needs no frontend change.

Details and what was not verified: `SECURITY-FIX-PROPOSED.md`.

## 2026-12-10: security fix applied in Dev; permission tests; SEO writer inventory

Approved by Garrett on 2026-12-10, Dev only: apply the security fix, create FMM and web designer test accounts, test permissions by browser and API. Production approval not given and production not contacted.

**Repository:**

- `supabase/functions/create-user/index.ts`, `supabase/functions/invite-team-member/index.ts`: role also passed as app metadata (one line each). Existing files.
- `supabase/migrations/gated/20261210120000_security_hardening.sql`: header updated; SQL unchanged. Stays in `gated/`.
- New: `SEO-TABLE-WRITERS.md`, `evidence/2026-12-10-permissions/` (results, 26 screenshots, three test scripts).
- Updated: `SECURITY-FIX-PROPOSED.md`, `PHASE-CHECKLIST.md`.

**Dev Supabase (`zlljsdaxsggkasvympku`):**

- Deployed `create-user` and `invite-team-member` (version 11 to 12). Deployed source was compared with the repo first; the role line is the only difference.
- Applied `20261210120000_security_hardening` and recorded it in the migration history.
- Created four synthetic users; kept the FMM and web designer (`zz-ff-fmm@`, `zz-ff-designer@fulfillment-test.invalid`, assigned to Demo Construction Co), deleted the admin and client user after testing.
- Set `website_url` on the synthetic client Demo Construction Co (`https://demo-construction.invalid`) so a test could reach the permission rule.
- Created and deleted: two sign-up probe accounts; one module row and one board link on Sunshine Dental written by a test-script mistake. The fulfillment audit log keeps entries for the test writes (it cannot be edited).
- One confirmation email was sent by Dev to `zz-fulfillment-probe-before@spearlance.com` (not a real mailbox, as far as known).
- New network environment `spearlance-os` for this session, allowing only the Dev host.

**Results:** 139 of 139 direct API checks and 14 of 14 legitimate-flow checks passed; browser behaviour as designed for all four roles. Not run: the two user-creation functions end to end (Dev lacks `RESEND_API_KEY`), and the post-fix sign-up over the public endpoint (Dev email rate limit; verified at database level instead).

**New concerns recorded, not acted on:** six unauthenticated functions that write with the service key; a Dev scheduled job that calls production daily; see `SEO-TABLE-WRITERS.md`.

## 2026-12-10: Phase 1 built in Dev; security fix drafted

Approved by Garrett on 2026-12-10: the Phase 1 scope, and drafting (not applying) the security fix.

**Repository:**

- Migration `supabase/migrations/20261210100000_fulfillment_foundation.sql`, its rollback in `down/`, and an isolation test in `tests/`.
- New: `src/lib/fulfillment/modules.ts`, `src/hooks/useFulfillmentModules.ts`, `src/components/fulfillment/` (guard, ClickUp board link), `src/pages/fulfillment/` (overview, module shell), `src/components/admin/FulfillmentModulesSection.tsx`, tests beside them.
- Edited: `src/App.tsx` (two routes), `src/components/AppSidebar.tsx` (one group), `src/components/admin/EditClientDialog.tsx` (mounts the section), `src/integrations/supabase/types.ts` (new tables and functions added by hand).
- Held, not applied: `supabase/migrations/gated/20261210120000_security_hardening.sql`, its rollback, and `SECURITY-FIX-PROPOSED.md`.
- `docs/fulfillment/dev-seed.sql`.

Everything new is hidden unless the `fulfillment` feature flag is on. The flag row does not exist in production, so production behaviour is unchanged even if this code is deployed there.

**Dev Supabase (`zlljsdaxsggkasvympku`), writes:**

1. Applied `20261210100000_fulfillment_foundation` (four new tables, five new functions, one feature flag row, recorded in the migration history). No existing object changed.
2. Seed: `fulfillment` flag turned on; six entitlement rows on the synthetic clients Demo Construction Co and Sunshine Dental.
3. Three test runs inside transactions that were rolled back (the Phase 1 isolation test, and the security draft with its checks, twice). Verified nothing was left behind.

**Production Supabase:** not touched.

**Not done in Phase 1, and why:** see the `[~]` items in `PHASE-CHECKLIST.md`.

## 2026-12-10: Decisions recorded and production comparison

**Repository:** `AUDIT.md` (production comparison added to section 5; D1, D3, D5, D7 and blockers B1, B3 updated), `MIGRATIONS-PROPOSED.md` (2.5 unblocked), `registry-mapping.csv` and `source/build_mapping.py` (`Buyer Stage` is the canonical stage), `PHASE-CHECKLIST.md`. Documentation only.

**Production Supabase (`chikljxwgiskyjsnjelf`):** read-only catalog metadata queries, approved by Garrett under D3 and D7: table names, column definitions, policies, grants, triggers, scheduled jobs, migration versions, function definitions. No row data read. No writes, migrations, deployments or function calls.

**Dev Supabase (`zlljsdaxsggkasvympku`):** the same read-only queries, for comparison. No writes.

**Decisions recorded (Garrett, 2026-12-10):**

- D1: web designers do not get Fulfillment. Admin and FMM only.
- D3: approved as recommended. Read-only production check first (done), then a separate fix migration through Dev. The migration is not yet written and needs its own approval before it is applied.
- D5: the five buyer stages are fixed.
- D6: ClickUp destination to be determined.
- D7: approved (done).

## 2026-12-10: Phase 0 audit extended

**Repository:** `AUDIT.md` gained a reuse inventory, the confirmed module list, ClickUp integration architecture, MCP server evaluation, agent execution workflow, automation dependencies and cost estimates. `MIGRATIONS-PROPOSED.md` updated to match. Documentation only.

**Environments:** no access to Dev or production in this update.

**Decisions recorded (Garrett, 2026-12-10):**

- Seven modules, each independently enabled per client: Website Management, SEO Workbook, AEO Buyer Question Map, Business Authority Map, AI Visibility Tracking, Local SEO / Google Business Profile Management, Google Ads Management. AI Visibility can be sold standalone. Local SEO and Google Ads are accommodated now and built later.
- SpearlanceOS is the source of truth for client intelligence, fulfillment data, research, reporting and execution evidence. ClickUp becomes the primary task platform. No two-way synchronization.
- Store ClickUp workspace, folder, list and board identifiers per client. Tasks eventually opens the client's ClickUp board. Internal Tasks stay until the integration is validated and historical records are handled.
- Network-style visualizations plus searchable table views for the Buyer Question Map and the Business Authority Map.
- Agent-first: every new capability supports programmatic access. A dedicated MCP server is to be evaluated.
- Deterministic work by scripts and backend functions; agents for reasoning, creation, implementation and QA.
- Dev-first release, staff-only Phase 1, admin-controlled entitlements, O'Hanlon Construction as proposed pilot.

## 2026-12-09: Phase 0 audit

**Repository (branch `claude/adoring-fermi-qtfo7a`):** added `docs/fulfillment/` only.

- `GAMEPLAN.md`: the roadmap, as provided.
- `AUDIT.md`: repo-grounded audit and proposed implementation plan.
- `TASK-CONSUMERS.md`: inventory of everything that uses the internal task system.
- `MIGRATIONS-PROPOSED.md`: proposed migrations by phase. No SQL written.
- `registry-mapping.csv`: 513 registry fields mapped to target tables and columns.
- `source/registry-rc2.csv`, `source/module-extension-sandbox.csv`: read-only extracts of the Master Field Registry (candidate rc.2).
- `source/build_mapping.py`: script that generates the mapping from the extracts.
- `PHASE-CHECKLIST.md`, `CHANGELOG.md`.

**Application code:** none changed.

**Dev Supabase (`zlljsdaxsggkasvympku`):** read-only catalog queries (tables, columns, policies, functions, grants, cron, storage buckets, migration history). No writes, no migrations, no seeds, no function calls.

**Production Supabase (`chikljxwgiskyjsnjelf`):** not queried. The only contact was the project list returned by the Supabase connector.

**Google Drive / Sheets:** read only. **ClickUp:** read only. **Vercel:** not touched.

**Decisions recorded (handoff of 2026-12-09):**

1. Admin and FMM roles access Fulfillment for assigned clients. Only admins enable or disable modules.
2. Staff-only in Phase 1. Client and portal-only access denied, with the permission design leaving room for later client access.
3. Registry source of truth is the Google Drive registry and shared Skills folder.
4. Synthetic clients and users in Dev. No sensitive production records copied to Dev.
5. Viktor routine inventory required before any automation is duplicated or replaced.
6. Existing Tasks stay. Open ClickUp board link added inside Fulfillment once the mapping exists. No cutover until validated.
7. O'Hanlon Construction is the proposed pilot; a live pilot needs separate confirmation.
