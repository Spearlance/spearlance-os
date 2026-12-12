// Resolving a client from what a person typed, with no model call.
//
// Pure functions only (no eve, no network), so they can be unit tested. The
// list of clients always comes from `list_clients` called with the agent's own
// key, so a name can only ever resolve to a client that key is assigned to.

export type ClientRef = { id: string; name: string; website_url: string | null };

/** Any 8-4-4-4-12 hex ID. Looser than RFC 4122 on purpose: synthetic Dev clients use IDs with no version digit. */
export const CLIENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

// Words that say what kind of business it is, not which business it is.
const GENERIC = new Set([
  "the", "and", "of", "for", "llc", "inc", "co", "corp", "company", "ltd", "pllc", "pc", "llp", "group", "services", "service",
  "solutions", "associates", "partners", "construction", "builders", "building", "contracting", "contractors", "roofing",
  "plumbing", "heating", "cooling", "hvac", "electric", "electrical", "landscaping", "dental", "dentistry", "medical",
  "health", "healthcare", "therapy", "clinic", "law", "legal", "realty", "homes", "home", "media", "marketing", "demo",
  "test", "synthetic", "zz", "client", "new", "north", "south", "east", "west", "city", "county", "american", "national",
]);

/** Lowercase, apostrophes dropped ("O'Hanlon" -> "ohanlon"), everything else non-alphanumeric becomes a space. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['‘’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function domainOf(url: string | null): string | null {
  if (!url) return null;
  const host = url.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#:]/)[0];
  return host && host.includes(".") ? host : null;
}

function hasPhrase(haystack: string, phrase: string): boolean {
  return phrase.length > 0 && ` ${haystack} `.includes(` ${phrase} `);
}

const LEGAL = new Set(["llc", "inc", "co", "corp", "company", "ltd", "pllc", "pc", "llp"]);

/** The name without its trailing legal form ("Demo Construction Co" -> "demo construction"), when two or more words remain. */
function tradingName(name: string): string {
  const words = normalize(name).split(" ");
  while (words.length && LEGAL.has(words[words.length - 1])) words.pop();
  return words.length >= 2 ? words.join(" ") : "";
}

/** The words of a name that identify the business ("O'Hanlon Construction LLC" -> ["ohanlon"]). */
function distinctiveTokens(name: string): string[] {
  return normalize(name).split(" ").filter((t) => t.length >= 4 && !GENERIC.has(t));
}

/**
 * Clients a piece of text refers to. A client matches when the text contains its
 * ID, its website domain, its full name, or a distinctive word of its name that
 * no other visible client shares. Ambiguous words match nothing: the agent then
 * asks, or uses `resolve_client`.
 */
export function matchClients(text: string, clients: readonly ClientRef[]): ClientRef[] {
  const raw = text.toLowerCase();
  const norm = normalize(text);
  const ids = new Set((raw.match(UUID) ?? []).map((id) => id.toLowerCase()));

  const owners = new Map<string, Set<string>>();
  for (const c of clients) {
    for (const t of new Set(distinctiveTokens(c.name))) {
      const set = owners.get(t) ?? new Set<string>();
      set.add(c.id);
      owners.set(t, set);
    }
  }

  const matched: ClientRef[] = [];
  for (const c of clients) {
    const domain = domainOf(c.website_url);
    const fullName = normalize(c.name);
    const hit =
      ids.has(c.id.toLowerCase()) ||
      (domain !== null && new RegExp(`(^|[^a-z0-9.-])(www\\.)?${domain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9-])`).test(raw)) ||
      (fullName.length >= 4 && hasPhrase(norm, fullName)) ||
      hasPhrase(norm, tradingName(c.name)) ||
      distinctiveTokens(c.name).some((t) => owners.get(t)?.size === 1 && hasPhrase(norm, t));
    if (hit) matched.push(c);
  }
  return matched;
}

export type Pin = { query: string; clients: { id: string; name: string }[] };

/**
 * The client scope of a conversation: the clients named in the most recent
 * message from a person that names any. Earlier mentions are replaced when a
 * later message names a different client, and kept when a follow-up names none.
 *
 * A pin is a choice `resolve_client` made for wording the matcher cannot resolve
 * alone (an alias, a partial name). It applies when that wording is at least as
 * recent as the last message that names a client outright.
 */
export function resolveScope(userTexts: readonly string[], clients: readonly ClientRef[], pin?: Pin | null, max = 3): { id: string; name: string }[] {
  let named: ClientRef[] = [];
  let namedAt = -1;
  for (let i = userTexts.length - 1; i >= 0; i--) {
    const found = matchClients(userTexts[i], clients);
    if (found.length) {
      named = found;
      namedAt = i;
      break;
    }
  }
  const pinned = (pin?.clients ?? []).filter((p) => clients.some((c) => c.id === p.id));
  if (pin && pinned.length) {
    const q = normalize(pin.query);
    let pinnedAt = -1;
    for (let i = userTexts.length - 1; i >= 0 && q; i--) {
      if (normalize(userTexts[i]).includes(q)) {
        pinnedAt = i;
        break;
      }
    }
    if (namedAt === -1 || pinnedAt >= namedAt) return pinned.slice(0, max);
  }
  return named.slice(0, max).map((c) => ({ id: c.id, name: c.name }));
}

export function scopeFromMessages(userTexts: readonly string[], clients: readonly ClientRef[], max = 3): ClientRef[] {
  const ids = new Set(resolveScope(userTexts, clients, null, max).map((c) => c.id));
  return clients.filter((c) => ids.has(c.id));
}

/** Looser search for the `resolve_client` tool: partial names and domains, best first. */
export function searchClients(query: string, clients: readonly ClientRef[], limit = 5): ClientRef[] {
  const exact = matchClients(query, clients);
  if (exact.length) return exact.slice(0, limit);
  const q = normalize(query);
  const tokens = q.split(" ").filter((t) => t.length >= 3 && !GENERIC.has(t));
  if (!tokens.length) return [];
  const scored: { c: ClientRef; score: number }[] = [];
  for (const c of clients) {
    const hay = `${normalize(c.name)} ${normalize(domainOf(c.website_url) ?? "")}`;
    const words = hay.split(" ");
    let score = 0;
    for (const t of tokens) {
      if (words.includes(t)) score += 3;
      else if (words.some((w) => w.startsWith(t) || t.startsWith(w) && w.length >= 4)) score += 2;
      else if (hay.replace(/ /g, "").includes(t)) score += 1;
    }
    if (score > 0) scored.push({ c, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name)).slice(0, limit).map((s) => s.c);
}
