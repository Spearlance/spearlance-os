# Duda Partner API: Sites, Pages, Navigation, SEO, Redirects, Popups, Snippets, Templates, Publishing

Source: local copies of official docs only (`duda-docs/reference/*.md`, `docs/*.md`, `changelog/*.md`). No web, no live calls. "not found" / "not stated" = absent from the local docs. Doc `updatedAt` stamps are 2026-09/10. File names are cited as `reference/x.md` or `docs/x.md`.

Legend: `*` = required. All paths below are relative to the base URL. All bodies are `application/json`.

---

## 0. Global conventions (reference/getting-started-with-the-duda-api.md, plus the OpenAPI header of every endpoint file)

| Item | Value |
|---|---|
| Base URLs | US prod `https://api.duda.co`; EU prod `https://api.eu.duda.co`; Sandbox `https://api-sandbox.duda.co`. Docs also say "Duda's primary path for all production API endpoints is: `https://api.duda.co/api`". Every Partner path below starts with `/api/...` |
| Auth | HTTP Basic. `Authorization: Basic base64(user:pass)`. OpenAPI securityScheme `basicAuth`: "API username and password. Find them in the API access section of the Business tools tab in the platform." Access must be requested via the dashboard or support. HTTPS only, TLS 1.2+. |
| App Store variants | Paths without `/api` prefix (e.g. `POST /site/{site_name}/urlrules`, `PUT /site/{site_name}/v2/pages/{page_uuid}`, `POST /site/{site_name}/sitewidehtml/{site_wide_uuid}/publish`) use security `appBasicAuth` + `appAccessToken` and require scopes (`UPDATE_URL_RULES`, `SITE_WIDE_HTML`). Out of scope here. |
| User-Agent | "All endpoints require a user-agent header to be present" (Python requests must set it explicitly). |
| Global rate limit | "hard limit of **10 API calls per second**"; recommended max 1 request per 125 ms (8/s) for batch jobs. Over limit gives `429 Too Many Requests`. |
| Endpoint-specific limits | Publish Site and Unpublish Site: **20 calls/minute**. Create Site: 60/min. Create Account: 60/min. Refresh Collection Data by External ID: 1 per 15 min. Get Contact Form Submissions: 800/min. Analytics: 60/min. Form Submissions: 300/min. Batch Membership Invitations: 10/min. Generate Site with AI (v1 and v2): 5 sites per 10 min. |
| Pagination | Only `GET /api/sites/multiscreen` (list sites) uses `offset` (default 0, min 0) + `limit` (default 75, min 1, max 200); response `{limit, offset, total_responses, results[]}`. Activity log: `limit` (default 100, max 100) + `offset` (default 0). Pages, popups, snippets, navigation, URL rules, backups, templates lists are NOT paginated (plain `results[]` or array). |
| Dates | Returned as `yyyy-mm-ddThh:mm:ss` UTC. Sent as full form or `YYYY-MM-DD` (time defaults to start of day). |
| Platform UI language codes | ar, nl, en, en_gb, fr, de, id, it, ja, pl, pt, es, es_ar, tr (this is the UI-localization list, not necessarily the site `lang` list). |
| Error object | `{ "error_code": "<enum>", "message": "<string>" }`. Doc text: "When Duda detects an error in your request, we will respond with a 400 (Bad Request) HTTP response and return a JSON error object". Example: `{"error_code":"ResourceNotExist","message":"Site with alias 'badName' doesn't exist"}`. |
| `error_code` enum (identical on every endpoint's ErrorRDT) | `AccessForbidden`, `ResourceNotExist`, `ResourceAlreadyExist`, `InvalidInput`, `InvalidState`, `InternalError`, `UnAuthorized`, `TooManyRequests`, `EmailDomainNotValidated`, `InsufficientCredits` |
| Documented status codes on EVERY endpoint in this area | success (200/201/204) + `400 Bad Request` (ErrorRDT), `401 Unauthorized` (ErrorRDT), `402 Payment Required` (ErrorRDT), `405 Method Not Allowed` (no body), `429 Too many requests. The rate limit was exceeded.` (ErrorRDT), `500 Internal Server Error` (no body). 403/404/409 are NOT documented as HTTP codes; those conditions are expressed via `error_code` (AccessForbidden, ResourceNotExist, ResourceAlreadyExist, InvalidState) in the error body. Which HTTP code carries which `error_code`: not stated. |
| Special 400 body | `POST .../urlrules/publish` 400 = `{error_code, errors:[{message, source, target}]}` (see 6.5). |
| Site identifier | `site_name` (unique across all Duda sites; "We recommend storing the `site_name` in your database"). Path param description: "The site's unique name (its ID), returned when the site is created." |

---

## 1. Sites

### 1.1 Site object (reference/sites-object.md + OpenAPI of get-site)

Read fields (GET site / list sites item):

| Field | Type | Notes / enum |
|---|---|---|
| site_name | string | Duda's unique ID |
| account_name | string | Owner account (usually email) |
| external_uid | string | External-system ID, "limit 255 characters" |
| site_domain | string | Primary domain currently assigned |
| site_default_domain | string | e.g. `example.multiscreensite.com` (read-only; set via `default_domain_prefix`) |
| canonical_url | string | "The URL Duda generates as the canonical ... handles all the different logic of https vs. http vs www. or no-www". Not in the update body, so read-only. |
| site_alternate_domains | `{domains: string[], is_redirect: boolean}` | max 10 alt domains per site; `is_redirect` default true (301 to primary); false = alternates resolve the site |
| force_https | boolean | "Defaults to true. If set to true, the site will be available for both secure and insecure connections." (wording as in doc; ambiguous, see section 9) |
| lang | string | Primary language, "two character string in ISO_3166-1_alpha-2 format" (doc wording; locale codes like `pt-br` appear elsewhere) |
| additionalLanguages | string[] | additional site languages |
| fav_icon | string | Direct URL to favicon. "Supports: gif, jpg, jpeg, png, ico, png, and bmp." |
| site_seo | `{title, description, no_index, og_image}` | see 1.2 |
| site_business_info | `{business_name, phone_number, email, address{street,city,state,country,zip_code}, opentable_info[{country,location,restaurant_id}], agendize_info{account_id(maxLength 20), company_id(maxLength 20)}}` | all optional; populates the Content Library |
| schemas.local_business | `{enabled:boolean, status:string, missing_required_fields:string[], missing_recommended_fields:string[]}` | see 1.3 |
| google_tracking_id | string | DEPRECATED |
| googletagmanager_container_id | string[] | all Google ID types (`G-`, `GTM-`, `AW-`...), max 10 IDs. Recommended instead of google_tracking_id |
| piwik_id | string | (analytics id) |
| cookie_notification | `{enabled*: boolean}` | |
| xframe_options | `{return_xframe_headers: boolean, allowed_domains: string[]}` | iframe-embedding control |
| labels | `[{name: string}]` | shown in sites dashboard |
| removeBizInfos | boolean | create/reset input flag |
| editor | enum `SIMPLE, ADVANCED, ADVANCED-2.0, VIBE` | |
| template_id | int32 | deprecated; use template_alias on input |
| publish_status | enum `NOT_PUBLISHED_YET, PUBLISHED, UNPUBLISHED` | |
| first_published_date / last_published_date / creation_date / modification_date | date-time | `modification_date` = most recent change "including API calls" |
| certificate_status | enum `IN_PROGRESS, FAILED, COMPLETE` | |
| store_status | enum `NONE, ACTIVE, SUSPENDED`; store_type enum `NATIVE, THIRDPARTY` | |
| booking | `{is_available:boolean, status: ACTIVE\|SOFT_DELETED\|NOT_INSTALLED}` | |
| content_collection_form | `{url, url_expiration_date}` | client content-collection form; URL regenerated after expiry |
| preview_site_url, overview_site_url, edit_site_url (doc table says `editor_site_url`), thumbnail_url | string | URLs. Field-name mismatch between prose (`editor_site_url`) and OpenAPI (`edit_site_url`): verify live |
| last_reset_by | string | |

### 1.2 `site_seo` (site-wide defaults)
Doc (reference/sites-object.md): "Set the default site SEO settings for all pages of this website. Any SEO settings on a page level will override the global setting on the site."

| Field | Type | Doc guidance |
|---|---|---|
| title | string | "default title for the Site that's displayed in tabs. (<60 characters)" |
| description | string | "meta description of the site. (<155 characters)" |
| og_image | string (URL) | "image displayed in URL previews such as social media posts or SMS texts" |
| no_index | boolean | "Defaults to false. If set as true, the entire site will be set to not index." |

No hard limits are enforced/stated in the schema (no maxLength).

### 1.3 `schemas.local_business`
Doc: "Today, the only schema object supported is LocalBusiness schema." Pulled from the Content Library, "only from the first/primary location ... We do not support multiple locations, yet." The API acts as "a validation engine" to check the data meets the minimum. Required (empty = listed): "Address", "Business Name", "Geo Coordinates", "Image". Recommended: "Phone Number", "Email", "Hours of Operation", "Social", "Description", "Logo". Example `status` value in docs: `MISSING_REQUIRED_FIELDS` (the enum of `status` is not stated). Settable on create/reset (`site_data.schemas`) and update (`schemas`); only `enabled` is meaningfully writable. Guide "How to Enable Local Business Schema" is referenced by docs/how-tos.md but the file is not in the local copy.

### 1.4 Endpoints

#### Create site
`POST /api/sites/multiscreen/create` (createSite). "Creates a new site from a template and returns its `site_name`." Limit 60/min.

Body (nothing marked required in schema; practically `template_alias` is needed unless blank VIBE):

| Field | Type | Notes |
|---|---|---|
| template_alias | string | Alias of template. Vibe template makes a vibe site, which "rejects url, lang, xframe_options and any of site_data.{piwik_id, site_seo, removeBizInfos, schemas, editor, site_business_info}" |
| template_id | int32 | Deprecated |
| default_domain_prefix | string | prefix for `*.multiscreensite.com` default domain |
| do_not_gen_ssl | boolean | skip SSL generation |
| lang | string | rejected for vibe |
| url | string | build-from-URL; rejected for vibe |
| labels | `[{name}]` | |
| xframe_options | `{return_xframe_headers, allowed_domains[]}` | |
| site_data | object | `account_name, editor (SIMPLE\|ADVANCED\|ADVANCED-2.0\|VIBE), external_uid, google_tracking_id, googletagmanager_container_id[], piwik_id, removeBizInfos, schemas.local_business{enabled,...}, site_alternate_domains{domains[],is_redirect}, site_business_info{...}, site_domain, site_seo{title,description,no_index,og_image}` |

Response 200: `{site_name}`.

#### Get site
`GET /api/sites/multiscreen/{site_name}`. Returns the object in 1.1. "Sites with the status In Planning aren't returned." Errors: ResourceNotExist for unknown site (example in getting-started).

#### List sites
`GET /api/sites/multiscreen`. Query: `label_names` (string[] csv), `publish_status` (string[] of NOT_PUBLISHED_YET|PUBLISHED|UNPUBLISHED, csv), `last_published_date.gte|.lte`, `creation_date.gte|.lte` (strings, formats per section 0), `offset` (default 0), `limit` (default 75, 1..200), `sort` enum `CREATION_DATE`(default)|`LAST_PUBLISHED_DATE`, `direction` `ASC|DESC` (default DESC). Response `{limit, offset, total_responses, results: [Site]}`. "Sites with the status In Planning aren't returned."

#### Get sites by external id
`GET /api/sites/multiscreen/byexternalid/{external_id}` returns `string[]` of site_names.

#### Update site
`POST /api/sites/multiscreen/update/{site_name}` (note: POST, not PUT/PATCH). Response 204. Body fields (all optional):

| Field | Type |
|---|---|
| additionalLanguages | string[] |
| cookie_notification | `{enabled*: boolean}` |
| default_domain_prefix | string |
| editor | enum SIMPLE\|ADVANCED\|ADVANCED-2.0\|VIBE |
| external_uid | string (<=255 per object doc) |
| fav_icon | string URL |
| force_https | boolean |
| google_tracking_id (deprecated) / googletagmanager_container_id (string[], max 10) / piwik_id | |
| labels | `[{name}]` (replace vs merge semantics: not stated) |
| lang | string |
| schemas.local_business | `{enabled, missing_recommended_fields, missing_required_fields, status}` |
| site_alternate_domains | `{domains: string[], is_redirect: boolean}` (max 10 domains) |
| site_business_info | ONLY `{email, agendize_info{account_id, company_id}}` (reduced schema vs create: no business_name, phone_number, address, opentable_info) |
| site_domain | string (custom primary domain) |
| site_seo | `{title, description, no_index, og_image}` |
| xframe_options | `{return_xframe_headers, allowed_domains[]}` |

Not in update body: `canonical_url`, `site_default_domain`, `removeBizInfos`, `account_name`, any `header_html`/custom-code field (site-wide code is via Snippets, section 7). Domain changes fire webhook `DOMAIN_UPDATED` (docs/webhooks-site-reference.md: "triggered inside the Duda editor or via the update site API endpoint"). Note from docs: "We recommend using `googletagmanager_container_id` for all tag ID updates going forward."

Whether update-site SEO/lang changes require a publish to go live: not stated (see section 2.5).

#### Duplicate site
`POST /api/sites/multiscreen/duplicate/{site_name}`. Body `{new_default_domain_prefix: string, new_external_uid: string}`. 200 `{site_name}` (new). "Creates a new site that's a copy of an existing one."

#### Delete site
`DELETE /api/sites/multiscreen/{site_name}`. 204. "Permanently deletes a site and cancels its subscriptions."

#### Reset site
`POST /api/sites/multiscreen/reset/{site_name}`. 204. "Resets a site to its initial state, or rebuilds it from a new template and data." Body = same shape as Create site (template_alias/template_id/url/lang/labels/xframe_options/default_domain_prefix/do_not_gen_ssl/site_data{...}). Vibe rule: "Omit it, and template_id, with site_data.editor VIBE to create a blank vibe site." Reset to a vibe template rejects a `site_data.editor` other than VIBE. Webhook `SITE_RESET` carries `old_template_id`, `new_template_id`. Whether content/pages are destroyed: description says "initial state" only; not further stated.

#### Switch template
`POST /api/sites/multiscreen/switchTemplate/{site_name}`. Body `{template_alias, template_id}`. 204. "Applies a different template to an existing site." Webhook `SITE_TEMPLATE_SWITCHED`. Difference from reset: not stated beyond the descriptions.

#### Site theme (adjacent)
`GET /api/sites/multiscreen/{site_name}/theme` (getGlobalDesign) returns colors[{id,label,value}], text{default,h1..h6,paragraph}, buttons{primary,secondary}, background, sections, columns, inner_columns. `PUT /api/sites/multiscreen/{site_name}/theme` (updateGlobalDesign) 200: "Send every color in the theme, each with its `id`, not only the colors you're changing." Draft vs live behavior: not stated.

#### Site plans (publish/plan gating, adjacent)
`GET /api/sites/multiscreen/plans` (all plans, "Plans are available only to select partners"), `GET /api/sites/multiscreen/{site_name}/plan`, `GET .../plan/list`, `POST /api/sites/multiscreen/{site_name}/plan/{plan_id}` (204). Responses `{planId:int32, planName}`. Webhook `SITE_PLAN_CHANGED`.

#### Backups
| Op | Method + path | Notes |
|---|---|---|
| Create | `POST /api/sites/multiscreen/backups/{site_name}/create` body `{name}` -> 200 `{backup_name}` | "A site keeps up to 50 manual backups, plus up to 50 created automatically on publish." |
| List | `GET /api/sites/multiscreen/backups/{site_name}` -> `[{date, name}]` | |
| Restore | `POST /api/sites/multiscreen/backups/{site_name}/restore/{backup_name}` 204 | "Duda backs up the site automatically before the restore starts." Webhook `SITE_RESTORED` |
| Delete | `DELETE /api/sites/multiscreen/backups/{site_name}/{backup_name}` 204 | |

#### SSL certificates
| Op | Path | Notes |
|---|---|---|
| Create | `POST /api/sites/multiscreen/{site_name}/certificate` 204 | "Generation usually takes 15 to 30 minutes; check `certificate_status` with Get site" (IN_PROGRESS/FAILED/COMPLETE) |
| Renew | `POST /api/sites/multiscreen/{site_name}/certificate/renew` 204 | "Duda renews certificates automatically, so you only need this after changing the domain's DNS settings." |
| Delete | `DELETE /api/sites/multiscreen/{site_name}/certificate` 204 | "so the site is served over HTTP only" |

Webhooks: `CERTIFICATE_CREATED` (data.deployment_status PENDING/DEPLOYED/FAILED), `CERTIFICATE_DELETED`. "Duda will renew/regenerate a new certificate every 3 months, but no event will be triggered when this occurs."

#### Simple editor settings
`PATCH /api/sites/multiscreen/{site_name}/simple-editor`, body `{onboarding_required*: REQUIRED|OPTIONAL}` -> 200 same shape.

Domain management endpoints (connect/register domain): not found in this doc copy (only `site_domain`/`site_alternate_domains` on update site; `docs/domain-management` referenced in docs/partner-api-concepts.md but file absent).

---

## 2. Publish / unpublish / republish and draft vs live (CRITICAL)

### 2.1 Endpoints

| Op | Method + path | Request | Response | Description (verbatim) |
|---|---|---|---|---|
| Publish | `POST /api/sites/multiscreen/publish/{site_name}` (publishSite) | no body, no query | **204 No Content** | "Publishes a site and starts its subscription." |
| Unpublish | `POST /api/sites/multiscreen/unpublish/{site_name}` (unpublishSite) | none | 204 | "Takes a site offline and suspends its subscription." |
| Republish | **No separate endpoint.** Calling Publish on an already-published site is a republish (webhook `data.republish: true`). | | | |
| Partial publishes | See 2.3 | | | |

- Status codes: 204, 400, 401, **402 Payment Required** (ErrorRDT; likely plan/billing gate, exact trigger not stated; `InsufficientCredits` is in the error_code enum), 405, 429, 500. Rate limit **20 calls/minute** for publish and unpublish.
- Async behavior: the endpoint returns 204 immediately. Whether the site is live at the time of the 204 is **not stated**; there is no polling endpoint for publish. Detect via webhook `PUBLISH` or `GET site` -> `publish_status`/`last_published_date`, or activity log `site_published`.
- Plan gating: not documented on the endpoint. Related docs: `docs/upsell-publish-flows.md`: "If using the *Redirect without publishing* or *iframe without publishing* options, a site will need to be published via the API." (white-label "Customize publish flow" can intercept first publish in the editor; API publish is independent). Permissions doc (reference/client-permissions-object.md): `PUBLISH` "Can publish the site for the first time (triggering a charge for the account owner), as well as republish and unpublish it."; `REPUBLISH` "Can republish a live site to make any editor changes live online." (requires EDIT). First publish therefore starts the subscription/charge. (`docs/access-permissions.md` also lists PUBLISH/REPUBLISH.)
- Webhook (docs/webhooks-site-reference.md) event `PUBLISH`: "A notification is sent when a site is published. A publish can be triggered inside the Duda editor or via the publish API endpoint." Fields `data.republish` ("Boolean stating if this was a republish of an already published site"), `data.first_publish`, `source.type` (`EDITOR` or `API`), `source.account_name`, `resource_type: site`. "If a site is published after it was unpublished, then both `republish` and `first_publish` are false". Event `UNPUBLISH` likewise. A `Page Published` webhook is mentioned in changelog/new-webhooks.md but its reference page (webhooks-page-reference) is not in the local copy.
- Automatic backup: "up to 50 [backups] created automatically on publish" (reference/site-backups-create-backup.md).
- Reporting: `GET /api/sites/multiscreen/published?lastDays=N` (string[] site names; "including sites that were published before and republished"), `GET .../unpublished?lastDays=N`, `GET .../created?from&to` ("With no dates, it covers the last 7 days, including today").

### 2.2 What a full publish covers (as documented)
The docs never enumerate this. Statements that imply scope:
- Pages: `draft_status` STAGED_DRAFT pages ship with the next site publish; DRAFT pages do not ship and "a currently published page will be unpublished" (reference/pages-v2-object.md).
- Site-wide code (App Store site-wide HTML): "Will start working on the runtime site only after a user publishes the site (or republished it)." (docs/site-wide-code.md)
- Collections: "Update data | Publish site/content library" for internal collections (docs/partner-api-concepts-collections.md, limits table row; external collections: "Automatic").
- Membership design-time config: "the published live site is not updated until publish." (reference/membership-configuration-update-configuration.md)
- AI-generated image label: "Set to true to label the image as AI-generated on the published site, from the next publish." (resource upload endpoint, reference/site-content-upload-resources.md)

### 2.3 Partial publish endpoints (no full-site republish needed)

| Scope | Method + path | Verbatim description |
|---|---|---|
| Content library | `POST /api/sites/multiscreen/{site_name}/content/publish` (204) | "Publishes the content library's data to the live site." |
| Collection | `POST /api/sites/multiscreen/{site_name}/collection/{collection_name}/publish` (204) | "Applies changes made to the collection in the editor to the published site. For internal or image collections, publishes collection data and cleans site cache. For external collections only publishes the collection itself (e.g. fields and endpoint configuration), and data will be synchronized with the external source according to updated settings." Page text: "This allows collection updates to be made available on the live site individually, without requiring a full republish of the site." and "making the updated content immediately available on the live site." |
| URL redirect rules | `POST /api/sites/multiscreen/site/{site_name}/urlrules/publish` (204) | "Publishes all of a site's URL rules to the live site." |
| Snippet (site-wide HTML) | `POST /api/sites/multiscreen/{site_name}/snippets/{id}/publish` (204) | "Publishes a snippet to the live site without republishing the whole site." |
| Blog post | `POST /api/sites/multiscreen/{site_name}/blog/posts/{post_id}/publish` and `/unpublish` (204) | "Publishes a blog post." Post `status` is `PUBLISHED` or `UNPUBLISHED` (reference/blog-blog-post-object.md) |
| App Store site-wide HTML item | `POST /site/{site_name}/sitewidehtml/{site_wide_uuid}/publish` (App auth) | "Publishes one site-wide HTML item of the app's installation." |

There is NO per-page publish endpoint, no publish-page endpoint, no theme/navigation/popup partial publish in the local docs. (Single "Publish URL redirect rule" is mentioned in changelog `url-rules-publish-url-redirect-rule`, but that file is not in the local copy.)

### 2.4 Quoted statements about draft vs live (file in parentheses)

1. "If marked as STAGED_DRAFT, the page will be published alongside the next publish of the site. If DRAFT, then the page will not be published and a currently published page will be unpublished. You cannot set the home page as draft." (reference/pages-v2-object.md, `draft_status`)
2. "Updates the data in a site's content library. Send only the fields you want to change. The changes are available in the editor right away; publish the content library to put them on the live site." (reference/site-content-update-content-library.md)
3. "Publishes the content library's data to the live site." (reference/site-content-publish-content-library.md)
4. "Publishes a single collection, applying changes made in the editor to the published (live) version of the site." / "A typical usage flow is to create or update a collection and its rows through the API, and then call this endpoint to publish the collection to the live site." (reference/collections-publish-collection.md)
5. Collection row `status`: "ACTIVE - on the published site and in the editor; PREVIEW - in the editor only; DRAFT - on neither, the row is kept in the collection table only. A row created without a status is ACTIVE; an update or patch without one keeps the row's status." (reference/collection-rows-patch-collection-rows.md and other collection files)
6. Collections doc table "Update data: Internal = Publish site/content library; External = Automatic" (docs/partner-api-concepts-collections.md). Also: "Publish collection | API: `POST /collection/{name}/publish`." same file.
7. External collections: "By default, we cache a collection up to 2hrs. If you want to update the data in the site immediately, you can use one of the revalidate calls." (docs/partner-api-concepts-collections.md). "Any changes will be immediately reflected on the **published** site, you do not need to manually republish to keep the data in sync." (docs/partner-api-tutorials-creating-and-using-collections.md, external API-backed collection.)
8. Blog import: "The post is added as a draft and needs to be published before it appears on the live site." / "Blog posts added through this method will be added to the site in `DRAFT` mode. These blog posts will need to be published through the editor to appear on a published site." (reference/blog-import-blog-post.md, blog-import-blog.md)
9. Site-wide code: "Will start working on the runtime site only after a user publishes the site (or republished it)." and "If you update the code via API, the new code will be available in the editor/preview modes immediately. However, the updated code won't be available on the runtime site (the public site) until the user republishes the site." (docs/site-wide-code.md; this describes the App Store site-wide HTML mechanism, not the Partner Snippets endpoints, which have their own publish call.)
10. URL rules: "Publishes all of a site's URL rules to the live site." (implies create/update/delete rules are draft until this call or a site publish; explicit statement of "draft" absent.) (reference/url-rules-publish-url-redirect-rules.md; changelog 2026-10-14 lists it as new.)
11. Snippets: "Publishes a snippet to the live site without republishing the whole site." (reference/snippets-publish-snippet.md)
12. Membership: "Changes affect the editor draft only; the published live site is not updated until publish." (reference/membership-configuration-update-configuration.md)
13. Publishing = billing: "Publishes a site and starts its subscription." / "Takes a site offline and suspends its subscription." (reference/sites-publish-site.md, sites-unpublish-site.md)
14. Publish permissions: "Can republish a live site to make any editor changes live online." (reference/client-permissions-object.md, REPUBLISH)
15. Upsell flow: "Redirect without publishing (most common): Redirect the user to complete the upgrade/registration and do not publish the website. This will require you to offer the option to publish the website (via the API)". (docs/upsell-publish-flows.md)
16. Page password / page-level settings immediacy: not stated.
17. Non-doc corroboration (from this session's Duda MCP connector instructions, NOT from the local docs): "Edits to site content (pages, elements, theme, navigation, SEO) are drafts until publish_site. Blog posts, collections and the content library have their own publish tools." Treat as consistent with items 1-4 but verify.

### 2.5 Status table (what needs a publish)

| Change | Needs publish to go live? | Evidence |
|---|---|---|
| Page create/update/delete, page `seo`, `header_html`, `styles`, `draft_status` | Not explicitly stated for settings. `draft_status` STAGED_DRAFT ships "alongside the next publish of the site". Treat as publish-gated (verify). | pages-v2-object.md |
| Site SEO (`site_seo`), lang, favicon, labels, tracking IDs via Update site | **Not stated.** | sites-update-site.md has no draft/live text |
| Navigation edits | **Not stated** | navigation-*.md |
| Content library data | Editor immediately; **live only after Publish content library** (or full publish: per collections table row "Publish site/content library") | #2, #6 |
| Internal collections data/rows | Live after Publish collection (or site publish); rows with `status` PREVIEW/DRAFT never live | #4-#6 |
| External collections | data auto-syncs (2h cache); definition live after Publish collection | #4, #7 |
| Blog posts | Own publish/unpublish endpoints; imported = DRAFT | #8 |
| URL redirect rules | Publish URL rules endpoint | #10 |
| Snippets | Publish snippet endpoint | #11 |
| Popups | **Not stated** | popups-*.md |
| Site theme | **Not stated** | sites-update-site-theme.md |
| Templates | n/a (templates are not live sites) | |

---

## 3. Pages v2 (reference/pages-v2-*.md) and v1

### 3.1 Page object v2 (Create/Get/List/Update/Duplicate responses)

| Field | Type | Notes |
|---|---|---|
| uuid | string | page ID used in paths |
| type | enum `REGULAR, DYNAMIC, BOOKING_WIDGET, STORE_PRODUCT, STORE_CATEGORY` | prose: "REGULAR or DYNAMIC ... This property cannot be updated via API"; response enum is wider |
| collection_name | string | dynamic pages only, "cannot be updated via API" (prose) |
| title | string | "used in the navigation of the site and pages menu" |
| path | string | URL path; home page path can't be changed |
| seo | `{title, description, no_index, og_image}` | title "<60 characters"; description "around 155 characters"; no_index "will apply a meta robots noindex tag"; og_image URL |
| header_html | string | "custom header HTML set for a specific page" (page-level head injection; max length not stated) |
| draft_status | enum `STAGED_DRAFT, DRAFT` | see 3.3 |
| styles | `{background{color, gradient, image{url, display_mode(COVER\|CONTAIN\|TILE\|NO_REPEAT), position(9 values top/center/bottom x left/center/right), attachment(fixed\|initial)}}, breakpoints{tablet{background}, mobile{background}}}` | "image and gradient are mutually exclusive - only one can be provided at each level (desktop, tablet, or mobile)". Color: CSS value |
| client_locked | boolean | "True when the site's team locked the page's content for clients ... header, footer and hamburger menu have their own lock". |
| connected_data | `{seo:{title, description, og_image}}` | see 3.4 |
| lang | string (readOnly) | "Present only on multilingual sites." |

### 3.2 Endpoints

| Op | Method + path | Body | Response |
|---|---|---|---|
| List | `GET /api/sites/multiscreen/{site_name}/pages` | none (no pagination, no filters) | 200 `{results: [Page]}` |
| Get | `GET /api/sites/multiscreen/{site_name}/pages/{page_uuid}` | | 200 Page |
| Create | `POST /api/sites/multiscreen/{site_name}/pages` | `{type: REGULAR\|DYNAMIC, collection:{name}, page:{uuid, title, path, seo{...}, header_html, draft_status}}` | 200 Page. "Creates a page on a site and adds it to the end of the navigation." |
| Update | `PUT /api/sites/multiscreen/{site_name}/pages/{page_uuid}` | Page fields: `title, path, seo, header_html, draft_status, styles, client_locked, collection{name}, connected_data` | 200 Page. "The home page's path can't be changed." (full PUT vs partial semantics: not stated) |
| Duplicate | `POST /api/sites/multiscreen/{site_name}/pages/{page_uuid}/duplicate` | same fields as update ("applying any changes you send to the copy"); `connected_data` NOT accepted: "update the copy instead" | 200 Page |
| Delete | `DELETE /api/sites/multiscreen/{site_name}/pages/{page_uuid}` | | 204 |
| Translate | `POST .../pages/{page_uuid}/translate` body `{languages: string[]}` ("Empty or absent translates into every site language the resource does not exist in yet. Languages the resource is already translated into are skipped.") | | 200 `{results:[Page]}`; "Adds a default-language page to other site languages" |
| Retranslate | `POST .../pages/{page_uuid}/retranslate` | none | 200 Page; "Overrides the content and design of a translated page with the site default-language page it was translated from, then re-applies translation. The page keeps its uuid." |

Limits on create (title/path/header_html max length, reserved paths, path format/leading slash, uniqueness): **not stated**. Which 400 error_code is returned on a duplicate path: not stated (probably `ResourceAlreadyExist`).

### 3.3 `draft_status`
- `STAGED_DRAFT`: "the page will be published alongside the next publish of the site."
- `DRAFT`: "the page will not be published and a currently published page will be unpublished." Note the unpublish semantic is described as happening on publish; timing not stated.
- "You cannot set the home page as draft."
- Default for a newly created page when `draft_status` omitted: not stated.

### 3.4 Dynamic pages and connected data
- `type: DYNAMIC` + `collection.name` ("Applicable only for dynamic pages"). Contradiction: prose says "Pages created using the Create Page API endpoint will always have a type of 'REGULAR'" while the Create body enum allows DYNAMIC. Also docs/partner-api-concepts-collections.md: "Create dynamic page from a collection | API No | MCP No ... Dynamic pages are created and laid out in the editor." Verify live.
- `connected_data.seo` binds SEO settings to a data source: `title` and `description` take a text binding, `og_image` an image binding, each `{field*: string(minLength 1), source: CONTENT_LIBRARY | DYNAMIC_PAGE | COLLECTION_ITEM | REPEATER_ITEM | SITE_TEXT | SITE_IMAGES}`. Doc: "Present in a response only when a setting is connected, and not accepted by duplicate". "On update, seo replaces the bindings: a setting it leaves out is disconnected, and an empty object disconnects them all. Omit seo to leave them unchanged. While connected, a setting shows the bound value. When that value is empty, title and description show the static value in seo, and the page has no og_image". "A DYNAMIC_PAGE binding needs a dynamic page."
- `field` syntax per source: CONTENT_LIBRARY `business_data.{name|logo_url}`, `location_data.{business_hours|logo_url|phones.{label}|emails.{label}|social_accounts.{network}}`, `additional_locations.{id}.{field}`; DYNAMIC_PAGE = collection field name; SITE_TEXT `overview|about_us|services|custom.{label}`; SITE_IMAGES = image label (case-sensitive); site logo = `business_data.logo_url`.
- Dynamic nav: navigation items with `type: DYNAMIC_PAGE_TEMPLATE` and `dynamic_navigation{type: DYNAMIC_PAGE_ITEMS|STORE_CATEGORIES, collection_name, display_field}`.
- Per-row URL slug: collection row `page_item_url` (docs/partner-api-concepts-collections.md: "Page item URL character limit | 350"). **The literal token `~page-item~` does not appear anywhere in the local docs.** Dynamic page path format: not found.
- JS side: `dmAPI.dynamicPageApi()`, `.isDynamicPage()`, `await .pageData()` (docs/dynamic-pages-js-api.md).
- Page password protection: not found in Pages v2 (only site-level membership config; membership-configuration-* files, out of scope). Page-level `no_index` exists.

### 3.5 Home page rules
- Path cannot be changed (Update page; v1 callout: "The page_path of the home page cannot be updated").
- Cannot be set to DRAFT.
- Which page is "home": no `is_home` flag in the page object; not stated how to identify (navigation `url` or path `/`/`home`; URL rule target alias `home` or `/`).

### 3.6 Pages v1 (deprecated: "Use the Pages v2 endpoints instead")

| Op | Method + path | Notes |
|---|---|---|
| List | `GET /api/sites/multiscreen/site/{site_name}/pages` query `pagePath`, `pageType` (PRIVACY\|NORMAL) | array of `{page_name, page_path, page_seo, page_title}` |
| Get | `GET .../site/{site_name}/pages/{page_name}` | |
| Update | `POST .../site/{site_name}/pages/{page_name}/update` body `{page_path, page_seo, page_title}` | 204 |
| Duplicate | `POST .../site/{site_name}/pages/{page_name}/duplicate` query `pageTitle` | 200 page |
| Delete | `DELETE .../site/{site_name}/pages/{page_name}/delete` | 204 |

### 3.7 App Store page endpoints (listed only)
`GET /site/{site_name}/v2/pages`, `PUT /site/{site_name}/v2/pages/{page_uuid}` (app auth; reference/app-pages-*.md). Same `draft_status` enum.

### 3.8 Sections (saved section library, adjacent)
`GET /api/sections` (`results:[{uuid,name,thumbnail,category,visibility,order,editor(ADVANCED|ADVANCED-2.0)}]`), `GET /api/sections/{section_uuid}`. Page element editing endpoints (`page-elements-v2-*`) belong to another area.

---

## 4. Navigation (reference/navigation-*.md)

| Op | Method + path | Body | Response |
|---|---|---|---|
| List all languages | `GET /api/sites/multiscreen/{site_name}/navigation` | | `{results:[{lang, navigation:[Item]}]}` |
| Get one language | `GET /api/sites/multiscreen/{site_name}/navigation/{lang}` | | `{lang, navigation:[Item]}` |
| Create item | `POST /api/sites/multiscreen/{site_name}/navigation/{lang}/items` | `{title, type, url, hidden[], parent_id, next_sibling_id}` | 200 Item |
| Update item | `PATCH /api/sites/multiscreen/{site_name}/navigation/{lang}/items/{nav_item_id}` | `{title, hidden[], parent_id, next_sibling_id}` (no `url`/`type` change) | 200 Item |
| Delete item | `DELETE /api/sites/multiscreen/{site_name}/navigation/{lang}/items/{nav_item_id}` | | 204 (new in changelog 2026-10-14) |

`lang` path param: "Language code of the navigation, such as `en`."

Item: `id, title, url, type, hidden[], sub_navigation[Item] (recursive), dynamic_navigation{type, collection_name, display_field, dynamic_navigation_parent:boolean, hidden[]}, parent_id, next_sibling_id, depth:int32`.
- `type` enum: `PAGE, DYNAMIC_PAGE_TEMPLATE, EXTERNAL_PAGE, ANCHOR, FOLDER, DYNAMIC_NAVIGATION_ITEMS_PLACEHOLDER`.
- `hidden` enum values: `MOBILE, DESKTOP, TABLET` (prose example in object doc misspells `TABLTET`; use OpenAPI).
- `dynamic_navigation.type`: `STORE_CATEGORIES, DYNAMIC_PAGE_ITEMS` (prose uses `DYNAMIC_ITEMS` in the sample; OpenAPI is authoritative).
- `url` (create): maxLength 2048. "The address the item links to, stored as sent. Required when type is EXTERNAL_PAGE, ignored for FOLDER. Opens in a new tab. http:// is added when the address has no scheme; a scheme other than http or https is refused. ... included. The response gives the stored address." `title` for PAGE = page title; `url` not applicable for FOLDER and placeholder.
- `parent_id`: "If an empty string, the item will be added to the top level"; `next_sibling_id`: "If an empty string, the item will be added to the end of the navigation."
- Creating a page via Create page "adds it to the end of the navigation."
- Draft vs live: not stated. Create-nav-item of type PAGE: how it links to a page uuid: **not stated** (no page field in the body; only `url`).

---

## 5. SEO surfaces (summary)

| Level | Where | Fields |
|---|---|---|
| Site default | `site_seo` on Create/Reset(`site_data.site_seo`)/Update site | title, description, no_index, og_image |
| Page | Pages v2 `seo` | title, description, no_index, og_image |
| Page, data-bound | Pages v2 `connected_data.seo` | bindings (3.4) |
| Page head HTML | Pages v2 `header_html` | raw HTML for that page |
| Site head/body HTML | Snippets (section 7) | location HEADER/BODY/... |
| Canonical | `canonical_url` read-only on site; no write field found | |
| Local business schema | `schemas.local_business.enabled` | only schema type exposed |
| Redirects | URL rules (section 6) | 301/302 |
| Favicon | `fav_icon` | |
| Sitemap / robots.txt / hreflang management endpoints: not found. |

Doc rule: "Any SEO settings on a page level will override the global setting on the site."

---

## 6. URL redirect rules (reference/url-rules-*.md)

Base: `/api/sites/multiscreen/site/{site_name}/urlrules` (note the extra `/site/` segment).

| Op | Method + path | Body | Response |
|---|---|---|---|
| Create | `POST .../urlrules` | `{source*, target*, response_code}` | **201** `{id, response_code, source, target}` |
| List | `GET .../urlrules` | | 200 `{site_name, results:[{id, response_code, source, target}]}` (no pagination) |
| Get | `GET .../urlrules/{id}` | | 200 rule |
| Update | `PUT .../urlrules/{id}` | `{source*, target*, response_code}` | 200 rule |
| Delete | `DELETE .../urlrules/{id}` | | 204 |
| Publish all | `POST .../urlrules/publish` | none | 204 / 400 |

Field rules (verbatim from schema):
- `response_code`: "Http response status code. Supported values: 301 (Moved Permanently), 302 (Found). If not specified, defaults to 301". Other codes (307/308/410): not supported.
- `source`: "Source path of the redirect. Specified page must not exist on site and not be blank. Source page acts as secondary identifier: you can't have two redirects with same source page". Examples `'old-page-url'`, `'/old-page-url'`.
- `target`: "Target path of the redirect. Should correspond to an existing page on the site or an external url. If external url is provided, must start with 'http/https'. External domain is not validated". Examples `'about'`, `'/about'`, `'home'`, `'/'` (alternative to `home`), `'https://www.google.com'`.
- Wildcards / regex / query-string matching / pattern rules: **not found** ("wildcard" appears nowhere in the local docs). Max rules per site: **not stated**. Bulk import limit: the `duda-redirect-map` skill refers to 200-row CSV batches for the dashboard importer; no API doc on it.
- Live immediately? Not stated for create/update/delete; the dedicated Publish endpoint exists (changelog 2026-10-14: "You can publish URL redirect rules for your sites using url-rules-publish-url-redirect-rule and url-rules-publish-url-redirect-rules"). Treat rules as draft until published.
- Publish 400: body `{error_code, errors:[{message: "Validation failure message", source: "Source path of the redirect rule that failed validation", target}]}`, description "Validation failed; no rules were published" (all-or-nothing). Success: "All redirect rules were published".
- Rate: global only.
- App Store equivalent: `POST /site/{site_name}/urlrules` (scope `UPDATE_URL_RULES`).

---

## 7. Snippets = Site Wide HTML (reference/snippets-*.md)

What they are: "HTML added to every page of a site, at the `location` you choose."

| Op | Method + path | Body | Response |
|---|---|---|---|
| Create | `POST /api/sites/multiscreen/{site_name}/snippets` | `{location, markup}` | 200 `{id}` |
| List | `GET .../snippets` | | `{results:[{id, location, markup}]}` |
| Get | `GET .../snippets/{id}` | | `{id, location, markup}` |
| Update | `PATCH .../snippets/{id}` | `{location, markup}` | 200 `{id}` |
| Delete | `DELETE .../snippets/{id}` | | 204 |
| Publish | `POST .../snippets/{id}/publish` | | 204: "Publishes a snippet to the live site without republishing the whole site." |

`location` enum: `BODY, HEADER, CONTENT_END, BEFORE_SCRIPTS`. `markup`: "The raw HTML markup you want to be embedded into the website. Make sure to escape properly." (max length, count limit per site, script-tag restrictions: not stated.)

Placement guidance (reference/snippets-object.md): "In most cases, you should use the `BODY` location. This places your code at the bottom of the page". `BEFORE_SCRIPTS`: for cookie/consent banners needing to load before other scripts/trackers/cookies. `HEADER`: "meta tags, schema, link tags & other data. Avoid loading anything here that has an `src` attribute." `BODY`: end of `</body>`. `CONTENT_END`: "after visible content, but before native Duda scripts."

Related:
- Page-level: Pages v2 `header_html`.
- Site-level tracking IDs: `googletagmanager_container_id` (max 10).
- App Store site-wide code (docs/site-wide-code.md): rendered "at the end of the BODY section of all the pages"; floating widgets; to remove code "POST and empty string"; needs republish (quoted in 2.4 #9). Legacy path in that doc: `/api/integrationhub/application/site/{site name}/sitewidehtml` (app context, not Partner API).
- Content Injection (docs/content-injection-1.md): "The content injection APIs have been deprecated in favor of the snippets API, connected data and the content library. Content injection APIs may be removed in a future release." Types: innerHTML, DOM attributes, CSS rules. Editor 2.0 limits: does not work on SSR widgets (Media Slider), navigation links, extension widgets (Calendar), Flex Sections; works on static-HTML Button/Text/Image widgets. Content injection endpoints themselves: not in local reference.

---

## 8. Popups (reference/popups-*.md; new, changelog 2026-10-14)

| Op | Method + path |
|---|---|
| List | `GET /api/sites/multiscreen/{site_name}/popups` -> `{results:[Popup]}` |
| Get | `GET .../popups/{popup_uuid}` |
| Create | `POST .../popups` body Popup (required body) |
| Update | `PATCH .../popups/{popup_uuid}` body Popup (required body) |
| Delete | `DELETE .../popups/{popup_uuid}` 204 |
| Translate | `POST .../popups/{popup_uuid}/translate` body `{languages: string[]}` -> `{results:[Popup]}` |
| Retranslate | `POST .../popups/{popup_uuid}/retranslate` -> Popup |

Popup: `name*` (display name), `uuid` (RO), `path` (RO), `lang` (RO; multilingual only), `styles`.
`styles` (Editor 2.0 only; "settable only on update - a create request providing styles is rejected. Omitting styles on update leaves the popup's current appearance unchanged; providing a styles object fully replaces all managed style properties, clearing any that are omitted."): `animation` (enum none, bounce, flash, pulse, rubberBand, shake, swing, tada, wobble, bounceIn, bounceInLeft, bounceInRight, fadeIn, fadeInLeft, fadeInRight, fadeInUp, flipInX, flipInY, rotateIn, rotateInDownLeft, rotateInDownRight, rotateInUpLeft, rotateInUpRight, rollIn, zoomIn, zoomInUp, slideInDown, slideInLeft, slideInRight), `background{color (hex #rgb/#rrggbb/#rrggbbaa or rgb()/rgba()), image{url, display_mode, position, attachment}}`, `border{color, radius, width}` ("border-style: solid is applied automatically with a width"), `box_shadow`, `padding`, `size{width,height}` (CSS length px/%/vw/vh/em/rem or auto), `breakpoint_overrides{mobile{size}, tablet{size}}`.
Popup display triggers (e.g. delay-in-ms: "The runtime applies whole-second granularity") live in element/behavior settings of other endpoints, not here. Popup content is edited through page-elements endpoints (other area). Draft vs live: not stated.

---

## 9. Templates (reference/templates-*.md)

| Op | Method + path | Body / Query | Response |
|---|---|---|---|
| List | `GET /api/sites/multiscreen/templates` | query `lang, has_store, has_blog, store_type(NATIVE\|THIRDPARTY), ai_enabled, populate_with_ai_enabled, editor(ADVANCED\|ADVANCED-2.0\|VIBE), type(DUDA\|CUSTOM), page_count, page_count.gte, page_count.lte, name.contains, categories, sort(NAME), direction(ASC\|DESC)` | array of Template (unpaginated) |
| Get | `GET .../templates/{template_id_or_alias}` | query `lang` | Template |
| Create from site | `POST .../templates/fromsite` | `{site_name, new_template_name}` | 200 Template. "The thumbnail is generated in the background, so `thumbnail_url` may point to a placeholder image at first." |
| Create from template | `POST .../templates/fromtemplate` | `{template_alias \| template_id, new_template_name}` | 200 Template |
| Update (rename) | `POST .../templates/{template_id_or_alias}` | `{new_name}` | 204. "Duda templates can't be changed: the request returns an Access is Forbidden error." |
| Delete | `DELETE .../templates/{template_id_or_alias}` | | 204. "Duda templates can't be deleted: ... Access is Forbidden error." |

Template: `template_name, template_alias, template_id (deprecated), base_site_name, preview_url (public), thumbnail_url, desktop/tablet/mobile_thumbnail_url, editor, categories[] (Blank, Blog, Business, CommunityEducation, Events, LandingPage, LifestyleHealth, OnlineStore, PortfolioResume, ProfessionalServices, RestaurantFood, Travel, flex, DudaCommerce, Booking), template_properties{has_store, store_type, has_blog, has_booking, page_count, can_build_from_url, type (duda|custom), ai_enabled, populate_with_ai_enabled, template_family_id, visibility (PUBLIC|PRIVATE; doc types it boolean, custom templates only)}`. "Only templates built by Duda will have a tablet or mobile screenshot returned".
Also `docs/building-ai-ready-templates.md` exists (not read in depth).

---

## 10. Stats, analytics, activity, forms, async

| Item | Endpoint | Notes |
|---|---|---|
| Stats emails | `POST/GET/DELETE /api/accounts/{account_name}/sites/{site_name}/stats-email` | body `{frequency: WEEKLY\|MONTHLY}`; "Monthly emails go out on the 3rd of each month and weekly emails every Tuesday." GET errors if not subscribed. |
| Analytics (traffic) | `reporting-analytics` is referenced (rate limit 60/min; changelog 2026-11-29: "documents `LLM_VISITS` on traffic metrics, `Traffic by LLM` responses, date-keyed maps for `dateGranularity`, and the `400` response when combining `activities` with `llm`") but **the endpoint file is NOT in the local copy**. Path/params: not found. |
| Activity log | `GET /api/sites/multiscreen/{site_name}/activities` | query `limit` (default 100, max 100), `offset` (0), `activities` (string[]), `from`, `to` (default ""). Names: site_created, site_published, site_backup_created, page_created, page_deleted, site_domain_changed, site_unpublished, site_restored, site_reset, site_transferred. Response `{site_name, results:[{account_name, activity, date, source}]}` |
| Form submissions | `GET /api/sites/multiscreen/get-forms/{site_name}` query `from, to, utm_campaign` -> `[{date, form_title, message, utm_campaign}]` ("Without `from`, every submission is returned.") |
| Async tasks | `GET /api/async-tasks/{task_id}` -> `{id, type (GENERATE_SITE_WITH_AI, GENERATE_SITE_FROM_URL, IMPORT_CONTENT_FROM_URL, CLASSIC_TO_FLEX_MIGRATION), status (CREATED, IN_PROGRESS, FAILED, COMPLETED), created_at, finished_at, error{message}, result{type*}}`. Started by `POST /api/async-tasks/v2/generate-site-with-ai` (body `{business_data{name, category, description, service_area, tone_of_voice(CONVERSATIONAL, HUMOROUS, ENTHUSIASTIC, INFORMATIVE, PROFESSIONAL, WITTY, AUTHORITATIVE), logo_url, logo_alt_text, data_controller(max 250)}, instructions}`; limit 5 sites per 10 min) and the v1 generate endpoint. Publish itself is NOT async-task based. |
| Vibe site files | `GET /api/sites/multiscreen/{site_name}/files`, `.../files/content` | out of scope detail |

Backups and SSL: section 1.4.

---

## 11. Changelog items relevant (last ~12 months; local changelog has 4 dated entries + undated ones)

| Date | Item |
|---|---|
| 2026-10-14 | New Partner reference coverage: **Popups** (create/get/list/update/delete/translate/retranslate), **URL redirect rules publish** (`url-rules-publish-url-redirect-rule` and `...-rules`), **Navigation delete item**, Page Elements V2 move endpoints + binding options, AEO analytics/brands, personalization rules, ecommerce shipping zones v2 and categories, team permissions, collections test-external-api. |
| 2026-10-18 | Collection row webhooks (`COLLECTION_ROW_ADDED/UPDATED/DELETED`), `ECOMM_ORDER_PAYMENT_FAILED`. |
| 2026-11-08 | App Store scopes reference; collection link-field anchor validation on row writes. |
| 2026-11-29 | Internal collections up to 1,000 rows and 150 fields (from 500 / 50); analytics reference updates (LLM_VISITS, Traffic by LLM). |
| undated | `new-webhooks.md`: Certificate Created/Deleted, Site Plan Changed, Backup Restored, Page Published webhooks. `new-blog-post-endpoints.md`: publish/unpublish/update/delete blog posts. |

---

## 12. Ambiguities and items to verify live

1. Does Publish return 204 before the site is actually live? Latency and failure reporting (no async task/poll). Which condition yields 402 on publish (plan, no payment method, `InsufficientCredits`)?
2. Which changes to pages (title/path/seo/header_html/styles), navigation, popups, theme and site-level fields (`site_seo`, lang, fav_icon) require a publish: docs only say STAGED_DRAFT ships on next publish and give explicit publish calls for content library, collections, redirects, snippets, blog. Test: change `site_seo.title` and `pages/seo.title`, fetch live URL before and after publish.
3. Do URL rules create/update/delete go live without `urlrules/publish`? Are `source` values with trailing slash, query strings, or wildcard patterns supported? Max rule count? (No wildcard text in docs.) Singular publish endpoint `url-rules-publish-url-redirect-rule` mentioned in the changelog but absent locally.
4. Can `POST /pages` create `type: DYNAMIC` with `collection.name`, or only REGULAR (doc conflict)? Dynamic page path format and any `~page-item~` token (not in docs).
5. Is `PUT /pages/{uuid}` a full replace or partial merge? Does omitting `seo` leave it unchanged? (Only `connected_data.seo` semantics are stated.)
6. Default `draft_status` on new pages; effect of DRAFT on already-live pages before next publish.
7. `force_https` description says true = "available for both secure and insecure connections" (reads like redirect-off); verify behavior.
8. `lang` format (doc says ISO 3166-1 alpha-2, i.e. country codes, but page translate examples use `fr`, `pt-br`); valid values for `additionalLanguages`.
9. Update site `labels` replace vs merge; `site_business_info` on update only accepts `email` and `agendize_info` (cannot update business_name/address/phone via update site; use Content Library endpoints).
10. `edit_site_url` (OpenAPI) vs `editor_site_url` (prose).
11. Navigation: how to add a PAGE-type nav item linked to a specific page (no page id in body); `hidden` enum spelled `TABLET` in OpenAPI but `TABLTET` in the object doc sample.
12. Snippet limits (size, count), allowed `<script src>` in HEADER, whether Partner snippets also need site publish if not individually published.
13. HTTP code to `error_code` mapping (everything documented as 400 but 401/402/405/429/500 also listed).
14. Site analytics (traffic) endpoint spec is missing locally; domain management endpoints missing locally; Local Business Schema how-to missing locally.
15. Webhook for `Page Published` exists (changelog) but its reference is not local, so it is unclear whether per-page publish exists.
