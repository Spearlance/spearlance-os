import { createElement, useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Cadence } from "@/components/pulse/Cadence";
import { defaultCadence, nextReview, previewReviews } from "./cadence";

describe("Pulse draft review plan", () => {
  it("combines overlapping reviews and keeps alternating weeks stable across the new year", () => {
    const reviews = previewReviews(defaultCadence, new Date("2026-12-20T20:00:00Z"));
    expect(reviews.map(r => r.label)).toEqual(["Mon, Dec 21 · 10 AM ET", "Mon, Dec 28 · 10 AM ET", "Mon, Jan 4 · 10 AM ET"]);
    expect(reviews[0].topics).toEqual(["Pulse update", "Expert questions"]);
    expect(reviews[1].topics).toEqual(["Pulse update"]);
    expect(reviews[2].topics).toEqual(["Pulse update", "Expert questions", "Performance report", "Lead quality check-in"]);
  });

  it("uses Eastern local business hours even after the spring clock change", () => {
    expect(nextReview(defaultCadence, new Date("2027-03-08T15:00:00Z"))).toBe("Mon, Mar 15 · 10 AM ET");
    expect(nextReview(defaultCadence, new Date("2027-03-15T13:59:59Z"))).toBe("Mon, Mar 15 · 10 AM ET");
    expect(nextReview(defaultCadence, new Date("2027-03-15T14:00:00Z"))).toBe("Mon, Mar 22 · 10 AM ET");
  });

  it("uses the first selected weekday each month and skips disabled frequencies", () => {
    const reviews = previewReviews({ ...defaultCadence, digest: "monthly", expertRequests: "off", weekday: 5, hour: 16,
      monthlyReport: false, leadCheckIn: false }, new Date("2026-11-01T02:00:00Z"));
    expect(reviews.map(r => r.label)).toEqual(["Fri, Nov 6 · 4 PM ET", "Fri, Dec 4 · 4 PM ET", "Fri, Jan 1 · 4 PM ET"]);
    expect(reviews.every(r => r.topics.length === 1 && r.topics[0] === "Pulse update")).toBe(true);
  });

  it("never fabricates a scheduled review for event-only or paused settings", () => {
    expect(nextReview({ ...defaultCadence, paused: true })).toBe("Paused");
    expect(previewReviews({ ...defaultCadence, digest: "off", expertRequests: "off", monthlyReport: false, leadCheckIn: false })).toEqual([]);
  });
});

it("updates the local plan without delivering or scheduling anything", () => {
  function Harness() {
    const [value, onChange] = useState(defaultCadence);
    return createElement(Cadence, { value, onChange });
  }
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected network call"));
  try {
    render(createElement(Harness));
    fireEvent.click(screen.getByRole("button", { name: "Email" }));
    expect(screen.getByRole("button", { name: "Email" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByLabelText("Review day"), { target: { value: "5" } });
    expect(screen.getAllByText(/^Fri,/)).toHaveLength(3);
    fireEvent.click(screen.getByRole("switch", { name: "Pause plan" }));
    expect(screen.getByText("Plan paused.")).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    fetchSpy.mockRestore();
  }
});
