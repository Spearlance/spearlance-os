---
name: spearlanceos-launchpad
description: "Complete or update a client's Launch Pad in SpearlanceOS programmatically from onboarding documents (onboarding forms, brand story questionnaires, CVs, call transcripts). Use this ANY time the task is to fill out, complete, seed, backfill, or fix a client's Launch Pad, onboarding profile, marketing profile, avatars, brand voice, competitors, or quarterly goals in SpearlanceOS via the Supabase MCP, or when the profile page shows the Launch Pad as incomplete even though data was entered. Also use when onboarding a new client whose account already exists in SpearlanceOS. It encodes the full table map, the exact responses_json structure, the clients-row sync step the app UI depends on, and the provenance rules for synthesized content, so the profile renders complete on the first pass."
---
<!-- Source: Spearlance shared skills folder (Google Drive), doc id 1UMl0_MW62kpJmvvkzi_dvzWghkPfDG_rsRhPvlDlZCI, copied 2026-12-12. The Drive doc is the source of truth. -->

# SpearlanceOS Launch Pad completion

Fill a client's Launch Pad and marketing profile directly in the SpearlanceOS Supabase database so the app renders it exactly as if the client completed the flow in the UI.

## Before anything else

1. Consult the supabase-prod-guard skill. The SpearlanceOS app runs on production (chikljxwgiskyjsnjelf; dev branch zlljsdaxsggkasvympku, but re-verify with list_branches). A request to complete a Launch Pad "in the SpearlanceOS app" for a client whose account exists only in prod names the environment; state that interpretation before the first write, keep every statement scoped to that one client_id, and use DML only. Never DDL, never migrations, never unscoped UPDATEs.
2. Find the client: select id, name from clients where name ilike '%...%'. Confirm the exact client_id and use it in a WHERE clause on every single write.
3. Check what already exists for that client_id in ALL of: launchpad_submissions, client_business_model, client_brand_voice, competitors, quarterly_goals, avatars, services, and the clients row itself. Update existing rows; never create duplicates. New client accounts usually already have a launchpad_submissions row at stage discovery, so the launchpad write is an UPDATE, not an INSERT.

## The data model (8 write targets)

The Launch Pad is NOT one table. A complete profile requires all of these, scoped to client_id:

| **Target** | **Write** | **What it holds** |
| :-: | :-: | :-: |
| launchpad_submissions | UPDATE existing row | stage, responses_json, completed_at, insights_summary, ideal_client_story, brand_colors, 3 completeness ints |
| clients | UPDATE existing row | THE PROFILE PAGE READS THIS ROW. See "The sync step". |
| client_business_model | INSERT (or UPDATE if exists) | aov, ltv, annual_revenue_goal, sales_process, current_state_working / _not_working / _constraints |
| client_brand_voice | INSERT (or UPDATE) | tone, words_to_avoid, story_completed bool, story_summary jsonb |
| competitors | INSERT rows | name (NOT NULL), website_url, description, strengths, weaknesses, why_we_are_better, target_market, notes |
| quarterly_goals | INSERT rows | quarter int, year int, goal_text, status (use in_progress), notes |
| avatars | INSERT rows | avatar_name (NOT NULL), demographics, firmographics, goals, pains, objections, motivators, tone_voice, ad_hooks text[], keywords text[], channels text[], service_areas text[], pricing_model, ai_summary |
| services | INSERT rows | name (NOT NULL), description, differentiators, key_benefits text[]. One row per service line from the onboarding form. Older clients may have zero rows; that is a backfill gap, not evidence the table is unused. Exclude contact paths like "General Inquiry". |

launchpad_submissions is intake-only for the app's read path: the marketing profile UI reads the five normalized tables, and the profile page reads the clients row. Writing only responses_json produces a profile that still looks empty.

## The sync step (the gotcha)

When the Launch Pad completes through the UI, the app syncs company fields onto the clients row. Writing the database directly skips that sync, and the profile page will keep saying the Launch Pad needs completing even when stage = 'complete'. Always finish with:

```sql
UPDATE clients SET

  brand_name = ..., legal_name = ..., company_name = ...,

  hq_city = ...,            -- short form, e.g. 'Miami, FL'

  industry = ...,

  service_areas = ARRAY[...],

  primary_contact_name = ..., primary_contact_email = ...,

  decision_makers = ARRAY[...],

  timezone = ...,           -- IANA, e.g. 'America/New_York'

  updated_at = now()

WHERE id = '<client_id>';
```

Leave website_url null if no site exists yet, and do not touch domain, site_id, billing, or Stripe fields; they belong to other systems.

## responses_json structure

Top-level keys: access, discovery, marketing, engagement. Reference a completed client (Dwyer Property Investment, 15f4d439-4704-4214-8019-bf7b706f09cf) if in doubt.

- access: web {url, platform, notes}, domain, analytics, storage, social, access_confirmed bool (false until the client actually grants access)
- discovery: company {brand_name, legal_name, industry, website_url, hq_city, timezone, service_areas[], notes}, contacts {primary_name, primary_email, decision_makers[], notes}, model {aov, ltv, services[], sales_process}, state {working, not_working, constraints}, goals {annual_revenue_goal, quarter_goals[]}, story {completed, summary{...}, source_notes}, voice {tone, words_to_avoid}, competition {competitors[], notes}
- story.summary keys: executive_summary, key_themes[], pain_points[], value_propositions[], target_audience_insights, marketing_angles[], tone_indicators, client_voice_samples[]
- marketing: services_completed bool, social_strategy {notes, posting_frequency, topic_distribution{}}
- engagement: status, start, terms, scope_notes, meeting_cadence (include only what is actually known)

Finishing touches on the same UPDATE: stage = 'complete', completed_at = jsonb_build_object('welcome', now(), 'discovery', now(), 'marketing', now()), honest completeness scores (see below), insights_summary (the strategic read in one paragraph, including any data flags), and ideal_client_story (one named-persona narrative in the house style).

Use dollar-quoting ($mp$ ... $mp$) for all long text and the JSON literal so apostrophes never break the statement.

## Content rules

- **Provenance.** Distinguish what the client stated from what you synthesized. Anything inferred (avatars, proposed goals, competitor sets built from a CV, pricing models) gets a "synthesized, confirm with client" or "drafted from X, validate on kickoff call" marker in its notes/summary field. Never present inference as the client's answer.
- **Honest completeness scores.** Score what the documents actually support. Blank questionnaire sections mean marketing sits low (40s) even when discovery is high (80s). Do not set 100 unless the client answered everything.
- **NAP verification.** Cross-check name, address, and phone across every source document. If two documents disagree (it happens, e.g. 14649 vs 14749 on a street number), pick the onboarding form's value, flag the discrepancy in insights_summary, company.notes, and the engagement scope, and add resolving it to the goals.
- **Sensitivities travel.** If a document contains a caution (e.g. a former employer will review the new site), repeat it in words_to_avoid, the relevant competitor row's notes, and state.constraints so it surfaces wherever anyone works.
- **Quarterly goals** default to the current quarter/year, status in_progress, 3 to 6 rows, each grounded in engagement scope or explicit client goals.
- **Avatars**: build one per distinct buyer group in the client's personas (usually 2 to 4). Fill every column including the arrays; put channel strategy in channels, search terms in keywords, and 2 to 3 ad_hooks in the client's voice.
- **House style**: no em dashes anywhere in stored content. Use commas, periods, or restructure.

## Verify before declaring done

1. Re-select the launchpad_submissions row: stage, scores, and jsonb keys present.
2. Re-select the clients row: brand_name, hq_city, industry, service_areas, contacts all populated.
3. Count rows for the client_id in each of: client_business_model, client_brand_voice, competitors, quarterly_goals, avatars, and services.
4. Tell Garrett to refresh the profile page; if it still shows incomplete, diff the client's clients row and launchpad_submissions row against Dwyer's field by field.
