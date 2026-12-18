import { directAddress, read, siteUrl, type SitePage } from "./expertEvidence";

export type ContactEvidence = {
  first: string; last: string; role: string; credentials: string; url: string;
  email?: string; marketing: boolean; owner: boolean;
};

type Facts = ReturnType<typeof read> & { url: URL };
const name = /^(?:Dr\.? )?([\p{Lu}][\p{L}'’-]{1,35}) (?:([A-Z]\.?) )?([\p{Lu}][\p{Ll}'’-][\p{L}'’-]{0,44}|[A-Z]\.)(?=[ ,|]|$)/u;
const degree = /^(?:PT|DPT|MPT|DC|CSCS|MBA|MS\.?|OCS|COMT|FAAOMPT|HFD|CMTPT|Cert\. ?[A-Z]{2,8})$/;
const clinical = /^(?:DPT|MPT|PT|DC)$/;
const marketingTitle = /^(?:chief marketing officer|CMO|(?:digital )?marketing director|(?:executive )?director of (?:digital )?marketing)$/i;
const ownerTitle = /^(?:(?:practice|clinic) )?(?:co[- ]?)?owner$/i;
const otherTitle = /^(?:CEO|president|(?:co[- ]?)?founder|physical therapist|clinic(?:al)? director|community relations(?: fitness program director)?)$/i;
const stale = /\b(?:former (?:clinic |practice )?(?:co[- ]?)?(?:owner|founder|director|chief|marketing)|retir(?:ed|ing|ement)|departed|resigned|passed away|no longer|deceased|in memoriam)\b/i;
const key = (s: string) => s.normalize("NFD").toLowerCase().replace(/[^a-z]/g, "");
const clinicalDegrees = (s: string) => s.split(", ").filter(d => clinical.test(d));
const fullName = (p: { first: string; last: string }) => (p.first + " " + p.last).toLowerCase();

function practicePages(pages: SitePage[], domain: string): Facts[] {
  return pages.flatMap(page => {
    const url = siteUrl(page.url, domain);
    return url ? [{ url, ...read(page) }] : [];
  });
}

function inactive(pages: Facts[], display: string) {
  return pages.some(p => p.lines.some((line, i) => stale.test(line) &&
    (line.toLowerCase().includes(display) || p.lines[i - 1]?.toLowerCase().includes(display))));
}

// Reject conflicting contacts outright rather than enabling a paid lookup to resolve them.
function mailbox(p: Facts, domain: string, first: string, last: string) {
  const found = new Set<string>();
  const add = (raw: string) => {
    if (!directAddress(raw, domain, first, last)) return false;
    found.add(raw.toLowerCase());
    return true;
  };
  for (const { href, text } of p.mailLinks) {
    const address = href.slice(7).toLowerCase();
    const label = text.trim().toLowerCase();
    if (![address, "email " + first.toLowerCase(), "contact " + first.toLowerCase()].includes(label) || !add(address)) return null;
  }
  for (const line of p.lines) {
    if (!line.includes("@")) continue;
    const value = line.toLowerCase();
    const prefix = "contact " + first.toLowerCase() + " by email at ";
    if (!add(value.startsWith(prefix) ? value.slice(prefix.length) : value.replace(/^email: /, ""))) return null;
  }
  return found.size > 1 ? null : [...found][0];
}

function dedicated(p: Facts, domain: string): ContactEvidence | undefined {
  if (p.lines.some(s => stale.test(s)) || p.headings.length > 1 ||
      !/(?:^|[/-])(?:team|staff|therapists|providers|leadership|owner|founder|bio|users|about|dpt)(?:[/-]|$)|^\/[a-z]{2,32}-[a-z]\/?$/i.test(p.url.pathname) ||
      /(?:^|[/-])(?:jobs?|careers?|hiring|join|openings?)(?:[/-]|$)/i.test(p.url.pathname)) return;
  const headings = [...p.headings, ...p.directory].filter(s => !/^(?:our |meet (?:the |our )?)?(?:team|staff)$/i.test(s));
  if (!headings.length || headings.length > 2) return;
  const heading = headings[0];
  const person = name.exec(heading);
  if (!person) return;
  const [, first, middle = "", last] = person;
  const slug = p.url.pathname.split("/").filter(Boolean).pop() ?? "";
  const pathName = slug.replace(/^(?:meet-dr|meet|dr)-/i, "").replace(/(?:-(?:dpt|mpt|pt|dc|cscs))+$/i, "");
  if (!/^[a-z]+(?:-[a-z]+)+$/i.test(pathName) || ![key(first + last), key(first + middle + last)].includes(key(pathName))) return;
  const index = p.lines.indexOf(heading);
  if (index < 0 || p.lines.lastIndexOf(heading) !== index) return;

  // Accept only adjacent credentials and a bounded list of actual titles. Do not keep bio prose.
  const credentials: string[] = [];
  let role = "";
  for (const block of [heading.slice(person[0].length), ...p.lines.slice(index + 1, index + 3)]) {
    role = block.replace(/^[ ,|]+/, "");
    while (role) {
      const token = role.split(/, | \| /, 1)[0];
      if (!degree.test(token)) break;
      credentials.push(token);
      if (credentials.length > 8) return;
      role = role.slice(token.length).replace(/^[ ,|]+/, "");
    }
    if (role) break;
  }
  const intro = role.match(/^(?:Dr\.? )?(.{3,85}?) is the (founder and clinic director) of /i);
  if (intro && intro[1] === [first, middle, last].filter(Boolean).join(" ")) role = intro[2];
  if (!role || role.length > 110 || (headings.length === 2 && headings[1] !== role)) return;
  const titles = role.split(/ *(?:[,&|/]| and ) */i);
  if (titles.some(t => !marketingTitle.test(t) && !ownerTitle.test(t) && !otherTitle.test(t))) return;
  const marketing = titles.some(t => marketingTitle.test(t));
  const owner = titles.some(t => ownerTitle.test(t));
  const clinicalLeader = (owner || titles.some(t => /founder/i.test(t))) && credentials.some(t => clinical.test(t));
  // A marketing executive can be a contact without a clinical degree. An
  // owner claim is eligible only with a published clinical credential.
  if (!clinicalLeader && !(marketing && !owner)) return;
  if (p.lines.some((line, i) => i !== index && line !== role && /\b(?:co[- ]?)?owners?\b/i.test(line))) return;
  const email = mailbox(p, domain, first, last);
  if (email === null) return;
  // A public last initial can never be expanded or used to generate an email.
  if (last.endsWith(".") && !(marketing && owner && clinicalLeader && email === first.toLowerCase() + "@" + domain)) return;
  return { first, last, credentials: credentials.join(", "), role, owner, marketing,
    url: p.url.href, ...(email ? { email } : {}) };
}

// A historical founder claim requires a matching current staff entry and a second,
// independent description of the same founding. It is never proof of current ownership.
function founders(pages: Facts[]): ContactEvidence[] {
  const results: ContactEvidence[] = [];
  const history = pages.filter(p => /(?:^|[/-])about(?:[/-]|$)/i.test(p.url.pathname));
  if (!history.length) return results;
  for (const page of pages) {
    if (!/\/(?:our-)?(?:team|staff)\/?$/i.test(page.url.pathname) || page.directory.length > 250 ||
        page.lines.some(s => stale.test(s))) continue;
    for (const heading of page.directory) {
      const person = name.exec(heading);
      if (!person || person[0] !== heading || person[3].endsWith(".")) continue;
      const [, first, , last] = person;
      const index = page.lines.indexOf(heading);
      const credentials = page.lines[index + 1];
      if (!credentials || credentials.length > 80 || !clinicalDegrees(credentials).length || !credentials.split(", ").every(t => degree.test(t))) continue;
      const lines = page.lines.slice(index + 2, index + 6);
      const found = lines.findIndex(line => line.includes(first + " founded "));
      if (found < 0 || lines.slice(0, found + 1).some(line => page.directory.includes(line))) continue;
      const company = lines[found].split(first + " founded ")[1]?.match(/^(.{3,90}?) in (\d{4})\b/);
      if (!company || !history.some(p => p.lines.some(line =>
        line.startsWith("In " + company[2] + ", " + heading + ", " + credentials.split(", ")[0] + " started " + company[1] + " ")))) continue;
      results.push({ first, last, role: "Founder", credentials, url: page.url.href, marketing: false, owner: false });
    }
  }
  return results;
}

export function contactEvidence(pages: SitePage[], domain: string): ContactEvidence[] {
  const facts = practicePages(pages, domain);
  const all = [...facts.map(p => dedicated(p, domain)).filter(c => c !== undefined), ...founders(facts)];
  return all.filter(c => !inactive(facts, fullName(c)) && !all.some(other => {
    if (other === c) return false;
    if (c.email && c.email === other.email) return true;
    if (other.first !== c.first) return false;
    return other.last === c.last || (c.last.endsWith(".") || other.last.endsWith(".")) && c.last[0] === other.last[0];
  }));
}

// The registry provider first checks the active organization, city, street and suite.
// Here, bind that official to a single visible staff card. Use only the clinical
// credentials published on the site and never copy a directory-wide address.
export function registryProfile(pages: SitePage[], domain: string, official: {
  first: string; last: string; role: string; credential: string; npi: string;
}): ContactEvidence | undefined {
  const titles = official.role.split(/\s*(?:[&/,]|\band\b)\s*/i);
  if (!titles.some(t => ownerTitle.test(t)) || titles.some(t => !ownerTitle.test(t) &&
      !otherTitle.test(t) && !/^(?:chiropractor|PT|DPT)$/i.test(t))) return;
  const credentials = official.credential.replace(/\./g, "").toUpperCase().split(/[, ]+/);
  const display = fullName(official);
  const facts = practicePages(pages, domain);
  if (inactive(facts, display)) return;
  const agrees = (degrees: string) => {
    const clinicalTitles = clinicalDegrees(degrees);
    return clinicalTitles.length > 0 && clinicalTitles.every(d => credentials.includes(d));
  };
  const bios = facts.map(p => dedicated(p, domain)).filter(c => c && fullName(c) === display);
  if (bios.length > 1) return;
  const person = bios[0];
  if (person && (!agrees(person.credentials) || !(person.owner || /\bfounder\b/i.test(person.role)))) return;
  let match: ContactEvidence | undefined;
  for (const p of facts) {
    const { url } = p;
    if (!/(?:^|[/-])(?:team|staff|about|providers|therapists)(?:-us)?\/?$/i.test(url.pathname) ||
        p.lines.some(line => stale.test(line))) continue;
    for (const link of p.profileLinks) {
      const [label, degrees] = link.lines;
      if (!label || label.toLowerCase() !== display) continue;
      const bio = siteUrl(link.href, domain, url);
      const member = name.exec(label);
      if (match || !bio || !member || member[0] !== label || !p.directory.includes(label) ||
          link.lines.length !== 2 || !degrees || degrees.length > 80 || !agrees(degrees) ||
          !degrees.split(", ").every(d => degree.test(d))) return;
      const slug = bio.pathname.split("/").filter(Boolean).pop()?.split("-") ?? [];
      const [first, last, ...suffix] = slug;
      if (first !== key(member[1]) || last !== key(member[3]) ||
          suffix.some(s => !degrees.split(", ").includes(s.toUpperCase()))) return;
      match = { first: member[1], last: member[3], role: official.role, credentials: degrees,
        url: url.href, marketing: false, owner: true };
    }
  }
  return person ? { ...person, owner: true, role: official.role } : match;
}
