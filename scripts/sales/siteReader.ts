import { lookup } from "node:dns";
import { get } from "node:https";
import type { IncomingMessage } from "node:http";
import { BlockList, isIPv4, type LookupFunction } from "node:net";
import { normalizeDomain } from "../../src/lib/sales/discovery";
import { siteUrl } from "../../src/lib/sales/expertEvidence";

// IPv4-only pilot. Exclude IANA special-purpose ranges, multicast and cloud infrastructure.
const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["168.63.129.16", 32], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.31.196.0", 24], ["192.52.193.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["192.175.48.0", 24], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) blocked.addSubnet(network, prefix);

// This is the socket's own resolver. Connect to the checked IP without a second
// lookup. Keep the original hostname for Host, TLS SNI and certificate checks.
const publicLookup: LookupFunction = (host, _, done) => {
  lookup(host + ".", { family: 4, all: true }, (error, answers) => {
    if (error || !answers.length || answers.some(a => !isIPv4(a.address) || blocked.check(a.address))) {
      return done(new Error("No public website address"), "");
    }
    done(null, answers[0].address, 4);
  });
};

const bot = "SpearlanceResearch";
const redirects = [301, 302, 303, 307, 308];

async function download(url: URL, signal: AbortSignal, robots = false) {
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    get(url, {
      agent: false, family: 4, lookup: publicLookup, signal, rejectUnauthorized: true,
      headers: { "User-Agent": bot + "/1.0 (+https://www.spearlance.com/)", "Accept-Encoding": "identity" },
    }, resolve).on("error", reject);
  });
  try {
    const { statusCode = 0, headers } = response;
    if (redirects.includes(statusCode) && headers.location) return { redirect: headers.location };
    if (robots && (statusCode === 404 || statusCode === 410)) return { text: "" };
    const mime = headers["content-type"]?.split(";")[0].trim().toLowerCase() ?? "";
    const accepted = robots ? ["text/plain"] : ["text/html", "application/xhtml+xml"];
    const limit = robots ? 512_000 : 1_500_000;
    if (statusCode !== 200 || !accepted.includes(mime) || Number(headers["content-length"]) > limit ||
        (headers["content-encoding"] ?? "identity") !== "identity") throw new Error("Unsupported website response");
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of response) {
      size += part.length;
      if (size > limit) throw new Error("Website response too large");
      parts.push(part);
    }
    if (!response.complete) throw new Error("Incomplete website response");
    return { text: Buffer.concat(parts).toString("utf8") };
  } finally {
    response.destroy();
  }
}

// Conservative subset. Honor all applicable disallows, even if the site also
// grants a more specific exception. Match '*' without evaluating untrusted regex.
function disallowed(text: string, path: string) {
  let applies = false, rulesStarted = false;
  for (const line of text.split(/[\r\n]/)) {
    const [key, raw] = line.split("#", 1)[0].split(/:(.*)/s);
    if (raw === undefined) continue;
    const kind = key.trim().toLowerCase(), value = raw.trim();
    if (kind === "user-agent") {
      if (rulesStarted) applies = rulesStarted = false;
      applies ||= value === "*" || value.toLowerCase() === bot.toLowerCase();
    } else if (kind === "disallow" || kind === "allow") {
      rulesStarted = true;
      if (!applies || kind !== "disallow" || !value) continue;
      const rule = decodeURIComponent(value);
      const anchored = rule.endsWith("$");
      const [start, ...rest] = (anchored ? rule.slice(0, -1) : rule).split("*");
      if (!path.startsWith(start)) continue;
      if (!rest.length) {
        if (!anchored || path === start) return true;
        continue;
      }
      const tail = anchored ? rest.pop()! : "";
      let cursor = start.length;
      if (path.endsWith(tail) && rest.every(piece => {
        const index = path.indexOf(piece, cursor);
        cursor = index + piece.length;
        return index >= 0 && cursor <= path.length - tail.length;
      }) && cursor <= path.length - tail.length) return true;
    }
  }
  return false;
}

const policies = new Map<string, { expires: number; text: string }>();

async function checkPolicy(page: URL, domain: string, signal: AbortSignal) {
  let policy = policies.get(page.origin);
  if (!policy || policy.expires <= Date.now()) {
    let url = new URL("/robots.txt", page);
    for (let i = 0; i <= 3; i++) {
      const result = await download(url, signal, true);
      if (result.text !== undefined) {
        policy = { text: result.text, expires: Date.now() + 300_000 };
        if (policies.size >= 64) policies.clear();
        policies.set(page.origin, policy);
        break;
      }
      url = new URL(result.redirect, url);
      if (i === 3 || url.protocol !== "https:" || normalizeDomain(url.hostname) !== domain ||
          url.port || url.username || url.password || url.pathname !== "/robots.txt" || url.search || url.hash)
        throw new Error("Unsupported robots redirect");
    }
  }
  if (!policy || disallowed(policy.text, page.pathname)) throw new Error("Crawling disallowed");
}

export async function readSitePage(url: string, domain: string): Promise<{ url: string; html: string }> {
  const site = normalizeDomain(domain);
  if (!site || ![site, "www." + site].includes(domain.toLowerCase())) throw new Error("Invalid website domain");
  const signal = AbortSignal.timeout(12_000);
  let target = siteUrl(url, site);
  for (let i = 0; i <= 3; i++) {
    if (!target) throw new Error("Unsupported website URL");
    await checkPolicy(target, site, signal);
    const result = await download(target, signal);
    if (result.text !== undefined) return { url: target.href, html: result.text };
    target = siteUrl(result.redirect, site, target);
  }
  throw new Error("Too many website redirects");
}
