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
