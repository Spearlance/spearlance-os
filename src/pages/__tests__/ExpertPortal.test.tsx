import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// The public page must never touch the app's Supabase client. If it (or anything it imports) does, this throws.
vi.mock("@/integrations/supabase/client", () => {
  throw new Error("the public expert page must not import the Supabase client");
});

// jsdom has no canvas, so the re-encoding step is replaced. The type and size checks stay the real ones.
vi.mock("@/lib/expertPortalImages", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/expertPortalImages")>();
  return {
    ...actual,
    prepareImage: vi.fn(async (file: File) => {
      if (!(actual.IMAGE_TYPES as readonly string[]).includes(file.type) || file.size > actual.IMAGE_MAX_BYTES) return actual.prepareImage(file);
      return { blob: new Blob(["re-encoded"], { type: "image/jpeg" }), mime: "image/jpeg", width: 800, height: 600 };
    }),
  };
});

import ExpertPortal from "../ExpertPortal";

const TOKEN = "T".repeat(43);
const SESSION = "S".repeat(43);

type Reply = { status: number; body: unknown };
const calls: { action: string; headers: Record<string, string>; body: Record<string, unknown>; url: string }[] = [];
const puts: { url: string; init: RequestInit }[] = [];
let putStatus = 200;
let handlers: Record<string, (body: Record<string, unknown>) => Reply> = {};

const image = (id: string, kind: "main" | "additional", over: Record<string, unknown> = {}) => ({
  id, kind, caption: null, alt_text: null, width: 800, height: 600, review: "awaiting_review",
  url: `https://storage.example.invalid/signed/${id}?token=x`, url_expires_at: "2099-01-01T00:00:00Z", ...over,
});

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
  images: [],
  approvals: [],
  ...over,
});

beforeEach(() => {
  calls.length = 0;
  puts.length = 0;
  putStatus = 200;
  handlers = {};
  window.location.hash = `#${TOKEN}`;
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === "PUT") {
      puts.push({ url, init });
      return { ok: putStatus >= 200 && putStatus < 300, status: putStatus, json: async () => ({}) } as Response;
    }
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
  handlers.list_pitches = () => ({ status: 200, body: { ok: true, pitches: [], waiting_count: 0 } });
};
async function signIn() {
  fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "a long enough password" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("heading", { name: "Ann Expert" });
}
const openTab = (name: RegExp | string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
const file = (name: string, type: string, size = 100) => new File([new Uint8Array(size)], name, { type });
const choose = (label: string, files: File[]) => fireEvent.change(screen.getByLabelText(label), { target: { files } });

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

  it("shows one plain message for a wrong password and a clear paused state after too many tries", async () => {
    handlers.check = () => ({ status: 200, body: { ok: true, state: "password_required" } });
    handlers.sign_in = () => ({ status: 401, body: { error: "invalid_credentials" } });
    render(<ExpertPortal />);
    fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "nope nope nope nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That did not work");
    handlers.sign_in = () => ({ status: 429, body: { error: "locked" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Sign-in is paused for 15 minutes"));
    expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled();
  });

  it("has a show and hide button on the password box", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    const box = await screen.findByLabelText("Password");
    expect(box).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(box).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(box).toHaveAttribute("type", "password");
  });

  it("says the password is asked for each visit", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    expect(await screen.findByText(/asked for your password each visit/)).toBeInTheDocument();
  });

  it("does not show the business name or any name before sign-in", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await screen.findByLabelText("Password");
    expect(screen.queryByText(/Acme Roofing|Ann Expert/)).toBeNull();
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

  it("keeps the chosen tab out of the address: the fragment still holds only the token and there is no query string", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    openTab(/^Photos/);
    await screen.findByText("No photos yet");
    expect(window.location.hash).toBe(`#${TOKEN}`);
    expect(window.location.search).toBe("");
  });
});

describe("ExpertPortal: the header and the tabs", () => {
  it("shows the expert's name, role, business and the private-page note with a sign out button", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    const header = screen.getAllByRole("banner")[0];
    expect(within(header).getByText("Acme Roofing")).toBeInTheDocument();
    expect(within(header).getByText("Owner")).toBeInTheDocument();
    expect(within(header).getByText(/Private page — only you and the Spearlance team can see this/)).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });

  it("shows initials when there is no main photo, and the main photo when there is one", async () => {
    signedInHandlers();
    const first = render(<ExpertPortal />);
    await signIn();
    expect(within(screen.getAllByRole("banner")[0]).getByText("AE")).toBeInTheDocument();
    expect(within(screen.getAllByRole("banner")[0]).queryByRole("img", { name: /Photo of Ann Expert/ })).toBeNull();
    first.unmount();
    signedInHandlers(profile({ images: [image("i1", "main", { alt_text: "Ann smiling" })] }));
    render(<ExpertPortal />);
    await signIn();
    expect(within(screen.getAllByRole("banner")[0]).getByRole("img", { name: "Ann smiling" })).toHaveAttribute("src", expect.stringContaining("signed/i1"));
  });

  it("has the seven tabs, opens on Overview, and switches content", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    const names = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(names).toEqual(["Overview", "Profile", "Photos", "Credentials", "Links & features", "Approvals", "Your knowledge"]);
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("data-state", "active");
    expect(screen.getByText("Your checklist")).toBeInTheDocument();
    openTab("Profile");
    expect(await screen.findByLabelText("Short bio")).toBeInTheDocument();
    openTab("Credentials");
    expect(await screen.findByText("Master Roofer")).toBeInTheDocument();
    expect(screen.getByText("Roofing Guild")).toBeInTheDocument();
    openTab(/^Links/);
    expect(await screen.findByText("LinkedIn")).toBeInTheDocument();
    expect(screen.getByText("Daily Gazette")).toBeInTheDocument();
  });

  it("has an Approvals tab that is an empty state when nothing is waiting", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    openTab("Approvals");
    expect(await screen.findByText("Nothing is waiting for your approval")).toBeInTheDocument();
    expect(screen.getByText("When we find an opportunity that fits your expertise, it will appear here for your approval.")).toBeInTheDocument();
  });

  it("shows the count of waiting approvals on the tab when there are some", async () => {
    signedInHandlers(profile({ approvals: [{}, {}] }));
    render(<ExpertPortal />);
    await signIn();
    expect(screen.getByRole("tab", { name: /Approvals/ })).toHaveTextContent("2 waiting");
  });
});

describe("ExpertPortal: the Overview tab", () => {
  it("shows what is done and what is missing, and each item jumps to its tab", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    const list = within(screen.getByText("Your checklist").closest("section")!);
    expect(list.getByText(/Role and short bio/).textContent).toContain("(done)");
    expect(list.getByText(/Main photo/).textContent).toContain("(not done yet)");
    expect(list.getByText(/Longer bio/).textContent).toContain("(not done yet)");
    fireEvent.click(list.getByRole("button", { name: /Add main photo/ }));
    expect(await screen.findByText("Add your main photo")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Profile" })).toHaveAttribute("data-state", "active");
  });

  it("offers a next step and counts progress", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    expect(screen.getByRole("img", { name: /of 7 steps done/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Next: main photo/ }));
    expect(await screen.findByText("Add your main photo")).toBeInTheDocument();
  });

  it("shows a waiting summary with an empty state, what Spearlance added, and what the expert has agreed to", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    expect(screen.getByText("Waiting for you")).toBeInTheDocument();
    expect(screen.getByText("When we find an opportunity that fits your expertise, you will see it here.")).toBeInTheDocument();
    expect(screen.getByText("What Spearlance has added for you")).toBeInTheDocument();
    expect(screen.getByText("Daily Gazette")).toBeInTheDocument();
    expect(screen.getByText("What you've agreed to")).toBeInTheDocument();
    expect(screen.getByText("Use your headshot")).toBeInTheDocument();
  });
});

describe("ExpertPortal: the Profile tab", () => {
  it("saves the profile through update_profile with only the fields of the form, topics as chips, and shows Saved", async () => {
    signedInHandlers();
    handlers.update_profile = (b) => ({ status: 200, body: { ok: true, profile: profile({ details: { ...profile().details, short_bio: (b.patch as { short_bio: string }).short_bio } }) } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Profile");
    fireEvent.change(await screen.findByLabelText("Short bio"), { target: { value: "New bio" } });
    expect(screen.getByText(/7 \/ 600/)).toBeInTheDocument();
    const topics = screen.getByLabelText("Topics you can speak to");
    fireEvent.change(topics, { target: { value: "Storms" } });
    fireEvent.keyDown(topics, { key: "Enter" });
    expect(screen.getByRole("button", { name: "Remove topic Storms" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Saved");
    const c = calls.find((x) => x.action === "update_profile")!;
    expect((c.body.patch as Record<string, unknown>).short_bio).toBe("New bio");
    expect((c.body.patch as Record<string, unknown>).preferred_topics).toEqual(["Roofing", "Storms"]);
    expect(Object.keys(c.body.patch as object).sort()).toEqual(["availability_notes", "headshot_url", "long_bio", "preferred_topics", "role_title", "short_bio"]);
  });

  it("removes a topic chip", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    openTab("Profile");
    fireEvent.click(await screen.findByRole("button", { name: "Remove topic Roofing" }));
    expect(screen.queryByRole("button", { name: "Remove topic Roofing" })).toBeNull();
  });

  it("keeps the photo link behind 'Or paste a link instead' and names the field when the server refuses it", async () => {
    signedInHandlers();
    handlers.update_profile = () => ({ status: 400, body: { error: "invalid", fields: ["headshot_url"] } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Profile");
    expect(await screen.findByText("Or paste a link instead")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Photo link", { selector: "input" }), { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("photo link");
  });

  it("returns to the password page when the session has ended", async () => {
    signedInHandlers();
    handlers.update_profile = () => ({ status: 401, body: { error: "signin_required" } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Profile");
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Ann Expert" })).toBeNull();
  });

  it("shows the friendly page if the link is withdrawn while the page is open", async () => {
    signedInHandlers();
    handlers.update_profile = () => ({ status: 404, body: { error: "not_found" } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Profile");
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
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

describe("ExpertPortal: the main photo", () => {
  it("shows the uploader empty, then uploads: begin, then the file straight to the signed address, then confirm", async () => {
    signedInHandlers();
    handlers.begin_image_upload = (b) => ({ status: 200, body: { ok: true, image_id: "new1", upload_url: "https://storage.example.invalid/upload/sign/x?token=one-time", max_bytes: 10485760, echo: b.image_kind } });
    handlers.confirm_image_upload = () => ({ status: 200, body: { ok: true, profile: profile({ images: [image("new1", "main")] }) } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Profile");
    expect(await screen.findByRole("button", { name: "Choose a photo" })).toBeInTheDocument();
    choose("Photo file", [file("me.jpg", "image/jpeg")]);
    expect(await screen.findByText(/Photo saved/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Replace photo" })).toBeInTheDocument();
    const begin = calls.find((c) => c.action === "begin_image_upload")!;
    expect(begin.body).toEqual({ action: "begin_image_upload", mime_type: "image/jpeg", size_bytes: 10, image_kind: "main" });
    expect(puts).toHaveLength(1);
    expect(puts[0].url).toBe("https://storage.example.invalid/upload/sign/x?token=one-time");
    // The browser upload carries no link token, no session and no cookies.
    const headers = puts[0].init.headers as Record<string, string>;
    expect(headers).toEqual({ "Content-Type": "image/jpeg" });
    expect(puts[0].init.credentials).toBe("omit");
    expect(puts[0].init.referrerPolicy).toBe("no-referrer");
    expect(calls.find((c) => c.action === "confirm_image_upload")!.body).toEqual({ action: "confirm_image_upload", image_id: "new1", width: 800, height: 600 });
    // order: begin, put, confirm
    expect(calls.map((c) => c.action).filter((a) => a.includes("image"))).toEqual(["begin_image_upload", "confirm_image_upload"]);
  });

  it("refuses a file type that is not JPG, PNG or WebP, and a file over 10 MB, with a clear message and no request", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    openTab("Profile");
    await screen.findByRole("button", { name: "Choose a photo" });
    choose("Photo file", [file("cat.gif", "image/gif")]);
    expect(await screen.findByRole("alert")).toHaveTextContent("Please choose a JPG, PNG or WebP photo.");
    choose("Photo file", [file("huge.jpg", "image/jpeg", 10 * 1024 * 1024 + 1)]);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("larger than 10 MB"));
    expect(calls.some((c) => c.action === "begin_image_upload")).toBe(false);
    expect(puts).toHaveLength(0);
  });

  it("says so when the upload itself fails, and retires the pending upload", async () => {
    signedInHandlers();
    putStatus = 500;
    handlers.begin_image_upload = () => ({ status: 200, body: { ok: true, image_id: "new2", upload_url: "https://storage.example.invalid/u?token=1" } });
    handlers.remove_image = () => ({ status: 200, body: { ok: true, profile: profile() } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Profile");
    await screen.findByRole("button", { name: "Choose a photo" });
    choose("Photo file", [file("me.png", "image/png")]);
    expect(await screen.findByRole("alert")).toHaveTextContent("didn't upload");
    expect(calls.find((c) => c.action === "remove_image")!.body.image_id).toBe("new2");
    expect(calls.some((c) => c.action === "confirm_image_upload")).toBe(false);
  });

  it("shows the server's refusal of a file (wrong magic bytes) in plain words", async () => {
    signedInHandlers();
    handlers.begin_image_upload = () => ({ status: 200, body: { ok: true, image_id: "new3", upload_url: "https://storage.example.invalid/u?token=2" } });
    handlers.confirm_image_upload = () => ({ status: 400, body: { error: "invalid", fields: ["file"] } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Profile");
    await screen.findByRole("button", { name: "Choose a photo" });
    choose("Photo file", [file("fake.jpg", "image/jpeg")]);
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be used");
  });

  it("replaces and removes the main photo", async () => {
    signedInHandlers(profile({ images: [image("m1", "main")] }));
    handlers.remove_image = () => ({ status: 200, body: { ok: true, profile: profile() } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Profile");
    expect(await screen.findByText("Your main photo")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove it" }));
    await screen.findByText("Add your main photo");
    expect(calls.find((c) => c.action === "remove_image")!.body).toEqual({ action: "remove_image", image_id: "m1" });
  });
});

describe("ExpertPortal: the Photos tab", () => {
  it("shows an empty state when there are no photos", async () => {
    signedInHandlers();
    render(<ExpertPortal />);
    await signIn();
    openTab("Photos");
    expect(await screen.findByText("No photos yet")).toBeInTheDocument();
    expect(screen.getByText(/0 of 20 photos/)).toBeInTheDocument();
  });

  it("shows the gallery with the main photo labelled, captions and review status", async () => {
    signedInHandlers(profile({ images: [image("m1", "main", { caption: "At work" }), image("a1", "additional", { review: "confirmed", caption: "The crew" })] }));
    render(<ExpertPortal />);
    await signIn();
    openTab("Photos");
    const grid = await screen.findByRole("list", { name: "Your photos" });
    expect(within(grid).getByText("Main photo")).toBeInTheDocument();
    expect(within(grid).getByText("At work")).toBeInTheDocument();
    expect(within(grid).getByText("Confirmed by Spearlance")).toBeInTheDocument();
    expect(within(grid).getByText("Awaiting review")).toBeInTheDocument();
    expect(screen.getByText(/2 of 20 photos/)).toBeInTheDocument();
  });

  it("uploads several photos in turn as additional photos", async () => {
    signedInHandlers();
    let n = 0;
    handlers.begin_image_upload = () => ({ status: 200, body: { ok: true, image_id: `g${++n}`, upload_url: `https://storage.example.invalid/u${n}?token=t` } });
    handlers.confirm_image_upload = (b) => ({ status: 200, body: { ok: true, profile: profile({ images: Array.from({ length: n }, (_, i) => image(`g${i + 1}`, "additional")) }) } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Photos");
    await screen.findByText("No photos yet");
    choose("Photo files", [file("one.jpg", "image/jpeg"), file("two.png", "image/png"), file("bad.gif", "image/gif")]);
    await waitFor(() => expect(screen.getAllByText("Added")).toHaveLength(2));
    expect(screen.getByRole("alert")).toHaveTextContent("Please choose a JPG, PNG or WebP photo.");
    expect(calls.filter((c) => c.action === "begin_image_upload").map((c) => c.body.image_kind)).toEqual(["additional", "additional"]);
    expect(puts).toHaveLength(2);
  });

  it("edits the caption and description of a photo", async () => {
    signedInHandlers(profile({ images: [image("m1", "main"), image("a1", "additional")] }));
    handlers.update_image = () => ({ status: 200, body: { ok: true, profile: profile({ images: [image("m1", "main"), image("a1", "additional", { caption: "On site" })] }) } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Photos");
    const edits = await screen.findAllByRole("button", { name: /Edit details for/ });
    fireEvent.click(edits[1]);
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Caption"), { target: { value: "  On site  " } });
    fireEvent.change(within(dialog).getByLabelText("Describe the photo"), { target: { value: "A roofer" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.find((c) => c.action === "update_image")!.body).toEqual({ action: "update_image", image_id: "a1", caption: "On site", alt_text: "A roofer" });
    expect(screen.getByText("On site")).toBeInTheDocument();
  });

  it("makes a photo the main photo, and does not offer it for the photo that already is", async () => {
    signedInHandlers(profile({ images: [image("m1", "main"), image("a1", "additional")] }));
    handlers.update_image = () => ({ status: 200, body: { ok: true, profile: profile({ images: [image("a1", "main"), image("m1", "additional")] }) } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Photos");
    const edits = await screen.findAllByRole("button", { name: /Edit details for/ });
    fireEvent.click(edits[0]);
    expect(within(await screen.findByRole("dialog")).queryByRole("button", { name: "Make main photo" })).toBeNull();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getAllByRole("button", { name: /Edit details for/ })[1]);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Make main photo" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.find((c) => c.action === "update_image")!.body).toEqual({ action: "update_image", image_id: "a1", make_main: true });
  });

  it("removes a photo after asking", async () => {
    signedInHandlers(profile({ images: [image("m1", "main"), image("a1", "additional")] }));
    handlers.remove_image = () => ({ status: 200, body: { ok: true, profile: profile({ images: [image("m1", "main")] }) } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Photos");
    fireEvent.click((await screen.findAllByRole("button", { name: /Edit details for/ }))[1]);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove photo" }));
    expect(calls.some((c) => c.action === "remove_image")).toBe(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, remove it" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.find((c) => c.action === "remove_image")!.body.image_id).toBe("a1");
  });

  it("stops at 20 photos with a clear message", async () => {
    signedInHandlers(profile({ images: Array.from({ length: 20 }, (_, i) => image(`x${i}`, i === 0 ? "main" : "additional")) }));
    render(<ExpertPortal />);
    await signIn();
    openTab("Photos");
    expect(await screen.findByText(/20 of 20 photos/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add photos" })).toBeDisabled();
  });
});

describe("ExpertPortal: credentials, memberships, links and features", () => {
  it("adds a credential in a dialog, using save_credential with no id", async () => {
    signedInHandlers();
    handlers.save_credential = () => ({
      status: 200,
      body: { ok: true, saved_id: "c2", profile: profile({ credentials: [...profile().credentials, { ...profile().credentials[0], id: "c2", credential_name: "Safety Award", review: "awaiting_review" }] }) },
    });
    render(<ExpertPortal />);
    await signIn();
    openTab("Credentials");
    fireEvent.click(await screen.findByRole("button", { name: "Add a credential" }));
    const form = await screen.findByRole("form", { name: "Add a credential" });
    fireEvent.change(within(form).getByLabelText(/Name of the licence/), { target: { value: "Safety Award" } });
    fireEvent.change(within(form).getByLabelText("Who issued it"), { target: { value: "Industry Group" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await screen.findByText("Safety Award");
    const c = calls.find((x) => x.action === "save_credential")!;
    expect(c.body.id).toBeNull();
    expect((c.body.data as Record<string, unknown>).credential_name).toBe("Safety Award");
  });

  it("shows status labels on cards and an empty state when there are none", async () => {
    signedInHandlers(profile({ memberships: [] }));
    render(<ExpertPortal />);
    await signIn();
    openTab("Credentials");
    expect(await screen.findByText("Confirmed by Spearlance")).toBeInTheDocument();
    expect(screen.getByText("No memberships yet")).toBeInTheDocument();
  });

  it("edits an existing membership by its id and offers 'Lapsed' instead of deleting", async () => {
    signedInHandlers();
    handlers.save_membership = () => ({ status: 200, body: { ok: true, saved_id: "m1", profile: profile() } });
    render(<ExpertPortal />);
    await signIn();
    openTab("Credentials");
    expect(screen.queryByRole("button", { name: /delete/i })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Roofing Guild" }));
    const form = await screen.findByRole("form", { name: "Edit membership" });
    expect(within(form).getByRole("option", { name: "Lapsed" })).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText(/Where it stands/), { target: { value: "lapsed" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((x) => x.action === "save_membership")).toBe(true));
    const c = calls.find((x) => x.action === "save_membership")!;
    expect(c.body.id).toBe("m1");
    expect((c.body.data as Record<string, unknown>).membership_status).toBe("lapsed");
  });

  it("adds a profile link and lists the read-only 'Featured in' items", async () => {
    signedInHandlers();
    handlers.save_profile_url = () => ({ status: 200, body: { ok: true, saved_id: "p2", profile: profile() } });
    render(<ExpertPortal />);
    await signIn();
    openTab(/^Links/);
    expect(await screen.findByText("Featured in")).toBeInTheDocument();
    expect(screen.getByText("Daily Gazette")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit Daily Gazette/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add a profile link" }));
    const form = await screen.findByRole("form", { name: "Add a profile link" });
    fireEvent.change(within(form).getByLabelText("Where is it"), { target: { value: "Company page" } });
    fireEvent.change(within(form).getByLabelText("Web address"), { target: { value: "https://example.invalid/ann" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((x) => x.action === "save_profile_url")).toBe(true));
    expect((calls.find((x) => x.action === "save_profile_url")!.body.data as Record<string, unknown>).platform_name).toBe("Company page");
  });

  it("only links http and https addresses", async () => {
    signedInHandlers(profile({ profile_links: [{ id: "p9", platform_name: "Odd", profile_type: "other", profile_url: "javascript:alert(1)", review: "awaiting_review" }] }));
    render(<ExpertPortal />);
    await signIn();
    openTab(/^Links/);
    expect(await screen.findByText("Odd")).toBeInTheDocument();
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
    for (const a of Array.from(document.querySelectorAll("a"))) expect(a.getAttribute("rel")).toContain("noopener");
  });

  it("shows empty states for features and links", async () => {
    signedInHandlers(profile({ media_features: [], profile_links: [] }));
    render(<ExpertPortal />);
    await signIn();
    openTab(/^Links/);
    expect(await screen.findByText("No profile links yet")).toBeInTheDocument();
    expect(screen.getByText("Nothing here yet")).toBeInTheDocument();
  });
});

describe("ExpertPortal: the welcome flow", () => {
  const fresh = () => profile({ onboarding_submitted: false, credentials: [], memberships: [], profile_links: [] });

  it("starts with a guided welcome when onboarding has not been submitted, one step at a time, each skippable", async () => {
    signedInHandlers(fresh());
    render(<ExpertPortal />);
    await signIn();
    expect(screen.getByText("Welcome. Let's set up your page")).toBeInTheDocument();
    expect(screen.getByText(/Step 1 of 8: Your role and short bio/)).toBeInTheDocument();
    expect(screen.queryByRole("tab")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(screen.getByText(/Step 2 of 8: Your photo/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose a photo" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText(/Step 1 of 8/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  });

  it("uses the same forms as the tabs: saves a step as it goes and moves on", async () => {
    signedInHandlers(fresh());
    handlers.update_profile = () => ({ status: 200, body: { ok: true, profile: fresh() } });
    render(<ExpertPortal />);
    await signIn();
    fireEvent.change(screen.getByLabelText("Short bio"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await screen.findByText(/Step 2 of 8/);
    expect(Object.keys(calls.find((c) => c.action === "update_profile")!.body.patch as object).sort()).toEqual(["role_title", "short_bio"]);
  });

  it("has a photo step that uploads through the same uploader and then continues", async () => {
    signedInHandlers(fresh());
    handlers.begin_image_upload = () => ({ status: 200, body: { ok: true, image_id: "w1", upload_url: "https://storage.example.invalid/w?token=1" } });
    handlers.confirm_image_upload = () => ({ status: 200, body: { ok: true, profile: { ...fresh(), images: [image("w1", "main")] } } });
    render(<ExpertPortal />);
    await signIn();
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    choose("Photo file", [file("me.jpg", "image/jpeg")]);
    await screen.findByText(/Photo saved/);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/Step 3 of 8: Your longer bio/)).toBeInTheDocument();
  });

  it("ends with Submit for review, which calls submit_onboarding and then shows the full page", async () => {
    signedInHandlers(fresh());
    handlers.submit_onboarding = () => ({ status: 200, body: { ok: true, profile: profile({ onboarding_submitted: true }) } });
    render(<ExpertPortal />);
    await signIn();
    for (let i = 0; i < 7; i++) fireEvent.click(screen.getByRole("button", { name: /Skip for now|^Continue$/ }));
    expect(screen.getByText(/Step 8 of 8/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
    await screen.findByRole("tab", { name: "Overview" });
    expect(calls.some((c) => c.action === "submit_onboarding")).toBe(true);
  });

  it("lets the expert leave the guide for the full page", async () => {
    signedInHandlers(fresh());
    render(<ExpertPortal />);
    await signIn();
    fireEvent.click(screen.getByRole("button", { name: "Skip the guide and see my full page" }));
    expect(await screen.findByRole("tab", { name: "Overview" })).toBeInTheDocument();
  });
});
