import { resolveContact, selectOwner, type ContactResearch } from "./decisionMaker";
import { investigate, personalize, type Brain } from "./salesBrain";
import { z } from "zod";
import { findPlaces } from "./findPlaces";
import { findExpertEvidence, listsCity, rankedLinks, siteUrl, type SitePage } from "./expertEvidence";
import { compareDiscovery } from "./discovery";
import { exclusionsFor, family, planOutreach, type Campaign, type Decision, type Exclusions, type Research, type Snapshot } from "./outreach";
import { scanVisibility } from "./scanVisibility";

export type DiscoveryConfig = Parameters<typeof findPlaces>[0] & {
  campaign: Campaign;
  minClinicians: number;
  spacingM: number;
  keyword: string;
  prompts: string[];
};
export type DiscoveryPorts = Parameters<typeof findPlaces>[1] & {
  date: () => string;
  exclusions: () => Promise<Exclusions | null>;
  readPage: (url: string, domain: string) => Promise<SitePage>;
  verify: (email: string) => Promise<unknown>;
  brain?: Brain;
  contacts?: ContactResearch;
  // Public screening stops after evaluating the practice. No finder or verifier.
  screenOnly?: { npi: ContactResearch["npi"] };
  hasCapacity?: () => boolean;
};

export class StopResearch extends Error {}
export class ContactHold extends Error {}
export class BudgetExhausted extends StopResearch {}
const mailbox = z.object({ data: z.object({
  status: z.literal("valid"), email: z.string().email(), smtp_check: z.literal(true),
  accept_all: z.literal(false), disposable: z.literal(false), webmail: z.literal(false),
  block: z.literal(false), mx_records: z.literal(true),
  verification: z.object({ status: z.literal("valid"), date: z.string().date() }),
}) });

async function readPractice(domain: string, readPage: DiscoveryPorts["readPage"], maxPages: number, officeUrl?: string) {
  const pages: SitePage[] = [];
  const pending = ["https://" + domain + "/"];
  if (officeUrl && siteUrl(officeUrl, domain)) pending.push(officeUrl);
  const visited = new Set<string>();
  while (pending.length && visited.size < maxPages) {
    const url = pending.shift()!;
    if (visited.has(url)) continue;
    visited.add(url);
    try {
      const page = await readPage(url, domain);
      if (!siteUrl(page.url, domain) || typeof page.html !== "string" || !page.html.trim())
        throw new Error("Invalid practice page");
      if (pages.some(p => p.url === page.url)) continue;
      visited.add(page.url);
      pages.push(page);
      // Promote role-labelled staff cards as soon as the directory is
      // read so a long navigation menu cannot consume the whole page budget.
      const choices = rankedLinks(page).filter(([link]) => !visited.has(link) && !pending.includes(link));
      pending.unshift(...choices.filter(([, rank]) => rank < 0).map(([link]) => link));
      pending.push(...choices.filter(([, rank]) => rank >= 0).map(([link]) => link));
      if (pending.length > 24) pending.length = 24;
    } catch (error) {
      if (!pages.length || error instanceof StopResearch) throw error;
      // A missing secondary page never supplies evidence.
    }
  }
  return { pages, visited };
}

export function validateCampaign(config: DiscoveryConfig) {
  const { campaign, industry, market, spacingM, minClinicians, prompts } = config;
  if (campaign.paused !== false || industry !== "Physical therapy" ||
      !campaign.industries.includes(industry) || !campaign.markets.includes(market) ||
      !campaign.caseStudy.trim() || !Number.isInteger(campaign.dailyLimit) ||
      campaign.dailyLimit < 1 || campaign.dailyLimit > 100 ||
      !Number.isInteger(campaign.minimumReviews) || campaign.minimumReviews < 1 ||
      !(campaign.minimumRating >= 1 && campaign.minimumRating <= 5) ||
      !Number.isInteger(minClinicians) || minClinicians < 1 ||
      !Number.isInteger(spacingM) || spacingM < 100 || spacingM > 10000 ||
      !config.keyword.trim() || !prompts.length || prompts.length > 5 ||
      prompts.some(p => !p.includes(market))) throw new StopResearch("Inactive or incomplete campaign");
}

// The worker and the offline replay enter here with raw provider responses.
// No network, persistence or credential access exists outside the injected ports.
export async function collectResearch(config: DiscoveryConfig, ports: DiscoveryPorts) {
  validateCampaign(config);
  const screen = ports.screenOnly;
  if (screen && (ports.contacts || ports.brain || config.provider !== "dataforseo"))
    throw new StopResearch("Public screening requires DataForSEO discovery without contact or agent tools.");
  const { campaign, industry, market, minClinicians, keyword, spacingM, prompts } = config;
  const date = z.string().date().parse(ports.date());
  const exclusions = await ports.exclusions();
  if (!exclusions) throw new StopResearch("Exclusion checks unavailable");
  const exclude = exclusionsFor(exclusions);
  const places = await findPlaces(config, ports);
  if (!places.length) throw new StopResearch("No usable listings returned. Check the market, category and provider response before expanding the search.");
  const research = new Map<string, Research>();
  const screens = new Map<string, { pages: string[]; ownerProfile: string; publishedAddress: boolean; registryOfficeMatch: boolean }>();
  const addresses = new Map<string, string>();
  const issues = new Map<string, Pick<Decision, "outcome" | "reason">>();
  const counts = { listings: places.length, sites: 0, owners: 0, verified: 0, measured: 0 };
  const seen = new Set<string>();
  for (const { prospect: listing, multiplePlaces } of compareDiscovery([places], [])) {
    const { domain, reviews, rating } = listing;
    const skip = (reason: string) => issues.set(domain, { outcome: "skipped", reason });
    const hold = (reason: string) => issues.set(domain, { outcome: "deferred", reason });
    const root = family(domain);
    if (!root) { skip("Unclear website ownership"); continue; }
    const blocked = exclude(root);
    if (blocked) { skip(blocked); continue; }
    if (multiplePlaces) { hold("Multiple offices need a location match"); continue; }
    if (reviews === null || reviews < campaign.minimumReviews || rating === null || rating < campaign.minimumRating) {
      skip("Below the review threshold"); continue;
    }
    if (seen.has(root)) { skip("Related practice already screened"); continue; }
    seen.add(root);
    if (ports.hasCapacity && !ports.hasCapacity()) { hold("Research limit reached"); continue; }
    const office = places.find(place => place.website === domain)!;
    let step = "Practice website";
    try {
      counts.sites++;
      const { pages, visited } = await readPractice(domain, ports.readPage, ports.brain ? 6 : 9,
        ports.contacts || screen ? office.officeUrl : undefined);
      const input = { domain, industry, minClinicians, pages, city: office.city, state: office.state };
      if (!ports.brain && !listsCity(pages, office.city, office.state)) { hold("Practice location unconfirmed"); continue; }
      step = "Owner research";
      const registry = screen ?? ports.contacts;
      const official = registry && office.street ? await registry.npi(office) : null;
      if (screen) {
        const owner = selectOwner(input, official);
        if (!owner.ok) { (owner.hold ? hold : skip)(owner.reason); continue; }
        const email = owner.email?.toLowerCase() ?? "";
        const conflict = exclude(root, email);
        if (conflict) { skip(conflict); continue; }
        addresses.set(domain, email);
        screens.set(domain, {
          pages: pages.map(page => page.url), ownerProfile: owner.facts.expert_url,
          publishedAddress: !!email, registryOfficeMatch: !!official,
        });
        hold(email ? "Published owner address needs verification" : "Direct owner address needed");
        continue;
      }
      const profile = await (async () => {
        if (ports.brain) return investigate({ ...input, market, company: listing.company },
          ports.brain, ports.readPage, visited, ports.contacts, official);
        if (!ports.contacts) return findExpertEvidence(input);
        const candidate = selectOwner(input, official);
        return candidate.ok ? resolveContact(candidate, ports.contacts) : candidate;
      })();
      if (profile.ok === false) { (profile.hold ? hold : skip)(profile.reason); continue; }
      counts.owners++;
      const { email, expert, first_name, credentials, expert_url, scale, growth, serviceUrl } = profile;
      const conflict = exclude(root, email);
      if (conflict) { skip(conflict); continue; }
      step = "Mailbox verification";
      let verification: string;
      if (ports.contacts) {
        const result = await ports.contacts.verify(email);
        if (!result.ok) { hold(result.reason); continue; }
        verification = result.source;
      } else {
        const result = mailbox.safeParse(await ports.verify(email));
        if (!result.success || result.data.data.email.toLowerCase() !== email ||
            result.data.data.verification.date > date ||
            Date.parse(date) - Date.parse(result.data.data.verification.date) > 30 * 86400000) {
          skip("No verified company email"); continue;
        }
        verification = "Hunter | valid | " + result.data.data.verification.date;
      }
      counts.verified++;
      step = "Search measurements";
      const scan = await scanVisibility({ domain, company: listing.company, lat: office.lat, lng: office.lng,
        placeId: office.placeId, keyword, market, spacingM, serviceUrl, prompts }, ports.dataforseo);
      const evidence = [config.provider + " | " + office.placeId, profile.evidence,
        verification, scan.evidence].join("\n");
      const prospect = { ...listing, expert, first_name, credentials, expert_url, scale, growth,
        email, keyword, checked_on: date, ...scan, evidence };
      const facts: Research = { prospect, ownerConfirmed: true, emailVerified: true,
        locationMatched: true, evidenceConfirmed: true };
      counts.measured++;
      if (ports.brain) {
        // Finish one office before spending on another. On a budget stop this
        // keeps completed drafts available for the final exclusion check.
        step = "Draft review";
        const [candidate] = planOutreach(campaign, {
          date, research: new Map([[domain, facts]]), discovery: [[office]], exclusions,
          contactedToday: 0, availableSlots: campaign.dailyLimit, budgetAvailable: true,
        });
        if (!candidate) { hold("Office mismatch"); continue; }
        const result = await personalize(candidate, ports.brain.decide);
        if (result.outcome !== "eligible" || !result.draft) {
          (result.outcome === "skipped" ? skip : hold)(result.reason);
          continue;
        }
        facts.prospect = result.prospect;
      }
      research.set(domain, facts);
    } catch (error) {
      if (error instanceof ContactHold) { hold(error.message); continue; }
      if (error instanceof BudgetExhausted) { hold("Research limit reached"); continue; }
      if (error instanceof StopResearch) throw error;
      hold(step + " incomplete");
    }
  }
  // A fresh snapshot also catches suppressions added while research was running.
  const current = await ports.exclusions();
  if (!current || ports.date() !== date) throw new StopResearch("Refresh the research and exclusion checks");
  if (screen) {
    const recheck = exclusionsFor(current);
    for (const [domain, email] of addresses) {
      const blocked = recheck(family(domain)!, email);
      if (!blocked) continue;
      screens.delete(domain);
      issues.set(domain, { outcome: "skipped", reason: blocked });
    }
    counts.owners = screens.size;
  }
  const snapshot: Snapshot = { date, research, discovery: [places], exclusions: current,
    contactedToday: 0, availableSlots: campaign.dailyLimit, budgetAvailable: true };
  return { snapshot, issues, counts, screens, source: config.provider === "apify" ? "Apify Maps" : "DataForSEO Maps" };
}

export type Batch = Awaited<ReturnType<typeof collectResearch>>;

export function researchDecisions(batch: Batch, campaign: Campaign): Decision[] {
  return planOutreach(campaign, batch.snapshot).map(item => {
    const issue = batch.issues.get(item.prospect.domain);
    return { ...item, ...issue, sources: [batch.source] };
  });
}
