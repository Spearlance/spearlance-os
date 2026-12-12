import { describe, it, expect } from "vitest";
import { buildChecklist, firstName, progressOf } from "../expertPortalProgress";
import type { PortalProfile } from "../expertPortal";

const base = (over: Partial<PortalProfile> = {}): PortalProfile => ({
  business_name: "Acme",
  expert: { name: "Ann Expert", role_title: null, description: null, review: "awaiting_review" },
  details: { short_bio: null, long_bio: null, headshot_url: null, preferred_topics: [], availability_notes: null, review: "awaiting_review" },
  onboarding_submitted: false,
  credentials: [], memberships: [], profile_links: [], permissions: [], media_features: [], images: [], approvals: [],
  ...over,
});

describe("buildChecklist", () => {
  it("lists seven steps, none done for an empty profile, each pointing at the tab where it is done", () => {
    const items = buildChecklist(base());
    expect(items).toHaveLength(7);
    expect(items.every((i) => !i.done)).toBe(true);
    expect(items.map((i) => i.tab)).toEqual(["profile", "profile", "profile", "profile", "credentials", "credentials", "links"]);
    expect(progressOf(items)).toEqual({ done: 0, total: 7 });
  });

  it("counts a main image, or an older headshot link, as the photo", () => {
    expect(buildChecklist(base({ images: [{ id: "1", kind: "additional", caption: null, alt_text: null, width: 1, height: 1, review: "awaiting_review", url: null, url_expires_at: null }] }))[0].done).toBe(false);
    expect(buildChecklist(base({ images: [{ id: "1", kind: "main", caption: null, alt_text: null, width: 1, height: 1, review: "awaiting_review", url: null, url_expires_at: null }] }))[0].done).toBe(true);
    expect(buildChecklist(base({ details: { ...base().details, headshot_url: "https://example.invalid/me.jpg" } }))[0].done).toBe(true);
  });

  it("needs both a role and a short bio for the first text step, and ignores blanks", () => {
    expect(buildChecklist(base({ expert: { ...base().expert, role_title: "Owner" } }))[1].done).toBe(false);
    expect(buildChecklist(base({ expert: { ...base().expert, role_title: "Owner" }, details: { ...base().details, short_bio: "  " } }))[1].done).toBe(false);
    expect(buildChecklist(base({ expert: { ...base().expert, role_title: "Owner" }, details: { ...base().details, short_bio: "Hi" } }))[1].done).toBe(true);
  });

  it("is complete when everything is filled in", () => {
    const full = base({
      expert: { ...base().expert, role_title: "Owner" },
      details: { ...base().details, short_bio: "Hi", long_bio: "Story", preferred_topics: ["Roofing"], headshot_url: "https://example.invalid/a.jpg" },
      credentials: [{ id: "c" } as never], memberships: [{ id: "m" } as never], profile_links: [{ id: "p" } as never],
    });
    expect(progressOf(buildChecklist(full))).toEqual({ done: 7, total: 7 });
  });
});

describe("firstName", () => {
  it("takes the first word", () => {
    expect(firstName("Sam Sample")).toBe("Sam");
    expect(firstName("  Cher ")).toBe("Cher");
  });
});
