import { describe, it, expect } from "vitest";
import {
  ONBOARDING_STAGES,
  ONBOARDING_STAGE_LABELS,
  PERMISSION_TYPES,
  PERMISSION_TYPE_LABELS,
  SCOPE_REQUIRED,
  activePermissionTypes,
  expertVerification,
  mediaCoverageLabel,
  parseExpertOverview,
  parseTopics,
  permissionDates,
  permissionState,
  permissionTypeLabel,
  stageLabel,
  topicsProblem,
  type ExpertRecord,
} from "../experts";

const ENTITY = { id: "e1", client_id: "c1", entity_type: "expert", name: "Alex Example", role_title: "Master roofer", verification_status: "verified" };

const RAW = {
  as_of: "2026-12-10",
  experts: [
    {
      entity: ENTITY,
      details: {
        id: "d1",
        entity_id: "e1",
        onboarding_stage: "ready",
        short_bio: "Short",
        preferred_topics: ["Roofing", 7, "Storm damage"],
        verification_status: "needs_review",
        client_contact_id: "ct1",
        client_contact_name: "Alex Example",
      },
      profiles: [{ id: "pr1" }, "junk"],
      credentials: [{ id: "cr1" }],
      memberships: [],
      permissions: [
        { id: "p1", permission_type: "name_and_likeness", status: "granted", is_active: true, is_expired: false },
        { id: "p2", permission_type: "headshot_use", status: "granted", is_active: false, is_expired: true },
        { id: "p3", permission_type: "ghostwritten_byline", status: "revoked", is_active: false, is_expired: false },
      ],
      services: [{ id: "s1", name: "Roofing" }, { name: "no id" }],
      media_features: [{ id: "m1", service_ids: ["s1", 3] }],
      counts: { profiles: "1", credentials: 1, memberships: 0, media_features: 1, permissions: 3, permissions_active: 1, services: 1 },
    },
    { entity: null },
    "not an expert",
  ],
};

describe("parseExpertOverview", () => {
  it("reads experts and drops anything that is not one", () => {
    const overview = parseExpertOverview(RAW);
    expect(overview.asOf).toBe("2026-12-10");
    expect(overview.experts).toHaveLength(1);
    expect(overview.experts[0].entity.name).toBe("Alex Example");
  });

  it("keeps only well-formed lists inside an expert", () => {
    const [expert] = parseExpertOverview(RAW).experts;
    expect(expert.profiles).toEqual([{ id: "pr1" }]);
    expect(expert.services).toEqual([{ id: "s1", name: "Roofing" }]);
    expect(expert.details?.preferred_topics).toEqual(["Roofing", "Storm damage"]);
    expect(expert.mediaFeatures[0].service_ids).toEqual(["s1"]);
  });

  it("reads counts, accepting numbers sent as text and treating anything else as zero", () => {
    const [expert] = parseExpertOverview(RAW).experts;
    expect(expert.counts).toEqual({ profiles: 1, credentials: 1, memberships: 0, mediaFeatures: 1, permissions: 3, permissionsActive: 1, services: 1, images: 0 });
    const bare = parseExpertOverview({ experts: [{ entity: ENTITY, counts: { credentials: "many", permissions: -2 } }] }).experts[0];
    expect(bare.counts.credentials).toBe(0);
    expect(bare.counts.permissions).toBe(0);
    expect(bare.details).toBeNull();
    expect(bare.permissions).toEqual([]);
  });

  it("answers an empty overview for anything that is not an object", () => {
    for (const bad of [null, undefined, "x", 4, [], { experts: "nope" }]) {
      expect(parseExpertOverview(bad)).toEqual({ experts: [], asOf: null });
    }
  });

  it("only trusts is_active and is_expired when they are exactly true", () => {
    const [expert] = parseExpertOverview({
      experts: [{ entity: ENTITY, permissions: [{ id: "p", status: "granted", is_active: "true", is_expired: 1 }] }],
    }).experts;
    expect(expert.permissions[0].is_active).toBe(false);
    expect(expert.permissions[0].is_expired).toBe(false);
  });
});

describe("permissionState", () => {
  const base = { status: "granted", is_active: true, is_expired: false };
  it("is active only while in force", () => {
    expect(permissionState(base)).toBe("active");
  });
  it("is expired past its end date, however it was stored", () => {
    expect(permissionState({ status: "granted", is_active: false, is_expired: true })).toBe("expired");
    expect(permissionState({ status: "expired", is_active: false, is_expired: false })).toBe("expired");
  });
  it("treats a grant that is not yet in force as not active", () => {
    expect(permissionState({ status: "granted", is_active: false, is_expired: false })).toBe("expired");
  });
  it("lets revoked beat everything", () => {
    expect(permissionState({ status: "revoked", is_active: true, is_expired: false })).toBe("revoked");
    expect(permissionState({ status: "revoked", is_active: false, is_expired: true })).toBe("revoked");
  });
});

describe("labels and lists", () => {
  it("has a label for every stage and permission type", () => {
    for (const s of ONBOARDING_STAGES) expect(ONBOARDING_STAGE_LABELS[s]).toBeTruthy();
    for (const p of PERMISSION_TYPES) expect(PERMISSION_TYPE_LABELS[p]).toBeTruthy();
  });
  it("matches the stages and permission types the database accepts", () => {
    expect([...ONBOARDING_STAGES]).toEqual(["invited", "intake_received", "interview_scheduled", "interviewed", "knowledge_review", "ready", "paused"]);
    expect([...PERMISSION_TYPES]).toEqual([
      "name_and_likeness",
      "quote_without_per_pitch_approval",
      "ghostwritten_byline",
      "headshot_use",
      "topics_off_limits",
      "other",
      "interview_recording",
    ]);
  });
  it("shows plain words, and a plain fallback for a value it does not know", () => {
    expect(stageLabel("knowledge_review")).toBe("Knowledge review");
    expect(stageLabel("brand_new")).toBe("Brand new");
    expect(stageLabel(null)).toBe("Not recorded");
    expect(permissionTypeLabel("quote_without_per_pitch_approval")).toBe("Quote without approving each pitch");
    expect(mediaCoverageLabel("expert_quote")).toBe("Expert quote");
    expect(mediaCoverageLabel("earned_editorial")).toBe("Earned editorial");
  });
  it("requires a scope note for topics off limits and other", () => {
    expect([...SCOPE_REQUIRED]).toEqual(["topics_off_limits", "other"]);
  });
});

describe("permissionDates", () => {
  it("says when it was given and when it ends", () => {
    expect(permissionDates({ granted_on: "2026-01-01", expires_on: "2026-06-01", revoked_at: null })).toBe("Granted 2026-01-01, ends 2026-06-01");
  });
  it("says there is no end date, and when it was revoked", () => {
    expect(permissionDates({ granted_on: "2026-01-01", expires_on: null, revoked_at: null })).toBe("Granted 2026-01-01, no end date");
    expect(permissionDates({ granted_on: "2026-01-01", expires_on: null, revoked_at: "2026-03-04T10:00:00Z" })).toBe(
      "Granted 2026-01-01, no end date, revoked 2026-03-04",
    );
  });
});

describe("topics", () => {
  it("splits on lines and commas, trims, drops blanks and repeats, and keeps the order", () => {
    expect(parseTopics(" Roofing \nStorm damage, roof repair\n\nRoofing")).toEqual(["Roofing", "Storm damage", "roof repair"]);
    expect(parseTopics("")).toEqual([]);
  });
  it("refuses more than twenty topics or a topic over 100 characters", () => {
    expect(topicsProblem("a, b, c")).toBeNull();
    expect(topicsProblem(Array.from({ length: 21 }, (_, i) => `t${i}`).join("\n"))).toMatch(/at most 20/);
    expect(topicsProblem(Array.from({ length: 20 }, (_, i) => `t${i}`).join("\n"))).toBeNull();
    expect(topicsProblem("x".repeat(101))).toMatch(/100 characters/);
    expect(topicsProblem("x".repeat(100))).toBeNull();
  });
});

describe("expert helpers", () => {
  const [expert] = parseExpertOverview(RAW).experts as ExpertRecord[];
  it("shows the verification of the details when there are details, otherwise of the entity", () => {
    expect(expertVerification(expert)).toBe("needs_review");
    expect(expertVerification({ ...expert, details: null })).toBe("verified");
    expect(expertVerification({ entity: { ...expert.entity, verification_status: null as unknown as string }, details: null })).toBe("needs_review");
  });
  it("lists only the permissions in force", () => {
    expect(activePermissionTypes(expert)).toEqual(["name_and_likeness"]);
  });
});
