"""Phase 2 access tests for fulfillment-api and fulfillment-mcp (Dev only).

Usage: python3 api_tests.py [api|mcp|all] [normal|aeo_paused]
Passwords are read from files in the directory named by FF_SECRETS; nothing
secret is printed or written to the results file.
"""
import json, os, sys, time, urllib.request, urllib.error

SEC = os.environ.get("FF_SECRETS", "/tmp/claude-0/s/930297463529/scratchpad/sec")
env = dict(l.replace("export ", "").strip().split("=", 1) for l in open(f"{SEC}/env.sh") if "=" in l)
URL = env["SB_URL"].strip('"'); ANON = env["SB_ANON"].strip('"')
assert "zlljsdaxsggkasvympku" in URL, "Dev only"
C2 = "00000000-0000-0000-0000-0000000000c2"   # Demo Construction Co (AEO active, FMM assigned)
C3 = "00000000-0000-0000-0000-0000000000c3"   # Sunshine Dental (AEO not granted, FMM not assigned)
ROOF_PAGE = "5eed0000-0000-4000-8000-0000000000a2"
ROOF_SVC = "5eed0000-0000-4000-8000-0000000000b1"
CONCORD = "5eed0000-0000-4000-8000-0000000000c1"
WHICH = sys.argv[1] if len(sys.argv) > 1 else "all"
MODE = sys.argv[2] if len(sys.argv) > 2 else "normal"

def http(path, body=None, token=None, method="POST", raw=None):
    headers = {"Content-Type": "application/json", "apikey": ANON}
    if token: headers["Authorization"] = f"Bearer {token}"
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(URL + path, data=data, headers=headers, method=method)
    t = time.time()
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            txt = r.read().decode(); status = r.status
    except urllib.error.HTTPError as e:
        txt = e.read().decode(); status = e.code
    ms = int((time.time() - t) * 1000)
    try: return status, json.loads(txt) if txt else None, ms
    except Exception: return status, txt, ms

def login(email, pwfile):
    s, d, _ = http("/auth/v1/token?grant_type=password", {"email": email, "password": open(f"{SEC}/{pwfile}").read().strip()})
    assert s == 200, f"login failed for {email}: {s}"
    return d["access_token"]

tok = {
    "fmm": login("zz-ff-fmm@fulfillment-test.invalid", "pw_fmm"),
    "designer": login("zz-ff-designer@fulfillment-test.invalid", "pw_wd"),
    "admin": login("zz-ff-admin@fulfillment-test.invalid", "pw_admin2"),
    "client": login("zz-ff-client@fulfillment-test.invalid", "pw_admin2"),
}
results = []
def check(name, cond, detail=""):
    results.append({"check": name, "pass": bool(cond), "detail": detail})
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {detail}"))

def api(op, inp=None, who="fmm", **kw):
    body = {"operation": op}
    if inp is not None: body["input"] = inp
    return http("/functions/v1/fulfillment-api", body, tok.get(who) if who else None, **kw)
def code(d): return (d or {}).get("error", {}).get("code") if isinstance(d, dict) else None
def leaks(d): 
    t = json.dumps(d)
    return any(x in t for x in ("dental", "Dental", "Sunshine", C3, "5eed0000-0000-4000-8000-0000000000f1"))

def run_api():
    P = "api: "
    # --- unauthenticated ---
    s, d, _ = http("/functions/v1/fulfillment-api", {"operation": "list_clients"})
    check(P + "no token is refused (401)", s == 401, f"{s} {d}")
    s, d, _ = http("/functions/v1/fulfillment-api", {"operation": "list_clients"}, ANON)
    check(P + "public (anon) key as token is refused (401)", s == 401 and code(d) in ("UNAUTHENTICATED", None), f"{s} {d}")
    s, d, _ = http("/functions/v1/fulfillment-api", {"operation": "list_clients"}, tok["fmm"][:-6] + "AAAAAA")
    check(P + "tampered token is refused (401)", s == 401, f"{s} {d}")
    # --- wrong role ---
    for who in ("designer", "client"):
        for op, inp in (("list_clients", None), ("get_client_context", {"client_id": C2}), ("list_buyer_questions", {"client_id": C2}), ("list_website_pages", {"client_id": C2})):
            s, d, _ = api(op, inp, who)
            check(P + f"{who} (assigned to the client) is refused on {op}", s == 403 and code(d) == "FORBIDDEN" and "data" not in d, f"{s} {d}")
    # --- FMM: own client ---
    s, d, _ = api("list_clients")
    names = [c["name"] for c in d.get("data", {}).get("clients", [])] if s == 200 else []
    check(P + "fmm list_clients returns only the assigned client", s == 200 and names == ["Demo Construction Co"], f"{s} {names}")
    check(P + "response names the Dev environment", d.get("meta", {}).get("environment") == "zlljsdaxsggkasvympku", str(d.get("meta")))
    s, d, _ = api("get_client_context", {"client_id": C2})
    ctx = d.get("data", {}) if s == 200 else {}
    mods = {m["module_key"]: m for m in ctx.get("modules", [])}
    if MODE == "normal":
        check(P + "fmm context: website, seo, aeo active; authority paused and not active; ads not available",
              s == 200 and mods.get("aeo", {}).get("active") and mods.get("seo", {}).get("active") and mods.get("website", {}).get("active")
              and mods.get("authority", {}).get("state") == "paused" and not mods.get("authority", {}).get("active")
              and not mods.get("google_ads", {}).get("available"), f"{s} {mods}")
        cov = ctx.get("counts", {}).get("buyer_questions_by_coverage") or {}
        check(P + "context counts separate unknown (5) from unanswered (3)", cov.get("unknown") == 5 and cov.get("unanswered") == 3 and cov.get("total") == 16, str(cov))
        check(P + "context lists 4 services, 3 service areas, 8 pages", len(ctx.get("services", [])) == 4 and len(ctx.get("service_areas", [])) == 3 and ctx.get("counts", {}).get("website_pages") == 8, str(ctx.get("counts")))
        s, d, ms = api("list_buyer_questions", {"client_id": C2})
        qs = d.get("data", {}).get("questions", []) if s == 200 else []
        check(P + "fmm list_buyer_questions returns 16 questions and 5 stages", s == 200 and len(qs) == 16 and len(d["data"]["stages"]) == 5, f"{s} {len(qs)}")
        check(P + "no other client's data in the response", not leaks(d))
        unk = [q for q in qs if q["coverage_state"] == "unknown"]; gap = [q for q in qs if q["coverage_state"] == "unanswered"]
        check(P + "unknown questions are not evaluated and not flagged as gaps", len(unk) == 5 and all(not q["evaluated"] and not q["confirmed_gap"] for q in unk))
        check(P + "unanswered questions are evaluated and flagged as confirmed gaps", len(gap) == 3 and all(q["evaluated"] and q["confirmed_gap"] for q in gap))
        cost = next(q for q in qs if q["question_text"].startswith("How much does a roof replacement cost"))
        check(P + "current state uses the latest evaluation (adequate, 4), not the older unanswered one", cost["coverage_state"] == "adequate" and cost["answer_score"] == 4 and cost["strongest_evidence_type"] == "heard" and cost["evidence_count"] == 2, str(cost)[:300])
        for flt, n in (({"coverage_state": "unknown"}, 5), ({"coverage_state": "unanswered"}, 3), ({"stage_key": "unstaged"}, 2), ({"stage_key": "purchase_decision"}, 3),
                       ({"evidence_type": "heard"}, 7), ({"service_id": ROOF_SVC}, 9), ({"service_area_id": CONCORD}, 3), ({"page_id": ROOF_PAGE}, 4),
                       ({"search": "roof"}, 9), ({"search": "100%_x"}, 0), ({"service_id": ROOF_SVC, "page_id": ROOF_PAGE, "coverage_state": "adequate"}, 3)):
            s, d, _ = api("list_buyer_questions", {"client_id": C2, **flt})
            got = len(d.get("data", {}).get("questions", [])) if s == 200 else -1
            check(P + f"filter {json.dumps(flt)} -> {n}", got == n, f"{s} got {got}")
        s, d, _ = api("list_buyer_questions", {"client_id": C2, "limit": 5})
        c1 = d["data"]["next_cursor"]; ids1 = [q["id"] for q in d["data"]["questions"]]
        s, d, _ = api("list_buyer_questions", {"client_id": C2, "limit": 5, "cursor": c1})
        ids2 = [q["id"] for q in d["data"]["questions"]]
        check(P + "paging: 5 then the next 5, no overlap", len(ids1) == 5 and len(ids2) == 5 and not set(ids1) & set(ids2) and c1 == "5")
        # one record, many views
        s, d, _ = api("list_website_pages", {"client_id": C2})
        pages = d.get("data", {}).get("pages", []) if s == 200 else []
        roof = [p for p in pages if p["id"] == ROOF_PAGE]
        check(P + "list_website_pages returns 8 pages; the roof page appears once", s == 200 and len(pages) == 8 and len(roof) == 1, f"{s} {len(pages)}")
        check(P + "the one roof page carries its service, its market and 4 buyer questions", roof and len(roof[0]["services"]) == 1 and len(roof[0]["service_areas"]) == 1 and len(roof[0]["buyer_questions"]) == 4, str(roof)[:300])
        check(P + "no other client's data in the pages response", not leaks(d))
        for flt, n in (({"service_id": ROOF_SVC}, 3), ({"service_area_id": CONCORD}, 2), ({"page_type": "service"}, 3), ({"search": "roof"}, 3), ({"service_id": ROOF_SVC, "service_area_id": CONCORD}, 1)):
            s, d, _ = api("list_website_pages", {"client_id": C2, **flt})
            got = len(d.get("data", {}).get("pages", [])) if s == 200 else -1
            check(P + f"pages filter {json.dumps(flt)} -> {n}", got == n, f"{s} got {got}")
    else:
        check(P + "AEO paused: context shows aeo not active and reports no question counts", s == 200 and not mods["aeo"]["active"] and mods["aeo"]["state"] == "paused" and ctx["counts"]["buyer_questions_by_coverage"] is None, f"{s} {mods.get('aeo')} {ctx.get('counts')}")
        s, d, _ = api("list_buyer_questions", {"client_id": C2})
        check(P + "AEO paused: fmm list_buyer_questions -> MODULE_DISABLED, no data", s == 403 and code(d) == "MODULE_DISABLED" and "data" not in d, f"{s} {d}")
        s, d, _ = api("list_website_pages", {"client_id": C2})
        pages = d.get("data", {}).get("pages", []) if s == 200 else []
        check(P + "AEO paused: pages still listed (SEO active) but buyer question links withheld", s == 200 and len(pages) == 8 and all(p["buyer_questions"] is None for p in pages), f"{s}")
    # --- cross-client ---
    for op in ("get_client_context", "list_buyer_questions", "list_website_pages"):
        s, d, _ = api(op, {"client_id": C3})
        check(P + f"fmm asking for another client on {op} -> FORBIDDEN, no data", s == 403 and code(d) == "FORBIDDEN" and "data" not in d and not leaks(d.get("error", {}).get("message", "")), f"{s} {d}")
    s, d, _ = api("get_client_context", {"client_id": "11111111-1111-4111-8111-111111111111"})
    s2, d2, _ = api("get_client_context", {"client_id": C3})
    check(P + "a client that does not exist gets the same answer as one that is not yours", s == s2 == 403 and d["error"]["message"] == d2["error"]["message"])
    s, d, _ = api("list_buyer_questions", {"client_id": C2, "page_id": "5eed0000-0000-4000-8000-0000000000f1"})
    check(P + "filtering by another client's record id returns nothing", s in (200, 403) and (s == 403 or len(d["data"]["questions"]) == 0), f"{s}")
    # --- disabled module (admin can see Sunshine Dental, which has no AEO, website or SEO module) ---
    s, d, _ = api("get_client_context", {"client_id": C3}, "admin")
    m3 = {m["module_key"]: m for m in d.get("data", {}).get("modules", [])} if s == 200 else {}
    check(P + "admin context for Sunshine Dental: ai_visibility active, aeo not, question counts withheld", s == 200 and m3["ai_visibility"]["active"] and not m3["aeo"]["active"] and d["data"]["counts"]["buyer_questions_by_coverage"] is None, f"{s} {m3}")
    s, d, _ = api("list_buyer_questions", {"client_id": C3}, "admin")
    check(P + "admin list_buyer_questions for a client without AEO -> MODULE_DISABLED, no data (a question row exists)", s == 403 and code(d) == "MODULE_DISABLED" and "data" not in d and not leaks(d), f"{s} {d}")
    s, d, _ = api("list_website_pages", {"client_id": C3}, "admin")
    check(P + "admin list_website_pages for a client without Website/SEO/AEO -> MODULE_DISABLED", s == 403 and code(d) == "MODULE_DISABLED", f"{s} {d}")
    s, d, _ = api("list_clients", None, "admin")
    check(P + "admin list_clients returns every client", s == 200 and len(d["data"]["clients"]) >= 5, f"{s}")
    # --- input handling: no generic access ---
    bad = [("unknown operation", {"operation": "update_record", "input": {"table": "clients"}}, 404, "UNKNOWN_OPERATION"),
           ("raw SQL style operation", {"operation": "sql", "input": {"query": "select 1"}}, 404, "UNKNOWN_OPERATION"),
           ("prototype name as operation", {"operation": "constructor"}, 404, "UNKNOWN_OPERATION"),
           ("extra field in input", {"operation": "list_buyer_questions", "input": {"client_id": C2, "table": "profiles"}}, 400, "INVALID_INPUT"),
           ("extra top-level field", {"operation": "list_clients", "as_user": "x"}, 400, "INVALID_INPUT"),
           ("client_id not a uuid", {"operation": "get_client_context", "input": {"client_id": "c2' or 1=1--"}}, 400, "INVALID_INPUT"),
           ("limit over the cap", {"operation": "list_buyer_questions", "input": {"client_id": C2, "limit": 5000}}, 400, "INVALID_INPUT"),
           ("made-up stage", {"operation": "list_buyer_questions", "input": {"client_id": C2, "stage_key": "x"}}, 400, "INVALID_INPUT"),
           ("bad cursor", {"operation": "list_website_pages", "input": {"client_id": C2, "cursor": "-1"}}, 400, "INVALID_INPUT"),
           ("missing client_id", {"operation": "list_buyer_questions", "input": {}}, 400, "INVALID_INPUT")]
    for name, body, st, cd in bad:
        s, d, _ = http("/functions/v1/fulfillment-api", body, tok["fmm"])
        check(P + f"{name} -> {cd}", s == st and code(d) == cd, f"{s} {d}")
    s, d, _ = http("/functions/v1/fulfillment-api", None, tok["fmm"], raw=b"{not json")
    check(P + "body that is not JSON -> INVALID_INPUT", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d, _ = http("/functions/v1/fulfillment-api", None, tok["fmm"], method="GET")
    check(P + "GET is refused (405)", s == 405, f"{s}")
    s, d, _ = api("list_buyer_questions", {"client_id": C2, "search": "x\",id.neq.0"})
    check(P + "filter syntax in the search text is treated as text", s in (200, 403) and (s == 403 or d["data"]["questions"] == []), f"{s} {d}")
    s, d, _ = api("list_website_pages", {"client_id": C2, "search": "x\"),client_id.neq.(\""})
    check(P + "filter syntax in the page search is treated as text", (s == 200 and d["data"]["pages"] == []) or s == 503, f"{s} {str(d)[:200]}")

def mcp(method, params=None, who="fmm", rid=1, notify=False):
    msg = {"jsonrpc": "2.0", "method": method}
    if not notify: msg["id"] = rid
    if params is not None: msg["params"] = params
    return http("/functions/v1/fulfillment-mcp", msg, tok.get(who) if who else None)
def call(name, args=None, who="fmm"):
    s, d, ms = mcp("tools/call", {"name": name, "arguments": args or {}}, who)
    return s, (d or {}).get("result") if isinstance(d, dict) else None, d, ms
def ecode(res): return ((res or {}).get("structuredContent") or {}).get("error", {}).get("code")

def run_mcp():
    P = "mcp: "
    s, d, _ = mcp("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}})
    r = (d or {}).get("result", {})
    check(P + "initialize returns server info, tools capability and names the Dev environment", s == 200 and r.get("serverInfo", {}).get("name") == "spearlance-fulfillment" and "tools" in r.get("capabilities", {}) and "zlljsdaxsggkasvympku" in r.get("instructions", "") and r.get("protocolVersion") == "2025-06-18", f"{s} {d}")
    s, d, _ = mcp("notifications/initialized", notify=True)
    check(P + "notification gets 202 and no body", s == 202 and not d, f"{s} {d}")
    s, d, _ = mcp("tools/list")
    tools = (d or {}).get("result", {}).get("tools", [])
    names = sorted(t["name"] for t in tools)
    check(P + "tools/list returns exactly the four read tools", names == ["get_client_context", "list_buyer_questions", "list_clients", "list_website_pages"], str(names))
    check(P + "every tool is marked read-only and refuses unknown arguments", all(t["annotations"]["readOnlyHint"] and t["inputSchema"].get("additionalProperties") is False for t in tools))
    check(P + "no tool name suggests writing or generic access", not any(w in n for n in names for w in ("update", "create", "delete", "write", "sql", "query", "record")))
    for m in ("resources/list", "prompts/list", "tools/execute_sql"):
        s, d, _ = mcp(m)
        check(P + f"{m} is not offered", s == 200 and d.get("error", {}).get("code") == -32601, f"{s} {d}")
    s, d, _ = http("/functions/v1/fulfillment-mcp", {"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    check(P + "no token is refused (401)", s == 401, f"{s} {d}")
    s, d, _ = http("/functions/v1/fulfillment-mcp", {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, ANON)
    check(P + "public (anon) key as token is refused (401)", s == 401, f"{s} {d}")
    for who in ("designer", "client"):
        s, d, _ = mcp("tools/list", who=who)
        check(P + f"{who} cannot even list tools (403)", s == 403 and "result" not in (d or {}), f"{s} {d}")
        s, res, d, _ = call("list_buyer_questions", {"client_id": C2}, who)
        check(P + f"{who} cannot call a tool (403)", s == 403 and res is None, f"{s} {d}")
    s, res, d, _ = call("list_clients")
    cl = (res or {}).get("structuredContent", {}).get("clients", [])
    check(P + "fmm list_clients returns only the assigned client", s == 200 and not res["isError"] and [c["name"] for c in cl] == ["Demo Construction Co"], f"{s} {d}")
    check(P + "text content is the same data as structured content", res and json.loads(res["content"][0]["text"]) == res["structuredContent"])
    if MODE == "normal":
        s, res, d, ms = call("list_buyer_questions", {"client_id": C2})
        qs = (res or {}).get("structuredContent", {}).get("questions", [])
        check(P + "fmm list_buyer_questions returns 16 questions; unknown 5, unanswered 3", s == 200 and len(qs) == 16 and sum(q["coverage_state"] == "unknown" for q in qs) == 5 and sum(q["confirmed_gap"] for q in qs) == 3, f"{s} {len(qs)}")
        check(P + "no other client's data in the tool result", not leaks(d))
        s, res, d, _ = call("list_website_pages", {"client_id": C2, "service_id": ROOF_SVC})
        check(P + "list_website_pages filtered by service returns 3 pages", s == 200 and len(res["structuredContent"]["pages"]) == 3, f"{s}")
        s, res, d, _ = call("get_client_context", {"client_id": C2})
        check(P + "get_client_context returns modules and counts", s == 200 and not res["isError"] and res["structuredContent"]["counts"]["website_pages"] == 8, f"{s}")
    else:
        s, res, d, _ = call("list_buyer_questions", {"client_id": C2})
        check(P + "AEO paused: list_buyer_questions -> MODULE_DISABLED tool error", s == 200 and res["isError"] and ecode(res) == "MODULE_DISABLED" and "questions" not in res["structuredContent"], f"{s} {d}")
    for name in ("get_client_context", "list_buyer_questions", "list_website_pages"):
        s, res, d, _ = call(name, {"client_id": C3})
        check(P + f"fmm calling {name} for another client -> FORBIDDEN tool error, no data", s == 200 and res["isError"] and ecode(res) == "FORBIDDEN" and not leaks(d), f"{s} {d}")
    s, res, d, _ = call("list_buyer_questions", {"client_id": C3}, "admin")
    check(P + "admin calling list_buyer_questions for a client without AEO -> MODULE_DISABLED", s == 200 and res["isError"] and ecode(res) == "MODULE_DISABLED" and not leaks(d), f"{s} {d}")
    s, res, d, _ = call("update_record", {"table": "clients", "payload": {}})
    check(P + "calling a tool that does not exist is refused", s == 200 and d.get("error", {}).get("code") == -32602, f"{s} {d}")
    s, res, d, _ = call("list_buyer_questions", {"client_id": C2, "sql": "select * from profiles"})
    check(P + "unknown argument -> INVALID_INPUT tool error", s == 200 and res["isError"] and ecode(res) == "INVALID_INPUT", f"{s} {d}")
    s, d, _ = http("/functions/v1/fulfillment-mcp", None, tok["fmm"], method="GET")
    check(P + "GET is refused (405): no stream, no session", s == 405, f"{s}")
    s, d, _ = http("/functions/v1/fulfillment-mcp", [{"jsonrpc": "2.0", "id": 1, "method": "ping"}, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}], tok["fmm"])
    check(P + "batch of two requests gets two replies", s == 200 and isinstance(d, list) and len(d) == 2, f"{s}")

def timing():
    for label, fn in (("api list_buyer_questions", lambda: api("list_buyer_questions", {"client_id": C2})), ("api list_website_pages", lambda: api("list_website_pages", {"client_id": C2})),
                      ("api get_client_context", lambda: api("get_client_context", {"client_id": C2})), ("mcp tools/call list_buyer_questions", lambda: call("list_buyer_questions", {"client_id": C2}))):
        if label.startswith("mcp") and WHICH == "api": continue
        if label.startswith("api") and WHICH == "mcp": continue
        ts = sorted(fn()[-1] for _ in range(7))
        results.append({"timing": label, "median_ms": ts[3], "min_ms": ts[0], "max_ms": ts[-1]})
        print(f"TIME {label}: median {ts[3]} ms (min {ts[0]}, max {ts[-1]})")

if WHICH in ("api", "all"): run_api()
if WHICH in ("mcp", "all"): run_mcp()
if MODE == "normal": timing()
checks = [r for r in results if "check" in r]
passed = sum(r["pass"] for r in checks)
print(f"\n{passed}/{len(checks)} passed ({WHICH}, {MODE})")
out = os.environ.get("FF_OUT")
if out: json.dump({"which": WHICH, "mode": MODE, "passed": passed, "total": len(checks), "results": results}, open(out, "w"), indent=1)
sys.exit(0 if passed == len(checks) else 1)
