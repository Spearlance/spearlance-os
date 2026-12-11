# Existing TypeScript errors

Recorded 2026-12-10 on branch `claude/adoring-fermi-qtfo7a` at commit `ba40f27`.

## Summary

- The type check reports **36 errors in 15 files**.
- **None are in Fulfillment files.** `src/components/fulfillment`, `src/pages/fulfillment`, `src/lib/fulfillment` and the Fulfillment hooks are clean.
- **All 36 were there before the Fulfillment work started.** The same check on commit `b61110d` (the last commit before the Phase 1 code, `14cfa08`) gives the same 36 errors, in the same files, on the same lines.
- Nothing was fixed. The rule is not to change existing app behaviour, and no Fulfillment file needed a fix.

## The command

```bash
npx tsc -p tsconfig.app.json --noEmit
```

Count only:

```bash
npx tsc -p tsconfig.app.json --noEmit 2>&1 | grep -c "error TS"
```

Notes on the command:

- `npx tsc -b --noEmit` gives the same 36.
- `npx tsc --noEmit` with no project reports nothing. The root `tsconfig.json` has `"files": []`, so it checks no files. Do not use it as proof of a clean check.
- `npm run build` runs `vite build`. Vite does not type check. That is why these errors do not stop a deploy.
- There is no `typecheck` script in `package.json`. Adding one would be a small, safe change.

## Errors by category

| Category | Errors | Files |
| --- | --- | --- |
| Wrong toast call (the `sonner` toast is called with the options object of the older toast) | 20 | 5 |
| Missing imports in unused code | 6 | 1 |
| Code out of step with the generated database types | 3 | 3 |
| Loose JSON type from the database passed to a stricter type | 3 | 3 |
| Generic typing too strict | 3 | 2 |
| Dead comparison | 1 | 1 |
| **Total** | **36** | **15** |

## Errors by file

"Last change" is from `git log -1 -- <file>`. Every date is before the Fulfillment work (2026-12-10).

| File | Code | Lines | Cause | Category | Last change |
| --- | --- | --- | --- | --- | --- |
| `src/components/assets/AssetDrawer.tsx` | TS2353 | 50, 54, 80, 98, 104, 141, 148 | Imports `toast` from `sonner` but calls it as `toast({ title, variant })`. Sonner expects a message first. | Wrong toast call | `9835478` 2026-03-04 |
| `src/components/assets/CreateAssetDialog.tsx` | TS2353 | 42, 83, 135, 147, 172, 184 | Same as above. | Wrong toast call | `9835478` 2026-03-04 |
| `src/components/assets/CreateFolderDialog.tsx` | TS2353 | 48, 57 | Same as above. | Wrong toast call | `9835478` 2026-03-04 |
| `src/components/auth/MagicLinkLogin.tsx` | TS2353 | 23, 40, 45 | Same as above. | Wrong toast call | `9835478` 2026-03-04 |
| `src/components/billing/PricingModal.tsx` | TS2353 | 31, 66 | Same as above. | Wrong toast call | `9835478` 2026-03-04 |
| `src/components/tasks/TaskDrawer.tsx` | TS2607, TS2786 | 573 | `Image` is not imported from the icon library, so it resolves to the browser's `Image` class. | Missing imports in unused code | `0c150f9` 2026-09-10 |
| `src/components/tasks/TaskDrawer.tsx` | TS2304 | 575, 577, 579, 581 | `FileVideo`, `FileAudio`, `FileText` and `LinkIcon` are not imported. They sit in a helper (`getTypeIcon`) that this file never calls. | Missing imports in unused code | `0c150f9` 2026-09-10 |
| `src/components/blog/BlogAutoRunHistory.tsx` | TS2322 | 62 | The component's own `AutoRun` type has `articles_passed`. The table column is `articles_passed_gate`. | Out of step with database types | `f94917b` 2026-03-25 |
| `src/hooks/useMyTasks.ts` | TS2352 | 167 | The query selects `website_build_pages(name)`. The column is `page_name`. | Out of step with database types | `dcc0ddd` 2026-09-09 |
| `src/pages/Dashboard.tsx` | TS2339 | 608 | Reads `meeting.title`. The meetings row type has no `title` column. | Out of step with database types | `9835478` 2026-03-04 |
| `src/components/launchpad/StageDiscovery.tsx` | TS2769 | 179 | `story_summary` is typed `string \| Record<string, unknown>` in the form but the column is `Json`. | Loose JSON type | `a876533` 2026-11-12 |
| `src/pages/Analytics.tsx` | TS2322 | 216 | `audit_data` comes back as `Json`. `LighthouseScoreCard` wants a typed object. | Loose JSON type | `5502ada` 2026-03-24 |
| `src/pages/MarketingProfile.tsx` | TS2322 | 614 | `story_summary` comes back as `Json`. The form wants `string \| Record<string, unknown>`. | Loose JSON type | `06b2276` 2026-09-10 |
| `src/hooks/useSearchConsole.ts` | TS2345 | 61, 72 | `aggregateGscDimension` wants rows with an index signature. `GscQueryRow` and `GscPageRow` are interfaces without one. | Generic typing too strict | `b0afece` 2026-07-24 |
| `src/lib/windsorAggregate.ts` | TS2322 | 133 | Assigns a number into a generic record. The generic type is too narrow for the assignment. | Generic typing too strict | `b0afece` 2026-07-24 |
| `src/pages/MyTasks.tsx` | TS2367 | 306 | `groupBy !== "client"` is checked in a branch where `groupBy` can no longer be `"client"`. It is always true there. | Dead comparison | `bcc4587` 2026-08-18 |

## Which ones may be real bugs

A type error is not always a bug in the running app. These ones look like real faults and should be checked in the browser before any fix:

1. **The 20 toast calls.** Sonner is given an object where it expects text. The toast may show nothing useful, or fail to show. Affects asset upload and edit, folder creation, magic link sign-in and the pricing modal.
2. **`useMyTasks.ts` line 167.** The query asks for a column that does not exist (`name` instead of `page_name`). The linked page name on My Tasks is likely never filled in.
3. **`Dashboard.tsx` line 608.** `meeting.title` does not exist on the row. The meeting name on the Dashboard is likely blank.
4. **`BlogAutoRunHistory.tsx`.** The "passed" count reads `articles_passed`, which is not a column. It likely always shows a dash.

The rest are typing only. The app behaves the same with or without the error.

## Suggested order of fixing

Each step is its own small change, tested on its own. None of this is Fulfillment work.

1. **Add a `typecheck` script** (`tsc -p tsconfig.app.json --noEmit`) to `package.json`. No risk. It gives everyone the same command.
2. **`TaskDrawer.tsx` (6 errors).** Delete the unused `getTypeIcon` helper. Very low risk: nothing calls it. Confirm with a search first.
3. **`MyTasks.tsx` (1 error).** Replace the dead comparison with `true`, or remove the prop if `true` is the default. Very low risk: the result does not change.
4. **`useSearchConsole.ts` and `windsorAggregate.ts` (3 errors).** Loosen the generic types. Low risk: types only. Run the existing unit tests for the aggregate functions.
5. **`Analytics.tsx`, `MarketingProfile.tsx`, `StageDiscovery.tsx` (3 errors).** Narrow or cast the JSON values at the edge. Low risk if only types change. Medium risk if a runtime check is added, because `StageDiscovery` writes to the database. Test saving brand voice on Dev.
6. **`BlogAutoRunHistory.tsx`, `Dashboard.tsx`, `useMyTasks.ts` (3 errors).** Point the code at the real column names. Medium risk: this changes what users see. Confirm the right column for the meeting name first. Check each screen on Dev.
7. **The 20 toast calls in 5 files.** Change to `toast.success("...")` and `toast.error("...")`. Medium risk: it touches sign-in and billing screens. Do one file at a time and check each toast in the browser. Do this last, or first if users report missing messages.
8. **Then turn the check on in CI** so the count cannot rise again. Do this only when the count is zero, or CI will fail on every branch.

Do **not** fix any of these by editing `src/integrations/supabase/types.ts` by hand. That file is generated. In every "out of step" case above the generated types are right and the code is wrong.

## How to re-check

```bash
npx tsc -p tsconfig.app.json --noEmit 2>&1 | grep "error TS" | cut -d'(' -f1 | sort | uniq -c
```

Expected today: 15 files, 36 errors. No line should start with `src/components/fulfillment`, `src/pages/fulfillment` or `src/lib/fulfillment`.
