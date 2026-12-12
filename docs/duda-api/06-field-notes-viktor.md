# Field notes from Viktor's Duda work, reconciled with this reference

Distilled on 2026-12-11 from Viktor's exported skills, rules and memories (about 55 files). Nothing in files 01 to 05 or the README was overwritten except where a dated live test of his beat a docs-only statement of ours (noted in section 1). Client names and site ids are removed. The full package stays with Garrett.

Evidence ranking used: dated live test > documentation reading > inference. Viktor tags: [field], [schema] (MCP tool schema), [dry-run] (MCP dry run, nothing written), [docs]. "MCP" = Duda connector (merges partial props); "REST" = Partner API (replaces). Our README is REST live-verified on `9e0e44f4`, 2026-12-11.

## 1. Contradictions

1. **Auth scheme (possible).**
   - Viktor `endpoints.md`: "Base `https://api.duda.co/api` (basic auth, custom integration `duda_api`)"; `partner-api-beyond-mcp.md`: "`duda_api` (basic auth ...)".
   - Our README: "The docs say HTTP Basic. Our keys work only as `Authorization: Bearer <key>`." (03/05 say Basic, docs only.)
   - Verdict: ours is a wire-level live test. Viktor's "basic auth" is the config label of his platform integration wrapper, not evidence of what the wire accepts. Keep Bearer. Not MCP related.

2. **`text` collection field length.**
   - Ours 04 section 2.2: `plain_text` "max 2000 chars", `text` (rich) "max 2000 chars".
   - Viktor `endpoints.md`: "A `text` field caps at 5,000 characters (row POST 400s 'value is too long: max allowed 5,000 symbols')" [duda sandbox 9e0e44f4, 2026-09-29].
   - Verdict: Viktor, live REST. Update 04 to 5,000 for `text`; `plain_text` cap unverified by him.

3. **Dynamic page creation via API.**
   - Ours 03 section 3.2: Create Page body enum allows `type: DYNAMIC` + `collection.name`; open question A4 (04) and 3.3 flag a docs conflict; "`~page-item~` does not appear anywhere in the local docs".
   - Viktor: "No API creates or converts a dynamic page; Pages v2 has only duplicate/PUT, so the `~page-item~` template is an editor step" [a client site, 2026-09-29, REST]. MCP `create_page` has `collection_name` but Viktor marks it [untested] and notes Duda's concepts page calls template creation editor-only.
   - Verdict: Viktor, live. Resolves our A4 for REST. MCP path still unproven.

4. **Element `UNKNOWN` read shape.**
   - Viktor: legacy form widgets read as `element_type: UNKNOWN`, `props: null`; POST insert and section clone both 400 `unknown element_type 'UNKNOWN'` [a client site, 2026-09-18, REST].

5. **Internal collection size cap (possible, dated).**
   - Ours 04: changelog 2026-11-29, "up to 1,000 rows and 150 fields, up from 500 rows and 50 fields".
   - Viktor `duda-editor2-live.md`: editor panel "Collections contain up to 500 items" [2026-09-24].
   - Verdict: ours is newer; Viktor's capture predates the change.


7. **Partial `seo` on page update (resolved).**
   - Viktor: a description-only write cleared the title [2026-12-03, MCP, with readback]. Rule: always send the complete `seo` object.
   - Tested by us on REST, `9e0e44f4`, 2026-12-11: a PUT with only `seo.description` cleared `seo.title`. `og_image` is sticky and cannot be cleared by the API.
   - Verdict: Viktor is right, on REST as well. The `duda_edit` tool sends the complete object.

8. **Classic to Editor 2.0 migration (possible).**
   - Ours 03/05 list async task type `CLASSIC_TO_FLEX_MIGRATION` (poll only, no start endpoint found).
   - Viktor: migration is "a distinct, authorized, per-site editor action, not an Elements write" (Migrate to Editor 2.0 in Classic top bar; ~1 minute; owner/staff only; excluded for third-party-store sites) [Duda Support, 2026-12-08, docs].
   - Verdict: not a conflict yet; the task type may be the backend of that button. No start endpoint verified by either side.


10. **Draft versus live for element edits (supports, does not close, our "not yet verified").**
    - Ours README: unproven until tested on a published throwaway site.
    - Viktor: "Draft until the site is published [schema]: element inserts, edits, moves, deletes; page title/path/SEO; site SEO settings; theme". Field support: a page publish from the editor does not ship header/footer edits, which need a full site publish [2026-12-02, a second Duda account]. No dated REST test on a published site is recorded by him either.
    - Verdict: [schema]+field consistent with our assumption; still not a live REST proof. Do not prove it by publishing a never-published sandbox: a first publish can start billing.

## 2. REST API facts we lack

Pages and meta
- Home page `PUT` rejects `path` (live). Same page PUT: `draft_status: STAGED_DRAFT` on a live page = change ships with next site publish by anyone; `DRAFT` unpublishes a live page (MCP schema flags it as immediate) [2026-09-09/12-08].
- Empty `seo.title` is not a blank live title: Duda falls back to page name, or site title on index pages. Verify against live HTML before calling it a defect [2026-09-09].
- `header_html` accepts JSON-LD on both editor generations (PUT page, `draft_status: STAGED_DRAFT`) [field]. Readback adds CRLFs/blank lines inside JSON-LD; compare parsed JSON [2026-11-27, 2026-12-01]. (Older note "header_html rejects script tags" was docs inference, never live; superseded.)
- `POST pages/{uuid}/duplicate` copies every element, widget and form; accepts title/path/seo/header_html/draft_status; no `connected_data`; adds the copy to navigation; element IDs are page-scoped and REPEAT in the copy; edits on the copy leave the source byte-identical (diffed, 2026-09-15). Works on Classic pages too and preserves element IDs; set `draft_status: DRAFT` to hide on all nav breakpoints (Classic).
- Dynamic template path: PUT `path: "docs"` (no placeholder, no trailing slash); Duda stores `docs/~page-item~`. `docs/~page-item~` doubles it; `docs/` gives `docs//~page-item~`. PUT 400s `ResourceAlreadyExist` while a regular page owns `docs`: rename that page away, set dynamic path, rename back [a client site, 2026-09-29].
- Converting a static page to dynamic keeps its uuid; other pages' `type="page"` links to it then point at `/docs/~page-item~`; rewrite as `type="url"` links [2026-09-29].

Elements (flex)
- Classic sites: v2 returns 400 `Page elements are only supported for flex sites`. v1 `.../pages/{uuid}/elements` returns only `[{element_id, element_source_id}]` (add/delete saved section, never edit copy). Section insert via `section_id` (alias of a section site) is the only Classic structural insert and cannot edit its text afterwards.
- Batch HTTP 200 does not mean success. An imported `margin:0px` made both updates fail with `success_count: 0`; removing only the unsupported margin let link edits pass. Do not replay already-successful items [2026-12-01].
- Insert with `children`, `parent_id: "body"` builds a full section in one call (MCP: 50 top-level inserts, 200 updates per call).
- Per-breakpoint: base style is desktop; `desktop` override supports `hidden` only; breakpoints desktop 1025+, tablet 768-1024, mobile <=767 [docs]. Hidden elements stay in page HTML (a hidden mobile hero with its own H1 = second H1). Remove animation with `style.animation: {type: 'none'}`, not null.
- Accordion `title_tag` (h1..h6) counts in heading outline; accordion `add_schema_markup` makes FAQPage; Duda also auto-emits WebSite, BlogPosting, Product, BreadcrumbList, VideoObject [schema].
- `update_elements` MCP semantics: deep-merges props objects, replaces arrays, `null` clears keys, `set` takes exact indexed path (`props.data.items_data[1].desc`); `connected_data` and `custom_class_names` replace whole values. REST requires complete objects; do not carry MCP patch rules to REST.
- IMAGE `data.src` takes URL, stock phrase or `pexels://?query=`. Always set `alt`; REST update overwrites `props.data` so resend `src` with `alt`.
- Native FORM_ELEMENT recipe live-verified [a client site, 2026-09-18]: FORM_ELEMENT > FORM_STEP(REGULAR) > TEXT_INPUT x n + FORM_BUTTONS_CONTAINER (EXACTLY two FORM_BUTTONs: BACK, NEXT_OR_SUBMIT); FORM_STEP(SUCCESS) and FORM_STEP(ERROR) each > PARAGRAPH. `use_content_library_email: true` routes to the Library email. Fresh FORM_ELEMENT has `props.style: null` and collapses to ~290px at 1440: set `{"alignment":"STRETCH","size":{"width":"100%","max_width":"820px"}}` on the form and `{"alignment":"STRETCH","size":{"width":"100%"}}` on steps and inputs (820px form / 756px inputs at 1440; 313px at 390). Submit renders as `<a>`.

Rate and errors
- Global 10/s hard cap in docs, but a burst across ~40 sites returned 429 even under 8/s; sleep ~0.15 s between calls, retry the 429 sites individually after ~2 s; header `x-ratelimit-remaining` is visible [2026-09-09]. Serialize element PUTs with backoff.
- Form submissions MCP: `to` is EXCLUSIVE (09-28 to 10-02 returns 09-29..10-01) [2026-09-10]; `get_site_stats` includes `to_date` [2026-11-10]; stats return `{}` for months before the site existed; analytics dimensions only `geo` and `system`; bots in `system` count in visitors [2026-09-03].

Collections
- `POST .../collection/{name}/row` array body live; `DELETE .../row` plain array of id strings; `PUT .../row` overwrites `data`, no merge (merge full original). Field PUT is rename only. `revalidate` is the route (not `/refresh`, returns ResourceNotExist); response starts async retrieval, no site publish needed, allow ~3 min [2026-12-09].
- External collections push row edits live on their refresh interval without site publish; a stale template can show new rows [playbook 6]. When copying a source row for a listing, decode the widget `data-binding-metadata.data_query`; filters can require both active and featured flags [2026-12-09].
- Row `status` ACTIVE (live+editor), PREVIEW (editor only), DRAFT (neither) [schema]. MCP `create_collection_rows` accepts row-level `page_item_url`, `status="DRAFT"` and partial `data`; 3-row batches kept exact slugs/status on readback (Classic, 2026-12-08, MCP only; no REST claim). MCP `patch_collection_rows` changes only sent fields; `update_collection_rows` needs every field.
- CSV import (editor): header `uuid,item,<fields>`; blank uuid appends, existing updates; first row labels must match exactly; extra columns error, missing ok; images import as links only; greyed while collection locked; Assets uploader rejects `.csv` (use `.xlsx`) [2026-07/09].

Content Library, uploads, snippets
- `POST resources/{site}/upload`: takes a JSON array; names files from the SOURCE URL path extension (a signed URL without `.png` came back `.jpg` with alpha flattened to black); silently drops odd-character URLs. Serve PNG at a `.png` key, check RGBA on the CDN copy [2026-09-15]. Content Library `site_images: []` does not mean Media Manager empty.
- Content Library nests `location_data` (not `location`), `business_data`, `additional_locations`, `site_texts`, `site_images`. `location_data.schema{type, custom_fields[priceRange, currenciesAccepted], hide_business_address}`. LocalBusiness JSON-LD renders on home only when `schemas.local_business.enabled`; else only WebSite ships; missing details = no markup [2026-09-09]. Library and page copy can disagree (ZIP fixed on page, old in Library).
- Snippet `location`: `HEAD` is invalid (400); use `HEADER`, `BODY`, `CONTENT_END`, `BEFORE_SCRIPTS`. `/snippet` singular 404. `publish_snippet` ships one snippet. Content Injection `/content/injected` 404s.
- Blog: `POST .../blog/posts/import` for body HTML, rejects `path` (import, then change slug); metadata updates on a published post stay staged until republished; `create_blog_post` needs `thumbnail_url`; Flex post bodies editable via Elements with post ID as page UUID, but never delete blog-body widgets (imported content stayed rendered); `PUBLISHED` can still 404; check thumbnail crops in the real card [2026-10 to 12].
- Redirects (editor-only): source is a path only (a full URL never fires); old page must be taken down first; blank type = 301; Publish URL Rules errors if any rule points at a 404 destination [2026-09-21/23]. Bulk CSV header exactly `Old Page URL,Destination Page URL, Redirect Type` (space before Redirect Type), e.g. `/our-work,/work,301`.

Other
- Preview URLs: `https://www.mywebsitemanager.co/site/{site}/{path}?showOriginal=true&preview=true&insitepreview=true&dm_device=desktop|tablet|mobile` (renders drafts of unpublished flex sites; `preview_site_url` from the site object only opens the home page). `my.duda.co/site/{id}` renders the site top-level (browser only, curl gets 403); white-label `/preview/` form is iframed and misleads audits. Another account's host differs.

## 3. Build and design rules

Native editability and structure
- Preserve native Text, Button, Image and container controls on visible content. No monolithic HTML replacement or hidden originals for standard sections without explicit approval. Reload the editor and prove the section owns its widgets in Layers and exposes working Layout/Spacing controls (a reversible spacing save is the proof, on an authorized write surface only).
- Use SECTION under `body`, then COLUMN; INNER_COLUMN nests under COLUMN or INNER_COLUMN. Keep ACCORDION, HTML, CUSTOM_WIDGET directly in a COLUMN (dry run does not enforce placement). Never delete standalone form buttons; keep native form structure.
- Start from an approved donor section or page; duplicate rather than hand-build. Pick the donor closest in rhythm; save the donor tree to disk before writing; diff donor afterwards and diff every element's `props.style` to catch partial-PUT style loss [2026-09-15].
- Rewrite copy by swapping text nodes, locating elements by visible text (IDs repeat in clones); keep classes, spans and inline colours. `<span style="color:var(--color_1)">` carries the theme colour; a bare `<h2>` drops it. Buttons: update `data.text` and `data.link.href` together, keep `target/rel/type`. A paragraph split by `<br/>` has one text node per chunk.
- Links: `{href:'/page'}` internal, `{href:'https://...', target:'_blank'}` external, `mailto:`; put links on buttons, not on layout columns (column-level links produce 404s). Link only to existing page/popup/post.

Layout, spacing, responsive
- Container props: `flex_direction`, `flex_wrap`, `justify_content`, `align_items`, `align_content`, `row_gap`, `column_gap`, `size`, `spacing`. Section for outer rhythm, container for padding/gap, widget margin sparingly. Section padding guide: 48-96px desktop, ~32-56px mobile. Verified pattern: SECTION(pad 64, mobile 40) > COLUMN(row, wrap, gaps 24) > INNER_COLUMN(width 31%, tablet 48%, mobile 100%) [dry-run 2026-12-08]. Do not assume `50% + 50%` leaves a gap.
- Avoid fixed heights, absolute positioning, negative margins (a negative top margin left a panel covering the last mobile card). Test long text, narrow viewports, adjacent sections. Overrides persist after desktop changes; edits are not isolated by selecting mobile preview.
- Mobile-only change on a native card row: select Mobile, select row in Layers, Design > Layout > Vertical; confirm the mobile icon is on the Layout section. Mobile rich-text Alignment sets a breakpoint-specific class. Check both padding axes, set `px` before value, check `min-height` for blank space.

SEO-structure rules (Spearlance)
- Exactly one H1: the keyword eyebrow/kicker is the H1 and the big banner headline is H2 (preserve banner wording). Dynamic pages: kicker holds H1; hide banner headline if duplicate/empty H1 boxes. Slug, meta title and description copied literally from source doc ("Proposed" columns); pages in internal collections update in the collection.
- Multi-location pages are collections plus dynamic pages, never hand-built statics; one slug pattern site-wide; two parent hubs plus two service collections; do not change slug when retitling; form/popup names carry no version numbers; blog slugs prefixed `/blog/` with redirect planned for existing root posts; filter shared-collection widgets per location before adding items.
- FAQ: native ACCORDION with `add_schema_markup`, `title_tag` h3 under an H2, never hidden HTML schema; one FAQ schema per page guidance; read `header_html` for an existing FAQPage block first; manual and automatic FAQ schema can both render and go stale. FAQ rich results ended for all sites 2026-05-07; keep markup for machine readability only.
- Other JSON-LD (Service, Organization, second location) goes in the page Header HTML, on the page it describes. Enable LocalBusiness only after Content Library is complete and accurate. Vibe sites get no automatic schema.
- Every form gets a Form Title; client email as recipient; check dropdown option text (truncated options seen); visible button must accompany any signup popup. Landing pages use landing header/footer; thank-you pages have no footer.
- Placeholder sweep strings: `lorem ipsum`, `your text here`, `placeholder`, `$xx`, `example.com`, `555-`, template demo business name, source city after a duplicate, "Place an image or any other element you want".

Cloning and migration
- Duplicating a template: change URL, title, description, images, copy; remove every trace of the original (hidden sections, leftover content, wrong button links, form recipients, social placeholders, map default location, `Button`-labelled gallery caption buttons). Map hidden pages first or they 404. Copying sections between location pages: keep layout identical and verify anchors.
- Migrations: content, URLs and SEO identical to the old site; pull legal pages from the old site; compare title/meta/link text to href/card bodies, not only visible text; template buttons often point to `/`; WP block tables become lists; check select option text and footer social hrefs when Content Library `social_accounts` is empty.

## 4. Publish, backup and release rules

Backups
- No backup, no write (Viktor's gate, wording "Start here" step 4): get authorization, create and independently verify a named backup before any site write. Open question noted by Viktor: whether draft-only element edits are covered. Exception: adding/publishing a new blog post (Garrett exception, 2026-11-01); not arbitrary edits.
- The Duda connector has no backup tool; use the REST backups endpoints (ours 03 section 1.4) or editor More > Settings > Site Backup (use ~1600px viewport so Save is on screen). A Partner key from one account returns `ResourceNotExist` on another account's site.
- Site restore is whole-site, replaces teammate work, and needs a separate republish; compare age/scope, preserve later work, get explicit approval. Restore does not reverse external collection or third-party state. Pre-migration backup (`Pre-migration_backup__classic__`) expires after 50 newer automatic backups. Duda auto-backs up before page-to-regular conversion and before restore.

What goes live when
- Draft until full site publish [schema]: element inserts/edits/moves/deletes, page title/path/SEO fields and SEO bindings, site SEO settings, theme, navigation, header/footer edits (a single-page publish does not ship header/footer, 2026-12-02).
- Own release step: Content Library (`publish_content_library`, site must already be published), collections (`publish_collection`; internal collection release ships rows but may not activate child URLs by itself), blog posts (`publish_blog_post`, can schedule), snippets (`publish_snippet`). External collections refresh on interval; Publish URL Rules for redirects.
- Live at once: `update_page_settings` with `draft_status: DRAFT` on a live page, `unpublish_site`, store, booking, account access, AI Visibility project changes; `delete_page` permanent; treat `create_url_rule` as live [untested].
- Scoped editor page publish (already-live page, plan/permissions allow) is the smallest release; not for first release, URL change, or shared header/footer/theme. A scoped release of an already-live dynamic template can ship its children.
- New pages: keep `DRAFT` (hidden on nav) until staging approved; `STAGED_DRAFT` ships with the next full publish by anyone. Duplicating or creating a page can add it to nav on all devices; check before touching shared menus. Never stage unrelated pages to clear a gate. Never publish a `NOT_PUBLISHED_YET` site casually (can start billing). Publish Site limit 20 calls/min.
- Before any full-site publish: read the activity log since last `site_published`, review ALL pending changes (not only the requested edit), freeze, get fresh explicit approval for the exact scope; approval for a tracking script is not approval for unrelated pages. No draft/screenshot/task-status approval counts. Do not republish mid-SEO-pass or while client check pending.

Verification of live state
- Separate before / draft / live evidence. Reads return draft state; to report what visitors see, crawl the live URL (fresh public session, known-404 control, expected content not HTTP 200 alone) and diff against API state. `last_published_date`, activity log and metadata readback are clues, not proof (metadata can read updated while live post and category listings keep old values).
- After release, verify every affected URL on desktop, tablet, mobile: resolved copy, metadata/schema, 301 mapping, nav/CTA destinations, tracking, forms (delivery unverified without an approved end-to-end test; never send live test leads without approval). Confirm pages in sitemap. If anything fails, do not republish automatically; report and seek approval for repairs outside scope.
- Fail-closed release checklist (Viktor's `publish_gate`): fresh snapshot (page content, header/footer, metadata, navigation, snippets) <=15 minutes old; screenshots inspected on desktop and mobile per page; links exercised; not-found control validated; destination content verified (popups exercised, not assumed 200); approved new page UUIDs listed explicitly; evidence fields are attestations, never fabricate.

## 5. QA checks (deduplicated)

Scope and method
- State target: editor preview, published domain, or both. Declare tiers and sampling; list what was not verified. Never call a clean result valid unless the check could fail (404 control; cross-run comparable coverage).
- Detect editor generation first: `flex-site` body class = Editor 2.0 (one responsive DOM; `?dm_device=` is inert, identical responses); `dmDesktopBody|dmTabletBody|dmMobileBody` = Classic (separate DOMs; `responsiveTablet` flag means tablet reuses desktop DOM). Do not detect on `d1SiteBody` (runtime-added).
- Devices: iPhone UA 390 and Android 360, iPad, desktop 1024/1280/1440; record measured `innerWidth`; Duda serves different DOM per UA on Classic so a narrow viewport with a desktop UA gives false overflow. Wait for preloaders, scroll lazy embeds, read screenshots back. A desktop window or editor preview alone fails the gate.
- Inventory: Duda page list, all-device nav/footer, sitemap and child sitemaps, blog archive/pagination, dynamic collections and child URLs, internal crawl, `llms.txt`; reconcile three-way. Preview hosts may 404 sitemap/robots and noindex everything: a limitation, not a defect. Off-menu pages may be legitimate drafts, landing, legal or thank-you pages; do not recommend deletion without confirming.

Links and navigation
- Container links on 2.0: `[data-link-on-container]` divs with no `<a>`; check their targets. Classic `a.has-link` has empty text.
- Dead-looking hrefs: classify (`unifiednav`, `unav-`, `dmUDNavigation`, `hamburger`, `pswp` = working UI) then click unknowns; detect any newly visible dialog, not specific containers; reset between candidates. Popup pages can be opened by URL.
- Assert on link target, not rendered text: `mailto:` and `tel:` hrefs vs displayed text vs Content Library; singular/plural page paths; template cross-links missing path prefix; wrong destination with 200 status; buttons pointing to `/`; `caption-button dmWidget` labelled `Button`; in-page anchors resolve; open mobile hamburger before judging mobile nav.
- Dynamic and shared templates: broken family patterns are one root cause; fingerprint template families (heading shape, word count, links, schema) and sample 3-5 per family.

Headings, SEO, schema
- One H1 (count hidden duplicates, accordion `title_tag`, header/footer); no empty H1; headings used as styling (phone as h4) and nav mega-menu headings outranking the H1; no skipped levels.
- Title/description unique, client-correct (a unique title naming another client fails), per doctrine (stacked variations, five-part description, no length-cap findings). Page `noindex` (editor preview injects noindex on every page, so do not report it from `my.duda.co`); site-level `no_index` before launch.
- Canonical host: exactly one of www/non-www; http to https 301; branded hard-404; favicon and site-wide social share image exist and are the client's; OG tags.
- Schema by page type (LocalBusiness from Content Library, FAQPage vs visible FAQ, Breadcrumb, Article); compare rendered JSON-LD, phone numbers in meta/OG/Twitter/`llms.txt` against the Library; stale duplicate FAQPage.
- Word count on content only (strip script/style/noscript, subtract site chrome appearing on >=80% of pages).

Content integrity
- Placeholder strings; other-client names, cities, emails, domains in visible AND hidden/source-only markup (report separately; hidden clone residue still blocks identity signoff); stat-band value/label swaps; NAP consistency; email domain owned by the client; stock imagery captioned as real client results; duplicated card groups keeping the first card's copy; near-duplicate location copy (45-64% identical shipped before); unfulfillable CTAs and invented programs; typos in the biggest text first; truncated form dropdown options; map widgets on default location; widget config (countdown `targetDate`/`startTime`/timezone).
- Dynamic pages: every bound field renders; a binding to a missing field renders last cached value (often another location); slug defined; row count equals generated pages; SEO bound; thin rows. Blog: status, author/date, BlogPosting, per-post meta, depth, RSS 200, category cards.

Runtime and tracking
- Console errors and failed requests on every page (ignore analytics deprecations, ResizeObserver, CORS from maps, cookie warnings; report own-domain 4xx/5xx, uncaught TypeError tied to a visible failure); 404 CSS backgrounds; third-party embeds empty (<30px, no children) after scroll; custom widgets lazy-load (`data-widget-initialized`).
- Tracking: GA4 exists, well-formed (`G-` plus ~10 alnum), exactly one property and one GTM container (client's), no `UA-`, Meta pixel if ads, call tracking firing. Presence is not firing. GA via Duda Google Tools (not header HTML) avoids editor/preview hits. GTM: no `:` in trigger names; Duda forms submit by AJAX, use element visibility on `.dmform-success`; do not add a GA4 config tag if a direct gtag exists.
- Forms: Form Title, recipients (empty falls back to Content Library email then account owner), notifications, autoresponder text, thank-you; `list_form_submissions` shows capture without sending a lead; spam filtering note (allowlist the Duda sender).

Visual
- Overflow, text overlap, clipped text, broken images (`src` + `naturalWidth` 0; `data-src` lazy images are not broken; `.dmPhotoGallery` background-image `<img>` with empty src is fine), distorted images, collapsed sections, off-screen content, contrast (gradient buttons uncomputable: use screenshot), tap targets advisory, CWV risk causes. `offsetParent` is null for fixed elements.
- Mobile: duplicate nav, wrapped counters, correct reversed footer logo, cookie popup copy/font, no sideways scroll, hamburger usable, sticky header, embedded media within column bounds, tables readable not just non-overflowing, blog card crops, reading rhythm (line height, paragraph and heading spacing).
- Accessibility baseline (WCAG 2.2 AA target, never a certification): pinned axe 4.10.2 A/AA tags, keep incomplete findings; meaningful vs empty-decorative alt (never bulk-generate alt, it overwrites); link/button names; form labels; `html lang`; viewport zoom enabled; duplicate ARIA IDs; skip link; keyboard pass (visible focus, no trap, drawer/popup focus entry and return, Escape closes); 200% resize, 320px reflow, 24x24 targets; DOM order vs visual order.
- Clone-integrity (generalised): expected values recorded first (name, address, phone, domain, tags); every shared template and one child of each; settings (favicon, share image, business info, domain, tracking) checked in Duda not just DOM; privacy page and footer link intact; outgoing-provider instructions removed; files/PDFs belong to this client.

## 6. Classic editor and other-account notes (mostly not applicable to Editor 2.0 / Flex REST)

- Classic (`ADVANCED`, 145 of 174 sites on his account, 2026-09-15): no element copy via API (400). Workarounds: Content Library connected data (200 custom texts), collections with `static_page_bindable`, snippets, page `header_html`, v1 sections, human in editor. Do not promise portfolio-wide copy automation.
- Classic browser-session editing (private editor endpoints `updateinlineedit`, `htmlcsseditor`, SSR accordion `extensions`, `flexStructure`, `updateext`) is unofficial, breaks on Duda releases, and does not apply to Flex REST. Recurring traps: stale `data-model` after save (reload before the next PUT), raw `outerHTML` carrying editor chrome, `INVALID_ELEMENT_LOCATION` on top-level rows, duplication rewriting custom element IDs, Classic Flex sections needing section-root/grid/group/widget ownership.
- Other accounts: a second Duda partner account (separate white-label host and admin-host preview format) rejects first-account site IDs and the first account's Partner REST key; route by account. Use its own backup via editor. Public review link on that account: `my.duda.co/site/<id>/<path>` served unpublished draft signed-out; admin-host previews redirect to login [2026-12-09].

## 7. Superseded or historical, do NOT carry over

- `partner-api-beyond-mcp.md` prose before the "VERIFIED" block: access/cost speculation ("Garrett will not pay ~$2k/mo", fallback stack), "header_html likely rejects script tags", "Snippets locations BODY, HEAD, CONTENT_END" (HEAD is 400), "whether Page Elements v2 behaves identically on classic vs 2.0 is not verified" (settled: Classic 400), "update page via POST" (it is PUT). Settled 2026-09-11.
- Old shared-skill 1.0 recipe left new pages `STAGED_DRAFT`; 2.0 and 2.1 say `DRAFT`. Follow DRAFT. Duplicate-page note "Duda stages the page as STAGED_DRAFT" (2026-09-15) is the older observation of default behaviour, not a recommendation.
- "No backup, no write" and the `publish_gate` helper are Spearlance process, not Duda requirements. The backup rule is Garrett's own (2026-09-24) and is enforced in `duda_edit`. The publish helper is Viktor's local script and is not part of this repo. The helper's rule that the gate is local and bypassable is explicit in his note.
