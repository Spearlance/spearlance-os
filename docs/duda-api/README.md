# Duda API reference (working copy)

Built on 2026-12-11 from a full read of Duda's developer docs (514 reference pages, 53 guides) and then checked against the live API on the disposable site `widget-test` (`9e0e44f4`).

| File | Covers |
|------|--------|
| `01-elements-endpoints-layout-style.md` | Page Elements v2 endpoints, layout containers, the full style system |
| `02-widget-schemas.md` | Every element type's `props.data` and `props.style`, links, images, bindings, examples |
| `03-sites-pages-seo-publish.md` | Sites, pages, navigation, SEO, redirects, popups, snippets, publish |
| `04-content-collections-blog-theme.md` | Content library, collections, dynamic pages, personalization, blog, theme |
| `05-auth-accounts-ai-mcp-webhooks.md` | Auth, accounts and permissions, webhooks, AI endpoints, Duda MCP, custom widgets |
| `06-field-notes-viktor.md` | What Viktor learned from live client work: contradictions resolved, API traps, build rules, release and backup rules, QA checklist |

## Verified live (where the docs are silent or wrong)

- **Auth.** The docs say HTTP Basic. Our keys work only as `Authorization: Bearer <key>`.
- **Update replaces, it does not merge.** `PUT .../elements/{id}` with only `style.spacing.margin_top` blanked the element's text and the rest of its style. Always read, merge, then send the full props. (Duda's own MCP connector merges for you. The REST API does not.)
- **Batch update** body is `{ "updates": [...] }`, each item with `element_id` and `element_type`. It is not atomic: HTTP 200 with a per-item `success` flag and `success_count` / `failure_count`.
- **Insert** accepts a whole SECTION with nested COLUMN and widget `children` in one call and returns the new section's `element_id`.
- **Unknown properties are rejected** (400 on single update, per-item failure in a batch). Enums are case-sensitive: `alignment: "CENTER"`.
- **Paragraph HTML is rewritten on save.** Duda wraps text in `<span style="display:unset;">` and adds `no_space_b` / `no_space_e` attributes. Compare visible text, not raw HTML.
- **The REST API does not sanitise.** `<script>` and `onclick` were stored as sent. Our tool refuses them before sending.
- **Wrong `element_type` for an id** returns 500, not 400.
- **`element_type` is required** on every update.
- **Page settings** `PUT /{site}/pages/{uuid}` with `seo.title` / `seo.description` works; empty strings clear them.
- Duplicate places the copy right after the original. Move needs `parent_id`, optional `next_sibling_id`. Delete returns 204.
- `GET .../binding-options`, `/theme` and `/navigation` return 200 with the bearer key. The page `anchors` and `urlrules` paths as documented returned 404 on this site.

## Verified live after reading Viktor's notes (2026-12-11)

- **Page SEO is replaced as a whole, except `og_image`.** A PUT with only `seo.description` cleared `seo.title`. `og_image` is the opposite: omitting it, `""` and `null` all left it in place, so the API cannot clear it. Always send the complete `seo` object.
- **Backups.** `POST /backups/{site}/create {"name"}` returns `{"backup_name"}`. Names cannot contain spaces (400 `Invalid backup name.`). `GET /backups/{site}` lists `[{date, name}]` in UTC without a zone marker. `DELETE /backups/{site}/{name}` returns 204.
- **Auth differs by credential.** Viktor's connection uses Basic auth. The keys in this repo's `.env` work only as Bearer. Both are right for their own credential.

See `06-field-notes-viktor.md` for the rest of what Viktor recorded from live work.

## Styling: what was verified live on 2026-12-12

- **The Design tab is `props.style`.** Layout, spacing, size, background, border, shadow, hover, animation and the tablet and mobile overrides all read and write through the Elements API. The Layers panel is the element tree with each element's `name`.
- **Custom classes (the editor's Edit CSS class) are `custom_class_names`** on any element. A PUT that sends the list replaces it. A PUT that omits it keeps it. The field is absent from a read until it is set.
- **Where a class lands in the rendered page:** on a widget, the widget's wrapper `div` (`class="flex-element widget-wrapper my-class"`). On a SECTION, the outer `[data-layout-section]` wrapper, not the inner group that carries the section's id.
- **Page CSS:** a `<style>` block in the page's `header_html` is stored and rendered. Duda escapes `>` inside it, which silently breaks child combinators. Use descendant selectors.
- **The preview is readable without a browser.** `https://{preview host}/site/{site}/{path}?preview=true&insitepreview=true` returns the server-rendered draft to an anonymous request. Each element's generated CSS sits in `<style id="grid-styles-common-…">`, `-tablet-…` and `-mobile-…` blocks keyed by element id (ids that start with a digit are CSS-escaped: `#\39 72521bd`). Heading tags, classes and JSON-LD are in the same document.
- **Seeing the page:** `duda_screenshot` renders the same preview address in a headless browser at five widths and measures overflow, broken images and tap targets. It is the only check of how a page looks. It does not exercise hover, animation or opening things, and values that depend on the time or the visitor are not judged.
- **Seen in the editor (2026-12-12, test site, signed in, nothing changed):**
  - An element's `name` is its label in the Layers panel ("FAQ"). Unnamed sections show as "Section".
  - `custom_class_names` set through the API appear in the element's "Add CSS Class Name" dialog. Same store: a designer can see and remove them.
  - "Edit CSS" on an element is a separate, per-element store with the selector `#<element id>[data-css-edit] { }`. The API neither reads nor writes it.
  - Dev Mode holds, per page: `<page>.html`, `<page>-head-section.html`, `<page>.css`, `<page>-desktop-tablet.css`, `<page>-mobile.css`; and per site: `head-section.html`, `body-end.html`, `site.css`, `site-theme.css`, `site-desktop.css`, `site-tablet.css`, `site-mobile.css`. The API's page `header_html` is `<page>-head-section.html`, so that is where a designer finds the agent's CSS block. The page and site CSS files are not reachable through the API.
  - The sticky `og:image` on a page is a literal `<meta property="og:image">` tag at the top of `<page>-head-section.html`. A person can delete it there.
  - **CSS styling does not show in the Design panel.** A section given its background by a class rule shows "no background colour" in Design > Style. Anything the Design panel can set should be set as a style property, so the panel tells the truth.
  - Design panel groups for a section: Layout (presets, content alignment, full width), Style (colour, image, video, corner radius, border, shadow), Spacing, Size, Animations and Effects. Element menu: Edit CSS, Add CSS Class Name, Connect to Data, Lock Editing for Client, Set as Anchor, Hide from (device).
- **Not available through the API:** CSS written in the editor's own Edit CSS and site CSS panels, and anything about how the page actually looks (overlap, wrapping, crops). The second needs a real browser.

## Corrections taken from Viktor's live tests

- A collection `text` (rich text) field caps at 5,000 characters, not the 2,000 the docs state.
- No REST call creates or converts a dynamic page. The template path is `<folder>/~page-item~` and is made in the editor.
- A legacy form reads as `UNKNOWN` with `props: null` and cannot be inserted or rebuilt. Duplicate the section that holds it.
- Snippet location `HEAD` is invalid. Use `HEADER`.
- A page on `STAGED_DRAFT` is a live page: any saved edit to it ships with the next full-site publish by anyone.

## Not yet verified

- Draft versus live. `widget-test` has never been published, so we could not observe whether an element write reaches a live site before publish. Duda's connector states every site-content edit is a draft until publish. Viktor's field notes say the same from months of live work, and no contrary case is recorded. Do not test this by publishing `widget-test`: a first publish of a never-published site can start billing.
- Collections, content library writes, theme writes, redirects, popups, blog writes: documented in files 03 and 04, not exercised.
