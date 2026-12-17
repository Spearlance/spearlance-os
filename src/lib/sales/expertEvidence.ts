import { parse, type DefaultTreeAdapterTypes as Html } from "parse5";
import { normalizeDomain } from "./discovery";

export type SitePage = { url: string; html: string };
type Evidence = {
  ok: true; expert: string; first_name: string; credentials: string; expert_url: string;
  scale: string; growth: string; email: string; serviceUrl: string; evidence: string;
} | { ok: false; reason: string; hold?: boolean };
export type PracticeInput = {
  domain: string; industry: string; pages: SitePage[]; minClinicians: number; city?: string; state?: string;
};

// Restricted to public practice pages. The worker independently checks network destinations.
const team = /(?:^|[/-])(?:about|team|staff|therapists|providers|leadership|owner|founder|bio|dpt)(?:[/-]|$)/i;
// Only public directory links with a narrow name or credential pattern.
const shortBio = /^\/(?:[a-z]{2,32}-[a-z]|users\/[a-z]{2,32}-[a-z]{2,40}-(?:pt|dpt|mpt|dc)(?:-[a-z]{2,8}){0,3})\/?$/i;
const officePage = /^\/(?:locations?\/[a-z-]{2,65}|the-[a-z-]{2,52}-center|[a-z]{2}\/[a-z-]{2,65}\/\d{1,6}[a-z]?(?:-[a-z0-9]{1,28}){1,7})\/?$/i;
const careers = /(?:^|[/-])(?:careers?|jobs?|openings|join-(?:the|our)-team|hiring)(?:[/-]|$)/i;
const therapy = /(?:^|[/-])(?:physical-therapy|physiotherapy)(?:[/-]|$)/i;
const services = /(?:^|[/-])(?:services|specialties|treatments)(?:[/-]|$)/i;
const privatePath = /(?:^|[/_-])(?:patients?|clients?|portal|intake|records?|reviews?|testimonials?|forms?|book|pay|login|logout|account|private|admin|register|contact|apply|referral|appointments?|schedule|blog|news)(?:[/_-]|$)/i;

export function siteUrl(raw: string, domain: string, base?: URL) {
  if (!raw || raw.length > 400 || /[?#%@\\\s]/.test(raw)) return;
  try {
    const url = new URL(raw, base);
    if (url.protocol !== "https:" || url.port || !domain || normalizeDomain(url.hostname) !== domain ||
        !/^\/[a-z0-9_/-]*$/i.test(url.pathname) || url.pathname.includes("//") || privatePath.test(url.pathname)) return;
    if (url.pathname === "/" || [team, careers, therapy, services, shortBio, officePage].some(pattern => pattern.test(url.pathname))) return url;
  } catch { /* Ignore malformed links. */ }
}

// Read static markup only. Never execute a script, follow a form or retain general page text.
export function read(page: SitePage, mode: "facts" | "city" | "links" = "facts") {
  const teamLinks = mode === "links" && team.test(new URL(page.url).pathname);
  const links: string[] = [], lines: string[] = [], headings: number[] = [], directory: number[] = [];
  const captions: number[] = [];
  const mailLinks: { href: string; text: string }[] = [];
  const profileLinks: { href: string; lines: string[] }[] = [];
  const priorityLinks = new Map<string, number>();
  let baseTag = false;
  function visit(node: Html.ChildNode, block: number, depth: number) {
    if (depth > 100) return;
    if ("value" in node) {
      if (block >= 0) lines[block] += node.value;
      return;
    }
    if (!("tagName" in node)) return;
    const tag = node.tagName;
    const attr = (key: string) => node.attrs.find(a => a.name === key)?.value;
    if (/^(script|style|template|noscript|svg|form|textarea|iframe|blockquote|dialog|aside)$/.test(tag) ||
        attr("hidden") !== undefined || attr("aria-hidden") === "true" ||
        /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr("style") ?? "") ||
        /testimonial|review|patient[-_ ]?(?:stor|comment|quote|feedback)/i.test([attr("id"), attr("class")].join(" "))) return;
    if (mode !== "links" && (tag === "nav" || attr("role") === "navigation")) return;
    if (mode === "facts" && /^(header|footer)$/.test(tag)) return;
    const href = attr("href");
    if (tag === "base" && href) baseTag = true;
    if (tag === "a" && href && attr("download") === undefined) {
      links.push(href);
      if (/^mailto:/i.test(href)) mailLinks.push({ href,
        text: node.childNodes.map(child => "value" in child ? child.value : "").join("").trim() });
    }
    const from = links.length;
    const start = lines.length;
    if (/^(body|main|header|footer|address|h[1-6]|p|li|div|section|article|figure|figcaption)$/.test(tag)) {
      block = lines.push("") - 1;
      if (tag === "h1") headings.push(block);
      if (tag === "figcaption") captions.push(block);
      if (/^h[2-6]$/.test(tag)) directory.push(block);
    }
    if (tag === "br" && block >= 0) lines[block] += mode === "city" ? ", " : " ";
    for (const child of node.childNodes) visit(child, block, depth + 1);
    if (mode === "facts" && tag === "a" && href && attr("download") === undefined &&
        lines.length - start <= 5 && lines.length > start) {
      profileLinks.push({ href, lines: lines.slice(start).map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean) });
    }
    // Use the role beside a staff card to prioritize a visit, never as evidence
    // of ownership. Larger multi-person containers cannot promote every link.
    if (teamLinks && /^(figure|li|article|div)$/.test(tag) && links.length > from && links.length - from <= 3 &&
        links.slice(from).every(href => href === links[from]) &&
        lines.length - start < 10) {
      const card = lines.slice(start).join(" ").replace(/\s+/g, " ");
      const target = links[from];
      if (card.length < 360 && /\b(?:marketing|owner|founder)\b/i.test(card)) {
        const rank = /\bmarketing\b/i.test(card) ? -2 : -1;
        priorityLinks.set(target, Math.min(priorityLinks.get(target) ?? 0, rank));
      }
    }
  }
  for (const node of parse(page.html).childNodes) visit(node, -1, 0);
  if (baseTag) {
    if (mode === "links") links.length = 0;
    profileLinks.length = 0;
  }
  const text = lines.map(s => s.replace(/\s+/g, " ").trim());
  return { links, mailLinks, profileLinks, priorityLinks, captions: captions.map(i => text[i]), lines: text.filter(Boolean), headings: headings.map(i => text[i]), directory: directory.map(i => text[i]) };
}

// Corroborate the listing with an address or a local service heading.
// An occurrence inside a street name or a longer city name is insufficient.
export function listsCity(pages: SitePage[], city: string, state?: string): boolean {
  const domain = normalizeDomain(pages[0]?.url ?? "");
  const name = city.trim();
  if (!/^[\p{L}][\p{L} .’'-]{0,65}$/u.test(name) || (state !== undefined && !/^[a-z]{2}$/i.test(state))) return false;
  const escaped = name.replace(/\./g, "\\.");
  const region = state ? ",? +" + state + "\\b" : "(?:, +[a-z]{2}\\b| +[a-z]{2} +\\d{5}\\b|$)";
  const address = new RegExp("(?:^|, *)" + escaped + region, "iu");
  const heading = new RegExp("\\b(?:in|serving) +" + escaped + region, "iu");
  return pages.some(page => {
    if (!siteUrl(page.url, domain)) return false;
    const content = read(page, "city");
    return content.lines.some(s => address.test(s)) || content.headings.some(s => heading.test(s));
  });
}

/** Prioritize profiles, growth evidence and service pages ahead of broad indexes. */
export function rankedLinks(home: SitePage) {
  const domain = normalizeDomain(home.url);
  const base = siteUrl(home.url, domain);
  if (!base) return [];
  const ranked = new Map<string, number>();
  const seen = new Set<number>();
  const { links, priorityLinks } = read(home, "links");
  for (const href of links) {
    const url = siteUrl(href, domain, base);
    if (!url || url.pathname === "/" || url.pathname === base.pathname || ranked.has(url.href)) continue;
    const path = url.pathname;
    if (shortBio.test(path) && !team.test(base.pathname)) continue;
    const priority = priorityLinks.get(href) ?? (shortBio.test(path) ? 0 : careers.test(path) ? 1 : therapy.test(path) ? 2 :
      team.test(path) && /\/(?:[^/]+\/)+[^/]+-[^/]+\/?$|owner|founder|dpt/i.test(path) ? 0 : team.test(path) ? 3 : 4);
    // A long team directory must not crowd out the careers and service pages.
    ranked.set(url.href, seen.has(priority) ? priority + 5 : priority);
    seen.add(priority);
  }
  return [...ranked].sort((a, b) => a[1] - b[1]).slice(0, 8);
}

export function researchLinks(home: SitePage): string[] {
  return rankedLinks(home).map(([url]) => url);
}

type SiteFacts = ReturnType<typeof read> & { url: URL };
const title = /^(?:Dr\.? )?([\p{L}][\p{L}'’-]{1,35}) (?:([A-Z]\.?) )?([\p{L}][\p{L}'’-]{1,45}), ((?:PT, )?(?:DPT|MPT|PT)(?:, [A-Z]{2,8}){0,5})$/u;
const role = /^(?:practice |clinic )?(?:co[- ]?)?(owner|founder)(?:(?: (?:and|&|\||\/) |, )(?:physical therapist|clinic(?:al)? director|CEO|president|founder|owner|DPT|PT)){0,2}\.?$/i;
const reserved = /^(info|admin|billing|staff|team|office|appointments|sales|help|support|contact|frontdesk|hello|referrals|care|intake|jobs|hr|careers|owner|patients|marketing)$/;

const key = (s: string) => s.normalize("NFD").toLowerCase().replace(/[^a-z]/g, "");

export function directAddress(address: string, domain: string, first: string, last: string) {
  const hit = /^([a-z._-]+)@([a-z0-9.-]+)$/i.exec(address);
  if (!hit || hit[2].toLowerCase() !== domain) return false;
  const user = hit[1].toLowerCase(), f = key(first), l = key(last);
  return !!f && !!l && !reserved.test(user) &&
    [f, f + l, f[0] + l, f + l[0], f + "." + l, f + "_" + l].includes(user);
}

function profile(page: SiteFacts, domain: string, recovery: boolean) {
  if (!team.test(page.url.pathname)) return;
  const headings = recovery && !page.headings.length ? page.directory : page.headings;
  if (headings.length !== 1) return;
  const heading = headings[0];
  const index = page.lines.indexOf(heading);
  const parts = heading.split(/ [|–-] /);
  const [name] = parts;
  let position = parts[1] ?? page.lines[index + 1];
  let person = title.exec(name);
  if (recovery) {
    // A dedicated bio can put the credential just below the name. Read only
    // adjacent blocks and keep the matching full name in the URL mandatory.
    if (parts.length > 2 || index < 0 || careers.test(page.url.pathname)) return;
    person ??= title.exec(name.replace(/([^,]) ((?:DPT|MPT|PT)\b)/, "$1, $2"));
    if (!person && parts.length === 1 && position) {
      person = title.exec(name + ", " + position);
      position = page.lines[index + 2];
    }
    if (!position || !/\b(?:co)?owner\b/i.test(position)) return;
    position = position.replace(/\s*([&/])\s*/g, " $1 ")
      .replace(/^(physical therapist|CEO|president|clinical director) (?:and|&|\/) ((?:co-?)?owner)$/i, "$2 & $1");
  }
  if (!person || !position || !role.test(position) || page.lines.some(s => /\b(former (?:owner|founder)|retired|in memoriam)\b/i.test(s))) return;
  const [, first, middle = "", last, degree] = person;
  const f = key(first), l = key(last);
  const slug = page.url.pathname.split("/").filter(Boolean).pop() ?? "";
  const profileName = key(slug.replace(/^(?:meet-dr|meet|dr)-/i, "").replace(/-(?:dpt|mpt|pt)$/i, ""));
  if (!f || !l || ![f + l, f + key(middle) + l].includes(profileName)) return;
  const emails = new Set<string>();
  const contacts = [...page.links.filter(s => /^mailto:/i.test(s)), ...page.lines.filter(s => s.includes("@"))];
  for (const link of contacts) {
    const hit = /^(?:mailto:|email: )?([a-z._-]+)@([a-z0-9.-]+)$/i.exec(link);
    if (!hit) {
      if (recovery) return; // Do not resolve a conflicting or obscured contact by guessing.
      continue;
    }
    const email = (hit[1] + "@" + hit[2]).toLowerCase();
    if (directAddress(email, domain, first, last)) emails.add(email);
    else if (recovery && !reserved.test(hit[1].toLowerCase())) return;
  }
  if (emails.size > 1 || (!recovery && !emails.size)) return;
  return { expert: [first, middle, last].filter(Boolean).join(" "), first_name: first, last_name: last,
    credentials: degree + ", " + position, expert_url: page.url.href, email: [...emails][0] };
}

const teamSize = /^(?:our team (?:includes|has|consists of|of)|we (?:have|employ)) (\d{1,3})\+? (?:licensed )?(?:physical therapists|clinicians|therapists|PTs)\b/i;
const opening = /^(?:(?:(?:we are|we['’]re) (?:currently |actively )?|now )(?:hiring:?|seeking|looking for)|(?:open position|hiring):|join (?:us|our team) as|we have an (?:immediate )?opening for) (?:an? )?(?:(?:full|part)[ -]time )?(?:licensed )?physical therapists?\b(?! assistants?\b)/i;
const inactive = /\b(?:closed|expired|filled|no (?:current |open )?(?:positions|openings)|not (?:currently )?(?:hiring|accepting)|no longer accepting)\b/i;

// Count only distinct credentialed names on one current staff index, never combine
// qualifying names across profiles, jobs, locations or multiple copies of a page.
function scaleEvidence(pages: SiteFacts[], min: number) {
  let directory: { scale: string; source: string } | undefined;
  for (const page of pages) {
    const path = page.url.pathname;
    if (path !== "/" && (!team.test(path) || careers.test(path))) continue;
    for (const line of page.lines) {
      const size = teamSize.exec(line);
      if (size) return Number(size[1]) >= min ? { scale: size[0], source: page.url.href } : undefined;
    }
    if (!/(?:^|[/-])(?:team|therapists|providers|staff)\/?$/i.test(path) ||
        page.lines.some(s => /\b(?:alumni|retired|former staff|in memoriam)\b/i.test(s))) continue;
    const names = new Set<string>();
    for (const line of page.directory) {
      const clinician = title.exec(line);
      if (clinician) names.add((clinician[1] + " " + clinician[3]).toLowerCase());
    }
    // Many staff pages use a figure and a credentialed caption for each
    // therapist. Do not add these to the headings or count assistants.
    const cards = new Set<string>();
    for (const caption of page.captions) {
      const person = /^(?:Dr\.? )?([A-Z][a-z'-]{1,34}) (?:[A-Z]\. )?([A-Z](?:\.|[a-z'-]{1,44})),? (?:PT|DPT|MPT)(?=,|$| \|)/.exec(caption);
      if (person && !/\b(?:assistant|student|former|retired)\b/i.test(caption))
        cards.add((person[1] + " " + person[2]).toLowerCase());
    }
    const count = Math.max(names.size, cards.size);
    if (count >= min) directory = {
      scale: "The team page lists " + count + " distinct physical therapists.", source: page.url.href,
    };
  }
  return directory;
}

// A shared footer confirms the practice has an office, not which office a service
// page represents. Prefer exactly one matching heading over a generic fallback.
function serviceForOffice(pages: SiteFacts[], city?: string, state?: string) {
  const locations = new Set<string>();
  if (city) {
    locations.add(city.trim().toLowerCase());
    if (state) locations.add((city.trim() + " " + state.trim()).toLowerCase());
  }
  const local = new Map<string, SiteFacts>();
  const candidates = new Map<string, SiteFacts>();
  for (const page of pages) {
    const path = page.url.pathname.replace(/\/$/, "");
    if (!therapy.test(path) || careers.test(path) || page.headings.length !== 1) continue;
    const heading = /^(?:physical therapy|physiotherapy)(?: services)?(?: in (.+))?$/i.exec(page.headings[0]);
    if (!heading) continue;
    if (candidates.has(path) && candidates.get(path)!.headings[0] !== heading[0]) return;
    candidates.set(path, page);
    if (heading[1] && locations.has(heading[1].replace(/, */, " ").toLowerCase())) local.set(path, page);
  }
  if (local.size === 1) return [...local.values()][0];
  if (candidates.size !== 1) return;
  const [page] = candidates.values();
  if (/ in /i.test(page.headings[0])) return;
  // A generic title on a city-specific path is insufficient evidence.
  if (/^\/(?:(?:our-)?(?:services|specialties|treatments)\/)?(?:physical-therapy|physiotherapy)(?:-services)?\/?$/i.test(page.url.pathname)) return page;
}

const noProfile = "No unambiguous owner profile with credentials and a direct company email";

// Make the pre-lookup decision from the practice site alone. The requested
// person and domain must never come from a lead database or the model.
export function practiceCandidate(input: PracticeInput, recovery: boolean) {
  const fail = (reason: string, hold?: boolean): Extract<Evidence, { ok: false }> =>
    hold ? { ok: false, reason, hold } : { ok: false, reason };
  if (!/^(?:physical therapist|physiotherapist|(?:physical therapy|physiotherapy)(?: clinic| center)?)$/i.test(input.industry.trim()))
    return fail("No credential rules for this specialty");
  if (!Number.isSafeInteger(input.minClinicians) || input.minClinicians < 1) return fail("Invalid team size requirement");
  const domain = normalizeDomain(input.domain);
  const pages = input.pages.flatMap(page => {
    const url = siteUrl(page.url, domain);
    return url ? [{ url, ...read(page) }] : [];
  });
  const owners = pages.map(p => profile(p, domain, recovery)).filter(p => p !== undefined);
  if (owners.length !== 1) return fail(recovery ? "No unique current credentialed owner" : noProfile, recovery);
  const { last_name, email, ...owner } = owners[0];
  if (recovery) {
    // A second or stale owner claim cannot be resolved by choosing the
    // first profile with a mailbox. Count even uncredentialed competitors.
    const conflict = pages.some(p => {
      const claims = p.lines.filter(line => /\b(?:co)?(?:owners?|founders?)\b/i.test(line) &&
        !/^(?:meet (?:our |the )?|our |the )(?:owners?|founders?)$/i.test(line));
      const bio = p.url.href === owner.expert_url;
      if (claims.length > (bio ? 1 : 0)) return true;
      return p.lines.some(line => (bio || line.toLowerCase().includes(owner.expert.toLowerCase())) &&
        /\b(?:retir(?:ed|ing|ement)|former owner|no longer|deceased|passed away|in memoriam)\b/i.test(line));
    });
    if (conflict) return fail("Conflicting owner evidence", true);
  }
  return qualifyPractice(input, { ...owner, last_name, email }, pages);
}

// A different source of ownership evidence must still clear the identical
// scale, hiring and location-specific service checks before a paid lookup.
export function qualifyPractice(input: PracticeInput, selected: {
  first_name: string; last_name: string; expert: string; expert_url: string;
  credentials: string; email?: string;
}, existing?: SiteFacts[]) {
  const fail = (reason: string, hold?: boolean): Extract<Evidence, { ok: false }> =>
    hold ? { ok: false, reason, hold } : { ok: false, reason };
  const { last_name, email, ...owner } = selected;
  const domain = normalizeDomain(input.domain);
  const pages = existing ?? input.pages.flatMap(page => {
    const url = siteUrl(page.url, domain);
    return url ? [{ url, ...read(page) }] : [];
  });
  const size = scaleEvidence(pages, input.minClinicians);
  if (!size) return fail("Practice team size unconfirmed or below minimum");
  const jobs = pages.find(p => careers.test(p.url.pathname) && p.lines.some(s => opening.test(s))
    && !p.lines.some(s => inactive.test(s)));
  if (!jobs) return fail("No active physical therapist opening found");
  const service = serviceForOffice(pages, input.city, input.state);
  if (!service) return fail("No unique physical therapy service page for this office", true);
  const facts = { ...owner, scale: size.scale, growth: "The practice is hiring a physical therapist.",
    serviceUrl: service.url.href, evidence: [
      (email ? "Owner, credentials and published email: " : "Owner and credentials: ") + owner.expert_url, "Team size: " + size.source,
      "Hiring: " + jobs.url.href, "Physical therapy: " + service.url.href,
    ].join("\n") };
  return { ok: true as const, facts, email, request: { domain, first_name: owner.first_name, last_name } };
}

/** PT pilot. Evidence is a published claim, never a license check, revenue estimate or verified inbox. */
export function findExpertEvidence(input: PracticeInput): Evidence {
  const result = practiceCandidate(input, false);
  if (result.ok === false) return result;
  if (!result.email) return { ok: false, reason: noProfile };
  return { ok: true, ...result.facts, email: result.email };
}
