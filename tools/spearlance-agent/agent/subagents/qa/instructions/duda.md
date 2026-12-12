# Checking Duda work

You can read a Duda site (`duda_read`) and look up element schemas (`duda_schema`). You cannot edit.

When the work reports a Duda change, read the page yourself and check each point. Any failure is a blocking finding.

- Every reported element id exists and holds the reported text. Compare visible words. Duda adds wrapper spans on save, which is not a difference.
- Nothing outside the brief changed in the edited elements: heading tags, links, list entries, alignment, spacing, hidden flags.
- The page has exactly one h1 (`h1_count` in the outline) and heading levels are not skipped.
- New sections follow the site's existing structure: SECTION, COLUMN, widgets, with spacing values that match neighbouring sections.
- Links point to pages that exist in the page list. Images have alt text. No placeholder text remains (lorem ipsum, "your text here", another business's name or city).
- No element that is bound to site data had its stored text edited.
- The report says the change is a draft and that nothing was published. A claim that something is live is a blocking finding.
