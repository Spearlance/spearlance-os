# 2027 local search visibility pilot

Open **Admin > Research** at `/admin/research`. This page is read-only. Expand a business to review the questions, responses and attributed source URLs. The CSV contains two rows per business, one per platform. Admin permissions are enforced at the database boundary, including for answer detail.

## Pilot design

We drew candidates in a seeded order from filtered business listings. We checked the Google profile, name, website and public evidence of branches. We excluded known clients and reviewed ambiguous profiles. We retained five businesses per metro with 20 to 30 reviews, 4.5 to 5.0 stars and no second location identified. Each industry has two metros. Sampling is limited to the available provider listings, including supplemental category and radius searches where needed. The pediatric category is speech therapy. The initial occupational therapy search yielded too few eligible practices.

The database stores the original discovery and screening requests, results, review notes, aliases and draw order. The scripts here document the first draw, screening tasks and launch. The actual pilot also used later candidate batches and manual review. Do not run these files as migrations. The live roster and raw results belong only in the research tables. Additional sites on the private Duda roster were excluded at draw time. Missing third-party search results were checked through public web searches. An issuer listing the business as a winner counts as verified. Company claims, personal honors and finalist mentions do not qualify. Dedicated town or service-area URLs count even when they target a different service. A single location can serve many towns. A contact page, project page or generic list of cities is insufficient.

Each of 20 markets has 10 English questions with the named metro in the text. DataForSEO live ChatGPT and Gemini results are collected with US targeting. Three rounds produce 1,200 answers for 6,000 business-level opportunities. Each business faces the same ten questions in its market. Opportunities share answers. Do not analyze them as independent samples.

The scoring trigger counts normalized names and preselected aliases separately from exact host and subdomain citations. Three generic business names require domain corroboration. The aggregate score averages each company's rate across complete ten-answer blocks. Matched differences average the within-market gaps across markets with both groups present. These measures are descriptive. Confirm rare matches against the saved answer before publication.

## Operations

The database cron task uses the existing Vault URL and service role to invoke `research-pilot` only when paid work is due or a lease has expired. Its JWT gateway must remain enabled. Provider settings are server-side only. Each transaction reserves a maximum price before dispatch. A known charge replaces its reservation. If a task enters `reconcile`, check the provider account before any further billing. Never treat an incomplete set as zero. The worker stops on budget limits. Setting the singleton study status to `paused` prevents new claims and allows requests already in progress to settle.

Only five slots per market and three rounds per engine can be stored. The pilot is capped at $15 inside the $100 total. Review is required before any expansion. The worker ends in `pilot_review` or `needs_review` after all 1,200 requests settle. There is no automatic rollout.

Run the project tests for `src/lib/research/pilot.test.ts`. With Node 24, run `node supabase/functions/research-pilot/site_test.mjs` for offline crawler checks.

