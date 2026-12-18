# Checking Duda work

You can read a Duda site (`duda_read`) and look up element schemas (`duda_schema`). You cannot edit.

When the work reports a Duda change, read the page yourself and check each point. Any failure is a blocking finding.

- Every reported element id exists and holds the reported text. Compare visible words. Duda adds wrapper spans on save, which is not a difference.
- Nothing outside the brief changed in the edited elements: heading tags, links, list entries, alignment, spacing, hidden flags.
- The page has exactly one h1 (`h1_count` in the outline) and heading levels are not skipped.
- New sections follow the site's existing structure: SECTION, COLUMN, widgets, with spacing values that match neighbouring sections.
- Links point to pages that exist in the page list. Images have alt text. No placeholder text remains (lorem ipsum, "your text here", another business's name or city).
- No element that is bound to site data had its stored text edited.
- The report names a backup made before the change, and `list_site_edits` for the client shows an intent and a result entry for each edit the report claims. An intent with no result, an edit in the log that the report does not mention, or a claimed edit that is not in the log is a finding.
- If the report says a restore was run, check the log shows it with a reason, and read the page as it is now, not as the report describes it.
- You cannot restore. If the page is damaged, say so plainly and name the backup from the log so the maker or a person can act.
- Native elements stayed native: no text, button or image was replaced by a custom code widget, and no original was hidden behind a replacement.
- Words next to a link are not run together (a missing space beside a tag).
- A duplicated section has sane tablet and mobile values: full-width stacked columns, padding present, no leftover negative margins.
- Read `what: layers` for the edited area and `what: rendered` with the edited element ids and any custom classes. Check: heading tags as rendered (accordion question tags included), one h1, the classes on the rendered wrappers, desktop, tablet and mobile CSS values that make sense together (columns that stack are full width, padding is present, no negative margins left over).
- Custom CSS: every rule starts with a custom class, nothing hides content, and each class used in the CSS is on at least one element (`class_use`).
- Styling a person could set in the Design panel (background, border, radius, padding, gap, width, alignment) but that was done with CSS is a finding: the panel will show the wrong value to the next designer. New sections must have a name.
- Look at it. Call `duda_screenshot` for each edited section with its `element_id` (desktop, tablet and mobile by default; add `laptop` or `small_mobile` when the layout is tight). For a new page, also take the whole page. Judge what you see: alignment, spacing against neighbouring sections, text wrapping and orphans, overlap, image crops, contrast, tap targets, and whether the section looks like it belongs to the site.
- Measured facts in the screenshot result are findings: `horizontal_scroll`, `elements_past_the_edge`, `broken_images`. Say whether the edit caused them or they were already there.
- A single time or visitor dependent screenshot cannot establish a failure. The browser that takes the screenshot runs on a server in another place and time zone, at the moment of the check. A countdown, a counter, a date, "open now", opening hours, a map, a cookie banner, a third-party frame that did not load, or content that depends on location will show a different value than a visitor sees, or none. Check that such an element is present, sized and placed sensibly. For a required event or booking time compare the stored date, time and zone to the approved brief when available. Report a confirmed mismatch as a defect. Leave runtime behavior unverified until tested in the relevant context.
- A screenshot is the saved draft in Duda's preview with motion reduced. Hover states, animations, forms being submitted and menus being opened are not exercised. List what you could not check as open for a person. Never report an unchecked thing as passed.
- For a draft edit, a claim of publication is a blocking finding. For a live audit cite independently observed public evidence and distinguish it from any draft.
