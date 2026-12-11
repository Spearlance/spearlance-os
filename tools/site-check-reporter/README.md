# Site check reporter

For Viktor and Garrett. Status: **written and tested against mocked data only.
Not installed, not scheduled, never run against the real API.**

## What it is

Viktor's daily site check already measures about 42 websites and writes a JSON
file. This is one extra step that runs **after** that check, reads the file,
and reports what was measured into SpearlanceOS through the existing
fulfillment API, so the Daily Health Log fills in. It follows Revision 2 of
`docs/fulfillment/HEALTH-REPORTING-CONTRACT.md`.

It is one Python file, standard library only (Python 3.10+). Nothing to install.

## What it does

- Looks up each site by its Duda site id. Only sites that Garrett has already
  approved as active monitored sites are reported. Anything else is listed as
  "not mapped" and left out. That is not a failure: the run still counts as
  successful. It never creates a client or a site, and never guesses.
- Sends the raw measurements only: the four ways into each site (status, final
  address, error, redirect count), the certificate expiry date and the domain
  expiry date. SpearlanceOS works out pass or fail from those; this step does not.
- A failed apex is sent even when www is healthy. A redirect to another domain
  is sent with its final address, even if it answered 200.
- A failed registry lookup, or a domain the registry check does not cover
  (`.co`), is left as "not tested". It is never a failure.
- A certificate check that failed without saying why is reported as "the check
  failed", never as "the certificate is invalid".
- If the run could not be trusted (the monitoring network was blocked), every
  site is reported as "could not tell". No outage and no all-clear is recorded.
- Keeps a list of deliveries that are not yet confirmed, and retries them on
  the next run, always with the time the measurement was originally taken. A
  delivery is confirmed only after it has been read back.
- Finishes with one receipt saying how the run itself went. If a later run
  delivers what was held back, the same receipt is updated to "succeeded".

## What it does not do

- It does not check any website. The existing check does that, unchanged.
- It does not send Slack messages or alerts to anyone. Alerting stays exactly
  as it is today.
- It never reports robots.txt, sitemap, homepage content, indexability or
  response time: the existing check does not measure them.
- It does not change, pause or schedule any routine.

## What gets sent

Measurements only: site address, date, entry-point results, certificate and
domain expiry dates, and the reason when something could not be collected.
No credentials, no client contact data, no page content.

One side effect to approve: when a domain expiry date is reported from the
registry, SpearlanceOS also updates that date on the client's domain record.

## Running it (after approval)

One extra command after the existing collector:

```
SLOS_API_URL="https://<project-ref>.supabase.co/functions/v1/fulfillment-api" \
SLOS_EXPECT_ENVIRONMENT="<project-ref>" \
SLOS_AGENT_KEY_FILE="/path/in/viktor/secret/storage/slos-agent.key" \
uv run python report_site_checks.py \
  --input  "<this run's collector JSON>" \
  --state-dir "<a directory kept between runs, used only by this step>"
```

| Setting | Meaning |
|---|---|
| `SLOS_API_URL` | The fulfillment API address |
| `SLOS_EXPECT_ENVIRONMENT` | Required. The project this run is meant for. Every answer is checked against it; any other environment stops the run. This is how Dev and Production are kept apart |
| `SLOS_AGENT_KEY_FILE` | A file holding the agent key, in Viktor's secret storage. (`SLOS_AGENT_KEY` also works.) The key is never printed, logged or written to the state directory |
| `SLOS_COLLECTOR` | Default `duda-daily-monitor`, the routine's name in the registry |

Options: `--verification <browser file>` (independent verification results),
`--run-valid false --run-invalid-reason "..."` (mark the run untrusted),
`--check-date YYYY-MM-DD`, `--limit N`, `--max-seconds 600`.

Try it without sending anything:

- `--dry-run` prints what would be sent for each site. No network at all, no
  key needed, nothing written.
- `--dry-run --dry-run-online` also looks up which sites are mapped (read-only).
  This produces the full mapping report for all 42 sites.

The state directory must be this step's own. It refuses `/work/temp`.

## What is in the state directory

| File | Contents |
|---|---|
| `last_run.json` | The result of the last run: counts and one line per site |
| `runs/` | A copy of every run's result |
| `pending.json` | Deliveries not yet confirmed. Retried first on the next run |
| `run_receipts.json` | What each run has reported so far, so an earlier run can be marked complete later |
| `expired.json` | Deliveries that could not be made within seven days. SpearlanceOS no longer accepts that date, and the date is never changed. A person decides what to do with these |

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every mapped site was delivered and read back. Sites that are not mapped are listed, in the output and in `last_run.json`, but do not count against the run |
| 2 | Partial: a mapped site is still pending or was refused, a backlog entry expired, or the run receipt could not be recorded. Look at `last_run.json` |
| 3 | The run was untrusted. Reported as "could not tell" for every site |
| 4 | The key was rejected, permission was refused, or the answer came from the wrong environment. Stopped at once; nothing retried. Needs a person |
| 5 | The input file or the settings could not be used (for example the file has no `checked_at`, so the measurements cannot be dated). Nothing was sent |

Sites being down does not change the exit code. A run that correctly reports
three outages exits 0. Sites left out with `--limit` are counted as out of
scope, like unmapped ones.

## Three small changes recommended in the collector

1. Write the run's validity into the JSON: `"run_valid": false` with
   `"run_invalid_reason": "..."` when the mass-failure rule fires (today that
   is only printed). Until then this step applies the same rule itself (30% of
   sites, at least five, with every https route unreachable), but it cannot see
   the neutral controls.
2. Write the second-pass results into the JSON as `"second_pass"` on each
   re-probed row (same shape as the first pass, with its own `checked_at`).
3. Write the JSON to a per-run path instead of the shared `/work/temp` file.

## Switching it off

Stop running the command. That is the whole rollback. The collector, its
schedule and its Slack alerts do not depend on this step and are unaffected.
Reports already delivered stay in the health log. The state directory can be
kept or deleted.

## Approval gates

1. **Site mapping first.** Garrett approves which Duda sites belong to which
   client. Unapproved sites are skipped.
2. **Dev first**, with synthetic clients, using a Dev agent key.
3. **Production needs its own, separate approval**, its own key and its own
   `SLOS_EXPECT_ENVIRONMENT`. A Dev backlog is never sent to Production.

## Tests

```
cd tools/site-check-reporter && python3 -m unittest -v test_report_site_checks
```

70 tests. They run against a fake API inside the test file and made-up sites
(`.invalid`, `example.com`). They show the step behaves as described; they do
not prove anything about the real API. See
`docs/fulfillment/evidence/2026-12-11-phase5/NOTES-site-check-reporter.md`.
