# Duda Partner REST API - Content Library, Collections, Connected Data, Personalization, Blog, Site Theme

Source: local copies of developer.duda.co docs only (`duda-docs/reference`, `/docs`, `/changelog`). Nothing was called live. "not found" / "not stated" = absent from the local docs. Embedded OpenAPI was parsed from the JSON blocks; prose quotes are verbatim with file names.

Conventions
- Base URLs (OpenAPI `servers`): `https://api.duda.co` (US), `https://api.eu.duda.co` (EU), `https://api-sandbox.duda.co` (sandbox). Auth: HTTP Basic (`security: basicAuth`).
- `{site_name}` = site unique name/ID. All paths below are under the base URL.
- Error body, content library / blog / theme / pages endpoints (`ErrorRDT`): `{error_code, message}`; `error_code` enum: AccessForbidden, ResourceNotExist, ResourceAlreadyExist, InvalidInput, InvalidState, InternalError, UnAuthorized, TooManyRequests, EmailDomainNotValidated, InsufficientCredits.
- Error body, collections endpoints (`ApiErrorResponse`): `{error_code, message, errors:[{code,message}]}`; same enum minus EmailDomainNotValidated.
- Standard status codes: content library / blog / theme / personalization: 400, 401, 402, 405 (no body), 429, 500 (no body). Collections: 400, 401, 429 only. Personalization adds 404 (403 on list, 409 on PATCH).
- App Store (integration hub) variants of many endpoints exist under a different server and path prefix (section 8).

---------------------------------------------------------------------

## 1. CONTENT LIBRARY

Files: `reference/site-content-*.md`, `docs/content-library.md`, `docs/content-library-api.md`, `docs/webhooks-site-content-reference.md`.

### 1.1 Endpoints

| Op | Method + path | Body | Success | Notes |
|---|---|---|---|---|
| Get content library | `GET /api/sites/multiscreen/{site_name}/content` | none | 200 `ContentLibraryDTO` | opId getContentLibrary |
| Update content library | `POST /api/sites/multiscreen/{site_name}/content` | `ContentLibraryUpdateRDT` | 204 | partial: send only what changes |
| Publish content library | `POST /api/sites/multiscreen/{site_name}/content/publish` | none | 204 | no params |
| Add location | `POST /api/sites/multiscreen/{site_name}/content/location` | `ContentLibraryLocationUpdateDTO` | 200 returns `ContentLibraryLocationUpdateDTO` | adds to `additional_locations` |
| Get location | `GET /api/sites/multiscreen/{site_name}/content/location/{location_uuid}` | none | 200 `ContentLibraryLocationDTO` | "Only `additional_locations` are available via this API call." |
| Update location | `POST /api/sites/multiscreen/{site_name}/content/location/{location_uuid}` | `ContentLibraryLocationUpdateDTO` | 204 | each property sent REPLACES the whole property |
| Delete location | `DELETE /api/sites/multiscreen/{site_name}/content/location/{location_uuid}` | none | 204 | |
| Upload resources | `POST /api/sites/multiscreen/resources/{site_name}/upload` | array of `UploadResourceRDT` | 200 `UploadResourceResultRDT` | max 10 per call |

Path params: `site_name` (string, required), `location_uuid` (string, required, "from `additional_locations` in the site's content library"). Error codes (all): 400, 401, 402, 405, 429, 500.

Quotes:
- update (`site-content-update-content-library.md`): "Updates the data in a site's content library. Send only the fields you want to change. The changes are available in the editor right away; publish the content library to put them on the live site."
- publish (`site-content-publish-content-library.md`): "Publishes the content library's data to the live site."
- "The primary location of a business is only managed through the content library API. All additional/child locations are managed by the locations API."
- "the `name`, `description`,`category` and `tone_of_voice` properties must be completed if automating the AI assistant information for a specific site. In addition, the `name` field **must** be populated if attempting to update the other fields." (business_data)
- update location: "When you update values of the data, make sure you're updating the entire property. For example, if you update the phone, make sure you send back all valid phone numbers that exist for the location..."
- Add/update location pages: "This API endpoint is currently not available for testing through this document site."
- upload (`site-content-upload-resources.md`): "Uploads up to 10 resources, such as images, from external URLs to Duda's CDN... Make sure each file has the right extension." "it can often take several seconds to respond... we recommend you perform this action asynchronously." Update page: "For any images you pass into the API, Duda strongly recommends uploading these images to the Duda first."

### 1.2 Does an update need `publish`?
- Update: available in the editor immediately; live site only after `POST .../content/publish` (quotes above).
- Webhooks (`webhooks-site-content-reference.md`): `CONTENT_LIB_CHANGED` = "when a field is updated within Business Info, Business Text, or Business Images" (source.type documented as EDITOR); `CONTENT_LIB_PUBLISHED` = "when the content library is published and applied to a live site".
- What a full site `publish_site` does to unpublished content library edits: not stated. `partner-api-concepts-collections.md` limits table says internal collection "Update data" = "Publish site/content library".
- Connected widgets (`setting-up-a-custom-template-with-connected-data.md`): "Updating the Content Library through the API then automatically propagates the right content to every connected widget on the site, with no editor access required." Its step 3 shows only the `POST .../content` push, no explicit publish call; the publish requirement comes from the update-endpoint text above.

### 1.3 Object shape

`ContentLibraryDTO` (GET response) / `ContentLibraryUpdateRDT` (POST body; `additional_locations` is not in the update body, manage via location endpoints):

| Key | Type | Notes |
|---|---|---|
| `location_data` | `ContentLibraryLocationDTO` | primary location |
| `additional_locations` | array of `ContentLibraryLocationDTO` | GET only; each has `uuid` |
| `business_data` | `BusinessDataDTO` | |
| `site_texts` | `TextDTO` | |
| `site_images` | array `ImageDTO` | |

`ContentLibraryLocationDTO` (GET; Update DTO omits `address_geolocation`: "You can't update the geolocation string via the API (you can only read it)"):

| Field | Type | Limits / notes |
|---|---|---|
| `uuid` | string | location id (additional locations) |
| `label` | string | "Max 80 characters." Shown in Content Library UI |
| `phones[]` | `{phoneNumber *: string, label?: string 0-80}` | "no specific requirement for phone numbers, Duda will display this in the same format you submit it in" |
| `emails[]` | `{emailAddress *: string, label?: string 0-80}` | |
| `address` | `{streetAddress, postalCode, region, city, country, countryCode}` all string | prose lists the first five; `countryCode` is in the schema |
| `address_geolocation` | string (read-only) | geocode address string generated in the editor |
| `geo` | `{latitude: string, longitude: string}` | Duda "will not automatically generate it. You can pass this if you know the exact LAT/LON." |
| `logo_url` | string | "Must be a public URL and be served over HTTPS." Location logo (distinct from `business_data.logo_url`) |
| `business_hours[]` | `{days *: array (min 1) of SUN\|MON\|TUE\|WED\|THU\|FRI\|SAT, open: string, close: string}` | 24h `HH:MM`; omit closed days; 24h open = `00:00` to `24:00` |
| `social_accounts` | object (map string->string) | "pass only the profile name/ID. Do not pass the full URL" (see 1.4) |
| `schema` | `SchemaInfoDTO` | "only available as a property for `location_data`, setting schema properties for `additional_locations` is not currently supported" |

`schema`: `type` string (LocalBusiness schema type, e.g. "Resort", "AnimalShelter"; full list at `developer.duda.co/docs/local-business-schema`, not in local copy), `area_served[]` `{text: string, type: ADDRESS_REGION|ADDRESS_LOCALITY|ADDRESS_COUNTRY}` ("Maximum 20 items"), `custom_fields[]` `{name *: string min 1, value: any}` (e.g. `acceptsReservations: true`, `priceRange: "$$$"`), `hide_business_address: boolean`.

`business_data` (`BusinessDataDTO`): `name` string; `logo_url`; `logo_alt_text`; `description` (prose: "Max 5000 characters", AI assistant only); `category` (prose max 500); `service_area` (prose max 500); `tone_of_voice` enum CONVERSATIONAL|HUMOROUS|ENTHUSIASTIC|INFORMATIVE|PROFESSIONAL|WITTY|AUTHORITATIVE ("Any other value outside of the enum will result in a parse error."); `data_controller` string 0-250 (GDPR). OpenAPI has no max on description/category/service_area; limits come from prose.

`site_texts` (`TextDTO`): `overview` 0-4000; `services` 0-4000; `about_us` 0-4000; `custom[]` `{label *: 0-250, text: 0-4000}`. "There is a limit of 200 `site_text` per site." Webhook samples show `about_us` stored as HTML (`<p class="rteBlock">`); accepted input format (plain vs HTML) not stated.

`site_images[]` (`ImageDTO`): `label *` 0-80 ("Identifier for image in the content library. Used when connecting this image to widgets."), `url`, `alt` 0-80.

Upload item (`UploadResourceRDT`): `src` (URL), `resource_type` IMAGE|FILE|ICON|AUDIO|VIDEO, `folder`, `target_file_name`, `ai_labeled` boolean (default false; labels image as AI-generated on the published site from the next publish; IMAGE only). Response `{n_failures: int32, uploaded_resources[]: {original_url, new_url, status: UPLOADED|NOT_FOUND|INVALID_TARGET}}`.

### 1.4 `social_accounts` keys and max lengths (`site-content-content-library-object.md`)
tripadvisor 200, youtube 50, facebook 200, yelp 300, pinterest 200, linkedin 200, instagram 60, snapchat 30, twitter/X 300, rss 2048 (feed link), vimeo 200, reddit 200, foursquare 200, google_my_business 200, whatsapp 50, tiktok 50. Prose also lists Google Plus; the example payload uses `google_plus`. The schema is a free map; key enforcement not stated.

### 1.5 How the editor / widgets consume it
- Editor: "Connect to Data" (right-click widget) links widgets to content library fields; one field can feed many widgets; connections are inherited by sites created from a template.
- Custom widgets (`content-library.md`): Handlebars `{{contentLibrary.business_data.logo_url}}`; `{{#each contentLibrary.site_texts.custom}}` with `{{#equals label "Our Services"}}`; guard with `{{#if ...}}`.
- Widget JS (`content-library-api.md`): `const contentLib = await dmAPI.loadContentLibrary();` then `contentLib.location_data.address`, `contentLib.site_texts.custom[]`. (That file says site_texts "max length of 2000 characters", conflicting with 4000 elsewhere.)
- Page Elements v2 `connected_data` (section 3).
- AI site generation (`building-ai-ready-templates.md`): "If an entire widget is connected to a Collection or Business Info with Connected Data; this content will be skipped by AI." "Do not use inline binding in your template, this content will be replaced by AI."
- Content Injection APIs are deprecated "in favor of the snippets API, connected data and the content library" (`content-injection-1.md`).

---------------------------------------------------------------------

## 2. COLLECTIONS

Files: `reference/collections-*.md`, `collection-rows-patch-collection-rows.md`, `app-collection*.md`, `docs/partner-api-concepts-collections.md`, tutorials, `docs/webhooks-collections-reference.md`, `docs/collections-api.md` (client-side JS API).

LOCAL-DOCS GAP: full OpenAPI exists locally only for: create collection, update collection, get one, list, publish, revalidate by name, revalidate by external id, test external connection, PATCH rows. Delete collection, field CRUD, create/update/delete rows, and the public (non-app) query-data have NO local OpenAPI. Their existence and paths come from `partner-api-concepts-collections.md` and `app-store-scopes.md`; bodies are "not found" except what the concept doc says.

### 2.1 Endpoint table

| Op | Method + path | Body | Success | Source |
|---|---|---|---|---|
| Create collection | `POST /api/sites/multiscreen/{site_name}/collection` | `PublicSiteCollectionRDT` | 204 (no body) | collections-create-collection.md |
| List collections | `GET /api/sites/multiscreen/{site_name}/collection` | - | 200 array of `PublicSiteCollectionRDT` (fields + all rows) | collections-list-collections.md |
| Get collection | `GET /api/sites/multiscreen/{site_name}/collection/{collection_name}` | - | 200 `PublicSiteCollectionRDT` | collections-get-collection.md |
| Update collection | `PUT /api/sites/multiscreen/{site_name}/collection/{collection_name}` | `PublicSiteCollectionRDT` | 204 | collections-update-collection.md |
| Delete collection | `DELETE /api/sites/multiscreen/{site_name}/collection/{collection_name}` | not found | not found | concepts doc, app-store-scopes.md |
| Publish collection | `POST .../collection/{collection_name}/publish` | - | 204 | collections-publish-collection.md |
| Refresh external data | `POST .../collection/{collection_name}/revalidate` | - | 204 | collections-refresh-collection-data.md |
| Refresh by external id | `POST /api/sites/multiscreen/collections/revalidate/{external_id}` | - | 200 (no body schema) | collections-refresh-collection-data-by-external-id.md |
| Test external connection | `POST .../collection/{collection_name}/external/connection` | - | 204 | collections-test-external-api-connection.md |
| Add field | `POST .../collection/{collection_name}/field` | field object (2.2) | not found | concepts doc |
| Rename field | `PUT .../collection/{collection_name}/field/{field_name}` ("new name") | not found | not found | concepts doc |
| Delete field | `DELETE .../collection/{collection_name}/field/{field_name}` ("Removes that field's data across all rows.") | - | not found | concepts doc |
| Create rows | `POST .../collection/{collection_name}/row` ("array of `{data}`") | not found (A1) | not found | concepts doc |
| Update rows (full) | `PUT .../collection/{collection_name}/row` ("each row requires its id") | not found | not found | concepts doc |
| Patch rows | `PATCH .../collection/{collection_name}/row` | array 1-100 of rows | 200 bulk result | collection-rows-patch-collection-rows.md |
| Delete rows | `DELETE .../collection/{collection_name}/row` ("row ids in body") | not found | not found | concepts doc |
| Delete one row | `DELETE .../collection/{collection_name}/row/{row_uuid}` | - | 204 | app variant spec; concepts doc lists it for Partner API |
| Query rows | `POST .../collection/{collection_name}/query-data` | `PublicDataQueryRDT` | 200 page of rows | app spec path `/site/{site_name}/collection/{collection_name}/query-data`; public path inferred from concepts doc ("`POST /query-data`") |

(`...` = `/api/sites/multiscreen/{site_name}`.)

Rate limit, refresh by external id: "This endpoint may cause resource intensive operations and may only be called a maximum of once every 15 minutes." Scope: "Revalidate all collections in all sites under the same account that use the provided external id."

Per-call limits: PATCH rows 1-100 (`minItems 1, maxItems 100`). Create/update/delete rows per-call caps: not found (concepts doc: all "accept arrays (batch)"). Query `page.pageSize` default 50, min 1, max 200; `pageNumber` zero-based.

Error codes: 400, 401, 429 (collections); app variants add 403 `{message, error_code: AccessForbidden}` and 500 (empty).

### 2.2 Collection object (`PublicSiteCollectionRDT`)

| Field | Type | Notes |
|---|---|---|
| `name` | string | max 50 chars; used as `{collection_name}` |
| `fields[]` | `PublicSiteCollectionFieldRDT` | create requires at least one field (concepts doc) |
| `values[]` | `PublicSiteCollectionRowRDT` | rows (internal only; external collections hold no values) |
| `item_count` | int32 | rows in collection |
| `external_details` | `PublicExternalCollectionDetailsRDT` | presence/`enabled` = external collection |
| `base_refresh_interval` | string or null, ISO-8601 duration | "Configured frequency for automatic external collection data refresh." external only |
| `customer_lock` | string | see below |
| `regular_page_bindable` | boolean | "Whether collection is bindable to non-dynamic pages" |
| `static_page_bindable` | boolean, DEPRECATED | older name for the same switch; tutorials still use it |

`customer_lock`: the OpenAPI enum is the single malformed string `["unlocked, structure_locked, locked"]`. Schema prose: `'unlocked'` no limits (null in a response == unlocked); `'structure_locked'` "customers can't edit, add or remove collection fields"; `'view_only'` "customers can't edit fields and internal collection data". Rules: "null value will not change collection lock state"; "image collections can only be locked for 'view_only' state"; "external collections can only be locked for 'structure_locked' state". `collections-object.md` says image collections "can only be set to the 'locked' or 'unlocked' states" (see A5).

Field object (`PublicSiteCollectionFieldRDT`): `name` string ("Use a URL friendly string"); `type` (below); `inner_collection_fields[]` (recursive; "inner collections can only be nested one level deep"); `multi_select_options[]`; `single_select_options[]`. Rename only: "Changing a field's type is not supported via API or MCP (editor-only type migration)." "Updating the options array replaces it."

**Field type enum (`PublicFieldType`, lowercase in OpenAPI, 21 values)**: `text`, `image`, `link`, `business_hours`, `location`, `video`, `collection`, `email`, `phone`, `collection_ref`, `plain_text`, `number`, `date_time`, `social_accounts`, `multi_select`, `boolean`, `icon`, `single_select`, `dynamic_page`, `store_page`, `popup`.

| type | Editor name | Value format / limit |
|---|---|---|
| `plain_text` | Plain Text | no escaped HTML; max 2000 chars |
| `text` | Rich Text | may contain escaped HTML; docs say max 2000 chars, but a live row POST on `9e0e44f4` (Viktor, 2026-09-29) accepted up to 5,000 and 400s beyond it ("max allowed 5,000 symbols") |
| `image` | Image | absolute public URL; external images not resized/optimized, upload first |
| `link` | Link | URL string; anchor targets validated on API write (below) |
| `number` | Number | numeric, not string: `{"price": 19.99}` |
| `date_time` | Date & Time | ISO: "-0100-07-12T15:03:44", "2000-10-31T01:30:00", "2000-10-31T01:30", "2000-10-30", "01:30"; display formatter tokens (G,u,y,D,M/L,d,Q/q,Y,W,E,e/c,F,a,h,K,k,H,m,s,S,A,n,N,V,z,O,X,x,Z) |
| `multi_select` | Multi-select | `multi_select_options`; max 30 options |
| `single_select` | Single Select | `single_select_options`; value e.g. `"Yes"` |
| `boolean` | - | boolean (concepts doc; missing from collections-object type table) |
| `business_hours` | Business Hours | `[{days:[MON..], open:"9:00", close:"18:00"}]` |
| `location` | Location | `{address_geolocation, geo:{longitude,latitude}, address:{streetAddress}}` |
| `video` | Video | public YouTube / Vimeo / DailyMotion URL |
| `email`, `phone` | Email, Phone | valid address / number |
| `social_accounts` | Social Accounts | object network -> handle (keys seen: email, whatsapp, facebook, twitter, instagram, youtube, linkedin, yelp, pinterest, google_my_business, waze, vimeo, snapchat, reddit, tripadvisor, foursquare, rss) |
| `collection` | Inner Collection | array of objects, e.g. `[{alt,url},...]`; "Inner collections can include all field types except collection"; max 15 inner fields (external) |
| `icon` | Icon | single SVG; cell value `{"icon": "<url>"}`, URL validated |
| `collection_ref` | Collection Ref | DEPRECATED ("replaced by dynamic filters"); "unsupported on internal collections" |
| `dynamic_page`, `store_page`, `popup` | - | `store_page` cell value `StorePageValue`; formats for `dynamic_page` / `popup` not found |

Anchor validation (`collections-object.md`, changelog 2026-11-08): "When you write rows through the Partner API (`POST`, `PUT`, or `PATCH` `/collection/{collection_name}/row`), the API validates anchor targets against the site." "If an anchor does not resolve to an anchor on the site, the write request is rejected with a validation error." "Validation applies only to anchor targets on the Partner API write path. It does not apply to non-anchor link targets or to edits made in the site editor." Gated by feature flag `ecom.collections.link.anchor.validation.enabled`; "Rollout is progressive, so behavior can differ by account until rollout completes."

Field create payload examples: `{"name":"my-field","type":"<TYPE>"}`; `{"name":"my-inner-collection","type":"collection","inner_collection_fields":[{"name":"title","type":"text"}]}`; `{"name":"Languages","type":"multi_select","multi_select_options":["Arabic",...]}`.

### 2.3 Row object (`PublicSiteCollectionRowRDT`)

| Field | Type | Notes |
|---|---|---|
| `id` | string | row id (app delete path param `row_uuid`; collections-object.md says "Int") - A2 |
| `data` | object | map fieldName -> value |
| `page_item_url` | string | slug of the dynamic page generated by the row; max 350 chars; unique per row; "must be unique for each row and only contain lowercase characters, numbers, dashes, and underscores" (tutorial). Static-page use: `_all_` or a single page path (e.g. `/about`); "You can only use `_all_` or a single page once in the collection" |
| `status` | `ACTIVE`\|`PREVIEW`\|`DRAFT` | ACTIVE "on the published site and in the editor"; PREVIEW "in the editor only"; DRAFT "on neither, the row is kept in the collection table only". "A row created without a status is ACTIVE; an update or patch without one keeps the row's status." |

PATCH rows (`collection-rows-patch-collection-rows.md`): "Updates only the fields you send on existing rows of a collection; the other fields keep their values. Identify each row by its `id`. Send 1 to 100 rows per request." Response 200: `{results[]: {key: string (row id), status: SUCCESS|FAILED, errors[]: {code,message}}, summary: {total, successful, failed}}` (results in request order).

Query rows (`PublicDataQueryRDT`, all optional): `fields[]` projection; `filters[]` `{field *, operator * (EQ|IN|NE|NIN|GT|GTE|LT|LTE|BTWN), value *}`; `search` string; `sort[]` `{field *, direction * ASC|DESC}`; `page {pageNumber>=0, pageSize 1-200 default 50}`; `statuses[]` ACTIVE|PREVIEW|DRAFT ("If not provided or left empty, rows of every status are returned"); `language` (~90 locale codes e.g. en, es, ja, pt, fr, de, tr, en-gb, ... kl; "Must be provided if the collection is multilingual"). Response `{limit, offset, results[] rows, site_name, total_responses}`. Operator typing (JS API doc): GT/GTE/LT/LTE/BTWN number only; BTWN needs exactly two values.

Multi-language: "create/update rows write only to the collection's default language (no per-language write parameter)"; GET collection returns default-language data only.

Not available via API (concepts doc): CSV import/export; reorder fields; create dynamic page from a collection ("Dynamic pages are created and laid out in the editor", but see 3.3); bind page head/SEO via the collections API.

### 2.4 External collections
`external_details` (`PublicExternalCollectionDetailsRDT`; all optional in schema):

| Field | Type | Notes |
|---|---|---|
| `enabled` | boolean | collection is external |
| `external_endpoint` | string | absolute URI; "must return a `Content-Type` header set to `application/json` other content types will cause an error when creating the collection"; "A single external collection endpoint cannot exceed 20MB of data." Must be publicly accessible JSON |
| `collection_data_json_path` | string | dot-delimited path to the array in the response, e.g. `results` |
| `authorization_header_value` | string | auth header value; scheme/format not stated |
| `custom_headers[]` | `{name: string, values: string[]}` | |
| `external_id` | string | group id used by refresh-by-external-id |
| `page_item_url_field` | string | field whose value is the dynamic-page slug; values unique, "only lowercase letters, numbers, underscores, and dashes" |

Update warning: "When changing external details, you should include all existing properties. Any missing properties in your request, will be deleted from the collection configuration." Also: "Only the collection settings can be updated with this endpoint. Updating a field of a collection can be done with the Fields API."

Caching / refresh:
- "By default, Duda caches the data for an external collection to help with performance. By default, we cache a collection up to 2hrs. If you want to update the data in the site immediately, you can use one of the revalidate calls." (concepts doc)
- `base_refresh_interval` (ISO-8601 duration) controls auto refresh.
- Revalidate: "initiates an asynchronous retrieval of data from an external source. Upon detecting any changes in the data, Duda's database will be updated, and the cache for all site pages will be cleared." "may take up to 3 minutes to take effect... typically ranging from 30-60 seconds for smaller collections to 60-90 seconds for larger collections. If the data retrieval is successful, the data is stored indefinitely."
- Tutorial: "Duda will check the endpoint roughly every two hours and cache any updates that are found. Any changes will be immediately reflected on the **published** site, you do not need to manually republish to keep the data in sync." (same tutorial also says "roughly every hour or two").
- Lock: external collections only `structure_locked` or unlocked. `collections-object.md`: external collections "will not have a 'values' property containing actual data."
- Test connection: 204 on success; failure status/body not stated.

### 2.5 Publish semantics: are row changes live immediately?
`collections-publish-collection.md`: "Publishes a single collection, applying changes made in the editor to the published (live) version of the site. This allows collection updates to be made available on the live site individually, without requiring a full republish of the site."
- "For internal and image collections, the endpoint publishes the collections data and refreshes the site cache, making the updated content immediately available on the live site."
- "For external collections, the endpoint publishes only the collection definition (its fields and endpoint configuration). The collections data is subsequently synchronized from the configured external source in accordance with the collections settings."
- "A typical usage flow is to create or update a collection and its rows through the API, and then call this endpoint to publish the collection to the live site."
- Limits table, row "Update data": Internal = "Publish site/content library"; External = "Automatic".
- Row `status` also gates visibility; only ACTIVE rows appear on the published site.
- Editor tutorial: editor row edits "save automatically" and connected widgets update in the editor. Whether API row writes are live before publish: implied NOT live until publish (A3).
- Webhooks: `COLLECTION_CREATED`, `COLLECTION_UPDATED`, `COLLECTION_DATA_CHANGED` (`data.collection_name`), `COLLECTION_DELETED`, `COLLECTION_ROW_ADDED|UPDATED|DELETED` (`data.collection_name`, `data.collection_id`, `data.row_ids[]`, `data.row_count`; user-defined collections only; one event per API call; "Operations that do not add, modify, or destroy rows (such as reordering rows or removing a field from all rows) emit only `COLLECTION_DATA_CHANGED`").

### 2.6 Limits (`partner-api-concepts-collections.md`)

| | Internal | External |
|---|---|---|
| Collections per site | 100 (incl. image collections) | 100 |
| Rows | 1,000 | blank |
| Fields | 150 | 100 |
| Multi-select options | 30 | 30 |
| Inner collection fields | NA | 15 |
| Text field chars | 2000 | blank |
| Collection name chars | 50 | 50 |
| Field name chars | 50 | 50 |
| Page item URL chars | 350 | 350 |
| Endpoint payload | - | 20 MB |
| Rows per PATCH call | 100 | - |

Changelog 2026-11-29: "Internal collections now support up to 1,000 rows and 150 fields, up from 500 rows and 50 fields."

### 2.7 JS Collections API (custom widgets only, `docs/collections-api.md`)
`var collection = await dmAPI.loadCollectionsAPI(); await collection.data("name").where(f,op,v).orderBy(f,dir).pageSize(n).pageNumber(n).get()`; pageSize default 50, max 100; pageNumber default 0; `.aggregate()` with count/sum/avg/min/max/facets and `.unwind()`. Dynamic page row data: `dmAPI.dynamicPageApi()`, `.isDynamicPage()`, `await .pageData()` (`dynamic-pages-js-api.md`; also works for store pages).

---------------------------------------------------------------------

## 3. CONNECTED DATA / BINDINGS

### 3.1 Discovery endpoints (Page Elements v2; flex/Editor 2.0 sites only)
"The Page Elements v2 API supports Flex/Editor 2.0 sites only, not Classic Editor sites. Requests against Classic sites return HTTP `400`: `Page elements are only supported for flex sites`."

| Method + path | Params | Response |
|---|---|---|
| `GET /api/sites/multiscreen/v2/{site_name}/binding-options` | site_name | `BindingOptions`: site-wide sources ("Currently the site's content library, site texts and site images"); use for header/footer |
| `GET /api/sites/multiscreen/v2/{site_name}/pages/{page_uuid}/binding-options` | site_name, page_uuid (from List pages), query `dynamicPageItem` (string; the row, i.e. the item segment of the page URL, whose values `resolved_value` reports; default: row of the referring page URL, then the collection's first row) | `BindingOptions`: content library, site texts, site images, plus the page's collection fields when the page is dynamic |

Errors: 400, 401, 402, 405, 429, 500.

`BindingOptions.sources[]` is oneOf:
1. Field source (`kind: "FIELD"`): `source` enum CONTENT_LIBRARY | DYNAMIC_PAGE | COLLECTION_ITEM | REPEATER_ITEM | SITE_TEXT | SITE_IMAGES ("Copy this verbatim into the leaf's source"), `fields[]`.
2. Collection source (`kind: "COLLECTION"`): `source` enum COLLECTION | DYNAMIC_PAGE | REPEATER_ITEM, `collection` (required when source=COLLECTION), `field` (inner-collection field of the current row; required when source=DYNAMIC_PAGE), `types[]`, `fields[]` (row fields for per-slot mapping).

`BindingOptionsField`: `field *` (key), `label` (editor display name), `types[]` (TEXT, LINK, IMAGE, BACKGROUND_IMAGE, LOCATION, ICON, PHONE, EMAIL, VIDEO, SOCIAL_ACCOUNTS, IMAGE_COLLECTION, COLLECTION; "Absent means the field can be bound to nothing", e.g. a multi-select), `empty` boolean ("Binding to one is allowed - it resolves once the value is filled in"), `resolved_value` string (current value; absent on collection row fields), and collection-row-only `filterable`, `sortable`, `operators[]` (EQUALS, NOT_EQUAL, GREATER_THAN, GREATER_OR_EQUAL, LESS_THAN, LESS_OR_EQUAL, ONE_OF, NOT_IN, BETWEEN, CONTAINS_ALL), `options[]` (fixed option names for select fields).

### 3.2 `field` path formats per `source` (verbatim from `TextBinding.field`)
- CONTENT_LIBRARY: "three namespace roots mirror the Content Library resource": `business_data.{name|logo_url}` (global only, cannot be scoped to a location); `location_data.{business_hours|logo_url|phones.{label}|emails.{label}|social_accounts.{network}}` (primary location); `additional_locations.{id}.{field}` by numeric id, e.g. `additional_locations.12345.phones.Office`. "Labels are matched case-insensitively and echoed lowercase." A whole location (LOCATION slot, e.g. MAP) is the bare root `location_data` or `additional_locations.{id}`; a whole social list is `location_data.social_accounts` / `additional_locations.{id}.social_accounts`. "There are two logos: location_data.logo_url is that location's, business_data.logo_url is the site's own."
- DYNAMIC_PAGE: the collection field name (current row of the page's collection).
- COLLECTION_ITEM: only inside a list item; a field name of that list's collection (default source in item mappings).
- REPEATER_ITEM: only inside a repeater template (REPEATER_ITEM element, or the first item of ADVANCED_TABS/ADVANCED_ACCORDION with `connected_data.repeat`); a field name of that repeater's collection.
- SITE_TEXT: `overview`, `about_us`, `services`, or `custom.{label}` (e.g. `custom.tagline`), echoed lowercase.
- SITE_IMAGES: the site image `label` (case-sensitive). "The site logo is not here - it is CONTENT_LIBRARY business_data.logo_url".

### 3.3 Binding objects (element `connected_data`, and page-level `connected_data.seo`)
- Leaf bindings `TextBinding` / `ImageBinding` / `LinkBinding` (also Email, Phone, Icon, Location): `{source, field *}`; `field` required (minLength 1); `source` "optional inside a list item mapping, where it defaults to COLLECTION_ITEM - required everywhere else".
- `CollectionBinding`: `{source * (COLLECTION|DYNAMIC_PAGE|REPEATER_ITEM), collection (when COLLECTION), field (inner collection; when DYNAMIC_PAGE or REPEATER_ITEM), query}`; `query = {filters[], sort[], limit}`; filter = `{field *, operator * (10-value enum above), values[] (single-valued operators take a one-element list; select fields use option names), dynamic_value: {field *}}` (dynamic_value = "Filter value taken from the row the current page is bound to"; field of the PAGE's collection); sort = `{field *, order * ASC|DESC}`; `limit` int >= 1.
- List-valued props (`ListBinding...`) = CollectionBinding plus `item` mapping of per-slot bindings (e.g. MEDIA_SLIDER slide: `title`, `desc`, `link`, `button.text`, `media.img_src`, `media.alt`).
- Elements carrying `connected_data` (Insert Element schemas): Accordion, AdvancedAccordion(+Item), AdvancedTabs(+Item), Button, ClickToCall, Column, InnerColumn, Email, Form(+Step, ButtonsContainer), Icon, Image, Map, MediaSlider, Paragraph, PhotoGallery, Repeater(+Item), Section, Shape, SocialIcons, Video. Example prop paths: Button `data.link`/`data.text`; Paragraph `data.content`; Repeater `repeat`.
- Page level (Pages v2): `POST /api/sites/multiscreen/{site_name}/pages` create body `{type: REGULAR|DYNAMIC, collection: {name}, page: {uuid, title, path, seo{title,description,og_image,no_index}, header_html, draft_status: STAGED_DRAFT|DRAFT}}`; `PUT /api/sites/multiscreen/{site_name}/pages/{page_uuid}` update body includes `collection {name}`, `connected_data.seo {title: TextBinding, description: TextBinding, og_image: ImageBinding}`, `client_locked`. "collection ... Applicable only for dynamic pages" - this is how a dynamic page is bound to a collection by REST (A4). Quotes: "A DYNAMIC_PAGE binding needs a dynamic page." "On update, seo replaces the bindings: a setting it leaves out is disconnected, and an empty object disconnects them all. Omit seo to leave them unchanged. While connected, a setting shows the bound value. When that value is empty, title and description show the static value in seo". Page response `type`: REGULAR, DYNAMIC, BOOKING_WIDGET, STORE_PRODUCT, STORE_CATEGORY; plus `collection_name`. Link type DYNAMIC_PAGE href: `/dynamic-page/item-slug`.

### 3.4 Related tutorials
- `setting-up-a-custom-template-with-connected-data.md`: define collection + bindings once on a template, then push rows per site. Says "Field types must be uppercase" (conflicts with lowercase enum, A6) and "check the **Allow use on static pages** option" / `static_page_bindable: true` to bind the same collection to a regular-page widget and a dynamic page at once.
- `using-an-external-collection-on-a-static-page.md` limits: editor refresh required after toggling; "You cannot use more than one collection on a page"; "You cannot use more than one row from a collection on a page"; "In order to use an external collection, you actually have to send the *static_page_bindable* property".
- Collection-connectable widgets per editor tutorial: list, photo gallery, image/media slider, accordion; REST schemas also cover repeater, advanced tabs/accordion.

---------------------------------------------------------------------

## 4. PERSONALIZATION RULES

Files: `reference/personalization-rules-*.md` (published per changelog 2026-10-14). Note the extra `/site/` path segment.

| Op | Method + path | Params / body | Success | Errors |
|---|---|---|---|---|
| List rules | `GET /api/sites/multiscreen/site/{site_name}/personalizations` | query `limit` int32 default 50 (max 200), `offset` int32 default 0, `status` DRAFT\|ACTIVE\|PAUSED, `managedOnly` boolean default false | 200 `{limit, offset, results[], total}` sorted by priority | 400,401,402,403,404,405,429,500 |
| Create rule | `POST .../personalizations` | `PersonalizationRulePayloadRDT` | 200 rule | 400,401,402,404,405,429,500 |
| Get rule | `GET .../personalizations/{id}` | path `id` | 200 rule | 400,401,402,404,405,429,500 |
| Update rule | `PATCH .../personalizations/{id}` | payload | 200 rule | 400,401,402,404,405,**409**,429,500 |
| Delete rule | `DELETE .../personalizations/{id}` | - | 204 | 400,401,402,404,405,429,500 |
| Reorder | `POST .../personalizations/reorder` | `{ids *: string[]}` ("index 0 = highest priority"; "Must include exactly the rules that should be reordered") | 204 | 400 "Empty list", 404 rule/site not found |
| List action types | `GET .../personalizations/action-types` | - | 200 catalog (untyped; "including the enumerated values for SPECIAL_EFFECT.effectKey") | |
| List condition types | `GET .../personalizations/condition-types` | - | 200 catalog | |

(`...` = `/api/sites/multiscreen/site/{site_name}`.)

Behaviors: create: "Creates a rule with its conditions and actions in a single transaction. If the requested name collides with an existing rule, the server auto-appends a suffix. If priority is omitted, the server places the new rule at the end of the list." (`max(priority)+1`). Update: "Fields set to null are preserved. Conditions and actions are replace-on-provide: send null to leave them untouched, or send a list to replace them entirely. Updating conditions/actions on a rule whose existing payload contains UNSUPPORTED entries returns 409" (error code `RULE_CONTAINS_UNMANAGED_ACTIONS`). Delete: "cascades to its conditions, actions, and (if any) linked popup template binding. Delete is allowed regardless of whether the rule is manageable via this API." List: unsupported rules appear as UNSUPPORTED placeholders with `manageableViaApi = false`; `managedOnly=true` hides them. Whether activating a rule needs a site publish: not stated (A8).

Rule payload (`PersonalizationRulePayloadRDT`; response `PersonalizationRuleRDT` adds `id`, `creation_time` date-time, `manageable_via_api`):
- `name` string 0-200 (required on create; unique per site); `description` string 0-1000; `status` DRAFT|ACTIVE|PAUSED; `priority` int32 (lower runs earlier); `show_once` boolean ("actions fire at most once per visitor session"); `conditions[]` (AND-ed); `action` (a single oneOf object discriminated by `type`).
- Response: "Conditions are AND-ed; matching rules run all their actions."

Condition types (`type`: ALWAYS, USER_VISIT_NUMBER, DATE_TIME_RANGE, DEVICE, LOCATION, URL_PARAMS, SITE_LANGUAGE, UNSUPPORTED):

| type | Fields |
|---|---|
| ALWAYS | none; "Always matches" |
| USER_VISIT_NUMBER | `visit_number` int32 max 10000 (1-based; 1 = first visit) |
| DATE_TIME_RANGE | `start_at`, `end_at` (ISO local date-time `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$`), `all_day` bool (time ignored if true), `timezone` Olson id (`^[A-Za-z_/+\-0-9]+$`), `recurrence` RFC 5545 RRULE |
| DEVICE | `devices[]` enum MOBILE, DESKTOP |
| LOCATION | `locations[]` of `{latitude: double, longitude: double, name, radiusKm}`; "Exactly one geo location"; radiusKm "Ignored: visitors within 50 km of the point match." |
| URL_PARAMS | `params` map string -> string; "Query parameters that must all be present" |
| SITE_LANGUAGE | `languages[]` BCP-47 codes, minItems 1 (pattern `^[a-zA-Z]{2,3}(-[a-zA-Z]{2,4})?(-[a-zA-Z0-9]{2,8})?$`) |
| UNSUPPORTED | read-only placeholder: `legacy_condition_type`, `managed_externally: true` |

Action types (`type`: NOTIFICATION_BAR, POPUP, SPECIAL_EFFECT, UNSUPPORTED); all have `target_pages`: "ALL" or an array of page aliases (default ALL):

| type | Fields |
|---|---|
| NOTIFICATION_BAR | `html` string 0-4000 (sanitized, Jsoup basicWithImages: "script tags and event handlers are stripped"), `background_color` hex `^#([0-9A-Fa-f]{3}\|[0-9A-Fa-f]{6})$`, `duration_seconds` int max 86400 (0/omitted = persistent) |
| POPUP | `popup_uuid` string (UUID of an existing popup page; "create the popup in the editor first"), `delay_ms` int max 60000 (runtime truncates to whole seconds) |
| SPECIAL_EFFECT | `effect_key` string (validated against the live catalog at write time via GET /action-types), `duration_seconds` int max 86400 |
| UNSUPPORTED | `legacy_action_type`, `managed_externally: true` |

Effect key list and catalog response shapes: not found locally. Related JS events: PERSONALIZATION_RULE_IMPRESSION, PERSONALIZATION_RULE_LINK_CLICK (`docs/javascript-functions.md`).

---------------------------------------------------------------------

## 5. BLOG

Files: `reference/blog-*.md`, `reference/app-blog*.md`, `docs/webhooks-blog-reference.md`, `changelog/new-blog-post-endpoints.md`.

### 5.1 Blog (site-level) endpoints

| Op | Method + path | Body | Success |
|---|---|---|---|
| Create blog | `POST /api/sites/multiscreen/{site_name}/blog` | `BlogUpdatePayloadRDT` `{name, title, description}` strings, none flagged required | 200 `BlogResponseRDT` |
| Get blog | `GET /api/sites/multiscreen/{site_name}/blog` | - | 200 `BlogResponseRDT` |
| Update blog | `PATCH /api/sites/multiscreen/{site_name}/blog` | `{name, title, description}` | 200 `BlogResponseRDT` |
| Delete blog | `DELETE /api/sites/multiscreen/{site_name}/blog` | query `deleteBackups` boolean (meaning not described) | 204 |
| Import RSS | `POST /api/sites/multiscreen/{site_name}/blog/import` | `{feed_url: string, import_type: APPEND\|OVERWRITE, layout_id?: string}` | 200 `{feed_url, import_type, layout_id}` |

`BlogResponseRDT`: `name`, `title`, `description`, `image`, `image_alt_text` (strings; `image`/`image_alt_text` are not settable via documented payloads), `layouts[]` `{id, name, default: boolean}` ("Layouts a post of this blog can be placed on, default layout first. Empty when the site has no blog layouts."; pass `id` as `layout_id`).

RSS import quotes: "The posts are added as drafts and need to be published before they appear on the live site." "Before importing, we recommend validating the feed via W3C Feed Validation." "Blog posts added through this method will be added to the site in `DRAFT` mode. These blog posts will need to be published through the editor to appear on a published site." Import from WordPress or an arbitrary URL: not found (RSS `feed_url` only). APPEND vs OVERWRITE semantics beyond the names: not stated. Errors on all: 400, 401, 402, 405, 429, 500.

### 5.2 Posts

| Op | Method + path | Params / body | Success |
|---|---|---|---|
| List posts | `GET .../blog/posts` | query `limit` int32 default 50 (max not stated), `offset` int32 default 0, `content` boolean default false | 200 `{limit, offset, results[], total_responses}` |
| Get post | `GET .../blog/posts/{post_id}` | post_id "returned by List blog posts" | 200 post |
| Create (import) post | `POST .../blog/posts/import` | `ImportBlogPostPayloadRDT` | 200 `{id, title, description, author, content, layout_id}` |
| Update post | `PATCH .../blog/posts/{post_id}` | `PublicUpdatePostPayloadRDT` | 200 post |
| Delete post | `DELETE .../blog/posts/{post_id}` | - | 204 |
| Publish post | `POST .../blog/posts/{post_id}/publish` | - | 204 |
| Unpublish post | `POST .../blog/posts/{post_id}/unpublish` | - | 204 |

(`...` = `/api/sites/multiscreen/{site_name}`.) Errors: 400, 401, 402, 405, 429, 500.

There is NO separate "create post"; creation is "Import blog post": "Imports a single post into a site's existing blog. The post is added as a draft and needs to be published before it appears on the live site." (blog must already exist).

Import body (`ImportBlogPostPayloadRDT`, none flagged required): `title`, `description`, `author`, `content` (strings), `main_image {url}`, `thumbnail {url, alt_text}`, `layout_id` ("Omitted: the blog's default layout"). Content format (HTML/markdown/blocks) is NOT STATED (A7). `tags`, `meta_title`, `no_index`, `path` are not accepted on import; set via PATCH.

Update body (`PublicUpdatePostPayloadRDT`): `title`, `description`, `author_name`, `meta_title`, `path`, `no_index` boolean, `tags[]` strings, `main_image {url}`, `thumbnail {url, alt_text}`, `publish_date` date-time, `schedule_publish_date` date-time, `layout_id`. NO `content` field: body content cannot be changed via PATCH. The 200 response schema of update omits `main_image`/`thumbnail`.

Post response (`PublicRestPostResponseRDT`): `id`, `title`, `description`, `author_name`, `meta_title`, `path`, `no_index`, `tags[]`, `status` (string), `creation_date`, `publish_date`, `schedule_publish_date` (date-time), `main_image {url}`, `thumbnail {url, alt_text}`, `layout_id` ("Omitted when the site has no blog layouts"). The list/get schemas have no `content` field even though list has a `content` query flag (A7). Object doc example: `"path": "designer-gutters/6-seamless-steel-gutters-in-hugo-mn"`, `"status": "PUBLISHED"`, `"creation_date": "2024-07-17T14:46:00"`, `"schedule_publish_date": "2025-12-25T08:30:15"`.

Status values: `blog-blog-post-object.md`: "Can be PUBLISHED or UNPUBLISHED." Import docs say posts land in `DRAFT` mode. Live vs draft: imported posts are drafts, live only after the publish call (REST publish text is only "Publishes a blog post."). Changelog (`new-blog-post-endpoints.md`): "Automate your blog workflow with new endpoints to publish and unpublish posts, along with updating blog meta data and deleting posts." Webhooks (`webhooks-blog-reference.md`): `BLOG_CREATED` (source.type EDITOR or API), `BLOG_POST_PUBLISH` `data {title, republish, first_publish}`.

Limits (title/description/content length, tag count, slug rules, scheduling mechanics, whether `schedule_publish_date` auto-publishes): not stated.

App Store variants (`/site/{site_name}/blog...`): GET_BLOG = get blog, list posts, get post; UPDATE_BLOG = import post, delete, update, publish, unpublish. Create/update/delete blog and RSS import are not in the app scope list.

---------------------------------------------------------------------

## 6. SITE THEME (global design)

Files: `reference/sites-get-site-theme.md`, `sites-update-site-theme.md`, `sites-site-themes-object.md`, `docs/site-themes.md`.

| Op | Method + path | Body | Success |
|---|---|---|---|
| Get theme | `GET /api/sites/multiscreen/{site_name}/theme` (getGlobalDesign) | - | 200 `GlobalDesignRDT` |
| Update theme | `PUT /api/sites/multiscreen/{site_name}/theme` (updateGlobalDesign) | `GlobalDesignRDT` | 200 (no body schema) |

Errors: 400, 401, 402, 405, 429, 500. Update quotes: "Updates a site's theme. Send every color in the theme, each with its `id`, not only the colors you're changing." "The request JSON must provide the `id` of the color." "This API requires all colors within the site's theme to be sent in order to update." Whether non-color sections are replace-all or partial: not stated (A9).

`GlobalDesignRDT` keys: `colors[]`, `text`, `buttons`, `sections`, `columns`, `inner_columns`, `background`.

- `colors[]`: `{id, label, value}`; `id` "Needs to follow the pattern: "color_<number>" (color_1, color_2, etc). This property cannot be changed."; `value` "RGB/RGBA/HEX color value. This will be converted to RGBA by Duda."; `label` "50 chars max. HTML-safe string". Reference in styles as `var(--color_1)`.
- `text`: keys `default`, `h1`, `h2`, `h3`, `h4`, `h5`, `h6`, `paragraph`. Style (all strings): `color`, `font_family` ("Does not accept fallback fonts"), `font_size` ("Only accepts px"), `font_weight`, `font_style` ("Supports: italic"), `text_decoration` ("Supports: underline"), `text_transform` ("Supports: uppercase"), `letter_spacing`, `line_height`, `text_direction`, `breakpoints {mobile{font_size}, tablet{font_size}}` ("Breakpoint overrides will only accept `font_size` and may only be set for mobile and tablet"). `default` additionally has `link`, `link_hover`, `link_active` each `{color, text_decoration}`.
- `buttons`: `primary`, `secondary`, each `{box_shadow, background{color, gradient, image{url, display_mode, position}}, border{color, width, radius}, icon{color}, hover{background{color}, border{color}, text{color, font_weight, text_decoration, font_style}}, text{color, font_size, font_weight, text_decoration, font_style, font_family, text_align, direction}, breakpoints{mobile|tablet{text{font_size}}}}`. Notes: `box_shadow` "GRBA [sic] color + 4 px length values (offset-x, offset-y, blur-radius, spread-radius) + optional inset. Color MUST be at the beginning"; `background.gradient` "Cannot be combined with image"; `border.color`/`width` "1-4 space-separated values", `radius` "1-4 pixel values"; `font_weight` "100".."900", "bold", "normal"; `text_decoration` "underline" or "none"; `font_style` "normal" or "italic"; `font_family` "Single font name only - no fallbacks supported"; `text_align` left|center|right; `direction` ltr|rtl; `font_size` px only. Button background image enum: `display_mode` COVER|CONTAIN|TILE|NO_REPEAT, `position` the 9 values below.
- `sections`: `{spacings{padding_top,padding_bottom,padding_left,padding_right}, content_width{default_content_mode: constrained_width|full_width, default_max_width_constraint}, breakpoints{mobile|tablet{spacing{padding_*}}}}`. `default_max_width_constraint`: "Combined value and unit. Supports PX (960-1920) and VW (50-100). Examples: "1000px", "60vw"". Padding "supports px, %, vw, vh".
- `columns`, `inner_columns`: `{spacings{padding_*}, breakpoints{mobile|tablet{spacing{padding_*}}}}`. (OpenAPI property is `spacings`; the object-doc Columns table says `spacing`; the example uses `spacings`.)
- `background`: `{color, gradient, image{url, display_mode COVER|CONTAIN|TILE|NO_REPEAT, position (top|center|bottom x left|center|right: "top left", "top center", ..., "bottom right"), attachment fixed|initial}, breakpoints{mobile|tablet{color, gradient, image}}}`. "image and gradient are mutually exclusive - only one can be provided at each level." The object-doc table lists attachment 'fixed'|'scroll' and the example uses "scroll" (A10); its background breakpoint table lists only `mobile`, OpenAPI has mobile and tablet.
- Only breakpoints exposed: mobile and tablet (desktop is the base). Pixel widths of breakpoints: not stated. Nav styles, custom-font upload, other theme panel areas: no keys in the schema.

Draft vs live: the local docs do not say whether theme updates stay draft until `publish_site` (A11). (The Duda connector instructions in this session say theme edits "are drafts until publish_site"; that is not from the local docs.)

Recommended palette convention for AI-populated templates (`building-ai-ready-templates.md`): color 1 = main text / strongest contrast; color 2 = buttons, hover, secondary text; color 3 = primary background; colors 4-5 additional backgrounds; 6+ free. Preset palettes in `docs/site-themes.md` use columns Primary, Secondary, Main Background, Background 2, Background 3 (e.g. Blue Harmony: rgba(11,25,86,1) / rgba(79,133,239,1) / rgba(250,252,255,1) / rgba(189,217,253,1) / rgba(233,243,255,1)). Theme colors can also be set during Generate Site with AI via the `instructions` field.

---------------------------------------------------------------------

## 7. CHANGELOG (local `changelog/` covers 2026-10-05 onward only)

| Date | Item |
|---|---|
| 2026-10-14 | Personalization Rules endpoints published (create/get/list/update/delete/reorder/action-types/condition-types). Popups endpoints also published (create/get/list/update/delete/translate/retranslate). |
| 2026-10-18 | Webhooks `COLLECTION_ROW_ADDED`, `COLLECTION_ROW_UPDATED`, `COLLECTION_ROW_DELETED`. |
| 2026-11-08 | App Store collection field endpoints (add/update/delete field); App Store scopes reference; Partner API row writes (POST/PUT/PATCH `/collection/{name}/row`) now validate link-field anchor targets (references `collection-rows-create-rows`, `collection-rows-update-rows`, `collection-rows-patch-collection-rows`). |
| 2026-11-29 | Internal collections raised to 1,000 rows and 150 fields (from 500 / 50); row-webhook default limit 1,000. MCP tool catalog regenerated (173 tools). |
| undated (`new-blog-post-endpoints.md`) | Publish/unpublish post, update post metadata, delete post endpoints added. |
| file `updatedAt` signals only (not changelog entries) | PATCH rows doc 2026-10-25; collections docs (row `status`, `regular_page_bindable`) 2026-12-10; theme/blog/content library docs 2026-10-05/09; blog `layouts`/`layout_id` present in 2026-10-05 docs; upload `ai_labeled`. |

---------------------------------------------------------------------

## 8. APP STORE (integration hub) VARIANTS

Server `https://api.duda.co/api/integrationhub/application` (EU/sandbox equivalents); paths `/site/{site_name}/...`; auth `appBasicAuth` + `appAccessToken`. Scopes (`reference/app-store-scopes.md`): GET_BLOG, UPDATE_BLOG, GET_COLLECTION, UPDATE_COLLECTIONS, GET_CONTENT_LIBRARY, UPDATE_CONTENT_LIBRARY.
- UPDATE_COLLECTIONS: `POST /collection`, `PUT|DELETE /collection/{c}`, `POST .../external/connection`, `POST /field`, `PUT|DELETE /field/{field_name}`, `POST .../publish`, `POST .../query-data`, `POST .../revalidate`, `PUT|POST|DELETE .../row`, `PATCH .../row`, `DELETE .../row/{row_uuid}`.
- UPDATE_CONTENT_LIBRARY: `POST /content`, `POST /content/location`, `POST|DELETE /content/location/{uuid}`, `POST /content/publish`, `POST /resources/upload` (differs from Partner `/resources/{site_name}/upload`).
- Theme and personalization: no App Store variant in the local scopes list.

---------------------------------------------------------------------

## 9. AMBIGUITIES / VERIFY LIVE

- A1 Row create path/body: concepts doc `POST /collection/{name}/row` with "array of `{data}`"; the template tutorial shows `POST .../collection/{current_collection_name}` (no `/row`) with `{"rows":[{"data":{...}}]}`. Treat `/row` + array as authoritative; test. Per-call caps for create/update/delete rows unknown.
- A2 Row `id` type: collections-object.md says "Int"; schema says string; app path param `row_uuid`.
- A3 Are API row writes live before `POST .../collection/{c}/publish`? Publish text implies no; limits table says "Publish site/content library"; test with write then fetch the live page.
- A4 Dynamic page creation/binding: concepts doc says editor-only ("No" for API), but Pages v2 create has `type: DYNAMIC` + `collection: {name}`, and update accepts `collection` and `connected_data.seo`. Verify. URL composition of a dynamic page (`/{page path}/{page_item_url}`) not stated.
- A5 `customer_lock` enum is one malformed string; prose uses `view_only` while the enum and object doc say `locked`. Probe accepted values.
- A6 Field `type` casing: OpenAPI lowercase; template tutorial says uppercase; concepts doc writes `TEXT`/`PLAIN_TEXT`. Likely case-insensitive; verify. `boolean`, `dynamic_page`, `store_page`, `popup` value formats unspecified.
- A7 Blog: post `content` format unknown; no content field on PATCH or on list/get schemas; `status` documented as PUBLISHED/UNPUBLISHED but imports are DRAFT; length/tag/slug limits, list `limit` max, scheduling behavior, whether site publish is needed after post publish, `deleteBackups` meaning, WordPress/URL import all unknown. Update-post response omits images.
- A8 Personalization: whether ACTIVE rules need `publish_site`; effect_key catalog; `target_pages` alias vs uuid format; `radiusKm` ignored (fixed 50 km); `action` is a single object although prose says "run all their actions".
- A9 Theme PUT: replace-all vs merge for non-color sections; response body; permitted font list; color normalization on read.
- A10 Background `attachment`: OpenAPI `fixed|initial` vs doc/example `fixed|scroll`; tablet background breakpoint present in OpenAPI only.
- A11 Draft vs live: documented explicitly only for content library (publish endpoint), collections (publish endpoint), blog posts (publish endpoint; imports are drafts). Theme: not stated.
- A12 Content library: effect of `publish_site` on unpublished library edits; plain vs HTML input for `site_texts`; accepted `countryCode`; max counts for `phones`/`emails`/`business_hours`/`additional_locations`; site_texts 2000 (content-library-api.md) vs 4000.
- A13 Missing local OpenAPI: public query-data path (inferred), field CRUD, delete collection, create/update/delete rows (changelog links `collection-rows-create-rows`, `collection-rows-update-rows`, `app-collection-fields-*` not in the local copy).
- A14 `POST /content` merge semantics for array properties (phones, emails, business_hours, custom texts, site_images): "Send only the fields you want to change" vs location update "Each property you send replaces the whole property"; likely replace-whole-array, verify.
