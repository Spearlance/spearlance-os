import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// The public page must never touch the app's Supabase client. If it (or anything it imports) does, this throws.
vi.mock("@/integrations/supabase/client", () => {
  throw new Error("the public expert page must not import the Supabase client");
});

import ExpertPortal from "../ExpertPortal";

const TOKEN = "T".repeat(43);
const SESSION = "S".repeat(43);

type Reply = { status: number; body: unknown };
const calls: { action: string; headers: Record<string, string>; body: Record<string, unknown>; url: string }[] = [];
let handlers: Record<string, (body: Record<string, unknown>) => Reply> = {};

const profile = (over: Record<string, unknown> = {}) => ({
  business_name: "Acme Roofing",
  expert: { name: "Ann Expert", role_title: "Owner", description: null, review: "awaiting_review" },
  details: { short_bio: "I build roofs.", long_bio: null, headshot_url: null, preferred_topics: ["Roofing"], availability_notes: null, review: "awaiting_review" },
  onboarding_submitted: true,
  credentials: [{ id: "c1", credential_name: "Master Roofer", credential_type: "licence", issuer: "State Board", credential_number: null, credential_status: "active", issued_date: null, expiry_date: null, evidence_url: "https://example.invalid/lic", review: "confirmed" }],
  memberships: [{ id: "m1", organization: "Roofing Guild", relationship_type: "member", membership_status: "active", review: "awaiting_review" }],
  profile_links: [{ id: "p1", platform_name: "LinkedIn", profile_type: "professional", profile_url: "https://example.invalid/in/ann", review: "awaiting_review" }],
  permissions: [{ permission_type: "headshot_use", status: "in_force", granted_on: "2026-01-01", expires_on: null }],
  media_features: [{ publication: "Daily Gazette", feature_url: "https://example.invalid/story", coverage_type: "expert_quote", published_date: "2026-02-02" }],
  approvals: [],
  ...over,
});

beforeEach(() => {
  calls.length = 0;
  handlers = {};
  window.location.hash = `#${TOKEN}`;
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ action: body.action, headers: init.headers as Record<string, string>, body, url });
    const h = handlers[body.action];
    const r: Reply = h ? h(body) : { status: 500, body: { error: "unavailable" } };
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body } as Response;
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.location.hash = "";
});

const signedInHandlers = (p = profile()) => {
  handlers.check = () => ({ status: 200, body: { ok: true, state: "password_required" } });
  handlers.sign_in = () => ({ status: 200, body: { ok: true, session: SESSION, expires_at: "2026-12-14T00:00:00Z" } });
  handlers.get_profile = () => ({ status: 200, body: { ok: true, profile: p } });
};
async function signIn() {
  fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "a long enough password" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("heading", { name: "Ann Expert" });
}

describe("ExpertPortal: before sign-in", () => {
  it("shows the friendly page and makes no request when there is no token in the address", async () => {
    window.location.hash = "";
    render(<ExpertPortal />);
    expect(await screen.findByText("This link is no longer active")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("shows the same page for a malformed token without asking the server", async () => {
    window.location.hash = "#short";
    render(<ExpertPortal />);
    expect(await screen.findByText("This link is no longer active")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("shows the friendly page when the server says not found, and never shows names", async () => {
    handlers.check = () => ({ status: 404, body: { error: "not_found" } });
    render(<ExpertPortal />);
    expect(await screen.findByText("This link is no longer active")).toBeInTheDocument();
    expect(screen.queryByText(/Ann Expert/)).toBeNull();
  });

  it("sends the token only in the Authorization header, never in the address or body", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await screen.findByLabelText("Password");
    const first = calls[0];
    expect(first.action).toBe("check");
    expect(first.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(first.url).not.toContain(TOKEN);
    expect(JSON.stringify(first.body)).not.toContain(TOKEN);
    expect(first.headers["x-expert-session"]).toBeUndefined();
  });

  it("asks for the setup code and a new password on first visit, and checks the two match and the length", async () => {
    handlers.check = () => ({ status: 200, body: { ok: true, state: "setup_required" } });
    render(<ExpertPortal />);
    expect(await screen.findByText(/Let's set up your page/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Setup code"), { target: { value: "ABCDEFGHJK" } });
    fireEvent.change(screen.getByLabelText("Choose a password"), { target: { value: "short" } });
    fireEvent.change(screen.getByLabelText("Type the password again"), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Set password and continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("at least 12 characters");
    fireEvent.change(screen.getByLabelText("Choose a password"), { target: { value: "a good long passphrase" } });
    fireEvent.click(screen.getByRole("button", { name: "Set password and continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("do not match");
    expect(calls.map((c) => c.action)).toEqual(["check"]);
  });

  it("sets the password with the setup code in the body (not a header or address) and opens the page", async () => {
    handlers.check = () => ({ status: 200, body: { ok: true, state: "setup_required" } });
    handlers.set_password = () => ({ status: 200, body: { ok: true, session: SESSION, expires_at: "x" } });
    handlers.get_profile = () => ({ status: 200, body: { ok: true, profile: profile() } });
    render(<ExpertPortal />);
    fireEvent.change(await screen.findByLabelText("Setup code"), { target: { value: "ABCDEFGHJK" } });
    fireEvent.change(screen.getByLabelText("Choose a password"), { target: { value: "a good long passphrase" } });
    fireEvent.change(screen.getByLabelText("Type the password again"), { target: { value: "a good long passphrase" } });
    fireEvent.click(screen.getByRole("button", { name: "Set password and continue" }));
    await screen.findByRole("heading", { name: "Ann Expert" });
    const set = calls.find((c) => c.action === "set_password")!;
    expect(set.body).toEqual({ action: "set_password", setup_code: "ABCDEFGHJK", password: "a good long passphrase" });
    expect(JSON.stringify(set.headers)).not.toContain("a good long passphrase");
    const read = calls.find((c) => c.action === "get_profile")!;
    expect(read.headers["x-expert-session"]).toBe(SESSION);
    expect(read.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("shows one plain message for a wrong password and a lock message after too many tries", async () => {
    handlers.check = () => ({ status: 200, body: { ok: true, state: "password_required" } });
    handlers.sign_in = () => ({ status: 401, body: { error: "invalid_credentials" } });
    render(<ExpertPortal />);
    fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "nope nope nope nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That did not work");
    handlers.sign_in = () => ({ status: 429, body: { error: "locked" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("paused for 15 minutes"));
  });

  it("says the password is asked for each visit", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    expect(await screen.findByText(/asked for your password each visit/)).toBeInTheDocument();
  });
});

describe("ExpertPortal: privacy of the page", () => {
  it("adds no-referrer and noindex tags while mounted and removes them afterwards", async () => {
    signedInHandlers();
    const { unmount } = render(<ExpertPortal />);
    await screen.findByLabelText("Password");
    expect(document.head.querySelector('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toContain("noindex");
    unmount();
    expect(document.head.querySelector('meta[name="referrer"]')).toBeNull();
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  });

  it("stores nothing: no storage, no cookie holds the token, the session or the password", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe("");
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(document.body.innerHTML).not.toContain(SESSION);
  });

  it("sends requests without cookies or referrer", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await screen.findByLabelText("Password");
    const init = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0][1];
    expect(init.credentials).toBe("omit");
    expect(init.referrerPolicy).toBe("no-referrer");
    expect(init.cache).toBe("no-store");
  });
});

describe("ExpertPortal: the page after sign-in", () => {
  it("shows the business, the expert, every section, review labels, and the approvals empty state", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    expect(screen.getByText("Acme Roofing")).toBeInTheDocument();
    for (const t of ["Your profile", "Credentials", "Memberships", "Profile links", "Permissions you've given", "Featured in", "Approvals"]) {
      expect(screen.getByText(t, { selector: "div,h1,h2,h3" })).toBeInTheDocument();
    }
    expect(screen.getByText("Nothing is waiting for your approval.")).toBeInTheDocument();
    expect(screen.getByText("Confirmed by Spearlance")).toBeInTheDocument();
    expect(screen.getAllByText("Awaiting review").length).toBeGreaterThan(0);
    expect(screen.getByText("Use your headshot")).toBeInTheDocument();
    expect(screen.getByText("Daily Gazette")).toBeInTheDocument();
    expect(screen.getByText(/private to you/)).toBeInTheDocument();
    expect(screen.getAllByText(/contact your Spearlance contact/).length).toBeGreaterThan(0);
    // permissions and features are read-only: no edit buttons there
    expect(screen.queryByRole("button", { name: /Edit Daily Gazette/ })).toBeNull();
  });

  it("saves the profile through update_profile with only the fields of the form", async () => {
    signedInHandlers();
    handlers.update_profile = (b) => ({ status: 200, body: { ok: true, profile: profile({ details: { ...profile().details, short_bio: (b.patch as { short_bio: string }).short_bio } }) } });
    render(<ExpertPortal />);
    await signIn();
    fireEvent.change(screen.getByLabelText(/Short bio/), { target: { value: "New bio" } });
    fireEvent.change(screen.getByLabelText(/Topics you can speak to/), { target: { value: "Roofing, Storms, " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Saved.");
    const c = calls.find((x) => x.action === "update_profile")!;
    expect((c.body.patch as Record<string, unknown>).short_bio).toBe("New bio");
    expect((c.body.patch as Record<string, unknown>).preferred_topics).toEqual(["Roofing", "Storms"]);
    expect(Object.keys(c.body.patch as object).sort()).toEqual(["availability_notes", "headshot_url", "long_bio", "preferred_topics", "role_title", "short_bio"]);
  });

  it("names the fields to fix when the server refuses, without repeating what was typed", async () => {
    signedInHandlers();
    handlers.update_profile = () => ({ status: 400, body: { error: "invalid", fields: ["headshot_url"] } });
    render(<ExpertPortal />);
    await signIn();
    fireEvent.change(screen.getByLabelText(/Headshot web address/), { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("headshot address");
  });

  it("adds a credential and shows it, using save_credential with no id", async () => {
    signedInHandlers();
    handlers.save_credential = () => ({
      status: 200,
      body: { ok: true, saved_id: "c2", profile: profile({ credentials: [...profile().credentials, { ...profile().credentials[0], id: "c2", credential_name: "Safety Award", review: "awaiting_review" }] }) },
    });
    render(<ExpertPortal />);
    await signIn();
    fireEvent.click(screen.getByRole("button", { name: "Add a credential" }));
    const form = screen.getByRole("form", { name: "Add a credential" });
    fireEvent.change(within(form).getByLabelText(/Name of the licence/), { target: { value: "Safety Award" } });
    fireEvent.change(within(form).getByLabelText("Who issued it"), { target: { value: "Industry Group" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await screen.findByText("Safety Award");
    const c = calls.find((x) => x.action === "save_credential")!;
    expect(c.body.id).toBeNull();
    expect((c.body.data as Record<string, unknown>).credential_name).toBe("Safety Award");
  });

  it("edits an existing membership by its id and offers 'Lapsed' instead of deleting", async () => {
    signedInHandlers();
    handlers.save_membership = () => ({ status: 200, body: { ok: true, saved_id: "m1", profile: profile() } });
    render(<ExpertPortal />);
    await signIn();
    expect(screen.queryByRole("button", { name: /delete|remove/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit Roofing Guild" }));
    const form = screen.getByRole("form", { name: "Edit membership" });
    expect(within(form).getByRole("option", { name: "Lapsed" })).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText(/Where it stands/), { target: { value: "lapsed" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((x) => x.action === "save_membership")).toBe(true));
    const c = calls.find((x) => x.action === "save_membership")!;
    expect(c.body.id).toBe("m1");
    expect((c.body.data as Record<string, unknown>).membership_status).toBe("lapsed");
  });

  it("only links http and https addresses", async () => {
    signedInHandlers(profile({ profile_links: [{ id: "p9", platform_name: "Odd", profile_type: "other", profile_url: "javascript:alert(1)", review: "awaiting_review" }] }));
    render(<ExpertPortal />);
    await signIn();
    expect(screen.getByText("Odd")).toBeInTheDocument();
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
    for (const a of Array.from(document.querySelectorAll("a"))) expect(a.getAttribute("rel")).toContain("noopener");
  });

  it("returns to the password page when the session has ended", async () => {
    signedInHandlers();
    handlers.update_profile = () => ({ status: 401, body: { error: "signin_required" } });
    render(<ExpertPortal />);
    await signIn();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Ann Expert" })).toBeNull();
  });

  it("shows the friendly page if the link is withdrawn while the page is open", async () => {
    signedInHandlers();
    handlers.update_profile = () => ({ status: 404, body: { error: "not_found" } });
    render(<ExpertPortal />);
    await signIn();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("This link is no longer active")).toBeInTheDocument();
  });

  it("signs out: ends the session on the server and asks for the password again", async () => {
    signedInHandlers();
    handlers.sign_out = () => ({ status: 200, body: { ok: true } });
    render(<ExpertPortal />);
    await signIn();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
    expect(calls.find((c) => c.action === "sign_out")!.headers["x-expert-session"]).toBe(SESSION);
  });
});

describe("ExpertPortal: the welcome flow", () => {
  const fresh = () => profile({ onboarding_submitted: false, credentials: [], memberships: [], profile_links: [] });

  it("starts with a guided welcome when onboarding has not been submitted, one step at a time, each skippable", async () => {
    signedInHandlers(fresh());
    render(<ExpertPortal />);
    await signIn();
    expect(screen.getByText("Welcome. Tell us about your expertise")).toBeInTheDocument();
    expect(screen.getByText(/Step 1 of 8: Your role and short bio/)).toBeInTheDocument();
    expect(screen.queryByText("Approvals")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(screen.getByText(/Step 2 of 8: Your longer bio/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText(/Step 1 of 8/)).toBeInTheDocument();
  });

  it("saves a step as it goes and moves on", async () => {
    signedInHandlers(fresh());
    handlers.update_profile = () => ({ status: 200, body: { ok: true, profile: fresh() } });
    render(<ExpertPortal />);
    await signIn();
    fireEvent.change(screen.getByLabelText(/Short bio/), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText(/Step 2 of 8/);
    expect(Object.keys(calls.find((c) => c.action === "update_profile")!.body.patch as object).sort()).toEqual(["role_title", "short_bio"]);
  });

  it("ends with Submit for review, which calls submit_onboarding and then shows the full page", async () => {
    signedInHandlers(fresh());
    handlers.submit_onboarding = () => ({ status: 200, body: { ok: true, profile: profile({ onboarding_submitted: true }) } });
    render(<ExpertPortal />);
    await signIn();
    for (let i = 0; i < 7; i++) fireEvent.click(screen.getByRole("button", { name: /Skip for now|Continue/ }));
    expect(screen.getByText(/Step 8 of 8/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
    await screen.findByText("Nothing is waiting for your approval.");
    expect(calls.some((c) => c.action === "submit_onboarding")).toBe(true);
  });

  it("lets the expert leave the guide for the full page", async () => {
    signedInHandlers(fresh());
    render(<ExpertPortal />);
    await signIn();
    fireEvent.click(screen.getByRole("button", { name: "Skip the guide and see my full page" }));
    expect(await screen.findByText("Nothing is waiting for your approval.")).toBeInTheDocument();
  });
});
