# Phase 9 evidence: expert page redesign with tabs, and photo upload (Dev only)

> No screenshots are kept in the repository.

Date: 2026-12-10. Environment: Dev Supabase `zlljsdaxsggkasvympku`.
Production: not contacted. No external provider, email, SMS, ClickUp or Vercel call. No routine, schedule, cron job or webhook started.
Synthetic data only. Design and threat model: `docs/fulfillment/VERIFIED-EXPERTS.md` (Expert photos and the redesigned page).

## What was built

| Piece | Where |
|---|---|
| Private bucket `expert-media`, table `authority_expert_images`, five portal functions (service role only), people function `fulfillment_remove_expert_image`, record type `expert_image`, supersets of `ff_portal_profile` and `fulfillment_expert_overview` | migration `20261213130000_fulfillment_expert_images` (+ down, + tests) |
| Edge Function actions `begin_image_upload`, `confirm_image_upload` (checks the stored object's size and magic bytes), `update_image`, `remove_image`; `get_profile` with signed image URLs | `supabase/functions/expert-portal/index.ts` |
| Signed image URLs for staff and agents in `get_expert`; people-only `remove_expert_image` (not an MCP tool) | `supabase/functions/_shared/fulfillment/opsExperts.ts` |
| Redesigned page: sign-in and setup, header band, six tabs, guided first visit | `src/pages/ExpertPortal.tsx`, `src/components/expert-portal/*` |
| Browser-side photo check, canvas re-encode (EXIF dropped), signed-URL upload | `src/lib/expertPortalImages.ts` |
| Checklist and progress | `src/lib/expertPortalProgress.ts` |
| Staff Photos section with verification and people-only Remove | `src/components/fulfillment/authority/experts/ExpertPhotos.tsx` |

## Applied to Dev

- Migration `20261213130000_fulfillment_expert_images` applied and recorded in `supabase_migrations.schema_migrations`.
- Deployed to Dev only: `expert-portal`, `fulfillment-api`, `fulfillment-mcp`.
- Regenerated `src/integrations/supabase/types.ts` from Dev (136 lines added, none removed).

## Checks run and results

| Check | Result |
|---|---|
| Database test `tests/20261213130000_fulfillment_expert_images.test.sql` (Dev, rolled back) | `all 90 checks passed` |
| Rollback `down/...images.down.sql` (`run_down_test.py`) | `all 9 checks passed` |
| Chain rollback (images, portal, expert records) | `down migration applied cleanly; all 13 checks passed` |
| Earlier database tests re-run | foundation 48, canonical data 37, work coordination 83, Phase 4 modules 79, access and lifecycle 93, manual edits 115, Local SEO and Google Ads 123, monitoring registry 100, verification rules 35, AI Visibility 68, expert records 130, expert portal 123 (see below), rollbacks 7 and 9 |
| HTTP tests `api_tests.py` (real uploads through signed URLs to Dev storage) | 77 of 77 |
| Phase 8 HTTP tests re-run against the new deployment | 93 of 93 |
| Frontend | full suite 990 of 990 in 69 files; `tsc --noEmit -p tsconfig.app.json`: 36 errors, none in a Fulfillment or expert file (baseline) |

Two changes to the Phase 8 database test were needed and are in the commit: the profile now has an `images` section, and the "no password yet" check was loosened to "no password hash without a set date", because Dev now holds a link whose expert already chose a password (Alex Example, set before this step). Before that change the check failed on that seeded row, not on anything built here.

What the HTTP test covers: transport and validation of the begin action (no session, no token, wrong session, disallowed types, oversize, unknown fields; nothing created by a refusal); a real upload to the signed URL, confirm, a working signed read URL that returns the uploaded bytes, no path or bucket name outside signed URLs, one-time upload URL; refusals with deletion of the stored object (text as PNG, JPEG as PNG, SVG with a script, GIF content type refused by Storage, a file over 10 MB); one main photo, JPEG and WebP accepted; caption, alt text, make main, limits; another expert (same client) and another client's expert get the generic 404 for update, remove and confirm; soft delete with the stored file deleted; the 20-photo cap and the 20-uploads-per-hour cap; staff and agent reads (signed URLs, no path), agent refused remove and verify, FMM of another client refused, FMM removes and verifies, `remove_expert_image` not an MCP tool; flag off and module paused; no secret in any public response or the audit log; cleanup of rows and stored files.

## Looked at in a browser

The Vite dev server ran once on localhost (port 5188) against Dev, with a Playwright script run twice per viewport (1440 by 900 and 390 by 844), and was stopped afterwards. The synthetic expert Sam Sample was driven through: set password, the guided first visit, all six tabs (with content and with empty states), main photo upload, two more photos (one 3200 by 2400, downscaled), a wrong file type, an 11 MB file, caption edit, make main, remove, an edit dialog, an add dialog, sign out, sign in with a wrong password and the lockout state. Afterwards Sam Sample's link was returned to "setup required" (staff reset function, original setup code and counters restored), the test images and stored files were removed, the audit rows of the test were removed, and the audit log count matched its count before the run. The test did not save any text profile (saves were answered locally by the script, so no text, verification or onboarding stage of Sam Sample changed). `.env.local` was copied in for the run and deleted.

## Not done, and not proven

- No staff upload of photos (staff see, verify and remove).
- No image moderation or content scanning beyond staff review; EXIF removal is done in the browser.
- No scheduled sweep for orphaned objects (cleanup happens at the next upload, by design: no cron).
- Nothing was applied or deployed to production or Vercel.
- Contrast was checked by choosing AA-passing colours and by looking at the screenshots, not with an automated audit.
