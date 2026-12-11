# Verification rules for edits

Phase 6, Part A. Owner decisions of 2026-12-10, built in Dev (migration `20261212100000_fulfillment_verification_rules`).

## The rules

1. A **substantive** edit to a verified record by a person (admin or FMM) resets it to `needs_review` and clears `verified_by`. `last_verified_at` is kept, so the record still says when a person last checked it.
2. An **administrative** change does not reset it.
3. The earlier verification rows stay. The reset is added as one more row in `fulfillment_verifications` (status `needs_review`, who, and a note listing the changed fields), so a record's history reads: verified by X on a date, reset by edit on a later date. `fulfillment_record_history` returns both.
4. A person who edits and verifies in the same save keeps the record verified (the save moves `last_verified_at`).
5. **An agent's rule is unchanged and stricter:** any change by an agent beyond housekeeping resets a verified record, administrative fields included. The administrative list is for people only. Agent resets are now also written to the verification history.
6. Business name, address and phone: an admin, or an FMM who has access to the client, may change them with a reason (5 to 500 characters). The change is validated and audited. An agent, a web designer and a client user cannot.

## Where the rule lives

One table, `fulfillment_verification_rules`, lists the administrative columns of each guarded table. Every column that is not listed is substantive, so anything new or unclear is treated as substantive. The table is closed to the API. One trigger function, `ff_agent_edit_demotes_verified()`, reads it for all 17 guarded tables. Nothing is decided per function.

Housekeeping columns are ignored for everyone: `updated_at`, `last_verified_at`, `verification_status`, `verified_by`, `keyword_normalized`, `normalized_question`.

## Which fields are which

Applies to the 17 guarded tables: keywords, technical SEO issues, website pages, buyer questions, entities, entity profiles, memberships, credentials, business citations, maps listings, media features, projects, reviews, backlinks, opportunities, domains, tools.

| Class | Fields | Why |
|---|---|---|
| **Administrative** (every table) | `record_key`, `data_source`, `first_discovered_on`, `provider_result_id`, `created_by`, `created_at` | Provenance and bookkeeping. Not claims about the business or site |
| Administrative | Buyer question: `priority`, `source_lineage` | Our own ranking and import history |
| Administrative | Website page: `classification_status`, `discovery_method`, `last_crawled_at`, `word_count` | Internal workflow, provenance, crawl bookkeeping |
| Administrative | Technical SEO issue: `notes` | Internal working notes |
| Administrative | Backlink: `review_flag` | Internal flag |
| Administrative | Tool: `logo_url` | Cosmetic |
| **Substantive** | Website page: address, canonical address, title, H1, meta description, page type, content status, index status, topic, published date, body text, HTTP status | What is true about the site |
| Substantive | Keyword: text, engine, device, locale, market, intent, status, target address | Keyword text and search context |
| Substantive | Buyer question: wording, locale, intent, stage, stage wording, topic, status | Question wording and coverage |
| Substantive | Entity, profile, membership, credential, citation, maps listing, media feature, project, review, backlink, domain: every other column (names, addresses, URLs, phones, dates, status, ratings, permissions) | Facts about the business |
| Substantive | Tool: name, category, address, description, owner, account id, permissions, access state, platform, credentials note, cost | What the account is and who can reach it |
| Substantive | All tables: `source_url` | See "Needs the owner's call" |
| Not part of the rule | Links (keyword to pages, page to services and areas, question to pages, services, areas) | Each link has its own state (`verified` or `proposed`). Changing the set does not reset the record it hangs off |
| Not part of the rule | Business information (`clients`, `client_locations`) | These tables have no verification status. The change is audited with its reason |
| Not part of the rule | Staff page notes (`website_page_notes`) | Separate table; not a claim about the site |

## Needs the owner's call

Treated as **substantive** (so they reset verification) until decided:

- `source_url` on every table. It is the evidence address. Changing only the evidence link arguably does not change the claim.
- `status` on keywords and buyer questions, `opportunity_stage` on opportunities, `issue_state` and `resolved_on` on technical issues, `response_status` on reviews. They are partly our own workflow, partly facts (retired, resolved, answered). You said internal status is administrative; these mix both.
- `opportunity_deadline`: an internal plan date or a real deadline.
- `cost_per_month` and `owner` on tools: internal billing or an internal owner, or the client's own.
- `last_seen_on` and `snapshot_date` (backlinks, issues): observation dates that a re-check refreshes.
- `case_study_page_id` on projects, `publication_permission`: links and client consent.
- The link sets (see table). Left outside the rule because each link carries its own state.
- A crawler or other background writer (no person or agent identity) changing a verified page does not reset it today. Only people and agents are covered.

To move a column to administrative, add one row to `fulfillment_verification_rules`. No function changes.

## What a person can and cannot do with business information now

The rule you asked me to find: the SEO doctrine (Rule 14.3) says a brand name or NAP change is escalated to Garrett, and migration `20261211110000` (section 10) took that to mean an **agent** cannot make the change. The function `fulfillment_update_business_info` requires `ff_require_person` (admin or FMM) and, through `can_access_fulfillment`, access to the client. So in Dev already:

| Caller | Name, address, phone |
|---|---|
| Admin | Can change, with a reason |
| FMM with the client in `profiles.associated_client_ids` | Can change, with a reason |
| FMM without the client | Refused (`FORBIDDEN`) |
| Web designer, client user | Refused |
| Agent | Refused |

"Authorized" is the existing client-access rule, so no new permission table was needed. Nothing needed to change in the database for decision 3; Part A adds tests for it. The UI warning ("Confirm a change with the client before you save it") stays.
