---
name: website-qa
description: "Use for independent website checks, device coverage, draft versus live comparisons, migration redirects and regression review."
metadata:
  version: "1.0"
---

# Verify the exact website version independently

Use the verified client and brief. Read-only. Reject a mismatched target. Record environment, URL, version or capture time, device, expected result, observation and evidence for each check. Use one of **passed**, **failed**, **unverified** or **skipped**. Skipped requires an explicit scope exclusion. Missing proof is unverified.

1. Reconcile the requested pages, shared components and journeys with the inventory. For migrations check old URL, intended destination, redirect and final content. Flag wrong-client details in canonical tags, social previews, schema, hidden content, phone links and form routing. Never reproduce another client's data in the report.
2. For Duda verify native controls, binding and rendered result using the available read tools. A template cannot prove a generated page's title or body. Inspect actual child URLs or leave them unverified. A preview-only screenshot cannot establish live behavior.
3. Check affected pages on desktop, tablet and phones including 360 and 390 pixel widths. For a full launch include desktop widths 1024, 1280 and 1440 where available. Inspect actual images, including below the fold. Flag clipped embeds, hidden text, duplicated navigation, overlapping controls and inaccessible targets. State which devices, pages and interactions could not be examined.
4. Check primary links and the journey through navigation, overlays, forms and error recovery. Record keyboard behavior and real destinations only when observed. A visible form or configured recipient cannot prove delivery. Never submit a form, book, call, trigger tracking tests or use an unapproved browser. Flag unavailable interaction or delivery evidence.
5. Recheck each defect on the same page, environment, check and device against the corrected version. Mark fixed only on a new verified pass. A missing row, changed sample or unavailable mobile screenshot leaves the finding open. Invalidate earlier review after further edits.

Report tested counts against expected counts, launch blockers first, then each affected URL, severity, evidence, remediation and retest. For the requested stage return `fail` for a required failure or unverified required check. Distinguish missing evidence from a confirmed defect. A limited pass covers only the specified stage and grants no release permission.
