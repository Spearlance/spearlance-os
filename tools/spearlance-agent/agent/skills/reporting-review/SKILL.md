---
name: reporting-review
description: "Use for AI visibility comparisons and internal monthly reporting. Use for a client performance report, a period comparison, or a diagnosis of changed lead volume, search or ad performance."
metadata:
  version: "1.3"
---

# Explain changes in performance

1. Confirm the selected account, location, business outcome and reporting window. Use two comparable, complete periods with explicit dates. Disclose partial days, seasonality and differences in tracking.
2. Read `get_reporting_summary` separately for each window with explicit from and to dates. Check connection and coverage by channel. Distinguish zero activity, unsynced data and missing access. Never read individual form submissions for this review.
3. Keep units separate. Show qualified leads or sales where tracked. Clicks, calls, conversions and leads can overlap. For website phone activity use `duda_read` stats when available. Label click-to-call taps separately from answered calls. Do not combine attribution systems.
4. Verify totals and changes. Show each starting value, ending value and absolute change. Divide the change by the starting value only when the baseline is positive. Use percentage points for rate differences. State the denominator. Compare search queries and pages separately when there is no joint attribution.
5. Support the leading explanation with a dated segment or page. Name the next check that could disprove it. Tie any recommendation to current commitments and existing work. Never attribute a change to an edit based only on timing.

Complete the internal report in chat automatically by default. Respect the current permissions on each tool. If a source is blocked or a request is rejected, disclose that gap and continue with authorized evidence. Lead with the business outcome, the strongest evidence, the biggest measurement gap and one next action with a success metric. Keep client-visible saves, share links, delivery, scheduling and new collection out of this review.

## Visibility and delivery checks

Keep the original monthly evidence intact. For AI results match prompt set, provider, model, market and test conditions across months. Show expected, attempted, valid and missing responses. Report mentions, recommendations and website citations separately as counts over valid responses, counting each outcome at most once per response. A failed control is unknown. With no valid responses report unavailable. Do not compare mismatched cohorts as a trend or present a saved report as a fresh scan.

Use a short summary first, followed by the comparison, business interpretation, limitations and one owned next action. Give each figure a date range, unit and source. Keep a separate internal note for unresolved QA or approval work. Review for plain spoken language, mobile readability and consistent numbers before returning a draft. For search changes use `search-watch` and for paid acquisition use `campaign-review` only if deeper diagnosis is requested. Reuse the existing evidence and avoid recursive reviews.
