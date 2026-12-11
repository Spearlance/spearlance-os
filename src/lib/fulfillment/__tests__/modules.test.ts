import { describe, it, expect } from "vitest";
import {
  MODULE_DEFINITIONS,
  MODULE_KEYS,
  boardLinkStatus,
  canUseFulfillment,
  isClickUpBoardUrl,
  isEntitled,
  moduleFromSlug,
  modulePath,
  todayISO,
} from "../modules";

const TODAY = "2026-12-10";
const ent = (state: string, from: string | null = null, to: string | null = null) => ({
  state,
  effective_from: from,
  effective_to: to,
});

describe("module catalogue", () => {
  it("defines the seven confirmed modules with unique slugs", () => {
    expect(MODULE_KEYS).toEqual(["website", "seo", "aeo", "authority", "ai_visibility", "local_seo", "google_ads"]);
    const slugs = MODULE_KEYS.map((k) => MODULE_DEFINITIONS[k].slug);
    expect(new Set(slugs).size).toBe(7);
  });

  it("round-trips slug and path", () => {
    for (const key of MODULE_KEYS) {
      expect(moduleFromSlug(MODULE_DEFINITIONS[key].slug)?.key).toBe(key);
      expect(modulePath(key)).toBe(`/fulfillment/${MODULE_DEFINITIONS[key].slug}`);
    }
    expect(moduleFromSlug("nope")).toBeNull();
    expect(moduleFromSlug(undefined)).toBeNull();
  });
});

describe("isEntitled mirrors has_fulfillment_module", () => {
  it("is true only for active", () => {
    expect(isEntitled(ent("active"), true, TODAY)).toBe(true);
    for (const state of ["not_configured", "configured", "paused", "ended", "bogus", ""]) {
      expect(isEntitled(ent(state), true, TODAY)).toBe(false);
    }
  });

  it("is false with no entitlement row (unconfigured client)", () => {
    expect(isEntitled(null, true, TODAY)).toBe(false);
    expect(isEntitled(undefined, true, TODAY)).toBe(false);
  });

  it("is false when the module is not offered yet, even if a row says active", () => {
    expect(isEntitled(ent("active"), false, TODAY)).toBe(false);
  });

  it("respects effective dates, inclusive at both ends", () => {
    expect(isEntitled(ent("active", "2026-12-10", "2026-12-10"), true, TODAY)).toBe(true);
    expect(isEntitled(ent("active", "2026-12-11"), true, TODAY)).toBe(false);
    expect(isEntitled(ent("active", null, "2026-12-09"), true, TODAY)).toBe(false);
    expect(isEntitled(ent("active", "2026-01-01", "2027-01-01"), true, TODAY)).toBe(true);
  });

  it("formats today as a local YYYY-MM-DD", () => {
    expect(todayISO(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

describe("service combinations show exactly the active modules", () => {
  const visible = (states: Partial<Record<string, string>>) =>
    MODULE_KEYS.filter((k) =>
      isEntitled(states[k] ? ent(states[k] as string) : null, k !== "local_seo" && k !== "google_ads", TODAY),
    );

  it("website only", () => expect(visible({ website: "active" })).toEqual(["website"]));
  it("SEO and AEO", () => expect(visible({ seo: "active", aeo: "active" })).toEqual(["seo", "aeo"]));
  it("AI Visibility alone, without AEO", () => expect(visible({ ai_visibility: "active" })).toEqual(["ai_visibility"]));
  it("ads only: nothing until Google Ads is offered", () => expect(visible({ google_ads: "active" })).toEqual([]));
  it("local only: nothing until Local SEO is offered", () => expect(visible({ local_seo: "active" })).toEqual([]));
  it("custom mix", () =>
    expect(visible({ website: "active", seo: "paused", authority: "active", aeo: "configured" })).toEqual([
      "website",
      "authority",
    ]));
  it("all disabled", () => expect(visible({ website: "ended", seo: "paused" })).toEqual([]));
  it("unconfigured", () => expect(visible({})).toEqual([]));
});

describe("canUseFulfillment", () => {
  it("allows admin and fmm only", () => {
    expect(canUseFulfillment("admin")).toBe(true);
    expect(canUseFulfillment("fmm")).toBe(true);
    for (const role of ["web_designer", "client", "", null, undefined]) {
      expect(canUseFulfillment(role)).toBe(false);
    }
  });
});

describe("ClickUp board link", () => {
  it("accepts only https app.clickup.com URLs", () => {
    expect(isClickUpBoardUrl("https://app.clickup.com/1800230000000800/v/b/abc")).toBe(true);
    for (const bad of [
      "http://app.clickup.com/x",
      "https://app.clickup.com.evil.example/x",
      "https://evil.example/app.clickup.com/x",
      "https://app.clickup.com@evil.example/x",
      "javascript:alert(1)",
      "https://app.clickup.com/ has space",
      "https://app.clickup.com/",
      "",
      null,
      undefined,
    ]) {
      expect(isClickUpBoardUrl(bad as string)).toBe(false);
    }
  });

  it("is ready only for a verified mapping with a valid URL", () => {
    const url = "https://app.clickup.com/1/v/b/x";
    expect(boardLinkStatus({ board_url: url, mapping_state: "verified" })).toBe("ready");
    expect(boardLinkStatus({ board_url: url, mapping_state: "unverified" })).toBe("unverified");
    expect(boardLinkStatus({ board_url: url, mapping_state: "invalid" })).toBe("invalid");
    expect(boardLinkStatus({ board_url: "https://evil.example/x", mapping_state: "verified" })).toBe("invalid");
    expect(boardLinkStatus({ board_url: null, mapping_state: "verified" })).toBe("missing");
    expect(boardLinkStatus(null)).toBe("missing");
  });
});
