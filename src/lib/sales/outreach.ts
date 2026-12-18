import { getDomain } from "tldts";
import { compareDiscovery, normalizeDomain } from "./discovery";
import { firstTouch, isPublicUrl } from "./prospect";
import type { Prospect } from "./types";

// The planner has no transport, credentials or write access. A plan is never a
// send receipt. Use independently verified facts, never booleans from imports.
export type Research = {
  prospect: Prospect;
  ownerConfirmed: boolean;
  emailVerified: boolean;
  evidenceConfirmed: boolean;
  locationMatched: boolean;
};

export type Campaign = {
  paused: boolean;
  dailyLimit: number;
  minimumReviews: number;
  minimumRating: number;
  industries: string[];
  markets: string[];
  caseStudy: string;
};

export type Exclusions = {
  clients: string[];
  optedOut: string[];
  alreadyContacted: string[];
};

export type Snapshot = {
  date: string;
  discovery: unknown[];
  research: ReadonlyMap<string, Research>;
  // null indicates an unavailable check, distinct from a completed empty list.
  exclusions: Exclusions | null;
  contactedToday: number;
  // Remaining first-contact slots across healthy, campaign-assigned senders.
  availableSlots: number;
  budgetAvailable: boolean;
};

type Outcome = "eligible" | "skipped" | "deferred";
export type Decision = {
  prospect: Prospect;
  sources: string[];
  outcome: Outcome;
  reason: string;
  draft?: ReturnType<typeof firstTouch>;
};

export function family(site: string) {
  const host = normalizeDomain(site);
  return host && getDomain(host, { allowPrivateDomains: true });
}

function indexExclusions(items: string[]) {
  const addresses = new Set<string>();
  const families = new Set<string>();
  for (const item of items) {
    const value = item.toLowerCase().trim();
    if (value.includes("@")) addresses.add(value);
    else {
      const root = family(value);
      if (root) families.add(root);
    }
  }
  return (domain: string, email: string) => families.has(domain) || addresses.has(email);
}

const count = (n: number) => Number.isSafeInteger(n) && n >= 0;

// Use the same exclusions before collecting evidence, verifying a mailbox
// and building a draft. Only the later steps know the published address.
export function exclusionsFor(x: Exclusions) {
  const optedOut = indexExclusions(x.optedOut);
  const client = indexExclusions(x.clients);
  const prior = indexExclusions(x.alreadyContacted);
  return (root: string, email = "") => {
    if (optedOut(root, email)) return "Opted out";
    if (client(root, email)) return "Existing client";
    if (prior(root, email)) return "Company already contacted or selected";
  };
}

// One company per registrable domain, including across locations and subdomains.
// Work from a complete listing and its matched evidence. Never copy a contact,
// a report link or even an approval state from the source payload.
export function planOutreach(campaign: Campaign, input: Snapshot): Decision[] {
  const companies = compareDiscovery(input.discovery, []);
  const x = input.exclusions;
  const excluded = x && exclusionsFor(x);
  const seen = new Set<string>();
  const limitsValid = [campaign.dailyLimit, input.contactedToday, input.availableSlots,
    campaign.minimumReviews].every(count) && campaign.minimumRating >= 1 && campaign.minimumRating <= 5;
  const capacity = Math.min(campaign.dailyLimit - input.contactedToday, input.availableSlots);
  let planned = 0;

  return companies.map(({ prospect: listing, sources, multiplePlaces }): Decision => {
    const result = (outcome: Outcome, reason: string): Decision => ({ prospect: listing, sources, outcome, reason });
    const skip = (reason: string) => result("skipped", reason);
    const wait = (reason: string) => result("deferred", reason);
    const root = family(listing.domain);
    if (!root) return skip("Unclear website ownership");
    const facts = input.research.get(listing.domain);
    const address = facts?.prospect.email.trim().toLowerCase() ?? "";
    if (!excluded) return wait("Exclusion checks unavailable");
    const reasonExcluded = excluded(root, address);
    if (reasonExcluded) return skip(reasonExcluded);
    if (seen.has(root)) return skip("Company already contacted or selected");
    if (!campaign.markets.includes(listing.market) || !campaign.industries.includes(listing.industry))
      return skip("Outside the target market or specialty");
    if (!limitsValid) return wait("Campaign limits unavailable");
    if (listing.reviews === null || listing.reviews < campaign.minimumReviews ||
        listing.rating === null || listing.rating < campaign.minimumRating) return skip("Below the review threshold");
    if (multiplePlaces && !facts?.locationMatched) return skip("Ambiguous location");
    if (!facts) return wait("Research incomplete");
    const p = facts.prospect;
    if (facts.locationMatched !== true || normalizeDomain(p.domain) !== listing.domain ||
        p.company !== listing.company || p.market !== listing.market || p.industry !== listing.industry)
      return skip("Research does not match the listing");
    if (p.stage !== "research") return skip("Existing sales record");
    if (facts.ownerConfirmed !== true || !isPublicUrl(p.expert_url) ||
        family(new URL(p.expert_url).hostname) !== root) return skip("Owner or credentials unconfirmed");
    if (!p.scale.trim() || !p.growth.trim()) return skip("Missing size or growth evidence");
    if (facts.emailVerified !== true || address.split("@").length !== 2 ||
        family(address.split("@")[1]) !== root) return skip("No verified company email");
    if (facts.evidenceConfirmed !== true || p.checked_on !== input.date) return wait("Search evidence needs refreshing");
    if (!p.opportunity.trim() || !p.recommendation.trim()) return wait("Report incomplete");

    // Only the campaign can provide proof. The draft builder independently
    // checks measurement completeness, the search gap and the text itself.
    const prospect = { ...p, domain: listing.domain, email: address, rating: listing.rating,
      reviews: listing.reviews, proof: campaign.caseStudy, verified: false, report_url: "" };
    const draft = firstTouch(prospect);
    if (draft.blockers.length) return skip(draft.blockers[0]);
    seen.add(root);
    const reason = campaign.paused !== false ? "Campaign paused"
      : input.budgetAvailable !== true ? "Daily budget unavailable"
      : input.availableSlots === 0 ? "No sender capacity"
      : planned >= capacity ? "Daily capacity reached" : "";
    if (!reason) planned++;
    return { prospect, sources, draft, outcome: reason ? "deferred" : "eligible",
      reason: reason || "Verified owner and measured search gap" };
  });
}

// Only allowlisted, link-free first-touch variables leave the planning layer.
// A dispatcher must still claim the domain and recheck live exclusions and limits.
export function planInstantlyImport(decisions: Decision[]) {
  return {
    skip_if_in_workspace: true,
    leads: decisions.flatMap(({ outcome, prospect: p, draft }) => {
      if (outcome !== "eligible" || !draft || draft.blockers.length) return [];
      return [{ email: p.email, first_name: p.first_name.trim(), company_name: p.company.trim(),
        custom_variables: draft.variables }];
    }),
  };
}

export type ResponseEvent = "report_requested" | "interested" | "opt_out" | "bounce" | "other_reply";

// Event classification is external. An ambiguous reply can never release a report.
export function responsePlan(events: readonly ResponseEvent[], reportAlreadySent = false) {
  const suppress = events.includes("opt_out") || events.includes("bounce");
  return {
    stopSequence: events.length > 0,
    suppress,
    prepareReportReply: !suppress && !reportAlreadySent && events[events.length - 1] === "report_requested",
    notifySales: !suppress && events.includes("interested"),
  };
}
