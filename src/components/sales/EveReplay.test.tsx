import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AutomationPreview } from "./AutomationPreview";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("only drafts after both simulated mailbox checks pass and preserves the campaign on return", async () => {
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  render(<AutomationPreview />);
  fireEvent.click(await screen.findByText("Pause simulation", {}, { timeout: 4500 }));
  fireEvent.click(screen.getByRole("button", { name: "Eve replay" }));
  const replay = within(screen.getByRole("region", { name: "Eve replay" }));
  expect(replay.getByText(/scripted choices and fictional data/)).toBeTruthy();
  const draft = await replay.findByLabelText("Replay email");
  expect(draft.textContent).toContain("Hey Leah,");
  expect(draft.textContent).toContain("Less than a mile south");
  expect(draft.textContent).toContain("Reply “yes”");
  expect(draft.textContent).not.toMatch(/Hunter|Apify|GetProspect|PNDA|PomLabs|https?:|@|\.example/);
  expect(replay.getByText(/GetProspect matched/)).toBeTruthy();
  expect(replay.getByText(/PomLabs and PNDA both accepted/)).toBeTruthy();
  expect(replay.queryByText(/Hunter/)).toBeNull();

  for (const [label, reason, detail] of [
    ["Checks disagree", "Mailbox checks disagree", /PNDA rejected/],
    ["Catch-all domain", "Catch-all domain", /domain accepts any address/],
  ] as const) {
    fireEvent.click(replay.getByRole("button", { name: label }));
    expect(await replay.findByText(reason, { selector: "p" })).toBeTruthy();
    expect(replay.getByRole("button", { name: label, pressed: true })).toBeTruthy();
    expect(replay.getByText(detail)).toBeTruthy();
    expect(replay.getByText(/stopped before running a search report/)).toBeTruthy();
    expect(replay.queryByLabelText("Replay email")).toBeNull();
  }

  fireEvent.click(replay.getByRole("button", { name: "No email found" }));
  expect(await replay.findByText("No matching direct business email")).toBeTruthy();
  expect(replay.getByText(/GetProspect found no address/)).toBeTruthy();
  expect(replay.getByText(/stopped before mailbox verification/)).toBeTruthy();
  expect(replay.queryByLabelText("Replay email")).toBeNull();
  expect(replay.queryByText(/PomLabs|PNDA/)).toBeNull();
  fireEvent.click(replay.getByText("Both checks pass"));
  expect(await replay.findByLabelText("Replay email")).toBeTruthy();
  fireEvent.click(replay.getByText("Back to simulation"));
  expect(screen.getByText("Resume simulation")).toBeTruthy();
  expect(network).not.toHaveBeenCalled();
});
