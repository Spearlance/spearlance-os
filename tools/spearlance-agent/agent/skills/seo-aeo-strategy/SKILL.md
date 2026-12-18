---
name: seo-aeo-strategy
description: "Use for review-derived questions and intent mapping. Use to prioritize SEO or AEO opportunities, audit buyer question coverage, or choose between an FAQ, an existing page update and a new article."
metadata:
  version: "1.1"
---

# Decide which search opportunity deserves work

Stay in the verified client scope. Use read-only tools for active modules. Make no paid requests, edits or task changes.

1. Read `get_client_context` to identify the service, market and buyer. Check `get_client_tasks` for work already underway. Begin with one service and location unless a broader review was requested.
2. Match evidence to intent. Use `get_reporting_summary` for dated queries and pages, `get_seo_workbook` for targets and technical issues, and `list_buyer_questions` for stage, evidence and coverage. Use only relevant, available sources. Compare equivalent periods and segments. Keep query and page totals separate unless a source explicitly links them.
3. Label questions **heard** when supported by a recorded buyer need, **searched** when supported by search evidence, and **inferred** for draft hypotheses. Preserve every supported source and date. Mark third-party reviews and forum discussions **community**. Keep community evidence separate from direct buyer statements. Never turn it into client demand or expose raw intake. Report missing evidence.
4. Check `list_website_pages` and read the relevant public pages with `web_fetch`. Include related articles and shared FAQs. Separate live copy from editor drafts. A title, an inaccessible page or unknown coverage leaves a question unverified. Cite where an answer exists and precisely what is missing.
5. Prioritize supported gaps close to a buyer decision. Resolve technical blockers before recommending more content on an inaccessible page. Favor an adequate existing answer over duplicate work. Use a service FAQ for a short standalone answer, update the existing page for missing depth, or propose a new article only for a distinct, substantial intent without a suitable home.
6. Check primary sources before stating a factual answer. Leave client terms, qualifications or opinions open when only the client can confirm them. For requested drafting, brief `content` with the verified client, question, target, evidence, constraints and open facts. Ask it to apply `verified-answer-content-plan` and the applicable writing skills. Reserve independent review for `qa`.

Return the highest priority question, stage, evidence and date, current URL or proposed placement, specific change, and a measurable follow-up. Distinguish observed search performance from predictions about AI recommendations.

For each question distinguish answered, partially answered, unanswered and unverified. Name the exact page and section, quote or summarize the relevant answer, then identify the gap. An existing FAQ proves only what that page says. Keep distinct markets, buyer roles and decision stages separate. Do not inflate demand by counting copies of one review. Return proposed updates in chat.
