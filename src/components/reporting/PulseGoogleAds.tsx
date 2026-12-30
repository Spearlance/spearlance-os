import type { GoogleAdsTotals } from "@/lib/pulseLeadReporting";
import "./PulseGoogleAds.css";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const dates = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});

export function PulseGoogleAds({ totals }: { totals?: GoogleAdsTotals }) {
  if (!totals) return null;
  const { from, to, spend, leads, costPerLead } = totals;
  const end = dates.format(new Date(to));
  const start = from.slice(0, 4) === to.slice(0, 4)
    ? new Date(from).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
    : dates.format(new Date(from));
  const period = from === to ? end : start + " – " + end;
  return <section className="pulse-ads" aria-label="Google Ads performance">
    <div className="pulse-ads-head">
      <h3>Google Ads</h3>
      <p>{period} · PT</p>
    </div>
    <dl>
      <div><dt>Ad spend</dt><dd>{money.format(spend)}</dd></div>
      <div><dt>Tracked leads</dt><dd>{leads.toLocaleString("en-US")}</dd></div>
      <div><dt>Cost per lead</dt><dd>{costPerLead === null ? "N/A" : money.format(costPerLead)}</dd></div>
    </dl>
    <p className="pulse-ads-note">{leads === 0
      ? "No tracked Google Ads leads for these dates."
      : "Cost per lead uses Google Ads spend and leads tracked in Pulse for these dates. Spam, disqualified leads and repeat submissions from the same ad click are excluded."}</p>
  </section>;
}
