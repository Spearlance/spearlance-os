# Notes: site check reporter (adapter for Viktor's daily site check)

2026-12-10. Code: `tools/site-check-reporter/`. Nothing was installed,
scheduled, committed or run against the real API or any real website.

## Test results

`cd tools/site-check-reporter && python3 -m unittest test_report_site_checks`

```
Ran 53 tests in 28.858s
OK
```

53 run, 53 passed, 0 failed, 0 errors, 0 skipped. Python 3, standard library
only. The API in the tests is `FakeFulfillmentApi` in the test file: a
simplified stand-in on 127.0.0.1. Passing tests show the adapter does what it
was specified to do against that fake. They are not evidence about the real
`fulfillment-api`.

## Scenario to test

| Scenario | Test |
|---|---|
| Allowed vs unmapped site | `MappingTests.test_allowed_site_delivered_and_unmapped_site_reported` |
| Mapping failures (not active, ambiguous, mapped to another host, refused by the server) | `test_site_recorded_but_not_active_is_unmapped`, `test_ambiguous_mapping_is_not_guessed`, `test_mapping_to_a_different_host_is_not_trusted`, `test_server_side_mapping_missing_is_recorded_and_run_continues` |
| Website module off for one client | `test_module_disabled_is_per_site_and_run_continues` |
| Multi-site client reported separately | `test_multi_site_client_reported_separately` |
| Missing token | `AuthAndEnvironmentTests.test_missing_key_stops_before_any_request` |
| Revoked or expired token: 401, stop, stays pending, key nowhere | `test_revoked_or_expired_key_401_stops_and_everything_stays_pending`, `test_key_revoked_mid_run_keeps_the_rest_pending` |
| Permission refused | `test_forbidden_stops_the_run_and_reports_it_failed` |
| Wrong environment | `test_wrong_environment_aborts`, `test_answer_without_environment_aborts`, `test_expected_environment_is_required`, `test_api_address_of_another_project_is_refused_before_sending_the_key`, `test_pending_entry_of_another_environment_is_never_sent` |
| Partial outage, healthy www | `EvidenceTests.test_partial_outage_apex_failure_is_sent_not_hidden` |
| Off-domain 200 | `test_off_domain_200_sends_final_url` |
| RDAP failure | `test_rdap_failure_leaves_domain_expiry_unknown` |
| `.co` unavailable | `test_co_registry_unavailable_sends_no_domain_expiry_and_no_failure` |
| TLS error without a diagnosis | `test_tls_probe_error_is_a_note_not_a_diagnosis` |
| Missing optional checks never sent | `test_optional_checks_are_never_sent`, `test_healthy_site_sends_measurements_only` |
| True subdomain, no invented www | `test_true_subdomain_has_no_invented_www_entry_points` |
| Second pass and independent verification | `test_alternative_layout_and_second_pass_rows_are_used`, `test_no_verification_means_not_confirmed`, `test_verification_file_sets_confirmed_only_where_it_agrees` |
| Mass network block: untrusted, no outage, no all-clear | `RunValidityTests.test_mass_network_block_is_untrusted_by_the_built_in_rule`, `test_run_valid_false_field_in_the_json`, `test_other_accepted_field_names`, `test_run_valid_false_flag`, `test_isolated_outages_below_the_threshold_stay_trusted` |
| Site health is not run health | `test_sites_down_does_not_make_the_run_failed`, `test_every_site_mapped_and_delivered_is_success` |
| Duplicate submission | `DeliveryTests.test_duplicate_submission_is_counted_once` |
| Same-day recovery | `test_same_day_recovery_is_a_new_submission` |
| 429 with Retry-After, then success | `test_429_with_retry_after_then_success` |
| 5xx exhaustion, pending, delivered next run | `test_5xx_exhaustion_stays_pending_then_delivered_on_next_run`, `test_network_failure_stays_pending` |
| Receipt / read-back failure | `test_readback_failure_stays_pending`, `test_readback_mismatch_stays_pending` |
| Expired backlog, date not falsified | `test_expired_backlog_is_set_aside_and_never_redated` |
| Time budget, pacing, `--limit`, run receipt refused | `test_time_budget_leaves_the_rest_pending`, `test_requests_are_paced`, `test_limit_restricts_the_rows_read`, `test_routine_run_refused_is_reported_as_partial` |
| `--dry-run` makes zero network calls | `DryRunAndInputTests.test_dry_run_makes_zero_network_calls_and_writes_nothing` |
| Full dry-run mapping report | `test_dry_run_online_only_looks_up_the_mapping` |
| Defensive reading, bad input, fixtures synthetic | `test_unknown_and_missing_fields_do_not_break_translation`, `test_unreadable_input_sends_nothing`, `test_shared_temp_path_is_refused_as_state_dir`, `test_fixtures_use_only_synthetic_names` |

## Assumptions about the collector's JSON (Viktor to confirm)

The collector's source was not available. Only the inventory's description was.
Each item below is a guess the adapter depends on.

1. **Names of the four entry-point objects.** Not stated in the inventory.
   Assumed `https_apex`, `http_apex`, `https_www`, `http_www` on the row. Also
   read: any row key containing `http`/`https` plus `www` or `apex`/`bare`/`root`,
   or a list/dict under `entry_points`/`entries`/`routes`/`results`/`probes`
   whose items carry `url`. A result it cannot identify is left out and listed
   under `remarks` in `last_run.json`. **If the real names contain none of
   these words, no entry points are sent and the site is refused locally
   (`LOCAL_NO_EVIDENCE`) or reported with TLS/domain only.** Confirm first.
2. **How a skipped synthesized host is labelled.** Assumed `skipped: true`, or
   `status`/`error`/`label` text starting with "skip".
3. **Which slots a true subdomain uses.** Unknown. For `is_subdomain: true`
   the non-skipped result of each scheme is sent as `https_host`/`http_host`.
   If two non-skipped results share a scheme and carry no URL, neither is sent.
4. `status` is the final HTTP status as an integer, `ok` a boolean, `hops` a
   count or a list (its length is used), `error` a string.
5. `bare` is the apex host. If absent, `domain` minus a leading `www.`.
6. **`tls`**: expiry under one of `expires`, `expires_on`, `expiry`,
   `expiration`, `expires_at`, `not_after`, `notAfter`, as an ISO date/time or
   OpenSSL text; failure under `error`. A day count without a date is not sent.
   An expiry date with no error is sent with `tls_valid: true`, on the
   understanding that the date comes from a verified handshake.
7. **`domains`**: keyed by the apex host (or records carrying `host` /
   `registrable`); expiry under `expiry`, `expires`, `expiration`,
   `expiry_date`, `expiration_date`, `expires_on`, `expires_at`; failure under
   `error`. "Unavailable" (the `.co` case) is recognised by `unavailable: true`
   or error text containing "unavailable", "unsupported" or "not supported".
8. `checked_at` is UTC. The check date is its UTC date unless `--check-date`.
9. **Run validity** is not in the JSON today. Read if present: `run_valid`
   (recommended), `valid`, `network_trustworthy`, with `run_invalid_reason`.
10. **Second pass** is not in the JSON today. Read if present: `second_pass`
    (recommended), `recheck`, `reprobe`, `pass2`, on the row or top-level by
    `site_name`, same shape as a row. It replaces the first-pass routes.
11. **Browser verification file**: a list (or `results`/`observations`) of
    `{url, status, final_url, error}` for site-root URLs.
12. The mass-failure rule was read as: sites with every https route
    unreachable number at least five **and** at least 30% of the sites read.
13. The collector's `findings`, `hsts`, `force_https`, `certificate_status`,
    `last_published` and `final_host` are not sent: the contract has no field
    for them and the API derives findings itself.

## Decisions that go beyond the brief

- **Run id carries the status**: `<collector>:<date>:<input hash>:<status>`.
  See contract point 1 below. Without it a re-run that finishes delivery could
  not replace the earlier "partial" receipt.
- **Unmapped-yet evidence is queued too.** A site is put in `pending.json`
  before its mapping is looked up, so a 401 or a timeout before the lookup
  still leaves it pending.
- **`confirmed`** is set only from the independent verification file, never
  from the collector's own same-network second pass. It is `true` when every
  verified entry point agrees (no response / HTTP error / answered on the same
  final host) and every failing https entry point was verified.
- **Exit code 5** was added for unusable input or settings.
- `--limit` makes the run "partial", because the other sites were not reported.
- A `FORBIDDEN` on one client stops the whole run, as instructed.

## Where the contract was ambiguous or looks wrong

1. **A run receipt cannot be corrected.** "The same `run_id` again returns the
   stored run with `duplicate: true`." A run that was `partial` and is completed
   by a retry cannot become `succeeded` under the same id. Worked around with
   the status suffix; the registry then shows two runs for that morning.
2. **One unmapped site marks the routine failed every day.**
   "`routine_run_status` (`ok` on `succeeded`; `failed` on `partial` or
   `failed`...)". The Phase 5 mapping dry run has unmatched Duda sites, so the
   registry will read "failed" daily until each is mapped or dropped from the
   collector. There is no way to say "known, out of scope".
3. **No way to report "certificate probe failed, cause unknown".**
   "`error` | `timeout`, `dns`, `connection`, `tls` | ... `tls` (`tls`: fail)"
   and "`tls_valid` | boolean | `tls`: `false` fails". Both assert an invalid
   certificate. The inventory says not to infer that from a generic exception.
   The adapter sends a `notes` entry on `tls` and `collection: partial`; the
   check stays unknown. A `tls_lookup_error` field, like `domain_lookup_error`,
   would fit.
4. **`confirmed` is one flag for the whole report.** "An independent second
   look (another network, or a browser) agreed with this report." Agreement on
   which entry points, and how many, is not defined.
5. **`.co` and "partial".** Example 10.6 marks a failed registry lookup
   `collection: partial`. For a domain the collector never looks up, the
   adapter sends nothing about domain expiry and does not mark the report
   partial, so such a site is not "partial" for ever. Confirm this reading.
6. **`observed_at` default on a backlog.** "Default: the time of the call. Must
   be on `check_date` or the day either side". It is unclear whether a late
   delivery without `observed_at` is refused. The adapter always sends
   `observed_at` when the file has `checked_at`.
7. **Read-back limit.** `get_health_reports` returns "oldest first, at most
   100". Past 100 reports for one site and day, the newest cannot be read back
   and would stay pending.
8. **`FORBIDDEN` is per client in the contract** ("The caller is not assigned
   to this client") but is treated as a full stop here, as instructed.
9. **Inventory vs contract on sign-in.** The inventory (section 8) describes a
   Supabase user token; `AGENT-CONNECTION.md` describes an `slos_` agent key.
   The adapter was written for the agent key.

## Risks carried over from the collector

- Domain expiry dates are written through to `client_domains.expiry_date`. The
  collector's `registrable()` takes the last two labels of a host, which is
  wrong for names such as `example.co.uk`; a wrong date would be written.
- Without the neutral-control result in the JSON, the built-in mass-failure
  rule cannot tell a blocked network from a real portfolio-wide outage. It
  reports "could not tell" in both cases. `--run-valid true` overrides it.

## Not verified

- Nothing was run against the real `fulfillment-api` (Dev or Production), a
  real agent key, a real collector output file or a real website.
- Field names in the real collector JSON and the real browser verification file.
- That the real API's answers match the fake's in every field the read-back
  compares (`submission_id`, `collection_status`, `check_date`, `checks`).
- Real rate limiting: 42 sites need about 127 requests, a little over a minute
  at the built-in pace of 100 a minute.
