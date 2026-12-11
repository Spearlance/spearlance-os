# Who writes the seven SEO tables, and with which key

Purpose: let Viktor check his own configuration before the security fix goes to production. Nothing here assumes which key he uses.

Scope of this inventory: the Dev project (`zlljsdaxsggkasvympku`) and this repository, read-only, on 2026-12-10. Production was not inspected, so anything that exists only in production or outside both (for example a Viktor routine) is not listed.

## What the security fix changes for a writer

| Caller holds | Before | After |
|---|---|---|
| Service role key | Can write | Can write (unchanged) |
| Publishable / anon key only | Could read and write all seven tables | No access at all |
| A logged-in user's token | Could write all seven tables for any client | Read own clients only; write only where the table has its own per-client rule (see below) |

## The tables

| Table | Created by a repo migration | Rows in Dev | Per-client rules that remain for logged-in users |
|---|---|---|---|
| `website_pages` | Yes | 0 | Read |
| `page_audits` | No | 0 | Read |
| `serp_snapshots` | No | 0 | Read |
| `dataforseo_configs` | No | 0 | Read |
| `optimization_cycles` | No | 0 | Read |
| `optimization_recommendations` | No | 0 | Read, update |
| `client_service_locations` | No | 0 | Read, insert, update, delete |

For the six tables without a migration, "own clients" means the client is on the user's profile, or the user is an admin or FMM (those two roles see every client's rows in these six tables).

## Writers found

| Writer | Where the code lives | Requires a token to call | Checks who is calling | Database key it uses | Tables written |
|---|---|---|---|---|---|
| `optimization-crawl` | Deployed in Dev only, not in the repo | No | No | Service role (`SUPABASE_SERVICE_ROLE_KEY`) | `page_audits`, `optimization_recommendations`, `client_service_locations` (upsert) |
| `optimization-analyze` | Dev only | No | No | Service role | `optimization_cycles` (upsert, update), `optimization_recommendations` (insert) |
| `optimization-recommend` | Dev only | No | No | Service role | `optimization_recommendations` (insert), `optimization_cycles` (update) |
| `optimization-monitor` | Dev only | No | No | Service role | `optimization_recommendations` (update, insert) |
| `optimization-alerts` | Dev only | No | No | Service role | `optimization_recommendations` (insert) |
| `dataforseo-sync` | Dev only | No | No | Service role | `serp_snapshots` (upsert, update), `dataforseo_configs` (update) |
| `crawl-website-page` | Repo; not deployed in Dev | Yes (any logged-in user) | No check that the user may access the client | Service role | `website_pages` (upsert) |
| `scripts/import-data.mjs` | Repo; points at production | n/a | n/a | Service role, from the shell | Skips `website_pages`; would load the other six if matching CSV files are supplied |

`sos-tracker`, `analyze-page-content`, `match-avatar-to-content`, `blog-generate-article`, `blog-auto-research`, `chat-assistant` and the app itself only read these tables.

Also checked in Dev: no database function or view mentions the seven tables; the only trigger is the existing domain check on `website_pages`; none of the four scheduled jobs touches these tables or functions.

**Result for the fix:** every writer found uses the service role key, so none of them is affected. No writer belonging to Viktor was found in the repo or in Dev. If he writes these tables, his code and its key live somewhere this inventory could not see.

## Viktor's answer (2026-12-10, relayed by Garrett)

Checked by Viktor in production on 2026-12-09, read-only. Not independently verified from this repository.

- His database access is direct SQL through the Supabase connector, running as `postgres` with RLS bypass. It is not the publishable key, not a user login and not the service-role API key.
- His scheduled SEO routines make no Supabase writes to SEO data. Older SEO planning wrote to `tasks`. An older Pipedream connection that ran SQL is disabled.
- Two deployed SEO functions in production write with the service role key, have token checking off and contain no caller check. Their callers and schedule are unverified. (The table naming them did not survive the paste; names still to be recorded.)
- His connection can insert and update `seo_keywords`, `seo_reports`, `page_audits`, `blog_posts`, `tasks`, `task_assignees`.

**What this means for the security fix:** compatible. A `postgres` connection is not subject to policies, holds its own grants, and carries no API token, so the new profile trigger treats it as trusted. The fix renames nothing, changes no constraint and removes no grant from `postgres` or the service role. The "which key does Viktor use" prerequisite is answered.

**What it does not settle:**

1. Whether anything else in production writes the seven tables with the publishable key. Nothing found so far does. A read-only look at production's API logs for the seven tables would close this; it needs approval.
2. The unauthenticated service-key functions exist in production too (at least two). The fix does not touch them. Separate change.
3. Viktor's access bypasses every permission rule in the database, including the new Fulfillment ones. That is a standing privilege to decide on before agents get write paths in later phases, not something this fix changes.

## Questions for Viktor (as originally asked)

1. Do any of your routines write to these seven tables directly (REST API or SQL)? On which project, and with which key: service role, publishable/anon, or a user login?
2. Do you call `optimization-crawl`, `optimization-analyze`, `optimization-recommend`, `optimization-monitor`, `optimization-alerts` or `dataforseo-sync` over HTTP? On which project and schedule, and which `Authorization` / `apikey` header do you send?
3. If you do not, what runs them in production? Dev has no schedule for them.
4. Who creates the `dataforseo_configs` rows and the expansion-target rows in `client_service_locations`? No code in the platform inserts either.
5. Do you read these tables with a user login? Which role? Reads need admin, FMM or an assigned client.
6. Where is the source of the six `optimization-*` / `dataforseo-sync` functions kept? It is not in this repository.

### How to tell which key a routine uses

- In the Supabase dashboard, Project Settings, API keys: the publishable key starts with `sb_publishable_`; the secret key starts with `sb_secret_`.
- For the older JWT-style keys (start with `eyJ`), paste the middle section into a base64 decoder: it contains `"role":"anon"` or `"role":"service_role"`.
- A routine that sends a user's access token (obtained by signing in) is neither; it is governed by the per-client rules above.

Safe outcomes: service role key, or calls to the functions above. Needs a change before production: the publishable/anon key, or a user login that writes to anything other than `client_service_locations` and `optimization_recommendations`.

## Security concerns found while doing this (not fixed, not part of the approved change)

1. **Six functions run for anyone.** `optimization-crawl`, `-analyze`, `-recommend`, `-monitor`, `-alerts` and `dataforseo-sync` need no token and do no caller check in Dev, yet write with the service role key. Anyone who knows the URL can make them crawl client sites, write to six tables for every client, and spend DataforSEO and OpenRouter credit. Whether production is deployed the same way is not verified.
2. **`crawl-website-page` writes `website_pages` for any client** on behalf of any logged-in user. Only the domain check limits it.
3. **A Dev scheduled job calls production.** `check-trial-expirations-daily` in Dev posts to the production project every day with a key stored in the job definition. This breaks the "Dev never touches production" rule and predates this work. It was left untouched.
4. **Three functions are public in Dev but marked token-required in the repo** (`analyze-page-content`, `match-avatar-to-content`, `blog-generate-article`). `match-avatar-to-content` returns page and avatar content to anyone.
5. **The deployed functions do not match Dev's table columns** (for example `dataforseo-sync` writes `serp_snapshots` columns that do not exist in Dev), so they would fail if run in Dev. Production may differ.

## Not verified

Production schema, policies, schedules, data and function settings; whether the DataforSEO and OpenRouter secrets are set in Dev; function call logs; database webhooks outside the scheduled-job table.
