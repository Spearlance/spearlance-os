# Outbound sales pilot

Sales is an internal prospect queue at `/sales`. Admins can research a company, approve a report and export email fields. It uses the signed-in app session. It never creates a client, starts a campaign, publishes a report, calls a paid provider or sends an email.

## Rollout

1. Apply outbound_sales and then outbound_map_coordinates in Dev. It registers the feature disabled by default. Existing client and reporting tables stay unchanged.
2. Run the matching SQL test under `supabase/migrations/tests` in Dev with an existing administrator. It rolls back the test records and the temporary flag change. Verify the result shows passed and both anonymous permissions are false.
3. Enable `outbound_sales` in the Dev feature flags and reload the preview. Check the Sales menu and direct URL with an administrator and a client. Only the administrator should see the queue. The database independently requires the admin role and the enabled flag.
4. Use a fictional prospect to check the review and download flow. Keep demo data out of campaigns. Production rollout requires separate approval.
5. Disable the flag to stop reads and writes without losing opt-outs. Roll back in reverse order. The down migrations preserve populated records. Keep any downloaded CSVs private and remove obsolete copies.

## Discovery

Use **New prospect** or **Import discovery JSON**. Select files together to compare their coverage in one preview. The combined limit is 10 MB. The browser reads each file locally. Only the business fields you review and save enter Sales.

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

## Instantly

Filter by market, industry or stage. Export includes only approved prospects on the current page, up to 25. A changed record cancels the batch. Approval locks the record until withdrawn. Exported means a file was claimed. Sending and reply tracking occur separately. If a download was interrupted, open the exported record and choose **Recover CSV** after confirming it has not been imported. Recovery checks the current version and client conflicts.

Import into a paused campaign. Map Email, First Name and Company Name to native fields and the other headers to case-sensitive custom variables. Use the first-name variable from Instantly's field picker. Set the subject to `{{subjectLine}}`. Preview each message and verify the sender, signature, business address, opt-out and stop-on-reply settings before any authorized launch.

```text
Hey {{firstName}},

{{introduction}}

{{findings}}

{{opportunity}}

Here’s the full report. {{reportURL}}

{{caseStudy}}

{{closing}}
```

Track interested, booked, won and closed stages manually. Suppressions are permanent in Sales and reserve the saved domain and email. Stop active sends and suppress in Instantly separately. An exported file cannot be recalled by the app.

## Checks

Use the repository's npm lockfile and test environment variables. Run the Sales unit and route checks with `npm test -- src/lib/sales src/pages/Sales.test.tsx`, then run the full test suite and build. No provider or production credentials are necessary.

## Open-source choices

Before adding a discovery or reporting component, check GitHub for existing implementations. Review maintenance, license, runtime compatibility, privacy and operating cost. Document what was reused and why.

| Project | Decision |
| --- | --- |
| [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) and [OpenFreeMap](https://github.com/hyperknot/openfreemap) | Used for the report. Keep [printed attribution](https://openfreemap.org/) visible. On-demand map rendering is isolated from the existing client Leaflet map. |
| [tldts](https://github.com/remusao/tldts) | Used for related domain checks, including private suffix handling for tenants on shared hosts. |
| [Apify JavaScript client](https://github.com/apify/apify-client-js) | Use exported JSON for the pilot. Reserve the client for a future server-side collector with separate run and spend limits. Keep API tokens out of the browser. |
| [Crawlee](https://github.com/apify/crawlee) and [Cheerio](https://github.com/cheeriojs/cheerio) | Candidates for a separate Node worker to find owner biographies, credentials and hiring evidence. Preserve source URLs and structured data. Require review before accepting an inferred claim. |
| [DataForSEO TypeScript client](https://github.com/dataforseo/TypeScriptClient) and [Google Maps Scraper](https://github.com/gosom/google-maps-scraper) | Keep the DataForSEO input format and current rank collector. The other tool is a discovery candidate only, subject to data rights and operating cost review. No live collection enabled. |
