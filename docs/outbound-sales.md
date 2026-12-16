# Outbound sales pilot

Sales at `/sales` opens on **Automation preview**. A fictional batch runs as soon as the screen loads. Watch the decisions and first emails, try different campaign limits, pause the simulation or inspect what happens after a reply. No person needs to enter, choose or approve individual contacts for this simulation. **Research tools** preserves the separate admin queue and reviewed CSV fallback.

No live discovery, report delivery, scheduled worker, account changes or sends are enabled. The simulation uses in-memory inputs and has no connection to the saved queue. It never marks a record approved or exported. Both views sit behind the admin and feature checks.

## Discovery and qualification

Use Node 22.16 or later with the development dependencies installed via `npm ci`. Run `npm run sales:research` to replay the fictional provider responses used by the preview. This mode requires no keys, opens no network connections and writes no records. Inspect the counts and each draft or exclusion reason in the output. The preview also exposes the qualification evidence for each draft.

The Concord physical therapy example in `src/lib/sales/therapyCampaign.ts` requests up to 20 listings from one Maps provider. It screens the office, specialty, domain, exclusions and reputation (4.5 stars and 100 reviews). Discovery order is never used as the rank in a report. An empty provider response requires investigation.

The worker visits up to nine static HTTPS pages on a practice's own site. It looks for the office, a credentialed owner with a published direct business address, at least five clinicians, an active physical therapist opening and a relevant service page. Team size and hiring are proxies for scale and growth. They cannot establish revenue. Ambiguity, a shared mailbox, a guessed address or a missing source prevents qualification. Hunter must verify the address before the worker purchases a grid of nine Maps searches 1.4 km apart, an organic page check and three ChatGPT answers. Only a measured gap can produce a draft.

### Optional Dev run

Keep this mode disabled until a single server has an approved budget and current provider pricing. Install Playwright Chromium with sandbox and WebGL support in an isolated environment. Supply the following through the server environment only. Never expose them through Vite.

| Setting | Purpose |
| --- | --- |
| `SALES_RESEARCH_ENABLED=true` | Enables the explicit Dev command only. |
| `SALES_DEV_SECRET` | Server key for the Dev project pinned in `scripts/sales/devResearch.ts`. The outbound feature must also be enabled. |
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | DataForSEO API credentials for visibility checks and optional Maps discovery. |
| `SALES_MAP_SOURCE` | Use `dataforseo` or `apify`. Apify also requires `APIFY_TOKEN`. |
| `HUNTER_API_KEY`, `SALES_VERIFICATION_MICROS` | Hunter key and positive integer cost allowance per verification in millionths of a US dollar. |
| `SALES_MAX_USD` | Positive research limit up to $5. A one-time test budget gives no permission for recurring runs. |
| `SALES_STATE_DIR` | Absolute path to an existing private, persistent directory for a single worker. Protect reports, logs and backups. |

`npm run sales:research -- --dev-research` claims one attempt per UTC day in that directory, including failed preflight. It reserves estimated costs in an append-only log before paid requests. It retains reservations on timeouts and avoids automatic retries. Reported costs are checked when available. Estimates cannot cap an unexpected vendor charge. Reconcile against provider billing, especially if the job stops early. Do not rotate directories to retry or run replicas on independent storage.

The server renders a private HTML report with an attributed street map, checks Dev exclusions again and inserts a fresh, unapproved research record. A failed insert may leave an unlinked report in private storage. Reconcile the file and record before retrying. No scheduler, Instantly API calls, email or report delivery are included. Disable the external trigger and remove the enable setting to prevent later runs.

## Unattended operation

1. Set the specialty, area, fit criteria, evidence standards, case study, daily contact and research limits and allowed Instantly inbox pool once per campaign. The example uses 4.5 stars, 100 reviews and up to ten new contacts per day. These are adjustable examples. They are not live limits.
2. `planOutreach` compares provider exports by website, checks the target area, industry and reputation, excludes clients, opt-outs and prior contact, and limits a batch to one eligible owner per domain family. A missing exclusion snapshot holds the batch. Different tenants on a private suffix stay separate.
3. Match one office to its own search results and a verified owner with a business email on that domain. Require scale and growth evidence, same-day measurements and a real visibility gap. Imported names, approval flags and estimates cannot prove ownership. Incomplete research or stale measurements wait for fresh data. The score cannot authorize a send.
4. `planInstantlyImport` prepares only the eligible contact fields and plain-text first email variables. No per-recipient sender choice or approval. The campaign pause, research budget status, remaining first-contact limit and healthy inbox capacity bound this batch. No report URL is required or exported by the planner.
5. `responsePlan` stops the sequence on a reply. An explicit request can receive the report once in the same thread. A meeting request goes to Sales. A bounce or opt-out takes precedence and suppresses further contact. An unclear reply stops the sequence without releasing a report.

**Before going live** provision server credentials, verify live provider responses and exclusion coverage in Dev, reconcile trial billing and agree on a recurring budget before adding a schedule. Keep prospect data separate from client fulfillment. The Dev worker has no access to Instantly history or suppressions.

Connect the Instantly API to a specifically authorized campaign. Read campaign settings and sender health, check the required footer and opt-out behavior and fail closed if a check is unavailable. Rotate the configured pool, stop on reply and suppress across campaigns. Recheck client conflicts, contact history and blocklists before dispatch. Reserve capacity and company identity atomically. Record provider receipts, reconcile uncertain responses before retrying and deduplicate reply events. A planned import has no campaign ID, makes no request and supplies no evidence of delivery. Add reply ingestion, classification, fresh exclusion checks and private, on-demand report hosting before releasing any reports.

References include the [official Instantly starter kit](https://github.com/Instantly-ai/instantly-starter-kit/tree/main/docs/api), [campaign settings](https://help.instantly.ai/en/articles/6222396-campaign-settings) and [deliverability guidance](https://help.instantly.ai/en/articles/16034903-deliverability-guide).

## Rollout

1. Apply outbound_sales and then outbound_map_coordinates in Dev. It registers the feature disabled by default. Existing client and reporting tables stay unchanged.
2. Run the matching SQL test under `supabase/migrations/tests` in Dev with an existing administrator. It rolls back the test records and the temporary flag change. Verify the result shows passed and both anonymous permissions are false.
3. Enable `outbound_sales` in the Dev feature flags and reload the preview. Check the Sales menu and direct URL with an administrator and a client. Only the administrator should see the queue. The database independently requires the admin role and the enabled flag.
4. Use a fictional prospect to check the review and download flow. Keep demo data out of campaigns. Production rollout requires separate approval.
5. Disable the flag to stop reads and writes without losing opt-outs. Roll back in reverse order. The down migrations preserve populated records. Keep any downloaded CSVs private and remove obsolete copies.

## Research tools and discovery

For manual troubleshooting, open **Research tools** and use **New prospect** or **Import discovery JSON**. Select files together to compare their coverage in one preview. The combined limit is 10 MB. The browser reads each file locally. Only the business fields you review and save enter Sales.

| Export | Format |
| --- | --- |
| DataForSEO Google Maps | Completed Advanced JSON response including tasks and results |
| [Apify Google Maps Scraper](https://apify.com/compass/crawler-google-places) | JSON array of place details with a business website. Omit reviews, reviewer profiles and contact add-ons. |
| [Apify Leads Finder](https://apify.com/code_crafter/leads-finder) | JSON array with company_name and company_domain or company_website. Normalized companyName and companyDomain also work. Only company_city and company_state describe the business. |
| Company list | JSON array with company_name and domain or website. Optional city, state and industry. Export business columns only. |

For a pilot, compare the same specialty, area and date across Maps providers. Count new websites at import time, before saving any. **Both** counts the overlap by exact normalized domain. Multiple offices can share a website. The preview flags distinct place IDs and uses a single listing, preferring the most complete Maps result, then DataForSEO on ties. Check the location and reviews before saving. Source labels and counts disappear with the preview.

Shared directories, known domains and closed listings are skipped. Explicit opt-out flags on imported company rows exclude the domain from that batch. This does not synchronize suppression lists. Related sites stay separate for manual checks. Contact names and emails, ownership, revenue estimates, approval and measured positions never come from these imports.

For contact research, shortlist firms after reviewing their reputation, expertise and search gaps. Limit a separate Leads Finder search to their domains and relevant titles such as owner, founder, managing partner or principal. Verify the role and qualifications on the firm's site. Check exclusions before outreach. Track cost per qualified business and confirmed decision-maker separately from raw result counts.

## Research

Prioritize established owner-led firms with expert credentials, hiring or expansion signals and a weak search presence. Capture the supporting profile, size and growth evidence. Label estimates. Company size, revenue and growth plans must be verified in conversation. Do not include patient information.

- Use one exact service query, market and date. Enter nine Maps positions in grid order. X means outside the first 100. Leave incomplete results blank and rerun them. These positions measure Maps, not a Google local pack.
- For each rank, supply the exact latitude and longitude of that search on the corresponding line. For a standard SpearlanceOS grid, enter the original center and spacing in meters to reproduce the same nine points. Do not estimate either from a city, address or discovery listing.
- Choose **Preview map** and check placement. The renderer uses WebGL and fetches street data from OpenFreeMap on demand. It embeds the finished image into the report for offline viewing and printing. Only the area needed for the map is requested. Prospect contact and campaign fields stay out of the request. Changing a rank or location invalidates the old preview. Map errors block download.
- Enter the service page's organic rank from 1 to 10, or 11 for a completed check outside the first ten.
- Record completed ChatGPT answers and the number naming the company. Keep prompts, coordinates and URLs in private evidence. Include only measured conclusions in the opportunity and recommendation.
- The score prioritizes review. Expertise earns up to 20 points, scale 15, growth 15, reputation 10, Maps gaps 15, organic gaps 15 and AI gaps 10. The score cannot authorize outreach.
- Download the self-contained report, verify its content and publish only the reviewed report separately at a unique HTTPS URL. Noindex is a crawler hint. Keep private information out of public fields. Recheck the URL after editing.
- Add a relevant case study you can substantiate. Save, confirm the contact, client conflicts, opt-outs, evidence and report, then approve. The database checks exact normalized domains and client primary email. Check parent brands, alternate domains, in-flight campaigns and external suppression lists manually.

## First email

Lead with the question a prospective customer faces when searching without a referral. When the evidence supports it, show the same search in two nearby places. Keep the full grid counts in the report. Use the closest pair within five miles with one rank in the first three and the other outside the first ten, falling back to seventh or lower. The distance is between the two search points. Never substitute the office location or invent a rank for X.

If the grid lacks a clear comparison, use a measured Google or ChatGPT finding instead. Never infer lost revenue or appointment volume from search volume. Offer the full local Google and ChatGPT report and invite the recipient to reply “yes” to receive it. Keep the recommendations in the report. The email, CSV and planned Instantly import all use the same copy.

Choose proof at the campaign level. The therapy example uses [Progressive Pediatric Therapy](https://www.spearlance.com/our-work/ppt4kids/) and its [2026 Search Engine Land Awards finalist listing](https://searchengineland.com/search-engine-land-awards-2026-complete-finalists-list-497173). The two six-month periods show 148 to 291 non-branded local clicks (+97%) and 390 to 556 new patient inquiries excluding ads (+43%). These measures come from separate data sources. Avoid claiming year-over-year growth or attributing each inquiry to a click. Keep the source links out of the first email.

## Instantly fallback

The separate legacy CSV path still requires a reviewed, hosted report and manual approval. The report stays internal until requested. Older campaigns using introduction, findings, opportunity or reportURL must be remapped and tested while paused before importing the new first-email fields. Disable open and click tracking, enable plain text and retain sender identification, mailing address and unsubscribe handling.

Filter by market, industry or stage. Export includes only approved prospects on the current page, up to 25. A changed record cancels the batch. Approval locks the record until withdrawn. Exported means a file was claimed. Sending and reply tracking occur separately. If a download was interrupted, open the exported record and choose **Recover CSV** after confirming it has not been imported. Recovery checks the current version and client conflicts.

Import into a paused campaign. Map Email, First Name and Company Name to native fields and the other headers to case-sensitive custom variables. Use the first-name variable from Instantly's field picker. Set the subject to `{{subjectLine}}`. Preview each message and verify the sender, signature, business address, opt-out and stop-on-reply settings before any authorized launch.

```text
Hey {{firstName}},

{{observations}}

{{caseStudy}}

{{closing}}
```

Track interested, booked, won and closed stages manually. Suppressions are permanent in Sales and reserve the saved domain and email. Stop active sends and suppress in Instantly separately. An exported file cannot be recalled by the app.

## Checks

Use the repository's npm lockfile and test environment variables. Run the Sales unit and route checks with `npm test -- src/lib/sales src/components/sales src/pages/Sales.test.tsx`, then run the full test suite and build. No provider or production credentials are necessary.

## Open-source choices

Before adding a discovery or reporting component, check GitHub for existing implementations. Review maintenance, license, runtime compatibility, privacy and operating cost. Document what was reused and why.

| Project | Decision |
| --- | --- |
| [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) and [OpenFreeMap](https://github.com/hyperknot/openfreemap) | Used for the report. Keep [printed attribution](https://openfreemap.org/) visible. On-demand map rendering is isolated from the existing client Leaflet map. |
| [tldts](https://github.com/remusao/tldts) | Used for related domain checks, including private suffix handling for tenants on shared hosts. |
| [parse5](https://github.com/inikulin/parse5) | Parse static pages without running scripts. A bounded reader limits links, response size and host access. |
| [Apify JavaScript client](https://github.com/apify/apify-client-js) and [DataForSEO TypeScript client](https://github.com/dataforseo/TypeScriptClient) | Use fixed REST endpoints for the limited pilot operations so each paid request maps to a reservation with no automatic retries. Cap the Apify run separately. |
| [Crawlee](https://github.com/apify/crawlee), [Cheerio](https://github.com/cheeriojs/cheerio) and [Google Maps Scraper](https://github.com/gosom/google-maps-scraper) | Revisit if coverage requires a browser or a larger crawl. The current pilot uses static pages and provider APIs. |
