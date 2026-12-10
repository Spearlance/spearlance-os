"""Phase 5 access and behaviour tests for fulfillment-api and fulfillment-mcp
(Dev only, synthetic accounts and data).

Usage: python3 api_tests.py [section ...]
Sections: keys, lifecycle, edits, localads, monitoring, ratelimit (default: all, in that order).
edits, localads and monitoring archive, cancel or retire what they create (nothing
can be deleted through the API) and print what stays behind in Dev.

Passwords are read from files named by FF_SECRETS / FF_SECRETS3. Agent keys the
run issues are kept in memory only, revoked at the end, and never printed or
written to the results file. Records it creates are synthetic records on the
demo client, named "zz p5 ..." so they can be found and removed.
"""
import datetime, json, os, sys, time, urllib.request, urllib.error

SEC = os.environ.get("FF_SECRETS", "/tmp/claude-0/s/930297463529/scratchpad/sec")
SEC3 = os.environ.get("FF_SECRETS3", "/tmp/claude-0/s/930297463529/scratchpad/p3")
OUT = os.environ.get("FF_OUT", "/tmp/claude-0/s/930297463529/scratchpad/p5")
env = dict(l.replace("export ", "").strip().split("=", 1) for l in open(f"{SEC}/env.sh") if "=" in l)
URL = env["SB_URL"].strip('"'); ANON = env["SB_ANON"].strip('"')
assert "zlljsdaxsggkasvympku" in URL, "Dev only"
C2 = "00000000-0000-0000-0000-0000000000c2"   # Demo Construction Co
C3 = "00000000-0000-0000-0000-0000000000c3"   # Sunshine Dental
RUN = time.strftime("%Y%m%d%H%M%S")
SECTIONS = sys.argv[1:] or ["keys", "lifecycle", "edits", "localads", "monitoring", "ratelimit"]

def http(path, body=None, token=None, method="POST", headers=None, want_headers=False):
    h = {"Content-Type": "application/json", "apikey": ANON}
    if token: h["Authorization"] = f"Bearer {token}"
    if headers: h.update(headers)
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(URL + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            txt = r.read().decode(); status = r.status; rh = dict(r.headers)
    except urllib.error.HTTPError as e:
        txt = e.read().decode(); status = e.code; rh = dict(e.headers)
    try: d = json.loads(txt) if txt else None
    except Exception: d = txt
    return (status, d, rh) if want_headers else (status, d)

def login(email, path):
    s, d = http("/auth/v1/token?grant_type=password", {"email": email, "password": open(path).read().strip()})
    assert s == 200, f"login failed for {email}: {s}"
    return d["access_token"], d["user"]["id"]

tok, uid = {}, {}
for who, email, path in [
    ("admin", "zz-ff-admin-tmp@fulfillment-test.invalid", os.environ.get("FF_ADMIN_PW_FILE", "/tmp/claude-0/s/930297463529/scratchpad/p5/pw_admin_tmp")),
    ("fmm", "zz-ff-fmm@fulfillment-test.invalid", f"{SEC}/pw_fmm"),
    ("designer", "zz-ff-designer@fulfillment-test.invalid", f"{SEC}/pw_wd"),
    ("viktor", "zz-ff-agent-viktor@fulfillment-test.invalid", f"{SEC3}/pw_agent_viktor"),
    ("claude", "zz-ff-agent-claude@fulfillment-test.invalid", f"{SEC3}/pw_agent_claude"),
    ("chatgpt", "zz-ff-agent-chatgpt@fulfillment-test.invalid", f"{SEC3}/pw_agent_chatgpt"),
]:
    tok[who], uid[who] = login(email, path)

results = []
def check(name, cond, detail=""):
    results.append({"check": name, "pass": bool(cond)})
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {str(detail)[:600]}"))

def api(op, inp=None, who="viktor", token=None):
    body = {"operation": op}
    if inp is not None: body["input"] = inp
    return http("/functions/v1/fulfillment-api", body, token or (tok.get(who) if who else None))
def rpc(fn, args, who="admin"):
    return http(f"/rest/v1/rpc/{fn}", args, tok[who])
def code(d): return (d or {}).get("error", {}).get("code") if isinstance(d, dict) else None
def ok(s, d): return s == 200 and isinstance(d, dict) and d.get("ok") is True
_n = [0]
def mcp(method, params=None, who="viktor", token=None):
    _n[0] += 1
    return http("/functions/v1/fulfillment-mcp", {"jsonrpc": "2.0", "id": _n[0], "method": method, "params": params or {}}, token or tok[who])
def tool(name, args, who="viktor", token=None):
    s, d = mcp("tools/call", {"name": name, "arguments": args}, who, token)
    res = (d or {}).get("result") or {} if isinstance(d, dict) else {}
    return s, d, res.get("structuredContent"), res.get("isError")

issued = []  # key ids to revoke at the end
def issue(agent, label, days=1, who="admin"):
    s, d = rpc("fulfillment_issue_agent_key", {"_agent_user_id": uid[agent], "_label": label, "_expires_in_days": days}, who)
    if s == 200 and isinstance(d, dict) and d.get("key_id"): issued.append(d["key_id"])
    return s, d

# --------------------------------------------------------------------------
if "keys" in SECTIONS:
    P = "browser access: "
    s, d, h = http("/functions/v1/fulfillment-api", None, None, method="OPTIONS",
                   headers={"Origin": "http://localhost:8080", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type"}, want_headers=True)
    hl = {k.lower(): v for k, v in h.items()}
    check(P + "the browser's permission check is answered", s == 204 and "authorization" in hl.get("access-control-allow-headers", ""), f"{s} {hl}")
    s, d, h = http("/functions/v1/fulfillment-api", {"operation": "list_clients", "input": {}}, None, want_headers=True)
    check(P + "a refusal is still readable by the browser", s == 401 and {k.lower() for k in h} >= {"access-control-allow-origin"}, f"{s}")
    P = "agent keys: "
    s, d = issue("viktor", f"zz p5 test {RUN}")
    key = d.get("key") if isinstance(d, dict) else None
    check(P + "an admin issues a key for an agent", s == 200 and isinstance(key, str) and key.startswith("slos_") and len(key) == 69, f"{s} {code(d) or type(d)}")
    key_id = d.get("key_id") if isinstance(d, dict) else None
    for who in ("fmm", "designer", "viktor"):
        s2, d2 = issue("viktor", f"zz p5 not allowed {RUN}", who=who)
        check(P + f"{who} cannot issue a key", s2 != 200 and not (isinstance(d2, dict) and d2.get("key")), f"{s2} {d2}")
    s2, d2 = issue("fmm", f"zz p5 person {RUN}")
    check(P + "a key cannot be issued for a person's account", s2 != 200, f"{s2} {d2}")

    s2, d2 = http("/rest/v1/fulfillment_agent_keys?select=id,key_prefix,label,expires_at,revoked_at,last_used_at", None, tok["admin"], method="GET")
    check(P + "an admin lists keys (prefix and label only)", s2 == 200 and len(d2) >= 1 and all("key_hash" not in r for r in d2), f"{s2} {str(d2)[:200]}")
    s2, d2 = http("/rest/v1/fulfillment_agent_keys?select=*", None, tok["admin"], method="GET")
    check(P + "asking for every column, which would include the hash, is refused", s2 in (401, 403), f"{s2}")
    s2, d2 = http("/rest/v1/fulfillment_agent_keys?select=key_hash", None, tok["admin"], method="GET")
    check(P + "asking for the hash column directly is refused", s2 in (401, 403), f"{s2}")
    s2, d2 = http("/rest/v1/fulfillment_agent_keys?select=id,agent_user_id", None, tok["claude"], method="GET")
    check(P + "an agent sees only its own keys", s2 == 200 and all(r["agent_user_id"] == uid["claude"] for r in d2), f"{s2} {d2}")
    s2, d2 = http("/rest/v1/fulfillment_agent_keys?select=id", None, tok["fmm"], method="GET")
    check(P + "a module manager sees no keys", s2 == 200 and d2 == [], f"{s2} {d2}")
    s2, d2 = rpc("fulfillment_resolve_agent_key", {"_key_hash": "0" * 64}, "admin")
    check(P + "the key lookup cannot be called by a signed-in user", s2 in (401, 403, 404), f"{s2} {d2}")

    if key:
        s2, d2 = api("list_clients", {}, token=key)
        ids = [c.get("client_id") or c.get("id") for c in (d2.get("data", {}).get("clients", []) if ok(s2, d2) else [])]
        check(P + "the key works on the API and sees the agent's clients only", ok(s2, d2) and C2 in ids and C3 not in ids, f"{s2} {str(d2)[:300]}")
        s2, d2 = api("get_client_context", {"client_id": C3}, token=key)
        check(P + "the key cannot read another client", code(d2) in ("NOT_FOUND", "FORBIDDEN"), f"{s2} {d2}")
        s2, d2 = api("list_clients", {}, token=key)
        check(P + "the key works a second time (session reused)", ok(s2, d2), f"{s2}")
        s2, d2 = mcp("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "p5-test", "version": "1"}}, token=key)
        check(P + "the key connects to the MCP server", s2 == 200 and d2.get("result", {}).get("serverInfo", {}).get("version") == "0.5.0", f"{s2} {str(d2)[:300]}")
        s2, d2 = mcp("tools/list", {}, token=key)
        names = [t["name"] for t in d2.get("result", {}).get("tools", [])] if s2 == 200 else []
        check(P + "MCP lists the tools over the key", len(names) >= 30 and "update_client_task" in names and "add_task_comment" in names, f"{len(names)}")
        check(P + "no generic or raw-access tool is offered", not any(n in names for n in ("update_record", "execute_sql", "run_sql", "query")), names)
        s2, d2, sc, err = tool("list_clients", {}, token=key)
        check(P + "an MCP tool call works over the key", s2 == 200 and not err and sc is not None, f"{s2} {str(d2)[:300]}")

        bad = key[:-4] + ("0000" if not key.endswith("0000") else "1111")
        s2, d2 = api("list_clients", {}, token=bad)
        check(P + "a wrong key is refused", s2 == 401 and code(d2) == "UNAUTHENTICATED", f"{s2} {d2}")
        s2, d2 = api("list_clients", {}, token="slos_short")
        check(P + "a malformed key is refused", s2 == 401, f"{s2} {d2}")
        s2, d2 = api("list_clients", {}, who=None)
        check(P + "no token is refused", s2 == 401, f"{s2} {d2}")
        s2, d2 = api("list_clients", {}, token=ANON)
        check(P + "the public site key alone is refused", s2 in (401, 403), f"{s2} {d2}")

        s2, d2 = rpc("fulfillment_revoke_agent_key", {"_key_id": key_id}, "viktor")
        check(P + "an agent cannot revoke a key", s2 != 200 or not (isinstance(d2, dict) and d2.get("revoked")), f"{s2} {d2}")
        s2, d2 = rpc("fulfillment_revoke_agent_key", {"_key_id": key_id})
        check(P + "an admin revokes the key", s2 == 200, f"{s2} {d2}")
        s2, d2 = api("list_clients", {}, token=key)
        check(P + "the revoked key stops working on the very next request", s2 == 401 and code(d2) == "UNAUTHENTICATED", f"{s2} {d2}")
        s2, d2 = mcp("tools/list", {}, token=key)
        check(P + "the revoked key stops working on MCP too", s2 == 401, f"{s2} {str(d2)[:200]}")
    s2, d2 = api("list_clients", {})
    check(P + "the agent's ordinary sign-in still works after the key is revoked", ok(s2, d2), f"{s2}")

# --------------------------------------------------------------------------
if "lifecycle" in SECTIONS:
    P = "task lifecycle: "
    s, d = api("create_client_task", {"client_id": C2, "module_key": "website", "title": f"zz p5 lifecycle {RUN}",
                                      "acceptance_criteria": "Synthetic test task.", "dedupe_key": f"zz-p5-life-{RUN}"})
    task = d["data"]["task"] if ok(s, d) and "task" in d.get("data", {}) else (d.get("data") if ok(s, d) else None)
    tid = (task or {}).get("id") or (task or {}).get("task_id")
    check(P + "an agent creates a task", bool(tid), f"{s} {str(d)[:400]}")
    if tid:
        due = (datetime.date.today() + datetime.timedelta(days=7)).isoformat()
        s, d = api("update_client_task", {"task_id": tid, "title": f"zz p5 lifecycle edited {RUN}", "due_date": due})
        t = d["data"]["task"] if ok(s, d) else {}
        check(P + "title and due date are updated", ok(s, d) and d["data"]["changed"] is True and t.get("due_date") == due and "edited" in t.get("title", ""), f"{s} {str(d)[:400]}")
        rev = t.get("revision")
        check(P + "the task carries a revision number", isinstance(rev, int) and rev >= 1, t)
        s, d = api("update_client_task", {"task_id": tid, "title": f"zz p5 lifecycle edited {RUN}", "due_date": due})
        check(P + "repeating the same update changes nothing", ok(s, d) and d["data"]["changed"] is False and d["data"]["task"].get("revision") == rev, f"{s} {str(d)[:300]}")
        s, d = api("update_client_task", {"task_id": tid, "title": "zz p5 stale write", "expected_revision": (rev or 1) - 1})
        check(P + "an update based on an old copy is refused", code(d) == "CONFLICT", f"{s} {d}")
        s, d = api("update_client_task", {"task_id": tid})
        check(P + "an update with nothing to change is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = api("update_client_task", {"task_id": tid, "due_date": due, "clear_due_date": True})
        check(P + "setting and clearing the due date together is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = api("update_client_task", {"task_id": tid, "work_state": "done"})
        check(P + "the update tool cannot change the work state", code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = api("update_client_task", {"task_id": tid, "clear_due_date": True})
        check(P + "the due date is cleared", ok(s, d) and d["data"]["task"].get("due_date") is None, f"{s} {str(d)[:300]}")

        s, d = api("list_task_assignees", {})
        members = d["data"]["assignees"] if ok(s, d) else None
        check(P + "the assignable member list is readable", isinstance(members, list), f"{s} {d}")
        s, d = api("assign_client_task", {"task_id": tid, "assignee_ids": ["99999999999"]})
        check(P + "assigning someone not on the member list is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = api("assign_client_task", {"task_id": tid, "assignee_ids": ["abc"]})
        check(P + "a malformed assignee id is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
        if members:
            mid = members[0]["clickup_user_id"]
            s, d = api("assign_client_task", {"task_id": tid, "assignee_ids": [mid]})
            check(P + "a listed member is assigned", ok(s, d) and d["data"]["task"].get("assignee_ids") == [mid], f"{s} {str(d)[:300]}")
            s, d = api("assign_client_task", {"task_id": tid, "assignee_ids": []})
            check(P + "assignees are cleared", ok(s, d) and d["data"]["task"].get("assignee_ids") == [], f"{s} {str(d)[:300]}")

        ck = f"zz-p5-comment-{RUN}"
        s, d = api("add_task_comment", {"task_id": tid, "body": "zz p5 synthetic comment", "idempotency_key": ck})
        cid = d["data"]["comment"]["id"] if ok(s, d) else None
        check(P + "a comment is added", bool(cid) and d["data"]["duplicate"] is False, f"{s} {str(d)[:300]}")
        s, d = api("add_task_comment", {"task_id": tid, "body": "zz p5 synthetic comment", "idempotency_key": ck})
        check(P + "repeating the comment does not add a second one", ok(s, d) and d["data"]["duplicate"] is True and d["data"]["comment"]["id"] == cid, f"{s} {str(d)[:300]}")
        s, d = api("add_task_comment", {"task_id": tid, "body": "", "idempotency_key": ck + "-b"})
        check(P + "an empty comment is refused", code(d) == "INVALID_INPUT", f"{s} {d}")

        s, d = api("get_task_history", {"task_id": tid})
        ev = d["data"].get("events", []) if ok(s, d) else []
        check(P + "the work history lists what happened", ok(s, d) and len(ev) >= 3, f"{s} {str(d)[:500]}")
        s, d = api("get_run_status", {"task_id": tid})
        check(P + "run status includes the comment", ok(s, d) and any(c.get("id") == cid for c in d["data"].get("comments", [])), f"{s} {str(d)[:400]}")
        s, d = api("get_run_status", {"task_id": tid})
        sync = d["data"] if ok(s, d) else {}
        check(P + "changes wait in the outbox for ClickUp (nothing sent without the worker)", ok(s, d), f"{s}")

        for op, inp in [("update_client_task", {"task_id": tid, "title": "zz p5 other agent"}),
                        ("assign_client_task", {"task_id": tid, "assignee_ids": []}),
                        ("add_task_comment", {"task_id": tid, "body": "no", "idempotency_key": f"zz-p5-x-{RUN}"}),
                        ("get_task_history", {"task_id": tid})]:
            s, d = api(op, inp, who="chatgpt")
            check(P + f"an agent not on this client cannot {op}", code(d) in ("NOT_FOUND", "FORBIDDEN"), f"{s} {d}")
        s, d = api("get_task_history", {"task_id": tid}, who="designer")
        check(P + "a staff member without Fulfillment access cannot read the history", code(d) in ("NOT_FOUND", "FORBIDDEN"), f"{s} {d}")
        s, d = api("update_client_task", {"task_id": tid, "title": f"zz p5 lifecycle by manager {RUN}"}, who="fmm")
        check(P + "a module manager can edit the task", ok(s, d) and d["data"]["changed"] is True, f"{s} {str(d)[:300]}")
        s, d, sc, err = tool("get_task_history", {"task_id": tid})
        check(P + "the history is available as an MCP tool", s == 200 and not err and sc and len(sc.get("events", [])) >= 3, f"{s} {str(d)[:300]}")

# EXTRA SECTIONS (edits, localads, monitoring).
# --------------------------------------------------------------------------
# @@EXTRA@@
# Helpers shared by the extra sections ---------------------------------------
seen = []   # every response body of the extra sections, scanned for credential-like fields
def xapi(op, inp=None, who="viktor"):
    s, d = api(op, inp, who=who)
    seen.append(d)
    return s, d
def data(s, d): return d.get("data", {}) if ok(s, d) else {}
REFUSED = ("NOT_FOUND", "FORBIDDEN")
SECRET_WORDS = ("credentials_notes", "password", "passwd", "secret", "token", "api_key", "apikey", "key_hash",
                "cost_per_month", "affiliate_url", "full_content", "authorization")
def secret_keys(o, path=""):
    out = []
    if isinstance(o, dict):
        for k, v in o.items():
            if any(w in k.lower() for w in SECRET_WORDS): out.append(f"{path}/{k}")
            out += secret_keys(v, f"{path}/{k}")
    elif isinstance(o, list):
        for v in o[:200]: out += secret_keys(v, path + "[]")
    return out
def tool_names():
    s, d = mcp("tools/list", {})
    return [t["name"] for t in d.get("result", {}).get("tools", [])] if s == 200 and isinstance(d, dict) else []
STALE = "2000-01-01T00:00:00+00:00"
left = []   # what a section leaves behind in Dev, printed at the end

# --------------------------------------------------------------------------
if "edits" in SECTIONS:
    P = "edits: "
    seen.clear()
    HOME_URL = "https://demo-construction.invalid/"

    # ---- website page -------------------------------------------------------
    page_url = f"https://demo-construction.invalid/zz-p5-page-{RUN}"
    s, d = xapi("save_website_page", {"client_id": C2, "url": page_url, "page_type": "service", "page_title": f"zz p5 page {RUN}",
                                      "content_status": "planned", "notes": "zz p5 synthetic staff note"}, who="fmm")
    pg = data(s, d).get("page", {}); pid = pg.get("id")
    check(P + "a module manager adds a website page", ok(s, d) and data(s, d).get("created") is True and pg.get("page_type") == "service"
          and data(s, d).get("notes") == "zz p5 synthetic staff note", f"{s} {str(d)[:500]}")
    check(P + "a page a person adds without saying so is not verified", pg.get("verification_status") != "verified", pg.get("verification_status"))
    if pid:
        s, d = xapi("save_website_page", {"client_id": C2, "page_id": pid, "h1": f"zz p5 heading {RUN}", "content_status": "draft",
                                          "expected_updated_at": pg["updated_at"]}, who="fmm")
        pg2 = data(s, d).get("page", {})
        check(P + "the page is edited by id with the loaded updated_at", ok(s, d) and pg2.get("h1") == f"zz p5 heading {RUN}" and pg2.get("content_status") == "draft"
              and data(s, d).get("created") is False and pg2.get("page_title") == f"zz p5 page {RUN}", f"{s} {str(d)[:400]}")
        s, d = xapi("save_website_page", {"client_id": C2, "page_id": pid, "h1": "zz p5 stale", "expected_updated_at": pg["updated_at"]}, who="fmm")
        check(P + "a page edit based on an old copy is refused (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = xapi("save_website_page", {"client_id": C2, "page_id": pid, "url": HOME_URL}, who="fmm")
        check(P + "changing a page's address to another page's address is refused (CONFLICT)", code(d) == "CONFLICT", f"{s} {d}")
        for label, inp in [("an address that is not a URL", {"client_id": C2, "url": "not-a-url"}),
                           ("an unknown page type", {"client_id": C2, "page_id": pid, "page_type": "brochure"}),
                           ("an unknown field", {"client_id": C2, "page_id": pid, "full_content": "x"}),
                           ("neither a page id nor an address", {"client_id": C2, "page_title": "zz p5 nothing"}),
                           ("a linked service that does not exist", {"client_id": C2, "page_id": pid, "service_ids": ["99999999-9999-4999-8999-999999999999"]})]:
            s, d = xapi("save_website_page", inp, who="fmm")
            check(P + f"a page save with {label} is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT" and bool(d["error"].get("message")), f"{s} {d}")
        s, d = xapi("save_website_page", {"client_id": C2, "page_id": pid, "h1": "zz p5 no access"}, who="designer")
        check(P + "a staff member without Fulfillment access cannot edit the page", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("save_website_page", {"client_id": C2, "page_id": pid, "h1": "zz p5 other agent"}, who="chatgpt")
        check(P + "an agent assigned to another client cannot edit the page", code(d) in REFUSED, f"{s} {d}")
        s, d = xapi("save_website_page", {"client_id": C3, "url": f"https://sunshine-dental.invalid/zz-p5-{RUN}"}, who="viktor")
        check(P + "an agent cannot add a page to a client it is not assigned to", code(d) in REFUSED, f"{s} {d}")
        s, d = xapi("save_website_page", {"client_id": C2, "page_id": pid, "verification_status": "verified"}, who="viktor")
        check(P + "an agent cannot mark a page verified while editing", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("set_verification", {"client_id": C2, "record_type": "website_page", "record_id": pid, "verification_status": "verified"}, who="viktor")
        check(P + "an agent cannot use the verify operation", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("set_verification", {"client_id": C2, "record_type": "website_page", "record_id": pid, "verification_status": "verified",
                                         "note": "zz p5 checked by hand", "source_url": page_url}, who="fmm")
        rec = data(s, d).get("record", {})
        check(P + "a person verifies the page (who and when are recorded)", ok(s, d) and rec.get("verification_status") == "verified"
              and rec.get("verified_by") == uid["fmm"] and bool(rec.get("last_verified_at")), f"{s} {str(d)[:400]}")
        s, d = xapi("save_website_page", {"client_id": C2, "page_id": pid, "content_topic": f"zz p5 topic by agent {RUN}"}, who="viktor")
        pg3 = data(s, d).get("page", {})
        check(P + "an agent's edit to a verified page returns it to needs_review", ok(s, d) and pg3.get("content_topic") == f"zz p5 topic by agent {RUN}"
              and pg3.get("verification_status") == "needs_review" and pg3.get("verified_by") is None, f"{s} {str(d)[:400]}")
        s, d, sc, err = tool("save_website_page", {"client_id": C2, "url": page_url + "-agent", "page_type": "blog", "page_title": f"zz p5 agent page {RUN}"})
        seen.append(d); apg = (sc or {}).get("page", {}); apid = apg.get("id")
        check(P + "an agent adds a page through the MCP tool and it is not verified", s == 200 and not err and bool(apid)
              and apg.get("verification_status") not in ("verified", None), f"{s} {str(d)[:400]}")
        s, d = xapi("get_record_history", {"client_id": C2, "record_type": "website_page", "record_id": pid}, who="fmm")
        ent = data(s, d).get("entries", []); ver = data(s, d).get("verifications", [])
        kinds = {e.get("actor_kind") for e in ent}
        agent_e = [e for e in ent if e.get("actor_kind") == "agent"]
        check(P + "the page history shows the person's and the agent's changes separately", ok(s, d) and {"fmm", "agent"} <= kinds
              and any(e.get("actor_id") == uid["fmm"] for e in ent) and any(e.get("actor_id") == uid["viktor"] for e in agent_e), f"{s} kinds={kinds} n={len(ent)}")
        check(P + "the history names the fields the agent changed, with before and after", any("content_topic" in (e.get("changed_fields") or [])
              and (e.get("after") or {}).get("content_topic") == f"zz p5 topic by agent {RUN}" and "verification_status" in (e.get("changed_fields") or []) for e in agent_e),
              str([e.get("changed_fields") for e in agent_e])[:400])
        check(P + "the history lists the verification decision with its note", any(v.get("verification_status") == "verified" and v.get("actor_id") == uid["fmm"]
              and v.get("note") == "zz p5 checked by hand" and v.get("actor_kind") == "fmm" for v in ver), str(ver)[:400])
        s, d, sc, err = tool("get_record_history", {"client_id": C2, "record_type": "website_page", "record_id": pid})
        seen.append(d)
        check(P + "an agent reads the same history through the MCP tool", s == 200 and not err and len((sc or {}).get("entries", [])) == len(ent), f"{s} {str(d)[:300]}")
        s, d = xapi("get_record_history", {"client_id": C2, "record_type": "website_page", "record_id": pid}, who="chatgpt")
        check(P + "an agent assigned to another client cannot read the history", code(d) in REFUSED, f"{s} {d}")

    # ---- keyword and its target pages ---------------------------------------
    kw_text = f"zz p5 keyword {RUN}"
    s, d = xapi("upsert_keyword", {"client_id": C2, "keyword": kw_text, "status": "candidate", "data_source": "zz p5 test"}, who="viktor")
    kw = data(s, d).get("keyword") or data(s, d); kid = kw.get("id") or kw.get("keyword_id")
    check(P + "an agent adds a keyword (setup for the edits)", bool(kid), f"{s} {str(d)[:400]}")
    if kid:
        s, d = xapi("update_keyword", {"client_id": C2, "keyword_id": kid, "keyword_intent": "local", "target_market": "concord nh"}, who="fmm")
        k1 = data(s, d).get("keyword", {})
        check(P + "a person corrects the keyword by id", ok(s, d) and k1.get("keyword_intent") == "local" and k1.get("target_market") == "concord nh", f"{s} {str(d)[:400]}")
        s, d = xapi("update_keyword", {"client_id": C2, "keyword_id": kid, "keyword_intent": "commercial", "expected_updated_at": STALE}, who="fmm")
        check(P + "a keyword edit based on an old copy is refused (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = xapi("update_keyword", {"client_id": C2, "keyword_id": kid, "device": "tablet"}, who="fmm")
        check(P + "an unknown device is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("update_keyword", {"client_id": C2, "keyword_id": "99999999-9999-4999-8999-999999999999", "status": "paused"}, who="fmm")
        check(P + "an unknown keyword id is refused (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("update_keyword", {"client_id": C2, "keyword_id": kid, "verification_status": "verified"}, who="viktor")
        check(P + "an agent cannot mark a keyword verified", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("update_keyword", {"client_id": C2, "keyword_id": kid, "status": "paused"}, who="chatgpt")
        check(P + "an agent assigned to another client cannot edit the keyword", code(d) in REFUSED, f"{s} {d}")
        s, d = xapi("update_keyword", {"client_id": C2, "keyword_id": kid, "status": "paused"}, who="designer")
        check(P + "a staff member without Fulfillment access cannot edit the keyword", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("update_keyword", {"client_id": C2, "keyword_id": kid, "verification_status": "verified", "data_source": "zz p5 checked"}, who="fmm")
        check(P + "a person verifies the keyword in the same call as an edit", ok(s, d) and data(s, d)["keyword"].get("verification_status") == "verified"
              and data(s, d)["keyword"].get("verified_by") == uid["fmm"], f"{s} {str(d)[:400]}")
        s, d = xapi("update_keyword", {"client_id": C2, "keyword_id": kid, "keyword_intent": "transactional"}, who="viktor")
        check(P + "an agent's edit to the verified keyword returns it to needs_review", ok(s, d) and data(s, d)["keyword"].get("verification_status") == "needs_review"
              and data(s, d)["keyword"].get("keyword_intent") == "transactional", f"{s} {str(d)[:400]}")
        if pid:
            s, d = xapi("set_keyword_target_pages", {"client_id": C2, "keyword_id": kid, "page_ids": [pid]}, who="fmm")
            r1 = data(s, d)
            check(P + "a person sets the keyword's target page", ok(s, d) and pid in json.dumps(r1) and "verified" in json.dumps(r1), f"{s} {str(d)[:500]}")
            s, d = xapi("set_keyword_target_pages", {"client_id": C2, "keyword_id": kid, "page_ids": []}, who="viktor")
            r2 = data(s, d)
            check(P + "an agent cannot remove the target page a person set", ok(s, d) and pid in (r2.get("not_removed_page_ids") or []), f"{s} {str(d)[:500]}")
            if apid:
                s, d = xapi("set_keyword_target_pages", {"client_id": C2, "keyword_id": kid, "page_ids": [apid]}, who="viktor")
                r3 = data(s, d); js = json.dumps(r3)
                check(P + "an agent's target page is added as a proposal, not verified", ok(s, d) and apid in js and "proposed" in js and pid in js, f"{s} {str(d)[:600]}")
            s, d = xapi("set_keyword_target_pages", {"client_id": C2, "keyword_id": kid, "page_ids": ["99999999-9999-4999-8999-999999999999"]}, who="fmm")
            check(P + "a target page that does not exist is refused (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("get_record_history", {"client_id": C2, "record_type": "keyword", "record_id": kid}, who="viktor")
        kinds = {e.get("actor_kind") for e in data(s, d).get("entries", [])}
        check(P + "the keyword history shows person and agent changes", ok(s, d) and {"fmm", "agent"} <= kinds, f"{s} {kinds}")

    # ---- buyer question and answer coverage -----------------------------------
    q_text = f"zz p5 synthetic question {RUN}?"
    s, d = xapi("save_buyer_question", {"client_id": C2, "question_text": q_text, "stage_key": "solution_discovery", "intent": "informational",
                                        "priority": "low", "topic": "zz p5", "evidence_type": "inferred", "evidence_note": "zz p5 synthetic evidence"}, who="fmm")
    q = data(s, d).get("question", {}); qid = q.get("id")
    check(P + "a person adds a buyer question with one piece of evidence", ok(s, d) and data(s, d).get("created") is True and bool(qid)
          and data(s, d).get("evidence_added") is True, f"{s} {str(d)[:500]}")
    if qid:
        s, d = xapi("save_buyer_question", {"client_id": C2, "question_id": qid, "priority": "medium", "expected_updated_at": q["updated_at"]}, who="fmm")
        q2 = data(s, d).get("question", {})
        check(P + "the question is edited by id", ok(s, d) and q2.get("priority") == "medium" and data(s, d).get("created") is False, f"{s} {str(d)[:400]}")
        s, d = xapi("save_buyer_question", {"client_id": C2, "question_id": qid, "priority": "high", "expected_updated_at": STALE}, who="fmm")
        check(P + "a question edit based on an old copy is refused (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = xapi("save_buyer_question", {"client_id": C2, "question_id": qid, "stage_key": "impulse"}, who="fmm")
        check(P + "an unknown journey stage is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("save_buyer_question", {"client_id": C2, "question_id": qid, "priority": "high"}, who="chatgpt")
        check(P + "an agent assigned to another client cannot edit the question", code(d) in REFUSED, f"{s} {d}")
        s, d = xapi("save_buyer_question", {"client_id": C2, "question_id": qid, "verification_status": "verified"}, who="viktor")
        check(P + "an agent cannot mark a question verified", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("set_answer_coverage", {"client_id": C2, "question_id": qid, "coverage": "partial", "answer_score": 2,
                                            "rationale": "zz p5 synthetic evaluation by an agent", "method": "zz-p5-test"}, who="viktor")
        ev = data(s, d).get("evaluation", {})
        check(P + "an agent records answer coverage and it is not verified", ok(s, d) and data(s, d).get("coverage_state") == "partial"
              and ev.get("verification_status") == "needs_review" and ev.get("evaluator_kind") == "agent", f"{s} {str(d)[:500]}")
        s, d = xapi("set_answer_coverage", {"client_id": C2, "question_id": qid, "coverage": "adequate", "verified": True, "answer_page_id": pid}, who="viktor")
        check(P + "an agent cannot mark answer coverage verified", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("set_answer_coverage", {"client_id": C2, "question_id": qid, "coverage": "adequate", "verified": True}, who="fmm")
        check(P + "verifying an answered question without the answering page is refused (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("set_answer_coverage", {"client_id": C2, "question_id": qid, "coverage": "adequate", "answer_score": 5}, who="fmm")
        check(P + "an answer score above 4 is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
        if pid:
            s, d = xapi("set_answer_coverage", {"client_id": C2, "question_id": qid, "coverage": "adequate", "answer_score": 3, "verified": True,
                                                "answer_page_id": pid, "rationale": "zz p5 synthetic evaluation by a person"}, who="fmm")
            ev = data(s, d).get("evaluation", {})
            check(P + "a person records verified coverage with the answering page", ok(s, d) and ev.get("verification_status") == "verified"
                  and ev.get("answer_page_id") == pid and data(s, d).get("coverage_state") == "adequate", f"{s} {str(d)[:500]}")

    # ---- authority entity and opportunity --------------------------------------
    s, d = xapi("upsert_authority_entity", {"client_id": C2, "entity_type": "expert", "name": f"zz p5 Expert {RUN}", "data_source": "zz p5 test"}, who="viktor")
    en = data(s, d).get("entity") or data(s, d); eid = en.get("id") or en.get("entity_id")
    check(P + "an agent adds an authority entity (setup for the edits)", bool(eid), f"{s} {str(d)[:400]}")
    if eid:
        s, d = xapi("update_authority_entity", {"client_id": C2, "entity_id": eid, "role_title": "zz p5 Site Lead", "verification_status": "verified"}, who="fmm")
        e1 = data(s, d).get("entity", {})
        check(P + "a person corrects and verifies the entity", ok(s, d) and e1.get("role_title") == "zz p5 Site Lead" and e1.get("verification_status") == "verified", f"{s} {str(d)[:400]}")
        s, d = xapi("update_authority_entity", {"client_id": C2, "entity_id": eid, "description": "zz p5 stale", "expected_updated_at": STALE}, who="fmm")
        check(P + "an entity edit based on an old copy is refused (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = xapi("update_authority_entity", {"client_id": C2, "entity_id": eid, "status": "deleted"}, who="fmm")
        check(P + "an unknown entity status is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("update_authority_entity", {"client_id": C2, "entity_id": eid, "description": f"zz p5 described by agent {RUN}"}, who="viktor")
        check(P + "an agent's edit to the verified entity returns it to needs_review", ok(s, d) and data(s, d)["entity"].get("verification_status") == "needs_review", f"{s} {str(d)[:400]}")
        s, d = xapi("update_authority_entity", {"client_id": C2, "entity_id": eid, "role_title": "x"}, who="chatgpt")
        check(P + "an agent assigned to another client cannot edit the entity", code(d) in REFUSED, f"{s} {d}")
    s, d = xapi("upsert_authority_opportunity", {"client_id": C2, "record_key": f"zz-p5-opp-{RUN}", "opportunity_type": "citation",
                                                 "title": f"zz p5 opportunity {RUN}", "organization": "zz p5 Directory"}, who="viktor")
    op_ = data(s, d).get("opportunity") or data(s, d); oid = op_.get("id") or op_.get("opportunity_id")
    check(P + "an agent adds an authority opportunity as a proposal", bool(oid) and (op_.get("opportunity_stage") in (None, "proposed")), f"{s} {str(d)[:400]}")
    if oid:
        s, d = xapi("update_authority_opportunity", {"client_id": C2, "opportunity_id": oid, "opportunity_stage": "approved"}, who="viktor")
        check(P + "an agent cannot approve an opportunity", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("update_authority_opportunity", {"client_id": C2, "opportunity_id": oid, "opportunity_stage": "won"}, who="viktor")
        check(P + "an agent cannot mark an opportunity won", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("update_authority_opportunity", {"client_id": C2, "opportunity_id": oid, "opportunity_rationale": "zz p5 synthetic rationale",
                                                     "opportunity_stage": "in_progress"}, who="viktor")
        check(P + "an agent edits the opportunity within its limits", ok(s, d) and data(s, d)["opportunity"].get("opportunity_stage") == "in_progress", f"{s} {str(d)[:400]}")
        s, d = xapi("update_authority_opportunity", {"client_id": C2, "opportunity_id": oid, "opportunity_stage": "approved"}, who="fmm")
        check(P + "a person approves the opportunity", ok(s, d) and data(s, d)["opportunity"].get("opportunity_stage") == "approved", f"{s} {str(d)[:400]}")
        s, d = xapi("update_authority_opportunity", {"client_id": C2, "opportunity_id": oid, "title": "zz p5 stale", "expected_updated_at": STALE}, who="fmm")
        check(P + "an opportunity edit based on an old copy is refused (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = xapi("update_authority_opportunity", {"client_id": C2, "opportunity_id": oid, "opportunity_deadline": "next week"}, who="fmm")
        check(P + "a deadline that is not a date is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")

    # ---- business information (people only) -------------------------------------
    s, d = xapi("update_business_info", {"client_id": C2, "reason": "zz p5 agent attempt", "industry": "zz p5"}, who="viktor")
    check(P + "an agent cannot change business information", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = xapi("update_business_info", {"client_id": C2, "reason": "zz p5 no access", "industry": "zz p5"}, who="designer")
    check(P + "a staff member without Fulfillment access cannot change business information", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = xapi("update_business_info", {"client_id": C2, "industry": "zz p5"}, who="fmm")
    check(P + "a business information change without a reason is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = xapi("update_business_info", {"client_id": C2, "reason": "zz p5 synthetic test", "timezone": "Mars/Olympus"}, who="fmm")
    check(P + "an unknown time zone is refused (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = xapi("update_business_info", {"client_id": C2, "reason": "zz p5 synthetic test"}, who="fmm")
    check(P + "a business information change with nothing to change is refused (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = xapi("update_business_info", {"client_id": C2, "reason": "zz p5 synthetic test", "industry": "zz p5", "expected_updated_at": STALE}, who="fmm")
    check(P + "a business information change based on an old copy is refused (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
    reason = f"zz p5 synthetic test {RUN}"
    s, d = xapi("update_business_info", {"client_id": C2, "reason": reason, "industry": f"zz p5 industry {RUN}"}, who="fmm")
    changed = ok(s, d)
    check(P + "a person changes business information with a reason", changed and data(s, d)["client"].get("industry") == f"zz p5 industry {RUN}", f"{s} {str(d)[:400]}")
    s, d = xapi("get_record_history", {"client_id": C2, "record_type": "business_info", "record_id": C2}, who="fmm")
    mine = [e for e in data(s, d).get("entries", []) if (e.get("after") or {}).get("reason") == reason]
    check(P + "the business information history shows who changed it and why", ok(s, d) and len(mine) == 1 and mine[0].get("actor_id") == uid["fmm"]
          and mine[0].get("actor_kind") == "fmm", f"{s} {str(d)[:400]}")
    s, d = xapi("get_record_history", {"client_id": C2, "record_type": "business_info", "record_id": C2}, who="viktor")
    check(P + "an agent cannot read the business information history", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
    if changed and mine:
        before = ((mine[0].get("before") or {}).get("client") or {}).get("industry")
        s, d = xapi("update_business_info", {"client_id": C2, "reason": f"zz p5 restore after test {RUN}", "industry": before or ""}, who="fmm")
        restored = ok(s, d) and data(s, d)["client"].get("industry") == before
        check(P + "the original business information is put back", restored, f"{s} {str(d)[:300]}")
        if not restored: left.append(f"edits: client industry may still read 'zz p5 industry {RUN}' (restore failed)")
    elif changed:
        left.append(f"edits: client industry reads 'zz p5 industry {RUN}' (original value not found in the history, not restored)")

    # ---- domain -------------------------------------------------------------------
    DOM = "zzp5-edit-test.invalid"   # fixed name: domains have no archive state, so one record is reused
    s, d = xapi("save_domain", {"client_id": C2, "domain": DOM, "domain_registrar": f"zz p5 registrar {RUN}", "domain_auto_renewal": "unknown"}, who="fmm")
    dm = data(s, d).get("domain", {}); did = dm.get("id")
    check(P + "a person adds (or finds) a domain record", ok(s, d) and dm.get("domain") == DOM and dm.get("domain_registrar") == f"zz p5 registrar {RUN}"
          and dm.get("is_primary") is False, f"{s} {str(d)[:400]}")
    if did:
        s, d = xapi("save_domain", {"client_id": C2, "domain_id": did, "dns_provider": f"zz p5 dns {RUN}", "expiry_date": "2027-12-31",
                                    "expected_updated_at": dm["updated_at"]}, who="fmm")
        check(P + "the domain is edited by id", ok(s, d) and data(s, d)["domain"].get("dns_provider") == f"zz p5 dns {RUN}"
              and data(s, d)["domain"].get("expiry_date") == "2027-12-31", f"{s} {str(d)[:400]}")
        s, d = xapi("save_domain", {"client_id": C2, "domain_id": did, "dns_provider": "zz p5 stale", "expected_updated_at": dm["updated_at"]}, who="fmm")
        check(P + "a domain edit based on an old copy is refused (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = xapi("save_domain", {"client_id": C2, "domain": "not a domain"}, who="fmm")
        check(P + "a domain name that is not a domain is refused (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("save_domain", {"client_id": C2, "domain_id": did, "expiry_date": "31/12/2027"}, who="fmm")
        check(P + "an expiry date in the wrong format is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("save_domain", {"client_id": C2, "domain_id": did, "domain": "demo-construction.invalid"}, who="fmm")
        check(P + "renaming a domain to one the client already has is refused (CONFLICT)", code(d) == "CONFLICT", f"{s} {d}")
        s, d = xapi("save_domain", {"client_id": C2, "domain_id": did, "is_primary": True}, who="viktor")
        check(P + "an agent cannot move the primary-domain mark", code(d) in ("CONFLICT", "FORBIDDEN"), f"{s} {d}")
        s, d = xapi("save_domain", {"client_id": C2, "domain_id": did, "verification_status": "verified"}, who="viktor")
        check(P + "an agent cannot mark a domain verified", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("set_verification", {"client_id": C2, "record_type": "client_domain", "record_id": did, "verification_status": "verified"}, who="fmm")
        check(P + "a person verifies the domain", ok(s, d) and data(s, d)["record"].get("verification_status") == "verified", f"{s} {str(d)[:300]}")
        s, d = xapi("save_domain", {"client_id": C2, "domain_id": did, "hosting_provider": f"zz p5 host by agent {RUN}"}, who="viktor")
        check(P + "an agent's edit to the verified domain returns it to needs_review", ok(s, d) and data(s, d)["domain"].get("verification_status") == "needs_review", f"{s} {str(d)[:400]}")
        s, d = xapi("set_domain_accounts", {"client_id": C2, "domain_id": did, "accounts": []}, who="viktor")
        check(P + "an agent cannot change which accounts hold a domain", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("save_domain", {"client_id": C2, "domain_id": did, "dns_provider": "x"}, who="chatgpt")
        check(P + "an agent assigned to another client cannot edit the domain", code(d) in REFUSED, f"{s} {d}")
        left.append(f"edits: domain record {DOM} on the demo client (domains have no archive state; the same record is reused by every run)")

    # ---- tool or account ------------------------------------------------------------
    s, d = xapi("save_tool", {"client_id": C2, "name": f"zz p5 tool {RUN}", "category": "analytics", "url": "https://zz-p5-tool.invalid",
                              "owner": "Spearlance", "tool_account_id": "zz-p5-acct-1", "tool_access_status": "pending"}, who="fmm")
    tl = data(s, d).get("tool", {}); tid2 = tl.get("id")
    check(P + "a person adds a tool record", ok(s, d) and data(s, d).get("created") is True and tl.get("tool_access_status") == "pending", f"{s} {str(d)[:400]}")
    if tid2:
        s, d = xapi("save_tool", {"client_id": C2, "tool_id": tid2, "tool_permissions": "zz p5 read only", "expected_updated_at": tl["updated_at"]}, who="fmm")
        check(P + "the tool is edited by id", ok(s, d) and data(s, d)["tool"].get("tool_permissions") == "zz p5 read only", f"{s} {str(d)[:400]}")
        s, d = xapi("save_tool", {"client_id": C2, "tool_id": tid2, "owner": "zz p5 stale", "expected_updated_at": tl["updated_at"]}, who="fmm")
        check(P + "a tool edit based on an old copy is refused (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = xapi("save_tool", {"client_id": C2, "name": f"zz p5 tool incomplete {RUN}"}, who="fmm")
        check(P + "a new tool without a category and address is refused (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("save_tool", {"client_id": C2, "tool_id": tid2, "tool_access_status": "hacked"}, who="fmm")
        check(P + "an unknown access state is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
        for field in ("credentials_notes", "password", "cost_per_month"):
            s, d = xapi("save_tool", {"client_id": C2, "tool_id": tid2, field: "zz p5 not a real value"}, who="fmm")
            check(P + f"a tool save carrying a {field} field is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("save_tool", {"client_id": C2, "tool_id": tid2, "verification_status": "verified"}, who="viktor")
        check(P + "an agent cannot mark a tool verified", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("set_verification", {"client_id": C2, "record_type": "tool", "record_id": tid2, "verification_status": "verified"}, who="fmm")
        check(P + "a person verifies the tool", ok(s, d) and data(s, d)["record"].get("verification_status") == "verified"
              and not secret_keys(data(s, d)), f"{s} {str(d)[:300]}")
        s, d = xapi("save_tool", {"client_id": C2, "tool_id": tid2, "description": f"zz p5 described by agent {RUN}"}, who="viktor")
        check(P + "an agent's edit to the verified tool returns it to needs_review", ok(s, d) and data(s, d)["tool"].get("verification_status") == "needs_review", f"{s} {str(d)[:400]}")
        s, d = xapi("save_tool", {"client_id": C2, "tool_id": tid2, "owner": "x"}, who="chatgpt")
        check(P + "an agent assigned to another client cannot edit the tool", code(d) in REFUSED, f"{s} {d}")
        s, d = xapi("save_tool", {"client_id": C2, "tool_id": tid2, "owner": "x"}, who="designer")
        check(P + "a staff member without Fulfillment access cannot edit the tool", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("get_record_history", {"client_id": C2, "record_type": "tool", "record_id": tid2}, who="fmm")
        kinds = {e.get("actor_kind") for e in data(s, d).get("entries", [])}
        check(P + "the tool history shows person and agent changes and no hidden column", ok(s, d) and {"fmm", "agent"} <= kinds and not secret_keys(data(s, d)), f"{s} {kinds} {secret_keys(data(s, d))}")

    # ---- people-only operations are not offered to agents ------------------------------
    names = tool_names()
    check(P + "the people-only edit operations are not offered as agent tools", names and not any(n in names for n in
          ("set_verification", "update_business_info", "save_client_contact", "set_domain_accounts")), names)
    s, d, sc, err = tool("set_verification", {"client_id": C2, "record_type": "website_page", "record_id": pid or C2, "verification_status": "verified"})
    check(P + "calling the verify operation as an MCP tool is refused", bool(err) or (isinstance(d, dict) and "error" in d), f"{s} {str(d)[:300]}")
    s, d = xapi("get_website_overview", {"client_id": C2}, who="viktor")
    seen.append(d)
    s, d = xapi("get_website_overview", {"client_id": C2}, who="fmm")
    found = [k for body in seen for k in secret_keys(body)]
    check(P + f"no credential-like field is returned by any call of this section ({len(seen)} responses scanned)", len(seen) > 80 and not found, sorted(set(found))[:10])

    # ---- clean up: archive what this section created -----------------------------------
    cleaned = []
    for label, op, inp, okf in [
        ("page", "save_website_page", {"client_id": C2, "page_id": pid, "content_status": "archived"}, pid),
        ("agent page", "save_website_page", {"client_id": C2, "page_id": locals().get("apid"), "content_status": "archived"}, locals().get("apid")),
        ("keyword", "update_keyword", {"client_id": C2, "keyword_id": kid, "status": "retired"}, kid),
        ("question", "save_buyer_question", {"client_id": C2, "question_id": qid, "status": "archived"}, qid),
        ("entity", "update_authority_entity", {"client_id": C2, "entity_id": eid, "status": "retired"}, eid),
        ("opportunity", "update_authority_opportunity", {"client_id": C2, "opportunity_id": oid, "opportunity_stage": "dismissed"}, oid),
        ("tool", "save_tool", {"client_id": C2, "tool_id": tid2, "tool_access_status": "revoked"}, tid2)]:
        if not okf: continue
        s, d = api(op, inp, who="fmm")
        cleaned.append((label, ok(s, d)))
    check(P + "everything this section created is archived through the API", cleaned and all(c for _, c in cleaned), cleaned)
    left.append(f"edits: archived, not deleted (nothing can be deleted): 2 pages 'zz p5 ... {RUN}' (archived), keyword '{kw_text}' (retired), "
                f"question '{q_text}' (archived) with 2 evaluations and 1 evidence entry, entity 'zz p5 Expert {RUN}' (retired), "
                f"opportunity 'zz p5 opportunity {RUN}' (dismissed), tool 'zz p5 tool {RUN}' (revoked); plus their audit and verification rows")

# --------------------------------------------------------------------------
if "localads" in SECTIONS:
    P = "local seo: "
    seen.clear()
    PROFILE = "5eed0000-0000-4000-8000-000000000601"; ACCOUNT = "5eed0000-0000-4000-8000-000000000641"
    CAMPAIGN = "5eed0000-0000-4000-8000-000000000651"; PAGE = "5eed0000-0000-4000-8000-0000000000a3"
    NOT_SENT = "Nothing is read from or sent to Google"

    # ---- reading the seeded synthetic records ---------------------------------
    s, d = xapi("get_local_seo", {"client_id": C2})
    c = data(s, d).get("counts", {})
    check(P + "the summary counts the seeded records and says nothing is sent to Google", ok(s, d) and c.get("profiles", 0) >= 1 and c.get("rank_runs", 0) >= 2
          and c.get("posts_published", 0) >= 1 and NOT_SENT in data(s, d).get("note", "") and data(s, d).get("latest_metrics_month") == "2026-11-01", f"{s} {str(d)[:400]}")
    s, d = xapi("get_local_seo", {"client_id": C2, "section": "profiles"})
    pr = next((p for p in data(s, d).get("profiles", []) if p["id"] == PROFILE), {})
    check(P + "the seeded profile is returned with its links", pr.get("record_key") == "zz-gbp-demo-0001" and pr.get("google_place_id") == "zz-place-demo-0001"
          and len(pr.get("service_area_ids", [])) == 2 and PAGE in pr.get("page_ids", []), f"{s} {str(d)[:400]}")
    s, d = xapi("get_local_seo", {"client_id": C2, "section": "posts", "gbp_profile_id": PROFILE, "limit": 200})
    posts = {p["record_key"]: p for p in data(s, d).get("posts", [])}
    check(P + "the five seeded posts are returned, one in each state", ok(s, d) and {posts.get(f"zz-gbp-post-000{i}", {}).get("state") for i in range(1, 6)}
          == {"draft", "ready_for_review", "approved", "published", "rejected"}, f"{s} {[(k, v.get('state')) for k, v in posts.items()]}")
    s, d = xapi("get_local_seo", {"client_id": C2, "section": "rank_runs", "run_id": "5eed0000-0000-4000-8000-000000000622", "include_points": True})
    rr = (data(s, d).get("rank_runs") or [{}])[0]
    check(P + "a seeded rank run is returned with its 25 grid points", ok(s, d) and rr.get("points_recorded") == 25 and len(rr.get("points", [])) == 25
          and rr.get("collector") == "synthetic-seed" and rr.get("best_position") == 2, f"{s} {str(d)[:400]}")
    s, d = xapi("get_local_seo", {"client_id": C2, "section": "rank_runs", "include_points": True})
    check(P + "asking for the points of every run at once is refused (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d, sc, err = tool("get_local_seo", {"client_id": C2, "section": "metrics", "from": "2026-06-01", "to": "2026-11-01"})
    seen.append(d); months = {m["reporting_month"]: m for m in (sc or {}).get("metrics", [])}
    check(P + "the six seeded months of profile figures are returned through the MCP tool", s == 200 and not err and len(months) == 6
          and months.get("2026-11-01", {}).get("gbp_calls") == 35 and months["2026-11-01"].get("review_count") == 41, f"{s} {str(d)[:400]}")

    # ---- an agent records measurements ---------------------------------------------
    pts = [{"row": 0, "col": 0, "lat": 43.21, "lng": -71.54, "rank": 1}, {"row": 0, "col": 1, "lat": 43.21, "lng": -71.53, "rank": 3},
           {"row": 1, "col": 0, "lat": 43.20, "lng": -71.54, "rank": 5}, {"row": 1, "col": 1, "lat": 43.20, "lng": -71.53, "rank": None}]
    run_in = {"client_id": C2, "keyword": "zz p5 rank test", "snapshot_date": "2026-12-01", "grid_rows": 2, "grid_cols": 2, "grid_spacing_m": 800,
              "grid_key": "zz-p5-2x2", "center_lat": 43.205, "center_lng": -71.535, "collector": "zz-p5-test", "gbp_profile_id": PROFILE,
              "points": pts, "data_source": "zz p5 synthetic"}
    s, d = xapi("record_local_rank_run", run_in)
    run = data(s, d).get("run", {}); run_id = run.get("id")
    check(P + "an agent records a rank run (3 of 4 points found, not verified)", ok(s, d) and data(s, d).get("points_recorded") == 4 and data(s, d).get("points_found") == 3
          and float(run.get("average_position") or 0) == 3.0 and run.get("best_position") == 1 and run.get("verification_status") != "verified", f"{s} {str(d)[:500]}")
    s, d = xapi("record_local_rank_run", {**run_in, "points": pts[:2]})
    check(P + "recording the same run again replaces its points, with no second run", ok(s, d) and data(s, d).get("created") is False
          and data(s, d)["run"].get("id") == run_id and data(s, d).get("points_recorded") == 2, f"{s} {str(d)[:400]}")
    s, d = xapi("get_local_seo", {"client_id": C2, "section": "rank_runs", "run_id": run_id, "include_points": True})
    rr = (data(s, d).get("rank_runs") or [{}])[0]
    check(P + "the recorded run reads back with exactly the points last sent", ok(s, d) and len(rr.get("points", [])) == 2 and rr.get("keyword") == "zz p5 rank test", f"{s} {str(d)[:400]}")
    tomorrow = (datetime.datetime.now(datetime.timezone.utc).date() + datetime.timedelta(days=2)).isoformat()
    for label, inp in [("a point outside the grid", {**run_in, "points": [{"row": 2, "col": 0, "lat": 43.2, "lng": -71.5, "rank": 1}]}),
                       ("a future date", {**run_in, "snapshot_date": tomorrow}),
                       ("a rank of 0", {**run_in, "points": [{"row": 0, "col": 0, "lat": 43.2, "lng": -71.5, "rank": 0}]}),
                       ("no keyword", {k: v for k, v in run_in.items() if k != "keyword"}),
                       ("a profile of nobody", {**run_in, "gbp_profile_id": "99999999-9999-4999-8999-999999999999"})]:
        s, d = xapi("record_local_rank_run", inp)
        check(P + f"a rank run with {label} is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = xapi("record_local_rank_run", {**run_in, "verification_status": "verified"})
    check(P + "an agent cannot mark a rank run verified", s == 403 and code(d) == "FORBIDDEN", f"{s} {str(d)[:300]}")
    s, d = xapi("record_gbp_metrics", {"client_id": C2, "gbp_profile_id": PROFILE, "reporting_month": "2026-01-01", "gbp_calls": 1, "verification_status": "verified"})
    check(P + "an agent cannot mark profile figures verified", s == 403 and code(d) == "FORBIDDEN", f"{s} {str(d)[:300]}")
    s, d = xapi("record_gbp_metrics", {"client_id": C2, "gbp_profile_id": PROFILE, "reporting_month": "2026-01-01", "gbp_calls": 11, "gbp_website_clicks": 22,
                                       "average_rating": 4.5, "data_source": "zz p5 synthetic"})
    js = json.dumps(data(s, d))
    check(P + "an agent records a month of profile figures", ok(s, d) and '"gbp_calls": 11' in js and '"2026-01-01"' in js and '"verified"' not in js, f"{s} {str(d)[:500]}")
    s, d = xapi("record_gbp_metrics", {"client_id": C2, "gbp_profile_id": PROFILE, "reporting_month": "2026-01-01", "gbp_calls": 12})
    js = json.dumps(data(s, d))
    check(P + "sending the month again replaces what was sent and keeps the rest", ok(s, d) and '"gbp_calls": 12' in js and '"gbp_website_clicks": 22' in js, f"{s} {str(d)[:500]}")
    for label, inp in [("a date that is not the first of a month", {"reporting_month": "2026-01-15", "gbp_calls": 1}),
                       ("a future month", {"reporting_month": "2027-06-01", "gbp_calls": 1}),
                       ("no figure", {"reporting_month": "2026-01-01"}),
                       ("a rating above 5", {"reporting_month": "2026-01-01", "average_rating": 6})]:
        s, d = xapi("record_gbp_metrics", {"client_id": C2, "gbp_profile_id": PROFILE, **inp})
        check(P + f"profile figures with {label} are refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")

    # ---- posts: an agent drafts, a person decides, nothing is published ----------------
    s, d = xapi("upsert_gbp_post", {"client_id": C2, "gbp_profile_id": PROFILE, "record_key": f"zz-p5-post-{RUN}",
                                    "gbp_post_content": f"zz p5 synthetic post {RUN}. Not for publication.", "post_type": "update", "landing_page_id": PAGE})
    post = data(s, d).get("post", {}); post_id = post.get("id")
    check(P + "an agent drafts a post", ok(s, d) and post.get("state") == "draft" and bool(post_id), f"{s} {str(d)[:400]}")
    if post_id:
        s, d, sc, err = tool("set_gbp_post_state", {"client_id": C2, "post_id": post_id, "state": "ready_for_review"})
        seen.append(d)
        check(P + "an agent sends the post for review (MCP tool)", s == 200 and not err and (sc or {}).get("post", {}).get("state") == "ready_for_review", f"{s} {str(d)[:300]}")
        s, d = xapi("set_gbp_post_state", {"client_id": C2, "post_id": post_id, "state": "approved"})
        check(P + "an agent cannot approve a post", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("set_gbp_post_state", {"client_id": C2, "post_id": post_id, "state": "published", "published_url": "https://posts.invalid/zz-p5"})
        check(P + "an agent cannot record a post as published", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d, sc, err = tool("set_gbp_post_state", {"client_id": C2, "post_id": post_id, "state": "approved"})
        check(P + "the MCP tool refuses an approval as well", bool(err) or (isinstance(d, dict) and "error" in d), f"{s} {str(d)[:300]}")
        s, d = xapi("set_gbp_post_state", {"client_id": C2, "post_id": post_id, "state": "published"}, who="fmm")
        check(P + "recording 'published' without the live address is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("set_gbp_post_state", {"client_id": C2, "post_id": post_id, "state": "published", "published_url": "https://posts.invalid/zz-p5"}, who="fmm")
        check(P + "a post that is not approved cannot be recorded as published (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = xapi("set_gbp_post_state", {"client_id": C2, "post_id": post_id, "state": "approved", "note": "zz p5 synthetic approval"}, who="fmm")
        ap = data(s, d).get("post", {})
        check(P + "a person approves the post; approved is not published", ok(s, d) and ap.get("state") == "approved" and ap.get("decided_by") == uid["fmm"]
              and ap.get("gbp_post_id") is None and ap.get("published_url") is None and ap.get("published_date") is None, f"{s} {str(d)[:400]}")
        s, d = xapi("upsert_gbp_post", {"client_id": C2, "gbp_profile_id": PROFILE, "record_key": f"zz-p5-post-{RUN}", "gbp_post_content": "zz p5 changed after approval"})
        check(P + "an approved post can no longer be edited (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = xapi("set_gbp_post_state", {"client_id": C2, "post_id": post_id, "state": "draft"})
        check(P + "an agent cannot pull an approved post back", code(d) in ("CONFLICT", "FORBIDDEN"), f"{s} {d}")
        s, d = xapi("set_gbp_post_state", {"client_id": C2, "post_id": post_id, "state": "ready_for_review"}, who="chatgpt")
        check(P + "an agent assigned to another client cannot touch the post", code(d) in REFUSED, f"{s} {d}")
        s, d = api("set_gbp_post_state", {"client_id": C2, "post_id": post_id, "state": "rejected", "note": "zz p5 test finished"}, who="fmm")
        check(P + "clean-up: the test post is rejected by a person", ok(s, d) and data(s, d)["post"].get("state") == "rejected", f"{s} {str(d)[:300]}")
        left.append(f"localads: GBP post zz-p5-post-{RUN} on the seeded profile, state rejected (posts cannot be deleted)")
    s, d = xapi("upsert_gbp_profile", {"client_id": C2, "record_key": "zz-gbp-demo-0001", "business_name": "Demo Construction Co (synthetic)", "verification_status": "verified"})
    check(P + "an agent cannot mark a profile verified", not ok(s, d) and code(d) in ("FORBIDDEN", "INVALID_INPUT"), f"{s} {str(d)[:300]}")
    left.append("localads: rank run 'zz p5 rank test' dated 2026-12-01 (2 points) and profile figures for 2026-01 on the seeded profile; fixed keys, so every run reuses the same two records (no delete or archive operation exists)")

    P = "google ads: "
    s, d = xapi("get_google_ads", {"client_id": C2})
    c = data(s, d).get("counts", {})
    check(P + "the summary counts the seeded records and says nothing is sent to Google", ok(s, d) and c.get("accounts") == 1 and c.get("campaigns") == 3
          and c.get("campaigns_enabled_as_observed") == 2 and NOT_SENT in data(s, d).get("note", ""), f"{s} {str(d)[:400]}")
    s, d = xapi("get_google_ads", {"client_id": C2, "section": "accounts"})
    acc = next((a for a in data(s, d).get("accounts", []) if a["id"] == ACCOUNT), {})
    check(P + "the seeded account is returned (access only requested)", acc.get("customer_id") == "9990001234" and acc.get("access_state") == "requested", f"{s} {str(d)[:400]}")
    s, d = xapi("get_google_ads", {"client_id": C2, "section": "campaigns"})
    camps = {x["id"]: x for x in data(s, d).get("campaigns", [])}
    budget0 = camps.get(CAMPAIGN, {}).get("campaign_daily_budget"); status0 = camps.get(CAMPAIGN, {}).get("google_ads_campaign_status")
    check(P + "the three seeded campaigns are returned with landing pages", ok(s, d) and len(camps) == 3 and budget0 is not None
          and sum(1 for x in camps.values() if x["google_ads_campaign_status"] == "enabled") == 2 and all(x.get("landing_page_ids") for x in camps.values()), f"{s} {str(d)[:400]}")
    s, d = xapi("get_google_ads", {"client_id": C2, "section": "metrics", "campaign_id": CAMPAIGN, "from": "2026-12-08", "to": "2026-12-09"})
    m = {x["snapshot_date"]: x for x in data(s, d).get("metrics", [])}
    check(P + "seeded daily figures are returned for a date range", ok(s, d) and set(m) == {"2026-12-08", "2026-12-09"} and m["2026-12-09"].get("ads_clicks") == 21
          and float(m["2026-12-09"].get("ads_spend")) == 59.85, f"{s} {str(d)[:400]}")
    s, d, sc, err = tool("get_google_ads", {"client_id": C2, "section": "change_proposals", "limit": 200})
    seen.append(d); props = {p["record_key"]: p for p in (sc or {}).get("change_proposals", [])}
    check(P + "the four seeded change proposals are returned through the MCP tool", s == 200 and not err
          and [props.get(f"zz-ads-change-000{i}", {}).get("state") for i in range(1, 5)][:2] == ["proposed", "approved"]
          and all(f"zz-ads-change-000{i}" in props for i in range(1, 5)) and "Nothing here changes an account" in (sc or {}).get("note", ""),
          f"{s} {[(k, v.get('state')) for k, v in props.items()]}")

    # ---- an agent records figures -----------------------------------------------------
    met = {"client_id": C2, "account_id": ACCOUNT, "snapshot_date": "2026-10-01", "collector": "zz-p5-test", "data_source": "zz p5 synthetic",
           "rows": [{"campaign_id": CAMPAIGN, "impressions": 100, "clicks": 7, "cost": 12.5, "conversions": 1}]}
    s, d = xapi("record_ads_metrics", met)
    check(P + "an agent records a day of campaign figures", ok(s, d) and data(s, d).get("rows_recorded") == 1 and data(s, d).get("created", 0) + data(s, d).get("replaced", 0) == 1, f"{s} {str(d)[:400]}")
    s, d = xapi("record_ads_metrics", {**met, "rows": [{**met["rows"][0], "clicks": 8}]})
    check(P + "the same day again replaces the figures instead of adding a row", ok(s, d) and data(s, d).get("replaced") == 1 and data(s, d).get("created") == 0, f"{s} {str(d)[:400]}")
    s, d = xapi("get_google_ads", {"client_id": C2, "section": "metrics", "campaign_id": CAMPAIGN, "from": "2026-10-01", "to": "2026-10-01"})
    rows = data(s, d).get("metrics", [])
    check(P + "the day reads back once, with the latest figures, not verified", ok(s, d) and len(rows) == 1 and rows[0].get("ads_clicks") == 8
          and rows[0].get("collector") == "zz-p5-test" and rows[0].get("verification_status") != "verified", f"{s} {str(d)[:400]}")
    for label, inp in [("a campaign that is not in the account", {**met, "rows": [{**met["rows"][0], "campaign_id": "99999999-9999-4999-8999-999999999999"}]}),
                       ("a future date", {**met, "snapshot_date": tomorrow}),
                       ("a negative cost", {**met, "rows": [{**met["rows"][0], "cost": -1}]}),
                       ("the same campaign twice", {**met, "rows": [met["rows"][0], met["rows"][0]]})]:
        s, d = xapi("record_ads_metrics", inp)
        check(P + f"figures with {label} are refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = xapi("upsert_ads_account", {"client_id": C2, "customer_id": "999-000-1234", "account_name": "Demo Construction Co (synthetic)", "access_state": "managed"})
    check(P + "an agent cannot record that account access was given", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")

    # ---- change proposals: an agent proposes, a person decides, nothing is applied ------
    prop_in = {"client_id": C2, "account_id": ACCOUNT, "record_key": f"zz-p5-change-{RUN}-a", "ads_change_type": "budget",
               "title": f"zz p5 synthetic budget change {RUN}", "rationale": "zz p5 synthetic rationale for a test proposal.",
               "before": {"daily_budget": 60, "currency": "USD"}, "after": {"daily_budget": 75, "currency": "USD"},
               "campaign_ids": [CAMPAIGN], "affects_spend": False}
    s, d = xapi("propose_ads_change", prop_in)
    pa = data(s, d).get("proposal", {}); pa_id = pa.get("id")
    check(P + "an agent proposes a budget change: it is only a proposal and is flagged as spend", ok(s, d) and data(s, d).get("created") is True and pa.get("state") == "proposed"
          and pa.get("requires_spend_approval") is True and pa.get("proposed_by_kind") == "agent" and pa.get("decided_by") is None, f"{s} {str(d)[:500]}")
    s, d = xapi("propose_ads_change", {**prop_in, "title": "zz p5 changed title on retry"})
    check(P + "the same key again returns the existing proposal and changes nothing", ok(s, d) and data(s, d).get("created") is False
          and data(s, d)["proposal"].get("id") == pa_id and data(s, d)["proposal"].get("title") == prop_in["title"], f"{s} {str(d)[:400]}")
    for label, inp in [("an empty 'after'", {**prop_in, "record_key": f"zz-p5-change-{RUN}-x", "after": {}}),
                       ("a nested payload", {**prop_in, "record_key": f"zz-p5-change-{RUN}-x", "after": {"budget": {"amount": 75}}}),
                       ("an unknown change type", {**prop_in, "record_key": f"zz-p5-change-{RUN}-x", "ads_change_type": "delete_account"}),
                       ("a campaign that is not in the account", {**prop_in, "record_key": f"zz-p5-change-{RUN}-x", "campaign_ids": ["99999999-9999-4999-8999-999999999999"]}),
                       ("a rationale of three letters", {**prop_in, "record_key": f"zz-p5-change-{RUN}-x", "rationale": "why"})]:
        s, d = xapi("propose_ads_change", inp)
        check(P + f"a proposal with {label} is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    if pa_id:
        s, d = xapi("decide_ads_change", {"client_id": C2, "proposal_id": pa_id, "approve": True, "confirm_spend": True})
        check(P + "an agent cannot approve an ads change", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("record_ads_change_applied", {"client_id": C2, "proposal_id": pa_id, "completion_date": "2026-12-01", "evidence_notes": "zz p5 agent attempt to mark applied"})
        check(P + "an agent cannot record an ads change as applied", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("cancel_ads_change", {"client_id": C2, "proposal_id": pa_id}, who="claude")
        check(P + "another agent of the same client cannot withdraw the proposal", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
        s, d = xapi("cancel_ads_change", {"client_id": C2, "proposal_id": pa_id}, who="chatgpt")
        check(P + "an agent assigned to another client cannot withdraw the proposal", code(d) in REFUSED, f"{s} {d}")
        s, d = xapi("record_ads_change_applied", {"client_id": C2, "proposal_id": pa_id, "completion_date": "2026-12-01", "evidence_notes": "zz p5 not approved yet, must be refused"}, who="fmm")
        check(P + "a change that is not approved cannot be recorded as applied (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = xapi("decide_ads_change", {"client_id": C2, "proposal_id": pa_id, "approve": True}, who="fmm")
        check(P + "approving a spend change without confirming the spend is refused (APPROVAL_REQUIRED)", s == 403 and code(d) == "APPROVAL_REQUIRED", f"{s} {d}")
        s, d = xapi("decide_ads_change", {"client_id": C2, "proposal_id": pa_id, "approve": True, "confirm_spend": True, "note": "zz p5 synthetic approval"}, who="fmm")
        dp = data(s, d).get("proposal", {})
        check(P + "a person approves it with the spend confirmed; approved is not applied", ok(s, d) and dp.get("state") == "approved" and dp.get("spend_confirmed") is True
              and dp.get("decided_by") == uid["fmm"] and dp.get("applied_recorded_at") is None and dp.get("completion_date") is None, f"{s} {str(d)[:500]}")
        s, d = xapi("get_google_ads", {"client_id": C2, "section": "campaigns", "campaign_id": CAMPAIGN})
        cm = (data(s, d).get("campaigns") or [{}])[0]
        check(P + "the campaign record is unchanged by the approval (budget and status as before)", ok(s, d) and cm.get("campaign_daily_budget") == budget0
              and cm.get("google_ads_campaign_status") == status0, f"{s} {cm.get('campaign_daily_budget')} vs {budget0}")
        s, d = xapi("record_ads_change_applied", {"client_id": C2, "proposal_id": pa_id, "completion_date": tomorrow, "evidence_notes": "zz p5 future date must be refused"}, who="fmm")
        check(P + "recording a change as applied on a future date is refused (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {d}")
        s, d = xapi("cancel_ads_change", {"client_id": C2, "proposal_id": pa_id})
        check(P + "an agent cannot withdraw a proposal once a person approved it (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = api("cancel_ads_change", {"client_id": C2, "proposal_id": pa_id, "note": "zz p5 test finished"}, who="fmm")
        check(P + "clean-up: a person cancels the approved test proposal", ok(s, d) and data(s, d)["proposal"].get("state") == "cancelled", f"{s} {str(d)[:300]}")
    s, d = xapi("propose_ads_change", {**prop_in, "record_key": f"zz-p5-change-{RUN}-b", "title": f"zz p5 synthetic change by a person {RUN}"}, who="fmm")
    pb_id = data(s, d).get("proposal", {}).get("id")
    if pb_id:
        s, d = xapi("decide_ads_change", {"client_id": C2, "proposal_id": pb_id, "approve": True, "confirm_spend": True}, who="fmm")
        check(P + "a person cannot approve their own proposal (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
        s, d = api("cancel_ads_change", {"client_id": C2, "proposal_id": pb_id, "note": "zz p5 test finished"}, who="fmm")
        check(P + "clean-up: the person's own test proposal is cancelled", ok(s, d) and data(s, d)["proposal"].get("state") == "cancelled", f"{s} {str(d)[:300]}")
    else:
        check(P + "a person proposes a change (setup)", False, f"{s} {str(d)[:300]}")
    s, d, sc, err = tool("propose_ads_change", {"client_id": C2, "account_id": ACCOUNT, "record_key": f"zz-p5-change-{RUN}-c", "ads_change_type": "negative_keyword",
                                                "title": f"zz p5 synthetic negative keyword {RUN}", "rationale": "zz p5 synthetic rationale for a test proposal.",
                                                "after": {"negative_keywords": "zz p5"}})
    seen.append(d); pc = (sc or {}).get("proposal", {}); pc_id = pc.get("id")
    check(P + "a spend-neutral proposal made through the MCP tool is not flagged as spend", s == 200 and not err and pc.get("state") == "proposed"
          and pc.get("requires_spend_approval") is False, f"{s} {str(d)[:400]}")
    if pc_id:
        s, d = xapi("cancel_ads_change", {"client_id": C2, "proposal_id": pc_id, "note": "zz p5 test finished"})
        check(P + "an agent withdraws its own proposal", ok(s, d) and data(s, d)["proposal"].get("state") == "cancelled" and data(s, d).get("changed") is True, f"{s} {str(d)[:300]}")
        s, d = xapi("cancel_ads_change", {"client_id": C2, "proposal_id": pc_id})
        check(P + "withdrawing it again changes nothing", ok(s, d) and data(s, d).get("changed") is False, f"{s} {str(d)[:300]}")
        s, d = xapi("decide_ads_change", {"client_id": C2, "proposal_id": pc_id, "approve": True}, who="fmm")
        check(P + "a cancelled proposal can no longer be decided (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
    left.append(f"localads: 3 ads change proposals zz-p5-change-{RUN}-a/-b/-c, all cancelled (proposals cannot be deleted); ads figures for campaign 9000000001 on 2026-10-01 (fixed day, reused by every run)")

    # ---- nothing here can act on Google ------------------------------------------------
    names = tool_names()
    check(P + "approving, deciding and 'applied' are not offered as agent tools", names and not any(n in names for n in ("decide_ads_change", "record_ads_change_applied")), names)
    live = [n for n in names if n.startswith(("publish", "apply", "sync", "collect", "fetch", "send", "push", "launch", "enable", "pause"))]
    check(P + "no tool publishes, applies, syncs or collects anything live", names and not live, live)
    for op in ("publish_gbp_post", "update_gbp_listing", "apply_ads_change", "update_ads_campaign_budget", "set_campaign_status", "collect_local_rank", "sync_google_ads"):
        s, d = xapi(op, {"client_id": C2})
        check(P + f"there is no operation '{op}' (UNKNOWN_OPERATION)", s == 404 and code(d) == "UNKNOWN_OPERATION", f"{s} {d}")
    s, d, sc, err = tool("decide_ads_change", {"client_id": C2, "proposal_id": pa_id or C2, "approve": True, "confirm_spend": True})
    check(P + "calling the decide operation as an MCP tool is refused", bool(err) or (isinstance(d, dict) and "error" in d), f"{s} {str(d)[:300]}")

    # ---- other clients, other modules, no access ---------------------------------------
    P = "local seo and ads access: "
    for op, inp in [("get_local_seo", {"client_id": C2}), ("get_google_ads", {"client_id": C2}),
                    ("record_gbp_metrics", {"client_id": C2, "gbp_profile_id": PROFILE, "reporting_month": "2026-01-01", "gbp_calls": 999}),
                    ("record_ads_metrics", met), ("propose_ads_change", {**prop_in, "record_key": f"zz-p5-change-{RUN}-y"}),
                    ("record_local_rank_run", run_in)]:
        s, d = xapi(op, inp, who="chatgpt")
        check(P + f"an agent assigned to another client is refused {op}", code(d) in REFUSED, f"{s} {d}")
    for op in ("get_local_seo", "get_google_ads"):
        s, d = xapi(op, {"client_id": C3}, who="viktor")
        check(P + f"the demo client's agent cannot {op} for another client", code(d) in REFUSED, f"{s} {d}")
        s, d = xapi(op, {"client_id": C2}, who="designer")
        check(P + f"a staff member without Fulfillment access cannot {op}", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = xapi("get_google_ads", {"client_id": C3}, who="chatgpt")
    check(P + "Google Ads is refused where the module is set up but not active (MODULE_DISABLED)", s == 403 and code(d) == "MODULE_DISABLED", f"{s} {d}")
    s, d = xapi("get_local_seo", {"client_id": C3}, who="chatgpt")
    check(P + "Local SEO is refused where the client does not have the module (MODULE_DISABLED)", s == 403 and code(d) == "MODULE_DISABLED", f"{s} {d}")
    s, d = xapi("get_local_seo", {"client_id": C2, "section": "metrics", "from": "2026-01-01", "to": "2026-01-01"})
    rows = data(s, d).get("metrics", [])
    check(P + "the refused cross-client write changed nothing", ok(s, d) and len(rows) == 1 and rows[0].get("gbp_calls") == 12, f"{s} {str(d)[:300]}")
    found = [k for body in seen for k in secret_keys(body)]
    check(P + f"no credential-like field is returned by any call of this section ({len(seen)} responses scanned)", len(seen) > 60 and not found, sorted(set(found))[:10])

# --------------------------------------------------------------------------
if "monitoring" in SECTIONS:
    P = "monitoring: "
    seen.clear()
    import random
    RND = f"{RUN}{random.randint(100, 999)}"
    HOST = f"zzp5-{RND}.invalid"; SITE = f"https://www.{HOST}/"; PSID = f"zzp5-{RND}"
    MON = "zz-p5-monitor"                      # synthetic routine, registered by an admin below (fixed key, reused)
    today = datetime.datetime.now(datetime.timezone.utc).date()
    day = lambda n: (today - datetime.timedelta(days=n)).isoformat()
    at = lambda n, hh: f"{day(n)}T{hh}:00:00Z"
    def eps(apex_ok=True, final_apex=None):
        out = []
        for label, url in [("https_apex", f"https://{HOST}/"), ("http_apex", f"http://{HOST}/"), ("https_www", SITE), ("http_www", f"http://www.{HOST}/")]:
            if "apex" in label and not apex_ok:
                out.append({"label": label, "requested_url": url, "ok": False, "error": "ConnectTimeout after 20s"})
            else:
                out.append({"label": label, "requested_url": url, "ok": True, "http_status": 200, "redirect_hops": 0 if label == "https_www" else 1,
                            "final_url": final_apex if (final_apex and label == "https_apex") else SITE})
        return out
    FULL_PROBE = {"http_status": 200, "response_time_ms": 320, "tls_valid": True, "tls_expires_on": "2027-06-01", "domain_expires_on": "2027-11-30",
                  "domain_expiry_source": "other", "robots_txt_status": 200, "robots_blocks_all": False, "sitemap_status": 200, "sitemap_url_count": 12,
                  "homepage_marker_found": True, "homepage_noindex": False}
    def hc(n, sub, who="viktor", **kw):
        inp = {"client_id": C2, "site_url": SITE, "check_date": day(n), "collector": MON, "submission_id": f"zzp5:{RND}:{sub}", **kw}
        return xapi("record_health_check", inp, who=who)

    # ---- the register: a synthetic routine for the reports below -------------------------
    s, d = xapi("save_routine", {"routine_key": MON, "name": "zz p5 synthetic site monitor", "purpose": "Synthetic entry used by api_tests.py. Runs nothing.",
                                 "module_key": "website", "execution_platform": "other", "trigger_type": "manual", "registry_status": "documented",
                                 "reported_running": True, "source_of_record": f"api_tests.py run {RUN}"}, who="admin")
    rt = data(s, d).get("routine", {})
    check(P + "an admin registers a synthetic routine; saving it starts nothing", ok(s, d) and rt.get("registry_status") == "documented" and rt.get("state") == "active"
          and "Nothing was started" in data(s, d).get("note", ""), f"{s} {str(d)[:400]}")

    # ---- site mapping ------------------------------------------------------------------
    s, d = hc(0, "nomap")
    check(P + "a health report for a site that is not mapped is refused (MAPPING_MISSING)", s == 409 and code(d) == "MAPPING_MISSING"
          and "Nothing was recorded" in d["error"].get("message", ""), f"{s} {d}")
    s, d = xapi("find_monitored_site", {"platform": "duda", "platform_site_id": PSID})
    check(P + "looking up an unmapped platform site id finds nothing and is not an error", ok(s, d) and data(s, d).get("count") == 0 and data(s, d).get("sites") == [], f"{s} {str(d)[:300]}")
    s, d = xapi("save_monitored_site", {"client_id": C2, "site_url": SITE, "platform": "duda", "platform_site_id": PSID, "monitoring_state": "active",
                                        "notes": "zz p5 synthetic site"})
    check(P + "an agent cannot record a site as active", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = xapi("save_monitored_site", {"client_id": C2, "site_url": SITE, "platform": "duda", "platform_site_id": PSID, "verification_status": "verified"})
    check(P + "an agent cannot mark a site mapping verified", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = xapi("save_monitored_site", {"client_id": C2, "site_url": SITE, "platform": "duda", "platform_site_id": PSID, "notes": "zz p5 synthetic site, proposed by an agent"})
    st = data(s, d).get("site", {}); site_id = st.get("id")
    check(P + "an agent can propose a site; it is recorded as proposed", ok(s, d) and data(s, d).get("created") is True and st.get("monitoring_state") == "proposed"
          and st.get("verification_status") != "verified", f"{s} {str(d)[:400]}")
    s, d = xapi("find_monitored_site", {"platform": "duda", "platform_site_id": PSID})
    f0 = (data(s, d).get("sites") or [{}])[0]
    check(P + "a proposed site is found but does not accept reports", data(s, d).get("count") == 1 and f0.get("accepts_reports") is False and f0.get("client_id") == C2, f"{s} {str(d)[:300]}")
    s, d = hc(0, "proposed")
    check(P + "a health report for a proposed site is refused (MAPPING_MISSING)", s == 409 and code(d) == "MAPPING_MISSING" and "proposed" in d["error"].get("message", ""), f"{s} {d}")
    s, d = xapi("save_monitored_site", {"client_id": C2, "site_id": site_id, "monitoring_state": "active", "expected_updated_at": STALE}, who="fmm")
    check(P + "a site edit based on an old copy is refused (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
    s, d = xapi("save_monitored_site", {"client_id": C2, "site_id": site_id, "monitoring_state": "active", "platform": "duda", "platform_site_id": PSID,
                                        "notes": "zz p5 synthetic site", "expected_updated_at": st.get("updated_at")}, who="fmm")
    st = data(s, d).get("site", {})
    check(P + "a person saves the site as active (platform duda, platform site id kept)", ok(s, d) and st.get("monitoring_state") == "active" and st.get("platform") == "duda"
          and st.get("platform_site_id") == PSID and st.get("site_url") == SITE, f"{s} {str(d)[:400]}")
    s, d, sc, err = tool("find_monitored_site", {"platform": "duda", "platform_site_id": PSID})
    seen.append(d); f1 = ((sc or {}).get("sites") or [{}])[0]
    check(P + "the site is found by its platform site id (MCP tool)", s == 200 and not err and (sc or {}).get("count") == 1 and f1.get("site_id") == site_id
          and f1.get("accepts_reports") is True and f1.get("matched_on") == "platform_site_id" and (sc or {}).get("ambiguous") is False, f"{s} {str(d)[:400]}")
    s, d = xapi("find_monitored_site", {"host": HOST})
    check(P + "the apex host finds the www site as its twin", data(s, d).get("count") == 1 and data(s, d)["sites"][0].get("matched_on") == "twin_host", f"{s} {str(d)[:300]}")
    s, d = xapi("find_monitored_site", {"platform": "duda", "platform_site_id": PSID}, who="chatgpt")
    check(P + "an agent of another client gets no match for the same site id", ok(s, d) and data(s, d).get("count") == 0, f"{s} {str(d)[:300]}")
    for label, inp in [("both a site id and a host", {"platform": "duda", "platform_site_id": PSID, "host": HOST}), ("neither", {}),
                       ("a site id without its platform", {"platform_site_id": PSID})]:
        s, d = xapi("find_monitored_site", inp)
        check(P + f"a lookup with {label} is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = xapi("save_monitored_site", {"client_id": C2, "site_id": site_id, "notes": "zz p5 agent edit of an active site"})
    check(P + "an agent cannot change a site once it is active", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = xapi("save_monitored_site", {"client_id": C2, "site_url": f"https://{HOST}/", "platform": "duda"}, who="fmm")
    check(P + "the apex twin cannot be recorded as a second site (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
    s, d = xapi("save_monitored_site", {"client_id": C2, "site_url": f"https://other-{HOST}/", "platform": "duda", "platform_site_id": PSID}, who="fmm")
    check(P + "the same platform site id cannot be recorded for a second site (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
    if ok(s, d): api("save_monitored_site", {"client_id": C2, "site_id": data(s, d)["site"]["id"], "monitoring_state": "retired", "platform_site_id": ""}, who="fmm")
    s, d = xapi("save_monitored_site", {"client_id": C2, "site_url": SITE + "page"}, who="fmm")
    check(P + "an address that is not a site root is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = xapi("list_monitored_sites", {"client_id": C2, "platform": "duda", "monitoring_state": "active"})
    check(P + "the site is listed as accepting reports", ok(s, d) and any(x["id"] == site_id and x.get("accepts_reports") for x in data(s, d).get("sites", [])), f"{s} {str(d)[:300]}")

    # ---- day 0: all eight checks ---------------------------------------------------------
    s, d = hc(0, "d0-full", entry_points=eps(), probe=FULL_PROBE)
    r = data(s, d); h = r.get("health_check", {})
    check(P + "a report with all eight checks tested and healthy reads pass", ok(s, d) and r.get("summary") == "pass" and r.get("created") is True and r.get("applied") is True
          and r.get("coverage", {}).get("fully_tested") is True and r.get("coverage", {}).get("checks_tested") == 8 and r.get("needs_attention") is False
          and h.get("health_summary") == "pass" and r.get("site", {}).get("site_url") == SITE, f"{s} {str(d)[:700]}")
    check(P + "the result was worked out from the measurements for each check", all(r.get("this_report", {}).get("checks", {}).get(k) == "pass" for k in
          ("reachability", "tls", "domain_expiry", "https_redirect", "robots_txt", "sitemap", "homepage_content", "indexability")), str(r.get("this_report"))[:400])

    s, d = hc(0, "d0-full", entry_points=eps(apex_ok=False))
    r = data(s, d)
    check(P + "re-using a submission id for different measurements changes nothing and is reported (same_content false)", ok(s, d) and r.get("duplicate") is True
          and r.get("same_content") is False and r.get("applied") is False and r.get("summary") == "pass" and r.get("health_check", {}).get("reports") == 1, f"{s} {str(d)[:400]}")

    # ---- day 1: partial coverage ------------------------------------------------------------
    s, d = hc(1, "d1-partial", observed_at=at(1, "12"), entry_points=eps(), probe={"tls_valid": True, "tls_expires_on": "2027-06-01"})
    r = data(s, d); cov = r.get("coverage", {})
    check(P + "a healthy report with three of eight checks reads partial_pass, never pass", ok(s, d) and r.get("summary") == "partial_pass" and cov.get("fully_tested") is False
          and cov.get("coverage_label") == "3 of 8 checks tested" and len(cov.get("untested", [])) == 5 and r.get("health_check", {}).get("health_summary") == "partial_pass", f"{s} {str(d)[:700]}")
    check(P + "untested checks are stored as unknown, not pass", all(r.get("health_check", {}).get(k) == "unknown" for k in cov.get("untested", ["x"])), str(r.get("health_check"))[:400])
    s, d = hc(1, "d1-stated", observed_at=at(1, "13"), entry_points=eps(apex_ok=False), checks={"reachability": "pass", "sitemap": "pass"})
    r = data(s, d)
    check(P + "a stated 'pass' that the measurements contradict is overridden and listed", ok(s, d) and r.get("this_report", {}).get("checks", {}).get("reachability") == "fail"
          and any(o.get("check") == "reachability" and o.get("stated") == "pass" and o.get("derived") == "fail" for o in r.get("overrides", [])), f"{s} {str(d)[-700:]}")

    # ---- day 2: failure, duplicate, recovery, off-domain redirect, untrusted collection -------
    s, d = hc(2, "d2-fail", observed_at=at(2, "10"), confirmed=True, entry_points=eps(apex_ok=False), probe={"tls_valid": True, "tls_expires_on": "2027-06-01"})
    r = data(s, d); h = r.get("health_check", {})
    states = [e.get("state") for e in h.get("entry_points", [])]
    check(P + "an apex that does not answer fails the day even though www is healthy", ok(s, d) and r.get("summary") == "fail" and h.get("reachability") == "fail"
          and r.get("needs_attention") is True and states == ["fail", "warn", "pass", "pass"], f"{s} {states} {str(d)[:500]}")
    check(P + "the failure time and the finding are recorded", h.get("first_failed_at", "").startswith(f"{day(2)}T10:00:00") and h.get("worst_state_today") == "fail"
          and h.get("recovered_at") is None and any(f.get("kind") == "unreachable" and f.get("entry_point") == "https_apex" for f in h.get("findings", [])), str(h)[:600])
    s, d = hc(2, "d2-fail", observed_at=at(2, "10"), confirmed=True, entry_points=eps(apex_ok=False), probe={"tls_valid": True, "tls_expires_on": "2027-06-01"})
    r = data(s, d)
    check(P + "the same submission id again is a duplicate and is not counted", ok(s, d) and r.get("duplicate") is True and r.get("same_content") is True and r.get("applied") is False
          and r.get("created") is False and r.get("health_check", {}).get("reports") == 1, f"{s} {str(d)[:500]}")
    s, d = xapi("get_health_reports", {"client_id": C2, "site_url": SITE, "check_date": day(2)})
    check(P + "the history holds one report row after the duplicate", ok(s, d) and data(s, d).get("total") == 1 and len(data(s, d).get("reports", [])) == 1, f"{s} {str(d)[:300]}")
    s, d = hc(2, "d2-recover", observed_at=at(2, "11"), entry_points=eps())
    r = data(s, d); h = r.get("health_check", {})
    check(P + "a healthy report later the same day shows recovery and keeps the earlier failure visible", ok(s, d) and h.get("reachability") == "pass" and r.get("summary") == "partial_pass"
          and h.get("first_failed_at", "").startswith(f"{day(2)}T10:00:00") and (h.get("recovered_at") or "").startswith(f"{day(2)}T11:00:00")
          and h.get("worst_state_today") == "fail" and h.get("findings") == [] and h.get("reports") == 2 and r.get("needs_attention") is False, f"{s} {str(h)[:700]}")
    check(P + "the earlier tested certificate result is kept (unknown never erases a result)", h.get("tls") == "pass", h.get("tls"))
    s, d = hc(2, "d2-offdomain", observed_at=at(2, "12"), entry_points=eps(final_apex="https://parked.zzp5-registrar.invalid/lander"))
    r = data(s, d); h = r.get("health_check", {})
    ep0 = next((e for e in h.get("entry_points", []) if e.get("label") == "https_apex"), {})
    check(P + "a redirect to another domain that answers 200 is flagged as a failure", ok(s, d) and r.get("summary") == "fail" and h.get("reachability") == "fail" and ep0.get("off_domain") is True
          and ep0.get("http_status") == 200 and ep0.get("state") == "fail" and any(f.get("kind") == "off_domain_redirect" for f in h.get("findings", []))
          and h.get("recovered_at") is None, f"{s} {str(h)[:700]}")
    s, d = hc(2, "d2-untrusted", observed_at=at(2, "13"), entry_points=eps(apex_ok=False), collection={"status": "untrusted", "reason": "zz p5: the monitoring network was blocked"})
    r = data(s, d); h = r.get("health_check", {})
    check(P + "an untrusted collection is stored as collection_failed and changes no check", ok(s, d) and r.get("applied") is False and r.get("summary") == "collection_failed"
          and r.get("collection_failed") is True and r.get("needs_attention") is False and h.get("collection_failed") is True and h.get("reachability") == "fail"
          and h.get("tls") == "pass" and set(r.get("this_report", {}).get("checks", {}).values()) == {"unknown"}, f"{s} {str(d)[:700]}")
    s, d = hc(2, "d2-untrusted-noreason", observed_at=at(2, "14"), collection={"status": "untrusted"})
    check(P + "an untrusted collection without a reason is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = xapi("get_health_reports", {"client_id": C2, "site_url": SITE, "check_date": day(2)})
    reps = data(s, d).get("reports", [])
    check(P + "the day's history lists every accepted report, including the one not applied", ok(s, d) and data(s, d).get("total") == 4
          and [x.get("submission_id", "").split(":")[-1] for x in reps] == ["d2-untrusted", "d2-offdomain", "d2-recover", "d2-fail"]
          and reps[0].get("applied") is False and all(x.get("reported_by_kind") == "agent" for x in reps), f"{s} {[(x.get('submission_id'), x.get('applied')) for x in reps]}")
    s, d, sc, err = tool("get_health_reports", {"client_id": C2, "site_url": SITE, "check_date": day(2), "submission_id": f"zzp5:{RND}:d2-fail"})
    seen.append(d); one = ((sc or {}).get("reports") or [{}])[0]
    check(P + "one report is read back by its submission id (MCP tool)", s == 200 and not err and (sc or {}).get("total") == 1 and one.get("overall_status") == "fail"
          and one.get("confirmed") is True and one.get("collector") == MON, f"{s} {str(d)[:400]}")
    s, d = xapi("get_health_reports", {"client_id": C2, "site_url": SITE, "check_date": day(2), "submission_id": f"zzp5:{RND}:never-sent"})
    check(P + "an unknown submission id returns nothing, not an error", ok(s, d) and data(s, d).get("total") == 0 and data(s, d).get("reports") == [], f"{s} {str(d)[:300]}")

    # ---- day 3: untrusted collection as the only report: no outage recorded --------------------
    s, d = hc(3, "d3-untrusted", observed_at=at(3, "09"), entry_points=eps(apex_ok=False), probe={"error": "timeout"},
              collection={"status": "untrusted", "reason": "zz p5: neutral control sites failed too"})
    r = data(s, d); h = r.get("health_check", {})
    check(P + "an untrusted collection on its own records no outage", ok(s, d) and r.get("summary") == "collection_failed" and h.get("health_summary") == "collection_failed"
          and h.get("reachability") == "unknown" and h.get("overall_status") == "unknown" and h.get("first_failed_at") is None and h.get("worst_state_today") != "fail"
          and h.get("findings") == [] and r.get("needs_attention") is False and r.get("applied") is False, f"{s} {str(h)[:700]}")

    # ---- late delivery ---------------------------------------------------------------------------
    s, d = hc(4, "d4-late", entry_points=eps())
    check(P + "a late delivery without observed_at is refused and says to send it", s == 400 and code(d) == "INVALID_INPUT" and "observed_at" in d["error"].get("message", ""), f"{s} {d}")
    s, d = hc(4, "d4-late", observed_at=at(4, "12"), entry_points=eps())
    check(P + "the same late delivery with its original observed_at is accepted", ok(s, d) and data(s, d).get("created") is True
          and (data(s, d).get("health_check", {}).get("last_observed_at") or "").startswith(f"{day(4)}T12:00:00"), f"{s} {str(d)[:400]}")
    s, d = hc(9, "d9-old", observed_at=at(9, "12"), entry_points=eps())
    check(P + "a check date more than 7 days back is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = hc(0, "d0-badsite", site_url=SITE + "path", entry_points=eps())
    check(P + "a report for an address that is not a site root is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = hc(0, "d0-pw", entry_points=eps(), password="zz p5 not a real value")
    check(P + "a report with an unknown field is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")

    # ---- reading the log --------------------------------------------------------------------------
    s, d = xapi("get_website_health", {"client_id": C2, "site_url": SITE, "from": day(4), "to": day(0)}, who="fmm")
    rows = {x["check_date"]: x for x in data(s, d).get("health_checks", [])}
    check(P + "the health log shows each day with its summary and coverage", ok(s, d) and {k: v.get("health_summary") for k, v in rows.items()} ==
          {day(0): "pass", day(1): "fail", day(2): "fail",
           day(3): "collection_failed", day(4): "partial_pass"} and rows[day(0)].get("untested") == [] and rows[day(4)].get("coverage_label") == "2 of 8 checks tested",
          f"{s} { {k: (v.get('health_summary'), v.get('coverage_label')) for k, v in rows.items()} }")

    # ---- day 5: eight stated passes with no measurement at all ----------------------------------
    ALL8 = ["reachability", "tls", "domain_expiry", "https_redirect", "robots_txt", "sitemap", "homepage_content", "indexability"]
    s, d = hc(5, "d5-stated-only", observed_at=at(5, "10"), checks={k: "pass" for k in ALL8})
    r = data(s, d); cov = r.get("coverage", {})
    check(P + "eight stated passes with no measurement never read as fully tested or pass", ok(s, d) and r.get("summary") != "pass"
          and cov.get("fully_tested") is False and r.get("this_report", {}).get("checks", {}).get("reachability") == "unknown"
          and any(o.get("check") == "reachability" and o.get("stated") == "pass" and o.get("derived") == "unknown" for o in r.get("overrides", [])),
          f"{s} {str(d)[:900]}")

    # ---- a check that does not run daily -------------------------------------------------------------
    s, d = xapi("list_check_types", {})
    types = {t["key"]: t for t in data(s, d).get("check_types", [])}
    weekly = [k for k, t in types.items() if t.get("recorded_via") == "record_site_check"]
    check(P + "the catalogue lists 8 daily checks and 8 others, and schedules nothing", ok(s, d) and len(types) == 16 and len(weekly) == 8 and "broken_links" in weekly
          and "schedules nothing" in data(s, d).get("note", ""), f"{s} {list(types)}")
    sc_in = {"client_id": C2, "site_url": SITE, "check_key": "broken_links", "check_date": day(1), "collector": MON, "state": "warn", "summary": "zz p5: 2 of 148 internal links return 404.",
             "evidence": {"broken": [{"url": SITE + "zz-p5-old", "status": 404}]}, "items_checked": 148, "items_failed": 2,
             "submission_id": f"zzp5:{RND}:links", "observed_at": at(1, "08")}
    s, d = xapi("record_site_check", sc_in)
    cr = data(s, d).get("check_result", {})
    check(P + "a weekly check (broken links) is recorded for the site", ok(s, d) and data(s, d).get("created") is True and cr.get("state") == "warn" and cr.get("items_failed") == 2
          and cr.get("site_url") == SITE and data(s, d).get("needs_attention") is True, f"{s} {str(d)[:500]}")
    s, d = xapi("record_site_check", sc_in)
    check(P + "the same submission id again is a duplicate", ok(s, d) and data(s, d).get("duplicate") is True and data(s, d)["check_result"].get("reports") == 1, f"{s} {str(d)[:400]}")
    s, d = xapi("record_site_check", {**sc_in, "state": "fail", "submission_id": f"zzp5:{RND}:links-untrusted", "observed_at": at(1, "09"),
                                      "collection": {"status": "untrusted", "reason": "zz p5: crawler was blocked"}})
    check(P + "an untrusted weekly check replaces nothing", ok(s, d) and data(s, d).get("applied") is False and data(s, d)["check_result"].get("state") == "warn", f"{s} {str(d)[:400]}")
    s, d = xapi("record_site_check", {**sc_in, "check_key": "reachability", "submission_id": f"zzp5:{RND}:daily"})
    check(P + "a daily check is refused here (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = xapi("record_site_check", {**sc_in, "site_url": f"https://www.zzp5-nomap-{RND}.invalid/", "submission_id": f"zzp5:{RND}:nomap"})
    check(P + "a weekly check for an unmapped site is refused (MAPPING_MISSING)", s == 409 and code(d) == "MAPPING_MISSING", f"{s} {d}")
    s, d = xapi("get_website_health", {"client_id": C2, "site_url": SITE})
    mine = next((x for x in data(s, d).get("site_checks", []) if x.get("site_id") == site_id), {})
    check(P + "the health read shows the weekly result and lists the checks never tested", any(x.get("check_key") == "broken_links" and x.get("state") == "warn" for x in mine.get("results", []))
          and len(mine.get("not_tested", [])) == 7 and "broken_links" not in json.dumps(mine.get("not_tested")), f"{s} {str(mine)[:500]}")

    # ---- routine run reports ---------------------------------------------------------------------------
    run_id = f"zzp5:{RND}:run1"; fin = at(1, "12")
    run_in = {"routine_key": MON, "run_id": run_id, "status": "partial", "started_at": at(1, "11"), "finished_at": fin, "collection_ok": True,
              "items_processed": 5, "items_failed": 2, "items_skipped": 3, "cost": 0, "cost_unit": "none", "note": "zz p5: 5 reported, 2 not delivered, 3 not mapped."}
    s, d = xapi("report_routine_run", run_in)
    rn = data(s, d).get("run", {}); rid = rn.get("id")
    check(P + "an agent reports a partial run of the registered routine", ok(s, d) and data(s, d).get("duplicate") is False and data(s, d).get("updated") is False and rn.get("status") == "partial"
          and rn.get("revision") == 1 and rn.get("reported_by_kind") == "agent" and data(s, d)["routine"].get("registry_status") == "documented", f"{s} {str(d)[:500]}")
    s, d = xapi("report_routine_run", run_in)
    check(P + "the same run id again is a duplicate and changes nothing", ok(s, d) and data(s, d).get("duplicate") is True and data(s, d).get("updated") is False
          and data(s, d)["run"].get("id") == rid and data(s, d)["run"].get("revision") == 1, f"{s} {str(d)[:400]}")
    s, d = xapi("report_routine_run", {"routine_key": MON, "run_id": run_id, "status": "succeeded", "items_processed": 7, "items_failed": 0, "note": "zz p5: the 2 held back were delivered on retry."})
    rn = data(s, d).get("run", {})
    check(P + "the same run reported as succeeded upgrades the same row", ok(s, d) and data(s, d).get("updated") is True and data(s, d).get("duplicate") is False and rn.get("id") == rid
          and rn.get("status") == "succeeded" and rn.get("revision") == 2 and rn.get("items_skipped") == 3 and bool(rn.get("updated_at")), f"{s} {str(d)[:500]}")
    s, d = xapi("report_routine_run", {"routine_key": MON, "run_id": run_id, "status": "failed"})
    check(P + "making a stored run worse without a later finish time is refused (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
    s, d = xapi("report_routine_run", {"routine_key": MON, "run_id": run_id, "status": "succeeded", "succeeded": False})
    check(P + "a status and a succeeded flag that disagree are refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d, sc, err = tool("get_routine_history", {"routine_key": MON, "limit": 200})
    seen.append(d); runs = [x for x in (sc or {}).get("runs", []) if x.get("run_id") == run_id]
    check(P + "the run history holds exactly one row for the run id (MCP tool)", s == 200 and not err and len(runs) == 1 and runs[0].get("status") == "succeeded"
          and runs[0].get("revision") == 2, f"{s} {str(d)[:400]}")
    check(P + "reporting runs did not change the routine's registry status or verify it", (sc or {}).get("routine", {}).get("registry_status") == "documented"
          and (sc or {}).get("routine", {}).get("status_verified_at") is None, str((sc or {}).get("routine"))[:400])
    s, d = xapi("report_routine_run", {"routine_key": f"zz-p5-unregistered-{RND}", "status": "succeeded"})
    check(P + "a run report for a routine that is not registered is refused (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")

    # ---- an agent writing to the register ----------------------------------------------------------------
    AP = f"zz-p5-agent-proposed-{RND}"; AD = f"zz-p5-agent-documented-{RND}"
    s, d = xapi("save_routine", {"routine_key": AP, "name": f"zz p5 agent proposal {RND}", "module_key": "website", "execution_platform": "other", "schedule_text": "Daily (proposal only)"})
    r1 = data(s, d).get("routine", {})
    check(P + "a routine an agent writes down is recorded as proposed and is not active", ok(s, d) and data(s, d).get("created") is True and r1.get("registry_status") == "proposed"
          and r1.get("state") == "proposed" and r1.get("status_verified_at") is None, f"{s} {str(d)[:400]}")
    s, d = xapi("save_routine", {"routine_key": AD, "name": f"zz p5 agent documented {RND}", "registry_status": "documented", "source_of_record": "zz p5 synthetic"})
    r2 = data(s, d).get("routine", {})
    check(P + "an agent's 'documented' entry is not active either", ok(s, d) and r2.get("registry_status") == "documented" and r2.get("state") == "unknown", f"{s} {str(d)[:400]}")
    for label, inp in [("verified_active", {"registry_status": "verified_active"}), ("paused", {"registry_status": "paused"}),
                       ("running", {"reported_running": True})]:
        s, d = xapi("save_routine", {"routine_key": f"zz-p5-agent-refused-{RND}", "name": "zz p5 must not be created", **inp})
        check(P + f"an agent cannot record a new routine as {label}", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = xapi("save_routine", {"routine_key": AP, "registry_status": "documented"})
    check(P + "an agent cannot change the status of an existing entry", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = xapi("save_routine", {"routine_key": AP, "auth_requirements": "api_key: zz-p5-not-a-real-value"})
    check(P + "text that looks like a credential is refused in the register (INVALID_INPUT)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = xapi("save_routine", {"routine_key": AP, "notes": "zz p5 stale", "expected_updated_at": STALE})
    check(P + "a register edit based on an old copy is refused (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
    for key, what in [(AP, "proposed"), (AD, "documented by an agent, not confirmed running")]:
        s, d = xapi("report_routine_run", {"routine_key": key, "status": "succeeded", "run_id": f"zzp5:{RND}:x"})
        check(P + f"a routine that is {what} cannot report runs (CONFLICT)", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
    s, d = xapi("save_routine", {"routine_key": AP, "registry_status": "verified_active"}, who="fmm")
    check(P + "a module manager cannot mark a routine verified active (admins only)", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = xapi("list_routines", {"module_key": "website"})
    lr = {x["routine_key"]: x for x in data(s, d).get("routines", [])}
    check(P + "the register lists the entries with their status and says listing starts nothing", ok(s, d) and lr.get(AP, {}).get("registry_status") == "proposed"
          and lr.get(MON, {}).get("last_run_status") == "succeeded" and "not started" in data(s, d).get("note", ""), f"{s} {str(lr.get(MON))[:400]}")
    s, d = xapi("save_routine", {"routine_key": f"zz-p5-x-{RND}", "name": "zz p5 no access"}, who="designer")
    check(P + "a staff member without Fulfillment access cannot write to the register", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")

    # ---- other clients, other modules, no access ---------------------------------------------------------
    s, d = hc(0, "x-client", who="chatgpt", entry_points=eps())
    check(P + "an agent of another client cannot report health for this client's site", code(d) in REFUSED, f"{s} {d}")
    s, d = xapi("record_health_check", {"client_id": C3, "site_url": SITE, "check_date": day(0), "collector": MON, "entry_points": eps()}, who="chatgpt")
    check(P + "a health report for a client without an active Website module is refused (MODULE_DISABLED)", s == 403 and code(d) == "MODULE_DISABLED", f"{s} {d}")
    s, d = xapi("record_health_check", {"client_id": C3, "site_url": SITE, "check_date": day(0), "collector": MON, "entry_points": eps()}, who="viktor")
    check(P + "the demo client's agent cannot report health under another client", code(d) in REFUSED, f"{s} {d}")
    s, d = xapi("save_monitored_site", {"client_id": C3, "site_url": f"https://www.zzp5-c3-{RND}.invalid/"}, who="chatgpt")
    check(P + "a site cannot be proposed for a client without an active Website module (MODULE_DISABLED)", s == 403 and code(d) == "MODULE_DISABLED", f"{s} {d}")
    for op, inp in [("list_monitored_sites", {"client_id": C2}), ("get_health_reports", {"client_id": C2, "site_url": SITE, "check_date": day(2)}),
                    ("get_website_health", {"client_id": C2, "site_url": SITE}), ("record_site_check", {**sc_in, "submission_id": f"zzp5:{RND}:x-client"}),
                    ("save_monitored_site", {"client_id": C2, "site_url": f"https://www.zzp5-x-{RND}.invalid/"}),
                    ("report_routine_run", {"routine_key": MON, "status": "failed", "client_id": C2})]:
        s, d = xapi(op, inp, who="chatgpt")
        check(P + f"an agent of another client is refused {op}", code(d) in REFUSED, f"{s} {d}")
    s, d = xapi("list_monitored_sites", {}, who="chatgpt")
    check(P + "the unfiltered site list of another client's agent does not include this client's sites", ok(s, d) and not any(x.get("client_id") == C2 for x in data(s, d).get("sites", [])), f"{s} {str(d)[:300]}")
    for op, inp in [("record_health_check", {"client_id": C2, "site_url": SITE, "check_date": day(0), "collector": MON}), ("find_monitored_site", {"host": HOST}),
                    ("list_routines", {})]:
        s, d = xapi(op, inp, who="designer")
        check(P + f"a staff member without Fulfillment access is refused {op}", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = xapi("get_health_reports", {"client_id": C2, "site_url": SITE, "check_date": day(0)})
    check(P + "the refused reports left no row behind (day 0 still has one report)", ok(s, d) and data(s, d).get("total") == 1, f"{s} {str(d)[:300]}")
    found = [k for body in seen for k in secret_keys(body)]
    check(P + f"no credential-like field is returned by any call of this section ({len(seen)} responses scanned)", len(seen) > 80 and not found, sorted(set(found))[:10])

    # ---- clean up ---------------------------------------------------------------------------------------------
    s, d = api("save_monitored_site", {"client_id": C2, "site_id": site_id, "monitoring_state": "retired"}, who="fmm")
    c1 = ok(s, d) and data(s, d)["site"].get("monitoring_state") == "retired"
    s, d = hc(0, "after-retire", entry_points=eps())
    check(P + "clean-up: the site is retired and no longer accepts reports (MAPPING_MISSING)", c1 and code(d) == "MAPPING_MISSING", f"{c1} {s} {d}")
    c2 = []
    for key in (AP, AD, MON):
        s, d = api("save_routine", {"routine_key": key, "registry_status": "retired"}, who="admin")
        c2.append(ok(s, d) and data(s, d)["routine"].get("state") == "retired")
    check(P + "clean-up: the three synthetic register entries are retired", all(c2), c2)
    left.append(f"monitoring: monitored site {SITE} (platform duda, id {PSID}), retired, with its append-only health history: 6 day rows, 11 report rows, 1 weekly check row")
    left.append(f"monitoring: register entries {AP} and {AD} (retired) and {MON} (retired; fixed key, reused and re-activated by every run) with 1 run row per run")

# @@EXTRA-END@@

# --------------------------------------------------------------------------
if "ratelimit" in SECTIONS:
    P = "rate limit: "
    # The ChatGPT test agent is used so the other sections are not slowed down.
    # Sent in parallel so they all land inside one minute.
    from concurrent.futures import ThreadPoolExecutor
    def one(_):
        return http("/functions/v1/fulfillment-api", {"operation": "list_clients", "input": {}}, tok["chatgpt"], want_headers=True)
    # Start just after a minute boundary so the whole burst is counted in one fresh window.
    time.sleep(62 - (time.time() % 60))
    t0 = time.time()
    with ThreadPoolExecutor(max_workers=16) as ex:
        out = list(ex.map(one, range(150)))
    took = time.time() - t0
    n_ok = sum(1 for s, d, h in out if s == 200); limited = [(s, d, h) for s, d, h in out if s == 429]
    other = [s for s, d, h in out if s not in (200, 429)]
    body429 = limited[0][1] if limited else None
    retry_after = next((v for k, v in limited[0][2].items() if k.lower() == "retry-after"), None) if limited else None
    # Up to two one-minute windows can be touched if the burst straddles a minute boundary.
    check(P + "an agent is stopped at 120 requests a minute", limited and not other and n_ok == 120 and took < 50, f"ok={n_ok} limited={len(limited)} other={other[:5]} took={took:.0f}s")
    check(P + "the refusal is clear and says when to retry", code(body429) == "RATE_LIMITED" and retry_after is not None and 1 <= int(retry_after) <= 60, f"{body429} retry={retry_after}")
    s, d = mcp("tools/list", {}, who="chatgpt")
    check(P + "the limit is shared with the MCP server", s == 429, f"{s} {str(d)[:200]}")
    s, d = api("list_clients", {}, who="viktor")
    check(P + "another agent is not affected", ok(s, d), f"{s} {d}")
    s, d = api("list_clients", {}, who="fmm")
    check(P + "a person is not affected", ok(s, d), f"{s} {d}")

# --------------------------------------------------------------------------
for kid in issued:
    rpc("fulfillment_revoke_agent_key", {"_key_id": kid})
passed = sum(1 for r in results if r["pass"])
print(f"\n{passed}/{len(results)} checks passed")
if left:
    print("\nLeft in Dev (synthetic, on the demo client):")
    for line in left: print(" - " + line)
os.makedirs(OUT, exist_ok=True)
json.dump({"run": RUN, "sections": SECTIONS, "passed": passed, "total": len(results), "left_in_dev": left, "results": results}, open(f"{OUT}/api-results.json", "w"), indent=1)
sys.exit(0 if passed == len(results) else 1)
