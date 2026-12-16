import { parseLocations } from "./locations";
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

// Score ranks the review queue. Approval requires evidence independently of score.
export function assess(p: Prospect) {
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
  if (!parseLocations(p.map_coordinates)) blockers.push("Include nine distinct, valid search locations for the map.");
  if (validMaps) {
    const top = ranks.filter(s => Number(s) <= 3).length;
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
  if (!p.opportunity.trim() || !p.recommendation.trim()) blockers.push("Describe the opportunity and first recommended change.");
  if (!p.proof.trim()) blockers.push("Include a relevant case study result.");
  if (!isPublicUrl(p.report_url)) blockers.push("Add an HTTPS link to the reviewed report.");
  if (p.verified !== true) blockers.push("Check the contact, exclusions, evidence and report.");

  return {
    score, blockers, findings,
    subject: `${p.company.trim()} on Google and ChatGPT`,
    intro: `I ran a report to see how easy it is to find ${p.company.trim()} when someone searches for “${p.keyword.trim()}” in ${p.market.trim()}.`,
    closing: "Would you have 15 minutes next week to talk through what I’d change first?",
  };
}

function cell(value: string): string {
  const text = value.trim().replace(/[\r\n\t]+/g, " ");
  // Quoting alone does not stop spreadsheet programs from evaluating formulas.
  const prefix = /^[=+@\-＝＋＠－]/.test(text) ? "'" : "";
  return '"' + prefix + text.replace(/"/g, '""') + '"';
}

export function instantlyCsv(rows: Prospect[]): string {
  if (!rows.length) throw new Error("Select at least one approved prospect.");
  const lines = ["Email,First Name,Company Name,subjectLine,introduction,findings,opportunity,reportURL,caseStudy,closing"];
  const emails = new Set<string>();
  const domains = new Set<string>();

  for (const p of rows) {
    const draft = assess(p);
    if (p.stage !== "approved" || draft.blockers.length)
      throw new Error("Only approved prospects with complete, verified research can be exported.");
    const address = p.email.trim().toLowerCase();
    const domain = p.domain.toLowerCase().replace(/^www\./, "");
    if (emails.has(address) || domains.has(domain)) throw new Error("Duplicate email or company domain.");
    emails.add(address);
    domains.add(domain);
    // Explicit allowlist keeps private evidence and estimates out of Instantly.
    lines.push([
      address, p.first_name, p.company, draft.subject, draft.intro, draft.findings.join(" "),
      p.opportunity, p.report_url, p.proof, draft.closing,
    ].map(cell).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}
