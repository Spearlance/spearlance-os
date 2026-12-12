---
name: "seo-worksheet"
description: "Build a client-shared SEO Worksheet (Excel) and its companion Build Instructions document (Word) for a Spearlance client site, usually a Duda site. Use this whenever the user wants to set up, create, or update an SEO worksheet, an SEO plan, a keyword baseline, a location page plan, a content or article calendar, or \"the tasks we're going to do\" for a client, even if they only hand over a URL and say \"let's plan this site\" or \"what pages and articles should we build\". Also use it whenever the user asks for build instructions, briefs, or \"tell the designers what to write\" for worksheet rows, since the instructions doc is half of this workflow. It encodes the house tab layout, the ID system that ties the two files together, the /state/city/service URL rule, the eyebrow-H1 rule, the keyword-volume and source-verification steps, and the paste-ready format the Philippines design team needs."
---
<!-- Source: Spearlance shared skills folder (Google Drive), doc id 148d0niLse2ZEvAH4WwFQD6EvkdHpf8YreWoB2TBIKOo, copied 2026-12-12. The Drive doc is the source of truth. -->

# SEO Worksheet + Build Instructions

Two files, one ID system.

1. **SEO Worksheet (.xlsx)**, shared with the client. The plan and the scoreboard: keyword baseline, location service pages, articles, SEO tasks. Every row has an ID (KW-01, LP-01, AR-01, T-01).
2. **Build Instructions (.docx)**, internal. One section per ID. Old copy in a grey box, new copy in a green box, numbered steps, a one-line check. The designer pastes; they never decide.

The worksheet gets built first (usually in one conversation), the instructions get written for the priority-1 rows next, and the worksheet's Brief column tells everyone which rows have instructions and which are still Pending.

Read references/workbook-spec.md before building the workbook and references/build-instructions-spec.md before writing instructions. Read references/copy-rules.md before writing any H1, meta, page, or article copy.

## Who this is for, and why the format is the way it is

The client reads the workbook, so it is candid but kind about their site. The designers who execute it are in the Philippines and English is not their first language, so the instructions doc is deliberately blunt: "here is the whole page copy, paste it", "old headline, new headline". No field tables, no word counts, no "your call" choices, no open ended tasks. If a step needs a decision, make the decision in the doc. Garrett rejected a version with template tables and word counts as "kinda confusing"; the plain old/new version is what works.

## Workflow

### Step 0. Load memory and skills

- Read the client's /areas/<client>.md memory file, /areas/seo-doctrine.md, and /topics/deliverables.md. The client file usually holds the Duda site ID, the phone number the client confirmed, the address question, the people, and the services they asked for.
- Read /mnt/skills/public/xlsx/SKILL.md and /mnt/skills/public/docx/SKILL.md (required before file creation). Read /mnt/skills/user/dataforseo/SKILL.md for connector quirks.
- File anything new the user states (site URL, publish date, conventions) in memory before doing the work.

### Step 1. Crawl what exists

Use DataforSEO, not the browser. Tools are deferred: tool_search for "on page instant pages", "content parsing", "google ads search volume", "serp organic".

- Duda:get_site_details(site_name=<id>): publish date, business info NAP, whether Local Business schema is enabled, site-level SEO fields. Compare the NAP here to the NAP on the pages; mismatches become a task.
- DataforSEO:on_page_instant_pages(url) on the homepage with enable_javascript: true, then on each service page with JS off (faster). Capture: title, description, H1 text and count, H2/H3/H4s, internal link count, word count. A page whose title and description belong to a different page (copied page, meta not updated) is the single most common launch bug; check every page.
- DataforSEO:on_page_content_parsing(url) on the homepage to read the actual copy: eyebrow, headline, service card text, leftover template text ("Nature's Symphony" style placeholders), project locations.
- Duda:list_pages(site_name=<id>) returns every page with its path, title, SEO title, description and UUID. Use it for the real slug list and to spot copied meta in one pass, instead of inferring URLs. A path in Duda is not proof the page is live, so still spot check a few URLs.
- On Editor 2.0 sites (get_site_details returns editor: "ADVANCED-2.0"), Duda:search_site_text finds leftover template text, wrong city names and old phone numbers across every page, header and footer. Set max_pages: 100 and confirm pages_skipped is 0. Duda:get_page_elements reads a page's real headings and copy. See the duda-site-editing skill for the quirks and for making the fixes directly once the worksheet is approved.

### Step 2. Pull keyword volume

DataforSEO:kw_data_google_ads_search_volume, location_name: "United States", language_code: "en", 10 keywords per call, 4 to 6 calls:

1. Core service + primary city, and service + state.
2. Service + each candidate city (city pages).
3. Informational and law/compliance terms (article targets).
4. Adjacent services the site already has pages for.
5. Secondary phrasings of the winners, plus one national benchmark term ("near me") for scale.

Record volume, competition, CPC, and any monthly spike (the response includes 12 months; seasonal spikes are worth a note). Blank volume on a city term is normal; the workbook legend already explains it and the page still gets built.

### Step 3. Build the worksheet

Write the spec to a JSON file following assets/example/worksheet.json, then:

```
python3 scripts/build_worksheet.py spec.json /mnt/user-data/outputs/<Client>_SEO_Worksheet.xlsx

python3 /mnt/skills/public/xlsx/scripts/recalc.py /mnt/user-data/outputs/<Client>_SEO_Worksheet.xlsx 60
```

Content rules for the spec are in references/workbook-spec.md. The short version:

- **Keyword Baseline**: 25 to 30 terms, each mapped to a page. Baseline position "Not ranking" for a new site, or GSC average position for an existing one. Priority flag at 170+ volume or $38+ CPC (adjust the thresholds to the market, then state them in the footer).
- **Location Service Pages**: existing pages first (status Live, grey), then new builds in money order. URLs follow /state/city/service (see copy-rules). County programs use the county slug in the city slot; statewide pages are /state/service. Existing top-level service pages stay where they are; do not propose moving live pages on a new domain.
- **Articles**: 15 to 20 researched pieces on the laws, codes, and compliance rules of the client's industry. Each names the statute or program it will rest on. Priority 1 for the terms with volume or a high CPC.
- **SEO Tasks**: launch bugs found in Step 1 first, then NAP, Google Business Profile, schema, GSC and GA4, blog and author setup, entity map, internal linking, project pages, images, citations, reviews, monthly ranking check. Owner is Spearlance, Client, or Both; every Client or Both row says in Notes exactly what is needed from them.
- written_ids lists the IDs that have instructions written; everything else shows Pending in the Brief column.

Present the file with present_files. In the reply, name the launch bugs found and the one or two highest-value pages, and state what was verified versus inferred.

### Step 4. Write the Build Instructions for the priority-1 rows

Default set: every priority-1 task, the highest-value new page, and the first one or two articles. Confirm the set with the user if the conversation has not already settled it.

Before writing any legal, code, or compliance copy, fetch the primary sources with DataforSEO:on_page_content_parsing(url) (it fetches arbitrary public URLs, including statutes and county pages) and, if you need the URL, DataforSEO:serp_organic_live_advanced to find the official page. Write from the fetched text. Where a source could not be fetched, do not invent the fact and do not invent the URL: leave the fact out, or give the designer a one-line instruction to find and link the bill page and to tell Madeleine if they cannot.

Write the spec following assets/example/instructions.json and references/build-instructions-spec.md, then:

```
node scripts/build_instructions.js instructions.json /mnt/user-data/outputs/<Client>_Build_Instructions.docx

pandoc -t plain /mnt/user-data/outputs/<Client>_Build_Instructions.docx | grep -c "—"   # must print 0
```

Rebuild the worksheet with the same IDs in written_ids so the Brief column matches, and present both files.

### Step 5. File the outcome

Append to the client's memory file: the worksheet exists, which IDs have instructions, any client questions the instructions are waiting on, and any convention the user corrected during the build (those also go to /areas/seo-doctrine.md or /topics/deliverables.md).

## Conventions that are easy to get backwards

- **The H1 is the eyebrow.** On Spearlance hero sections the small line above the big headline is the H1 and carries the keyword plus city. The big headline is an H2 and keeps its words. When fixing a page whose big headline is an H1, replace the eyebrow with the keyword H1 and demote the headline to H2; never rewrite the headline.
- **URL pattern is** `/state/city/service`, for example /florida/miami/structural-engineer, not /structural-engineer-miami.
- **No em dashes, and no hyphens standing in for them**, anywhere in either file. Real hyphens inside compounds (40-year) are fine. Grep for them before presenting.
- **Never move live pages** on a brand new domain. Keep existing top-level service pages as the home-market hubs and nest new locations under the state.
- **Phone number**: use the one the client confirmed in memory, not the one in Duda business info, and put it in every meta description and CTA. Flag the mismatch as a task.
- **Rankings on a new site are zero.** Say so plainly in the Overview and the Keyword Baseline; do not pad the baseline with guesses.
- **Kind about the client's site.** A copied meta title is "carried over when the page was duplicated", not "a mistake".

## Bundled files

- scripts/build_worksheet.py: JSON spec to .xlsx, house formatting, dropdowns, formulas. Always run recalc after.
- scripts/build_instructions.js: JSON spec to .docx, grey/green boxes, restarting numbered steps.
- references/workbook-spec.md: tab by tab layout, columns, colours, the legend and footer language, how to fill each spec field.
- references/build-instructions-spec.md: the three section shapes (task, page, article), block types, what goes in each label, the checks.
- references/copy-rules.md: meta title and description formulas, eyebrow H1 rule, page skeleton, article skeleton, FAQ rules, sourcing and citation rules, voice.
- assets/example/worksheet.json: the complete MPC Engineering worksheet spec (39 pages, 18 articles, 20 tasks, 29 keywords).
- assets/example/instructions.json: abridged MPC instructions spec showing a task section, the eyebrow H1 section, and a page section.

## Spreadsheet-first ClickUp collection and import (2026-12-08)

For all client SEO/AEO data, collect into a staging spreadsheet BEFORE creating or updating ClickUp tasks. This is a temporary import artifact, not the authoritative client system. Use one workbook per client and one tab per destination list, plus Coverage and Import Log. Store one record per row with Task Name, Record Key, Data Source, Source URL, First Discovered, Last Verified, Verification Status, provider ID, snapshot date, market, and list-specific typed fields. Preserve source data and record missing values as blank. Use stable keys based on the record's natural identity; reconcile older keys by natural identity and retain existing keys/IDs. Record source scope, returned/total counts, limits, errors and outstanding collection. Never treat a blank tab as proof of zero results.

Before import, read live destination list IDs, custom field IDs/types and option labels, and paginate existing records. Use O'Hanlon as baseline, align with Sunshine State, reuse compatible shared fields where possible; map dropdown values by label, never blindly reuse option IDs. Keep relationships within the same client. Do not dump structured fields in descriptions. Deduplicate against existing records and inside the batch, distinguish creates from updates, preserve task IDs and manual edits, and mark conflicts for review. Use ClickUp bulk create for new records by list and targeted updates for changed records; do not rerun uncertain writes without readback. Verify counts, unique keys and sample typed values after each batch; log task IDs and failures in the staging workbook. Do not import coverage rows, unconfirmed claims or fabricated records. If ClickUp is rate-limited, keep collecting and staging independently; resume from the import log when access returns. This workflow is shared across ChatGPT, Claude and Viktor; the Google Drive Spearlance Skills folder is the source of truth.

## Spearlance ClickUp schema preflight (protocol 1.1)

For Spearlance SEO/AEO client work, follow the shared execution protocol: https://docs.google.com/document/d/1Q3xhCeKAOh7zld8rfnyr1lCEXcBhwnTh21Tz6hu3c4w/edit

Before recurring collection, research import or client setup sign-off, validate live ClickUp hierarchy, List IDs, applicable shared field IDs, types, dropdown option IDs and relationship destinations against the approved master. Stop the affected workflow on drift. Keep structured data in ClickUp fields, not task descriptions or duplicate workbooks. This gate does not change the research or evidence standards in this skill.

## Topical coverage and content refresh (2026-12-11)

When planning SEO Workbook work, map priority buyer questions to existing canonical pages and service/location hubs before proposing a new URL. Build interlinked clusters around actual service expertise; do not create unrelated content to inflate coverage. Include existing-page improvements for missing direct answers, weak source support, stale facts and broken links before duplicating a topic in a new blog. Use current verified data, client-approved examples and relevant expert contributions where appropriate. Each approved refresh must have a concrete change, evidence and QA check; do not update publication dates without meaningful changes. Keep existing IDs, Doctrine conventions and record mappings. Use the shared execution protocol section 12 and current SpearlanceOS fulfillment guard; the legacy spreadsheet format remains an export or approved staging workflow, not a parallel source of truth.
