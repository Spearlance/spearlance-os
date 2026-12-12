# Duda Partner API reference 05: auth, accounts, permissions, webhooks, AI, MCP, widgets/JS, catalogue

Source: local copies of developer.duda.co docs only (`duda-docs/reference`, `docs`, `changelog`, `llms.txt`). No web access, no Duda API calls. "not found" / "not stated" = absent from the local copies. Snapshot dated up to 2026-12-10 (latest `updatedAt` seen).

---------------------------------------------------------------------
## 1. Authentication

### 1.1 Schemes documented (exhaustive per OpenAPI `securitySchemes` across all 466 reference files)

| Scheme | Where used | Header | Obtained from |
|---|---|---|---|
| `basicAuth` (HTTP Basic, API user + password) | All 371 Partner API reference files (accounts, sites, content, collections, ecommerce, booking, membership, webhooks, AI, vibe...) | `Authorization: Basic base64(user:password)` | "API username and password. Find them in the API access section of the Business tools tab in the platform." Access must be requested: "To access the Duda API, you need to request access through your websites dashboard or submit a request to our support team." |
| `appBasicAuth` (App Store app credentials) | All 95 App Store API files | `Authorization: Basic base64(app_username:app_password)` | "username and password from the App Store developer settings" |
| `appAccessToken` (per-install token) | App Store API, alongside appBasicAuth | `X-DUDA-ACCESS-TOKEN: Bearer <token>` (apiKey in header) | "The installation's access token from the install callback". Install payload `auth`: `{type:"bearer", authorization_code, refresh_token, expiration_date}` (ms epoch). Refresh: `POST /{app_uuid}/token/refresh` with `refresh_token` in body, authenticated by appBasicAuth only. |
| MCP token / OAuth | Duda MCP server only (section 2) | `Authorization:<token>` via mcp-remote `--header`, or OAuth flow | Dashboard: Account Icon > Account Settings (MCP Server URL + Access Token) |
| SSO link (`dm_sso=`) | Browser login to editor/dashboard (not an API credential) | none; URL from `GET /api/accounts/sso/{account_name}/link` | section 3.3 |
| App iframe SSO (`secure_sig`) | Duda -> app iframe | query params | RSA signature verified with public key in app manifest (4.6) |

**Bearer / "v2" / 32-char API keys: not found.** The Partner API docs describe only HTTP Basic. `Bearer` appears only in (a) the App Store `X-DUDA-ACCESS-TOKEN: Bearer <token>` header and (b) install payload `auth.type:"bearer"`. No mention of "v2 keys", API tokens, or scoped Partner API keys. The MCP doc config uses `"Authorization:${DUDA_API_TOKEN}"` with no `Bearer` prefix shown and does not state token format/length. So a 32-char key working as `Authorization: Bearer <key>` against api.duda.co is undocumented here. Whether it is the MCP/account access token being accepted by the REST gateway is NOT stated (section 9).

Python note (docs): "All endpoints require a user-agent header to be present" (set explicit `user-agent` in Python requests).

### 1.2 Base URLs
| Env | URL |
|---|---|
| Production US | `https://api.duda.co` (primary path `https://api.duda.co/api`) |
| Production EU | `https://api.eu.duda.co` |
| Sandbox | `https://api-sandbox.duda.co` (editor sandbox `https://editor-sandbox.duda.co/login`) |
| App Store | `{base}/api/integrationhub/application`. Apps must store per-install `api_endpoint` from the install payload ("cannot be a static value"). |
| MCP | `https://mcp.duda.co/mcp` ("primary environment"; other envs: URL in Account Settings) |
| Dev Docs MCP | `https://developer.duda.co/mcp` (docs search only, no Duda data) |

Transport: HTTPS only, TLS 1.2+. Errors: HTTP 400 `{error_code, message}`; `error_code` enum: AccessForbidden, ResourceNotExist, ResourceAlreadyExist, InvalidInput, InvalidState, InternalError, UnAuthorized, TooManyRequests, EmailDomainNotValidated, InsufficientCredits. Spec codes: 400, 401, 402 (Payment Required, ErrorRDT body), 405, 429, 500. App Store: 403 "Access is denied" when scope missing.

### 1.3 Rate limits and plan/IP rules
- Global hard limit **10 API calls per second** on all endpoints; docs recommend one request per 125 ms (8/s) for batch jobs. Exceeding -> `429 Too Many Requests`.

| Endpoint | Limit |
|---|---|
| Publish Site, Unpublish Site | 20 calls/min |
| Create Site | 60 calls/min |
| Create Account | 60 calls/min |
| Refresh Collection Data by External ID | 1 call per 15 min |
| Get Contact Form Submissions | 800 calls/min |
| Analytics (reporting) | 60 calls/min |
| Form Submissions (reporting) | 300 calls/min |
| Batch Membership Invitations | 10 calls/min |
| Generate Site with AI (v1) and from Prompt (v2) | 5 sites per 10 min ("contact your Account Manager with your expected peak volume" for more) |

- Plan gating stated: Widget Builder needs "Agency Plan or Higher" / custom plan; SSO "only available to custom plan accounts"; Vibe create/publish via MCP needs Custom plan.
- IP rules / allow-listing: **not found**. Per-key scope for Partner API Basic creds: **not stated** (creds are account-wide; staff permission `API` = "Can access & reset API credentials in this account").
- Dates: returned `yyyy-mm-ddThh:mm:ss` UTC; accepted full form or `YYYY-MM-DD`.
- UI languages: ar, nl, en, en_gb, fr, de, id, it, ja, pl, pt, es, es_ar, tr.

### 1.4 App scopes (App Store only; granted at install, carried by access token)
From `app-store-scopes.md`: GET_ACCOUNT_DETAILS, GET_BLOG, UPDATE_BLOG, GET_BOOKING, UPDATE_BOOKING, GET_CARTS, GET_COLLECTION, UPDATE_COLLECTIONS, GET_CONTENT_LIBRARY, UPDATE_CONTENT_LIBRARY, GET_ECOMMERCE, UPDATE_ECOMMERCE, GET_MEMBER, UPDATE_MEMBER, GET_ORDERS, UPDATE_ORDERS, GET_PAGES, UPDATE_PAGES, GET_PAYMENT_GATEWAY, UPDATE_PAYMENT_GATEWAY, GET_PAYMENT_SESSIONS, UPDATE_PAYMENT_SESSIONS, GET_PRODUCTS, UPDATE_PRODUCTS, GET_SHIPPING_PROVIDERS, UPDATE_SHIPPING_PROVIDERS, PUBLISH_SITE, REPORTING, SITE_WIDE_HTML, UPDATE_URL_RULES, UPDATE_WEBSITE. Extra in `scopes.md`: GET_WEBSITE, GET_COMMENTS, GET_INJECT_CONTENT, UPDATE_INJECT_CONTENT, GET_BACKUP, MANAGE_BACKUPS, UPDATE_SSL, GET_DISCOUNTS, UPDATE_DISCOUNTS, GET_PAYMENT_SESSION, UPDATE_PAYMENT_SESSION (singular vs plural naming inconsistency between the two docs). "Duda currently must set scopes on your behalf." Changing scopes does not affect existing installs. Per-op mapping in 7.4; scope->webhook mapping in 4.5. App-level ops (get/update manifest, refresh token) need no scope.

---------------------------------------------------------------------
## 2. Duda MCP server

Docs: `duda-mcp-server.md`, `dudas-mcp.md`. Status: "Evolving feature (beta) - This feature is currently evolving and may change as improvements are made."

| Item | Detail |
|---|---|
| URL | `https://mcp.duda.co/mcp` (primary env; per-account URL in Account Settings for other envs) |
| Credentials | "Account Icon > Account Settings" in Duda dashboard: "your MCP Server URL and Access Token" |
| Auth method 1: OAuth | "complete the authorization flow ... only require using the MCP Server URL" (e.g. `npx mcp-remote https://mcp.duda.co/mcp`) |
| Auth method 2: direct settings | Paste MCP Server URL into the client |
| Auth method 3: token in config | `npx mcp-remote --header "Authorization:${DUDA_API_TOKEN}" https://mcp.duda.co/mcp`, `DUDA_API_TOKEN` = "your MCP token from your Duda Account Settings". Header shown WITHOUT a "Bearer" prefix; token format/length not stated. |
| Official Claude plugin | Search "Duda" in Claude plugins directory -> Add -> Connect and sign in ("no token or config file"). Claude Code: `/plugin marketplace add duda-co/duda-plugin`, `/plugin install duda@duda`. Skills: collections, bulk collection import, content library, blog, client accounts, Vibe projects. Commands: `/duda:publish`, `/duda:update-collection`, `/duda:blog`, `/duda:vibe-build`, `/duda:vibe-iterate`. |
| Clients named | Claude (plugin, Desktop, Web), ChatGPT, Cursor, OpenAI Responses API |
| Relation to REST | "Duda's MCP integration uses Duda's Partner API to let you manage websites, create content, and handle customer accounts right from your AI platform." |
| Safety | "Duda's MCP can make permanent changes to your Duda sites, including content changes, configuration updates, and account settings. Users remain responsible for verifying AI actions before execution." Support excludes third-party AI platform issues. |
| Plans/limits | "Plan availability and AI credit usage are the same as the MCP server. Creating and publishing Vibe projects need the Custom plan, and Vibe messages use AI credits." Changelog 2026-11-29: "regenerated the MCP tool catalog ... to list 173 tools across the Entry, Standard, and Full plans, with parameter details and plan availability" at `https://developer.duda.co/docs/mcp-server-reference`. |
| Tool list | **Not found locally**: `mcp-server-reference` is linked (dudas-mcp.md, changelog) but absent from the local copy and llms.txt. Only these capability groups are documented: |

| Capability group | Described as |
|---|---|
| Website Management | Retrieve website details; publish/unpublish sites |
| Content management | View/update content library; create/update collections and data |
| Blog management | View, update, create, publish, unpublish blog posts |
| Store management | Store info, manage products, order details |
| Analytics | Site statistics, monitor site activities |
| User Management | Create/manage user accounts, permissions, generate SSO links |
| Vibe sites | Create Vibe sites, build/edit with prompts, read their code |
| Page Elements | View, insert, update, duplicate, move, delete elements across pages, headers, footers |

Sample prompts: create client account; traffic stats last 30 days; create product with generated description; write blog post; update theme colors; create Vibe site; add testimonials section; add button element; list elements and update headline.

Dev Docs MCP (`docs-mcp.md`): `https://developer.duda.co/mcp`, no auth stated; config `{"mcpServers":{"duda-dev-docs":{"url":"https://developer.duda.co/mcp"}}}`. Docs search only.

Not stated: MCP rate limits, per-tool token scoping, whether the MCP token equals a REST bearer token, token expiry/rotation.

---------------------------------------------------------------------
## 3. Accounts, client permissions, team permissions

### 3.1 Accounts
| Method | Path | Notes |
|---|---|---|
| POST | `/api/accounts/create` | Body `{account_name* (<=150), first_name*, last_name*, email (<=150), account_type: STAFF\|CUSTOMER, company_name, lang, standing: ACTIVE\|SUSPENDED, status: OK\|SUSPENDED}` -> 204. "Duda doesn't email the account holder when you create or update an account." 60/min. DIY doc says only `account_name` is required (spec marks first/last name required; section 9). |
| GET | `/api/accounts/{account_name}` | Account + `accountData{basicWithOldPrices, companySize NA\|TIER_1\|TIER_2\|TIER_3, company_name, country (ISO), description, extra_description, phone_number}`; staff add `invitation_status` INVITED\|INVITATION_EXPIRED\|ACTIVE (EXPIRED = no login within the 30 days the welcome link is valid). Errors InvalidInput, ResourceNotExist, AccessForbidden. |
| POST | `/api/accounts/update/{account_name}` | Same body; "You can't change an account's name or type after it's created." 204 |
| DELETE | `/api/accounts/{account_name}` | "Permanently deletes an account." 204 |
`account_name` = "Usually the email or unique identifier ... not required to be an email"; `account_type` CUSTOMER (most common) or STAFF; names used in white-label emails and blog authorship.
Spec quirk: GET response schema keys are literally description strings ("Account first name", "Account last name", "Account name identifier") rather than `first_name`/`last_name`/`account_name`; the object doc example uses proper keys.

### 3.2 Client (CUSTOMER) site permissions
Clients get access per site; team (STAFF) members get all sites ("Currently there is not a way to allow a team member access to a subset of sites").
| Method | Path | Notes |
|---|---|---|
| POST | `/api/accounts/{account_name}/sites/{site_name}/permissions` | Body `{permissions:[...]}`; "If the user already have permissions to the sites they will be overwritten" (set semantics), 204 |
| GET | `/api/accounts/{account_name}/sites/{site_name}/permissions` | `{permissions:[...]}` |
| DELETE | `/api/accounts/{account_name}/sites/{site_name}/permissions` | Revoke, 204 |
| GET | `/api/accounts/grant-access/{account_name}/sites/multiscreen` | `[{site_name}]` accessible sites |
| GET | `/api/accounts/permissions/multiscreen` | All grantable permissions ("refresh your copy of this list regularly") |
| GET | "Retrieves all available vibe permissions" (`client-permissions-list-vibe-permissions`) | referenced in access-permissions.md; no local file, path not found |

Dependencies: cannot grant DEV_MODE without EDIT. Site-type validation: DUDAONE sites accept the full set; **Vibe** sites accept only `STATS_TAB, EDIT, PUBLISH, REPUBLISH, DEV_MODE, SEO, CUSTOM_DOMAIN, SEO_OVERVIEW` (EDIT/DEV_MODE only when Vibe client editing is enabled); violations -> 400 `InvalidInput` (e.g. BLOG, E_COMMERCE, INSITE on Vibe; DUDAONE-only perms on Mobile site). Existing grants are not migrated.
Example: `curl -u 'user:pass' -X POST https://api.duda.co/api/accounts/johnsmith@gmail.com/sites/146856ab/permissions -d '{"permissions":["EDIT","DEV_MODE","STATS_TAB"]}'`.

**Client permission enum** (list endpoint, 37 values); meanings from client-permissions-object.md (27 documented):

| Permission | Depends on | Meaning |
|---|---|---|
| STATS_TAB | none | See stats of all sites in the account |
| EDIT | BLOG, LIMITED_EDITING | Add/manage widgets, pages, popups; edit design (Site Theme) and site settings; auto-grants blog + widget content perms |
| DEV_MODE | EDIT | Edit site HTML/CSS on canvas and in Dev Mode |
| INSITE | EDIT | Site Personalization rules (popups, promotions) |
| E_COMMERCE | none | Store management: catalog, payments, orders, taxes, shipping |
| SEO | EDIT | Site/page SEO, Google tools/analytics, URL redirects |
| CUSTOM_DOMAIN | EDIT | Set/edit custom domain |
| BLOG | none | Add/edit/manage blog posts (incl. widgets in posts) |
| REPUBLISH | EDIT | Republish a live site |
| PUBLISH | none | First publish (charges account owner), republish, unpublish |
| ADD_FLEX | EDIT | Add flex sections on Classic-editor sites |
| BACKUPS | LIMITED_EDITING | Create/preview/restore/delete backups |
| RESET | LIMITED_EDITING | Reset site to a new template |
| AI_ASSISTANT | none | Use AI tools (access varies with SEO, edit, reset perms) |
| LIMITED_EDITING | none | Edit content of existing widgets, not design/delete |
| SITE_COMMENTS | none | Access/add/delete comments |
| CONTENT_LIBRARY | LIMITED_EDITING | Edit Content Library (Business Info, Text, Media, Collections) |
| EDIT_CONNECTED_DATA | none | Connect data to existing widgets ("Connect to Data") |
| MANAGE_CONNECTED_DATA | EDIT, EDIT_CONNECTED_DATA, CONTENT_LIBRARY | Add data-bound widgets; manage Dynamic Pages |
| USE_APP | LIMITED_EDITING | Use apps already on the site |
| CLIENT_MANAGE_FREE_APPS | LIMITED_EDITING | Install/uninstall/use free apps; use paid apps added by others |
| MANAGE_DOMAIN | REPUBLISH, CUSTOM_DOMAIN, LIMITED_EDITING | Change/remove/manage DNS of a domain bought via the builder |
| CONTENT_LIBRARY_EXTERNAL_DATA_SYNC | CONTENT_LIBRARY | Connect/push/pull Content Library with external tools (e.g. Google Business Profile) |
| SEO_OVERVIEW | none | View SEO summary/errors; add SEO perm to fix |
| BOOKING_ADMIN | (BOOKING_USER) | Manage all booking: staff, appointments, calendars |
| BOOKING_USER | none | Own availability, assigned appointments, settings |
| CLIENT_MANAGE_PAID_APPS | not stated | Upsell doc: needed for clients "to see an upsell option in the app store" |
| PUSH_NOTIFICATIONS, HTML_CSS | not stated | not stated (HTML_CSS only in get/grant enum, not list enum) |
| MARKETING_AUTOMATION_STATS / _CRM_MANAGE / _ADMIN | not stated | not stated |
| VIBE_MANUAL_EDIT, VIBE_THEME, VIBE_COPILOT_EDITS, VIBE_VERSIONS_HISTORY | not stated | not stated |
| COPILOT, EDITOR_COPILOT | not stated | not stated |

Enum mismatch: the list endpoint has MARKETING_AUTOMATION_STATS, VIBE_VERSIONS_HISTORY, EDITOR_COPILOT, which the get/grant schemas lack; get/grant schemas have HTML_CSS (list lacks it) and a junk trailing enum string ("SEO, E_COMMERCE , CUSTOM_DOMAIN, STATS_TAB, INSITE, BACKUPS, REPUBLISH, PUBLISH, EDIT, DEV_MODE, SITE_COMMENTS").

**Client-locked concept**: `client_locked` boolean on pages, elements, header, footer, hamburger menu: "True when the site's team locked this element for clients: clients can't edit, move or delete it or anything inside it. On the header, footer and hamburger menu, the lock covers that whole area, on every page." Page lock: "locks the page's content for clients ... The header, footer and hamburger menu have their own lock." "Only the site's team can change it: a client that sends a different value is refused with error_code AccessForbidden, and the current value is accepted." Insert with `client_locked:true` creates a locked element; a client request that locks anything is refused before insertion. (31 reference files: Pages v2, Page Elements v2.)

### 3.3 Authentication-tag endpoints
| Method | Path | Behavior |
|---|---|---|
| GET | `/api/accounts/sso/{account_name}/link` | 200 `{url}`; query `target` (default DASHBOARD), `site_name`, `initialInput`. Link TTL: not stated. Custom plan only (DIY doc). |
| POST | `/api/accounts/reset-password/{account_name}` | 200 `{expiration (int64), reset_url}`; valid 30 minutes |
| POST | `/api/accounts/{account_name}/welcome` | 200 `{expiration (int64), welcome_url}`; set-password link valid 30 days |

SSO `target` enum (15): DASHBOARD, EDITOR, STATS, RESET_SITE, SWITCH_TEMPLATE, LIGHT_EDITOR, RESET_BASIC, STORE_MANAGEMENT, SITE_OVERVIEW, SITE_SEO_OVERVIEW, SWITCH_TEMPLATE_WITH_AI, SWITCH_GENERATE_TEMPLATE_CONTENT, VIBE, SWITCH_TEMPLATE_WITH_GENERATE_FROM_PROMPT, AEO_CONTENT_SUGGESTIONS. Docs explain only SWITCH_TEMPLATE (template selection page) and SWITCH_TEMPLATE_WITH_AI (AI builder; account needs AI_ASSISTANT, EDIT and RESET). `initialInput` meaning not stated. Response URL example: `http://example.mobilewebsiteserver.com/home/site/146856ab?dm_sso=2!eyJ...`.

### 3.4 Team (STAFF) permission groups
| Method | Path | Notes |
|---|---|---|
| GET | `/api/permission-groups/permissions` | Staff permission enum |
| GET | `/api/permission-groups/default` | Duda built-in groups |
| GET | `/api/permission-groups/custom` | Custom groups |
| POST | `/api/permission-groups/create` | `{title* (<=30), group_name, color (<=22), permissions[]}` -> 200 `{group_name}` |
| GET | `/api/permission-groups/{group_name}` | `{color, group_name, permissions, title}` |
| POST | `/api/permission-groups/{group_name}/update` | same body, 204 |
| DELETE | `/api/permission-groups/{group_name}` | custom group, 204 |
| POST | `/api/permission-groups/{group_name}/accounts/{staff_member_name}/add` | "If member was already add to another group he will be moved to the new one" 204 |
| DELETE | `/api/permission-groups/{group_name}/accounts/{staff_member_name}` | remove from group, 204 |

**Staff permission enum** (36 in API; 28 documented with meaning):
| Permission | Depends on | Meaning |
|---|---|---|
| ANNOTATIONS | none | Read/add/manage comments on all sites |
| MANAGE_CATEGORY | ANNOTATIONS, LIMIT_EDITING, CONTENT_LIBRARY, BLOG, EDIT_SITES | Create/delete categories; manage Section Mode/Page Builder categories |
| CREATE_SITES | same | Create/duplicate sites; manage labels |
| DELETE_SITES | none | Delete and reset sites |
| EDIT_SITES | ANNOTATIONS, CREATE_SITES, LIMIT_EDITING, CONTENT_LIBRARY, BLOG | Edit design, pages, widgets, elements |
| WIDGETS_BUILDER (doc table: WIDGET_BUILDER) | none | Access/create custom widgets |
| MANAGE_DOMAIN | REPUBLISH, LIMIT_EDITING, CUSTOM_DOMAIN | Change/remove domain, manage DNS |
| MANAGE_STAFF | none | Add members, set/delete permission groups, edit/delete members |
| STATS | none | View stats/analytics of all sites |
| CONTENT_LIBRARY_EXTERNAL_DATA_SYNC | LIMIT_EDITING, CONTENT_LIBRARY | External data sync |
| REPUBLISH | LIMIT_EDITING | Republish; create backups |
| LIMIT_EDITING | none | Edit content of existing widgets, not design |
| CONTENT_LIBRARY | LIMIT_EDITING | Manage Content Library |
| E_COMMERCE | none | Store management |
| COPILOT | AI_ASSISTANT | Conversational AI tool: create sites, settings, account actions |
| ACTIVITY_LOG | none | Site activity log in Site Overview |
| INSTALL_APP | LIMIT_EDITING | Install/use apps; buy/upgrade paid apps |
| PRO_SETTINGS | none | Account domain, brand colors, logo, emails |
| VIEW_APP | LIMIT_EDITING | Browse App Store, no install/buy |
| DEV_MODE | ANNOTATIONS, LIMIT_EDITING, CONTENT_LIBRARY, BLOG, EDIT_SITES | HTML/CSS and Dev Mode |
| MARKETING | same | SEO, Google tools, redirects, Site Personalization |
| AI_ASSISTANT | none | Use AI tools |
| API | none | "Can access & reset API credentials in this account" |
| MANAGE_CUSTOMERS | none | Add/edit/delete clients |
| PUBLISH | REPUBLISH, LIMIT_EDITING | First publish, republish, unpublish, upgrade subscription |
| CUSTOM_DOMAIN | REPUBLISH, LIMIT_EDITING | Set/edit custom domain |
| BLOG | none | Blog access |
| BOOKING_ADMIN | none | Manage booking |
| PUSH_NOTIFICATIONS, ACCOUNT_ADDONS_AND_CREDITS, MARKETING_AUTOMATION_STATS/_CRM_MANAGE/_ADMIN, VIBE_MANUAL_EDIT, VIBE_THEME, VIBE_COPILOT_EDITS | not stated | not stated |

Wallet-based AI spend caps for clients: section 5.3.

---------------------------------------------------------------------
## 4. Webhooks

### 4.1 Registration API (Partner API, Basic auth)
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/sites/multiscreen/webhooks/event-types` | `{results:[string]}` supported event types (authoritative live list) |
| POST | `/api/sites/multiscreen/webhooks` | Create: `{endpoint*, event_types*[>=1], resource_type*: SITE\|ACCOUNT, resource_id, external_id}` -> 200 webhook |
| GET | `/api/sites/multiscreen/webhooks/{id}` | Get |
| PUT | `/api/sites/multiscreen/webhooks/{id}` | Update; omitted fields unchanged; `{active, endpoint, event_types, external_id}` |
| DELETE | `/api/sites/multiscreen/webhooks/{id}` | Delete (200) |
| POST | `/api/sites/multiscreen/webhooks/query` | Filter `{active, event_types[], external_id, resources[{resourceId,type}], limit 1-200 (100), offset}` -> `{limit, offset, results[], total_responses}` |
| POST | `/api/sites/multiscreen/webhooks/dead-letters/query` | `{event_types[], failed_from, failed_to, resources[], limit 1-200 (100), offset}` -> items `{id, failed_at, payload, reason, webhook{id,endpoint,event_type,resource}}` |
| POST | `/api/sites/multiscreen/webhooks/dead-letters/retry` | `{ids[<=100]}` 204; retried items removed immediately; a new dead letter is created if it fails again |
| POST | `/api/sites/multiscreen/webhooks/dead-letters/delete` | `{ids[<=100]}` 204 |
Webhook object `{id (int64, immutable), active, endpoint, event_types[], external_id, resource{resourceId, type: SITE|ACCOUNT|PRODUCT}}`. Docs: "You do not need to contact support to enable webhooks". `resource_type: ACCOUNT` -> omit resource_id ("Duda identifies the account from your API credentials"). `resource_id` for SITE presumed site_name (not stated explicitly). Whether an ACCOUNT webhook receives site-level events: not stated.

### 4.2 Delivery, signing, retries
- Delivery: HTTP POST to `endpoint`, JSON envelope (4.3).
- **Signing for REST-registered webhooks: not found.** The only documented signature is for **App Store lifecycle events**: header `x-duda-signature` = `base64(hmac-sha256(secret-key, x-duda-signature-timestamp + "." + raw body))`, secret from app-developer-support@duda.co, "decoded using base64 and UTF-8"; compare constant-time. Whether general webhooks use it: not stated.
- Retries: **no schedule/count documented**. Failed deliveries go to a dead-letter queue managed via API (4.1). Lifecycle events: 200 required, 60 s timeout, "We have no retry policies for lifecycle events".
- Delivery timeout, ordering, idempotency key for webhooks: not stated.
- App-manifest webhooks (`webhooks.endpoint` + `events[]`): registered at install only; manifest changes do not affect existing installs; limited by scopes.

### 4.3 Envelope
```json
{ "data": <event specific>, "source": {"type":"EDITOR|API","account_name":"user@x.com"} | null,
  "resource_data": {"site_name":"...", "external_id":"..."},
  "event_type": "PUBLISH", "event_timestamp": 1532467846492,
  "resource_type": "site" }
```
Timestamps = epoch ms. `resource_type` only on some site events. AI-credit events: `source:null`, `resource_data:{}`.

### 4.4 Event types and payloads
| Event type | Fires when | `data` | Notes |
|---|---|---|---|
| PUBLISH | Site published (editor/API) | `{republish, first_publish}` | publish after an unpublish: both false; resource_type "site" |
| UNPUBLISH | Site unpublished | bare epoch-ms number | |
| CONTACT_FORM_SENT_V2 | Form submission | `{utm_campaign,utm_source,utm_medium,utm_term,utm_content, additionalParams{utm_*}, fieldsData:[{field_label,field_value,field_type,field_key,field_id}], recipients[], emailSubject, emailSender, pageName}` | `source:null`. Legacy CONTACT_FORM_SENT named in scopes, no payload doc |
| SITE_CREATED | Site created | none | |
| DOMAIN_UPDATED | Domain changed | `{domain\|null, sub_domain, alternate_domains[]}` | |
| CERTIFICATE_CREATED | SSL cert generated | `{id, domains[], deployment_status PENDING\|DEPLOYED\|FAILED, created}` | no event on 3-month auto-renew |
| CERTIFICATE_DELETED | SSL cert deleted | `{id, domains[], created}` | |
| SITE_PLAN_CHANGED | Plan changed | `{newPlanId, siteAlias, previousPlanId}` | |
| SITE_RESTORED | Backup restored | epoch ms | |
| SITE_RESET | Site reset | `{old_template_id, new_template_id}` | |
| SITE_TEMPLATE_SWITCHED | Template switched | `{old_template_id, new_template_id}` | |
| PAGE_PUBLISHED | Page published | not found (`webhooks-page-reference` not local) | |
| SIMPLE_EDITOR_WIZARD_COMPLETED | Wizard done | `{}` | source EDITOR\|API |
| CONTENT_LIB_CHANGED / CONTENT_LIB_PUBLISHED | Content library edited / published | `{location_data{phones,emails,social_accounts,address_geolocation,geo,logo_url,business_hours,schema,label,address}, additional_locations[], site_texts{overview,services,custom,about_us}, business_data{name,logo_url,data_controller}, site_images[{label,url,alt}]}` | |
| CONTENT_COLLECTION_FORM_SUBMITTED | Client submits content collection form | `{submitted_at, business_name, business_type, business_address, location_title, logo_url, social_accounts, emails[{label,value}], phone_numbers[{label,value}], custom_questions[{label,value}], media_files[{name,type IMAGE\|FILE,url}]}` | unfilled fields omitted; CDN URLs do not expire |
| BLOG_CREATED | Blog added | `null` | |
| BLOG_POST_PUBLISH | Post published | `{title, republish, first_publish}` | |
| COLLECTION_CREATED / COLLECTION_UPDATED | Collection created/updated | `{name, fields[{name,type}], static_page_bindable, external_details{enabled}}` | |
| COLLECTION_DATA_CHANGED | Data changed | `{collection_name}` | also fires with row events; reorder / field removal fire only this |
| COLLECTION_DELETED | Collection deleted | `{name}` (doc table says collection_name) | |
| COLLECTION_ROW_ADDED / _UPDATED / _DELETED | Rows changed (user-defined collections only; one event per API call/CSV import) | `{collection_name, collection_id, row_ids[], row_count}` | resource_data adds `site_display_name, default_domain, domain`; max 1,000 row_ids |
| DOMAIN_PURCHASED / DOMAIN_AUTO_RENEW_ON / DOMAIN_AUTO_RENEW_OFF / DOMAIN_CANCELED | Purchased-domain events | `{domainName, sitePlan}` | source null; sitePlan typed boolean in table, int (802) in example |
| NEW_CONVERSATION, NEW_COMMENT, CONVERSATION_UPDATED, COMMENT_EDITED, COMMENT_DELETED | Site comments | payload not found | app scopes GET_WEBSITE / GET_COMMENTS |
| MEMBER_CREATED / MEMBER_UPDATED / MEMBER_DELETED | Membership | payload not found | scope GET_MEMBER |
| BRANDING_CHANGED | Branding | payload not found | no scope needed |
| ECOMM_STORE_CREATED / ECOMM_STORE_DELETED | Native store | `{}` | |
| ECOMM_PRODUCT_CREATED / _UPDATED / _DELETED | Product | product `{id,name,type,description,seo{product_url,title,description},status,sku,images[],prices[{currency,price,compare_at_price}],external_id,options,product_customizations,...}` | |
| ECOMM_PRODUCT_BATCH_DELETED | Bulk delete (Partner batch delete or multi-delete in editor) | `{products:[{id,external_id}]}` | until Nov 20 2026 each product also sent ECOMM_PRODUCT_DELETED |
| ECOMM_ORDER_CREATED / _UPDATED / _PAID / _PAYMENT_FAILED / _CANCELLED | Order lifecycle | order `{source, mode, id, external_id, status, email, ...}` | PAID when `payment.status` -> PAID; CANCELLED moves payment to REFUNDED if refunded |
| ECOMM_FULFILLMENT_CREATED / ECOMM_FULFILLMENT_UPDATED | Fulfillment | fulfillment object | headings say "Order Fulfillment"; event strings are ECOMM_FULFILLMENT_* |
| ECOMM_SUBSCRIPTION_CREATED / _RENEWED / _PAYMENT_FAILED / _CANCELLATION_REQUESTED / _CANCELLATION_REVERTED / _CANCELLED | Subscription | subscription object | |
| ECOMM_CATEGORY_CREATED / _UPDATED / _DELETED / ECOMM_CATEGORY_BATCH_DELETED | Category | category object | batch event replaces per-category deletes |
| ECOMM_REFUND_CREATED | Refund | `{id, order_id, transaction_id, reason, items[{id,quantity,amount,taxes[]}], currency, tax_provider{}, subtotal, taxes[], total, created}` | |
| ECOMM_CART_ABANDONED | Cart abandoned | `{id, email, customer_accepts_email_marketing, customer_accepts_sms_marketing, customer_accepts_marketing, items[{product_id,quantity}]}` | |
| AI_CREDITS_ACCOUNT_THRESHOLD_REACHED | Agency pool hits 80/95/100% used | `{threshold}` | ACCOUNT-scoped hooks only |
| AI_CREDITS_WALLET_THRESHOLD_REACHED | Client wallet hits 80/95/100% | `{threshold, wallet_id, wallet_name, recurrence_balance, topup_balance}` | decimal-string balances |
| AI_CREDITS_WALLET_CREDITS_ADDED | positive `POST .../credits` | `{wallet_id, wallet_name, credit_type RECURRENCE\|TOPUP, amount, recurrence_balance, topup_balance}` | |
| AI_CREDITS_WALLET_CREDITS_RESET | monthly refill on `recurrence_day` | `{wallet_id, wallet_name, recurrence_balance, topup_balance}` | fires even if already full |
| AI_CREDITS_WALLET_DELETED | Wallet deleted | `{wallet_id, wallet_name}` | |
Form submissions arrive via CONTACT_FORM_SENT_V2 (and reporting endpoints). AI-credit hooks do NOT fire on Partner API wallet create/update/assign/unassign/remove-credits. No webhook found for: unpublish-by-API distinction beyond `source.type`, redirect/URL-rule changes, theme changes, element/page content edits (only PAGE_PUBLISHED/PUBLISH).

### 4.5 App scope -> webhook mapping (scopes.md)
| Scope | Webhooks |
|---|---|
| (none) | BRANDING_CHANGED |
| GET_WEBSITE | PUBLISH, UNPUBLISH, CERTIFICATE_CREATED, CERTIFICATE_DELETED, PAGE_PUBLISHED, SITE_RESTORED, NEW_CONVERSATION, NEW_COMMENT, CONVERSATION_UPDATED, COMMENT_EDITED, COMMENT_DELETED |
| UPDATE_WEBSITE | DOMAIN_UPDATED |
| PUBLISH_SITE | PUBLISH, UNPUBLISH, DOMAIN_UPDATED, BLOG_POST_PUBLISH |
| GET_COMMENTS | the five comment events |
| GET_CONTENT_LIBRARY / UPDATE_CONTENT_LIBRARY | CONTENT_LIB_PUBLISHED, CONTENT_LIB_CHANGED |
| REPORTING | CONTACT_FORM_SENT, CONTACT_FORM_SENT_V2 |
| GET_BACKUP / MANAGE_BACKUPS | SITE_RESTORED |
| GET_PRODUCTS | ECOMM_PRODUCT_CREATED/UPDATED/DELETED, ECOMM_CATEGORY_CREATED/UPDATED/DELETED |
| GET_ORDERS | ECOMM_ORDER_CREATED/PAID/UPDATED |
| GET_MEMBER | MEMBER_CREATED/UPDATED/DELETED |

### 4.6 App lifecycle callbacks (manifest URLs, not REST webhooks)
- `installation_endpoint` payload `{auth{type:"bearer", authorization_code, refresh_token, expiration_date}, api_endpoint, installer_account_uuid, account_owner_uuid, user_lang, app_plan_uuid, recurrency ANNUAL|MONTHLY|null, site_name, free, configuration_data}`. 200 required; 60 s; no retries.
- `updowngrade_installation_endpoint` `{app_plan_uuid, recurrency, site_name}`; `uninstallation_endpoint` `{site_name, free}`.
- App iframe SSO: `{base_sso_url}?site_name&timestamp&lang&is_white_label&editor_origin&sdk_url&current_user_uuid&secure_sig`; verify the Base64/URL-encoded RSA `secure_sig` with the manifest public key.

---------------------------------------------------------------------
## 5. AI endpoints

Auth for all: Basic (Partner API). AEO site endpoints return an error with empty `errors` when "the caller can't access the site".

### 5.1 Site generation (async)
| Method | Path | Purpose |
|---|---|---|
| POST | `/api/async-tasks/generate-site-with-ai` | Generate a site with AI; optionally based on a template (`template_alias`; `template_id` deprecated) |
| POST | `/api/async-tasks/v2/generate-site-with-ai` | "Generate a site with AI from a prompt": AI planner runs on `instructions`, then creates site and pages. Body `{business_data, instructions}`, both required |
| GET | `/api/async-tasks/{task_id}` | Poll: `{id, type GENERATE_SITE_WITH_AI\|GENERATE_SITE_FROM_URL\|IMPORT_CONTENT_FROM_URL\|CLASSIC_TO_FLEX_MIGRATION, status CREATED\|IN_PROGRESS\|COMPLETED\|FAILED, created_at, finished_at, result{site_name}, error{message}}` |
v1 body: `business_data{category, data_controller (<=250), description, logo_alt_text, logo_url, name, service_area, tone_of_voice CONVERSATIONAL|HUMOROUS|ENTHUSIASTIC|INFORMATIVE|PROFESSIONAL|WITTY|AUTHORITATIVE}`, `custom_instructions (<=2000)`, `additional_ai_context{instructions, max_pages, pages[{title,description,imageAttachmentUrl}]}`, `page_limit`, `included_urls[]`, `excluded_urls[]`, `source_url`, `default_domain_prefix`, `do_not_gen_ssl`, `labels[]`, `lang`, `site_data{account_name, editor SIMPLE|ADVANCED|ADVANCED-2.0|VIBE, external_uid, google_tracking_id, googletagmanager_container_id[], piwik_id, site_domain, site_seo{title,description,og_image,no_index}, site_business_info{address,business_name,email,phone_number,...}, schemas{local_business}, site_alternate_domains{domains,is_redirect}, removeBizInfos}`, `theme{colors[{id,label,value}], text{default,h1..h6,paragraph}, buttons, background}`. A Vibe template creates a Vibe site and rejects `url, lang, xframe_options`, a `site_data.editor` other than VIBE, and `piwik_id, site_seo, removeBizInfos, schemas, site_business_info`; omit template plus `editor: VIBE` = blank Vibe site.
Async pattern: submit -> task id -> poll "every few seconds" within the 10 rps limit until `COMPLETED`/`FAILED` (`finished_at` present). Limit 5 sites per 10 min. `InsufficientCredits` is a defined `error_code`; credit cost per generation: not stated.
Template population (building-ai-ready-templates.md): fills text/images/icons in place, may rename pages, creates no new pages; unsupported widgets (Restaurant Menu, Mega Menu, Custom Links; custom widgets "mostly skipped") keep content; widgets fully connected to Collection/Business Info and dynamic pages are untouched; inline binding IS replaced; store and blog content not generated; multi-language templates unsupported; use the "skip element" toggle and mark template AI-ready; theme colors via `instructions` text or Theme object (Color 1 main text, 2 buttons/secondary text, 3 primary background, 4-5 backgrounds, 6+ accents).

### 5.2 Vibe agent conversations (how-to doc only; the conversation reference pages are not local)
Vibe site (`editor:"VIBE"`) agent over HTTP: build mode only, no plan mode, no streaming, post-and-poll, one turn at a time per site, "Each turn takes tens of seconds to several minutes", uses AI credits.
| Method | Path | Notes |
|---|---|---|
| POST | `/api/sites/multiscreen/{site}/conversations` | Create (free, runs nothing): `{id, state:idle, created_at, last_activity_at}`; title set after first turn; persists until site deleted; no rename/delete |
| GET | `/api/sites/multiscreen/{site}/conversations` | Bare array, newest activity first |
| GET | `/api/sites/multiscreen/{site}/conversations/{id}` | `state`: `in_progress` \| `idle` \| `waiting_for_answer` |
| POST | `/api/sites/multiscreen/{site}/conversations/{id}/items` | 202 `{state:in_progress}`; `content:[{type:"text",text}, {type:"file",url}]` (max one text part, any number of public http/https file URLs) or answer parts |
| GET | `/api/sites/multiscreen/{site}/conversations/{id}/items?limit&cursor` | Log oldest first `{results, limit, next_cursor, state}`; `limit` bounds DB rows not items; types message/file/interaction_request/answer; ignore unknown types |
| POST | `/api/sites/multiscreen/{site}/conversations/{id}/cancel` | 204, eventual; no-op if idle |
Interaction answers: `{type:"answer", request_id, approved:true|false}` for kind `approval` (schema change / site plan) and `credential` (use of env vars); `{type:"answer", request_id, answers:[{question_id, selected_label | selected_labels | other_text | skipped}]}` for kind `question` (answer whole card in one POST). Plain text while a request is open starts a new turn and leaves the request unanswered forever. Errors: HTTP 400 `InvalidInput` / `InvalidState` (turn running; already-settled request; non-Vibe site "This site type has no conversational agent") / `ResourceNotExist`; 401 bad creds; agent failures collapse to "The agent rejected the request".
Vibe files (reference present): `GET /api/sites/multiscreen/{site_name}/files?path_prefix=` (list visible source: `client/src/` + `server/api/` for v1 templates, `src/` for v2; excludes `.gitkeep`, `forms.json`, generated DB row types) -> `{files:[{path,size_bytes}]}`; `GET /api/sites/multiscreen/{site_name}/files/content?path=...` (1-20 `path` params; missing/invisible paths omitted silently) -> `{files:[{path,size_bytes,content}]}`. 400: missing path, >20 paths, no access, no Vibe workspace/editor version. Read-only; no write-files REST endpoint found (edits go through the conversation agent).
Related: client permissions for Vibe (3.2), SSO `target=VIBE`, MCP Vibe tools (section 2).

### 5.3 AI credits (wallets, `/api/ai-credits/wallets`)
"A wallet holds no money: it tracks how much of your pool one client has drawn, and stops the client's next AI action once it cannot cover it. Your own pool still caps everyone: if it is empty every client is blocked." API calls made for a client keep running when the client is cut off; only editor AI actions are blocked.
| Method | Path | Notes |
|---|---|---|
| POST | `/api/ai-credits/wallets` | Create; all fields optional `{name<=255, recurrence_amount, recurrence_day 1-31 (default today UTC), topup_balance}`; NOT idempotent; error `no_credit_pool` |
| GET | `/api/ai-credits/wallets` | Newest first; `limit` default 100 max 500; `cursor` = previous `next_page`; `account_name` filter |
| GET / PUT / DELETE | `/api/ai-credits/wallets/{wallet_id}` | PUT: raising `recurrence_amount` adds the difference now, lowering clamps; DELETE cuts off assigned clients |
| POST | `/api/ai-credits/wallets/{wallet_id}/credits` | `{amount (signed decimal string, <=2 decimals, <=99999999.99, nonzero), type RECURRENCE\|TOPUP}`; "For corrections only - AI usage is deducted automatically"; never below zero |
| POST | `/api/ai-credits/wallets/{wallet_id}/accounts` | Assign client `{account_name}`; one client per wallet, one wallet per client; moving = unassign + assign |
| DELETE | `/api/ai-credits/wallets/{wallet_id}/accounts/{account_name}` | Unassign (keeps credits); unassigned client cannot start editor AI actions |
Wallet `{id, name, recurrence_amount, recurrence_balance, recurrence_day, topup_balance (never expires), assigned_accounts[{account_name}], created_at, updated_at}`, amounts are decimal strings. Errors: wallet_not_found, account_not_client, account_already_assigned, wallet_has_account, account_not_on_wallet, invalid_value, no_credit_pool. Agency pool = monthly plan allowance + top-ups (daily credits not counted). Credit cost per AI action: not stated.

### 5.4 AI Visibility / AEO (renamed from "AI Insights" in changelog 2026-11-08)
Models enum: CHAT_GPT, GEMINI, GOOGLE_AI_OVERVIEW, GOOGLE_AI_MODE, PERPLEXITY, MICROSOFT_COPILOT (new projects track ChatGPT + Gemini). Paths relative to `/api/sites/multiscreen/{site_name}/aeo` unless noted. Error codes: AeoPlanNotFound, AeoProjectNotFound, AeoSitesLimitExceeded, AeoUpgradeRequired, AeoRunsLimitExceeded, AeoActivationInProgress, AeoPromptDuplicate, AeoPromptsLimitExceeded, AeoRefreshNotIncluded, AeoPlanLimitExceeded, AeoAccountRefreshLimitExceeded, AeoSiteRefreshLimitExceeded, AeoCompetitorDomainRequired (422), InvalidState (422).
| Method | Path | Purpose and key facts |
|---|---|---|
| POST | `/aeo` | Activate AEO for a site. Async: 202 empty body, "takes several minutes"; poll GET until `ACTIVATION_COMPLETED`. Body `{country_code* (ISO alpha-2), brand_name, brands[{name*,domains*[]}]<=5, cities[]<=5, prompts[{text*}]<=25}`; suggestions fill to 15 prompts; counts toward plan site allowance (custom plans reserve one full scan per cycle from run pool); existing project -> 202 again, body ignored |
| GET | `/aeo` | Status NOT_STARTED, ACTIVATION_STARTED, ACTIVATION_COMPLETED, ACTIVATION_STALLED, DEACTIVATED, UNKNOWN; never 404 |
| PATCH | `/aeo` | `{status: DEACTIVATED\|ACTIVATION_STARTED}` pause/resume (resume re-checks limits) |
| GET / POST | `/aeo/brands` | List (own brand + <=10 competitors) / add competitor `{name<=100, domain}` -> 201 `{id}` |
| PATCH / DELETE | `/aeo/brands/{brand_id}` | Update/delete competitor; own brand immutable; 409 + `Retry-After` during ~1 min recalc; deleting last competitor makes on-site recs 422 |
| GET / POST | `/aeo/prompts` | List (`archived`, `limit` 1-500 default 50, `offset`) / add `{country_code, prompts[{text}]}` -> 201 ids; limit per country; each prompt raises every run's cost (prompts x models) |
| GET | `/aeo/prompts/suggestions` | Suggested prompts with `volume`, unpaged |
| POST | `/aeo/prompts/{prompt_id}/archive` , `/reactivate` | Stop/resume tracking; history kept |
| POST | `/aeo/refresh-runs` | Manual run of every active prompt on every model, 204; cost = prompts x models chats against account monthly refresh allowance and site limit |
| GET | `/aeo/prompts/{prompt_id}/answers` | `from`,`to` (YYYY-MM-DD, <=366 days), `model`, `limit`, `offset`; items `{answer, brands_mentioned[{id,name,domains,is_own,position}], date, mentioned, model_domain, prompt, source_domains[]}` |
| GET | `/aeo/visibility` | Brand visibility + top-10 cited source domains; filters `models[]`,`geos[]`; brand `{visibility %, share_of_voice, mention_count, position}` |
| GET | `/aeo/tracked-prompts` | Own brand per prompt `{ai_visibility_score, sentiment (50 = neutral), position, volume}`, top 25 |
| GET | `/aeo/recommendations?type=on-site\|off-site` | Always last 30 days; on-site needs site Blog or SEO permission + >=1 competitor domain (types `Blog`, `Site Page`); off-site up to 10 third-party opportunities; items `{impact HIGH\|MEDIUM\|LOW, suggestion, type}` |
| GET | `/aeo/report` | Combined report; `from,to,brands (0-9, def 4),chats (0-10, def 2),models,geos,include_recommendations`; uses no report allowance |
| GET / PUT | `/aeo/cities`, `/aeo/geos`, `/aeo/models` | Get/replace target cities (<=5), additional countries (PUT adds or DELETES prompts; removing a country deletes its prompts and history, irreversible), tracked models |
| GET | `/aeo/current-usage` | Site usage vs per-site limits: prompts, models, geos, refresh_runs, `current_refresh_run_chats` |
| GET | `/api/aeo/usage` | Account: `sites`, `one_time_reports` (self-serve plans), `runs` (custom plans), `refresh_chats`; `limit:null` = unlimited |
| POST | `/api/aeo/reports` | One-time report for ANY domain `{domain*, country_code, brand_name, brands<=5, cities<=5, ai_models, prompts<=25}` -> 201 `{id}`; async "several minutes", no status field (read via GET); consumes one report of the monthly allowance (>25 prompts or over plan count -> 403) |
| GET | `/api/aeo/reports`, `/api/aeo/reports/{report_id}` | List newest first / get (same params as site report) |
Cost unit = "chats" = prompts x AI models (x countries for a full scan). Numeric plan limits: not stated. SSO target `AEO_CONTENT_SUGGESTIONS` exists. Changelog 2026-10-14 lists these endpoints under old "aeo-*" slugs; reference now uses `ai-visibility-*`.

### 5.5 Not found
No Duda REST endpoints for generic AI text generation, alt-text generation, SEO meta generation, or translation exist in the local docs. Only: site generation (5.1), Vibe agent (5.2), AI-credit wallets (5.3), AEO (5.4). Popups have translate/retranslate endpoints (changelog 2026-10-14; files not in this prefix set; AI use not stated). MCP product-description generation is done by the host LLM, not a Duda endpoint.

---------------------------------------------------------------------
## 6. Custom widgets and site JavaScript

### 6.1 What the REST API can and cannot do (Page Elements V2, Basic auth)
Element type enum (56 values) includes `CUSTOM_WIDGET` and `HTML` (alongside SECTION, HEADER, FOOTER, FORM_ELEMENT, PARAGRAPH, IMAGE, BUTTON, VIDEO, BOOKING, ...). Endpoints under `/api/sites/multiscreen/v2/{site_name}/...`: get/insert/update/batch-update/delete/duplicate/move for page, header and footer elements; insert section; anchors; binding options.

| Capability | CUSTOM_WIDGET | HTML |
|---|---|---|
| Read (GET page/header/footer elements) | yes | yes |
| Insert (`POST .../pages/{page_uuid}/elements`, header/footer variants) | yes: `element_type` required; `parent_id`, `next_sibling_id`, `name`, `custom_class_names`, `client_locked`, `props` | yes (same fields) |
| Update, batch update, duplicate, move, delete | yes | yes |
| Content props | `props.data = {widget_id, widget_version, widget_config{}}`. `widget_config` is "the instance's content values, keyed by the widget's content field names. Sending it replaces the whole config: a key left out goes back to the widget's default, not to its stored value, so send the full config from GET with your changes. Leaving `widget_config` out keeps the stored config; `{}` resets every key to its default" | `props.data = {content: string}`: "Raw HTML content of the widget. Stored as-is; scripts and arbitrary markup are allowed." |
| Style props | alignment, animation, breakpoint_overrides, flex, size, spacing (no background/border) | those plus background, border |
| Create/upload a widget definition (its HTML/CSS/JS/field schema) | **not found**: widgets are built only in the dashboard Widget Builder (Team > Widget Builder; "Agency Plan or Higher", custom plan) | n/a |
| Discover valid `widget_id`/`widget_version` | **not found** (no list-widgets endpoint locally; copy from an existing element via GET) | n/a |
| Validation of HTML/script content | not stated beyond "stored as-is" | |
AI template population mostly skips custom widgets (5.1).

Site-wide script/HTML injection:
- Partner API (Basic): no site-wide head/body script endpoint found in these files; the HTML element (including inside header/footer element trees) is the REST route for `<script>`/embed code. Site update/SEO endpoints (not in my prefix set) may expose more: not checked.
- App Store API (needs app creds + install token + scope SITE_WIDE_HTML): `POST /site/{site_name}/sitewidehtml` `{markup, location: "CONTENT_END" | "BODY"}` (CONTENT_END for Content Flow tags that inherit Global Design; `<script>` via `BODY`), `GET .../sitewidehtml/list`, `GET/PUT/DELETE .../sitewidehtml/{site_wide_uuid}`, `POST .../sitewidehtml/{site_wide_uuid}/publish`. Rendered at end of `<body>` on all pages; "Updating the code requires to republish the site"; POSTing empty string removes. Floating widgets must register with the editor: `window.dmAPI.registerExternalRuntimeComponent({appUuid, elements:[{selector, contextMenuItem:[{label{branded{en},wl{en}}, ssoPostFix, queryParams[]}]}]})`.

### 6.2 Custom widget runtime (JS function `function(element, data, api)`)
- `element`: wrapper `<div>` (class like `widget-366254 dmCustomWidget`); jQuery usable.
- `data.config`: input values by variable name (blank inputs omitted). Text/Dropdown/Radio/Slider -> string; Image -> absolute URL; Icon -> raw SVG markup; List -> array of objects; Large Text -> rich-text HTML string; Date -> unix timestamp int; Toggle/Checkbox -> boolean; Link -> `{value,label,type,href,raw_url,target}`; Video -> `{videoUrl, poster, type}`.
- `data.device` (desktop|tablet|mobile), `data.inEditor` (bool), `data.page` (page name), `data.elementId` (unique per page), `data.siteId` (= site_name), `data.locale` (2-letter).
- `api`: Collections API, Content Library API, localization helpers, `api.scripts.renderExternalApp(scriptSrc, container, props, {amd=true, name, keepSubtree=false, additionalData})`; external app must export `init({container, props, ...additionalData})` and `clean()`; AMD/require.js by default, or `{amd:false, name:'globalName'}`.
- Handlebars/HTML output, Content Editor, Content Library widget docs exist locally (html-output.md, content-editor-1.md, content-library.md) but are not summarized here.

### 6.3 Live-site `dmAPI` (usable from HTML elements, injected scripts, widgets)
| Function | Behavior |
|---|---|
| `dmAPI.runOnReady(ns, cb)` | After full page load and after each AJAX navigation (no DOMContentLoaded on nav) |
| `dmAPI.runBeforeAjaxNavigation(ns, cb)` | Right before a page change starts |
| `dmAPI.loadScript(url, cb)` | Async loader; callback after load; recommended over raw script tags |
| `getSiteName()`, `getSiteExternalId()`, `getSitePlanID()`, `getCurrentDeviceType()`, `getCurrentEnvironment()` | site_name; external id; plan id; desktop/tablet/mobile (server-side UA); `live`/`editor`/`preview` |
| `getNavItemsAsync()` (promise; `getNavItems()` deprecated) | `[{title, alias, uuid, path, visible, subNav[]}]`, up to 3 levels; `uuid` usable with pages REST API |
| `getCollection({collectionName})` | deprecated; use Collections API |
| `loadCollectionsAPI()` -> `api.data("name").where(field,"eq",v).orderBy(f).pageSize(n).get()` | filter/sort/paginate (collections-api.md) |
| `loadContentLibrary()` | Content Library JSON |
| `drawMap({container, addressQuery \| lat,lng})` | Mapbox map |
| `getOptimizedImageURL(url, width?)` | resized URL; device defaults 640/1280/1920 (doc example also calls `getResizedImageURL`; section 9) |
| `subscribeEvent(dmAPI.EVENTS.X, cb)`, `subscribeToAllEvents(cb(eventName,data))` | CLICK_TO_CALL, COUPON_CLICK, ECOMM_CART_CREATED, ECOMM_CART_UPDATED, EMAIL_BUTTON_CLICK, FORM_SUBMISSION (key/value form data), MAP_BUTTON_CLICK, NOTIFICATION_LINK_CLICK, NOTIFICATION_LINK_CLOSE, OPENTABLE_CLICK, PERSONALIZATION_RULE_IMPRESSION `{ruleId,ruleType}`, PERSONALIZATION_RULE_LINK_CLICK, SHARE_CLICK, SHOW_POPUP, SOCIAL_LINK, STORE_ORDER, VIDEO_PLAY, WHATSAPP |
| `getLoggedInMember()` | Promise of member; HTTP 401 when not logged in |
| `dynamicPageApi()` -> `.isDynamicPage()`, `await .pageData()` | Collection row data of current dynamic (or native store) page; check `isDynamicPage()` first |
| Cart JS SDK | `cart-js-sdk.md` (native ecommerce, paid booking, membership); not detailed |
A site-side script may rely on: `dmAPI` on published, preview and editor pages (gate analytics with `getCurrentEnvironment()==='live'`); AJAX navigation (re-run via `runOnReady`); server-side device detection. Not stated: CSP rules, script ordering vs `dmAPI` load, whether `dmAPI` exists on Vibe sites.

### 6.4 Editor JS API (Custom Branding HTML; dashboard/editor only)
`platform.data.account` `{name, email, type STAFF|CLIENT, last_login, permissionGroup{name,title,type DUDA|CUSTOM,permissions}, permissions}`; `platform.data.site` `{name, externalUID, plan.id, plan.name}` (editor only). Editor Events and Platform UI methods exist but their pages are not local. Publish/upsell overlay: `publishOverlayAPI.publishDone() / upgradeDone() / connectDomain() / closeOverlay()` via `https://my.duda.co/_dm/s/common/scripts/publishOverlayAPI.js` (app-store upsell iframe 500x740). App iframe SDK: `_dAPI.refresh()`.

---------------------------------------------------------------------
## 7. Catalogue of remaining families (one line each; no schemas)

Notes: Partner API ecommerce/booking/membership use Basic auth and list no per-op scopes. Partner ecommerce has no discount endpoints and no payment-gateway create/update (those are App Store only; Partner has get/list gateways and confirm payment session). 32 App Store ops are taken from `app-store-scopes.md` and have no local detail file. The scope for `app-sites-get-site`/manifest ops is "none (app credentials only)".

### 7.1 Ecommerce (Partner API, Basic auth; base `/api/sites/multiscreen/{site_name}/ecommerce...`) - 108 ops

| Method | Path | Purpose |
|---|---|---|
| GET | `/ecommerce/avalara` | Get Avalara account |
| POST | `/ecommerce/avalara` | Connect Avalara account |
| DELETE | `/ecommerce/avalara` | Disconnect Avalara account |
| POST | `/ecommerce/categories/{category_id}/category-products` | Add products to category |
| POST | `/ecommerce/categories/bulk` | Bulk create categories |
| POST | `/ecommerce/categories/delete` | Bulk delete categories |
| PUT | `/ecommerce/categories/bulk` | Bulk update categories |
| POST | `/ecommerce/categories` | Create category |
| GET | `/ecommerce/categories` | List categories |
| DELETE | `/ecommerce/categories/{category_id}/category-products` | Remove products from category |
| POST | `/ecommerce/categories/reorder` | Reorder categories |
| POST | `/ecommerce/categories/{category_id}/category-products/reorder` | Reorder category products |
| PATCH | `/ecommerce/categories/{category_id}` | Update category |
| POST | `/ecommerce/custom-fields` | Create custom field |
| DELETE | `/ecommerce/custom-fields/{custom_field_id}` | Delete custom field |
| GET | `/ecommerce/custom-fields/{custom_field_id}` | Get custom field |
| GET | `/ecommerce/custom-fields` | List custom fields |
| POST | `/ecommerce/fees-providers` | Create external fees provider |
| DELETE | `/ecommerce/fees-providers/{id}` | Delete external fees provider |
| GET | `/ecommerce/fees-providers/{id}` | Get external fees provider |
| GET | `/ecommerce/fees-providers` | List external fees providers |
| PATCH | `/ecommerce/fees-providers/{id}` | Update external fees provider |
| GET | `/ecommerce` | Get account settings |
| POST | `/ecommerce/manual-payment-methods` | Create manual payment method |
| DELETE | `/ecommerce/manual-payment-methods/{id}` | Delete manual payment method |
| GET | `/ecommerce/manual-payment-methods/{id}` | Get manual payment method |
| GET | `/ecommerce/manual-payment-methods` | List manual payment methods |
| PATCH | `/ecommerce/manual-payment-methods/{id}` | Update manual payment method |
| POST | `/ecommerce/orders/{order_id}/cancel` | Cancel order |
| POST | `/ecommerce/orders` | Create order |
| POST | `/ecommerce/orders/{order_id}/fulfillments` | Create order fulfillment |
| POST | `/ecommerce/orders/{order_id}/refunds` | Create order refund |
| GET | `/ecommerce/orders/{order_id}/fulfillments/{fulfillment_id}` | Get order fulfillment |
| GET | `/ecommerce/orders/{order_id}` | Get order |
| GET | `/ecommerce/orders/{order_id}/refunds/{refund_id}` | Get order refund |
| GET | `/ecommerce/orders/{order_id}/fulfillments` | List order fulfillments |
| GET | `/ecommerce/orders` | List orders |
| GET | `/ecommerce/orders/{order_id}/refunds` | List order refunds |
| PATCH | `/ecommerce/orders/{order_id}/fulfillments/{fulfillment_id}` | Update order fulfillment |
| PATCH | `/ecommerce/orders/{order_id}` | Update order |
| GET | `/ecommerce/payment-gateways/{id}` | Get custom payment gateway |
| GET | `/ecommerce/payment-gateways` | List custom payment gateways |
| POST | `/ecommerce/payment-sessions/{id}/confirm` | Confirm payment session |
| POST | `/ecommerce/product-categories` | Batch upsert product-category relations |
| POST | `/ecommerce/product-categories/delete` | Batch delete product-category relations |
| GET | `/ecommerce/product-categories` | Get product-category relations |
| POST | `/ecommerce/customizations` | Create customization |
| DELETE | `/ecommerce/customizations/{customization_id}` | Delete customization |
| GET | `/ecommerce/customizations/{customization_id}` | Get customization by id |
| GET | `/ecommerce/customizations` | Get customizations page |
| PUT | `/ecommerce/customizations/{customization_id}` | Update customization |
| GET | `/ecommerce/options` | List product options |
| POST | `/ecommerce/products/delete` | Batch delete products |
| POST | `/ecommerce/products/bulk` | Create multiple products |
| PUT | `/ecommerce/products/stocks` | Batch update product stocks |
| PUT | `/ecommerce/products/prices` | Batch update product prices |
| PATCH | `/ecommerce/products/bulk` | Update multiple products |
| POST | `/ecommerce/products` | Create product |
| GET | `/ecommerce/products/{product_id}/variations/{variation_id}` | Get product variation |
| GET | `/ecommerce/products/{product_id}` | Get product |
| GET | `/ecommerce/products` | List products |
| PATCH | `/ecommerce/products/{product_id}/variations/{variation_id}` | Update product variation |
| PATCH | `/ecommerce/products/{product_id}` | Update product |
| PATCH | `/ecommerce/products/{product_id}/variations/external-ids` | Update variation external IDs |
| GET | `/ecommerce/refund-intents/{id}` | Get refund intent |
| POST | `/ecommerce/shipping-providers` | Create external shipping provider |
| DELETE | `/ecommerce/shipping-providers/{id}` | Delete external shipping provider |
| GET | `/ecommerce/shipping-providers/{id}` | Get external shipping provider |
| PATCH | `/ecommerce/shipping-providers/{id}` | Update external shipping provider |
| POST | `/ecommerce/shipping-zones-v2/{zone_id}/pickup-locations` | Create shipping zone pickup location |
| POST | `/ecommerce/shipping-zones-v2/{zone_id}/subzones/{subzone_id}/shipping-methods` | Create shipping method (V2) |
| POST | `/ecommerce/shipping-zones-v2` | Create shipping zone (V2) |
| POST | `/ecommerce/shipping-zones-v2/{zone_id}/subzones` | Create subzone |
| DELETE | `/ecommerce/shipping-zones-v2/{zone_id}/pickup-locations/{id}` | Delete shipping zone pickup location |
| DELETE | `/ecommerce/shipping-zones-v2/{zone_id}/subzones/{subzone_id}/shipping-methods/{id}` | Delete shipping method (V2) |
| DELETE | `/ecommerce/shipping-zones-v2/{id}` | Delete shipping zone (V2) |
| DELETE | `/ecommerce/shipping-zones-v2/{zone_id}/subzones/{id}` | Delete subzone |
| GET | `/ecommerce/shipping-zones-v2/{zone_id}/pickup-locations/{id}` | Get shipping zone pickup location |
| GET | `/ecommerce/shipping-zones-v2/{zone_id}/pickup-locations` | List shipping zone pickup locations |
| GET | `/ecommerce/shipping-zones-v2/{zone_id}/subzones/{subzone_id}/shipping-methods/{id}` | Get shipping method (V2) |
| GET | `/ecommerce/shipping-zones-v2/{zone_id}/subzones/{subzone_id}/shipping-methods` | List shipping methods (V2) |
| GET | `/ecommerce/shipping-zones-v2/{id}` | Get shipping zone (V2) |
| GET | `/ecommerce/shipping-zones-v2` | List shipping zones (V2) |
| GET | `/ecommerce/shipping-zones-v2/{zone_id}/subzones/{id}` | Get subzone |
| GET | `/ecommerce/shipping-zones-v2/{zone_id}/subzones` | List subzones |
| PATCH | `/ecommerce/shipping-zones-v2/{zone_id}/pickup-locations/{id}` | Update shipping zone pickup location |
| PATCH | `/ecommerce/shipping-zones-v2/{zone_id}/subzones/{subzone_id}/shipping-methods/{id}` | Update shipping method (V2) |
| PATCH | `/ecommerce/shipping-zones-v2/{id}` | Update shipping zone (V2) |
| PATCH | `/ecommerce/shipping-zones-v2/{zone_id}/subzones/{id}` | Update subzone |
| POST | `/ecommerce/store` | Create store |
| DELETE | `/ecommerce/store` | Delete store |
| GET | `/ecommerce/store` | Get store |
| POST | `/ecommerce/tax-groups` | Create tax group |
| DELETE | `/ecommerce/tax-groups/{id}` | Delete tax group |
| GET | `/ecommerce/tax-groups/{id}` | Get tax group |
| GET | `/ecommerce/tax-groups` | List tax groups |
| PATCH | `/ecommerce/tax-groups/{id}` | Update tax group |
| POST | `/ecommerce/tax-zones/{zone_id}/rates` | Create tax rate |
| POST | `/ecommerce/tax-zones` | Create tax zone |
| DELETE | `/ecommerce/tax-zones/{zone_id}/rates/{rate_id}` | Delete tax rate |
| DELETE | `/ecommerce/tax-zones/{id}` | Delete tax zone |
| GET | `/ecommerce/tax-zones/{zone_id}/rates/{rate_id}` | Get tax rate |
| GET | `/ecommerce/tax-zones/{id}` | Get tax zone |
| GET | `/ecommerce/tax-zones/{zone_id}/rates` | List tax rates |
| GET | `/ecommerce/tax-zones` | List tax zones |
| PATCH | `/ecommerce/tax-zones/{zone_id}/rates/{rate_id}` | Update tax rate |
| PATCH | `/ecommerce/tax-zones/{id}` | Update tax zone |
| PATCH | `/ecommerce` | Update account settings |

### 7.2 Booking (Partner API, Basic auth; prefix `/api/sites/multiscreen/{site_name}`) - 24 ops

| Method | Path | Purpose |
|---|---|---|
| POST | `/booking/appointment-types` | Create appointment type |
| DELETE | `/booking/appointment-types/{id}` | Delete appointment type |
| GET | `/booking/appointment-types/{id}` | Get appointment type |
| GET | `/booking/appointment-types` | List appointment types |
| PUT | `/booking/appointment-types/{id}` | Update appointment type |
| POST | `/booking/appointments/{appointment_uid}/cancel` | Cancel an appointment |
| POST | `/booking/appointments/{appointment_uid}/confirm` | Confirm a pending appointment |
| POST | `/booking/appointments` | Book an appointment |
| GET | `/booking/appointments/{appointment_uid}/manage-links` | Get appointment manage links |
| GET | `/booking/appointments` | List appointments |
| POST | `/booking/appointments/{appointment_uid}/reschedule` | Reschedule an appointment |
| POST | `/booking/appointments/{appointment_uid}/send-management-email` | Email appointment details |
| GET | `/booking/availability` | Get available time slots for an appointment type |
| POST | `/booking` | Create booking organization |
| GET | `/booking` | Get booking organization |
| PUT | `/booking/status` | Update booking organization status |
| POST | `/booking/staff-members` | Create staff member |
| DELETE | `/booking/staff-members/{id}` | Delete staff member |
| GET | `/booking/staff-members/{id}/availability` | Get staff member's availability |
| GET | `/booking/staff-members/{id}` | Get staff member |
| GET | `/booking/staff-members` | List staff members |
| PUT | `/booking/staff-members/{id}/availability` | Update staff member's availability |
| PUT | `/booking/staff-members/{id}` | Update staff member |
| POST | `/booking/widget-embed` | Build booking widget iframe HTML |

### 7.3 Membership (Partner API, Basic auth; prefix `/api/sites/multiscreen/{site_name}`) - 16 ops

| Method | Path | Purpose |
|---|---|---|
| GET | `/membership/configuration` | Get membership configuration |
| PUT | `/membership/configuration` | Update membership configuration |
| POST | `/membership/groups` | Create group |
| DELETE | `/membership/groups/{id}` | Delete group |
| GET | `/membership/groups` | List groups |
| GET | `/membership/groups/{id}` | Get group |
| PATCH | `/membership/groups/{id}` | Update group |
| POST | `/membership/invitations/batch` | Batch create invitations |
| POST | `/membership/invitations` | Create invitation |
| DELETE | `/membership/invitations/{id}` | Delete invitation |
| GET | `/membership/invitations` | List invitations |
| DELETE | `/membership/members/{id}` | Delete member |
| GET | `/membership/members/{id}` | Get member |
| GET | `/membership/members` | List members |
| POST | `/membership/members/{id}/change-password` | Create member password reset link |
| PATCH | `/membership/members/{id}` | Update member |

### 7.4 App Store API (base `https://api.duda.co/api/integrationhub/application`; per `app-store-scopes.md`) - 129 ops

| Method | Path | Purpose | Scope |
|---|---|---|---|
| GET | `/site/{site_name}/account/details` | Get site owner details | GET_ACCOUNT_DETAILS |
| GET | `/site/{site_name}/blog` | Get blog | GET_BLOG |
| GET | `/site/{site_name}/blog/posts` | List blog posts | GET_BLOG |
| GET | `/site/{site_name}/blog/posts/{post_id}` | Get blog post | GET_BLOG |
| GET | `/site/{site_name}/booking/appointment-types` | List appointment types | GET_BOOKING |
| GET | `/site/{site_name}/booking/appointment-types/{id}` | Get appointment type | GET_BOOKING |
| GET | `/site/{site_name}/booking/appointments` | List appointments | GET_BOOKING |
| GET | `/site/{site_name}/booking/availability` | Get available time slots for an appointment type | GET_BOOKING |
| GET | `/site/{site_name}/ecommerce/carts` | List carts | GET_CARTS |
| GET | `/site/{site_name}/ecommerce/carts/{id}` | Get cart | GET_CARTS |
| GET | `/site/{site_name}/collection` | Get all collections for the site | GET_COLLECTION |
| GET | `/site/{site_name}/collection/{collection_name}` | Get collection by name | GET_COLLECTION |
| GET | `/site/{site_name}/content` | Get content library | GET_CONTENT_LIBRARY |
| GET | `/site/{site_name}/content/location/{location_uuid}` | Get specific location | GET_CONTENT_LIBRARY |
| GET | `/site/{site_name}/ecommerce` | Get account settings | GET_ECOMMERCE |
| GET | `/site/{site_name}/ecommerce/store` | Get store | GET_ECOMMERCE |
| GET | `/site/{site_name}/membership/configuration` | Get membership configuration | GET_MEMBER |
| GET | `/site/{site_name}/membership/groups` | List groups | GET_MEMBER |
| GET | `/site/{site_name}/membership/groups/{id}` | Get group | GET_MEMBER |
| GET | `/site/{site_name}/membership/invitations` | List invitations | GET_MEMBER |
| GET | `/site/{site_name}/membership/members` | List members | GET_MEMBER |
| GET | `/site/{site_name}/membership/members/{id}` | Get member | GET_MEMBER |
| GET | `/site/{site_name}/ecommerce/orders` | List orders | GET_ORDERS |
| GET | `/site/{site_name}/ecommerce/orders/{order_id}` | Get order | GET_ORDERS |
| GET | `/site/{site_name}/ecommerce/orders/{order_id}/fulfillments` | List order fulfillments | GET_ORDERS |
| GET | `/site/{site_name}/ecommerce/orders/{order_id}/fulfillments/{fulfillment_id}` | Get order fulfillment | GET_ORDERS |
| GET | `/site/{site_name}/ecommerce/orders/{order_id}/refunds` | List order refunds | GET_ORDERS |
| GET | `/site/{site_name}/ecommerce/orders/{order_id}/refunds/{refund_id}` | Get order refund | GET_ORDERS |
| GET | `/site/{site_name}/ecommerce/refund-intents/{id}` | Get refund intent | GET_ORDERS |
| GET | `/site/{site_name}/v2/pages` | List pages | GET_PAGES |
| GET | `/site/{site_name}/ecommerce/payment-gateways` | List custom payment gateways | GET_PAYMENT_GATEWAY |
| GET | `/site/{site_name}/ecommerce/payment-gateways/{id}` | Get custom payment gateway | GET_PAYMENT_GATEWAY |
| GET | `/site/{site_name}/ecommerce/payment-sessions/{id}` | Get payment session | GET_PAYMENT_SESSIONS |
| GET | `/site/{site_name}/ecommerce/options` | List product options | GET_PRODUCTS |
| GET | `/site/{site_name}/ecommerce/options/{option_id}` | Get product option | GET_PRODUCTS |
| GET | `/site/{site_name}/ecommerce/products` | List products | GET_PRODUCTS |
| GET | `/site/{site_name}/ecommerce/products/{product_id}` | Get product | GET_PRODUCTS |
| GET | `/site/{site_name}/ecommerce/products/{product_id}/variations/{variation_id}` | Get product variation | GET_PRODUCTS |
| GET | `/site/{site_name}/ecommerce/shipping-providers` | List external shipping providers | GET_SHIPPING_PROVIDERS |
| GET | `/site/{site_name}/ecommerce/shipping-providers/{id}` | Get external shipping provider | GET_SHIPPING_PROVIDERS |
| POST | `/site/{site_name}/republish` | Publish site | PUBLISH_SITE |
| GET | `/site/{site_name}/get-forms` | Get form submissions | REPORTING |
| POST | `/site/{site_name}/sitewidehtml` | Add site-wide HTML | SITE_WIDE_HTML |
| GET | `/site/{site_name}/sitewidehtml/list` | List site-wide HTML | SITE_WIDE_HTML |
| GET | `/site/{site_name}/sitewidehtml/{site_wide_uuid}` | Get site-wide HTML | SITE_WIDE_HTML |
| PUT | `/site/{site_name}/sitewidehtml/{site_wide_uuid}` | Update site-wide HTML | SITE_WIDE_HTML |
| DELETE | `/site/{site_name}/sitewidehtml/{site_wide_uuid}` | Delete site-wide HTML | SITE_WIDE_HTML |
| POST | `/site/{site_name}/sitewidehtml/{site_wide_uuid}/publish` | Publish site-wide HTML | SITE_WIDE_HTML |
| POST | `/site/{site_name}/blog/posts/import` | Import blog post | UPDATE_BLOG |
| DELETE | `/site/{site_name}/blog/posts/{post_id}` | Delete blog post | UPDATE_BLOG |
| PATCH | `/site/{site_name}/blog/posts/{post_id}` | Update blog post | UPDATE_BLOG |
| POST | `/site/{site_name}/blog/posts/{post_id}/publish` | Publish blog post | UPDATE_BLOG |
| POST | `/site/{site_name}/blog/posts/{post_id}/unpublish` | Unpublish blog post | UPDATE_BLOG |
| POST | `/site/{site_name}/booking/appointment-types` | Create appointment type | UPDATE_BOOKING |
| PUT | `/site/{site_name}/booking/appointment-types/{id}` | Update appointment type | UPDATE_BOOKING |
| DELETE | `/site/{site_name}/booking/appointment-types/{id}` | Delete appointment type | UPDATE_BOOKING |
| POST | `/site/{site_name}/booking/appointments` | Book an appointment | UPDATE_BOOKING |
| POST | `/site/{site_name}/booking/appointments/{appointment_uid}/send-management-email` | Email appointment details | UPDATE_BOOKING |
| POST | `/site/{site_name}/collection` | Add collection to the site | UPDATE_COLLECTIONS |
| PUT | `/site/{site_name}/collection/{collection_name}` | Update collection | UPDATE_COLLECTIONS |
| DELETE | `/site/{site_name}/collection/{collection_name}` | Delete collection | UPDATE_COLLECTIONS |
| POST | `/site/{site_name}/collection/{collection_name}/external/connection` | Test external API connection | UPDATE_COLLECTIONS |
| POST | `/site/{site_name}/collection/{collection_name}/field` | Add field to the collection | UPDATE_COLLECTIONS |
| PUT | `/site/{site_name}/collection/{collection_name}/field/{field_name}` | Update field | UPDATE_COLLECTIONS |
| DELETE | `/site/{site_name}/collection/{collection_name}/field/{field_name}` | Delete field | UPDATE_COLLECTIONS |
| POST | `/site/{site_name}/collection/{collection_name}/publish` | Publish collection | UPDATE_COLLECTIONS |
| POST | `/site/{site_name}/collection/{collection_name}/query-data` | Query collection data | UPDATE_COLLECTIONS |
| POST | `/site/{site_name}/collection/{collection_name}/revalidate` | Refresh collection data | UPDATE_COLLECTIONS |
| PUT | `/site/{site_name}/collection/{collection_name}/row` | Update rows | UPDATE_COLLECTIONS |
| POST | `/site/{site_name}/collection/{collection_name}/row` | Create rows | UPDATE_COLLECTIONS |
| DELETE | `/site/{site_name}/collection/{collection_name}/row` | Delete rows | UPDATE_COLLECTIONS |
| PATCH | `/site/{site_name}/collection/{collection_name}/row` | Update only the given fields of existing rows in the collection | UPDATE_COLLECTIONS |
| DELETE | `/site/{site_name}/collection/{collection_name}/row/{row_uuid}` | Delete row | UPDATE_COLLECTIONS |
| POST | `/site/{site_name}/content` | Update content library | UPDATE_CONTENT_LIBRARY |
| POST | `/site/{site_name}/content/location` | Add specific location | UPDATE_CONTENT_LIBRARY |
| POST | `/site/{site_name}/content/location/{location_uuid}` | Update specific location | UPDATE_CONTENT_LIBRARY |
| DELETE | `/site/{site_name}/content/location/{location_uuid}` | Delete specific location | UPDATE_CONTENT_LIBRARY |
| POST | `/site/{site_name}/content/publish` | Publish content library | UPDATE_CONTENT_LIBRARY |
| POST | `/site/{site_name}/resources/upload` | Upload Resources | UPDATE_CONTENT_LIBRARY |
| PATCH | `/site/{site_name}/ecommerce` | Update account settings | UPDATE_ECOMMERCE |
| POST | `/site/{site_name}/ecommerce/store` | Create store | UPDATE_ECOMMERCE |
| DELETE | `/site/{site_name}/ecommerce/store` | Delete store | UPDATE_ECOMMERCE |
| PUT | `/site/{site_name}/membership/configuration` | Update membership configuration | UPDATE_MEMBER |
| POST | `/site/{site_name}/membership/groups` | Create group | UPDATE_MEMBER |
| DELETE | `/site/{site_name}/membership/groups/{id}` | Delete group | UPDATE_MEMBER |
| PATCH | `/site/{site_name}/membership/groups/{id}` | Update group | UPDATE_MEMBER |
| POST | `/site/{site_name}/membership/invitations` | Create invitation | UPDATE_MEMBER |
| POST | `/site/{site_name}/membership/invitations/batch` | Batch create invitations | UPDATE_MEMBER |
| DELETE | `/site/{site_name}/membership/invitations/{id}` | Delete invitation | UPDATE_MEMBER |
| DELETE | `/site/{site_name}/membership/members/{id}` | Delete member | UPDATE_MEMBER |
| PATCH | `/site/{site_name}/membership/members/{id}` | Update member | UPDATE_MEMBER |
| POST | `/site/{site_name}/membership/members/{id}/change-password` | Create member password reset link | UPDATE_MEMBER |
| POST | `/site/{site_name}/ecommerce/orders` | Create order | UPDATE_ORDERS |
| PATCH | `/site/{site_name}/ecommerce/orders/{order_id}` | Update order | UPDATE_ORDERS |
| POST | `/site/{site_name}/ecommerce/orders/{order_id}/cancel` | Cancel order | UPDATE_ORDERS |
| POST | `/site/{site_name}/ecommerce/orders/{order_id}/fulfillments` | Create order fulfillment | UPDATE_ORDERS |
| PATCH | `/site/{site_name}/ecommerce/orders/{order_id}/fulfillments/{fulfillment_id}` | Update order fulfillment | UPDATE_ORDERS |
| POST | `/site/{site_name}/ecommerce/orders/{order_id}/refunds` | Create order refund | UPDATE_ORDERS |
| PUT | `/site/{site_name}/v2/pages/{page_uuid}` | Update page | UPDATE_PAGES |
| POST | `/site/{site_name}/ecommerce/payment-gateways` | Create custom payment gateway | UPDATE_PAYMENT_GATEWAY |
| DELETE | `/site/{site_name}/ecommerce/payment-gateways/{id}` | Delete custom payment gateway | UPDATE_PAYMENT_GATEWAY |
| PATCH | `/site/{site_name}/ecommerce/payment-gateways/{id}` | Update custom payment gateway | UPDATE_PAYMENT_GATEWAY |
| POST | `/site/{site_name}/ecommerce/payment-sessions/{id}/confirm` | Confirm payment session | UPDATE_PAYMENT_SESSIONS |
| POST | `/site/{site_name}/ecommerce/options` | Create product option | UPDATE_PRODUCTS |
| PUT | `/site/{site_name}/ecommerce/options/{option_id}` | Update product option | UPDATE_PRODUCTS |
| DELETE | `/site/{site_name}/ecommerce/options/{option_id}` | Delete product option | UPDATE_PRODUCTS |
| POST | `/site/{site_name}/ecommerce/options/{option_id}/choices` | Create product option choice | UPDATE_PRODUCTS |
| PUT | `/site/{site_name}/ecommerce/options/{option_id}/choices/{choice_id}` | Update product option choice | UPDATE_PRODUCTS |
| DELETE | `/site/{site_name}/ecommerce/options/{option_id}/choices/{choice_id}` | Delete product option choice | UPDATE_PRODUCTS |
| POST | `/site/{site_name}/ecommerce/products` | Create product | UPDATE_PRODUCTS |
| POST | `/site/{site_name}/ecommerce/products/bulk` | Create multiple products | UPDATE_PRODUCTS |
| PATCH | `/site/{site_name}/ecommerce/products/bulk` | Update multiple products | UPDATE_PRODUCTS |
| POST | `/site/{site_name}/ecommerce/products/delete` | Batch delete products | UPDATE_PRODUCTS |
| PUT | `/site/{site_name}/ecommerce/products/prices` | Batch update product prices | UPDATE_PRODUCTS |
| PUT | `/site/{site_name}/ecommerce/products/stocks` | Batch update product stocks | UPDATE_PRODUCTS |
| DELETE | `/site/{site_name}/ecommerce/products/{product_id}` | Delete product | UPDATE_PRODUCTS |
| PATCH | `/site/{site_name}/ecommerce/products/{product_id}` | Update product | UPDATE_PRODUCTS |
| PATCH | `/site/{site_name}/ecommerce/products/{product_id}/variations/external-ids` | Update variation external IDs | UPDATE_PRODUCTS |
| PATCH | `/site/{site_name}/ecommerce/products/{product_id}/variations/{variation_id}` | Update product variation | UPDATE_PRODUCTS |
| POST | `/site/{site_name}/ecommerce/shipping-providers` | Create external shipping provider | UPDATE_SHIPPING_PROVIDERS |
| DELETE | `/site/{site_name}/ecommerce/shipping-providers/{id}` | Delete external shipping provider | UPDATE_SHIPPING_PROVIDERS |
| PATCH | `/site/{site_name}/ecommerce/shipping-providers/{id}` | Update external shipping provider | UPDATE_SHIPPING_PROVIDERS |
| POST | `/site/{site_name}/urlrules` | Add Redirect rule | UPDATE_URL_RULES |
| POST | `/site/{site_name}` | Update site | UPDATE_WEBSITE |
| GET | `/site/{site_name}` | Get site | (none: app credentials only) |
| GET | `/site/{site_name}/branding` | Get branding information | (none: app credentials only) |
| GET | `/{app_uuid}` | Get app manifest | (none: app credentials only) |
| POST | `/{app_uuid}` | Update app manifest | (none: app credentials only) |
| POST | `/{app_uuid}/token/refresh` | Refresh access token | (none: app credentials only) |

---------------------------------------------------------------------
## 8. Changelog (every entry in the local copy, newest first)

Only 4 entries carry a date in the file name; the other 6 are undated in the local copy (llms.txt lists them older than 2026-10-14, in this order).

| Date | Entry | Summary |
|---|---|---|
| 2026-11-29 | Higher collection limits, analytics updates, and refreshed MCP tool reference | Internal collections up to 1,000 rows and 150 fields (was 500/50); default row limit for COLLECTION_ROW_* webhooks 1,000; analytics reference documents `LLM_VISITS`, Traffic by LLM responses (`SiteLlmTrafficMetrics`, `SiteTrafficByLlm`), date-keyed maps for `dateGranularity`, 400 when combining `activities` with `llm`; MCP tool catalog regenerated: 173 tools across Entry/Standard/Full plans |
| 2026-11-08 | New App Store API endpoints, scopes reference, and collection link validation | App Store scopes reference + gateway/auth header details; App Store Booking (appointment types, appointments); App Store account (branding, site owner) and collection-field endpoints; collection row writes now validate link-field anchor targets (validation error if unresolved); Partner API "AI Insights" section renamed "AI Visibility" |
| 2026-10-18 | New Webhooks for Collections and Native eCommerce | COLLECTION_ROW_ADDED/UPDATED/DELETED; ECOMM_ORDER_PAYMENT_FAILED |
| 2026-10-14 | New AEO endpoints and Partner API reference additions | AEO analytics and brands endpoints; Personalization Rules (create/get/list/update/delete/reorder, list action types, list condition types); Ecommerce Shipping Zones V2 (zones, subzones, methods, pickup locations); Ecommerce Categories (add/remove products, bulk delete, reorder categories and category products); Popups (create/get/list/update/delete/translate/retranslate); Team Permissions (permission groups CRUD, staff permissions, remove staff from group); Page Elements V2 (move page/header/footer elements, page/site binding options); URL redirect rules publish (single and batch); Navigation delete item; Collections test external API connection |
| undated (older) | New Blog Post Endpoints | Publish/unpublish blog posts, update blog metadata, delete posts |
| undated (older) | New payment scopes | Scopes for Payment Sessions in App Store; payment gateway integration how-to |
| undated (older) | New webhooks for Apps | Apps can subscribe to MEMBER_CREATED/UPDATED/DELETED, NEW_CONVERSATION, NEW_COMMENT, CONVERSATION_UPDATED, COMMENT_EDITED, COMMENT_DELETED |
| undated (older) | New Webhooks | Certificate Created/Deleted, Site Plan Changed, Backup Restored, Page Published |
| undated (older) | Payment gateways | APIs to integrate custom payment gateways (alternative payments, BNPL, local gateways); set gateways during checkout; get payment before confirmation |
| undated (oldest) | eCommerce APIs | Initial native eCommerce rollout: Products, Orders (read-only then), Payment Gateways, Shipping Providers |

---------------------------------------------------------------------
## 9. Ambiguities to verify live

1. **Bearer auth on api.duda.co.** Docs describe only Basic for the Partner API. Test whether `Authorization: Bearer <32-char>` is the MCP/account access token and what it can reach (REST subset? same 10 rps limit? scoped?). Compare against the MCP doc's header without the `Bearer` prefix (`Authorization:<token>`).
2. **Scope of the bearer/MCP token vs Basic creds.** Not stated anywhere (read-only? per-feature? plan-gated tool subset: Entry/Standard/Full).
3. **MCP tool catalogue.** `mcp-server-reference` (173 tools, plan availability) is not in the local docs; enumerate tools live via the MCP `tools/list`.
4. **MCP token format/lifetime/rotation and OAuth scopes**; whether the dashboard token is revocable.
5. **Webhook signing.** No signature scheme documented for REST-registered webhooks (only `x-duda-signature` HMAC for app lifecycle events). Capture a live delivery and inspect headers; also check retry count/backoff and the timeout that sends a delivery to the dead-letter queue.
6. **Webhook resource semantics.** Whether `resource_type:ACCOUNT` receives all site events, what `resource_id` is for SITE (site_name?) and for PRODUCT type, and which events are valid per resource type (use `GET /webhooks/event-types`).
7. **Webhook payloads missing locally:** PAGE_PUBLISHED, comment events (NEW_COMMENT etc.), MEMBER_*, BRANDING_CHANGED, CONTACT_FORM_SENT (v1). Also COLLECTION_DELETED payload key (`name` in JSON vs `collection_name` in table), DOMAIN `sitePlan` type (boolean vs int), UNPUBLISH/SITE_RESTORED `data` as bare timestamp.
8. **Account create required fields.** Spec requires `first_name` and `last_name`; DIY doc says only `account_name` required. Test minimal body. Also spec GET response keys appear as description strings.
9. **Client permission enum drift** between list endpoint (37), get/grant schemas, and the object doc (27); meaning of PUSH_NOTIFICATIONS, HTML_CSS, COPILOT, EDITOR_COPILOT, VIBE_*, MARKETING_AUTOMATION_*; which are valid on Vibe/Mobile sites; path of "list vibe permissions" endpoint (not local). Whether grant rejects unknown values or ignores them.
10. **SSO link:** TTL, single-use behavior, meaning of `initialInput` and of undocumented targets (LIGHT_EDITOR, RESET_BASIC, SWITCH_GENERATE_TEMPLATE_CONTENT, SWITCH_TEMPLATE_WITH_GENERATE_FROM_PROMPT, AEO_CONTENT_SUGGESTIONS, VIBE), and plan gating (custom plan).
11. **Vibe conversation endpoints:** reference pages not local; confirm paths/methods against how-to (`/conversations`, `/items`, `/cancel`), 202 vs 200 on post, and credit cost per turn.
12. **AI generation credits:** `InsufficientCredits` exists but cost per site generation / per AEO run / per Vibe turn and how wallets interact with API-initiated generation are not stated ("Calls you make through this API for them still run").
13. **Generate-site task HTTP codes:** docs example shows task returned immediately with status IN_PROGRESS; spec says 200. Confirm 200 vs 202 and that `result.site_name` is the only result field.
14. **Custom widgets via REST:** valid `widget_id`/`widget_version` discovery, whether insert of CUSTOM_WIDGET works for widgets not installed on the site, whether HTML element scripts execute on live/published pages exactly as in dashboard HTML widget, and whether a Partner-API site-wide head/body injection exists (look in Sites update / SEO / "site-wide" endpoints outside this prefix set).
15. **`dmAPI` doc inconsistency:** `getOptimizedImageURL` vs `getResizedImageURL` in the same example; confirm actual name. `dmAPI` availability on Vibe sites unknown.
16. **App scopes naming:** GET/UPDATE_PAYMENT_SESSION(S) singular/plural mismatch between `scopes.md` and `app-store-scopes.md`; GET_PAYMENT_GATEWAY etc. appear only in the latter.
17. **IP restrictions, burst vs sustained limits, and `Retry-After` header** on 429 for the Partner API: not documented (Retry-After is documented only for AEO brand 409).
18. **Dead-letter retention window** and whether `payload` in dead letters is the exact original body: not stated.
