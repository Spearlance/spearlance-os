# Outbound sales pilot

Sales is an internal prospect queue at `/sales`. Admins can research a company, approve a report and export email fields. It uses the signed-in app session. It never creates a client, starts a campaign, publishes a report, calls a paid provider or sends an email.

## Rollout

1. Apply only the new outbound_sales migration in Dev. It registers the feature disabled by default. Existing client and reporting tables stay unchanged.
2. Run the matching SQL test under `supabase/migrations/tests` in Dev with an existing administrator. It rolls back the test records and the temporary flag change. Verify the result shows passed and both anonymous permissions are false.
3. Enable `outbound_sales` in the Dev feature flags and reload the preview. Check the Sales menu and direct URL with an administrator and a client. Only the administrator should see the queue. The database independently requires the admin role and the enabled flag.
4. Use a fictional prospect to check the review and download flow. Keep demo data out of campaigns. Production rollout requires separate approval.
5. Disable the flag to stop reads and writes without losing opt-outs. The matching down migration refuses to drop a populated table. Keep any downloaded CSVs private and remove obsolete copies.

## Research

Use **New prospect** or **Import Maps JSON**. Import accepts completed DataForSEO Google Maps Advanced JSON responses up to 10 MB. It filters shared directories and known domains. Review suggestions one at a time. Only saved records persist. A single search result never fills in a grid.

Prioritize established owner-led firms with expert credentials, hiring or expansion signals and a weak search presence. Capture the supporting profile, size and growth evidence. Label estimates. Company size, revenue and growth plans must be verified in conversation. Do not include patient information.

- Use one exact service query, market and date. Enter nine Maps positions in grid order. X means outside the first 100. Leave incomplete results blank and rerun them. These positions measure Maps, not a Google local pack.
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
