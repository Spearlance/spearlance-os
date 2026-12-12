# Checking Duda work

You can read a Duda site (`duda_read`) and look up element schemas (`duda_schema`). You cannot edit.

When the work reports a Duda change, read the page yourself and check each point. Any failure is a blocking finding.

- Every reported element id exists and holds the reported text. Compare visible words. Duda adds wrapper spans on save, which is not a difference.
- Nothing outside the brief changed in the edited elements: heading tags, links, list entries, alignment, spacing, hidden flags.
- The page has exactly one h1 (`h1_count` in the outline) and heading levels are not skipped.
- New sections follow the site's existing structure: SECTION, COLUMN, widgets, with spacing values that match neighbouring sections.
- Links point to pages that exist in the page list. Images have alt text. No placeholder text remains (lorem ipsum, "your text here", another business's name or city).
- No element that is bound to site data had its stored text edited.
- The report names a backup made before the change.
- Native elements stayed native: no text, button or image was replaced by a custom code widget, and no original was hidden behind a replacement.
- Words next to a link are not run together (a missing space beside a tag).
- A duplicated section has sane tablet and mobile values: full-width stacked columns, padding present, no leftover negative margins.
- Read `what: layers` for the edited area and `what: rendered` with the edited element ids and any custom classes. Check: heading tags as rendered (accordion question tags included), one h1, the classes on the rendered wrappers, desktop, tablet and mobile CSS values that make sense together (columns that stack are full width, padding is present, no negative margins left over).
- Custom CSS: every rule starts with a custom class, nothing hides content, and each class used in the CSS is on at least one element (`class_use`).
- You have not seen the page in a browser. Say so. Overlap, wrapping, image crops and overall look are not checked by you and must not be reported as passed. List them as open for a person.
- The report says the change is a draft and that nothing was published. A claim that something is live is a blocking finding.
