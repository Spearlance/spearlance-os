import { nearbyContrast, type SiteRank } from "./locations";
import type { Prospect } from "./types";

type Options = {
  angles: { id: string; finding: string }[];
  actions: { id: string; recommendation: string }[];
  openings: string[];
};

function ordinal(n: number) {
  if (n <= 3) return ["", "first", "second", "third"][n];
  const suffix = n >= 11 && n <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th");
  return n + suffix;
}

export function searchStory(p: Prospect, points: SiteRank[], organic: number, mentions: number, prompts: number) {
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
    return `I checked how you show up for ${query}. ChatGPT ${mentions ? "used your full business name in" : "didn’t use your full business name in"} ${scope}.`;
  }
  return `I searched for ${query}. You came up in the first three Google Maps results in some parts of the area and farther down in others.`;
}

// The caller has already validated the measurements and text substitutions.
export function buildOptions(p: Prospect, points: SiteRank[], organic: number, mentions: number, prompts: number): Options {
  const menu: Options = { angles: [], actions: [], openings: [] };
  menu.openings.push("", "I wondered how easily someone could find you without a referral.",
    "What would someone see if they searched for care without knowing your name?");
  function offer(id: string, finding: string, recommendation: string) {
    menu.angles.push({ id, finding });
    menu.actions.push({ id, recommendation });
  }

  const query = `“${p.keyword.trim()}” in ${p.market.trim()}`;
  const top = points.filter(point => point.rank !== null && point.rank <= 3).length;
  if (top < points.length) {
    // Reuse the exact distance, direction and ranks from the checked first
    // touch, omitting its review intro. Never turn an X into a numbered rank.
    const finding = nearbyContrast(points) || !top
      ? searchStory(p, points, organic, mentions, prompts)
      : `When I searched for ${query}, you were in the first three Google Maps results at some locations I checked and farther down at others.`;
    offer("maps", finding,
      "Check that your Google Business Profile links to the page for this office. Show which services people can book there and how to make an appointment.");
  }
  if (organic > 3) {
    const result = organic === 11 ? "was outside the first 10 unpaid results" : `ranked #${organic} in the unpaid results`;
    offer("organic", `When I searched Google for ${query}, your service page ${result}.`,
      "Link to the service page from your office page. Explain who the service helps, what to expect at the first visit and how to book.");
  }
  if (mentions < prompts) {
    const count = prompts === 1 ? "the answer I checked" : `any of the ${prompts} answers I checked`;
    const result = mentions === 0 ? `It didn’t use your full business name in ${count}.`
      : `It used your full business name in ${mentions} of the ${prompts} answers I checked.`;
    offer("ai", `I asked ChatGPT about local care options in ${p.market.trim()}. ${result}`,
      "Ask a clinician to answer a question patients often ask before booking. Put their answer on the service page with their name and a link to their credentials.");
  }
  return menu;
}

// Only the ids and opening index survive in private evidence. A marker is
// never source evidence by itself, even if repeated or malformed.
const prefix = "Editorial v1 | ";
export function sources(evidence: string) {
  return evidence.split(/\r?\n/).filter(line => !line.trimStart().startsWith(prefix)).join("\n");
}

export function saveSelection(evidence: string, angle: string, action: string, index: number) {
  return sources(evidence) + "\n" + prefix + [angle, action, index].join(" | ");
}

// Rows can be edited between research, preview and export. Recompute every
// sentence and fall back to the normal first touch if the report has changed.
export function restoredObservation(p: Prospect, points: SiteRank[], organic: number, mentions: number, prompts: number) {
  if (!p.proof.trim() || !p.evidence.includes(prefix)) return;
  const markers = p.evidence.split(/\r?\n/).filter(line => line.startsWith(prefix));
  if (markers.length !== 1) return;
  const [angle, action, index, ...extra] = markers[0].slice(prefix.length).split(" | ");
  if (angle !== action || !/^\d$/.test(index) || extra.length) return;
  const options = buildOptions(p, points, organic, mentions, prompts);
  const selected = options.angles.find(item => item.id === angle);
  const next = options.actions.find(item => item.id === action);
  const opening = options.openings[Number(index)];
  if (!selected || !next || opening === undefined ||
      selected.finding !== p.opportunity || next.recommendation !== p.recommendation) return;
  const reputation = typeof p.rating === "number" && p.rating >= 4.5 && p.reviews !== null && p.reviews >= 20
    ? `You’ve earned a ${p.rating}-star rating across ${p.reviews} Google reviews.` : "";
  return [reputation, opening, selected.finding].filter(Boolean).join(" ");
}
