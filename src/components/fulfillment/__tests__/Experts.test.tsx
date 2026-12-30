import type { ReactElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

type Reply = { data: unknown; error: unknown };
type Input = Record<string, unknown>;

const api = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  handlers: {} as Record<string, (input: Record<string, unknown>) => { data: unknown; error: unknown }>,
  calls: [] as { operation: string; input: Record<string, unknown> }[],
  overview: { data: null as unknown, error: null as unknown },
  toastSuccess: vi.fn(),
  flag: { on: true },
  role: { value: "admin" as string | null },
}));

vi.mock("sonner", () => ({ toast: { success: api.toastSuccess, error: vi.fn() } }));
vi.mock("@/contexts/FeatureFlagContext", () => ({ useOptionalFeatureFlag: () => api.flag.on }));
vi.mock("@/hooks/useUserRole", () => ({ useUserRole: () => ({ role: api.role.value }) }));
vi.mock("@/hooks/useAuthorityMap", () => ({ useAuthorityMap: vi.fn() }));
vi.mock("@/hooks/useLinkedTasks", () => ({ useLinkedTasks: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    const filters: Record<string, unknown> = {};
    const rows = () =>
      (api.tables[table] ?? []).filter((row) => Object.entries(filters).every(([column, value]) => row[column] === value));
    const chain = {
      select: () => chain,
      order: () => chain,
      range: () => chain,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return chain;
      },
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (result: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({ data: rows(), error: null }).then(resolve, reject),
    };
    return chain;
  };
  const invoke = async (name: string, options: { body: { operation: string; input: Record<string, unknown> } }) => {
    if (name !== "fulfillment-api") throw new Error(`unexpected function ${name}`);
    const { operation, input } = options.body;
    api.calls.push({ operation, input });
    const handler = api.handlers[operation];
    if (!handler) throw new Error(`no handler for ${operation}`);
    return handler(input);
  };
  const rpc = (name: string) => {
    if (name === "fulfillment_expert_overview") return Promise.resolve(api.overview);
    return Promise.resolve({ data: null, error: null });
  };
  return { supabase: { from: (table: string) => builder(table), rpc, functions: { invoke } } };
});

import { useAuthorityMap } from "@/hooks/useAuthorityMap";
import { useLinkedTasks } from "@/hooks/useLinkedTasks";
import { parseAuthorityGraph, type AuthorityMapRaw, type CredentialRow, type EntityRow, type MediaFeatureRow, type MembershipRow } from "@/lib/fulfillment/authority";
import { NOTHING_TO_SAVE } from "../shared/edit/EditDialog";
import { EditScopeValue } from "../shared/edit/EditScope";
import { parseExpertOverview, type ExpertPermissionRow, type ExpertRecord } from "@/lib/fulfillment/experts";
import { BusinessAuthorityMap } from "../authority/BusinessAuthorityMap";
import {
  CredentialForm,
  ExpertDetailsForm,
  ExpertServicesForm,
  MediaFeatureEditForm,
  MediaFeatureForm,
  MembershipForm,
  PermissionForm,
  RevokePermissionForm,
} from "../authority/experts/ExpertForms";
import { ExpertPanel } from "../authority/experts/ExpertPanel";
import { ExpertsView } from "../authority/experts/ExpertsView";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const CLIENT = "c1";
const VERSION = "2026-12-01T10:00:00.123456+00:00";
const ok = (data: unknown = {}): Reply => ({ data: { ok: true, data }, error: null });
const refused = (code: string, message: string): Reply => ({
  data: null,
  error: {
    name: "FunctionsHttpError",
    message: "Edge Function returned a non-2xx status code",
    context: { json: async () => ({ ok: false, error: { code, message } }) },
  },
});

function show(ui: ReactElement, canEdit = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <EditScopeValue value={{ clientId: CLIENT, canEdit }}>{ui}</EditScopeValue>
    </QueryClientProvider>,
  );
}
/** For the screen that provides its own edit scope. */
function showScreen(ui: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const tick = (name: string | RegExp) => fireEvent.click(screen.getByRole("checkbox", { name }));
const calls = (operation: string) => api.calls.filter((c) => c.operation === operation).map((c) => c.input);
async function sent(operation: string): Promise<Input> {
  await waitFor(() => expect(calls(operation)).toHaveLength(1));
  return calls(operation)[0];
}
const noop = () => undefined;
/** Radix tabs switch on mouse down. */
const openTab = (name: string | RegExp) => {
  const tab = screen.getAllByRole("tab", { name }).at(-1) as HTMLElement;
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
};

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const provenance = {
  client_id: CLIENT,
  data_source: "test",
  source_url: null,
  first_discovered_on: "2026-11-01",
  last_verified_at: null,
  record_key: null,
  created_by: null,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: VERSION,
  verified_by: null,
};

const ENTITY = {
  ...provenance,
  id: "e2",
  entity_type: "expert",
  name: "Alex Example",
  role_title: "Master roofer",
  description: null,
  is_primary: false,
  status: "active",
  verification_status: "verified",
  first_discovered_on: "2026-11-01",
};
const BUSINESS = { ...ENTITY, id: "e1", entity_type: "business", name: "Demo Construction Co", role_title: null, is_primary: true } as EntityRow;
const SAM = { ...ENTITY, id: "e3", name: "Sam Sample", role_title: null, verification_status: "needs_review" };

const DETAILS = {
  ...provenance,
  id: "d1",
  entity_id: "e2",
  onboarding_stage: "ready",
  short_bio: "Alex replaces roofs.",
  long_bio: "A longer story about Alex.",
  headshot_url: "https://photos.invalid/alex.jpg",
  client_contact_id: "ct1",
  client_contact_name: "Alex Example",
  preferred_topics: ["Roofing", "Storm damage"],
  availability_notes: "Mornings",
  verification_status: "needs_review",
};

const CREDENTIAL = {
  ...provenance,
  id: "cr1",
  entity_id: "e2",
  credential_name: "Master Roofer Licence",
  credential_type: "licence",
  issuer: "State Roofing Board",
  credential_id: "MR-1",
  credential_status: "active",
  issued_date: "2020-03-01",
  expiry_date: "2028-03-31",
  evidence_url: "https://lookup.invalid/mr-1",
  verification_status: "verified",
} as CredentialRow;
const MEMBERSHIP = {
  ...provenance,
  id: "mem1",
  entity_id: "e2",
  organization: "Concord Guild",
  relationship_type: "member",
  membership_status: "active",
  verification_status: "needs_review",
} as MembershipRow;
const MEDIA = {
  ...provenance,
  id: "mf1",
  entity_id: "e2",
  publication: "Concord Daily",
  feature_url: "https://daily.invalid/alex",
  coverage_type: "expert_quote",
  mentioned_entity: "Alex Example",
  published_date: "2026-11-02",
  verification_status: "needs_review",
  service_ids: ["s1"],
};

const permission = (id: string, type: string, extra: Record<string, unknown>): ExpertPermissionRow =>
  ({
    ...provenance,
    id,
    entity_id: "e2",
    permission_type: type,
    scope_note: null,
    status: "granted",
    granted_on: "2026-11-01",
    expires_on: null,
    evidence_type: "signed_form",
    evidence_url: null,
    recorded_by: null,
    revoked_at: null,
    revoked_by: null,
    revoked_reason: null,
    is_active: true,
    is_expired: false,
    ...extra,
  }) as ExpertPermissionRow;

const PERMISSIONS = [
  permission("pm1", "name_and_likeness", { scope_note: "Website only", evidence_url: "https://forms.invalid/signed" }),
  permission("pm2", "headshot_use", { is_active: false, is_expired: true, expires_on: "2026-06-01" }),
  permission("pm3", "ghostwritten_byline", { status: "revoked", is_active: false, revoked_at: "2026-12-01T10:00:00Z", revoked_reason: "Wants approval first" }),
];

const IMAGE_MAIN = {
  ...provenance,
  id: "im1",
  entity_id: "e2",
  image_kind: "main",
  caption: "Alex on a roof",
  alt_text: "Alex in a hard hat",
  mime_type: "image/jpeg",
  size_bytes: 52000,
  width: 1200,
  height: 900,
  status: "active",
  sort_order: 1,
  uploaded_by_kind: "expert",
  verification_status: "self_reported",
  url: "https://storage.invalid/signed/im1?token=a",
  url_expires_at: "2099-01-01T00:00:00Z",
};
const IMAGE_EXTRA = { ...IMAGE_MAIN, id: "im2", image_kind: "additional", caption: null, alt_text: null, verification_status: "verified", url: null };

const RAW_ALEX = {
  entity: ENTITY,
  details: DETAILS,
  profiles: [{ ...provenance, id: "pr1", entity_id: "e2", platform_name: "LinkedIn", profile_type: "professional", profile_url: "https://linkedin.invalid/alex", sameas_eligibility: "eligible", verification_status: "needs_review" }],
  credentials: [CREDENTIAL],
  memberships: [MEMBERSHIP],
  permissions: PERMISSIONS,
  services: [{ id: "s1", name: "Roofing" }],
  media_features: [MEDIA],
  images: [IMAGE_MAIN, IMAGE_EXTRA],
  counts: { profiles: 1, credentials: 1, memberships: 1, media_features: 1, permissions: 3, permissions_active: 1, services: 1, images: 2 },
};
const RAW_SAM = {
  entity: SAM,
  details: null,
  profiles: [],
  credentials: [],
  memberships: [],
  permissions: [],
  services: [],
  media_features: [],
  counts: { profiles: 0, credentials: 0, memberships: 0, media_features: 0, permissions: 0, permissions_active: 0, services: 0, images: 0 },
};
const OVERVIEW = { as_of: "2026-12-10", experts: [RAW_ALEX, RAW_SAM] };
const [ALEX_RECORD] = parseExpertOverview(OVERVIEW).experts as ExpertRecord[];

beforeEach(() => {
  api.calls.length = 0;
  api.handlers = {};
  api.toastSuccess.mockClear();
  api.flag.on = true;
  api.role.value = "admin";
  api.overview = { data: OVERVIEW, error: null };
  api.tables = {
    services: [
      { id: "s1", client_id: CLIENT, name: "Roofing" },
      { id: "s2", client_id: CLIENT, name: "Siding" },
    ],
    service_areas: [],
    website_pages: [],
    media_feature_services: [{ client_id: CLIENT, media_feature_id: "mf1", service_id: "s1" }],
  };
});

/* ------------------------------------------------------------------ */
/* The Experts view                                                    */
/* ------------------------------------------------------------------ */

describe("Experts view", () => {
  it("lists the experts with stage, counts and verification", async () => {
    show(<ExpertsView clientId={CLIENT} />);
    expect(await screen.findByRole("button", { name: "Alex Example" })).toBeInTheDocument();
    const alex = screen.getByRole("button", { name: "Alex Example" }).closest("tr") as HTMLElement;
    expect(within(alex).getByText("Master roofer")).toBeInTheDocument();
    expect(within(alex).getByText("Ready")).toBeInTheDocument();
    expect(within(alex).getAllByText("1").length).toBeGreaterThanOrEqual(3);
    expect(within(alex).getByText("Needs review")).toBeInTheDocument();
    const sam = screen.getByRole("button", { name: "Sam Sample" }).closest("tr") as HTMLElement;
    expect(within(sam).getByText("No details yet")).toBeInTheDocument();
    expect(within(sam).getByText("Needs review")).toBeInTheDocument();
  });

  it("shows the headings of the columns the brief asks for", async () => {
    show(<ExpertsView clientId={CLIENT} />);
    await screen.findByRole("button", { name: "Alex Example" });
    for (const heading of ["Name", "Role", "Onboarding stage", "Credentials", "Permissions in force", "Media features", "Verification"]) {
      expect(screen.getByRole("columnheader", { name: new RegExp(heading) })).toBeInTheDocument();
    }
  });

  it("says so when there are no experts", async () => {
    api.overview = { data: { experts: [], as_of: "2026-12-10" }, error: null };
    show(<ExpertsView clientId={CLIENT} />);
    expect(await screen.findByText("No experts have been recorded for this client yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add expert" })).toBeInTheDocument();
  });

  it("hides Add expert from a read-only viewer", async () => {
    show(<ExpertsView clientId={CLIENT} />, false);
    await screen.findByRole("button", { name: "Alex Example" });
    expect(screen.queryByRole("button", { name: "Add expert" })).not.toBeInTheDocument();
  });

  it("shows an error card, and loads again on retry", async () => {
    api.overview = { data: null, error: { message: "boom" } };
    show(<ExpertsView clientId={CLIENT} />);
    expect(await screen.findByText("The experts could not be loaded.")).toBeInTheDocument();
    api.overview = { data: OVERVIEW, error: null };
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Alex Example" })).toBeInTheDocument();
  });

  it("opens an expert's page and shows every section", async () => {
    show(<ExpertsView clientId={CLIENT} />);
    fireEvent.click(await screen.findByRole("button", { name: "Alex Example" }));
    const panel = screen.getByRole("complementary", { name: "Expert details" });
    const tabs = within(panel).getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual(["Profile", "Credentials & memberships", "Permissions", "Media & photos", "Interviews", "Knowledge", "Pitches", "Approvals link"]);
    const sections: [string, string[]][] = [
      ["Profile", ["Profile and bio", "Profiles (1)", "Services (1)"]],
      ["Credentials & memberships", ["Credentials (1)", "Memberships (1)"]],
      ["Permissions", ["Permissions (1 in force of 3)"]],
      ["Media & photos", ["Media features (1)"]],
    ];
    for (const [tab, names] of sections) {
      openTab(tab);
      for (const section of names) expect(within(panel).getByRole("region", { name: section })).toBeInTheDocument();
    }
    openTab("Profile");
    expect(within(panel).getByText("Alex replaces roofs.")).toBeInTheDocument();
    expect(within(panel).getByText("Roofing, Storm damage")).toBeInTheDocument();
    openTab("Credentials & memberships");
    expect(within(panel).getByText("Concord Guild")).toBeInTheDocument();
    openTab("Media & photos");
    expect(within(panel).getByText("Concord Daily")).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* The expert's page                                                   */
/* ------------------------------------------------------------------ */

describe("Expert panel: photos", () => {
  it("shows the photos the expert uploaded, main first, with signed previews, captions and verification", () => {
    show(<ExpertPanel expert={ALEX_RECORD} onClose={noop} />);
    openTab("Media & photos");
    const photos = screen.getByRole("region", { name: "Photos (2)" });
    const items = within(photos).getAllByRole("listitem");
    expect(within(items[0]).getByText("Main photo")).toBeInTheDocument();
    expect(within(items[0]).getByText("Alex on a roof")).toBeInTheDocument();
    expect(within(items[0]).getByRole("img", { name: "Alex in a hard hat" })).toHaveAttribute("src", "https://storage.invalid/signed/im1?token=a");
    expect(within(items[1]).getByText("Additional photo")).toBeInTheDocument();
    expect(within(items[1]).getByText("Preview not available")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/storage_path|expert-media/);
  });

  it("has no upload control: photos come from the expert", () => {
    show(<ExpertPanel expert={ALEX_RECORD} onClose={noop} />);
    openTab("Media & photos");
    const photos = screen.getByRole("region", { name: "Photos (2)" });
    expect(photos.querySelector('input[type="file"]')).toBeNull();
    expect(within(photos).queryByRole("button", { name: /upload|add photo/i })).toBeNull();
  });

  it("removes a photo after a confirmation, through remove_expert_image", async () => {
    api.handlers.remove_expert_image = () => ok({ image_id: "im1", removed: true });
    show(<ExpertPanel expert={ALEX_RECORD} onClose={noop} />);
    openTab("Media & photos");
    fireEvent.click(screen.getByRole("button", { name: /Remove photo Alex on a roof/ }));
    expect(calls("remove_expert_image")).toHaveLength(0);
    expect(await screen.findByText("Remove this photo?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(await sent("remove_expert_image")).toEqual({ client_id: CLIENT, image_id: "im1" });
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Photo removed."));
  });

  it("offers no Remove to a read-only viewer, and says so plainly when there are no photos", () => {
    show(<ExpertPanel expert={ALEX_RECORD} onClose={noop} />, false);
    openTab("Media & photos");
    expect(screen.queryByRole("button", { name: /Remove photo/ })).toBeNull();
    const [, sam] = parseExpertOverview(OVERVIEW).experts;
    show(<ExpertPanel expert={sam} onClose={noop} />);
    openTab("Media & photos");
    expect(screen.getByText("This expert has not uploaded any photos.")).toBeInTheDocument();
  });
});

describe("Expert panel", () => {
  it("shows each permission as in force, expired or revoked, with its evidence", () => {
    show(<ExpertPanel expert={ALEX_RECORD} onClose={noop} />);
    openTab("Permissions");
    const permissions = screen.getByRole("region", { name: /^Permissions/ });
    const items = within(permissions).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByText("Use of name and likeness")).toBeInTheDocument();
    expect(within(items[0]).getByText("In force")).toBeInTheDocument();
    expect(within(items[0]).getByText("Website only")).toBeInTheDocument();
    expect(within(items[0]).getByRole("link", { name: /Evidence/ })).toHaveAttribute("href", "https://forms.invalid/signed");
    expect(within(items[1]).getByText("Expired")).toBeInTheDocument();
    expect(within(items[1]).getByText(/ends 2026-06-01/)).toBeInTheDocument();
    expect(within(items[2]).getByText("Revoked")).toBeInTheDocument();
    expect(within(items[2]).getByText(/Wants approval first/)).toBeInTheDocument();
  });

  it("offers Revoke only on a permission that is not already revoked", () => {
    show(<ExpertPanel expert={ALEX_RECORD} onClose={noop} />);
    openTab("Permissions");
    expect(screen.getByRole("button", { name: /Revoke use of name and likeness/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Revoke use of headshot/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Revoke ghostwritten byline/i })).not.toBeInTheDocument();
  });

  it("gives a read-only viewer no way to record, edit or revoke anything", () => {
    show(<ExpertPanel expert={ALEX_RECORD} onClose={noop} />, false);
    for (const tab of ["Profile", "Credentials & memberships", "Permissions", "Media & photos"]) {
      openTab(tab);
      for (const label of [/Record permission/, /Revoke/, /Edit profile and bio/, /Add credential/, /Add membership/, /Add media feature/, /Set services/, /Add profile/, /Edit credential/]) {
        expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();
      }
    }
    openTab("Credentials & memberships");
    expect(screen.getByText("Master Roofer Licence")).toBeInTheDocument();
  });

  it("shows the contact's name to a person, and never an email or a phone", () => {
    show(<ExpertPanel expert={ALEX_RECORD} onClose={noop} />);
    expect(screen.getByText("Client contact").nextSibling).toHaveTextContent("Alex Example");
    expect(document.body.textContent).not.toMatch(/@/);
  });

  it("says a contact is linked even when the name is withheld", () => {
    const withheld = { ...ALEX_RECORD, details: { ...ALEX_RECORD.details!, client_contact_name: undefined } } as ExpertRecord;
    show(<ExpertPanel expert={withheld} onClose={noop} />);
    expect(screen.getByText("Linked to a client contact")).toBeInTheDocument();
  });

  it("invites details for an expert that has none", () => {
    const [, sam] = parseExpertOverview(OVERVIEW).experts;
    show(<ExpertPanel expert={sam} onClose={noop} />);
    expect(screen.getByText(/No details have been recorded for this expert yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add profile and bio" })).toBeInTheDocument();
    openTab("Permissions");
    expect(screen.getByText(/assume the expert has not allowed it/)).toBeInTheDocument();
  });

  it("opens the verification control for the details record", () => {
    show(<ExpertPanel expert={ALEX_RECORD} onClose={noop} />);
    expect(screen.getByRole("region", { name: "Profile and bio" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Profile and bio" })).getByText(/Verification/, { selector: "h3, h4, summary, legend, span, p" })).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* Forms                                                               */
/* ------------------------------------------------------------------ */

describe("Expert details form", () => {
  it("creates details with only what was filled in", async () => {
    api.handlers.save_expert_details = () => ok();
    const [, sam] = parseExpertOverview(OVERVIEW).experts;
    show(<ExpertDetailsForm expert={sam} onOpenChange={noop} />);
    type("Short bio", "Sam builds decks.");
    type("Preferred topics", "Decks\n  Kitchens , Decks");
    press("Add details");
    expect(await sent("save_expert_details")).toEqual({
      client_id: CLIENT,
      entity_id: "e3",
      onboarding_stage: "invited",
      short_bio: "Sam builds decks.",
      preferred_topics: ["Decks", "Kitchens"],
    });
  });

  it("sends only what changed, with the version it opened", async () => {
    api.handlers.save_expert_details = () => ok();
    show(<ExpertDetailsForm expert={ALEX_RECORD} onOpenChange={noop} />);
    fireEvent.change(screen.getByLabelText("Onboarding stage"), { target: { value: "paused" } });
    type("Availability notes", "");
    press("Save changes");
    expect(await sent("save_expert_details")).toEqual({
      client_id: CLIENT,
      entity_id: "e2",
      onboarding_stage: "paused",
      availability_notes: "",
      expected_updated_at: VERSION,
    });
  });

  it("sends a changed topic list as a list, and does not send an unchanged one", async () => {
    api.handlers.save_expert_details = () => ok();
    show(<ExpertDetailsForm expert={ALEX_RECORD} onOpenChange={noop} />);
    type("Preferred topics", "Roofing, Storm damage");
    press("Save changes");
    await screen.findByText(NOTHING_TO_SAVE);
    expect(api.calls).toHaveLength(0);
    type("Preferred topics", "Roofing\nChimneys");
    press("Save changes");
    expect(await sent("save_expert_details")).toMatchObject({ preferred_topics: ["Roofing", "Chimneys"] });
  });

  it("refuses a short bio over 600 characters before asking the server", async () => {
    show(<ExpertDetailsForm expert={ALEX_RECORD} onOpenChange={noop} />);
    fireEvent.change(screen.getByLabelText("Short bio"), { target: { value: "x".repeat(601) } });
    press("Save changes");
    await waitFor(() => expect(screen.getByLabelText("Short bio")).toHaveAttribute("aria-invalid", "true"));
    expect(api.calls).toHaveLength(0);
  });

  it("refuses more than twenty topics", async () => {
    show(<ExpertDetailsForm expert={ALEX_RECORD} onOpenChange={noop} />);
    type("Preferred topics", Array.from({ length: 21 }, (_, i) => `topic ${i}`).join("\n"));
    press("Save changes");
    expect(await screen.findByText("Use at most 20 topics.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("shows the server's refusal", async () => {
    api.handlers.save_expert_details = () => refused("CONFLICT", "This record was changed by someone else since you opened it. Reload it and try again.");
    show(<ExpertDetailsForm expert={ALEX_RECORD} onOpenChange={noop} />);
    type("Short bio", "New bio");
    press("Save changes");
    expect(await screen.findByRole("alert")).toHaveTextContent("changed by someone else");
    expect(screen.getByRole("button", { name: "Reload the latest version" })).toBeInTheDocument();
  });
});

describe("Credential form", () => {
  it("adds a credential for the expert with a retry-safe key", async () => {
    api.handlers.upsert_authority_credential = () => ok();
    show(<CredentialForm entities={[ALEX_RECORD.entity]} entityId="e2" onOpenChange={noop} />);
    expect(screen.queryByLabelText("Belongs to")).not.toBeInTheDocument();
    type("Credential", "Storm Assessor");
    type("Issued by", "Insurance Institute");
    type("Evidence address", "https://certs.invalid/sa-1");
    press("Add credential");
    const input = await sent("upsert_authority_credential");
    expect(input).toMatchObject({
      client_id: CLIENT,
      entity_id: "e2",
      credential_name: "Storm Assessor",
      issuer: "Insurance Institute",
      credential_type: "certification",
      credential_status: "unknown",
      evidence_url: "https://certs.invalid/sa-1",
    });
    expect(String(input.record_key)).toMatch(/^manual:/);
  });

  it("asks who a credential belongs to when added from the tab", async () => {
    show(<CredentialForm entities={[BUSINESS, ALEX_RECORD.entity]} onOpenChange={noop} />);
    type("Credential", "Award");
    type("Issued by", "Gazette");
    press("Add credential");
    expect(await screen.findByText("Choose who the credential belongs to.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("refuses an expiry before the issue date", async () => {
    show(<CredentialForm entities={[ALEX_RECORD.entity]} entityId="e2" credential={CREDENTIAL} onOpenChange={noop} />);
    type("Expires", "2019-01-01");
    press("Save changes");
    expect(await screen.findByText("The expiry date cannot be before the issue date.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("corrects a credential by id: clearing the expiry and the evidence", async () => {
    api.handlers.update_authority_credential = () => ok();
    show(<CredentialForm entities={[ALEX_RECORD.entity]} credential={CREDENTIAL} onOpenChange={noop} />);
    type("Expires", "");
    type("Evidence address", "");
    type("Status", "expired");
    press("Save changes");
    expect(await sent("update_authority_credential")).toEqual({
      client_id: CLIENT,
      credential_id: "cr1",
      credential_status: "expired",
      evidence_url: "",
      clear_expiry_date: true,
      expected_updated_at: VERSION,
    });
  });

  it("says there is nothing to save when nothing changed", async () => {
    show(<CredentialForm entities={[ALEX_RECORD.entity]} credential={CREDENTIAL} onOpenChange={noop} />);
    press("Save changes");
    expect(await screen.findByText(NOTHING_TO_SAVE)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});

describe("Membership form", () => {
  it("adds a membership", async () => {
    api.handlers.upsert_authority_membership = () => ok();
    show(<MembershipForm entities={[ALEX_RECORD.entity]} entityId="e2" onOpenChange={noop} />);
    type("Organization", "Builders Association");
    fireEvent.change(screen.getByLabelText("Relationship"), { target: { value: "board" } });
    press("Add membership");
    const input = await sent("upsert_authority_membership");
    expect(input).toMatchObject({ client_id: CLIENT, entity_id: "e2", organization: "Builders Association", relationship_type: "board", membership_status: "unknown" });
    expect(String(input.record_key)).toMatch(/^manual:/);
  });

  it("corrects a membership by id and shows a duplicate refusal", async () => {
    api.handlers.update_authority_membership = () => refused("CONFLICT", "This expert already has that membership.");
    show(<MembershipForm entities={[ALEX_RECORD.entity]} membership={MEMBERSHIP} onOpenChange={noop} />);
    type("Status", "lapsed");
    press("Save changes");
    expect(await sent("update_authority_membership")).toEqual({
      client_id: CLIENT,
      membership_id: "mem1",
      membership_status: "lapsed",
      expected_updated_at: VERSION,
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("already has that membership");
  });
});

describe("Media feature form", () => {
  it("adds a feature with the services it supports", async () => {
    api.handlers.upsert_media_feature = () => ok();
    show(<MediaFeatureForm entities={[ALEX_RECORD.entity]} entityId="e2" onOpenChange={noop} />);
    type("Publication", "Home Magazine");
    type("Address of the coverage", "https://mag.invalid/alex");
    fireEvent.change(screen.getByLabelText("Coverage"), { target: { value: "earned_editorial" } });
    await screen.findByRole("checkbox", { name: "Roofing" });
    tick("Roofing");
    press("Add media feature");
    const input = await sent("upsert_media_feature");
    expect(input).toMatchObject({
      client_id: CLIENT,
      entity_id: "e2",
      publication: "Home Magazine",
      feature_url: "https://mag.invalid/alex",
      coverage_type: "earned_editorial",
      service_ids: ["s1"],
    });
  });

  it("offers the new coverage types", () => {
    show(<MediaFeatureForm entities={[ALEX_RECORD.entity]} onOpenChange={noop} />);
    const coverage = screen.getByLabelText("Coverage");
    expect(within(coverage).getByRole("option", { name: "Expert quote" })).toBeInTheDocument();
    expect(within(coverage).getByRole("option", { name: "Earned editorial" })).toBeInTheDocument();
  });

  it("makes a feature about the business as a whole, and keeps services it was not asked to change", async () => {
    api.handlers.update_media_feature = () => ok();
    show(<MediaFeatureForm entities={[ALEX_RECORD.entity]} feature={MEDIA as unknown as MediaFeatureRow} serviceIds={["s1"]} onOpenChange={noop} />);
    fireEvent.change(screen.getByLabelText("About"), { target: { value: "" } });
    type("Published", "");
    press("Save changes");
    expect(await sent("update_media_feature")).toEqual({
      client_id: CLIENT,
      media_feature_id: "mf1",
      clear_entity: true,
      clear_published_date: true,
      expected_updated_at: VERSION,
    });
  });

  it("loads a feature's linked services before editing it from the tab", async () => {
    api.handlers.update_media_feature = () => ok();
    show(<MediaFeatureEditForm entities={[ALEX_RECORD.entity]} feature={MEDIA as unknown as MediaFeatureRow} onOpenChange={noop} />);
    await screen.findByRole("checkbox", { name: "Roofing" });
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Roofing" })).toBeChecked());
    expect(screen.getByRole("checkbox", { name: "Siding" })).not.toBeChecked();
    tick("Siding");
    press("Save changes");
    expect(await sent("update_media_feature")).toMatchObject({ media_feature_id: "mf1", service_ids: ["s2", "s1"].sort() });
  });
});

describe("Services form", () => {
  it("replaces the list with exactly what is ticked", async () => {
    api.handlers.set_expert_services = () => ok();
    show(<ExpertServicesForm expert={ALEX_RECORD} onOpenChange={noop} />);
    await screen.findByRole("checkbox", { name: "Siding" });
    tick("Siding");
    press("Save services");
    expect(await sent("set_expert_services")).toEqual({ client_id: CLIENT, entity_id: "e2", service_ids: expect.arrayContaining(["s1", "s2"]) });
  });

  it("can clear the list", async () => {
    api.handlers.set_expert_services = () => ok();
    show(<ExpertServicesForm expert={ALEX_RECORD} onOpenChange={noop} />);
    await screen.findByRole("checkbox", { name: "Roofing" });
    tick("Roofing");
    press("Save services");
    expect(await sent("set_expert_services")).toEqual({ client_id: CLIENT, entity_id: "e2", service_ids: [] });
  });

  it("does not claim a record would reset to needs review", async () => {
    show(<ExpertServicesForm expert={ALEX_RECORD} onOpenChange={noop} />);
    expect(screen.queryByTestId("verification-reset-note")).not.toBeInTheDocument();
  });
});

describe("Permission forms", () => {
  it("records a permission with its evidence", async () => {
    api.handlers.record_expert_permission = () => ok();
    show(<PermissionForm expert={ALEX_RECORD} onOpenChange={noop} />);
    fireEvent.change(screen.getByLabelText("What the expert has allowed"), { target: { value: "quote_without_per_pitch_approval" } });
    fireEvent.change(screen.getByLabelText("How it was given"), { target: { value: "email" } });
    type("Given on", "2026-12-01");
    type("Ends on", "2027-12-01");
    type("Evidence address", "https://mail.invalid/thread-1");
    press("Record permission");
    expect(await sent("record_expert_permission")).toEqual({
      client_id: CLIENT,
      entity_id: "e2",
      permission_type: "quote_without_per_pitch_approval",
      evidence_type: "email",
      granted_on: "2026-12-01",
      expires_on: "2027-12-01",
      evidence_url: "https://mail.invalid/thread-1",
    });
  });

  it("requires a kind of permission", async () => {
    show(<PermissionForm expert={ALEX_RECORD} onOpenChange={noop} />);
    press("Record permission");
    expect(await screen.findByText("Choose what the expert has allowed.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("requires a scope note for topics off limits and other", async () => {
    show(<PermissionForm expert={ALEX_RECORD} onOpenChange={noop} />);
    fireEvent.change(screen.getByLabelText("What the expert has allowed"), { target: { value: "topics_off_limits" } });
    press("Record permission");
    expect(await screen.findByText("Say what this permission covers.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("refuses an end date before the start and a start in the future", async () => {
    show(<PermissionForm expert={ALEX_RECORD} onOpenChange={noop} />);
    fireEvent.change(screen.getByLabelText("What the expert has allowed"), { target: { value: "headshot_use" } });
    type("Given on", "2026-05-01");
    type("Ends on", "2026-04-01");
    press("Record permission");
    expect(await screen.findByText("The end date cannot be before the start date.")).toBeInTheDocument();
    type("Ends on", "");
    type("Given on", "2999-01-01");
    press("Record permission");
    expect(await screen.findByText("A permission cannot start in the future.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("renews the one in force: the kind is fixed, and an emptied end date is cleared", async () => {
    api.handlers.record_expert_permission = () => ok();
    const expiring = permission("pm9", "headshot_use", { expires_on: "2027-01-01", evidence_type: "email" });
    show(<PermissionForm expert={ALEX_RECORD} permission={expiring} onOpenChange={noop} />);
    expect(screen.queryByLabelText("What the expert has allowed")).not.toBeInTheDocument();
    type("Ends on", "");
    press("Save changes");
    expect(await sent("record_expert_permission")).toEqual({
      client_id: CLIENT,
      entity_id: "e2",
      permission_type: "headshot_use",
      clear_expires_on: true,
    });
  });

  it("does not show the verification note, because a permission is not verified", () => {
    show(<PermissionForm expert={ALEX_RECORD} onOpenChange={noop} />);
    expect(screen.queryByTestId("verification-reset-note")).not.toBeInTheDocument();
  });

  it("shows the server's refusal of an agent-style call", async () => {
    api.handlers.record_expert_permission = () => refused("FORBIDDEN", "Only a person on the Spearlance team can record an expert's permission.");
    show(<PermissionForm expert={ALEX_RECORD} onOpenChange={noop} />);
    fireEvent.change(screen.getByLabelText("What the expert has allowed"), { target: { value: "headshot_use" } });
    press("Record permission");
    expect(await screen.findByRole("alert")).toHaveTextContent("Only a person on the Spearlance team");
  });

  it("revokes a permission with a reason", async () => {
    api.handlers.revoke_expert_permission = () => ok();
    show(<RevokePermissionForm expertName="Alex Example" permission={PERMISSIONS[0]} onOpenChange={noop} />);
    type("Why it is being revoked", "Asked to approve each one");
    press("Revoke permission");
    expect(await sent("revoke_expert_permission")).toEqual({ client_id: CLIENT, permission_id: "pm1", reason: "Asked to approve each one" });
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Permission revoked."));
  });

  it("revokes without a reason", async () => {
    api.handlers.revoke_expert_permission = () => ok();
    show(<RevokePermissionForm expertName="Alex Example" permission={PERMISSIONS[0]} onOpenChange={noop} />);
    press("Revoke permission");
    expect(await sent("revoke_expert_permission")).toEqual({ client_id: CLIENT, permission_id: "pm1" });
  });
});

/* ------------------------------------------------------------------ */
/* The Authority screen and the flag                                   */
/* ------------------------------------------------------------------ */

const GRAPH = parseAuthorityGraph({
  root_id: "e1",
  nodes: [
    { id: "e1", kind: "entity", subtype: "business", label: "Demo Construction Co", url: null, state: "verified" },
    { id: "e2", kind: "entity", subtype: "expert", label: "Alex Example", url: null, state: "verified" },
  ],
  edges: [{ source: "e1", target: "e2", relation: "has_expert", state: "verified" }],
  totals: { backlinks: 0, referring_domains: 0, reviews: 0, average_rating: null, competitor_listings: 0 },
});
const MAP: AuthorityMapRaw = {
  graph: GRAPH,
  entities: [BUSINESS, ENTITY as unknown as EntityRow],
  profiles: [],
  memberships: [MEMBERSHIP],
  credentials: [CREDENTIAL],
  citations: [],
  mapsListings: [],
  mediaFeatures: [MEDIA as unknown as MediaFeatureRow],
  projects: [],
  reviews: [],
  backlinks: [],
  baselines: [],
  opportunities: [],
};

describe("Business Authority Map and the fulfillment_experts flag", () => {
  beforeEach(() => {
    vi.mocked(useAuthorityMap).mockReturnValue({ data: MAP, isLoading: false, isError: false, refetch: vi.fn(), isFetching: false } as unknown as ReturnType<typeof useAuthorityMap>);
    vi.mocked(useLinkedTasks).mockReturnValue({ tasksFor: () => [], isLoading: false, isError: false } as unknown as ReturnType<typeof useLinkedTasks>);
  });

  it("shows required directory checks and separates award plans from licences", () => {
    api.flag.on = false;
    showScreen(<BusinessAuthorityMap clientId={CLIENT} />);
    openTab(/Citations/);
    expect(screen.getByText("Foursquare")).toBeInTheDocument();
    expect(screen.getByText("Bing Places")).toBeInTheDocument();
    openTab(/Awards/);
    expect(screen.getByText("Award applications")).toBeInTheDocument();
    expect(screen.getByText("Recorded awards")).toBeInTheDocument();
    expect(screen.queryByText("Master Roofer Licence")).not.toBeInTheDocument();
  });

  it("with the flag off, looks as it did: no views switcher, no Experts, no add or edit forms on the three tabs", () => {
    api.flag.on = false;
    showScreen(<BusinessAuthorityMap clientId={CLIENT} />);
    expect(screen.queryByRole("tablist", { name: "Authority views" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Experts" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Relationship map" })).toBeInTheDocument();
    openTab(/Credentials/);
    expect(screen.queryByRole("button", { name: "Add credential" })).not.toBeInTheDocument();
    openTab(/Memberships/);
    expect(screen.queryByRole("button", { name: "Add membership" })).not.toBeInTheDocument();
    openTab(/Media features/);
    expect(screen.queryByRole("button", { name: "Add media feature" })).not.toBeInTheDocument();
  });

  it("with the flag off, the credential panel does not mention evidence or offer Edit", () => {
    api.flag.on = false;
    showScreen(<BusinessAuthorityMap clientId={CLIENT} />);
    openTab(/Credentials/);
    fireEvent.click(screen.getByRole("button", { name: "Master Roofer Licence" }));
    const panel = screen.getByRole("complementary", { name: "Credential details" });
    expect(within(panel).queryByText("Evidence")).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "Edit credential" })).not.toBeInTheDocument();
  });

  it("with the flag on, adds the Experts view next to the map and records", async () => {
    showScreen(<BusinessAuthorityMap clientId={CLIENT} />);
    const views = screen.getByRole("tablist", { name: "Authority views" });
    expect(within(views).getByRole("tab", { name: "Map and records" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Relationship map" })).toBeInTheDocument();
    openTab("Experts");
    expect(await screen.findByRole("heading", { name: "Experts" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Sam Sample" })).toBeInTheDocument();
  });

  it("with the flag on, an editor can add and edit credentials, memberships and media features from their tabs", () => {
    showScreen(<BusinessAuthorityMap clientId={CLIENT} />);
    openTab(/Credentials/);
    expect(screen.getByRole("button", { name: "Add credential" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Master Roofer Licence" }));
    const panel = screen.getByRole("complementary", { name: "Credential details" });
    expect(within(panel).getByText("Evidence")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Edit credential" })).toBeInTheDocument();
    openTab(/Memberships/);
    expect(screen.getByRole("button", { name: "Add membership" })).toBeInTheDocument();
    openTab(/Media features/);
    expect(screen.getByRole("button", { name: "Add media feature" })).toBeInTheDocument();
  });

  it("with the flag on but a viewer who cannot edit, shows no add or edit buttons", () => {
    api.role.value = null;
    showScreen(<BusinessAuthorityMap clientId={CLIENT} />);
    openTab(/Credentials/);
    expect(screen.queryByRole("button", { name: "Add credential" })).not.toBeInTheDocument();
  });
});
