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

## Questions for Viktor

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
