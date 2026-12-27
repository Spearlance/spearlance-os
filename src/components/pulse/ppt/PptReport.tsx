import { useRef, useState } from "react";
import type { PulseReport } from "@/lib/pulse/model";
import { Logo, Mark } from "./Marks";
import { Overview, date, type Page } from "./Overview";
import { Results } from "./Results";
import { Authority, Experts, Questions } from "./Strategy";
import type { Insights } from "./insights";
import "./ppt.css";

const views = { Results, Questions, Authority, Experts };
const titles = { Results: "Your results", Questions: "Buyer questions", Authority: "Authority sources", Experts: "Your experts" };

// Only use the approved projection from buildReport. Simulation state is local
// to this component and exists exclusively on the sample route.
export function PptReport({ report, insights, sample = false }: { report: PulseReport; insights: Insights; sample?: boolean }) {
  const [current, setCurrent] = useState<Page>("Home");
  const [done, setDone] = useState<PulseReport["feed"]>([]);
  const top = useRef<HTMLHeadingElement>(null);
  const { data, sections, name } = report;
  const tabs: Page[] = ["Home"];
  if (sections.includes("Performance") && (data.ranks.length || data.metrics.length || data.ai?.checks)) tabs.push("Results");
  if (sections.includes("Strategy") && data.questions.length) tabs.push("Questions");
  if (sections.includes("Strategy") && (data.authority.length || data.graph?.nodes.length)) tabs.push("Authority");
  if (sections.includes("Experts") && (data.experts.length || data.opportunities.length)) tabs.push("Experts");
  const page = tabs.includes(current) ? current : "Home";
  const View = page === "Home" ? null : views[page];
  function open(next: Page, section?: "maps" | "answers") {
    setCurrent(next);
    requestAnimationFrame(() => {
      const root = top.current?.closest(".ppt-root");
      const dest = section ? root?.querySelector<HTMLElement>(section === "maps" ? ".pr-map-head" : ".pr-ai h2") : null;
      (dest || top.current)?.focus({ preventScroll: true });
      (dest || root)?.scrollIntoView({ block: "start" });
    });
  }
  return <div className="sl-system ppt-root">
    <header className="ppt-header">
      <div className="ppt-wrap ppt-bar">
        <button aria-label="Pulse home" onClick={() => open("Home")}><Logo /></button>
        <nav aria-label="Pulse">
          {tabs.map(tab => <button key={tab} aria-current={page === tab ? "page" : undefined} onClick={() => open(tab)}>
            <Mark name={tab} size={19} />{tab}
          </button>)}
        </nav>
        <div className="ppt-id"><span>{sample ? "Sample data" : "Private preview"}</span><b aria-hidden>PPT</b></div>
      </div>
    </header>
    <div className="ppt-wrap">
      <div className="ppt-heading">
        <h1 ref={top} tabIndex={-1}>{page === "Home" ? name : titles[page]}</h1>
        <p>{page === "Home" ? "Updated " + date(report.asOf) : name}</p>
      </div>
      {View ? <View data={data} insights={insights} /> :
        <Overview report={{ ...report, feed: report.feed.filter(entry => !done.includes(entry)) }}
          insights={insights} open={open} answered={done.length > 0}
          complete={sample ? entry => setDone(prev => [...prev, entry]) : undefined} />}
      <footer className="ppt-footer">
        <span>Pulse by <strong>Spearlance</strong></span>
        <span>{sample ? "Sample data · No replies are sent" : "Private snapshot · " + date(report.asOf)}</span>
      </footer>
    </div>
  </div>;
}
