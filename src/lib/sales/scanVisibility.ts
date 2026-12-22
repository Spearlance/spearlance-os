import { z } from "zod";
import { normalizeKeyword } from "../../../supabase/functions/_shared/fulfillment/localRankGrid";
import { normalizeDomain } from "./discovery";
import { locationsFromGrid } from "./locations";
import { isPublicUrl } from "./prospect";

export type ScanInput = {
  placeId: string; domain: string; company: string; lat: number; lng: number;
  keyword: string; market: string; spacingM: number; serviceUrl: string; prompts: string[];
};
type Call = (path: string, tasks: Record<string, unknown>[]) => Promise<unknown>;

// One live task per request. A missing answer, provider error or changed query
// cannot become evidence against a business. The caller owns budget and auth.
const response = z.object({
  status_code: z.literal(20000), tasks_error: z.literal(0).optional(),
  tasks: z.tuple([z.object({
    id: z.string().trim().min(1), status_code: z.literal(20000),
    data: z.object({ location_coordinate: z.string().optional() }).optional(),
    result: z.tuple([z.object({
      keyword: z.string(), type: z.string().optional(), location_code: z.number().optional(),
      language_code: z.literal("en").optional(), spell: z.null().optional(),
      check_url: z.string().nullish(), datetime: z.string().optional(),
      items_count: z.number().int().optional(), items: z.array(z.object({
        type: z.string(), rank_group: z.number().nullish(), is_paid: z.boolean().nullish(),
        place_id: z.string().nullish(), url: z.string().nullish(),
      })).nullish(),
      markdown: z.string().nullish(),
    })]),
  })]),
});
type Result = z.infer<typeof response>["tasks"][0]["result"][0];

function pageKey(value: string) {
  if (!/^https?:\/\//i.test(value) || !normalizeDomain(value)) return "";
  const url = new URL(value);
  if (url.port) return "";
  const tracking: string[] = [];
  url.searchParams.forEach((_, key) => { if (/^(utm_|gclid$|fbclid$)/i.test(key)) tracking.push(key); });
  tracking.forEach(key => url.searchParams.delete(key));
  url.searchParams.sort();
  // Ignore anchors, protocol, www and the last slash. Keep path case and
  // functional query parameters so another service never counts as this one.
  return normalizeDomain(value) + url.pathname.replace(/\/$/, "") + url.search;
}

function position(result: Result, mode: "maps" | "organic", target: string) {
  const maps = mode === "maps";
  const depth = maps ? 100 : 10;
  if (result.type !== mode || !result.items?.length ||
    (result.items_count !== undefined && result.items_count !== result.items.length)) {
    throw new Error(`Incomplete ${mode} results.`);
  }
  const rows = result.items.filter(row => row.type === (maps ? "maps_search" : "organic") && !row.is_paid);
  const positions = new Set<number>();
  const identifiers = new Set<string>();
  let found: number | undefined;
  for (const row of rows) {
    const rank = row.rank_group;
    const key = maps ? row.place_id : pageKey(row.url ?? "");
    if (!rank || !Number.isInteger(rank) || rank < 1 || positions.has(rank)) {
      throw new Error(`Invalid ${mode} position.`);
    }
    if (rank > depth) continue;
    positions.add(rank);
    if (key && key.trim() === key) identifiers.add(key);
    if (key === target) {
      if (found !== undefined) throw new Error(`Ambiguous ${mode} result.`);
      found = rank;
    }
  }
  if (found !== undefined) return found;
  // A shorter page cannot establish absence beyond the depth shown on the report.
  if (positions.size !== depth || identifiers.size !== depth) throw new Error(`Incomplete ${mode} coverage.`);
  return null;
}

function words(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/['’]/g, "").replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function named(answer: string, name: string) {
  // The scraper's search_results include unused sources. Only count names
  // visible in the answer, once per prompt, never a link target or image.
  const visible = words(answer.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/https?:\/\/[^\s)]+/gi, " ").replace(/<[^>]+>/g, " "));
  if (!visible) throw new Error("Missing ChatGPT answer.");
  return (` ${visible} `).includes(` ${name} `);
}

function advice(ranks: (number | null)[], organic: number, mentions: number, total: number, market: string) {
  const top = ranks.filter(rank => rank !== null && rank <= 3).length;
  if (top < ranks.length) return {
    opportunity: top ? `Your placement in the first three Maps results varied across ${market}.`
      : `Your listing was outside the first three Maps results everywhere we checked in ${market}.`,
    recommendation: `Check that the Google Business Profile links to the page for this office. Make it easy to see which services are available in ${market} and how to book.`,
  };
  if (organic > 3) return {
    opportunity: "The office was in the first three Maps results at every point, but the service page ranked lower in unpaid search.",
    recommendation: `Check whether the service page title and opening paragraph explain who the service helps in ${market}. Link to it from the office page.`,
  };
  if (mentions < total) return {
    opportunity: "The business ranked in the top three on Google Maps and in unpaid search. " +
      (total === 1 ? "The ChatGPT answer left out the full listing name." : "At least one ChatGPT answer left out the full listing name."),
    recommendation: "Have a named expert answer a common question about this service on the page and link to their credentials.",
  };
  return {
    opportunity: "These checks found no visibility gap.",
    recommendation: "Repeat these same searches and prompts later to check for changes.",
  };
}

/** US pilot. Use the actual GBP position and localized, unbranded prompts. */
export async function scanVisibility(input: ScanInput, call: Call) {
  const { keyword, market, prompts, placeId, serviceUrl } = input;
  const company = words(input.company);
  const domain = normalizeDomain(input.domain);
  const page = pageKey(serviceUrl);
  if (!placeId.trim() || placeId.trim() !== placeId || !company || !market.trim() ||
      !domain || !page || !isPublicUrl(serviceUrl) || normalizeDomain(serviceUrl) !== domain ||
      !keyword.trim() || keyword.length > 700 || !prompts.length || prompts.length > 100 ||
      prompts.some(p => !words(p) || p.length > 2000 || named(p, company) || p.toLowerCase().includes(domain)) ||
      new Set(prompts.map(words)).size !== prompts.length) throw new Error("Invalid visibility scan input.");
  const map_coordinates = locationsFromGrid(input.lat, input.lng, input.spacingM);
  const points = map_coordinates.split("\n");
  const evidence: string[] = [`DataForSEO | ${market} | ${keyword} | ${placeId} | ${serviceUrl}`];
  async function query(path: string, term: string, settings: Record<string, unknown>) {
    // Both APIs decode percent escapes and treat plus signs as spaces.
    const encoded = term.replace(/%/g, "%25").replace(/\+/g, "%2B");
    const raw = await call(path, [{ ...settings, language_code: "en", keyword: encoded }]);
    const parsed = response.safeParse(raw);
    if (!parsed.success) throw new Error("Incomplete DataForSEO response.");
    const [task] = parsed.data.tasks;
    const [result] = task.result;
    const coordinate = task.data?.location_coordinate;
    if (normalizeKeyword(result.keyword) !== normalizeKeyword(term) ||
        (coordinate !== undefined && coordinate !== settings.location_coordinate)) {
      throw new Error("DataForSEO returned a different search.");
    }
    const source = [task.id, result.datetime, result.check_url && isPublicUrl(result.check_url) ? result.check_url : ""]
      .filter(Boolean).join(" | ");
    return { result, source };
  }

  // Use the client collector's mobile grid settings, with one reservation
  // before each search. Stop at the first failed measurement. No retries.
  const mobile = { device: "mobile", os: "ios" };
  const ranks: (number | null)[] = [];
  for (const point of points) {
    const { result, source } = await query("/v3/serp/google/maps/live/advanced", keyword, {
      ...mobile, location_coordinate: point + ",15z", depth: 100, search_this_area: false, search_places: false,
    });
    const rank = position(result, "maps", placeId);
    ranks.push(rank);
    evidence.push(`Maps | ${point} | ${rank ?? "X"} | ${source}`);
  }
  const center = points[4];
  const search = await query("/v3/serp/google/organic/live/advanced", keyword, {
    ...mobile, location_coordinate: center + ",200", depth: 10,
  });
  const organic = position(search.result, "organic", page) ?? 11;
  evidence.push(`Organic | ${center} | ${organic === 11 ? "outside 10" : organic} | ${search.source}`);
  let mentions = 0;
  for (const prompt of prompts) {
    const { result, source } = await query("/v3/ai_optimization/chat_gpt/llm_scraper/live/advanced", prompt, {
      location_code: 2840, force_web_search: true,
    });
    if (result.location_code !== 2840) throw new Error("Unexpected ChatGPT location.");
    const match = named(result.markdown ?? "", company);
    if (match) mentions++;
    evidence.push(`ChatGPT | ${prompt} | ${match ? "named" : "not named"} | ${source}`);
  }
  return {
    maps: ranks.map(r => r ?? "X").join(","), map_coordinates, organic, mentions,
    prompts: prompts.length, evidence: evidence.join("\n"),
    ...advice(ranks, organic, mentions, prompts.length, market),
  };
}
