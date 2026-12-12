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

# Expert photos and the redesigned page (Phase 9)

## What it is

The page at `/expert` now has a header band (photo or initials, name, role, business, "Private page: only you and the Spearlance team can see this") and six tabs: Overview (progress checklist, what is waiting, what Spearlance added, what the expert has agreed to), Profile (main photo, role, bios, topics, availability), Photos (gallery), Credentials (credentials and memberships), Links & features (profile links and the read-only "Featured in" list) and Approvals (an empty state for now). The chosen tab is component state only: the address fragment holds the token and nothing is added to it, and there is no query string. The first-visit guide uses the same forms as the tabs and has a photo step. The old `headshot_url` field stays; it sits under "Or paste a link instead".

## Photos

| Piece | How |
|---|---|
| Bucket | `expert-media`: private, 10 MB, `image/jpeg`, `image/png`, `image/webp`. No policy on `storage.objects` for any client role; only the service role (Edge Functions) reads or writes it. |
| Table | `authority_expert_images`: one main photo per expert (partial unique index), up to 20 active photos (enforced in the function), `status` pending, active or removed (soft delete), `storage_path` chosen by the server (`client/expert/uuid.ext`, shape enforced by a check), verification fields, audit, agent edit guard. Expert uploads are `self_reported`; staff or agent rows would default to `needs_review` (no staff upload exists yet). |
| Upload | `begin_image_upload` (type, size, kind validated; a pending row; stale pending rows older than an hour are retired and their files deleted; at most 20 uploads per rolling hour per expert) returns a ONE-TIME signed upload URL for exactly that path. The browser PUTs the file to Storage with it (no Supabase key, link token or session sent). `confirm_image_upload`: the Edge Function reads the object's real size and first bytes, requires a real JPEG, PNG or WebP that matches the declared type and is at most 10 MB, and otherwise deletes the object and retires the row. Only then does the database activate the image (a new main photo demotes the old one to additional). |
| Reads | `get_profile` lists active images with a one-hour signed read URL and its expiry; never the path or the bucket name (apart from inside the signed URL itself). Staff and agents get the same through `get_expert` (signed in `fulfillment-api`); `list_experts` carries only a count. |
| Edit | Caption and description (300 characters), make main photo, remove (soft delete, then the stored file is deleted). Every expert edit un-verifies the image. |
| Staff | The expert page has a Photos section with the shared verification control and history and a people-only Remove (admin, or FMM of the client; refused for agents in the API layer and again in the database; not an MCP tool). Agents read metadata and signed URLs and can neither verify nor remove. No staff upload screen (not done). |
| In the browser | Only JPG, PNG or WebP; a clear error over 10 MB; the photo is re-encoded through a canvas (longest side 2400 px, JPEG or WebP at about 0.9), which drops EXIF including location; if that fails the upload is blocked. |

The write counter: `begin` and `update`/`remove` count as writes (30 per hour); `confirm` and the path lookup count against the read bucket because an upload already spent a write at `begin`.

## Threat model additions

- **File validation.** The declared type and file name are never trusted: Storage allows only three content types and 10 MB, and the Edge Function checks size and magic bytes itself before activation. SVG, GIF, HEIC and anything else are refused. A file that fails is deleted. The browser-supplied width and height are only display hints (range-checked).
- **Path control.** The path is generated in the database from the client, expert and a random UUID; the caller never chooses it. The signed upload URL is valid for that path only and works once. The path is never returned to the page or to staff or agents (only signed URLs).
- **Signed URLs.** Read URLs last one hour and are minted per request; they grant read access to one file to whoever holds the URL until they expire. Responses stay `no-store`.
- **EXIF and location.** Removed in the browser by re-encoding. This is client-side: a hostile client could upload a file with EXIF (it would still pass the magic-byte check). Staff review is the control for that.
- **Soft delete.** Removing keeps the row and its history; the stored file is deleted at once. The audit log and record history keep `storage_path` of removed images (an inert path in a private bucket).
- **Abuse limits.** 10 MB per file, 20 active photos, 20 uploads per rolling hour, the existing per-link request limits.
- **Residual risks.** (1) An expert, or someone holding both factors, can upload an inappropriate image; it is `self_reported` and never verified, and staff review images before they are used (the Photos section shows each with its verification state). (2) A signed URL that is shared works until it expires. (3) Dimensions are not verified server-side. (4) Orphaned objects are possible if a function fails between upload and cleanup; stale pending rows are retired and their files deleted at the next upload, but there is no scheduled sweep (no cron by instruction).

## Rolling back

`supabase/migrations/down/20261213130000_fulfillment_expert_images.down.sql` (restores the earlier definitions of the portal profile, the overview and the record-type functions; drops the table and functions; removes the bucket only when it is empty). Roll back in reverse order: images, then the portal (`...110000`), then expert records (`...100000`), because each depends on objects of the one before. Tested on Dev inside a rolled-back transaction, alone and as a chain.

# Opportunities, pitches and expert approvals (Phase 10)

Dev only. No provider (Featured.com or any other) is connected: every opportunity is entered by an agent or a person through our own API, or seeded. Nothing here sends anything or runs on a schedule. "Submitted" means someone RECORDS that a pitch was sent.

## The idea

Agents run the pipeline through the SpearlanceOS API and MCP server: record an opportunity, match an expert, draft a pitch, ask for approval, record the submission, record the outcome. **The expert approves each pitch** on their private page. An agent can never approve. Staff cannot approve for the expert, except an admin or FMM (never an agent) under a recorded, active standing permission of type `quote_without_per_pitch_approval`.

## Records

- `authority_opportunities` gains `provider` (featured, manual, review_mining, other; default manual), `opportunity_kind` (media_query, podcast, byline, speaking, award, other), `outlet`, `request_summary` and `request_detail` (shared with the expert), `internal_notes` (staff and agents only, never shown to the expert), `source_link` (shared "learn more"). Unique per client on (provider, provider result id) where the id is set. Stages gain `discovered`, `qualified`, `closed`. An agent still cannot set an opportunity to approved or won.
- `expert_pitches`: one pitch per (opportunity, expert). `match_score` (staff only), `match_rationale` (shown to the expert), `draft_text`, `expert_input` (written only by the expert), the approval evidence (`approved_at`, `approved_via`, `approved_text_hash`, `approved_name`, `approved_by`, `approval_permission_id`), submission, outcome, `placement_url`, `media_feature_id`, `task_ref_id`.
- A published placement is a `media_features` row (`pitch_id` points back). A media feature can also point at a backlink (`backlink_id`).

## Lifecycle: the one transition table

`ff_pitch_stage_allowed(from, to)` is the single list. `ff_pitch_apply` (the only writer) and a guard trigger on the table both use it.

| From | To | Who | Rule |
|---|---|---|---|
| matched | drafting | agent, admin, FMM | saving the first draft |
| drafting | awaiting_approval | agent, admin, FMM | needs a saved draft |
| awaiting_approval | approved | the expert (portal) | typed name; hash of the exact wording shown |
| awaiting_approval | approved | admin or FMM only | under an active standing permission; records the permission and the person |
| awaiting_approval | declined | the expert | optional reason |
| approved | awaiting_approval | automatic | the wording changed: approval voided (audited "approval voided: text changed") |
| approved | submitted | agent, admin, FMM | the approved hash must equal the hash of the current wording; for an approval under a standing permission the permission must still be active |
| submitted | selected, declined (by the outlet), expired | agent, admin, FMM | |
| selected | published | agent, admin, FMM | needs a placement address; creates or links one media feature |
| matched, drafting, awaiting_approval, approved | withdrawn | admin or FMM only | before submission |

Anything else is refused (76 illegal pairs are tested against the table itself). Repeating an action that already happened changes nothing. An unsubmitted pitch past its deadline READS as overdue; its stage is never changed automatically (there is no scheduler).

## Approval rules

1. **For the exact text.** The stored hash is sha256 of the stored wording. A change to the wording while approved clears the approval and returns the pitch to awaiting approval. Submission refuses a hash that does not match.
2. **The expert's approval** is recorded only by the portal path, with the name they typed. The page sends back the exact wording it showed; if staff changed it meanwhile nothing is approved and the page says so (409 `changed`).
3. **The expert may edit the wording** while it waits (it stays awaiting; their approval then covers their text) and may write their own notes while it is matched, drafting or awaiting.
4. **Standing permission.** `fulfillment_approve_pitch_under_permission` is people only (admin or FMM). It needs `fulfillment_expert_has_permission(..., 'quote_without_per_pitch_approval')` at that moment, stores the permission id and the person, and is checked again at submission. Expired or revoked permissions block both.
5. **An agent cannot approve by any path:** no tool; the API operation refuses agents; the database function refuses agents; the engine refuses an agent actor; the table guard refuses a stage change to approved unless it is the expert's own path or a person under an active permission; no API role can write the table or call the engine.
6. **Published placements** are media features with data source = the opportunity's provider and status `provider_reported` when an agent records them, `needs_review` when a person does; never `verified` (a person verifies with the existing control). A verified feature that already exists at that address and expert is linked, not duplicated or demoted. Recording published twice changes nothing.

## What the expert can and cannot see

Sees (only their own pitches, never withdrawn ones): the outlet, kind, what is asked, the full request, the learn-more link, the deadline and whether it is overdue, why we thought of them, the wording (not while the pitch is still being prepared: it shows "We're preparing something for you"), their own notes, their typed name and dates, the placement address.
Never sees: `internal_notes`, `match_score`, the stored hash, staff names, other experts' pitches, other opportunities, the opportunity title. A pitch id that is not theirs is the generic not-found.

## Functions

Typed (staff and agents; each checks the client, the Authority module and the role): `fulfillment_propose_expert_match`, `fulfillment_save_pitch_draft`, `fulfillment_request_pitch_approval`, `fulfillment_approve_pitch_under_permission` (people only), `fulfillment_record_pitch_submission`, `fulfillment_record_pitch_outcome`, `fulfillment_withdraw_pitch` (people only), `fulfillment_link_pitch_task`; reads `fulfillment_pitch_pipeline(_client_id, _filters)` and `fulfillment_authority_building_summary(_client_id, _from, _to)` (counts worked out when asked; nothing stored).
Portal (`service_role` only): `expert_portal_list_pitches`, `_save_pitch_input`, `_approve_pitch`, `_decline_pitch`. `ff_portal_profile` carries `waiting_count`.
Internal (nobody through the API): `ff_pitch_apply`, `ff_pitch_view`, `ff_pitch_log`, `ff_pitch_caller`, `ff_pitch_check`, `ff_portal_pitches`, `ff_portal_pitch_run`, `ff_pitch_hash`, `ff_pitch_stage_allowed`, `ff_pitch_guard`.

## API and MCP

New operations in `opsPitches.ts`, all needing the Authority module: `list_pitch_pipeline`, `get_pitch`, `propose_expert_match`, `save_pitch_draft`, `request_pitch_approval`, `record_pitch_submission`, `record_pitch_outcome`, `get_authority_building_summary` (all MCP tools); `approve_pitch_under_permission` and `withdraw_pitch` (people only, not MCP tools). `upsert_authority_opportunity` and `update_authority_opportunity` accept the new fields. `request_pitch_approval` also tries to open ONE task (source type `expert_pitch`, dedupe key `expert-pitch-approval:<pitch id>`, no wording in it) through `fulfillment_create_task`: best effort, needs the client's verified ClickUp mapping, queues an outbox row only (no worker has to run), and the answer says why when no task was made.

## Screens

Expert page, Approvals tab: Needs your approval (cards with outlet, kind, request, due indicator, why we thought of you, editable wording, notes, learn more, Approve with a confirm step that shows the exact words and asks for the typed name, Not for me), In progress (timeline), Published (link to the placement), Not going ahead. Overview shows the waiting count first; the tab trigger shows the count.
Staff (behind `fulfillment_experts`): Business Authority Map gets a Pitches view (summary strip, table with stage and provider filters, panel with the request, internal notes, match, wording editor with the voiding warning, the expert's notes read only, approval evidence, actions by role and stage, linked placement, history); the Opportunities tab gains provider and outlet columns, a provider filter and the form fields; the expert page lists that expert's pitches.

## Threat model additions

- **Approval by an agent or staff on the expert's behalf.** Closed at five layers (above). The only staff path needs a recorded permission that is checked at approval and again at submission, and is recorded with the person's id.
- **Switching the text after approval.** The hash binds the approval to the wording; the table itself voids the approval on any change and refuses submission on a mismatch. Direct writes are not possible for any API role.
- **Stale approval screen.** The page returns what it showed; a mismatch approves nothing.
- **Leaking internal fields.** The portal view is built from a fixed list; internal notes, scores and hashes are not in it. Tested by scanning every public response.
- **Residual risks.** (1) The "expert" flag for the guard is a transaction setting only the portal functions and the owner role can set. (2) An expert can still forward their link and password (see Step 3). (3) A pitch approved under a standing permission relies on the permission record being true; recording it is a person's job. (4) Opportunity text written by an agent is shown to the expert: agents are told in the tool descriptions which fields the expert sees, but a careless agent could put something unfit there; staff review is the control.

## Rolling back

`supabase/migrations/down/20261213140000_fulfillment_expert_pitches.down.sql`. Lost: every pitch, the new opportunity columns, `media_features.pitch_id` and `backlink_id`. Rewritten: opportunity stages discovered and qualified become proposed, closed becomes dismissed; a task sourced from a pitch becomes a task with no source. Kept: media features that placements created, the audit log. Roll back in reverse order: interviews (`...150000`, Phase 11), pitches (`...140000`), images (`...130000`), portal (`...110000`), expert records (`...100000`); the standalone rollback test of an earlier migration fails while a later one is still applied, by design. Tested on Dev inside rolled-back transactions, alone and as a chain.

# Expert interviews, transcripts and the verified knowledge base (Phase 11)

Dev only. **No call to any transcription or AI provider is made anywhere.** A transcript is text that a person or an agent supplies. An audio or video file is only stored. Nothing here sends anything or runs on a schedule.

## The idea

A recording or a transcript from any tool is attached to the expert's record. Transcripts are kept. Audio and video are deleted after 90 days. Agents assigned to the client read the transcript and PROPOSE knowledge statements (facts, opinions, stories, statistics, processes, quotes). **A statement can be used in a pitch only when a person on the team (admin or FMM) AND the expert have both confirmed it.** Either side can reject. Any change to the words clears both confirmations. An agent can never confirm.

## Records

- `expert_interviews`: title, date, interviewer, format, topics, status, `transcript_text` (1 to 500,000 characters), `transcript_source` (pasted, uploaded_file, transcribed), `transcript_status` (none, awaiting_transcription, ready), the recording (`media_path` in the private bucket `expert-interviews`, type, size, upload time, `media_delete_after`, `media_purged_at`), `notes` (people only: not in the table grant, not returned to agents). Record type `expert_interview` (its history is people only because of the notes).
- `expert_knowledge_items`: `statement` (up to 4,000), topic, `item_type`, `source_excerpt` and offset, `sensitivity` (public, ask_first, never), `team_status` and `expert_status` with who and when, the expert's typed name, a rejection reason, `proposed_by_kind`, a hash of the normalised statement (unique per expert, so the same words are never stored twice) and `is_usable`: a generated column, true only when both sides confirmed and sensitivity is not never. Record type `expert_knowledge_item`.
- `expert_pitches.knowledge_item_ids`: the statements a draft relies on (up to 50, all of the pitch's own expert). The pitch view and the pipeline carry `knowledge_items` and `unverified_knowledge_count`. A pitch is NOT blocked from awaiting approval by an unusable statement; staff see the count and a warning.
- Permission type `interview_recording` did not exist and was added as a superset of the list. A recording can be stored only while the expert has it active. Pasting notes or a transcript needs no permission.

## Lifecycle of a statement: the one writer

`ff_knowledge_apply` is the only writer; a guard trigger on the table enforces the same rules for any other writer.

| Action | From | To | Who |
|---|---|---|---|
| propose (batch, deduplicated) | none | team proposed, expert not asked | agent, admin, FMM |
| edit the words | any state | team proposed, expert not asked, both confirmations and any rejection cleared | agent, admin, FMM |
| edit topic, type, passage | any state | confirmations unchanged | agent, admin, FMM (an agent can only make sensitivity stricter) |
| confirm | team proposed | team confirmed (person and time recorded) | admin or FMM only |
| reject | team proposed or confirmed | team rejected (reason); a question to the expert is withdrawn | admin or FMM only |
| ask the expert | team confirmed; expert not asked or rejected | expert awaiting | admin or FMM only; refused for never-use |
| confirm | expert awaiting | expert confirmed (typed name, time) | the expert, on their page only, with the exact words shown |
| reject | expert awaiting or confirmed | expert rejected (optional reason) | the expert only |
| correct the wording | expert awaiting or confirmed | the expert's words replace the statement; expert confirmed; team back to proposed | the expert only; the team must confirm the new words |

Repeating an action that already happened changes nothing. A rejected statement comes back only by rewriting its words. Making a statement never-use withdraws any question to the expert.

## Who can do what

- **Agents** (assigned clients, Authority module): create interviews, set and read transcripts, propose and edit statements, list statements, link statements to a pitch draft. Never: confirm, reject, ask the expert, write or read notes, store or listen to a recording, purge, loosen sensitivity.
- **People** (admin, FMM): all of the above plus confirm, reject, ask the expert, notes, recordings, purge.
- **The expert**: sees only the statements put to them; confirms with a typed name, corrects the wording, rejects with a reason.

## Retention of recordings

`media_delete_after` is the interview date (or the upload date when there is none) plus 90 days; moving the interview date moves it. `fulfillment_purge_expired_interview_media(_client_id)` (people only) clears every recording of one client that is past its date, keeps the transcripts and returns the paths so the API layer deletes the stored files. **Nothing schedules it**: the screen says "Audio is deleted after 90 days (due ...)" and offers "Remove expired audio". If the file delete fails after the database was updated, the API answers `file_delete_failed` and the file stays in the private bucket until someone removes it through the Storage API; the database no longer points to it.

## What the expert sees

Only the statements put to them: the words, topic, type, the passage and the interview title and date it came from, whether they confirmed, and their own reason if they rejected one. Never: notes, who proposed it, sensitivity, status columns, ids of people, the team's own rejections, never-use statements, statements not yet asked, other experts' statements. `ff_portal_profile.waiting_count` is pitches plus statements waiting for the expert; `waiting_pitches` and `waiting_knowledge` give the parts. The Overview card says which kind.

## API and MCP

`opsInterviews.ts`. MCP tools (all need the Authority module): `list_expert_interviews`, `get_expert_interview` (with the transcript, no notes, no path), `save_expert_interview`, `set_interview_transcript`, `propose_knowledge_items`, `list_expert_knowledge`, `update_knowledge_item`. `save_pitch_draft` accepts `knowledge_item_ids`. People-only operations, NOT tools: `review_knowledge_item`, `begin_interview_media_upload`, `confirm_interview_media_upload`, `remove_interview_media`, `get_interview_media_url`, `purge_expired_interview_media`. The portal Edge Function gains `list_knowledge` and `review_knowledge` (409 `changed` when the words changed under the expert).
A recording goes up by a one-time signed URL to a server-chosen path. Before the database activates it, the API layer checks that Storage holds an object of the announced type and a size up to 500 MB. Listening is a 10-minute signed URL, audited; the path itself is never returned.

## Screens

The staff expert panel is now tabs: Profile, Credentials and memberships, Permissions, Media and photos, Interviews, Knowledge, Pitches, Approvals link. The detail panel is wider for this view (`detailWidth` on the shared table). Interviews: list, add or edit, paste a transcript or read a .txt, .vtt, .srt or .md file in the browser (captions are cleaned), upload audio or video (blocked with a plain message when the recording permission is missing), the 90-day line and "Remove expired audio". Knowledge: four groups (Proposed; Confirmed by team, waiting for expert; Confirmed by both (usable); Rejected) with Confirm, Reject, Ask the expert and Edit, and the passage a statement came from. The pitch panel lists the statements a wording relies on with a warning when any is not confirmed by both. Expert page: a seventh tab "Your knowledge" (cards with the passage, This is right, Correct the wording, That's not right; then Confirmed and Not right).

## Reusing the founder-story transcription later (not wired up)

The founder story feature transcribes audio in the Edge Function `transcribe-story`: it downloads the file from a URL, refuses more than 25 MB and sends it to OpenAI Whisper (`whisper-1`, key `OPENAI_API_KEY`), returning the text. The interview feature could reuse that call: a people-only operation would create a short-lived signed URL for the stored recording, pass it to a function like that one, and then call `fulfillment_set_interview_transcript` with source `transcribed` (the database already accepts it, and the status `awaiting_transcription` marks exactly the recordings that need it). Open questions before doing that: the 25 MB limit is far below the 500 MB recordings allowed (they would need splitting or another provider); the existing function is unauthenticated and takes any URL; and sending an expert's voice to a provider needs the expert's permission and Garrett's approval.

## Threat model additions

- **Confirmation by an agent or by staff on the expert's behalf.** Closed at several layers: no tool; the operation refuses agents; the database function refuses agents; the engine refuses an agent actor; the guard trigger refuses a team confirmation unless a person on the team is the caller, and an expert confirmation unless the portal path set the expert marker; no API role can write the table or call the engine.
- **Swapping the words after confirmation.** The guard clears both confirmations on any change of the words; the expert confirms the exact words shown (a mismatch confirms nothing).
- **Invented provenance.** When a statement names an interview and a passage, the passage must appear in that transcript (whitespace and case ignored); otherwise it is skipped with a reason.
- **Leaking transcripts and recordings.** The transcript and the storage path are not copied into the audit log; notes are not readable from the table; the bucket has no policy for any API role; listening is a short-lived signed URL, audited, people only. Agents read transcripts only for clients they are assigned to (the same scoping as every other authority record).
- **Recording without permission.** The database refuses to start or confirm an upload without an active `interview_recording` permission.
- **Residual risks.** (1) A recording the API could not delete from storage stays in the private bucket until removed by hand (the database no longer points to it). (2) The audio type is trusted from the announced type and Storage's own check; the first bytes are not sniffed. (3) The expert marker is a transaction setting only the portal functions and the owner role can set (same as pitches). (4) The demo seed runs as the owner with triggers off and records no person.

## Rolling back

`supabase/migrations/down/20261213150000_fulfillment_expert_interviews.down.sql`. Lost: every interview (transcripts, notes, recording metadata), every statement and its confirmations, `expert_pitches.knowledge_item_ids`. `interview_recording` permissions become "other" with a note (or are removed where the expert already has an active "other" one). The bucket is dropped only when empty. Order for the whole extension: interviews (`...150000`), pitches (`...140000`), images (`...130000`), portal (`...110000`), expert records (`...100000`). Tested on Dev inside rolled-back transactions, alone and as a chain.
