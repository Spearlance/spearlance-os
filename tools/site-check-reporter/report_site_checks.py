#!/usr/bin/env python3
"""Report the existing daily site check into SpearlanceOS.

This is a reporting step. It runs AFTER the existing collector, reads the JSON
file the collector wrote, and sends what was measured to the SpearlanceOS
fulfillment API (docs/fulfillment/HEALTH-REPORTING-CONTRACT.md, version 2, Revision 2).

It does not probe any website, does not alert anyone, does not create clients
or sites, and does not decide pass or fail: the API derives results from the
raw measurements.

Standard library only. Python 3.10+.

Exit codes
  0  every MAPPED site was delivered and read back (unmapped sites are out of
     scope: listed, not failures)
  2  partial: a mapped site is pending or refused, or a backlog entry expired
  3  the collection run was untrusted (reported as such; no outage, no all-clear)
  4  authentication, permission or environment failure: stopped
  5  the input or the configuration could not be used; nothing was sent
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import http.client
import json
import os
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

VERSION = "2"
EXIT_OK, EXIT_PARTIAL, EXIT_UNTRUSTED, EXIT_AUTH_ENV, EXIT_INPUT = 0, 2, 3, 4, 5

MAX_ATTEMPTS = 4            # per request
ACCEPT_WINDOW_DAYS = 7      # contract: check_date from 7 days ago to tomorrow
HOST_RE = re.compile(r"^(?=.{3,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$")
URL_RE = re.compile(r"^https?://[^\s]+$", re.I)
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

RUN_VALID_FIELDS = ("run_valid", "valid", "network_trustworthy")
RUN_REASON_FIELDS = ("run_invalid_reason", "invalid_reason", "run_validity_reason")
SECOND_PASS_FIELDS = ("second_pass", "recheck", "reprobe", "pass2")
ENTRY_CONTAINERS = ("entry_points", "entries", "routes", "results", "probes")
ENTRY_FIELDS = {"ok", "status", "final_url", "hsts", "hops", "error", "skipped"}
NOT_ENTRY_KEYS = {"tls", *SECOND_PASS_FIELDS}
TLS_EXPIRY_FIELDS = ("expires_on", "expires", "expiry", "expiration", "expires_at", "not_after", "notAfter", "expiry_date", "expiration_date")
DOMAIN_EXPIRY_FIELDS = ("expiry", "expires", "expiration", "expiry_date", "expiration_date", "expires_on", "expires_at")
PER_SITE_REFUSALS = {"MAPPING_MISSING", "MODULE_DISABLED", "INVALID_INPUT", "CONFLICT", "UNKNOWN_OPERATION"}


# --------------------------------------------------------------------------
# Small helpers
# --------------------------------------------------------------------------
def canonical(obj) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def clip(value, limit: int) -> str:
    text = " ".join(str(value).split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def as_int(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def clean_host(value) -> str | None:
    if not isinstance(value, str):
        return None
    host = value.strip().lower()
    host = re.sub(r"^https?://", "", host).split("/")[0].split(":")[0].rstrip(".")
    return host if HOST_RE.match(host) else None


def host_of(url) -> str | None:
    if not isinstance(url, str):
        return None
    try:
        return (urllib.parse.urlsplit(url.strip()).hostname or "").lower() or None
    except ValueError:
        return None


def twin(host: str) -> str:
    return host[4:] if host.startswith("www.") else "www." + host


def to_date(value) -> str | None:
    """A calendar date (YYYY-MM-DD) from the formats a collector is likely to write."""
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip()
    if DATE_RE.match(text):
        try:
            dt.date.fromisoformat(text)
            return text
        except ValueError:
            return None
    try:
        parsed = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
        if parsed.tzinfo is not None:
            parsed = parsed.astimezone(dt.timezone.utc)
        return parsed.date().isoformat()
    except ValueError:
        pass
    for fmt in ("%b %d %H:%M:%S %Y %Z", "%b %d %H:%M:%S %Y"):  # OpenSSL notAfter
        try:
            return dt.datetime.strptime(" ".join(text.split()), fmt).date().isoformat()
        except ValueError:
            continue
    return None


def to_timestamp(value) -> dt.datetime | None:
    """An aware UTC datetime. A value without an offset is read as UTC (the collector writes UTC)."""
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = dt.datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt.timezone.utc)
    return parsed.astimezone(dt.timezone.utc)


def iso(ts: dt.datetime) -> str:
    return ts.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def as_bool(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, str) and value.strip().lower() in ("true", "false"):
        return value.strip().lower() == "true"
    return None


def write_json_atomic(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(obj, handle, indent=2, sort_keys=True)
        handle.write("\n")
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(tmp, path)


def read_json(path: Path, default):
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except FileNotFoundError:
        return default


# --------------------------------------------------------------------------
# Translating one collector row into evidence (no network, no judgement)
# --------------------------------------------------------------------------
def is_skipped(obj: dict) -> bool:
    if obj.get("skipped") is True or obj.get("skip") is True:
        return True
    for field in ("status", "error", "label", "note"):
        value = obj.get(field)
        if isinstance(value, str) and value.strip().lower().startswith("skip"):
            return True
    return False


def entry_candidates(row: dict) -> list[tuple[str, dict]]:
    found: list[tuple[str, dict]] = []
    for key, value in row.items():
        if key in NOT_ENTRY_KEYS or key in ENTRY_CONTAINERS:
            continue
        if isinstance(value, dict) and len(ENTRY_FIELDS & value.keys()) >= 2:
            found.append((str(key), value))
    for container in ENTRY_CONTAINERS:
        value = row.get(container)
        if isinstance(value, dict):
            found += [(str(k), v) for k, v in value.items() if isinstance(v, dict)]
        elif isinstance(value, list):
            for item in value:
                if isinstance(item, dict):
                    found.append((str(item.get("label") or item.get("name") or item.get("key") or ""), item))
    return found


def classify_entry(hint: str, obj: dict, domain: str, bare: str, is_sub: bool):
    """(scheme, kind, requested_url) where kind is apex, www, host, or foreign. None if unreadable."""
    url = next((obj[f] for f in ("requested_url", "url", "request_url", "entry_url") if isinstance(obj.get(f), str)), None)
    if url is None and hint.lower().startswith(("http://", "https://")):
        url = hint
    if url and URL_RE.match(url.strip()):
        parts = urllib.parse.urlsplit(url.strip())
        scheme, host = parts.scheme.lower(), (parts.hostname or "").lower()
        if is_sub:
            kind = "host" if host == domain else "foreign"
        else:
            kind = "www" if host == "www." + bare else "apex" if host == bare else "foreign"
        return scheme, kind, f"{scheme}://{host}/"
    text = hint.lower()
    scheme = "https" if "https" in text else "http" if "http" in text else None
    if scheme is None:
        return None
    if "www" in text:
        kind = "www"
    elif any(t in text for t in ("apex", "bare", "root", "naked")):
        kind = "apex"
    elif any(t in text for t in ("host", "sub", "self", "own")):
        kind = "host"
    else:
        return None
    return scheme, kind, None


def translate_entry(label: str, requested_url: str, obj: dict) -> dict:
    out: dict = {"label": label, "requested_url": requested_url}
    if isinstance(obj.get("ok"), bool):
        out["ok"] = obj["ok"]
    status = as_int(next((obj[f] for f in ("status", "http_status", "status_code") if obj.get(f) is not None), None))
    if status is not None and 100 <= status <= 599:
        out["http_status"] = status
    final_url = obj.get("final_url")
    if isinstance(final_url, str) and URL_RE.match(final_url.strip()) and len(final_url.strip()) <= 2000:
        out["final_url"] = final_url.strip()
    if obj.get("error"):
        out["error"] = clip(obj["error"], 300)
    hops = obj.get("hops", obj.get("redirect_hops"))
    hop_count = len(hops) if isinstance(hops, list) else as_int(hops)
    if hop_count is not None and 0 <= hop_count <= 50:
        out["redirect_hops"] = hop_count
    return out


def build_entry_points(row: dict, domain: str, bare: str, is_sub: bool) -> tuple[list[dict], list[str]]:
    """Entry points in contract form, plus remarks about anything left out."""
    remarks: list[str] = []
    slots: dict[str, list[dict]] = {}
    for hint, obj in entry_candidates(row):
        classified = classify_entry(hint, obj, domain, bare, is_sub)
        if classified is None:
            remarks.append(f"entry point '{clip(hint, 60)}' could not be identified; left out")
            continue
        scheme, kind, url = classified
        skipped = is_skipped(obj)
        if is_sub:
            # A true subdomain has only its own host pair. Synthesized apex/www
            # forms are left out, never sent as failures.
            if skipped or kind == "foreign":
                continue
            label, url = f"{scheme}_host", f"{scheme}://{domain}/"
        else:
            if kind not in ("apex", "www"):
                if not skipped:
                    remarks.append(f"entry point '{clip(hint, 60)}' is not the apex or www form of {domain}; left out")
                continue
            label = f"{scheme}_{kind}"
            url = url or f"{scheme}://{bare if kind == 'apex' else 'www.' + bare}/"
        entry = {"label": label, "requested_url": url, "skipped": True} if skipped else translate_entry(label, url, obj)
        slots.setdefault(label, []).append(entry)
    order = ["https_apex", "http_apex", "https_www", "http_www", "https_host", "http_host"]
    out = []
    for label in order:
        entries = slots.get(label, [])
        if len(entries) > 1:
            remarks.append(f"{len(entries)} results claim to be {label}; none sent because they cannot be told apart")
        elif entries:
            out.append(entries[0])
    # Contract limit: 6,000 characters of JSON. Only final_url can be long.
    for shorten in ("query", "path"):
        if len(json.dumps(out)) <= 5800:
            break
        for entry in out:
            if "final_url" in entry:
                parts = urllib.parse.urlsplit(entry["final_url"])
                entry["final_url"] = (f"{parts.scheme}://{parts.netloc}{parts.path}" if shorten == "query"
                                      else f"{parts.scheme}://{parts.netloc}/")
        remarks.append(f"final_url shortened ({shorten} removed) to fit the size limit; the host is unchanged")
    return out, remarks


def find_domain_record(domains, domain: str, bare: str, is_sub: bool):
    keys = [bare, domain, domain[4:] if domain.startswith("www.") else domain]
    if is_sub and domain.count(".") >= 2:
        keys.append(domain.split(".", 1)[1])
    keys = [k for i, k in enumerate(keys) if k and k not in keys[:i]]
    if isinstance(domains, dict):
        for key in keys:
            if isinstance(domains.get(key), dict):
                return domains[key]
        records = [v for v in domains.values() if isinstance(v, dict)]
    elif isinstance(domains, list):
        records = [v for v in domains if isinstance(v, dict)]
    else:
        return None
    for key in keys:
        for record in records:
            if any(clean_host(record.get(f)) == key for f in ("host", "queried", "queried_host", "domain", "registrable", "registrable_domain", "bare")):
                return record
    return None


def build_evidence(row: dict, data: dict, verification: dict, default_observed: str) -> dict:
    """What the collector measured for one site, in contract field names.

    Returns {"ok": False, "problem": ...} for a row that cannot be read.
    Only reachability/redirect entry points, TLS expiry and domain expiry are
    ever produced: the collector measures nothing else.
    """
    site_name = row.get("site_name")
    domain = clean_host(row.get("domain"))
    if not isinstance(site_name, str) or not (1 <= len(site_name.strip()) <= 200) or not domain:
        return {"ok": False, "site_name": str(site_name)[:80], "domain": str(row.get("domain"))[:120],
                "problem": "row has no usable site_name or domain"}
    site_name = site_name.strip()
    is_sub = row.get("is_subdomain") is True
    bare = clean_host(row.get("bare")) or (domain[4:] if domain.startswith("www.") else domain)
    remarks: list[str] = []

    # Second pass: the later measurement of the same site, when the collector wrote it.
    source, evidence_pass, observed = row, "first", default_observed
    second = next((row[f] for f in SECOND_PASS_FIELDS if isinstance(row.get(f), dict)), None)
    if second is None:
        for field in SECOND_PASS_FIELDS:
            block = data.get(field)
            if isinstance(block, dict) and isinstance(block.get(site_name), dict):
                second = block[site_name]
            elif isinstance(block, list):
                second = next((r for r in block if isinstance(r, dict) and r.get("site_name") == site_name), second)
    if second is not None and entry_candidates(second):
        source = dict(second)
        if not isinstance(source.get("tls"), dict):
            source["tls"] = row.get("tls")
        evidence_pass = "second"
        stamp = to_timestamp(second.get("checked_at") or second.get("observed_at"))
        if stamp and abs((stamp - to_timestamp(default_observed)).days) <= 1:
            observed = iso(stamp)

    entry_points, ep_remarks = build_entry_points(source, domain, bare, is_sub)
    remarks += ep_remarks

    probe: dict = {}
    partial: list[str] = []

    tls = source.get("tls")
    if isinstance(tls, dict):
        expires = next((to_date(tls[f]) for f in TLS_EXPIRY_FIELDS if to_date(tls.get(f))), None)
        if expires:
            probe["tls_expires_on"] = expires
        if tls.get("error"):
            # A probe that failed is not a diagnosis: never tls_valid false, never
            # error "tls". If an expiry date was read anyway, the date decides.
            if not expires:
                probe["tls_lookup_error"] = clip(tls["error"], 200)
                partial.append("Certificate probe failed for this site")
        elif expires:
            probe["tls_valid"] = True
        elif any(tls.get(f) is not None for f in ("days_remaining", "days_left")):
            remarks.append("tls has a day count but no readable expiry date; certificate expiry not sent")

    record = find_domain_record(data.get("domains"), domain, bare, is_sub)
    if isinstance(record, dict):
        error = record.get("error") or record.get("rdap_error")
        unavailable = record.get("unavailable") is True or record.get("available") is False or (
            isinstance(error, str) and re.search(r"unavailable|not supported|unsupported|no rdap", error, re.I))
        expires = next((to_date(record[f]) for f in DOMAIN_EXPIRY_FIELDS if to_date(record.get(f))), None)
        if unavailable:
            remarks.append("registry lookup is not available for this domain; domain expiry left untested")
        elif error:
            probe["domain_lookup_error"] = clip(error, 200)
            partial.append("Registry lookup failed for this domain")
        elif expires:
            probe["domain_expires_on"] = expires
            probe["domain_expiry_source"] = "rdap"

    # Independent verification (another network or a browser), merged per URL.
    confirmed, verification_detail = False, None
    compared = []
    for entry in entry_points:
        seen = verification.get(entry["requested_url"])
        if entry.get("skipped") or seen is None:
            continue
        mine = outcome_of(entry.get("http_status"), entry.get("final_url"))
        compared.append((entry["label"], mine == seen["outcome"] or same_class_missing_host(mine, seen["outcome"])))
    failing_https = [e["label"] for e in entry_points if e["label"].startswith("https") and not e.get("skipped")
                     and outcome_of(e.get("http_status"), e.get("final_url"))[0] != "ok"]
    if compared:
        disagreed = [label for label, same in compared if not same]
        uncovered = [label for label in failing_https if label not in {c[0] for c in compared}]
        confirmed = not disagreed and not uncovered
        verification_detail = {"compared": [c[0] for c in compared], "disagreed": disagreed, "failing_not_verified": uncovered}

    evidence: dict = {"observed_at": observed}
    if entry_points:
        evidence["entry_points"] = entry_points
    if probe:
        evidence["probe"] = probe
    if partial:
        evidence["collection"] = {"status": "partial", "reason": clip("; ".join(dict.fromkeys(partial)), 500)}
    if confirmed:
        evidence["confirmed"] = True
    return {"ok": True, "site_name": site_name, "domain": domain, "is_subdomain": is_sub, "evidence": evidence,
            "evidence_pass": evidence_pass, "remarks": remarks, "verification": verification_detail,
            "measured": bool(entry_points or probe)}


def outcome_of(status, final_url) -> tuple:
    if status is None:
        return ("no_response",)
    if status >= 400:
        return ("http_error",)
    return ("ok", host_of(final_url))


def same_class_missing_host(a: tuple, b: tuple) -> bool:
    return a[0] == b[0] == "ok" and (a[1] is None or b[1] is None)


def load_verification(path: Path | None) -> dict:
    """{requested site-root URL: {"outcome": ...}} from the browser verification file."""
    if path is None:
        return {}
    raw = json.loads(path.read_text(encoding="utf-8"))
    items: list = []
    if isinstance(raw, list):
        items = raw
    elif isinstance(raw, dict):
        listed = next((raw[k] for k in ("results", "observations", "entries", "rows", "checks") if isinstance(raw.get(k), list)), None)
        if listed is not None:
            items = listed
        else:
            items = [{**v, "url": k} for k, v in raw.items() if isinstance(v, dict) and str(k).lower().startswith("http")]
    out: dict = {}
    for item in items:
        if not isinstance(item, dict):
            continue
        url = item.get("url") or item.get("requested_url")
        if not isinstance(url, str) or not URL_RE.match(url.strip()):
            continue
        parts = urllib.parse.urlsplit(url.strip())
        if parts.path not in ("", "/") or not parts.hostname:
            continue
        status = as_int(item.get("status", item.get("http_status")))
        if status is not None and not 100 <= status <= 599:
            status = None
        out[f"{parts.scheme.lower()}://{parts.hostname.lower()}/"] = {"outcome": outcome_of(status, item.get("final_url"))}
    return out


def decide_run_validity(data: dict, sites: list[dict], flag: bool | None, flag_reason: str | None) -> dict:
    """Trusted or not, and who said so. Order: the flag, the JSON field, the built-in rule."""
    if flag is not None:
        return {"trusted": flag, "source": "cli_flag",
                "reason": None if flag else clip(flag_reason or "The operator marked this run as not trustworthy.", 500)}
    for field in RUN_VALID_FIELDS:
        value = as_bool(data.get(field))
        if value is not None:
            reason = next((data[f] for f in RUN_REASON_FIELDS if isinstance(data.get(f), str) and len(data[f].strip()) >= 3), None)
            return {"trusted": value, "source": f"json_field:{field}",
                    "reason": None if value else clip(reason or "The collector marked this run as not trustworthy.", 500)}
    total = len(sites)
    blocked = 0
    for site in sites:
        https = [e for e in site["evidence"].get("entry_points", []) if e["label"].startswith("https") and not e.get("skipped")]
        if https and all(e.get("http_status") is None and (e.get("ok") is False or e.get("error")) for e in https):
            blocked += 1
    if blocked >= 5 and total and blocked / total >= 0.30:
        return {"trusted": False, "source": "safety_net",
                "reason": f"{blocked} of {total} sites had every https route unreachable; the monitoring network cannot be trusted for this run."}
    return {"trusted": True, "source": "default", "reason": None}


def untrusted_evidence(evidence: dict, reason: str) -> dict:
    """Only the raw routes and the reason. No measurement, no confirmation: nothing can pass or fail."""
    out = {k: evidence[k] for k in ("observed_at", "entry_points") if k in evidence}
    out["collection"] = {"status": "untrusted", "reason": reason}
    return out


# --------------------------------------------------------------------------
# The API client
# --------------------------------------------------------------------------
class StopRun(Exception):
    """Authentication, permission or environment failure. Nothing more is sent."""
    def __init__(self, cls: str, message: str):
        super().__init__(message)
        self.cls, self.message = cls, message


class Refused(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(code)
        self.code, self.message = code, message


class Transient(Exception):
    def __init__(self, cls: str):
        super().__init__(cls)
        self.cls = cls


class OutOfTime(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):   # never forward the key to another address
        return None


class Api:
    def __init__(self, url: str, key: str, expect_env: str, *, sleep, per_minute: float, backoff_base: float, deadline: float, timeout: float = 30.0):
        self.url, self._key, self.expect_env = url, key, expect_env
        self.sleep, self.interval, self.backoff_base, self.deadline, self.timeout = sleep, 60.0 / per_minute, backoff_base, deadline, timeout
        self.last_sent = None
        self.environment_confirmed = False
        self.requests = 0
        handlers: list = [NoRedirect()]
        if (urllib.parse.urlsplit(url).hostname or "") in ("127.0.0.1", "localhost", "::1"):
            handlers.append(urllib.request.ProxyHandler({}))
        self.opener = urllib.request.build_opener(*handlers)

    def redact(self, text: str) -> str:
        return text.replace(self._key, "[redacted]") if self._key else text

    def _post(self, operation: str, payload: dict):
        body = json.dumps({"operation": operation, "input": payload}).encode("utf-8")
        request = urllib.request.Request(self.url, data=body, method="POST", headers={
            "Authorization": "Bearer " + self._key, "Content-Type": "application/json", "User-Agent": "site-check-reporter/" + VERSION})
        try:
            with self.opener.open(request, timeout=self.timeout) as response:
                return response.status, response.headers, response.read()
        except urllib.error.HTTPError as error:
            return error.code, error.headers, error.read()

    def call(self, operation: str, payload: dict) -> dict:
        for attempt in range(1, MAX_ATTEMPTS + 1):
            if time.monotonic() >= self.deadline:
                raise OutOfTime()
            if self.last_sent is not None:
                wait = self.interval - (time.monotonic() - self.last_sent)
                if wait > 0:
                    self.sleep(wait)
            self.last_sent = time.monotonic()
            self.requests += 1
            status, headers, parsed = None, None, None
            try:
                status, headers, raw = self._post(operation, payload)
                try:
                    parsed = json.loads(raw.decode("utf-8"))
                except (ValueError, UnicodeDecodeError):
                    parsed = None
            except (urllib.error.URLError, http.client.HTTPException, OSError):
                # Only the class of the failure is kept: never the request, never the key.
                status = None
            if not isinstance(parsed, dict):
                parsed = None

            # Dev or Prod is verified on every response that says where it came from.
            environment = (parsed or {}).get("meta", {}).get("environment") if isinstance((parsed or {}).get("meta"), dict) else None
            if environment is not None and environment != self.expect_env:
                raise StopRun("WRONG_ENVIRONMENT", f"The API answered from environment '{clip(environment, 60)}', expected '{self.expect_env}'. Stopped.")
            if status is not None and 300 <= status < 400:
                raise StopRun("WRONG_ENVIRONMENT", "The API address redirects elsewhere. Stopped; check SLOS_API_URL.")
            error = parsed.get("error") if parsed and isinstance(parsed.get("error"), dict) else {}
            code = error.get("code") if isinstance(error.get("code"), str) else None
            if status == 200 and parsed and parsed.get("ok") is True:
                if environment is None:
                    raise StopRun("WRONG_ENVIRONMENT", "The API answer did not name its environment, so Dev or Prod could not be verified. Stopped.")
                self.environment_confirmed = True
                return parsed.get("data") if isinstance(parsed.get("data"), dict) else {}
            if status == 401 or code == "UNAUTHENTICATED":
                raise StopRun("UNAUTHENTICATED", "The agent key was not accepted (missing, revoked or expired). Stopped; nothing more was sent.")
            if code == "FORBIDDEN" or (status == 403 and code is None):
                raise StopRun("FORBIDDEN", "The agent identity is not permitted to do this. Stopped; nothing more was sent.")
            transient = status is None or status == 429 or status >= 500 or parsed is None or code in ("RATE_LIMITED", "UPSTREAM_UNAVAILABLE")
            if not transient:
                raise Refused(code or f"HTTP_{status}", self.redact(clip(error.get("message", ""), 300)))
            cls = "NETWORK" if status is None else "RATE_LIMITED" if status == 429 or code == "RATE_LIMITED" else f"HTTP_{status}"
            if attempt == MAX_ATTEMPTS:
                raise Transient(cls)
            retry_after = as_int(headers.get("Retry-After")) if headers is not None else None
            if retry_after is not None:
                wait = float(min(max(retry_after, 0), 300))
            else:
                wait = min(self.backoff_base * (2 ** (attempt - 1)), 60.0) * random.uniform(0.5, 1.0)
            if time.monotonic() + wait >= self.deadline:
                raise Transient(cls)
            self.sleep(wait)
        raise Transient("NETWORK")  # not reached


# --------------------------------------------------------------------------
# Mapping (never guessing)
# --------------------------------------------------------------------------
def resolve_site(api: Api, cache: dict, site_name: str, domain: str) -> dict:
    if site_name not in cache:
        cache[site_name] = api.call("find_monitored_site", {"platform": "duda", "platform_site_id": site_name})
    data = cache[site_name]
    sites = [s for s in (data.get("sites") or []) if isinstance(s, dict)]
    if data.get("ambiguous") is True or len(sites) > 1:
        return {"ok": False, "reason": "ambiguous", "detail": f"{len(sites)} monitored sites carry this Duda site id"}
    if not sites:
        return {"ok": False, "reason": "not_found", "detail": "no monitored site carries this Duda site id (or it is not visible to this agent)"}
    site = sites[0]
    if site.get("accepts_reports") is not True:
        return {"ok": False, "reason": "not_active", "detail": f"the monitored site is {site.get('monitoring_state', 'not active')}; a person must make it active"}
    client_id, site_url = site.get("client_id"), site.get("site_url")
    canonical_host = host_of(site_url)
    if not isinstance(client_id, str) or not canonical_host:
        return {"ok": False, "reason": "unreadable", "detail": "the mapping answer had no client or address"}
    own = {canonical_host, twin(canonical_host), *[h.lower() for h in (site.get("alternate_hosts") or []) if isinstance(h, str)]}
    if domain not in own:
        return {"ok": False, "reason": "host_mismatch",
                "detail": f"the Duda site id is mapped to {canonical_host}, but the collector measured {domain}; a person must reconcile this"}
    return {"ok": True, "client_id": client_id, "site_url": site_url}


def build_payload(environment: str, collector: str, mapping: dict, check_date: str, evidence: dict) -> dict:
    body = {"client_id": mapping["client_id"], "site_url": mapping["site_url"], "check_date": check_date, "collector": collector, **evidence}
    revision = sha(canonical(body))
    digest = sha(canonical([environment, collector, mapping["client_id"], mapping["site_url"], check_date, revision]))[:24]
    host = re.sub(r"[^A-Za-z0-9.\-]", "-", host_of(mapping["site_url"]) or "site")[:100]
    return {**body, "submission_id": f"{collector}:{check_date}:{host}:{digest}"}


# --------------------------------------------------------------------------
# The run
# --------------------------------------------------------------------------
def parse_args(argv):
    parser = argparse.ArgumentParser(description="Report the daily site check into SpearlanceOS. Runs after the collector; probes nothing.")
    parser.add_argument("--input", required=True, help="the JSON file the collector wrote")
    parser.add_argument("--state-dir", required=True, help="where the pending-delivery ledger and run reports are kept")
    parser.add_argument("--verification", help="independent (browser) verification JSON, if any")
    parser.add_argument("--run-valid", choices=("true", "false"), help="override: was the collection run trustworthy?")
    parser.add_argument("--run-invalid-reason", help="why the run is not trustworthy (with --run-valid false)")
    parser.add_argument("--dry-run", action="store_true", help="print what would be sent; no network, nothing written")
    parser.add_argument("--dry-run-online", action="store_true", help="with --dry-run: also look up the site mapping (read-only)")
    parser.add_argument("--limit", type=int, help="only the first N rows of the input")
    parser.add_argument("--check-date", help="YYYY-MM-DD; default: the UTC date of checked_at")
    parser.add_argument("--max-seconds", type=float, default=600.0, help="time budget; what is left stays pending")
    parser.add_argument("--requests-per-minute", type=float, default=100.0, help="pacing (the account limit is 120)")
    parser.add_argument("--backoff-base-seconds", type=float, default=2.0)
    return parser.parse_args(argv)


def load_key(env) -> str | None:
    path = env.get("SLOS_AGENT_KEY_FILE")
    key = None
    if path:
        try:
            key = Path(path).read_text(encoding="utf-8").strip()
        except OSError:
            return None
    elif env.get("SLOS_AGENT_KEY"):
        key = env["SLOS_AGENT_KEY"].strip()
    return key if key and re.fullmatch(r"[\x21-\x7e]{8,500}", key) else None


def main(argv=None, env=None, now=None, sleep=None, out=None) -> int:
    env = os.environ if env is None else env
    now = now or (lambda: dt.datetime.now(dt.timezone.utc))
    sleep = sleep or time.sleep
    out = out or sys.stdout
    args = parse_args(argv)

    def say(text: str) -> None:
        print(text, file=out)

    def fail(code: int, text: str) -> int:
        say(f"site-check-reporter: {text}")
        return code

    started = now()
    collector = env.get("SLOS_COLLECTOR") or "duda-daily-monitor"
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{2,79}", collector):
        return fail(EXIT_INPUT, "SLOS_COLLECTOR is not a valid routine key.")
    state_dir = Path(args.state_dir).resolve()
    if str(state_dir) == "/work/temp" or str(state_dir).startswith("/work/temp/"):
        return fail(EXIT_INPUT, "The state directory must not be the shared /work/temp path. Give this step its own directory.")
    if args.dry_run_online and not args.dry_run:
        return fail(EXIT_INPUT, "--dry-run-online only works together with --dry-run.")

    # ---- read the collector file ----------------------------------------
    input_path = Path(args.input)
    try:
        raw_bytes = input_path.read_bytes()
        data = json.loads(raw_bytes.decode("utf-8"))
        verification = load_verification(Path(args.verification) if args.verification else None)
    except (OSError, ValueError) as error:
        return fail(EXIT_INPUT, f"An input file could not be read ({type(error).__name__}). Nothing was sent.")
    if not isinstance(data, dict) or not isinstance(data.get("rows"), list):
        return fail(EXIT_INPUT, "The collector file has no 'rows' list. Nothing was sent.")
    input_hash = hashlib.sha256(raw_bytes).hexdigest()
    checked_at = to_timestamp(data.get("checked_at"))
    check_date = args.check_date or (checked_at.date().isoformat() if checked_at else None)
    if not check_date or not DATE_RE.match(check_date) or to_date(check_date) is None:
        return fail(EXIT_INPUT, "No usable check date: the file has no 'checked_at' and --check-date was not given (or is not YYYY-MM-DD).")
    # The original observed_at is always sent: a late delivery without it is refused
    # by the API, and dating old measurements "now" is never acceptable.
    if checked_at is None or abs((checked_at.date() - dt.date.fromisoformat(check_date)).days) > 1:
        return fail(EXIT_INPUT, "The measurements cannot be dated: 'checked_at' is missing, unreadable, or more than a day from the "
                                "check date. Nothing was sent.")
    default_observed = iso(checked_at)

    rows = [r for r in data["rows"] if isinstance(r, dict)]
    all_rows = len(data["rows"])
    if args.limit is not None:
        rows = rows[: max(args.limit, 0)]
    built = [build_evidence(row, data, verification, default_observed) for row in rows]
    sites = [b for b in built if b["ok"]]
    validity = decide_run_validity(data, sites, None if args.run_valid is None else args.run_valid == "true", args.run_invalid_reason)
    if not validity["trusted"]:
        for site in sites:
            site["evidence"] = untrusted_evidence(site["evidence"], validity["reason"])

    outcomes: list[dict] = []       # one per site handled in this run
    for bad in (b for b in built if not b["ok"]):
        outcomes.append({"site_name": bad["site_name"], "domain": bad["domain"], "check_date": check_date,
                         "outcome": "refused", "code": "LOCAL_BAD_ROW", "detail": bad["problem"]})
    queueable = []
    for site in sites:
        if site["measured"] or not validity["trusted"]:
            queueable.append(site)
        else:
            outcomes.append({"site_name": site["site_name"], "domain": site["domain"], "check_date": check_date,
                             "outcome": "refused", "code": "LOCAL_NO_EVIDENCE", "detail": "the row held no measurement this step can read"})

    environment = env.get("SLOS_EXPECT_ENVIRONMENT", "").strip()

    # ---- dry run without network ----------------------------------------
    if args.dry_run and not args.dry_run_online:
        say(f"DRY RUN (no network, nothing written). {len(queueable)} site(s), check date {check_date}, "
            f"run {'trusted' if validity['trusted'] else 'UNTRUSTED'} ({validity['source']}).")
        for site in queueable:
            say(json.dumps({"site_name": site["site_name"], "mapping": "unresolved",
                            "would_send": {"client_id": "unresolved", "site_url": f"https://{site['domain']}/", "site_url_is": "placeholder, unresolved",
                                           "check_date": check_date, "collector": collector, **site["evidence"]},
                            "remarks": site["remarks"]}, sort_keys=True))
        for item in outcomes:
            say(json.dumps({"site_name": item["site_name"], "would_not_send": item["code"], "detail": item["detail"]}, sort_keys=True))
        return EXIT_OK

    # ---- configuration for anything that talks to the API ---------------
    if not environment:
        return fail(EXIT_AUTH_ENV, "SLOS_EXPECT_ENVIRONMENT is required (the project ref this run is meant for). Nothing was sent.")
    url = env.get("SLOS_API_URL", "").strip()
    parts = urllib.parse.urlsplit(url)
    local = (parts.hostname or "") in ("127.0.0.1", "localhost", "::1")
    if parts.scheme not in ("https", "http") or not parts.hostname or (parts.scheme == "http" and not local):
        return fail(EXIT_AUTH_ENV, "SLOS_API_URL must be the https address of the fulfillment API. Nothing was sent.")
    if parts.hostname.endswith(".supabase.co") and parts.hostname.split(".")[0] != environment:
        return fail(EXIT_AUTH_ENV, "SLOS_API_URL does not belong to the environment named in SLOS_EXPECT_ENVIRONMENT. Nothing was sent.")
    key = load_key(env)
    if key is None:
        return fail(EXIT_AUTH_ENV, "No usable agent key (SLOS_AGENT_KEY_FILE or SLOS_AGENT_KEY). Nothing was sent.")
    api = Api(url, key, environment, sleep=sleep, per_minute=max(args.requests_per_minute, 1.0),
              backoff_base=max(args.backoff_base_seconds, 0.0), deadline=time.monotonic() + max(args.max_seconds, 0.0))
    mapping_cache: dict = {}

    # ---- dry run with mapping lookups only ------------------------------
    if args.dry_run:
        say(f"DRY RUN with mapping lookups (read-only; nothing submitted, nothing written). Check date {check_date}.")
        try:
            for site in queueable:
                try:
                    mapping = resolve_site(api, mapping_cache, site["site_name"], site["domain"])
                except Refused as refusal:
                    mapping = {"ok": False, "reason": refusal.code, "detail": refusal.message}
                except Transient as problem:
                    mapping = {"ok": False, "reason": "lookup_failed", "detail": problem.cls}
                if mapping["ok"]:
                    say(json.dumps({"site_name": site["site_name"], "mapping": "mapped",
                                    "would_send": build_payload(environment, collector, mapping, check_date, site["evidence"])}, sort_keys=True))
                else:
                    say(json.dumps({"site_name": site["site_name"], "domain": site["domain"], "mapping": "unmapped",
                                    "reason": mapping["reason"], "detail": mapping["detail"]}, sort_keys=True))
        except StopRun as stop:
            return fail(EXIT_AUTH_ENV, stop.message)
        except OutOfTime:
            return fail(EXIT_PARTIAL, "Time budget used up before every mapping was looked up.")
        return EXIT_OK

    # ---- the pending-delivery ledger ------------------------------------
    pending_path, expired_path = state_dir / "pending.json", state_dir / "expired.json"
    try:
        ledger = read_json(pending_path, {"entries": []})
        expired_file = read_json(expired_path, {"entries": []})
        entries: list[dict] = [e for e in ledger.get("entries", []) if isinstance(e, dict) and e.get("key")]
    except (OSError, ValueError, AttributeError):
        return fail(EXIT_INPUT, "The pending ledger in the state directory could not be read. Nothing was sent; inspect it by hand.")

    def save() -> None:
        write_json_atomic(pending_path, {"note": "Deliveries not yet confirmed by read-back. No credentials are stored here.", "entries": entries})

    known = {e["key"] for e in entries}
    this_run_keys = set()
    for site in queueable:
        key_id = "e:" + sha(canonical([environment, collector, site["site_name"], check_date, site["evidence"]]))[:32]
        this_run_keys.add(key_id)
        if key_id in known:
            continue
        known.add(key_id)
        entries.append({"key": key_id, "environment": environment, "collector": collector, "site_name": site["site_name"],
                        "domain": site["domain"], "check_date": check_date, "evidence": site["evidence"], "payload": None,
                        "submission_id": None, "attempts": 0, "queued_at": iso(started), "last_attempt_at": None, "last_error_class": None,
                        "input_sha256": input_hash})

    # Too old for the API to accept: set aside for a person. The date is never changed.
    today = now().date()
    expired_now = []
    for entry in list(entries):
        day = to_date(entry.get("check_date"))
        if day is None or (today - dt.date.fromisoformat(day)).days > ACCEPT_WINDOW_DAYS:
            entries.remove(entry)
            entry["expired_at"] = iso(now())
            expired_now.append(entry)
            outcomes.append({"site_name": entry.get("site_name"), "domain": entry.get("domain"), "check_date": entry.get("check_date"),
                             "outcome": "expired", "submission_id": entry.get("submission_id"), "key": entry["key"],
                             "from_earlier_run": entry["key"] not in this_run_keys,
                             "detail": "older than the seven days the API accepts; kept in expired.json for manual reconciliation"})
    if expired_now:
        write_json_atomic(expired_path, {"note": "Not delivered and now too old to send. Reconcile by hand; never re-date.",
                                         "entries": [*expired_file.get("entries", []), *expired_now]})
    save()

    def outcome(entry: dict, kind: str, **extra) -> None:
        outcomes.append({"site_name": entry["site_name"], "domain": entry["domain"], "check_date": entry["check_date"],
                         "outcome": kind, "submission_id": entry.get("submission_id"), "key": entry["key"],
                         "from_earlier_run": entry["key"] not in this_run_keys, **extra})

    def deliver(entry: dict) -> None:
        if entry.get("payload") is None:
            mapping = resolve_site(api, mapping_cache, entry["site_name"], entry["domain"])
            if not mapping["ok"]:
                entries.remove(entry)
                save()
                outcome(entry, "unmapped", reason=mapping["reason"], detail=mapping["detail"])
                return
            entry["payload"] = build_payload(entry["environment"], entry["collector"], mapping, entry["check_date"], entry["evidence"])
            entry["submission_id"] = entry["payload"]["submission_id"]
        payload = entry["payload"]
        if not payload.get("observed_at"):
            raise Refused("LOCAL_NO_OBSERVED_AT", "the queued report has no observed_at; it is not sent with a made-up time")
        entry["attempts"] = int(entry.get("attempts") or 0) + 1
        entry["last_attempt_at"] = iso(now())
        save()
        answer = api.call("record_health_check", payload)
        if answer.get("duplicate") is True and answer.get("same_content") is False:
            entries.remove(entry)
            save()
            outcome(entry, "refused", code="SUBMISSION_ID_REUSED", detail="the API holds different content under this submission id")
            return
        # Read the day back before believing the delivery.
        stored_at = (answer.get("site") or {}).get("site_url") if isinstance(answer.get("site"), dict) else None
        read = api.call("get_health_reports", {"client_id": payload["client_id"], "site_url": stored_at or payload["site_url"],
                                               "check_date": payload["check_date"], "submission_id": payload["submission_id"]})
        found = [r for r in (read.get("reports") or []) if isinstance(r, dict)]
        report = found[0] if len(found) == 1 and read.get("total") == 1 and found[0].get("submission_id") == payload["submission_id"] else None
        problem = None
        if report is None:
            problem = "READBACK_NOT_FOUND" if not found and read.get("total") in (0, None) else "READBACK_MISMATCH"
        else:
            sent_status = (payload.get("collection") or {}).get("status", "ok")
            said = (answer.get("this_report") or {}).get("checks") if isinstance(answer.get("this_report"), dict) else None
            stored = report.get("checks")
            if report.get("collection_status") not in (None, sent_status):
                problem = "READBACK_MISMATCH"
            elif report.get("check_date") not in (None, payload["check_date"]) or (
                    to_timestamp(report.get("observed_at")) not in (None, to_timestamp(payload["observed_at"]))):
                problem = "READBACK_MISMATCH"
            elif isinstance(said, dict) and isinstance(stored, dict) and any(stored[k] != v for k, v in said.items() if k in stored):
                problem = "READBACK_MISMATCH"
        if problem:
            entry["last_error_class"] = problem
            save()
            outcome(entry, "pending", last_error_class=problem)
            return
        entries.remove(entry)
        save()
        outcome(entry, "duplicate" if answer.get("duplicate") is True else "delivered",
                summary=answer.get("summary"), collection_status=report.get("collection_status"))

    stopped = None
    handled = set()
    for entry in list(entries):         # earlier runs first: they were queued first
        if stopped:
            break
        handled.add(entry["key"])
        if entry.get("environment") != environment:
            outcome(entry, "pending", last_error_class="OTHER_ENVIRONMENT",
                    detail=f"queued for environment '{entry.get('environment')}'; never sent to another one")
            continue
        try:
            deliver(entry)
        except Refused as refusal:
            if entry in entries:
                entries.remove(entry)
                save()
            if refusal.code == "MAPPING_MISSING":
                outcome(entry, "unmapped", reason="MAPPING_MISSING", detail=refusal.message)
            else:
                outcome(entry, "refused", code=refusal.code, detail=refusal.message)
        except Transient as problem:
            entry["last_error_class"] = problem.cls
            save()
            outcome(entry, "pending", last_error_class=problem.cls)
        except OutOfTime:
            handled.discard(entry["key"])
            stopped = {"class": "OUT_OF_TIME", "message": "Time budget used up; what is left stays pending."}
        except StopRun as stop:
            entry["last_error_class"] = stop.cls
            save()
            outcome(entry, "pending", last_error_class=stop.cls)
            stopped = {"class": stop.cls, "message": stop.message}
    for entry in entries:
        if entry["key"] not in handled:
            outcome(entry, "pending", last_error_class=entry.get("last_error_class") or "NOT_ATTEMPTED")

    # ---- run receipts ---------------------------------------------------
    # One stable run id per collector + check date + input file. The state of
    # every site of a run is remembered, so a later run that delivers what was
    # held back can report the SAME run again with the better status.
    counts = {k: 0 for k in ("delivered", "duplicate", "pending", "unmapped", "expired", "refused")}
    for item in outcomes:
        counts[item["outcome"]] += 1
    left_out = all_rows - len(rows)                # not read because of --limit, or not a row at all
    auth_or_env = stopped is not None and stopped["class"] != "OUT_OF_TIME"
    finished = now()
    run_id = f"{collector}:{check_date}:{input_hash[:16]}"
    receipts_path = state_dir / "run_receipts.json"
    try:
        receipts = read_json(receipts_path, {}).get("runs", {})
    except (OSError, ValueError, AttributeError):
        receipts = {}
    receipts = {k: v for k, v in receipts.items() if isinstance(v, dict) and to_date(v.get("check_date"))
                and (today - dt.date.fromisoformat(v["check_date"])).days <= 35}
    current = receipts.get(run_id)
    if current is None or current.get("environment") != environment:
        current = receipts[run_id] = {"environment": environment, "collector": collector, "check_date": check_date,
                                      "started_at": iso(checked_at), "finished_at": iso(max(finished, checked_at)),
                                      "sites": {}, "reported_status": None}
    current["trusted"] = bool(validity["trusted"])
    current["left_out"] = left_out
    for key_id in this_run_keys:
        current["sites"].setdefault(key_id, "pending")
    state_of = {"delivered": "delivered", "duplicate": "delivered", "unmapped": "skipped", "refused": "failed", "expired": "failed", "pending": "pending"}
    for index, item in enumerate(outcomes):
        if "key" not in item:                      # a row refused locally: in scope, not reported
            current["sites"][f"local:{item['site_name']}:{index}"] = "failed"
            continue
        for receipt in receipts.values():
            # Once read back, a site stays delivered: a failed re-send does not undo it.
            if receipt.get("environment") == environment and item["key"] in receipt["sites"] and receipt["sites"][item["key"]] != "delivered":
                receipt["sites"][item["key"]] = state_of[item["outcome"]]

    def tally(receipt: dict) -> dict:
        states = list(receipt["sites"].values())
        return {"delivered": states.count("delivered"), "open": states.count("pending") + states.count("failed"),
                "skipped": states.count("skipped") + int(receipt.get("left_out") or 0)}

    def status_of(receipt: dict, stopped_now: bool) -> str:
        if not receipt.get("trusted") or stopped_now:
            return "failed"
        return "partial" if tally(receipt)["open"] else "succeeded"

    def report_run(this_id: str, receipt: dict, stopped_now: bool) -> dict:
        numbers, state = tally(receipt), status_of(receipt, stopped_now)
        text = clip(f"{numbers['delivered'] + numbers['open'] + numbers['skipped']} site(s) seen, {numbers['delivered']} reported, "
                    f"{numbers['open']} not delivered, {numbers['skipped']} out of scope (not mapped or left out)."
                    + ("" if receipt.get("trusted") else " Collection not trustworthy" + (": " + validity["reason"] if receipt is current else "."))
                    + (f" Stopped: {stopped['class']}." if stopped_now and stopped else ""), 500)
        result = {"run_id": this_id, "status": state, "reported": False, "note": text}
        try:
            api.deadline = max(api.deadline, time.monotonic() + 30.0)   # a receipt gets its own short allowance
            answer = api.call("report_routine_run", {
                "routine_key": receipt["collector"], "run_id": this_id, "status": state,
                "started_at": receipt["started_at"], "finished_at": receipt["finished_at"],   # stable: a repeat never looks "later"
                "collection_ok": bool(receipt.get("trusted")) and not stopped_now,
                "items_processed": numbers["delivered"] + numbers["open"], "items_failed": numbers["open"],
                "items_skipped": numbers["skipped"], "note": text})
            result.update(reported=True, duplicate=answer.get("duplicate") is True, updated=answer.get("updated") is True)
            receipt["reported_status"] = state
        except Refused as refusal:
            rank = {"failed": 0, "skipped": 0, "partial": 1, "succeeded": 2}
            if refusal.code == "CONFLICT" and receipt.get("reported_status") and rank[state] < rank[receipt["reported_status"]]:
                # A worse repeat of a run already on record: the stored run is left alone.
                result.update(reported=True, kept_stored=True, stored_status=receipt["reported_status"])
            else:
                result.update(error=refusal.code, detail=refusal.message)
        except Transient as problem:
            result.update(error=problem.cls)
        except OutOfTime:
            result.update(error="OUT_OF_TIME")
        return result

    status = status_of(current, auth_or_env)
    routine = {"reported": False, "run_id": run_id, "status": status}
    earlier_runs: list[dict] = []
    if stopped is None or stopped["class"] in ("OUT_OF_TIME", "FORBIDDEN"):
        try:
            routine = report_run(run_id, current, auth_or_env)
            if not auth_or_env:
                for other_id, receipt in receipts.items():
                    if (receipt is not current and receipt.get("environment") == environment
                            and receipt.get("reported_status") != status_of(receipt, False)
                            and (receipt.get("reported_status") is None or status_of(receipt, False) != "failed")):
                        earlier_runs.append(report_run(other_id, receipt, False))
        except StopRun as stop:
            routine.setdefault("error", stop.cls)
            if stopped is None:
                stopped = {"class": stop.cls, "message": stop.message}
                auth_or_env = True
    else:
        routine["error"] = "NOT_SENT_AFTER_" + stopped["class"]
    write_json_atomic(receipts_path, {"note": "What each run has reported so far. No credentials are stored here.", "runs": receipts})
    numbers = tally(current)
    note = routine.get("note") or f"{numbers['delivered']} reported, {numbers['open']} not delivered, {numbers['skipped']} out of scope."

    if auth_or_env:
        exit_code = EXIT_AUTH_ENV
    elif not validity["trusted"]:
        exit_code = EXIT_UNTRUSTED
    elif counts["pending"] or counts["refused"] or counts["expired"] or stopped or not routine["reported"]:
        exit_code = EXIT_PARTIAL
    else:
        exit_code = EXIT_OK

    report = {
        "tool": "site-check-reporter", "version": VERSION, "run_id": run_id,
        "started_at": iso(started), "finished_at": iso(finished),
        "environment_expected": environment, "environment_confirmed": api.environment_confirmed,
        "collector": collector,
        "input": {"file": input_path.name, "sha256": input_hash, "checked_at": data.get("checked_at") if isinstance(data.get("checked_at"), str) else None,
                  "check_date": check_date, "rows_in_file": all_rows, "rows_read": len(rows), "site_count_field": data.get("site_count")},
        "run_validity": validity,
        "counts": counts,
        "sites": outcomes,
        "unmapped": [o for o in outcomes if o["outcome"] == "unmapped"],
        "expired": [o for o in outcomes if o["outcome"] == "expired"],
        "remarks": [{"site_name": s["site_name"], "remarks": s["remarks"], "evidence_pass": s["evidence_pass"], "verification": s["verification"]}
                    for s in sites if s["remarks"] or s["verification"] or s["evidence_pass"] != "first"],
        "routine_run": routine, "earlier_runs_updated": earlier_runs, "left_out": left_out, "stopped": stopped, "api_requests": api.requests, "exit_code": exit_code,
    }
    text = api.redact(json.dumps(report, indent=2, sort_keys=True))
    report = json.loads(text)
    write_json_atomic(state_dir / "last_run.json", report)
    stamp = finished.strftime("%Y%m%dT%H%M%SZ")
    write_json_atomic(state_dir / "runs" / f"{stamp}-{input_hash[:12]}-{os.getpid()}.json", report)

    say(f"site-check-reporter: {status.upper()} for {check_date} in environment {environment}"
        f" ({'confirmed' if api.environment_confirmed else 'NOT confirmed'}).")
    say("  " + api.redact(note))
    if stopped:
        say("  " + api.redact(stopped["message"]))
    for item in report["unmapped"]:
        say(f"  not mapped, out of scope: {item['site_name']} {item['domain']} ({item.get('reason')})")
    for item in earlier_runs:
        say(f"  earlier run {item['run_id']} is now {item['status']}" + ("" if item["reported"] else f" (not recorded: {item.get('error')})"))
    if not routine["reported"]:
        say(f"  routine run not recorded ({routine.get('error')}).")
    say(f"  report: {state_dir / 'last_run.json'}   exit code {exit_code}")
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
