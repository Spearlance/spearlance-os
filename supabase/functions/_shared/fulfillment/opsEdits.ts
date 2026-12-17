// Fulfillment operations for creating and correcting records by hand.
//
// People and agents use the SAME operations: each one calls one typed database
// function of migration 20261211110000, which checks the caller, the client,
// the module, the values, and writes the audit row. Nothing here writes a
// table directly.
//
// Rules the database enforces (repeated here only where it saves a round trip):
//   * An agent can never mark anything verified. An agent's change to a record
//     a person verified returns that record to needs_review.
//   * A record is edited BY ID. expected_updated_at (the updated_at the editor
//     loaded) makes the save fail with CONFLICT if someone changed it since.
//   * A correction that would make a record a copy of another one is CONFLICT.
//   * Nothing is deleted. Records are archived through their state field.
//
// People-only operations (not offered as agent tools, and refused for agent
// accounts here and again in the database):
//   set_verification, update_business_info, save_client_contact,
//   set_domain_accounts.
//
// No operation accepts or returns a password, a key, a credentials note, a
// cost or any billing field.
//
// Editable text fields: leave a field out to keep it; send an empty string to
// clear it (only where the description of the field says so).

import { z } from "https://esm.sh/zod@3.23.8";
import { READ_TOOL, WRITE_TOOL } from "./opsKit.ts";
import type { OpsCaller, OpsFactory, OpsHelpers, OpsTool } from "./opsKit.ts";

// ---------------------------------------------------------------------------
// Shared pieces (same rules as core.ts)
// ---------------------------------------------------------------------------
const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const httpUrl = z.string().trim().max(2000).regex(/^https?:\/\/[^\s]+$/i, "Use a full http or https URL.");
const text = (max: number) => z.string().trim().min(1).max(max);
// A field that can be cleared: an empty string clears it.
const clearable = (max: number) => z.string().trim().max(max);
const clearableUrl = z.union([z.literal(""), httpUrl]);
// The updated_at value the editor loaded, exactly as the server returned it.
const expected = z.string().datetime({ offset: true });
const idList = (max: number) => z.array(uuid).max(max);

const VERIFICATION = ["verified", "self_reported", "provider_reported", "inferred", "needs_review", "not_found", "stale"] as const;
const provenance = {
  data_source: z.string().trim().min(1).max(120).optional(),
  source_url: httpUrl.optional(),
  verification_status: z.enum(VERIFICATION).optional(),
};

const PAGE_TYPES = ["home", "service", "location", "blog", "faq", "about", "contact", "legal", "landing", "case_study", "pillar", "other"] as const;
const CONTENT_STATUS = ["planned", "draft", "published", "needs_update", "archived"] as const;
const INDEX_STATUS = ["indexed", "not_indexed", "blocked", "unknown"] as const;
const ENGINES = ["google", "bing", "youtube", "other"] as const;
const DEVICES = ["desktop", "mobile", "not_applicable"] as const;
const INTENTS = ["informational", "navigational", "commercial", "transactional", "local", "unknown"] as const;
const KEYWORD_STATUS = ["tracked", "candidate", "paused", "retired"] as const;
const STAGES = ["problem_awareness", "solution_discovery", "provider_comparison", "purchase_decision", "post_purchase"] as const;
const QUESTION_INTENTS = ["informational", "commercial", "transactional", "navigational", "local"] as const;
const PRIORITIES = ["low", "medium", "high"] as const;
const QUESTION_STATUS = ["active", "archived"] as const;
const EVIDENCE = ["heard", "searched", "community", "inferred"] as const;
const COVERAGE = ["unknown", "unanswered", "partial", "adequate", "needs_review"] as const;
const ENTITY_STATUS = ["active", "former", "retired"] as const;
const PROFILE_TYPES = ["social", "directory", "professional", "licensing", "knowledge_base", "review_site", "other", "author_bio", "official_bio", "podcast_profile", "expert_platform"] as const;
const SAMEAS = ["eligible", "not_eligible", "unknown"] as const;
const OPPORTUNITY_TYPES = ["backlink", "citation", "media_feature", "membership", "credential", "review", "profile", "other"] as const;
const OPPORTUNITY_STAGES = ["proposed", "approved", "in_progress", "won", "lost", "dismissed", "discovered", "qualified", "closed"] as const;
const OPPORTUNITY_PROVIDERS = ["featured", "manual", "review_mining", "other"] as const;
const OPPORTUNITY_KINDS = ["media_query", "podcast", "byline", "speaking", "award", "other"] as const;
const AUTO_RENEWAL = ["on", "off", "unknown"] as const;
const ACCOUNT_ROLES = ["registrar", "dns", "hosting", "other"] as const;
const ACCESS_STATUS = ["active", "pending", "revoked", "unknown"] as const;
const PLATFORMS = ["duda", "wordpress", "webflow", "shopify", "custom", "other"] as const;
const APPROVAL_AUTHORITY = ["none", "content", "publish", "spend", "all"] as const;
const CONTACT_STATUS = ["active", "former"] as const;

// Every record type whose verification status a person can set.
const VERIFIABLE_TYPES = [
  "keyword", "keyword_target_page", "technical_seo_issue", "website_page", "buyer_question",
  "authority_entity", "authority_profile", "authority_membership", "authority_credential",
  "business_citation", "maps_listing", "media_feature", "authority_project", "authority_review",
  "backlink", "authority_opportunity", "client_domain", "tool", "expert_details", "expert_image",
] as const;
// History also covers two record types that have no verification status.
const HISTORY_TYPES = [...VERIFIABLE_TYPES, "expert_permission", "client_contact", "business_info"] as const;

const domainName = z.string().trim().min(3).max(300);
const nameserver = z.string().trim().min(3).max(253);

// Opening hours, same shape as client_locations.hours. Size-limited.
const hours = z.record(
  z.string().regex(/^(mon|tue|wed|thu|fri|sat|sun)$/),
  z.array(z.object({ open: z.string().regex(/^\d{2}:\d{2}$/), close: z.string().regex(/^\d{2}:\d{2}$/) }).strict()).max(4),
).refine((v) => JSON.stringify(v).length <= 2000, "Hours are too long.");

const PEOPLE_ONLY = "This is done by a person, not by an agent account.";

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------
const schemas = {
  save_website_page: z.object({
    client_id: uuid,
    page_id: uuid.optional(),
    url: httpUrl.optional(),
    page_type: z.enum(PAGE_TYPES).optional(),
    page_title: clearable(500).optional(),
    h1: clearable(500).optional(),
    content_status: z.enum(CONTENT_STATUS).optional(),
    index_status: z.enum(INDEX_STATUS).optional(),
    canonical_url: clearableUrl.optional(),
    content_topic: clearable(500).optional(),
    notes: clearable(8000).optional(),
    service_ids: idList(50).optional(),
    service_area_ids: idList(50).optional(),
    ...provenance,
    expected_updated_at: expected.optional(),
  }).strict().refine((v) => v.page_id !== undefined || v.url !== undefined, { message: "Give page_id to edit a page, or url to add one." }),

  update_keyword: z.object({
    client_id: uuid,
    keyword_id: uuid,
    keyword: text(300).optional(),
    search_engine: z.enum(ENGINES).optional(),
    device: z.enum(DEVICES).optional(),
    locale: z.string().trim().min(2).max(20).optional(),
    target_market: clearable(120).optional(),
    keyword_intent: z.enum(INTENTS).optional(),
    status: z.enum(KEYWORD_STATUS).optional(),
    ...provenance,
    expected_updated_at: expected.optional(),
  }).strict(),

  set_keyword_target_pages: z.object({
    client_id: uuid,
    keyword_id: uuid,
    page_ids: idList(20),
    data_source: z.string().trim().min(1).max(120).optional(),
    expected_updated_at: expected.optional(),
  }).strict(),

  save_buyer_question: z.object({
    client_id: uuid,
    question_id: uuid.optional(),
    question_text: text(1000).optional(),
    stage_key: z.enum(STAGES).optional(),
    intent: z.enum(QUESTION_INTENTS).optional(),
    topic: clearable(200).optional(),
    priority: z.enum(PRIORITIES).optional(),
    status: z.enum(QUESTION_STATUS).optional(),
    locale: z.string().trim().min(2).max(20).optional(),
    client_stage_text: clearable(200).optional(),
    evidence_type: z.enum(EVIDENCE).optional(),
    evidence_note: text(2000).optional(),
    evidence_source_url: httpUrl.optional(),
    service_ids: idList(50).optional(),
    service_area_ids: idList(50).optional(),
    page_ids: idList(50).optional(),
    ...provenance,
    expected_updated_at: expected.optional(),
  }).strict().refine((v) => v.question_id !== undefined || v.question_text !== undefined, { message: "Give question_id to edit a question, or question_text to add one." }),

  set_answer_coverage: z.object({
    client_id: uuid,
    question_id: uuid,
    coverage: z.enum(COVERAGE),
    answer_score: z.number().int().min(0).max(4).optional(),
    rationale: text(4000).optional(),
    current_answer: text(8000).optional(),
    recommended_answer: text(8000).optional(),
    answer_page_id: uuid.optional(),
    verified: z.boolean().optional(),
    method: z.string().trim().min(1).max(120).optional(),
  }).strict(),

  update_authority_entity: z.object({
    client_id: uuid,
    entity_id: uuid,
    name: text(200).optional(),
    role_title: clearable(200).optional(),
    description: clearable(4000).optional(),
    status: z.enum(ENTITY_STATUS).optional(),
    is_primary: z.boolean().optional(),
    ...provenance,
    expected_updated_at: expected.optional(),
  }).strict(),

  update_authority_profile: z.object({
    client_id: uuid,
    profile_id: uuid,
    platform_name: text(120).optional(),
    profile_url: httpUrl.optional(),
    profile_type: z.enum(PROFILE_TYPES).optional(),
    sameas_eligibility: z.enum(SAMEAS).optional(),
    ...provenance,
    expected_updated_at: expected.optional(),
  }).strict(),

  update_authority_opportunity: z.object({
    client_id: uuid,
    opportunity_id: uuid,
    title: text(300).optional(),
    opportunity_type: z.enum(OPPORTUNITY_TYPES).optional(),
    opportunity_target: clearable(2000).optional(),
    organization: clearable(200).optional(),
    opportunity_rationale: clearable(4000).optional(),
    opportunity_deadline: isoDate.optional(),
    clear_deadline: z.boolean().optional(),
    opportunity_stage: z.enum(OPPORTUNITY_STAGES).optional(),
    entity_id: uuid.optional(),
    clear_entity: z.boolean().optional(),
    service_ids: idList(20).optional(),
    data_source: z.string().trim().min(1).max(120).optional(),
    source_url: httpUrl.optional(),
    provider: z.enum(OPPORTUNITY_PROVIDERS).optional(),
    opportunity_kind: z.enum(OPPORTUNITY_KINDS).optional(),
    outlet: clearable(200).optional(),
    request_summary: clearable(1000).optional(),
    request_detail: clearable(10000).optional(),
    internal_notes: clearable(10000).optional(),
    source_link: clearable(2000).optional(),
    expected_updated_at: expected.optional(),
  }).strict(),

  update_business_info: z.object({
    client_id: uuid,
    reason: z.string().trim().min(5).max(500),
    brand_name: clearable(200).optional(),
    legal_name: clearable(200).optional(),
    industry: clearable(120).optional(),
    hq_city: clearable(120).optional(),
    timezone: clearable(64).optional(),
    location_id: uuid.optional(),
    location_label: clearable(120).optional(),
    business_name: clearable(200).optional(),
    phone: clearable(40).optional(),
    email: clearable(254).optional(),
    address_line1: clearable(200).optional(),
    address_line2: clearable(200).optional(),
    city: clearable(120).optional(),
    state: clearable(60).optional(),
    postal_code: clearable(20).optional(),
    country: clearable(60).optional(),
    hours: hours.optional(),
    hours_note: clearable(500).optional(),
    expected_updated_at: expected.optional(),
    expected_location_updated_at: expected.optional(),
  }).strict(),

  save_domain: z.object({
    client_id: uuid,
    domain_id: uuid.optional(),
    domain: domainName.optional(),
    is_primary: z.boolean().optional(),
    domain_registrar: clearable(120).optional(),
    dns_provider: clearable(120).optional(),
    hosting_provider: clearable(120).optional(),
    domain_nameservers: z.array(nameserver).max(13).optional(),
    domain_auto_renewal: z.enum(AUTO_RENEWAL).optional(),
    expiry_date: isoDate.optional(),
    clear_expiry: z.boolean().optional(),
    ...provenance,
    expected_updated_at: expected.optional(),
  }).strict().refine((v) => v.domain_id !== undefined || v.domain !== undefined, { message: "Give domain_id to edit a domain, or domain to add one." }),

  set_domain_accounts: z.object({
    client_id: uuid,
    domain_id: uuid,
    accounts: z.array(z.object({ tool_id: uuid, account_role: z.enum(ACCOUNT_ROLES) }).strict()).max(20),
  }).strict(),

  save_tool: z.object({
    client_id: uuid,
    tool_id: uuid.optional(),
    name: text(120).optional(),
    category: text(60).optional(),
    url: httpUrl.optional(),
    description: clearable(2000).optional(),
    owner: clearable(120).optional(),
    tool_account_id: clearable(200).optional(),
    tool_permissions: clearable(500).optional(),
    tool_access_status: z.enum(ACCESS_STATUS).optional(),
    website_execution_platform: z.union([z.literal(""), z.enum(PLATFORMS)]).optional(),
    verification_status: z.enum(VERIFICATION).optional(),
    expected_updated_at: expected.optional(),
  }).strict().refine((v) => v.tool_id !== undefined || v.name !== undefined, { message: "Give tool_id to edit a tool, or name to add one." }),

  save_client_contact: z.object({
    client_id: uuid,
    contact_id: uuid.optional(),
    full_name: text(200).optional(),
    client_contact_role: clearable(120).optional(),
    client_contact_email: clearable(254).optional(),
    phone: clearable(40).optional(),
    approval_authority: z.enum(APPROVAL_AUTHORITY).optional(),
    is_primary: z.boolean().optional(),
    status: z.enum(CONTACT_STATUS).optional(),
    notes: clearable(2000).optional(),
    mark_verified: z.boolean().optional(),
    expected_updated_at: expected.optional(),
  }).strict().refine((v) => v.contact_id !== undefined || v.full_name !== undefined, { message: "Give contact_id to edit a contact, or full_name to add one." }),

  set_verification: z.object({
    client_id: uuid,
    record_type: z.enum(VERIFIABLE_TYPES),
    record_id: uuid,
    verification_status: z.enum(VERIFICATION),
    source_url: httpUrl.optional(),
    note: text(2000).optional(),
  }).strict(),

  get_record_history: z.object({
    client_id: uuid,
    record_type: z.enum(HISTORY_TYPES),
    record_id: uuid,
    limit: z.number().int().min(1).max(200).default(50),
  }).strict(),
};

type In<K extends keyof typeof schemas> = z.infer<(typeof schemas)[K]>;

// ---------------------------------------------------------------------------
// Tool definitions (agent-allowed operations only)
// ---------------------------------------------------------------------------
const clientIdProp = { type: "string", format: "uuid", description: "The client's id." };
const idProp = (description: string) => ({ type: "string", format: "uuid", description });
const idsProp = (maxItems: number, description: string) => ({ type: "array", items: { type: "string", format: "uuid" }, maxItems, description });
const expectedProp = {
  type: "string",
  format: "date-time",
  description: "The updated_at value you loaded. If the record changed since, the save is refused with CONFLICT. Leave out to skip the check.",
};
// What an agent account may claim. "verified" is for people.
const AGENT_VERIFICATION = VERIFICATION.filter((v) => v !== "verified");
const provenanceProps = {
  data_source: { type: "string", maxLength: 120, description: "Where the value came from, in a few words." },
  source_url: { type: "string", maxLength: 2000, description: "A web address that supports it, if there is one." },
  verification_status: { type: "string", enum: [...AGENT_VERIFICATION], description: "An agent cannot set 'verified'. Leave out to keep the current status." },
};
const UNVERIFIED = " What you save is never verified: a person confirms it. If a person had verified the record and you change it, it returns to needs_review.";

const tools: OpsTool[] = [
  {
    name: "save_website_page",
    description: "Add ONE website page to a client's page inventory, or correct an existing page by its id (address, type, title, H1, content state, index state, canonical address, topic, staff note, linked services and service areas). This edits the inventory record only: it does not change the live website. Changing a page's address keeps the old address as an alias. Links you set are proposals and you cannot remove links a person set." + UNVERIFIED,
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        page_id: idProp("The page to edit, from list_website_pages. Leave out to add a page by url."),
        url: { type: "string", maxLength: 2000, description: "Full page address. Required when adding; when editing, a new value corrects the address." },
        page_type: { type: "string", enum: [...PAGE_TYPES] },
        page_title: { type: "string", maxLength: 500, description: "Empty string clears it." },
        h1: { type: "string", maxLength: 500, description: "Empty string clears it." },
        content_status: { type: "string", enum: [...CONTENT_STATUS], description: "'archived' retires the page record; nothing is deleted." },
        index_status: { type: "string", enum: [...INDEX_STATUS] },
        canonical_url: { type: "string", maxLength: 2000, description: "Empty string clears it." },
        content_topic: { type: "string", maxLength: 500, description: "Empty string clears it." },
        notes: { type: "string", maxLength: 8000, description: "Staff note about the page. Not shown to the client. Empty string clears it." },
        service_ids: idsProp(50, "Services this page is about."),
        service_area_ids: idsProp(50, "Service areas this page is about."),
        ...provenanceProps,
        expected_updated_at: expectedProp,
      },
      required: ["client_id"],
      additionalProperties: false,
    },
  },
  {
    name: "update_keyword",
    description: "Correct ONE existing keyword by its id: its text, search engine, device, locale, market, intent or status. Use upsert_keyword to add a keyword. Refused with CONFLICT if the corrected keyword would duplicate another keyword of the client. Status 'retired' archives it; nothing is deleted." + UNVERIFIED,
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        keyword_id: idProp("The keyword to edit, from get_seo_workbook."),
        keyword: { type: "string", maxLength: 300 },
        search_engine: { type: "string", enum: [...ENGINES] },
        device: { type: "string", enum: [...DEVICES] },
        locale: { type: "string", maxLength: 20 },
        target_market: { type: "string", maxLength: 120, description: "For example 'concord nh'. Empty string means not location-specific." },
        keyword_intent: { type: "string", enum: [...INTENTS] },
        status: { type: "string", enum: [...KEYWORD_STATUS] },
        ...provenanceProps,
        expected_updated_at: expectedProp,
      },
      required: ["client_id", "keyword_id"],
      additionalProperties: false,
    },
  },
  {
    name: "set_keyword_target_pages",
    description: "Propose the target pages of ONE keyword. For an agent this ADDS the pages as proposals; it never removes or downgrades a target page a person set (those are returned in not_removed_page_ids). A person confirms a proposal.",
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        keyword_id: idProp("The keyword, from get_seo_workbook."),
        page_ids: idsProp(20, "Page ids from list_website_pages."),
        data_source: provenanceProps.data_source,
        expected_updated_at: expectedProp,
      },
      required: ["client_id", "keyword_id", "page_ids"],
      additionalProperties: false,
    },
  },
  {
    name: "save_buyer_question",
    description: "Add ONE buyer question, or correct an existing one by its id (wording, journey stage, intent, topic, priority, status, linked services, service areas and pages), and optionally add one piece of evidence that buyers ask it. The same question again is the same record. Links you set are proposals. Status 'archived' retires it; nothing is deleted." + UNVERIFIED,
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        question_id: idProp("The question to edit. Leave out to add a question by question_text."),
        question_text: { type: "string", maxLength: 1000 },
        stage_key: { type: "string", enum: [...STAGES], description: "One of the five fixed journey stages." },
        intent: { type: "string", enum: [...QUESTION_INTENTS] },
        topic: { type: "string", maxLength: 200, description: "Empty string clears it." },
        priority: { type: "string", enum: [...PRIORITIES] },
        status: { type: "string", enum: [...QUESTION_STATUS] },
        locale: { type: "string", maxLength: 20 },
        client_stage_text: { type: "string", maxLength: 200, description: "The client's own name for the stage. Empty string clears it." },
        evidence_type: { type: "string", enum: [...EVIDENCE], description: "heard (from a real buyer), searched (search data), community (link to a public buyer question) or inferred. Adds one evidence entry." },
        evidence_note: { type: "string", maxLength: 2000 },
        evidence_source_url: { type: "string", maxLength: 2000 },
        service_ids: idsProp(50, "Services the question is about."),
        service_area_ids: idsProp(50, "Service areas the question is about."),
        page_ids: idsProp(50, "Pages that may answer it."),
        ...provenanceProps,
        expected_updated_at: expectedProp,
      },
      required: ["client_id"],
      additionalProperties: false,
    },
  },
  {
    name: "set_answer_coverage",
    description: "Record how well the client's website answers ONE buyer question. Each call adds a new evaluation; earlier ones are kept. An agent's evaluation is recorded as needs_review until a person confirms it, and the page you name is linked as a proposed candidate only.",
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        question_id: idProp("The buyer question."),
        coverage: { type: "string", enum: [...COVERAGE] },
        answer_score: { type: "integer", minimum: 0, maximum: 4 },
        rationale: { type: "string", maxLength: 4000, description: "Why you judged it this way." },
        current_answer: { type: "string", maxLength: 8000, description: "What the site says today." },
        recommended_answer: { type: "string", maxLength: 8000 },
        answer_page_id: idProp("The page that answers (or should answer) the question."),
        method: { type: "string", maxLength: 120, description: "How the judgement was made, in a few words." },
      },
      required: ["client_id", "question_id", "coverage"],
      additionalProperties: false,
    },
  },
  {
    name: "update_authority_entity",
    description: "Correct ONE existing business or expert entity by its id: name, role, description or status. Use upsert_authority_entity to add one. Refused with CONFLICT if the new name duplicates another entity of the same kind. An agent cannot change which business entity is primary. Status 'retired' or 'former' archives it." + UNVERIFIED,
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        entity_id: idProp("The entity to edit, from get_authority_map."),
        name: { type: "string", maxLength: 200 },
        role_title: { type: "string", maxLength: 200, description: "Empty string clears it." },
        description: { type: "string", maxLength: 4000, description: "Empty string clears it." },
        status: { type: "string", enum: [...ENTITY_STATUS] },
        ...provenanceProps,
        expected_updated_at: expectedProp,
      },
      required: ["client_id", "entity_id"],
      additionalProperties: false,
    },
  },
  {
    name: "update_authority_profile",
    description: "Correct ONE existing profile of an entity by its id: platform name, address, type or sameAs eligibility. Use upsert_authority_profile to add one. Refused with CONFLICT if the address belongs to another profile of the client." + UNVERIFIED,
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        profile_id: idProp("The profile to edit, from get_authority_map."),
        platform_name: { type: "string", maxLength: 120 },
        profile_url: { type: "string", maxLength: 2000 },
        profile_type: { type: "string", enum: [...PROFILE_TYPES] },
        sameas_eligibility: { type: "string", enum: [...SAMEAS] },
        ...provenanceProps,
        expected_updated_at: expectedProp,
      },
      required: ["client_id", "profile_id"],
      additionalProperties: false,
    },
  },
  {
    name: "update_authority_opportunity",
    description: "Correct ONE existing authority opportunity by its id: title, type, target, organization, rationale, deadline, stage, entity or linked services. Use upsert_authority_opportunity to add one. An agent cannot set the stage to approved or won: a person decides. Stage 'dismissed' archives it; nothing is deleted.",
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        opportunity_id: idProp("The opportunity to edit, from get_authority_map."),
        title: { type: "string", maxLength: 300 },
        opportunity_type: { type: "string", enum: [...OPPORTUNITY_TYPES] },
        opportunity_target: { type: "string", maxLength: 2000, description: "Where the opportunity is (usually a web address). Empty string clears it." },
        organization: { type: "string", maxLength: 200, description: "Empty string clears it." },
        opportunity_rationale: { type: "string", maxLength: 4000, description: "Empty string clears it." },
        opportunity_deadline: { type: "string", description: "YYYY-MM-DD." },
        clear_deadline: { type: "boolean", description: "true removes the deadline." },
        opportunity_stage: { type: "string", enum: OPPORTUNITY_STAGES.filter((s) => s !== "approved" && s !== "won") },
        entity_id: idProp("The entity it is for."),
        clear_entity: { type: "boolean", description: "true removes the entity link." },
        service_ids: idsProp(20, "Replaces the services the opportunity supports."),
        data_source: provenanceProps.data_source,
        source_url: provenanceProps.source_url,
        provider: { type: "string", enum: [...OPPORTUNITY_PROVIDERS] },
        opportunity_kind: { type: "string", enum: [...OPPORTUNITY_KINDS] },
        outlet: { type: "string", maxLength: 200, description: "Empty string clears it. Shown to the expert." },
        request_summary: { type: "string", maxLength: 1000, description: "Empty string clears it. Shown to the expert." },
        request_detail: { type: "string", maxLength: 10000, description: "Empty string clears it. Shown to the expert." },
        internal_notes: { type: "string", maxLength: 10000, description: "Empty string clears it. NEVER shown to the expert." },
        source_link: { type: "string", maxLength: 2000, description: "Empty string clears it. A learn-more link shown to the expert." },
        expected_updated_at: expectedProp,
      },
      required: ["client_id", "opportunity_id"],
      additionalProperties: false,
    },
  },
  {
    name: "save_domain",
    description: "Record ONE domain a client uses, or correct an existing one by its id: registrar, DNS provider, hosting provider, nameservers, auto-renewal and expiry date. This is a record only: it changes nothing at any registrar or DNS provider. An agent cannot change which domain is primary. Never put a password or key in any field." + UNVERIFIED,
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        domain_id: idProp("The domain record to edit. Leave out to add one by domain."),
        domain: { type: "string", maxLength: 300, description: "For example 'example.invalid'. A scheme, 'www.' or path is removed." },
        domain_registrar: { type: "string", maxLength: 120, description: "Empty string clears it." },
        dns_provider: { type: "string", maxLength: 120, description: "Empty string clears it." },
        hosting_provider: { type: "string", maxLength: 120, description: "Empty string clears it." },
        domain_nameservers: { type: "array", items: { type: "string", maxLength: 253 }, maxItems: 13 },
        domain_auto_renewal: { type: "string", enum: [...AUTO_RENEWAL] },
        expiry_date: { type: "string", description: "YYYY-MM-DD." },
        clear_expiry: { type: "boolean", description: "true removes the expiry date." },
        ...provenanceProps,
        expected_updated_at: expectedProp,
      },
      required: ["client_id"],
      additionalProperties: false,
    },
  },
  {
    name: "save_tool",
    description: "Record ONE tool or account a client uses (for example analytics, a website platform, a registrar account), or correct an existing one by its id: who owns it, the account id, what access the agency has and its state. Adding needs name, category and url. NEVER put a password, key, token or recovery code in any field: this record holds no credentials and returns none. Access status 'revoked' retires it; nothing is deleted." + UNVERIFIED,
    annotations: WRITE_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        tool_id: idProp("The tool to edit, from list_tools. Leave out to add one by name."),
        name: { type: "string", maxLength: 120 },
        category: { type: "string", maxLength: 60 },
        url: { type: "string", maxLength: 2000, description: "The tool's sign-in or home address." },
        description: { type: "string", maxLength: 2000, description: "Empty string clears it." },
        owner: { type: "string", maxLength: 120, description: "Who owns the account (client, agency, a named person). Empty string clears it." },
        tool_account_id: { type: "string", maxLength: 200, description: "The account or property id. Not a secret. Empty string clears it." },
        tool_permissions: { type: "string", maxLength: 500, description: "What access the agency has, in words. Empty string clears it." },
        tool_access_status: { type: "string", enum: [...ACCESS_STATUS] },
        website_execution_platform: { type: "string", enum: [...PLATFORMS], description: "Only for the platform the website is built on." },
        verification_status: provenanceProps.verification_status,
        expected_updated_at: expectedProp,
      },
      required: ["client_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_record_history",
    description: "Read who changed ONE record and when: each change with the actor, whether it was a person or an agent, the fields that changed with before and after values, and the verification decisions with their notes. Read-only.",
    annotations: READ_TOOL,
    inputSchema: {
      type: "object",
      properties: {
        client_id: clientIdProp,
        record_type: { type: "string", enum: [...VERIFIABLE_TYPES, "expert_permission"] },
        record_id: idProp("The record's id."),
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
      },
      required: ["client_id", "record_type", "record_id"],
      additionalProperties: false,
    },
  },
];

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------
export const editOps: OpsFactory = (h: OpsHelpers) => {
  // Refuses agent accounts before the database is asked (the database refuses
  // them again). The client check comes first so an agent learns nothing about
  // a client it does not hold.
  async function peopleOnly(caller: OpsCaller, clientId: string): Promise<void> {
    await h.assertClientAccess(caller, clientId);
    if (caller.role === "agent") h.fail("FORBIDDEN", PEOPLE_ONLY);
  }
  function noAgentVerified(caller: OpsCaller, status: string | undefined): void {
    if (caller.role === "agent" && status === "verified") {
      h.fail("FORBIDDEN", "An agent cannot mark a record verified. A person confirms it.");
    }
  }

  const handlers = {
    save_website_page(caller: OpsCaller, i: In<"save_website_page">) {
      noAgentVerified(caller, i.verification_status);
      return h.call(caller, "fulfillment_save_website_page", {
        _client_id: i.client_id,
        _url: i.url ?? null,
        _page_id: i.page_id ?? null,
        _page_type: i.page_type ?? null,
        _page_title: i.page_title ?? null,
        _h1: i.h1 ?? null,
        _content_status: i.content_status ?? null,
        _index_status: i.index_status ?? null,
        _canonical_url: i.canonical_url ?? null,
        _content_topic: i.content_topic ?? null,
        _notes: i.notes ?? null,
        _service_ids: i.service_ids ?? null,
        _service_area_ids: i.service_area_ids ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    update_keyword(caller: OpsCaller, i: In<"update_keyword">) {
      noAgentVerified(caller, i.verification_status);
      return h.call(caller, "fulfillment_update_keyword", {
        _client_id: i.client_id,
        _keyword_id: i.keyword_id,
        _keyword: i.keyword ?? null,
        _search_engine: i.search_engine ?? null,
        _device: i.device ?? null,
        _locale: i.locale ?? null,
        _target_market: i.target_market ?? null,
        _keyword_intent: i.keyword_intent ?? null,
        _status: i.status ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    set_keyword_target_pages(caller: OpsCaller, i: In<"set_keyword_target_pages">) {
      return h.call(caller, "fulfillment_set_keyword_target_pages", {
        _client_id: i.client_id,
        _keyword_id: i.keyword_id,
        _page_ids: i.page_ids,
        _data_source: i.data_source ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    save_buyer_question(caller: OpsCaller, i: In<"save_buyer_question">) {
      noAgentVerified(caller, i.verification_status);
      return h.call(caller, "fulfillment_save_buyer_question", {
        _client_id: i.client_id,
        _question_text: i.question_text ?? null,
        _question_id: i.question_id ?? null,
        _stage_key: i.stage_key ?? null,
        _intent: i.intent ?? null,
        _topic: i.topic ?? null,
        _priority: i.priority ?? null,
        _status: i.status ?? null,
        _locale: i.locale ?? null,
        _client_stage_text: i.client_stage_text ?? null,
        _evidence_type: i.evidence_type ?? null,
        _evidence_note: i.evidence_note ?? null,
        _evidence_source_url: i.evidence_source_url ?? null,
        _service_ids: i.service_ids ?? null,
        _service_area_ids: i.service_area_ids ?? null,
        _page_ids: i.page_ids ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    set_answer_coverage(caller: OpsCaller, i: In<"set_answer_coverage">) {
      if (caller.role === "agent" && i.verified === true) {
        h.fail("FORBIDDEN", "An agent cannot mark an answer evaluation verified. A person confirms it.");
      }
      return h.call(caller, "fulfillment_set_answer_coverage", {
        _client_id: i.client_id,
        _question_id: i.question_id,
        _coverage: i.coverage,
        _answer_score: i.answer_score ?? null,
        _rationale: i.rationale ?? null,
        _current_answer: i.current_answer ?? null,
        _recommended_answer: i.recommended_answer ?? null,
        _answer_page_id: i.answer_page_id ?? null,
        _verified: i.verified ?? false,
        _method: i.method ?? null,
      });
    },

    update_authority_entity(caller: OpsCaller, i: In<"update_authority_entity">) {
      noAgentVerified(caller, i.verification_status);
      return h.call(caller, "fulfillment_update_authority_entity", {
        _client_id: i.client_id,
        _entity_id: i.entity_id,
        _name: i.name ?? null,
        _role_title: i.role_title ?? null,
        _description: i.description ?? null,
        _status: i.status ?? null,
        _is_primary: i.is_primary ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    update_authority_profile(caller: OpsCaller, i: In<"update_authority_profile">) {
      noAgentVerified(caller, i.verification_status);
      return h.call(caller, "fulfillment_update_authority_profile", {
        _client_id: i.client_id,
        _profile_id: i.profile_id,
        _platform_name: i.platform_name ?? null,
        _profile_url: i.profile_url ?? null,
        _profile_type: i.profile_type ?? null,
        _sameas_eligibility: i.sameas_eligibility ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    update_authority_opportunity(caller: OpsCaller, i: In<"update_authority_opportunity">) {
      if (caller.role === "agent" && (i.opportunity_stage === "approved" || i.opportunity_stage === "won")) {
        h.fail("FORBIDDEN", "An agent cannot approve an opportunity or mark it won. A person decides.");
      }
      return h.call(caller, "fulfillment_update_authority_opportunity", {
        _client_id: i.client_id,
        _opportunity_id: i.opportunity_id,
        _title: i.title ?? null,
        _opportunity_type: i.opportunity_type ?? null,
        _opportunity_target: i.opportunity_target ?? null,
        _organization: i.organization ?? null,
        _opportunity_rationale: i.opportunity_rationale ?? null,
        _opportunity_deadline: i.opportunity_deadline ?? null,
        _clear_deadline: i.clear_deadline ?? false,
        _opportunity_stage: i.opportunity_stage ?? null,
        _entity_id: i.entity_id ?? null,
        _clear_entity: i.clear_entity ?? false,
        _service_ids: i.service_ids ?? null,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
        _provider: i.provider ?? null,
        _opportunity_kind: i.opportunity_kind ?? null,
        _outlet: i.outlet ?? null,
        _request_summary: i.request_summary ?? null,
        _request_detail: i.request_detail ?? null,
        _internal_notes: i.internal_notes ?? null,
        _source_link: i.source_link ?? null,
      });
    },

    async update_business_info(caller: OpsCaller, i: In<"update_business_info">) {
      await peopleOnly(caller, i.client_id);
      return h.call(caller, "fulfillment_update_business_info", {
        _client_id: i.client_id,
        _reason: i.reason,
        _brand_name: i.brand_name ?? null,
        _legal_name: i.legal_name ?? null,
        _industry: i.industry ?? null,
        _hq_city: i.hq_city ?? null,
        _timezone: i.timezone ?? null,
        _location_id: i.location_id ?? null,
        _location_label: i.location_label ?? null,
        _business_name: i.business_name ?? null,
        _phone: i.phone ?? null,
        _email: i.email ?? null,
        _address_line1: i.address_line1 ?? null,
        _address_line2: i.address_line2 ?? null,
        _city: i.city ?? null,
        _state: i.state ?? null,
        _postal_code: i.postal_code ?? null,
        _country: i.country ?? null,
        _hours: i.hours ?? null,
        _hours_note: i.hours_note ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
        _expected_location_updated_at: i.expected_location_updated_at ?? null,
      });
    },

    save_domain(caller: OpsCaller, i: In<"save_domain">) {
      noAgentVerified(caller, i.verification_status);
      return h.call(caller, "fulfillment_save_domain", {
        _client_id: i.client_id,
        _domain: i.domain ?? null,
        _domain_id: i.domain_id ?? null,
        _is_primary: i.is_primary ?? null,
        _domain_registrar: i.domain_registrar ?? null,
        _dns_provider: i.dns_provider ?? null,
        _hosting_provider: i.hosting_provider ?? null,
        _domain_nameservers: i.domain_nameservers ?? null,
        _domain_auto_renewal: i.domain_auto_renewal ?? null,
        _expiry_date: i.expiry_date ?? null,
        _clear_expiry: i.clear_expiry ?? false,
        _data_source: i.data_source ?? null,
        _source_url: i.source_url ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async set_domain_accounts(caller: OpsCaller, i: In<"set_domain_accounts">) {
      await peopleOnly(caller, i.client_id);
      return h.call(caller, "fulfillment_set_domain_accounts", {
        _client_id: i.client_id,
        _domain_id: i.domain_id,
        _accounts: i.accounts,
      });
    },

    save_tool(caller: OpsCaller, i: In<"save_tool">) {
      noAgentVerified(caller, i.verification_status);
      return h.call(caller, "fulfillment_save_tool", {
        _client_id: i.client_id,
        _name: i.name ?? null,
        _tool_id: i.tool_id ?? null,
        _category: i.category ?? null,
        _url: i.url ?? null,
        _description: i.description ?? null,
        _owner: i.owner ?? null,
        _tool_account_id: i.tool_account_id ?? null,
        _tool_permissions: i.tool_permissions ?? null,
        _tool_access_status: i.tool_access_status ?? null,
        _website_execution_platform: i.website_execution_platform ?? null,
        _verification_status: i.verification_status ?? null,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async save_client_contact(caller: OpsCaller, i: In<"save_client_contact">) {
      await peopleOnly(caller, i.client_id);
      return h.call(caller, "fulfillment_save_client_contact", {
        _client_id: i.client_id,
        _full_name: i.full_name ?? null,
        _contact_id: i.contact_id ?? null,
        _client_contact_role: i.client_contact_role ?? null,
        _client_contact_email: i.client_contact_email ?? null,
        _phone: i.phone ?? null,
        _approval_authority: i.approval_authority ?? null,
        _is_primary: i.is_primary ?? null,
        _status: i.status ?? null,
        _notes: i.notes ?? null,
        _mark_verified: i.mark_verified ?? false,
        _expected_updated_at: i.expected_updated_at ?? null,
      });
    },

    async set_verification(caller: OpsCaller, i: In<"set_verification">) {
      await peopleOnly(caller, i.client_id);
      return h.call(caller, "fulfillment_set_verification", {
        _client_id: i.client_id,
        _record_type: i.record_type,
        _record_id: i.record_id,
        _verification_status: i.verification_status,
        _source_url: i.source_url ?? null,
        _note: i.note ?? null,
      });
    },

    async get_record_history(caller: OpsCaller, i: In<"get_record_history">) {
      if (i.record_type === "client_contact" || i.record_type === "business_info") {
        await peopleOnly(caller, i.client_id);
      }
      return h.call(caller, "fulfillment_record_history", {
        _client_id: i.client_id,
        _record_type: i.record_type,
        _record_id: i.record_id,
        _limit: i.limit,
      });
    },
  };

  return { schemas, handlers, tools };
};
