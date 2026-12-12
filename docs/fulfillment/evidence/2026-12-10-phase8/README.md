# Phase 8 evidence: expert approvals link, password and profile, Step 3 of Verified Expert and Authority Building (Dev only)

> No screenshots are kept in the repository.

Date: 2026-12-10. Environment: Dev Supabase `zlljsdaxsggkasvympku`.
Production: not contacted. No external provider, email, SMS, ClickUp or Vercel call was made. No routine, schedule, cron job or webhook was started.
Synthetic data only. Design and threat model: `docs/fulfillment/VERIFIED-EXPERTS.md` (Expert approvals link).

## What was built

| Piece | Where |
|---|---|
| Closed tables `expert_portal_links`, `expert_portal_sessions`, `expert_portal_attempts`, `expert_portal_link_hits`; trigger that creates a link per expert; backfill; 10 public functions (service role only); 4 people functions; `fulfillment_audit()` learns actor kind `expert`; `fulfillment_expert_overview` gains `has_portal_link` and `portal_last_used_at` | migration `20261213110000_fulfillment_expert_portal` (+ down, + tests) |
| Public Edge Function (`verify_jwt = false` in `config.toml`, with comment) | `supabase/functions/expert-portal/index.ts` |
| Four people-only operations, not MCP tools: `get_expert_portal_link`, `regenerate_expert_portal_link`, `revoke_expert_portal_link`, `reset_expert_portal_password`; `list_experts` carries `has_portal_link` and `portal_last_used_at` | `supabase/functions/_shared/fulfillment/opsExperts.ts` |
| Public page at `/expert` (sign-in and setup, welcome flow, profile, credentials, memberships, profile links, read-only permissions and media features, empty Approvals) | `src/pages/ExpertPortal.tsx`, `src/lib/expertPortal.ts`, route in `src/App.tsx` |
| Staff "Approvals link" card | `src/components/fulfillment/authority/experts/ApprovalsLinkCard.tsx`, placed in `ExpertPanel.tsx` |
| History label for actor kind `expert` | `src/lib/fulfillment/edits.ts` |
| Response headers for `/expert` (no-referrer, noindex, no-store) | `vercel.json` |

## Applied to Dev

- Migration `20261213110000_fulfillment_expert_portal` applied and recorded in `supabase_migrations.schema_migrations`. The backfill created one link for each of the 5 experts that existed (the check "no expert without an active link" passes).
- Deployed to Dev only (`--project-ref zlljsdaxsggkasvympku`): `expert-portal` (new), `fulfillment-api`, `fulfillment-mcp`. `fulfillment-worker` unchanged.
- `fulfillment_experts` was already on in Dev. No other Dev data was changed; the Demo Construction Co seed was not touched.
- Regenerated `src/integrations/supabase/types.ts` from Dev (290 lines added, none removed).

## Checks run and results

| Check | Where it ran | Result |
|---|---|---|
| Database test (`tests/20261213110000_fulfillment_expert_portal.test.sql`) | Dev, rolled back | `TEST RESULT: all 123 checks passed; rolled back` |
| Rollback (`down/...down.sql`, test `tests/...down.test.sql`, runner `run_down_test.py`) | Dev, rolled back | `all 7 checks passed; rolled back` |
| Earlier database tests re-run after the migration | Dev, rolled back | foundation 48, canonical data 37, work coordination 83, Phase 4 modules 79, access and lifecycle 93, manual edits 115, Local SEO and Google Ads 123, monitoring registry 100, verification rules 35, AI Visibility 68, expert records 130, expert records rollback 13: all passed |
| HTTP tests (`api_tests.py`, `api-results.json`) over the deployed functions, with no Supabase key sent to the public function | Dev, live | 93 of 93 |
| Frontend: `pages/__tests__/ExpertPortal.test.tsx` 24, `components/fulfillment/__tests__/ApprovalsLinkCard.test.tsx` 11 | local | passed |
| Whole frontend suite, dummy `VITE_SUPABASE_*` values | local | 954 of 954 in 68 files, exit 0 |
| `tsc --noEmit -p tsconfig.app.json` | local | 36 errors, none in a Fulfillment or expert-portal file (the baseline) |

What the database test covers: closed tables (RLS, no policy, no grants for any API role, no audit trigger); public functions executable by service role only, internal helpers by nobody; auto-create, backfill, business to expert and back; token shape and hash; the token alone reveals nothing (check, no session, made-up session, every data action); setup code single use, any case and spaces; password rules; stored as bcrypt cost 12, never in the clear; sessions stored hashed, 12 hours, expiry, revoke, sign-out; a session of one link does not work on another; scope of what the profile returns; every write type (un-verifies verified records, self_reported, expert_portal, no creator, no verifier, normalization, limits, unknown fields, cross-expert and cross-client edits get the same not_found and change nothing); onboarding submit moves only invited to intake_received; audit rows with actor kind `expert` and no user id; a person's write is still audited as before and the marker does not leak; lockout after 5, unlock after the window, old failures not counted, wrong setup codes lock too; rate limits 120 and 30 and rolling; former expert, paused module, ended or not-yet-started effective dates, flag off all identical to an unknown token; who can read the link (admin, FMM of the client; not another FMM, client user, web designer, anon; AGENT refused for get, regenerate, revoke and reset; agent cannot read any closed table, the audit log, or reach any secret in the overview or history); reset, regenerate and revoke; a scan of every secret the test produced against the audit log, the overview, the history and every public answer.

What the HTTP tests cover (beyond the above, over the real functions): transport (no header, malformed token, token in query string, in another header and in the body are all refused and never echoed; OPTIONS and GET; non-JSON; unknown action), the two factors, validation errors with field names only, cross-record edit as a generic 404, lockout over HTTP, reset, regenerate and revoke with the old token, session and password dead, the 121st read and 31st write as 429, flag off, module paused and expert inactive as the generic 404, agent refused all four operations (and the four are not MCP tools), agent `list_experts` and `get_expert` carry no secret, a scan of every public response and of the audit log for every secret the run held, and a final check that nothing is left behind (no client, person, expert, link or audit row, and the flag is back on).

## Analytics and global scripts found

`index.html` loads fonts, a favicon and `/src/main.tsx` only. `main.tsx` renders the app. The app loads no PostHog, Clarity, GA, Sentry or other tracker on any route; PostHog, Clarity and GA appear in the code only as client-facing features (settings, reports). The only global code that runs on every route is `FeatureFlagProvider` (reads `feature_flags`, subscribes to changes) and `CalProvider` (reads the signed-in user; with no session it does nothing). Neither reads the URL fragment, and a fragment is never sent to a server. The public page does not import the app's Supabase client, adds `no-referrer` and `noindex` while mounted, stores nothing, and `vercel.json` sets `Referrer-Policy: no-referrer`, `X-Robots-Tag` and `Cache-Control: no-store` for `/expert`. No change to global analytics was needed.

## Defects found by these checks

| Defect | Status |
|---|---|
| `array || 'text'` in the portal functions failed to cast (the first database test run) | Fixed with `array_append`; covered |
| The failed-attempt window and the lock used `now()`, which is fixed inside one transaction, so failures never counted in the same transaction | Attempts and resets now use `clock_timestamp()`; covered |
| `fields` in a 400 came back in code order | Sorted and de-duplicated in the database; covered |
| The first HTTP script hid a crash behind a pass count | It now records a crash as a failed check |
| The profile form remounted after saving, which hid "Saved." | Removed the remount key; covered by a test |

## Where the build went beyond the brief

| Addition | Why |
|---|---|
| Password, setup code, sessions and lockout (the coordinator's second brief) | Product owner decision: the page is password protected and doubles as the onboarding form |
| `reset_expert_portal_password` operation | Staff need to clear a password without replacing the link |
| Token and setup code wiped when a link is revoked | Less secret kept |
| SHA-256 before bcrypt | bcrypt ignores everything after 72 bytes |
| CORS is `*`, like every other function in the repository | The caller is identified by headers only (no cookies), so an origin allow-list would protect nothing; stated in the function's comment |

## Not done, and not proven

- The page and the staff card were checked with unit tests on mock responses and the page's backend with HTTP tests. They were not opened in a browser against Dev (no dev server was started, by instruction), so layout and mobile appearance are unchecked.
- `vercel.json` was changed but nothing was deployed to Vercel.
- No timing measurement was made of the equal-work sign-in path; it is built (one bcrypt run either way) but not measured.
- Delivery of the link and setup code (email, SMS), pitches and the approvals list, Featured.com, interviews, knowledge items, reporting: out of scope.
- Production: nothing was applied or deployed. The migration, the three functions, the `vercel.json` change and the flag need separate approval there.

## Left in Dev

- Migration `20261213110000`; 5 live links (one per existing expert, each with a setup code and no password) created by the backfill.
- `expert-portal`, `fulfillment-api` and `fulfillment-mcp` deployed.
- The database tests roll back and leave nothing; the HTTP test created and removed its own synthetic clients and people ("zz p8 ..") and its audit rows (its last check confirms none are left).
