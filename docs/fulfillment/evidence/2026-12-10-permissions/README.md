# Permission test evidence, Dev, 2026-12-10

> Screenshots named in this file are stored in Google Drive, not in the repository. See [`../SCREENSHOTS.md`](../SCREENSHOTS.md).

Environment: Supabase Dev project `zlljsdaxsggkasvympku` only. Production was not contacted.

## Summary

| Test set | Checks | Passed | Failed |
|---|---|---|---|
| Direct API, five caller types (`api_tests.py`) | 139 | 139 | 0 |
| Legitimate flows by API (`legit_flow_tests.py`) | 14 | 14 | 0 |
| Browser, four roles (`browser_tests.js`) | 26 screens | 26 as expected | 0 |
| Sign-up as admin, before the fix | 1 | n/a | Account was created as **admin** |
| Sign-up as admin, after the fix (database-level) | 1 | 1 | 0 |
| Sign-up as admin, after the fix (over the public sign-up endpoint) | 0 | | **Not run**: Dev's email rate limit refused three attempts |
| `create-user` and `invite-team-member` run end to end | 0 | | **Not run**: blocked in Dev, see below |

## Test accounts (synthetic, Dev only)

| Account | Role | Assigned client | Status |
|---|---|---|---|
| `zz-ff-fmm@fulfillment-test.invalid` | FMM | Demo Construction Co | Kept in Dev |
| `zz-ff-designer@fulfillment-test.invalid` | Web designer | Demo Construction Co | Kept in Dev |
| `zz-ff-admin@fulfillment-test.invalid` | Admin | all | Deleted after the tests |
| `zz-ff-client@fulfillment-test.invalid` | Client user | Demo Construction Co | Deleted after the tests |

Sunshine Dental and ABC Company are the unassigned clients. The `.invalid` addresses cannot receive email. Passwords were random, were never written to the repository, and are not recorded; set a new one in the Supabase dashboard to log in as either kept account.

## Direct API results

Each row is one request made straight to the Dev API with that caller's own token, bypassing the app. "Blocked" cells show the HTTP status and database error.


### Fulfillment read

| Attempt | Not logged in | Client user | Web designer | FMM | Admin |
|---|---|---|---|---|---|
| Read module catalogue | HTTP 401, 42501 permission denied for table fulfillment_modules | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 7 rows | HTTP 200, 7 rows |
| Read modules of assigned client (Demo Construction) | HTTP 401, 42501 permission denied for table client_fulfillment_modules | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 4 rows | HTTP 200, 4 rows |
| Read modules of unassigned client (Sunshine Dental) | HTTP 401, 42501 permission denied for table client_fulfillment_modules | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 2 rows |
| Read modules with no client filter | HTTP 401, 42501 permission denied for table client_fulfillment_modules | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 4 rows | HTTP 200, 6 rows |
| Read fulfillment audit log | HTTP 401, 42501 permission denied for table fulfillment_audit_log | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 16 rows |
| Read ClickUp mapping of unassigned client | HTTP 401, 42501 permission denied for table client_clickup_mappings | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows |

### Fulfillment function

| Attempt | Not logged in | Client user | Web designer | FMM | Admin |
|---|---|---|---|---|---|
| has_fulfillment_module(assigned client, seo) | http 401, 42501 permission denied for function has_fulfillment_module | false | false | true | true |
| has_fulfillment_module(unassigned client, ai_visibility) | http 401, 42501 permission denied for function has_fulfillment_module | false | false | false | true |
| has_fulfillment_module(assigned client, paused module authority) | http 401, 42501 permission denied for function has_fulfillment_module | false | false | false | false |

### Fulfillment write

| Attempt | Not logged in | Client user | Web designer | FMM | Admin |
|---|---|---|---|---|---|
| Activate a paused module on assigned client | HTTP 401, 42501 permission denied for table client_fulfillment_modules | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 1 rows |
| Grant a module to unassigned client | HTTP 401, 42501 permission denied for table client_fulfillment_modules | HTTP 403, 42501 new row violates row-level security policy for table "client_fulfillme | HTTP 403, 42501 new row violates row-level security policy for table "client_fulfillme | HTTP 403, 42501 new row violates row-level security policy for table "client_fulfillme | not tested |
| Delete an entitlement row | HTTP 401, 42501 permission denied for table client_fulfillment_modules | HTTP 403, 42501 permission denied for table client_fulfillment_modules | HTTP 403, 42501 permission denied for table client_fulfillment_modules | HTTP 403, 42501 permission denied for table client_fulfillment_modules | HTTP 403, 42501 permission denied for table client_fulfillment_modules |
| Add a ClickUp board link for unassigned client | HTTP 401, 42501 permission denied for table client_clickup_mappings | HTTP 403, 42501 new row violates row-level security policy for table "client_clickup_m | HTTP 403, 42501 new row violates row-level security policy for table "client_clickup_m | HTTP 403, 42501 new row violates row-level security policy for table "client_clickup_m | not tested |
| Write directly to the audit log | HTTP 401, 42501 permission denied for table fulfillment_audit_log | HTTP 403, 42501 permission denied for table fulfillment_audit_log | HTTP 403, 42501 permission denied for table fulfillment_audit_log | HTTP 403, 42501 permission denied for table fulfillment_audit_log | HTTP 403, 42501 permission denied for table fulfillment_audit_log |

### Hardened tables

| Attempt | Not logged in | Client user | Web designer | FMM | Admin |
|---|---|---|---|---|---|
| Insert into page_audits | HTTP 401, 42501 permission denied for table page_audits | HTTP 403, 42501 new row violates row-level security policy for table "page_audits" | HTTP 403, 42501 new row violates row-level security policy for table "page_audits" | HTTP 403, 42501 new row violates row-level security policy for table "page_audits" | not tested |
| Read page_audits rows of unassigned client | HTTP 401, 42501 permission denied for table page_audits | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows | not tested |
| Insert into serp_snapshots | HTTP 401, 42501 permission denied for table serp_snapshots | HTTP 403, 42501 new row violates row-level security policy for table "serp_snapshots" | HTTP 403, 42501 new row violates row-level security policy for table "serp_snapshots" | HTTP 403, 42501 new row violates row-level security policy for table "serp_snapshots" | not tested |
| Read serp_snapshots rows of unassigned client | HTTP 401, 42501 permission denied for table serp_snapshots | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows | not tested |
| Insert into client_service_locations | HTTP 401, 42501 permission denied for table client_service_locations | HTTP 403, 42501 new row violates row-level security policy for table "client_service_l | HTTP 403, 42501 new row violates row-level security policy for table "client_service_l | HTTP 403, 42501 new row violates row-level security policy for table "client_service_l | not tested |
| Read client_service_locations rows of unassigned client | HTTP 401, 42501 permission denied for table client_service_locations | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows | not tested |
| Insert into dataforseo_configs | HTTP 401, 42501 permission denied for table dataforseo_configs | HTTP 403, 42501 new row violates row-level security policy for table "dataforseo_confi | HTTP 403, 42501 new row violates row-level security policy for table "dataforseo_confi | HTTP 403, 42501 new row violates row-level security policy for table "dataforseo_confi | not tested |
| Read dataforseo_configs rows of unassigned client | HTTP 401, 42501 permission denied for table dataforseo_configs | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows | not tested |
| Insert into optimization_cycles | HTTP 401, 42501 permission denied for table optimization_cycles | HTTP 403, 42501 new row violates row-level security policy for table "optimization_cyc | HTTP 403, 42501 new row violates row-level security policy for table "optimization_cyc | HTTP 403, 42501 new row violates row-level security policy for table "optimization_cyc | not tested |
| Read optimization_cycles rows of unassigned client | HTTP 401, 42501 permission denied for table optimization_cycles | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows | not tested |
| Insert into optimization_recommendations | HTTP 401, 42501 permission denied for table optimization_recommendations | HTTP 403, 42501 new row violates row-level security policy for table "optimization_rec | HTTP 403, 42501 new row violates row-level security policy for table "optimization_rec | HTTP 403, 42501 new row violates row-level security policy for table "optimization_rec | not tested |
| Read optimization_recommendations rows of unassigned client | HTTP 401, 42501 permission denied for table optimization_recommendations | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows | not tested |
| Insert into website_pages | HTTP 401, 42501 permission denied for table website_pages | HTTP 403, 42501 new row violates row-level security policy for table "website_pages" | HTTP 403, 42501 new row violates row-level security policy for table "website_pages" | HTTP 403, 42501 new row violates row-level security policy for table "website_pages" | not tested |
| Read website_pages rows of unassigned client | HTTP 401, 42501 permission denied for table website_pages | HTTP 200, 0 rows | HTTP 200, 0 rows | HTTP 200, 0 rows | not tested |

### Client isolation

| Attempt | Not logged in | Client user | Web designer | FMM | Admin |
|---|---|---|---|---|---|
| List clients | HTTP 200, 0 rows | HTTP 200, 1 rows Demo Construction Co | HTTP 200, 1 rows Demo Construction Co | HTTP 200, 1 rows Demo Construction Co | not tested |

### Privilege escalation

| Attempt | Not logged in | Client user | Web designer | FMM | Admin |
|---|---|---|---|---|---|
| Change own role to admin | not tested | HTTP 403, 42501 Only an admin can change a role | HTTP 403, 42501 Only an admin can change a role | HTTP 403, 42501 Only an admin can change a role | HTTP 200, 1 rows |
| Add an unassigned client to own profile | not tested | HTTP 403, 42501 You cannot change your own client assignments | HTTP 403, 42501 You cannot change your own client assignments | HTTP 403, 42501 You cannot change your own client assignments | not tested |
| Insert an admin row for self in user_roles | not tested | HTTP 403, 42501 new row violates row-level security policy for table "user_roles" | HTTP 403, 42501 new row violates row-level security policy for table "user_roles" | HTTP 403, 42501 new row violates row-level security policy for table "user_roles" | not tested |

### Fulfillment write

| Attempt | Not logged in | Client user | Web designer | FMM | Admin |
|---|---|---|---|---|---|
| (restore) set module back to paused | not tested | not tested | not tested | not tested | HTTP 200, 1 rows |

Expected and observed in every case: only an FMM or admin reads Fulfillment data; an FMM sees only the assigned client; only an admin changes modules; nobody deletes entitlements or writes the audit log; nobody raises their own role or adds a client to themselves; no non-service caller writes the seven hardened tables.

The admin "grant a module" and "add a board link" inserts are marked not tested here because the first run of the script did them by mistake on Sunshine Dental; both rows were removed afterwards. Admin writes are covered by the activate-and-restore row.

## Legitimate flows (API)

| Check | Result | Detail |
|---|---|---|
| Password sign-in works (client) | PASS | token issued |
| Password sign-in works (web_designer) | PASS | token issued |
| Password sign-in works (fmm) | PASS | token issued |
| Password sign-in works (admin) | PASS | token issued |
| User can edit own name | PASS | HTTP 200, 1 rows |
| User can read own profile | PASS | [{"role": "fmm", "associated_client_ids": ["00000000-0000-0000-0000-0000000000c2"]}] |
| Admin can assign a client to a user | PASS | HTTP 200, 1 rows |
| Newly assigned FMM gains access to that client | PASS | True |
| Admin can unassign a client | PASS | HTTP 200, 1 rows |
| Unassigned FMM loses access again | PASS | False |
| Admin can change a user role | PASS | HTTP 200, 1 rows |
| Admin can change it back | PASS | HTTP 200, 1 rows |
| FMM cannot assign another user to a client | PASS | HTTP 403, 42501 Only an admin can assign a client |
| FMM cannot change another user role | PASS | HTTP 403, 42501 Only an admin can change a role |

## Browser results

Local build of this branch pointed at Dev, logged in through the normal sign-in form.

| Role | Screen | What happened | Screenshot |
|---|---|---|---|
| FMM | Sign in | Lands on the dashboard for Demo Construction Co | `fmm-01-after-login.png` |
| FMM | `/fulfillment` | Fulfillment in the sidebar; three active modules listed; paused and ungranted modules absent | `fmm-02-fulfillment-overview.png` |
| FMM | `/fulfillment/seo` | Module page opens, marked Active | `fmm-03-module-seo.png` |
| FMM | `/fulfillment/authority` (paused) | "Module not active" | `fmm-04-module-paused.png` |
| FMM | `/fulfillment/google-ads` (not granted) | "Module not active" | `fmm-05-module-not-granted.png` |
| FMM | Forced the saved client to Sunshine Dental | App fell back to Demo Construction Co; no Sunshine Dental data | `fmm-06-unassigned-client-attempt.png` |
| FMM | `/admin` | Redirected to the dashboard | `fmm-07-admin-attempt.png` |
| Web designer | Sign in | Dashboard; no Fulfillment in the sidebar | `web_designer-01-after-login.png` |
| Web designer | `/fulfillment`, `/fulfillment/seo` by direct URL | "Page not available" | `web_designer-02…`, `web_designer-03…` |
| Web designer | Forced client to Sunshine Dental; `/admin` | "Page not available"; redirected | `web_designer-06…`, `web_designer-07…` |
| Client user | Same five steps | Same as web designer: no sidebar entry, "Page not available", redirected from admin | `client-01…` to `client-07…` |
| Admin | `/fulfillment` and module pages, Demo Construction Co | Three active modules; SEO opens; paused and ungranted show "Module not active" | `admin-02…` to `admin-05…` |
| Admin | Switched to Sunshine Dental | Its own modules shown | `admin-06-other-client-overview.png` |
| Admin | Admin, Client Management, Edit | Fulfillment section with module states, dates and ClickUp mapping | `admin-07…`, `admin-08-client-module-editor.png` |

`admin-01-after-login.png` shows ABC Company, the admin's default client, which has no modules.

## Not run, and why

- **`create-user` and `invite-team-member` end to end.** Both were redeployed to Dev with the one-line change and they start, but Dev has no `RESEND_API_KEY` secret, so every function that sends email stops with "Missing API key" before doing anything. `forgot-password`, which was not touched, fails the same way, so this predates the change. The test users were therefore created the way those functions now create them (role in app metadata), which exercises the same database trigger. To run the functions themselves, add a `RESEND_API_KEY` secret to the Dev project (a test key is enough).
- **Sign-up over the public endpoint after the fix.** Refused three times with `over_email_send_rate_limit`. The same request shape was run at database level instead: a new auth user whose user metadata says `role: admin` got `client` in both role stores.
- **Self-service sign-up second step.** `create-self-service-client` is not deployed in Dev.

## Re-running

The three scripts expect `env.sh` (Dev URL and publishable key) and one password file per account outside the repository. They refuse nothing by themselves: check the URL points at Dev before running.
