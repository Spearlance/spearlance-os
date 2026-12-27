import { useRef, useState } from "react";
import type { PulseReport } from "@/lib/pulse/model";
import { Logo, Mark } from "./Marks";
import { Overview, date, type History, type Page } from "./Overview";
import { Results } from "./Results";
import { Authority, Experts, Questions } from "./Strategy";
import "./ppt.css";

const views = { Results, Questions, Authority, Experts };
const titles = { Results: "Your results", Questions: "Buyer questions", Authority: "Authority sources", Experts: "Your experts" };

// Only use the approved projection from buildReport. Simulation state is local
// to this component and exists exclusively on the sample route.
export function PptReport({ report, demoHistory }: { report: PulseReport; demoHistory?: History }) {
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
  function open(next: Page) {
    setCurrent(next);
    requestAnimationFrame(() => {
      top.current?.focus({ preventScroll: true });
      top.current?.closest(".ppt-root")?.scrollIntoView({ block: "start" });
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
        <div className="ppt-id">{demoHistory && <span>Sample data</span>}<b aria-hidden>PPT</b></div>
      </div>
    </header>
    <div className="ppt-wrap">
      <div className="ppt-heading">
        <h1 ref={top} tabIndex={-1}>{page === "Home" ? name : titles[page]}</h1>
        <p>{page === "Home" ? "Updated " + date(report.asOf) : name}</p>
      </div>
      {View ? <View data={data} /> :
        <Overview report={{ ...report, feed: report.feed.filter(entry => !done.includes(entry)) }}
          history={demoHistory} open={open} answered={done.length > 0}
          complete={demoHistory ? entry => setDone(prev => [...prev, entry]) : undefined} />}
      <footer className="ppt-footer">
        <span>Pulse by <strong>Spearlance</strong></span>
        {demoHistory && <span>Sample data · No replies are sent</span>}
      </footer>
    </div>
  </div>;
}
