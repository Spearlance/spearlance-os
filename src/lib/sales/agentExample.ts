import { exampleConfig, exampleProviders } from "./campaignExample";
import type { Deliberate } from "./salesBrain";
import type { DiscoveryPorts } from "./runDiscovery";

// Separate fixture for the end-to-end Eve test. Six initial pages lead to
// a seventh bio. There is no direct address until the simulated Finder runs.
export function agentExample(decide: Deliberate) {
  const base = exampleProviders();
  const events: string[] = [];
  const ports: DiscoveryPorts = {
    ...base,
    apify: async (...args) => (await base.apify(...args) as unknown[]).slice(0, 1),
    async readPage(url, domain) {
      const path = new URL(url).pathname;
      events.push("page " + path);
      if (path === "/team") return { url, html: '<a href="/team/leah-brooks">Our founder</a>' };
      if (path === "/about" || path === "/services") return { url, html: "<p>Physical therapy</p>" };
      const page = await base.readPage(url, domain);
      if (path === "/") page.html = page.html.replace('/team/leah-brooks', '/team')
        .replace('</main>', '<a href="/about">About</a><a href="/services">Services</a></main>');
      else if (path === "/team/leah-brooks") page.html = page.html.replace(/<a .*?<\/a>/, "");
      return page;
    },
    brain: {
      decide(question) {
        events.push(question.task === "write" ? "choose finding" :
          question.canFindEmail ? "choose contact source" : "choose page");
        return decide(question);
      },
      async find({ domain, first_name, last_name }) {
        events.push("find published address");
        return { data: { domain, first_name, last_name, email: "leah.brooks@" + domain, score: 98,
          provenance: "found", accept_all: false, verification: { status: "valid" },
          sources: [{ domain, uri: "https://" + domain + "/team", still_on_page: true, last_seen_on: base.date() }] } };
      },
    },
    async verify(email) { events.push("verify address"); return base.verify(email); },
  };
  return { config: exampleConfig, ports, events };
}
