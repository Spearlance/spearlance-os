/** Strict, dependency-free parsers. Callers bind each response to one verified site. */
type BingMethod = "GetUserSites" | "GetRankAndTrafficStats" | "GetPageStats" | "GetQueryStats";
type Kind = "daily" | "page" | "query";

function check(value: unknown, msg: string): asserts value {
  if (!value) throw new Error("Bing: " + msg);
}
function record(value: unknown): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value), "expected object");
  return value as Record<string, unknown>;
}
function unique(seen: Set<string>, key: string) {
  check(!seen.has(key), "duplicate row");
  seen.add(key);
}
function cell(raw: unknown, url = false): string {
  check(typeof raw === "string" && raw.trim() && !/[\x00-\x1f\x7f]/.test(raw), "invalid dimension");
  if (url) {
    check(/^https?:\/\/[^/]/i.test(raw) && !/[\s\\]/.test(raw), "invalid URL");
    let u: URL;
    try { u = new URL(raw); } catch { throw new Error("Bing: invalid URL"); }
    check(u.hostname && !u.username && !u.password, "invalid URL");
  }
  return raw;
}
function count(value: unknown, grouped = false): number {
  if (typeof value === "string") {
    const x = value.trim();
    check(/^\d+$/.test(x) || (grouped && /^\d{1,3}(?:,\d{3})+$/.test(x)), "invalid count");
    value = Number(x.replace(/,/g, ""));
  }
  check(typeof value === "number" && Number.isSafeInteger(value) && value >= 0, "invalid count");
  return value;
}
function iso(date: string): string {
  check(/^\d{4}-\d{2}-\d{2}$/.test(date) && date >= "1900-01-01", "expected ISO date");
  const ms = Date.parse(date + "T00:00:00Z");
  check(Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date, "invalid calendar date");
  return date;
}
function apiDate(value: unknown): string {
  check(typeof value === "string", "missing date");
  const wcf = /^\/Date\((-?\d+)(?:([+-])(\d{2})(\d{2}))?\)\/$/.exec(value);
  if (wcf) {
    const h = Number(wcf[3] ?? 0), m = Number(wcf[4] ?? 0);
    check(h <= 14 && m < 60 && h * 60 + m <= 840, "invalid offset");
    // WCF milliseconds are UTC. Recover the calendar day at the supplied offset.
    const delta = (wcf[2] === "-" ? -1 : 1) * (h * 60 + m);
    const d = new Date(Number(wcf[1]) + delta * 60000);
    check(Number.isFinite(d.getTime()), "invalid timestamp");
    return iso(d.toISOString().slice(0, 10));
  }
  check(/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))?)?$/.test(value), "invalid date");
  return iso(value.slice(0, 10));
}

export function parseBing(method: BingMethod, body: unknown): any[] {
  const response = record(body);
  check(Array.isArray(response.d) && !response.ErrorCode && !response.error, "missing or failed result set");
  const seen = new Set<string>();
  if (method === "GetUserSites") {
    const sites: string[] = [];
    for (const entry of response.d) {
      const row = record(entry);
      check(typeof row.IsVerified === "boolean", "missing verification status");
      if (!row.IsVerified) continue;
      const site = cell(row.Url, true);
      unique(seen, new URL(site).href);
      sites.push(site);
    }
    return sites;
  }
  check(["GetRankAndTrafficStats", "GetPageStats", "GetQueryStats"].includes(method), "unsupported method");
  return response.d.map((entry: unknown) => {
    const row = record(entry);
    const metric_date = apiDate(row.Date);
    const dimension_key = method === "GetRankAndTrafficStats" ? "" : cell(row.Query, method === "GetPageStats");
    unique(seen, metric_date + "|" + dimension_key);
    const pos = method === "GetRankAndTrafficStats" ? null : row.AvgImpressionPosition ?? null;
    check(pos === null || (typeof pos === "number" && Number.isFinite(pos) && pos >= 0), "invalid average position");
    return { metric_date, dimension_key, clicks: count(row.Clicks), impressions: count(row.Impressions), avg_position: pos };
  });
}

// Reject incomplete quoting and inconsistent rows instead of silently shifting data.
function csvRows(input: string): string[][] {
  check(typeof input === "string" && input.length <= 16_000_000 && !/[\x00\uFFFD]/.test(input), "invalid CSV input");
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const sep = text.split("\n", 1)[0].match(/[,;\t]/)?.[0];
  check(sep, "missing CSV header");
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false, closed = false;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i] ?? "\n";
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === sep || ch === "\n") {
      row.push(field.trim());
      field = ""; closed = false;
      if (ch === "\n") {
        if (row.length > 1 || row[0]) {
          check(row.length <= 12 && (!rows.length || row.length === rows[0].length), "wrong CSV column count");
          rows.push(row);
        }
        row = [];
      }
    } else if (ch === '"') {
      check(!field && !closed, "misplaced quote");
      quoted = true;
    } else {
      check(!closed || ch === " ", "trailing characters after quote");
      field += ch;
    }
  }
  check(!quoted && rows.length > 1, "empty or truncated CSV");
  return rows;
}

const headers = {
  daily: ["date","day","dateutc"],
  page: ["page","pages","url","urls","pageurl","pageurls","citedpage","citedurl"],
  query: ["query","queries","groundingquery","groundingqueries"],
  citations: ["citations","totalcitations","citationcount","citationcounts","numberofcitations","aicitations"],
  pages: ["citedpages","uniquecitedpages","uniquepagescited","averagecitedpages","avgcitedpages","numberofcitedpages"]
};
function exportDate(raw: string, dmy: boolean) {
  const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(raw);
  if (m) return iso([m[3], m[dmy ? 2 : 1].padStart(2, "0"), m[dmy ? 1 : 2].padStart(2, "0")].join("-"));
  const y = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(raw);
  if (y) return iso([y[1], y[2].padStart(2, "0"), y[3].padStart(2, "0")].join("-"));
  return apiDate(raw);
}

/** Daily totals are point observations. Query/page counts keep the full export interval. */
export function parseBingAI(csv: string, kind: Kind, start: string, end: string): any[] {
  check(iso(start) <= iso(end), "reversed date range");
  check(["daily","page","query"].includes(kind), "unknown export kind");
  const [header, ...rows] = csvRows(csv);
  const fields = header.map(h => h.toLowerCase().replace(/[\s_().-]/g, ""));
  function index(aliases: string[]) { return fields.findIndex(h => aliases.includes(h)); }
  const key = index(headers[kind]), citations = index(headers.citations);
  const pages = kind === "daily" ? index(headers.pages) : -1;
  check(key >= 0 && citations >= 0 && fields.length === (pages >= 0 ? 3 : 2), "unrecognized or duplicate columns");
  const dates: string[][] = [];
  if (kind === "daily") {
    for (const dmy of [false, true]) {
      try {
        const ds = rows.map(r => exportDate(r[key], dmy));
        if (ds.every(d => start <= d && d <= end)) dates.push(ds);
      } catch { /* The other date convention may match the entire file. */ }
    }
    check(dates.length, "invalid or out-of-range date");
    check(dates.length === 1 || dates[0].every((d,i) => d === dates[1][i]), "ambiguous dates, use YYYY-MM-DD");
  }
  const seen = new Set<string>();
  return rows.map((r,i) => {
    const day = dates[0]?.[i];
    const dimension_key = kind === "daily" ? "" : cell(r[key], kind === "page");
    unique(seen, day ?? dimension_key);
    return {
      period_start: day ?? start, period_end: day ?? end, dimension_key,
      citations: count(r[citations], true), cited_pages: pages < 0 ? null : count(r[pages], true),
    };
  });
}
