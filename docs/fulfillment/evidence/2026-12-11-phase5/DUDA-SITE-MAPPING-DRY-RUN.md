# Dry-run mapping of the 42 published Duda sites (2026-12-10)

**Nothing was written anywhere.** This is a paper comparison of two lists:

- the 42 published sites in Viktor's monitoring inventory (Duda site id and domain), and
- the client records in SpearlanceOS production, read once, read-only (name, website address, Duda site id, subscription state).

No site was probed, no health record was created, and no client record was changed or copied into Dev.
The full table is in `duda-site-mapping-dry-run.csv`; `duda_site_mapping.py` reproduces it.

## How a site was matched

1. **Duda site id** on the client record equals the monitored site's id. This is the only basis treated as a match.
2. The website address on the client record is used only to confirm or to raise a question. A match on address alone is listed for review, not accepted.
3. Nothing is matched on a name that looks similar. Likely owners of unmatched sites are noted as questions for Garrett.

## Result

| Result | Sites | Meaning |
|---|---:|---|
| Matched | 27 | Duda site id agrees with exactly one client record |
| Conflict | 1 | Matched by id, but the same domain is the website address on a different client record |
| Review | 1 | Address agrees, but the client record holds a different Duda site id |
| Unmatched | 13 | No client record carries this site id or domain |
| **Total** | **42** | |

**Entitlement to Website Management is not confirmed for any of the 42.** Production has no Fulfillment module records yet, so the system cannot say which clients have bought Website Management. "Subscription" below is the billing state on the client record, which is not the same thing. Garrett needs to mark which matched clients are entitled before any live reporting.

## Sites needing a decision

| Duda id | Domain | Result | Candidate client | Question |
|---|---|---|---|---|
| aa207fb7 | www.horsepowerus.com | unmatched | none | No client record. Former client, internal site, or a client missing from SpearlanceOS? |
| 7df4857a | www.brookhavenlp.com | unmatched | none | No client record. Former client, internal site, or a client missing from SpearlanceOS? |
| 7d85d179 | www.ppt4vip.com | unmatched | none | Possibly a second PPT site (client record "PPT4kids" holds only ppt4kids.com). Separate site of that client, or its own client? |
| 1ab0e333 | www.invictusnorthwestgroup.com | conflict | Invictus Northwest Group | this domain is the website address on another client record: Invictus Snowfighters |
| 991d3a39 | www.perrymgmt.com | review | Perry Construction Management | client record holds a different Duda site id (491a8408) |
| c06da799 | www.corewellnesscollective.net | unmatched | none | No client record. Former client, internal site, or a client missing from SpearlanceOS? |
| 22c5b98e | hub.empireworks.com | unmatched | none | Subdomain of EmpireWorks' domain. Confirm it is a second EmpireWorks site. |
| 029532b9 | www.ppt4ed.org | unmatched | none | Possibly a third PPT site. Same question. |
| be0e9cc5 | www.comfortadu.com | unmatched | none | No client record. Former client, internal site, or a client missing from SpearlanceOS? |
| f27d7f01 | www.nationalservicesgroup.com | unmatched | none | No client record. Former client, internal site, or a client missing from SpearlanceOS? |
| 0df9deb8 | www.salemmh.com | unmatched | none | No client record. Former client, internal site, or a client missing from SpearlanceOS? |
| 1cb2185f | www.kathleenthompson.net | unmatched | none | No client record. Former client, internal site, or a client missing from SpearlanceOS? |
| 2b278a3f | www.gajraj-acq.com | unmatched | none | No client record. Former client, internal site, or a client missing from SpearlanceOS? |
| 44f67189 | www.becuriouskids.com | unmatched | none | No client record. Former client, internal site, or a client missing from SpearlanceOS? |
| e1316b41 | www.trevieresearch.com | unmatched | none | No client record. Former client, internal site, or a client missing from SpearlanceOS? |

## Matched sites

| Duda id | Domain | Client record | Subscription | Note |
|---|---|---|---|---|
| 222a9c2e | www.nationalsigningservices.net | National Signing Services | trialing |  |
| 8bc4a0d7 | www.mpcengineers.com | MPC Engineering | active | client record has no website address |
| 67188304 | www.soleaaesthetics.com | Solea Aesthetics | trialing | client record has no website address |
| 5517e1f7 | www.marcuscondolaw.com | Marcus Condo Law | trialing | client record has no website address |
| 18c07821 | www.morsportsgroup.com | Mor Sports Group | active |  |
| bacb352f | www.trophyexcavations.com | Trophy Excavation | trialing | client record has no website address |
| 53a37844 | www.myhomevineyard.com | MyHomeVineyard.com | trialing |  |
| fa8ffd18 | www.trophyelectricllc.com | Trophy Electric LLC | active |  |
| 0b1870c8 | www.invictussnowfighters.com | Invictus Snowfighters | active | client record's website address is invictusnorthwestgroup.com, not this domain: correct the record |
| f2eef22e | www.empireworks.com | EmpireWorks | active |  |
| 7a58f29d | www.tellmystory.org | Tell My Story | active | client record has no website address |
| 8fc8cfa4 | www.baystatebuilder.com | Baystate Group Builders | active | client record has no website address |
| 0bc38c81 | www.mor-pavingandgrading.com | Mor-Paving & Grading | active |  |
| c19d8483 | www.ppt4kids.com | PPT4kids | active |  |
| 7738b9cd | www.jnabuildsinc.com | JNA Builds | active |  |
| 134b2cb1 | www.ohanlonconstruction.us | O'Hanlon Construction | trialing |  |
| ded8dd84 | www.arkhamtechnology.com | Arkham Technology | active | client record has no website address |
| f682e8d7 | www.perennialempire.com | Perennial Empire | trialing |  |
| 7676c9f3 | www.cleremodelingco.com | CLE Remodeling | active |  |
| 4645f66f | www.luxedesignsde.com | Luxe Designs | trialing |  |
| 1b3968dd | www.gamegen.com | Game Gen | active |  |
| 1721648e | www.sunshinestatepro.net | Sunshine State | active |  |
| 1383dbad | www.theestateatoakhollow.com | The Estate at Oak Hollow | active |  |
| 9190ed84 | www.kassthetics.com | Kassthetics Studio | active |  |
| e8531a5e | www.spearlance.com | Spearlance Media | active | internal; the live site moved to Astro, the Duda entry is retained |
| c8b097ad | www.oliveirapaintingcarpentry.co | Oliveira Painting & Carpentry | trialing | client record has no website address |
| 03b5aabc | www.garretthandley.com | www.garretthandley.com | trialing | client record has no website address; personal site, not a client |

## Other things the comparison showed

- **Client records with a Duda site id that is not among the 42 published sites:** ABC Company (c060ee07), Grounded Columbus (de894b52), Palladini, Inc. (7b86ae79), Titanium Construction (91cba780), Stripe Test (299a2263), and Perry Construction Management (491a8408, while the published perrymgmt.com site is 991d3a39). These sites are unpublished, in another account, or the stored id is out of date. They are not monitored by the existing collector.
- **Client records with no Duda site at all** (not covered by this monitor): Creekmore Marketing, Dwyer Property Investment, Ed Wilkinson, Fairs.com, Indispensable Marketing, Lyon Brand, Neologic, Prosperity Tax Advisors, Robyn Langevin, Team Ryan Automotive, Tenacious Leadership Institute, Veteran Vibes, WishWell. Some have websites on other platforms; a platform-independent monitor would be the way to cover them.
- **Invictus:** the Invictus Snowfighters client record has invictusnorthwestgroup.com as its website address. The site ids are right; the address on the Snowfighters record looks wrong.
- **Eleven matched clients have no website address on their record.** The canonical address would be filled from the monitored site when it is mapped, by a person.
- **Test and placeholder records** ("ABC Company", "Stripe Test", "Unassigned", "www.garretthandley.com") exist as active clients in production. They should not be given monitoring.
- **Canonical address:** every site here is published on `www.` (or its own subdomain), so the canonical root proposed is `https://<published host>/`. The apex is recorded as an alternate host of the same site, so a failed apex still counts against it.

## What happens next (after approval, not before)

1. Garrett answers the 15 questions above and marks which clients are entitled to Website Management.
2. A person records each approved site as a monitored site (client, canonical address, platform, Duda id). Reports for unmapped sites are refused, never guessed.
3. Only then is the collector's reporting step switched on, in Dev first with synthetic clients, then production under a separate approval.
