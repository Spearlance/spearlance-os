"""Phase 4 access and behaviour tests for fulfillment-api and fulfillment-mcp
(Dev only, synthetic accounts and data).

Usage: python3 api_tests.py
Passwords are read from files named by FF_SECRETS / FF_SECRETS3; nothing secret
is printed or written to the results file. Records it creates stay in Dev as
synthetic records on the demo client (keywords and issues named "zz api test",
an opportunity keyed zz-api-test-*, and health records for the test run's day).
"""
import datetime, json, os, sys, time, urllib.request, urllib.error

SEC = os.environ.get("FF_SECRETS", "/tmp/claude-0/s/930297463529/scratchpad/sec")
SEC3 = os.environ.get("FF_SECRETS3", "/tmp/claude-0/s/930297463529/scratchpad/p3")
OUT = os.environ.get("FF_OUT", "/tmp/claude-0/s/930297463529/scratchpad/p4")
env = dict(l.replace("export ", "").strip().split("=", 1) for l in open(f"{SEC}/env.sh") if "=" in l)
URL = env["SB_URL"].strip('"'); ANON = env["SB_ANON"].strip('"')
assert "zlljsdaxsggkasvympku" in URL, "Dev only"
C2 = "00000000-0000-0000-0000-0000000000c2"   # Demo Construction Co
C3 = "00000000-0000-0000-0000-0000000000c3"   # Sunshine Dental
PAGE_C2 = "5eed0000-0000-4000-8000-0000000000a2"
SVC_C2 = "5eed0000-0000-4000-8000-0000000000b1"
ENTITY_C2 = "5eed0000-0000-4000-8000-0000000004e1"
SITE = "https://demo-construction.invalid/"
TODAY = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
YDAY = (datetime.datetime.now(datetime.timezone.utc).date() - datetime.timedelta(days=1)).isoformat()
RUN = time.strftime("%Y%m%d%H%M%S")

def http(path, body=None, token=None, method="POST", headers=None):
    h = {"Content-Type": "application/json", "apikey": ANON}
    if token: h["Authorization"] = f"Bearer {token}"
    if headers: h.update(headers)
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(URL + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            txt = r.read().decode(); status = r.status
    except urllib.error.HTTPError as e:
        txt = e.read().decode(); status = e.code
    try: return status, (json.loads(txt) if txt else None)
    except Exception: return status, txt

def login(email, path):
    s, d = http("/auth/v1/token?grant_type=password", {"email": email, "password": open(path).read().strip()})
    assert s == 200, f"login failed for {email}: {s}"
    return d["access_token"]

tok = {
    "fmm": login("zz-ff-fmm@fulfillment-test.invalid", f"{SEC}/pw_fmm"),
    "designer": login("zz-ff-designer@fulfillment-test.invalid", f"{SEC}/pw_wd"),
    "viktor": login("zz-ff-agent-viktor@fulfillment-test.invalid", f"{SEC3}/pw_agent_viktor"),
    "claude": login("zz-ff-agent-claude@fulfillment-test.invalid", f"{SEC3}/pw_agent_claude"),
    "chatgpt": login("zz-ff-agent-chatgpt@fulfillment-test.invalid", f"{SEC3}/pw_agent_chatgpt"),
}

results = []
def check(name, cond, detail=""):
    results.append({"check": name, "pass": bool(cond)})
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {str(detail)[:500]}"))

def api(op, inp=None, who="viktor"):
    body = {"operation": op}
    if inp is not None: body["input"] = inp
    return http("/functions/v1/fulfillment-api", body, tok.get(who) if who else None)
def code(d): return (d or {}).get("error", {}).get("code") if isinstance(d, dict) else None
def ok(s, d): return s == 200 and isinstance(d, dict) and d.get("ok") is True
_n = [0]
def mcp(method, params=None, who="viktor"):
    _n[0] += 1
    return http("/functions/v1/fulfillment-mcp", {"jsonrpc": "2.0", "id": _n[0], "method": method, "params": params or {}}, tok[who])
def tool(name, args, who="viktor"):
    s, d = mcp("tools/call", {"name": name, "arguments": args}, who)
    res = (d or {}).get("result") or {} if isinstance(d, dict) else {}
    return s, d, res.get("structuredContent"), res.get("isError")

# --------------------------------------------------------------------------
P = "seo workbook: "
s, d = api("get_seo_workbook", {"client_id": C2})
check(P + "an assigned agent reads the summary", ok(s, d) and d["data"]["counts"]["keywords"] >= 7 and d["data"]["counts"]["technical_issues_open"] >= 1, f"{s} {d}")
s, d = api("get_seo_workbook", {"client_id": C2, "section": "keywords", "limit": 200})
kws = d["data"]["keywords"] if ok(s, d) else []
by = {(k["keyword"], k["device"]): k for k in kws}
k1 = by.get(("roof replacement manchester nh", "desktop"))
k4 = by.get(("home addition contractor nh", "desktop"))
check(P + "keywords carry target pages and the latest measured position", bool(k1) and k1["latest_position"]["position"] == 6 and k1["previous_position"]["position"] == 9 and len(k1["target_pages"]) == 1, k1)
check(P + "a keyword never measured has a null position, not zero", bool(k4) and k4["latest_position"] is None, k4)
check(P + "desktop and mobile are separate keyword records", ("roof replacement manchester nh", "mobile") in by)
s, d = api("get_seo_workbook", {"client_id": C2, "section": "keywords", "limit": 2})
c1 = d["data"]["next_cursor"] if ok(s, d) else None
s2, d2 = api("get_seo_workbook", {"client_id": C2, "section": "keywords", "limit": 2, "cursor": c1})
check(P + "paging returns the next page without repeats", ok(s, d) and ok(s2, d2) and c1 and not ({k["id"] for k in d["data"]["keywords"]} & {k["id"] for k in d2["data"]["keywords"]}), f"{d} {d2}")
for sec, field in (("rankings", "rankings"), ("competitors", "competitors"), ("keyword_gaps", "keyword_gaps"), ("technical_issues", "technical_issues"), ("reports", "reports")):
    s, d = api("get_seo_workbook", {"client_id": C2, "section": sec})
    check(P + f"section {sec} reads", ok(s, d) and len(d["data"][field]) >= 1, f"{s} {str(d)[:300]}")
s, d = api("get_seo_workbook", {"client_id": C2, "section": "technical_issues", "search": "schema"})
it = d["data"]["technical_issues"] if ok(s, d) else []
check(P + "a site-wide issue is shown as site-wide with no address", len(it) == 1 and it[0]["sitewide"] is True and it[0]["affected_url"] is None, it)
s, d = api("get_seo_workbook", {"client_id": C2, "section": "competitors"})
check(P + "competitor rows do not carry internal notes fields", ok(s, d) and not any(k in d["data"]["competitors"][0] for k in ("strengths", "weaknesses", "pricing_strategy", "notes")), d)

kw = f"zz api test keyword {RUN}"
s, d = api("upsert_keyword", {"client_id": C2, "keyword": kw, "target_market": "Concord NH", "keyword_intent": "local", "target_page_ids": [PAGE_C2], "data_source": "api-test"})
check(P + "an agent adds a keyword", ok(s, d) and d["data"]["created"] is True and d["data"]["keyword"]["verification_status"] == "needs_review" and d["data"]["target_pages"][0]["relation_state"] == "proposed", f"{s} {d}")
kid = d["data"]["keyword"]["id"] if ok(s, d) else None
s, d = api("upsert_keyword", {"client_id": C2, "keyword": "  " + kw.upper() + " ", "target_market": "concord nh", "status": "candidate"})
check(P + "the same keyword again (other case and spacing) updates the same record", ok(s, d) and d["data"]["created"] is False and d["data"]["keyword"]["id"] == kid and d["data"]["keyword"]["status"] == "candidate", f"{s} {d}")
s, d = api("upsert_keyword", {"client_id": C2, "keyword": kw, "target_market": "concord nh", "verification_status": "verified"})
check(P + "an agent cannot mark a keyword verified", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("upsert_keyword", {"client_id": C2, "keyword": kw, "target_market": "concord nh", "verification_status": "verified", "target_page_ids": [PAGE_C2]}, "fmm")
check(P + "the account manager verifies it and confirms the target page", ok(s, d) and d["data"]["keyword"]["verification_status"] == "verified" and d["data"]["target_pages"][0]["relation_state"] == "verified", f"{s} {d}")
s, d = api("upsert_keyword", {"client_id": C2, "keyword": kw, "target_page_ids": ["5eed0000-0000-4000-8000-0000000000f1"]})
check(P + "a target page that is not this client's is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("upsert_keyword", {"client_id": C2, "keyword": kw, "device": "tablet"})
check(P + "an unknown device is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("upsert_keyword", {"client_id": C2, "keyword": kw, "table": "clients"})
check(P + "an unexpected field is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("upsert_keyword", {"client_id": C2, "keyword": kw}, "chatgpt")
check(P + "an agent of another client cannot write", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("get_seo_workbook", {"client_id": C2}, "chatgpt")
check(P + "an agent of another client cannot read", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("get_seo_workbook", {"client_id": C3}, "chatgpt")
check(P + "a client without the SEO module answers MODULE_DISABLED", s == 403 and code(d) == "MODULE_DISABLED", f"{s} {d}")
s, d = api("upsert_keyword", {"client_id": C3, "keyword": kw}, "chatgpt")
check(P + "writes are refused without the module too", s == 403 and code(d) == "MODULE_DISABLED", f"{s} {d}")
s, d = api("get_seo_workbook", {"client_id": C2}, "designer")
check(P + "a web designer is refused", s == 403, f"{s} {d}")
s, d = api("get_seo_workbook", {"client_id": C2}, None)
check(P + "no token is refused", s == 401, f"{s} {d}")

url = f"https://demo-construction.invalid/roof-replacement"
s, d = api("upsert_technical_issue", {"client_id": C2, "issue_type": "zz_api_test_issue", "affected_url": url.replace("demo-construction", "DEMO-Construction") + "/", "seo_severity": "low", "data_source": "api-test"})
check(P + "an agent records an issue; the address is normalized and linked to its page", ok(s, d) and d["data"]["issue"]["affected_url"] == url and PAGE_C2 in d["data"]["page_ids"], f"{s} {d}")
iid = d["data"]["issue"]["id"] if ok(s, d) else None
s, d = api("upsert_technical_issue", {"client_id": C2, "issue_type": "zz_api_test_issue", "affected_url": url, "issue_state": "resolved"})
check(P + "resolving updates the same issue", ok(s, d) and d["data"]["issue"]["id"] == iid and d["data"]["issue"]["resolved_on"], f"{s} {d}")
s, d = api("upsert_technical_issue", {"client_id": C2, "issue_type": "zz_api_test_issue", "affected_url": url, "issue_state": "open"})
check(P + "reporting it open again marks it regressed", ok(s, d) and d["data"]["issue"]["issue_state"] == "regressed", f"{s} {d}")
s, d = api("upsert_technical_issue", {"client_id": C2, "issue_type": "Bad Type"})
check(P + "a malformed issue type is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")

# --------------------------------------------------------------------------
P = "authority map: "
s, d = api("get_authority_map", {"client_id": C2})
g = d["data"] if ok(s, d) else {"nodes": [], "edges": []}
kinds = {n["kind"] for n in g["nodes"]}
check(P + "the graph is centred on the business entity", ok(s, d) and g["root_id"] == ENTITY_C2, f"{s} {str(d)[:300]}")
check(P + "the graph holds every kind of record", {"entity", "profile", "membership", "credential", "citation", "maps_listing", "media_feature", "project", "opportunity"} <= kinds, kinds)
check(P + "every node and edge has a state", all(n["state"] in ("verified", "unverified", "proposed") for n in g["nodes"]) and all(e["state"] in ("verified", "unverified", "proposed") for e in g["edges"]))
opp_nodes = [n for n in g["nodes"] if n["kind"] == "opportunity"]
check(P + "opportunities are always proposals, and a won one is no longer shown as one", len(opp_nodes) >= 3 and all(n["state"] == "proposed" for n in opp_nodes) and not any("Supplier partner" in n["label"] for n in opp_nodes), opp_nodes)
ids = {n["id"] for n in g["nodes"]}
check(P + "every edge joins two nodes that are in the graph", all(e["source"] in ids and e["target"] in ids for e in g["edges"]), [e for e in g["edges"] if e["source"] not in ids or e["target"] not in ids][:3])
check(P + "a competitor's maps listing is not drawn as the client's", not any(n["kind"] == "maps_listing" and "Granite" in n["label"] for n in g["nodes"]) and g["totals"]["competitor_listings"] >= 1, g.get("totals"))
check(P + "totals count backlinks and reviews", g["totals"]["backlinks"] >= 3 and g["totals"]["reviews"] >= 4 and g["totals"]["referring_domains"] >= 3, g.get("totals"))
for rt in ("entities", "profiles", "memberships", "credentials", "citations", "maps_listings", "media_features", "projects", "reviews", "backlinks", "baselines", "opportunities"):
    s, d = api("list_authority_records", {"client_id": C2, "record_type": rt})
    check(P + f"table {rt} reads", ok(s, d) and len(d["data"]["records"]) >= 1, f"{s} {str(d)[:300]}")
s, d = api("list_authority_records", {"client_id": C2, "record_type": "clients"})
check(P + "an unknown record type is refused (no free table name)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("list_authority_records", {"client_id": C2, "record_type": "backlinks", "search": "cheap"})
check(P + "search narrows a table", ok(s, d) and len(d["data"]["records"]) == 1 and d["data"]["records"][0]["link_quality"] == "toxic", f"{s} {d}")

okey = f"zz-api-test-opp-{RUN}"
s, d = api("upsert_authority_opportunity", {"client_id": C2, "record_key": okey, "opportunity_type": "backlink", "title": "ZZ api test: supplier directory link", "opportunity_target": "https://supplier.invalid/Partners/", "entity_id": ENTITY_C2, "service_ids": [SVC_C2], "data_source": "api-test"})
check(P + "an agent proposes an opportunity", ok(s, d) and d["data"]["created"] is True and d["data"]["opportunity"]["opportunity_stage"] == "proposed" and d["data"]["opportunity"]["opportunity_target"] == "https://supplier.invalid/Partners", f"{s} {d}")
s, d = api("upsert_authority_opportunity", {"client_id": C2, "record_key": okey, "opportunity_type": "backlink", "title": "ZZ api test: supplier directory link", "opportunity_stage": "in_progress"})
check(P + "the same key again updates it and keeps its service links", ok(s, d) and d["data"]["created"] is False and d["data"]["opportunity"]["opportunity_stage"] == "in_progress" and d["data"]["service_ids"] == [SVC_C2], f"{s} {d}")
for stage in ("approved", "won"):
    s, d = api("upsert_authority_opportunity", {"client_id": C2, "record_key": okey, "opportunity_type": "backlink", "title": "ZZ api test", "opportunity_stage": stage})
    check(P + f"an agent cannot set stage {stage}", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("upsert_authority_opportunity", {"client_id": C2, "record_key": okey, "opportunity_type": "backlink", "title": "ZZ api test: supplier directory link", "opportunity_stage": "approved"}, "fmm")
check(P + "the account manager approves it", ok(s, d) and d["data"]["opportunity"]["opportunity_stage"] == "approved", f"{s} {d}")
s, d = api("upsert_authority_entity", {"client_id": C2, "entity_type": "business", "name": "ZZ Second Business", "is_primary": True})
check(P + "a second primary business is refused", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
s, d = api("upsert_authority_entity", {"client_id": C2, "entity_type": "expert", "name": "ZZ Api Test Expert", "role_title": "Estimator", "data_source": "api-test"})
check(P + "an agent adds an expert, unverified", ok(s, d) and d["data"]["entity"]["verification_status"] == "needs_review", f"{s} {d}")
eid = d["data"]["entity"]["id"] if ok(s, d) else None
s, d = api("upsert_authority_profile", {"client_id": C2, "entity_id": eid, "platform_name": "LinkedIn", "profile_url": "https://linkedin.invalid/in/zz-api-test/", "profile_type": "professional"})
check(P + "an agent adds a profile to that expert", ok(s, d) and d["data"]["profile"]["profile_url"] == "https://linkedin.invalid/in/zz-api-test", f"{s} {d}")
s, d = api("upsert_authority_profile", {"client_id": C2, "entity_id": "5eed0000-0000-4000-8000-00000000ffff", "platform_name": "X", "profile_url": "https://x.invalid/zz"})
check(P + "a profile for an entity that is not this client's is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("upsert_authority_profile", {"client_id": C2, "entity_id": eid, "platform_name": "X", "profile_url": "javascript:alert(1)"})
check(P + "a non-http profile address is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("get_authority_map", {"client_id": C2}, "chatgpt")
check(P + "an agent of another client cannot read the map", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("get_authority_map", {"client_id": C3}, "chatgpt")
check(P + "a client without the Authority module answers MODULE_DISABLED", s == 403 and code(d) == "MODULE_DISABLED", f"{s} {d}")

# --------------------------------------------------------------------------
P = "website: "
s, d = api("get_website_overview", {"client_id": C2})
o = d["data"] if ok(s, d) else {}
check(P + "an agent reads the overview", ok(s, d) and len(o["domains"]) == 2 and o["page_count"] >= 8 and any(h["site_url"] == "https://demo-construction.invalid/" for h in o["latest_health"]), f"{s} {str(d)[:300]}")
check(P + "tools are listed without credentials, notes or cost", ok(s, d) and len(o["tools"]) >= 2 and not any(k in t for t in o["tools"] for k in ("credentials_notes", "cost_per_month", "tool_permissions")), o.get("tools"))
check(P + "an agent is not shown client contacts", ok(s, d) and o["contacts"] is None, o.get("contacts"))
s, d = api("get_website_overview", {"client_id": C2}, "fmm")
check(P + "the account manager is shown client contacts", ok(s, d) and len(d["data"]["contacts"]) == 2, f"{s} {str(d)[:300]}")
s, d = api("get_website_health", {"client_id": C2, "limit": 100})
rows = d["data"]["health_checks"] if ok(s, d) else []
keyset = {(r["site_url"], r["check_date"]) for r in rows}
check(P + "the health log has one record per site per day", ok(s, d) and len(rows) >= 14 and len(keyset) == len(rows), len(rows))
dec4 = next((r for r in rows if r["check_date"] == "2026-12-04"), None)
nov30 = next((r for r in rows if r["check_date"] == "2026-11-30"), None)
check(P + "a failed day reads fail with its finding", bool(dec4) and dec4["overall_status"] == "fail" and dec4["findings"][0]["check"] == "reachability", dec4)
check(P + "untested checks read unknown, and the day counts only what was tested", bool(nov30) and nov30["sitemap"] == "unknown" and nov30["indexability"] == "unknown" and nov30["checks_tested"] == 3 and nov30["overall_status"] == "pass", nov30)
s, d = api("get_website_health", {"client_id": C2, "overall_status": "fail"})
check(P + "the log can be filtered by result", ok(s, d) and len(d["data"]["health_checks"]) >= 1 and all(r["overall_status"] == "fail" for r in d["data"]["health_checks"]), f"{s} {str(d)[:200]}")

site2 = f"https://zz-api-test-{RUN}.invalid/"
body = {"client_id": C2, "site_url": site2[:-1], "check_date": TODAY, "collector": "duda-daily-monitor",
        "probe": {"http_status": 200, "response_time_ms": 310, "tls_valid": True, "tls_expires_on": (datetime.date.fromisoformat(TODAY) + datetime.timedelta(days=5)).isoformat(),
                  "domain_expires_on": (datetime.date.fromisoformat(TODAY) + datetime.timedelta(days=200)).isoformat()}}
s, d = api("record_health_check", body)
h = d["data"]["health_check"] if ok(s, d) else {}
check(P + "an agent reports measurements; results are worked out by rule", ok(s, d) and d["data"]["created"] is True and h["reachability"] == "pass" and h["tls"] == "warn" and h["domain_expiry"] == "pass" and h["overall_status"] == "warn" and d["data"]["needs_attention"] is True, f"{s} {d}")
check(P + "checks that were not measured stay unknown", ok(s, d) and all(h[c] == "unknown" for c in ("https_redirect", "robots_txt", "sitemap", "homepage_content", "indexability")) and h["checks_tested"] == 3, h)
check(P + "the site is stored as a normalized root", ok(s, d) and h["site_url"] == site2, h)
s, d = api("record_health_check", {"client_id": C2, "site_url": site2, "check_date": TODAY, "collector": "duda-daily-monitor", "probe": {"sitemap_status": 404}, "checks": {"reachability": "fail", "indexability": "pass"}})
h = d["data"]["health_check"] if ok(s, d) else {}
check(P + "a second report the same day updates the same record", ok(s, d) and d["data"]["created"] is False and h["reports"] == 2, f"{s} {d}")
check(P + "new results are added and tested results are not erased", ok(s, d) and h["sitemap"] == "warn" and h["tls"] == "warn" and h["indexability"] == "pass", h)
check(P + "a stated result cannot overwrite what was measured earlier that day... only measurements or a later test can", ok(s, d) and h["reachability"] == "fail", h)
s, d = api("record_health_check", {"client_id": C2, "site_url": site2, "check_date": TODAY, "collector": "duda-daily-monitor", "probe": {"http_status": 200}, "checks": {"reachability": "fail"}})
check(P + "when a measurement and a stated result disagree, the measurement wins", ok(s, d) and d["data"]["health_check"]["reachability"] == "pass", f"{s} {d}")
s, d = api("record_health_check", {"client_id": C2, "site_url": site2, "check_date": YDAY, "collector": "duda-daily-monitor"})
check(P + "a day with nothing measured is unknown, not a pass", ok(s, d) and d["data"]["health_check"]["overall_status"] == "unknown" and d["data"]["needs_attention"] is False, f"{s} {d}")
s, d = api("record_health_check", {"client_id": C2, "site_url": site2 + "contact", "check_date": TODAY, "collector": "duda-daily-monitor"})
check(P + "a page address is refused as a site", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("record_health_check", {"client_id": C2, "site_url": site2, "check_date": "2026-02-31", "collector": "duda-daily-monitor"})
check(P + "an impossible date is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("record_health_check", {"client_id": C2, "site_url": site2, "check_date": "2026-01-01", "collector": "duda-daily-monitor"})
check(P + "a date older than a week is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("record_health_check", {"client_id": C2, "site_url": site2, "check_date": TODAY, "collector": "duda-daily-monitor", "probe": {"uptime": 99}})
check(P + "an unknown measurement field is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("record_health_check", {"client_id": C2, "site_url": site2, "check_date": TODAY, "collector": "duda-daily-monitor"}, "chatgpt")
check(P + "an agent of another client cannot report health", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("get_website_health", {"client_id": C3}, "chatgpt")
check(P + "a client without the Website module answers MODULE_DISABLED", s == 403 and code(d) == "MODULE_DISABLED", f"{s} {d}")

# --------------------------------------------------------------------------
P = "routines: "
s, d = api("list_routines")
rs = {r["routine_key"]: r for r in d["data"]["routines"]} if ok(s, d) else {}
check(P + "an agent reads the register", ok(s, d) and "duda-daily-monitor" in rs and rs["website-health-daily"]["state"] == "proposed", f"{s} {str(d)[:200]}")
s, d = api("report_routine_run", {"routine_key": "duda-daily-monitor", "succeeded": True, "note": f"zz api test {RUN}"})
check(P + "an active routine can report a run and its state is unchanged", ok(s, d) and d["data"]["routine"]["routine_run_status"] == "ok" and d["data"]["routine"]["state"] == "active", f"{s} {d}")
s, d = api("report_routine_run", {"routine_key": "website-health-daily", "succeeded": True})
check(P + "a routine that is only proposed cannot report a run", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
s, d = api("report_routine_run", {"routine_key": "zz-no-such-routine", "succeeded": True})
check(P + "an unregistered routine is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("report_routine_run", {"routine_key": "duda-daily-monitor", "succeeded": True, "state": "active"})
check(P + "there is no field to change a routine's state", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("list_routines", {}, "designer")
check(P + "a web designer is refused", s == 403, f"{s} {d}")

# --------------------------------------------------------------------------
P = "tasks: "
s, d = api("create_client_task", {"client_id": C2, "module_key": "seo", "title": "ZZ test: fix regressed issue", "acceptance_criteria": "Issue no longer reported.", "dedupe_key": f"zz-api-p4-{RUN}-1", "source_type": "technical_seo_issue", "source_id": iid})
check(P + "a task can point at a technical issue... if the module has a ClickUp list", (ok(s, d) and d["data"]["task"]["source_type"] == "technical_seo_issue") or code(d) == "MAPPING_MISSING", f"{s} {d}")
seo_task_note = "created" if ok(s, d) else code(d)
s, d = api("create_client_task", {"client_id": C2, "module_key": "website", "title": "ZZ test: look at failed health day", "acceptance_criteria": "Cause written down.", "dedupe_key": f"zz-api-p4-{RUN}-2", "source_type": "website_health_check", "source_id": dec4["id"] if dec4 else C2})
check(P + "a task can point at a health record", ok(s, d) and d["data"]["task"]["source_type"] == "website_health_check" and d["data"]["task"]["sync_state"] == "pending", f"{s} {d}")
s, d = api("create_client_task", {"client_id": C2, "module_key": "website", "title": "ZZ test", "acceptance_criteria": "x", "dedupe_key": f"zz-api-p4-{RUN}-3", "source_type": "keyword", "source_id": "5eed0000-0000-4000-8000-00000000ffff"})
check(P + "a task cannot point at a record that is not this client's", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")

# --------------------------------------------------------------------------
P = "mcp: "
s, d = mcp("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "p4-test", "version": "0"}})
check(P + "initialize answers with the new version", s == 200 and d["result"]["serverInfo"]["version"] == "0.4.0", f"{s} {d}")
s, d = mcp("tools/list")
tools = {t["name"]: t for t in d["result"]["tools"]} if s == 200 else {}
expected = {"list_clients", "get_client_context", "list_website_pages", "list_buyer_questions", "get_client_tasks", "create_client_task", "record_execution", "submit_for_qa", "record_qa_result", "request_approval", "check_approval", "get_run_status",
            "get_seo_workbook", "upsert_keyword", "upsert_technical_issue", "get_authority_map", "list_authority_records", "upsert_authority_entity", "upsert_authority_profile", "upsert_authority_opportunity",
            "get_website_overview", "get_website_health", "record_health_check", "list_routines", "report_routine_run"}
check(P + "exactly the 25 expected tools are offered", set(tools) == expected, sorted(set(tools) ^ expected))
bad = [n for n in tools if any(w in n for w in ("sql", "query", "update_record", "delete", "approve", "decide", "execute", "publish"))]
check(P + "no SQL, generic update, delete, approve or publish tool exists", not bad, bad)
check(P + "every tool refuses unknown fields and marks itself non-destructive", all(t["inputSchema"].get("additionalProperties") is False and t["annotations"]["destructiveHint"] is False for t in tools.values()))
check(P + "read tools are marked read-only and write tools are not", all(tools[n]["annotations"]["readOnlyHint"] for n in ("get_seo_workbook", "get_authority_map", "list_authority_records", "get_website_overview", "get_website_health", "list_routines"))
      and not any(tools[n]["annotations"]["readOnlyHint"] for n in ("upsert_keyword", "upsert_technical_issue", "upsert_authority_entity", "upsert_authority_profile", "upsert_authority_opportunity", "record_health_check", "report_routine_run")))
s, d, sc, err = tool("get_authority_map", {"client_id": C2}, "claude")
check(P + "a second agent reads the map through MCP", s == 200 and not err and sc and sc.get("root_id") == ENTITY_C2, f"{s} {str(d)[:300]}")
s, d, sc, err = tool("get_website_health", {"client_id": C2, "limit": 3}, "claude")
check(P + "the health log reads through MCP", s == 200 and not err and sc and len(sc["health_checks"]) == 3, f"{s} {str(d)[:300]}")
s, d, sc, err = tool("upsert_keyword", {"client_id": C2, "keyword": kw, "target_market": "concord nh", "status": "tracked"}, "claude")
check(P + "a write through MCP updates the same record the API created", s == 200 and not err and sc and sc["keyword"]["id"] == kid and sc["created"] is False, f"{s} {str(d)[:300]}")
s, d, sc, err = tool("get_seo_workbook", {"client_id": C2}, "chatgpt")
check(P + "another client's agent gets a structured FORBIDDEN through MCP", s == 200 and err is True and "FORBIDDEN" in json.dumps(d), f"{s} {str(d)[:300]}")
s, d, sc, err = tool("upsert_authority_opportunity", {"client_id": C2, "record_key": okey, "opportunity_type": "backlink", "title": "ZZ", "opportunity_stage": "won"}, "claude")
check(P + "an agent cannot mark an opportunity won through MCP either", s == 200 and err is True and "FORBIDDEN" in json.dumps(d), f"{s} {str(d)[:300]}")

P = "phase 2 and 3 unchanged: "
s, d = api("list_buyer_questions", {"client_id": C2, "limit": 5})
check(P + "buyer questions still read", ok(s, d) and len(d["data"]["questions"]) >= 1, f"{s} {str(d)[:200]}")
s, d = api("get_client_tasks", {"client_id": C2})
check(P + "tasks still read", ok(s, d) and len(d["data"]["tasks"]) >= 6, f"{s} {str(d)[:200]}")
s, d = api("list_clients", None, "chatgpt")
check(P + "each agent still sees only its own client", ok(s, d) and [c["name"] for c in d["data"]["clients"]] == ["Sunshine Dental"], f"{s} {d}")

passed = sum(1 for r in results if r["pass"])
print(f"\n{passed}/{len(results)} passed   (seo task with source: {seo_task_note})")
os.makedirs(OUT, exist_ok=True)
json.dump({"run": RUN, "environment": "dev zlljsdaxsggkasvympku", "passed": passed, "total": len(results), "seo_task_with_source": seo_task_note, "results": results},
          open(f"{OUT}/api-results.json", "w"), indent=1)
sys.exit(0 if passed == len(results) else 1)
