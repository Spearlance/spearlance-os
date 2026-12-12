---
name: dataforseo
description: "Practical playbook for pulling real SEO data from the DataforSEO connector: keyword rankings, search volumes, competitors, and on-page technical signals. Use this whenever a task involves finding what a site ranks for, keyword research or search volume, competitor SERP overlap, position tracking, or on-page audits, even when the user just says 'what's ranking', 'keyword opportunities', 'who are the competitors', or 'check this page'. It encodes the connector's quirks (deferred tool loading, location formatting, nested-result parsing, subscription gaps) so the calls work on the first try."
---
<!-- Source: Spearlance shared skills folder (Google Drive), doc id 1jtC-I3gBsmqRsx3Z5wiNmgTkz79TbwA00QHkj1e65p0, copied 2026-12-12. The Drive doc is the source of truth. -->

# DataforSEO Playbook

DataforSEO is powerful but has sharp edges that waste calls if you don't know them. This skill captures the patterns that work so you get clean data fast.

## Loading the tools

DataforSEO tools are deferred. Load them with tool_search before calling, using the capability as the query, not the brand. Examples that resolve well:

- tool_search("ranked keywords domain rank overview") -> Labs ranking tools
- tool_search("on page instant pages technical audit") -> on-page tools
- tool_search("google ads search volume keyword list") -> volume tools

Load only what the task needs. The full catalog is large.

## Location and language (the #1 source of empty results)

For the Labs and SERP endpoints, location_name must be a **country name only**: "Australia", "United States", "United Kingdom". City or region strings return errors or nothing. language_code is a two-letter code like "en".

kw_data_google_ads_search_volume is the exception: it accepts hierarchical "City,Region,Country", but country alone is the safe default.

Always set the location to the site's actual market. A .com.au site is "Australia", not the US default.

## Which endpoint for what

| **Need** | **Endpoint** | **Notes** |
| :-: | :-: | :-: |
| Footprint (how many keywords, traffic estimate, position spread) | dataforseo_labs_google_domain_rank_overview | Returns metrics.organic with pos buckets, etv, count, is_lost. A high is_lost next to many is_new signals a recent rebuild that dropped rankings. |
| What a domain ranks for, and which URL | dataforseo_labs_google_ranked_keywords | Sort with order_by: ["ranked_serp_element.serp_item.rank_group,asc"]. The url per item reveals cannibalization (homepage ranking for terms a sub-page should own). |
| Real competitors | dataforseo_labs_google_competitors_domain | Set exclude_top_domains: true to drop portals/directories. order_by: ["metrics.organic.count,desc"]. |
| Volume for specific keywords | kw_data_google_ads_search_volume | Pass an array of exact keywords. Returns search_volume, competition, cpc. Keywords with no volume come back with no search_volume field (treat as ~0). **Batch 8-10 keywords maximum** (see below). |
| On-page technical | on_page_instant_pages | enable_javascript: true, accept_language: "en-AU" (match market). Returns meta.htags (count the h1 array!), description, internal_links_count, onpage_score, checks (e.g. low_content_rate, high_loading_time), and content.plain_text_word_count. |

### The search volume batching trap

kw_data_google_ads_search_volume silently truncates large batches. Send 28 keywords and it may return only 10 items, **all of them bare, with no** `search_volume` **field.**

Bare items normally mean "zero volume." So a truncated response is indistinguishable from a list of dead keywords, and you will confidently report that real, high-volume terms have no demand. This is a silent, wrong answer, not an error.

Keep batches to 8-10 keywords. If a keyword returns bare, re-check it in a batch of two or three before concluding it has no volume.

### Read the twelve-month trend, not just the average

monthly_searches is where the real story usually lives. search_volume is an average and it hides everything.

A keyword averaging 14,800 that ran 2,900 -> 33,100 -> 40,500 -> 6,600 across the year is a hype curve, not stable demand. Bidding on it as if it were steady commercial intent is a common and expensive error. Check the trend on any keyword that looks unusually cheap or unusually high-volume for its category.

Relatedly, competition_index measures how many *advertisers* want the term, not how valuable it is. A low index on a commercially obvious keyword often means every competitor has already tested it and walked away. A high CPC with a low index usually means a different, wealthier buyer is in that auction (universities, enterprise) rather than the client's customer.

Target format: a bare domain (dwyerpropertyinvestments.com.au, no https:// or www) returns whole-domain data; a full URL with https:// returns page-level data.

## Parsing results (the second big gotcha)

Small responses (domain_rank_overview, competitors_domain, instant_pages) come back inline and readable.

Large responses (ranked_keywords with a high limit) get written to a file under /mnt/user-data/tool_results/*.json instead of returning inline. That file is a **list whose first element has a** `text` **field containing the actual JSON string**. Parse it, don't eyeball it:

```python
import json

raw = json.load(open("/mnt/user-data/tool_results/<the_file>.json"))

data = json.loads(raw[0]["text"])      # unwrap the text field

items = data["items"]

for it in items:

    kw   = it["keyword_data"]["keyword"]

    vol  = it["keyword_data"]["keyword_info"].get("search_volume") or 0

    diff = it["keyword_data"]["keyword_properties"].get("keyword_difficulty")

    se   = it["ranked_serp_element"]["serp_item"]

    print(se.get("rank_group"), vol, diff, kw, se.get("url"))
```

Use head/grep/python on the stored file; never paste the whole blob back.

## Subscription gaps

Some endpoint families are not always on the account. Backlinks endpoints in particular can return Access denied ... activate your subscription (Code: 40204). That is a billing state, not "no data." When it happens, note the gap in the deliverable ("backlink profile not assessed, backlinks API not active on the current plan") and move on rather than treating it as a finding.

## A clean default sequence for "analyze this site"

1. domain_rank_overview for the footprint and the lost-keyword signal.
2. ranked_keywords (limit 50-100) sorted by position; parse to a table of rank / volume / difficulty / keyword / url.
3. competitors_domain with exclude_top_domains: true.
4. on_page_instant_pages on the homepage plus one or two key pages.
5. kw_data_google_ads_search_volume on a hand-built list of opportunity terms to size them.

That is usually 5 to 8 calls and yields rankings, opportunities, competitors, and the technical baseline.

## Spreadsheet-first ClickUp collection and import (2026-12-08)

For all client SEO/AEO data, collect into a staging spreadsheet BEFORE creating or updating ClickUp tasks. This is a temporary import artifact, not the authoritative client system. Use one workbook per client and one tab per destination list, plus Coverage and Import Log. Store one record per row with Task Name, Record Key, Data Source, Source URL, First Discovered, Last Verified, Verification Status, provider ID, snapshot date, market, and list-specific typed fields. Preserve source data and record missing values as blank. Use stable keys based on the record's natural identity; reconcile older keys by natural identity and retain existing keys/IDs. Record source scope, returned/total counts, limits, errors and outstanding collection. Never treat a blank tab as proof of zero results.

Before import, read live destination list IDs, custom field IDs/types and option labels, and paginate existing records. Use O'Hanlon as baseline, align with Sunshine State, reuse compatible shared fields where possible; map dropdown values by label, never blindly reuse option IDs. Keep relationships within the same client. Do not dump structured fields in descriptions. Deduplicate against existing records and inside the batch, distinguish creates from updates, preserve task IDs and manual edits, and mark conflicts for review. Use ClickUp bulk create for new records by list and targeted updates for changed records; do not rerun uncertain writes without readback. Verify counts, unique keys and sample typed values after each batch; log task IDs and failures in the staging workbook. Do not import coverage rows, unconfirmed claims or fabricated records. If ClickUp is rate-limited, keep collecting and staging independently; resume from the import log when access returns. This workflow is shared across ChatGPT, Claude and Viktor; the Google Drive Spearlance Skills folder is the source of truth.

Collector rules: establish the client domain, country, language and actual service markets before calling providers. Paginate ranked keywords, backlinks and other inventory endpoints until the documented total is reconciled, or mark the exact returned count and reason for incomplete coverage. Record provider task IDs, data dates, source URLs, query, market and raw evidence. Keep AI search retrievals separate from final answer citations and named brand mentions. Failed or blocked endpoints are not zero results. Use a paid-data budget and stop on errors rather than silently retrying

## AI search tracking extension (2026-12-08)

ClickUp is the authoritative client data and reporting system. Google Drive is the skills source; temporary staging workbooks are import artifacts only. Do not create an external reporting database or portal. Reuse the five existing AEO lists: Buyer Questions, AI Query Observations, AI Citations, AI Brand Mentions and Monthly AI Visibility Reports. Use O'Hanlon and Sunshine State as pilots.

Provider routing: prioritize DataForSEO consumer ChatGPT and Gemini scraper endpoints, Google AI Mode and AI Overviews SERP endpoints; use indexed LLM Mentions search, aggregate/cross-aggregate metrics, top domains and top pages for separate discovery and competitor research. Use AI Keyword Data for modeled demand, not measured prompt traffic. AnswerLine is pending authentication; once connected, validate Perplexity, Copilot and Grok, then compare overlapping ChatGPT/Gemini answers. Claude model API and other direct model responses are a separate measurement class, not equivalent to consumer search. Verify current endpoint capabilities, access, pricing and supported locales against provider docs before collection. No unsupported platform is counted as zero visibility.

Every observation must identify client, stable buyer question ID, exact prompt, prompt-set version, platform, provider, collection method (consumer interface / model API / indexed discovery), model if returned, locale and targeting method, UTC observation time, sample/run ID, provider result ID, response status, raw answer, named brands, explicit recommendations and citation URLs. Keep actual answer citations separate from retrieved search sources. Store individual records in the existing lists using typed fields; retain raw evidence with the observation or dated ClickUp report. Use stable observation identity (client + prompt ID + platform + method + market + run/sample), and separate citation identity from each observation-to-citation occurrence. Never merge distinct historical observations or replace prior report periods. Preserve existing task IDs; reconcile older keys before import.

Reporting: one dated record per client, platform, method, market and prompt-set version. Track attempted, valid, failed and eligible recommendation responses; count answers mentioning client, explicitly recommending client, and citing client domain separately. Visibility = mentioned valid answers / valid answers; recommendation = explicit recommendations / eligible valid answers; citation rate = valid answers with client citation / valid answers. Do not confuse citation occurrences with answer count. Include coverage and sample size; use null if denominator is zero. Compare like-for-like prompts, methods and markets only. Keep competitor share of voice denominator explicit. Reports and evidence belong in ClickUp.

Proposed cadence pending budget approval: daily high-intent prompts, weekly full tracked prompt set and citation/competitor analysis, monthly indexed mention discovery and client reports. Record provider charges and impose per-run caps; no recurring paid jobs until approved and tested. Use conventional batching and deterministic parsing for routine data; reserve agent reasoning for classification, QA and opportunities. Pilot with O'Hanlon before wider rollout.

Broader DataForSEO coverage: use Labs keyword/domain intersections and historical rankings, SERP organic/local/maps and AI features, Backlinks individual links/referring domains/new-lost/intersections, Business Data listings/reviews where accessible, Content Analysis mentions, OnPage crawl/instant pages/content parsing/Lighthouse, and keyword ideas/related queries/PAA/intent. Verify API availability and exact request schemas before use. For geographic grids validate supported coordinate or location parameters and record targeting precision. Collect Google/Bing/GA4 first-party performance separately from modeled estimates.

Schema migration: existing shared fields should be reused, not recreated. Sunshine State Monthly AI Visibility Reports currently returned no list fields; inspect inherited fields and attach the canonical report fields before import. Buyer Question dropdown IDs differ across pilots; map by label and retain legacy values until verified. Add missing typed fields for observation time, collection method, market/targeting method, run/sample ID, explicit recommendation, response status and report denominator where absent. Do not emulate missing fields by dumping structured data into descriptions. If field creation/attachment is unsupported, log the blocker for desktop/admin completion. No paid collection or automation activation until budget and end-to-end validation are confirmed.

## Spearlance ClickUp schema preflight (protocol 1.1)

For Spearlance SEO/AEO client work, follow the shared execution protocol: https://docs.google.com/document/d/1Q3xhCeKAOh7zld8rfnyr1lCEXcBhwnTh21Tz6hu3c4w/edit

Before recurring collection, research import or client setup sign-off, validate live ClickUp hierarchy, List IDs, applicable shared field IDs, types, dropdown option IDs and relationship destinations against the approved master. Stop the affected workflow on drift. Keep structured data in ClickUp fields, not task descriptions or duplicate workbooks. This gate does not change the research or evidence standards in this skill.

## Community Authority Gap Analysis (2026-12-11)

For Google Forums discovery, follow section 13 of the shared SEO/AEO execution protocol: https://docs.google.com/document/d/1Q3xhCeKAOh7zld8rfnyr1lCEXcBhwnTh21Tz6hu3c4w/edit . Test Google Organic SERP search_param=&udm=18 against manual Forums results in a small approved development pilot before scaling. Verify supported location targeting, parameter handling, result types and costs. Standard discussions_and_forums elements are a separately labeled fallback, not equivalent to Forums-only results. Persist thread evidence and query observations under existing SpearlanceOS authority mappings; ClickUp is task management. Do not create new fields, tables or jobs, or initiate paid runs without approval. The current execution protocol's architecture and release guards supersede older storage instructions for this workflow.
