# Duda Partner API — Page Elements v2, layout containers, style system (engineering reference)

Source: local copies of the official docs in `duda-docs/reference/page-elements-*.md`, `sections-*.md`, `getting-started-with-the-duda-api.md`, `duda-docs/docs/*`, `duda-docs/changelog/*`. All schemas below were extracted programmatically from the embedded OpenAPI 3.1 JSON (757 distinct component schemas; identical across files — no conflicting definitions). Nothing here was verified live; items marked **not found** / **not stated** are absent from the docs.

Base: `https://api.duda.co` (US), `https://api.eu.duda.co` (EU), `https://api-sandbox.duda.co` (sandbox). Auth: HTTP Basic (`security: basicAuth`). All paths below are prefixed `/api/sites/multiscreen`. `{site_name}` = site alias/ID; `{page_uuid}` from List pages; `{element_id}` from the element list endpoints. Python callers must send an explicit `user-agent` header (getting-started doc).

---
## 1. Endpoints

### 1.1 Page Elements v2 (Flex / Editor 2.0 only)

Every v2 page says (verbatim): *"The Page Elements v2 API supports Flex/Editor 2.0 sites only, not Classic Editor sites. Requests against Classic sites return HTTP `400`: `Page elements are only supported for flex sites`."*

| Op (operationId) | Method + path (after `/api/sites/multiscreen`) | Body schema | Success | Notes |
|---|---|---|---|---|
| List page elements (`getPageElements_1`) | `GET /v2/{site_name}/pages/{page_uuid}/elements` | — | 200 `PageElementsResponseRDT` `{results: BaseElementSchema[]}` | "Gets all elements for a page." Nested tree via `children`. |
| List header elements (`getHeaderElements`) | `GET /v2/{site_name}/header/elements` | — | 200 same | "Gets all elements from the site header." |
| List footer elements (`getFooterElements`) | `GET /v2/{site_name}/footer/elements` | — | 200 same | "Gets all elements from the site footer." |
| Insert element, page (`insertElement`) | `POST /v2/{site_name}/pages/{page_uuid}/elements` | `InsertElementSchema` (required) | 200 `BaseElementSchema` | "Adds a new element (Section, Column, or Widget) to the page." |
| Insert element, header (`insertHeaderElement`) | `POST /v2/{site_name}/header/elements` | `InsertElementSchema` | 200 `BaseElementSchema` | "...to the site header." |
| Insert element, footer (`insertFooterElement`) | `POST /v2/{site_name}/footer/elements` | `InsertElementSchema` | 200 `BaseElementSchema` | "...to the site footer." |
| Insert saved section, page (`insertSection`) | `POST /v2/{site_name}/pages/{page_uuid}/sections` | `InsertSectionRDTV2` | 200 `PageElementsResponseRDT` (full page tree) | "Inserts a section from a section site into the page. Similar to V1 insertPageElement behavior. The section to insert is identified by the required section_id (the alias of an existing section site, equivalent to elementSourceId in V1). Returns the full page elements response." |
| Insert saved section, header (`insertHeaderSection`) | `POST /v2/{site_name}/header/sections` | `InsertSectionRDTV2` | 200 `PageElementsResponseRDT` | "Inserts a section from a section site into the header." **No footer equivalent** (no `/footer/sections` in docs). |
| Update element, page (`updatePageElement_1`) | `PUT /v2/{site_name}/pages/{page_uuid}/elements/{element_id}` | `UpdateElementSchema` (required) | **204** No Content | "Updates an element's position or data." (body schema has no position fields — see 1.3) |
| Update element, header (`updateHeaderElement`) | `PUT /v2/{site_name}/header/elements/{element_id}` | `UpdateElementSchema` | 204 | "Updates an element's position or data in the site header." |
| Update element, footer (`updateFooterElement`) | `PUT /v2/{site_name}/footer/elements/{element_id}` | `UpdateElementSchema` | 204 | idem footer |
| Bulk update, page (`updatePageElementsBatch`) | `PUT /v2/{site_name}/pages/{page_uuid}/elements/batch` | `BatchUpdateElementsRDTV2` (required) | 200 `BatchUpdateElementsResponseRDTV2` | "Updates multiple elements in a single batch request." |
| Bulk update, header (`updateHeaderElementsBatch`) | `PUT /v2/{site_name}/header/elements/batch` | same | 200 same | |
| Bulk update, footer (`updateFooterElementsBatch`) | `PUT /v2/{site_name}/footer/elements/batch` | same | 200 same | |
| Move, page (`movePageElement`) | `POST /v2/{site_name}/pages/{page_uuid}/elements/{element_id}/move` | `MoveElementRDTV2` (required) | 200 `BaseElementSchema` | "Moves the specified element to a new parent and/or position within the page. parent_id is required; next_sibling_id places the element before that sibling (omit to append at the end)." |
| Move, header (`moveHeaderElement`) | `POST /v2/{site_name}/header/elements/{element_id}/move` | `MoveElementRDTV2` | 200 `BaseElementSchema` | same text, "header element" |
| Move, footer (`moveFooterElement`) | `POST /v2/{site_name}/footer/elements/{element_id}/move` | `MoveElementRDTV2` | 200 `BaseElementSchema` | same, "footer element" |
| Duplicate, page (`duplicatePageElement`) | `POST /v2/{site_name}/pages/{page_uuid}/elements/{element_id}/duplicate` | `DuplicateElementRDTV2` (required) | 200 `BaseElementSchema` | "Creates and returns a copy of the specified element. Optional placement (parent_id) may be supplied in the body." |
| Duplicate, header (`duplicateHeaderElement`) | `POST /v2/{site_name}/header/elements/{element_id}/duplicate` | `DuplicateElementRDTV2` | 200 `BaseElementSchema` | description: "Creates and returns a copy of the specified header element." (does NOT mention parent_id, but body schema is the same) |
| Duplicate, footer (`duplicateFooterElement`) | `POST /v2/{site_name}/footer/elements/{element_id}/duplicate` | `DuplicateElementRDTV2` | 200 `BaseElementSchema` | "...footer element. Optional placement (parent_id) may be supplied in the body." |
| Delete, page (`deletePageElement_1`) | `DELETE /v2/{site_name}/pages/{page_uuid}/elements/{element_id}` | — | 204 | "Deletes an element from the page." |
| Delete, header (`deleteHeaderElement`) | `DELETE /v2/{site_name}/header/elements/{element_id}` | — | 204 | |
| Delete, footer (`deleteFooterElement`) | `DELETE /v2/{site_name}/footer/elements/{element_id}` | — | 204 | |
| Create anchor (`createElementAnchor`) | `POST /v2/{site_name}/pages/{page_uuid}/elements/{element_id}/anchor` | `ElementAnchorRDT` (required) | 200 `ElementAnchorResultRDT` | "Creates an anchor target for the specified element. May optionally create a navigation item pointing to this anchor." Page only. |
| Update anchor (`updateElementAnchor`) | `PUT .../pages/{page_uuid}/elements/{element_id}/anchor` | `ElementAnchorRDT` (required) | 200 `ElementAnchorResultRDT` | "Updates an existing anchor target for the specified element. May optionally create a navigation item if missing." |
| Delete anchor (`removeElementAnchor`) | `DELETE .../pages/{page_uuid}/elements/{element_id}/anchor` | — | 200 `ElementAnchorResultRDT` | "Removes an anchor target from the specified element and deletes the corresponding navigation item if it exists." |
| Page binding options (`getPageBindingOptions`) | `GET /v2/{site_name}/pages/{page_uuid}/binding-options?dynamicPageItem=` | — | 200 `BindingOptions` | Lists connected_data targets: content library, site texts, site images, + page collection fields if dynamic page. `dynamicPageItem` (query, string): "For dynamic pages: the collection row (the item segment of the page URL) whose values resolved_value reports. Defaults to the row of the referring page URL, then to the collection's first row." |
| Site binding options (`getSiteBindingOptions`) | `GET /v2/{site_name}/binding-options` | — | 200 `BindingOptions` | "Use it where no page is in scope, such as header and footer elements. Currently the site's content library, site texts and site images." |

There is **no GET for a single element**, no "replace whole tree" endpoint, no endpoint to change `anchor_id` via update (anchor endpoints only), no footer/hamburger section insert endpoint, no header/footer anchor endpoints (not found in docs).

Move/binding-options endpoints were added 2026-10-14 (changelog-2026-10-14: "You can move page, header, and footer elements, and retrieve element binding options").

### 1.2 Request bodies

**InsertElementSchema** — `oneOf` discriminated by `element_type` (required). 51 permitted `element_type` values (mapping → `<Type>InsertElementRDTV2`):
`SECTION, COLUMN, INNER_COLUMN, ADVANCED_ACCORDION, ADVANCED_ACCORDION_ITEM, ADVANCED_TABS, ADVANCED_TABS_ITEM, REPEATER, REPEATER_ITEM, FORM_STEP, FORM_BUTTONS_CONTAINER, FORM_ELEMENT, IMAGE, PARAGRAPH, PHOTO_GALLERY, BUTTON, CLICK_TO_CALL, EMAIL, VIDEO, DIVIDER, NAVIGATION, SHAPE, ACCORDION, ICON, MAP, MEDIA_SLIDER, SOCIAL_ICONS, SPACER, FORM_BUTTON, TEXT_INPUT, CHOICE, DATE_INPUT, DROPDOWN, FILE_UPLOAD, CART, OPT_IN, BLOG_LIST, BLOG_SEARCH, PRODUCT_GALLERY, BOOKING, TABLE, CUSTOM_WIDGET, HAMBURGER_BUTTON, HTML, PRODUCT_PRICE, PRODUCT_PRICE_OPTIONS, ADD_TO_CART, OPTIONS_VARIATIONS, COLLECTION_SEARCH, FILTER_SORT, PRODUCT_CUSTOMIZATIONS`.
**NOT insertable** (present in read schema `BaseElementSchema` but absent from the insert mapping): `HEADER, FOOTER, HAMBURGER_MENU, ADVANCED_GRID` (and `UNKNOWN`). ADVANCED_GRID can be read/updated/moved but not created via insert (verify live).

Fields of every insert variant (`<Type>InsertElementRDTV2`):

| Field | Type | Req | Notes |
|---|---|---|---|
| `element_type` | string enum (see Appendix A) | **yes** | discriminator; must be one of the 51 above |
| `parent_id` | string | no | Id of parent container. **No description on this endpoint.** Semantics inferred from Move/InsertSection docs: `body` (page), `header`/`hamburger_menu` (header), `footer` (footer) for sections — see 1.4 |
| `next_sibling_id` | string | no | Not described for insert. Move/InsertSection docs: insert *before* this sibling; omit to append at end |
| `name` | string | no | element name (editor layer name) |
| `custom_class_names` | string[] | no | |
| `client_locked` | boolean | no | "true inserts the element locked for clients, as a copy of a locked element is. Only the site's team can lock: a client's request that locks any element is refused with error_code AccessForbidden before anything is inserted. Omit, or false, to insert it unlocked." |
| `connected_data` | `<Type>Binding` | no | absent from insert schema for ADVANCED_ACCORDION, ADVANCED_TABS, DIVIDER, NAVIGATION, SPACER, FORM_BUTTON, TEXT_INPUT, CHOICE, DATE_INPUT, DROPDOWN, FILE_UPLOAD, CART, OPT_IN, BLOG_LIST, BLOG_SEARCH, PRODUCT_GALLERY, BOOKING, TABLE, CUSTOM_WIDGET, HAMBURGER_BUTTON, HTML, PRODUCT_PRICE(_OPTIONS), ADD_TO_CART, OPTIONS_VARIATIONS, COLLECTION_SEARCH, FILTER_SORT, PRODUCT_CUSTOMIZATIONS |
| `props` | `<Type>Props` `{data, style}` | no | see sections 2-3 |
| `children` | `InsertElementSchema[]` | no | **Only the SECTION variant declares `children`** (all other 50 insert variants have no `children` property). Description: "Nested child elements to insert together with this element in a single request. Enables inserting an entire element hierarchy (e.g. a section with its columns and widgets) in one call." |

NOT in insert body: `element_id`, `anchor_id` (set via anchor endpoints), `element_source_id`.

**InsertSectionRDTV2** (`/sections` endpoints)

| Field | Type | Req | Description (verbatim) |
|---|---|---|---|
| `section_id` | string, minLength 1 | **yes** | "Alias of an existing section site to insert (equivalent to elementSourceId in V1). It identifies the source section site whose content is added to the page." |
| `parent_id` | string | no | "Optional section parent. Omit to use the endpoint default: body for a page or header for the header. Pass hamburger_menu explicitly to insert into the hamburger menu." |
| `next_sibling_id` | string | no | "Id of the existing sibling element before which the section is inserted; omit to append at the end." |

`section_id` = alias of a "section site" (see `GET /api/sections`, 1.6; the `uuid` returned there is presumably the id — mapping uuid ↔ alias **not stated**).

**UpdateElementSchema** (single update; `oneOf` by `element_type`, 55 types = all except UNKNOWN; includes HEADER, FOOTER, HAMBURGER_MENU, ADVANCED_GRID). Fields of `<Type>UpdateElementRDTV2`: `element_type` (**required**), `name`, `custom_class_names`, `client_locked`, `connected_data`, `props`. `client_locked` rule: "Locks (true) or unlocks (false) the element for clients. Only the site's team can change it: a client that sends a different value is refused with error_code AccessForbidden, and the current value is accepted. Omit to leave the lock unchanged." **No `parent_id` / `next_sibling_id` / `element_id` / `children`** in the body even though the endpoint summary says "position or data" — use Move for position. Whether `props` is a deep-merge patch or full replace is **not stated**; Insert-time fields marked "Absent keeps the stored value" on several widget props suggest omitted fields are preserved (per-prop descriptions only).

**BatchUpdateElementsRDTV2**: `{ updates: BatchUpdateElementSchema[] }`, `updates` **required**, `minItems: 0`, **`maxItems: 200`**. Each item = `Batch<Type>UpdateRDTV2` = same as the update body **plus required `element_id`** (string, minLength 1) and required `element_type`. 55 types, same set as single update. Response `BatchUpdateElementsResponseRDTV2`: `{success_count:int32, failure_count:int32, results:[{element_id:string, success:boolean, error_message:string}]}`. Per-item results imply partial success is possible; whether the batch is transactional/ordered is **not stated**. HTTP status when some items fail: **not stated** (200 documented only).

**MoveElementRDTV2**: `parent_id` string minLength 1 **required**; `next_sibling_id` string optional. Verbatim: parent_id — "Id of the destination parent container. Required even when reordering within the current parent. For sections, pass body on page endpoints, footer on footer endpoints, or header/hamburger_menu on header endpoints." next_sibling_id — "Optional id of the sibling to place this element immediately before. Null appends at the end of parent_id."

**DuplicateElementRDTV2**: `parent_id` string optional — "Optional id of the parent container to place the duplicate into. Defaults to the source element's parent." No `next_sibling_id` (placement within parent unspecified; presumably adjacent/end — **not stated**). Request body is marked `required: true` — send `{}` at minimum.

**ElementAnchorRDT**: `anchor_id` string, `create_navigation_item` boolean, `navigation_title` string (all optional; no constraints/format stated). **ElementAnchorResultRDT**: `anchor_id`, `element_id`, `nav_item: {id, title, url}`.

### 1.3 Response element object: `BaseElementSchema` (read)
`oneOf` by `element_type` (56 incl. UNKNOWN/`UnsupportedWidgetElementRDTV2` fallback). Per-type fields:

| Field | Type | Notes |
|---|---|---|
| `element_id` | string | |
| `element_type` | string enum | Appendix A |
| `name` | string | |
| `parent_id` | string | |
| `next_sibling_id` | string | |
| `anchor_id` | string | read-only here; managed via anchor endpoints |
| `element_source_id` | string | v1 doc: "the source id (the original site alias of the section that was added), if it exists" |
| `custom_class_names` | string[] | |
| `client_locked` | boolean | "True when the site's team locked this element for clients: clients can't edit, move or delete it or anything inside it. On the header, footer and hamburger menu, the lock covers that whole area, on every page." |
| `connected_data` | `<Type>Binding` | absent on HEADER, HAMBURGER_MENU, FOOTER, ADVANCED_GRID and the widgets listed in 1.2 |
| `props` | `{data, style}` | |
| `children` | `BaseElementSchema[]` | recursive |

Example read tree (from task context, live-verified): `element_id, element_type, name, parent_id, next_sibling_id, anchor_id, client_locked, connected_data, props{data,style}, children`.

### 1.4 Insert / move / duplicate / delete semantics (what the docs actually say)
- **Insert placement:** `parent_id` + optional `next_sibling_id` (insert before sibling; omit = append at end of parent). For *sections*, parent ids are the pseudo-ids `body` (page, default), `header` (header, default), `footer` (footer), `hamburger_menu` (inside header area; for `/header/sections` must be passed explicitly, for MoveElement pass `header`/`hamburger_menu`). Whether `/footer/elements` insert of a SECTION needs `parent_id: "footer"` or defaults it is **not stated**. For non-section elements `parent_id` = the `element_id` of an existing container (SECTION/COLUMN/INNER_COLUMN/...). Default when `parent_id` omitted on `POST .../elements`: **not stated**.
- **Hierarchy in one call:** `SECTION.children[]` takes `InsertElementSchema` items ("e.g. a section with its columns and widgets"). Since non-SECTION insert variants have no `children` property in the schema, deeper nesting (COLUMN → widgets) inside the same call is **not documented** — see §6.
- **Returned value:** insert → the new element as `BaseElementSchema` (likely with its `element_id`s; whether `children` are populated with new ids is **not stated**). Insert section → full page tree.
- **Move:** `parent_id` always required (even to reorder within same parent). Moving into a new parent and position in one call. Constraints on which types may nest in which (e.g. moving a COLUMN into a COLUMN) not stated beyond §3.
- **Duplicate:** returns the copy (`BaseElementSchema`); `parent_id` optional (defaults to the source's parent).
- **Delete:** 204 no body. Behavior for children (subtree deletion) not stated; "clients can't ... delete" applies to locked elements.
- **Update:** 204 no body (v2). Batch returns per-item results.
- **Lock rules:** only "the site's team" may set `client_locked` true; a client token doing so gets error_code `AccessForbidden`.

### 1.5 Differences between page / header / footer variants
| Aspect | Page | Header | Footer |
|---|---|---|---|
| List | `/pages/{page_uuid}/elements` | `/header/elements` | `/footer/elements` |
| Insert element | yes | yes | yes |
| Insert saved section | `/pages/{page_uuid}/sections` (default parent `body`) | `/header/sections` (default parent `header`; `hamburger_menu` allowed) | **none documented** |
| Update / batch / move / delete | yes | yes | yes |
| Duplicate description | mentions parent_id | does not mention parent_id (same body schema) | mentions parent_id |
| Anchors (create/update/delete) | yes | **none** | **none** |
| Move `parent_id` root values | `body` | `header` / `hamburger_menu` | `footer` |
| Root containers | SECTION children of `body` | `HEADER` element and `HAMBURGER_MENU` element appear in the header tree | `FOOTER` element in footer tree |
| Lock scope | per element | "On the header, footer and hamburger menu, the lock covers that whole area, on every page." | same |
| Binding options | page endpoint (includes dynamic page collection fields) | site endpoint (no page in scope) | site endpoint |
| Path param `page_uuid` | required | n/a | n/a |
Header/footer are site-wide (not per page): not stated explicitly but implied by the lock sentence and the absence of a page parameter.

### 1.6 Sections (saved-section library) endpoints — v1 namespace
| Op | Method + path | Params | Response |
|---|---|---|---|
| List sections (`listSections`) | `GET /api/sections` | none | 200 `{results: Section[]}` — "List the saved sections available to the account." |
| Get section (`getSection`) | `GET /api/sections/{section_uuid}` | `section_uuid` path string "The unique ID of the section." | 200 `Section` — "Get a single saved section by its unique ID." |
Note: path is `/api/sections` (no `/sites/multiscreen`). Documented statuses: see 1.8.
`Section` object: `uuid` string, `name` string, `thumbnail` string URL, `category` string (e.g. "about", "blank"), `visibility` string (e.g. `PRIVATE`), `order` integer (order within category), `editor` string enum `ADVANCED | ADVANCED-2.0`. (The sections-object.md prose also shows `"editor": "ADVANCED"`.) No create/update/delete section endpoints in docs. `ADVANCED-2.0` presumably marks flex/Editor 2.0 sections — only inference.

### 1.7 Page Elements v1 (legacy, "section"-level only) — `/api/sites/multiscreen/{site_name}/...`
| Op | Method + path | Body | Response |
|---|---|---|---|
| List page elements (`getPageElements`) | `GET /{site_name}/pages/{page_uuid}/elements` | — | 200 `PageElementsResponseRDT` (same big tree schema as v2) |
| Insert page element (`insertPageElement`) | `POST /{site_name}/pages/{page_uuid}/elements` | `InsertElementRDT {element_source_id:string, next_sibling_id:string}` (neither required) | 200 `{type: object}` (undocumented shape); description "Inserts an element on a page." |
| Update page element (`updatePageElement`) | `PUT /{site_name}/pages/{page_uuid}/elements/{element_id}` | `UpdateElementRDT {next_sibling_id, parent_element_id}` | 200 `PageElementRDT {element_id, element_source_id, next_sibling_id}` |
| Delete page element | `DELETE /{site_name}/pages/{page_uuid}/elements/{element_id}` | — | 204 |
| List footer elements (`getPageElementsFromFooter`) | `GET /{site_name}/footer/elements` | — | 200 `PageElementsResponseRDT` |
| Insert footer element (`insertPageElementIntoFooter`) | `POST /{site_name}/footer/elements` | `InsertElementRDT` | 200 `PageElementRDT` |
| Update footer element | `PUT /{site_name}/footer/elements/{element_id}` | `UpdateElementRDT` | 200 `PageElementRDT` |
| Delete footer element | `DELETE /{site_name}/footer/elements/{element_id}` | — | 204 |
v1 semantics: it inserts/moves/deletes whole *sections* (`element_source_id` = alias of a section site; Page Elements Object doc: `type` "currently can be only SECTION", `element_id`, `next_sibling_id` "The next sibling element id on the page.", `element_source_id`). No header endpoints in v1. v1 has no style/data editing. The v1 list endpoint returns the same rich tree schema as v2 (schema-level; v1 vs v2 `element_id`/`next_sibling_id` semantics identical in schema).

### 1.8 Status & error codes (all element endpoints)
Documented responses per op: 200/204 success; **400** `ErrorRDT` ("Bad Request"); **401** `ErrorRDT` ("Unauthorized"); **402** `ErrorRDT` ("Payment Required"); **405** ("Method Not Allowed", no body); **429** `ErrorRDT` ("Too many requests. The rate limit was exceeded."); **500** ("Internal Server Error", no body). Sections endpoints document: Get section 200/400/401/429; List sections ['200', '400', '401', '429'].
`ErrorRDT`: `{error_code: enum[AccessForbidden, ResourceNotExist, ResourceAlreadyExist, InvalidInput, InvalidState, InternalError, UnAuthorized, TooManyRequests, EmailDomainNotValidated, InsufficientCredits], message: string}`. getting-started doc: "When Duda detects an error in your request, we will respond with a 400 (Bad Request) HTTP response and return a JSON error object" e.g. `{"error_code":"ResourceNotExist","message":"Site with alias 'badName' doesn't exist"}`.
Only element-specific error text documented: Classic site → 400 `Page elements are only supported for flex sites`; `AccessForbidden` for a client locking an element. Mapping of specific failures (bad parent_id, invalid style value, unknown element_id, max children) to error codes: **not stated**.

### 1.9 Rate limits (getting-started-with-the-duda-api.md)
"For all API endpoints, there is a hard limit of **10 API calls per second**. If you are running any batch process against the API, Duda recommends limiting your requests to one every 125ms (8 a second) to prevent hitting the rate limit." "Duda will respond with a `429 Too Many Requests` status code if you hit the rate limit." No element-specific limit listed (endpoint-specific list includes Publish/Unpublish 20/min, Create Site 60/min, etc.). Batch update cap: 200 items per request (schema).

---
## 2. The style system (`props.style`)

### 2.1 Conventions (read first)
- Every element has `props: { data: {...}, style: {...} }`. `style` at the top level = the **base (desktop)** style. Responsive changes live in `style.breakpoint_overrides` (§2.3).
- **Every length, color, shadow, font and gap value is typed plain `string`.** The schema gives **no unit, no format, no min/max and no examples** for container style props (spacing, size, gaps, border width/radius, `flex`, colors, gradients, `box_shadow`, fonts). Only scattered hints exist elsewhere: "CSS length value (e.g. '143px')" (MEDIA_SLIDER height), "Icon width, e.g. 16px" (CART icon), "as in CSS box-shadow" / "as in CSS border-color" / "as in CSS border-radius" (a few widgets), "Font size on desktop, in px; tablet and mobile scale from it" (BOOKING), "Divider thickness in format 'Npx 0px 1px 0px'" (NAVIGATION). Treat all other values as CSS strings and **verify live** (§6).
- Opacity scales differ: `Styles_ContainerBackground.overlay.opacity` is `number` 0..1; SHAPE `overlay.opacity` is a *string on a 0-100 scale* ("Diverges from Styles_BackgroundOverlay.opacity, which is a number on a 0-1 scale." — verbatim schema note).
- Enum value case matters: layout enums are lower-case CSS keywords (`flex-start`, `space-between`); `alignment` enum is UPPER-case (`LEFT|CENTER|RIGHT|STRETCH`) and is the *self*-alignment of the element inside its parent; `text_align` is lower-case `left|center|right` (PARAGRAPH also allows `justify`).
- `hidden` (boolean) exists **only inside** `breakpoint_overrides.{desktop,tablet,mobile}`: "hidden: true = hidden on this breakpoint; false or absent = visible." (`Styles_BaseBreakpointProps`).
- `hover_effect` (containers, PARAGRAPH, BUTTON family): "Hover effect the element performs on pointer hover (desktop and tablet - hover has no per-breakpoint overrides). Null when no effect is set; omit or send null to clear." enum `zoomout, shrink, move-top, move-bottom, move-left, move-right, rotate, opacity, grayscale, shadow`. Image/Icon/Shape/PhotoGallery use a different `hover.effect` enum: `NONE, ZOOM_OUT, OPACITY, FLOAT, FORWARD, GRAYSCALE, REVERSE_GRAYSCALE, BLUR, GRAYSCALE_BLUR`.

### 2.2 Shared building blocks (exact property lists)
Notation: `- name: type enum[...]`; nesting by indentation; `(fields of X: see above)` = repeat of an earlier block.

**Styles_ContainerBackground**
```
- color: string
- gradient: string
- image: <ContainerImageBackground>
  - attachment: string enum["DEFAULT", "FIXED", "PARALLAX"] "Scroll behaviour of a container background image"
  - display_mode: string enum["COVER", "CONTAIN", "TILE", "NO_REPEAT"]
  - position: string enum["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
  - url: string
- overlay: <BackgroundOverlay>
  - color: string
  - opacity: number format="double" minimum=0 maximum=1
- slideshow: <Styles_BackgroundSlideshow>
  - slides: array of string minItems=2 "List of image URLs for the slideshow. At least 2 images are required for the slideshow to activate." *REQ*
  - speed: integer minimum=2 maximum=20 default=2 "Interval between slides in seconds (2-20)"
  - transition: string default="fade" enum["fade", "slideLeft", "slideRight", "slideTop", "slideBottom"] "Transition effect for background slideshow"
- video: <VideoBackground>
  - disable_loop: boolean
  - enabled_on_mobile: boolean
  - thumbnail: string
  - url: string
```
**Styles_Background**
```
- color: string
- gradient: string
- image: <BackgroundImage>
  - display_mode: string enum["COVER", "CONTAIN", "TILE", "NO_REPEAT"]
  - position: string enum["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
  - url: string
```
**Styles_ContainerBorder**
```
- color: string
- radius: string
- width: string
```
**Styles_Border**
```
- color: string
- radius: string
- width: string
```
**Border**
```
- color: string
- width: string
```
**Styles_ContainerSpacing**
```
- margin_bottom: string
- margin_left: string
- margin_right: string
- margin_top: string
- padding_bottom: string
- padding_left: string
- padding_right: string
- padding_top: string
```
**Styles_Spacing**
```
- margin_bottom: string
- margin_left: string
- margin_right: string
- margin_top: string
- padding_bottom: string
- padding_left: string
- padding_right: string
- padding_top: string
```
**Styles_Size**
```
- height: string
- max_height: string
- max_width: string
- min_height: string
- min_width: string
- width: string
```
**Styles_SectionSize**
```
- max_width: string
- min_height: string
```
**AdvancedContainerSize**
```
- min_height: string
- width: string
```
**Animation**
```
- delay_ms: integer "Delay in milliseconds (0-10000). entrance trigger only."
- direction: string enum["in-place", "right", "left", "up", "down", "topRight", "topLeft", "bottomRight", "bottomLeft", "X", "Y"] "Direction/axis for the preset. Allowed values depend on type."
- duration_ms: integer "Duration in milliseconds (50-10000). entrance trigger only."
- intensity: integer "Intensity 1-100."
- reverse: boolean "Play in reverse when scrolling away. viewport trigger only."
- trigger: string enum["entrance", "viewport"] "When the animation runs. 'entrance': plays once when the element first appears - on load, or the first time it scrolls into view - timed by duration_ms/delay_ms. 'viewport': scroll-linked - driven by the element's position as the page scrolls, and can play in reverse as it scrolls back out (reverse), with viewport_thresholds setting how far into the viewport it triggers."
- type: string enum["none", "fadeInCombo", "slideInCombo", "bounceInCombo", "rotateInCombo", "rollInCombo", "zoomInCombo", "flipInCombo", "flash", "pulse", "rubberBand", "shake", "swing", "tada", "wobble"] "The animation effect the element performs - its visual motion (e.g. slide-in, fade-in, zoom-in, flip, pulse, shake). Directional effects pair with 'direction'; the rest play in place. Use 'none' to clear this breakpoint's animation."
- viewport_thresholds: <Animation_ViewportThresholds>
  - bottom: integer
  - top: integer
```
**Styles_BaseBreakpointProps**
```
- hidden: boolean
```

Other shared small types: `Styles_TextProperties` = `{color, font_family, font_size, font_style, font_weight, text_decoration: string; direction: enum[ltr,rtl]; text_align: enum[left,center,right]}` (strings, free-form). `Styles_BasicTextProperties` = same minus `direction`. `Styles_BoxProperties` = `{background_color:string, border:Styles_ContainerBorder}`. `FrameStyles` (tabs/accordion frame) = `{alignment, background: Styles_ContainerBackground, border: Styles_ContainerBorder, box_shadow, direction: enum[ltr,rtl], size: AdvancedContainerSize{min_height,width}, spacing: Styles_ContainerSpacing}`. `ItemTitleStyles` = `{color, font_family, font_size, font_style, font_weight, text_decoration: string; tag: enum[h1..h6]; text_align: enum[left,center,right]}`. `Link` = `{type, href, target, rel}` (type enum documented in prose: PAGE, POPUP, CLOSE_POPUP, ANCHOR, DYNAMIC_PAGE, URL, EMAIL, CALL, FILE, BACK_TO_TOP, SCROLL_TO_BOTTOM, BLOG_POST, NATIVE_STORE_DYNAMIC_PAGE, NATIVE_STORE_ADD_TO_CART, PRODUCT, MEMBERSHIP_CHECKOUT; `target` `_self|_blank` URL links only; `rel` tokens nofollow, ugc, sponsored).

### 2.3 `breakpoint_overrides` — what can be overridden
Shape: `breakpoint_overrides: { desktop?: X, tablet?: Y, mobile?: Z }`.
| Slot | Contents | Notes |
|---|---|---|
| `desktop` | **only `hidden: boolean`** (all container & widget types) | Desktop base style is the top-level `style`; the `desktop` slot can only hide on desktop. (HAMBURGER_BUTTON is the exception: its `desktop`, `tablet`, `mobile` slots are all the same full type `{alignment, flex, hidden, icon{background_color,color}, size, spacing}`.) |
| `tablet` | per-type subset (table below) | **No `animation`** on tablet |
| `mobile` | same subset as tablet **+ `animation`** | `animation` = `Animation` (one entry per breakpoint; "Use type 'none' to clear this breakpoint's animation.") |
Cascade/inheritance semantics (does mobile inherit tablet or desktop? does an absent key inherit?) are **not stated** in docs. Breakpoint pixel widths are **not stated**.
**Overridable per container type** (identical lists for tablet; mobile adds `animation`):

| element_type | tablet/mobile override keys |
|---|---|
| SECTION | `align_items, column_gap, flex_direction, flex_wrap, hidden, justify_content, row_gap, size(Styles_SectionSize), spacing(Styles_ContainerSpacing)` |
| COLUMN, INNER_COLUMN, REPEATER(_ITEM), ADVANCED_TABS_ITEM, ADVANCED_ACCORDION_ITEM, FORM_STEP, FORM_BUTTONS_CONTAINER, FORM_ELEMENT (all `CommonInnerColumnStyleProps` or Column props) | `align_content, align_items, alignment, column_gap, flex, flex_direction, flex_wrap, hidden, justify_content, row_gap, size(Styles_Size), spacing(Styles_ContainerSpacing)` |
| ADVANCED_GRID | `align_items, flex_direction, hidden, justify_content, size(Styles_Size), spacing(Styles_ContainerSpacing)` |
| ADVANCED_TABS, ADVANCED_ACCORDION | `alignment, hidden, size(AdvancedContainerSize{min_height,width}), spacing` |
| HEADER, FOOTER, HAMBURGER_MENU | **no `breakpoint_overrides`** (style has no such key) |
**Not overridable per breakpoint** on any container: `background`, `border`, `box_shadow`, `hover_effect`, (tablet) `animation`. Widgets: tablet/mobile typically `alignment, flex, hidden, size, spacing` (+ `text` for PARAGRAPH/BUTTON family, `link_text` NAVIGATION, `icon` SOCIAL_ICONS, etc. — Appendix B).

### 2.4 Container style property matrix (base/desktop `style`)
| Prop | SECTION | COLUMN | INNER_COLUMN / REPEATER(_ITEM) / TABS_ITEM / ACCORDION_ITEM / FORM_* | ADVANCED_GRID | HEADER | FOOTER / HAMBURGER_MENU | ADVANCED_TABS | ADVANCED_ACCORDION |
|---|---|---|---|---|---|---|---|---|
| `flex_direction` row\|column | yes | yes | yes | yes | – | – | – | – |
| `flex_wrap` nowrap\|wrap | yes | yes | yes | – | – | – | – | – |
| `justify_content` | yes | yes | yes | yes | – | – | – | – |
| `align_items` | yes | yes | yes | yes | – | – | – | – |
| `align_content` | – | yes | yes | – | – | – | – | – |
| `alignment` LEFT..STRETCH | – | yes | yes | – | – | – | in frame | in frame |
| `flex` (string) | – | yes | yes | – | – | – | – | – |
| `row_gap`, `column_gap` | yes | yes | yes | – | – | – | – | – |
| `size` | Styles_SectionSize (`max_width`,`min_height`) | Styles_Size | Styles_Size | Styles_Size | – | – | frame.size {min_height,width} | frame.size |
| `spacing` (margin_*/padding_*) | Styles_ContainerSpacing | same | same | same | same | same | frame.spacing | frame.spacing |
| `background` | Styles_ContainerBackground (color, gradient, image, overlay, slideshow, video) | same | same | **Styles_Background** (color, gradient, image{display_mode,position,url} only) | Styles_Background | Styles_Background | frame.background | frame.background |
| `border` {color,radius,width} | yes | yes | yes | yes | yes | yes | frame.border | frame.border |
| `box_shadow` string | yes | yes | yes | – | yes | yes | frame.box_shadow | frame.box_shadow |
| `hover_effect` | yes | yes | yes | yes | – | – | – | – |
| `animation` | yes | yes | yes | yes | – | – | yes | yes |
| `sticky` boolean | – | – | – | – | **yes** | – | – | – |
| `breakpoint_overrides` | yes | yes | yes | yes | – | – | yes | yes |
| Tabs/accordion specifics | | | | | | | `title`(ItemTitleStyles incl. `tag`) , `frame` | `title`, `frame`, `header_styles{border{color,width},color,image(ContainerImageBackground)}`, `toggle_icon{color,height,width}` |
Differences worth noting: ADVANCED_GRID has **no row/column gap, no flex_wrap, no box_shadow, no background overlay/video/slideshow/attachment** and uses basic `Styles_Background`. Footer/Hamburger share `SectionParentStyle` = `{background: Styles_Background, border, box_shadow, spacing}`. **No CSS-grid properties exist anywhere in the schema** (no `grid-template-*`, `grid-column`, `grid-area`, `gap` shorthand, `display`, `position`, `z_index`, `overflow`, `opacity`, `transform`, `transition`, `min/max` besides those in Styles_Size). "ADVANCED_GRID" is just a flex container with direction/justify/align/size/spacing.

### 2.5 Animation (`Animation`, one object per breakpoint: base = desktop, `mobile` override; tablet: none)
| Field | Type | Limits / description |
|---|---|---|
| `type` | enum `none, fadeInCombo, slideInCombo, bounceInCombo, rotateInCombo, rollInCombo, zoomInCombo, flipInCombo, flash, pulse, rubberBand, shake, swing, tada, wobble` | "The animation effect the element performs ... Directional effects pair with 'direction'; the rest play in place. Use 'none' to clear this breakpoint's animation." |
| `trigger` | enum `entrance, viewport` | "'entrance': plays once when the element first appears - on load, or the first time it scrolls into view - timed by duration_ms/delay_ms. 'viewport': scroll-linked - driven by the element's position as the page scrolls, and can play in reverse as it scrolls back out (reverse), with viewport_thresholds setting how far into the viewport it triggers." |
| `direction` | enum `in-place, right, left, up, down, topRight, topLeft, bottomRight, bottomLeft, X, Y` | "Direction/axis for the preset. Allowed values depend on type." (which direction is legal for which type: **not stated**) |
| `duration_ms` | int32 | "Duration in milliseconds (50-10000). entrance trigger only." |
| `delay_ms` | int32 | "Delay in milliseconds (0-10000). entrance trigger only." |
| `intensity` | int32 | "Intensity 1-100." |
| `reverse` | boolean | "Play in reverse when scrolling away. viewport trigger only." |
| `viewport_thresholds` | `{top:int32, bottom:int32}` | "Viewport thresholds (0-100). viewport trigger only." |

### 2.6 Typography (widgets; there is no typography on containers)
Text styling is `style.text` (PARAGRAPH, BUTTON/CLICK_TO_CALL/EMAIL/FORM_BUTTON via `ButtonWidgetProps_Style`): `{color, font_family, font_size, font_style, font_weight, text_decoration: string; direction: ltr|rtl; text_align: left|center|right (PARAGRAPH: + justify)}`. Overridable per breakpoint (`text` is in tablet and mobile slots for PARAGRAPH and BUTTON family). Rich text lives in `PARAGRAPH.data.content`: "HTML content wrapped in a <div> root. Inline elements: span, strong, b, em, i, u, a. Block elements: p, h1-h6, li. Lists ul/ol hold li only." Heading tag for titles: `ItemTitleStyles.tag` h1-h6 (tabs/accordion), ACCORDION widget `title_tag`. Font weight/size/family value formats: **not stated** (strings); whether `font_family` accepts theme font names/variables: **not stated**.
Widget style highlights (full key inventory in Appendix B):
- **PARAGRAPH** style: `alignment, animation, background(Styles_Background), border(Styles_Border), flex, hover_effect, size{max_width,min_width,width}, spacing(Styles_Spacing), text`; data `content`, `skip_replace`.
- **BUTTON** (+CLICK_TO_CALL, EMAIL, FORM_BUTTON): `alignment, animation, background, border{color,radius,width}, box_shadow, button_style enum[PRIMARY,SECONDARY], flex, hover{background{color},border{color},icon{color},text{color,font_style,font_weight,text_decoration}}, hover_effect, icon{color,position enum[left,right],size,spacing,url}, size{height,max_height,max_width,min_width,width}, spacing, text`. This is the only widget with a hover *state* block (plus ImageWidgetProps hover.effect etc.).
- **IMAGE**: `alignment, animation, border, box_shadow, flex, hover{effect}, object_fit enum[none,cover,contain], object_position enum[9 keywords], size(Styles_Size), spacing`; data `src, alt, link, image_dimensions{width,height ints >=1, required}`.
- **ICON**: `alignment, animation, background, border, fill, flex, hover, size, spacing`. **DIVIDER**: `alignment, animation, border{width}, color, flex, size{max_width,min_width,width}, spacing`. **SPACER**: `animation, flex, size(Styles_Size)` (+ tablet/mobile `flex,hidden,size`).
- **HAMBURGER_BUTTON**: `alignment, flex, icon{background_color,color}, icon_on_hover, size, spacing`, with full per-slot overrides.

---
## 3. Container element types (props.data / props.style / bindings)

Common: all containers have `children: BaseElementSchema[]` on read. **No document states nesting rules** (which type may contain which, max depth, max children) — **not stated**. The only structural hints: (a) example "a section with its columns and widgets" (SECTION.children insert description); (b) the type names (COLUMN vs INNER_COLUMN); (c) the Move/InsertSection `parent_id` pseudo-ids `body`, `header`, `footer`, `hamburger_menu` for sections; (d) binding text "a REPEATER_ITEM element, or the first item of an ADVANCED_TABS or ADVANCED_ACCORDION that has connected_data.repeat".

| Type | Props schema | `data` | `style` schema | Insertable | Updatable | connected_data |
|---|---|---|---|---|---|---|
| SECTION | `SectionElementProps` | `{}` (no props) | `SectionElementProps_Style` | yes (only type with `children`) | yes | `style.background.{image, slideshow}` |
| COLUMN | `ColumnElementProps` | `{}` | `ColumnElementProps_Style` | yes | yes | `style.background` |
| INNER_COLUMN | `InnerColumnElementProps` | `{}` | `CommonInnerColumnStyleProps` | yes | yes | `style.background` |
| ADVANCED_GRID | `AdvancedGridElementProps` | `{}` | `AdvancedGridElementProps_Style` | **no** | yes | none |
| HEADER | `HeaderElementProps` | `{}` | `{background(Styles_Background), border, box_shadow, spacing, sticky:boolean}` | **no** | yes | none |
| FOOTER | `FooterElementProps` | `{}` | `SectionParentStyle` | **no** | yes | none |
| HAMBURGER_MENU | `HamburgerMenuElementProps` | `{}` | `SectionParentStyle` | **no** | yes | none |
| ADVANCED_TABS | `AdvancedTabsProps` | `{}` | `AdvancedContainerStyle {animation, breakpoint_overrides, frame(FrameStyles), title(ItemTitleStyles)}` | yes | yes | `repeat` (update only; absent from insert schema) |
| ADVANCED_TABS_ITEM | `AdvancedTabsItemProps` | `{title:string}` "Title for the tab item" | `CommonInnerColumnStyleProps` | yes | yes | `style.background` |
| ADVANCED_ACCORDION | `AdvancedAccordionProps` | `{expand_first_by_default:boolean, expand_one_at_atime:boolean}` | `{animation, breakpoint_overrides, frame, header_styles, title, toggle_icon}` | yes | yes | `repeat` (update only) |
| ADVANCED_ACCORDION_ITEM | `AdvancedAccordionItemProps` | `{title:string}` "Title for the accordion item" | `CommonInnerColumnStyleProps` | yes | yes | `style.background` |
| REPEATER / REPEATER_ITEM | `RepeaterElementProps` / `RepeaterItemElementProps` | `{}` | `CommonInnerColumnStyleProps` | yes | yes | REPEATER: `repeat: CollectionBinding`; ITEM: `style.background` |
| FORM_ELEMENT | `FormElementProps` | `{title, form_id (read-only: "do not send it on insert or update"), email_settings{auto_reply{enabled,include_form_copy,message(HTML),sender_name,subject}, recipient_settings{recipient_emails[],sender_name,subject,use_content_library_email}}}` | `CommonInnerColumnStyleProps` | yes | yes | |
| FORM_STEP | `FormStepElementProps` | `{step_type: REGULAR\|SUCCESS\|ERROR}` | `CommonInnerColumnStyleProps` | yes | yes | |
| FORM_BUTTONS_CONTAINER | `FormButtonsContainerElementProps` | `{}` | `CommonInnerColumnStyleProps` | yes | yes | |

Each container's complete property tree (the style blocks reference §2.2 definitions):

#### SECTION  (props schema `SectionElementProps`)
```
- data: <SectionElementProps_Data>
- style: <SectionElementProps_Style>
  - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
  - animation: <Animation>
    (fields of Animation: see above)
  - background: <Styles_ContainerBackground>
    (fields of Styles_ContainerBackground: see above)
  - border: <Styles_ContainerBorder>
    (fields of Styles_ContainerBorder: see above)
  - box_shadow: string
  - breakpoint_overrides: <BreakpointOverridesStyles_BaseBreakpointPropsSectionElementProps_BreakpointPropsSectionElementProps_MobileBreakpointProps>
    - desktop: <Styles_BaseBreakpointProps>
      (fields of Styles_BaseBreakpointProps: see above)
    - mobile: <SectionElementProps_MobileBreakpointProps>
      - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
      - animation: <Animation>
        (fields of Animation: see above)
      - column_gap: string
      - flex_direction: string enum["row", "column"]
      - flex_wrap: string enum["nowrap", "wrap"]
      - hidden: boolean
      - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
      - row_gap: string
      - size: <Styles_SectionSize>
        (fields of Styles_SectionSize: see above)
      - spacing: <Styles_ContainerSpacing>
        (fields of Styles_ContainerSpacing: see above)
    - tablet: <SectionElementProps_BreakpointProps>
      - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
      - column_gap: string
      - flex_direction: string enum["row", "column"]
      - flex_wrap: string enum["nowrap", "wrap"]
      - hidden: boolean
      - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
      - row_gap: string
      - size: <Styles_SectionSize>
        (fields of Styles_SectionSize: see above)
      - spacing: <Styles_ContainerSpacing>
        (fields of Styles_ContainerSpacing: see above)
  - column_gap: string
  - flex_direction: string enum["row", "column"]
  - flex_wrap: string enum["nowrap", "wrap"]
  - hover_effect: string enum["zoomout", "shrink", "move-top", "move-bottom", "move-left", "move-right", "rotate", "opacity", "grayscale", "shadow"] "Hover effect the element performs on pointer hover (desktop and tablet - hover has no per-breakpoint overrides). Null when no effect is set; omit or send null to clear."
  - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
  - row_gap: string
  - size: <Styles_SectionSize>
    (fields of Styles_SectionSize: see above)
  - spacing: <Styles_ContainerSpacing>
    (fields of Styles_ContainerSpacing: see above)
```
#### COLUMN  (props schema `ColumnElementProps`)
```
- data: <ColumnElementProps_Data>
- style: <ColumnElementProps_Style>
  - align_content: string enum["flex-start", "center", "flex-end", "stretch"]
  - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
  - alignment: string enum["LEFT", "CENTER", "RIGHT", "STRETCH"]
  - animation: <Animation>
    (fields of Animation: see above)
  - background: <Styles_ContainerBackground>
    (fields of Styles_ContainerBackground: see above)
  - border: <Styles_ContainerBorder>
    (fields of Styles_ContainerBorder: see above)
  - box_shadow: string
  - breakpoint_overrides: <BreakpointOverridesStyles_BaseBreakpointPropsColumnElementProps_BreakpointPropsColumnElementProps_MobileBreakpointProps>
    - desktop: <Styles_BaseBreakpointProps>
      (fields of Styles_BaseBreakpointProps: see above)
    - mobile: <ColumnElementProps_MobileBreakpointProps>
      - align_content: string enum["flex-start", "center", "flex-end", "stretch"]
      - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
      - alignment: string enum["LEFT", "CENTER", "RIGHT", "STRETCH"]
      - animation: <Animation>
        (fields of Animation: see above)
      - column_gap: string
      - flex: string
      - flex_direction: string enum["row", "column"]
      - flex_wrap: string enum["nowrap", "wrap"]
      - hidden: boolean
      - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
      - row_gap: string
      - size: <Styles_Size>
        (fields of Styles_Size: see above)
      - spacing: <Styles_ContainerSpacing>
        (fields of Styles_ContainerSpacing: see above)
    - tablet: <ColumnElementProps_BreakpointProps>
      - align_content: string enum["flex-start", "center", "flex-end", "stretch"]
      - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
      - alignment: string enum["LEFT", "CENTER", "RIGHT", "STRETCH"]
      - column_gap: string
      - flex: string
      - flex_direction: string enum["row", "column"]
      - flex_wrap: string enum["nowrap", "wrap"]
      - hidden: boolean
      - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
      - row_gap: string
      - size: <Styles_Size>
        (fields of Styles_Size: see above)
      - spacing: <Styles_ContainerSpacing>
        (fields of Styles_ContainerSpacing: see above)
  - column_gap: string
  - flex: string
  - flex_direction: string enum["row", "column"]
  - flex_wrap: string enum["nowrap", "wrap"]
  - hover_effect: string enum["zoomout", "shrink", "move-top", "move-bottom", "move-left", "move-right", "rotate", "opacity", "grayscale", "shadow"] "Hover effect the element performs on pointer hover (desktop and tablet - hover has no per-breakpoint overrides). Null when no effect is set; omit or send null to clear."
  - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
  - row_gap: string
  - size: <Styles_Size>
    (fields of Styles_Size: see above)
  - spacing: <Styles_ContainerSpacing>
    (fields of Styles_ContainerSpacing: see above)
```
#### INNER_COLUMN  (props schema `InnerColumnElementProps`)
```
- data: <InnerColumnElementProps_Data>
- style: <CommonInnerColumnStyleProps>
  - align_content: string enum["flex-start", "center", "flex-end", "stretch"]
  - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
  - alignment: string enum["LEFT", "CENTER", "RIGHT", "STRETCH"]
  - animation: <Animation>
    (fields of Animation: see above)
  - background: <Styles_ContainerBackground>
    (fields of Styles_ContainerBackground: see above)
  - border: <Styles_ContainerBorder>
    (fields of Styles_ContainerBorder: see above)
  - box_shadow: string
  - breakpoint_overrides: <BreakpointOverridesStyles_BaseBreakpointPropsInnerColumnElementProps_BreakpointPropsInnerColumnElementProps_MobileBreakpointProps>
    - desktop: <Styles_BaseBreakpointProps>
      (fields of Styles_BaseBreakpointProps: see above)
    - mobile: <InnerColumnElementProps_MobileBreakpointProps>
      - align_content: string enum["flex-start", "center", "flex-end", "stretch"]
      - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
      - alignment: string enum["LEFT", "CENTER", "RIGHT", "STRETCH"]
      - animation: <Animation>
        (fields of Animation: see above)
      - column_gap: string
      - flex: string
      - flex_direction: string enum["row", "column"]
      - flex_wrap: string enum["nowrap", "wrap"]
      - hidden: boolean
      - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
      - row_gap: string
      - size: <Styles_Size>
        (fields of Styles_Size: see above)
      - spacing: <Styles_ContainerSpacing>
        (fields of Styles_ContainerSpacing: see above)
    - tablet: <InnerColumnElementProps_BreakpointProps>
      - align_content: string enum["flex-start", "center", "flex-end", "stretch"]
      - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
      - alignment: string enum["LEFT", "CENTER", "RIGHT", "STRETCH"]
      - column_gap: string
      - flex: string
      - flex_direction: string enum["row", "column"]
      - flex_wrap: string enum["nowrap", "wrap"]
      - hidden: boolean
      - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
      - row_gap: string
      - size: <Styles_Size>
        (fields of Styles_Size: see above)
      - spacing: <Styles_ContainerSpacing>
        (fields of Styles_ContainerSpacing: see above)
  - column_gap: string
  - flex: string
  - flex_direction: string enum["row", "column"]
  - flex_wrap: string enum["nowrap", "wrap"]
  - hover_effect: string enum["zoomout", "shrink", "move-top", "move-bottom", "move-left", "move-right", "rotate", "opacity", "grayscale", "shadow"] "Hover effect the element performs on pointer hover (desktop and tablet - hover has no per-breakpoint overrides). Null when no effect is set; omit or send null to clear."
  - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
  - row_gap: string
  - size: <Styles_Size>
    (fields of Styles_Size: see above)
  - spacing: <Styles_ContainerSpacing>
    (fields of Styles_ContainerSpacing: see above)
```
#### ADVANCED_GRID  (props schema `AdvancedGridElementProps`)
```
- data: <AdvancedGridElementProps_Data>
- style: <AdvancedGridElementProps_Style>
  - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
  - animation: <Animation>
    (fields of Animation: see above)
  - background: <Styles_Background>
    (fields of Styles_Background: see above)
  - border: <Styles_ContainerBorder>
    (fields of Styles_ContainerBorder: see above)
  - breakpoint_overrides: <BreakpointOverridesStyles_BaseBreakpointPropsAdvancedGridElementProps_BreakpointPropsAdvancedGridElementProps_MobileBreakpointProps>
    - desktop: <Styles_BaseBreakpointProps>
      (fields of Styles_BaseBreakpointProps: see above)
    - mobile: <AdvancedGridElementProps_MobileBreakpointProps>
      - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
      - animation: <Animation>
        (fields of Animation: see above)
      - flex_direction: string enum["row", "column"]
      - hidden: boolean
      - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
      - size: <Styles_Size>
        (fields of Styles_Size: see above)
      - spacing: <Styles_ContainerSpacing>
        (fields of Styles_ContainerSpacing: see above)
    - tablet: <AdvancedGridElementProps_BreakpointProps>
      - align_items: string enum["flex-start", "center", "flex-end", "stretch"]
      - flex_direction: string enum["row", "column"]
      - hidden: boolean
      - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
      - size: <Styles_Size>
        (fields of Styles_Size: see above)
      - spacing: <Styles_ContainerSpacing>
        (fields of Styles_ContainerSpacing: see above)
  - flex_direction: string enum["row", "column"]
  - hover_effect: string enum["zoomout", "shrink", "move-top", "move-bottom", "move-left", "move-right", "rotate", "opacity", "grayscale", "shadow"] "Hover effect the element performs on pointer hover (desktop and tablet - hover has no per-breakpoint overrides). Null when no effect is set; omit or send null to clear."
  - justify_content: string enum["flex-start", "center", "flex-end", "space-between", "space-around"]
  - size: <Styles_Size>
    (fields of Styles_Size: see above)
  - spacing: <Styles_ContainerSpacing>
    (fields of Styles_ContainerSpacing: see above)
```
#### HEADER  (props schema `HeaderElementProps`)
```
- data: <HeaderElementProps_Data>
- style: <HeaderElementProps_Style>
  - background: <Styles_Background>
    (fields of Styles_Background: see above)
  - border: <Styles_ContainerBorder>
    (fields of Styles_ContainerBorder: see above)
  - box_shadow: string
  - spacing: <Styles_ContainerSpacing>
    (fields of Styles_ContainerSpacing: see above)
  - sticky: boolean
```
#### FOOTER  (props schema `FooterElementProps`)
```
- data: <FooterElementProps_Data>
- style: <SectionParentStyle>
  - background: <Styles_Background>
    (fields of Styles_Background: see above)
  - border: <Styles_ContainerBorder>
    (fields of Styles_ContainerBorder: see above)
  - box_shadow: string
  - spacing: <Styles_ContainerSpacing>
    (fields of Styles_ContainerSpacing: see above)
```
#### HAMBURGER_MENU  (props schema `HamburgerMenuElementProps`)
```
- data: <HamburgerMenuElementProps_Data>
- style: <SectionParentStyle>
  (fields of SectionParentStyle: see above)
```
#### ADVANCED_TABS  (props schema `AdvancedTabsProps`)
```
- data: <AdvancedTabsProps_Data>
- style: <AdvancedContainerStyle>
  - animation: <Animation>
    (fields of Animation: see above)
  - breakpoint_overrides: <BreakpointOverridesStyles_BaseBreakpointPropsAdvancedContainerStyle_BreakpointPropsAdvancedContainerStyle_MobileBreakpointProps>
    - desktop: <Styles_BaseBreakpointProps>
      (fields of Styles_BaseBreakpointProps: see above)
    - mobile: <AdvancedContainerStyle_MobileBreakpointProps>
      - alignment: string enum["LEFT", "CENTER", "RIGHT", "STRETCH"]
      - animation: <Animation>
        (fields of Animation: see above)
      - hidden: boolean
      - size: <AdvancedContainerSize>
        (fields of AdvancedContainerSize: see above)
      - spacing: <Styles_ContainerSpacing>
        (fields of Styles_ContainerSpacing: see above)
    - tablet: <AdvancedContainerStyle_BreakpointProps>
      - alignment: string enum["LEFT", "CENTER", "RIGHT", "STRETCH"]
      - hidden: boolean
      - size: <AdvancedContainerSize>
        (fields of AdvancedContainerSize: see above)
      - spacing: <Styles_ContainerSpacing>
        (fields of Styles_ContainerSpacing: see above)
  - frame: <FrameStyles>
    - alignment: string enum["LEFT", "CENTER", "RIGHT", "STRETCH"]
    - background: <Styles_ContainerBackground>
      (fields of Styles_ContainerBackground: see above)
    - border: <Styles_ContainerBorder>
      (fields of Styles_ContainerBorder: see above)
    - box_shadow: string
    - direction: string enum["ltr", "rtl"]
    - size: <AdvancedContainerSize>
      (fields of AdvancedContainerSize: see above)
    - spacing: <Styles_ContainerSpacing>
      (fields of Styles_ContainerSpacing: see above)
  - title: <ItemTitleStyles>
    - color: string
    - font_family: string
    - font_size: string
    - font_style: string
    - font_weight: string
    - tag: string enum["h1", "h2", "h3", "h4", "h5", "h6"]
    - text_align: string enum["left", "center", "right"]
    - text_decoration: string
```
#### ADVANCED_TABS_ITEM  (props schema `AdvancedTabsItemProps`)
```
- data: <AdvancedTabsItemProps_Data>
  - title: string "Title for the tab item"
- style: <CommonInnerColumnStyleProps>
  (fields of CommonInnerColumnStyleProps: see above)
```
#### ADVANCED_ACCORDION  (props schema `AdvancedAccordionProps`)
```
- data: <AdvancedAccordionProps_Data>
  - expand_first_by_default: boolean
  - expand_one_at_atime: boolean
- style: <AdvancedAccordionProps_Style>
  - animation: <Animation>
    (fields of Animation: see above)
  - breakpoint_overrides: <BreakpointOverridesStyles_BaseBreakpointPropsAdvancedContainerStyle_BreakpointPropsAdvancedContainerStyle_MobileBreakpointProps>
    (fields of BreakpointOverridesStyles_BaseBreakpointPropsAdvancedContainerStyle_BreakpointPropsAdvancedContainerStyle_MobileBreakpointProps: see above)
  - frame: <FrameStyles>
    (fields of FrameStyles: see above)
  - header_styles: <HeaderStyles>
    - border: <Border>
      (fields of Border: see above)
    - color: string
    - image: <ContainerImageBackground>
      (fields of ContainerImageBackground: see above)
  - title: <ItemTitleStyles>
    (fields of ItemTitleStyles: see above)
  - toggle_icon: <ToggleIcon>
    - color: string
    - height: string
    - width: string
```
#### ADVANCED_ACCORDION_ITEM  (props schema `AdvancedAccordionItemProps`)
```
- data: <AdvancedAccordionItemProps_Data>
  - title: string "Title for the accordion item"
- style: <CommonInnerColumnStyleProps>
  (fields of CommonInnerColumnStyleProps: see above)
```
#### REPEATER  (props schema `RepeaterElementProps`)
```
- data: <InnerColumnElementProps_Data>
  (fields of InnerColumnElementProps_Data: see above)
- style: <CommonInnerColumnStyleProps>
  (fields of CommonInnerColumnStyleProps: see above)
```
#### REPEATER_ITEM  (props schema `RepeaterItemElementProps`)
```
- data: <InnerColumnElementProps_Data>
  (fields of InnerColumnElementProps_Data: see above)
- style: <CommonInnerColumnStyleProps>
  (fields of CommonInnerColumnStyleProps: see above)
```
#### FORM_ELEMENT  (props schema `FormElementProps`)
```
- data: <FormElementProps_Data>
  - email_settings: <FormElementProps_EmailSettings>
    - auto_reply: <FormElementProps_AutoReply>
      - enabled: boolean "Enable automatic reply to form submitters"
      - include_form_copy: boolean "Include a copy of the submitted form data in the auto-reply"
      - message: string "Message body of the auto-reply email, as HTML."
      - sender_name: string "Name displayed in the 'From' field of auto-reply emails"
      - subject: string "Subject line for auto-reply email"
    - recipient_settings: <FormElementProps_RecipientSettings>
      - recipient_emails: array of string "List of recipient email addresses for form submissions (e.g., ['contact@example.com', 'admin@example.com'])"
      - sender_name: string "Name displayed in the 'From' field of submission emails"
      - subject: string "Email subject line for form submissions"
      - use_content_library_email: boolean "Use content library primary email as fallback when recipient list is empty"
  - form_id: string "Unique identifier for the form, generated at creation (e.g., 'advanced_form_7496c9fd'). Read-only — do not send it on insert or update."
  - title: string "Form title for reporting and internal identification (e.g., 'Contact Us Form')"
- style: <CommonInnerColumnStyleProps>
  (fields of CommonInnerColumnStyleProps: see above)
```
#### FORM_STEP  (props schema `FormStepElementProps`)
```
- data: <FormStepElementProps_Data>
  - step_type: string enum["REGULAR", "SUCCESS", "ERROR"] "Form step type for FORM_STEP elements"
- style: <CommonInnerColumnStyleProps>
  (fields of CommonInnerColumnStyleProps: see above)
```
#### FORM_BUTTONS_CONTAINER  (props schema `FormButtonsContainerElementProps`)
```
- data: <FormButtonsContainerElementProps_Data>
- style: <CommonInnerColumnStyleProps>
  (fields of CommonInnerColumnStyleProps: see above)
```

### 3.1 Container-specific semantics stated in the docs
- `Styles_SectionSize` (SECTION only): `max_width`, `min_height` — **SECTION has no `width`/`height`** (only max width and min height). COLUMN-family uses `Styles_Size` (width, height, min/max both).
- `alignment` (LEFT/CENTER/RIGHT/STRETCH) on COLUMN-family = how the element aligns inside its parent; `align_items`/`align_content`/`justify_content` = how it aligns its children. Exact CSS mapping (e.g. `alignment` → `align-self`/margin auto) **not stated**.
- `flex` (string) on COLUMN-family = the element's flex-grow/basis shorthand presumably (e.g. `"1 1 0"`) — **not stated**; format unknown.
- ADVANCED_TABS/ACCORDION: item containers are separate elements (`ADVANCED_TABS_ITEM`, `ADVANCED_ACCORDION_ITEM`) that hold content children; frame style is on the parent (`style.frame`), item content style is on the item.
- Header: `sticky` boolean only on HEADER. Header tree contains HEADER and HAMBURGER_MENU roots (both non-insertable; HAMBURGER_MENU content sections are inserted via `/header/sections` with `parent_id:"hamburger_menu"` or moved with `parent_id` `hamburger_menu`). HAMBURGER_BUTTON is a widget (insertable) that triggers the menu.
- FOOTER/HEADER/HAMBURGER_MENU `client_locked` "covers that whole area, on every page".

### 3.2 `connected_data` for containers (background binding)
Only backgrounds are bindable on containers:
```
connected_data: { style: { background: {
    image:     { source: enum[CONTENT_LIBRARY, DYNAMIC_PAGE, COLLECTION_ITEM, REPEATER_ITEM, SITE_TEXT, SITE_IMAGES], field: string (minLength 1, required)  // source: "optional inside a list item mapping, where it defaults to COLLECTION_ITEM - required everywhere else"
    slideshow: { slides: { source: enum[COLLECTION, DYNAMIC_PAGE, REPEATER_ITEM] (req), collection?: string, field?: string,
                           item?: { image: ImageBinding }, query?: { filters?: [{field(req), operator(req) enum[EQUALS,NOT_EQUAL,GREATER_THAN,GREATER_OR_EQUAL,LESS_THAN,LESS_OR_EQUAL,ONE_OF,NOT_IN,BETWEEN,CONTAINS_ALL], values?: string[], dynamic_value?: {field(req)}}], sort?: [{field(req), order(req) enum[ASC,DESC]}], limit?: int>=1 } } } } } }
```
(SECTION: image + slideshow; COLUMN/INNER_COLUMN-family: `style.background` same type `ContainerBackgroundBinding`.) `field` formats (`business_data.name`, `location_data.phones.{label}`, `additional_locations.{id}.{field}`, `custom.{label}` for SITE_TEXT, image label for SITE_IMAGES; "The site logo is not here — it is CONTENT_LIBRARY business_data.logo_url") are given in the `field` description. `source` for a collection list: `collection` required when source is COLLECTION ("use this on any page not itself bound to a collection row"); `field` required for DYNAMIC_PAGE/REPEATER_ITEM.
`repeat` on ADVANCED_TABS/ACCORDION: `{source(req), collection?, field?, query?, item?: {title: TextBinding}}` ("Maps a collection row onto one repeated tab or accordion item"); REPEATER.repeat: `CollectionBinding {source(req), collection, field, query}` ("Binds a list to a collection, or to a collection-typed field of a dynamic page's row or of a repeater's row"). REPEATER_ITEM content binds with `source: REPEATER_ITEM`.
Binding discovery: `GET /v2/{site}/binding-options` and `/pages/{page}/binding-options` → `BindingOptions {sources: (FieldSource | CollectionSource)[]}`; a source has `kind` FIELD|COLLECTION, `source` (copy verbatim into the binding), `fields[] {field, empty:boolean, types[], ...}`; collection sources add `collection`, `field`, `types[]` (TEXT, LINK, IMAGE, BACKGROUND_IMAGE, LOCATION, ICON, PHONE, EMAIL, VIDEO, SOCIAL_ACCOUNTS, IMAGE_COLLECTION, COLLECTION).

---
## 4. Generic element fields & rules
| Field | Where | Type | Rules in docs |
|---|---|---|---|
| `element_id` | read; batch update (required); path param elsewhere | string | "The element's ID, returned when you list the page's, header's or footer's elements." Batch: minLength 1 |
| `element_type` | all bodies; **required** on insert, update and batch | enum | discriminator for `oneOf`; must match the element's real type (mismatch behavior **not stated**) |
| `name` | read/insert/update | string | free text; no length/uniqueness rule stated |
| `anchor_id` | read only (Base) | string | set/changed/removed only via anchor endpoints (page only). Anchor id format/uniqueness **not stated**; Link prose: "an anchor need not exist yet, as it is often added in the same or a later request"; every page has `#dm` (top) and `#scroll_to_bottom` |
| `custom_class_names` | read/insert/update | string[] | no pattern/limits stated; Update replaces/merges? **not stated** |
| `client_locked` | read/insert/update | boolean | see §1.2 & §1.3 — team-only; clients get `AccessForbidden`; lock cascades to descendants; header/footer/hamburger lock = whole area on every page |
| `connected_data` | read/insert/update | per-type `*Binding` | see §3.2; "Reads return the same format, and a link sent back exactly as read is kept as it is" (Link prop). PARAGRAPH: inline `data-source`/`data-field` spans in `data.content` are "Not allowed together with connected_data.data.content on the same paragraph." Header/footer elements: use site binding-options |
| `parent_id`, `next_sibling_id` | read; insert/move bodies | string | §1.4 |
| `element_source_id` | read | string | alias of originating section site, if any |
| `children` | read (all containers); insert (SECTION only) | array | §1.2 |
| `props.data` / `props.style` | all | objects | §2/§3 |
Unsupported/unknown element read: `element_type: UNKNOWN` (schema `UnsupportedWidgetElementRDTV2`, `props: {}` untyped) — cannot be inserted or updated.

---
## 5. Statements on draft/published, republish, sessions, concurrency, flex-only, rate limits (exact quotes)

| Topic | Finding | Source |
|---|---|---|
| Flex / Editor 2.0 only | "The Page Elements v2 API supports Flex/Editor 2.0 sites only, not Classic Editor sites. Requests against Classic sites return HTTP `400`: `Page elements are only supported for flex sites`." (identical callout on every `page-elements-v2-*.md` page) | `reference/page-elements-v2-*.md` |
| Which sites are flex | Get-site `editor` enum is `SIMPLE, ADVANCED, ADVANCED-2.0, VIBE`; `Section.editor` enum `ADVANCED, ADVANCED-2.0`. The docs never state that `ADVANCED-2.0` == flex (likely, unconfirmed). | `reference/sites-get-site.md`, `sections-object.md` |
| Draft vs published / live | **Not stated** for page-element endpoints. The element docs never say that edits are drafts, nor that `publish` is required. (The only adjacent text: Publish site = "Publishes a site and starts its subscription."; unrelated membership-config docs say the editor configuration is a draft and "the published live site may not match until publish" — not about elements.) | `reference/sites-publish-site.md` |
| Republish / site publish after edits | **Not stated.** Publish endpoint limit: "Publish Site and Unpublish Site: 20 calls per minute". | `getting-started-with-the-duda-api.md` |
| Editor sessions / concurrent editing / locking / ETags / versioning | **Not stated.** No ETag/If-Match/version fields exist in any element schema. | — |
| Concurrency of API calls | **Not stated** beyond rate limit. Batch endpoint exists (max 200 updates). | schema `BatchUpdateElementsRDTV2.maxItems = 200` |
| Client (customer) vs team permissions | `client_locked`: "Only the site's team can lock: a client's request that locks any element is refused with error_code AccessForbidden before anything is inserted." / "...a client that sends a different value is refused with error_code AccessForbidden, and the current value is accepted." / "True when the site's team locked this element for clients: clients can't edit, move or delete it or anything inside it." Whether a Partner API (basic-auth) token acts as "team" or "client" is **not stated**. | element schemas |
| Rate limits | "For all API endpoints, there is a hard limit of **10 API calls per second**. If you are running any batch process against the API, Duda recommends limiting your requests to one every 125ms (8 a second) to prevent hitting the rate limit." / "Duda will respond with a `429 Too Many Requests` status code if you hit the rate limit." No element-endpoint-specific limit. | `getting-started-with-the-duda-api.md` |
| Content Injection vs flex | "Content Injection will not work with server-side rendering elements like the following: ... Flex Containers: Flex Sections" | `docs/content-injection-1.md` |
| Changelog | 2026-10-14: "Page Elements V2: You can move page, header, and footer elements, and retrieve element binding options." | `changelog/changelog-2026-10-14.md` |
| Other docs consulted with nothing on this area | `docs/html-output.md` (HTML helper/logic doc; no element/flex material), `docs/partner-api-concepts.md` (index of concept articles only) | |

---
## 6. Ambiguous / undocumented — verify with live tests
1. **Units and value formats** of every style string: `spacing.*`, `size.*`, `row_gap/column_gap`, `border.width/radius`, `flex`, `box_shadow`, `gradient`, colors (hex? rgba? theme variable names?), `font_size` (px? rem?), `font_weight` (400 vs "bold"?), `font_family` (theme font key vs name?). Also whether percent/`auto`/`calc()`/`vw` accepted. Does `size.width` accept `100%`? Are numeric-only strings ("20") accepted/normalized? What does a read return (normalized string)?
2. **Update semantics**: is `props` a deep merge (omitted keys kept) or full replace? Can a key be cleared (null vs "" vs omit; docs only say null/omit clears `hover_effect`)? Does updating `custom_class_names` replace the array? Is `element_type` mismatch rejected (400 InvalidInput?)? Does a client-type token vs partner token matter for `client_locked`?
3. **Deep insert**: only SECTION declares `children`. Can `children` contain COLUMN with nested widgets in one call (COLUMN schema has no `children`)? Max depth/size? Are new `element_id`s returned for all descendants? Is the insert atomic?
4. **Insert placement defaults**: what if `parent_id` omitted on POST `/elements` (SECTION → body? widget → error?). Valid `parent_id` for header/footer SECTION inserts (`header`/`footer`/`hamburger_menu` strings vs real ids). Can a widget be inserted directly under SECTION (without COLUMN)? Which containers accept which children (SECTION→COLUMN→INNER_COLUMN→widget; ADVANCED_GRID children; TABS→TABS_ITEM only?).
5. **Batch behavior**: ordering, atomicity/rollback, HTTP status when some fail (200 with `failure_count`?), whether duplicate `element_id`s allowed, whether style+data both applied, whether 200 cap is enforced with 400.
6. **Update vs move**: summary says "position or data" but `UpdateElementSchema` has no `parent_id`/`next_sibling_id` — confirm position changes only work via `/move`. Does `move` of a SECTION to `body` with `next_sibling_id` of a non-section fail?
7. **Breakpoint semantics**: cascade (mobile inherits tablet? desktop?), breakpoint widths, whether `desktop: {hidden:true}` plus mobile `hidden:false` works, whether omitted override keys fall back to desktop, and whether reading returns only explicitly set overrides. Tablet has no `animation` — confirm rejection vs ignore.
8. **Unmodelled CSS**: no `position`, `z-index`, `overflow`, `opacity` (except overlay/hover_effect), `gap` shorthand, CSS grid, `display`, `transform`, `aspect_ratio`, focus/active states, container hover colors. Confirm unknown keys are rejected vs silently dropped (strict vs lenient JSON binding) — important for forward-compat.
9. **ADVANCED_GRID**: readable/updatable, not insertable — confirm; what it renders as (no grid props). Likewise HEADER/FOOTER/HAMBURGER_MENU roots cannot be created/deleted? (Delete endpoints exist for any `element_id`; behavior on roots unknown.)
10. **Delete**: cascades to children? deleting last SECTION / a locked element? Deleting HEADER/FOOTER root?
11. **Duplicate**: where is the copy placed relative to the source (immediately after?) — no `next_sibling_id` in body; are `anchor_id`s and `client_locked` copied (insert doc says a copy of a locked element is locked: "as a copy of a locked element is")?
12. **Anchors**: constraints on `anchor_id` characters/uniqueness; `navigation_title` default; behavior when `create_navigation_item` true on header elements (endpoints page-only). Does `anchor_id` on Update body exist? (No — only via anchor endpoints.)
13. **Publish**: whether element edits are visible on the published site only after Publish site (docs silent); whether editing during an open editor session conflicts; propagation delay; caching of `GET .../elements`.
14. **`section_id`**: is it the section `uuid` from `GET /api/sections` or a site alias? ("alias of an existing section site"). No footer section insert — confirm footer sections must be built with element insert.
15. **Rate limit headroom**: 10 rps global; batch of ≤200 elements counts as 1 call?
16. **Error mapping**: bad `parent_id` / missing element / invalid enum → which `error_code` + HTTP status (docs: 400 with `ErrorRDT`; 401/402/405/429/500 documented but triggers not described; 402 PaymentRequired for what?).
17. `ParagraphWidgetProps_Data.skip_replace` / `ImageWidgetProps` etc. are template-AI flags; not layout-related.

---
## Appendix A — `element_type` enum (56 values) and operation support
Enum: `UNKNOWN, SECTION, HEADER, HAMBURGER_MENU, FOOTER, COLUMN, INNER_COLUMN, ADVANCED_GRID, ADVANCED_ACCORDION, ADVANCED_ACCORDION_ITEM, ADVANCED_TABS, ADVANCED_TABS_ITEM, REPEATER, REPEATER_ITEM, FORM_ELEMENT, FORM_BUTTONS_CONTAINER, FORM_STEP, IMAGE, PARAGRAPH, PHOTO_GALLERY, BUTTON, CLICK_TO_CALL, EMAIL, VIDEO, DIVIDER, SHAPE, ACCORDION, NAVIGATION, ICON, MAP, MEDIA_SLIDER, SOCIAL_ICONS, SPACER, FORM_BUTTON, TEXT_INPUT, CHOICE, DATE_INPUT, DROPDOWN, FILE_UPLOAD, CART, OPT_IN, TABLE, CUSTOM_WIDGET, HAMBURGER_BUTTON, HTML, PRODUCT_PRICE, PRODUCT_PRICE_OPTIONS, ADD_TO_CART, OPTIONS_VARIATIONS, COLLECTION_SEARCH, FILTER_SORT, BLOG_LIST, BLOG_SEARCH, PRODUCT_CUSTOMIZATIONS, PRODUCT_GALLERY, BOOKING`.
Read (`BaseElementSchema`): 56 mapping entries including `UNKNOWN` (-> `UnsupportedWidgetElementRDTV2`). Update + batch update: 55 (all mapped types incl. HEADER/FOOTER/HAMBURGER_MENU/ADVANCED_GRID). Insert: 51 (excludes HEADER, FOOTER, HAMBURGER_MENU, ADVANCED_GRID).

## Appendix B — per-type style key inventory (all element types)
(`style keys` = top-level keys of `props.style`; `tablet`/`mobile` = keys allowed in `breakpoint_overrides.tablet/.mobile`; `desktop` slot is always `{hidden}` unless noted.)
```
SECTION | SectionElementProps | style=SectionElementProps_Style
   data:[]
   style keys:['align_items', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'column_gap', 'flex_direction', 'flex_wrap', 'hover_effect', 'justify_content', 'row_gap', 'size', 'spacing']
   tablet:['align_items', 'column_gap', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
   mobile:['align_items', 'animation', 'column_gap', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
HEADER | HeaderElementProps | style=HeaderElementProps_Style
   data:[]
   style keys:['background', 'border', 'box_shadow', 'spacing', 'sticky']
   tablet:None
   mobile:None
HAMBURGER_MENU | HamburgerMenuElementProps | style=SectionParentStyle
   data:[]
   style keys:['background', 'border', 'box_shadow', 'spacing']
   tablet:None
   mobile:None
FOOTER | FooterElementProps | style=SectionParentStyle
   data:[]
   style keys:['background', 'border', 'box_shadow', 'spacing']
   tablet:None
   mobile:None
COLUMN | ColumnElementProps | style=ColumnElementProps_Style
   data:[]
   style keys:['align_content', 'align_items', 'alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hover_effect', 'justify_content', 'row_gap', 'size', 'spacing']
   tablet:['align_content', 'align_items', 'alignment', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
   mobile:['align_content', 'align_items', 'alignment', 'animation', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
INNER_COLUMN | InnerColumnElementProps | style=CommonInnerColumnStyleProps
   data:[]
   style keys:['align_content', 'align_items', 'alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hover_effect', 'justify_content', 'row_gap', 'size', 'spacing']
   tablet:['align_content', 'align_items', 'alignment', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
   mobile:['align_content', 'align_items', 'alignment', 'animation', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
ADVANCED_GRID | AdvancedGridElementProps | style=AdvancedGridElementProps_Style
   data:[]
   style keys:['align_items', 'animation', 'background', 'border', 'breakpoint_overrides', 'flex_direction', 'hover_effect', 'justify_content', 'size', 'spacing']
   tablet:['align_items', 'flex_direction', 'hidden', 'justify_content', 'size', 'spacing']
   mobile:['align_items', 'animation', 'flex_direction', 'hidden', 'justify_content', 'size', 'spacing']
ADVANCED_ACCORDION | AdvancedAccordionProps | style=AdvancedAccordionProps_Style
   data:['expand_first_by_default', 'expand_one_at_atime']
   style keys:['animation', 'breakpoint_overrides', 'frame', 'header_styles', 'title', 'toggle_icon']
   tablet:['alignment', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'hidden', 'size', 'spacing']
ADVANCED_ACCORDION_ITEM | AdvancedAccordionItemProps | style=CommonInnerColumnStyleProps
   data:['title']
   style keys:['align_content', 'align_items', 'alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hover_effect', 'justify_content', 'row_gap', 'size', 'spacing']
   tablet:['align_content', 'align_items', 'alignment', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
   mobile:['align_content', 'align_items', 'alignment', 'animation', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
ADVANCED_TABS | AdvancedTabsProps | style=AdvancedContainerStyle
   data:[]
   style keys:['animation', 'breakpoint_overrides', 'frame', 'title']
   tablet:['alignment', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'hidden', 'size', 'spacing']
ADVANCED_TABS_ITEM | AdvancedTabsItemProps | style=CommonInnerColumnStyleProps
   data:['title']
   style keys:['align_content', 'align_items', 'alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hover_effect', 'justify_content', 'row_gap', 'size', 'spacing']
   tablet:['align_content', 'align_items', 'alignment', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
   mobile:['align_content', 'align_items', 'alignment', 'animation', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
REPEATER | RepeaterElementProps | style=CommonInnerColumnStyleProps
   data:[]
   style keys:['align_content', 'align_items', 'alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hover_effect', 'justify_content', 'row_gap', 'size', 'spacing']
   tablet:['align_content', 'align_items', 'alignment', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
   mobile:['align_content', 'align_items', 'alignment', 'animation', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
REPEATER_ITEM | RepeaterItemElementProps | style=CommonInnerColumnStyleProps
   data:[]
   style keys:['align_content', 'align_items', 'alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hover_effect', 'justify_content', 'row_gap', 'size', 'spacing']
   tablet:['align_content', 'align_items', 'alignment', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
   mobile:['align_content', 'align_items', 'alignment', 'animation', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
FORM_ELEMENT | FormElementProps | style=CommonInnerColumnStyleProps
   data:['email_settings', 'form_id', 'title']
   style keys:['align_content', 'align_items', 'alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hover_effect', 'justify_content', 'row_gap', 'size', 'spacing']
   tablet:['align_content', 'align_items', 'alignment', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
   mobile:['align_content', 'align_items', 'alignment', 'animation', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
FORM_BUTTONS_CONTAINER | FormButtonsContainerElementProps | style=CommonInnerColumnStyleProps
   data:[]
   style keys:['align_content', 'align_items', 'alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hover_effect', 'justify_content', 'row_gap', 'size', 'spacing']
   tablet:['align_content', 'align_items', 'alignment', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
   mobile:['align_content', 'align_items', 'alignment', 'animation', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
FORM_STEP | FormStepElementProps | style=CommonInnerColumnStyleProps
   data:['step_type']
   style keys:['align_content', 'align_items', 'alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hover_effect', 'justify_content', 'row_gap', 'size', 'spacing']
   tablet:['align_content', 'align_items', 'alignment', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
   mobile:['align_content', 'align_items', 'alignment', 'animation', 'column_gap', 'flex', 'flex_direction', 'flex_wrap', 'hidden', 'justify_content', 'row_gap', 'size', 'spacing']
IMAGE | ImageWidgetProps | style=ImageWidgetProps_Style
   data:['alt', 'image_dimensions', 'link', 'src']
   style keys:['alignment', 'animation', 'border', 'box_shadow', 'breakpoint_overrides', 'flex', 'hover', 'object_fit', 'object_position', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
PARAGRAPH | ParagraphWidgetProps | style=ParagraphWidgetProps_Style
   data:['content', 'skip_replace']
   style keys:['alignment', 'animation', 'background', 'border', 'breakpoint_overrides', 'flex', 'hover_effect', 'size', 'spacing', 'text']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing', 'text']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing', 'text']
PHOTO_GALLERY | PhotoGalleryWidgetProps | style=PhotoGalleryWidgetProps_Style
   data:['image_click', 'images']
   style keys:['alignment', 'animation', 'auto_adjust_columns', 'breakpoint_overrides', 'caption', 'columns', 'corner_radius', 'flex', 'hover', 'image', 'layout', 'size', 'spacing', 'visible_rows']
   tablet:['caption', 'flex', 'hidden', 'image_style']
   mobile:['animation', 'caption', 'flex', 'hidden', 'image_style']
BUTTON | ButtonWidgetProps | style=ButtonWidgetProps_Style
   data:['link', 'text']
   style keys:['alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'button_style', 'flex', 'hover', 'hover_effect', 'icon', 'size', 'spacing', 'text']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing', 'text']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing', 'text']
CLICK_TO_CALL | ClickToCallWidgetProps | style=ButtonWidgetProps_Style
   data:['phone_number', 'text']
   style keys:['alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'button_style', 'flex', 'hover', 'hover_effect', 'icon', 'size', 'spacing', 'text']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing', 'text']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing', 'text']
EMAIL | EmailWidgetProps | style=ButtonWidgetProps_Style
   data:['email', 'text']
   style keys:['alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'button_style', 'flex', 'hover', 'hover_effect', 'icon', 'size', 'spacing', 'text']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing', 'text']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing', 'text']
VIDEO | VideoWidgetProps | style=VideoWidgetProps_Style
   data:['autoplay', 'controls', 'loop', 'muted', 'poster', 'src', 'upload_date', 'video_description', 'video_text']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'flex', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
DIVIDER | DividerWidgetProps | style=DividerWidgetProps_Style
   data:[]
   style keys:['alignment', 'animation', 'border', 'breakpoint_overrides', 'color', 'flex', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
SHAPE | ShapeWidgetProps | style=ShapeWidgetProps_Style
   data:['alt_text', 'description', 'link', 'shape_type', 'show_description', 'show_title', 'title', 'tooltip']
   style keys:['alignment', 'animation', 'border', 'breakpoint_overrides', 'fill', 'flex', 'hover', 'image', 'overlay', 'shadow', 'size', 'spacing', 'text_container']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing', 'text_container']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing', 'text_container']
ACCORDION | AccordionWidgetProps | style=AccordionWidgetProps_Style
   data:['add_schema_markup', 'close_others', 'first_expanded', 'items_data']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'button', 'container', 'description', 'flex', 'item', 'layout', 'media', 'size', 'spacing', 'title_tag']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
NAVIGATION | NavigationWidgetProps | style=NavigationWidgetProps_Style
   data:['custom_links', 'navigation_type', 'visible_items']
   style keys:['alignment', 'all_pages', 'animation', 'breakpoint_overrides', 'effect', 'flex', 'main_layout', 'orientation', 'selected_page_and_hover', 'show_vertical_sub_items', 'size', 'spacing', 'sub_layout', 'subpage_style']
   tablet:['alignment', 'flex', 'hidden', 'link_text', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'link_text', 'size', 'spacing']
ICON | IconWidgetProps | style=IconWidgetProps_Style
   data:['alt', 'icon', 'link', 'skip_replace']
   style keys:['alignment', 'animation', 'background', 'border', 'breakpoint_overrides', 'fill', 'flex', 'hover', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
MAP | MapWidgetProps | style=MapWidgetProps_Style
   data:['address', 'display_mode', 'popup_description', 'popup_display', 'popup_title', 'text_on_button']
   style keys:['alignment', 'animation', 'border', 'breakpoint_overrides', 'button_style', 'flex', 'size', 'spacing', 'zoom']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
MEDIA_SLIDER | MediaSliderWidgetProps | style=MediaSliderWidgetProps_Style
   data:['animation_type', 'arrow_style', 'auto_pagination', 'content_animation_type_css_class', 'pagination_show', 'pagination_type', 'slides_data', 'slots_in_frame']
   style keys:['alignment', 'animation', 'border', 'box_shadow', 'breakpoint_overrides', 'flex', 'layout', 'layout_styles', 'pagination_button_arrow', 'pagination_button_bullet', 'pagination_button_bullet_active', 'pagination_container', 'size', 'slide_button', 'slide_content_container', 'slide_desc', 'slide_media', 'slide_media_container', 'slide_overlay', 'slide_title', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'slide_content_container', 'slide_desc', 'slide_title', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'slide_content_container', 'slide_desc', 'slide_title', 'spacing']
SOCIAL_ICONS | SocialIconsWidgetProps | style=SocialIconsWidgetProps_Style
   data:['networks']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'flex', 'icon', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'icon', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'icon', 'size', 'spacing']
SPACER | SpacerWidgetProps | style=SpacerWidgetProps_Style
   data:[]
   style keys:['animation', 'breakpoint_overrides', 'flex', 'size']
   tablet:['flex', 'hidden', 'size']
   mobile:['animation', 'flex', 'hidden', 'size']
FORM_BUTTON | FormButtonWidgetProps | style=ButtonWidgetProps_Style
   data:['label', 'next_label', 'type']
   style keys:['alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'button_style', 'flex', 'hover', 'hover_effect', 'icon', 'size', 'spacing', 'text']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing', 'text']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing', 'text']
TEXT_INPUT | TextInputWidgetProps | style=TextInputWidgetProps_Style
   data:['is_required', 'label', 'placeholder', 'show_label', 'type']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'field', 'flex', 'input_text', 'label', 'layout', 'placeholder_text', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
CHOICE | ChoiceWidgetProps | style=ChoiceWidgetProps_Style
   data:['label', 'options', 'required', 'show_label', 'type']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'check_box', 'flex', 'label', 'layout', 'size', 'spacing', 'text']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
DATE_INPUT | DateInputWidgetProps | style=DateInputWidgetProps_Style
   data:['format', 'input_type', 'label', 'required', 'show_label']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'field', 'flex', 'input_text', 'label', 'layout', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
DROPDOWN | DropdownWidgetProps | style=DropdownWidgetProps_Style
   data:['label', 'options', 'placeholder', 'required', 'show_label']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'field', 'flex', 'input_text', 'label', 'layout', 'placeholder_text', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
FILE_UPLOAD | FileUploadWidgetProps | style=FileUploadWidgetProps_Style
   data:['button_text', 'label', 'required', 'show_label']
   style keys:['alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'flex', 'hover', 'icon', 'label', 'size', 'spacing', 'text']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
CART | CartWidgetProps | style=CartWidgetProps_Style
   data:['svg_markup']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'cart_icon', 'flex', 'items_count_label', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
OPT_IN | OptInWidgetProps | style=OptInWidgetProps_Style
   data:['label', 'required']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'check_box', 'flex', 'layout', 'size', 'spacing', 'text']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
BLOG_LIST | BlogListWidgetProps | style=BlogListWidgetProps_Style
   data:['header_type', 'layout', 'more_posts_text', 'navigation', 'number_of_posts', 'posts_per_row', 'read_more_text', 'show_author', 'show_blog_title', 'show_read_more', 'tags']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'flex', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
BLOG_SEARCH | BlogSearchWidgetProps | style=BlogSearchWidgetProps_Style
   data:['placeholder']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'flex', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
PRODUCT_GALLERY | ProductGalleryWidgetProps | style=ProductGalleryWidgetProps_Style
   data:['button_action', 'button_text', 'content', 'on_sale_text', 'options_button_text', 'paginate', 'show_button', 'show_hover_image', 'show_price', 'show_sku', 'show_title', 'sold_out_text', 'visible_rows']
   style keys:['alignment', 'animation', 'auto_adjust_columns', 'breakpoint_overrides', 'caption', 'columns', 'corner_radius', 'flex', 'hover', 'image', 'layout', 'on_sale_banner', 'size', 'sold_out_banner', 'spacing']
   tablet:['caption', 'flex', 'hidden', 'image_style']
   mobile:['animation', 'caption', 'flex', 'hidden', 'image_style']
BOOKING | BookingWidgetProps | style=BookingWidgetProps_Style
   data:['appointment_type_step', 'appointment_types', 'show_free_price', 'staff_step']
   style keys:['alignment', 'animation', 'background_color', 'breakpoint_overrides', 'design_style', 'flex', 'paragraphs', 'primary_color', 'secondary_color', 'size', 'spacing', 'subtitles', 'titles']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
TABLE | TableWidgetProps | style=TableWidgetProps_Style
   data:['first_column', 'header_row', 'layout', 'rows']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'flex', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
CUSTOM_WIDGET | CustomWidgetProps | style=CustomWidgetProps_Style
   data:['widget_config', 'widget_id', 'widget_version']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'flex', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
HAMBURGER_BUTTON | HamburgerButtonWidgetProps | style=HamburgerButtonWidgetProps_Style
   data:['icon']
   style keys:['alignment', 'breakpoint_overrides', 'flex', 'icon', 'icon_on_hover', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'icon', 'size', 'spacing']
   mobile:['alignment', 'flex', 'hidden', 'icon', 'size', 'spacing']
HTML | HtmlWidgetProps | style=HtmlWidgetProps_Style
   data:['content']
   style keys:['alignment', 'animation', 'background', 'border', 'breakpoint_overrides', 'flex', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
PRODUCT_PRICE | ProductPriceWidgetProps | style=ProductPriceWidgetProps_Style
   data:[]
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'compare_at_price', 'flex', 'frame', 'price', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
PRODUCT_PRICE_OPTIONS | ProductPriceOptionsWidgetProps | style=ProductPriceOptionsWidgetProps_Style
   data:[]
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'expiration', 'flex', 'name', 'option', 'price_and_frequency', 'radio_button', 'size', 'spacing', 'tag_line', 'title']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
ADD_TO_CART | AddToCartWidgetProps | style=AddToCartWidgetProps_Style
   data:['disabled_text', 'text']
   style keys:['alignment', 'animation', 'background', 'border', 'box_shadow', 'breakpoint_overrides', 'button_style', 'disabled', 'flex', 'hover', 'size', 'spacing', 'text']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
OPTIONS_VARIATIONS | OptionsVariationsWidgetProps | style=OptionsVariationsWidgetProps_Style
   data:['render_type']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'dropdown', 'dropdown_text', 'flex', 'frame', 'radio_button', 'radio_label', 'size', 'spacing', 'swatch', 'title']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
COLLECTION_SEARCH | CollectionSearchWidgetProps | style=CollectionSearchWidgetProps_Style
   data:['layout', 'placeholder']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'flex', 'icon', 'input', 'input_focus', 'input_text', 'popup', 'result_hover', 'results', 'results_text', 'size', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
FILTER_SORT | FilterSortWidgetProps | style=FilterSortWidgetProps_Style
   data:['button_text', 'filter', 'sort']
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'button', 'checkbox', 'checkmark', 'close_icon', 'divider', 'flex', 'option_label', 'panel', 'panel_title', 'section_title', 'size', 'slider', 'spacing']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
PRODUCT_CUSTOMIZATIONS | ProductCustomizationsWidgetProps | style=ProductCustomizationsWidgetProps_Style
   data:[]
   style keys:['alignment', 'animation', 'breakpoint_overrides', 'checkbox', 'checkbox_checked', 'checkbox_label', 'checkbox_layout', 'checkbox_paid_addon', 'file_upload_paid_addon', 'flex', 'frame', 'quantity_stepper', 'size', 'spacing', 'text_field', 'text_field_counter', 'text_field_paid_addon', 'text_field_placeholder', 'text_field_text', 'title', 'upload_button']
   tablet:['alignment', 'flex', 'hidden', 'size', 'spacing']
   mobile:['alignment', 'animation', 'flex', 'hidden', 'size', 'spacing']
UNKNOWN | UnsupportedElementProps | style=None
   data:[]
   style keys:None
   tablet:None
   mobile:None
```
