---
name: "seo-site-audit"
description: "Run a full SEO audit of a website measured against the Spearlance SEO Doctrine, using live DataforSEO ranking and technical data. Use this whenever someone wants to audit, review, or assess a site for SEO, asks 'what's wrong with this site', 'where can we improve rankings', 'what are the opportunities', or hands over a URL (often a Duda site) for an SEO review or a pitch. Produces a structured, prioritized audit and, on request, an opportunity/solution section. Pull this in even when the word 'audit' isn't used but the intent is diagnosing a site's search performance."
---
<!-- Source: Spearlance shared skills folder (Google Drive), doc id 1yEgHyg2jdvyS4pAkd2JXrjLMzNtQojH8vw3n4iuWUks, copied 2026-12-12. The Drive doc is the source of truth. -->

# SEO Site Audit

This is the repeatable methodology for auditing a site against the SEO Doctrine and turning the findings into something a client can act on. The goal is diagnosis grounded in real data, not vibes, and framed constructively (see the voice notes at the end).

## The standard: the SEO Doctrine

The SEO Doctrine is the measuring stick. Apply the canonical version if it is loaded or in the project. If it is not at hand, search past conversations for it before starting. The audit checks a site against these Doctrine anchors:

- **One H1 per page**, containing the primary keyword plus location. Zero or multiple H1s is a flag to fix before anything else.
- **Schema is mandatory**, never optional (Organization/LocalBusiness sitewide, plus Product/Listing, Review, FAQ where relevant).
- **Meta titles** stack keyword + location variations before the brand: [Primary + City] | [Variation + City] | [Variation] | Brand.
- **Meta descriptions** open with the primary keyword + city, repeat the city, include 2-4 variations, one credibility trigger, and a call to action.
- **Specific pages beat broad pages.** A dedicated page should outrank the homepage for its own term.
- **Local surface area expansion** is the primary growth lever.
- **Internal linking is a force multiplier**: aggressive, contextual, descriptive anchors.
- **Content depth**: main pages 800-1200+ words, blog posts 1000+ (target 1500-2000).

The full Doctrine has the precise rules; this list is the audit-relevant subset.

## Step 1: Understand the business

web_fetch the homepage in markdown. Read for what they sell, their regions, their differentiators, and their credibility claims. While reading, note anything obviously broken that a crawler and a prospect would both see:

- Live template/placeholder copy (Duda starter text is a common culprit)
- Calls to action and nav links pointing to / instead of real destinations
- Placeholder or duplicated data (e.g. an unfinished $xx stat, two items with identical numbers)
- Inconsistent core claims (e.g. "35 years" vs "40 years")
- Duplicate hero/section blocks bleeding into the markup

If the site is a Duda site in our own account (a client, not a prospect) and it is on Editor 2.0, do not rely on the homepage read alone. Duda:list_pages gives every page's path, title and meta description, and Duda:search_site_text sweeps all pages, the header and the footer for placeholder copy, wrong city names and inconsistent claims in one call. Follow the duda-site-editing skill for the calls. Prospect sites are not in the account, so the fetch and DataforSEO route above still applies to them.

## Step 2: Pull the data (see the dataforseo skill)

Set the location to the site's real market. Run the default sequence: domain footprint, ranked keywords (with the URL per term), competitors (excluding portals), on-page technical on the homepage and a key sub-page, and search volume for a hand-built list of opportunity terms. Follow the dataforseo skill for the exact calls and the result-parsing pattern.

## Step 3: Diagnose against the Doctrine

Read the data for these specific patterns, which recur across sites:

- **H1 count and content** from on_page_instant_pages meta.htags.h1. More than one is a violation; check whether any contains the keyword + location.
- **Schema presence.** If none surfaces, that is a high-leverage, low-effort win.
- **Cannibalization.** In ranked_keywords, check which URL ranks for region/service terms. If the homepage ranks for "[service] [city]" instead of the dedicated city page, the broad page is absorbing intent the specific page should own.
- **Brand-only top ten.** If every page-one ranking is the brand name, the site wins only with people who already know it. That is the core growth gap.
- **Cusp keywords.** Terms in positions 11-20 with low difficulty are the fastest wins: they move to page one on fixes alone, before new content.
- **The rebuild/lost-keyword signal.** A high is_lost count alongside many is_new usually means a recent rebuild changed URLs without 301 redirects. Recommend mapping and restoring them.
- **Content depth and meta** on the pages you fetched, against the Doctrine thresholds above.

## Step 4: Structure the audit

Use this order. Lead with what to fix first, because crawl-integrity and trust issues outrank everything.

```
# SEO Audit: [Client]

## Executive summary (one-paragraph verdict + a plain grade)

## Critical issues (fix first) — the published errors and crawl-integrity problems

## On-page Doctrine compliance — titles, descriptions, H1s, depth, schema, URLs

## What the site ranks for — the footprint, the brand-only pattern, the cannibalization

## Keyword opportunities — the cusp table (rank/volume/difficulty) + expansion terms

## Competitive landscape — separate real competitors from portals/co-occupants

## Internal linking

## Recommended sequence — week-by-week, fixes first
```

Ground every claim in a number you actually pulled. Use a real table for the cusp keywords and the opportunity terms.

## Step 5 (on request): the opportunity / solution section

When the audit is also a pitch, add the Spearlance growth plan. The default five-pillar plan (adapt per client):

1. **Tidy up the platform setup** — clear the hidden sections, broken links, and leftover placeholder content.
2. **Build a content machine** — interview stakeholders for the brand story and voice, then a consistent publishing cadence.
3. **Set up CRO from day one** — traffic that doesn't convert is wasted; get the conversion baseline and tracking right up front.
4. **Cast the widest local net** — a hyper-local landing page network across the region's towns and estates.
5. **Review, adjust, repeat** — monthly audits, double down on what's climbing, fix what's slipping.

A sharp move that often reshapes the plan: test the actual keyword the product matches, not the assumed one. (Example from the field: "property investment [town]" can be near-zero while "house and land packages [town]" carries real volume, because that is what the client actually sells.) Always size the opportunity with kw_data_google_ads_search_volume rather than asserting it.

## Voice and formatting

Write in the Spearlance voice: casual but smart, plainspoken, confident. Be honest about problems but kind about the client's site. Frame issues as easy wins and things to tidy, never as a "mess," "junk," or "embarrassing." Never use em dashes, and don't use a hyphen as a substitute; use commas, periods, or a reworded sentence. If the output is a deck, hand off to the spearlance-client-deck skill.

## Spearlance ClickUp schema preflight (protocol 1.1)

For Spearlance SEO/AEO client work, follow the shared execution protocol: https://docs.google.com/document/d/1Q3xhCeKAOh7zld8rfnyr1lCEXcBhwnTh21Tz6hu3c4w/edit

Before recurring collection, research import or client setup sign-off, validate live ClickUp hierarchy, List IDs, applicable shared field IDs, types, dropdown option IDs and relationship destinations against the approved master. Stop the affected workflow on drift. Keep structured data in ClickUp fields, not task descriptions or duplicate workbooks. This gate does not change the research or evidence standards in this skill.

## AI retrieval and extraction audit (2026-12-11)

Add these checks to the existing technical audit and SEO Doctrine review. For priority pages, verify crawl access, status, canonical URL, index directives, robots.txt, rendered HTML, internal discovery and sitemap inclusion. Check provider-specific search crawler access against current official documentation; do not assume training bot access is required for search citations. Distinguish an observed restriction from a confirmed indexing or retrieval failure.

Test whether each page matches its intended service, location and buyer questions; whether its opening answer, semantic headings, self-contained paragraphs, lists and relevant FAQs are extractable; and whether key claims are backed by verifiable sources and accurate business or expert evidence. Keep the existing eyebrow H1, URL and schema conventions. Flag stale dates, broken references, outdated claims and missing topical coverage as individual fixes within existing records. Verify rendered accordion content before declaring it missing. Rank crawl and trust defects first; record evidence URL, date and proposed action. No live changes without approval. Follow the shared execution protocol section 12 for architecture and evidence handling.
