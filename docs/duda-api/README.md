# Duda API reference (working copy)

Built on 2026-12-11 from a full read of Duda's developer docs (514 reference pages, 53 guides) and then checked against the live API on the disposable site `widget-test` (`9e0e44f4`).

| File | Covers |
|------|--------|
| `01-elements-endpoints-layout-style.md` | Page Elements v2 endpoints, layout containers, the full style system |
| `02-widget-schemas.md` | Every element type's `props.data` and `props.style`, links, images, bindings, examples |
| `03-sites-pages-seo-publish.md` | Sites, pages, navigation, SEO, redirects, popups, snippets, publish |
| `04-content-collections-blog-theme.md` | Content library, collections, dynamic pages, personalization, blog, theme |
| `05-auth-accounts-ai-mcp-webhooks.md` | Auth, accounts and permissions, webhooks, AI endpoints, Duda MCP, custom widgets |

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

## Not yet verified

- Draft versus live. `widget-test` has never been published, so we could not observe whether an element write reaches a live site before publish. Duda's connector states every site-content edit is a draft until publish. Treat as unproven until tested on a published throwaway site.
- Collections, content library writes, theme writes, redirects, popups, blog writes: documented in files 03 and 04, not exercised.
