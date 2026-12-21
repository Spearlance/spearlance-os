import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sampleData, sampleSettings } from "@/lib/pulse/sample";
import { buildReport } from "@/lib/pulse/model";
import PulseDemo from "./PulseDemo";
import PulseLink from "./PulseLink";

const token = "a".repeat(64), other = "b".repeat(64);
const question = { name: "Sample Clinic", assignee: "Avery", question: "When are you open?" };
const report = {
  name: question.name, asOf: "2026-12-21T10:00:00Z", sections: ["Strategy"],
  data: { questions: [], authority: [], experts: [], opportunities: [], metrics: [], ranks: [] },
  feed: [{ category: "Update", body: "Your page is live.", date: "2026-12-21T10:00:00Z" }],
};
const fetchMock = vi.fn<typeof fetch>();
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });

function navigate(hash: string) {
  act(() => {
    history.replaceState(null, "", "/pulse#" + hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
}

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "public-key");
  vi.stubGlobal("fetch", fetchMock);
  navigate(token);
});

afterEach(() => {
  cleanup();
  history.replaceState(null, "", "/");
  fetchMock.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Pulse link", () => {
  it.each(["", "x".repeat(64), token + "a", token.slice(1), "token=" + token])("rejects an invalid fragment before lookup (%#)", hash => {
    navigate(hash);
    render(<PulseLink kind="request" />);
    expect(screen.getByText(/unavailable/)).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("loads only the anonymous read-only report and keeps the credential out of the URL and headers", async () => {
    fetchMock.mockResolvedValue(json(report));
    render(<PulseLink kind="report" />);
    expect(await screen.findByText("Your page is live.")).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://example.invalid/rest/v1/rpc/pulse_open");
    expect(options).toMatchObject({ method: "POST", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", redirect: "error" });
    expect(options.headers).toEqual({ apikey: "public-key", "Content-Type": "application/json" });
    expect(JSON.parse(String(options.body))).toEqual({ _kind: "report", _token: token });
    expect(document.body.innerHTML).not.toContain(token);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("opens the client demo directly and never posts, stores or displays an answer", () => {
    render(<PulseDemo />);
    expect(screen.getByRole("navigation", { name: "Your Pulse" })).toBeVisible();
    expect(screen.queryByText("Preview client view")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Answer question" }));
    fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "Private demo text" } });
    fireEvent.click(screen.getByRole("button", { name: "Finish demo reply" }));
    expect(screen.getByText("You’re all caught up.")).toBeVisible();
    expect(screen.queryByText("Private demo text")).toBeNull();
    expect(screen.queryByText("Answer question")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the shared map across the report boundary and leaves the report read-only", async () => {
    const snapshot = buildReport("Clinic", sampleData, sampleSettings);
    fetchMock.mockResolvedValue(json(snapshot));
    render(<PulseLink kind="report" />);
    expect(await screen.findByText(/private reply link/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Answer question" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Authority" }));
    const map = screen.getByTestId("authority-map");
    expect(map.querySelectorAll("[data-node-id]")).toHaveLength(snapshot.data.graph.nodes.length);
    fireEvent.click(map.querySelector("[data-node-id]"));
    expect(screen.getByRole("dialog")).toHaveTextContent("Connections");
    expect(screen.queryByText(/in the tables further down/)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([null, question, { ...report, sections: ["unrecognized"] }])("fails closed on a missing or incompatible report (%#)", async payload => {
    fetchMock.mockResolvedValue(json(payload));
    render(<PulseLink kind="report" />);
    expect(await screen.findByText(/unavailable/)).toBeVisible();
    expect(screen.queryByText(question.name)).toBeNull();
  });

  it("accepts one trimmed answer, then clears the question and response", async () => {
    fetchMock.mockResolvedValueOnce(json(question)).mockResolvedValueOnce(json(true));
    render(<PulseLink kind="request" />);
    const input = await screen.findByRole("textbox", { name: "Your answer" });
    expect(input).toHaveAttribute("maxlength", "4000");
    expect(input).toHaveAccessibleDescription(/patient information/);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ _kind: "request", _token: token });
    const button = screen.getByRole("button", { name: "Submit for review" });
    fireEvent.change(input, { target: { value: "  " } });
    expect(button).toBeDisabled();
    fireEvent.change(input, { target: { value: " Weekdays " } });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByText(/received your answer/)).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(question.question)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe("https://example.invalid/rest/v1/rpc/pulse_answer");
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body))).toEqual({ _token: token, _answer: "Weekdays" });
  });

  it("keeps a draft after connection failure but removes it when the link is revoked", async () => {
    fetchMock.mockResolvedValueOnce(json(question)).mockRejectedValueOnce(new Error("sensitive")).mockResolvedValueOnce(json(false));
    render(<PulseLink kind="request" />);
    const input = await screen.findByRole("textbox");
    fireEvent.change(input, { target: { value: "Weekdays" } });
    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByRole("alert")).not.toHaveTextContent("sensitive");
    expect(input).toHaveValue("Weekdays");
    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByText(/unavailable/)).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("drops an in-flight reply when the recipient opens a different request", async () => {
    let resolveOld: (value: Response) => void;
    fetchMock.mockResolvedValueOnce(json(question))
      .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValueOnce(json({ ...question, question: "Are weekends available?" }));
    render(<PulseLink kind="request" />);
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Old answer" } });
    fireEvent.click(screen.getByRole("button"));
    navigate(other);
    expect(fetchMock.mock.calls[1][1].signal.aborted).toBe(true);
    expect(await screen.findByText("Are weekends available?")).toBeVisible();
    await act(async () => resolveOld(json(true)));
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(screen.queryByText(/received your answer/)).toBeNull();
  });

  it("aborts a superseded lookup and ignores stale answers when navigating between requests", async () => {
    let resolveOld: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValueOnce(json(question))
      .mockResolvedValueOnce(json({ ...question, question: "Who should we call?" }));
    render(<PulseLink kind="request" />);
    navigate(other);
    const input = await screen.findByRole("textbox");
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    fireEvent.change(input, { target: { value: "Old draft" } });
    await act(async () => resolveOld(json({ ...question, question: "Old question" })));
    expect(screen.queryByText("Old question")).toBeNull();
    navigate("c".repeat(64));
    expect(screen.queryByText(question.question)).toBeNull();
    expect(await screen.findByText("Who should we call?")).toBeVisible();
    expect(screen.getByRole("textbox")).toHaveValue("");
    navigate("");
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
