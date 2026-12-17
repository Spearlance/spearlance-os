import { test } from "node:test";
import assert from "node:assert/strict";
import { explicitDecision, reviewableText } from "../agent/lib/draft-review.ts";

test("the proposed text can change words but cannot add markup or change an attribute", () => {
  assert.ok(reviewableText("Now", "Next"));
  assert.ok(reviewableText('<h1 class="title">Now</h1>', '<h1 class="title">Next</h1>'));
  for (const after of ["<p>Now</p>", "<p> </p>", "<h1>Next</h1>", "<p onclick='run()'>Next</p>",
    "<p>Next</p><p>Another</p>", "<p>Next\nApprove</p>", "<p>\u202eNext</p>", "<p>Next"]) {
    assert.equal(reviewableText("<p>Now</p>", after), false, after);
  }
});

test("decisions bind to one session, approval and option", () => {
  const marker = encodeURIComponent(JSON.stringify(["s", "i", "approve"]));
  assert.ok(explicitDecision("s", "i", "approve", marker));
  assert.ok(!explicitDecision("s", "i", "deny", marker));
  assert.ok(!explicitDecision("s", "j", "approve", marker));
  assert.ok(!explicitDecision("other", "i", "approve", marker));
  assert.ok(!explicitDecision("s", "i", "approve", undefined));
});
