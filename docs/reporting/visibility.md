# Search collection in SpearlanceOS

The signed-in Reporting page opens the Pulse tab at /reporting#pulse. Only admins see the portfolio spending summary. No saved share link contains this tab. The separate private Pulse studio can review the same data.

## What runs

* The database planner selects up to 25 active questions per enrolled account each week, first spreading across markets and then favoring questions linked to the Buyer Question Map. Every active eligible question also runs monthly. The first batch has 199 unique account questions. The full set has 1,343 active questions as of rollout. The initial cohort is fixed in search_plans. New clients require enrollment.
* Each selected question uses DataForSEO standard queue ChatGPT with forced search, Gemini, and Google Organic with asynchronous AI Overviews. US, CA and AU country codes come from each question's locale. Cities are in the question text. A missing Overview is an empty check and does not enter the visibility denominator.
* Monthly AI keyword estimates are batched by account and locale. Unavailable values stay null. The LLM Mentions lookup uses ChatGPT in the US and Google elsewhere to find co-cited domains. These estimates and sampled answers do not count private user conversations.
* The scheduler runs once per minute, dispatching the JWT-protected worker only for due work. The worker requires the same DataForSEO and Supabase credentials as the existing research collector. The gateway must verify the service JWT. Status checks retry with backoff. A paid submission without a trustworthy response keeps its reservation and goes to review. A transient zero-cost rejection can be retried twice. Do not reset a task with ambiguous payment until reconciled.
* The shared limit is $50 each New York calendar month for the new queue, automatic Maps scans and manual Maps requests via fulfillment-api and fulfillment-mcp. Reservations serialize on the month row. The initial $45 hold is a cushion for earlier December activity and is not a charge. The collector checks provider funds before submitting and leaves room for Maps when the balance is below $5. No automatic deposits. Existing provider dashboard, direct API use, the separately funded research study and conventional SEO work are outside this cap.
* The ledger tracks the provider's reported submission cost. A later provider refund may leave it conservative. Successful scheduled grid attempts settle against actuals. Unclear failures retain holds. Costs presented in Pulse do not include manual external use.
* Eve reads analysis under get_ai_visibility, section overview, search_intelligence. Match names and domains carefully. Labels, sentiment and recommendations are automated inferences. Staff should review them before making claims or contacting anyone. No automatic public posts or outreach.

## Checks

Review search_tasks grouped by state, kind and last_error. Inspect search_charges and search_spend_months to compare unclosed reservations and available spend. Disable an account's search_plans.enabled to stop new submissions. Existing paid tasks can still be collected. Pausing a Maps schedule remains separate. Review auth access and keep private aggregate tables inaccessible from client credentials.

Run node --experimental-strip-types --test supabase/functions/visibility-collector/extract.test.ts and the Pulse Vitest suite. The Eve SQL regression test is read only. A period without comparable observations is insufficient to infer a gain or loss.

After the first run, a review of bare source domains, aliases and numbered recommendations produced corrected labels for the December 26 sample. The raw provider observations and original tags stay intact. Reporting reads pulse_private.measured_answers and pulse_private.measured_brands, which prefer reviewed_brands in task insights where present. Direct exports from the original tables still show the first-pass labels. Both views are private. A position in a numbered list counts as an endorsement only with supporting language.

## Prepaid credit

Before claiming work, the collector saves the DataForSEO balance and lookup start time in a private table. Each paid AI reservation checks the latest snapshot, subtracting unsettled charges and charges settled since the lookup, and leaves $5 for Maps. The monthly ceiling still applies. Other API consumers can change the provider balance independently. A low, missing or stale balance defers unpaid work for an hour. Already paid results keep polling. Unsubmitted tasks expire after their scheduled New York date plus two calendar days to avoid backdating late results.

The admin alert compares the most recent balance with the estimated cost of one full portfolio scan plus the reserve. The estimate uses recent submission costs, eligible questions and the latest completed discovery batch. It excludes weekly samples, Maps and unrelated API use. The signed-in Refresh button reloads reporting data. The collector updates the balance on a collection run or a service-only probe. A probe checks funding without claiming jobs. This does not make a deposit.
