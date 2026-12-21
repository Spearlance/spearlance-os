# Outbound sales pilot

Sales at `/sales` opens on **Automation preview**. A fictional batch runs as soon as the screen loads. Watch the decisions and first emails, try different campaign limits, pause the simulation or inspect what happens after a reply. No person needs to enter, choose or approve individual contacts for this simulation. **Research tools** preserves the separate admin queue and reviewed CSV fallback.

No live discovery, report delivery, scheduled worker, account changes or sends are enabled. The simulation uses in-memory inputs and has no connection to the saved queue. It never marks a record approved or exported. Both views sit behind the admin and feature checks.

## Discovery and qualification

Use Node 22.16 or later with the development dependencies installed via `npm ci`. Run `npm run sales:research` to replay the fictional provider responses used by the preview. This mode requires no keys, opens no network connections and writes no records. Inspect the counts and each draft or exclusion reason in the output. The preview also exposes the qualification evidence for each draft.

The physical therapy pilot defaults to 20 listings in Concord, NH. The Dev worker can search a different city or request a deeper DataForSEO sample. It screens the office, specialty, domain, exclusions and reputation (4.5 stars and 100 reviews). Discovery order is never used as the rank in a report. An empty provider response requires investigation.

### How Eve participates

Use **Eve replay** to compare four simulated Apify outcomes. Matching mailbox checks can produce a draft. An absent address, a disagreement or a catch-all stops the replay before visibility measurements. The example runs entirely in the browser. In the Dev worker, the server contacts the separate [Sales Eve app](../tools/sales-agent/README.md). The fulfillment agent, its tools, client accounts and conversations stay separate.

The worker checks up to six static pages first. If evidence is missing, Eve can select up to three new links per round, within a total of six additional reads. The worker enumerates allowed practice links and checks every destination. Each question contains the practice, market, reason and eligible path names. Public bio slugs can contain names. Raw pages, mailbox details, client data and provider credentials stay out of Eve. Treat company names and paths as untrusted inputs.

A practice must have an office match, a credentialed owner, at least five clinicians, an active physical therapist opening and a relevant service page. Hiring and team size are signals of growth and scale. Revenue remains unknown. These checks precede paid contact lookups. A contact whose mailbox worked in a separate test can still fail the campaign screen.

In Apify contact mode the worker prioritizes links on staff cards that mention marketing or ownership. It can follow a matching office page from Maps after removing tracking parameters. Each destination must pass the same-host, public HTTPS, robots and size checks. An owner who also directs marketing can resolve competing owner roles. A last initial requires a dedicated bio with a matching first-name address. Never expand an initial. A founder story or a marketing title alone cannot establish current clinical ownership.

When the listing includes a street, the server can also check the [CMS NPI Registry](https://npiregistry.cms.hhs.gov/api-page). Require one active organization matching the practice name or registered business name and exact office, including suite. The official must explicitly be an owner. Match the name and clinical credentials against a dedicated bio or linked staff card. The registry supports an ownership claim and cannot establish current licensure. The free lookup uses the existing zero-cost decision checkpoint.

A report uses nine Maps searches spaced 1.4 km apart, one organic page check and three ChatGPT questions. Eve selects an opening, measured finding and matching recommendation from the options for that practice. The worker rejects unsupported choices and rebuilds text from verified measurements. It stores choices in private evidence and checks them again when a draft is opened or exported. A changed finding or recommendation invalidates the selection and restores the normal draft. A failed editorial decision holds the practice. No model-generated HTML, link or arbitrary claim is accepted.

### Screen practices without a contact provider

Run `npm run sales:research -- --dev-screen` on an authorized Dev day. This command needs only the following server settings and the existing Dev controls.

- Set `SALES_RESEARCH_ENABLED=true`, `SALES_MAP_SOURCE=dataforseo`, `SALES_RESEARCH_DATE`, `SALES_MAX_USD`, `SALES_DEV_SECRET`, `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD`. Use the market and depth settings below. Leave mock and contact modes unset or off. If present, `SALES_EVE_MOCK` must be `false`.
- Use the same private pilot switch, exclusions and cumulative spending cap as the full worker. The two commands have separate campaign fingerprints and cannot share the same UTC day. The screening command reserves $0.005 for one Maps discovery request. Public page checks and CMS lookups use zero-cost checkpoints. A pause prevents new claims, including the next page check. An in-flight request can finish.
- The worker reads up to nine pages per practice, checks the city and clinical owner, and looks for team size, hiring and service evidence. A street address lets it consult the CMS organization registry. A registry office match means an organization with a listed owner matched the office. It does not prove current licensure or mailbox ownership.
- The private daily ledger holds the domain and decision. For a practice that passes the screen it also holds the page URLs, owner profile URL, and flags for an office match in CMS and a published address. No raw practice pages or email addresses go into the decision. Only totals and reasons print to the console. The daily retention rules below apply.
- A published address still needs verification. A missing address remains a research task. The screen never requests an email lookup, mailbox check, Eve decision, visibility audit, report, sales record, export or send. The existing full worker independently rechecks the evidence and exclusions before proceeding.

### Contact costs

Contact lookups are disabled by default. Merely setting a Maps token or Hunter key never enables contact research. Choose either Apify contacts or Hunter free mode for a Dev run. The worker rejects combining them. With both off, discovery and Eve can still consume their allowances, but unverified addresses stop before the visibility report and draft.

With Apify enabled, use the direct practice address from the public profile first. Otherwise Eve can request [GetProspect](https://apify.com/getprospect/decision-maker-finder). The server sends one practice domain with a bounded list of job titles. It requires an exact match to a known full name and domain, a relevant current title and a direct business email. Ambiguous results, personal addresses, unrelated parent companies and shared mailboxes stay on hold. No actor can confer ownership.

An optional [DataForSEO organic search](https://docs.dataforseo.com/v3/serp/google/organic/live/advanced/) can follow a single explicit GetProspect no-match for that domain. It sends the public owner name and practice domain in a quoted search. The result title must name the person and the description must label one direct address. The worker keeps the candidate and source host, discards snippets and never visits result links. Multiple distinct candidates, conflicting rows and errors stop the lookup.

Check exclusions before verifying the address with both [PomLabs](https://apify.com/pomlabs/email-verifier) and [PNDA](https://apify.com/pnda/email-verifier). Only matching positive responses for the same address advance. Check the result date when available and bind both receipts to one UTC day. Missing checks, catch-all domains, inconclusive responses and disagreements produce holds. SMTP checks cannot guarantee delivery or establish who reads an inbox. No emails are sent.

| Step | Reservation per practice |
| --- | ---: |
| GetProspect, only if needed | $0.030 |
| Optional public search, only after no match | $0.005 |
| PomLabs | $0.005 |
| PNDA | $0.010 |

Each Apify call sets its own maximum charge. The first verifier consumes one daily verification slot. The second reserves spend separately. Both steps can replay from the Dev ledger independently. The full contact path reserves up to $0.05 per practice before discovery, Eve, visibility and hosting costs. These figures describe the worker’s spending controls.

In optional Hunter free mode the server can request a [published match](https://hunter.io/api-documentation/v2#email-finder-found) with current public attribution, a score of at least 90 and a separate verifier. The server checks [Hunter account information](https://hunter.io/api-documentation/v2#account-information) inside each new contact step before sending the owner's details. It requires the Free plan and a shared credit pool of at most 50. Require 1.5 credits left for Finder including the separate verification allowance. Require 0.5 before each verification. No balance, inconsistent data, a paid plan, a larger pool, split quotas or a failed check holds the contact. Finder's included status lacks the detailed mailbox checks the worker requires. A completed lookup replays without another account check or credit use.

The balance check is a snapshot. No plan changes, purchase of credits or automatic top-ups are part of this integration. A blocked check records a hold for the day. The internal reservation remains in the conservative budget even if Hunter consumed zero credits. Do not change providers in the middle of a UTC run.

### Run a local Eve test

Install npm dependencies at the repository root. Use Node 26 for the Eve app. The commands below build and run a separate loopback server with a scripted model, fictional practices, a mock Finder and a mock verifier. They need no API keys. They test transport, evidence checks and the draft, without measuring live model quality.

```sh
npm ci --prefix tools/sales-agent
npm run typecheck --prefix tools/sales-agent
npm run build --prefix tools/sales-agent
npm test --prefix tools/sales-agent
node tools/sales-agent/tests/with-mock.mjs npm run sales:research -- --eve-replay
```

### Optional Dev run

Use the Dev migrations in Rollout below. Keep this mode disabled until the server has an approved budget and current pricing. Install Playwright Chromium with sandbox and WebGL support in an isolated environment. Supply settings through the server environment only. Do not use Vite keys.

| Worker setting | Purpose |
| --- | --- |
| `SALES_RESEARCH_ENABLED=true` and `SALES_EVE_MOCK=false` | Required for the explicit Dev command. The service must agree on the mode. |
| `SALES_RESEARCH_DATE` | One authorized UTC day in YYYY-MM-DD format. A later date requires new configuration. |
| `SALES_DEV_SECRET` | Server key for the Dev project pinned in `scripts/sales/devResearch.ts`. The outbound feature must also be enabled. |
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | Visibility checks and optional Maps discovery. |
| `SALES_MAP_SOURCE` | Use `dataforseo` or `apify`. Apify also requires `APIFY_TOKEN`. |
| `SALES_RESEARCH_MARKET` | Optional. Choose one exact city name from the list below. Defaults to `Concord, NH`. |
| `SALES_DISCOVERY_DEPTH` | Optional. Defaults to `20`. Only DataForSEO Maps supports `100` in this pilot. A larger sample can consume more of the same daily research budget. |
| `SALES_APIFY_CONTACTS` | Set to `on` for registry checks, GetProspect and both verifiers in the full worker. Requires a server-only `APIFY_TOKEN` even with DataForSEO Maps. Defaults to `off`. Public screening uses the registry separately. |
| `SALES_PUBLIC_CONTACT_SEARCH` | Optional `on` only with Apify contacts. Permits one quoted name and domain search after an explicit no-match. Defaults to `off`. |
| `SALES_HUNTER_MODE` | Defaults to `off`. Only `free` opts in. In free mode supply `HUNTER_API_KEY` on the worker only. |
| `SALES_EVE_URL`, `SALES_EVE_BEARER` | Private HTTPS origin without a trailing slash, or loopback during local development, and a dedicated bearer shared with the Sales app. Configure the model key only on the Sales app. |
| `SALES_EVE_MICROS` | Positive integer allowance for each decision in millionths of one US dollar. |
| `SALES_FINDER_MICROS`, `SALES_VERIFICATION_MICROS` | Required in free mode only. Positive integer reservations for lookup and verification in the same units. These never authorize paid Hunter use. |
| `SALES_MAX_USD` | One campaign and one fixed daily allowance up to $5. Set provider-side limits too. |
| `SALES_STATE_DIR` | Absolute path to a pre-existing private directory with mode 0700 for rendered reports. Protect it and its backups. |

Supported markets are `Concord, NH`, `Charlotte, NC`, `Austin, TX`, `Denver, CO`, `Tampa, FL`, `Phoenix, AZ`, `Atlanta, GA`, `Raleigh, NC`, `Nashville, TN`, `Columbus, OH` and `Dallas, TX`. Each market has a fixed search center. The worker requires listings in the selected city and state. It uses that same market in report prompts.

For a larger Austin sample set `SALES_RESEARCH_MARKET="Austin, TX"`, `SALES_MAP_SOURCE=dataforseo` and `SALES_DISCOVERY_DEPTH=100` before the first run of the UTC day. Keep these settings fixed for all resumes that day. Changing the market or depth requires a new UTC day. The daily spend and mailbox limits still apply.

`npm run sales:research -- --dev-research` starts or resumes the Dev run. No trigger or scheduled task is installed. Set the enable flag to false to prevent another run. Disabling the database feature flag blocks new operations. Reconcile any in-flight work separately.

### Pause and cumulative pilot limit

The private `sales_research.pilot` row starts paused with zero allowance. Before use, run the rollback-only SQL test on an empty ledger. A privileged Dev operator sets `max_micros` to the approved remaining allowance after accounting for earlier charges and uncertain costs. All amounts are millionths of a US dollar. The pilot total survives daily cleanup. Both the daily and cumulative limits apply.

Enable the pilot only for an approved research run. Set `enabled` to false in this row to block new claims. Leave the outbound feature flag enabled while reconciling in-flight receipts. A reported overage freezes the entire pilot. Do not refund reservations during cleanup. The worker has no access to Instantly and Dev exclusions alone cannot establish permission to send.

### Resume and reconciliation

- The Dev server reserves estimated costs atomically before each external operation. The migration serializes competing claims, bounds new mailbox checks to ten per UTC day, fixes the budget and campaign configuration for the day, and freezes further claims on a reported overage. Only DataForSEO reports a per-request price to this worker. Reservations are estimates and do not guarantee an external billing ceiling.
- Relaunch with identical settings on the same UTC day. The worker rechecks exclusions and public pages, then reuses completed results for identical requests. Each Eve decision has its own session. The durable record is the Supabase checkpoint. No step may assume that a lost response means a call was free.
- A pending claim blocks replay of that operation even across dates. Inspect the private row, vendor receipt or matching Dev record. Reconcile only a confirmed result through the server finish function. If the result cannot be determined, leave the reservation pending. No automatic retries or expiry of ambiguous charges.
- Decisions record a domain and outcome. Only eligible drafts get an attributed private report and a fresh, unapproved research record. A failed insert can leave a private report. Re-rendering replaces the file atomically. Check the queue and the save reservation before retrying. Never use a completed research step as proof of delivery.
- The next active day clears prior response payloads, which may include owner contact details. Use the cleanup procedure in the migration for idle periods and at shutdown. Purge obsolete local reports separately. Review model and hosting retention before enabling the service.

## Unattended operation

1. Set the specialty, area, fit criteria, evidence standards, case study, daily contact and research limits and allowed Instantly inbox pool once per campaign. The example uses 4.5 stars, 100 reviews and up to ten new contacts per day. These are adjustable examples. They are not live limits.
2. `planOutreach` compares provider exports by website, checks the target area, industry and reputation, excludes clients, opt-outs and prior contact, and limits a batch to one eligible owner per domain family. A missing exclusion snapshot holds the batch. Different tenants on a private suffix stay separate.
3. Match one office to its own search results and a verified owner with a business email on that domain. Require scale and growth evidence, same-day measurements and a real visibility gap. Imported names, approval flags and estimates cannot prove ownership. Incomplete research or stale measurements wait for fresh data. The score cannot authorize a send.
4. `planInstantlyImport` prepares only the eligible contact fields and plain-text first email variables. No per-recipient sender choice or approval. The campaign pause, research budget status, remaining first-contact limit and healthy inbox capacity bound this batch. No report URL is required or exported by the planner.
5. `responsePlan` stops the sequence on a reply. An explicit request can receive the report once in the same thread. A meeting request goes to Sales. A bounce or opt-out takes precedence and suppresses further contact. An unclear reply stops the sequence without releasing a report.

**Before going live** provision server credentials, verify live provider responses and exclusion coverage in Dev, reconcile trial billing and agree on a recurring budget before adding a schedule. Keep prospect data separate from client fulfillment. The Dev worker has no access to Instantly history or suppressions.

Connect the Instantly API to a specifically authorized campaign. Read campaign settings and sender health, check the required footer and opt-out behavior and fail closed if a check is unavailable. Rotate the configured pool, stop on reply and suppress across campaigns. Recheck client conflicts, contact history and blocklists before dispatch. Reserve capacity and company identity atomically. Record provider receipts, reconcile uncertain responses before retrying and deduplicate reply events. A planned import has no campaign ID, makes no request and supplies no evidence of delivery. Add message retrieval, classification, fresh exclusion checks and private, on-demand report hosting before releasing any reports.

References include the [official Instantly starter kit](https://github.com/Instantly-ai/instantly-starter-kit/tree/main/docs/api), [campaign settings](https://help.instantly.ai/en/articles/6222396-campaign-settings) and [deliverability guidance](https://help.instantly.ai/en/articles/16034903-deliverability-guide).

## Rollout

1. Apply outbound_sales and then outbound_map_coordinates in Dev. It registers the feature disabled by default. Existing client and reporting tables stay unchanged. For the optional worker only, apply outbound_research_steps to Dev and run its isolated SQL test before any research that day. Its rollback refuses nonempty ledgers.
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

## Instantly pilot in Dev

Open **Sales → Instantly** or `/sales?view=instantly` as a Dev admin. The panel reads the original campaign settings and the ten most recent received events. Refresh activity reloads the database. Check Instantly for live settings. A test receipt is recorded separately. The shortlist remains in Research tools. Hold, Watch and Set aside describe the research decision only.

The connection is inbound only. The dedicated webhook covers one campaign. Neither this panel nor the receiver can enroll leads, activate a campaign, send a reply or deliver a report. The callback retains an event type, timestamps and an opaque retry fingerprint. It does not store a lead address or reply text. Use Unibox for the actual conversation. A bounce or unsubscribe event here does not update the suppression list, and no contact may be deemed eligible from this feed.

### Installation on an empty Dev pilot

1. Apply the Sales prerequisites and `scripts/sales/instantly-dev.sql` in Dev only. Deploy `supabase/functions/sales-instantly` with JWT verification disabled for that endpoint only. Authentication uses the dedicated webhook header and a service-only database function. Keep the Sales feature flag and admin checks in place.
2. Create a dedicated draft without senders or leads. Check the sequence, tracking, stop conditions, workspace and campaign IDs. Configure one campaign-scoped all-events webhook to the Dev function with a private random 32-byte lowercase hex value in `X-Sales-Webhook`. Keep that value in Instantly only. Never put it in a URL, client settings, source files or logs.
3. Provision the singleton binding through a privileged connection. Use the SHA-256 hex digest of the header string and the confirmed provider identifiers, template, settings and check time. Link existing research rows by ID. Keep all live records out of Git. An invalid binding or disabled feature rejects events.
4. With the campaign still empty, allow a brief test window via `test_until` and set `accepting` to true. Use the Instantly webhook test. Confirm `tested_at` changed and the activity count did not. Clear `test_until` immediately. During testing, signed requests only record a timestamp. Run the rollback test in `scripts/sales/instantly-dev.test.sql` outside the window. To disconnect, pause the dedicated webhook in Instantly and set `accepting` to false.

Keep the worker paused. Before any separately authorized launch, recheck direct inboxes, fresh evidence, report readiness, clients, historical contact, blocklists and reply routing. Recheck other workspace-wide webhooks. The only campaign variables are the native first name and the four existing Sales copy fields.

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
| [Eve](https://github.com/vercel/eve) | Use a separate authenticated app for bounded research and writing decisions. Mock sessions exercise the HTTP contract without a model key. |
| [parse5](https://github.com/inikulin/parse5) | Parse static pages without running scripts. A bounded reader limits links, response size and host access. |
| [Apify JavaScript client](https://github.com/apify/apify-client-js) and [DataForSEO TypeScript client](https://github.com/dataforseo/TypeScriptClient) | Use fixed REST endpoints for the limited pilot operations so each paid request maps to a reservation with no automatic retries. Cap the Apify run separately. |
| [Crawlee](https://github.com/apify/crawlee), [Cheerio](https://github.com/cheeriojs/cheerio) and [Google Maps Scraper](https://github.com/gosom/google-maps-scraper) | Crawlee and Cheerio helped test contact extraction. The worker reuses its existing static parser and bounded reader. No second crawler or separate paid contact scraper is required. |
| [NPI Lookup](https://github.com/aarondutton-grc/nppes-npi-lookup) and [Extruct](https://github.com/scrapinghub/extruct) | Tested registry and structured data coverage. The worker uses the CMS API directly and checks visible staff evidence. Metadata alone cannot authorize a contact. |
