import { useRef, useState, type ReactNode } from "react";
import type { PulseReport } from "@/lib/pulse/model";
import { Logo, Mark } from "./Marks";
import { Overview, date, type Page } from "./Overview";
import { Results } from "./Results";
import { Authority, Experts, Questions } from "./Strategy";
import type { Insights } from "./insights";
import "./ppt.css";

type LivePage = Page | "Fit";
const views = { Results, Questions, Authority, Experts };
const titles = { Fit: "Customer Fit Map", Results: "Your results", Questions: "Buyer questions", Authority: "Business Authority Map", Experts: "Your experts" };

// The live map is separate from the report projection and snapshot payload.
// Sample and published report views never mount it.
export function PptReport({ report, insights, sample = false, live = false, customerFit }: { report: PulseReport; insights: Insights; sample?: boolean; live?: boolean; customerFit?: ReactNode }) {
  const [current, setCurrent] = useState<LivePage>("Home");
  const [done, setDone] = useState<PulseReport["feed"]>([]);
  const top = useRef<HTMLHeadingElement>(null);
  const { data, sections, name } = report;
  const tabs: LivePage[] = ["Home"];
  if (sections.includes("Performance") && (data.ranks.length || data.metrics.length || data.ai?.checks || insights.referrals || insights.reviews?.length)) tabs.push("Results");
  if (sections.includes("Strategy") && data.questions.length) tabs.push("Questions");
  if (live && !sample && customerFit) tabs.push("Fit");
  if (sections.includes("Strategy") && (data.authority.length || data.graph?.nodes.length)) tabs.push("Authority");
  if (sections.includes("Experts") && (data.experts.length || data.opportunities.length)) tabs.push("Experts");
  const page = tabs.includes(current) ? current : "Home";
  const View = page === "Home" || page === "Fit" ? null : views[page];
  function open(next: LivePage, section?: "maps" | "answers") {
    setCurrent(next);
    requestAnimationFrame(() => {
      const root = top.current?.closest(".ppt-root");
      const dest = section ? root?.querySelector<HTMLElement>(section === "maps" ? ".pr-map-head" : ".pr-ai h2") : null;
      (dest || top.current)?.focus({ preventScroll: true });
      (dest || root)?.scrollIntoView({ block: "start" });
    });
  }
  return <div className="sl-system ppt-root" data-live={live}>
    <header className="ppt-header">
      <div className="ppt-wrap ppt-bar">
        <button aria-label="Pulse home" onClick={() => open("Home")}><Logo /></button>
        <nav aria-label="Pulse">
          {tabs.map(tab => <button key={tab} aria-label={tab === "Fit" ? "Customer Fit Map" : undefined} aria-current={page === tab ? "page" : undefined} onClick={() => open(tab)}>
            <Mark name={tab === "Fit" ? "Map" : tab} size={19} />{tab}
          </button>)}
        </nav>
        <div className="ppt-id"><span>{sample ? "Sample data" : live ? "SpearlanceOS" : "Private preview"}</span><b aria-hidden>{live ? name.trim().split(/\s+/).slice(0,3).map(w => w[0]).join("").toUpperCase() : "PPT"}</b></div>
      </div>
    </header>
    <div className="ppt-wrap">
      <div className="ppt-heading">
        <h1 ref={top} tabIndex={-1}>{page === "Home" ? name : titles[page]}</h1>
        <p>{page === "Home" ? (live ? "Checked " : "Updated ") + date(report.asOf) : name}</p>
      </div>
      {page === "Fit" ? <div data-tailwind-controls="" className="[&_[role=region]]:scroll-mb-24">{customerFit}</div> :
        View ? <View data={data} insights={insights} /> :
        <Overview report={{ ...report, feed: report.feed.filter(entry => !done.includes(entry)) }}
          insights={insights} live={live} open={open} answered={done.length > 0}
          complete={sample ? entry => setDone(prev => [...prev, entry]) : undefined} />}
      <footer className="ppt-footer">
        <span>Pulse by <strong>Spearlance</strong></span>
        <span>{sample ? "Sample data · No replies are sent" : live ? "SpearlanceOS · Admin preview" : "Private snapshot · " + date(report.asOf)}</span>
      </footer>
    </div>
  </div>;
}
