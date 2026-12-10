# Notes: site check reporter (adapter for Viktor's daily site check)

2026-12-10. Code: `tools/site-check-reporter/`. Nothing was installed,
scheduled, committed or run against the real API or any real website.

Updated the same day to **Revision 2** of `HEALTH-REPORTING-CONTRACT.md`. The
first-draft findings that Revision 2 answered are kept at the end for the record.

## Test results

`cd tools/site-check-reporter && python3 -m unittest test_report_site_checks`

```
Ran 70 tests in 38.928s
OK
```

70 run, 70 passed, 0 failed, 0 errors, 0 skipped (53 before Revision 2; 17
added, 9 existing ones changed to the new rules). Python 3, standard library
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
| TLS error without a diagnosis | `test_tls_probe_error_is_a_lookup_error_not_a_diagnosis` |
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
| **Rev 2, 1:** certificate probe failed sends `tls_lookup_error` | `test_tls_probe_error_is_a_lookup_error_not_a_diagnosis`, `RevisionTwoTests.test_tls_expiry_read_despite_an_error_sends_the_date_and_no_lookup_error`, `test_tls_lookup_error_is_clipped_to_the_limit` |
| **Rev 2, 2:** read-back by `submission_id`, exactly one | `test_readback_asks_for_the_submission_and_expects_exactly_one`, `test_readback_works_on_a_day_with_more_than_100_reports`, `test_readback_total_other_than_one_stays_pending`, `test_readback_with_a_different_observed_at_stays_pending` |
| **Rev 2, 3:** one stable run id; better repeat updates; worse repeat left alone | `test_run_id_is_stable_and_has_no_status_in_it`, `test_worse_repeat_gets_conflict_and_the_stored_run_is_left_alone`, `test_failed_resend_after_success_does_not_downgrade_the_run`, `test_conflict_on_a_first_report_is_still_an_error`, and the earlier-run update in `test_5xx_exhaustion_stays_pending_then_delivered_on_next_run` |
| **Rev 2, 4:** unmapped is out of scope (`items_skipped`), exit 0 | `test_unmapped_sites_are_skipped_items_and_the_run_succeeds`, `test_mapped_site_pending_makes_the_run_partial_unmapped_does_not`, `test_mapped_site_refused_makes_the_run_partial`, `test_allowed_site_delivered_and_unmapped_site_reported` |
| **Rev 2, 5:** late delivery carries the original `observed_at` | `test_backlog_delivered_days_later_carries_the_original_observed_at`, `test_every_report_carries_observed_at`, `test_input_that_cannot_be_dated_sends_nothing`, `test_queued_report_without_observed_at_is_not_sent` |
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

## How Revision 2 was implemented

1. **Certificate probe failed, no expiry read:** `probe.tls_lookup_error` (the
   collector's error text, cut to 200 characters) with `collection: partial`,
   as in example 10.6a. No `notes` entry any more. `tls_valid: false` and
   `error: "tls"` are never sent. If an expiry date was read despite an error,
   only the date is sent and the API judges it.
2. **Read-back:** `get_health_reports` with `submission_id`. Accepted only when
   `total` is 1, exactly one report comes back, and its `submission_id`,
   `check_date`, `observed_at`, `collection_status` and `checks` match.
3. **Run id:** `<collector>:<check_date>:<first 16 of the input file's sha256>`.
   `run_receipts.json` remembers each run's sites and its first `finished_at`.
   When held-back sites are delivered later (same input again, or the backlog
   pass of a later day's run) the **same** `run_id` is reported again with the
   better status. The stored `finished_at` is re-sent unchanged, so a worse
   repeat is never dressed up as later; the API then answers `CONFLICT` and the
   stored run is left alone (`routine_run.kept_stored: true`, not an error).
   A site that was read back once stays "delivered" for its run even if a
   later re-send fails.
4. **Scope:** `items_processed` = mapped sites (reported + not delivered),
   `items_failed` = mapped sites pending or refused, `items_skipped` = not
   mapped (not found, not active, ambiguous, host mismatch) plus rows left out
   by `--limit`. `succeeded` = trusted and nothing mapped is open. Exit 0 then,
   with the unmapped list still on stdout and in `last_run.json`.
5. **`observed_at`:** always sent, always the collector's `checked_at` (or the
   second pass's own time). A file without a usable `checked_at`, or with a
   `--check-date` more than a day away from it, is refused locally (exit 5):
   nothing is sent with a made-up time.

## Other decisions that go beyond the brief

- **Unmapped-yet evidence is queued too.** A site is put in `pending.json`
  before its mapping is looked up, so a 401 or a timeout before the lookup
  still leaves it pending.
- **`confirmed`** is set only from the independent verification file, never
  from the collector's own same-network second pass. It is `true` when every
  verified entry point agrees (no response / HTTP error / answered on the same
  final host) and every failing https entry point was verified.
- **Exit code 5** was added for unusable input or settings.
- A `FORBIDDEN` on one client stops the whole run, as instructed.
- `collection_ok` is `true` whenever the collection was trusted and the run was
  not stopped by a key, permission or environment failure, including a
  `partial` run (as in example 10.12).

## Still ambiguous in Revision 2

1. **`CONFLICT` means two different things for `report_routine_run`.** "Makes
   the status worse without a later `finished_at` | Refused: `CONFLICT`" and
   also "`CONFLICT` when the entry's `state` is not `active` or `paused`". The
   adapter tells them apart from its own `run_receipts.json` (a worse repeat of
   a run it knows it reported). If the state directory is lost it cannot, and
   it also would send a fresh, later `finished_at`, which the contract accepts
   as a downgrade ("Differs, makes the status worse, and carries a `finished_at`
   later than the stored one | The same row is updated"). A distinct code, or
   `details`, would remove the guess.
2. **`items_processed`.** The table says "For the site check: sites reported;
   sites that should have been reported and were not", but example 10.12 sends
   `items_processed: 27` with 25 reported and 2 not delivered. The adapter
   follows the example (in-scope sites).
3. **What counts as skipped.** Section 2 says of several matches "do not guess;
   count it as ambiguous", but the run report has only `items_skipped`. The
   adapter counts ambiguous, not-active and host-mismatch sites as skipped,
   and also a `MAPPING_MISSING` answer from `record_health_check` after the
   lookup said the site was active. Rows left out with `--limit` are counted
   the same way. Confirm.
4. **An earlier run whose backlog expired stays `partial` for ever.** There is
   no status for "closed, not delivered, reconciled by a person".
5. **`finished_at` of an updated run.** Example 10.12 keeps the first
   `finished_at` when the run becomes `succeeded` later; the adapter does the
   same, so the registry's "last successful run" shows the first attempt's
   time, not the time delivery was completed.
6. **`confirmed` is one flag for the whole report.** "An independent second
   look (another network, or a browser) agreed with this report." Agreement on
   which entry points, and how many, is still not defined.
7. **`.co` and "partial".** For a domain the collector never looks up, the
   adapter sends nothing about domain expiry and does not mark the report
   partial. Confirm this reading.
8. **`FORBIDDEN` is per client in the contract** ("The caller is not assigned
   to this client") but is treated as a full stop here, as instructed.
9. **Inventory vs contract on sign-in.** The inventory (section 8) describes a
   Supabase user token; `AGENT-CONNECTION.md` describes an `slos_` agent key.
   The adapter was written for the agent key.

## First-draft findings answered by Revision 2

For the record; none of these is open any more: a run receipt could not be
corrected (now `updated: true`); one unmapped site marked the routine failed
(now `items_skipped`, and `partial` no longer sets `routine_run_status` to
`failed`); no way to report a failed certificate probe (now
`tls_lookup_error`); read-back limited to the first 100 reports (now the
`submission_id` filter); unclear default `observed_at` on a backlog (now
stated: refused without it).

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
  compares (`total`, `submission_id`, `collection_status`, `check_date`,
  `observed_at`, `checks`), and in `updated` / `CONFLICT` for a repeated run.
- The Revision 2 migration and API code themselves were not read or run for
  this update; only the contract document was.
- Real rate limiting: 42 sites need about 127 requests, a little over a minute
  at the built-in pace of 100 a minute.
