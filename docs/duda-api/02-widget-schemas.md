# Duda Page Elements v2 - per-widget element schemas (props.data / props.style)

Source: local copies of the official Duda Partner API docs, `page-elements-v2-insert-element.md`, `page-elements-v2-update-page-element.md`, `page-elements-v2-update-page-elements-batch.md`, `page-elements-v2-get-page-elements.md` (OpenAPI 3.1 JSON, doc `updatedAt: 2026-12-10`). Everything below was extracted programmatically from `components.schemas`; nothing was guessed. Where the schema has no text, this file says "not found".

Applies to Flex / Editor 2.0 sites only; Classic sites return HTTP 400 `Page elements are only supported for flex sites`.

## 1. Endpoints and request envelopes

| Op | Method + path (base `https://api.duda.co`; EU `https://api.eu.duda.co`; sandbox `https://api-sandbox.duda.co`) | Request schema | Response |
|---|---|---|---|
| Insert Element (`insertElement`) | `POST /api/sites/multiscreen/v2/{site_name}/pages/{page_uuid}/elements` | `InsertElementSchema` (discriminator `element_type`) | 200 `BaseElementSchema`; errors 400/401/402/405/429/500 |
| Update page element | `PUT /api/sites/multiscreen/v2/{site_name}/pages/{page_uuid}/elements/{element_id}` | `UpdateElementSchema` (discriminator `element_type`; summary "Updates an element's position or data.") | see update file (not re-extracted here) |
| Bulk update | `PUT /api/sites/multiscreen/v2/{site_name}/pages/{page_uuid}/elements/batch` | `BatchUpdateElementsRDTV2` = `{ "updates": BatchUpdateElementSchema[] }`, `updates` required, `minItems 0`, `maxItems 200` | `BatchUpdateElementsResponseRDTV2` = `{success_count:int32, failure_count:int32, results:[{element_id:string, success:boolean, error_message:string}]}` |
| List page elements | `GET /api/sites/multiscreen/v2/{site_name}/pages/{page_uuid}/elements` | - | tree of `BaseElementSchema` (discriminator `element_type`) |

Path params: `site_name` ("The site's unique name (its ID), returned when the site is created."), `page_uuid` ("The page's UUID, returned by List pages."), `element_id` ("The element's ID, returned when you list the page's, header's or footer's elements.").

Related (not covered in depth): `GET /api/sites/multiscreen/v2/{site_name}/pages/{page_uuid}/binding-options` ("Lists the data-binding targets that connected_data can reference on this page: the site's content library, site texts and site images, plus the page's collection fields when the page is a dynamic page. Which of them a given prop accepts is determined by that prop's type in the widget's binding schema, e.g. ButtonWidgetBinding.") and `GET /api/sites/multiscreen/v2/{site_name}/binding-options` (site-wide; for header/footer; "Currently the site's content library, site texts and site images.").

## 2. Element type inventory and schema availability

`element_type` enum (56, case-sensitive, identical in every schema): UNKNOWN, SECTION, HEADER, HAMBURGER_MENU, FOOTER, COLUMN, INNER_COLUMN, ADVANCED_GRID, ADVANCED_ACCORDION, ADVANCED_ACCORDION_ITEM, ADVANCED_TABS, ADVANCED_TABS_ITEM, REPEATER, REPEATER_ITEM, FORM_ELEMENT, FORM_BUTTONS_CONTAINER, FORM_STEP, IMAGE, PARAGRAPH, PHOTO_GALLERY, BUTTON, CLICK_TO_CALL, EMAIL, VIDEO, DIVIDER, SHAPE, ACCORDION, NAVIGATION, ICON, MAP, MEDIA_SLIDER, SOCIAL_ICONS, SPACER, FORM_BUTTON, TEXT_INPUT, CHOICE, DATE_INPUT, DROPDOWN, FILE_UPLOAD, CART, OPT_IN, TABLE, CUSTOM_WIDGET, HAMBURGER_BUTTON, HTML, PRODUCT_PRICE, PRODUCT_PRICE_OPTIONS, ADD_TO_CART, OPTIONS_VARIATIONS, COLLECTION_SEARCH, FILTER_SORT, BLOG_LIST, BLOG_SEARCH, PRODUCT_CUSTOMIZATIONS, PRODUCT_GALLERY, BOOKING.

Discriminator mapping sizes: Insert = 51 types; Update = 55; Batch = 55; Get/Base = 56.

| Group | Types |
|---|---|
| Insert + Update + Batch + Get (51) | all types except those below |
| Update + Batch + Get only (NOT insertable) | HEADER, HAMBURGER_MENU, FOOTER, ADVANCED_GRID |
| Get only (no insert/update/batch) | UNKNOWN (schema `UnsupportedWidgetElementRDTV2`, `props` = `UnsupportedElementProps` = empty object) |

Naming: Insert `<X>InsertElementRDTV2` (a few: `FormElementInsertRDTV2`, `FormStepElementInsertRDTV2`), Update `<X>UpdateElementRDTV2` (`FormUpdateElementRDTV2`), Batch `Batch<X>UpdateRDTV2`, Get `<X>ElementRDTV2`.

Types not in the expected list but present: INNER_COLUMN, COLUMN, SECTION, REPEATER, REPEATER_ITEM, ADVANCED_GRID, HEADER, HAMBURGER_MENU, FOOTER (containers), PRODUCT_CUSTOMIZATIONS, PRODUCT_GALLERY, PRODUCT_PRICE, PRODUCT_PRICE_OPTIONS. Expected but NOT present: none missing (every name in the expected list exists; "PRODUCT_*" = the four above).

## 3. Insert vs Update vs Batch vs Get: envelope differences (identical for every type except as noted)

`props` (both `data` and `style`) is the SAME schema in Insert, Update, Batch and Get for every type (verified by rendering and diffing every type's props tree across the four documents: zero differences). All differences are in the top-level envelope:

| Property | Insert | Update (PUT) | Batch item | Get |
|---|---|---|---|---|
| `element_type` | required (only required field) | required | required | required |
| `element_id` | absent (server assigns) | absent (path param) | **required**, string, minLength 1 | present (string) |
| `parent_id` (string) | present | **absent** | absent | present |
| `next_sibling_id` (string) | present | **absent** | absent | present |
| `name` (string) | present | present | present | present |
| `custom_class_names` (string[]) | present | present | present | present |
| `client_locked` (boolean) | "true inserts the element locked for clients, as a copy of a locked element is. Only the site's team can lock: a client's request that locks any element is refused with error_code AccessForbidden before anything is inserted. Omit, or false, to insert it unlocked." | "Locks (true) or unlocks (false) the element for clients. Only the site's team can change it: a client that sends a different value is refused with error_code AccessForbidden, and the current value is accepted. Omit to leave the lock unchanged." | same as Update | read: "True when the site's team locked this element for clients: clients can't edit, move or delete it or anything inside it. On the header, footer and hamburger menu, the lock covers that whole area, on every page." |
| `children` (array) | **only on SECTION** (items = `InsertElementSchema`): "Nested child elements to insert together with this element in a single request. Enables inserting an entire element hierarchy (e.g. a section with its columns and widgets) in one call." No other Insert schema (COLUMN, INNER_COLUMN, FORM_ELEMENT, FORM_STEP, REPEATER, ADVANCED_*...) declares `children` | absent | absent | present on containers (SECTION, COLUMN, INNER_COLUMN, ADVANCED_GRID, ADVANCED_ACCORDION(_ITEM), ADVANCED_TABS(_ITEM), REPEATER(_ITEM), FORM_ELEMENT, FORM_STEP, FORM_BUTTONS_CONTAINER, HEADER, FOOTER, HAMBURGER_MENU) |
| `anchor_id`, `element_source_id` | absent | absent | absent | present (string, no description) |
| `connected_data` | see table 4 | see table 4 | same as Update | see table 4 |

Update/PUT therefore cannot reparent or reorder (no `parent_id`/`next_sibling_id`), despite the summary "Updates an element's position or data". Moving is a separate endpoint (`page-elements-v2-move-page-element`, not covered here). Whether PUT is a merge or replace is not stated in the schema (several fields say "Absent keeps the stored value"; `CUSTOM_WIDGET.widget_config` says sending it replaces the whole config).

## 4. connected_data availability per type

Schema name per variant (`none` = property absent in that schema). Shape of each binding is in section 8.

| Type | Insert | Update / Batch / Get |
|---|---|---|
| ACCORDION | AccordionWidgetBinding | same |
| ADVANCED_ACCORDION | **none** | AdvancedAccordionElementBinding |
| ADVANCED_ACCORDION_ITEM | AdvancedAccordionItemBinding | same |
| ADVANCED_TABS | **none** | AdvancedTabsElementBinding |
| ADVANCED_TABS_ITEM | AdvancedTabsItemBinding | same |
| BUTTON | ButtonWidgetBinding | same |
| CLICK_TO_CALL | ClickToCallWidgetBinding | same |
| COLUMN | ColumnElementBinding | same |
| EMAIL | EmailWidgetBinding | same |
| FORM_BUTTONS_CONTAINER | FormButtonsContainerElementBinding | same |
| FORM_ELEMENT | FormElementBinding | same |
| FORM_STEP | FormStepElementBinding | same |
| ICON | IconWidgetBinding | same |
| IMAGE | ImageWidgetBinding | same |
| INNER_COLUMN | InnerColumnElementBinding | same |
| MAP | MapWidgetBinding | same |
| MEDIA_SLIDER | MediaSliderWidgetBinding | same |
| PARAGRAPH | ParagraphWidgetBinding | same |
| PHOTO_GALLERY | PhotoGalleryWidgetBinding | same |
| REPEATER | RepeaterElementBinding | same |
| REPEATER_ITEM | RepeaterItemBinding | same |
| SECTION | SectionElementBinding | same |
| SHAPE | ShapeWidgetBinding | same |
| SOCIAL_ICONS | SocialIconsWidgetBinding | same |
| VIDEO | VideoWidgetBinding | same |
| ADD_TO_CART, ADVANCED_GRID, BLOG_LIST, BLOG_SEARCH, BOOKING, CART, CHOICE, COLLECTION_SEARCH, CUSTOM_WIDGET, DATE_INPUT, DIVIDER, DROPDOWN, FILE_UPLOAD, FILTER_SORT, FOOTER, FORM_BUTTON, HAMBURGER_BUTTON, HAMBURGER_MENU, HEADER, HTML, NAVIGATION, OPTIONS_VARIATIONS, OPT_IN, PRODUCT_CUSTOMIZATIONS, PRODUCT_GALLERY, PRODUCT_PRICE, PRODUCT_PRICE_OPTIONS, SPACER, TABLE, TEXT_INPUT, UNKNOWN | none | none |

Note: SECTION/COLUMN/INNER_COLUMN/REPEATER_ITEM/FORM_* bindings only bind container `style.background`; the true data-binding widgets are PARAGRAPH, BUTTON, IMAGE, ICON, CLICK_TO_CALL, EMAIL, MAP, VIDEO, SOCIAL_ICONS, SHAPE, ACCORDION, PHOTO_GALLERY, MEDIA_SLIDER plus REPEATER/ADVANCED_TABS/ADVANCED_ACCORDION (`repeat`).

## 5. Shared concepts

### 5.1 Link object (`Link`, used by BUTTON, IMAGE, ICON, TABLE cells, PHOTO_GALLERY images + button)

Fields: `type` (string, NO enum in schema; case-insensitive on input, upper-case on read), `href` (string), `target` (string), `rel` (string). No field is marked required. Full descriptions (verbatim):

- Object: "A link: a type and an href whose format depends on the type. target applies to URL links and to FILE links (_blank only); rel applies to URL links only"
- `type`: "Link type, in any case; reads return it in upper case. One of PAGE, POPUP, CLOSE_POPUP, ANCHOR, DYNAMIC_PAGE, URL, EMAIL, CALL, FILE, BACK_TO_TOP, SCROLL_TO_BOTTOM, BLOG_POST, NATIVE_STORE_DYNAMIC_PAGE, NATIVE_STORE_ADD_TO_CART, PRODUCT (a link to the site's Ecwid store), MEMBERSHIP_CHECKOUT. BACK_TO_TOP and SCROLL_TO_BOTTOM are for BUTTON and ICON only, MEMBERSHIP_CHECKOUT for BUTTON only. Optional when the href names one type: 'mailto:' is EMAIL, 'tel:' is CALL, the URL of a file uploaded to the site is FILE, another web address is URL, '#id' and '/path#id' are ANCHOR, a store or membership marker is its type, and '/path' is the page, popup, blog post or dynamic page item it names. Required for '#'."
- `target`: "Where the link opens: _self (the default) or _blank. URL links only; a FILE link always opens in a new tab and accepts only _blank."
- `rel`: "Space-separated rel tokens from nofollow, ugc and sponsored. URL links only."
- `href`: "Link destination, in the format of its type. PAGE and POPUP: '/path' ('/' for the home page). ANCHOR: '#anchor-id' on the same page, or '/path#anchor-id' and '/post-slug#anchor-id'; every page has '#dm' (top) and '#scroll_to_bottom' (bottom). DYNAMIC_PAGE: '/dynamic-page/item-slug'. BLOG_POST: '/post-slug' of a published post. URL: 'https://...', 'http://...' or 'ftp://...' with a public host name. EMAIL: 'mailto:' and one address. CALL: 'tel:' and a phone number such as +14155550132 or (415) 555-0132. FILE: the URL of a file uploaded to the site. CLOSE_POPUP (inside a popup only), BACK_TO_TOP and SCROLL_TO_BOTTOM: '#'. NATIVE_STORE_DYNAMIC_PAGE: '#dm-store-page:product:<product id>' or '#dm-store-page:category:<category id>'. NATIVE_STORE_ADD_TO_CART: '#dm-add-to-cart:<product id>'. PRODUCT: '#dm-ecwid:product:<product id>', '#dm-ecwid:category:<category id>', '#dm-ecwid:cart' or '#dm-ecwid:account'. MEMBERSHIP_CHECKOUT: '#dm-membership:<plan id>'. The page, post, item or plan must exist; an anchor need not exist yet, as it is often added in the same or a later request. Reads return the same format, and a link sent back exactly as read is kept as it is."

Type -> href quick table (from the text above):

| type | href format | target/rel |
|---|---|---|
| PAGE | `/path` (`/` = home) | - |
| POPUP | `/path` of the popup | - |
| CLOSE_POPUP | `#` (inside a popup only; `type` required for `#`) | - |
| ANCHOR | `#anchor-id`, `/path#anchor-id`, `/post-slug#anchor-id`; built-ins `#dm` (top), `#scroll_to_bottom` | - |
| DYNAMIC_PAGE | `/dynamic-page/item-slug` | - |
| BLOG_POST | `/post-slug` (published post) | - |
| URL | `https://...`, `http://...`, `ftp://...` with public host | `target` `_self` (default) or `_blank`; `rel` tokens `nofollow`, `ugc`, `sponsored` |
| EMAIL | `mailto:address` (one address) | - |
| CALL | `tel:+14155550132` or `tel:(415) 555-0132` | - |
| FILE | URL of a file uploaded to the site | only `_blank` accepted (always new tab) |
| BACK_TO_TOP, SCROLL_TO_BOTTOM | `#` (BUTTON and ICON only) | - |
| NATIVE_STORE_DYNAMIC_PAGE | `#dm-store-page:product:<id>` or `#dm-store-page:category:<id>` | - |
| NATIVE_STORE_ADD_TO_CART | `#dm-add-to-cart:<product id>` | - |
| PRODUCT (Ecwid) | `#dm-ecwid:product:<id>`, `#dm-ecwid:category:<id>`, `#dm-ecwid:cart`, `#dm-ecwid:account` | - |
| MEMBERSHIP_CHECKOUT | `#dm-membership:<plan id>` (BUTTON only) | - |

Other link-like objects that are NOT `Link` (no descriptions, plain strings): ACCORDION item `link` (`AccordionWidgetProps_LinkData`: anchor, href, target, type), MEDIA_SLIDER slide `link` (`MediaSliderWidgetProps_LinkData`: anchor, href, target, type), SHAPE `data.link` (`ShapeWidgetProps_Link`: file, href, popup_target, raw_url, rel, target, type, value; href/rel/target/type carry the same descriptions as `Link`), NAVIGATION `custom_links[]` (type enum + value, section 7 NAVIGATION). Whether these accept the same type/href grammar is not stated: "not found".

### 5.2 Image / src semantics

- IMAGE `data.src`: plain `string`, no description, no format, no enum: URL format/hosting rules "not found". `data.alt`: string. `data.image_dimensions` (`width*`, `height*`, int32, minimum 1): "Intrinsic pixel size of the image file at src (the browser naturalWidth x naturalHeight), stored as the img width/height attributes. This is not the rendered size of the element; set that with style.size." Rendered size: `style.size` (`Styles_Size`, strings e.g. "300px" - unit grammar "not found").
- Other image fields are all plain strings without description: ACCORDION `items_data[].media.img_src`, MEDIA_SLIDER `slides_data[].media.img_src`, PHOTO_GALLERY `images[].src`, VIDEO `poster`, BUTTON `style.icon.url`, ICON `data.icon`, SHAPE `style.image.url`, background `image.url`.
- Background slideshow: `slides` "List of image URLs for the slideshow. At least 2 images are required for the slideshow to activate." (minItems 2); `speed` int default 2, range 2-20 ("Interval between slides in seconds (2-20)"); `transition` enum `fade|slideLeft|slideRight|slideTop|slideBottom`, default `fade`.
- `skip_replace` (PARAGRAPH, ICON): string `"true"`: "true when the text is marked "Don't replace with AI" in template editing: populating the template keeps this text, and design changes still apply."
- Image binding: `connected_data.data.src` = `ImageBinding` (section 8).
- Upload of image binary / site asset URL handling: not in these four documents ("not found").

### 5.3 Style string conventions

All dimension/spacing/color values are plain `string` (no pattern/enum) except where an enum is shown: "not found" for unit/colour grammar. Descriptions that exist: `box_shadow` "as in CSS box-shadow", `border-color` "one to four colors, as in CSS border-color", `border_radius` "in px or % - one to four values, as in CSS border-radius", font sizes "in px; tablet and mobile scale from it" (BOOKING). `hover_effect`: "Hover effect the element performs on pointer hover (desktop and tablet - hover has no per-breakpoint overrides). Null when no effect is set; omit or send null to clear."

Breakpoints: `style.breakpoint_overrides` has slots `desktop` (always `{hidden}` = `Styles_BaseBreakpointProps`: "hidden: true = hidden on this breakpoint; false or absent = visible."), `tablet`, `mobile` (mobile additionally allows `animation`). Key lists per type are shown in section 7.

## 6. Shared sub-schemas (expanded once; referenced as `-> see shared <Name>` below)

```

Animation <Animation> : object // Animation for one breakpoint. Fields valid for each trigger differ: entrance uses duration_ms/delay_ms; viewport uses reverse/viewport_thresholds. Use type 'none' to clear this breakpoint's animation.
  delay_ms : integer format="int32" // Delay in milliseconds (0-10000). entrance trigger only.
  direction : string enum=["in-place", "right", "left", "up", "down", "topRight", "topLeft", "bottomRight", "bottomLeft", "X", "Y"] // Direction/axis for the preset. Allowed values depend on type.
  duration_ms : integer format="int32" // Duration in milliseconds (50-10000). entrance trigger only.
  intensity : integer format="int32" // Intensity 1-100.
  reverse : boolean // Play in reverse when scrolling away. viewport trigger only.
  trigger : string enum=["entrance", "viewport"] // When the animation runs. 'entrance': plays once when the element first appears - on load, or the first time it scrolls into view - timed by duration_ms/delay_ms. 'viewport': scroll-linked - driven by the element's position as the page scrolls, and can play in reverse as it scrolls back out (reverse), with viewport_thresholds setting how far into the viewport it triggers.
  type : string enum=["none", "fadeInCombo", "slideInCombo", "bounceInCombo", "rotateInCombo", "rollInCombo", "zoomInCombo", "flipInCombo", "flash", "pulse", "rubberBand", "shake", "swing", "tada", "wobble"] // The animation effect the element performs - its visual motion (e.g. slide-in, fade-in, zoom-in, flip, pulse, shake). Directional effects pair with 'direction'; the rest play in place. Use 'none' to clear this breakpoint's animation.
  viewport_thresholds : object -> see shared <Animation_ViewportThresholds>
Animation_ViewportThresholds <Animation_ViewportThresholds> : object // Viewport thresholds (0-100). viewport trigger only.
  bottom : integer format="int32"
  top : integer format="int32"
BackgroundImage <BackgroundImage> : object
  display_mode : string enum=["COVER", "CONTAIN", "TILE", "NO_REPEAT"]
  position : string enum=["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
  url : string
BackgroundOverlay <BackgroundOverlay> : object
  color : string
  opacity : number minimum=0 maximum=1 format="double"
CommonInnerColumnStyleProps <CommonInnerColumnStyleProps> : object
  align_content : string enum=["flex-start", "center", "flex-end", "stretch"]
  align_items : string enum=["flex-start", "center", "flex-end", "stretch"]
  alignment : string enum=["LEFT", "CENTER", "RIGHT", "STRETCH"]
  animation : object -> see shared <Animation>
  background : object -> see shared <Styles_ContainerBackground>
  border : object -> see shared <Styles_ContainerBorder>
  box_shadow : string
  breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_content,align_items,alignment,animation,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing} tablet:{align_content,align_items,alignment,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing}
  column_gap : string
  flex : string
  flex_direction : string enum=["row", "column"]
  flex_wrap : string enum=["nowrap", "wrap"]
  hover_effect : string enum=["zoomout", "shrink", "move-top", "move-bottom", "move-left", "move-right", "rotate", "opacity", "grayscale", "shadow"] // Hover effect the element performs on pointer hover (desktop and tablet - hover has no per-breakpoint overrides). Null when no effect is set; omit or send null to clear.
  justify_content : string enum=["flex-start", "center", "flex-end", "space-between", "space-around"]
  row_gap : string
  size : object -> see shared <Styles_Size>
  spacing : object -> see shared <Styles_ContainerSpacing>
ContainerImageBackground <ContainerImageBackground> : object
  attachment : string enum=["DEFAULT", "FIXED", "PARALLAX"] // Scroll behaviour of a container background image
  display_mode : string enum=["COVER", "CONTAIN", "TILE", "NO_REPEAT"]
  position : string enum=["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
  url : string
Link <Link> : object // A link: a type and an href whose format depends on the type. target applies to URL links and to FILE links (_blank only); rel applies to URL links only
  href : string // Link destination, in the format of its type. PAGE and POPUP: '/path' ('/' for the home page). ANCHOR: '#anchor-id' on the same page, or '/path#anchor-id' and '/post-slug#anchor-id'; every page has '#dm' (top) and '#scroll_to_bottom' (bottom). DYNAMIC_PAGE: '/dynamic-page/item-slug'. BLOG_POST: '/post-slug' of a published post. URL: 'https://...', 'http://...' or 'ftp://...' with a public host name. EMAIL: 'mailto:' and one address. CALL: 'tel:' and a phone number such as +14155550132 or (415) 555-0132. FILE: the URL of a file uploaded to the site. CLOSE_POPUP (inside a popup only), BACK_TO_TOP and SCROLL_TO_BOTTOM: '#'. NATIVE_STORE_DYNAMIC_PAGE: '#dm-store-page:product:<product id>' or '#dm-store-page:category:<category id>'. NATIVE_STORE_ADD_TO_CART: '#dm-add-to-cart:<product id>'. PRODUCT: '#dm-ecwid:product:<product id>', '#dm-ecwid:category:<category id>', '#dm-ecwid:cart' or '#dm-ecwid:account'. MEMBERSHIP_CHECKOUT: '#dm-membership:<plan id>'. The page, post, item or plan must exist; an anchor need not exist yet, as it is often added in the same or a later request. Reads return the same format, and a link sent back exactly as read is kept as it is.
  rel : string // Space-separated rel tokens from nofollow, ugc and sponsored. URL links only.
  target : string // Where the link opens: _self (the default) or _blank. URL links only; a FILE link always opens in a new tab and accepts only _blank.
  type : string // Link type, in any case; reads return it in upper case. One of PAGE, POPUP, CLOSE_POPUP, ANCHOR, DYNAMIC_PAGE, URL, EMAIL, CALL, FILE, BACK_TO_TOP, SCROLL_TO_BOTTOM, BLOG_POST, NATIVE_STORE_DYNAMIC_PAGE, NATIVE_STORE_ADD_TO_CART, PRODUCT (a link to the site's Ecwid store), MEMBERSHIP_CHECKOUT. BACK_TO_TOP and SCROLL_TO_BOTTOM are for BUTTON and ICON only, MEMBERSHIP_CHECKOUT for BUTTON only. Optional when the href names one type: 'mailto:' is EMAIL, 'tel:' is CALL, the URL of a file uploaded to the site is FILE, another web address is URL, '#id' and '/path#id' are ANCHOR, a store or membership marker is its type, and '/path' is the page, popup, blog post or dynamic page item it names. Required for '#'.
Styles_Background <Styles_Background> : object // Background properties for elements
  color : string
  gradient : string
  image : object -> see shared <BackgroundImage>
Styles_BackgroundSlideshow <Styles_BackgroundSlideshow> : object // Background slideshow properties for container elements
  slides* : array minItems=2 maxItems=2147483647 // List of image URLs for the slideshow. At least 2 images are required for the slideshow to activate.
    [items] : string
  speed : integer default=2 minimum=2 maximum=20 format="int32" // Interval between slides in seconds (2-20)
  transition : string enum=["fade", "slideLeft", "slideRight", "slideTop", "slideBottom"] default="fade" // Transition effect for background slideshow
Styles_BaseBreakpointProps <Styles_BaseBreakpointProps> : object // Base for breakpoint-override slots; carries per-breakpoint visibility. hidden: true = hidden on this breakpoint; false or absent = visible.
  hidden : boolean
Styles_BasicTextProperties <Styles_BasicTextProperties> : object // Text properties for elements
  color : string
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
Styles_Border <Styles_Border> : object // Border properties for elements
  color : string
  radius : string
  width : string
Styles_BoxProperties <Styles_BoxProperties> : object // Box appearance
  background_color : string // Background color
  border : object -> see shared <Styles_ContainerBorder>
Styles_CommonBreakpointProps <Styles_CommonBreakpointProps> : object // Common responsive style overrides (alignment, size, spacing)
  alignment : string enum=["LEFT", "CENTER", "RIGHT", "STRETCH"]
  flex : string
  hidden : boolean
  size : object -> see shared <Styles_Size>
  spacing : object -> see shared <Styles_Spacing>
Styles_CommonMobileBreakpointProps <Styles_CommonMobileBreakpointProps> : object
  alignment : string enum=["LEFT", "CENTER", "RIGHT", "STRETCH"]
  animation : object -> see shared <Animation>
  flex : string
  hidden : boolean
  size : object -> see shared <Styles_Size>
  spacing : object -> see shared <Styles_Spacing>
Styles_ContainerBackground <Styles_ContainerBackground> : object // Container background properties
  color : string
  gradient : string
  image : object -> see shared <ContainerImageBackground>
  overlay : object -> see shared <BackgroundOverlay>
  slideshow : object -> see shared <Styles_BackgroundSlideshow>
  video : object -> see shared <VideoBackground>
Styles_ContainerBorder <Styles_ContainerBorder> : object // Border properties for elements
  color : string
  radius : string
  width : string
Styles_ContainerSpacing <Styles_ContainerSpacing> : object // Container spacing properties
  margin_bottom : string
  margin_left : string
  margin_right : string
  margin_top : string
  padding_bottom : string
  padding_left : string
  padding_right : string
  padding_top : string
Styles_Size <Styles_Size> : object // Size properties for elements
  height : string
  max_height : string
  max_width : string
  min_height : string
  min_width : string
  width : string
Styles_Spacing <Styles_Spacing> : object // Spacing properties for elements
  margin_bottom : string
  margin_left : string
  margin_right : string
  margin_top : string
  padding_bottom : string
  padding_left : string
  padding_right : string
  padding_top : string
VideoBackground <VideoBackground> : object
  disable_loop : boolean
  enabled_on_mobile : boolean
  thumbnail : string
  url : string
```

### 6.1 Common style keys (rendered identically in >= 6 element types; per-type sections only list the key name as `(common)`)

```
[47 types] alignment : string enum=["LEFT", "CENTER", "RIGHT", "STRETCH"]
[51 types] animation : object -> see shared <Animation>
[26 types] breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,flex,hidden,size,spacing} tablet:{alignment,flex,hidden,size,spacing}
[48 types] flex : string
[41 types] size : object -> see shared <Styles_Size>
[38 types] spacing : object -> see shared <Styles_Spacing>
[12 types] background : object -> see shared <Styles_Background>
[16 types] border : object -> see shared <Styles_ContainerBorder>
[20 types] box_shadow : string
[9 types] align_content : string enum=["flex-start", "center", "flex-end", "stretch"]
[11 types] align_items : string enum=["flex-start", "center", "flex-end", "stretch"]
[10 types] column_gap : string
[11 types] flex_direction : string enum=["row", "column"]
[10 types] flex_wrap : string enum=["nowrap", "wrap"]
[16 types] hover_effect : string enum=["zoomout", "shrink", "move-top", "move-bottom", "move-left", "move-right", "rotate", "opacity", "grayscale", "shadow"] // Hover effect the element performs on pointer hover (desktop and tablet - hover has no per-breakpoint overrides). Null when no effect is set; omit or send null to clear.
[11 types] justify_content : string enum=["flex-start", "center", "flex-end", "space-between", "space-around"]
[10 types] row_gap : string
```

## 7. Per-element-type reference

Tree legend: `name*` = required by schema; `<Ref>` = OpenAPI schema name; `// text` = schema description verbatim; `enum=[...]` exact case-sensitive; `breakpoint_overrides` shown as key names only (each breakpoint slot repeats a subset of the style keys; `desktop` slot is always `{hidden}`).

### ACCORDION

- Get/Base schema: `AccordionWidgetElementRDTV2`; schema title: Accordion widget; schema description: not found
- Insert schema: `AccordionWidgetInsertElementRDTV2`; Update (PUT single): `AccordionWidgetUpdateElementRDTV2`; Batch update: `BatchAccordionWidgetUpdateRDTV2`
- connected_data: Insert=`AccordionWidgetBinding`, Update=`AccordionWidgetBinding`, Batch=`AccordionWidgetBinding`, Get=`AccordionWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<AccordionWidgetProps_Data>` - Data properties for ACCORDION widget
```
add_schema_markup : boolean
close_others : boolean
first_expanded : boolean
items_data : array
  [items] <AccordionWidgetProps_AccordionItemData> : object // Item data for ACCORDION widget
    button <AccordionWidgetProps_ButtonData> : object // Button data for ACCORDION widget
      text : string
    desc : string
    icon_element : string
    link <AccordionWidgetProps_LinkData> : object // Link data for ACCORDION widget
      anchor : string
      href : string
      target : string
      type : string
    media <AccordionWidgetProps_MediaData> : object // Media data for ACCORDION widget
      alt : string
      img_src : string
      type : string enum=["IMAGE", "VIDEO"]
      vid_src : string
    show_button : boolean
    show_media : boolean
    title : string
```

**props.style** `<AccordionWidgetProps_Style>` - Style properties for ACCORDION widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
button <AccordionWidgetProps_ButtonStyles> : object // Button styles for ACCORDION widget
  background <AccordionWidgetProps_ButtonBackground> : object // Button background for ACCORDION widget
    color : string
  border <AccordionWidgetProps_Border> : object // Border for ACCORDION widget parts
    bottom_color : string
    bottom_left_radius : string
    bottom_right_radius : string
    bottom_width : string
    left_color : string
    left_width : string
    right_color : string
    right_width : string
    style : string
    top_color : string
    top_left_radius : string
    top_right_radius : string
    top_width : string
  box_shadow : string
  hover <AccordionWidgetProps_ButtonHover> : object // Button hover for ACCORDION widget
    background <AccordionWidgetProps_ButtonBackground> : object // Button background for ACCORDION widget
      color : string
    border <AccordionWidgetProps_ButtonBorderHover> : object // Button border hover for ACCORDION widget
      color : string
    text <AccordionWidgetProps_ButtonTextHover> : object // Button text hover for ACCORDION widget
      color : string
      font_style : string
      font_weight : string
      text_decoration : string
  size <AccordionWidgetProps_ButtonSize> : object // Button size for ACCORDION widget
    height : string
    width : string
  text <AccordionWidgetProps_ButtonTextStyles> : object // Button text styles for ACCORDION widget
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_size : string
    font_style : string
    font_weight : string
    text_align : string enum=["left", "center", "right"]
    text_decoration : string
container <AccordionWidgetProps_ContainerStyles> : object // Container styles for ACCORDION widget
  gap : string
description <AccordionWidgetProps_DescriptionStyles> : object // Description styles for ACCORDION widget
  color : string
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
item <AccordionWidgetProps_ItemStyles> : object // Item styles for ACCORDION widget
  arrow_wrapper <AccordionWidgetProps_ItemArrowWrapperStyles> : object // Item arrow wrapper styles for ACCORDION widget
    background <AccordionWidgetProps_ItemDescription> : object // Description background for ACCORDION widget
      color : string
      display_mode : string enum=["COVER", "CONTAIN", "TILE", "NO_REPEAT"]
      position : string enum=["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
      url : string
    border <AccordionWidgetProps_ItemArrowWrapperBorder> : object // Item arrow wrapper border for ACCORDION widget
      bottom_left_radius : string
      bottom_right_radius : string
      top_left_radius : string
      top_right_radius : string
    color : string
    size <AccordionWidgetProps_AccordionSize> : object // Size properties for ACCORDION widget
      width : string
    spacing <AccordionWidgetProps_AccordionSpacing> : object // Spacing properties for ACCORDION widget
      padding : string
  description <AccordionWidgetProps_ItemDescriptionStyles> : object // Item description styles for ACCORDION widget
    background <AccordionWidgetProps_ItemDescription> : object // Description background for ACCORDION widget
      color : string
      display_mode : string enum=["COVER", "CONTAIN", "TILE", "NO_REPEAT"]
      position : string enum=["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
      url : string
    border <AccordionWidgetProps_ItemDescriptionBorder> : object // Item description border for ACCORDION widget
      bottom_color : string
      bottom_width : string
      left_color : string
      left_width : string
      right_color : string
      right_width : string
      style : string
      top_color : string
      top_width : string
    spacing <AccordionWidgetProps_AccordionSpacing> : object // Spacing properties for ACCORDION widget
      padding : string
  title <AccordionWidgetProps_ItemTitleStyles> : object // Item title styles for ACCORDION widget
    color : string
    font_family : string
    font_size : string
    font_style : string
    font_weight : string
    gap : string
    text_align : string enum=["left", "center", "right"]
    text_decoration : string
  title_icon <AccordionWidgetProps_ItemTitleIconStyles> : object // Item title icon styles for ACCORDION widget
    background <AccordionWidgetProps_ItemDescription> : object // Description background for ACCORDION widget
      color : string
      display_mode : string enum=["COVER", "CONTAIN", "TILE", "NO_REPEAT"]
      position : string enum=["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
      url : string
    border <AccordionWidgetProps_ItemTitleIconBorder> : object // Item title icon border for ACCORDION widget
      radius : string
    color : string
    spacing <AccordionWidgetProps_AccordionSpacing> : object // Spacing properties for ACCORDION widget
      padding : string
    width : string
  title_wrapper <AccordionWidgetProps_ItemTitleWrapperStyles> : object // Item title wrapper styles for ACCORDION widget
    background <AccordionWidgetProps_ItemDescription> : object // Description background for ACCORDION widget
      color : string
      display_mode : string enum=["COVER", "CONTAIN", "TILE", "NO_REPEAT"]
      position : string enum=["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
      url : string
    border <AccordionWidgetProps_ItemDescriptionBorder> : object // Item description border for ACCORDION widget
      bottom_color : string
      bottom_width : string
      left_color : string
      left_width : string
      right_color : string
      right_width : string
      style : string
      top_color : string
      top_width : string
    spacing <AccordionWidgetProps_AccordionSpacing> : object // Spacing properties for ACCORDION widget
      padding : string
layout : string enum=["LAYOUT_1", "LAYOUT_2", "LAYOUT_3", "LAYOUT_4", "LAYOUT_5"]
media <AccordionWidgetProps_MediaStyles> : object // Media styles for ACCORDION widget
  border <AccordionWidgetProps_Border> : object // Border for ACCORDION widget parts
    bottom_color : string
    bottom_left_radius : string
    bottom_right_radius : string
    bottom_width : string
    left_color : string
    left_width : string
    right_color : string
    right_width : string
    style : string
    top_color : string
    top_left_radius : string
    top_right_radius : string
    top_width : string
  width : string
title_tag : string enum=["h1", "h2", "h3", "h4", "h5", "h6"]
```

### ADD_TO_CART

- Get/Base schema: `AddToCartWidgetElementRDTV2`; schema title: not found; schema description: not found
- Insert schema: `AddToCartWidgetInsertElementRDTV2`; Update (PUT single): `AddToCartWidgetUpdateElementRDTV2`; Batch update: `BatchAddToCartWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<AddToCartWidgetProps_Data>` - Data properties for ADD_TO_CART widget
```
disabled_text : string // Text on the button when the product is out of stock
text : string // Text on the button. A selected subscription plan shows a localized Subscribe label instead
```

**props.style** `<AddToCartWidgetProps_Style>` - Style properties for ADD_TO_CART widget
Common style keys present: `alignment, animation, border, breakpoint_overrides, flex, size, spacing`
```
background <AddToCartWidgetProps_ButtonBackground> : object // Button background
  color : string // Background color
box_shadow : string // Box shadow of the button, as in CSS box-shadow
button_style : string enum=["PRIMARY", "SECONDARY"] // The site's global button style the button is based on
disabled <AddToCartWidgetProps_ButtonDisabled> : object // Button appearance when out of stock
  background <AddToCartWidgetProps_ButtonBackground> : object // Button background
    color : string // Background color
  border <AddToCartWidgetProps_ButtonBorderColor> : object // Button border color
    color : string // Border color - one to four colors, as in CSS border-color
hover <AddToCartWidgetProps_ButtonHover> : object // Button appearance on hover
  background <AddToCartWidgetProps_ButtonBackground> : object // Button background
    color : string // Background color
  border <AddToCartWidgetProps_ButtonBorderColor> : object // Button border color
    color : string // Border color - one to four colors, as in CSS border-color
  text <AddToCartWidgetProps_ButtonTextHover> : object // Button text appearance on hover
    color : string // Text color
    font_style : string // Font style
    font_weight : string // Font weight
    text_decoration : string // Text decoration
text : object -> see shared <Styles_BasicTextProperties>
```

### ADVANCED_ACCORDION

- Get/Base schema: `AdvancedAccordionElementRDTV2`; schema title: Advanced accordion; schema description: not found
- Insert schema: `AdvancedAccordionInsertElementRDTV2`; Update (PUT single): `AdvancedAccordionUpdateElementRDTV2`; Batch update: `BatchAdvancedAccordionUpdateRDTV2`
- connected_data: Insert=`none`, Update=`AdvancedAccordionElementBinding`, Batch=`AdvancedAccordionElementBinding`, Get=`AdvancedAccordionElementBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<AdvancedAccordionProps_Data>` - Data properties for ADVANCED_ACCORDION container
```
expand_first_by_default : boolean
expand_one_at_atime : boolean
```

**props.style** `<AdvancedAccordionProps_Style>` - Style properties for ADVANCED_ACCORDION container
Common style keys present: `animation`
```
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,hidden,size,spacing} tablet:{alignment,hidden,size,spacing}
frame <FrameStyles> : object
  alignment : string enum=["LEFT", "CENTER", "RIGHT", "STRETCH"]
  background : object -> see shared <Styles_ContainerBackground>
  border : object -> see shared <Styles_ContainerBorder>
  box_shadow : string
  direction : string enum=["ltr", "rtl"]
  size <AdvancedContainerSize> : object
    min_height : string
    width : string
  spacing : object -> see shared <Styles_ContainerSpacing>
header_styles <HeaderStyles> : object
  border <Border> : object
    color : string
    width : string
  color : string
  image : object -> see shared <ContainerImageBackground>
title <ItemTitleStyles> : object
  color : string
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  tag : string enum=["h1", "h2", "h3", "h4", "h5", "h6"]
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
toggle_icon <ToggleIcon> : object
  color : string
  height : string
  width : string
```

### ADVANCED_ACCORDION_ITEM

- Get/Base schema: `AdvancedAccordionItemElementRDTV2`; schema title: Advanced accordion item; schema description: not found
- Insert schema: `AdvancedAccordionItemInsertElementRDTV2`; Update (PUT single): `AdvancedAccordionItemUpdateElementRDTV2`; Batch update: `BatchAdvancedAccordionItemUpdateRDTV2`
- connected_data: Insert=`AdvancedAccordionItemBinding`, Update=`AdvancedAccordionItemBinding`, Batch=`AdvancedAccordionItemBinding`, Get=`AdvancedAccordionItemBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<AdvancedAccordionItemProps_Data>` - Data properties for ADVANCED_ACCORDION_ITEM element
```
title : string // Title for the accordion item
```

**props.style** `<CommonInnerColumnStyleProps>` 
Common style keys present: `align_content, align_items, alignment, animation, border, box_shadow, column_gap, flex, flex_direction, flex_wrap, hover_effect, justify_content, row_gap, size`
```
background : object -> see shared <Styles_ContainerBackground>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_content,align_items,alignment,animation,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing} tablet:{align_content,align_items,alignment,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing}
spacing : object -> see shared <Styles_ContainerSpacing>
```

### ADVANCED_GRID

- Get/Base schema: `AdvancedGridElementRDTV2`; schema title: Advanced grid; schema description: not found
- Insert schema: NONE (not insertable); Update (PUT single): `AdvancedGridUpdateElementRDTV2`; Batch update: `BatchAdvancedGridUpdateRDTV2`
- connected_data: Insert=`-`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<AdvancedGridElementProps_Data>` - Data properties for ADVANCED_GRID element
(empty object - no data fields)

**props.style** `<AdvancedGridElementProps_Style>` - Style properties for ADVANCED_GRID element
Common style keys present: `align_items, animation, background, border, flex_direction, hover_effect, justify_content, size`
```
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_items,animation,flex_direction,hidden,justify_content,size,spacing} tablet:{align_items,flex_direction,hidden,justify_content,size,spacing}
spacing : object -> see shared <Styles_ContainerSpacing>
```

### ADVANCED_TABS

- Get/Base schema: `AdvancedTabsElementRDTV2`; schema title: Advanced tabs; schema description: not found
- Insert schema: `AdvancedTabsInsertElementRDTV2`; Update (PUT single): `AdvancedTabsUpdateElementRDTV2`; Batch update: `BatchAdvancedTabsUpdateRDTV2`
- connected_data: Insert=`none`, Update=`AdvancedTabsElementBinding`, Batch=`AdvancedTabsElementBinding`, Get=`AdvancedTabsElementBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<AdvancedTabsProps_Data>` - Data properties for ADVANCED_TABS container
(empty object - no data fields)

**props.style** `<AdvancedContainerStyle>` 
Common style keys present: `animation`
```
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,hidden,size,spacing} tablet:{alignment,hidden,size,spacing}
frame <FrameStyles> : object
  alignment : string enum=["LEFT", "CENTER", "RIGHT", "STRETCH"]
  background : object -> see shared <Styles_ContainerBackground>
  border : object -> see shared <Styles_ContainerBorder>
  box_shadow : string
  direction : string enum=["ltr", "rtl"]
  size <AdvancedContainerSize> : object
    min_height : string
    width : string
  spacing : object -> see shared <Styles_ContainerSpacing>
title <ItemTitleStyles> : object
  color : string
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  tag : string enum=["h1", "h2", "h3", "h4", "h5", "h6"]
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
```

### ADVANCED_TABS_ITEM

- Get/Base schema: `AdvancedTabsItemElementRDTV2`; schema title: Advanced tabs item; schema description: not found
- Insert schema: `AdvancedTabsItemInsertElementRDTV2`; Update (PUT single): `AdvancedTabsItemUpdateElementRDTV2`; Batch update: `BatchAdvancedTabsItemUpdateRDTV2`
- connected_data: Insert=`AdvancedTabsItemBinding`, Update=`AdvancedTabsItemBinding`, Batch=`AdvancedTabsItemBinding`, Get=`AdvancedTabsItemBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<AdvancedTabsItemProps_Data>` - Data properties for ADVANCED_TABS_ITEM element
```
title : string // Title for the tab item
```

**props.style** `<CommonInnerColumnStyleProps>` 
Common style keys present: `align_content, align_items, alignment, animation, border, box_shadow, column_gap, flex, flex_direction, flex_wrap, hover_effect, justify_content, row_gap, size`
```
background : object -> see shared <Styles_ContainerBackground>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_content,align_items,alignment,animation,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing} tablet:{align_content,align_items,alignment,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing}
spacing : object -> see shared <Styles_ContainerSpacing>
```

### BLOG_LIST

- Get/Base schema: `BlogListWidgetElementRDTV2`; schema title: not found; schema description: not found
- Insert schema: `BlogListWidgetInsertElementRDTV2`; Update (PUT single): `BlogListWidgetUpdateElementRDTV2`; Batch update: `BatchBlogListWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<BlogListWidgetProps_Data>` - Data properties for BLOG_LIST widget
```
header_type : string enum=["h1", "h2", "h3", "h4", "h5", "h6"] // Heading tag used for post titles
layout : string enum=["large_list", "recent_posts", "list_slider", "layout4"] // List layout. recent_posts renders the latest posts strip
more_posts_text : string // Text of the more-posts button
navigation : string enum=["pagination", "more_button", "none"] // How readers reach the posts beyond number_of_posts: page links, a more-posts button, or nothing. Absent: the editor default, which renders pagination. list_slider never paginates
number_of_posts : integer minimum=1 maximum=50 format="int32" // Number of posts to show, 1 to 50. A stored value outside the range reads as absent
posts_per_row : integer minimum=1 maximum=4 format="int32" // Posts per row, 1 to 4, used by large_list and layout4. A stored value outside the range reads as absent
read_more_text : string // Text of the per-post read-more link
show_author : boolean // Show the post author. Absent: on for list_slider and recent_posts, off for large_list and layout4
show_blog_title : boolean // Show the blog title above the list. Absent: off
show_read_more : boolean // Show the per-post read-more link. Absent: on for large_list and list_slider, off for recent_posts and layout4
tags : string // Comma-separated post tags; only posts with one of them are listed. Empty for all posts
```

**props.style** `<BlogListWidgetProps_Style>` - Style properties for BLOG_LIST widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
(no widget-specific keys)

### BLOG_SEARCH

- Get/Base schema: `BlogSearchWidgetElementRDTV2`; schema title: not found; schema description: not found
- Insert schema: `BlogSearchWidgetInsertElementRDTV2`; Update (PUT single): `BlogSearchWidgetUpdateElementRDTV2`; Batch update: `BatchBlogSearchWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<BlogSearchWidgetProps_Data>` - Data properties for BLOG_SEARCH widget
```
placeholder : string // Placeholder text of the search input
```

**props.style** `<BlogSearchWidgetProps_Style>` - Style properties for BLOG_SEARCH widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
(no widget-specific keys)

### BOOKING

- Get/Base schema: `BookingWidgetElementRDTV2`; schema title: not found; schema description: not found
- Insert schema: `BookingWidgetInsertElementRDTV2`; Update (PUT single): `BookingWidgetUpdateElementRDTV2`; Batch update: `BatchBookingWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<BookingWidgetProps_Data>` - Data properties for BOOKING widget
```
appointment_type_step <BookingWidgetProps_AppointmentTypeStep> : object // The appointment type step
  show_title : boolean // Whether the title shows
  title : string // The step's title
appointment_types : array // IDs of the site's appointment types the widget offers, in the order it lists them. Empty offers only the site's first appointment type. Absent keeps the stored value
  [items] : string
show_free_price : boolean // Whether a free appointment type shows its price as free (default true). Absent keeps the stored value
staff_step <BookingWidgetProps_StaffStep> : object // The staff member step
  show : boolean // Whether the visitor picks a staff member (default false)
  show_title : boolean // Whether the title shows
  title : string // The step's title
```

**props.style** `<BookingWidgetProps_Style>` - Style properties for BOOKING widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
background_color : string // The widget's background
design_style : string enum=["SITE_THEME", "BASIC"] // Where an unset color comes from: SITE_THEME, the site's theme colors (default), or BASIC, fixed neutral colors
paragraphs <BookingWidgetProps_FontProperties> : object // A kind of text's font
  font_family : string // Font family
  font_size : string // Font size on desktop, in px; tablet and mobile scale from it
primary_color : string // Text, icons, borders and selected items
secondary_color : string // Background of hovered and highlighted items
subtitles <BookingWidgetProps_FontProperties> : object // A kind of text's font
  font_family : string // Font family
  font_size : string // Font size on desktop, in px; tablet and mobile scale from it
titles <BookingWidgetProps_FontProperties> : object // A kind of text's font
  font_family : string // Font family
  font_size : string // Font size on desktop, in px; tablet and mobile scale from it
```

### BUTTON

- Get/Base schema: `ButtonWidgetElementRDTV2`; schema title: Button widget; schema description: not found
- Insert schema: `ButtonWidgetInsertElementRDTV2`; Update (PUT single): `ButtonWidgetUpdateElementRDTV2`; Batch update: `BatchButtonWidgetUpdateRDTV2`
- connected_data: Insert=`ButtonWidgetBinding`, Update=`ButtonWidgetBinding`, Batch=`ButtonWidgetBinding`, Get=`ButtonWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<ButtonWidgetProps_Data>` - Data properties for BUTTON widget
```
link : object -> see shared <Link>
text : string
```

**props.style** `<ButtonWidgetProps_Style>` - Style properties for BUTTON widget
Common style keys present: `alignment, animation, background, box_shadow, flex, hover_effect, spacing`
```
border <ButtonWidgetProps_Border> : object // Border properties for BUTTON widget
  color : string
  radius : string
  width : string
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,flex,hidden,size,spacing,text} tablet:{alignment,flex,hidden,size,spacing,text}
button_style : string enum=["PRIMARY", "SECONDARY"]
hover <ButtonWidgetProps_ButtonHoverProperties> : object // Hover properties for BUTTON widget
  background <ButtonWidgetProps_ButtonBackgroundHover> : object // Button background hover for BUTTON widget
    color : string
  border <ButtonWidgetProps_ButtonBorderHover> : object // Button border hover for BUTTON widget
    color : string
  icon <ButtonWidgetProps_ButtonIconHoverProperties> : object // Icon hover properties for BUTTON widget
    color : string
  text <ButtonWidgetProps_ButtonTextHoverProperties> : object // Text hover properties for BUTTON widget
    color : string
    font_style : string
    font_weight : string
    text_decoration : string
icon <ButtonWidgetProps_ButtonIconProperties> : object // Icon properties for BUTTON widget
  color : string
  position : string enum=["left", "right"]
  size : string
  spacing : string
  url : string
size <ButtonWidgetProps_Size> : object // Size properties for button
  height : string
  max_height : string
  max_width : string
  min_width : string
  width : string
text <ButtonWidgetProps_ButtonTextProperties> : object // Text properties for BUTTON widget
  color : string
  direction : string enum=["ltr", "rtl"]
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
```

### CART

- Get/Base schema: `CartWidgetElementRDTV2`; schema title: Cart widget; schema description: not found
- Insert schema: `CartWidgetInsertElementRDTV2`; Update (PUT single): `CartWidgetUpdateElementRDTV2`; Batch update: `BatchCartWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<CartWidgetProps_Data>` - Data properties for CART widget
```
svg_markup : string // Inline SVG markup for the cart icon
```

**props.style** `<CartWidgetProps_Style>` - Style properties for CART widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
cart_icon <CartWidgetProps_IconProperties> : object // Cart icon appearance
  color : string // Icon colour
  width : string // Icon width, e.g. 16px
items_count_label : object -> see shared <Styles_BasicTextProperties>
```

### CHOICE

- Get/Base schema: `ChoiceWidgetElementRDTV2`; schema title: Choice widget; schema description: not found
- Insert schema: `ChoiceWidgetInsertElementRDTV2`; Update (PUT single): `ChoiceWidgetUpdateElementRDTV2`; Batch update: `BatchChoiceWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<ChoiceWidgetProps_Data>` - Data properties for CHOICE widget
```
label : string
options : array
  [items] : string
required : boolean
show_label* : boolean
type* : string enum=["radio", "checkbox"] // Display type: radio or checkbox
```

**props.style** `<ChoiceWidgetProps_Style>` - Style properties for CHOICE widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
check_box <ChoiceWidgetProps_CheckBox> : object // Checkbox properties for CHOICE widget
  background_color : string
  border : object -> see shared <Styles_Border>
  checkmark_color : string
  selected_background_color : string
  selected_border : object -> see shared <Styles_Border>
label : object -> see shared <Styles_BasicTextProperties>
layout <ChoiceWidgetProps_Layout> : object // Layout properties for CHOICE widget
  direction : string enum=["ltr", "rtl"]
  flex_direction : string enum=["row", "column"]
text : object -> see shared <Styles_BasicTextProperties>
```

### CLICK_TO_CALL

- Get/Base schema: `ClickToCallWidgetElementRDTV2`; schema title: Click-to-call widget; schema description: not found
- Insert schema: `ClickToCallWidgetInsertElementRDTV2`; Update (PUT single): `ClickToCallWidgetUpdateElementRDTV2`; Batch update: `BatchClickToCallWidgetUpdateRDTV2`
- connected_data: Insert=`ClickToCallWidgetBinding`, Update=`ClickToCallWidgetBinding`, Batch=`ClickToCallWidgetBinding`, Get=`ClickToCallWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<ClickToCallWidgetProps_Data>` - Data properties for CLICK_TO_CALL widget
```
phone_number : string
text : string
```

**props.style** `<ButtonWidgetProps_Style>` - Style properties for BUTTON widget
Common style keys present: `alignment, animation, background, box_shadow, flex, hover_effect, spacing`
```
border <ButtonWidgetProps_Border> : object // Border properties for BUTTON widget
  color : string
  radius : string
  width : string
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,flex,hidden,size,spacing,text} tablet:{alignment,flex,hidden,size,spacing,text}
button_style : string enum=["PRIMARY", "SECONDARY"]
hover <ButtonWidgetProps_ButtonHoverProperties> : object // Hover properties for BUTTON widget
  background <ButtonWidgetProps_ButtonBackgroundHover> : object // Button background hover for BUTTON widget
    color : string
  border <ButtonWidgetProps_ButtonBorderHover> : object // Button border hover for BUTTON widget
    color : string
  icon <ButtonWidgetProps_ButtonIconHoverProperties> : object // Icon hover properties for BUTTON widget
    color : string
  text <ButtonWidgetProps_ButtonTextHoverProperties> : object // Text hover properties for BUTTON widget
    color : string
    font_style : string
    font_weight : string
    text_decoration : string
icon <ButtonWidgetProps_ButtonIconProperties> : object // Icon properties for BUTTON widget
  color : string
  position : string enum=["left", "right"]
  size : string
  spacing : string
  url : string
size <ButtonWidgetProps_Size> : object // Size properties for button
  height : string
  max_height : string
  max_width : string
  min_width : string
  width : string
text <ButtonWidgetProps_ButtonTextProperties> : object // Text properties for BUTTON widget
  color : string
  direction : string enum=["ltr", "rtl"]
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
```

### COLLECTION_SEARCH

- Get/Base schema: `CollectionSearchWidgetElementRDTV2`; schema title: not found; schema description: not found
- Insert schema: `CollectionSearchWidgetInsertElementRDTV2`; Update (PUT single): `CollectionSearchWidgetUpdateElementRDTV2`; Batch update: `BatchCollectionSearchWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<CollectionSearchWidgetProps_Data>` - Data properties for COLLECTION_SEARCH widget
```
layout : string enum=["ROUND", "SQUARE"] // Popup layout: ROUND (floating panel, default) or SQUARE (full-width bar). Absent keeps the stored value
placeholder : string // Search field placeholder (default "Search"). Absent keeps the stored value
```

**props.style** `<CollectionSearchWidgetProps_Style>` - Style properties for COLLECTION_SEARCH widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
icon <CollectionSearchWidgetProps_IconProperties> : object // Search icon appearance
  color : string // Icon color
  width : string // Icon width on desktop; height follows
input <CollectionSearchWidgetProps_InputProperties> : object // Search field appearance
  background_color : string // Background color
  border : object -> see shared <Styles_ContainerBorder>
  box_shadow : string // CSS box-shadow
  height : string // Field height on desktop
input_focus <CollectionSearchWidgetProps_InputFocusProperties> : object // Search field appearance while typing
  background_color : string // Background color
  border : object -> see shared <Styles_ContainerBorder>
  box_shadow : string // CSS box-shadow
  font_style : string // Font style
  font_weight : string // Font weight
  text_color : string // Text color
  text_decoration : string // Text decoration
input_text : object -> see shared <Styles_BasicTextProperties>
popup <CollectionSearchWidgetProps_PopupProperties> : object // Search popup panel appearance
  background_color : string // Background color
  border : object -> see shared <Styles_ContainerBorder>
  box_shadow : string // CSS box-shadow
result_hover <CollectionSearchWidgetProps_ResultHoverProperties> : object // Appearance of a result on hover
  background_color : string // Background color
  box_shadow : string // CSS box-shadow
  font_style : string // Font style
  font_weight : string // Font weight
  text_color : string // Text color
  text_decoration : string // Text decoration
results <CollectionSearchWidgetProps_ResultsProperties> : object // Results list appearance
  max_height : string // Max list height; longer lists scroll
results_text : object -> see shared <Styles_BasicTextProperties>
```

### COLUMN

- Get/Base schema: `ColumnElementRDTV2`; schema title: Column; schema description: not found
- Insert schema: `ColumnInsertElementRDTV2`; Update (PUT single): `ColumnUpdateElementRDTV2`; Batch update: `BatchColumnUpdateRDTV2`
- connected_data: Insert=`ColumnElementBinding`, Update=`ColumnElementBinding`, Batch=`ColumnElementBinding`, Get=`ColumnElementBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<ColumnElementProps_Data>` - Data properties for COLUMN element
(empty object - no data fields)

**props.style** `<ColumnElementProps_Style>` - Style properties for COLUMN element
Common style keys present: `align_content, align_items, alignment, animation, border, box_shadow, column_gap, flex, flex_direction, flex_wrap, hover_effect, justify_content, row_gap, size`
```
background : object -> see shared <Styles_ContainerBackground>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_content,align_items,alignment,animation,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing} tablet:{align_content,align_items,alignment,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing}
spacing : object -> see shared <Styles_ContainerSpacing>
```

### CUSTOM_WIDGET

- Get/Base schema: `CustomWidgetElementRDTV2`; schema title: Custom widget; schema description: not found
- Insert schema: `CustomWidgetInsertElementRDTV2`; Update (PUT single): `CustomWidgetUpdateElementRDTV2`; Batch update: `BatchCustomWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<CustomWidgetProps_Data>` - Data properties for CUSTOM_WIDGET element
```
widget_config : object // The instance's content values, keyed by the widget's content field names. Sending it replaces the whole config: a key left out goes back to the widget's default, not to its stored value, so send the full config from GET with your changes. Leaving widget_config out keeps the stored config; {} resets every key to its default
  [additionalProperties] : object // The instance's content values, keyed by the widget's content field names. Sending it replaces the whole config: a key left out goes back to the widget's default, not to its stored value, so send the full config from GET with your changes. Leaving widget_config out keeps the stored config; {} resets every key to its default
widget_id : string
widget_version : string
```

**props.style** `<CustomWidgetProps_Style>` - Style properties for CUSTOM_WIDGET element
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
(no widget-specific keys)

### DATE_INPUT

- Get/Base schema: `DateInputWidgetElementRDTV2`; schema title: Date input widget; schema description: not found
- Insert schema: `DateInputWidgetInsertElementRDTV2`; Update (PUT single): `DateInputWidgetUpdateElementRDTV2`; Batch update: `BatchDateInputWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<DateInputWidgetProps_Data>` - Data properties for DATE_INPUT widget
```
format : string
input_type : string enum=["DATE", "TIME"]
label : string
required : boolean
show_label : boolean
```

**props.style** `<DateInputWidgetProps_Style>` - Style properties for DATE_INPUT widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
field <DateInputWidgetProps_Field> : object // Style properties for field of the DATE_INPUT widget
  background_color : string
  border : object -> see shared <Styles_Border>
input_text : object -> see shared <Styles_BasicTextProperties>
label : object -> see shared <Styles_BasicTextProperties>
layout <DateInputWidgetProps_Layout> : object // Layout properties for DATE_INPUT widget
  direction : string enum=["ltr", "rtl"]
```

### DIVIDER

- Get/Base schema: `DividerWidgetElementRDTV2`; schema title: Divider widget; schema description: not found
- Insert schema: `DividerWidgetInsertElementRDTV2`; Update (PUT single): `DividerWidgetUpdateElementRDTV2`; Batch update: `BatchDividerWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<DividerWidgetProps_Data>` - Data properties for DIVIDER widget
(empty object - no data fields)

**props.style** `<DividerWidgetProps_Style>` - Style properties for DIVIDER widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, spacing`
```
border <DividerWidgetProps_Border> : object // Border properties for DIVIDER widget
  width : string
color : string
size <DividerWidgetProps_Size> : object // Size properties for DIVIDER widget
  max_width : string
  min_width : string
  width : string
```

### DROPDOWN

- Get/Base schema: `DropdownWidgetElementRDTV2`; schema title: Dropdown widget; schema description: not found
- Insert schema: `DropdownWidgetInsertElementRDTV2`; Update (PUT single): `DropdownWidgetUpdateElementRDTV2`; Batch update: `BatchDropdownWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<DropdownWidgetProps_Data>` - Data properties for DROPDOWN widget
```
label : string
options : array
  [items] : string
placeholder : string
required : boolean
show_label* : boolean
```

**props.style** `<DropdownWidgetProps_Style>` - Style properties for DROPDOWN widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
field <DropdownWidgetProps_Field> : object // Style properties for field if the DROPDOWN widget
  background_color : string
  border : object -> see shared <Styles_Border>
input_text : object -> see shared <Styles_BasicTextProperties>
label : object -> see shared <Styles_BasicTextProperties>
layout <DropdownWidgetProps_Layout> : object // Layout properties for DROPDOWN widget
  direction : string enum=["ltr", "rtl"]
placeholder_text : object -> see shared <Styles_BasicTextProperties>
```

### EMAIL

- Get/Base schema: `EmailWidgetElementRDTV2`; schema title: Email widget; schema description: not found
- Insert schema: `EmailWidgetInsertElementRDTV2`; Update (PUT single): `EmailWidgetUpdateElementRDTV2`; Batch update: `BatchEmailWidgetUpdateRDTV2`
- connected_data: Insert=`EmailWidgetBinding`, Update=`EmailWidgetBinding`, Batch=`EmailWidgetBinding`, Get=`EmailWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<EmailWidgetProps_Data>` - Data properties for EMAIL widget
```
email : string
text : string
```

**props.style** `<ButtonWidgetProps_Style>` - Style properties for BUTTON widget
Common style keys present: `alignment, animation, background, box_shadow, flex, hover_effect, spacing`
```
border <ButtonWidgetProps_Border> : object // Border properties for BUTTON widget
  color : string
  radius : string
  width : string
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,flex,hidden,size,spacing,text} tablet:{alignment,flex,hidden,size,spacing,text}
button_style : string enum=["PRIMARY", "SECONDARY"]
hover <ButtonWidgetProps_ButtonHoverProperties> : object // Hover properties for BUTTON widget
  background <ButtonWidgetProps_ButtonBackgroundHover> : object // Button background hover for BUTTON widget
    color : string
  border <ButtonWidgetProps_ButtonBorderHover> : object // Button border hover for BUTTON widget
    color : string
  icon <ButtonWidgetProps_ButtonIconHoverProperties> : object // Icon hover properties for BUTTON widget
    color : string
  text <ButtonWidgetProps_ButtonTextHoverProperties> : object // Text hover properties for BUTTON widget
    color : string
    font_style : string
    font_weight : string
    text_decoration : string
icon <ButtonWidgetProps_ButtonIconProperties> : object // Icon properties for BUTTON widget
  color : string
  position : string enum=["left", "right"]
  size : string
  spacing : string
  url : string
size <ButtonWidgetProps_Size> : object // Size properties for button
  height : string
  max_height : string
  max_width : string
  min_width : string
  width : string
text <ButtonWidgetProps_ButtonTextProperties> : object // Text properties for BUTTON widget
  color : string
  direction : string enum=["ltr", "rtl"]
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
```

### FILE_UPLOAD

- Get/Base schema: `FileUploadWidgetElementRDTV2`; schema title: File upload widget; schema description: not found
- Insert schema: `FileUploadWidgetInsertElementRDTV2`; Update (PUT single): `FileUploadWidgetUpdateElementRDTV2`; Batch update: `BatchFileUploadWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<FileUploadWidgetProps_Data>` - Data properties for FILE_UPLOAD widget
```
button_text : string
label : string
required : boolean
show_label : boolean
```

**props.style** `<FileUploadWidgetProps_Style>` - Style properties for FILE_UPLOAD widget
Common style keys present: `alignment, animation, background, border, box_shadow, breakpoint_overrides, flex, spacing`
```
hover <FileUploadWidgetProps_UploadButtonHover> : object // Hover styles for upload button
  background : object -> see shared <Styles_Background>
  border : object -> see shared <Styles_ContainerBorder>
  text <FileUploadWidgetProps_ButtonTextHover> : object // Hover text styles for upload button
    color : string
    font_style : string
    font_weight : string
    text_decoration : string
icon <FileUploadWidgetProps_Icon> : object // Icon style for FILE_UPLOAD widget
  color : string
label : object -> see shared <Styles_BasicTextProperties>
size <FileUploadWidgetProps_UploadButtonSize> : object // Size for upload button
  height : string
  width : string
text : object -> see shared <Styles_BasicTextProperties>
```

### FILTER_SORT

- Get/Base schema: `FilterSortWidgetElementRDTV2`; schema title: not found; schema description: not found
- Insert schema: `FilterSortWidgetInsertElementRDTV2`; Update (PUT single): `FilterSortWidgetUpdateElementRDTV2`; Batch update: `BatchFilterSortWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<FilterSortWidgetProps_Data>` - Data properties for FILTER_SORT widget
```
button_text : string // Button text, also the panel title. Absent keeps the stored value; empty restores the default
filter <FilterSortWidgetProps_Filter> : object // Filters of the panel
  fields : array // Filters in display order, each once; need a premium plan. Absent keeps them as stored
    [items] <FilterSortWidgetProps_FilterField> : object // A filter of the panel
      id : string // Product option or custom field id; required for PRODUCT_OPTION and CUSTOM_FIELD only
      type* : string enum=["CATEGORY", "PRICE", "PRODUCT_OPTION", "CUSTOM_FIELD"] // CATEGORY (top-level categories), PRICE (price range), PRODUCT_OPTION or CUSTOM_FIELD (one option's or text field's values)
      visible : boolean // Show the filter (default); a hidden one keeps its place
  hidden : boolean // Hide the filter section (default shown; needs a premium plan). Absent keeps the stored value
sort <FilterSortWidgetProps_Sort> : object // Sort options of the panel
  hidden : boolean // Hide the sort section (default shown). Absent keeps the stored value
  options : array // Sort options to show (default all), in a fixed order; PRICE and NEWEST need a premium plan. Absent keeps them as stored
    [items] : string enum=["NAME", "PRICE", "NEWEST"]
```

**props.style** `<FilterSortWidgetProps_Style>` - Style properties for FILTER_SORT widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
button <FilterSortWidgetProps_ButtonProperties> : object // Button appearance
  background <AddToCartWidgetProps_ButtonBackground> : object // Button background
    color : string // Background color
  border : object -> see shared <Styles_ContainerBorder>
  box_shadow : string // CSS box-shadow
  button_style : string enum=["PRIMARY", "SECONDARY"] // Global button style it is based on
  hover <AddToCartWidgetProps_ButtonHover> : object // Button appearance on hover
    background <AddToCartWidgetProps_ButtonBackground> : object // Button background
      color : string // Background color
    border <AddToCartWidgetProps_ButtonBorderColor> : object // Button border color
      color : string // Border color - one to four colors, as in CSS border-color
    text <AddToCartWidgetProps_ButtonTextHover> : object // Button text appearance on hover
      color : string // Text color
      font_style : string // Font style
      font_weight : string // Font weight
      text_decoration : string // Text decoration
  text : object -> see shared <Styles_BasicTextProperties>
checkbox <FilterSortWidgetProps_CheckboxProperties> : object // Checkbox and radio button appearance
  background_color : string // Background color
  border_color : string // Border color
checkmark <FilterSortWidgetProps_CheckmarkProperties> : object // Check and radio dot appearance
  color : string // Check and dot color
close_icon <FilterSortWidgetProps_CloseIconProperties> : object // Close icon appearance
  background_color : string // Background color
  color : string // Icon color
divider <FilterSortWidgetProps_DividerProperties> : object // Appearance of the line between sections
  color : string // Line color
  spacing : string // Space above and below
  thickness : string // Thickness on desktop
option_label <Styles_TextProperties> : object // Text properties for elements
  color : string
  direction : string enum=["ltr", "rtl"]
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
panel <FilterSortWidgetProps_PanelProperties> : object // Panel frame appearance
  background_color : string // Background color
  border : object -> see shared <Styles_ContainerBorder>
  box_shadow : string // CSS box-shadow
  side : string enum=["LEFT", "RIGHT"] // Side it opens on (default RIGHT)
  width : string // Width on desktop
panel_title <Styles_TextProperties> : object // Text properties for elements
  color : string
  direction : string enum=["ltr", "rtl"]
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
section_title <Styles_TextProperties> : object // Text properties for elements
  color : string
  direction : string enum=["ltr", "rtl"]
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
slider <FilterSortWidgetProps_SliderProperties> : object // Price range slider appearance
  color : string // Track and handle color
  thickness : string // Track and handle thickness on desktop
```

### FOOTER

- Get/Base schema: `FooterElementRDTV2`; schema title: Footer; schema description: not found
- Insert schema: NONE (not insertable); Update (PUT single): `FooterUpdateElementRDTV2`; Batch update: `BatchFooterUpdateRDTV2`
- connected_data: Insert=`-`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<FooterElementProps_Data>` - Data properties for FOOTER element
(empty object - no data fields)

**props.style** `<SectionParentStyle>` - Container-level style properties for section-parent containers
Common style keys present: `background, border, box_shadow`
```
spacing : object -> see shared <Styles_ContainerSpacing>
```

### FORM_BUTTON

- Get/Base schema: `FormButtonWidgetElementRDTV2`; schema title: Form button widget; schema description: not found
- Insert schema: `FormButtonWidgetInsertElementRDTV2`; Update (PUT single): `FormButtonWidgetUpdateElementRDTV2`; Batch update: `BatchFormButtonWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<FormButtonWidgetProps_Data>` - Data properties for FORM_BUTTON widget
```
label : string
next_label : string
type : string enum=["NEXT_OR_SUBMIT", "BACK"]
```

**props.style** `<ButtonWidgetProps_Style>` - Style properties for BUTTON widget
Common style keys present: `alignment, animation, background, box_shadow, flex, hover_effect, spacing`
```
border <ButtonWidgetProps_Border> : object // Border properties for BUTTON widget
  color : string
  radius : string
  width : string
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,flex,hidden,size,spacing,text} tablet:{alignment,flex,hidden,size,spacing,text}
button_style : string enum=["PRIMARY", "SECONDARY"]
hover <ButtonWidgetProps_ButtonHoverProperties> : object // Hover properties for BUTTON widget
  background <ButtonWidgetProps_ButtonBackgroundHover> : object // Button background hover for BUTTON widget
    color : string
  border <ButtonWidgetProps_ButtonBorderHover> : object // Button border hover for BUTTON widget
    color : string
  icon <ButtonWidgetProps_ButtonIconHoverProperties> : object // Icon hover properties for BUTTON widget
    color : string
  text <ButtonWidgetProps_ButtonTextHoverProperties> : object // Text hover properties for BUTTON widget
    color : string
    font_style : string
    font_weight : string
    text_decoration : string
icon <ButtonWidgetProps_ButtonIconProperties> : object // Icon properties for BUTTON widget
  color : string
  position : string enum=["left", "right"]
  size : string
  spacing : string
  url : string
size <ButtonWidgetProps_Size> : object // Size properties for button
  height : string
  max_height : string
  max_width : string
  min_width : string
  width : string
text <ButtonWidgetProps_ButtonTextProperties> : object // Text properties for BUTTON widget
  color : string
  direction : string enum=["ltr", "rtl"]
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
```

### FORM_BUTTONS_CONTAINER

- Get/Base schema: `FormButtonsContainerElementRDTV2`; schema title: Form buttons container; schema description: not found
- Insert schema: `FormButtonsContainerInsertElementRDTV2`; Update (PUT single): `FormButtonsContainerUpdateElementRDTV2`; Batch update: `BatchFormButtonsContainerUpdateRDTV2`
- connected_data: Insert=`FormButtonsContainerElementBinding`, Update=`FormButtonsContainerElementBinding`, Batch=`FormButtonsContainerElementBinding`, Get=`FormButtonsContainerElementBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<FormButtonsContainerElementProps_Data>` - Data properties for FORM_BUTTONS_CONTAINER props
(empty object - no data fields)

**props.style** `<CommonInnerColumnStyleProps>` 
Common style keys present: `align_content, align_items, alignment, animation, border, box_shadow, column_gap, flex, flex_direction, flex_wrap, hover_effect, justify_content, row_gap, size`
```
background : object -> see shared <Styles_ContainerBackground>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_content,align_items,alignment,animation,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing} tablet:{align_content,align_items,alignment,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing}
spacing : object -> see shared <Styles_ContainerSpacing>
```

### FORM_ELEMENT

- Get/Base schema: `FormElementRDTV2`; schema title: Form; schema description: not found
- Insert schema: `FormElementInsertRDTV2`; Update (PUT single): `FormUpdateElementRDTV2`; Batch update: `BatchFormElementUpdateRDTV2`
- connected_data: Insert=`FormElementBinding`, Update=`FormElementBinding`, Batch=`FormElementBinding`, Get=`FormElementBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<FormElementProps_Data>` - Data properties for FORM_ELEMENT props
```
email_settings <FormElementProps_EmailSettings> : object // Email configuration for form submissions
  auto_reply <FormElementProps_AutoReply> : object // Auto-reply configuration for form submitters
    enabled : boolean // Enable automatic reply to form submitters
    include_form_copy : boolean // Include a copy of the submitted form data in the auto-reply
    message : string // Message body of the auto-reply email, as HTML.
    sender_name : string // Name displayed in the 'From' field of auto-reply emails
    subject : string // Subject line for auto-reply email
  recipient_settings <FormElementProps_RecipientSettings> : object // Recipient configuration for form submission emails
    recipient_emails : array // List of recipient email addresses for form submissions (e.g., ['contact@example.com', 'admin@example.com'])
      [items] : string
    sender_name : string // Name displayed in the 'From' field of submission emails
    subject : string // Email subject line for form submissions
    use_content_library_email : boolean // Use content library primary email as fallback when recipient list is empty
form_id : string readOnly // Unique identifier for the form, generated at creation (e.g., 'advanced_form_7496c9fd'). Read-only — do not send it on insert or update.
title : string // Form title for reporting and internal identification (e.g., 'Contact Us Form')
```

**props.style** `<CommonInnerColumnStyleProps>` 
Common style keys present: `align_content, align_items, alignment, animation, border, box_shadow, column_gap, flex, flex_direction, flex_wrap, hover_effect, justify_content, row_gap, size`
```
background : object -> see shared <Styles_ContainerBackground>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_content,align_items,alignment,animation,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing} tablet:{align_content,align_items,alignment,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing}
spacing : object -> see shared <Styles_ContainerSpacing>
```

### FORM_STEP

- Get/Base schema: `FormStepElementRDTV2`; schema title: Form step; schema description: not found
- Insert schema: `FormStepElementInsertRDTV2`; Update (PUT single): `FormStepUpdateElementRDTV2`; Batch update: `BatchFormStepUpdateRDTV2`
- connected_data: Insert=`FormStepElementBinding`, Update=`FormStepElementBinding`, Batch=`FormStepElementBinding`, Get=`FormStepElementBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<FormStepElementProps_Data>` - Data properties for FORM_STEP props
```
step_type : string enum=["REGULAR", "SUCCESS", "ERROR"] // Form step type for FORM_STEP elements
```

**props.style** `<CommonInnerColumnStyleProps>` 
Common style keys present: `align_content, align_items, alignment, animation, border, box_shadow, column_gap, flex, flex_direction, flex_wrap, hover_effect, justify_content, row_gap, size`
```
background : object -> see shared <Styles_ContainerBackground>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_content,align_items,alignment,animation,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing} tablet:{align_content,align_items,alignment,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing}
spacing : object -> see shared <Styles_ContainerSpacing>
```

### HAMBURGER_BUTTON

- Get/Base schema: `HamburgerButtonWidgetElementRDTV2`; schema title: Hamburger button widget; schema description: not found
- Insert schema: `HamburgerButtonWidgetInsertElementRDTV2`; Update (PUT single): `HamburgerButtonWidgetUpdateElementRDTV2`; Batch update: `BatchHamburgerButtonWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<HamburgerButtonWidgetProps_Data>` - Data properties for HAMBURGER_BUTTON widget
```
icon : string
```

**props.style** `<HamburgerButtonWidgetProps_Style>` - Style properties for HAMBURGER_BUTTON widget
Common style keys present: `alignment, flex, size, spacing`
```
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{alignment,flex,hidden,icon,size,spacing} mobile:{alignment,flex,hidden,icon,size,spacing} tablet:{alignment,flex,hidden,icon,size,spacing}
icon <HamburgerButtonWidgetProps_Icon> : object // Icon styling for HAMBURGER_BUTTON widget
  background_color : string
  color : string
icon_on_hover <HamburgerButtonWidgetProps_Icon> : object // Icon styling for HAMBURGER_BUTTON widget
  background_color : string
  color : string
```

### HAMBURGER_MENU

- Get/Base schema: `HamburgerMenuElementRDTV2`; schema title: Hamburger menu; schema description: not found
- Insert schema: NONE (not insertable); Update (PUT single): `HamburgerMenuUpdateElementRDTV2`; Batch update: `BatchHamburgerMenuUpdateRDTV2`
- connected_data: Insert=`-`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<HamburgerMenuElementProps_Data>` - Data properties for HAMBURGER_MENU element
(empty object - no data fields)

**props.style** `<SectionParentStyle>` - Container-level style properties for section-parent containers
Common style keys present: `background, border, box_shadow`
```
spacing : object -> see shared <Styles_ContainerSpacing>
```

### HEADER

- Get/Base schema: `HeaderElementRDTV2`; schema title: Header; schema description: not found
- Insert schema: NONE (not insertable); Update (PUT single): `HeaderUpdateElementRDTV2`; Batch update: `BatchHeaderUpdateRDTV2`
- connected_data: Insert=`-`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<HeaderElementProps_Data>` - Data properties for HEADER element
(empty object - no data fields)

**props.style** `<HeaderElementProps_Style>` - Style properties for HEADER element
Common style keys present: `background, border, box_shadow`
```
spacing : object -> see shared <Styles_ContainerSpacing>
sticky : boolean
```

### HTML

- Get/Base schema: `HtmlWidgetElementRDTV2`; schema title: HTML widget; schema description: not found
- Insert schema: `HtmlWidgetInsertElementRDTV2`; Update (PUT single): `HtmlWidgetUpdateElementRDTV2`; Batch update: `BatchHtmlWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<HtmlWidgetProps_Data>` - Data properties for HTML widget
```
content : string // Raw HTML content of the widget. Stored as-is; scripts and arbitrary markup are allowed.
```

**props.style** `<HtmlWidgetProps_Style>` - Style properties for HTML widget
Common style keys present: `alignment, animation, background, breakpoint_overrides, flex, size, spacing`
```
border : object -> see shared <Styles_Border>
```

### ICON

- Get/Base schema: `IconWidgetElementRDTV2`; schema title: Icon widget; schema description: not found
- Insert schema: `IconWidgetInsertElementRDTV2`; Update (PUT single): `IconWidgetUpdateElementRDTV2`; Batch update: `BatchIconWidgetUpdateRDTV2`
- connected_data: Insert=`IconWidgetBinding`, Update=`IconWidgetBinding`, Batch=`IconWidgetBinding`, Get=`IconWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<IconWidgetProps_Data>` - Data properties for ICON widget
```
alt : string
icon : string
link : object -> see shared <Link>
skip_replace : string
```

**props.style** `<IconWidgetProps_Style>` - Style properties for ICON widget
Common style keys present: `alignment, animation, background, breakpoint_overrides, flex, size, spacing`
```
border <IconWidgetProps_Border> : object // Border properties for ICON widget
  color : string
  radius : string
  width : string
fill : string
hover <IconWidgetProps_Hover> : object // Hover properties for ICON widget
  effect : string enum=["NONE", "ZOOM_OUT", "OPACITY", "FLOAT", "FORWARD", "GRAYSCALE", "REVERSE_GRAYSCALE", "BLUR", "GRAYSCALE_BLUR"] // Hover effect options for widgets
```

### IMAGE

- Get/Base schema: `ImageWidgetElementRDTV2`; schema title: Image widget; schema description: not found
- Insert schema: `ImageWidgetInsertElementRDTV2`; Update (PUT single): `ImageWidgetUpdateElementRDTV2`; Batch update: `BatchImageWidgetUpdateRDTV2`
- connected_data: Insert=`ImageWidgetBinding`, Update=`ImageWidgetBinding`, Batch=`ImageWidgetBinding`, Get=`ImageWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<ImageWidgetProps_Data>` - Data properties for IMAGE widget
```
alt : string
image_dimensions <ImageWidgetProps_ImageDimensions> : object // Intrinsic pixel size of the image file at src (the browser naturalWidth x naturalHeight), stored as the img width/height attributes. This is not the rendered size of the element; set that with style.size.
  height* : integer minimum=1 format="int32" // Height of the image file in pixels
  width* : integer minimum=1 format="int32" // Width of the image file in pixels
link : object -> see shared <Link>
src : string
```

**props.style** `<ImageWidgetProps_Style>` - Style properties for IMAGE widget
Common style keys present: `alignment, animation, box_shadow, breakpoint_overrides, flex, size, spacing`
```
border <ImageWidgetProps_Border> : object // Border properties for IMAGE widget
  color : string
  radius : string
  width : string
hover <ImageWidgetProps_Hover> : object // Hover properties for IMAGE widget
  effect : string enum=["NONE", "ZOOM_OUT", "OPACITY", "FLOAT", "FORWARD", "GRAYSCALE", "REVERSE_GRAYSCALE", "BLUR", "GRAYSCALE_BLUR"] // Hover effect options for widgets
object_fit : string enum=["none", "cover", "contain"]
object_position : string enum=["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
```

### INNER_COLUMN

- Get/Base schema: `InnerColumnElementRDTV2`; schema title: Inner column; schema description: not found
- Insert schema: `InnerColumnInsertElementRDTV2`; Update (PUT single): `InnerColumnUpdateElementRDTV2`; Batch update: `BatchInnerColumnUpdateRDTV2`
- connected_data: Insert=`InnerColumnElementBinding`, Update=`InnerColumnElementBinding`, Batch=`InnerColumnElementBinding`, Get=`InnerColumnElementBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<InnerColumnElementProps_Data>` - Data properties for INNER_COLUMN element
(empty object - no data fields)

**props.style** `<CommonInnerColumnStyleProps>` 
Common style keys present: `align_content, align_items, alignment, animation, border, box_shadow, column_gap, flex, flex_direction, flex_wrap, hover_effect, justify_content, row_gap, size`
```
background : object -> see shared <Styles_ContainerBackground>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_content,align_items,alignment,animation,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing} tablet:{align_content,align_items,alignment,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing}
spacing : object -> see shared <Styles_ContainerSpacing>
```

### MAP

- Get/Base schema: `MapWidgetElementRDTV2`; schema title: Map widget; schema description: not found
- Insert schema: `MapWidgetInsertElementRDTV2`; Update (PUT single): `MapWidgetUpdateElementRDTV2`; Batch update: `BatchMapWidgetUpdateRDTV2`
- connected_data: Insert=`MapWidgetBinding`, Update=`MapWidgetBinding`, Batch=`MapWidgetBinding`, Get=`MapWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<MapWidgetProps_Data>` - Data properties for MAP widget
```
address : string
display_mode : string enum=["map", "button"] // Display mode: MAP renders an embedded interactive map, BUTTON renders a CTA button linking to a map
popup_description : string
popup_display : string
popup_title : string
text_on_button : string
```

**props.style** `<MapWidgetProps_Style>` - Style properties for MAP widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
border <MapWidgetProps_Border> : object // Border properties for MAP widget
  color : string
  width : string
button_style <ButtonWidgetProps_Style> : object // Style properties for BUTTON widget
  alignment : string enum=["LEFT", "CENTER", "RIGHT", "STRETCH"]
  animation : object -> see shared <Animation>
  background : object -> see shared <Styles_Background>
  border <ButtonWidgetProps_Border> : object // Border properties for BUTTON widget
    color : string
    radius : string
    width : string
  box_shadow : string
  breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,flex,hidden,size,spacing,text} tablet:{alignment,flex,hidden,size,spacing,text}
  button_style : string enum=["PRIMARY", "SECONDARY"]
  flex : string
  hover <ButtonWidgetProps_ButtonHoverProperties> : object // Hover properties for BUTTON widget
    background <ButtonWidgetProps_ButtonBackgroundHover> : object // Button background hover for BUTTON widget
      color : string
    border <ButtonWidgetProps_ButtonBorderHover> : object // Button border hover for BUTTON widget
      color : string
    icon <ButtonWidgetProps_ButtonIconHoverProperties> : object // Icon hover properties for BUTTON widget
      color : string
    text <ButtonWidgetProps_ButtonTextHoverProperties> : object // Text hover properties for BUTTON widget
      color : string
      font_style : string
      font_weight : string
      text_decoration : string
  hover_effect : string enum=["zoomout", "shrink", "move-top", "move-bottom", "move-left", "move-right", "rotate", "opacity", "grayscale", "shadow"] // Hover effect the element performs on pointer hover (desktop and tablet - hover has no per-breakpoint overrides). Null when no effect is set; omit or send null to clear.
  icon <ButtonWidgetProps_ButtonIconProperties> : object // Icon properties for BUTTON widget
    color : string
    position : string enum=["left", "right"]
    size : string
    spacing : string
    url : string
  size <ButtonWidgetProps_Size> : object // Size properties for button
    height : string
    max_height : string
    max_width : string
    min_width : string
    width : string
  spacing : object -> see shared <Styles_Spacing>
  text <ButtonWidgetProps_ButtonTextProperties> : object // Text properties for BUTTON widget
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_size : string
    font_style : string
    font_weight : string
    text_align : string enum=["left", "center", "right"]
    text_decoration : string
zoom : string
```

### MEDIA_SLIDER

- Get/Base schema: `MediaSliderWidgetElementRDTV2`; schema title: Media slider widget; schema description: not found
- Insert schema: `MediaSliderWidgetInsertElementRDTV2`; Update (PUT single): `MediaSliderWidgetUpdateElementRDTV2`; Batch update: `BatchMediaSliderWidgetUpdateRDTV2`
- connected_data: Insert=`MediaSliderWidgetBinding`, Update=`MediaSliderWidgetBinding`, Batch=`MediaSliderWidgetBinding`, Get=`MediaSliderWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<MediaSliderWidgetProps_Data>` - Data properties for MEDIA_SLIDER widget
```
animation_type : string enum=["FADE", "SLIDE"]
arrow_style : string enum=["ARROW_THICK", "ARROW_THIN", "ARROW_DOUBLE"]
auto_pagination <MediaSliderWidgetProps_AutoPagination> : object // Auto pagination settings for MEDIA_SLIDER widget
  interval_in_seconds : integer format="int32"
  on : boolean
  pause_on_hover : boolean
content_animation_type_css_class : string enum=["NONE", "BOUNCE", "FLASH", "PULSE", "RUBBER_BAND", "SHAKE", "SWING", "TADA", "WOBBLE", "BOUNCE_IN", "BOUNCE_IN_LEFT", "BOUNCE_IN_RIGHT", "FADE_IN", "FADE_IN_LEFT", "FADE_IN_RIGHT", "FADE_IN_UP", "FLIP_IN_X", "FLIP_IN_Y", "ROTATE_IN", "ROTATE_IN_DOWN_LEFT", "ROTATE_IN_DOWN_RIGHT", "ROTATE_IN_UP_LEFT", "ROTATE_IN_UP_RIGHT", "ROLL_IN", "ZOOM_IN", "ZOOM_IN_UP", "SLIDE_IN_DOWN", "SLIDE_IN_LEFT", "SLIDE_IN_RIGHT"] // Animation options shared across widgets
pagination_show : string enum=["ALWAYS", "ON_HOVER", "NEVER"]
pagination_type : string enum=["ARROWS", "BULLETS", "THUMBS"]
slides_data : array
  [items] <MediaSliderWidgetProps_SlideItemData> : object // Slide item data for MEDIA_SLIDER widget
    button <MediaSliderWidgetProps_ButtonData> : object // Button data for MEDIA_SLIDER widget
      text : string
    desc : string
    link <MediaSliderWidgetProps_LinkData> : object // Link data for a MEDIA_SLIDER slide
      anchor : string
      href : string
      target : string
      type : string
    media <MediaSliderWidgetProps_MediaData> : object // Media data for MEDIA_SLIDER widget
      alt : string
      img_src : string
      type : string enum=["IMAGE", "VIDEO"]
      vid_src : string
    show_button : boolean
    title : string
    uuid : string
slots_in_frame : integer format="int32"
```

**props.style** `<MediaSliderWidgetProps_Style>` - Style properties for MEDIA_SLIDER widget
Common style keys present: `alignment, animation, box_shadow, flex, size, spacing`
```
border : object -> see shared <Styles_Border>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,flex,hidden,size,slide_content_container,slide_desc,slide_title,spacing} tablet:{alignment,flex,hidden,size,slide_content_container,slide_desc,slide_title,spacing}
layout : string enum=["LAYOUT_1", "LAYOUT_2", "LAYOUT_3", "LAYOUT_4", "LAYOUT_5", "LAYOUT_6"]
layout_styles : object // Layout-specific styles keyed by layout. Values are preserved across layout switches, so switching back to a layout restores its previously configured styles. 
  [additionalProperties] <MediaSliderWidgetProps_LayoutSpecificStyles> : object // Layout-specific styles for MEDIA_SLIDER widget
    slide_content_container <MediaSliderWidgetProps_SlideContentContainerLayoutStyles> : object // Layout-specific styles for the slide content container in MEDIA_SLIDER widget
      height : string // Content container height for LAYOUT_5 (Align Images). Set to 'auto' to disable, or a CSS length value (e.g. '143px') to enable. 
    slide_media_container <MediaSliderWidgetProps_SlideMediaContainerLayoutStyles> : object // Layout-specific spacing styles for the slide media container in MEDIA_SLIDER widget
      margin_block_end : string // Spacing between the media panel and the text panel. Applicable for LAYOUT_3, LAYOUT_5, and LAYOUT_6. 
      margin_inline_end : string // Spacing between the media panel and the text panel on desktop. Only applicable for LAYOUT_6. 
pagination_button_arrow <MediaSliderWidgetProps_PaginationButtonArrowStyles> : object // Pagination button arrow styles for MEDIA_SLIDER widget
  color : string
  font_size : string
pagination_button_bullet <MediaSliderWidgetProps_PaginationButtonBulletStyles> : object // Pagination button bullet styles for MEDIA_SLIDER widget
  size <MediaSliderWidgetProps_MediaSliderSize> : object // Size properties shared within MEDIA_SLIDER widget
    height : string
    width : string
pagination_button_bullet_active <MediaSliderWidgetProps_PaginationButtonBulletActiveStyles> : object // Active pagination button bullet styles for MEDIA_SLIDER widget
  color : string
pagination_container <MediaSliderWidgetProps_PaginationContainerStyles> : object // Pagination container styles for MEDIA_SLIDER widget
  gap : string
slide_button <MediaSliderWidgetProps_SlideButtonStyles> : object // Slide button styles for MEDIA_SLIDER widget
  background <MediaSliderWidgetProps_ButtonBackground> : object // Button background for MEDIA_SLIDER widget
    color : string
    origin : string
  border <MediaSliderWidgetProps_ButtonBorder> : object // Button border for MEDIA_SLIDER widget
    color : string
    radius : string
    style : string
    width : string
  box_shadow : string
  button_style : string enum=["PRIMARY", "SECONDARY"]
  hover <MediaSliderWidgetProps_ButtonHover> : object // Button hover for MEDIA_SLIDER widget
    background <MediaSliderWidgetProps_ButtonBackgroundHover> : object // Button background hover for MEDIA_SLIDER widget
      color : string
    border <MediaSliderWidgetProps_ButtonBorderHover> : object // Button border hover for MEDIA_SLIDER widget
      color : string
    text <MediaSliderWidgetProps_ButtonTextHover> : object // Button text hover for MEDIA_SLIDER widget
      font_weight : string
  size <MediaSliderWidgetProps_ButtonSize> : object // Button size for MEDIA_SLIDER widget
    height : string
    min_height : string
    min_width : string
    width : string
  text <Styles_TextProperties> : object // Text properties for elements
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_size : string
    font_style : string
    font_weight : string
    text_align : string enum=["left", "center", "right"]
    text_decoration : string
slide_content_container <MediaSliderWidgetProps_SlideContentContainerStyles> : object // Slide content container styles for MEDIA_SLIDER widget
  align_items : string enum=["start", "center", "end"]
  spacing <MediaSliderWidgetProps_SlideContentContainerSpacing> : object // Spacing properties for slide content container
    padding_left : string
    padding_right : string
slide_desc <MediaSliderWidgetProps_SlideTextStyles> : object // Styles for MEDIA_SLIDER widget slide title and description
  color : string
  direction : string enum=["ltr", "rtl"]
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  margin_block_end : string
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
slide_media <MediaSliderWidgetProps_SlideMediaStyles> : object // Slide media styles for MEDIA_SLIDER widget
  border <MediaSliderWidgetProps_SlideMediaBorder> : object // Border properties for MEDIA_SLIDER widget slide media
    radius : string
  object_fit : string
  object_position : string
  size <MediaSliderWidgetProps_MediaSliderSize> : object // Size properties shared within MEDIA_SLIDER widget
    height : string
    width : string
slide_media_container <MediaSliderWidgetProps_SlideMediaContainerStyles> : object // Slide media container styles for MEDIA_SLIDER widget
  background <MediaSliderWidgetProps_SlideMediaContainerBackground> : object // Background properties for slide media container
    color : string
  border : object -> see shared <Styles_ContainerBorder>
  spacing <MediaSliderWidgetProps_SlideMediaContainerSpacing> : object // Spacing properties for slide media container
    padding : string
slide_overlay <MediaSliderWidgetProps_SlideOverlayStyles> : object // Slide overlay styles for MEDIA_SLIDER widget
  color : string
slide_title <MediaSliderWidgetProps_SlideTextStyles> : object // Styles for MEDIA_SLIDER widget slide title and description
  color : string
  direction : string enum=["ltr", "rtl"]
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  margin_block_end : string
  text_align : string enum=["left", "center", "right"]
  text_decoration : string
```

### NAVIGATION

- Get/Base schema: `NavigationWidgetElementRDTV2`; schema title: Navigation widget; schema description: not found
- Insert schema: `NavigationWidgetInsertElementRDTV2`; Update (PUT single): `NavigationWidgetUpdateElementRDTV2`; Batch update: `BatchNavigationWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<NavigationWidgetProps_Data>` - Data properties for NAVIGATION widget
```
custom_links : array // Custom navigation links tree; returned only when navigation_type is CUSTOM_LINKS. Dormant links kept in storage while in SITE_PAGES mode are hidden - switch the mode first to inspect or edit them
  [items] <NavigationWidgetProps_CustomLink> : object // A single custom navigation link
    items : array // Child links, up to 3 levels total
      [items] -> (recursive NavigationWidgetProps_CustomLink)
    label : string // Display text. Derived from site data for PAGE, POPUP and ANCHOR; read-only for MEGA_MENU and MULTI_MEGA_MENU; writable otherwise
    open_in_new_tab : boolean // Open the URL in a new tab (URL only)
    type* : string enum=["PAGE", "URL", "ANCHOR", "POPUP", "DYNAMIC_PAGE", "NATIVE_STORE_DYNAMIC_PAGE", "MEGA_MENU", "MULTI_MEGA_MENU"] // Link destination type. MEGA_MENU and MULTI_MEGA_MENU are read-only and must be echoed back on update; all other types are writable
    value* : string minLength=1 // Link destination; meaning depends on type: page alias (PAGE), external URL (URL), 'pageAlias#anchorId' (ANCHOR), popup page alias (POPUP), dynamic page path like 'pageAlias/itemSlug' (DYNAMIC_PAGE), store page path (NATIVE_STORE_DYNAMIC_PAGE). For read-only types it is the opaque identity used to echo the item back on update
navigation_type : string enum=["SITE_PAGES", "CUSTOM_LINKS"] // Navigation content mode: all site pages or user-defined custom links
visible_items : integer minimum=2 maximum=10 format="int32" // Top-level items shown before the rest move under an expand item, 2 to 10. Null or absent shows every item. The count includes the expand item: 5 shows 4 pages plus the expand item. No effect while navigation_type is CUSTOM_LINKS. A stored value outside the range reads as null
```

**props.style** `<NavigationWidgetProps_Style>` - Style properties for NAVIGATION widget
Common style keys present: `alignment, animation, flex, size, spacing`
```
all_pages <NavigationWidgetProps_AllPagesStyle> : object // All pages style section for NAVIGATION widget
  link_style <NavigationWidgetProps_LinkStyle> : object // Link style tab properties for NAVIGATION widget
    alignment : string enum=["LEFT", "CENTER", "RIGHT", "SPACE_BETWEEN", "SPACE_AROUND"]
    direction : string enum=["LEFT", "RIGHT"]
    divider : string enum=["NONE", "PIPE", "SLASH", "COLON", "DOT"]
    divider_color <NavigationWidgetProps_DividerColor> : object // Divider color for NAVIGATION widget
      color : string
    frame_background_color : string
    items_border_radius <NavigationWidgetProps_ItemsBorderRadius> : object // Border radius for navigation items
      border_bottom_left_radius : string
      border_bottom_right_radius : string
      border_radius : string
      border_top_left_radius : string
      border_top_right_radius : string
    spacing <NavigationWidgetProps_ItemsSpacing> : object // Items spacing for NAVIGATION widget
      margin_bottom : string
      margin_left : string
      margin_right : string
      margin_top : string
      padding_bottom : string
      padding_left : string
      padding_right : string
      padding_top : string
    vertical_divider_style <NavigationWidgetProps_VerticalDividerStyle> : object // Vertical divider style for NAVIGATION widget
      border_color : string
      border_width : string // Divider thickness in format 'Npx 0px 1px 0px' where N is 0-25. The bottom 1px is the visible divider line.
      width : string
  link_text <NavigationWidgetProps_LinkText> : object // Link text tab properties for NAVIGATION widget
    color : string
    font_family : string
    font_size : string
    font_style : string
    font_weight : string
    text_decoration : string
    text_transform : string
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,flex,hidden,link_text,size,spacing} tablet:{alignment,flex,hidden,link_text,size,spacing}
effect : string enum=["NONE", "BOTTOM", "BOTTOM2", "TOP_BOTTOM", "BACKGROUND", "BORDER", "TEXT_FILL", "ROLL_OVER", "FLOAT", "FORWARD", "TEXT_COLOR"]
main_layout : string enum=["HORIZONTAL_NAV_LAYOUT_1", "HORIZONTAL_NAV_LAYOUT_2", "HORIZONTAL_NAV_LAYOUT_3", "HORIZONTAL_NAV_LAYOUT_4", "HORIZONTAL_NAV_LAYOUT_5", "HORIZONTAL_NAV_LAYOUT_6", "HORIZONTAL_NAV_LAYOUT_7", "HORIZONTAL_NAV_LAYOUT_8", "VERTICAL_NAV_LAYOUT_1", "VERTICAL_NAV_LAYOUT_2", "VERTICAL_NAV_LAYOUT_3", "VERTICAL_NAV_LAYOUT_4", "VERTICAL_NAV_LAYOUT_5"]
orientation : string enum=["HORIZONTAL", "VERTICAL"]
selected_page_and_hover <NavigationWidgetProps_SelectedPageAndHover> : object // Selected page and hover styles for NAVIGATION widget
  background_effect <NavigationWidgetProps_BackgroundEffectStyle> : object // Background (BACKGROUND) effect hover style
    background_color : string
    background_image : string
  border_effect <NavigationWidgetProps_BorderEffectStyle> : object // Border (BORDER) effect hover style
    border_color : string
    border_style : string
    border_width : string
  border_style : string
  border_width : string
  center_underline_effect <NavigationWidgetProps_CenterUnderlineEffectStyle> : object // Center underline (BOTTOM) effect line style
    border_color : string
    border_width : string
  color : string
  font_style : string
  font_weight : string
  side_underline_effect <NavigationWidgetProps_SideUnderlineEffectStyle> : object // Side underline (BOTTOM2) effect line style
    border_color : string
    border_width : string
  text_decoration : string
  top_bottom_effect <NavigationWidgetProps_TopBottomEffectStyle> : object // Top & bottom (TOP_BOTTOM) effect line style
    border_color : string
    border_width : string
show_vertical_sub_items : string enum=["SHOW_ALWAYS", "SHOW_ON_CLICK", "SHOW_ON_HOVER"]
sub_layout : string enum=["SUBMENU_HORIZONTAL_1", "SUBMENU_HORIZONTAL_2"]
subpage_style <NavigationWidgetProps_SubpageStyle> : object // Subpage style section for NAVIGATION widget
  alignment : string enum=["LEFT", "CENTER", "RIGHT"] // Alignment of sub-page items and of the expand dropdown. Horizontal navigation only; vertical sub-items follow all_pages.link_style.alignment
  background <NavigationWidgetProps_SubpageBackground> : object // Subpage background style
    background_color : string
    background_image : string
  dividers <NavigationWidgetProps_SubpageDividers> : object // Subpage divider style
    border_color : string
    border_width : string // Divider thickness in format 'Npx 0px 1px 0px' where N is 0-25. The bottom 1px is the visible divider line.
  shadow <NavigationWidgetProps_SubpageShadow> : object // Subpage shadow style (horizontal only)
    box_shadow : string
  sub_item_hover <NavigationWidgetProps_SubItemHover> : object // Sub-item hover/selected styles
    background_color : string
    background_image : string
    color : string
    font_style : string
    font_weight : string
    text_decoration : string
  sub_item_spacing <NavigationWidgetProps_SubItemSpacing> : object // Sub-item spacing style
    margin_bottom : string
    margin_left : string
    margin_right : string
    margin_top : string
    padding_bottom : string
    padding_left : string
    padding_right : string
    padding_top : string
  sub_item_text <NavigationWidgetProps_SubItemText> : object // Sub-item text style
    color : string
    font_family : string
    font_size : string
    font_style : string
    font_weight : string
    text_decoration : string
    text_transform : string
```

### OPTIONS_VARIATIONS

- Get/Base schema: `OptionsVariationsWidgetElementRDTV2`; schema title: not found; schema description: not found
- Insert schema: `OptionsVariationsWidgetInsertElementRDTV2`; Update (PUT single): `OptionsVariationsWidgetUpdateElementRDTV2`; Batch update: `BatchOptionsVariationsWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<OptionsVariationsWidgetProps_Data>` - Data properties for OPTIONS_VARIATIONS widget
```
render_type : string enum=["DROPDOWN", "RADIO_BUTTONS"] // How the visitor picks the value of each option whose values are not colors - an option whose values are all colors always shows color swatches. Absent keeps the stored value; a new widget shows dropdowns
```

**props.style** `<OptionsVariationsWidgetProps_Style>` - Style properties for OPTIONS_VARIATIONS widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
dropdown : object -> see shared <Styles_BoxProperties>
dropdown_text : object -> see shared <Styles_BasicTextProperties>
frame <OptionsVariationsWidgetProps_FrameProperties> : object // Frame appearance
  background_color : string // Background color of the frame
  border : object -> see shared <Styles_ContainerBorder>
  direction : string enum=["ltr", "rtl"] // Direction the options are laid out in - rtl aligns them to the right
radio_button <OptionsVariationsWidgetProps_RadioButtonProperties> : object // Radio button appearance
  background_color : string // Background color of the radio button's circle
  border_color : string // Border color of the radio button's circle
  layout : string enum=["row", "column"] // How an option's radio buttons are laid out - column stacks them, row puts them side by side
  selected_color : string // Color of the dot inside the selected value's radio button
radio_label : object -> see shared <Styles_BasicTextProperties>
swatch <OptionsVariationsWidgetProps_SwatchProperties> : object // Color swatch appearance
  border_radius : string // Corner radius of each swatch, in px or % - one to four values, as in CSS border-radius; 50% makes it round
  selected_border : object -> see shared <Styles_ContainerBorder>
title : object -> see shared <Styles_BasicTextProperties>
```

### OPT_IN

- Get/Base schema: `OptInWidgetElementRDTV2`; schema title: Opt-in widget; schema description: not found
- Insert schema: `OptInWidgetInsertElementRDTV2`; Update (PUT single): `OptInWidgetUpdateElementRDTV2`; Batch update: `BatchOptInWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<OptInWidgetProps_Data>` - Data properties for OPT_IN widget
```
label : string
required : boolean
```

**props.style** `<OptInWidgetProps_Style>` - Style properties for OPT_IN widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
check_box <OptInWidgetProps_CheckBox> : object // Checkbox properties for OPT_IN widget
  background_color : string
  border : object -> see shared <Styles_Border>
  checkmark_color : string
  selected_background_color : string
  selected_border : object -> see shared <Styles_Border>
layout <OptInWidgetProps_Layout> : object // Layout properties for OPT_IN widget
  direction : string enum=["ltr", "rtl"]
text : object -> see shared <Styles_BasicTextProperties>
```

### PARAGRAPH

- Get/Base schema: `ParagraphWidgetElementRDTV2`; schema title: Paragraph widget; schema description: not found
- Insert schema: `ParagraphWidgetInsertElementRDTV2`; Update (PUT single): `ParagraphWidgetUpdateElementRDTV2`; Batch update: `BatchParagraphWidgetUpdateRDTV2`
- connected_data: Insert=`ParagraphWidgetBinding`, Update=`ParagraphWidgetBinding`, Batch=`ParagraphWidgetBinding`, Get=`ParagraphWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<ParagraphWidgetProps_Data>` - Data properties for PARAGRAPH widget
```
content : string // HTML content wrapped in a <div> root. Inline elements: span, strong, b, em, i, u, a. Block elements: p, h1-h6, li. Lists ul/ol hold li only. An inline binding puts one connected-data value inside the text: <span data-source="CONTENT_LIBRARY" data-field="business_data.name">Acme</span>. data-source and data-field take the same values as connected_data.data.content (source, field); the element text is the last resolved value, kept as a fallback and replaced at render, so never edit it to change the data. Use a div instead of a span for a field whose value holds block tags. Remove the element to disconnect it. Not allowed together with connected_data.data.content on the same paragraph.
skip_replace : string example="true" // "true" when the text is marked "Don't replace with AI" in template editing: populating the template keeps this text, and design changes still apply.
```

**props.style** `<ParagraphWidgetProps_Style>` - Style properties for PARAGRAPH widget
Common style keys present: `alignment, animation, background, flex, hover_effect, spacing`
```
border : object -> see shared <Styles_Border>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,flex,hidden,size,spacing,text} tablet:{alignment,flex,hidden,size,spacing,text}
size <ParagraphWidgetProps_Size> : object // Size properties for PARAGRAPH widget
  max_width : string
  min_width : string
  width : string
text <ParagraphWidgetProps_Text> : object // Typography for a paragraph bound to connected data. Accepted and returned only when connected_data.data.content is set; unbound text is styled inline in data.content.
  color : string
  direction : string enum=["ltr", "rtl"]
  font_family : string
  font_size : string
  font_style : string
  font_weight : string
  text_align : string enum=["left", "center", "right", "justify"]
  text_decoration : string
```

### PHOTO_GALLERY

- Get/Base schema: `PhotoGalleryWidgetElementRDTV2`; schema title: Photo gallery widget; schema description: not found
- Insert schema: `PhotoGalleryWidgetInsertElementRDTV2`; Update (PUT single): `PhotoGalleryWidgetUpdateElementRDTV2`; Batch update: `BatchPhotoGalleryWidgetUpdateRDTV2`
- connected_data: Insert=`PhotoGalleryWidgetBinding`, Update=`PhotoGalleryWidgetBinding`, Batch=`PhotoGalleryWidgetBinding`, Get=`PhotoGalleryWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<PhotoGalleryWidgetProps_Data>` - Data properties for PHOTO_GALLERY widget
```
image_click : string enum=["LINK", "LIGHTBOX"] // What clicking an image does: LINK opens the image's link, and an image without a link is not clickable; LIGHTBOX opens the image in a lightbox, and image links stay stored but are not used. When absent, LINK if any image has a link, otherwise LIGHTBOX.
images : array
  [items] <PhotoGalleryWidgetProps_ImageInfo> : object // Image information for PHOTO_GALLERY widget
    alt : string
    button <PhotoGalleryWidgetProps_ButtonConfig> : object // Button configuration for PHOTO_GALLERY widget
      link : object -> see shared <Link>
      show_button : boolean
      text : string
    description <PhotoGalleryWidgetProps_DescriptionConfig> : object // Description configuration for PHOTO_GALLERY widget
      description : string
      show_description : boolean
    link : object -> see shared <Link>
    src : string
    title <PhotoGalleryWidgetProps_TitleConfig> : object // Title configuration for PHOTO_GALLERY widget
      show_title : boolean
      title : string
```

**props.style** `<PhotoGalleryWidgetProps_Style>` - Style properties for PHOTO_GALLERY widget
Common style keys present: `alignment, animation, flex, size, spacing`
```
auto_adjust_columns : boolean
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{caption,flex,hidden,image_style} mobile:{animation,caption,flex,hidden,image_style} tablet:{caption,flex,hidden,image_style}
caption <PhotoGalleryWidgetProps_Caption> : object // Caption properties for PHOTO_GALLERY widget
  border <PhotoGalleryWidgetProps_CaptionBorder> : object // Border properties for PHOTO_GALLERY widget caption
    color : string
    width : string
  description <PhotoGallery_TextProperties> : object // Text properties for photo gallery
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_style : string
    font_weight : string
    text_decoration : string
  display : string enum=["BELOW", "OVER", "ON_HOVER"]
  hover <PhotoGalleryWidgetProps_CaptionHover> : object // Hover properties for PHOTO_GALLERY widget caption
    background <PhotoGalleryWidgetProps_CaptionBackground> : object // Background properties for PHOTO_GALLERY widget caption
      color : string
  padding : string
  position : string enum=["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
  title <PhotoGallery_TextProperties> : object // Text properties for photo gallery
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_style : string
    font_weight : string
    text_decoration : string
columns : integer format="int32"
corner_radius : string
hover <PhotoGalleryWidgetProps_Hover> : object // Hover properties for PHOTO_GALLERY widget
  image <PhotoGalleryWidgetProps_ImageHover> : object // Image hover properties for PHOTO_GALLERY widget
    effect : string enum=["NONE", "ZOOM_OUT", "GRAYSCALE", "REVERSE_GRAYSCALE", "BLUR", "GRAYSCALE_BLUR", "OPACITY", "SHINE"]
image <PhotoGalleryWidgetProps_ImageStyles> : object // Image styles for PHOTO_GALLERY widget
  animation : string enum=["NONE", "BOUNCE", "FLASH", "PULSE", "RUBBER_BAND", "SHAKE", "SWING", "TADA", "WOBBLE", "BOUNCE_IN", "BOUNCE_IN_LEFT", "BOUNCE_IN_RIGHT", "FADE_IN", "FADE_IN_LEFT", "FADE_IN_RIGHT", "FADE_IN_UP", "FLIP_IN_X", "FLIP_IN_Y", "ROTATE_IN", "ROTATE_IN_DOWN_LEFT", "ROTATE_IN_DOWN_RIGHT", "ROTATE_IN_UP_LEFT", "ROTATE_IN_UP_RIGHT", "ROLL_IN", "ZOOM_IN", "ZOOM_IN_UP", "SLIDE_IN_DOWN", "SLIDE_IN_LEFT", "SLIDE_IN_RIGHT"] // Animation options shared across widgets
  size : string enum=["cover", "contain"]
layout : string enum=["SQUARE", "CLASSIC_ROUNDED", "CLASSIC_DROPS", "VERTICAL", "VERTICAL_ROUNDED", "PANORAMIC", "ASYMMETRIC_2", "ASYMMETRIC_3", "PINTEREST", "PINTEREST_ROUNDED"]
visible_rows : integer format="int32"
```

### PRODUCT_CUSTOMIZATIONS

- Get/Base schema: `ProductCustomizationsWidgetElementRDTV2`; schema title: not found; schema description: not found
- Insert schema: `ProductCustomizationsWidgetInsertElementRDTV2`; Update (PUT single): `ProductCustomizationsWidgetUpdateElementRDTV2`; Batch update: `BatchProductCustomizationsWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<ProductCustomizationsWidgetProps_Data>` - Data properties for PRODUCT_CUSTOMIZATIONS widget
(empty object - no data fields)

**props.style** `<ProductCustomizationsWidgetProps_Style>` - Style properties for PRODUCT_CUSTOMIZATIONS widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
checkbox : object -> see shared <Styles_BoxProperties>
checkbox_checked <ProductCustomizationsWidgetProps_CheckedProperties> : object // Checked checkbox appearance
  background_color : string // Background color
  border : object -> see shared <Styles_ContainerBorder>
  icon_color : string // Check mark color
checkbox_label : object -> see shared <Styles_BasicTextProperties>
checkbox_layout <ProductCustomizationsWidgetProps_ChoicesLayoutProperties> : object // Checkbox choices layout
  columns : integer minimum=1 maximum=3 format="int32" // Columns on desktop, 1 to 3
  direction : string enum=["ltr", "rtl"] // Box left (ltr) or right (rtl) of its name
checkbox_paid_addon : object -> see shared <Styles_BasicTextProperties>
file_upload_paid_addon : object -> see shared <Styles_BasicTextProperties>
frame <ProductCustomizationsWidgetProps_FrameProperties> : object // Customizations frame appearance
  background_color : string // Background color
  border : object -> see shared <Styles_ContainerBorder>
  gap : string // Space between customizations
quantity_stepper : object -> see shared <Styles_BoxProperties>
text_field : object -> see shared <Styles_BoxProperties>
text_field_counter : object -> see shared <Styles_BasicTextProperties>
text_field_paid_addon : object -> see shared <Styles_BasicTextProperties>
text_field_placeholder : object -> see shared <Styles_BasicTextProperties>
text_field_text : object -> see shared <Styles_BasicTextProperties>
title : object -> see shared <Styles_BasicTextProperties>
upload_button <ProductCustomizationsWidgetProps_UploadButtonProperties> : object // Upload button appearance
  background_color : string // Background color
  border : object -> see shared <Styles_ContainerBorder>
  box_shadow : string // CSS box-shadow
  height : string // Button height
  hover <AddToCartWidgetProps_ButtonHover> : object // Button appearance on hover
    background <AddToCartWidgetProps_ButtonBackground> : object // Button background
      color : string // Background color
    border <AddToCartWidgetProps_ButtonBorderColor> : object // Button border color
      color : string // Border color - one to four colors, as in CSS border-color
    text <AddToCartWidgetProps_ButtonTextHover> : object // Button text appearance on hover
      color : string // Text color
      font_style : string // Font style
      font_weight : string // Font weight
      text_decoration : string // Text decoration
  icon_color : string // Upload icon color
  show_icon : boolean // Show the upload icon
  text : object -> see shared <Styles_BasicTextProperties>
  width : string // Button width
```

### PRODUCT_GALLERY

- Get/Base schema: `ProductGalleryWidgetElementRDTV2`; schema title: not found; schema description: not found
- Insert schema: `ProductGalleryWidgetInsertElementRDTV2`; Update (PUT single): `ProductGalleryWidgetUpdateElementRDTV2`; Batch update: `BatchProductGalleryWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<ProductGalleryWidgetProps_Data>` - Settings of the PRODUCT_GALLERY widget
```
button_action : string enum=["ADD_TO_CART", "GO_TO_PAGE"] // What the item button does: GO_TO_PAGE opens the product page, ADD_TO_CART adds the product to the cart (a product with options, customizations or a shopper-set price opens its page instead). Absent: GO_TO_PAGE
button_text : string // Text of the item button
content <ProductGalleryWidgetProps_Content> : object // What the PRODUCT_GALLERY widget lists, as the editor's content panel offers it
  category_id : string // The category of scope IN_CATEGORY
  in_stock : boolean // Products of scope ALL: true lists those in stock only, false those out of stock only. Absent: both
  on_sale : boolean // Products of scope ALL: true lists those on sale only, false those not on sale. Absent: both
  scope : string enum=["ALL", "TOP_LEVEL", "IN_CATEGORY", "CURRENT_CATEGORY"] // Which of them. ALL: every product, or every category at any level (subcategories included). TOP_LEVEL: the categories without a parent (CATEGORIES only). IN_CATEGORY: the products of category_id, in that category's own order, or its subcategories. CURRENT_CATEGORY: the products or subcategories of the category a store category page shows (such pages only). Absent: ALL
  sort : string enum=["STORE_ORDER", "NAME", "PRICE_LOW_TO_HIGH", "PRICE_HIGH_TO_LOW", "NEWEST", "OLDEST", "RECENTLY_UPDATED"] // Order of the products of scope ALL. Absent: STORE_ORDER
  type : string enum=["PRODUCTS", "CATEGORIES"] // PRODUCTS, the store's products, or CATEGORIES, its categories. Absent: PRODUCTS
on_sale_text : string // Banner text on a product on sale. Absent: the store's default
options_button_text : string // Button text for a product that has to be opened before it can be added to the cart; ADD_TO_CART only. Absent: the store's default
paginate : boolean // Page through the items beyond visible_rows with page links. Absent: the runtime's default
show_button : boolean // Show the item button. Absent: the runtime's default, which hides it
show_hover_image : boolean // Show the product's second image while the pointer is over the item. Absent: the runtime's default
show_price : boolean // Show the product price. Absent: shown
show_sku : boolean // Show the product SKU. Absent: hidden
show_title : boolean // Show the product name. Absent: shown
sold_out_text : string // Banner text on a sold-out product. Absent: the store's default
visible_rows : integer minimum=1 format="int32" // Rows of items shown at once; the rest paginate. Absent: the editor default, 1
```

**props.style** `<ProductGalleryWidgetProps_Style>` - Style properties for the PRODUCT_GALLERY widget
Common style keys present: `alignment, animation, flex, size, spacing`
```
auto_adjust_columns : boolean // Fit the columns to the gallery's width
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{caption,flex,hidden,image_style} mobile:{animation,caption,flex,hidden,image_style} tablet:{caption,flex,hidden,image_style}
caption <ProductGalleryWidgetProps_Caption> : object // Caption properties for the PRODUCT_GALLERY widget: the texts and button under or over each item, as the PHOTO_GALLERY's, plus the product's price, SKU and price information
  border <PhotoGalleryWidgetProps_CaptionBorder> : object // Border properties for PHOTO_GALLERY widget caption
    color : string
    width : string
  description <PhotoGallery_TextProperties> : object // Text properties for photo gallery
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_style : string
    font_weight : string
    text_decoration : string
  display : string enum=["BELOW", "OVER", "ON_HOVER"]
  hover <PhotoGalleryWidgetProps_CaptionHover> : object // Hover properties for PHOTO_GALLERY widget caption
    background <PhotoGalleryWidgetProps_CaptionBackground> : object // Background properties for PHOTO_GALLERY widget caption
      color : string
  padding : string
  position : string enum=["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
  price <PhotoGallery_TextProperties> : object // Text properties for photo gallery
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_style : string
    font_weight : string
    text_decoration : string
  price_info <PhotoGallery_TextProperties> : object // Text properties for photo gallery
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_style : string
    font_weight : string
    text_decoration : string
  sku <PhotoGallery_TextProperties> : object // Text properties for photo gallery
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_style : string
    font_weight : string
    text_decoration : string
  title <PhotoGallery_TextProperties> : object // Text properties for photo gallery
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_style : string
    font_weight : string
    text_decoration : string
columns : integer minimum=1 maximum=6 format="int32" // Items per row, 1 to 6. Absent: the editor default, 3
corner_radius : string // Corner radius of the item images
hover <PhotoGalleryWidgetProps_Hover> : object // Hover properties for PHOTO_GALLERY widget
  image <PhotoGalleryWidgetProps_ImageHover> : object // Image hover properties for PHOTO_GALLERY widget
    effect : string enum=["NONE", "ZOOM_OUT", "GRAYSCALE", "REVERSE_GRAYSCALE", "BLUR", "GRAYSCALE_BLUR", "OPACITY", "SHINE"]
image <PhotoGalleryWidgetProps_ImageStyles> : object // Image styles for PHOTO_GALLERY widget
  animation : string enum=["NONE", "BOUNCE", "FLASH", "PULSE", "RUBBER_BAND", "SHAKE", "SWING", "TADA", "WOBBLE", "BOUNCE_IN", "BOUNCE_IN_LEFT", "BOUNCE_IN_RIGHT", "FADE_IN", "FADE_IN_LEFT", "FADE_IN_RIGHT", "FADE_IN_UP", "FLIP_IN_X", "FLIP_IN_Y", "ROTATE_IN", "ROTATE_IN_DOWN_LEFT", "ROTATE_IN_DOWN_RIGHT", "ROTATE_IN_UP_LEFT", "ROTATE_IN_UP_RIGHT", "ROLL_IN", "ZOOM_IN", "ZOOM_IN_UP", "SLIDE_IN_DOWN", "SLIDE_IN_LEFT", "SLIDE_IN_RIGHT"] // Animation options shared across widgets
  size : string enum=["cover", "contain"]
layout : string enum=["SQUARE", "CLASSIC_ROUNDED", "CLASSIC_DROPS", "VERTICAL", "VERTICAL_ROUNDED", "PANORAMIC", "ASYMMETRIC_2", "ASYMMETRIC_3", "PINTEREST", "PINTEREST_ROUNDED"] // Gallery layout. Absent: the editor default, SQUARE
on_sale_banner <ProductGalleryWidgetProps_Banner> : object // A product banner (on sale, sold out) of the PRODUCT_GALLERY widget
  background_color : string
  border : object -> see shared <Styles_Border>
  text : object -> see shared <Styles_BasicTextProperties>
sold_out_banner <ProductGalleryWidgetProps_Banner> : object // A product banner (on sale, sold out) of the PRODUCT_GALLERY widget
  background_color : string
  border : object -> see shared <Styles_Border>
  text : object -> see shared <Styles_BasicTextProperties>
```

### PRODUCT_PRICE

- Get/Base schema: `ProductPriceWidgetElementRDTV2`; schema title: Product price widget; schema description: not found
- Insert schema: `ProductPriceWidgetInsertElementRDTV2`; Update (PUT single): `ProductPriceWidgetUpdateElementRDTV2`; Batch update: `BatchProductPriceWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<ProductPriceWidgetProps_Data>` - Data properties for PRODUCT_PRICE widget
(empty object - no data fields)

**props.style** `<ProductPriceWidgetProps_Style>` - Style properties for PRODUCT_PRICE widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
compare_at_price : object -> see shared <Styles_BasicTextProperties>
frame <ProductPriceWidgetProps_FrameProperties> : object // Product price frame appearance
  direction : string enum=["ltr", "rtl"] // Text direction
  text_align : string enum=["left", "center", "right"] // Horizontal alignment of the price and the notes under it
price : object -> see shared <Styles_BasicTextProperties>
```

### PRODUCT_PRICE_OPTIONS

- Get/Base schema: `ProductPriceOptionsWidgetElementRDTV2`; schema title: Product price options widget; schema description: not found
- Insert schema: `ProductPriceOptionsWidgetInsertElementRDTV2`; Update (PUT single): `ProductPriceOptionsWidgetUpdateElementRDTV2`; Batch update: `BatchProductPriceOptionsWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<ProductPriceOptionsWidgetProps_Data>` - Data properties for PRODUCT_PRICE_OPTIONS widget
(empty object - no data fields)

**props.style** `<ProductPriceOptionsWidgetProps_Style>` - Style properties for PRODUCT_PRICE_OPTIONS widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
expiration : object -> see shared <Styles_BasicTextProperties>
name : object -> see shared <Styles_BasicTextProperties>
option : object -> see shared <Styles_BoxProperties>
price_and_frequency : object -> see shared <Styles_BasicTextProperties>
radio_button <ProductPriceOptionsWidgetProps_RadioButtonProperties> : object // Radio button appearance
  background_color : string // Background color of the radio button's circle
  border : object -> see shared <Styles_ContainerBorder>
  selected_color : string // Color of the dot inside the selected option's radio button
tag_line : object -> see shared <Styles_BasicTextProperties>
title : object -> see shared <Styles_BasicTextProperties>
```

### REPEATER

- Get/Base schema: `RepeaterElementRDTV2`; schema title: not found; schema description: not found
- Insert schema: `RepeaterInsertElementRDTV2`; Update (PUT single): `RepeaterUpdateElementRDTV2`; Batch update: `BatchRepeaterUpdateRDTV2`
- connected_data: Insert=`RepeaterElementBinding`, Update=`RepeaterElementBinding`, Batch=`RepeaterElementBinding`, Get=`RepeaterElementBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<InnerColumnElementProps_Data>` - Data properties for INNER_COLUMN element
(empty object - no data fields)

**props.style** `<CommonInnerColumnStyleProps>` 
Common style keys present: `align_content, align_items, alignment, animation, border, box_shadow, column_gap, flex, flex_direction, flex_wrap, hover_effect, justify_content, row_gap, size`
```
background : object -> see shared <Styles_ContainerBackground>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_content,align_items,alignment,animation,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing} tablet:{align_content,align_items,alignment,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing}
spacing : object -> see shared <Styles_ContainerSpacing>
```

### REPEATER_ITEM

- Get/Base schema: `RepeaterItemElementRDTV2`; schema title: not found; schema description: not found
- Insert schema: `RepeaterItemInsertElementRDTV2`; Update (PUT single): `RepeaterItemUpdateElementRDTV2`; Batch update: `BatchRepeaterItemUpdateRDTV2`
- connected_data: Insert=`RepeaterItemBinding`, Update=`RepeaterItemBinding`, Batch=`RepeaterItemBinding`, Get=`RepeaterItemBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<InnerColumnElementProps_Data>` - Data properties for INNER_COLUMN element
(empty object - no data fields)

**props.style** `<CommonInnerColumnStyleProps>` 
Common style keys present: `align_content, align_items, alignment, animation, border, box_shadow, column_gap, flex, flex_direction, flex_wrap, hover_effect, justify_content, row_gap, size`
```
background : object -> see shared <Styles_ContainerBackground>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_content,align_items,alignment,animation,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing} tablet:{align_content,align_items,alignment,column_gap,flex,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing}
spacing : object -> see shared <Styles_ContainerSpacing>
```

### SECTION

- Get/Base schema: `SectionElementRDTV2`; schema title: Section; schema description: not found
- Insert schema: `SectionInsertElementRDTV2`; Update (PUT single): `SectionUpdateElementRDTV2`; Batch update: `BatchSectionUpdateRDTV2`
- connected_data: Insert=`SectionElementBinding`, Update=`SectionElementBinding`, Batch=`SectionElementBinding`, Get=`SectionElementBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<SectionElementProps_Data>` - Data properties for SECTION element
(empty object - no data fields)

**props.style** `<SectionElementProps_Style>` - Style properties for SECTION element
Common style keys present: `align_items, animation, border, box_shadow, column_gap, flex_direction, flex_wrap, hover_effect, justify_content, row_gap`
```
background : object -> see shared <Styles_ContainerBackground>
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{align_items,animation,column_gap,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing} tablet:{align_items,column_gap,flex_direction,flex_wrap,hidden,justify_content,row_gap,size,spacing}
size <Styles_SectionSize> : object // Size properties for section element
  max_width : string
  min_height : string
spacing : object -> see shared <Styles_ContainerSpacing>
```

### SHAPE

- Get/Base schema: `ShapeWidgetElementRDTV2`; schema title: Shape widget; schema description: not found
- Insert schema: `ShapeWidgetInsertElementRDTV2`; Update (PUT single): `ShapeWidgetUpdateElementRDTV2`; Batch update: `BatchShapeWidgetUpdateRDTV2`
- connected_data: Insert=`ShapeWidgetBinding`, Update=`ShapeWidgetBinding`, Batch=`ShapeWidgetBinding`, Get=`ShapeWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<ShapeWidgetProps_Data>` - Data properties for SHAPE widget
```
alt_text : string
description : string
link <ShapeWidgetProps_Link> : object // Link properties for SHAPE widget
  file : string
  href : string // Link destination, in the format of its type. PAGE and POPUP: '/path' ('/' for the home page). ANCHOR: '#anchor-id' on the same page, or '/path#anchor-id' and '/post-slug#anchor-id'; every page has '#dm' (top) and '#scroll_to_bottom' (bottom). DYNAMIC_PAGE: '/dynamic-page/item-slug'. BLOG_POST: '/post-slug' of a published post. URL: 'https://...', 'http://...' or 'ftp://...' with a public host name. EMAIL: 'mailto:' and one address. CALL: 'tel:' and a phone number such as +14155550132 or (415) 555-0132. FILE: the URL of a file uploaded to the site. CLOSE_POPUP (inside a popup only), BACK_TO_TOP and SCROLL_TO_BOTTOM: '#'. NATIVE_STORE_DYNAMIC_PAGE: '#dm-store-page:product:<product id>' or '#dm-store-page:category:<category id>'. NATIVE_STORE_ADD_TO_CART: '#dm-add-to-cart:<product id>'. PRODUCT: '#dm-ecwid:product:<product id>', '#dm-ecwid:category:<category id>', '#dm-ecwid:cart' or '#dm-ecwid:account'. MEMBERSHIP_CHECKOUT: '#dm-membership:<plan id>'. The page, post, item or plan must exist; an anchor need not exist yet, as it is often added in the same or a later request. Reads return the same format, and a link sent back exactly as read is kept as it is.
  popup_target : string
  raw_url : string
  rel : string // Space-separated rel tokens from nofollow, ugc and sponsored. URL links only.
  target : string // Where the link opens: _self (the default) or _blank. URL links only; a FILE link always opens in a new tab and accepts only _blank.
  type : string // Link type, in any case; reads return it in upper case. One of PAGE, POPUP, CLOSE_POPUP, ANCHOR, DYNAMIC_PAGE, URL, EMAIL, CALL, FILE, BACK_TO_TOP, SCROLL_TO_BOTTOM, BLOG_POST, NATIVE_STORE_DYNAMIC_PAGE, NATIVE_STORE_ADD_TO_CART, PRODUCT (a link to the site's Ecwid store), MEMBERSHIP_CHECKOUT. BACK_TO_TOP and SCROLL_TO_BOTTOM are for BUTTON and ICON only, MEMBERSHIP_CHECKOUT for BUTTON only. Optional when the href names one type: 'mailto:' is EMAIL, 'tel:' is CALL, the URL of a file uploaded to the site is FILE, another web address is URL, '#id' and '/path#id' are ANCHOR, a store or membership marker is its type, and '/path' is the page, popup, blog post or dynamic page item it names. Required for '#'.
  value : string
shape_type : string enum=["POLYGON", "RECTANGLE", "CIRCLE", "TRIANGLE", "STAR", "BADGE", "RIBBON_EDGE", "PARALLELOGRAM", "FLAG", "RHOMBUS", "CURVED_BOTTOM_SHIELD", "ROUNDED_SQUARE", "RING", "LEFT_DROP", "SPEECH_BUBBLE", "SHIELD", "WAVY_CIRCLE", "BLOB", "BEAN", "PEBBLE"]
show_description : boolean
show_title : boolean
title : string
tooltip : string
```

**props.style** `<ShapeWidgetProps_Style>` - Style properties for SHAPE widget
Common style keys present: `alignment, animation, flex, size, spacing`
```
border <ShapeWidgetProps_Border> : object // Border properties for SHAPE widget
  color : string
  width : string
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,flex,hidden,size,spacing,text_container} tablet:{alignment,flex,hidden,size,spacing,text_container}
fill : string
hover <ShapeWidgetProps_Hover> : object // Hover properties for SHAPE widget
  effect : string enum=["NONE", "ZOOM_OUT", "OPACITY", "FLOAT", "FORWARD", "GRAYSCALE", "REVERSE_GRAYSCALE", "BLUR", "GRAYSCALE_BLUR"] // Hover effect options for widgets
image <ShapeWidgetProps_Image> : object // Image properties for SHAPE widget
  position : string
  url : string
overlay <ShapeWidgetProps_Overlay> : object // Overlay properties for SHAPE widget
  color : string
  enabled : boolean
  opacity : string // Overlay opacity as a string on a 0-100 scale (e.g. "50"). Diverges from Styles_BackgroundOverlay.opacity, which is a number on a 0-1 scale.
shadow <ShapeWidgetProps_Shadow> : object // Shadow properties for SHAPE widget
  enabled : boolean
text_container <ShapeWidgetProps_TextContainerProperties> : object // Common responsive style overrides (alignment, size, spacing)
  description <ShapeWidgetProps_TextProperties> : object // Text properties for elements
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_size : string
    font_style : string
    font_weight : string
    text_align : string enum=["left", "center", "right"]
    text_decoration : string
  position : string enum=["top left", "top center", "top right", "center left", "center center", "center right", "bottom left", "bottom center", "bottom right"]
  title <ShapeWidgetProps_TextProperties> : object // Text properties for elements
    color : string
    direction : string enum=["ltr", "rtl"]
    font_family : string
    font_size : string
    font_style : string
    font_weight : string
    text_align : string enum=["left", "center", "right"]
    text_decoration : string
```

### SOCIAL_ICONS

- Get/Base schema: `SocialIconsWidgetElementRDTV2`; schema title: Social icons widget; schema description: not found
- Insert schema: `SocialIconsWidgetInsertElementRDTV2`; Update (PUT single): `SocialIconsWidgetUpdateElementRDTV2`; Batch update: `BatchSocialIconsWidgetUpdateRDTV2`
- connected_data: Insert=`SocialIconsWidgetBinding`, Update=`SocialIconsWidgetBinding`, Batch=`SocialIconsWidgetBinding`, Get=`SocialIconsWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<SocialIconsWidgetProps_Data>` - Data properties for SOCIAL_ICONS widget
```
networks* : array minItems=1
  [items] <SocialIconsWidgetProps_Network> : object // A social network entry. Exactly one of `platform` (built-in) or `customIcon` (custom) must be set.
    custom_icon <SocialIconsWidgetProps_CustomIcon> : object // A custom social icon: raw (decoded) SVG markup plus an optional background color.
      background_color : string
      svg* : string minLength=1
    platform : string enum=["facebook", "twitter", "instagram", "youtube", "linkedin", "pinterest", "tiktok", "snapchat", "whatsapp", "vimeo", "reddit", "yelp", "tripadvisor", "foursquare", "google_my_business", "waze", "rss", "email", "phone", "google_plus"]
    url : string
```

**props.style** `<SocialIconsWidgetProps_Style>` - Style properties for SOCIAL_ICONS widget
Common style keys present: `alignment, animation, flex, spacing`
```
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{alignment,animation,flex,hidden,icon,size,spacing} tablet:{alignment,flex,hidden,icon,size,spacing}
icon <SocialIconsWidgetProps_Icon> : object // Icon properties for SOCIAL_ICONS widget
  alignment : string
  hover <SocialIconsWidgetProps_Icon_Hover> : object // Hover properties for SOCIAL_ICONS widget icon
    effect : string enum=["NONE", "ZOOM_OUT", "OPACITY", "FLOAT", "FORWARD", "GRAYSCALE", "REVERSE_GRAYSCALE", "BLUR", "GRAYSCALE_BLUR"] // Hover effect options for widgets
  size : string
  spacing : string
size <SocialIconsWidgetProps_Size> : object // Size properties for SOCIAL_ICONS widget
  width : string
```

### SPACER

- Get/Base schema: `SpacerWidgetElementRDTV2`; schema title: Spacer widget; schema description: not found
- Insert schema: `SpacerWidgetInsertElementRDTV2`; Update (PUT single): `SpacerWidgetUpdateElementRDTV2`; Batch update: `BatchSpacerWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<SpacerWidgetProps_Data>` - Data properties for SPACER widget
(empty object - no data fields)

**props.style** `<SpacerWidgetProps_Style>` - Style properties for SPACER widget
Common style keys present: `animation, flex, size`
```
breakpoint_overrides : object  [breakpoint overrides; keys only] desktop:{hidden} mobile:{animation,flex,hidden,size} tablet:{flex,hidden,size}
```

### TABLE

- Get/Base schema: `TableWidgetElementRDTV2`; schema title: Table widget; schema description: not found
- Insert schema: `TableWidgetInsertElementRDTV2`; Update (PUT single): `TableWidgetUpdateElementRDTV2`; Batch update: `BatchTableWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<TableWidgetProps_Data>` - Data properties for TABLE widget
```
first_column : boolean
header_row <Row> : object
  cells* : array
    [items] <Cell> : object
      link : object -> see shared <Link>
      value : string
layout : string enum=["scroll"]
rows : array
  [items] <Row> : object
    cells* : array
      [items] <Cell> : object
        link : object -> see shared <Link>
        value : string
```

**props.style** `<TableWidgetProps_Style>` - Style properties for TABLE widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
(no widget-specific keys)

### TEXT_INPUT

- Get/Base schema: `TextInputWidgetElementRDTV2`; schema title: Text input widget; schema description: not found
- Insert schema: `TextInputWidgetInsertElementRDTV2`; Update (PUT single): `TextInputWidgetUpdateElementRDTV2`; Batch update: `BatchTextInputWidgetUpdateRDTV2`
- connected_data: Insert=`none`, Update=`none`, Batch=`none`, Get=`none` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<TextInputWidgetProps_Data>` - Data properties for TEXT_INPUT widget
```
is_required : boolean
label : string
placeholder : string
show_label* : boolean
type* : string enum=["shorttext", "textarea", "phone", "email", "number"]
```

**props.style** `<TextInputWidgetProps_Style>` - Style properties for TEXT_INPUT widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
```
field <TextInputWidgetProps_Field> : object // Style properties for field if the TEXT_INPUT widget
  background_color : string
  border : object -> see shared <Styles_Border>
input_text : object -> see shared <Styles_BasicTextProperties>
label : object -> see shared <Styles_BasicTextProperties>
layout <TextInputWidgetProps_Layout> : object // Layout properties for TEXT_INPUT widget
  direction : string enum=["ltr", "rtl"]
placeholder_text : object -> see shared <Styles_BasicTextProperties>
```

### UNKNOWN

- Get/Base schema: `UnsupportedWidgetElementRDTV2`; schema title: Unsupported widget; schema description: not found
- Insert schema: NONE (not insertable); Update (PUT single): NONE; Batch update: NONE
- connected_data: Insert=`-`, Update=`-`, Batch=`-`, Get=`none` (`none` = property absent from that schema; `-` = no schema)
- props.data: not present
- props.style: not present

### VIDEO

- Get/Base schema: `VideoWidgetElementRDTV2`; schema title: Video widget; schema description: not found
- Insert schema: `VideoWidgetInsertElementRDTV2`; Update (PUT single): `VideoWidgetUpdateElementRDTV2`; Batch update: `BatchVideoWidgetUpdateRDTV2`
- connected_data: Insert=`VideoWidgetBinding`, Update=`VideoWidgetBinding`, Batch=`VideoWidgetBinding`, Get=`VideoWidgetBinding` (`none` = property absent from that schema; `-` = no schema)

**props.data** `<VideoWidgetProps_Data>` - Data properties for VIDEO widget
```
autoplay : boolean
controls : boolean
loop : boolean
muted : boolean
poster : string
src : string
upload_date : string format="date-time"
video_description : string
video_text : string
```

**props.style** `<VideoWidgetProps_Style>` - Style properties for VIDEO widget
Common style keys present: `alignment, animation, breakpoint_overrides, flex, size, spacing`
(no widget-specific keys)

## 8. connected_data (data binding)

### 8.1 General mechanics (all from schema descriptions)

- Where: top-level `connected_data` on an element (types in table 4), shaped `{ "data": {...}, "style": {...} }` mirroring `props`. Each leaf is a binding object `{ "source": <enum>, "field": <string> }`. Remove the element to disconnect (paragraph description); a way to unbind in place: "not found".
- `source` enum (exact): `CONTENT_LIBRARY`, `DYNAMIC_PAGE`, `COLLECTION_ITEM`, `REPEATER_ITEM`, `SITE_TEXT`, `SITE_IMAGES`. `source` is "optional inside a list item mapping, where it defaults to COLLECTION_ITEM - required everywhere else".
- `field*` (required, minLength 1) path format, verbatim: "Field key within the source. For CONTENT_LIBRARY, three namespace roots mirror the Content Library resource: business_data.{name|logo_url} for global business data; location_data.{business_hours|logo_url|phones.{label}|emails.{label}|social_accounts.{network}} for the primary location; and additional_locations.{id}.{field} for a specific location by numeric id (e.g. "additional_locations.12345.phones.Office"). Labels are matched case-insensitively and echoed lowercase. A whole location (a LOCATION slot, e.g. the MAP address) is the bare root: location_data for the primary location, additional_locations.{id} for a specific one. A whole social-accounts list (a SOCIAL_ACCOUNTS slot, e.g. the SOCIAL_ICONS networks) is social_accounts with no network: location_data.social_accounts or additional_locations.{id}.social_accounts. business_data.* is global-only and cannot be scoped to a location. There are two logos: location_data.logo_url is that location's, business_data.logo_url is the site's own. For DYNAMIC_PAGE: the collection field name. For COLLECTION_ITEM, valid only in the item of a list: the name of a field of that list's collection. For REPEATER_ITEM, valid only on an element in the template of a repeater (a REPEATER_ITEM element, or the first item of an ADVANCED_TABS or ADVANCED_ACCORDION that has connected_data.repeat): the name of a field of that repeater's collection. For SITE_TEXT, mirroring the Content Library resource's site_texts: overview, about_us or services for the fixed texts, and custom.{label} for a custom one (e.g. "custom.tagline"); echoed lowercase. For SITE_IMAGES: the site image's label (case-sensitive). The site logo is not here - it is CONTENT_LIBRARY business_data.logo_url"
- Binding type per prop: TextBinding (text), LinkBinding (link), ImageBinding (image), PhoneBinding (CLICK_TO_CALL.phone_number), EmailBinding (EMAIL.email), LocationBinding (MAP.address), IconBinding (ICON.icon), VideoBinding (VIDEO.src), SocialAccountsBinding (SOCIAL_ICONS.networks). All have the same two fields (`field*`, `source`); only the description of `source` differs ("Where the <thing> comes from").
- List bindings (`ListBinding...`): `{ source*: COLLECTION|DYNAMIC_PAGE|REPEATER_ITEM, collection: string, field: string, query: CollectionQuery, item: {per-item field bindings} }`. `collection`: "Site collection name; required when source is COLLECTION. The ordinary case - use this on any page not itself bound to a collection row". `field`: "Collection-typed field of a row - an inner collection; required when source is DYNAMIC_PAGE (the current row of the page's dynamic collection) or REPEATER_ITEM (the row of the repeater whose template holds the element)".
- `CollectionQuery`: `filters[]` {`field*`, `operator*` enum EQUALS|NOT_EQUAL|GREATER_THAN|GREATER_OR_EQUAL|LESS_THAN|LESS_OR_EQUAL|ONE_OF|NOT_IN|BETWEEN|CONTAINS_ALL, `values[]` strings ("Single-valued operators take a one-element list. For a select field these are option names, as listed by the binding-options endpoint"), `dynamic_value`{`field*`: field of the page's own row}}, `sort[]` {`field*`, `order*` ASC|DESC}, `limit` int32 min 1.
- PARAGRAPH special cases: `connected_data.data.content` (TextBinding) binds the whole paragraph; typography then comes from `style.text` ("Accepted and returned only when connected_data.data.content is set; unbound text is styled inline in data.content"). Inline per-value binding inside HTML: `<span data-source="CONTENT_LIBRARY" data-field="business_data.name">Acme</span>` (use `div` instead of `span` if the value contains block tags); the element text is a fallback replaced at render ("never edit it to change the data"). "Not allowed together with connected_data.data.content on the same paragraph."
- `repeat` (REPEATER: `CollectionBinding`; ADVANCED_TABS / ADVANCED_ACCORDION: `ListBindingRepeatableLayoutItemBinding` with `item.title: TextBinding`) turns the first item/REPEATER_ITEM into a template.
- Valid-value discovery: binding-options endpoints (section 1). Which props accept which binding: determined by the binding schema below.

### 8.2 Binding schemas per type (trimmed; sub-schemas are expanded once at the top)

```
## binding shared defs
CollectionQuery <CollectionQuery> : object // Filter, sort and limit applied when populating a list from a collection
  filters : array
    [items] : object -> see shared <CollectionQuery_Filter>
  limit : integer minimum=1 format="int32" // Maximum number of items to populate
  sort : array
    [items] : object -> see shared <CollectionQuery_Sort>
CollectionQuery_Filter <CollectionQuery_Filter> : object // Condition a row must satisfy to populate the list
  dynamic_value : object -> see shared <CollectionQuery_FilterDynamicValue>
  field* : string minLength=1 // Collection field to filter on
  operator* : string enum=["EQUALS", "NOT_EQUAL", "GREATER_THAN", "GREATER_OR_EQUAL", "LESS_THAN", "LESS_OR_EQUAL", "ONE_OF", "NOT_IN", "BETWEEN", "CONTAINS_ALL"] // How the field is compared. Which operators a field accepts depends on its type; the binding-options endpoint lists the legal set per field
  values : array // Fixed values to compare against. Single-valued operators take a one-element list. For a select field these are option names, as listed by the binding-options endpoint
    [items] : string
CollectionQuery_FilterDynamicValue <CollectionQuery_FilterDynamicValue> : object // Filter value taken from the row the current page is bound to
  field* : string minLength=1 // Field of that row supplying the value — a field of the page's own collection, not of the collection being filtered
CollectionQuery_Sort <CollectionQuery_Sort> : object // Sort directive for a collection query
  field* : string minLength=1 // Collection field to sort by
  order* : string enum=["ASC", "DESC"]
CommonInnerColumnStyleBinding <CommonInnerColumnStyleBinding> : object // Data bindings for inner-column style props
  background : object -> see shared <ContainerBackgroundBinding>
ContainerBackgroundBinding <ContainerBackgroundBinding> : object // Data bindings for a container background
  image : object -> see shared <ImageBinding>
  slideshow : object -> see shared <ContainerBackgroundBinding_Slideshow>
ContainerBackgroundBinding_Slide <ContainerBackgroundBinding_Slide> : object // Maps a collection row onto one background slide
  image : object -> see shared <ImageBinding>
ContainerBackgroundBinding_Slideshow <ContainerBackgroundBinding_Slideshow> : object // Data bindings for a container background slideshow
  slides : object -> see shared <ListBindingContainerBackgroundBinding_Slide>
ImageBinding <ImageBinding> : object // Binds an image prop to a dynamic data field
  field* : string minLength=1 // Field key within the source. For CONTENT_LIBRARY, three namespace roots mirror the Content Library resource: business_data.{name|logo_url} for global business data; location_data.{business_hours|logo_url|phones.{label}|emails.{label}|social_accounts.{network}} for the primary location; and additional_locations.{id}.{field} for a specific location by numeric id (e.g. "additional_locations.12345.phones.Office"). Labels are matched case-insensitively and echoed lowercase. A whole location (a LOCATION slot, e.g. the MAP address) is the bare root: location_data for the primary location, additional_locations.{id} for a specific one. A whole social-accounts list (a SOCIAL_ACCOUNTS slot, e.g. the SOCIAL_ICONS networks) is social_accounts with no network: location_data.social_accounts or additional_locations.{id}.social_accounts. business_data.* is global-only and cannot be scoped to a location. There are two logos: location_data.logo_url is that location's, business_data.logo_url is the site's own. For DYNAMIC_PAGE: the collection field name. For COLLECTION_ITEM, valid only in the item of a list: the name of a field of that list's collection. For REPEATER_ITEM, valid only on an element in the template of a repeater (a REPEATER_ITEM element, or the first item of an ADVANCED_TABS or ADVANCED_ACCORDION that has connected_data.repeat): the name of a field of that repeater's collection. For SITE_TEXT, mirroring the Content Library resource's site_texts: overview, about_us or services for the fixed texts, and custom.{label} for a custom one (e.g. "custom.tagline"); echoed lowercase. For SITE_IMAGES: the site image's label (case-sensitive). The site logo is not here — it is CONTENT_LIBRARY business_data.logo_url
  source : string enum=["CONTENT_LIBRARY", "DYNAMIC_PAGE", "COLLECTION_ITEM", "REPEATER_ITEM", "SITE_TEXT", "SITE_IMAGES"] // Where the image comes from; optional inside a list item mapping, where it defaults to COLLECTION_ITEM — required everywhere else
LinkBinding <LinkBinding> : object // Binds a link prop to a dynamic data field
  field* : string minLength=1 // (field path semantics: see 8.1 field*)
  source : string enum=["CONTENT_LIBRARY", "DYNAMIC_PAGE", "COLLECTION_ITEM", "REPEATER_ITEM", "SITE_TEXT", "SITE_IMAGES"] // Where the link value comes from; optional inside a list item mapping, where it defaults to COLLECTION_ITEM — required everywhere else
ListBindingContainerBackgroundBinding_Slide <ListBindingContainerBackgroundBinding_Slide> : object // Binds a list-valued prop to a collection and maps row fields onto its items
  collection : string // Site collection name; required when source is COLLECTION. The ordinary case — use this on any page not itself bound to a collection row
  field : string // Collection-typed field of a row — an inner collection; required when source is DYNAMIC_PAGE (the current row of the page's dynamic collection) or REPEATER_ITEM (the row of the repeater whose template holds the element)
  item : object -> see shared <ContainerBackgroundBinding_Slide>
  query : object -> see shared <CollectionQuery>
  source* : string enum=["COLLECTION", "DYNAMIC_PAGE", "REPEATER_ITEM"] // Where the list items come from
ListBindingRepeatableLayoutItemBinding <ListBindingRepeatableLayoutItemBinding> : object // Binds a list-valued prop to a collection and maps row fields onto its items
  collection : string // Site collection name; required when source is COLLECTION. The ordinary case — use this on any page not itself bound to a collection row
  field : string // Collection-typed field of a row — an inner collection; required when source is DYNAMIC_PAGE (the current row of the page's dynamic collection) or REPEATER_ITEM (the row of the repeater whose template holds the element)
  item : object -> see shared <RepeatableLayoutItemBinding>
  query : object -> see shared <CollectionQuery>
  source* : string enum=["COLLECTION", "DYNAMIC_PAGE", "REPEATER_ITEM"] // Where the list items come from
RepeatableLayoutItemBinding <RepeatableLayoutItemBinding> : object // Maps a collection row onto one repeated tab or accordion item
  title : object -> see shared <TextBinding>
TextBinding <TextBinding> : object // Binds a text prop to a dynamic data field
  field* : string minLength=1 // (field path semantics: see 8.1 field*)
  source : string enum=["CONTENT_LIBRARY", "DYNAMIC_PAGE", "COLLECTION_ITEM", "REPEATER_ITEM", "SITE_TEXT", "SITE_IMAGES"] // Where the text value comes from; optional inside a list item mapping, where it defaults to COLLECTION_ITEM — required everywhere else

## per-type bindings
AccordionWidgetBinding <AccordionWidgetBinding> : object // Data bindings for ACCORDION widget
  data <AccordionWidgetBinding_Data> : object // Data bindings for ACCORDION widget data props
    items_data <ListBindingAccordionWidgetBinding_AccordionItem> : object // Binds a list-valued prop to a collection and maps row fields onto its items
      collection : string // Site collection name; required when source is COLLECTION. The ordinary case — use this on any page not itself bound to a collection row
      field : string // Collection-typed field of a row — an inner collection; required when source is DYNAMIC_PAGE (the current row of the page's dynamic collection) or REPEATER_ITEM (the row of the repeater whose template holds the element)
      item <AccordionWidgetBinding_AccordionItem> : object // Per-item field bindings for ACCORDION items
        button <AccordionWidgetBinding_Button> : object // Bindings for an ACCORDION item's button
          text : object -> see shared <TextBinding>
        desc : object -> see shared <TextBinding>
        link : object -> see shared <LinkBinding>
        media <AccordionWidgetBinding_Media> : object // Bindings for an ACCORDION item's media
          alt : object -> see shared <TextBinding>
          img_src : object -> see shared <ImageBinding>
        title : object -> see shared <TextBinding>
      query : object -> see shared <CollectionQuery>
      source* : string enum=["COLLECTION", "DYNAMIC_PAGE", "REPEATER_ITEM"] // Where the list items come from

AdvancedAccordionElementBinding <AdvancedAccordionElementBinding> : object // Data bindings for ADVANCED_ACCORDION element
  repeat : object -> see shared <ListBindingRepeatableLayoutItemBinding>

AdvancedAccordionItemBinding <AdvancedAccordionItemBinding> : object // Data bindings for ADVANCED_ACCORDION_ITEM element
  style : object -> see shared <CommonInnerColumnStyleBinding>

AdvancedTabsElementBinding <AdvancedTabsElementBinding> : object // Data bindings for ADVANCED_TABS element
  repeat : object -> see shared <ListBindingRepeatableLayoutItemBinding>

AdvancedTabsItemBinding <AdvancedTabsItemBinding> : object // Data bindings for ADVANCED_TABS_ITEM element
  style : object -> see shared <CommonInnerColumnStyleBinding>

ButtonWidgetBinding <ButtonWidgetBinding> : object // Data bindings for BUTTON widget
  data <ButtonWidgetBinding_Data> : object // Data bindings for BUTTON widget data props
    link : object -> see shared <LinkBinding>
    text : object -> see shared <TextBinding>

ClickToCallWidgetBinding <ClickToCallWidgetBinding> : object // Data bindings for CLICK_TO_CALL widget
  data <ClickToCallWidgetBinding_Data> : object // Data bindings for CLICK_TO_CALL widget data props
    phone_number <PhoneBinding> : object // Binds a phone prop to a dynamic data phone number
      field* : string minLength=1 // (field path semantics: see 8.1 field*)
      source : string enum=["CONTENT_LIBRARY", "DYNAMIC_PAGE", "COLLECTION_ITEM", "REPEATER_ITEM", "SITE_TEXT", "SITE_IMAGES"] // Where the phone number comes from; optional inside a list item mapping, where it defaults to COLLECTION_ITEM — required everywhere else

ColumnElementBinding <ColumnElementBinding> : object // Data bindings for COLUMN element
  style <ColumnElementBinding_Style> : object // Data bindings for COLUMN style props
    background : object -> see shared <ContainerBackgroundBinding>

EmailWidgetBinding <EmailWidgetBinding> : object // Data bindings for EMAIL widget
  data <EmailWidgetBinding_Data> : object // Data bindings for EMAIL widget data props
    email <EmailBinding> : object // Binds an email prop to a dynamic data email address
      field* : string minLength=1 // (field path semantics: see 8.1 field*)
      source : string enum=["CONTENT_LIBRARY", "DYNAMIC_PAGE", "COLLECTION_ITEM", "REPEATER_ITEM", "SITE_TEXT", "SITE_IMAGES"] // Where the email address comes from; optional inside a list item mapping, where it defaults to COLLECTION_ITEM — required everywhere else

FormButtonsContainerElementBinding <FormButtonsContainerElementBinding> : object // Data bindings for FORM_BUTTONS_CONTAINER element
  style : object -> see shared <CommonInnerColumnStyleBinding>

FormElementBinding <FormElementBinding> : object // Data bindings for FORM_ELEMENT element
  style : object -> see shared <CommonInnerColumnStyleBinding>

FormStepElementBinding <FormStepElementBinding> : object // Data bindings for FORM_STEP element
  style : object -> see shared <CommonInnerColumnStyleBinding>

IconWidgetBinding <IconWidgetBinding> : object // Data bindings for ICON widget
  data <IconWidgetBinding_Data> : object // Data bindings for ICON widget data props
    alt : object -> see shared <TextBinding>
    icon <IconBinding> : object // Binds an icon prop to a dynamic page icon field
      field* : string minLength=1 // (field path semantics: see 8.1 field*)
      source : string enum=["CONTENT_LIBRARY", "DYNAMIC_PAGE", "COLLECTION_ITEM", "REPEATER_ITEM", "SITE_TEXT", "SITE_IMAGES"] // Where the icon comes from; optional inside a list item mapping, where it defaults to COLLECTION_ITEM — required everywhere else
    link : object -> see shared <LinkBinding>

ImageWidgetBinding <ImageWidgetBinding> : object // Data bindings for IMAGE widget
  data <ImageWidgetBinding_Data> : object // Data bindings for IMAGE widget data props
    alt : object -> see shared <TextBinding>
    link : object -> see shared <LinkBinding>
    src : object -> see shared <ImageBinding>

InnerColumnElementBinding <InnerColumnElementBinding> : object // Data bindings for INNER_COLUMN element
  style : object -> see shared <CommonInnerColumnStyleBinding>

MapWidgetBinding <MapWidgetBinding> : object // Data bindings for MAP widget
  data <MapWidgetBinding_Data> : object // Data bindings for MAP widget data props
    address <LocationBinding> : object // Binds a location prop to a dynamic data location
      field* : string minLength=1 // (field path semantics: see 8.1 field*)
      source : string enum=["CONTENT_LIBRARY", "DYNAMIC_PAGE", "COLLECTION_ITEM", "REPEATER_ITEM", "SITE_TEXT", "SITE_IMAGES"] // Where the location comes from; optional inside a list item mapping, where it defaults to COLLECTION_ITEM — required everywhere else

MediaSliderWidgetBinding <MediaSliderWidgetBinding> : object // Data bindings for MEDIA_SLIDER widget
  data <MediaSliderWidgetBinding_Data> : object // Data bindings for MEDIA_SLIDER widget data props
    slides_data <ListBindingMediaSliderWidgetBinding_SlideItem> : object // Binds a list-valued prop to a collection and maps row fields onto its items
      collection : string // Site collection name; required when source is COLLECTION. The ordinary case — use this on any page not itself bound to a collection row
      field : string // Collection-typed field of a row — an inner collection; required when source is DYNAMIC_PAGE (the current row of the page's dynamic collection) or REPEATER_ITEM (the row of the repeater whose template holds the element)
      item <MediaSliderWidgetBinding_SlideItem> : object // Per-slide field bindings for MEDIA_SLIDER slides
        button <MediaSliderWidgetBinding_Button> : object // Bindings for a MEDIA_SLIDER slide's button
          text : object -> see shared <TextBinding>
        desc : object -> see shared <TextBinding>
        link : object -> see shared <LinkBinding>
        media <MediaSliderWidgetBinding_Media> : object // Bindings for a MEDIA_SLIDER slide's media
          alt : object -> see shared <TextBinding>
          img_src : object -> see shared <ImageBinding>
        title : object -> see shared <TextBinding>
      query : object -> see shared <CollectionQuery>
      source* : string enum=["COLLECTION", "DYNAMIC_PAGE", "REPEATER_ITEM"] // Where the list items come from

ParagraphWidgetBinding <ParagraphWidgetBinding> : object // Data bindings for PARAGRAPH widget
  data <ParagraphWidgetBinding_Data> : object // Data bindings for PARAGRAPH widget data props
    content : object -> see shared <TextBinding>

PhotoGalleryWidgetBinding <PhotoGalleryWidgetBinding> : object // Data bindings for PHOTO_GALLERY widget
  data <PhotoGalleryWidgetBinding_Data> : object // Data bindings for PHOTO_GALLERY widget data props
    images <ListBindingPhotoGalleryWidgetBinding_ImageInfo> : object // Binds a list-valued prop to a collection and maps row fields onto its items
      collection : string // Site collection name; required when source is COLLECTION. The ordinary case — use this on any page not itself bound to a collection row
      field : string // Collection-typed field of a row — an inner collection; required when source is DYNAMIC_PAGE (the current row of the page's dynamic collection) or REPEATER_ITEM (the row of the repeater whose template holds the element)
      item <PhotoGalleryWidgetBinding_ImageInfo> : object // Per-item field bindings for PHOTO_GALLERY images
        alt : object -> see shared <TextBinding>
        button <PhotoGalleryWidgetBinding_Button> : object // Bindings for PHOTO_GALLERY item button
          link : object -> see shared <LinkBinding>
          text : object -> see shared <TextBinding>
        description <PhotoGalleryWidgetBinding_Description> : object // Bindings for PHOTO_GALLERY item description
          description : object -> see shared <TextBinding>
        src : object -> see shared <ImageBinding>
        title <PhotoGalleryWidgetBinding_Title> : object // Bindings for PHOTO_GALLERY item title
          title : object -> see shared <TextBinding>
      query : object -> see shared <CollectionQuery>
      source* : string enum=["COLLECTION", "DYNAMIC_PAGE", "REPEATER_ITEM"] // Where the list items come from

RepeaterElementBinding <RepeaterElementBinding> : object // Data bindings for REPEATER element
  repeat <CollectionBinding> : object // Binds a list to a collection, or to a collection-typed field of a dynamic page's row or of a repeater's row
    collection : string // Site collection name; required when source is COLLECTION. The ordinary case — use this on any page not itself bound to a collection row
    field : string // Collection-typed field of a row — an inner collection; required when source is DYNAMIC_PAGE (the current row of the page's dynamic collection) or REPEATER_ITEM (the row of the repeater whose template holds the element)
    query : object -> see shared <CollectionQuery>
    source* : string enum=["COLLECTION", "DYNAMIC_PAGE", "REPEATER_ITEM"] // Where the list items come from

RepeaterItemBinding <RepeaterItemBinding> : object // Data bindings for REPEATER_ITEM element
  style : object -> see shared <CommonInnerColumnStyleBinding>

SectionElementBinding <SectionElementBinding> : object // Data bindings for SECTION element
  style <SectionElementBinding_Style> : object // Data bindings for SECTION style props
    background : object -> see shared <ContainerBackgroundBinding>

ShapeWidgetBinding <ShapeWidgetBinding> : object // Data bindings for SHAPE widget
  data <ShapeWidgetBinding_Data> : object // Data bindings for SHAPE widget data props
    description : object -> see shared <TextBinding>
    link : object -> see shared <LinkBinding>
    title : object -> see shared <TextBinding>
  style <ShapeWidgetBinding_Style> : object // Data bindings for SHAPE widget style props
    image <ShapeWidgetBinding_Image> : object // Data bindings for SHAPE widget fill image
      url : object -> see shared <ImageBinding>

SocialIconsWidgetBinding <SocialIconsWidgetBinding> : object // Data bindings for SOCIAL_ICONS widget
  data <SocialIconsWidgetBinding_Data> : object // Data bindings for SOCIAL_ICONS widget data props
    networks <SocialAccountsBinding> : object // Binds a social-accounts list prop to a Content Library or dynamic page social-accounts field
      field* : string minLength=1 // (field path semantics: see 8.1 field*)
      source : string enum=["CONTENT_LIBRARY", "DYNAMIC_PAGE", "COLLECTION_ITEM", "REPEATER_ITEM", "SITE_TEXT", "SITE_IMAGES"] // Where the social accounts come from; optional inside a list item mapping, where it defaults to COLLECTION_ITEM — required everywhere else

VideoWidgetBinding <VideoWidgetBinding> : object // Data bindings for VIDEO widget
  data <VideoWidgetBinding_Data> : object // Data bindings for VIDEO widget data props
    src <VideoBinding> : object // Binds a video prop to a dynamic page video field
      field* : string minLength=1 // (field path semantics: see 8.1 field*)
      source : string enum=["CONTENT_LIBRARY", "DYNAMIC_PAGE", "COLLECTION_ITEM", "REPEATER_ITEM", "SITE_TEXT", "SITE_IMAGES"] // Where the video comes from; optional inside a list item mapping, where it defaults to COLLECTION_ITEM — required everywhere else
```

## 9. Minimal valid JSON examples (built strictly from the schemas; IDs are placeholders)

Insert bodies go to `POST .../pages/{page_uuid}/elements`. Only `element_type` is required by the schema. `parent_id` / `next_sibling_id` semantics (page root, ordering when omitted, which parent types accept which child types) are NOT in the schema: "not found". Strings for sizes/colours are unvalidated by schema; the values below are illustrative, not schema-derived defaults.

### 9.1 PARAGRAPH heading (content = HTML in a `<div>` root; allowed block tags p, h1-h6, li; inline span, strong, b, em, i, u, a)
```json
{ "element_type": "PARAGRAPH", "parent_id": "<column_id>",
  "props": { "data": { "content": "<div><h2>Concrete Contractors in Concord NH</h2></div>" } } }
```

### 9.2 BUTTON
```json
{ "element_type": "BUTTON", "parent_id": "<column_id>",
  "props": { "data": { "text": "Get a Free Quote", "link": { "type": "PAGE", "href": "/contact" } },
             "style": { "button_style": "PRIMARY", "alignment": "CENTER" } } }
```
External link variant: `"link": {"type":"URL","href":"https://example.com","target":"_blank","rel":"nofollow"}`; phone: `{"type":"CALL","href":"tel:+14155550132"}`.

### 9.3 IMAGE
```json
{ "element_type": "IMAGE", "parent_id": "<column_id>",
  "props": { "data": { "src": "https://example.com/hero.jpg", "alt": "Crew pouring a concrete driveway",
                       "image_dimensions": { "width": 1600, "height": 900 },
                       "link": { "type": "PAGE", "href": "/services" } },
             "style": { "object_fit": "cover", "object_position": "center center" } } }
```

### 9.4 ACCORDION with FAQ schema flag (`add_schema_markup`; the schema gives it no description - that it emits FAQPage JSON-LD is an inference from the name, see ambiguities)
```json
{ "element_type": "ACCORDION", "parent_id": "<column_id>",
  "props": { "data": { "add_schema_markup": true, "first_expanded": false, "close_others": true,
                       "items_data": [
                         { "title": "How long does a driveway take?", "desc": "Most driveways cure in 7 days.", "show_button": false, "show_media": false },
                         { "title": "Are you licensed?", "desc": "Yes.", "show_button": false, "show_media": false } ] },
             "style": { "layout": "LAYOUT_1", "title_tag": "h3" } } }
```

### 9.5 SECTION > COLUMN > widgets
Schema-valid single call: only SECTION has `children`, whose items are `InsertElementSchema` (so a COLUMN is a valid child):
```json
{ "element_type": "SECTION",
  "children": [ { "element_type": "COLUMN" } ] }
```
Then insert widgets into the returned column id (`BaseElementSchema` response carries `element_id`) with separate calls using `parent_id` (examples 9.1-9.3). A COLUMN Insert schema has no `children` property, so `SECTION.children[COLUMN].children[widgets]` is NOT documented (the schema does not forbid extra properties; behaviour unverified - see ambiguities).

### 9.6 Full FORM_ELEMENT tree (each node is a separate insert; FORM_ELEMENT/FORM_STEP/FORM_BUTTONS_CONTAINER Insert schemas have no `children`)
1. Form (do NOT send `form_id`, it is readOnly and generated, e.g. `advanced_form_7496c9fd`):
```json
{ "element_type": "FORM_ELEMENT", "parent_id": "<column_id>",
  "props": { "data": { "title": "Contact Us Form",
    "email_settings": {
      "recipient_settings": { "recipient_emails": ["contact@example.com"], "sender_name": "Example Co", "subject": "New website inquiry", "use_content_library_email": false },
      "auto_reply": { "enabled": true, "sender_name": "Example Co", "subject": "We got your message", "message": "<div>Thanks - we will call you shortly.</div>", "include_form_copy": true } } } } }
```
2. Steps (`step_type` enum REGULAR | SUCCESS | ERROR), parent = the form:
```json
{ "element_type": "FORM_STEP", "parent_id": "<form_id>", "props": { "data": { "step_type": "REGULAR" } } }
{ "element_type": "FORM_STEP", "parent_id": "<form_id>", "props": { "data": { "step_type": "SUCCESS" } } }
{ "element_type": "FORM_STEP", "parent_id": "<form_id>", "props": { "data": { "step_type": "ERROR" } } }
```
3. Fields in the REGULAR step (`TEXT_INPUT` requires `show_label` and `type`; its required flag is named `is_required`; CHOICE/DROPDOWN/DATE_INPUT/FILE_UPLOAD/OPT_IN use `required`):
```json
{ "element_type": "TEXT_INPUT", "parent_id": "<step_id>", "props": { "data": { "type": "shorttext", "show_label": true, "label": "Name", "placeholder": "Your name", "is_required": true } } }
{ "element_type": "TEXT_INPUT", "parent_id": "<step_id>", "props": { "data": { "type": "email", "show_label": true, "label": "Email", "is_required": true } } }
{ "element_type": "TEXT_INPUT", "parent_id": "<step_id>", "props": { "data": { "type": "textarea", "show_label": true, "label": "Message" } } }
{ "element_type": "DROPDOWN", "parent_id": "<step_id>", "props": { "data": { "show_label": true, "label": "Service", "options": ["Driveway","Patio"], "required": false } } }
{ "element_type": "CHOICE", "parent_id": "<step_id>", "props": { "data": { "type": "checkbox", "show_label": true, "label": "Contact me by", "options": ["Phone","Email"] } } }
{ "element_type": "OPT_IN", "parent_id": "<step_id>", "props": { "data": { "label": "I agree to be contacted", "required": true } } }
```
4. Buttons container + submit button:
```json
{ "element_type": "FORM_BUTTONS_CONTAINER", "parent_id": "<step_id>" }
{ "element_type": "FORM_BUTTON", "parent_id": "<buttons_container_id>", "props": { "data": { "type": "NEXT_OR_SUBMIT", "label": "Send" } } }
```
(`FORM_BUTTON.data`: `label`, `next_label`, `type` enum NEXT_OR_SUBMIT|BACK.) Success/Error step contents (e.g. a PARAGRAPH) are inserted with `parent_id` = that step. Which child types a step/form accepts, and whether `FORM_STEP` order/`next_sibling_id` matter: "not found".

### 9.7 VIDEO
```json
{ "element_type": "VIDEO", "parent_id": "<column_id>",
  "props": { "data": { "src": "https://www.youtube.com/watch?v=XXXXXXXXXXX", "controls": true, "autoplay": false, "muted": false, "loop": false,
                       "poster": "https://example.com/poster.jpg", "video_text": "Project walkthrough", "video_description": "Short tour", "upload_date": "2026-12-01T00:00:00Z" } } }
```
(`src` accepted URL kinds - uploaded file vs YouTube/Vimeo - are not stated by the schema; `upload_date` is `date-time`.)

### 9.8 MAP
```json
{ "element_type": "MAP", "parent_id": "<column_id>",
  "props": { "data": { "address": "1 Main St, Concord, NH 03301", "display_mode": "map", "popup_title": "Our shop", "popup_description": "Open Mon-Fri" },
             "style": { "zoom": "14" } } }
```
(`display_mode` enum `map` | `button`; description text says MAP/BUTTON in upper case while the enum is lower case - use the enum.) Button mode: `"display_mode":"button","text_on_button":"Get Directions"` and `style.button_style` (a full BUTTON style object).

### 9.9 PHOTO_GALLERY
```json
{ "element_type": "PHOTO_GALLERY", "parent_id": "<column_id>",
  "props": { "data": { "image_click": "LIGHTBOX",
                       "images": [ { "src": "https://example.com/1.jpg", "alt": "Patio 1", "title": { "show_title": true, "title": "Patio" } },
                                   { "src": "https://example.com/2.jpg", "alt": "Patio 2" } ] },
             "style": { "layout": "SQUARE", "columns": 3, "auto_adjust_columns": false } } }
```

### 9.10 MEDIA_SLIDER
```json
{ "element_type": "MEDIA_SLIDER", "parent_id": "<column_id>",
  "props": { "data": { "animation_type": "SLIDE", "pagination_type": "BULLETS", "pagination_show": "ALWAYS",
                       "auto_pagination": { "on": true, "interval_in_seconds": 5, "pause_on_hover": true },
                       "slides_data": [ { "uuid": "slide-1", "title": "Driveways", "desc": "Built to last",
                                          "media": { "type": "IMAGE", "img_src": "https://example.com/s1.jpg", "alt": "Driveway" },
                                          "show_button": true, "button": { "text": "See more" }, "link": { "type": "PAGE", "href": "/driveways" } } ] },
             "style": { "layout": "LAYOUT_1" } } }
```
(Slide `link` is the plain `MediaSliderWidgetProps_LinkData` {anchor, href, target, type}, not `Link`; its type grammar is "not found".)

### 9.11 TABLE
```json
{ "element_type": "TABLE", "parent_id": "<column_id>",
  "props": { "data": { "layout": "scroll", "first_column": true,
                       "header_row": { "cells": [ { "value": "Service" }, { "value": "Price" } ] },
                       "rows": [ { "cells": [ { "value": "Driveway" }, { "value": "$$", "link": { "type": "PAGE", "href": "/pricing" } } ] } ] } } }
```

### 9.12 HTML
```json
{ "element_type": "HTML", "parent_id": "<column_id>",
  "props": { "data": { "content": "<div id=\"widget\">custom markup</div><script>/* stored as-is */</script>" } } }
```

### 9.13 NAVIGATION
```json
{ "element_type": "NAVIGATION", "parent_id": "<header_row_id>",
  "props": { "data": { "navigation_type": "CUSTOM_LINKS",
                       "custom_links": [ { "type": "PAGE", "value": "services" },
                                         { "type": "URL", "value": "https://example.com/blog", "label": "Blog", "open_in_new_tab": true },
                                         { "type": "ANCHOR", "value": "contact#form" } ] } } }
```
(`PAGE`/`POPUP`/`ANCHOR` labels are "Derived from site data", so omit `label` for them; `value` = page alias for PAGE.) Auto mode: `{"navigation_type":"SITE_PAGES","visible_items":6}` (2-10).

### 9.14 Update (PUT) and batch bodies
PUT `.../elements/{element_id}` (no `element_id` in body, no `parent_id`):
```json
{ "element_type": "BUTTON", "props": { "data": { "text": "Call Now" } } }
```
PUT `.../elements/batch` (max 200 items; each needs `element_id` + `element_type`):
```json
{ "updates": [ { "element_id": "<id1>", "element_type": "BUTTON", "props": { "data": { "text": "Call Now" } } },
               { "element_id": "<id2>", "element_type": "PARAGRAPH", "props": { "data": { "content": "<div><p>New copy</p></div>" } } } ] }
```
Response: `{success_count, failure_count, results:[{element_id, success, error_message}]}`. Whether a batch is atomic: "not found".

## 10. Ambiguities / items to verify live

1. Nested `children` below SECTION on insert: only `SectionInsertElementRDTV2` declares `children`; COLUMN et al. do not. Test whether `SECTION.children[COLUMN{children:[widgets]}]` is honoured or silently dropped (schema has no `additionalProperties:false`).
2. `parent_id` / `next_sibling_id`: no description anywhere. Unknown: how to place a SECTION at page root (omit `parent_id`?), insertion position when `next_sibling_id` omitted, whether it means "insert before this sibling", and which parent/child element-type pairs are legal (e.g. widget directly under SECTION, TEXT_INPUT outside a FORM_STEP).
3. PUT semantics: merge vs replace of `props`; how to clear a field (descriptions say "omit or send null to clear" only for `hover_effect`; "Absent keeps the stored value" on BOOKING, BLOG_LIST, COLLECTION_SEARCH, FILTER_SORT, PRODUCT_GALLERY fields; `CUSTOM_WIDGET.widget_config` replaces wholesale). Update schema lacks `parent_id` although summary says "position".
4. Required-ness: apart from `element_type` (and `element_id` in batch) the schema marks few fields required: CHOICE `show_label`,`type`; DROPDOWN `show_label`; TEXT_INPUT `show_label`,`type`; SOCIAL_ICONS `networks` (minItems 1; each network needs exactly one of `platform` or `custom_icon` per description, enforced by server not schema); IMAGE `image_dimensions.width/height` (only if the object is sent); NAVIGATION custom link `type`,`value`; FILTER_SORT field `type`; background slideshow `slides`. Server-side validation will be stricter (e.g. TABLE rows/cells, MAP address).
5. Field-name inconsistency for required flags: TEXT_INPUT uses `is_required`; CHOICE, DROPDOWN, DATE_INPUT, FILE_UPLOAD, OPT_IN use `required`.
6. `ACCORDION.data.add_schema_markup`: no description. FAQPage schema emission is inferred from the name; verify in the rendered page JSON-LD. Also `close_others`, `first_expanded`, `icon_element` (string, undefined content).
7. `src` / `img_src` / `poster` / VIDEO `src`: formats and accepted hosts (uploaded vs external URL, YouTube/Vimeo) undocumented; `image_dimensions` semantics documented but is it auto-filled if omitted?
8. `Link.type` has no enum in the schema (free string); values listed only in prose. ACCORDION/MEDIA_SLIDER/SHAPE link objects are different shapes (`anchor`, `file`, `popup_target`, `raw_url`, `value`) with no grammar description.
9. `MAP.display_mode` enum is lower case (`map`, `button`) while the description says "MAP ... BUTTON"; `MAP.popup_display`, `zoom`, `popup_*` undocumented; the MAP address string format vs `LocationBinding` bare root `location_data`.
10. ICON `data.icon` (string) format (SVG markup? URL? icon id?) not stated; HAMBURGER_BUTTON `icon`, CART `svg_markup` ("Inline SVG markup for the cart icon") only the latter is described.
11. Style values: units/color grammar are free strings (`"16px"`, `"#fff"`, `"rgba()"`?), `flex`, `size.*`, `spacing.*` semantics undocumented; `ButtonWidgetProps_Size` etc. have no description of units. PARAGRAPH `style.text` is accepted only when `connected_data.data.content` is set; otherwise typography must be inline in `data.content` HTML.
12. CLICK_TO_CALL / EMAIL use `ButtonWidgetProps_Style` (title says BUTTON) but `data` is `phone_number`/`email` + `text` rather than a `link`; confirm that BUTTON-only link types (BACK_TO_TOP etc.) are rejected elsewhere.
13. BLOG_LIST, BLOG_SEARCH, PRODUCT_*, BOOKING, FILTER_SORT, COLLECTION_SEARCH, HAMBURGER_BUTTON, CART, ADD_TO_CART, OPTIONS_VARIATIONS, CUSTOM_WIDGET are insertable per schema but depend on site features (blog, store/Ecwid or native store, booking, collections, plan tier: "need a premium plan" appears on FILTER_SORT); failure modes are undocumented.
14. HEADER, FOOTER, HAMBURGER_MENU, ADVANCED_GRID: update-only types; header/footer have dedicated insert/update endpoints (`page-elements-v2-insert-header-element` etc., present in docs but out of scope here).
15. `CollectionBinding`/`ListBinding.field` for REPEATER_ITEM and `repeat` templates, `RepeatableLayoutItemBinding` only maps `title`; confirm how tab/accordion item content children are repeated.
16. SHAPE `style.overlay.opacity` is a string on 0-100 scale (documented to diverge from `BackgroundOverlay.opacity` number 0-1).
17. `MEDIA_SLIDER.slides_data[].uuid` and `show_button` semantics; `slots_in_frame`; `layout_styles` keyed by layout name: only partially described.
18. `UNKNOWN` elements appear only in GET responses; behaviour of tree-wide read/modify/write that echoes them back is undefined. NAVIGATION `MEGA_MENU`/`MULTI_MEGA_MENU` custom links are read-only and "must be echoed back on update".
