import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AutomationPreview } from "./AutomationPreview";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("compares both owner lookup outcomes offline and preserves the campaign on return", async () => {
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
  expect(draft.textContent).not.toMatch(/Hunter|https?:|@|\.example/);
  expect(replay.getByText(/Hunter matched/)).toBeTruthy();
  fireEvent.click(replay.getByRole("button", { name: "No public source" }));
  expect(await replay.findByText("No corroborated direct owner email")).toBeTruthy();
  expect(replay.getByText(/stopped before mailbox verification/)).toBeTruthy();
  expect(replay.queryByLabelText("Replay email")).toBeNull();
  expect(replay.queryByText(/Hunter matched/)).toBeNull();
  fireEvent.click(replay.getByText("Public source found"));
  expect(await replay.findByLabelText("Replay email")).toBeTruthy();
  fireEvent.click(replay.getByText("Back to simulation"));
  expect(screen.getByText("Resume simulation")).toBeTruthy();
  expect(network).not.toHaveBeenCalled();
});
