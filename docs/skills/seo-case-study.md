---
name: seo-case-study
description: "Find and build winning SEO/marketing case studies from real client data across Windsor.ai (Google Search Console), Duda form submissions, and DataforSEO. Use whenever the user wants to prove results, pull a client's improvement numbers, or asks things like 'find me a case study for [site]', 'do we have a win we can show', 'year over year clicks', 'how are their leads trending', 'is there a story here', or hands over a client URL to see if the results are share-worthy. Pull this in even when the word 'case study' is not used but the intent is measuring or proving a client's growth. It captures which metric is actually the winner, the 16-month GSC limit, and the form-spam filtering step so the numbers survive the client checking their own dashboard."
---
<!-- Source: Spearlance shared skills folder (Google Drive), doc id 1uprc_mZjURYdOTqKz7kKvSlnCVw0ND3H6QsraPuVzA0, copied 2026-12-12. The Drive doc is the source of truth. -->

# SEO Case Study Finder

The job is to find the number that is BOTH true and impressive, then frame it so it holds up when the client opens their own Search Console or inbox. A case study that gets disproven is worse than no case study. Every client has a different-shaped win (or no win yet), so the method is: pull the real data, run the standard comparisons, and let the strongest defensible metric lead.

This pairs with two sibling skills. Use dataforseo for the connector mechanics (deferred tool loading, location formatting, result parsing). Once a winner is found, spearlance-client-deck turns it into slides in house style.

## The three data sources and their jobs

| **Source** | **Tool** | **Gives you** | **The catch** |
| :-: | :-: | :-: | :-: |
| Google Search Console (via Windsor.ai) | Windsor.ai:get_data, connector searchconsole | Clicks, impressions, CTR, average position by month | **16-month retention.** date_from cannot exceed ~16 months back. This is the clicks-and-position engine, but it cannot reach an older "first year." |
| Duda forms | Duda:list_form_submissions | Actual lead volume, the closest thing to revenue | Needs the internal site ID, not the domain. Full of PII and spam. Big results get written to a file. |
| DataforSEO | see the dataforseo skill | Keyword-level rankings, keyword count, competitor overlap | Gives ranked positions, not GSC clicks. Best for enriching a story ("now ranks #3 for [term]") and as the fallback when GSC is not connected. |

Clicks and leads are the headline currencies. Rankings and impressions are supporting evidence. Reach for DataforSEO when GSC is missing or when a "we now rank #X for [keyword]" line would sharpen the story.

## Workflow

### 1. Resolve the site

For GSC: the Windsor account is the full URL, e.g. https://www.clientdomain.com/. If it is not connected, get_data errors and lists the configured accounts. That is the definitive check. To add one, the client's Search Console must be granted to Windsor at windsor.ai/onboard (datasource: searchconsole).

For Duda: you need the internal site ID (e.g. 8fc8cfa4), not the domain. If the user gives it, use it. Otherwise Duda:get_site_details with the domain resolves it and also returns first_published_date, which anchors the relationship timeline.

### 2. Pull Search Console (clicks + position)

Load the Windsor tools with tool_search first (they are deferred). Then:

```
Windsor.ai:get_data(

  accounts=["https://www.clientdomain.com/"],

  connector="searchconsole",

  date_from="<~16 months ago, 1st of month>", date_to="<today>",

  fields=["year_month","clicks","impressions","ctr","position"])
```

Save the monthly rows and run scripts/gsc_compare.py rows.json. It computes year-over-year on the overlapping months (the only clean same-season comparison inside the window) plus half-over-half, and prints position phrased the right way round.

### 3. Pull the form leads

```
Duda:list_form_submissions(site_name="<siteId>", from="<launch or 2 years>", to="<today>", limit=2000)
```

Large results are stored to a file under /mnt/user-data/tool_results/. Never eyeball it. Run scripts/analyze_forms.py <file> to separate genuine leads from spam and print the period comparisons. For a LOCAL service business, pass --local-zips and --local-cities so out-of-market solicitations get filtered (see the script header). Pass --launch YYYY-MM if you know the true start.

### 4. Enrich with DataforSEO (optional)

If the story needs a concrete ranking proof point, or GSC is not connected, follow the dataforseo skill to pull ranked keywords and positions. A line like "now ranks on page one for [X high-intent terms]" strengthens a visibility story.

### 5. Pick the winner and frame it

Compute several windows, then lead with the strongest POSITIVE one that survives scrutiny. See the decision guide below.

## Which metric is the winner (the shape of the story)

Different sites win on different axes. Diagnose the shape before choosing the headline:

- **Clicks up year over year** -> lead with clicks. The cleanest story. (Example seen: clicks +103%, rankings from page 4 to page 2.)
- **Clicks flat but impressions and position up** -> this is a visibility and rankings story, not a clicks story. Lead with impressions growth and the position jump, and name CTR recovery as the next phase. Do NOT force a clicks percentage; a client will see clicks did not move. (Example: impressions +37%, position improved ~a third, clicks flat because CTR compressed.)
- **Leads up even when traffic looks flat** -> lead with qualified lead growth. Raw submission totals can look stagnant while genuine leads climb, because spam pads the totals. (Example: total submissions +12% but genuine leads +60% year over year.)
- **Nothing is up yet** -> say so. See "When to hold off."

### Position phrasing (important)

Average position improves by going DOWN, so a percentage reads backwards. Never write a bare "+50%" on position. Say "improved from ~40 to ~20", "moved from page 4 to page 2", or "cut average position in half." The gsc_compare.py output gives you the safe phrasing.

## Comparison windows

Compute more than one and pick the most defensible positive result:

- **Year-over-year, same months** is the gold standard. Seasonality cancels out. Inside GSC use only the overlapping months.
- **Relationship year 1 vs year 2** (anniversary based) is best for the "compared to when we started" story, and works on form data even when it predates the GSC window.
- **Trailing 12 vs prior 12 months** smooths noise.
- **Milestone / inflection**: if a redesign or content push shipped on a known date and rankings jump right after, a dated before/after is powerful. Confirm the work actually shipped then; do not invent the cause.

When a number holds at a similar rate across several windows, you can trust its magnitude and say so.

## Form spam is not optional to filter

Contractor and local-service inboxes routinely run 30 to 45 percent solicitation spam: estimating services, SEO and marketing pitches, subcontractor and vendor outreach, AI tools, loan and broker offers. Counting raw submissions as "leads" overstates the win and gets caught instantly when the client looks at their inbox. analyze_forms.py does the split with a keyword-plus-geography heuristic.

Report it honestly: total submissions are exact, genuine leads are a filtered estimate. State the method in one line ("leads after filtering solicitation spam"). The spam rate itself is often a useful finding and a quick-win recommendation (add a honeypot or qualifying fields).

## When to hold off (protect the relationship)

Saying "not yet" is part of the job. Flag these instead of forcing a number:

- **Site younger than ~13 months** -> no clean year-over-year in GSC. Frame as a launch-and-establish story (indexed, climbed to page X, first-winter peak) rather than a growth percentage, or wait.
- **Highly seasonal business** (snow removal, HVAC, tax) -> a period-over-period comparison is dominated by the calendar. Wait for season-over-season (e.g. this winter vs last winter) so seasonality cancels and only real lift remains.
- **A form or tracking was added mid-window** -> do not compare across its introduction; the jump is form availability, not performance. Count only forms present on both sides.
- **Partial current month** -> GSC lags a few days; note it or exclude the partial month.
- **Genuinely flat** -> say so, and point at the lever that would move it next.

## Output

Default to a tight highlights block the user can reuse, not a wall of tables:

```
[Client] - [period]

Headline: [the winning metric, e.g. "Clicks +103% year over year"]

Support: [1-2 secondary metrics, e.g. "average position improved from ~40 to ~20"]

Method note: [same-months YoY / leads after spam filtering / etc.]
```

Then offer to build it into a deck with spearlance-client-deck, or to export the clean lead list as a spreadsheet. Keep the voice honest and specific. Never use em dashes or hyphen substitutes; use commas, periods, or restructure.
