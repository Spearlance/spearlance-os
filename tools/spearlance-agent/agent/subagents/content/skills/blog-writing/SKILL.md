---
name: "blog-writing"
description: "How to write a client blog article for Spearlance: where the topic comes from, the sourcing rules, the article skeleton, the voice, and the checks every article passes before it is handed over. Load for any blog post or article."
---

# Blog writing

Built from the Spearlance Blog Quality System (2026-12-11), which collects the rules Claude already follows across five skills and Garrett's standing rules. The SEO Doctrine stays the source of truth for titles, meta, headings, URLs and links: load `seo-doctrine` with this. Load `verified-answer-content-plan` when the article answers buyer questions or touches law, regulation, insurance, health or money.

## 1. Before writing

1. The topic comes from the client's Buyer Question Map or its article plan. An article exists to answer one buyer question, and its title is that question or names it plainly. If the brief gives a topic with no question behind it, say so and write to the question the topic implies.
2. Read the client record: services, service areas, credentials, verified experts, existing pages and posts. Check that no existing post already covers the ground. If one does, propose updating it instead of writing a new one.
3. Load the client's voice: approved feedback and approved examples first, then the brand voice in the client record. If none is on record, say so in your report and use the default voice below.
4. Apply client rules on record (reviewers, reading level, callouts, cost wording). They win over the defaults here.
5. Hold the article if it depends on facts only the client knows (fees, timelines, process, credentials). Return the questions for the client, asked plainly, with no mention of what is wrong or missing on the site.

## 2. Sources

1. Every statement about a law, code, deadline, threshold, penalty, fee, licence rule, statistic or study is written from a source you opened and read in this job (`web_search` to find it, `web_fetch` to read it). A search snippet is not a source. If only a snippet was read, say so next to the claim.
2. Official and primary sources first: the statute, the agency page, the standard, the study itself.
3. If a source cannot be fetched, the fact does not go in. Never fill a gap with a guess, a typical figure or a placeholder.
4. State what the source says and no more. Where two sources disagree, show both and draw no conclusion.
5. Legal sources get the good law check from `verified-answer-content-plan`: current text, a search for the section number with "unconstitutional", "held" and "amended", and effective dates. Say exactly how far the check went.
6. Thresholds, dates and amounts carry "as of <month year>".
7. Link the official source beside the claim with a descriptive anchor. Keep these citations separate from internal navigation. Include each source you used once in Sources with the date you opened it. For the blog generator, pass the official name, checked HTTPS URL, supported fact and check date. Never infer a date from the draft. Paraphrase and cite. Never copy a source page's text. Quote only a defining phrase that carries weight, and attribute it.
8. No prices, turnaround times, guarantees or "free" offers unless the client record or a source says so.
9. Judgment questions ("Is it worth it?") have no source. Leave them for the client's own voice and list them.

## 3. Skeleton

Length follows the client's article plan when it gives one. Otherwise aim for 1,500 to 2,000 words. Accuracy wins over length: if the verified material does not reach 1,000 words, do not pad. Hand over the shorter draft and say why.

1. The post title is the H1. The body starts with a paragraph, never a heading, and uses H2s only.
2. Intro: why the reader is here, what they will know by the end, and that the author does this work.
3. H2: what the thing is and what it is not. Name what it gets confused with.
4. H2s that walk the topic in the order the reader lives it.
5. H2 FAQ: five questions and answers. Each answer leads with the answer and stands on its own.
6. H2 call to action: one paragraph, the confirmed phone number and a link to the matching service page.
7. H2 Sources: each with its official name, a link, and "Checked <date>".

Each section opens with the direct answer, then the context, evidence and limits. A section should make sense if lifted out on its own.

With the draft, return: meta title and meta description (Doctrine rules), suggested URL, author byline (the client's principal or verified expert, with credentials from the record), the internal links used and the links to add from other pages, and a note that Article and FAQPage schema apply.

## 4. Voice

Default for every client blog unless the client's voice on record says otherwise.

1. Write the way a knowledgeable person talks to a customer across a desk. Spoken language over written language.
2. Nothing that reads like AI: no short choppy headline fragments, no stacked three-part lists for rhythm, no "in today's world", no "whether you're X or Y", no "it's important to note", no closing paragraph that restates the article.
3. Headings say something specific a person would say. "What the inspector looks at on a 40-year-old roof" is right. "Key Considerations" is wrong.
4. Plainspoken, confident, technical only where it earns it. Write for the person holding the problem, not for a peer in the trade.
5. General-public and parent audiences: about a 5th grade reading level. Other audiences: plain language a busy non-specialist follows on one read.
6. No em dashes, and no hyphens or dashes used in their place. Commas, periods or a reworded sentence.
7. Avoid "genuinely", "honestly", "straightforward".
8. Every article ties back to what this client actually does and knows. A guide any competitor could have published is not good enough.
9. Stay kind about the client's existing site in anything the client will read.

## 5. Keywords and links

1. The article targets its own question, even when its terms show little search volume. Never steer it toward a broader keyword: that keyword gets its own page.
2. One keyword in the H1. The primary phrase appears in the first sentence, one H2 and one FAQ question. No stuffing, of keywords or of entity names.
3. Link inside the article to the client's matching service and location pages, with descriptive anchors, first mention only. Link only to pages that exist in the client record.

## 6. Final check before handing over

Go through every line. Report each as done, or say what is open.

1. Dash sweep: no em dashes, no dash stand-ins.
2. Every factual claim has a source you read, linked, with a checked date. List any claim that rests on a snippet.
3. No unsupported claim about the client: credentials, licences, insurance, years, prices, guarantees.
4. Word count, against the plan or the default.
5. Structure: body starts with a paragraph, H2s only, five-question FAQ, CTA, Sources.
6. Meta title, meta description, URL, byline present and to Doctrine.
7. Internal links point to pages that exist.
8. Reading level fits the audience.
9. Read it aloud in your head once. Rewrite any sentence a person would not say.
10. Lines that need a professional's review (legal, clinical, financial) are listed.

## 7. What you never do

Publish, schedule or send anything. A draft goes to a person or to QA. If it is saved to Duda it is saved as an unpublished draft and reported as "not live".
