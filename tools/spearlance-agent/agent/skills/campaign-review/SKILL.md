---
name: campaign-review
description: "Use to diagnose ad spend, search terms, conversion tracking, call quality or a lead funnel. Recommendations only."
metadata:
  version: "1.0"
---

# Trace spend to a business outcome

Work read-only inside one verified account. Use `reporting-review` for comparable windows and `get_google_ads` only where enabled. No campaign changes, account connections, test submissions, calls or paid lookups.

1. Confirm objective, currency, attribution window, reporting lag and last active spend. Separate campaigns, networks and branded intent when available. Identify any mismatch in dates, account identity or definitions. Never backfill missing channels with zero.
2. Trace spend to click, landing page, successful contact, qualified lead, appointment and sale. Label the last verified stage. Separate button clicks from connected calls and form starts from successful delivery. A tag firing does not prove CRM receipt. Never request raw personal intake. Check available aggregate totals for overlapping event sources.
3. Calculate cost per qualified lead only with comparable, deduplicated qualified counts. If spend is positive and there are zero verified qualified leads, report spend and zero leads with an undefined unit cost. Compare changes against volume and conversion lag. A tracking gap takes priority over a budget recommendation.
4. Search-term decisions require actual dated query rows, campaign and network, match context, conversions, existing negatives and relevant offers. Aggregate campaign totals cannot support a negative keyword list. For authorized evidence group by intent, protect legitimate buyer variants and flag overlap. Keep any suggested exclusions narrow, with rationale and false-positive risk.
5. Compare the message to the actual landing page and intended action. For an apparent site defect use `website-review`. Separate observed facts from likely causes.

Lead with the largest supported loss, evidence, an alternative explanation, one next check and a success measure. Never claim to have applied an adjustment.
