---
name: paid-search-lead-quality-audit
description: "Diagnose why a Google Ads account produces leads that do not close, using the search terms report, live ad copy, the landing page offer, and real keyword volume. Use this whenever a client or user says the leads are low quality, the leads are not converting, 'our ads guy set this up wrong', 'CPA looks fine but the leads suck', 'why are we getting so many bad leads', or asks you to audit or review a Google Ads account for anything other than pure efficiency. Also use when a keyword looks suspiciously cheap and high-converting, or when someone proposes pivoting to a new keyword set. It encodes the CPA inversion trap, the three-layer filter model, and the volume checks that stop you from recommending keywords nobody searches."
---
<!-- Source: Spearlance shared skills folder (Google Drive), doc id 1Of5y_W5PtRyH8TcT2oofnoh2grrRxnt_eRhkV7Ywjds, copied 2026-12-12. The Drive doc is the source of truth. -->

# Paid search lead quality audit

Lead quality complaints almost never resolve at the keyword level alone, and the account metrics actively point the wrong way. This skill exists because the intuitive read of a dashboard produces exactly the wrong recommendation.

## The central inversion

When the landing page offer is free or low friction (free trial, free consult, free quote, free demo), **conversion rate stops measuring purchase intent and starts measuring curiosity.**

The consequence is counterintuitive and it is the heart of every audit like this:

The cheapest conversions come from the people least likely to buy. A low CPA is a symptom of low lead quality, not a sign of efficiency.

Someone who wanted a free tutorial has no reason to hesitate before booking a free trial. A parent weighing a $335 monthly commitment pauses. **Her hesitation is the signal.** It is what makes her expensive and what makes her real.

So every optimization that chases CPA downward pushes the account further toward people who cannot be sold to. Before touching anything, establish that CPA is the wrong north star and name the right one: downstream close rate, trial-to-enrollment, quote-to-job, whatever converts money.

## The three-layer filter model

Qualification has to happen somewhere. There are only three layers, and the filter belongs in whichever one has volume:

1. **Keyword layer.** Ideal, but only works if the qualifying terms have real search volume. Usually they do not.
2. **Ad copy layer.** Where the filter lives most of the time. Words that a low-intent searcher scrolls past and a buyer clicks. Price, commitment, credentials, specificity.
3. **Offer layer.** If the offer converts everyone, no amount of keyword or copy work saves it.

Diagnose which layer is broken before recommending anything. The most common real answer is: the keyword is fine, the page is fine, the offer converts everyone, and the ads are half-written for the end user rather than the buyer.

## Sequence

Do these in order. Steps 4 and 5 exist because skipping them produces confident, wrong recommendations.

**1. Pull the account.** Keyword report with spend, conversions, CPA, impression share. Filter to enabled campaigns.

**2. Pull the search terms report and bucket it by intent.** This is the core evidence. See scripts/bucket_search_terms.py. Typical buckets:

| **Bucket** | **Signal** |
| :-: | :-: |
| DIY / tutorial seekers | "how to make X", "build your own X" |
| Free tool or competitor navigation | brand names of free alternatives |
| Generic, zero signal | the bare category noun |
| Audience signal, no buying intent | "X for kids" with no class/service word |
| **Buyer intent** | audience + a purchase word (class, service, near me, hire, cost) |

Report spend, conversion count, and CPA per bucket. The finding is usually that the buyer-intent bucket is the smallest slice of spend and carries the *worst* CPA, and that this is correct rather than broken.

**3. Reconcile spend.** Sum spend from the keyword report and from the search terms report. The gap is budget spent on queries below Google's reporting threshold. Report it as a percentage. A large gap is a direct argument against loose phrase match, and it means any high-converting phrase keyword whose visible terms converted poorly should be treated as unverified.

**4. Read the landing page before you claim a message mismatch.** Fetch it. Note the headline, the primary CTA, the price, and the form fields. Very often the page already says exactly what you were about to recommend adding. Claiming a mismatch that does not exist destroys credibility with whoever built the account.

**5. Pull the live ad copy.** Not what the ads should say. What they do say. Look for:

- Headlines addressed to the end user rather than the buyer ("Build Games, Not Just Play" speaks to a child, not a parent)
- Dynamic keyword insertion, which echoes the searcher's own query back at them and amplifies exactly the low-intent traffic you are trying to suppress
- Identical ads cloned across differently-targeted ad groups, which means any per-group performance difference is traffic composition, not structure
- Asset performance labels stuck on PENDING, meaning too many ads for the click volume

**6. Check volume on your proposed keywords before you propose them.** Non-negotiable. See the traps below.

## Two volume traps that will burn you

**Trap one: cheap, high volume, low competition on a commercial term.**

It looks like the find of the century and it is why the account was built that way. Pull the twelve month volume trend before believing it. A term that went from 2,900 monthly searches to 40,500 and back to 6,600 is a hype curve, not demand. Low competition on a commercial keyword usually means no competitor wants that traffic, and they are right.

Also check whether the brand name collides with something else. A client named GameGen shares a name with an AI model, which inflated the term with developer traffic.

**Trap two: the perfect long-tail keyword has no volume.**

The keyword that would flawlessly describe the product is usually a phrase nobody types. Before recommending a pivot, run every proposed term through a volume tool. Expect most of them to return zero.

When the qualifying terms have no volume, **do not recommend the pivot.** The client has to compete in the broad auction and the filter moves up to the ad copy layer. This is the single most common failure mode of this audit.

Corollary trap: a high CPC with a low competition *index* usually means a different, wealthier buyer is in that auction. "Game design classes" at $20 CPC is universities bidding on eighteen year olds picking a degree, not parents.

## Client communication

Two things need saying out loud, in writing, before the account changes.

**CPA is going to rise.** Moving from junk auctions at $3 CPC to real ones at $7 means blended CPA roughly doubles and lead volume falls, often by half. If nobody says this in advance, the client opens the dashboard in month two, sees the numbers, and concludes the fix broke the campaign. The strategy dies while it is working.

**Do not write a teardown.** Whoever built the account usually made defensible choices. The cheap keyword genuinely does look like the best thing in the account on every metric a dashboard shows. Say so. Name the trap rather than the person, and quote your own wrong assumption if you had one. A document that reads as an accusation gets defended against; one that reads as evidence gets acted on. This matters practically: the person receiving it has to execute the fix.

## Deliverable structure

Findings first, plan second, expectation-setting third, asks last.

1. Snapshot table (impressions, clicks, spend, conversions, CPA, avg CPC)
2. Search terms bucketed by intent, with the percentage of spend on non-buyers
3. The trap keyword, presented as the dashboard sees it, then dismantled with the volume trend
4. Market volume and CPC for what the client should actually buy, including the terms with zero volume
5. Strategic conclusion naming which of the three layers the filter belongs in
6. Ad copy: cut list, keep list, add list, with character counts validated against Google's limits (30 for headlines, 90 for descriptions)
7. What to expect: CPA will rise, here is by how much, here is the metric we optimize instead
8. What you need from them, ideally the downstream close rate by ad group, which is the number that ends the argument permanently
