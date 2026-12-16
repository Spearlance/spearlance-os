import { nearbyContrast, rankedSites, type SiteRank } from "./locations";
import { z } from "zod";
import type { Prospect } from "./types";

const email = z.string().trim().max(254).email();
const hostname = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const date = z.string().date();

// Link validation only. Never fetch a prospect-supplied URL in this module.
export function isPublicUrl(value: string): boolean {
  if (!/^https:\/\/[^/]/i.test(value) || /[\s\\<>"{}]/.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password && hostname.test(url.hostname)
      && !/\.(?:local|localhost|internal)$/.test(url.hostname);
  } catch {
    return false;
  }
}

function whole(n: number | null, low: number, high: number): n is number {
  return n !== null && Number.isInteger(n) && n >= low && n <= high;
}

const customFields = ["subjectLine", "observations", "caseStudy", "closing"] as const;

export type FirstTouch = {
  subject: string;
  paragraphs: string[];
  closing: string;
  blockers: string[];
  variables: Record<typeof customFields[number], string>;
};

// Plain text can still turn into a clickable link or an Instantly template.
// Reject unsafe substitutions rather than rewriting evidence to make it pass.
function unsafeCopy(value: string) {
  const text = value.normalize("NFKC").replace(/[。｡]/g, ".");
  return /[<>@{}[\]\\]|\p{Cf}|\/\/|\b(?:https?|mailto|tel|data|javascript):|\bwww\./iu.test(text)
    || /[\p{L}\p{N}]\.(?:[\p{L}\p{M}]{2}|xn--)/iu.test(text)
    || /\b(?:\d{1,3}\.){3}\d{1,3}\b|\b(?:utm_\w+|gclid|fbclid)=/i.test(text);
}

function ordinal(n: number) {
  if (n <= 3) return ["", "first", "second", "third"][n];
  const suffix = n >= 11 && n <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th");
  return n + suffix;
}

function searchStory(p: Prospect, points: SiteRank[], organic: number, mentions: number, prompts: number) {
  const query = `“${p.keyword.trim()}” in ${p.market.trim()}`;
  const pair = nearbyContrast(points);
  if (pair) {
    const distance = pair.miles < 0.5 ? "Less than half a mile" : pair.miles < 0.99 ? "Less than a mile"
      : pair.miles < 1.05 ? "About a mile" : `About ${Math.round(pair.miles * 10) / 10} miles`;
    return `When I searched for ${query}, you came up ${ordinal(pair.high)} on Google Maps. `
      + `${distance} ${pair.direction}, the same search put you ${ordinal(pair.low)}.`;
  }

  // With no meaningful nearby pair, lead with a single supported finding.
  const top = points.filter(point => point.rank !== null && point.rank <= 3).length;
  if (top === 0) return `I searched for ${query}. You didn’t come up among the first three Google Maps results anywhere I checked.`;
  if (organic > 3) {
    const result = organic === 11 ? "was outside the first 10 unpaid results" : `was the ${ordinal(organic)} unpaid result`;
    return `When I searched Google for ${query}, your service page ${result}.`;
  }
  if (mentions < prompts) {
    const scope = prompts === 1 ? "the one answer I checked" : mentions === 0
      ? `any of the ${prompts} answers I checked` : `${mentions} of the ${prompts} answers I checked`;
    return `I checked how you show up for ${query}. ChatGPT ${mentions ? "mentioned you in" : "didn’t mention you in"} ${scope}.`;
  }
  return `I searched for ${query}. You came up in the first three Google Maps results in some parts of the area and farther down in others.`;
}

function compose(p: Prospect, points: SiteRank[], organic: number, mentions: number, prompts: number) {
  const audience = /\b(?:physical therapy|physiotherapy|occupational therapy|speech therapy|dentistry|audiology)\b/i.test(p.industry)
    ? "new patients" : "people";
  const opening = p.rating && p.rating >= 4.5 && p.reviews && p.reviews >= 20
    ? `With a ${p.rating} rating across ${p.reviews} Google reviews, I figured ${audience} could find you easily without a referral. ` : "";
  const city = p.market.split(",")[0].trim();
  const company = p.company.trim();
  const showCity = city && !company.toLowerCase().includes(city.toLowerCase());
  return {
    subjectLine: `Finding ${company}${showCity ? " in " + city : ""}`,
    observations: opening + searchStory(p, points, organic, mentions, prompts),
    caseStudy: p.proof.trim().replace(/\s+/g, " "),
    closing: p.recommendation.trim()
      ? "I put together a full report on how you show up in local Google searches and ChatGPT, including what I’d fix first. Want me to send it over?"
      : "Can I send you the full report on how you show up in local Google searches and ChatGPT?",
  };
}

function evaluate(p: Prospect) {
  const today = new Date().toISOString().slice(0, 10);
  const blockers: string[] = [];
  const findings: string[] = [];
  let score = 0;
  let gap = false;

  if (!p.company.trim() || !hostname.test(p.domain) || !p.industry.trim() || !p.market.trim())
    blockers.push("Add the company, domain, industry and market.");
  if (!p.first_name.trim() || !email.safeParse(p.email).success)
    blockers.push("Add a first name and valid business email.");

  if (p.expert.trim() && p.credentials.trim() && isPublicUrl(p.expert_url)) score += 20;
  else blockers.push("Identify the participating expert, credentials and HTTPS profile.");
  if (p.scale.trim()) score += 15;
  else blockers.push("Record evidence of business size.");
  if (p.growth.trim()) score += 15;
  else blockers.push("Document a growth signal.");
  if (p.reviews !== null && !whole(p.reviews, 0, Number.MAX_SAFE_INTEGER))
    blockers.push("Use a whole review count.");
  if (p.rating !== null && !(p.rating >= 1 && p.rating <= 5))
    blockers.push("Use a rating from 1 to 5.");
  if (whole(p.reviews, 100, Number.MAX_SAFE_INTEGER) && p.rating !== null && p.rating >= 4.5 && p.rating <= 5)
    score += 10;

  if (!p.keyword.trim() || !date.safeParse(p.checked_on).success || p.checked_on > today)
    blockers.push("Add the search term and a valid test date through today.");

  // X is a completed check outside the first 100. Missing points are never losses.
  const ranks = p.maps.split(",").map(s => s.trim());
  const validMaps = ranks.length === 9 && ranks.every(s => /^(?:[1-9]\d?|100|X)$/.test(s));
  const top = ranks.filter(s => Number(s) <= 3).length;
  const points = rankedSites(p.map_coordinates, p.maps);
  if (validMaps && !points) blockers.push("Include nine distinct, valid search locations for the map.");
  if (validMaps) {
    findings.push(`You appeared in the top three Google Maps results at ${top} of the 9 locations I checked.`);
    score += Math.round(15 * (9 - top) / 9);
    if (top < 9) gap = true;
  } else {
    blockers.push("Enter nine Maps positions from 1 to 100, or X for outside the first 100.");
  }

  const { organic, prompts, mentions } = p;
  const validOrganic = whole(organic, 1, 11);
  if (validOrganic) {
    findings.push(organic === 11
      ? "Your service page was outside the first 10 organic Google results."
      : `Your service page ranked #${organic} in Google’s organic results.`);
    score += Math.round(15 * Math.max(0, organic - 3) / 8);
    if (organic > 3) gap = true;
  } else {
    blockers.push("Enter the organic position from 1 to 10 or 11 for outside the first 10.");
  }

  const ai = whole(prompts, 1, 100) && whole(mentions, 0, prompts);
  if (ai) {
    const company = p.company.trim() || "your business";
    findings.push(prompts === 1
      ? `ChatGPT ${mentions === 1 ? "mentioned" : "didn’t mention"} ${company} in the one answer I checked.`
      : `ChatGPT mentioned ${company} in ${mentions} of the ${prompts} answers I checked.`);
    score += Math.round(10 * (prompts - mentions) / prompts);
    if (mentions < prompts) gap = true;
  } else {
    blockers.push("Enter 1 to 100 completed ChatGPT tests and the number mentioning the company.");
  }

  if (validMaps && validOrganic && ai && !gap) blockers.push("No measured search gap in these results.");
  if (!p.evidence.trim()) blockers.push("Save sources, search locations and prompts.");
  if ([p.first_name, p.company, p.market, p.keyword, p.proof].some(unsafeCopy)
    || [p.first_name, p.company, p.market, p.keyword].some(value => /[\r\n\t]/.test(value))) {
    blockers.push("Keep names, search terms and case studies free of links, tracking, markup and template fields.");
  }
  const variables = !blockers.length && points && validOrganic && ai
    ? compose(p, points, organic, mentions, prompts)
    : { subjectLine: "", observations: "", caseStudy: "", closing: "" };
  const draft: FirstTouch = {
    subject: variables.subjectLine,
    paragraphs: [variables.observations, variables.caseStudy].filter(Boolean),
    closing: variables.closing, variables, blockers,
  };
  return { score, findings, draft };
}

// Drafting never changes approval or authorizes a send.
export function firstTouch(p: Prospect): FirstTouch {
  return evaluate(p).draft;
}

// Existing manual exports still require a reviewed report for follow-up.
export function assess(p: Prospect) {
  const { score, findings, draft } = evaluate(p);
  const blockers = [...draft.blockers];
  if (!p.opportunity.trim() || !p.recommendation.trim()) blockers.push("Describe the opportunity and first recommended change.");
  if (!p.proof.trim()) blockers.push("Include a relevant case study result.");
  if (!isPublicUrl(p.report_url)) blockers.push("Add an HTTPS link to the reviewed report.");
  if (p.verified !== true) blockers.push("Check the contact, exclusions, evidence and report.");

  return { score, blockers, findings, draft };
}

function cell(value: string): string {
  const text = value.trim().replace(/[\r\n\t]+/g, " ");
  // Quoting alone does not stop spreadsheet programs from evaluating formulas.
  const prefix = /^[=+@\-＝＋＠－]/.test(text) ? "'" : "";
  return '"' + prefix + text.replace(/"/g, '""') + '"';
}

export function instantlyCsv(rows: Prospect[]): string {
  if (!rows.length) throw new Error("Select at least one approved prospect.");
  const lines = [["Email", "First Name", "Company Name", ...customFields].join(",")];
  const emails = new Set<string>();
  const domains = new Set<string>();

  for (const p of rows) {
    const { draft, blockers } = assess(p);
    if (p.stage !== "approved" || blockers.length)
      throw new Error("Only approved prospects with complete, verified research can be exported.");
    const address = p.email.trim().toLowerCase();
    const domain = p.domain.toLowerCase().replace(/^www\./, "");
    if (emails.has(address) || domains.has(domain)) throw new Error("Duplicate email or company domain.");
    emails.add(address);
    domains.add(domain);
    // Explicit allowlist keeps private evidence and estimates out of Instantly.
    lines.push([
      address, p.first_name, p.company, ...customFields.map(field => draft.variables[field]),
    ].map(cell).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}
