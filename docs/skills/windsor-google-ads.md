---
name: windsor-google-ads
description: "Playbook for pulling Google Ads and Google Search Console data through the Windsor.ai connector: keyword reports, search terms, spend, conversions, and live responsive search ad copy. Use this whenever a task involves Windsor.ai, or asks for a client's Google Ads keywords, search terms report, ad copy, headlines, descriptions, spend, CPA, or impression share, even when the user just says 'pull the keyword list for [client]', 'what are we spending on', 'can you see our ads', or 'what's in the account'. Also use for Search Console query data pulled via Windsor. It encodes the connector's field-combination restrictions, ID formats, and the fields that silently return garbage, so the calls work on the first try instead of the fourth."
---
<!-- Source: Spearlance shared skills folder (Google Drive), doc id 10mSc1D23iqbnsCAi5kR7dvCyPeqEWZH5AedL0XTjaLQ, copied 2026-12-12. The Drive doc is the source of truth. -->

# Windsor.ai: Google Ads and Search Console

Windsor is a thin proxy over the Google Ads API. Most wasted calls come from three things: not knowing a field exists, combining fields that cannot be queried together, and trusting a field that returns nonsense. This skill fixes all three.

## Loading the tools

Windsor tools are deferred. tool_search matches on the tool *description*, not the name, so searching for the tool name often fails.

tool_search("windsor.ai get data connector") loads get_data, get_fields, get_options, and others, but **not** get_connectors.

To get get_connectors, search its description text: tool_search("Windsor.ai List connectors, their accounts, write actions, and options")

Load get_connectors and get_fields first. You need both before any real query.

## Account IDs

get_connectors(include_actions=False, include_options=False) returns every connected account. The ID formats differ by connector and both are literal:

| **Connector** | **ID format** | **Example** |
| :-: | :-: | :-: |
| google_ads | dashed customer ID | 395-881-9154 |
| searchconsole | full URL with protocol and trailing slash | https://www.example.com/ |
| googleanalytics4 | bare property ID | 297544863 |

The Search Console connector slug is searchconsole, not google_search_console.

## get_fields is a discovery tool, not just a validator

You cannot guess field names, and the full field list is enormous. The trick: pass get_fields a **candidate list of plausible names**. It silently drops the ones that do not exist and returns only the real ones with their descriptions.

```
get_fields(connector="google_ads", fields=["headline","description","ad_id","final_url","creative"])
```

This is the fastest way to find out that headline does not exist but ad_id does. Two or three probing calls beat one failed get_data.

Beware near-misses. On google_ads, the field literally named description is the description of a *user list*, not ad copy. Ad copy lives under the long ad_group_ad_ad_* names below.

## Field combination restrictions (the main time sink)

get_data will hard-error if you request fields that Google will not put in one report. The error names the offending combination but not which field to drop. Known incompatible groups:

- **Search terms are their own report.** search_term cannot be combined with keyword_text, match_type, campaign, or adgroup. Pull search_term with metrics only, then join to keywords yourself if needed.
- **Ad assets are their own report.** ad_group_ad_ad_responsive_search_ad_headlines cannot be combined with campaign, path1, path2, ad_strength, or ad_type. It *can* be combined with adgroup and ad_id.
- Headlines and descriptions can each be pulled with adgroup + ad_id, but pull them in separate calls if a combined call errors.

When you hit the error, cut the request down to the one field you actually need plus a single identifier, and widen from there.

## Working recipes

**Keyword performance**

```
get_data(connector="google_ads", accounts=["395-881-9154"], date_preset="last_3m",
  fields=["campaign","campaign_status","adgroup","keyword_text","match_type","keyword_status",
          "impressions","clicks","ctr","average_cpc","spend","conversions",
          "cost_per_conversion","quality_score","search_impression_share"],
  filters=[["campaign_status","eq","ENABLED"]])
```

**Search terms** (note: no keyword or campaign fields)

```
get_data(connector="google_ads", accounts=[...], date_preset="last_3m",
  fields=["search_term","impressions","clicks","spend","conversions"],
  filters=[["clicks","gt",0]])
```

**Live RSA copy** (two calls)

```
get_data(..., fields=["adgroup","ad_id","ad_group_ad_ad_responsive_search_ad_headlines"])

get_data(..., fields=["adgroup","ad_id","ad_group_ad_ad_responsive_search_ad_descriptions",
                      "ad_group_ad_ad_final_urls"])
```

Both asset fields return a **stringified JSON array**, not a list. Parse it:

```python
import json

assets = json.loads(row["ad_group_ad_ad_responsive_search_ad_headlines"])

for a in assets:

    print(a["text"], a["assetPerformanceLabel"])
```

assetPerformanceLabel is PENDING until Google has enough data to rate an asset. If *every* asset in an account is still PENDING after a full quarter, the account has too many ads for its click volume and nothing can learn. That is a finding worth reporting.

**Search Console queries**

```
get_data(connector="searchconsole", accounts=["https://www.example.com/"], date_preset="last_3m",
  fields=["query","clicks","impressions","ctr","position"],
  filters=[["impressions","gt",5]])
```

## Fields that lie

Three fields return values that look plausible and are not:

- **quality_score** returns a value summed across days in the window (343, 259, 120), not the 1 to 10 scale. Unusable for a report. Ignore it or pull a single-day window.
- **search_impression_share** floors at 0.0999. Any value at exactly 0.0999 means "below 10 percent" and could be far worse. Say so rather than reporting it as 10 percent.
- **branded_vs_nonbranded** on searchconsole classifies by matching the *domain string* against the query, and it misfires constantly. A site at gamegen.com gets the query gamegen tagged nonbranded. Classify brand terms by hand.

## Reconcile spend before you trust the search terms report

Sum spend from the keyword report and from the search terms report. They will not match. Google withholds search terms below a privacy threshold, so the search-terms total is always lower.

The gap is a metric in itself. If search terms only account for 55 percent of spend, then 45 percent of the budget is going to queries nobody can audit, which is a direct argument against loose phrase match on head terms. Report the percentage.

Also note this changes how you read per-keyword conversions. A phrase-match keyword showing 27 conversions whose *visible* search terms converted almost nothing means those conversions came from the hidden tail. Treat that keyword's performance as unverified rather than good.

## Date presets

last_Xd, last_Xw, last_Xm, last_Xy, last_year, this_month, this_year. Append T to include today (last_7dT). Or pass date_from / date_to as YYYY-MM-DD.
