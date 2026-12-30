import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Panel } from "@/design/Primitives";
import type { DashboardData, LeadSummary } from "@/lib/pulse/clientDashboard";
import { PulseLeadReporting } from "@/components/reporting/PulseLeadReporting";
import { PulseGoogleAds } from "@/components/reporting/PulseGoogleAds";
import { PulseCustomerFit } from "@/components/reporting/PulseCustomerFit";
import { Logo, Mark } from "./Marks";
import { Overview, type Page } from "./Overview";
import { Results } from "./Results";
import { Authority, Experts, Questions } from "./Strategy";
import { num } from "./insights";
import "./ppt.css";
import "./client.css";

type LivePage = Page | "Fit" | "Reporting";
const titles = { Fit: "Customer Fit Map", Reporting: "Lead reporting", Results: "Your results", Questions: "Buyer questions", Authority: "Business Authority Map", Experts: "Your experts" };
const ranges = ["30 days", "90 days", "YTD", "All time"] as const;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Summary({ totals, open }: { totals: LeadSummary; open: () => void }) {
  return <Panel className="ppt-updates portal-leads" label="Lead reporting">
    <div><h2 className="sl-title">Lead reporting</h2><p className="sl-note">All sources · Last 90 days</p></div>
    <dl>{[["Submissions", num(totals.submissions)], ["Needs review", num(totals.unreviewed)],
      ["Sales", num(totals.sales)], ["Sales value", usd.format(totals.revenue)]].map(([label,value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <Button onClick={open}>View leads <Mark name="Arrow" /></Button>
  </Panel>;
}

function Reporting({ dashboard, refresh }: { dashboard: DashboardData; refresh: () => void }) {
  const [period, setPeriod] = useState<typeof ranges[number]>("90 days");
  const { scope: { clientId, to, from }, report } = dashboard;
  const first = period === "All time" ? "2000-01-01" : period === "YTD" ? to.slice(0,4) + "-01-01" :
    period === "30 days" ? new Date(Date.parse(to) - 29 * 86400000).toISOString().slice(0,10) : from;
  return <div className="portal-review">
    <div className="pr-head">
      <p className="sl-note">All sources · Grouped by the date each lead came in</p>
      <div role="group" aria-label="Lead dates" className="pr-switch">
        {ranges.map(item => <button key={item} type="button" aria-pressed={item === period} onClick={() => setPeriod(item)}>{item}</button>)}
      </div>
    </div>
    <div data-tailwind-controls="">
      <PulseLeadReporting expanded clientId={clientId} clientName={report.name} from={first} to={to}
        isAdmin={false} onChanged={refresh} />
    </div>
  </div>;
}

// Signed-in client surface. Admin controls, draft previews and sample replies
// stay outside this route, even when the viewer also manages this account.
export function PptReport({ dashboard, refresh, signOut, updating }: {
  dashboard: DashboardData; refresh: () => void; signOut: () => void; updating: boolean;
}) {
  const [current, setCurrent] = useState<LivePage>("Home");
  const [more, showMore] = useState(false);
  const top = useRef<HTMLHeadingElement>(null);
  const cache = useQueryClient();
  const { report, insights, leads, scope, hasFit } = dashboard;
  const { data, name } = report;
  const tabs: LivePage[] = ["Home"];
  if (data.ranks.length || data.metrics.length || data.ai?.checks || insights.referrals || insights.reviews?.length) tabs.push("Results");
  if (leads) tabs.push("Reporting");
  if (data.questions.length) tabs.push("Questions");
  if (hasFit) tabs.push("Fit");
  if (data.authority.length || data.graph?.nodes.length) tabs.push("Authority");
  if (data.experts.length) tabs.push("Experts");
  const page = tabs.includes(current) ? current : "Home";
  function open(next: LivePage, section?: "maps" | "answers") {
    showMore(false);
    setCurrent(next);
    requestAnimationFrame(() => {
      const root = top.current?.closest(".ppt-root");
      const dest = section ? root?.querySelector<HTMLElement>(section === "maps" ? ".pr-map-head" : ".pr-ai h2") : null;
      (dest || top.current)?.focus({ preventScroll: true });
      (dest || root)?.scrollIntoView({ block: "start" });
    });
  }
  const overflow = tabs.length > 5;
  const extra = overflow ? tabs.slice(4) : [];
  return <div className="sl-system ppt-root portal" data-live="true" onKeyDown={e => { if (e.key === "Escape") showMore(false); }}>
    <header className="ppt-header">
      <div className="ppt-wrap ppt-bar">
        <button aria-label="Pulse home" onClick={() => open("Home")}><Logo /></button>
        <nav aria-label="Pulse">
          {tabs.map(tab => <button key={tab} className={extra.includes(tab) ? "portal-extra" : ""} aria-label={tab === "Fit" ? "Customer Fit Map" : undefined}
            aria-current={page === tab ? "page" : undefined} onClick={() => open(tab)}>
            <Mark name={tab === "Fit" ? "Map" : tab} size={19} />{tab}
          </button>)}
          {overflow && <button className="portal-more" aria-expanded={more} aria-controls="portal-more"
            aria-current={extra.includes(page) ? "page" : undefined} onClick={() => showMore(!more)}>
            <svg aria-hidden width="19" height="19" viewBox="0 0 24 24" fill="currentColor">{[4,12,20].map(x => <circle key={x} cx={x} cy="12" r="2" />)}</svg>
            More
          </button>}
        </nav>
        {overflow && <div id="portal-more" className="portal-flyout" hidden={!more}>
          <button aria-label="Close menu" className="portal-dismiss" onClick={() => showMore(false)} />
          <div>{extra.map(tab => <button key={tab} onClick={() => open(tab)}>
            <Mark name={tab === "Fit" ? "Map" : tab} />{tab === "Fit" ? "Customer Fit Map" : tab}
          </button>)}</div>
        </div>}
        <div className="ppt-id"><button onClick={signOut}>Sign out</button>
          <b aria-hidden>{name.trim().split(/\s+/).slice(0,2).map(w => w[0]).join("").toUpperCase()}</b>
        </div>
      </div>
    </header>
    <main className="ppt-wrap">
      <div className="ppt-heading">
        <h1 ref={top} tabIndex={-1}>{page === "Home" ? name : titles[page]}</h1>
        <div className="portal-sync">
          {page !== "Home" && <span>{name}</span>}
          <button type="button" disabled={updating} onClick={() => {
            refresh();
            void cache.invalidateQueries({ queryKey: ["pulse-leads", scope.clientId] });
            void cache.invalidateQueries({ queryKey: ["pulse-customer-fit", scope.clientId] });
          }}>
            <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M20 4v6h-6M4 20v-6h6M4 9a8.5 8.5 0 0 1 15.8 0M20 15a8.5 8.5 0 0 1-15.8 0" />
            </svg>{updating ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>
      {page === "Home" && <Overview report={report} insights={insights} open={open}
        advertising={<PulseGoogleAds totals={leads?.googleAds} />}
        reporting={leads ? <Summary totals={leads} open={() => open("Reporting")} /> : undefined} />}
      {page === "Results" && <Results data={data} insights={insights} dashboard={dashboard} />}
      {page === "Reporting" && leads && <Reporting dashboard={dashboard} refresh={refresh} />}
      {page === "Questions" && <Questions data={data} />}
      {page === "Fit" && <div data-tailwind-controls=""><PulseCustomerFit {...scope} clientName={name} hideHeading /></div>}
      {page === "Authority" && <Authority data={data} />}
      {page === "Experts" && <Experts data={data} />}
      <footer className="ppt-footer">
        <span>Pulse by <strong>Spearlance</strong></span>
        <span>Checked {new Date(report.asOf).toLocaleString("en-US", {month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})}</span>
      </footer>
    </main>
  </div>;
}
