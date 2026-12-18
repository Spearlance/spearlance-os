import { describe, expect, it } from "vitest";
import { collectResearch, researchDecisions } from "./runDiscovery";
import { exampleCampaign, exampleConfig, exampleProviders } from "./campaignExample";
import { locationsFromGrid } from "./locations";
import { planInstantlyImport, planOutreach, responsePlan, type Campaign, type Research, type Snapshot } from "./outreach";
import { blankProspect, type Prospect } from "./types";

const date = "2025-05-02";
const campaign: Campaign = {
  paused: false, dailyLimit: 10, minimumReviews: 100, minimumRating: 4.5,
  industries: ["Physical therapy"], markets: ["Concord, NH"], caseStudy: "A similar clinic saw more inquiries.",
};

function research(domain = "therapy.test", patch: Partial<Prospect> = {}): Research {
  return {
    ownerConfirmed: true, emailVerified: true, locationMatched: true, evidenceConfirmed: true,
    prospect: {
      ...blankProspect, company: "Sample Practice", domain, industry: "Physical therapy", market: "Concord, NH",
      first_name: "Leah", email: "Leah@" + domain, expert: "Leah Example", credentials: "Owner, DPT",
      expert_url: "https://" + domain + "/team", scale: "12 clinicians", growth: "Recruiting a new clinician",
      checked_on: date, keyword: "physical therapy", maps: "1,4,5,6,7,8,9,X,2",
      map_coordinates: locationsFromGrid(43.2022, -71.539, 1400), organic: 8, prompts: 5, mentions: 0,
      evidence: "Private test log", opportunity: "Limited visibility.", recommendation: "Improve service details.",
      proof: "Untrusted evidence from research", report_url: "https://reports.test/private", ...patch,
    },
  };
}

function snapshot(...records: Research[]): Snapshot {
  return {
    date, contactedToday: 0, availableSlots: 10, budgetAvailable: true,
    exclusions: { optedOut: [], clients: [], alreadyContacted: [] },
    research: new Map(records.map(row => [row.prospect.domain, row])),
    discovery: [records.map(({ prospect: p }) => ({
      title: p.company, website: p.domain, city: "Concord", state: "NH", categoryName: "Physical therapy",
      totalScore: 4.5, reviewsCount: 100, email: "other@therapy.test", stage: "approved", verified: true,
    }))],
  };
}

describe("Unattended outreach planning", () => {
  it("plans an eligible first touch without approving or exporting a prospect", () => {
    const facts = research();
    const input = snapshot(facts);
    const plan = planOutreach(campaign, input);
    expect(plan[0]).toMatchObject({
      outcome: "eligible", prospect: { rating: 4.5, reviews: 100, report_url: "", verified: false, stage: "research" },
    });
    expect(planOutreach(campaign, input)).toEqual(plan);
    expect(facts).toEqual(research());
    const payload = planInstantlyImport(plan);
    expect(payload.skip_if_in_workspace).toBe(true);
    expect(payload.leads).toHaveLength(1);
    expect(payload.leads[0]).toMatchObject({ email: "leah@therapy.test", first_name: "Leah", company_name: "Sample Practice" });
    const variables = payload.leads[0].custom_variables;
    expect(variables.observations).toContain("physical therapy");
    expect(variables.caseStudy).toBe(campaign.caseStudy);
    expect(variables.caseStudy).not.toContain("Progressive Pediatric Therapy");
    expect(JSON.stringify(variables)).not.toMatch(/https?:|\.test|@|43\.2022|Untrusted|Private|clinicians/);
  });

  it("uses the published therapy results and a link-free reply request in the example import", async () => {
    const plan = researchDecisions(await collectResearch(exampleConfig, exampleProviders()), exampleCampaign);
    const { leads } = planInstantlyImport(plan);
    expect(leads).toHaveLength(2);
    for (const { custom_variables: fields } of leads) {
      expect(fields.caseStudy).toContain("Progressive Pediatric Therapy");
      expect(fields.caseStudy).toContain("In six months, they got 97% more clicks from local searches that didn’t include their name");
      expect(fields.caseStudy).toContain("New patient inquiries grew 43%, excluding ads");
      expect(fields.caseStudy).toContain("finalist for local SEO at the 2026 Search Engine Land Awards");
      expect(fields.caseStudy).not.toMatch(/44%|year over year|won/i);
      expect(fields.closing).toContain("Reply “yes” and I’ll send it over.");
      expect(JSON.stringify(fields)).not.toMatch(/https?:|www\.|\.example/);
    }
  });

  it("preserves observations without proof and projects the same plain text as the preview", () => {
    for (const caseStudy of ["", " Our example\n  clinic grew. "]) {
      const plan = planOutreach({ ...campaign, caseStudy }, snapshot(research()));
      const { observations, caseStudy: proof } = planInstantlyImport(plan).leads[0].custom_variables;
      expect([observations, proof].filter(Boolean)).toEqual(plan[0].draft?.paragraphs);
    }
  });

  it("respects opt-outs, clients, prior outreach and related domains without blocking unrelated tenants", () => {
    const input = snapshot(research("north.therapy.test"), research("other.test"), research("past.test"),
      research("sample.github.io"), research("different.github.io"));
    input.exclusions = {
      optedOut: ["https://south.therapy.test/home", " LEAH@OTHER.TEST "],
      clients: ["www.sample.github.io"], alreadyContacted: ["past.test"],
    };
    const plan = planOutreach(campaign, input);
    expect(plan.map(d => d.outcome)).toEqual(["skipped", "skipped", "skipped", "skipped", "eligible"]);
    expect(planInstantlyImport(plan).leads.map(l => l.email)).toEqual(["leah@different.github.io"]);
  });

  it("plans at most one contact per company and respects remaining campaign and sender capacity", () => {
    const input = snapshot(research(), research("west.therapy.test"), research("second.test"));
    for (const limits of [{ contactedToday: 9 }, { availableSlots: 1 }]) {
      const plan = planOutreach(campaign, { ...input, ...limits });
      expect(plan.map(d => d.outcome)).toEqual(["eligible", "skipped", "deferred"]);
      expect(planInstantlyImport(plan).leads).toHaveLength(1);
    }
  });

  it("honors a sibling office's imported opt-out in either order before assigning capacity", () => {
    const input = snapshot(research("north.therapy.test"), research("other.test"));
    const optOut = [{ company_domain: "south.therapy.test", do_not_contact: true }];
    for (const discovery of [[optOut, ...input.discovery], [...input.discovery, optOut]]) {
      const plan = planOutreach(campaign, { ...input, availableSlots: 1, discovery });
      expect(planInstantlyImport(plan).leads.map(l => l.email)).toEqual(["leah@other.test"]);
    }
  });

  it("defers when paused, at capacity or missing checks, budget or current evidence", () => {
    const input = snapshot(research());
    const patches: Partial<Snapshot>[] = [
      { exclusions: null }, { budgetAvailable: false }, { contactedToday: 10 }, { availableSlots: 0 },
      { contactedToday: NaN }, { availableSlots: -1 }, { date: "2025-05-03" }, { research: new Map() },
    ];
    for (const plan of [
      planOutreach({ ...campaign, paused: true }, input),
      planOutreach(campaign, snapshot({ ...research(), evidenceConfirmed: false })),
      ...patches.map(patch => planOutreach(campaign, { ...input, ...patch })),
    ]) {
      expect(plan[0].outcome).toBe("deferred");
      expect(planInstantlyImport(plan).leads).toEqual([]);
    }
  });

  it("keeps unqualified or unverified prospects out of the handoff, regardless of imported flags", () => {
    const patches: Partial<Prospect>[] = [
      { stage: "approved", verified: true }, { email: "leah@other.test" }, { growth: "" },
      { market: "Portsmouth, NH" }, { expert_url: "https://other.test" }, { maps: "1,2,3" },
      { maps: "1,2,3,1,2,3,1,2,3", organic: 2, mentions: 5 },
      { first_name: "{{redirect}}" }, { keyword: "therapy.example.org" }, { company: "<a>Sample Practice</a>" },
    ];
    for (const plan of [
      ...patches.map(patch => planOutreach(campaign, snapshot(research("therapy.test", patch)))),
      ...[{ minimumRating: 4.6 }, { minimumReviews: 101 }, { markets: [] }, { industries: [] },
        { caseStudy: "Get the report at https://report.test" }].map(rule => planOutreach({ ...campaign, ...rule }, snapshot(research()))),
      ...[{ ownerConfirmed: false }, { emailVerified: false }, { locationMatched: false }]
        .map(facts => planOutreach(campaign, snapshot({ ...research(), ...facts }))),
    ]) {
      expect(plan[0].outcome).toBe("skipped");
      expect(planInstantlyImport(plan).leads).toEqual([]);
    }
  });
});

describe("Reply handling", () => {
  it("stops on replies and only prepares a requested report if still owed", () => {
    expect(responsePlan([])).toMatchObject({ stopSequence: false, prepareReportReply: false });
    expect(responsePlan(["other_reply"])).toMatchObject({ stopSequence: true, prepareReportReply: false });
    expect(responsePlan(["interested"])).toMatchObject({ notifySales: true, prepareReportReply: false });
    expect(responsePlan(["report_requested"])).toMatchObject({ stopSequence: true, prepareReportReply: true });
    expect(responsePlan(["report_requested", "report_requested"], true).prepareReportReply).toBe(false);
  });

  it("keeps opt-outs and bounces authoritative even if events arrive out of order", () => {
    for (const event of ["opt_out", "bounce"] as const) {
      const blocked = { stopSequence: true, suppress: true, prepareReportReply: false, notifySales: false };
      expect(responsePlan([event, "interested", "report_requested"])).toEqual(blocked);
      expect(responsePlan(["report_requested", event])).toEqual(blocked);
    }
  });
});
