<!-- Source: Spearlance shared skills folder (Google Drive), doc id 1WzHkaYZn9iWG7cw3Zn8q1TxCaJBqDznAzKrtkru_1mw, copied 2026-12-12. The Drive doc is the source of truth. -->

# Verified Expert: Entity Authority & Knowledge Panel Fulfillment

Version 1.0 | 2026-12-10 | Spearlance

Applies to ChatGPT, Claude, Viktor and other authorized fulfillment agents. Use alongside the existing Verified Expert workflow, Business Authority Map, SEO Doctrine, verified-answer-content-plan and website QA guidance. This is a fulfillment skill, not an application specification.

## 1. Non-negotiable architecture contract

SpearlanceOS is the source of truth for fulfillment; ClickUp is for task management. Before execution, inspect the client's existing expert record, authority evidence, approved service scope and available record mappings. Reuse existing Supabase tables, fields, record IDs and relationships. Do not introduce tables, columns, migrations, modules, duplicated records, shadow spreadsheets or new recurring jobs. Do not infer live Supabase mappings from the older ClickUp master registry. If a mapping is missing or ambiguous, preserve evidence in an approved existing evidence location and escalate the precise gap; do not change the database. Respect dev-first testing, production guards, existing holds and publication approval requirements. This skill authorizes no production writes, new collection schedule, spending or public changes by itself.

## 2. Trigger and inputs

Run as part of approved Verified Expert onboarding, an existing authority review, or an authorized refresh. Inputs: existing client and expert IDs, approved questionnaire/interview, professional biography, official website and profiles, credentials, current role, existing Person schema, authority evidence and relevant buyer questions. Use previous research first; do not repeat paid collection unnecessarily. Confirm consent and authority before publishing or changing profiles.

## 3. Establish a verified identity

Search name variants, name + business, name + profession and relevant location to identify same-name confusion. Compare the expert's public sources, current role, career history, affiliations, credentials, projects and media appearances. Verify licenses using the issuing authority where possible; distinguish individual from company licenses and active from expired credentials. Record source URL, checked date, evidence and uncertainty in existing expert/authority records. Treat expert-submitted claims as self-reported until independently supported.

Maintain one approved master biography and concise variants using the existing expert record or linked approved document. Do not invent awards, press, credentials or experience. Obtain permission for photos and any sensitive details; do not publish birthdates, personal addresses, private contact details or unnecessary license documents.

## 4. Select the entity home

Reuse an established personal website if appropriate. Otherwise use the existing business author or expert page, unless an approved standalone personal site would add clear value. Standalone one-page personal websites are an optional fulfillment deliverable, especially for owners, founders and public-facing subject experts. No domain purchase, DNS change or publishing without approval.

Use a distinct purpose: the personal site explains the expert's identity, qualifications, career, work and public appearances; the company site explains services, projects and customer outcomes. Do not clone the company site or create doorway pages. A separate personal domain is not a Google requirement or a substitute for independent proof.

Standard page content: name and role, approved headshot, short biography, expertise, relevant credentials with verifiable references, affiliations and company links, selected projects/publications/press, authentic professional profiles, and an approved contact or media inquiry route. Use existing website fulfillment, accessibility, performance and QA skills. Verify indexability, canonical URL, HTTPS, mobile display, working links and sitemap/Search Console access where appropriate.

## 5. Connect the person, business and content

Use one stable Person @id across pages for the same individual; preserve existing published identifiers rather than silently changing them when adding a personal website. Use ProfilePage where appropriate, with the Person as mainEntity. Person properties must describe supported facts visible on the relevant site; use only accurate sameAs URLs that identify the same person. Keep the Organization entity distinct; use appropriate worksFor, affiliation, founder or other supported relationships only when true. Do not use company pages or articles that merely mention the person as personal sameAs profiles.

Reference the same Person identity from business author pages and eligible authored/reviewed content; attribute authorship and review accurately. Connect expert contributions to existing buyer questions and verified answer content workflows. Validate markup with Schema Markup Validator and Google's relevant testing tools; inspect the published page and request indexing only when authorized. Valid markup does not guarantee recognition or a rich result.

## 6. Strengthen personal citations and independent corroboration

Audit existing expert profiles and prioritize relevant, reputable sources: licensing registers, professional associations, employer/board bios, certification directories, credible trade publications, speaker/event pages, podcast guest pages and authentic professional networks. Reuse existing Business Authority Map expert profiles, credentials, media features and opportunities as appropriate. Store each distinct source once; link to the expert and business using supported existing relationships.

Check factual consistency, current role, name variations, accurate imagery and working profile links. Where authorized and supported, link the entity home to genuine profiles and update those profiles to link back to the entity home. Use natural editorial links, not mass link schemes. Do not create fake directory entries, fictitious interviews, fabricated reviews, artificial Wikipedia/Wikidata entries or paid placements represented as independent editorial coverage. Avoid irrelevant profiles solely to reach arbitrary counts.

Use the existing PR/authority workflow and Featured.com where approved. Match pitches to verified expertise and approved quotes; label sponsored coverage accurately. A personal website is owned evidence, not independent corroboration.

## 7. Check entity recognition and Knowledge Panels

Establish an initial baseline and repeat within the existing approved authority monitoring cadence (do not create a second routine). Search the exact name, name + role and name + business; document query, country/language, date, device or provider, result URL and actual panel evidence. Use the existing approved SERP provider when supported; inspect its knowledge graph/panel fields and retain source evidence. Use an authorized Knowledge Graph lookup when available and within budget; capture the actual identifier, matching facts and confidence in identity, not merely a similarly named result.

Distinguish: no panel observed; ambiguous/unrelated panel; entity identifier observed but no visible panel; correct panel observed; claim eligibility verified; ownership verified. These are observation labels, not new database fields. Do not report absence from one query as proof no entity exists, confuse a Google Business Profile with a personal Knowledge Panel, or treat a third-party score as a Google ranking metric. A panel can vary by query and market.

If the correct panel exists and is claimable, send the official Google verification link to the expert, confirm the authorized representative, and assist them in completing Google's supported verification method. The expert retains ownership; add agency management access only with consent and if supported. Never request passwords, impersonate the subject or bypass verification. Once verified, use Google's official feedback/correction process and supply credible supporting sources for inaccurate facts. Record only confirmed outcomes. If a claim is unavailable or already owned, document the blocker and use official support if authorized.

## 8. QA and completion

Before handoff, confirm correct identity, approved biography, linked source evidence, live entity-home URL, valid and consistent schema, distinct business relationship, no duplicate records, and accurate profile links. Mark unverified facts and inaccessible sources explicitly. Record baseline recognition evidence and next action through existing fulfillment records and ClickUp task management. Report exact actions completed, pending approvals, blockers and source URLs. A Knowledge Panel is a potential outcome, not a required completion gate or a guaranteed deliverable. Never claim that recognition causes AI recommendations without evidence. Track AI mentions, citations and recommendations separately using existing AEO methods.

## References

Lindy Panels technical guide (industry practice, not Google's requirements): https://lindypanels.com/blogs/technical-guide-how-to-get-a-google-knowledge-panel

Google ProfilePage structured data: https://developers.google.com/search/docs/appearance/structured-data/profile-page

Google Article structured data: https://developers.google.com/search/docs/appearance/structured-data/article

Google Knowledge Panel verification: https://support.google.com/knowledgepanel/answer/7534902

Schema validation: https://validator.schema.org/

Rich Results Test: https://search.google.com/test/rich-results

## Editorial opportunities for Verified Experts (2027-01-01)

Apply the Business Authority Map workflow in section 14 of the SEO & AEO Execution Protocol. For third-party listicle outreach, confirm the expert or business meets the published criteria. Match a verified credential, project or approved quote to that exact page and record the supporting URL. Keep the credential with the person or organization that holds it.

Complete the publisher quality review, including outbound links and disclosures. Record Pursue, Hold or Decline with reasons. Draft only for suitable opportunities. Disclose relevant affiliations and get approval of the exact pitch and destination before contact. Obtain expert signoff for attributed statements.

For citation opportunity follow-up, reuse the existing opportunity and task. Record the next action and recheck date, verify live inclusion independently and compare the same buyer prompts on the next approved review. Report an earned mention, a link and an AI recommendation separately.
