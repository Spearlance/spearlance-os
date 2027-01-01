import type { ReactElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

type Reply = { data: unknown; error: unknown };
type Input = Record<string, unknown>;

const api = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  /** One handler per operation; each returns what functions.invoke would resolve to. */
  handlers: {} as Record<string, (input: Record<string, unknown>) => { data: unknown; error: unknown }>,
  calls: [] as { operation: string; input: Record<string, unknown> }[],
  toastSuccess: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: api.toastSuccess, error: vi.fn() } }));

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
  return { supabase: { from: (table: string) => builder(table), rpc: vi.fn(), functions: { invoke } } };
});

import type { LinkedTasksState } from "@/hooks/useLinkedTasks";
import type { EntityRow, OpportunityRow, ProfileRow } from "@/lib/fulfillment/authority";
import { buildBuyerQuestionMap, type BuyerQuestionMapRaw } from "@/lib/fulfillment/buyerQuestionMap";
import { optionalText } from "@/lib/fulfillment/edits";
import type { KeywordRow, KeywordView } from "@/lib/fulfillment/seo";
import type { ContactRow, DomainRow, ToolRow, WebsiteManagementRaw, WebsitePageRow } from "@/lib/fulfillment/website";
import { z } from "zod";
import { EntityForm, OpportunityForm, ProfileForm } from "../authority/AuthorityForms";
import { AnswerCoverageForm, BuyerQuestionForm } from "../buyer-questions/BuyerQuestionForms";
import { KeywordForm, KeywordTargetPagesForm } from "../seo/KeywordForms";
import { EditDialog, NOTHING_TO_SAVE, VERIFICATION_RESET_NOTE } from "../shared/edit/EditDialog";
import { EditScopeValue } from "../shared/edit/EditScope";
import { RecordHistory } from "../shared/edit/RecordHistory";
import { RecordTools } from "../shared/edit/RecordTools";
import { VerificationControl } from "../shared/edit/VerificationControl";
import { BUSINESS_INFO_CAUTION, BusinessDetailsForm, BusinessInfoTab, LocationForm } from "../website/BusinessInfoTab";
import { ContactForm, DomainAccountsForm, DomainForm, ToolForm } from "../website/DomainToolForms";
import { DomainsToolsTab } from "../website/DomainsToolsTab";
import { WebsitePageForm } from "../website/WebsitePageForm";
import { WebsitePagesTab } from "../website/WebsitePagesTab";

// The tick boxes measure themselves; jsdom has no layout, so give them a no-op observer.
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

/** A refusal as supabase-js reports it: a non-2xx answer whose JSON body sits on the error's response. */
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

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const tick = (name: string | RegExp) => fireEvent.click(screen.getByRole("checkbox", { name }));
const calls = (operation: string) => api.calls.filter((c) => c.operation === operation).map((c) => c.input);
/** Waits for exactly one call of the operation and returns its input. */
async function sent(operation: string): Promise<Input> {
  await waitFor(() => expect(calls(operation)).toHaveLength(1));
  return calls(operation)[0];
}
const noop = () => undefined;

beforeEach(() => {
  api.calls.length = 0;
  api.handlers = {};
  api.toastSuccess.mockClear();
  api.tables = {
    services: [
      { id: "s1", client_id: CLIENT, name: "Roofing" },
      { id: "s2", client_id: CLIENT, name: "Siding" },
    ],
    service_areas: [{ id: "a1", client_id: CLIENT, name: "Concord NH" }],
    website_pages: [
      { id: "p1", client_id: CLIENT, page_title: "Roof Replacement", url: "https://example.invalid/roof", page_path: "/roof" },
      { id: "p2", client_id: CLIENT, page_title: null, url: null, page_path: "/siding" },
    ],
  };
});

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const PAGE = {
  id: "p1",
  client_id: CLIENT,
  url: "https://example.invalid/roof",
  page_path: "/roof",
  canonical_url: null,
  page_title: "Roof Replacement",
  h1: "Roof replacement in Concord",
  page_type: "service",
  content_status: "published",
  content_topic: null,
  index_status: "indexed",
  verification_status: "needs_review",
  last_verified_at: null,
  updated_at: VERSION,
} as unknown as WebsitePageRow;

const KEYWORD = {
  id: "k1",
  client_id: CLIENT,
  keyword: "roof repair concord nh",
  search_engine: "google",
  device: "desktop",
  locale: "en-US",
  target_market: "concord nh",
  keyword_intent: "local",
  status: "tracked",
  verification_status: "inferred",
  last_verified_at: null,
  updated_at: VERSION,
} as unknown as KeywordRow;

const KEYWORD_VIEW = {
  id: "k1",
  row: KEYWORD,
  history: [],
  latest: null,
  previous: null,
  latestPosition: null,
  previousPosition: null,
  change: null,
  targets: [{ pageId: "p1", state: "proposed", page: null }],
} as unknown as KeywordView;

const RAW_QUESTIONS = {
  stages: [
    { key: "problem_awareness", label: "Problem awareness", description: null, sort_order: 1 },
    { key: "purchase_decision", label: "Purchase decision", description: null, sort_order: 4 },
  ],
  questions: [
    {
      id: "q1",
      client_id: CLIENT,
      question_text: "How long does a roof last?",
      stage_key: "problem_awareness",
      intent: "informational",
      topic: "Lifespan",
      priority: "medium",
      status: "active",
      coverage_state: "unanswered",
      verification_status: "needs_review",
      updated_at: VERSION,
    },
  ],
  questionPages: [],
  questionServices: [{ question_id: "q1", service_id: "s1", relation_state: "proposed" }],
  questionServiceAreas: [],
  pages: [],
  services: [{ id: "s1", name: "Roofing", slug: "roofing", status: "active" }],
  serviceAreas: [],
} as unknown as BuyerQuestionMapRaw;
const MODEL = buildBuyerQuestionMap(RAW_QUESTIONS);
const QUESTION = MODEL.questions[0];

const BUSINESS = {
  id: "e1",
  entity_type: "business",
  name: "Example Roofing",
  role_title: null,
  description: null,
  status: "active",
  is_primary: true,
  updated_at: VERSION,
} as unknown as EntityRow;
const EXPERT = { ...BUSINESS, id: "e2", entity_type: "expert", name: "Alex Example", is_primary: false } as EntityRow;

const PROFILE = {
  id: "pr1",
  entity_id: "e1",
  platform_name: "LinkedIn",
  profile_url: "https://example.invalid/in/example",
  profile_type: "social",
  sameas_eligibility: "unknown",
  updated_at: VERSION,
} as unknown as ProfileRow;

const OPPORTUNITY = {
  id: "o1",
  title: "Chamber of commerce listing",
  opportunity_type: "citation",
  opportunity_stage: "proposed",
  organization: "Concord Chamber",
  opportunity_target: "https://example.invalid/join",
  opportunity_rationale: null,
  opportunity_deadline: "2027-01-15",
  entity_id: "e1",
  updated_at: VERSION,
} as unknown as OpportunityRow;

const DOMAIN = {
  id: "d1",
  client_id: CLIENT,
  domain: "example.invalid",
  is_primary: true,
  domain_registrar: "Namecheap",
  dns_provider: null,
  hosting_provider: null,
  domain_nameservers: ["ns1.example.invalid"],
  domain_auto_renewal: "on",
  expiry_date: "2027-01-02",
  verification_status: "needs_review",
  last_verified_at: null,
  updated_at: VERSION,
} as unknown as DomainRow;

const TOOL = {
  id: "t1",
  name: "Duda",
  category: "website_platform",
  url: "https://example.invalid/duda",
  owner: "Agency",
  tool_account_id: "acct-1",
  tool_access_status: "active",
  website_execution_platform: "duda",
  last_verified_at: null,
} as unknown as ToolRow;

const CONTACT: ContactRow = {
  id: "ct1",
  full_name: "Alex Example",
  client_contact_role: "Owner",
  client_contact_email: "alex@example.invalid",
  phone: "603-555-0100",
  approval_authority: "content",
  is_primary: true,
  status: "active",
  notes: null,
  updated_at: VERSION,
  last_verified_at: null,
};

/* ------------------------------------------------------------------ */
/* The shared kit                                                      */
/* ------------------------------------------------------------------ */

describe("EditDialog", () => {
  const schema = z.object({ topic: optionalText(10) });
  const dialog = (toInput: (v: { topic: string }) => Input | null, onOpenChange = vi.fn()) => {
    show(
      <EditDialog
        open
        onOpenChange={onOpenChange}
        title="Edit thing"
        operation="save_tool"
        schema={schema}
        defaultValues={{ topic: "" }}
        fields={[{ name: "topic", label: "Topic", kind: "text" }]}
        toInput={toInput}
        saved="Thing saved."
      />,
    );
    return onOpenChange;
  };

  it("tells the person that changing a verified record sends it back to needs review", () => {
    dialog(() => null);
    expect(screen.getByTestId("verification-reset-note")).toHaveTextContent(VERIFICATION_RESET_NOTE);
    expect(VERIFICATION_RESET_NOTE).toMatch(/goes back to needs review/);
    expect(VERIFICATION_RESET_NOTE).toMatch(/internal notes/);
  });

  it("saves through the API for the client in scope, then says so and closes", async () => {
    api.handlers.save_tool = () => ok();
    const onOpenChange = dialog((v) => ({ tool_id: "t1", ...v }));
    type("Topic", "Permits");
    press("Save");
    expect(await sent("save_tool")).toEqual({ client_id: CLIENT, tool_id: "t1", topic: "Permits" });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(api.toastSuccess).toHaveBeenCalledWith("Thing saved.");
  });

  it("checks the same limits as the server before anything is sent", async () => {
    dialog((v) => v);
    type("Topic", "Far too long for this field");
    press("Save");
    expect(await screen.findByText("Keep this to 10 characters or fewer.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("says so, and sends nothing, when nothing was changed", async () => {
    dialog(() => null);
    press("Save");
    expect(await screen.findByText(NOTHING_TO_SAVE)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("on a conflict shows the server's words and offers a reload, which closes the form", async () => {
    api.handlers.save_tool = () =>
      refused("CONFLICT", "This record was changed by someone else since you opened it. Reload it and try again.");
    const onOpenChange = dialog((v) => v);
    type("Topic", "Permits");
    press("Save");
    expect(await screen.findByRole("alert")).toHaveTextContent("changed by someone else since you opened it");
    expect(onOpenChange).not.toHaveBeenCalled();
    press("Reload the latest version");
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it.each([
    ["FORBIDDEN", "You do not have access to this client."],
    ["INVALID_INPUT", "The tool address must be a full http or https URL."],
    ["NOT_FOUND", "The tool was not found for this client."],
    ["MODULE_DISABLED", "Website Management is not active for this client."],
    ["RATE_LIMITED", "Too many requests. The limit is 60 a minute for this account."],
  ])("shows the server's message for %s, keeps the form open and offers no reload", async (code, message) => {
    api.handlers.save_tool = () => refused(code, message);
    const onOpenChange = dialog((v) => v);
    type("Topic", "Permits");
    press("Save");
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("button", { name: "Reload the latest version" })).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(api.toastSuccess).not.toHaveBeenCalled();
  });
});

describe("VerificationControl", () => {
  const control = (status: string | null = "needs_review", canEdit = true) =>
    show(<VerificationControl recordType="website_page" recordId="p1" status={status} lastVerifiedAt={null} />, canEdit);

  it("is not shown to someone who cannot edit", () => {
    control("needs_review", false);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(/verified/i)).not.toBeInTheDocument();
  });

  it("warns that editing a verified record resets it", () => {
    control("verified");
    expect(screen.getByText(VERIFICATION_RESET_NOTE)).toBeInTheDocument();
  });

  it("shows no reset warning on a record that is not verified", () => {
    control("needs_review");
    expect(screen.queryByText(VERIFICATION_RESET_NOTE)).not.toBeInTheDocument();
  });

  it("marks a record verified only after the person confirms, with the evidence link and note", async () => {
    api.handlers.set_verification = () => ok();
    control();
    expect(screen.getByText("Never verified by a person.")).toBeInTheDocument();
    press("Mark as verified");
    expect(api.calls).toHaveLength(0);
    type("Evidence link (optional)", "https://example.invalid/proof");
    type("Note (optional)", "Checked the live page.");
    press("Confirm: I have checked this");
    expect(await sent("set_verification")).toEqual({
      client_id: CLIENT,
      record_type: "website_page",
      record_id: "p1",
      verification_status: "verified",
      source_url: "https://example.invalid/proof",
      note: "Checked the live page.",
    });
    await waitFor(() => expect(api.toastSuccess).toHaveBeenCalledWith("Marked as verified."));
  });

  it("can send a verified record back to needs review, without a link or note", async () => {
    api.handlers.set_verification = () => ok();
    control("verified");
    press("Needs review");
    press("Confirm: this needs review");
    expect(await sent("set_verification")).toEqual({
      client_id: CLIENT,
      record_type: "website_page",
      record_id: "p1",
      verification_status: "needs_review",
    });
  });

  it("refuses a link that is not a web address, and shows a refusal from the server", async () => {
    api.handlers.set_verification = () => refused("FORBIDDEN", "This is done by a person, not by an agent account.");
    control();
    press("Mark as verified");
    type("Evidence link (optional)", "not a link");
    press("Confirm: I have checked this");
    expect(await screen.findByText(/Enter a full web address/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
    type("Evidence link (optional)", "");
    press("Confirm: I have checked this");
    expect(await screen.findByRole("alert")).toHaveTextContent("This is done by a person, not by an agent account.");
    expect(api.toastSuccess).not.toHaveBeenCalled();
  });
});

describe("RecordHistory", () => {
  const HISTORY = {
    entries: [
      {
        id: "h2",
        at: "2026-12-09T10:00:00Z",
        action: "UPDATE",
        table_name: "website_pages",
        actor_kind: "fmm",
        changed_fields: ["page_title", "updated_at"],
      },
      { id: "h1", at: "2026-12-01T10:00:00Z", action: "INSERT", table_name: "website_pages", actor_kind: "agent", actor_label: "Viktor" },
    ],
    verifications: [
      {
        id: "v1",
        at: "2026-12-09T11:00:00Z",
        verification_status: "verified",
        source_url: "https://example.invalid/proof",
        note: "Checked the live page.",
        actor_kind: "admin",
      },
    ],
  };

  it("loads only when opened, then lists changes and verification decisions", async () => {
    api.handlers.get_record_history = () => ok(HISTORY);
    show(<RecordHistory recordType="website_page" recordId="p1" />);
    expect(api.calls).toHaveLength(0);
    press("Show history");
    expect(await sent("get_record_history")).toEqual({ client_id: CLIENT, record_type: "website_page", record_id: "p1", limit: 50 });
    const changes = await screen.findByRole("list", { name: "Changes" });
    expect(within(changes).getByText("An account manager changed: page title.")).toBeInTheDocument();
    expect(within(changes).getByText("AI agent (Viktor) added this record.")).toBeInTheDocument();
    const decisions = screen.getByRole("list", { name: "Verification decisions" });
    expect(decisions).toHaveTextContent('An admin set this to "Verified".');
    expect(decisions).toHaveTextContent("Checked the live page.");
  });

  it("disappears quietly when the person may not read the history", async () => {
    api.handlers.get_record_history = () => refused("FORBIDDEN", "Only a person on the Spearlance team can read this history.");
    show(<RecordHistory recordType="client_contact" recordId="ct1" />);
    press("Show history");
    await waitFor(() => expect(screen.queryByRole("region", { name: "History" })).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says the history did not load for any other failure, and is absent for a read-only viewer", async () => {
    api.handlers.get_record_history = () => refused("RATE_LIMITED", "Too many requests.");
    const { unmount } = show(<RecordHistory recordType="website_page" recordId="p1" />);
    press("Show history");
    expect(await screen.findByRole("alert")).toHaveTextContent("The history could not be loaded");
    unmount();
    show(<RecordTools recordType="website_page" recordId="p1" status="verified" />, false);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* 1. Website pages                                                    */
/* ------------------------------------------------------------------ */

describe("Website page form", () => {
  it("adds a page with its links and never sends a verification status", async () => {
    api.handlers.save_website_page = () => ok();
    show(<WebsitePageForm onOpenChange={noop} />);
    type("Page address", "https://example.invalid/gutters");
    type("Title", "Gutter repair");
    fireEvent.change(screen.getByLabelText("Page type"), { target: { value: "service" } });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Roofing" }));
    press("Add page");
    const input = await sent("save_website_page");
    expect(input).toEqual({
      client_id: CLIENT,
      url: "https://example.invalid/gutters",
      page_title: "Gutter repair",
      page_type: "service",
      service_ids: ["s1"],
    });
    expect(input).not.toHaveProperty("verification_status");
  });

  it("needs a full web address before a page can be added", async () => {
    show(<WebsitePageForm onOpenChange={noop} />);
    type("Page address", "example.invalid/gutters");
    press("Add page");
    expect(await screen.findByText(/Enter a full web address/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("sends only the changed fields of an edit, with the version the form was opened on", async () => {
    api.handlers.save_website_page = () => ok();
    show(<WebsitePageForm onOpenChange={noop} page={PAGE} serviceIds={["s1"]} />);
    type("Title", "Roof replacement and repair");
    type("Main heading", "");
    press("Save changes");
    expect(await sent("save_website_page")).toEqual({
      client_id: CLIENT,
      page_id: "p1",
      page_title: "Roof replacement and repair",
      h1: "",
      expected_updated_at: VERSION,
    });
  });

  it("replaces the linked services only when the list was changed", async () => {
    api.handlers.save_website_page = () => ok();
    show(<WebsitePageForm onOpenChange={noop} page={PAGE} serviceIds={["s1"]} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Siding" }));
    press("Save changes");
    const input = await sent("save_website_page");
    expect([...(input.service_ids as string[])].sort()).toEqual(["s1", "s2"]);
    expect(input).not.toHaveProperty("service_area_ids");
    expect(input).not.toHaveProperty("page_title");
  });

  it("shows why a save was refused: another page already has the address", async () => {
    api.handlers.save_website_page = () => refused("CONFLICT", "Another page of this client already has this address.");
    show(<WebsitePageForm onOpenChange={noop} page={PAGE} />);
    type("Page address", "https://example.invalid/siding");
    press("Save changes");
    expect(await screen.findByRole("alert")).toHaveTextContent("Another page of this client already has this address.");
  });
});

describe("Pages tab", () => {
  const DATA = {
    pages: [PAGE],
    pageServices: [{ page_id: "p1", ref_id: "s1", relation_state: "proposed" }],
    pageServiceAreas: [],
    services: [{ id: "s1", name: "Roofing" }],
    serviceAreas: [],
    healthChecks: [],
    domains: [DOMAIN],
    tools: [TOOL],
    routines: [],
    contacts: [CONTACT],
    pageKeywords: [],
    pageIssues: [],
    domainAccounts: [{ domain_id: "d1", tool_id: "t1", account_role: "registrar" }],
  } as unknown as WebsiteManagementRaw;
  const LINKED = { tasksFor: () => [], isLoading: false, isError: false } as unknown as LinkedTasksState;

  it("offers Add page, and Edit, verification and history on a page, to a person on the team", async () => {
    api.handlers.save_website_page = () => ok();
    show(<WebsitePagesTab data={DATA} linked={LINKED} />);
    expect(screen.getByRole("button", { name: "Add page" })).toBeInTheDocument();
    press(/Roof Replacement|example\.invalid\/roof/);
    const detail = screen.getByRole("complementary", { name: "Page details" });
    expect(within(detail).getByRole("button", { name: "Mark as verified" })).toBeInTheDocument();
    expect(within(detail).getByRole("button", { name: "Show history" })).toBeInTheDocument();
    fireEvent.click(within(detail).getByRole("button", { name: "Edit page" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit page" });
    expect(within(dialog).getByLabelText("Title")).toHaveValue("Roof Replacement");
    await waitFor(() => expect(within(dialog).getByRole("checkbox", { name: "Roofing" })).toBeChecked());
  });

  it("stays read-only for anyone else", () => {
    show(<WebsitePagesTab data={DATA} linked={LINKED} />, false);
    expect(screen.queryByRole("button", { name: "Add page" })).not.toBeInTheDocument();
    press(/Roof Replacement|example\.invalid\/roof/);
    const detail = screen.getByRole("complementary", { name: "Page details" });
    expect(within(detail).queryByRole("button", { name: /edit|verified|review|history/i })).not.toBeInTheDocument();
  });

  it("gives domains, tools and contacts their own Add and Edit for a person on the team", () => {
    show(<DomainsToolsTab data={DATA} today="2026-12-10" />);
    for (const name of ["Add domain", "Add tool or account", "Add contact"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    press("example.invalid");
    const detail = screen.getByRole("complementary", { name: "Domain details" });
    expect(detail).toHaveTextContent("Registrar: Duda");
    expect(within(detail).getByRole("button", { name: "Edit domain" })).toBeInTheDocument();
    expect(within(detail).getByRole("button", { name: "Set linked accounts" })).toBeInTheDocument();
    press(/Alex Example/);
    const contact = screen.getByRole("complementary", { name: "Contact details" });
    expect(within(contact).getByRole("button", { name: "Edit contact" })).toBeInTheDocument();
    // A contact has no verification status of its own; its history is still offered.
    expect(within(contact).queryByRole("button", { name: "Mark as verified" })).not.toBeInTheDocument();
    expect(within(contact).getByRole("button", { name: "Show history" })).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* 2. Keywords and target pages                                        */
/* ------------------------------------------------------------------ */

describe("Keyword forms", () => {
  it("adds a keyword through the create operation", async () => {
    api.handlers.upsert_keyword = () => ok();
    show(<KeywordForm onOpenChange={noop} />);
    type("Keyword", "gutter repair concord nh");
    type("Market", "concord nh");
    press("Add keyword");
    expect(await sent("upsert_keyword")).toEqual({
      client_id: CLIENT,
      keyword: "gutter repair concord nh",
      search_engine: "google",
      device: "desktop",
      locale: "en-US",
      target_market: "concord nh",
    });
  });

  it("corrects a keyword by id with only what changed", async () => {
    api.handlers.update_keyword = () => ok();
    show(<KeywordForm onOpenChange={noop} keyword={KEYWORD} />);
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "retired" } });
    type("Market", "");
    press("Save changes");
    expect(await sent("update_keyword")).toEqual({
      client_id: CLIENT,
      keyword_id: "k1",
      status: "retired",
      target_market: "",
      expected_updated_at: VERSION,
    });
  });

  it("requires the keyword text, and shows a duplicate refusal from the server", async () => {
    api.handlers.update_keyword = () => refused("CONFLICT", "This client already has that keyword in the same search context.");
    show(<KeywordForm onOpenChange={noop} keyword={KEYWORD} />);
    type("Keyword", "");
    press("Save changes");
    expect(await screen.findByText("Enter the keyword.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
    type("Keyword", "roof repair");
    press("Save changes");
    expect(await screen.findByRole("alert")).toHaveTextContent("already has that keyword");
  });

  it("sets the target pages of a keyword as the exact ticked list", async () => {
    api.handlers.set_keyword_target_pages = () => ok();
    show(<KeywordTargetPagesForm onOpenChange={noop} keyword={KEYWORD_VIEW} />);
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /Roof Replacement/ })).toBeChecked());
    tick("/siding");
    press("Save target pages");
    const input = await sent("set_keyword_target_pages");
    expect(input).toMatchObject({ client_id: CLIENT, keyword_id: "k1", expected_updated_at: VERSION });
    expect([...(input.page_ids as string[])].sort()).toEqual(["p1", "p2"]);
  });

  it("sends nothing when the target pages were not changed, and shows a refusal when they were", async () => {
    api.handlers.set_keyword_target_pages = () => refused("MODULE_DISABLED", "The SEO Workbook is not active for this client.");
    show(<KeywordTargetPagesForm onOpenChange={noop} keyword={KEYWORD_VIEW} />);
    await screen.findByRole("checkbox", { name: /Roof Replacement/ });
    press("Save target pages");
    expect(await screen.findByText(NOTHING_TO_SAVE)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
    tick(/Roof Replacement/);
    press("Save target pages");
    expect(await screen.findByRole("alert")).toHaveTextContent("The SEO Workbook is not active for this client.");
    expect(calls("set_keyword_target_pages")[0].page_ids).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* 3. Buyer questions and answer coverage                              */
/* ------------------------------------------------------------------ */

describe("Buyer question forms", () => {
  it("adds a question with its stage and one piece of evidence", async () => {
    api.handlers.save_buyer_question = () => ok();
    show(<BuyerQuestionForm onOpenChange={noop} model={MODEL} />);
    type("Question", "Do I need a permit to replace a roof?");
    fireEvent.change(screen.getByLabelText("Stage of the buyer's journey"), { target: { value: "purchase_decision" } });
    fireEvent.change(screen.getByLabelText("Add evidence that buyers ask this"), { target: { value: "heard" } });
    type("Evidence note", "Asked on two sales calls.");
    press("Add question");
    expect(await sent("save_buyer_question")).toEqual({
      client_id: CLIENT,
      question_text: "Do I need a permit to replace a roof?",
      stage_key: "purchase_decision",
      evidence_type: "heard",
      evidence_note: "Asked on two sales calls.",
    });
  });

  it("will not take an evidence note without saying what kind of evidence it is", async () => {
    show(<BuyerQuestionForm onOpenChange={noop} model={MODEL} />);
    type("Question", "Do I need a permit?");
    type("Evidence note", "Asked on a call.");
    press("Add question");
    expect(await screen.findByText(/Choose the kind of evidence/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("corrects a question by id with only what changed", async () => {
    api.handlers.save_buyer_question = () => ok();
    show(<BuyerQuestionForm onOpenChange={noop} model={MODEL} question={QUESTION} />);
    fireEvent.change(screen.getByLabelText("Priority"), { target: { value: "high" } });
    type("Topic", "");
    press("Save changes");
    expect(await sent("save_buyer_question")).toEqual({
      client_id: CLIENT,
      question_id: "q1",
      priority: "high",
      topic: "",
      expected_updated_at: VERSION,
    });
  });

  it("shows a refusal when the corrected wording duplicates another question", async () => {
    api.handlers.save_buyer_question = () =>
      refused("CONFLICT", "This client already has that question (same wording, locale and intent).");
    show(<BuyerQuestionForm onOpenChange={noop} model={MODEL} question={QUESTION} />);
    type("Question", "How long does a metal roof last?");
    press("Save changes");
    expect(await screen.findByRole("alert")).toHaveTextContent("already has that question");
  });

  it("records an evaluation as needing review unless the person ticks that they checked it", async () => {
    api.handlers.set_answer_coverage = () => ok();
    show(<AnswerCoverageForm onOpenChange={noop} question={QUESTION} />);
    fireEvent.change(screen.getByLabelText("Coverage"), { target: { value: "partial" } });
    fireEvent.change(screen.getByLabelText("Answer score"), { target: { value: "2" } });
    type("Why you judged it this way", "The page mentions lifespan but gives no figures.");
    press("Record evaluation");
    const input = await sent("set_answer_coverage");
    expect(input).toEqual({
      client_id: CLIENT,
      question_id: "q1",
      coverage: "partial",
      answer_score: 2,
      rationale: "The page mentions lifespan but gives no figures.",
    });
    expect(input).not.toHaveProperty("verified");
  });

  it("needs the answering page before an answered question can be recorded as verified", async () => {
    api.handlers.set_answer_coverage = () => refused("INVALID_INPUT", "The answering page was not found for this client.");
    show(<AnswerCoverageForm onOpenChange={noop} question={QUESTION} />);
    fireEvent.change(screen.getByLabelText("Coverage"), { target: { value: "adequate" } });
    tick(/I checked this myself/);
    press("Record evaluation");
    expect(await screen.findByText(/choose the page that answers it/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
    await screen.findByRole("option", { name: /Roof Replacement/ });
    fireEvent.change(screen.getByLabelText("Page that answers (or should answer) it"), { target: { value: "p1" } });
    press("Record evaluation");
    expect(await sent("set_answer_coverage")).toMatchObject({ coverage: "adequate", answer_page_id: "p1", verified: true });
    expect(await screen.findByRole("alert")).toHaveTextContent("The answering page was not found for this client.");
  });
});

/* ------------------------------------------------------------------ */
/* 4. Business and expert entities, and their profiles                 */
/* ------------------------------------------------------------------ */

describe("Entity and profile forms", () => {
  it("adds an expert through the create operation", async () => {
    api.handlers.upsert_authority_entity = () => ok();
    show(<EntityForm onOpenChange={noop} />);
    type("Name", "Alex Example");
    type("Role", "Master roofer");
    press("Add entity");
    expect(await sent("upsert_authority_entity")).toEqual({
      client_id: CLIENT,
      entity_type: "expert",
      name: "Alex Example",
      role_title: "Master roofer",
      status: "active",
    });
  });

  it("will not make an expert the centre of the map", async () => {
    show(<EntityForm onOpenChange={noop} />);
    type("Name", "Alex Example");
    tick(/centre of the map/);
    press("Add entity");
    expect(await screen.findByText("Only a business can be the centre of the map.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("corrects an entity by id, and shows a duplicate-name refusal", async () => {
    api.handlers.update_authority_entity = () =>
      refused("CONFLICT", "This client already has an entity of that type with that name.");
    show(<EntityForm onOpenChange={noop} entity={EXPERT} />);
    expect(screen.queryByLabelText("Kind")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /centre of the map/ })).not.toBeInTheDocument();
    type("Name", "Alex Q. Example");
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "former" } });
    press("Save changes");
    expect(await sent("update_authority_entity")).toEqual({
      client_id: CLIENT,
      entity_id: "e2",
      name: "Alex Q. Example",
      status: "former",
      expected_updated_at: VERSION,
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("already has an entity of that type with that name");
  });

  it("adds a profile for a chosen entity", async () => {
    api.handlers.upsert_authority_profile = () => ok();
    show(<ProfileForm onOpenChange={noop} entities={[BUSINESS, EXPERT]} />);
    type("Platform", "LinkedIn");
    type("Profile address", "https://example.invalid/in/alex");
    press("Add profile");
    expect(await screen.findByText("Choose who the profile belongs to.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Belongs to"), { target: { value: "e2" } });
    press("Add profile");
    expect(await sent("upsert_authority_profile")).toEqual({
      client_id: CLIENT,
      entity_id: "e2",
      platform_name: "LinkedIn",
      profile_url: "https://example.invalid/in/alex",
    });
  });

  it("corrects a profile by id, and shows the server's refusal", async () => {
    api.handlers.update_authority_profile = () => refused("CONFLICT", "This entity already has a profile with that address.");
    show(<ProfileForm onOpenChange={noop} profile={PROFILE} entities={[BUSINESS]} />);
    fireEvent.change(screen.getByLabelText("Official profile"), { target: { value: "eligible" } });
    press("Save changes");
    expect(await sent("update_authority_profile")).toEqual({
      client_id: CLIENT,
      profile_id: "pr1",
      sameas_eligibility: "eligible",
      expected_updated_at: VERSION,
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("already has a profile with that address");
  });
});

/* ------------------------------------------------------------------ */
/* 5. Authority opportunities                                          */
/* ------------------------------------------------------------------ */

describe("Opportunity form", () => {
  it("appends editable checklists to one opportunity without sending or advancing it", async () => {
    api.handlers.update_authority_opportunity = () => ok();
    const opportunity = { ...OPPORTUNITY, opportunity_rationale: "Existing notes" };
    show(<OpportunityForm onOpenChange={noop} opportunity={opportunity} entities={[BUSINESS]} pitchFields />);
    const notes = screen.getByLabelText("Why it is worth pursuing") as HTMLTextAreaElement;
    press("Listicle outreach");
    expect(notes.value).toMatch(/^Existing notes\n\nListicle outreach\nThird-party roundup URL/);
    expect(screen.getByRole("button", { name: "Listicle outreach (added)" })).toBeDisabled();
    press("Publisher quality review");
    press("Citation follow-up");
    expect(notes.value).toContain("Outbound link mix");
    expect(notes.value).toContain("Pursue / Hold / Decline");
    expect(notes.value).toContain("Distinct answers");
    expect(notes.value).toContain("Recheck date");
    const edited = notes.value.replace("selection rules and any fees:", "selection rules and any fees: free");
    fireEvent.change(notes, { target: { value: edited } });
    expect(api.calls).toHaveLength(0);
    press("Save changes");
    expect(await sent("update_authority_opportunity")).toEqual({
      client_id: CLIENT,
      opportunity_id: "o1",
      opportunity_rationale: edited,
      expected_updated_at: VERSION,
    });
  });

  it("keeps long notes intact and allows a checklist when space is available again", () => {
    show(<OpportunityForm onOpenChange={noop} entities={[BUSINESS]} />);
    const label = "Why it is worth pursuing";
    type(label, "x".repeat(3999));
    expect(screen.getByRole("button", { name: "Citation follow-up (no room)" })).toBeDisabled();
    expect(screen.getByLabelText(label)).toHaveValue("x".repeat(3999));
    type(label, "");
    press("Citation follow-up");
    expect(screen.getByLabelText("Stage")).toHaveValue("proposed");
    expect((screen.getByLabelText(label) as HTMLTextAreaElement).value).toContain("Prompt IDs");
    expect(api.calls).toHaveLength(0);
  });

  it("adds an opportunity with a key of its own, as proposed", async () => {
    api.handlers.upsert_authority_opportunity = () => ok();
    show(<OpportunityForm onOpenChange={noop} entities={[BUSINESS]} />);
    type("Opportunity", "Sponsor the home show");
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "media_feature" } });
    press("Add opportunity");
    const input = await sent("upsert_authority_opportunity");
    expect(input).toMatchObject({
      client_id: CLIENT,
      title: "Sponsor the home show",
      opportunity_type: "media_feature",
      opportunity_stage: "proposed",
    });
    expect(input.record_key).toMatch(/^manual:[A-Za-z0-9._:-]{8,}$/);
  });

  it("moves the stage, clears the deadline and the entity, and sends nothing else", async () => {
    api.handlers.update_authority_opportunity = () => ok();
    show(<OpportunityForm onOpenChange={noop} opportunity={OPPORTUNITY} entities={[BUSINESS]} />);
    fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "approved" } });
    type("Deadline", "");
    fireEvent.change(screen.getByLabelText("For"), { target: { value: "" } });
    press("Save changes");
    expect(await sent("update_authority_opportunity")).toEqual({
      client_id: CLIENT,
      opportunity_id: "o1",
      opportunity_stage: "approved",
      clear_deadline: true,
      clear_entity: true,
      expected_updated_at: VERSION,
    });
  });

  it("needs a title and a type, and shows a refusal from the server", async () => {
    api.handlers.update_authority_opportunity = () => refused("FORBIDDEN", "You do not have access to this client.");
    const { unmount } = show(<OpportunityForm onOpenChange={noop} entities={[]} />);
    press("Add opportunity");
    expect(await screen.findByText("Give the opportunity a title.")).toBeInTheDocument();
    expect(screen.getByText("Choose the type.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
    unmount();
    show(<OpportunityForm onOpenChange={noop} opportunity={OPPORTUNITY} entities={[BUSINESS]} />);
    type("Organization", "Greater Concord Chamber");
    press("Save changes");
    expect(await screen.findByRole("alert")).toHaveTextContent("You do not have access to this client.");
  });
});

/* ------------------------------------------------------------------ */
/* 6. Business information                                             */
/* ------------------------------------------------------------------ */

describe("Business information", () => {
  const CLIENT_ROW = {
    id: CLIENT,
    name: "Example Roofing",
    brand_name: "Example Roofing",
    legal_name: "Example Roofing LLC",
    industry: "Construction",
    hq_city: "Concord",
    timezone: "America/New_York",
    updated_at: VERSION,
  };
  const LOCATION = {
    id: "l1",
    client_id: CLIENT,
    label: "Main office",
    is_primary: true,
    business_name: "Example Roofing",
    phone: "603-555-0100",
    email: null,
    address_line1: "1 Main St",
    address_line2: null,
    city: "Concord",
    state: "NH",
    postal_code: "03301",
    country: "US",
    hours_note: null,
    updated_at: "2026-11-01T09:00:00+00:00",
  };

  it("warns that name, address and phone changes reach listings, and needs a reason", async () => {
    show(<BusinessDetailsForm onOpenChange={noop} client={CLIENT_ROW} />);
    expect(screen.getByText(BUSINESS_INFO_CAUTION)).toBeInTheDocument();
    type("Brand name", "Example Roofing & Siding");
    type("Why is this changing?", "ok");
    press("Save changes");
    expect(await screen.findByText(/Say why this is changing/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("sends the reason with only the changed business details", async () => {
    api.handlers.update_business_info = () => ok();
    show(<BusinessDetailsForm onOpenChange={noop} client={CLIENT_ROW} />);
    type("Brand name", "Example Roofing & Siding");
    type("Why is this changing?", "Client rebranded, confirmed by email on 9 December.");
    press("Save changes");
    expect(await sent("update_business_info")).toEqual({
      client_id: CLIENT,
      reason: "Client rebranded, confirmed by email on 9 December.",
      brand_name: "Example Roofing & Siding",
      expected_updated_at: VERSION,
    });
  });

  it("corrects one location by id with its own version, and shows a refusal", async () => {
    api.handlers.update_business_info = () => refused("FORBIDDEN", "This is done by a person, not by an agent account.");
    show(<LocationForm onOpenChange={noop} location={LOCATION} />);
    type("Phone", "603-555-0199");
    type("Why is this changing?", "New main line, confirmed with the owner.");
    press("Save changes");
    expect(await sent("update_business_info")).toEqual({
      client_id: CLIENT,
      reason: "New main line, confirmed with the owner.",
      location_id: "l1",
      phone: "603-555-0199",
      expected_location_updated_at: "2026-11-01T09:00:00+00:00",
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("This is done by a person, not by an agent account.");
  });

  it("gives a reason but no change: nothing is sent", async () => {
    show(<LocationForm onOpenChange={noop} location={LOCATION} />);
    type("Why is this changing?", "Just checking the form.");
    press("Save changes");
    expect(await screen.findByText(NOTHING_TO_SAVE)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it("shows what is on record, with an Edit for the business and for each location", async () => {
    api.tables.clients = [CLIENT_ROW];
    api.tables.client_locations = [LOCATION];
    show(<BusinessInfoTab />);
    expect(await screen.findByText("Example Roofing LLC")).toBeInTheDocument();
    expect(screen.getByText("1 Main St, Concord, NH, 03301")).toBeInTheDocument();
    expect(screen.getByText(BUSINESS_INFO_CAUTION)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit business details" })).toBeInTheDocument();
    press("Edit location: Main office");
    const dialog = await screen.findByRole("dialog", { name: "Edit location" });
    expect(within(dialog).getByLabelText("Phone")).toHaveValue("603-555-0100");
  });
});

/* ------------------------------------------------------------------ */
/* 7. Domains, tools, account links and client contacts                */
/* ------------------------------------------------------------------ */

describe("Domain, tool and contact forms", () => {
  it("adds a domain with its nameservers", async () => {
    api.handlers.save_domain = () => ok();
    show(<DomainForm onOpenChange={noop} />);
    expect(screen.getByText(/Never put a password, key or recovery code/)).toBeInTheDocument();
    type("Domain", "example-two.invalid");
    type("Nameservers", "ns1.example.invalid\nns2.example.invalid");
    press("Add domain");
    expect(await sent("save_domain")).toEqual({
      client_id: CLIENT,
      domain: "example-two.invalid",
      domain_nameservers: ["ns1.example.invalid", "ns2.example.invalid"],
    });
  });

  it("corrects a domain by id: a cleared expiry date becomes the clear flag", async () => {
    api.handlers.save_domain = () => ok();
    show(<DomainForm onOpenChange={noop} domain={DOMAIN} />);
    type("Expires on", "");
    type("DNS provider", "Cloudflare");
    press("Save changes");
    expect(await sent("save_domain")).toEqual({
      client_id: CLIENT,
      domain_id: "d1",
      dns_provider: "Cloudflare",
      clear_expiry: true,
      expected_updated_at: VERSION,
    });
  });

  it("shows a refusal when the domain already exists", async () => {
    api.handlers.save_domain = () => refused("CONFLICT", "This client already has that domain.");
    show(<DomainForm onOpenChange={noop} />);
    type("Domain", "example.invalid");
    press("Add domain");
    expect(await screen.findByRole("alert")).toHaveTextContent("This client already has that domain.");
  });

  it("replaces the accounts linked to a domain, role by role", async () => {
    api.handlers.set_domain_accounts = () => ok();
    const second = { ...TOOL, id: "t2", name: "Cloudflare" } as ToolRow;
    show(
      <DomainAccountsForm
        onOpenChange={noop}
        domain={DOMAIN}
        tools={[TOOL, second]}
        accounts={[{ domain_id: "d1", tool_id: "t1", account_role: "registrar" }]}
      />,
    );
    const dns = screen.getByRole("group", { name: /DNS account/ });
    fireEvent.click(within(dns).getByRole("checkbox", { name: "Cloudflare" }));
    press("Save linked accounts");
    expect(await sent("set_domain_accounts")).toEqual({
      client_id: CLIENT,
      domain_id: "d1",
      accounts: [
        { tool_id: "t1", account_role: "registrar" },
        { tool_id: "t2", account_role: "dns" },
      ],
    });
  });

  it("shows a refusal for account links, which are for people only", async () => {
    api.handlers.set_domain_accounts = () => refused("FORBIDDEN", "This is done by a person, not by an agent account.");
    show(<DomainAccountsForm onOpenChange={noop} domain={DOMAIN} tools={[TOOL]} accounts={[]} />);
    fireEvent.click(within(screen.getByRole("group", { name: /Hosting account/ })).getByRole("checkbox", { name: "Duda" }));
    press("Save linked accounts");
    expect(await screen.findByRole("alert")).toHaveTextContent("This is done by a person, not by an agent account.");
  });

  it("adds a tool, which needs a name, what it is for and an address", async () => {
    api.handlers.save_tool = () => ok();
    show(<ToolForm onOpenChange={noop} />);
    press("Add tool");
    expect(await screen.findByText("Enter the tool's name.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
    type("Tool", "Search Console");
    type("Used for", "analytics");
    type("Sign-in or home address", "https://example.invalid/gsc");
    type("What access the agency has", "Full user");
    press("Add tool");
    expect(await sent("save_tool")).toEqual({
      client_id: CLIENT,
      name: "Search Console",
      category: "analytics",
      url: "https://example.invalid/gsc",
      tool_permissions: "Full user",
    });
  });

  it("corrects a tool by id, and shows a refusal", async () => {
    api.handlers.save_tool = () => refused("CONFLICT", "This client already has a tool with that name.");
    show(<ToolForm onOpenChange={noop} tool={TOOL} />);
    fireEvent.change(screen.getByLabelText("Access"), { target: { value: "revoked" } });
    fireEvent.change(screen.getByLabelText("Website platform"), { target: { value: "" } });
    press("Save changes");
    expect(await sent("save_tool")).toEqual({
      client_id: CLIENT,
      tool_id: "t1",
      tool_access_status: "revoked",
      website_execution_platform: "",
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("This client already has a tool with that name.");
  });

  it("adds a contact without marking it verified", async () => {
    api.handlers.save_client_contact = () => ok();
    show(<ContactForm onOpenChange={noop} />);
    type("Name", "Sam Example");
    type("Email", "sam@example.invalid");
    press("Add contact");
    const input = await sent("save_client_contact");
    expect(input).toEqual({
      client_id: CLIENT,
      full_name: "Sam Example",
      client_contact_email: "sam@example.invalid",
      approval_authority: "none",
      status: "active",
    });
    expect(input).not.toHaveProperty("mark_verified");
  });

  it("corrects a contact by id; the details are marked confirmed only when the person ticks it", async () => {
    api.handlers.save_client_contact = () => refused("CONFLICT", "This client already has a contact with that email address.");
    show(<ContactForm onOpenChange={noop} contact={CONTACT} />);
    type("Email", "not-an-email");
    press("Save changes");
    expect(await screen.findByText(/Enter a valid email address/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
    type("Email", "owner@example.invalid");
    fireEvent.change(screen.getByLabelText("What they can approve"), { target: { value: "all" } });
    tick(/I confirmed these details with the client/);
    press("Save changes");
    expect(await sent("save_client_contact")).toEqual({
      client_id: CLIENT,
      contact_id: "ct1",
      client_contact_email: "owner@example.invalid",
      approval_authority: "all",
      mark_verified: true,
      expected_updated_at: VERSION,
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("already has a contact with that email address");
  });
});
