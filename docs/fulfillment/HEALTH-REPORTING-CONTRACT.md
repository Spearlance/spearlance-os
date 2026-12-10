# Health reporting contract (version 2)

Written 2026-12-10, revised the same day (see section 12, "Revision 2"), against migration `20261211130000_fulfillment_monitoring_registry`
and the `fulfillment-api` code of the same branch. It is the complete description
of what a monitor sends to SpearlanceOS and what comes back. An adapter can be
written from this document alone.

Status: **Dev only. Nothing is scheduled or activated by this contract.** The
operations record what a monitor reports. They do not run checks, alert anyone,
or start a routine.

Contents

1. Transport, callers and errors
2. What a monitor does on each run (the short version)
3. `find_monitored_site`
4. `record_health_check`
5. How results are derived
6. How a day is stored (duplicates, later reports, recovery)
7. `get_website_health` and `get_health_reports`
8. `record_site_check` and `list_check_types`
9. `report_routine_run`, `get_routine_history`, `list_routines`
10. Worked examples, one per failure scenario
11. Limits in one table
12. What changed from version 1

---

## 1. Transport, callers and errors

### Request

```
POST {project}/functions/v1/fulfillment-api
Authorization: Bearer <agent key (slos_...) or a signed-in person's session token>
Content-Type: application/json

{ "operation": "<name>", "input": { ... } }
```

No other top-level field is accepted. Every operation refuses unknown fields
inside `input` (`INVALID_INPUT`). The same operations are offered as tools by
`fulfillment-mcp` under the same names and with the same input.

### Response

Success, HTTP 200:

```json
{ "ok": true, "data": { ... }, "meta": { "request_id": "…", "environment": "…" } }
```

Refusal:

```json
{ "ok": false, "error": { "code": "MAPPING_MISSING", "message": "…", "details": null }, "meta": { … } }
```

All examples below show only `input` and `data`.

### Error codes

| Code | HTTP | Meaning for a monitor | Retry? |
|---|---|---|---|
| `UNAUTHENTICATED` | 401 | No valid key or session | No. Fix the key |
| `FORBIDDEN` | 403 | The caller is not assigned to this client, or the action is for people only | No |
| `MODULE_DISABLED` | 403 | The client's Website module is not active | No. Skip the site and say so in the run report |
| `INVALID_INPUT` | 400 | The request breaks a rule in this document. `details` lists `{path, message}` when the shape was wrong | No. Fix the request |
| `UNKNOWN_OPERATION` | 404 | Wrong operation name | No |
| `MAPPING_MISSING` | 409 | The site is not an **active monitored site** of this client. Nothing was recorded | No. Report it as unmapped; a person must map it |
| `CONFLICT` | 409 | Two monitored sites of the client match the address; or the routine is not registered as active; or a record changed since it was loaded | No |
| `RATE_LIMITED` | 429 | Too many calls. `Retry-After` header gives seconds | Yes, after the wait |
| `UPSTREAM_UNAVAILABLE` | 503 (500 for an unexpected error) | The data store could not be reached | Yes, with the **same** `submission_id` / `run_id` |

There is no `NOT_FOUND` code. "This site is not mapped" is `MAPPING_MISSING`.

### Who may call

A caller is an admin, an account manager, or an agent identity. An agent can
only work on clients it has been assigned to, and only where the Website module
is active. A monitor needs its own agent identity; it never uses a person's
session or a service key.

### Retrying

A retry must **re-send the same request with the same `submission_id`** (or
`run_id`). It must never re-probe the site to build a new request: that would
turn a delivery problem into a second measurement.

---

## 2. What a monitor does on each run

1. For each site it measured, find the client: `find_monitored_site` by
   platform site id (preferred) or host. Zero matches: do not report the site;
   count it as unmapped (`items_skipped` in the run report). More than one: do not guess; count it as ambiguous.
   `accepts_reports: false`: the site is recorded but not active; do not report.
2. Send one `record_health_check` per site, with raw measurements
   (`entry_points`, `probe`), a `submission_id`, and `collection` when the run
   was not fully trustworthy.
3. Checks that were not run are **left out**. Leaving a field out means "not
   tested"; it is stored as `unknown`. Never send `pass` for something that was
   not measured.
4. If the whole run was untrustworthy (for example the monitoring network was
   blocked), still send each site with `collection.status = "untrusted"`. That
   records "we looked and could not tell", which is different from silence.
5. Finish with one `report_routine_run` for the run as a whole.

---

## 3. `find_monitored_site`

Read-only. Never creates a mapping.

### Input

| Field | Type | Rules |
|---|---|---|
| `platform` | string | One of `duda`, `astro`, `wordpress`, `webflow`, `shopify`, `custom`, `other`, `unknown`. Required with `platform_site_id` |
| `platform_site_id` | string, 1 to 200 | The site's id at the platform |
| `host` | string, 3 to 300 | A host name such as `www.example.com`. A scheme, path or port is stripped |

Give **either** `platform` + `platform_site_id` **or** `host`. Both or neither is
`INVALID_INPUT`.

### Output

```json
{
  "sites": [
    {
      "site_id": "0f600000-0000-4000-8000-0000000000a1",
      "client_id": "0f600000-0000-4000-8000-00000000000a",
      "client_name": "Example Client",
      "site_url": "https://www.example-client.invalid/",
      "platform": "duda",
      "platform_site_id": "a1b2c3d4",
      "alternate_hosts": [],
      "monitoring_state": "active",
      "accepts_reports": true,
      "verification_status": "verified",
      "matched_on": "twin_host"
    }
  ],
  "count": 1,
  "ambiguous": false,
  "note": "Only sites of clients you can work on are listed. No match means: not mapped, or not yours to see. Do not guess a client."
}
```

- `matched_on`: `platform_site_id`, `canonical_host`, `twin_host` (the apex/www
  twin: `example.com` and `www.example.com` are one site) or `alternate_host`.
- Only sites of clients the caller is assigned to **and** whose Website module
  is active are returned. A site of any other client is simply absent: the
  answer is the same as "not mapped", on purpose.
- `count: 0` is a normal answer (HTTP 200), not an error.
- Use `client_id` and `site_url` from the match in `record_health_check`.

Related: `list_monitored_sites` (`client_id?`, `monitoring_state?`, `platform?`)
lists the sites the caller can see; `save_monitored_site` records one. An agent
can only **propose** a site (`monitoring_state: "proposed"`); a person makes it
active. A proposed site does not accept reports.

---

## 4. `record_health_check`

One report, for one site, for one day.

### Input

| Field | Type | Required | Rules |
|---|---|---|---|
| `client_id` | uuid | yes | The client the site belongs to |
| `site_url` | string | yes | A site root: `https://host/`. No path, query or credentials. May be the canonical address, its apex/www twin, or a recorded alternate host; it is stored under the canonical address |
| `check_date` | `YYYY-MM-DD` | yes | The day measured. From 7 days ago to tomorrow (database clock, UTC) |
| `collector` | string | yes | The `routine_key` of the monitor, for example `duda-daily-monitor`. Lower-case letters, digits, `-`, `_`; 3 to 80 characters |
| `submission_id` | string | no, strongly advised | Idempotency key. 8 to 200 of `A-Z a-z 0-9 . _ : -`. Unique per site and day. Suggested: `<routine>:<date>:<host>:<run or pass>` |
| `observed_at` | ISO 8601 with offset | no for today's checks, **yes for a late delivery** | When the measurements were taken. Default: the time of the call. Must be on `check_date` or the day either side (UTC), and at most 10 minutes in the future. See "Late and backlog deliveries" in section 6 |
| `entry_points` | array, at most 8 | no | See below. At most 6,000 characters of JSON |
| `probe` | object | no | Single-value measurements. See below |
| `checks` | object | no | Results stated outright, used **only** for a check the measurements say nothing about. Keys: the eight check names. Values: `pass`, `warn`, `fail`, `unknown` |
| `notes` | array, at most 20 | no | `{ "check": <check name>, "detail": <1 to 300 chars> }`. At most 6,000 characters of JSON |
| `collection` | object | no | `{ "status": "ok" \| "partial" \| "untrusted", "reason": <3 to 500 chars> }`. `reason` is required unless `ok`. Default `ok` |
| `confirmed` | boolean | no | An independent second look (another network, or a browser) agreed with this report. Default `false` |

The eight checks, in order: `reachability`, `tls`, `domain_expiry`,
`https_redirect`, `robots_txt`, `sitemap`, `homepage_content`, `indexability`.

#### `entry_points[]`

One element per way into the site that the monitor requested.

| Field | Type | Rules |
|---|---|---|
| `label` | string, required | `https_apex`, `http_apex`, `https_www`, `http_www` for a site with an apex and a www form; `https_host`, `http_host` for a true subdomain (for example `shop.example.com`), which has no www form |
| `requested_url` | string, required | The address requested, `http://…` or `https://…` |
| `ok` | boolean | Did **a response come back at all**? This is not "the status was healthy". `false` means the request failed |
| `http_status` | integer 100 to 599 | The final status after following redirects |
| `final_url` | string | Where the request ended after redirects |
| `error` | string, at most 300 | The request error, when no response came back |
| `redirect_hops` | integer 0 to 50 | |
| `skipped` | boolean | `true` when this entry point was deliberately not requested. A skipped entry point is not a result |

Do not invent an entry point. A subdomain site sends `https_host` and
`http_host` only (or marks a www form `skipped`).

An entry point with no `http_status`, no `error` and `ok` not `false` measured
nothing and is stored as `unknown`.

#### `probe`

| Field | Type | Feeds |
|---|---|---|
| `error` | `timeout`, `dns`, `connection`, `tls` | `reachability` (first three: fail), `tls` (`tls`: fail) |
| `http_status` | integer 100 to 599 | `reachability`: 200 to 399 pass, otherwise fail |
| `response_time_ms` | number 0 to 600,000 | `reachability`: over 5,000 ms warns |
| `tls_valid` | boolean | `tls`: `false` fails |
| `tls_expires_on` | `YYYY-MM-DD` | `tls`: past fails, under 14 days warns |
| `domain_expires_on` | `YYYY-MM-DD` | `domain_expiry`: past fails, under 30 days warns |
| `domain_expiry_source` | `rdap`, `whois`, `registrar_account`, `other` | Where the date came from. Stored as `registry` when left out |
| `domain_lookup_error` | string, 1 to 200 | The registry lookup failed. `domain_expiry` stays `unknown` |
| `tls_lookup_error` | string, 1 to 200 | The certificate probe itself failed and the cause is not known. `tls` stays `unknown`. Never send `tls_valid: false` or `error: "tls"` for this: those mean the certificate was read and is not valid |
| `redirects_to_https` | boolean | `https_redirect` (only if no HTTP entry point is sent) |
| `robots_txt_status` | integer 100 to 599 | `robots_txt`: 2xx pass, 404 warn, other fail |
| `robots_blocks_all` | boolean | `robots_txt`: `true` fails |
| `sitemap_status` | integer 100 to 599 | `sitemap`: 2xx pass, 404 warn, other fail |
| `sitemap_url_count` | integer | `sitemap`: 0 warns |
| `homepage_marker_found` | boolean | `homepage_content`: `false` fails |
| `homepage_noindex` | boolean | `indexability`: `true` fails |

These thresholds are the same as in version 1. They classify the log. They are
not an alert policy; who is told about what stays with the monitor.

### Output

```json
{
  "health_check": { … the day row, see section 7 … },
  "needs_attention": true,
  "summary": "fail",
  "coverage": {
    "checks_tested": 4, "checks_total": 8, "fully_tested": false,
    "coverage_label": "4 of 8 checks tested",
    "untested": ["robots_txt", "sitemap", "homepage_content", "indexability"]
  },
  "created": false,
  "duplicate": false,
  "applied": true,
  "submission": {
    "id": "fab76980-ac65-493a-9070-2b04a847528e",
    "submission_id": "csc:2026-12-09:www.example-client.invalid:run2",
    "received_at": "2026-12-10T10:53:49.439926+00:00",
    "applied": true,
    "collection_status": "ok",
    "overall_status": "fail"
  },
  "site": {
    "site_id": "0f600000-0000-4000-8000-0000000000a1",
    "site_url": "https://www.example-client.invalid/",
    "reported_as": "https://www.example-client.invalid/"
  },
  "this_report": {
    "checks": { "reachability": "fail", "tls": "pass", "domain_expiry": "pass", "https_redirect": "pass",
                "robots_txt": "unknown", "sitemap": "unknown", "homepage_content": "unknown", "indexability": "unknown" },
    "summary": "fail",
    "coverage": { … same shape as above, for this report alone … },
    "collection": { "status": "ok", "reason": null }
  },
  "overrides": []
}
```

| Field | Meaning |
|---|---|
| `health_check` | The day row **after** this report. It can hold results of earlier reports of the same day |
| `summary` | The day in one word: `fail`, `warn`, `collection_failed`, `unknown`, `partial_pass`, `pass`. See section 5.6 |
| `needs_attention` | The day's `overall_status` is `fail` or `warn`. Always `false` in the answer to an untrusted report |
| `coverage` | How much of the day is tested. `untested` checks are `unknown`, never pass |
| `created` | This report created the day row |
| `duplicate` | This `submission_id` was already accepted for this site and day. Nothing changed, nothing was counted |
| `same_content` | Only on a duplicate: `true` when the repeated request evaluated to the same content as the stored one. `false` means the same id was re-used for different measurements: a bug in the sender |
| `applied` | This report changed the state shown for the day. `false` for a duplicate, an untrusted collection, and a report older than what is already shown |
| `submission` | The stored report (the history row). On a duplicate: the original one |
| `site.site_url` | The canonical address the report was stored under. `site.reported_as` is what was sent |
| `this_report` | What this report alone evaluated to |
| `overrides` | Stated `checks` that the measurements contradicted: `{check, stated, derived}`. The measurement was used |
| `collection_failed` | Present and `true` only in the answer to an untrusted report |

### Errors specific to this operation

| Code | When |
|---|---|
| `MAPPING_MISSING` | The site is not a monitored site of this client, or it is recorded but `proposed`, `paused` or `retired`. The message says which. Nothing is recorded |
| `CONFLICT` | More than one monitored site of the client matches the address. Report against the canonical address |
| `MODULE_DISABLED` | The client's Website module is not active |
| `FORBIDDEN` | The caller is not assigned to this client |
| `INVALID_INPUT` | Any rule above; also: `check_date` out of range; `observed_at` out of range, including a `check_date` that is not today sent without `observed_at` (the message says to send it); a result of `pass` for reachability sent together with a failed or off-domain entry point (cannot happen through the API, which derives the result itself) |

---

## 5. How results are derived

The API derives every result from the raw measurements. The monitor does not
decide pass or fail.

### 5.1 Which hosts are "this site"

The site's canonical host, its apex/www twin, and the `alternate_hosts`
recorded on the monitored site. Nothing else. The parent domain of a subdomain
site is **not** this site.

### 5.2 Each entry point

| Situation | Entry point `state` | Finding `kind` |
|---|---|---|
| `skipped: true` | `skipped` | none |
| Nothing measured | `unknown` | none |
| No response (`ok: false` or an `error`, and no `http_status`) | `fail` on https, `warn` on http | `unreachable` |
| Final status 400 or above | `fail` on https, `warn` on http | `http_error` |
| `final_url` is on a host that is not this site, **whatever the status** | `fail` | `off_domain_redirect` |
| Otherwise | `pass` | none |

Stored with each entry point: `state`, `final_host`, `off_domain`,
`downgraded` (https entry point that ended on http), `upgraded` (http entry
point that ended on https; `null` when not applicable or not measured).

### 5.3 Reachability

- `fail` if any entry point is `fail`. A healthy www never hides a failed apex.
  A parked or forwarded domain answering 200 is a failure.
- otherwise `warn` if any entry point is `warn` (only port-80 entry points failed).
- otherwise `pass`, **only if** the site's own canonical address (same scheme
  and host as the monitored site's `site_url`) was itself requested and passed.
- otherwise `unknown`.

### 5.4 HTTPS redirect

Judged only for entry points where a response came back with a `final_url`.

- `fail` if an https entry point ended on http (`https_downgrade`), or the http
  form of the canonical host never reached https (`no_https_upgrade`).
- `warn` if the http form of the twin host never reached https.
- `pass` if at least one http entry point was measured and every measured one
  ended on https.
- `unknown` otherwise.

### 5.5 Combining evidence

1. Entry points and `probe` are both raw evidence. Where both speak about the
   same check, the **worse** result is used (fail > warn > pass).
2. A result stated in `checks` is used only where raw evidence says nothing.
   - Exception: a stated `pass` for `reachability` is never used on its own.
     Reachability passes only on a reported request to the site's own address
     (section 5.3). A stated pass with no such measurement stays `unknown`,
     adds a finding of kind `not_collected` and is listed in `overrides`, so a
     day cannot read as fully tested on a claim alone. A stated `warn` or
     `fail` is still kept.
   If it disagrees with raw evidence it is ignored and listed in `overrides`.
   Stating `unknown` states nothing.
3. A lookup that failed is not evidence:
   - `probe.domain_lookup_error` keeps `domain_expiry` at `unknown` even if a
     result was stated, and adds a finding of kind `not_collected`. A failed
     lookup is not an expired domain and is not downtime.
   - `probe.tls_lookup_error` keeps `tls` at `unknown` even if a result was
     stated, and adds a finding of kind `tls_lookup_error`. A certificate
     probe that failed is never treated as an invalid certificate.
   - Either applies only when nothing was actually read. If the same report
     also carries a real measurement for that check (`tls_valid`,
     `tls_expires_on`, `domain_expires_on`), the measurement decides and no
     lookup finding is added.
   - A result stated in `checks` for that check is not used and is listed in
     `overrides` (for example `{check: "tls", stated: "fail", derived: "unknown"}`).
4. `collection.status = "untrusted"`: every check of the report is `unknown`,
   findings and measurements are dropped, the entry points are kept as raw
   evidence with `state: "unknown"` (or `skipped`). The report can be neither a
   pass nor a failure. All eight checks are treated this way, including TLS
   and domain expiry.
5. `collection.status = "partial"`: results are used as measured; the reason is
   stored with the report.

Findings: `{ "check", "result", "kind", "detail", "entry_point"? }`. `kind` is
one of `unreachable`, `http_error`, `off_domain_redirect`, `https_downgrade`,
`no_https_upgrade`, `not_collected` (the registry lookup failed),
`tls_lookup_error` (the certificate probe failed), `measurement` (a threshold
on a `probe` value), `note` (from `notes`).

### 5.6 The day in one word (`summary` / `health_summary`)

| Value | Rule |
|---|---|
| `fail` | Any check failed |
| `warn` | No failure, at least one warning |
| `collection_failed` | No failure or warning, and the latest report could not be trusted |
| `unknown` | Nothing was tested |
| `partial_pass` | Everything tested passed, but fewer than eight checks were tested |
| `pass` | All eight checks were tested and passed |

`overall_status` is the older field and is unchanged: it is `pass` as soon as
one check passed and none failed or warned. **Do not show `overall_status`
alone**; a day with one check tested reads `pass` there. Show `summary` with
`coverage_label`.

---

## 6. How a day is stored

There is one row per site and day (`website_health_checks`) and one row per
accepted report (`website_health_reports`, append-only).

| Situation | What happens |
|---|---|
| First report of the day | The day row is created |
| Same `submission_id` again | Nothing changes. `duplicate: true`, `applied: false`. Not counted |
| No `submission_id` | Every call counts as a new report. A retry is counted twice |
| A later report | A tested check replaces the stored result. **`unknown` never erases a tested result.** Measurements that are sent replace the stored ones; others are kept |
| Findings | Belong to a check. When a check is tested again its earlier findings leave the day row (they stay in the history). A finding on an untested check (a note, `not_collected`, `tls_lookup_error`) is kept only while the day has no tested result for that check |
| Failure | `first_failed_at` is the earliest `observed_at` of a failing report that day |
| Recovery | When a day that had a failure no longer shows one, `recovered_at` is set to that report's `observed_at`. `worst_state_today` keeps the worst state seen. If the site fails again, `recovered_at` is cleared |
| Untrusted report | Stored in the history with every check `unknown` and `applied: false`. The day's checks are **not changed**. The day is flagged `collection_failed: true` with `collection_status: "untrusted"` and the reason, unless a newer trusted report is already shown. A later trusted report clears the flag |
| Out-of-order report (`observed_at` earlier than what is shown) | Stored in the history, `applied: false`. It does not replace the newer state. It still counts toward `first_failed_at` and `worst_state_today` |
| Domain expiry date | `client_domains.expiry_date` is updated only when the report is trusted and applied, the site is linked to a domain record, and `domain_expiry_source` is not `other` |

Two reports for the same site and day are processed one at a time.

### Late and backlog deliveries

`observed_at` is what orders the reports of a day. When it is left out, **the
time of the call is used**. That is right for a report sent straight after
measuring, and wrong for anything delivered later.

- A report delivered late (a retry after an outage of SpearlanceOS, a backlog
  of several days) must send the **original** `observed_at`, the time the
  measurements were taken.
- An older `observed_at` is accepted for any `check_date` in the window (7 days
  back to tomorrow), as long as it falls on `check_date` or the day either
  side (UTC).
- If the day already shows a state observed later, the late report goes to the
  history only: `applied: false`, `duplicate: false`. It still counts toward
  `first_failed_at`, `worst_state_today` and `reports`. If nothing newer is
  shown, it is applied like any other report.
- A report for a `check_date` more than a day from now sent **without**
  `observed_at` is refused with `INVALID_INPUT` ("This check date is not
  today. Send observed_at: …"). It is refused rather than dated now, because
  dating it now would let an old measurement replace a newer one.
- Backlog reports may be delivered in any order. The result is the same.

---

## 7. `get_website_health` and `get_health_reports`

### `get_website_health` input

| Field | Type | Rules |
|---|---|---|
| `client_id` | uuid, required | |
| `site_url` | site root | Only this site |
| `from`, `to` | `YYYY-MM-DD` | Inclusive |
| `overall_status` | `pass`, `warn`, `fail`, `unknown` | Filter on the older field |
| `include_reports` | boolean | Also return the reports received for the days listed (at most 500) |
| `limit` | 1 to 200, default 50 | |
| `cursor` | string | From `next_cursor` |

### Output

```json
{
  "health_checks": [ { … day row … , "checks_total": 8, "untested": ["robots_txt", …] } ],
  "checks": ["reachability", "tls", "domain_expiry", "https_redirect", "robots_txt", "sitemap", "homepage_content", "indexability"],
  "next_cursor": null,
  "sites": [ { "id", "site_url", "platform", "platform_site_id", "alternate_hosts", "monitoring_state", "verification_status", "domain_id", "updated_at" } ],
  "site_checks": [ { "site_id", "site_url", "platform", "monitoring_state", "results": [ … ], "not_tested": [ … ] } ],
  "check_types": [ … the catalogue, see section 8 … ],
  "reports": [ … only with include_reports … ],
  "reading_guide": { "unknown": "…", "health_summary": "…", "overall_status": "…" }
}
```

Day row fields:

| Field | Meaning |
|---|---|
| `id`, `client_id`, `site_url`, `check_date`, `site_id`, `domain_id` | Identity. `site_url` is the canonical address |
| the eight check names | `pass`, `warn`, `fail` or `unknown` |
| `overall_status`, `checks_tested` | Version 1 fields, unchanged |
| `health_summary` | Section 5.6 |
| `fully_tested`, `coverage_label` | `true` only when all eight are tested; "4 of 8 checks tested" |
| `checks_total`, `untested` | Added by this operation on every row |
| `http_status`, `response_time_ms`, `tls_expires_on`, `domain_expires_on` | Latest measurements |
| `findings` | Current findings, each naming its check |
| `entry_points` | The entry points of the latest applied report that sent any |
| `collection_status`, `collection_reason` | Of the latest report. `null` on rows written before version 2 |
| `collection_failed`, `last_collection_failed_at` | The latest look at the site could not be trusted |
| `confirmed` | The latest applied report was independently confirmed |
| `first_failed_at`, `recovered_at`, `worst_state_today` | Section 6 |
| `last_submission_id`, `last_observed_at` | Of the latest applied report |
| `reports` | How many reports were accepted for the day (duplicates not counted) |
| `collector`, `checked_at` | Who reported last and when it was received |

`site_checks[].results[]`: the newest result of each non-daily check:
`{ id, check_key, check_date, state, summary, items_checked, items_failed, collector, collection_status, observed_at }`.
`site_checks[].not_tested[]`: the non-daily checks with no tested result for
that site. A check listed there has not been tested; it is not a pass.

### `get_health_reports`

Input:

| Field | Type | Required | Rules |
|---|---|---|---|
| `client_id` | uuid | yes | |
| `site_url` | site root | yes | The canonical address, its twin or an alternate host |
| `check_date` | `YYYY-MM-DD` | yes | |
| `submission_id` | 8 to 200 of `A-Z a-z 0-9 . _ : -` | no | Return only the report sent under this id |
| `limit` | integer 1 to 100 | no | Default 50 |

Output:

```json
{
  "site_url": "https://www.example-client.invalid/",
  "check_date": "2026-12-09",
  "total": 7,
  "reports": [ … newest first … ]
}
```

- `reports` is ordered **newest first** by the time received (then by
  `observed_at`). `total` is how many reports match, before `limit`.
- With `submission_id`, the answer holds exactly that submission (`total: 1`)
  or nothing (`total: 0`, `reports: []`), however many reports the day has.
  This is how a reporter reads back what it sent. No match is HTTP 200, not an
  error.
- Each report: `id`, `client_id`, `site_id`, `site_url`, `check_date`,
  `submission_id`, `collector`, `received_at`, `observed_at`,
  `collection_status`, `collection_reason`, `confirmed`, `applied`,
  `overall_status`, `checks`, `measurements`, `findings`, `entry_points`,
  `reported_by_kind`. Reports that were not applied are included.

`get_website_health` with `include_reports: true` returns the same report
fields for the days listed, newest first within each day and site, at most 500.

---

## 8. `record_site_check` and `list_check_types`

For checks that do not run daily. One result per site, check and day.

### `record_site_check` input

| Field | Type | Required | Rules |
|---|---|---|---|
| `client_id` | uuid | yes | |
| `site_url` | site root | yes | Same identity rules as the health log |
| `check_key` | string | yes | `indexability_change`, `inventory_change`, `broken_links`, `tracking`, `forms`, `performance`, `accessibility`, `visual_regression`. The eight daily checks are refused here |
| `check_date` | `YYYY-MM-DD` | yes | From 35 days ago to tomorrow |
| `collector` | routine key | yes | |
| `state` | `pass`, `warn`, `fail`, `unknown` | yes | The monitor decides this one; there is no evaluator for these checks |
| `summary` | string, at most 1,000 | no | One or two sentences |
| `evidence` | object, under 6,000 characters of JSON | no | For example the failing URLs. No page bodies, personal data or credentials |
| `items_checked`, `items_failed` | integer, 0 or more | no | |
| `submission_id` | as above | no | |
| `observed_at` | ISO 8601 with offset | no | Not more than 10 minutes in the future |
| `collection` | as above | no | `untrusted` stores `unknown` and replaces nothing |

### Output

```json
{
  "check_result": {
    "id": "a138a9c8-e677-4a8b-b142-f58d849dcaac",
    "client_id": "0f600000-0000-4000-8000-00000000000a",
    "site_id": "0f600000-0000-4000-8000-0000000000a1",
    "site_url": "https://www.example-client.invalid/",
    "check_key": "broken_links",
    "check_date": "2026-12-09",
    "state": "warn",
    "summary": "2 of 148 internal links return 404.",
    "evidence": { "broken": [ { "url": "https://www.example-client.invalid/old-page", "status": 404,
                                "linked_from": "https://www.example-client.invalid/services" } ] },
    "items_checked": 148,
    "items_failed": 2,
    "collector": "duda-daily-monitor",
    "collection_status": "ok",
    "collection_reason": null,
    "submission_ids": ["links:2026-12-09:www.example-client.invalid"],
    "observed_at": "2026-12-09T08:00:00+00:00",
    "reports": 1,
    "checked_at": "…", "created_at": "…", "updated_at": "…", "created_by": "…"
  },
  "created": true,
  "duplicate": false,
  "applied": true,
  "needs_attention": true
}
```

A later report the same day replaces the result, unless it is `unknown` or
older (`applied: false`). A repeated `submission_id` returns
`duplicate: true` and changes nothing (the last 20 ids are remembered per row).
Errors: as for `record_health_check`, plus `INVALID_INPUT` for an unknown
`check_key` or one of the daily eight.

### `list_check_types`

Input `{}`. Output `{ "check_types": [ … ], "status_meanings": { … }, "note": "…" }`.
Each type: `key`, `label`, `category`, `verifies`, `default_frequency`
(`daily`, `weekly`, `monthly`, `on_publish`, `on_demand`), `also_on_publish`,
`method`, `cost_tier`, `rationale`, `platform_notes`, `recorded_via`
(`record_health_check` or `record_site_check`), `implemented_by` (a routine
key or null), `status` (`collected`, `available_not_connected`, `planned`).
The catalogue schedules nothing.

---

## 9. `report_routine_run`, `get_routine_history`, `list_routines`

A run report says how the **routine** did, separately from what it found on
the sites.

### `report_routine_run` input

| Field | Type | Required | Rules |
|---|---|---|---|
| `routine_key` | string | yes | Must already be in the registry |
| `status` | `succeeded`, `partial`, `failed`, `skipped` | one of `status` / `succeeded` | |
| `succeeded` | boolean | | Version 1 field, still accepted. `true` means `succeeded`, `false` means `failed`. If both are sent they must agree |
| `run_id` | 8 to 200 of `A-Z a-z 0-9 . _ : -` | no, strongly advised | Idempotency key, unique per routine |
| `started_at`, `finished_at` | ISO 8601 with offset | no | `finished_at` defaults to now; within the last 35 days and not more than 10 minutes ahead; `started_at` not after it |
| `collection_ok` | boolean | no | Did the routine itself work (collect and deliver)? `false` for a run whose measurements could not be trusted |
| `items_processed`, `items_failed` | integer, 0 or more | no | For the site check: sites reported; sites that should have been reported and were not |
| `items_skipped` | integer, 0 or more | no | Items deliberately out of scope, for example sites that are not mapped to a client. They are not failures and do not make a run `partial` |
| `cost` | number, 0 or more | no | |
| `cost_unit` | `viktor_credits`, `usd`, `none`, `unknown` | no | |
| `evidence_url` | http(s) URL | no | |
| `note` | string, at most 500 | no | |
| `client_id` | uuid | no | Only for a routine registered for one client |

### Output

```json
{
  "routine": { … the registry entry after the report … },
  "run": {
    "id": "981d8399-7d43-4200-bec1-d8131c3d6a7d",
    "routine_id": "67870b83-8053-4446-a96c-c32931264175",
    "run_id": "csc:2026-12-09:run1",
    "status": "partial",
    "started_at": "2026-12-09T12:30:00+00:00",
    "finished_at": "2026-12-09T12:41:30+00:00",
    "collection_ok": true,
    "items_processed": 27,
    "items_failed": 2,
    "items_skipped": 15,
    "cost": 212.0,
    "cost_unit": "viktor_credits",
    "summary": "42 seen, 25 reported, 2 not delivered, 15 not mapped.",
    "evidence_url": null,
    "revision": 1,
    "updated_at": null,
    "reported_by_kind": "agent",
    "reported_by": "…", "created_at": "…"
  },
  "duplicate": false,
  "updated": false
}
```

### Reporting the same run again

There is one history row per `run_id`, always. Sending a `run_id` that already
exists does one of three things:

| The new report | Result |
|---|---|
| Changes nothing that is stored | No-op. `duplicate: true`, `updated: false`. The stored run is returned |
| Differs, and its status is the same or better (`failed` or `skipped` < `partial` < `succeeded`) | The same row is updated. `duplicate: false`, `updated: true`. `revision` goes up by one and `updated_at` is set |
| Differs, makes the status worse, and carries a `finished_at` later than the stored one | The same row is updated, as above |
| Makes the status worse without a later `finished_at` | Refused: `CONFLICT`. Nothing changes. Send a later `finished_at`, or report a new run under its own `run_id` |

- "Differs" compares `status`, `started_at`, `finished_at`, `collection_ok`,
  `items_processed`, `items_failed`, `items_skipped`, `cost`, `cost_unit`,
  `note` and `evidence_url`.
- **A field that is left out keeps the stored value** and does not count as a
  difference. So a bare retry (`routine_key`, `run_id`, `status`) of a stored
  run is a no-op, and an update needs to send only what changed. A stored
  value cannot be cleared this way.
- Typical use: report `partial` when the run ends with some deliveries still
  failing, then report the same `run_id` as `succeeded` once the retries have
  delivered them.
- Without a `run_id` every call is a new run.

### What the registry entry shows afterwards

- `routine_last_run_at`, `last_run_status`, `last_run_note`: the newest run by
  `finished_at`. A late report of an older run is kept in the history and does
  not move "last run" backwards. When the run that is the last one is reported
  again, these follow it.
- `routine_last_successful_run`: the newest `succeeded` run. If a run that was
  the last successful one is later reported worse, this falls back to the
  newest `succeeded` run left in the history (or `null`).
- `routine_run_status` (the older field; `ok`, `failed`, `unknown`):

  | Status of the newest run | `routine_run_status` |
  |---|---|
  | `succeeded` | `ok` |
  | `partial` with `collection_ok: true` | `ok` (the detail is in `last_run_status` and the history) |
  | `partial` with `collection_ok` false or not given | `unknown` |
  | `failed` | `failed` |
  | `skipped` | unchanged |

- A run report never changes a routine's status, schedule or approval, and
  never makes an entry verified.

Errors: `INVALID_INPUT` "No routine is registered under this key";
`CONFLICT` when the entry's `state` is not `active` or `paused` (a `proposed`,
`held`, `retired` routine, or one an agent wrote down that no person has looked
at, cannot report runs); `CONFLICT` when a repeated `run_id` would make the
stored run worse without a later `finished_at`; `FORBIDDEN` without access.

### `get_routine_history`

Input: `routine_key` (required), `client_id`, `limit` (1 to 200, default 50),
`before` (timestamp, for paging back).

Output: `{ "routine": { … }, "runs": [ … newest first … ], "totals": { "runs_30_days", "succeeded_30_days", "partial_30_days", "failed_30_days", "cost_30_days", "cost_unit" }, "last_run_at", "last_successful_run_at" }`.
Each run has the fields shown above except `reported_by`, including
`items_skipped`, `revision` and `updated_at`. `failed_30_days` counts `failed`
only; `partial` runs are counted in `partial_30_days`.

### `list_routines`

Input: `client_id?`, `registry_status?`, `module_key?`, `execution_platform?`.
Output: `{ "routines": [ … ], "note": "…", "registry_status_meanings": { … } }`.

`registry_status`: `documented` (written down from a source, not checked inside
SpearlanceOS), `verified_active` (an admin confirmed it runs as described),
`proposed`, `paused`, `held`, `retired`. The older `state` field always agrees:
`verified_active` has `state: active`; `documented` has `state: active` (its
source says it runs) or `unknown`; the others are equal.

`save_routine` writes a registry entry. It is documentation only. An agent can
create an entry as `documented` or `proposed`, cannot change the status of an
existing entry, and cannot record that a routine is running. Only an admin can
set `verified_active`. Text that looks like a credential is refused.

---

## 10. Worked examples

All for the site `https://www.example-client.invalid/` (canonical address, a
Duda site) on 2026-12-09, collector `duda-daily-monitor`. Each `input` is
complete; `client_id`, `check_date` and `collector` are omitted after the first
for brevity. Every result shown was produced by running these requests against
the migration on a local test database.

### 10.1 Healthy, four of eight checks tested

```json
{
  "client_id": "0f600000-0000-4000-8000-00000000000a",
  "site_url": "https://www.example-client.invalid/",
  "check_date": "2026-12-09",
  "collector": "duda-daily-monitor",
  "submission_id": "csc:2026-12-09:www.example-client.invalid:run1",
  "observed_at": "2026-12-09T12:31:04Z",
  "entry_points": [
    { "label": "https_apex", "requested_url": "https://example-client.invalid/", "ok": true, "http_status": 200, "final_url": "https://www.example-client.invalid/", "redirect_hops": 1 },
    { "label": "http_apex",  "requested_url": "http://example-client.invalid/",  "ok": true, "http_status": 200, "final_url": "https://www.example-client.invalid/", "redirect_hops": 1 },
    { "label": "https_www",  "requested_url": "https://www.example-client.invalid/", "ok": true, "http_status": 200, "final_url": "https://www.example-client.invalid/", "redirect_hops": 0 },
    { "label": "http_www",   "requested_url": "http://www.example-client.invalid/",  "ok": true, "http_status": 200, "final_url": "https://www.example-client.invalid/", "redirect_hops": 1 }
  ],
  "probe": { "tls_valid": true, "tls_expires_on": "2027-03-01", "domain_expires_on": "2027-11-30", "domain_expiry_source": "rdap" }
}
```

Result: `created: true`, `applied: true`. `reachability`, `tls`,
`domain_expiry`, `https_redirect` = `pass`; the other four `unknown`.
`overall_status: "pass"` but **`summary: "partial_pass"`**,
`coverage_label: "4 of 8 checks tested"`, `needs_attention: false`. The
client's domain record takes the expiry date 2027-11-30.

### 10.2 Duplicate submission

The same request again (same `submission_id`).

Result: `duplicate: true`, `same_content: true`, `applied: false`,
`created: false`. `health_check.reports` stays `1`. `submission` is the
original stored report.

### 10.3 Partial outage: apex down, www healthy

```json
{
  "submission_id": "csc:2026-12-09:www.example-client.invalid:run2",
  "observed_at": "2026-12-09T12:40:00Z",
  "confirmed": true,
  "entry_points": [
    { "label": "https_apex", "requested_url": "https://example-client.invalid/", "ok": false, "error": "ConnectTimeout after 20s" },
    { "label": "http_apex",  "requested_url": "http://example-client.invalid/",  "ok": false, "error": "ConnectTimeout after 20s" },
    { "label": "https_www",  "requested_url": "https://www.example-client.invalid/", "ok": true, "http_status": 200, "final_url": "https://www.example-client.invalid/", "redirect_hops": 0 },
    { "label": "http_www",   "requested_url": "http://www.example-client.invalid/",  "ok": true, "http_status": 200, "final_url": "https://www.example-client.invalid/", "redirect_hops": 1 }
  ],
  "probe": { "tls_valid": true, "tls_expires_on": "2027-03-01", "domain_expires_on": "2027-11-30", "domain_expiry_source": "rdap" }
}
```

Result: `reachability: "fail"`, `summary: "fail"`, `needs_attention: true`,
`confirmed: true`, `first_failed_at: "2026-12-09T12:40:00+00:00"`,
`worst_state_today: "fail"`. Entry point states: `fail`, `warn`, `pass`,
`pass`. `https_redirect` stays `pass` (judged only where a response came
back). Findings on the day row:

```json
[
  { "check": "reachability", "result": "fail", "kind": "unreachable", "entry_point": "https_apex",
    "detail": "https_apex (https://example-client.invalid/) did not answer (ConnectTimeout after 20s)." },
  { "check": "reachability", "result": "warn", "kind": "unreachable", "entry_point": "http_apex",
    "detail": "http_apex (http://example-client.invalid/) did not answer (ConnectTimeout after 20s)." }
]
```

### 10.4 Same-day recovery

At 14:10 the monitor sends the four healthy entry points of 10.1 again
(`submission_id` `…:run3`, `observed_at` `2026-12-09T14:10:00Z`, no `probe`).

Result: `reachability: "pass"`, `summary: "partial_pass"`,
`needs_attention: false`, **`findings: []`** (the 12:40 failure text is gone
from the day row), `first_failed_at: "2026-12-09T12:40:00+00:00"`,
`recovered_at: "2026-12-09T14:10:00+00:00"`, `worst_state_today: "fail"`,
`reports: 3`. `tls` and `domain_expiry` keep the earlier `pass`: this report
did not test them, and `unknown` never erases a tested result. The failing
report is still in `get_health_reports`.

### 10.5 Off-domain redirect answering 200

```json
{
  "submission_id": "csc:2026-12-09:www.example-client.invalid:run4",
  "observed_at": "2026-12-09T15:00:00Z",
  "entry_points": [
    { "label": "https_apex", "requested_url": "https://example-client.invalid/", "ok": true, "http_status": 200,
      "final_url": "https://parked.registrar-pages.invalid/lander", "redirect_hops": 2 },
    { "label": "https_www", "requested_url": "https://www.example-client.invalid/", "ok": true, "http_status": 200,
      "final_url": "https://www.example-client.invalid/", "redirect_hops": 0 }
  ]
}
```

Result: `reachability: "fail"`, `summary: "fail"`, `recovered_at: null`
(failed again). Stored entry point: `"state": "fail"`, `"off_domain": true`,
`"final_host": "parked.registrar-pages.invalid"`, `"http_status": 200`. Finding:

```json
{ "check": "reachability", "result": "fail", "kind": "off_domain_redirect", "entry_point": "https_apex",
  "detail": "https_apex (https://example-client.invalid/) ended on parked.registrar-pages.invalid, which is not this site (HTTP 200)." }
```

If that other host is legitimately the same site, a person records it in the
monitored site's `alternate_hosts`; it then passes.

### 10.6 Registry (RDAP) lookup failed

```json
{
  "submission_id": "csc:2026-12-09:www.example-client.invalid:run5",
  "observed_at": "2026-12-09T15:30:00Z",
  "entry_points": [ … the four healthy entry points of 10.1 … ],
  "probe": { "tls_valid": true, "tls_expires_on": "2027-03-01", "domain_lookup_error": "RDAP timeout after 25s" },
  "collection": { "status": "partial", "reason": "Registry lookup failed for this domain" }
}
```

`this_report`: `domain_expiry: "unknown"`, never `fail`;
`coverage_label: "3 of 8 checks tested"`; `summary: "partial_pass"`;
`collection.status: "partial"`. Sent as the first report of a day, the day row
shows `domain_expiry: "unknown"` with the finding

```json
{ "check": "domain_expiry", "result": "unknown", "kind": "not_collected",
  "detail": "The registry lookup failed (RDAP timeout after 25s). Not tested." }
```

Sent after 10.1 the same day (as here), the day row keeps the earlier tested
`domain_expiry: "pass"` and does not show the note. The domain record's expiry
date is not touched.

### 10.6a Certificate probe failed

First report of 2026-12-08 for the same site. The HTTPS request worked; the
separate certificate probe did not, and the monitor does not know why.

```json
{
  "check_date": "2026-12-08",
  "submission_id": "csc:2026-12-08:www.example-client.invalid:run1",
  "observed_at": "2026-12-08T12:31:04Z",
  "entry_points": [
    { "label": "https_www", "requested_url": "https://www.example-client.invalid/", "ok": true, "http_status": 200,
      "final_url": "https://www.example-client.invalid/", "redirect_hops": 0 }
  ],
  "probe": { "tls_lookup_error": "socket closed before handshake", "domain_expires_on": "2027-11-30", "domain_expiry_source": "rdap" },
  "collection": { "status": "partial", "reason": "Certificate probe failed for this site" }
}
```

Result: `reachability: "pass"`, **`tls: "unknown"`** (not `fail`),
`domain_expiry: "pass"`, `overall_status: "pass"`, `summary: "partial_pass"`,
`coverage_label: "2 of 8 checks tested"`, `needs_attention: false`,
`coverage.untested` starts with `"tls"`. The day row keeps the finding:

```json
{ "check": "tls", "result": "unknown", "kind": "tls_lookup_error",
  "detail": "The certificate probe failed (socket closed before handshake). Not tested." }
```

The finding leaves the day row as soon as a later report that day reads the
certificate. Had the request also said `"checks": { "tls": "fail" }`, `tls`
would still be `unknown` and the answer would carry
`"overrides": [{ "check": "tls", "stated": "fail", "derived": "unknown" }]`.

### 10.7 Mass network block (untrusted collection)

```json
{
  "submission_id": "csc:2026-12-09:www.example-client.invalid:run6",
  "observed_at": "2026-12-09T16:00:00Z",
  "entry_points": [
    { "label": "https_apex", "requested_url": "https://example-client.invalid/", "ok": false, "error": "ConnectTimeout after 20s" },
    { "label": "https_www",  "requested_url": "https://www.example-client.invalid/", "ok": false, "error": "ConnectTimeout after 20s" }
  ],
  "collection": { "status": "untrusted", "reason": "31 of 42 sites had both https routes unreachable; neutral controls failed too" }
}
```

Result:

```json
{
  "applied": false, "created": false, "duplicate": false,
  "summary": "collection_failed", "needs_attention": false, "collection_failed": true,
  "submission": { "applied": false, "collection_status": "untrusted", "overall_status": "unknown", … },
  "this_report": {
    "checks": { "reachability": "unknown", "tls": "unknown", "domain_expiry": "unknown", "https_redirect": "unknown",
                "robots_txt": "unknown", "sitemap": "unknown", "homepage_content": "unknown", "indexability": "unknown" },
    "summary": "collection_failed",
    "coverage": { "checks_tested": 0, "checks_total": 8, "fully_tested": false, "coverage_label": "0 of 8 checks tested", "untested": [ … all eight … ] },
    "collection": { "status": "untrusted", "reason": "31 of 42 sites had both https routes unreachable; neutral controls failed too" }
  }
}
```

The day row keeps the checks an earlier trusted report established, and now
has `collection_failed: true`, `collection_status: "untrusted"`,
`health_summary: "collection_failed"`. No failure is recorded and no pass is
recorded. Sent as the first report of a day, the day row is created with all
eight checks `unknown`. The run itself is reported with
`report_routine_run` `status: "failed"`, `collection_ok: false`.

### 10.8 HTTPS to HTTP downgrade

```json
{
  "submission_id": "csc:2026-12-09:www.example-client.invalid:run7",
  "observed_at": "2026-12-09T17:00:00Z",
  "entry_points": [
    { "label": "https_www", "requested_url": "https://www.example-client.invalid/", "ok": true, "http_status": 200, "final_url": "http://www.example-client.invalid/", "redirect_hops": 1 },
    { "label": "http_www",  "requested_url": "http://www.example-client.invalid/",  "ok": true, "http_status": 200, "final_url": "http://www.example-client.invalid/",  "redirect_hops": 0 }
  ]
}
```

Result: `reachability: "pass"` (the page answers), **`https_redirect: "fail"`**,
`summary: "fail"`, `collection_failed: false` (a trusted report cleared the
flag of 10.7). Entry points: `https_www` has `"downgraded": true`; `http_www`
has `"upgraded": false`. Findings:

```json
[
  { "check": "https_redirect", "result": "fail", "kind": "https_downgrade", "entry_point": "https_www",
    "detail": "https_www (https://www.example-client.invalid/) was sent from https to http (http://www.example-client.invalid/)." },
  { "check": "https_redirect", "result": "fail", "kind": "no_https_upgrade", "entry_point": "http_www",
    "detail": "http_www (http://www.example-client.invalid/) never reached https." }
]
```

### 10.9 True subdomain

Monitored site `https://shop.example-client.invalid/`. No www form exists and
none is invented.

```json
{
  "site_url": "https://shop.example-client.invalid/",
  "submission_id": "csc:2026-12-09:shop.example-client.invalid:run1",
  "observed_at": "2026-12-09T12:31:10Z",
  "entry_points": [
    { "label": "https_host", "requested_url": "https://shop.example-client.invalid/", "ok": true, "http_status": 200, "final_url": "https://shop.example-client.invalid/", "redirect_hops": 0 },
    { "label": "http_host",  "requested_url": "http://shop.example-client.invalid/",  "ok": true, "http_status": 200, "final_url": "https://shop.example-client.invalid/", "redirect_hops": 1 }
  ]
}
```

Result: `reachability: "pass"`, `https_redirect: "pass"`, no findings,
`coverage_label: "2 of 8 checks tested"`, `summary: "partial_pass"`. A redirect
from the subdomain to the parent domain would be `off_domain_redirect` unless
the parent host is recorded as an alternate host.

### 10.10 Missing optional checks

Every example above tests two to four checks. In each, the untested checks are
`unknown`, listed in `coverage.untested`, and the day reads `partial_pass`, not
`pass`. `summary: "pass"` appears only when all eight are tested and pass.

### 10.11 Site not mapped

`site_url: "https://nobody.invalid/"` for a client that has no such monitored site.

```json
{ "ok": false, "error": { "code": "MAPPING_MISSING",
  "message": "This site is not mapped to this client as a monitored site. A person must record it (save_monitored_site) before reports for it are accepted. Nothing was recorded." } }
```

For a site that is recorded but not active the message reads "This site is
recorded for this client but is proposed, not active. …".

### 10.12 The run report for that morning

42 sites seen in the platform account; 15 are not mapped to a client and were
left out on purpose; 27 should be reported; 2 of those could not be delivered
yet.

```json
{
  "routine_key": "duda-daily-monitor",
  "run_id": "csc:2026-12-09:run1",
  "status": "partial",
  "started_at": "2026-12-09T12:30:00Z",
  "finished_at": "2026-12-09T12:41:30Z",
  "collection_ok": true,
  "items_processed": 27,
  "items_failed": 2,
  "items_skipped": 15,
  "cost": 212,
  "cost_unit": "viktor_credits",
  "note": "42 seen, 25 reported, 2 not delivered, 15 not mapped."
}
```

Result: `duplicate: false`, `updated: false`, `run.revision: 1`. The registry
entry now has `last_run_status: "partial"`, **`routine_run_status: "ok"`**
(partial, but the collection worked), `routine_last_run_at:
"2026-12-09T12:41:30+00:00"`, `routine_last_successful_run: null`. Its
`registry_status` (`documented`) and `state` are unchanged.

The same request again: `duplicate: true`, `updated: false`; nothing changes.

Later the two held-back reports are delivered. The same run is reported again,
sending only what changed:

```json
{
  "routine_key": "duda-daily-monitor",
  "run_id": "csc:2026-12-09:run1",
  "status": "succeeded",
  "items_processed": 27,
  "items_failed": 0,
  "note": "42 seen, 27 reported, 15 not mapped. The 2 held back were delivered on retry."
}
```

Result: `duplicate: false`, **`updated: true`**, the same `run.id`,
`run.status: "succeeded"`, `run.revision: 2`, `run.updated_at` set;
`items_skipped: 15`, `cost: 212`, `started_at` and `finished_at` keep their
stored values. The registry entry has `last_run_status: "succeeded"`,
`routine_run_status: "ok"`, `routine_last_successful_run:
"2026-12-09T12:41:30+00:00"`. `get_routine_history` shows one run:
`runs_30_days: 1`, `succeeded_30_days: 1`, `partial_30_days: 0`,
`failed_30_days: 0`.

If all 27 had been delivered the first time, the first report would simply be
`status: "succeeded"` with `items_skipped: 15`: sites that are out of scope do
not make a run partial.

Suggested statuses: `succeeded` = everything in scope was measured and
delivered; `partial` = some of what was in scope could not be measured or
delivered; `failed` = the run did not produce trustworthy results
(`collection_ok: false`); `skipped` = the run decided not to run.

---

## 11. Limits

| Thing | Limit |
|---|---|
| `submission_id`, `run_id` | 8 to 200 characters of `A-Z a-z 0-9 . _ : -` |
| `collector`, `routine_key` | 3 to 80 characters, `a-z 0-9 - _`, starting with a letter or digit |
| `check_date` (health) | 7 days back to tomorrow |
| `check_date` (site check) | 35 days back to tomorrow |
| `observed_at` | At most 10 minutes ahead; for health, within one day of `check_date` |
| `entry_points` | 8 entries, 6,000 characters of JSON |
| `entry_points[].error` | 300 characters |
| `notes` | 20 entries of at most 300 characters, 6,000 characters of JSON |
| Findings stored per day | 8 KB |
| `collection.reason` | 3 to 500 characters |
| `probe.domain_lookup_error`, `probe.tls_lookup_error` | 200 characters |
| Raw request kept with the report | Kept when under 12,000 characters, otherwise dropped (the evaluated report is always kept) |
| `record_site_check.summary` | 1,000 characters |
| `record_site_check.evidence` | 6,000 characters of JSON |
| `report_routine_run.note` | 500 characters |
| `get_website_health.limit` | 200; `reports` at most 500 |
| `get_health_reports.limit` | 100, default 50 |
| `get_routine_history.limit` | 200 |
| `finished_at` | Within the last 35 days |

Never send a credential, a token, a page body or personal data in any field.

---

## 12. What changed from version 1

Every version 1 request is still a valid request. Differences a version 1
caller will notice:

| | Version 1 | Version 2 |
|---|---|---|
| Site identity | Any site root was accepted for the client | The site must be an active monitored site of the client, otherwise `MAPPING_MISSING`. Existing sites in the log were recorded as active monitored sites by the migration |
| Stored address | As sent | The canonical address of the monitored site (an apex/www twin is folded into it) |
| Retries | Counted as new reports | Not counted when `submission_id` is sent |
| Entry points | One `http_status` | Up to eight entry points, each judged |
| Off-domain redirect | Not detected | Failure |
| Untrusted collection | Not expressible | `collection.status: "untrusted"` |
| Day summary | `overall_status` | `overall_status` unchanged, plus `summary` / `health_summary` and coverage |
| Findings | A later report with no findings left the earlier ones in place, so a recovered site kept its failure text | Replaced per check when the check is tested again; each finding names its check |
| History | Day row only | Every report kept |
| Domain expiry side effect | Any measured date | Trusted, applied, registry-sourced dates only |
| `report_routine_run` | `succeeded` required | `succeeded` or `status`; run history, `run_id`, counts, cost. `routine_run_status` is no longer `failed` after a partial run |
| Response | `{health_check, needs_attention}` | Those two fields unchanged, plus the fields in section 4 |

### Revision 2 (2026-12-10, before the migration was applied anywhere)

Found while the reporting adapter was written against the first draft.

| | First draft | Now |
|---|---|---|
| Certificate probe failed | Not expressible; a sender had to leave `tls` out or call it invalid | `probe.tls_lookup_error`: `tls` stays `unknown`, finding kind `tls_lookup_error` (sections 4, 5.5, 10.6a) |
| Same `run_id` again | Always a no-op | No-op only when nothing differs; otherwise the same row is updated, `updated: true` (section 9) |
| `partial` run | Set `routine_run_status` to `failed` | `ok` when `collection_ok` is true, otherwise `unknown` (section 9) |
| Out-of-scope items | Had to be counted as failed, or left out | `items_skipped` (section 9) |
| `failed_30_days` | Counted `failed` and `partial` | Counts `failed`; `partial_30_days` added |
| `get_health_reports` | Oldest first, first 100, no filter | Newest first, `limit` (default 50, max 100), `submission_id` filter, `total` (section 7) |
| `include_reports` | Oldest first within a day | Newest first within a day |
| Older `check_date` without `observed_at` | Refused with a general message | Still refused; the message now says to send `observed_at`. With the original `observed_at` it is accepted (section 6) |

