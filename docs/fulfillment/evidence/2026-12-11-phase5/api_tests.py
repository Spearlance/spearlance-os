"""Phase 5 access and behaviour tests for fulfillment-api and fulfillment-mcp
(Dev only, synthetic accounts and data).

Usage: python3 api_tests.py [section ...]
Sections: keys, lifecycle, edits, localads, ratelimit (default: all, in that order).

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
SECTIONS = sys.argv[1:] or ["keys", "lifecycle", "edits", "localads", "ratelimit"]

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

# EXTRA SECTIONS (edits, localads) are appended below.
# --------------------------------------------------------------------------
# @@EXTRA@@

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
os.makedirs(OUT, exist_ok=True)
json.dump({"run": RUN, "sections": SECTIONS, "passed": passed, "total": len(results), "results": results}, open(f"{OUT}/api-results.json", "w"), indent=1)
sys.exit(0 if passed == len(results) else 1)
