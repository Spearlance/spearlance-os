# Phase 11 evidence: expert interviews, transcripts and the verified knowledge base (Dev only)

> No screenshots are kept in the repository.

Date: 2026-12-11. Environment: Dev Supabase `zlljsdaxsggkasvympku`.
Production: not contacted. No transcription or AI provider, email, SMS or ClickUp call. No routine, schedule, cron job or webhook started.
Synthetic data only. Design and rules: `docs/fulfillment/VERIFIED-EXPERTS.md` (Phase 11).

## What was built

| Piece | Where |
|---|---|
| Permission type `interview_recording`, bucket `expert-interviews`, `expert_interviews`, `expert_knowledge_items` (guard trigger, generated `is_usable`), `expert_pitches.knowledge_item_ids`, typed and portal functions, record types, audit no longer stores transcript or path | migration `20261213150000_fulfillment_expert_interviews` (+ down, + tests) |
| Seven MCP tools and six people-only operations; `save_pitch_draft` accepts `knowledge_item_ids` | `supabase/functions/_shared/fulfillment/opsInterviews.ts`, `opsPitches.ts`, `opsExperts.ts` (permission type), `core.ts` |
| Portal actions `list_knowledge`, `review_knowledge` | `supabase/functions/expert-portal/index.ts` |
| Staff expert panel as tabs, Interviews and Knowledge tabs, wider detail (`detailWidth` on the shared table), statements on the pitch panel | `src/components/fulfillment/authority/experts/*`, `pitches/PitchesView.tsx`, `shared/RecordTable.tsx`, `src/lib/fulfillment/interviews.ts`, `src/hooks/useInterviews.ts` |
| Expert "Your knowledge" tab (seventh tab), waiting card for both kinds | `src/components/expert-portal/Knowledge.tsx`, `Sections.tsx`, `src/pages/ExpertPortal.tsx`, `src/lib/expertPortal.ts` |
| Synthetic demo | `seed_interviews.sql` |

## What I found about the two questions asked

- **Recording permission.** The type `interview_recording` did not exist in `expert_permissions`. I added it as a superset of the list (the table check and the hard-coded list inside `fulfillment_record_expert_permission`, which I re-created from its latest definition), in the API enum and in the screen labels. It is required to store audio or video (begin and confirm), not for pasted notes or transcripts.
- **Founder-story transcription.** `supabase/functions/transcribe-story` downloads a file from a URL (refuses over 25 MB), sends it to OpenAI Whisper (`whisper-1`, `OPENAI_API_KEY`) and returns the text; `StoryModal.tsx` calls it. It could be reused for interviews (people-only operation, signed URL, then `fulfillment_set_interview_transcript` with source `transcribed`), but it is not wired up: see `VERIFIED-EXPERTS.md` for the open questions (25 MB against 500 MB, no authentication, consent and approval).

## Applied to Dev

- Migration `20261213150000_fulfillment_expert_interviews` applied and recorded in `supabase_migrations.schema_migrations` (re-recorded after fixes).
- Deployed to Dev only: `expert-portal`, `fulfillment-api`, `fulfillment-mcp`.
- Regenerated `src/integrations/supabase/types.ts` from Dev (additions only).
- Seed applied (idempotent). Final state: Sam Sample has 6 statements (2 usable, 2 waiting for him, 1 proposed, 1 he rejected), Alex Example 4 (2 usable, 1 proposed, 1 rejected by the team); each has one interview with a synthetic transcript of about 400 words and an active `interview_recording` permission; Sam's first awaiting pitch relies on one usable and one waiting statement.

## Checks run and results

| Check | Result |
|---|---|
| Database test `tests/20261213150000_fulfillment_expert_interviews.test.sql` (Dev, rolled back) | `all 205 checks passed` |
| Rollback `down/...interviews.down.sql` (`run_down_test.py`) | `all 13 checks passed` |
| Chain rollback (interviews, pitches, images, portal, expert records, in that order) | `down migration chain applied cleanly; all 6 checks passed` |
| Earlier database tests re-run | foundation 48, canonical data 37, work coordination 83, Phase 4 modules 79, access and lifecycle 93, manual edits 115, Local SEO and Google Ads 123, monitoring registry 100, verification rules 35, AI Visibility 68, expert records 130, expert portal 123, expert images 90, expert pitches 154 |
| Earlier rollback tests alone | Phase 8 (portal) 7 checks pass. Phase 7 fails alone, as documented. Phase 9 alone fails only because Dev holds a real photo file of Alex Example (the bucket is kept, never orphaned). Phase 10 alone is refused while Phase 11 is applied, by design: the chain is the supported path |
| HTTP tests `api_tests.py` (live over the deployed functions) | 163 of 163 (`api-results.json`) |
| Earlier HTTP suites re-run | Phase 10 122 of 122, Phase 9 77 of 77, Phase 8 93 of 93 |
| Frontend | full `npx vitest run` with dummy `VITE_SUPABASE_*`: 73 files, 1060 of 1060 passed, exit code 0 (it was 1025 of 1025 before this phase; the earlier run of this phase showed one expected failure, the six-tab test, which now expects seven) |
| `tsc --noEmit -p tsconfig.app.json` | 36 errors, none in a Fulfillment or expert file (baseline) |

Three earlier database tests were edited, each for a reason that is not a regression: the portal test now lists `waiting_pitches` and `waiting_knowledge` among the profile keys; the pitches test uses the new one-signature `fulfillment_save_pitch_draft(uuid,uuid,text,timestamptz,uuid[])`; the images test now counts rows of its own two clients (Dev holds a real photo of Alex Example that the old global count tripped over).

What the database test covers (205): privileges (closed tables, no API write, column grant that hides notes and storage path, portal functions `service_role` only, internal helpers executable by nobody, the bucket and the absence of a storage policy); interviews (create, patch, version conflict, roles, tenant isolation, module gating, anon, former and business entities); transcripts (empty, 500,000 and 500,001 characters, agents read only assigned clients, not copied to the audit log); recordings (refused without permission, for agents and for other clients, type and size limits, pending and stale paths, 90-day date and its move with the interview date, awaiting_transcription, listening link audited, purge only when expired and only by people, other clients untouched, transcript kept, removal, revoked permission); proposals (batch, dedupe by normalised hash, every skip reason, passage must be in the transcript, limits); the transition matrix for every role (an agent can never confirm, reject or ask; confirm, reject, ask, expert confirm, correct, reject, re-ask, edit clears both, sensitivity rules, never-use never usable, direct table writes refused for owner and API roles); pitches (statements linked, count of unverified, not blocked, one signature, old four-argument call still works, frozen once submitted); the portal (scope, no internal field, never-use and team-rejected hidden, other experts' statements and unknown ids are the same not-found, waiting counts add up, link revoked, flag off, module paused); record types and history; audit actor kinds; a scan of every secret the test produced.

What the HTTP test covers: the tool list (seven tools; the six people-only operations are not tools; no tool confirms anything), the agent recording an interview and transcript and every refusal around it, reading through the data API, proposals and their refusals, every path an agent might use to confirm (operation, MCP, direct table write, internal engine and portal functions with the agent's token and with the anon key), staff confirming and asking the expert, the expert's page over HTTP (transport, both factors, other experts and clients, unknown fields by name, 409 `changed`), the three expert decisions, usable only after both, edits clearing confirmations, a pitch relying on statements, the permission and recording path with a real signed upload to Storage, the private bucket, the one-time URL, the listening link, purge and removal deleting the stored file, flag off and module paused, a scan for secrets and paths, and full cleanup (rows, people, audit, stored files).

## Looked at in a browser

The Vite dev server ran on localhost (port 5189) against Dev with Playwright, at 1440 by 900 and 390 by 844, with the working Dev-only admin test login for the staff screens and the synthetic expert Sam Sample for the expert page (a password generated in memory and never printed). Staff: the expert panel tabs, an interview added with a pasted transcript, a statement proposed, confirmed and put to the expert, the edit warning, the Pitches tab. Expert: Overview waiting card, the seventh tab, one statement confirmed (typed name), one corrected, the reject step, and the tab strip. Several rounds of review-and-fix, all from looking at the screenshots: the group label repeated on every statement card (removed), the interview detail repeated its title and had two Close buttons (removed one), the seven expert tabs did not fit at the page width (tighter padding), a separator dot in the statement meta line (reworded), and a test-script problem that made the run look at a half-finished confirm. After the run Sam Sample's link was restored field by field to "setup required" with its original setup code, the test's sessions and hits were removed, the interview and statement the script created were removed, the audit log count matched its count before the run (592), the seeds were re-applied, `.env.local` and the Playwright files were deleted and the server stopped. Alex Example's link was not touched.

## Not done, and not proven

- The pitch panel's warning for unusable statements was proven by unit tests and by the API, not in a screenshot (the pitch row did not open in the last script run).
- After the final tab-strip padding change the expert page was not photographed again at 1440; the change was made after looking at the previous screenshot, where the seventh tab was clipped by a few pixels.
- The mobile staff screens were photographed up to the opened interview (the form and statement actions were driven on desktop only).
- The type of an uploaded recording is trusted from Storage and the announced type; the first bytes are not sniffed for audio.
- No production step of any kind; no Vercel deploy; no transcription provider; nothing scheduled.
