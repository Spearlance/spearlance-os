# Security fix

**Status: applied to Dev and to production on 2026-12-10, both approved by Garrett.**

- Migration: `supabase/migrations/20261210120000_security_hardening.sql`
- Rollback: `supabase/migrations/down/20261210120000_security_hardening.down.sql`
- Dev results: `evidence/2026-12-10-permissions/README.md`. Writer inventory: `SEO-TABLE-WRITERS.md`.

## Production release, 2026-12-10

Read-only checks first:

- Production's sign-up trigger, helper functions and the policies on all ten affected tables were identical to Dev's before the fix.
- API logs for three sampled days (about 7,500 requests): none to the seven tables.
- Roles: 4 admins, 6 FMMs, 4 web designers, 20 client users. Every admin profile has an admin role row. Six users carry an extra, stale `client` row in `user_roles` (three admins, three FMMs); harmless, not changed.
- All 82 production functions scanned for other user-creation paths. Only `create-user` and `invite-team-member` pass a role. Production's `invite-team-member` matched the repo exactly.

Then, in order:

1. Deployed `create-user` and `invite-team-member` (version 12 to 13) with the role also passed as app metadata.
2. Applied the migration in one transaction that also ran these checks and would have rolled everything back on any failure: a new user whose sign-up data says `admin` becomes `client`; a server-created user with app-metadata `fmm` becomes `fmm`; a logged-in user cannot change their own role or clients, and can still edit their name; the service key can still change a role. The two check users were removed inside the same transaction.
3. Confirmed afterwards: trigger present, the seven policies limited to the service role, anonymous access removed, 34 profiles as before, no test users left.

Not verified in production:

- Neither function was called after deployment (that would create a real user and send a real email). The first real invite or user creation is the live test; if it fails, redeploy the previous version from git commit `427f56d`.
- Production's previous `create-user` source could not be read (platform error "deployment is missing metadata"); it is presumed equal to the repo, as Dev's copy of it was.
- Six production-only functions could not be read for the same reason: `sign-deal`, `send-deal`, `create-checkout`, `select-option`, `log-view`, `signed-pdf-url`. If any of them creates a user and relied on sign-up metadata for a non-client role, that user now gets `client`; an admin can correct it.
- No browser test against production.

## What it closes

| ID | Gap | Present in prod | Fix |
|---|---|---|---|
| S9 (new) | **Anyone can sign up as an admin.** The new-user trigger takes the role from sign-up metadata, which the browser controls. `Auth.tsx` sends `role: 'client'`, but a caller can send `role: 'admin'` | Trigger definition not yet compared in prod; the sign-up page and both user-creation functions are the same code | Role is read from app metadata only, which needs the service key. Sign-up always yields `client` |
| S3 | A logged-in user can update their own `role` and `associated_client_ids` | Yes (structure confirmed) | Trigger on `profiles`: only an admin or server-side code changes a role or assigns a client. Staff can still remove a member from a client they manage. Nobody edits their own |
| S1 | Seven tables readable and writable by every caller: `website_pages`, `page_audits`, `serp_snapshots`, `client_service_locations`, `dataforseo_configs`, `optimization_cycles`, `optimization_recommendations` | Yes | The open policy is limited to the service role. Existing per-client read policies stay |
| S4 (part) | `website_page_assets` open to any logged-in user | Yes | Scoped to the client that owns the build page |
| S2 (part) | Anonymous grants | Yes | Removed on the eight tables above; write grants removed on `profiles` and `user_roles` |

S9 was found while drafting. It is the most serious of the five, because it needs no account.

## Before applying

Two things must be true, or the migration breaks something that works today.

1. **The two user-creation Edge Functions must pass the role as app metadata first.** `create-user` and `invite-team-member` create staff and team users with `user_metadata: { name, role }`. After the migration that role is ignored, so every new user would become `client`. The change is one line in each (`app_metadata: { role }` added beside `user_metadata`). It is backward compatible, so the order is: deploy the two functions, then apply the migration. Both edits are made and deployed to Dev (version 12 of each).
2. **Nothing may be writing to the seven tables with the public key.** Six of them (`page_audits`, `serp_snapshots`, `client_service_locations`, `dataforseo_configs`, `optimization_cycles`, `optimization_recommendations`) are not referenced anywhere in this repository and have no migration, so something outside the repo created and fills them. If that writer (a Viktor routine or a script) uses the public key instead of the service key, it will start failing. Garrett or Viktor needs to confirm which key it uses. `website_pages` is written only by Edge Functions that use the service key, which keeps working.

## Behaviour changes for real users

| Who | Before | After |
|---|---|---|
| Public sign-up | Gets whatever role the request asks for | Always `client` |
| Any user editing their own profile (name, avatar, calendar) | Works | Works |
| User changing own role or clients | Allowed | Refused |
| Admin editing users and client assignments | Works | Works |
| Staff or primary contact removing a team member from a client they manage | Works | Works |
| Staff (non-admin) adding a client to a user directly | Allowed by the database | Refused. The invite flow uses the service key and is unaffected |
| Client user writing to `website_pages` or the six SEO tables | Allowed for any client | Refused |
| Logged-in user reading another client's page-asset links | Allowed | Refused |

## Not covered, on purpose

- **A full removal of anonymous grants.** `anon` holds grants on every table. Removing them all is right, but public pages (shared assets, shared reports, sign-up, website event tracking) need an inventory first. Separate change.
- **Open insert policies** on `clarity_daily_pages`, `clarity_daily_sources`, `conversion_events`, `web_events`, `task_recurrence_history`. Some are probably deliberate public ingestion. Needs the same inventory.
- **Existing damage.** The fix prevents future self-promotion. It cannot tell whether someone already did it. After applying, run: `select p.id, p.role, ur.role from profiles p left join user_roles ur on ur.user_id = p.id where p.role is distinct from ur.role or p.role in ('admin','fmm');` and review the list by eye.
- S5 to S8 (secrets in table columns, two Edge Functions without access checks, two open email functions).

## Checks that passed in the dry run

Sign-up role (5): app-metadata role honoured for admin and fmm; user-metadata `admin` yields `client` in both role stores; unknown role yields `client`.
Profiles (8): no self-promotion; no self-assignment; own name still editable; cannot promote others; staff cannot assign a client; staff can remove a member from a managed client; staff cannot change own assignments; admin can change both.
Open tables (5): client user reads only own client's pages; cannot insert, update or delete pages; sees no other client's page assets.
Anonymous (3): cannot read pages, write `page_audits`, or update profiles.
Service key (2): still writes pages and changes roles.
