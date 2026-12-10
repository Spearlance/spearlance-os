"""Tests for report_site_checks.py. Standard library only:

    python3 -m unittest -v test_report_site_checks      (from this directory)

Everything here is mocked. The "API" is FakeFulfillmentApi below: a tiny
in-process stand-in bound to 127.0.0.1 that implements just enough of
docs/fulfillment/HEALTH-REPORTING-CONTRACT.md to exercise the adapter. It is
NOT the real fulfillment API and proves nothing about it. No real website, no
Supabase project and no real client name is touched: every fixture uses
reserved names (.invalid / example.com).
"""
from __future__ import annotations

import datetime as dt
import io
import json
import re
import shutil
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import report_site_checks as rsc  # noqa: E402

FIXTURES = HERE / "fixtures"
ENV_REF = "devfake0000000000000"                      # stands in for the Dev project ref
GOOD_KEY = "slos_FAKE_test_key_do_not_use_0123456789"  # not a real key
NOW = dt.datetime(2026, 12, 9, 17, 0, 0, tzinfo=dt.timezone.utc)
CHECKS = ["reachability", "tls", "domain_expiry", "https_redirect", "robots_txt", "sitemap", "homepage_content", "indexability"]
NEVER_MEASURED = {"robots_txt_status", "robots_blocks_all", "sitemap_status", "sitemap_url_count", "homepage_marker_found",
                  "homepage_noindex", "response_time_ms", "http_status", "redirects_to_https", "error"}

CLIENT_A = "0f600000-0000-4000-8000-00000000000a"
CLIENT_B = "0f600000-0000-4000-8000-00000000000b"
CLIENT_D = "0f600000-0000-4000-8000-00000000000d"
CLIENT_E = "0f600000-0000-4000-8000-00000000000e"
CLIENT_G = "0f600000-0000-4000-8000-000000000010"


def default_sites():
    def site(client, url, duda_id, state="active", alternates=()):
        return {"site_id": "site-" + duda_id, "client_id": client, "client_name": "Synthetic client", "site_url": url, "platform": "duda",
                "platform_site_id": duda_id, "alternate_hosts": list(alternates), "monitoring_state": state}
    return [site(CLIENT_A, "https://www.alpha-client.invalid/", "s-alpha001"),
            site(CLIENT_B, "https://www.bravo-client.invalid/", "s-bravo002"),      # one client,
            site(CLIENT_B, "https://hub.bravo-client.invalid/", "s-bravo003"),      # two sites
            site(CLIENT_D, "https://www.delta-client.invalid/", "s-delta004"),
            site(CLIENT_E, "https://www.echo-client.invalid/", "s-echo0005"),
            site(CLIENT_G, "https://www.example.com/", "s-golf0007")]
            # s-fox00006 is deliberately not mapped.


class FakeFulfillmentApi:
    """A FAKE of the fulfillment API. Simplified on purpose; see the module docstring."""

    def __init__(self):
        self.environment = ENV_REF
        self.valid_keys = {GOOD_KEY}
        self.sites = default_sites()
        self.today = NOW.date()
        self.reports: dict = {}          # (client_id, site_url, check_date) -> [report]
        self.runs: dict = {}             # run_id -> run
        self.requests: list = []         # every request seen: {"operation", "input", "authorized"}
        self.failures: list = []         # {"operation" | None, "status", "code", "retry_after", "times" | None, "after"}
        self.hide_reports = False        # read-back returns nothing
        self.forbidden_clients: set = set()
        self.disabled_clients: set = set()
        self.routine_active = True
        self.omit_meta = False
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))) or b"{}")
                status, payload, headers = outer.handle(body, self.headers.get("Authorization", ""))
                raw = json.dumps(payload).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                for name, value in headers.items():
                    self.send_header(name, value)
                self.end_headers()
                self.wfile.write(raw)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/functions/v1/fulfillment-api"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()

    # -- plumbing ---------------------------------------------------------
    def meta(self):
        return {} if self.omit_meta else {"meta": {"request_id": "fake", "environment": self.environment}}

    def error(self, status, code, message="fake refusal", headers=None):
        return status, {"ok": False, "error": {"code": code, "message": message, "details": None}, **self.meta()}, headers or {}

    def handle(self, body, authorization):
        operation, data = body.get("operation"), body.get("input") or {}
        authorized = authorization.startswith("Bearer ") and authorization[7:] in self.valid_keys
        self.requests.append({"operation": operation, "input": data, "authorized": authorized})
        for failure in self.failures:
            if failure.get("operation") not in (None, operation) or len(self.requests) <= failure.get("after", 0):
                continue
            if failure.get("times") == 0:
                continue
            if failure.get("times") is not None:
                failure["times"] -= 1
            headers = {"Retry-After": str(failure["retry_after"])} if failure.get("retry_after") is not None else {}
            return self.error(failure["status"], failure["code"], headers=headers)
        if not authorized:
            return self.error(401, "UNAUTHENTICATED")
        handler = getattr(self, "op_" + str(operation), None)
        if handler is None:
            return self.error(404, "UNKNOWN_OPERATION")
        result = handler(data)
        if isinstance(result, tuple):
            return result
        return 200, {"ok": True, "data": result, **self.meta()}, {}

    def ops(self, name):
        return [r for r in self.requests if r["operation"] == name]

    def stored(self):
        return [r for reports in self.reports.values() for r in reports]

    # -- operations (just enough of the contract) -------------------------
    def op_find_monitored_site(self, data):
        if set(data) != {"platform", "platform_site_id"}:
            return self.error(400, "INVALID_INPUT")
        found = [dict(s, accepts_reports=s["monitoring_state"] == "active", verification_status="verified", matched_on="platform_site_id")
                 for s in self.sites if s["platform"] == data["platform"] and s["platform_site_id"] == data["platform_site_id"]]
        return {"sites": found, "count": len(found), "ambiguous": len(found) > 1, "note": "fake"}

    def _site_for(self, client_id, site_url):
        host = rsc.host_of(site_url)
        for site in self.sites:
            canonical_host = rsc.host_of(site["site_url"])
            if site["client_id"] == client_id and host in {canonical_host, rsc.twin(canonical_host), *site["alternate_hosts"]}:
                return site
        return None

    def op_record_health_check(self, data):
        allowed = {"client_id", "site_url", "check_date", "collector", "submission_id", "observed_at", "entry_points", "probe", "checks",
                   "notes", "collection", "confirmed"}
        entry_keys = {"label", "requested_url", "ok", "http_status", "final_url", "error", "redirect_hops", "skipped"}
        probe_keys = {"error", "http_status", "response_time_ms", "tls_valid", "tls_expires_on", "domain_expires_on", "domain_expiry_source",
                      "domain_lookup_error", "tls_lookup_error", "redirects_to_https", "robots_txt_status", "robots_blocks_all", "sitemap_status",
                      "sitemap_url_count", "homepage_marker_found", "homepage_noindex"}
        labels = {"https_apex", "http_apex", "https_www", "http_www", "https_host", "http_host"}
        entries = data.get("entry_points", [])
        try:
            day = dt.date.fromisoformat(data["check_date"])
            shape_ok = (set(data) <= allowed and {"client_id", "site_url", "check_date", "collector"} <= set(data)
                        and re.fullmatch(r"[A-Za-z0-9._:\-]{8,200}", data.get("submission_id", "x" * 8))
                        and re.fullmatch(r"https?://[^/\s]+/", data["site_url"])
                        and len(entries) <= 8 and len(json.dumps(entries)) <= 6000
                        and all(set(e) <= entry_keys and e["label"] in labels and len(e.get("error", "")) <= 300 for e in entries)
                        and set(data.get("probe", {})) <= probe_keys
                        and 1 <= len(data.get("probe", {}).get("domain_lookup_error", "x")) <= 200
                        and 1 <= len(data.get("probe", {}).get("tls_lookup_error", "x")) <= 200
                        and all(set(n) == {"check", "detail"} and n["check"] in CHECKS and len(n["detail"]) <= 300 for n in data.get("notes", []))
                        and (data.get("collection") is None or data["collection"]["status"] == "ok" or len(data["collection"].get("reason", "")) >= 3)
                        and self.today - dt.timedelta(days=7) <= day <= self.today + dt.timedelta(days=1))
            if shape_ok and "observed_at" in data:
                seen = dt.datetime.fromisoformat(data["observed_at"].replace("Z", "+00:00"))
                shape_ok = abs((seen.date() - day).days) <= 1
            elif shape_ok and abs((day - self.today).days) > 1:
                # Revision 2, section 6: an older day without observed_at is refused, not dated now.
                return self.error(400, "INVALID_INPUT", "This check date is not today. Send observed_at.")
        except (KeyError, ValueError, TypeError):
            shape_ok = False
        if not shape_ok:
            return self.error(400, "INVALID_INPUT")
        if data["client_id"] in self.forbidden_clients:
            return self.error(403, "FORBIDDEN")
        if data["client_id"] in self.disabled_clients:
            return self.error(403, "MODULE_DISABLED")
        site = self._site_for(data["client_id"], data["site_url"])
        if site is None or site["monitoring_state"] != "active":
            return self.error(409, "MAPPING_MISSING")
        key = (data["client_id"], site["site_url"], data["check_date"])
        reports = self.reports.setdefault(key, [])
        checks = self.evaluate(site, data)
        collection = (data.get("collection") or {}).get("status", "ok")
        existing = next((r for r in reports if r["submission_id"] == data.get("submission_id") and data.get("submission_id")), None)
        if existing:
            report, duplicate = existing, True
        else:
            report = {"id": f"report-{len(self.stored()) + 1}", "client_id": data["client_id"], "site_url": site["site_url"],
                      "check_date": data["check_date"], "submission_id": data.get("submission_id"), "collector": data["collector"],
                      "observed_at": data.get("observed_at"), "collection_status": collection, "confirmed": data.get("confirmed", False),
                      "applied": collection != "untrusted", "checks": checks, "entry_points": entries, "_input": data,
                      "overall_status": "fail" if "fail" in checks.values() else "warn" if "warn" in checks.values()
                      else "pass" if "pass" in checks.values() else "unknown"}
            reports.append(report)
            duplicate = False
        answer = {"health_check": {"site_url": site["site_url"], "check_date": data["check_date"], "reports": len(reports)},
                  "summary": "collection_failed" if collection == "untrusted" else report["overall_status"],
                  "needs_attention": collection != "untrusted" and report["overall_status"] in ("fail", "warn"),
                  "created": len(reports) == 1 and not duplicate, "duplicate": duplicate, "applied": not duplicate and collection != "untrusted",
                  "submission": {k: v for k, v in report.items() if not k.startswith("_")},
                  "site": {"site_id": site["site_id"], "site_url": site["site_url"], "reported_as": data["site_url"]},
                  "this_report": {"checks": checks, "collection": {"status": collection}}, "overrides": []}
        if duplicate:
            answer["same_content"] = existing["_input"] == data
        return answer

    @staticmethod
    def evaluate(site, data):
        """A simplified copy of contract section 5: enough to show what the server would conclude."""
        checks = {c: "unknown" for c in CHECKS}
        if (data.get("collection") or {}).get("status") == "untrusted":
            return checks
        own = {rsc.host_of(site["site_url"]), rsc.twin(rsc.host_of(site["site_url"])), *site["alternate_hosts"]}
        states, canonical_passed, upgrades = [], False, []
        for entry in data.get("entry_points", []):
            if entry.get("skipped"):
                continue
            https, status, final = entry["label"].startswith("https"), entry.get("http_status"), entry.get("final_url")
            if status is None:
                states.append(("fail" if https else "warn") if entry.get("ok") is False or entry.get("error") else "unknown")
                continue
            if not https and final:
                upgrades.append(final.startswith("https://"))
            if final and rsc.host_of(final) not in own:
                states.append("fail")
            elif status >= 400:
                states.append("fail" if https else "warn")
            else:
                states.append("pass")
                canonical_passed = canonical_passed or entry["requested_url"] == site["site_url"]
        checks["reachability"] = "fail" if "fail" in states else "warn" if "warn" in states else "pass" if canonical_passed else "unknown"
        if upgrades:
            checks["https_redirect"] = "pass" if all(upgrades) else "fail"
        probe = data.get("probe", {})
        if probe.get("tls_valid") is False:
            checks["tls"] = "fail"
        elif probe.get("tls_expires_on") or probe.get("tls_valid"):
            checks["tls"] = "pass"          # a real measurement decides, even next to tls_lookup_error
        if probe.get("domain_expires_on") and not probe.get("domain_lookup_error"):
            checks["domain_expiry"] = "pass"
        return checks

    def op_get_health_reports(self, data):
        if not {"client_id", "site_url", "check_date"} <= set(data) <= {"client_id", "site_url", "check_date", "submission_id", "limit"}:
            return self.error(400, "INVALID_INPUT")
        site = self._site_for(data["client_id"], data["site_url"])
        reports = [] if self.hide_reports or site is None else self.reports.get((data["client_id"], site["site_url"], data["check_date"]), [])
        if "submission_id" in data:
            reports = [r for r in reports if r["submission_id"] == data["submission_id"]]
        newest_first = list(reversed(reports))
        return {"site_url": data["site_url"], "check_date": data["check_date"], "total": len(newest_first),
                "reports": [{k: v for k, v in r.items() if not k.startswith("_")} for r in newest_first[: data.get("limit", 50)]]}

    def op_report_routine_run(self, data):
        compared = ["status", "started_at", "finished_at", "collection_ok", "items_processed", "items_failed", "items_skipped", "note"]
        if (not {"routine_key", "run_id", "status"} <= set(data) <= {"routine_key", "run_id", *compared}
                or data["status"] not in ("succeeded", "partial", "failed", "skipped") or len(data.get("note", "")) > 500
                or not re.fullmatch(r"[A-Za-z0-9._:\-]{8,200}", data["run_id"])):
            return self.error(400, "INVALID_INPUT")
        if not self.routine_active:
            return self.error(409, "CONFLICT", "The routine is not registered as active.")
        stored = self.runs.get(data["run_id"])
        if stored is None:
            stored = self.runs[data["run_id"]] = {**data, "revision": 1, "updated_at": None}
            return {"routine": {"routine_key": data["routine_key"]}, "run": stored, "duplicate": False, "updated": False}
        changed = {k: data[k] for k in compared if k in data and data[k] != stored.get(k)}   # a field left out keeps its value
        if not changed:
            return {"routine": {"routine_key": data["routine_key"]}, "run": stored, "duplicate": True, "updated": False}
        rank = {"failed": 0, "skipped": 0, "partial": 1, "succeeded": 2}
        if rank[data["status"]] < rank[stored["status"]] and not data.get("finished_at", "") > stored.get("finished_at", ""):
            return self.error(409, "CONFLICT", "This would make the stored run worse without a later finished_at.")
        stored.update(changed, revision=stored["revision"] + 1, updated_at="fake-now")
        return {"routine": {"routine_key": data["routine_key"]}, "run": stored, "duplicate": False, "updated": True}


class ReporterTestCase(unittest.TestCase):
    def setUp(self):
        self.api = FakeFulfillmentApi()
        self.addCleanup(self.api.close)
        self.tmp = Path(tempfile.mkdtemp(prefix="site-check-reporter-test-"))
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        self.state = self.tmp / "state"
        self.key_file = self.tmp / "secret" / "agent.key"
        self.key_file.parent.mkdir()
        self.key_file.write_text(GOOD_KEY + "\n")
        self.now = NOW
        self.sleeps: list = []

    # -- helpers ----------------------------------------------------------
    def run_reporter(self, fixture, *extra, env=None):
        path = fixture if isinstance(fixture, Path) else FIXTURES / fixture
        environment = {"SLOS_API_URL": self.api.url, "SLOS_AGENT_KEY_FILE": str(self.key_file), "SLOS_EXPECT_ENVIRONMENT": ENV_REF}
        environment.update(env or {})
        environment = {k: v for k, v in environment.items() if v is not None}
        out = io.StringIO()
        code = rsc.main(["--input", str(path), "--state-dir", str(self.state), *extra], env=environment,
                        now=lambda: self.now, sleep=self.sleeps.append, out=out)
        self.stdout = out.getvalue()
        return code

    def variant(self, fixture, mutate, name="variant.json"):
        data = json.loads((FIXTURES / fixture).read_text())
        mutate(data)
        path = self.tmp / name
        path.write_text(json.dumps(data))
        return path

    def last_run(self):
        return json.loads((self.state / "last_run.json").read_text())

    def pending(self):
        path = self.state / "pending.json"
        return json.loads(path.read_text())["entries"] if path.exists() else []

    def outcome(self, site_name):
        return next(s for s in self.last_run()["sites"] if s["site_name"] == site_name)

    def sent(self, site_name_host):
        """The record_health_check inputs sent for a host (substring of site_url)."""
        return [r["input"] for r in self.api.ops("record_health_check") if site_name_host in r["input"]["site_url"]]

    def assert_key_nowhere(self):
        self.assertNotIn(GOOD_KEY, self.stdout)
        for path in self.state.rglob("*"):
            if path.is_file():
                self.assertNotIn(GOOD_KEY, path.read_text(), f"key found in {path}")

    @staticmethod
    def drop(*site_names):
        def mutate(data):
            data["rows"] = [r for r in data["rows"] if r["site_name"] not in site_names]
            data["site_count"] = len(data["rows"])
        return mutate


class MappingTests(ReporterTestCase):
    def test_allowed_site_delivered_and_unmapped_site_reported(self):
        code = self.run_reporter("collector_healthy.json")
        self.assertEqual(code, rsc.EXIT_OK)                            # an unmapped site is out of scope, not a failure
        run = self.last_run()
        self.assertEqual(run["counts"], {"delivered": 6, "duplicate": 0, "pending": 0, "unmapped": 1, "expired": 0, "refused": 0})
        self.assertTrue(run["environment_confirmed"])
        self.assertEqual([(u["site_name"], u["reason"]) for u in run["unmapped"]], [("s-fox00006", "not_found")])
        self.assertEqual(self.sent("foxtrot"), [])                     # never submitted, never created
        self.assertNotIn("save_monitored_site", {r["operation"] for r in self.api.requests})
        self.assertEqual(self.pending(), [])
        self.assertEqual(len(self.api.stored()), 6)
        self.assertEqual(self.api.ops("find_monitored_site")[0]["input"], {"platform": "duda", "platform_site_id": "s-alpha001"})
        run = list(self.api.runs.values())[0]
        self.assertEqual((run["status"], run["items_processed"], run["items_failed"], run["items_skipped"]), ("succeeded", 6, 0, 1))
        self.assertIn("not mapped, out of scope: s-fox00006 www.foxtrot-unmapped.invalid", self.stdout)   # still shown
        self.assert_key_nowhere()

    def test_every_site_mapped_and_delivered_is_success(self):
        code = self.run_reporter(self.variant("collector_healthy.json", self.drop("s-fox00006")))
        self.assertEqual(code, rsc.EXIT_OK)
        run = list(self.api.runs.values())[0]
        self.assertEqual((run["status"], run["collection_ok"], run["items_processed"], run["items_failed"], run["items_skipped"]),
                         ("succeeded", True, 6, 0, 0))
        self.assertEqual(run["routine_key"], "duda-daily-monitor")

    def test_site_recorded_but_not_active_is_unmapped(self):
        self.api.sites[0]["monitoring_state"] = "proposed"
        self.run_reporter("collector_healthy.json")
        self.assertEqual((self.outcome("s-alpha001")["outcome"], self.outcome("s-alpha001")["reason"]), ("unmapped", "not_active"))
        self.assertEqual(self.sent("alpha-client"), [])

    def test_ambiguous_mapping_is_not_guessed(self):
        self.api.sites.append(dict(self.api.sites[0], client_id=CLIENT_D, site_id="site-dup"))
        self.run_reporter("collector_healthy.json")
        self.assertEqual(self.outcome("s-alpha001")["reason"], "ambiguous")
        self.assertEqual(self.sent("alpha-client"), [])

    def test_mapping_to_a_different_host_is_not_trusted(self):
        self.api.sites[0]["site_url"] = "https://www.somewhere-else.invalid/"
        self.run_reporter("collector_healthy.json")
        self.assertEqual(self.outcome("s-alpha001")["reason"], "host_mismatch")
        self.assertEqual(self.sent("somewhere-else"), [])

    def test_server_side_mapping_missing_is_recorded_and_run_continues(self):
        self.api.failures.append({"operation": "record_health_check", "status": 409, "code": "MAPPING_MISSING", "times": 1})
        self.run_reporter("collector_healthy.json")
        self.assertEqual((self.outcome("s-alpha001")["outcome"], self.outcome("s-alpha001")["reason"]), ("unmapped", "MAPPING_MISSING"))
        self.assertEqual(self.last_run()["counts"]["delivered"], 5)
        self.assertEqual(len(self.sent("alpha-client")), 1)            # not retried

    def test_module_disabled_is_per_site_and_run_continues(self):
        self.api.disabled_clients.add(CLIENT_D)
        code = self.run_reporter("collector_healthy.json")
        self.assertEqual(code, rsc.EXIT_PARTIAL)
        self.assertEqual((self.outcome("s-delta004")["outcome"], self.outcome("s-delta004")["code"]), ("refused", "MODULE_DISABLED"))
        self.assertEqual(self.last_run()["counts"]["delivered"], 5)
        self.assertEqual(self.pending(), [])

    def test_multi_site_client_reported_separately(self):
        self.run_reporter("collector_healthy.json")
        www, hub = self.sent("www.bravo-client")[0], self.sent("hub.bravo-client")[0]
        self.assertEqual(www["client_id"], CLIENT_B)
        self.assertEqual(hub["client_id"], CLIENT_B)
        self.assertNotEqual(www["submission_id"], hub["submission_id"])
        self.assertEqual(len(self.api.reports[(CLIENT_B, "https://www.bravo-client.invalid/", "2026-12-09")]), 1)
        self.assertEqual(len(self.api.reports[(CLIENT_B, "https://hub.bravo-client.invalid/", "2026-12-09")]), 1)


class AuthAndEnvironmentTests(ReporterTestCase):
    def test_missing_key_stops_before_any_request(self):
        code = self.run_reporter("collector_healthy.json", env={"SLOS_AGENT_KEY_FILE": str(self.tmp / "no-such-file")})
        self.assertEqual(code, rsc.EXIT_AUTH_ENV)
        self.assertEqual(self.api.requests, [])

    def test_revoked_or_expired_key_401_stops_and_everything_stays_pending(self):
        self.api.valid_keys.clear()                                    # the server no longer accepts the key
        code = self.run_reporter("collector_healthy.json")
        self.assertEqual(code, rsc.EXIT_AUTH_ENV)
        self.assertEqual(len(self.api.requests), 1)                    # stopped at once: no retry, no run report
        self.assertEqual(len(self.pending()), 7)
        self.assertEqual(self.last_run()["counts"]["pending"], 7)
        self.assertEqual(self.last_run()["stopped"]["class"], "UNAUTHENTICATED")
        self.assertEqual(self.api.stored(), [])
        self.assert_key_nowhere()
        # With a working key the same evidence is delivered on the next run.
        self.api.valid_keys.add(GOOD_KEY)
        self.run_reporter("collector_healthy.json")
        self.assertEqual(self.last_run()["counts"]["delivered"], 6)
        self.assertEqual(self.pending(), [])

    def test_key_revoked_mid_run_keeps_the_rest_pending(self):
        self.api.failures.append({"operation": None, "status": 401, "code": "UNAUTHENTICATED", "times": None, "after": 6})
        code = self.run_reporter("collector_healthy.json")
        self.assertEqual(code, rsc.EXIT_AUTH_ENV)
        self.assertEqual(len(self.api.requests), 7)
        counts = self.last_run()["counts"]
        self.assertEqual((counts["delivered"], counts["pending"]), (2, 5))
        self.assertEqual(self.api.ops("report_routine_run"), [])
        self.assert_key_nowhere()

    def test_key_from_environment_variable_is_accepted_and_never_written(self):
        code = self.run_reporter(self.variant("collector_healthy.json", self.drop("s-fox00006")),
                                 env={"SLOS_AGENT_KEY_FILE": None, "SLOS_AGENT_KEY": GOOD_KEY})
        self.assertEqual(code, rsc.EXIT_OK)
        self.assert_key_nowhere()

    def test_forbidden_stops_the_run_and_reports_it_failed(self):
        self.api.forbidden_clients.add(CLIENT_A)
        code = self.run_reporter("collector_healthy.json")
        self.assertEqual(code, rsc.EXIT_AUTH_ENV)
        self.assertEqual(len(self.api.ops("record_health_check")), 1)
        self.assertEqual(len(self.pending()), 7)
        self.assertEqual([r["input"]["status"] for r in self.api.ops("report_routine_run")], ["failed"])

    def test_wrong_environment_aborts(self):
        self.api.environment = "prodfake000000000000"
        code = self.run_reporter("collector_healthy.json")
        self.assertEqual(code, rsc.EXIT_AUTH_ENV)
        self.assertEqual(len(self.api.requests), 1)
        self.assertEqual(self.api.ops("record_health_check"), [])
        self.assertEqual(self.last_run()["stopped"]["class"], "WRONG_ENVIRONMENT")
        self.assertFalse(self.last_run()["environment_confirmed"])
        self.assertEqual(len(self.pending()), 7)

    def test_answer_without_environment_aborts(self):
        self.api.omit_meta = True
        self.assertEqual(self.run_reporter("collector_healthy.json"), rsc.EXIT_AUTH_ENV)
        self.assertEqual(self.api.ops("record_health_check"), [])

    def test_expected_environment_is_required(self):
        code = self.run_reporter("collector_healthy.json", env={"SLOS_EXPECT_ENVIRONMENT": None})
        self.assertEqual(code, rsc.EXIT_AUTH_ENV)
        self.assertEqual(self.api.requests, [])

    def test_api_address_of_another_project_is_refused_before_sending_the_key(self):
        code = self.run_reporter("collector_healthy.json", env={"SLOS_API_URL": "https://otherproject.supabase.co/functions/v1/fulfillment-api"})
        self.assertEqual(code, rsc.EXIT_AUTH_ENV)
        self.assertEqual(self.api.requests, [])

    def test_pending_entry_of_another_environment_is_never_sent(self):
        self.api.failures.append({"operation": "record_health_check", "status": 503, "code": "UPSTREAM_UNAVAILABLE", "times": None})
        self.run_reporter("collector_healthy.json")
        self.api.failures.clear()
        self.api.requests.clear()
        self.api.environment = "prodfake000000000000"
        self.run_reporter("collector_recovered.json", env={"SLOS_EXPECT_ENVIRONMENT": "prodfake000000000000"})
        self.assertTrue(all("12:31:04" not in r["input"].get("observed_at", "") for r in self.api.ops("record_health_check")))
        held = [s for s in self.last_run()["sites"] if s.get("last_error_class") == "OTHER_ENVIRONMENT"]
        self.assertEqual(len(held), 6)


class EvidenceTests(ReporterTestCase):
    def test_partial_outage_apex_failure_is_sent_not_hidden(self):
        self.run_reporter("collector_incident.json")
        sent = self.sent("alpha-client")[0]
        entries = {e["label"]: e for e in sent["entry_points"]}
        self.assertEqual(set(entries), {"https_apex", "http_apex", "https_www", "http_www"})
        self.assertEqual(entries["https_apex"], {"label": "https_apex", "requested_url": "https://alpha-client.invalid/", "ok": False,
                                                 "error": "ConnectTimeout after 20s", "redirect_hops": 0})
        self.assertEqual(entries["https_www"]["http_status"], 200)      # the healthy www is sent as measured too
        self.assertNotIn("checks", sent)                                # the adapter states no result itself
        stored = self.api.reports[(CLIENT_A, "https://www.alpha-client.invalid/", "2026-12-09")][0]
        self.assertEqual(stored["checks"]["reachability"], "fail")      # what the (fake) server concludes

    def test_off_domain_200_sends_final_url(self):
        self.run_reporter("collector_incident.json")
        apex = next(e for e in self.sent("delta-client")[0]["entry_points"] if e["label"] == "https_apex")
        self.assertEqual((apex["http_status"], apex["final_url"]), (200, "https://parked.registrar-pages.invalid/lander"))
        stored = self.api.reports[(CLIENT_D, "https://www.delta-client.invalid/", "2026-12-09")][0]
        self.assertEqual(stored["checks"]["reachability"], "fail")

    def test_rdap_failure_leaves_domain_expiry_unknown(self):
        self.run_reporter("collector_incident.json")
        sent = self.sent("example.com")[0]
        self.assertEqual(sent["probe"]["domain_lookup_error"], "RDAP timeout after 25s")
        self.assertNotIn("domain_expires_on", sent["probe"])
        self.assertEqual(sent["collection"], {"status": "partial", "reason": "Registry lookup failed for this domain"})
        stored = self.api.reports[(CLIENT_G, "https://www.example.com/", "2026-12-09")][0]
        self.assertEqual((stored["checks"]["domain_expiry"], stored["checks"]["reachability"]), ("unknown", "pass"))

    def test_co_registry_unavailable_sends_no_domain_expiry_and_no_failure(self):
        self.run_reporter("collector_healthy.json")
        sent = self.sent("echo-client")[0]
        self.assertEqual(set(sent["probe"]), {"tls_valid", "tls_expires_on"})
        self.assertNotIn("collection", sent)
        stored = self.api.reports[(CLIENT_E, "https://www.echo-client.invalid/", "2026-12-09")][0]
        self.assertEqual(stored["checks"]["domain_expiry"], "unknown")

    def test_tls_probe_error_is_a_lookup_error_not_a_diagnosis(self):
        self.run_reporter("collector_incident.json")
        sent = self.sent("www.bravo-client")[0]
        self.assertEqual(sent["probe"]["tls_lookup_error"], "TimeoutError: timed out")
        self.assertNotIn("tls_valid", sent["probe"])                    # never "the certificate is invalid"
        self.assertNotIn("tls_expires_on", sent["probe"])
        self.assertNotIn("error", sent["probe"])
        self.assertNotIn("notes", sent)
        self.assertEqual(sent["collection"], {"status": "partial", "reason": "Certificate probe failed for this site"})
        stored = self.api.reports[(CLIENT_B, "https://www.bravo-client.invalid/", "2026-12-09")][0]
        self.assertEqual(stored["checks"]["tls"], "unknown")

    def test_optional_checks_are_never_sent(self):
        for fixture in ("collector_healthy.json", "collector_incident.json", "collector_alt_shape.json"):
            self.run_reporter(fixture)
        sent = [r["input"] for r in self.api.ops("record_health_check")]
        self.assertGreaterEqual(len(sent), 12)
        for item in sent:
            self.assertNotIn("checks", item)
            self.assertEqual(set(item.get("probe", {})) & NEVER_MEASURED, set())
            self.assertNotIn("notes", item)
        for report in self.api.stored():
            for check in ("robots_txt", "sitemap", "homepage_content", "indexability"):
                self.assertEqual(report["checks"][check], "unknown")

    def test_true_subdomain_has_no_invented_www_entry_points(self):
        for fixture in ("collector_healthy.json", "collector_alt_shape.json"):
            self.api.requests.clear()
            self.run_reporter(fixture)
            entries = self.sent("hub.bravo-client")[0]["entry_points"]
            self.assertEqual([e["label"] for e in entries], ["https_host", "http_host"])
            self.assertEqual({rsc.host_of(e["requested_url"]) for e in entries}, {"hub.bravo-client.invalid"})
            self.assertTrue(all(e["http_status"] == 200 for e in entries))  # skipped routes are not sent as failures

    def test_healthy_site_sends_measurements_only(self):
        self.run_reporter("collector_healthy.json")
        sent = self.sent("alpha-client")[0]
        self.assertEqual(set(sent), {"client_id", "site_url", "check_date", "collector", "submission_id", "observed_at", "entry_points", "probe"})
        self.assertEqual(sent["probe"], {"tls_valid": True, "tls_expires_on": "2027-03-01", "domain_expires_on": "2027-11-30",
                                         "domain_expiry_source": "rdap"})
        self.assertEqual((sent["site_url"], sent["check_date"], sent["observed_at"]),
                         ("https://www.alpha-client.invalid/", "2026-12-09", "2026-12-09T12:31:04Z"))
        self.assertRegex(sent["submission_id"], r"^duda-daily-monitor:2026-12-09:www\.alpha-client\.invalid:[0-9a-f]{24}$")

    def test_alternative_layout_and_second_pass_rows_are_used(self):
        self.run_reporter("collector_alt_shape.json")
        sent = self.sent("alpha-client")[0]
        apex = next(e for e in sent["entry_points"] if e["label"] == "https_apex")
        self.assertEqual((apex["http_status"], apex["redirect_hops"]), (200, 1))   # the second pass, not the first-pass timeout
        self.assertEqual(sent["observed_at"], "2026-12-09T12:31:20Z")
        self.assertEqual(sent["probe"]["tls_expires_on"], "2027-03-01")            # OpenSSL date format read
        self.assertNotIn("confirmed", sent)                                         # a same-network re-probe is not independent
        self.assertEqual(self.sent("hub.bravo-client")[0]["probe"]["domain_expires_on"], "2028-01-15")

    def test_no_verification_means_not_confirmed(self):
        self.run_reporter("collector_incident.json")
        self.assertTrue(all("confirmed" not in r["input"] for r in self.api.ops("record_health_check")))

    def test_verification_file_sets_confirmed_only_where_it_agrees(self):
        self.run_reporter("collector_incident.json", "--verification", str(FIXTURES / "browser_verification_incident.json"))
        self.assertIs(self.sent("alpha-client")[0].get("confirmed"), True)      # browser also could not reach the apex
        self.assertNotIn("confirmed", self.sent("delta-client")[0])             # browser saw something else: not confirmed
        self.assertNotIn("confirmed", self.sent("example.com")[0])              # not looked at independently


class RunValidityTests(ReporterTestCase):
    def assert_untrusted_run(self, code):
        self.assertEqual(code, rsc.EXIT_UNTRUSTED)
        sent = [r["input"] for r in self.api.ops("record_health_check")]
        self.assertEqual(len(sent), 6)
        for item in sent:
            self.assertEqual(item["collection"]["status"], "untrusted")
            self.assertGreaterEqual(len(item["collection"]["reason"]), 3)
            self.assertEqual(set(item) - {"client_id", "site_url", "check_date", "collector", "submission_id", "observed_at",
                                          "entry_points", "collection"}, set())
        for report in self.api.stored():                                # neither an outage nor an all-clear
            self.assertEqual(set(report["checks"].values()), {"unknown"})
            self.assertFalse(report["applied"])
        run = self.api.ops("report_routine_run")[0]["input"]
        self.assertEqual((run["status"], run["collection_ok"]), ("failed", False))
        self.assertFalse(self.last_run()["run_validity"]["trusted"])

    def test_mass_network_block_is_untrusted_by_the_built_in_rule(self):
        self.assert_untrusted_run(self.run_reporter("collector_mass_block.json"))
        self.assertEqual(self.last_run()["run_validity"]["source"], "safety_net")
        self.assertEqual(self.pending(), [])

    def test_run_valid_false_field_in_the_json(self):
        def mutate(data):
            data["run_valid"] = False
            data["run_invalid_reason"] = "neutral controls failed"
        self.assert_untrusted_run(self.run_reporter(self.variant("collector_healthy.json", mutate)))
        self.assertEqual(self.api.ops("record_health_check")[0]["input"]["collection"]["reason"], "neutral controls failed")

    def test_other_accepted_field_names(self):
        for field in ("valid", "network_trustworthy"):
            self.api.requests.clear()
            self.api.reports.clear()
            self.run_reporter(self.variant("collector_recovered.json", lambda d, f=field: d.update({f: False})))
            self.assertEqual(self.last_run()["run_validity"]["source"], "json_field:" + field)

    def test_run_valid_false_flag(self):
        code = self.run_reporter("collector_healthy.json", "--run-valid", "false", "--run-invalid-reason", "stdout said the run is not trustworthy")
        self.assert_untrusted_run(code)
        self.assertEqual(self.last_run()["run_validity"]["source"], "cli_flag")

    def test_isolated_outages_below_the_threshold_stay_trusted(self):
        self.run_reporter("collector_incident.json")
        self.assertTrue(self.last_run()["run_validity"]["trusted"])

    def test_sites_down_does_not_make_the_run_failed(self):
        code = self.run_reporter(self.variant("collector_incident.json", self.drop("s-fox00006")))
        self.assertEqual(code, rsc.EXIT_OK)
        self.assertEqual(self.api.ops("report_routine_run")[0]["input"]["status"], "succeeded")


class DeliveryTests(ReporterTestCase):
    def test_duplicate_submission_is_counted_once(self):
        self.run_reporter("collector_healthy.json")
        first = [r["input"]["submission_id"] for r in self.api.ops("record_health_check")]
        self.api.requests.clear()
        self.run_reporter("collector_healthy.json")
        second = [r["input"]["submission_id"] for r in self.api.ops("record_health_check")]
        self.assertEqual(first, second)
        counts = self.last_run()["counts"]
        self.assertEqual((counts["delivered"], counts["duplicate"]), (0, 6))
        self.assertEqual(len(self.api.stored()), 6)                    # one stored report per site, not two
        self.assertEqual(len(self.api.runs), 1)                        # the run receipt is idempotent too
        self.assertEqual(list(self.api.runs.values())[0]["revision"], 1)
        self.assertTrue(self.last_run()["routine_run"]["duplicate"])
        self.assertEqual(self.pending(), [])

    def test_same_day_recovery_is_a_new_submission(self):
        self.run_reporter("collector_incident.json")
        self.run_reporter("collector_recovered.json")
        reports = self.api.reports[(CLIENT_A, "https://www.alpha-client.invalid/", "2026-12-09")]
        self.assertEqual(len(reports), 2)
        self.assertNotEqual(reports[0]["submission_id"], reports[1]["submission_id"])
        self.assertEqual([r["checks"]["reachability"] for r in reports], ["fail", "pass"])
        self.assertEqual([r["observed_at"] for r in reports], ["2026-12-09T12:40:00Z", "2026-12-09T14:10:00Z"])
        self.assertEqual(self.last_run()["counts"]["duplicate"], 0)

    def test_429_with_retry_after_then_success(self):
        self.api.failures.append({"operation": "record_health_check", "status": 429, "code": "RATE_LIMITED", "retry_after": 7, "times": 1})
        self.run_reporter("collector_healthy.json")
        self.assertIn(7.0, self.sleeps)                                # waited exactly as told
        alpha = self.sent("alpha-client")
        self.assertEqual(len(alpha), 2)
        self.assertEqual(alpha[0], alpha[1])                           # same request, same submission id
        self.assertEqual(self.last_run()["counts"]["delivered"], 6)
        self.assertEqual(len(self.api.stored()), 6)

    def test_5xx_exhaustion_stays_pending_then_delivered_on_next_run(self):
        self.api.failures.append({"operation": "record_health_check", "status": 503, "code": "UPSTREAM_UNAVAILABLE", "times": None})
        code = self.run_reporter("collector_healthy.json")
        self.assertEqual(code, rsc.EXIT_PARTIAL)
        self.assertEqual(len(self.sent("alpha-client")), rsc.MAX_ATTEMPTS)   # bounded
        pending = self.pending()
        self.assertEqual(len(pending), 6)
        self.assertTrue(all(p["last_error_class"] == "HTTP_503" and p["attempts"] == 1 and p["payload"] for p in pending))
        self.assertEqual(self.last_run()["counts"]["pending"], 6)
        self.assertEqual(self.api.ops("report_routine_run")[-1]["input"]["status"], "partial")
        ids = {p["submission_id"] for p in pending}
        first_run_id = self.last_run()["run_id"]
        self.assertEqual((self.api.runs[first_run_id]["items_processed"], self.api.runs[first_run_id]["items_failed"]), (6, 6))
        self.assert_key_nowhere()

        self.api.failures.clear()
        self.api.requests.clear()
        self.run_reporter("collector_recovered.json")                  # the next run, with newer evidence
        sent = [r["input"] for r in self.api.ops("record_health_check")]
        self.assertEqual({s["submission_id"] for s in sent[:6]}, ids)  # backlog first, same ids, same content
        self.assertTrue(all(s["observed_at"] == "2026-12-09T12:31:04Z" for s in sent[:6]))
        self.assertEqual(self.last_run()["counts"]["delivered"], 12)
        self.assertEqual(self.pending(), [])
        self.assertEqual(len(self.api.stored()), 12)
        # The earlier run is reported again under its own id, now complete.
        self.assertEqual(len(self.api.runs), 2)
        first = self.api.runs[first_run_id]
        self.assertEqual((first["status"], first["revision"], first["items_processed"], first["items_failed"], first["items_skipped"]),
                         ("succeeded", 2, 6, 0, 1))
        self.assertEqual(first["finished_at"], "2026-12-09T17:00:00Z")   # the stored times were not moved
        self.assertEqual([(r["run_id"], r["status"], r["updated"]) for r in self.last_run()["earlier_runs_updated"]],
                         [(first_run_id, "succeeded", True)])

    def test_network_failure_stays_pending(self):
        self.api.close()
        code = self.run_reporter("collector_healthy.json", "--backoff-base-seconds", "0")
        self.assertEqual(code, rsc.EXIT_PARTIAL)
        self.assertEqual(len(self.pending()), 7)
        self.assertTrue(all(p["last_error_class"] == "NETWORK" for p in self.pending()))
        self.assertFalse(self.last_run()["environment_confirmed"])
        self.api = FakeFulfillmentApi()                                # so cleanup has something to close

    def test_readback_failure_stays_pending(self):
        self.api.hide_reports = True
        code = self.run_reporter("collector_healthy.json")
        self.assertEqual(code, rsc.EXIT_PARTIAL)
        self.assertEqual(len(self.pending()), 6)
        self.assertTrue(all(p["last_error_class"] == "READBACK_NOT_FOUND" for p in self.pending()))
        self.assertEqual(self.last_run()["counts"]["delivered"], 0)
        self.api.hide_reports = False
        self.run_reporter("collector_healthy.json")
        counts = self.last_run()["counts"]
        self.assertEqual((counts["duplicate"], counts["pending"]), (6, 0))   # acknowledged only once it can be read back
        self.assertEqual(len(self.api.stored()), 6)
        run = self.last_run()["routine_run"]
        self.assertEqual((run["status"], run["updated"]), ("succeeded", True))   # same run id, better status
        self.assertEqual(len(self.api.runs), 1)

    def test_readback_mismatch_stays_pending(self):
        original = self.api.op_get_health_reports

        def wrong(data):
            answer = original(data)
            for report in answer["reports"]:
                report["checks"] = dict(report["checks"], reachability="fail")
            return answer
        self.api.op_get_health_reports = wrong
        self.run_reporter("collector_healthy.json")
        self.assertTrue(all(p["last_error_class"] == "READBACK_MISMATCH" for p in self.pending()))
        self.assertEqual(len(self.pending()), 6)

    def test_expired_backlog_is_set_aside_and_never_redated(self):
        self.api.failures.append({"operation": "record_health_check", "status": 503, "code": "UPSTREAM_UNAVAILABLE", "times": None})
        self.run_reporter("collector_healthy.json")
        self.api.failures.clear()
        self.api.requests.clear()
        self.now = NOW + dt.timedelta(days=9)
        self.api.today = self.now.date()
        code = self.run_reporter(self.variant("collector_healthy.json", lambda d: d.update(checked_at="2026-12-18T12:31:04Z")))
        self.assertEqual(code, rsc.EXIT_PARTIAL)
        expired = json.loads((self.state / "expired.json").read_text())["entries"]
        self.assertEqual(len(expired), 6)
        self.assertEqual({e["check_date"] for e in expired}, {"2026-12-09"})
        self.assertEqual({e["payload"]["check_date"] for e in expired}, {"2026-12-09"})
        self.assertEqual(self.last_run()["counts"]["expired"], 6)
        self.assertEqual(len(self.last_run()["expired"]), 6)
        sent = [r["input"] for r in self.api.ops("record_health_check")]
        self.assertEqual({s["check_date"] for s in sent}, {"2026-12-18"})           # nothing sent for the old day
        self.assertTrue(all(s["observed_at"].startswith("2026-12-18") for s in sent))  # old evidence not passed off as new
        self.assertEqual(self.pending(), [])
        self.assertNotIn(GOOD_KEY, (self.state / "expired.json").read_text())

    def test_time_budget_leaves_the_rest_pending(self):
        code = self.run_reporter("collector_healthy.json", "--max-seconds", "0")
        self.assertEqual(code, rsc.EXIT_PARTIAL)
        self.assertEqual(self.api.ops("record_health_check"), [])
        self.assertEqual(len(self.pending()), 7)

    def test_routine_run_refused_is_reported_as_partial(self):
        self.api.routine_active = False
        code = self.run_reporter(self.variant("collector_healthy.json", self.drop("s-fox00006")))
        self.assertEqual(code, rsc.EXIT_PARTIAL)
        self.assertEqual(self.last_run()["routine_run"]["error"], "CONFLICT")
        self.assertEqual(self.last_run()["counts"]["delivered"], 6)

    def test_limit_restricts_the_rows_read(self):
        code = self.run_reporter("collector_healthy.json", "--limit", "1")
        self.assertEqual(code, rsc.EXIT_OK)                            # rows left out on purpose are out of scope
        self.assertEqual(len(self.api.ops("record_health_check")), 1)
        run = list(self.api.runs.values())[0]
        self.assertEqual((run["status"], run["items_processed"], run["items_skipped"]), ("succeeded", 1, 6))

    def test_requests_are_paced(self):
        self.run_reporter("collector_healthy.json")
        self.assertTrue(self.sleeps)
        self.assertTrue(all(0 < s <= 0.6 for s in self.sleeps))        # 100 a minute


class RevisionTwoTests(ReporterTestCase):
    """One test or more for each change made for Revision 2 of the contract."""

    # 1. certificate probe failed
    def test_tls_expiry_read_despite_an_error_sends_the_date_and_no_lookup_error(self):
        def mutate(data):
            data["rows"][0]["tls"] = {"expires": "2026-12-01", "error": "certificate verify failed"}
        self.run_reporter(self.variant("collector_healthy.json", mutate))
        probe = self.sent("alpha-client")[0]["probe"]
        self.assertEqual(probe["tls_expires_on"], "2026-12-01")         # the measured date is passed on; the API judges it
        self.assertNotIn("tls_lookup_error", probe)
        self.assertNotIn("tls_valid", probe)
        self.assertNotIn("error", probe)

    def test_tls_lookup_error_is_clipped_to_the_limit(self):
        def mutate(data):
            data["rows"][0]["tls"] = {"expires": None, "error": "x" * 900}
        self.run_reporter(self.variant("collector_healthy.json", mutate))
        self.assertEqual(len(self.sent("alpha-client")[0]["probe"]["tls_lookup_error"]), 200)
        self.assertEqual(self.outcome("s-alpha001")["outcome"], "delivered")

    # 2. read-back by submission id
    def test_readback_asks_for_the_submission_and_expects_exactly_one(self):
        self.run_reporter("collector_healthy.json")
        records, reads = self.api.ops("record_health_check"), self.api.ops("get_health_reports")
        self.assertEqual(len(reads), 6)
        self.assertEqual([r["input"]["submission_id"] for r in reads], [r["input"]["submission_id"] for r in records])
        self.assertTrue(all(set(r["input"]) == {"client_id", "site_url", "check_date", "submission_id"} for r in reads))

    def test_readback_works_on_a_day_with_more_than_100_reports(self):
        key = (CLIENT_A, "https://www.alpha-client.invalid/", "2026-12-09")
        self.api.reports[key] = [{"id": f"old-{i}", "submission_id": f"someone-else:{i:04d}", "check_date": "2026-12-09", "checks": {},
                                  "collection_status": "ok", "_input": {}} for i in range(150)]
        self.run_reporter("collector_healthy.json")
        self.assertEqual(self.outcome("s-alpha001")["outcome"], "delivered")
        self.assertEqual(len(self.api.reports[key]), 151)

    def test_readback_total_other_than_one_stays_pending(self):
        original = self.api.op_get_health_reports

        def doubled(data):
            answer = original(data)
            answer["reports"] = answer["reports"] * 2
            answer["total"] = 2
            return answer
        self.api.op_get_health_reports = doubled
        self.assertEqual(self.run_reporter("collector_healthy.json"), rsc.EXIT_PARTIAL)
        self.assertTrue(all(p["last_error_class"] == "READBACK_MISMATCH" for p in self.pending()))
        self.assertEqual(len(self.pending()), 6)

    def test_readback_with_a_different_observed_at_stays_pending(self):
        original = self.api.op_get_health_reports

        def redated(data):
            answer = original(data)
            for report in answer["reports"]:
                report["observed_at"] = "2026-12-09T16:59:00+00:00"
            return answer
        self.api.op_get_health_reports = redated
        self.run_reporter("collector_healthy.json")
        self.assertEqual(len(self.pending()), 6)

    # 3. one stable run id; better repeat updates; worse repeat leaves the stored run alone
    def test_run_id_is_stable_and_has_no_status_in_it(self):
        self.api.failures.append({"operation": "record_health_check", "status": 503, "code": "UPSTREAM_UNAVAILABLE", "times": None})
        self.run_reporter("collector_healthy.json")
        partial_id = self.last_run()["run_id"]
        self.api.failures.clear()
        self.now = NOW + dt.timedelta(hours=2)
        self.run_reporter("collector_healthy.json")
        self.assertEqual(self.last_run()["run_id"], partial_id)
        self.assertRegex(partial_id, r"^duda-daily-monitor:2026-12-09:[0-9a-f]{16}$")
        self.assertEqual(list(self.api.runs), [partial_id])            # one row for the run, always
        run = self.api.runs[partial_id]
        self.assertEqual((run["status"], run["revision"], run["items_failed"]), ("succeeded", 2, 0))
        self.assertEqual([r["input"]["status"] for r in self.api.ops("report_routine_run")], ["partial", "succeeded"])
        self.assertEqual(self.last_run()["routine_run"]["updated"], True)
        sent = self.api.ops("report_routine_run")
        self.assertEqual(sent[0]["input"]["finished_at"], sent[1]["input"]["finished_at"])   # the repeat is not dressed up as later

    def test_worse_repeat_gets_conflict_and_the_stored_run_is_left_alone(self):
        self.assertEqual(self.run_reporter("collector_healthy.json"), rsc.EXIT_OK)
        run_id = self.last_run()["run_id"]
        self.now = NOW + dt.timedelta(hours=1)
        code = self.run_reporter("collector_healthy.json", "--run-valid", "false", "--run-invalid-reason", "operator doubt")
        self.assertEqual(code, rsc.EXIT_UNTRUSTED)
        self.assertEqual((self.api.runs[run_id]["status"], self.api.runs[run_id]["revision"]), ("succeeded", 1))
        routine = self.last_run()["routine_run"]
        self.assertEqual((routine["status"], routine["reported"], routine["kept_stored"], routine["stored_status"]),
                         ("failed", True, True, "succeeded"))
        self.assertNotIn("error", routine)
        self.assertEqual(len(self.api.runs), 1)

    def test_failed_resend_after_success_does_not_downgrade_the_run(self):
        self.run_reporter("collector_healthy.json")
        self.api.failures.append({"operation": "record_health_check", "status": 503, "code": "UPSTREAM_UNAVAILABLE", "times": None})
        self.run_reporter("collector_healthy.json")                    # same evidence again while the API is down
        run = list(self.api.runs.values())[0]
        self.assertEqual((run["status"], run["revision"]), ("succeeded", 1))   # already read back once: still delivered
        self.assertEqual(self.last_run()["routine_run"]["status"], "succeeded")

    def test_conflict_on_a_first_report_is_still_an_error(self):
        self.api.routine_active = False
        self.run_reporter("collector_healthy.json")
        routine = self.last_run()["routine_run"]
        self.assertEqual((routine["reported"], routine["error"]), (False, "CONFLICT"))
        self.assertNotIn("kept_stored", routine)

    # 4. unmapped sites are out of scope
    def test_unmapped_sites_are_skipped_items_and_the_run_succeeds(self):
        self.api.sites = [s for s in self.api.sites if s["client_id"] in (CLIENT_A, CLIENT_B)]
        code = self.run_reporter("collector_healthy.json")
        self.assertEqual(code, rsc.EXIT_OK)
        run = self.api.ops("report_routine_run")[0]["input"]
        self.assertEqual((run["status"], run["collection_ok"], run["items_processed"], run["items_failed"], run["items_skipped"]),
                         ("succeeded", True, 3, 0, 4))
        self.assertEqual(sorted(u["site_name"] for u in self.last_run()["unmapped"]), ["s-delta004", "s-echo0005", "s-fox00006", "s-golf0007"])
        self.assertEqual(self.stdout.count("not mapped, out of scope"), 4)
        self.assertEqual(self.pending(), [])

    def test_mapped_site_pending_makes_the_run_partial_unmapped_does_not(self):
        self.api.failures.append({"operation": "record_health_check", "status": 503, "code": "UPSTREAM_UNAVAILABLE", "times": 4})
        code = self.run_reporter("collector_healthy.json")             # the first mapped site exhausts its attempts
        self.assertEqual(code, rsc.EXIT_PARTIAL)
        run = self.api.ops("report_routine_run")[0]["input"]
        self.assertEqual((run["status"], run["collection_ok"], run["items_processed"], run["items_failed"], run["items_skipped"]),
                         ("partial", True, 6, 1, 1))

    def test_mapped_site_refused_makes_the_run_partial(self):
        self.api.disabled_clients.add(CLIENT_D)
        self.run_reporter("collector_healthy.json")
        run = self.api.ops("report_routine_run")[0]["input"]
        self.assertEqual((run["status"], run["items_processed"], run["items_failed"], run["items_skipped"]), ("partial", 6, 1, 1))

    # 5. late and backlog deliveries carry the original observed_at
    def test_backlog_delivered_days_later_carries_the_original_observed_at(self):
        self.api.failures.append({"operation": "record_health_check", "status": 503, "code": "UPSTREAM_UNAVAILABLE", "times": None})
        self.run_reporter("collector_healthy.json")
        self.api.failures.clear()
        self.api.requests.clear()
        self.now = NOW + dt.timedelta(days=3)
        self.api.today = self.now.date()                               # the fake refuses an older day without observed_at
        code = self.run_reporter(self.variant("collector_healthy.json", lambda d: d.update(checked_at="2026-12-12T12:31:04Z")))
        self.assertEqual(code, rsc.EXIT_OK)
        sent = [r["input"] for r in self.api.ops("record_health_check")]
        late = [s for s in sent if s["check_date"] == "2026-12-09"]
        self.assertEqual(len(late), 6)
        self.assertTrue(all(s["observed_at"] == "2026-12-09T12:31:04Z" for s in late))
        self.assertEqual(self.last_run()["counts"], {"delivered": 12, "duplicate": 0, "pending": 0, "unmapped": 1, "expired": 0, "refused": 0})
        stored = self.api.reports[(CLIENT_A, "https://www.alpha-client.invalid/", "2026-12-09")][0]
        self.assertEqual(stored["observed_at"], "2026-12-09T12:31:04Z")

    def test_every_report_carries_observed_at(self):
        for fixture in ("collector_healthy.json", "collector_incident.json", "collector_mass_block.json", "collector_alt_shape.json"):
            self.run_reporter(fixture)
        sent = [r["input"] for r in self.api.ops("record_health_check")]
        self.assertGreaterEqual(len(sent), 18)
        self.assertTrue(all(re.fullmatch(r"2026-12-09T\d\d:\d\d:\d\dZ", s.get("observed_at", "")) for s in sent))

    def test_input_that_cannot_be_dated_sends_nothing(self):
        undated = self.variant("collector_healthy.json", lambda d: d.pop("checked_at"), "undated.json")
        self.assertEqual(self.run_reporter(undated, "--check-date", "2026-12-09"), rsc.EXIT_INPUT)
        self.assertEqual(self.run_reporter("collector_healthy.json", "--check-date", "2026-12-05"), rsc.EXIT_INPUT)   # date and time disagree
        self.assertEqual(self.api.requests, [])
        self.assertEqual(self.pending(), [])

    def test_queued_report_without_observed_at_is_not_sent(self):
        self.api.failures.append({"operation": "record_health_check", "status": 503, "code": "UPSTREAM_UNAVAILABLE", "times": None})
        self.run_reporter("collector_healthy.json", "--limit", "1")
        self.api.failures.clear()
        self.api.requests.clear()
        ledger = json.loads((self.state / "pending.json").read_text())
        del ledger["entries"][0]["payload"]["observed_at"]             # as if written by an older version
        (self.state / "pending.json").write_text(json.dumps(ledger))
        self.run_reporter("collector_healthy.json", "--limit", "1")
        self.assertEqual(self.api.ops("record_health_check"), [])
        self.assertEqual(self.outcome("s-alpha001")["code"], "LOCAL_NO_OBSERVED_AT")


class DryRunAndInputTests(ReporterTestCase):
    def test_dry_run_makes_zero_network_calls_and_writes_nothing(self):
        code = self.run_reporter("collector_incident.json", "--dry-run", env={"SLOS_AGENT_KEY_FILE": None, "SLOS_EXPECT_ENVIRONMENT": None})
        self.assertEqual(code, rsc.EXIT_OK)
        self.assertEqual(self.api.requests, [])                        # the fake server saw nothing
        self.assertFalse(self.state.exists())
        lines = [json.loads(line) for line in self.stdout.splitlines()[1:]]
        self.assertEqual(len(lines), 7)
        self.assertTrue(all(line["mapping"] == "unresolved" and line["would_send"]["client_id"] == "unresolved" for line in lines))
        self.assertEqual(lines[0]["would_send"]["site_url"], "https://www.alpha-client.invalid/")

    def test_dry_run_online_only_looks_up_the_mapping(self):
        code = self.run_reporter("collector_healthy.json", "--dry-run", "--dry-run-online")
        self.assertEqual(code, rsc.EXIT_OK)
        self.assertEqual({r["operation"] for r in self.api.requests}, {"find_monitored_site"})
        self.assertEqual(len(self.api.requests), 7)
        self.assertFalse(self.state.exists())
        lines = [json.loads(line) for line in self.stdout.splitlines()[1:]]
        self.assertEqual([line["mapping"] for line in lines].count("unmapped"), 1)
        self.assertNotIn(GOOD_KEY, self.stdout)

    def test_unreadable_input_sends_nothing(self):
        bad = self.tmp / "bad.json"
        bad.write_text("{not json")
        self.assertEqual(self.run_reporter(bad), rsc.EXIT_INPUT)
        no_rows = self.tmp / "norows.json"
        no_rows.write_text(json.dumps({"checked_at": "2026-12-09T12:00:00Z"}))
        self.assertEqual(self.run_reporter(no_rows), rsc.EXIT_INPUT)
        self.assertEqual(self.api.requests, [])

    def test_shared_temp_path_is_refused_as_state_dir(self):
        out = io.StringIO()
        code = rsc.main(["--input", str(FIXTURES / "collector_healthy.json"), "--state-dir", "/work/temp", "--dry-run"], env={}, out=out)
        self.assertEqual(code, rsc.EXIT_INPUT)

    def test_unknown_and_missing_fields_do_not_break_translation(self):
        def mutate(data):
            data["something_new"] = {"a": 1}
            data["rows"][0]["brand_new_field"] = [1, 2, 3]
            del data["rows"][1]["tls"]                                  # no TLS object at all
            data["rows"][3]["https_apex"] = {"ok": True, "status": "weird", "final_url": "not a url", "hops": "many", "error": None}
            data["rows"].append({"domain": "www.no-id.invalid"})        # no site_name
            data["rows"].append("not a row")
            del data["domains"]
        self.run_reporter(self.variant("collector_healthy.json", mutate))
        self.assertNotIn("probe", self.sent("www.bravo-client")[0])     # nothing measured, nothing claimed
        apex = next(e for e in self.sent("delta-client")[0]["entry_points"] if e["label"] == "https_apex")
        self.assertEqual(apex, {"label": "https_apex", "requested_url": "https://delta-client.invalid/", "ok": True})
        self.assertEqual(self.sent("alpha-client")[0]["probe"], {"tls_valid": True, "tls_expires_on": "2027-03-01"})
        self.assertEqual([s["code"] for s in self.last_run()["sites"] if s["outcome"] == "refused"], ["LOCAL_BAD_ROW"])
        self.assertEqual(self.last_run()["counts"]["delivered"], 6)

    def test_fixtures_use_only_synthetic_names(self):
        hosts = set()
        for path in FIXTURES.glob("*.json"):
            hosts |= set(re.findall(r"https?://([A-Za-z0-9.\-]+)", path.read_text()))
            hosts |= {r["domain"] for r in json.loads(path.read_text()).get("rows", [])}
        self.assertTrue(hosts)
        for host in hosts:
            self.assertTrue(host.endswith(".invalid") or host == "example.com" or host.endswith(".example.com"), host)


if __name__ == "__main__":
    unittest.main()
