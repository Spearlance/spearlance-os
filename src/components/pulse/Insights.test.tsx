import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { PulseData } from "@/lib/pulse/types";
import { Authority, Performance, Questions } from "./Insights";
import { Experts } from "./Experts";

vi.mock("@/components/fulfillment/local-seo/RankMap", () => ({default: () => null}));

const empty: PulseData = { questions: [], authority: [], ranks: [], experts: [], opportunities: [], metrics: [] };

describe("Pulse insights", () => {
  it("keeps first observations distinct from changes and compares Search and Maps in the correct directions", async () => {
    const user = userEvent.setup();
    const base = { location: "Salem", keyword: "builders", date: "2026-12-21" };
    render(<Performance data={{ ...empty, ranks: [
      { ...base, channel: "Search", current: 3, previous: 8 },
      { ...base, channel: "Search", keyword: "remodeling", current: 8 },
      { ...base, channel: "Maps", current: 3, previous: 8, points: 25 },
    ] }} />);
    expect(screen.getByText("Baseline")).toBeVisible();
    expect(screen.getByRole("cell", { name: /Up\s*5/ })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Maps" }));
    expect(screen.getByText("3 of 25")).toBeVisible();
    expect(screen.getByRole("cell", { name: /Down\s*5/ })).toBeVisible();
    expect(screen.queryByText("Baseline")).toBeNull();
  });

  it("filters across the whole question map and distinguishes unevaluated questions from gaps", () => {
    const questions = Array.from({ length: 520 }, (_, i) => ({
      question: "Question " + i, stage: i > 100 ? "Deciding" : "Exploring",
      coverage: "unknown" as const, page: i === 519 ? "https://example.org/guide" : undefined,
    }));
    render(<Questions data={{ ...empty, questions }} />);
    expect(screen.getByText(/520 awaiting evaluation/)).toBeVisible();
    expect(screen.queryByText("Question 519")).toBeNull();
    fireEvent.change(screen.getByLabelText("Find a question"), { target: { value: "519" } });
    expect(screen.getByText("Question 519")).toBeVisible();
    fireEvent.click(screen.getByText("Question 519"));
    expect(screen.getByRole("link")).toHaveAttribute("href", "https://example.org/guide");
    fireEvent.click(screen.getByRole("button", { name: "Close question" }));
    expect(screen.getByText("Not evaluated", { selector: "span" })).toBeVisible();
    fireEvent.change(screen.getByLabelText("Find a question"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Buyer stage"), { target: { value: "Exploring" } });
    expect(screen.getByRole("status")).toHaveTextContent("Showing 12 of 101");
    fireEvent.change(screen.getByLabelText("Answer status"), { target: { value: "unanswered" } });
    expect(screen.getByText(/No matches/)).toBeVisible();
  });

  it("shows legacy sources without offering untrusted links or marking unchecked records as verified", () => {
    render(<Authority data={{ ...empty,
      questions: [{ question: "How long?", coverage: "partial", stage: "Planning" }],
      authority: [
        { group: "Profiles", name: "Listing", verified: true, url: "https://example.org/business" },
        { group: "Credentials", name: "Membership", verified: false, url: "javascript:alert(0)" },
      ],
    }} />);
    expect(screen.getByRole("link")).toHaveTextContent("Listing");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByText("Needs review")).toBeVisible();
  });

  it("renders the expert summary and opportunities without response actions", () => {
    render(<Experts data={{ ...empty,
      experts: [{ name: "Demo Expert", features: 1 }],
      opportunities: [{ title: "Design trends", outlet: "Example", deadline: "2026-10-01" }],
    }} />);
    expect(screen.getByText("1 media feature")).toBeVisible();
    expect(screen.getByText(/Example · Due Oct 1, 2026/)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

it("offers only search terms with grids for the selected location", async () => {
  const user = userEvent.setup();
  const first = { location: "Bay", keyword: "therapy", channel: "Maps" as const, date: "2026-12-18",
    current: 1, points: 2, grid: { rows: 1, cols: 2, cells: [[26,-80,1],[26,-79,4]] as [number,number,number][] } };
  render(<Performance data={{ ...empty, ranks: [first, {...first, location: "West", keyword: "speech"},
    {...first, keyword: "legacy", grid: undefined}] }} />);
  expect(screen.getByText("50%")).toBeVisible();
  const location = screen.getByRole("combobox", { name: "Location" });
  await user.selectOptions(location,"West");
  expect(screen.getByRole("option", { name: "speech" })).toBeVisible();
  expect(screen.queryByRole("option", { name: "therapy" })).toBeNull();
  expect(screen.queryByRole("option", { name: "legacy" })).toBeNull();
  await user.click(screen.getByRole("button",{ name: "Plain grid" }));
  expect(screen.getByRole("table",{name:/speech · West/})).toBeVisible();
});
