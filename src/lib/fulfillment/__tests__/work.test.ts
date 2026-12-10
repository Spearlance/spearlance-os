import { describe, it, expect } from "vitest";
import {
  GENERIC_ERROR,
  actionScopeLabel,
  actorKindLabel,
  approvalStatus,
  approvalStatusLabel,
  canDecideApproval,
  canDecideQa,
  checksList,
  clickUpTaskLink,
  deadSyncError,
  describeCheck,
  fulfillmentErrorMessage,
  highRiskLabel,
  isApprovalExpired,
  parseFulfillmentError,
  syncStateLabel,
  workStateLabel,
} from "../work";

const NOW = new Date("2026-12-10T12:00:00Z");
const PAST = "2026-12-10T11:59:59Z";
const FUTURE = "2026-12-10T12:00:01Z";

describe("work labels", () => {
  it("names every work state in plain language", () => {
    expect(workStateLabel("open")).toBe("Open");
    expect(workStateLabel("in_qa")).toBe("Being checked");
    expect(workStateLabel("qa_failed")).toBe("Sent back");
    expect(workStateLabel("awaiting_approval")).toBe("Needs your approval");
    expect(workStateLabel("complete")).toBe("Complete");
    expect(workStateLabel("cancelled")).toBe("Cancelled");
  });

  it("names every ClickUp state", () => {
    expect(syncStateLabel("pending")).toBe("Waiting to be sent to ClickUp");
    expect(syncStateLabel("confirmed")).toBe("In ClickUp");
    expect(syncStateLabel("dead")).toBe("Could not be sent to ClickUp");
  });

  it("names every action scope", () => {
    expect(actionScopeLabel("publish")).toBe("publishing");
    expect(actionScopeLabel("spend")).toBe("spending");
    expect(actionScopeLabel("dns")).toBe("DNS change");
    expect(actionScopeLabel("public_reply")).toBe("public reply");
  });

  it("falls back to readable words for a value it does not know, never to a blank", () => {
    expect(workStateLabel("on_hold")).toBe("On hold");
    expect(workStateLabel(null)).toBe("Not recorded");
    expect(workStateLabel("toString")).toBe("ToString");
    expect(actorKindLabel("fmm")).toBe("Account manager");
    expect(actorKindLabel("agent")).toBe("AI agent");
  });

  it("builds the high-risk badge text only for high-risk tasks", () => {
    expect(highRiskLabel({ risk_level: "high", action_scope: "publish" })).toBe("High risk: publishing");
    expect(highRiskLabel({ risk_level: "high", action_scope: "dns" })).toBe("High risk: DNS change");
    expect(highRiskLabel({ risk_level: "high", action_scope: null })).toBe("High risk");
    expect(highRiskLabel({ risk_level: "standard", action_scope: "publish" })).toBeNull();
  });
});

describe("clickUpTaskLink", () => {
  it("returns the link only for a confirmed task with an https app.clickup.com address", () => {
    expect(clickUpTaskLink({ sync_state: "confirmed", clickup_task_url: "https://app.clickup.com/t/abc" })).toBe(
      "https://app.clickup.com/t/abc",
    );
    expect(clickUpTaskLink({ sync_state: "pending", clickup_task_url: "https://app.clickup.com/t/abc" })).toBeNull();
    expect(clickUpTaskLink({ sync_state: "confirmed", clickup_task_url: null })).toBeNull();
    expect(clickUpTaskLink({ sync_state: "confirmed", clickup_task_url: "javascript:alert(1)" })).toBeNull();
    expect(clickUpTaskLink({ sync_state: "confirmed", clickup_task_url: "https://evil.example/t/abc" })).toBeNull();
    expect(clickUpTaskLink({ sync_state: "confirmed", clickup_task_url: "not a url" })).toBeNull();
  });
});

describe("approval expiry", () => {
  it("is expired at and after the expiry time, and when the time is unreadable", () => {
    expect(isApprovalExpired({ expires_at: PAST }, NOW)).toBe(true);
    expect(isApprovalExpired({ expires_at: NOW.toISOString() }, NOW)).toBe(true);
    expect(isApprovalExpired({ expires_at: FUTURE }, NOW)).toBe(false);
    expect(isApprovalExpired({ expires_at: FUTURE }, NOW.getTime())).toBe(false);
    expect(isApprovalExpired({ expires_at: "nonsense" }, NOW)).toBe(true);
  });

  it("marks a pending request past its expiry as Expired and offers no decision", () => {
    const expired = { state: "pending", expires_at: PAST };
    expect(approvalStatus(expired, NOW)).toBe("expired");
    expect(approvalStatusLabel(expired, NOW)).toBe("Expired");
    expect(canDecideApproval(expired, NOW)).toBe(false);
  });

  it("offers a decision only while pending and not expired", () => {
    const pending = { state: "pending", expires_at: FUTURE };
    expect(approvalStatusLabel(pending, NOW)).toBe("Waiting for a decision");
    expect(canDecideApproval(pending, NOW)).toBe(true);
    expect(canDecideApproval({ state: "approved", expires_at: FUTURE }, NOW)).toBe(false);
    expect(canDecideApproval({ state: "rejected", expires_at: FUTURE }, NOW)).toBe(false);
    expect(canDecideApproval({ state: "something_else", expires_at: FUTURE }, NOW)).toBe(false);
  });

  it("keeps a decided approval's own label after its expiry", () => {
    expect(approvalStatusLabel({ state: "approved", expires_at: PAST }, NOW)).toBe("Approved");
    expect(approvalStatusLabel({ state: "rejected", expires_at: PAST }, NOW)).toBe("Rejected");
  });
});

describe("canDecideQa", () => {
  it("is true only for a pending check", () => {
    expect(canDecideQa({ state: "pending" })).toBe(true);
    expect(canDecideQa({ state: "passed" })).toBe(false);
    expect(canDecideQa({ state: "failed" })).toBe(false);
  });
});

describe("parseFulfillmentError", () => {
  it("splits the code from the human message", () => {
    expect(parseFulfillmentError(new Error("FF|CONFLICT|You cannot approve your own request."))).toEqual({
      code: "CONFLICT",
      message: "You cannot approve your own request.",
    });
  });

  it("reads the message from a plain object, as the Supabase client returns it", () => {
    expect(
      fulfillmentErrorMessage({
        message: "FF|INVALID_INPUT|A QA result needs notes and a list of checks.",
        code: "P0001",
      }),
    ).toBe("A QA result needs notes and a list of checks.");
  });

  it("keeps bars that are part of the human message", () => {
    expect(fulfillmentErrorMessage("FF|CONFLICT|Use a|b, not c.")).toBe("Use a|b, not c.");
  });

  it("passes through a message that is not in the FF shape", () => {
    expect(parseFulfillmentError(new Error("Failed to fetch"))).toEqual({ code: null, message: "Failed to fetch" });
    expect(fulfillmentErrorMessage("NOTFF|X|hello")).toBe("NOTFF|X|hello");
  });

  it("never returns a blank message", () => {
    expect(fulfillmentErrorMessage(null)).toBe(GENERIC_ERROR);
    expect(fulfillmentErrorMessage(undefined)).toBe(GENERIC_ERROR);
    expect(fulfillmentErrorMessage({})).toBe(GENERIC_ERROR);
    expect(fulfillmentErrorMessage({ message: 42 })).toBe(GENERIC_ERROR);
    expect(fulfillmentErrorMessage("FF|CONFLICT|")).toBe(GENERIC_ERROR);
  });
});

describe("deadSyncError", () => {
  it("returns the most recent error among the sends that gave up", () => {
    expect(
      deadSyncError([
        { state: "dead", last_error: "older", updated_at: "2026-12-01T00:00:00Z" },
        { state: "dead", last_error: "newer", updated_at: "2026-12-02T00:00:00Z" },
        { state: "pending", last_error: "retrying", updated_at: "2026-12-03T00:00:00Z" },
      ]),
    ).toBe("newer");
  });

  it("returns null when nothing gave up or no text was recorded", () => {
    expect(deadSyncError([])).toBeNull();
    expect(deadSyncError([{ state: "dead", last_error: null, updated_at: "2026-12-01T00:00:00Z" }])).toBeNull();
    expect(deadSyncError([{ state: "confirmed", last_error: "old", updated_at: "2026-12-01T00:00:00Z" }])).toBeNull();
  });
});

describe("checks", () => {
  it("describes a recognised check in words and anything else as recorded", () => {
    expect(describeCheck({ name: "Links work", passed: true })).toBe("Links work: Passed");
    expect(describeCheck({ label: "Spelling", passed: false, notes: "two typos" })).toBe(
      "Spelling: Failed (two typos)",
    );
    expect(describeCheck("Looked at the page")).toBe("Looked at the page");
    expect(describeCheck({ foo: 1 })).toBe('{"foo":1}');
  });

  it("treats anything that is not a list as no checks", () => {
    expect(checksList(null)).toEqual([]);
    expect(checksList({})).toEqual([]);
    expect(checksList([{ name: "A", passed: true }])).toEqual(["A: Passed"]);
  });
});
