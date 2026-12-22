# Pulse pilot

## Scope

Pulse is an admin review workspace for the enrolled client, with independent, account-free client reports and individual question links. It does not send, schedule or queue messages. Cadence forecasts when staff should review a draft. The draft generator reads stored records on opening the workspace. It does not start collection jobs or call a model.

On a Vercel preview, `/pulse/demo` opens directly to the mobile client view. **Answer question** simulates a reply. Reload to reset it. The separate staff sandbox is at `/pulse/studio`. Both use sample data and neither creates access links.

The client view opens on Home. The Performance section supplies Results. Strategy supplies the searchable grid under Questions and the existing SpearlanceOS map under Authority. Experts uses the Verified Expert identity and media components without signing into the portal. Empty sections stay out of the navigation.

The shared graph includes visible sources and their connections. Snapshot creation removes staff IDs, review notes, private evidence and proposed items. Turning off Experts also removes expert branches. Older snapshots show a list until staff refresh the approved snapshot. The demo uses public headshots. Shared reports fall back to initials.

In SpearlanceOS select the enrolled account and open **Communication → Pulse** as an admin. Development uses a separate paused, site-less sample account. The migration enrolls an existing PPT4Kids record only when the account name and canonical domain match. An enrollment allows admin review only.

## Google Maps rankings

When Performance is enabled, Home links to the map on Results. Select a location and search term to see the latest complete scan and its top-three count. Each grid cell contains a rounded search latitude and longitude and a rank, with null reserved for a measured miss. A marker describes the search location, not a patient or customer address. The street background uses the existing Leaflet component and OpenStreetMap tiles. Plain grid works without tiles. The separate Search table reports organic rankings.

The client snapshot strips run IDs, exact centers, grid keys, and staff metadata. The grid must have one reading per cell and agree with the aggregate count. A mainland US target with coordinates outside the regional bounds is excluded from both summaries and comparisons. Different grids are never counted as changes to the same scan. Older snapshots remain summary-only until explicitly refreshed. The preview demo uses fictional grids. Do not put client measurements in the public repository.

## Review workflow

1. Start with suggested messages or search the buyer questions. Edit the text and assign any requests. Keep drafts, approve selected items and save. Saving uses a revision check, so stale saves fail.
2. Set the channel and forecast in Cadence. Weekly, alternating weeks and monthly reviews use Eastern time. Preferences create no jobs.
3. Choose report sections. Preview every selected section and the approved feed. All client-facing records in selected sections are included. Private pitch data and contact details are excluded. Organic rankings and Maps point coverage are separate measures.
4. In **Links & replies**, an explicit confirmation creates a read-only snapshot. Anyone with its URL can read it. Snapshot refresh uses the same URL. Replacement invalidates the old URL. Revoke to turn off access. A new link is displayed once.
5. A separate seven-day request link accepts one text answer from its holder. It cannot read the report or any replies. These links do not establish identity. Do not request sensitive information or use replies as permission to publish a quote. Refresh replies, review privately and refresh the report snapshot to remove answered items from the shared view. Revoking a report does not revoke individual requests.

## Operations

Apply the Pulse migration to development before using the admin view. Run the rollback-only development test in `supabase/migrations/tests/pulse_pilot.sql`. Run `npm test -- src/lib/pulse src/components/pulse src/pages/PulseLink` and `npm run build`. The local sample route requires the usual Vite project configuration for the surrounding app. A production rollout requires separate approval. Keep preview connected to development.

Tokens use URL fragments. The database stores only digests. No existing reporting or expert credentials are reused. The public entry points skip the authenticated app shell. Revoke active links before retiring the pilot. No client link, delivery integration or recurring communication is enabled by installing this code.
