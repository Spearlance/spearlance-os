# Verified Experts: expert records (Step 2)

What this adds to the Business Authority Map, in plain language. Step 2 of the Verified Expert and Authority Building extension. Dev only. Nothing here calls an outside provider, sends anything or runs on a schedule.

Out of scope here and not built: client intake forms, interviews, transcripts, knowledge items, pitches, share links, Featured.com, reporting, collectors and schedules.

## The idea

An expert is an entity of type `expert` in the Authority Map. This step gives that entity the records an authority program needs around it: who they are, what they hold and belong to, what they have allowed us to do, which services they speak to, and where they have been quoted. Everything follows the existing rules: records are typed tables with real foreign keys, an agent can propose but a person verifies, every change is audited, and a client's data is never visible to another client.

## Tables

| Table | One row is | Notes |
|---|---|---|
| `authority_expert_details` | the details of ONE expert (exactly one row per expert) | Onboarding stage, short bio (600 characters at most), long bio, headshot address, the client's own contact (id only), preferred topics (up to 20), availability notes. Verifiable like any authority fact. Refused for a business entity, by the database itself. |
| `expert_permissions` | one permission granted BY one expert | `name_and_likeness`, `quote_without_per_pitch_approval`, `ghostwritten_byline`, `headshot_use`, `topics_off_limits`, `other`. Dates, how it was given (signed form, email, recorded statement, share link, other), an evidence address, who recorded it, and if revoked, who, when and why. Not a verified fact: it is a grant with evidence. |
| `authority_expert_services` | one link between an expert and one of the client's services | Both ends are tenant-checked. |

Other changes, all additive:

- `authority_credentials.evidence_url` (optional): a public page that shows the credential.
- Two value lists were widened (supersets): profile types gain `author_bio`, `official_bio`, `podcast_profile`, `expert_platform`; media coverage gains `earned_editorial` and `expert_quote`. Existing rows already comply.
- Three partial unique indexes on `(client_id, record_key)` for credentials, memberships and media features, so an upsert with a `record_key` is safely repeatable.
- Feature flag `fulfillment_experts` (off by default, category `fulfillment`). Rollout visibility only; access is still enforced per client and role.

## Rules

1. **Exactly one details row per expert.** A second save updates the row.
2. **Experts only.** Details, permissions and service links are refused for the business entity, by a trigger, and an expert with expert records cannot be turned into a business.
3. **Agents propose, people decide.** An agent can save details, credentials, memberships, media features and an expert's services. What it writes is `needs_review`, it can never store or set `verified`, and it can never set the client-contact link. An agent's change to a verified record returns it to `needs_review`.
4. **Permissions are people only.** Recording and revoking a permission is refused for agents in the API, in MCP (not offered as tools) and again in the database. Agents can read permissions, so they know what is allowed.
5. **One active grant per expert and permission type.** Recording the same kind again renews the one grant (dates, scope, evidence). Revoking keeps the row, with who, when and why; granting again adds a new row. `topics_off_limits` and `other` need a scope note.
6. **A permission is in force only while it is** granted, not revoked, started (not before its start date) and not past its end date. "Expired" is worked out from the dates when read (UTC); only granted and revoked are written.
7. **Client contact details are never returned.** The overview carries the contact's id and, for a person only, the contact's full name. Never the email or phone.
8. **Verification works as it does for entities.** The verification control and the record history now cover expert details (`expert_details`) and the history covers permissions (`expert_permission`). Credentials, memberships and media features were already covered. A person's substantive edit to verified details resets them to `needs_review`; changing the onboarding stage, availability notes, the contact link or bookkeeping columns does not (see `VERIFICATION-RULES.md`; the list is the table `fulfillment_verification_rules`). The bios, headshot, topics and source link are substantive. Adding or changing a credential's evidence address counts as substantive.
9. **Tenant isolation.** Every table has a tenant key `(client_id, id)` and composite foreign keys; reads are closed by default and open only while the client's Authority module is active; writes go only through the functions below.
10. **Audited.** All three tables write to the audit log with the kind of actor.

## Functions

Writes (typed, `SECURITY DEFINER`, each checks the caller, the client and the Authority module):

| Function | Who | What |
|---|---|---|
| `fulfillment_save_expert_details` | people and agents (agents cannot set the contact) | Create or update the one details row. NULL keeps a value; an empty string clears text or the headshot. Optional `expected_updated_at`. |
| `fulfillment_upsert_authority_credential` / `fulfillment_update_authority_credential` | people and agents | Upsert by `record_key`, or by expert + issuer + name + issue date; update by id (clear flags for dates, empty string clears the evidence). |
| `fulfillment_upsert_authority_membership` / `fulfillment_update_authority_membership` | people and agents | Upsert by `record_key`, or by expert + organization + relationship. |
| `fulfillment_upsert_media_feature` / `fulfillment_update_media_feature` | people and agents | Upsert by `record_key`, or by address + expert; optional linked services (at most 20, replaced as a set). |
| `fulfillment_set_expert_services` | people and agents | The expert's services become exactly the list (empty clears). |
| `fulfillment_record_expert_permission` | **people only** | Record or renew the one active grant. |
| `fulfillment_revoke_expert_permission` | **people only** | End a permission; repeating it changes nothing. |

Reads:

- `fulfillment_expert_overview(_client_id, _entity_id default null)`: per expert the entity, details, profiles, credentials, memberships, permissions (each with `is_active` and `is_expired`), services, media features and counts. Never contact email or phone.
- `fulfillment_expert_has_permission(_client_id, _entity_id, _permission_type, _on date default current_date)`: true when granted, not revoked, started and not past its end date. Runs with the caller's own rights, so a caller outside the client gets false.

## API and MCP operations

All require the `authority` module (`MODULE_DISABLED` otherwise) and access to the client (`FORBIDDEN` otherwise). Unknown fields are refused.

| Operation | MCP tool | Notes |
|---|---|---|
| `list_experts` | yes (read-only) | Name, role, stage, verification, counts. |
| `get_expert` | yes (read-only) | Everything about one expert. |
| `save_expert_details` | yes | |
| `upsert_authority_credential`, `update_authority_credential` | yes | |
| `upsert_authority_membership`, `update_authority_membership` | yes | |
| `upsert_media_feature`, `update_media_feature` | yes | |
| `set_expert_services` | yes | |
| `record_expert_permission` | **no (people only)** | Refused for agent accounts. |
| `revoke_expert_permission` | **no (people only)** | Refused for agent accounts. |

The existing operations were widened to match: `upsert_authority_profile` and `update_authority_profile` accept the four new profile types; `set_verification` accepts `expert_details`; `get_record_history` accepts `expert_details` and `expert_permission`.

## Screens (behind `fulfillment_experts`)

With the flag off, the Authority screen is exactly what it was. With it on:

- The Business Authority Map gets an **Experts** view next to **Map and records**: a table of experts (name, role, onboarding stage, credentials, permissions in force, media features, verification) with search, sorting and CSV export.
- Selecting an expert opens a page with sections: Profile and bio, Profiles, Credentials, Memberships, Permissions, Services, Media features. People on the team can add and correct each; permissions can be recorded, renewed and revoked there.
- The Credentials, Memberships and Media features tabs gain add and edit forms (and credentials show their evidence address).
- Read-only viewers see none of the buttons.

Not on screen: choosing the client contact for an expert (the link can be set through the API by a person; the screen shows the linked contact's name).

## Rolling back

`supabase/migrations/down/20261213100000_fulfillment_expert_records.down.sql`. Lost: every expert details row, permission and expert-service link, and credential evidence addresses. The audit log and verification history are kept. The one rewrite: a profile or media feature that uses one of the new type values becomes `other`, so the original lists can be restored. The down file was applied on Dev inside a rolled-back transaction and its test passed.

# Expert approvals link (Step 3)

Dev only. Out of scope here: pitches and the approvals logic, Featured.com, delivery of the link by email or SMS, interviews, knowledge items, reporting.

## What it is

Every expert has ONE continuous, private page at `https://<app>/expert#<link token>`. It is created automatically when the expert is added (and for every existing expert by the migration), it never expires, and it needs no Spearlance login. Two things open it: the link, and a password the expert chooses on first visit with a one-time setup code. Staff send the link and the setup code separately.

The page is also the expert's onboarding form: after first sign-in an expert whose onboarding is not submitted sees a short "Welcome. Tell us about your expertise" flow (role, short bio, longer bio, topics and availability, headshot, credentials, memberships, profile links), every step skippable, saved as they go, ending in "Submit for review". After that the same sections are the ongoing "Your expertise" page, plus read-only "Permissions you've given" and "Featured in", and an Approvals section (an empty state for now: "Nothing is waiting for your approval").

## How it works

| Piece | Where |
|---|---|
| Link, setup code, password hash | table `expert_portal_links`. CLOSED: row-level security on, no policy, no grant to `anon`, `authenticated` or `service_role`. Not audited by trigger. |
| Sessions, failed attempts, rate-limit hits | closed tables `expert_portal_sessions`, `expert_portal_attempts`, `expert_portal_link_hits` |
| Public functions `expert_portal_check`, `_sign_in`, `_set_password`, `_sign_out`, `_get_profile`, `_update_profile`, `_save_credential`, `_save_membership`, `_save_profile_url`, `_submit_onboarding` | `SECURITY DEFINER`, executable by `service_role` only. They take the tokens and do ALL authorization. |
| Edge Function `expert-portal` | public (no gateway JWT check). Uses the service role key only to call those functions; it never reads a table. |
| People functions `fulfillment_get_expert_portal_link`, `_regenerate_`, `_revoke_`, `fulfillment_reset_expert_portal_password` | admin, or FMM with access to the client. Refused for agents in the API layer and again in the database. Not MCP tools. |
| Public page | `src/pages/ExpertPortal.tsx`, route `/expert`, outside the layout and guards. Plain `fetch`; never imports the app's Supabase client. |
| Staff card | "Approvals link" on the expert page (admin and FMM only, behind `fulfillment_experts`) |

**Transport.** The link token is read from the address fragment (`#...`), which a browser never sends to any server, and goes to the Edge Function in `Authorization: Bearer <token>` only. The session token goes in `x-expert-session`. The password and setup code travel in the POST body. A token in a query string, in any other header, or in the body is not accepted. Responses carry `Cache-Control: no-store`.

**Link token.** 32 random bytes (`extensions.gen_random_bytes`), URL-safe base64 without padding, 43 characters. Lookup is by the SHA-256 hash (`token_hash`, unique). The token itself is kept in the closed table so staff can copy the same link again; it is wiped when the link is revoked.

**Password.** At least 12 and at most 200 characters, not the setup code, not containing the expert's name (the whole name, or a name word of 4 or more letters). Stored as bcrypt cost 12 (`crypt(..., gen_salt('bf', 12))`, the strongest scheme pgcrypto offers here) over the SHA-256 of the password, so bcrypt's 72-byte limit cannot silently ignore the end of a long one. Never stored, logged, audited or returned in the clear.

**Setup code.** Ten characters from an alphabet without 0, O, 1, I and L. Staff can read it until the expert chooses a password; then it is set to null and can never be used again. A reset or a replaced link issues a new one.

**Sessions.** Sign-in or setup returns a session token (32 random bytes, only its hash stored) valid for 12 hours. Every data action needs the link token AND a live session. The page keeps both in memory only, so a reload asks for the password again ("For your security you will be asked for your password each visit").

**Lockout.** 5 failed password or setup-code attempts for a link within 15 minutes lock sign-in for that link for 15 minutes (HTTP 429 `locked`). A wrong password, a wrong setup code and "no password set yet" all give the same 401 `invalid_credentials`, and one bcrypt comparison is done whichever it is. Failed attempts and lockouts are audit events without secrets. A session already in use keeps working while sign-in is locked; staff can end it by resetting the password.

**Rate limits.** Per link, 120 reads and 30 writes per rolling hour, counted in the database resolver (HTTP 429 `rate_limited`). `last_used_at` and `use_count` are kept.

**A link resolves only while** the link is active, the expert entity is active and of type expert, the client's Authority module is active (state, availability and effective dates, checked inside the resolver), and the flag `fulfillment_experts` is on. Every other case is the same generic 404 as an unknown token. A valid link without a session shows nothing about the expert or the client; only "this link needs a password" (or first-time setup).

**What the expert can see:** the client's business name; their own name, role, description; their own bios, headshot, topics, availability; their own credentials, memberships and profile links; their own permissions (type, status, dates only: no evidence address, no scope note); their own media features. Nothing else: no other expert, no business-entity records, no contacts, tasks or opportunities, no verification fields, no onboarding stage name, no ids of other records.

**What the expert can write:** role title, bios, topics, availability, headshot address; add or edit own credentials, memberships and profile links. No deletes (a credential can be marked Expired, a membership Lapsed). Every write sets `data_source = 'expert_portal'` and `verification_status = 'self_reported'` on the touched record, clears `verified_by` (an edit to a verified record un-verifies it), leaves `created_by` empty, and is audited with actor kind `expert` (no user id). Staff see it in the record history as "The expert (through their approvals link)". Validation is done twice: zod in the Edge Function and again in the database functions (length limits as in the tables, an address must be a full http or https URL without spaces, quotes, angle brackets, backslashes or a user name and password, normalized with `normalize_page_url`; enum checks; unknown fields refused by name; an id must belong to that expert, else the generic 404).

**Submit for review** moves `onboarding_stage` from `invited` to `intake_received` and nothing else; it never moves a stage backwards and never touches any other stage.

## Staff

On the expert page, the Approvals link card (admin and FMM only): Copy link (the link is fetched at the moment of copying, put on the clipboard and dropped; it is never rendered or logged), Show setup code (one-time, shown for a minute, only while unconsumed; labelled "One-time setup code. Send it separately from the link"), password status (Not set, or Set on a date), last sign-in, last use and use count, failed attempts, locked until, Reset password (clears the password, ends every session, new setup code; the link stays), Replace link (revokes the old link, ends its sessions, clears the password, makes a new token and setup code; confirm dialog). API operations (people only, not MCP tools): `get_expert_portal_link`, `regenerate_expert_portal_link`, `revoke_expert_portal_link`, `reset_expert_portal_password`. `list_experts`, `get_expert` and the overview an agent reads carry only `has_portal_link` and `portal_last_used_at`.

## Threat model

**What the link and password grant.** Whoever holds both can read and edit that one expert's own profile records for that one client, and (later) review that expert's pitches. Nothing about anyone else.

**What it cannot do.** Anything outside that expert's own records; delete anything; verify anything (every write is self-reported and nothing an expert writes goes live without staff review); change onboarding stage except invited to intake_received; read permission evidence; reach any other table or function (the portal functions are the only door, executable by `service_role` only, so the anon key cannot call them through PostgREST).

**One factor is not enough.** The token alone returns nothing but "needs a password" or the generic 404. The password alone is useless without the link.

**Agents can never obtain the link, setup code or any secret.** The tables are closed; the people functions refuse agents (checked in the op layer and in the database); no MCP tool exists; the overview an agent reads has only a boolean and a date; the audit log (admin-only, and without secrets) and the record history carry no token, hash, setup code, password or session. This is what stops an agent approving on an expert's behalf.

**Storage.** Token and setup code: in the closed table in the clear (staff must be able to re-copy them); the token is wiped on revoke and the setup code on use. Password and session tokens: only hashes (bcrypt, SHA-256). A database dump or a database administrator can read live tokens and unused setup codes; row-level security and grants stop every API role.

**Revocation.** Revoke or replace ends the link at once (the old token is the generic 404, all its sessions end, the password is wiped). Reset keeps the link and ends the password and all sessions.

**Logging.** The Edge Function never logs the token, a session, a password, a setup code or a request body; error responses never echo them; a failed database call logs only the function name and error code. The token is in the URL fragment and the Authorization header, so no server or proxy log line carries it. The page sets `no-referrer` and `noindex` while mounted (and `vercel.json` sets the same headers for `/expert`), keeps nothing in storage or cookies, and the app loads no analytics or session-recording script on any route (checked: `index.html` and `main.tsx` load none; PostHog, Clarity and GA appear only as client-facing features, not as scripts running in the app), so nothing captures the fragment or the form.

**Residual risks.** (1) An expert can forward the link, or share the link and the password; both factors together are full access to that expert's profile. Reset or replace ends it. (2) Staff-visible plaintext token and setup code in the closed table (a database administrator can read them). (3) No expiry of the link, by product decision (sessions do expire after 12 hours). (4) Someone who sees the setup code and the link before the expert uses them can set the password first; send the setup code by a different channel from the link and reset if in doubt. (5) The lockout is per link, so someone who has the link can lock the real expert out for 15 minutes by guessing; staff see "Locked until" and the audit events. (6) A browser extension or malware on the expert's device can read the page. (7) Edits are self-reported: they are marked as such and staff review them, but until reviewed they are visible to agents as unverified data.

## Rolling back

`supabase/migrations/down/20261213110000_fulfillment_expert_portal.down.sql`. Lost: every link, setup code, password hash and session. The expert's edits stay (they are ordinary records) and so does the audit log. `fulfillment_audit()` and `fulfillment_expert_overview` are restored to what they were. Applied on Dev inside a rolled-back transaction and its test passed.
