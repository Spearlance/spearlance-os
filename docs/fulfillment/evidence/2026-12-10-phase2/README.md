# Phase 2 evidence: canonical data and first vertical slice

> Screenshots named in this file are stored in Google Drive, not in the repository. See [`../SCREENSHOTS.md`](../SCREENSHOTS.md).

Date: 2026-12-10. Environment: Dev only (`zlljsdaxsggkasvympku`). Production was not contacted.
All data is synthetic (Demo Construction Co; one question on Sunshine Dental to detect leaks).

## What was built

| Part | Where |
|---|---|
| Data migration (pages, services, service areas, buyer questions, evidence, evaluations, typed relations, access rules) | `supabase/migrations/20261210140000_fulfillment_canonical_data.sql`, with rollback in `down/` and test in `tests/` |
| Synthetic data | `supabase/seeds/fulfillment_phase2_synthetic.sql` |
| Service layer (all rules in one file; caller's own token; no service role key) | `supabase/functions/_shared/fulfillment/core.ts` |
| HTTP API | `supabase/functions/fulfillment-api` |
| Read-only MCP endpoint (4 tools) | `supabase/functions/fulfillment-mcp` |
| Buyer Question Map screen (map + table + detail from one query) | `src/components/fulfillment/buyer-questions/`, `src/hooks/useBuyerQuestionMap.ts`, `src/lib/fulfillment/buyerQuestionMap.ts` |

## Results

| Check | Result |
|---|---|
| Database isolation and uniqueness test, run as each role through row-level security, rolled back | 37 of 37 passed (run twice: before and after the access-rule speed fix) |
| API and MCP access tests, AEO active (`api_tests.py all normal`) | 92 of 92 passed (`api-results-normal.json`) |
| Same with AEO paused on the test client | 63 of 64 (`api-results-aeo-paused.json`). The one miss was a test that expected "bad cursor" on an operation that, correctly, answered "module disabled" first. The test now uses another operation; it was not re-run in paused mode |
| Unit tests | 315 passed (281 before; 34 new) |
| Typecheck | 36 errors, same as before this phase; none in new files |
| Browser, signed in as the synthetic account manager | Screenshots `01` to `07` |

### Access cases covered (API and MCP)

- **Unauthorized:** no token, the public key used as a token, a tampered token: refused (401).
- **Wrong role:** web designer and client user, both assigned to the client: refused on every operation, and cannot list MCP tools.
- **Cross-client:** account manager asking for a client they are not assigned to: `FORBIDDEN`, no data. A client that does not exist gets the identical answer. Filtering by another client's record id returns nothing.
- **Disabled module:** `MODULE_DISABLED` with no data, for an admin on a client without AEO (a question row exists there) and for the account manager when AEO is paused. Pages stay listable under SEO, with buyer-question links withheld.
- **No generic access:** unknown operations (`update_record`, `sql`), unknown fields, bad ids, oversized limits, and filter syntax in search text are all refused or treated as plain text. MCP offers no resources, prompts or write tools.

### Synthetic test from the game plan

- **One page, many views, no copies:** the roof replacement page is one row. It is returned once by `list_website_pages`, carrying its service, its market and four buyer questions; the database test renames it once and reads the new title through both questions, the service, the market and the service's target page.
- **Unknown is not a gap:** 5 questions have no evaluation and read "Not evaluated" (`coverage_state: unknown`, `confirmed_gap: false`); 3 were evaluated as unanswered and read "Unanswered" (`confirmed_gap: true`). The screen counts them separately and says so.
- **History kept:** the cost question has an older "unanswered" evaluation and a newer "adequate" one; the current state shows the newer, and both rows remain.

### Speed

| Measure | Result |
|---|---|
| Database: 2,000 questions with current state, as an account manager through row-level security | 1,362 ms before the fix, 12 ms after |
| Database: first page of 50, sorted | 14 ms |
| Database: 3,992 question-to-page links | 2.5 ms |
| API call, measured from the test container (16 questions) | about 0.9 s median |
| Screen model: build, filter and sort 500 questions (unit test) | under 200 ms |

The fix: access rules were checking permission once per row. They now work out the caller's permitted clients once per query. The permission rule itself is unchanged and still lives in one function.

## Not verified, and known limits

- **API response time (about 0.9 s)** is mostly several permission round trips in sequence, plus this container's network path. Not optimised. One database function per operation would cut it.
- **500 questions in a real browser** was not exercised (Dev holds 16). No list virtualisation.
- **Market, evidence and stage filters** on the screen are covered by unit tests, not clicked in the browser.
- **Edge Functions were not type-checked locally** (no Deno here). They were deployed to Dev and exercised by the tests above.
- **No real MCP client was connected** (Claude, ChatGPT or Viktor). The endpoint was tested by sending protocol messages directly.
- **Agent sign-in is not designed yet.** Tests used a staff user's one-hour session token. Long-lived, revocable agent credentials are still open.
- **No rate limiting and no per-request access log** on the API yet.
- **No write paths.** Staff and agents can read only; data was loaded by seed script.
- **AI Visibility tables (migration 2.9)** were deferred to that module's build.
- **Vercel Preview** was not checked.
- **Phase 1 isolation test** had its fixture updated for the security fix (roles now come from app metadata) and was not re-run.
- The connector line on the map can pass near the "Not staged" heading.

## Test accounts in Dev

Kept: the synthetic account manager and web designer from Phase 1. A synthetic admin and client user were created for these tests and deleted afterwards. No passwords are stored in the repository.
