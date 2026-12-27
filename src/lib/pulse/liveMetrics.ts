import type { Insights } from "@/components/pulse/ppt/insights";
import { fetchAllRows } from "@/hooks/useBuyerQuestionMap";
import { supabase } from "@/integrations/supabase/client";
import { reportingSchema } from "@/lib/reportingApi";
import type { PulseData } from "./types";

const day = 86400000;
const stamp = (n: number) => new Date(n).toISOString().slice(0, 10);
const label = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const span = (from: string, to: string) => label(from) + (from.slice(0,4) === to.slice(0,4) ? "" : ", " + from.slice(0,4))
  + " – " + label(to) + ", " + to.slice(0,4);

// Keep provider lag out of both windows. The last date is four UTC days ago.
export function windows(now: Date) {
  const start = Date.parse(stamp(now.getTime())) - 59 * day;
  const dates = Array.from({ length: 56 }, (_, i) => stamp(start + i * day));
  return { dates, start: dates[0], from: dates[28], to: dates[55], until: stamp(start + 56 * day),
    period: span(dates[28], dates[55]), comparison: span(dates[0], dates[27]) };
}
type Window = ReturnType<typeof windows>;
type Daily = { client_id: string; account: string; date: string; clicks: number; impressions: number };
const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
const sum = (values: number[]) => values.reduce((n, v) => n + v, 0);

// A single unambiguous property must cover every day. A valid zero is data.
// Previous and current windows are checked separately for newly connected sites.
export function series(rows: Daily[], clientId: string, w: Window) {
  const byDate = new Map<string, Daily | null>();
  for (const row of rows) {
    if (row.client_id !== clientId) throw new Error("Unexpected reporting scope");
    byDate.set(row.date, byDate.has(row.date) ? null : row);
  }
  const account = byDate.get(w.to)?.account;
  if (!account) return;
  const days = w.dates.map(d => byDate.get(d));
  const usable = (r: Daily | null | undefined) => r?.account === account && valid(r.clicks) && valid(r.impressions);
  if (!days.slice(28).every(usable)) return;
  const compare = days.slice(0, 28).every(usable);
  function measure(field: "clicks" | "impressions") {
    const totals = (a: number, b: number) => sum(days.slice(a, b).map(row => row[field]));
    return { value: totals(28, 56), previous: compare ? totals(0, 28) : undefined,
      weeks: compare ? Array.from({ length: 8 }, (_, i) => totals(i * 7, i * 7 + 7)) : undefined };
  }
  return { account, clicks: measure("clicks"), impressions: measure("impressions") };
}

async function readSearch(id: string, w: Window, ai: boolean) {
  const db = reportingSchema();
  const query = ai
    ? db.from("search_performance").select("client_id,account:property,date:period_start,period_end,clicks,impressions")
      .eq("provider", "google_ai").eq("report", "daily").gte("period_start", w.start).lte("period_start", w.to)
    : db.from("v_gsc_daily").select("client_id,account:connector_account_id,date:metric_date,clicks,impressions")
      .gte("metric_date", w.start).lte("metric_date", w.to);
  const { data, error } = await query.eq("client_id", id).limit(57);
  if (error || data.length > 56 || (ai && data.some((r: Daily & { period_end: string }) => r.date !== r.period_end))) return;
  return series(data, id, w);
}

async function topPages(id: string, account: string, w: Window) {
  type Page = { page: string; clicks: number; impressions: number; metric_date: string };
  const rows = await fetchAllRows<Page>((a, b) => reportingSchema().from("v_gsc_pages_daily")
    .select("page,clicks,impressions,metric_date").eq("client_id", id).eq("connector_account_id", account)
    .gte("metric_date", w.from).lte("metric_date", w.to).order("metric_date").order("page").range(a, b));
  if (new Set(rows.map(r => r.metric_date)).size < 28) return;
  const totals = new Map<string, { path: string; clicks: number; impressions: number }>();
  for (const r of rows) {
    if (!valid(r.clicks) || !valid(r.impressions)) return;
    // Retain neither complete URLs nor query parameters in the report.
    let path: string;
    try { path = new URL(r.page).pathname; } catch { continue; }
    const item = totals.get(path) ?? { path, clicks: 0, impressions: 0 };
    item.clicks += r.clicks;
    item.impressions += r.impressions;
    totals.set(path, item);
  }
  return [...totals.values()].sort((a,b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 5);
}

// Resolve each boundary in the client's IANA zone, including DST changes.
export function midnight(date: string, zone: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: zone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const start = Date.parse(date);
  let instant = start;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(fmt.formatToParts(instant).map(p => [p.type, p.value]));
    const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    if (local === start) return new Date(instant).toISOString();
    instant += start - local;
  }
  throw new Error("Local day boundary unavailable");
}

async function contactForms(id: string, zone: string, w: Window) {
  if (!zone) return;
  const boundaries = [...w.dates.filter((_, i) => i % 7 === 0), w.until].map(d => midnight(d, zone));
  // HEAD count only. No form contents, contact details or individual records.
  const weeks = await Promise.all(boundaries.slice(0, 8).map(async (start, i) => {
    const { count, error } = await supabase.from("website_form_submissions").select("id", { head: true, count: "exact" })
      .eq("client_id", id).eq("form_name", "Contact Form").gte("submitted_at", start).lt("submitted_at", boundaries[i + 1]);
    if (error || !valid(count)) throw new Error("Form count unavailable");
    return count;
  }));
  const value = sum(weeks.slice(4));
  // Sparse activity cannot establish that a silent form is being tracked.
  if (!value) return;
  const previous = sum(weeks.slice(0, 4));
  return { value, previous: previous || undefined, weeks: previous ? weeks : undefined };
}

async function reviews(id: string, now: Date) {
  const [records, profiles] = await Promise.all([
    supabase.from("gbp_metric_reports").select("gbp_profile_id,reporting_month,review_count,average_rating")
      .eq("client_id", id).in("verification_status", ["verified", "provider_reported"])
      .lte("reporting_month", stamp(now.getTime())).order("reporting_month", { ascending: false }),
    supabase.from("gbp_profiles").select("id,city,business_name").eq("client_id", id),
  ]);
  if (records.error || profiles.error) throw new Error("Reviews unavailable");
  const month = records.data[0]?.reporting_month;
  if (!month) return;
  const list = profiles.data.flatMap(p => {
    const rows = records.data.filter(r => r.gbp_profile_id === p.id && r.reporting_month === month);
    const r = rows[0];
    if (rows.length !== 1 || !valid(r.review_count) || !(r.average_rating >= 1 && r.average_rating <= 5)) return [];
    return [{ city: p.city || p.business_name, count: r.review_count, rating: r.average_rating }];
  });
  if (list.length) return { reviews: list, profileMonth: new Date(month).toLocaleDateString("en-US",
    { timeZone: "UTC", month: "long", year: "numeric" }) };
}

export async function readMetrics(id: string, zone: string, enabled: ReadonlySet<string>, now: Date) {
  const w = windows(now);
  const insights: Insights = { weekly: {}, comparison: w.comparison, missing: [] };
  const metrics: PulseData["metrics"] = [];
  const add = (label: string, result: { value: number; previous?: number; weeks?: number[] }) => {
    metrics.push({ label, value: result.value, previous: result.previous, period: w.period });
    if (result.weeks) insights.weekly[label] = result.weeks.map((value, i) => {
      const d = new Date(w.dates[i * 7 + 6]);
      return { label: (d.getUTCMonth() + 1) + "/" + d.getUTCDate(), value };
    });
  };
  const seo = enabled.has("seo"), website = enabled.has("website"), local = enabled.has("local_seo");
  const [search, ai, forms, profiles] = await Promise.all([
    seo ? readSearch(id, w, false).catch(() => undefined) : undefined,
    seo ? readSearch(id, w, true).catch(() => undefined) : undefined,
    website ? contactForms(id, zone, w).catch(() => undefined) : undefined,
    local ? reviews(id, now).catch(() => undefined) : undefined,
  ]);
  if (search) {
    add("Google clicks", search.clicks);
    add("Impressions", search.impressions);
    insights.search = { clicks: search.clicks.value, previousClicks: search.clicks.previous,
      impressions: search.impressions.value, previousImpressions: search.impressions.previous,
      aiClicks: ai?.clicks.value, aiImpressions: ai?.impressions.value,
      previousAiClicks: ai?.clicks.previous, previousAiImpressions: ai?.impressions.previous,
      pages: await topPages(id, search.account, w).catch(() => undefined) };
    if (!ai) insights.missing.push("Google AI search activity");
    if (!insights.search.pages?.length) insights.missing.push("Top pages from Google Search");
  } else if (seo) insights.missing.push("Search Console needs 28 days from a single connected property");
  if (forms) add("Form submissions", forms);
  else if (website) insights.missing.push("No confirmed Duda submissions for a form named “Contact Form” in this period");
  if (profiles) Object.assign(insights, profiles);
  else if (local) insights.missing.push("Google Business Profile reviews");
  return { metrics, insights };
}
