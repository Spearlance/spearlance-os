# Spearlance interface system

Wrap a surface in `.sl-system` and import `@/design/system.css` (also imported by Primitives). Use the default spacing for client reports and `data-density="compact"` for staff lists. Both variants use the same focus colors, surfaces, control states, text contrast and number styles. Compact mode retains larger targets on touch devices. Existing shadcn and OS styles remain opt-in to this migration.

| Use | Component or token |
| --- | --- |
| Related information | Panel with a heading in .sl-title, or a label when there is no heading |
| Primary action | Button, with kind="quiet" for secondary actions |
| Counts where more is better | CountChange with value and optional previous. Rank position has the opposite direction and uses RankChange. |
| Short numeric history | Trend with evenly spaced, comparable observations, short dates and an accessible label |
| Text and surfaces | --sl-ink, --sl-muted, --sl-canvas, --sl-surface, --sl-line |
| Interaction | --sl-accent, --sl-tint, --sl-focus, --sl-control, --sl-duration |
| Dense content | --sl-pad, --sl-gap, --sl-radius, --sl-mono |

## Before a new screen ships

- Name the decision the user needs to make. Lead with one outcome for a client or the next actionable exception for staff.
- Keep the reporting period and comparison visible. Omit unavailable deltas. Never infer a continuous trend from two snapshots or mix sample series into a real report.
- Check loading, missing data, zero baselines, negative changes, long labels, permission boundaries and keyboard access. Give charts a readable text equivalent.
- Verify at 320, 390, 768 and 1440 pixels. Check the bottom navigation, focus rings, touch targets, text enlargement, dialog dismissal and reduced motion.
- Review a rendered screenshot before expanding adoption. Change one surface at a time.

## PPT pilot

Open /pulse/demo in development or on a Vercel preview. It uses the PPT sample projection and eight illustrative weeks of Google clicks, impressions and website form counts. Replies stay in memory. The report consumes only buildReport output, with the same approved section choices as the pilot. Public reports, request links, client data collection, and delivery stay on the existing paths. The preview uses Inter from the current app font stack with a local Geist preference.

The home chart checks each four-week sum against its displayed total. Only show a comparison for complete adjacent periods. Keep the Google AI Search report separate from general search traffic. Use the client projection of measured answers, excluding empty or unreviewed results. Include referral coverage dates and distinguish requests by crawlers from human visits. The preview accepts aggregate Insights. Keep private snapshots out of the public source tree and demo bundle.

The source list groups direct connections by owner. The ranking grid shows the measured cells with coordinates. The original geographic map and graph canvas remain available in the existing report. Compare the two treatments before adopting either across other clients.
