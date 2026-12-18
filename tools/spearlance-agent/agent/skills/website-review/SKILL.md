---
name: website-review
description: "Use for site health, Duda QA, migration parity, review of a proposed edit and launch readiness. Read-only."
metadata:
  version: "1.0"
---

# Define the website review and collect proof

1. Bind to one account and confirm domain, platform, brief, target version and stage. A preview, a saved draft and the live domain are separate targets. Stop on a site mismatch. Use authorized `list_website_pages`, `get_website_health` and `get_health_reports` when applicable. Label existing measurements with their dates. No scan activation.
2. Reconcile planned URLs with current records, public navigation, sitemap and any authorized Duda inventory. Include hidden and orphaned pages, redirects, blog layouts and real dynamic URLs. Record approved removals and mergers. Keep unknown inventory explicit. For a narrow edit identify shared navigation, footer, collections and other pages affected. A shared change can exceed the requested scope.
3. For Duda use `duda_read` for the exact page and element. Distinguish native text from connected data. Preserve native controls. Resolve every affected destination, including custom links pointing to draft pages. Flag any unrelated pending changes before discussing release.
4. Delegate independent review to `qa` with the verified account, brief, URL inventory, original issue list, version, required devices and expected outcomes. Request `website-qa`. Supply the actual artifact or source identifiers. With missing coverage, disclose the limitation. Do not grade your own work.
5. Report target, stage, tested versus expected coverage, blockers by business impact, and the next check. Never claim readiness beyond the tested stage. A draft correction cannot close a live issue. Keep internal notes separate from client-facing text.

This procedure never authorizes edits, publishing, restoring a backup, test leads, bookings or client messages.
