import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, screen, within, waitFor } from "@testing-library/react";
import { renderWithQuery } from "./localAdsTestKit";
import {
  conflict,
  endorsement,
  repeatCounts,
  reviewSummary,
  status,
  type Answer,
} from "@/lib/fulfillment/answerReviews";
import { AnswerReviews } from "../ai-visibility/AnswerReviews";

const sample = (overrides: Partial<Answer> = {}): Answer => ({
  id: "a",
  client_id: "one",
  ai_prompt: "Which gym has beginner classes?",
  ai_model: "default",
  ai_platform: "chatgpt",
  locale: "en",
  target_market: "NH",
  snapshot_date: "2026-12-21",
  observed_at: "2026-12-21T09:00:00Z",
  client_mention: true,
  cited_in_answer: true,
  client_recommended: false,
  brand_position: 1,
  prominence: "listed",
  has_text: true,
  other_picks: ["Another gym"],
  verdict: null,
  accuracy: null,
  customer_fit: null,
  evidence: null,
  correction: null,
  reason: null,
  alternative: null,
  reviewed_at: null,
  ...overrides,
});
const mock = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn(), eq: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: (...args: unknown[]) => {
          mock.eq(...args);
          return q;
        },
        gte: () => q,
        lte: () => q,
        order: () => q,
        range: () => q,
        returns: () => mock.read(table),
        single: () => Promise.resolve({ data: { ai_response: "Another gym offers small classes." }, error: null }),
      };
      return q;
    },
    rpc: mock.save,
  },
}));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ isAdminOrFMM: true }) }));
vi.mock("@/hooks/useCustomerFitMap", () => ({ useCustomerFitMap: () => ({ data: [] }) }));
vi.mock("@/hooks/useAiVisibility", () => ({
  aiVisibilityQueryKey: (id: string) => ["fulfillment", id, "ai-visibility"],
  useObservationDetail: () => ({ data: { citations: [] } }),
}));

describe("Answer review", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.read.mockResolvedValue({ data: [sample()], error: null });
    mock.save.mockResolvedValue({ data: "2026-12-24T10:00:00Z", error: null });
  });

  it("does not treat a citation or a first mention as a first choice", () => {
    const named = sample();
    const inconsistent = sample({ prominence: "primary" });
    const ranked = sample({ prominence: "primary", client_recommended: true, brand_position: 2 });
    expect(endorsement(named)).toBe("no");
    expect(conflict(inconsistent)).toBe(true);
    expect(endorsement(inconsistent)).toBe("no");
    expect(endorsement(ranked)).toBe("first");
    expect(endorsement(ranked, "no")).toBe("no");
    expect(reviewSummary([named, inconsistent, ranked])).toMatchObject({
      recommended: 1,
      first: 1,
      checked: 0,
      evaluated: 0,
    });
  });

  it("only scores graded facts and graded recommendations", () => {
    const checked = sample({ reviewed_at: "2026-12-22", accuracy: "accurate", customer_fit: "fits", verdict: "first" });
    const wrong = sample({
      reviewed_at: "2026-12-22",
      accuracy: "incorrect",
      customer_fit: "mismatch",
      verdict: "yes",
    });
    expect(status(wrong)).toBe("Needs attention");
    expect(status(sample({ has_text: false }))).toBe("Missing text");
    expect(
      reviewSummary([
        sample(),
        checked,
        wrong,
        sample({ reviewed_at: "2026-12-22", verdict: "no", customer_fit: "fits" }),
      ]),
    ).toMatchObject({ accurate: 1, checked: 2, fits: 1, evaluated: 2, first: 1, recommended: 2 });
  });

  it("separates different markets, models and platforms when counting repeat checks", () => {
    const counts = repeatCounts([
      sample(),
      sample({ verdict: "yes" }),
      sample({ ai_platform: "claude" }),
      sample({ target_market: "MA" }),
      sample({ ai_model: "new" }),
    ]);
    expect(counts.size).toBe(4);
    expect([...counts.values()][0]).toEqual({ tests: 2, picks: 1 });
  });

  it("filters by client and platform and submits the review separately from the original", async () => {
    renderWithQuery(
      <AnswerReviews clientId="one" platform="chatgpt" range={{ from: "2026-12-01", to: "2026-12-26" }} table />,
    );
    const question = await screen.findByRole("button", { name: /Which gym/ });
    expect(screen.getAllByText("Not scored")).toHaveLength(2);
    expect(mock.read).toHaveBeenCalledWith("ai_answer_assessments");
    expect(mock.eq).toHaveBeenCalledWith("client_id", "one");
    expect(mock.eq).toHaveBeenCalledWith("ai_platform", "chatgpt");
    fireEvent.click(question);
    const detail = within(await screen.findByRole("complementary", { name: "Answer review" }));
    expect(await detail.findByText("Another gym offers small classes.")).toBeInTheDocument();
    fireEvent.change(detail.getByLabelText("Other providers recommended"), { target: { value: "Another gym" } });
    fireEvent.change(detail.getByLabelText(/Why did/), { target: { value: "Small classes" } });
    fireEvent.change(detail.getByLabelText(/Evidence/), { target: { value: "Answer text" } });
    fireEvent.click(detail.getByRole("button", { name: "Save review" }));
    await waitFor(() =>
      expect(mock.save).toHaveBeenCalledWith(
        "ff_review_ai_answer",
        expect.objectContaining({
          _client_id: "one",
          _observation_id: "a",
          _expected_at: null,
          _alternative: "Another gym",
          _evidence: "Answer text",
          _reason: "Small classes",
          _customer_fit: "unknown",
          _accuracy: "unknown",
        }),
      ),
    );
    expect(mock.save).toHaveBeenCalledTimes(1);
  });
});
