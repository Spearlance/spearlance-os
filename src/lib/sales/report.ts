import { credit, currentImage, nearbyLabels, type MapImage } from "./mapImage";
import { z } from "zod";
import { assess } from "./prospect";
import type { Prospect } from "./types";

function escape(value: string) {
  return value.trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Portable review copy. No tracking, active content or embedded prospect records. */
export function reportHtml(p: Prospect, image?: MapImage): string {
  const { findings } = assess(p);
  const required = [p.company, p.market, p.keyword, p.evidence, p.opportunity, p.recommendation];
  if (required.some(value => !value.trim()) || findings.length !== 3
    || !z.string().date().safeParse(p.checked_on).success || p.checked_on > new Date().toISOString().slice(0, 10)) {
    throw new Error("Complete the company, market, search term, date, three measurements, evidence, opportunity and recommendation first.");
  }

  if (!currentImage(p, image)) throw new Error("Preview the street map for these exact measurements first.");
  const checked = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" })
    .format(new Date(p.checked_on));
  const [maps, organic, ai] = findings.map(escape);
  const company = escape(p.company);
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${company} | Search visibility | Spearlance</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#eef1f0;color:#141b19;font:16px/1.46 system-ui,sans-serif}
main{max-width:840px;margin:32px auto;background:white;padding:36px 44px;border-top:6px solid #0fd85a;overflow-wrap:anywhere}
header,footer{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px}
header{padding-bottom:16px;border-bottom:1px solid #cdd6d1}
header strong{font-size:20px;letter-spacing:-.6px}
time,small,footer{font-size:13px;color:#50605a}
h1{margin:6px 0 12px;font-size:clamp(29px,5vw,44px);line-height:1.08;letter-spacing:-.04em}
h2{font-size:18px;line-height:1.25;letter-spacing:-.02em;margin:0 0 6px}
p{margin:0}
.eyebrow{margin-top:28px;text-transform:uppercase;letter-spacing:.12em;font-weight:750;font-size:12px;color:#11643a}
.query{color:#44544e}
.results{display:grid;grid-template-columns:minmax(0,1fr) 60%;align-items:center;gap:22px;margin:24px 0;border-block:1px solid #cdd6d1;padding:22px 0}
.results article+article{margin-top:18px}
figure{margin:0;min-width:0}
img{width:100%;height:auto;display:block;border:1px solid #c5d0cf;border-radius:9px}
figcaption{font-size:12px;margin:6px 0 0;color:#34463e}
.key{display:flex;flex-wrap:wrap;gap:4px 13px;font-weight:650;margin:7px 0}
.key span{display:inline-flex;align-items:center;gap:4px}
.key i{border-radius:50%;background:#08764f;width:10px;height:10px;display:inline-block}
.key span:nth-child(2) i{background:#995700}
.key span:nth-child(3) i{background:#ad354b}
.key span:nth-child(4) i{background:#454f63}
.credit{font-size:11px}
.action{border-left:4px solid #0fc65c;padding:16px 20px;margin:18px 0;background:#f1faf4}
small{display:block;margin:20px 0}
footer{padding-top:16px;border-top:1px solid #cdd6d1}
@media screen and (max-width:720px){
  main{margin:0;padding:22px}
  .results{grid-template-columns:1fr;gap:18px}
  figure{max-width:540px;width:100%;justify-self:center}
}
@page{margin:15mm}
@media print{
  body{font-size:10.5pt;background:white;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  main{margin:0;padding:12px 0 0;max-width:none}
  h1{font-size:26pt}
  .eyebrow{margin-top:18px}
  .results{margin:16px 0;padding:16px 0;grid-template-columns:minmax(0,1fr) 60%;gap:16px}
  .credit{font-size:8pt}
  article,figure,footer{break-inside:avoid}
}
</style></head><body><main>
<header><strong>Spearlance</strong><time>Checked ${checked}</time></header>
<p class="eyebrow">Search visibility report</p>
<h1>${company}</h1>
<p class="query">Search term <strong>“${escape(p.keyword)}”</strong> &nbsp;·&nbsp; ${escape(p.market)}</p>
<section class="results" aria-label="Search results">
<div>
<article><h2>Google Maps</h2><p>${maps}</p></article>
<article><h2>Google organic search</h2><p>${organic}</p></article>
<article><h2>ChatGPT</h2><p>${ai}</p></article>
</div>
<figure>
<img src="${image.png}" alt="Google Maps positions by search location. ${escape(nearbyLabels(p))}" width="1080" height="808">
<figcaption>
<div class="key"><span><i></i>1–3</span><span><i></i>4–10</span><span><i></i>11–100</span><span><i></i>X outside top 100</span></div>
<p>Each pin marks a search location. Lower numbers rank higher.</p>
<p class="credit">${credit}</p>
</figcaption></figure>
</section>
<article><h2>What stood out</h2><p>${escape(p.opportunity)}</p></article>
<article class="action"><h2>What I’d change first</h2><p>${escape(p.recommendation)}</p></article>
<small>These results cover the searches and prompts we tested on this date. Rankings and AI answers can change with location, wording and time.</small>
<footer><strong>Spearlance</strong><span>Want to walk through the findings? Reply to the email that brought you here.</span></footer>
</main></body></html>`;
}
