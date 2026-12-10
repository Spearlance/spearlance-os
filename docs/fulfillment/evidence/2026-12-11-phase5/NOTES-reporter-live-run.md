# Reporting step: live run against Dev (mocked collector output)

Date: 2026-12-10. Environment: Dev (`zlljsdaxsggkasvympku`) only. Collector
files: the synthetic fixtures in `tools/site-check-reporter/fixtures/` (invented
sites on `.invalid` names). No real website was probed and the real collector
was not run or changed.

## Setup

- Five synthetic monitored sites were recorded on the synthetic demo client
  through `save_monitored_site` (platform `duda`, ids `s-alpha001`,
  `s-bravo002`, `s-bravo003`, `s-delta004`, `s-echo0005`). Two fixture sites
  were left unmapped on purpose.
- A one-day key was issued to the synthetic Viktor agent, used from a key file,
  and revoked afterwards.

## Runs and results

| Run | Exit | Result |
|---|---|---|
| Dry run with mapping lookups | 0 | 5 mapped, 2 not mapped, nothing sent |
| Healthy file | 0 | 5 reported and read back, 2 out of scope |
| Incident file | 0 | 5 reported; apex failures recorded as failures |
| Incident file again (same content) | 0 | No new report rows and no new run row (same submission ids, same run id) |
| Recovered file with browser verification | 0 | 5 reported; failure start and recovery time kept |
| Blocked-network file | 3 | 5 reported as "could not tell"; run recorded as failed, collection not trusted |
| Wrong environment name | 4 | Stopped before sending anything |

## What the Health Log held afterwards (check date 2026-12-09)

- Each mapped site has exactly 4 reports (healthy, incident, recovered,
  blocked network). The repeated delivery added none.
- Coverage reads "4 of 8 checks tested" (3 of 8 where no registry date was
  available). No site shows a full pass, because the collector does not measure
  robots.txt, sitemap, homepage content or indexability.
- The two sites that failed in the incident file kept
  `first_failed_at` 12:40, `recovered_at` 14:10 and worst state of the day
  `fail`, even after later healthy reports.
- After the blocked-network run the day's summary for every site is
  "collection failed", not an outage and not an all-clear.
- Run history for `duda-daily-monitor`: 4 runs, 3 succeeded, 1 failed, each
  with 5 processed and 2 skipped.

## Not proven here

- The real collector's JSON has not been seen. Field names for the four entry
  points are taken from Viktor's inventory and still need his confirmation.
- Nothing is installed or scheduled on Viktor's side.
- One point to decide: when the last report of a day is untrusted, the day's
  summary shows "collection failed" even though earlier trusted measurements
  exist for that day (they are kept and shown in the report list).

## Left in Dev

The five synthetic monitored sites, their 20 reports and 4 run rows remain on
the demo client so the screens have data to show. The test key is revoked.
