---
name: "question-coverage-audit"
description: "Map the stages a prospect moves through, pull real questions from leads and search data, fill gaps with drafted questions, then crawl the client site and mark each question answered, partly answered or not. Use for AI search or AEO content gap work, parent or buyer question maps, or 'do we answer this' audits."
---
<!-- Source: Spearlance shared skills folder (Google Drive), doc id 1NqYHCuv9WN-fxETrRaLeIsLzRRYhcbC8dFLNtJIPQvk, copied 2026-12-12. The Drive doc is the source of truth. -->

# Question Coverage Audit

AI search tools recommend the businesses whose pages answer the question the person actually typed. Most client sites only speak to people who are ready to buy. This workflow finds the earlier questions the site never answers, so the content plan can close those gaps.

The output is a question map: stages across the top, questions under each stage, one tab per topic (a diagnosis, a service, a practice area), every question colored by whether the site answers it today. Every question also carries an evidence letter that says whether a real lead or a real search backs it.

First built for PPT4kids (pediatric therapy, 34 diagnosis pages, 1,230 questions). The method is the same for any client.

## When to use it

- A client wants to show up in ChatGPT, Google AI Overviews or other AI answers.
- Someone asks for a mind map, spreadsheet or content map of customer questions.
- Someone asks whether the site answers what prospects are asking, or where the content gaps are.
- A page set (diagnoses, services, locations, practice areas) needs an FAQ or content plan grounded in what the site already has.

## Step 1: Inventory the site before writing anything

You need the full list of topic pages and supporting content first, because the topics become tabs and the supporting content decides the status calls.

- Duda sites: list_pages and list_blog_posts (page through with offset until total_responses is under the limit). Results are large and get saved to a file. Parse with jq for path, title, status and tags. Ignore unpublished and scheduled posts when judging coverage.
- Other sites: tavily_map, or fetch the hub page and read its links.
- Always fetch the hub page that links to the topic pages and compare its links to the page list. Hub cards often point to the wrong page or to a page that no longer exists. A path in the CMS is not proof the page is live.
- Read the site wide pages that answer logistics questions for every topic: new customer or new patient page, FAQ, insurance or pricing, locations, key program pages.

## Step 1b: Pull the evidence before writing any questions

Real questions come first. Drafted questions only fill the gaps. On the first evidence run (O'Hanlon Construction, 126 questions) real leads and searches backed about half of a fully drafted map and raised 11 questions nobody had guessed, including a whole service the map had no tab for.

Pull these in order. The order is also the strength of the evidence.

1. **The client's own leads.** This was the richest source by far. Duda list_form_submissions for the year to date (page with offset). For clients whose leads live in HighLevel, pull conversations and form entries there. Add call transcripts and sales emails when the user has them. Filter spam first: on O'Hanlon 40 of 102 submissions were vendor pitches. Also drop duplicates and blanks.
2. **Google Ads search terms**, when the client has an account. Use the windsor-google-ads skill. Search terms are their own report.
3. **Search Console queries** through Windsor (searchconsole, fields query, clicks, impressions, position, filter impressions over 2). Use date_preset: "last_12m". A date_from more than 16 months back errors. Look for question words, cost and price queries, reviews and complaints, vs queries, where to buy, misspellings of the product name, and long queries with a year or a zip code in them. Those long ones look like AI tools searching for a user and they are almost always cost questions. Expect only about 1 in 100 queries to be phrased as a question.
4. **People Also Ask.** DataForSEO serp_organic_live_advanced with people_also_ask_click_depth: 2 on each core service keyword. This call can drop the connection. Try twice, then note the gap and move on.
5. **AI prompt volume.** DataForSEO ai_optimization_keyword_data_search_volume on 8 to 10 head terms. These are modeled national estimates, never real prompt logs. Use them to compare the size of top of funnel terms against product terms. Never present them as exact.
6. **Communities and competitors.** Reddit threads, forums, YouTube comments and competitor FAQ pages through Tavily. Treat this as background on worries. It does not earn an evidence letter by itself.
7. **Client intake.** "What do people ask on the first call?" and "What do they ask right before they sign?" go on the questions for the client list. Only the client can answer them.

While reading the evidence, note:

- The exact words people use for the product. Wrong names and misspellings are evidence for a "is X the same as Y?" question.
- Where leads come from. Zip codes show service areas the map should ask about.
- Needs that fit no planned topic. Those may call for a new tab. Flag them instead of forcing them into an existing one.
- Clusters in time, such as several leads in a month citing the same city notice.

Privacy: never copy a lead's name, email, phone or street address into the sheet, the board or the reply. Summarize as counts ("3 leads asked about garage floors").

## Step 2: Define the stages

Stages follow the prospect from first worry to booking. Use four to six. Name each stage as the question in the prospect's head, in their words.

The healthcare version that worked:

1. Is something wrong?
2. What does this mean?
3. What about the future?
4. What about school? (swap for the life area the problem touches: work, home, money)
5. What can help?
6. What do I do now?

For a non healthcare client keep the same arc: noticing the problem, understanding it, consequences of waiting, how it affects daily life or the business, options, choosing and starting. Rename the stages to fit. If the client or the meeting notes already named questions, make sure each one has a home stage.

## Step 3: Pilot one topic, then confirm the structure

Build one topic in full before scaling. Pick the one the client named, or the broadest.

- Write about seven questions per stage for the pilot, starting with the real questions from Step 1b.
- Read that topic's page in full and judge each question (Step 5).
- Show the pilot as a mind map on a Whiteboard when one is available: a root, one branch per stage, one block per question, colored by status, with a short key. Lead with a title and a one line takeaway such as "42 questions. The site fully answers 8."
- Outline any questions the client raised themselves so they can find them.
- Under each stage, list the existing pages and blogs its answers should link to.

Get a yes on the stage structure before building every tab. Scaling a structure the user wants changed wastes the most work. When the client has under ten topics and every tab can share the same stage names, say so with the pilot, since the full build is then small.

## Step 4: Write the questions for every topic

Six per stage per topic is enough once the pilot is approved.

- Write in the prospect's voice and vocabulary, not the clinician's or the vendor's. "Why does my child fall so much?" beats "What are the signs of a gait abnormality?"
- Row 1 of each tab holds the first question a person asks at each stage.
- Make questions specific to the topic. Logistics questions (cost, insurance, referral, wait time, near me) repeat across tabs on purpose, because people ask them about every topic.
- Every cell ends with a question mark. No dashes of any kind.
- Include the hard questions people really ask (outlook, permanence, blame). Flag sensitive tabs for client review instead of leaving the questions out.
- Place every real question from Step 1b in its stage first, in the lead's or searcher's own wording where it reads well. Then draft questions only for the slots that are still empty.
- Give every question an evidence letter:
    - **H, heard:** a lead said it or plainly needed it, in a form, call, chat or email.
    - **S, searched:** it shows up in Search Console, Ads search terms, People Also Ask or AI prompt data.
    - **I, inferred:** drafted from the stage, with no evidence yet.
- When a question is both heard and searched, use H. When unsure between two letters, pick the weaker one.
- Say in the handoff how many questions are heard, searched and inferred, and that inferred ones are drafts.

## Step 5: Crawl and judge

Read every topic page in full yourself. Do not judge from headings or from a summary written by a fetch tool.

**Fetching.** tavily_extract takes about 11 URLs per call. Results are saved to files. Condense with a script before reading: split into paragraphs, drop image lines and navigation, strip markdown links, and drop any paragraph that appears on three or more pages (shared boilerplate such as tool descriptions and footers). This cut 33 pages from about 245 KB to 140 KB. Keep scripts in a separate folder from downloaded content and run Python with -I.

**Status values.**

- **A, answered:** a prospect would find a direct answer on the topic page or on a published page or blog built for that question.
- **P, partly answered:** the site touches it (a line, a list item, a related blog, a general page) but does not answer the question as asked.
- **N, not answered:** nothing on the site addresses it.

**Rules that keep the calls consistent.**

- Logistics questions the site answers once count as answered on every tab (insurance, referral, what happens at the first visit).
- "Near me" questions are answered only when a dedicated service plus city page exists. Otherwise partly.
- Cost and wait time are not answered unless real numbers or ranges are published.
- A blog counts as answered only when its title is that question. Topic adjacent blogs are partly.
- Unpublished, scheduled and off site content (a sister site, a PDF behind a form) does not count.
- When unsure between two values, pick the lower one and let the client correct it.

Record each tab as six rows of six letters, for example NPNNPN PANNAN .... Compact grids are easy to check and cheap to write to the sheet.

**While reading, note site defects.** They are free findings and clients value them: placeholder text, empty FAQ answers, paragraphs pasted from another page, hub links to the wrong page, topic pages that 404 or redirect, anything that names a real customer or patient. When something may be an artifact of how the page was fetched (an empty accordion, a missing list, a stray line), report it as "check in the editor" instead of stating it as a defect. Note factual and legal claims on the site that look checkable, because existing posts can be wrong and those become fixes.

## Step 6: Build the Google Sheet

Read the google-workspace skill and its Sheets reference first. The build that worked, in order:

1. create_file a blank spreadsheet with Drive.
2. One update_spreadsheet call: rename Sheet1 to the pilot topic, paste the stage names into row 1, format it (black header, white bold text, Calibri, wrap, top align, columns about 250 wide, row 1 frozen), then duplicateSheet once per topic with explicit newSheetId values (101, 102, ...) so later calls need no metadata read. Add a "Start Here" tab at index 0.
3. Write questions with pasteData (tab delimited, type: PASTE_VALUES), one request per tab, six to eight tabs per call. This is far smaller than updateCells.
4. Status lives in a letter grid beside the questions (columns H to M, one letter per question, columns 30 wide, centered). Conditional formatting turns the letters into colors, so the client can change a letter and the question recolors.
    - On the template tab add three custom formula rules on A2:F40 (=H2="N", =H2="P", =H2="A") and the same three on H2:M40.
    - Colors: not answered pink (0.98, 0.80, 0.83), partly yellow (1, 0.95, 0.70), answered green (0.78, 0.92, 0.80).
    - Copy to every other tab with two copyPaste requests per tab: PASTE_FORMAT for G1:M40 and PASTE_CONDITIONAL_FORMATTING for A2:M40. Then set the column widths and paste that tab's letters. Test on one tab and confirm it has exactly six rules before doing the rest.
    - Generate these repetitive requests with a small script from the letter grids, and assert every grid is six rows of six valid letters.
5. Evidence letters live in a second grid beside the status grid (columns O to T, headers E1 to E6, columns 30 wide, centered). Add three conditional rules on O2:T40 per tab (=O2="H", =O2="S", =O2="I"). Colors: heard blue (0.71, 0.84, 0.96), searched lavender (0.85, 0.82, 0.95), inferred grey (0.93, 0.93, 0.93). Give each rule exactly one range. A stray range of all zeros is read as the whole sheet.
6. Add an Evidence tab after the topic tabs: the evidence key, a count of H, S and I per tab built with COUNTIF over the letter grids, the real questions the map did not have at first (question, tab, stage, evidence, what we saw as counts), the map questions the evidence makes a priority with their status pulled by formula from the status grid, the sources with dates and what came back, and any source that could not be pulled. Prefix date text such as 'Nov 2026 with an apostrophe so it stays text.
7. Start Here tab: what the columns mean, the color key, the evidence key, the audit date, how the letters work, and a list of every tab with its live URL. Note any topic with no live page.

**Verify.** One get_spreadsheet with grid data, saved to a file, checked by script: every tab has six filled columns per row, every question ends in a question mark, no duplicates within a tab, every question has a status letter and an evidence letter, every tab has nine conditional rules (six for status, three for evidence), the Evidence tab totals match the number of questions. Fix before reporting.

## Step 7: Report

Lead with the totals, then what they mean. Keep it short.

- Counts and shares for N, P and A across all questions.
- Counts for heard, searched and inferred. Rank the content plan by evidence: heard or searched questions the site does not answer come first, inferred ones last.
- Real questions the evidence raised that nobody would have guessed, and any topic the leads ask about that has no tab or page.
- Which stages are weakest. Early stages usually are, because sites are written for people ready to book.
- Strongest and weakest topics, and what lifts the strong ones (FAQ blocks and question titled blogs, usually).
- How the judging worked and its limits: which questions are inferred, judgment calls on status and evidence, which content was read in full and which by title, which evidence sources were missing, and that AI prompt numbers are modeled estimates.
- Site defects found during the crawl.
- One next step: an AI citation baseline for the questions, or rebuilding the weakest high value page as the model.
- When the user wants the answers and a content plan, continue with the verified-answer-content-plan skill. Keep its work in one master doc from the start.

## House rules

- No em dashes and no dashes used as substitutes, anywhere in the sheet, the board or the reply.
- Stay kind about the client's site. State gaps as facts and opportunities.
- Client content must make no claims without backing. The map holds questions, not answers, so do not assert facts in it.
- Plain language. Recommend answers written at about a 5th grade reading level when the audience is parents or the general public.
- Never change the live site as part of this audit. Report defects and let the user decide.

## Spreadsheet-first ClickUp collection and import (2026-12-08)

For all client SEO/AEO data, collect into a staging spreadsheet BEFORE creating or updating ClickUp tasks. This is a temporary import artifact, not the authoritative client system. Use one workbook per client and one tab per destination list, plus Coverage and Import Log. Store one record per row with Task Name, Record Key, Data Source, Source URL, First Discovered, Last Verified, Verification Status, provider ID, snapshot date, market, and list-specific typed fields. Preserve source data and record missing values as blank. Use stable keys based on the record's natural identity; reconcile older keys by natural identity and retain existing keys/IDs. Record source scope, returned/total counts, limits, errors and outstanding collection. Never treat a blank tab as proof of zero results.

Before import, read live destination list IDs, custom field IDs/types and option labels, and paginate existing records. Use O'Hanlon as baseline, align with Sunshine State, reuse compatible shared fields where possible; map dropdown values by label, never blindly reuse option IDs. Keep relationships within the same client. Do not dump structured fields in descriptions. Deduplicate against existing records and inside the batch, distinguish creates from updates, preserve task IDs and manual edits, and mark conflicts for review. Use ClickUp bulk create for new records by list and targeted updates for changed records; do not rerun uncertain writes without readback. Verify counts, unique keys and sample typed values after each batch; log task IDs and failures in the staging workbook. Do not import coverage rows, unconfirmed claims or fabricated records. If ClickUp is rate-limited, keep collecting and staging independently; resume from the import log when access returns. This workflow is shared across ChatGPT, Claude and Viktor; the Google Drive Spearlance Skills folder is the source of truth.

## Spearlance ClickUp schema preflight (protocol 1.1)

For Spearlance SEO/AEO client work, follow the shared execution protocol: https://docs.google.com/document/d/1Q3xhCeKAOh7zld8rfnyr1lCEXcBhwnTh21Tz6hu3c4w/edit

Before recurring collection, research import or client setup sign-off, validate live ClickUp hierarchy, List IDs, applicable shared field IDs, types, dropdown option IDs and relationship destinations against the approved master. Stop the affected workflow on drift. Keep structured data in ClickUp fields, not task descriptions or duplicate workbooks. This gate does not change the research or evidence standards in this skill.

## AI citation baseline and retrieval evidence (2026-12-11)

Within approved AI visibility collection, test a prioritized sample of actual buyer questions across supported platforms using the existing monitoring workflow. Retain exact query, platform, model if available, market, language, date, actual response evidence and cited URLs. Distinguish a brand mention, owned citation, independent citation and recommendation; do not infer a citation from a mention. Record coverage and provider limits. Keep H/S/I evidence labels and A/P/N site answer status unchanged; a competitor citation does not prove the client answers a question. Route repeated relevant independent sources to the existing Business Authority Map for opportunity review. Route missing or weak client answers to the Verified Answer Content Plan. Compare platform results separately; do not treat Google rank as AI visibility. Follow shared execution protocol section 12; no new collection schedules or spending without authorization.
