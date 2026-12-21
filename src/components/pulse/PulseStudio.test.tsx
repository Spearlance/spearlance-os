import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { sampleData, sampleSettings } from "@/lib/pulse/sample";
import { buildReport, suggestions } from "@/lib/pulse/model";
import { PulseStudio } from "./PulseStudio";

const button = (name: string) => screen.getByRole("button", { name });
const demo = <PulseStudio name="Clinic" sample settings={sampleSettings} data={sampleData} unavailable={[]} />;

describe("Pulse draft and publication boundaries", () => {
  it("strips unapproved opportunities, excluded data and internal fields before sharing", () => {
    const data = { ...sampleData, questions: sampleData.questions.map(q => ({ ...q, notes: "internal" })) };
    const report = buildReport("Clinic", data, {...sampleSettings, sections:["Strategy","Experts"]});
    expect(report.data.questions.length).toBe(8);
    expect(report.data.ranks).toEqual([]);
    expect(report.data.metrics).toEqual([]);
    expect(report.data.ai).toBeUndefined();
    expect(report.data.opportunities).toEqual([]);
    expect(report.feed).toHaveLength(3);
    expect(JSON.stringify(report)).not.toMatch(/internal|magazine|cadence|approved|reminderDays/);
  });

  it("builds optional drafts from gaps and does not claim movement on the first observation", () => {
    const ideas = suggestions({...sampleData, ranks: [{...sampleData.ranks[0], previous:undefined}]});
    expect(ideas.some(i => i.category === "Expert question" && i.body === sampleData.questions[0].question)).toBe(true);
    expect(ideas.find(i => i.body.includes("Boca Raton")).body).not.toMatch(/improved|up from|dropped/i);
  });

  it("separates a simulated expert response from the report, without network or delivery", () => {
    const fetch = vi.spyOn(window, "fetch").mockRejectedValue(new Error("Unexpected network access"));
    render(demo);
    fireEvent.click(button("Try private reply"));
    fireEvent.change(screen.getByLabelText("Your answer"), {target:{value:"Private sample answer"}});
    fireEvent.click(button("Simulate reply"));
    expect(screen.getByText("Private sample answer")).toBeVisible();
    expect(button("Create report link")).toBeDisabled();
    fireEvent.click(button("Preview client view"));
    expect(screen.queryByText("Private sample answer")).toBeNull();
    fireEvent.click(button("Needs you"));
    expect(screen.getByText("You’re all caught up.")).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });

  it("requires another approval after changing approved text", () => {
    render(demo);
    fireEvent.click(screen.getAllByRole("button", { name:"Edit" })[1]);
    fireEvent.change(screen.getByLabelText("Client-facing text"), {target:{value:"Pending edits"}});
    fireEvent.click(button("Keep as draft"));
    fireEvent.click(button("Preview client view"));
    expect(screen.queryByText("Pending edits")).toBeNull();
    fireEvent.click(button("Back to review"));
    fireEvent.click(screen.getAllByRole("button", {name:"Approve"})[0]);
    fireEvent.click(button("Preview client view"));
    expect(screen.getByText("Pending edits")).toBeVisible();
  });
});
