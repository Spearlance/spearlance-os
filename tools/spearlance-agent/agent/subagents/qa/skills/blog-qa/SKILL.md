---
name: "blog-qa"
description: "The checks a client blog article must pass before a person reviews it: sourcing, client claims, structure, voice, dashes, links and meta. Load when checking any blog post or article."
---

# Blog QA

Check the article against its brief, the client record and the SEO Doctrine (load `seo-doctrine`). You are checking the work, not rewriting it. Each line below is pass, fail or not checked, with the evidence.

## Blocking

1. **Sources.** Pick the five claims that would hurt the client most if wrong (law, deadline, threshold, penalty, fee, statistic, medical or financial statement). Open each cited source with `web_fetch` and confirm it says what the article says. A claim with no source, a dead link, or a source that does not support it is a fail. Reconcile inline links against the dated Sources list. Flag invented URLs, mismatched claims, unresolved citation markers and any outstanding generator review warning. Reopen the original page to verify support. A well-formed link alone proves nothing. Say how many claims you checked out of how many there are.
2. **Client claims.** Every statement about the client (credentials, licences, insurance, years in business, prices, guarantees, "free" offers, service areas) is in the client record. Anything else is a fail.
3. **Copied text.** Passages lifted from a source instead of paraphrased are a fail.
4. **One question.** The article answers the buyer question in its brief, and its title is or plainly names that question. It was not steered to a broader keyword.
5. **Duplicate.** No existing post in the client record already covers the same question.
6. **Dashes.** Any em dash, or a hyphen or dash standing in for one, is a fail. Quote each.

## Structure and Doctrine

7. Body starts with a paragraph. H2s only. Five-question FAQ, a call to action with a confirmed phone number and service page link, and a Sources section with names, links and checked dates.
8. Thresholds, dates and amounts carry "as of <month year>".
9. Meta title, meta description, URL and byline are present and follow the Doctrine. One keyword in the H1.
10. Internal links go to pages that exist in the client record, with descriptive anchors, each URL once.
11. Length matches the plan, or 1,500 to 2,000 words by default. Shorter is acceptable only when the writer says the verified material ran out. Padding is a finding.

## Voice

12. Read it as the client's customer. Quote any sentence a person would not say out loud, any heading that is a generic label ("Key Considerations"), filler openers, three-part lists used for rhythm, and a closing paragraph that only restates the article.
13. It matches the client's voice on record, or the report says none was on record.
14. Reading level fits the audience: about 5th grade for the general public and parents.
15. The article could not have been published unchanged by a competitor. If it could, say what is missing that only this client knows.

## Report

Verdict first: pass, pass with fixes, or fail. Then the blocking findings with quotes, then the rest, then what you did not check and what needs a professional's review. Never report an unchecked line as passed.
