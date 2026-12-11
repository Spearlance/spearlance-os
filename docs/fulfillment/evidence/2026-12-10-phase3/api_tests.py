"""Phase 3 access and behaviour tests for fulfillment-api, fulfillment-mcp,
fulfillment-worker and clickup-webhook (Dev only, synthetic accounts and data).

Usage: python3 api_tests.py
Passwords are read from files named by FF_SECRETS / FF_SECRETS3; nothing secret
is printed or written to the results file. Tasks it creates stay in Dev as
synthetic records on the demo client; nothing is sent to ClickUp.
"""
import json, os, sys, time, uuid, urllib.request, urllib.error

SEC = os.environ.get("FF_SECRETS", "/tmp/claude-0/s/930297463529/scratchpad/sec")
SEC3 = os.environ.get("FF_SECRETS3", "/tmp/claude-0/s/930297463529/scratchpad/p3")
env = dict(l.replace("export ", "").strip().split("=", 1) for l in open(f"{SEC}/env.sh") if "=" in l)
URL = env["SB_URL"].strip('"'); ANON = env["SB_ANON"].strip('"')
assert "zlljsdaxsggkasvympku" in URL, "Dev only"
C2 = "00000000-0000-0000-0000-0000000000c2"   # Demo Construction Co
C3 = "00000000-0000-0000-0000-0000000000c3"   # Sunshine Dental
Q_C2 = "5eed0000-0000-4000-8000-0000000000d1"
Q_C3 = "5eed0000-0000-4000-8000-0000000000f1"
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
if os.path.exists(f"{SEC3}/pw_admin_tmp"):
    tok["admin"] = login("zz-ff-admin-tmp@fulfillment-test.invalid", f"{SEC3}/pw_admin_tmp")

results = []
def check(name, cond, detail=""):
    results.append({"check": name, "pass": bool(cond)})
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {str(detail)[:400]}"))

def api(op, inp=None, who="viktor"):
    body = {"operation": op}
    if inp is not None: body["input"] = inp
    return http("/functions/v1/fulfillment-api", body, tok.get(who) if who else None)
def code(d): return (d or {}).get("error", {}).get("code") if isinstance(d, dict) else None
def leaks(d):
    t = json.dumps(d)
    return any(x in t for x in ("Dental", "Sunshine", C3, Q_C3))
_n = [0]
def mcp(method, params=None, who="viktor"):
    _n[0] += 1
    return http("/functions/v1/fulfillment-mcp", {"jsonrpc": "2.0", "id": _n[0], "method": method, "params": params or {}}, tok[who])
def tool(name, args, who="viktor"):
    s, d = mcp("tools/call", {"name": name, "arguments": args}, who)
    return s, d, ((d or {}).get("result") or {}).get("structuredContent") if isinstance(d, dict) else None

P = "agent access: "
s, d = api("list_clients")
check(P + "an agent account can sign in and list clients", s == 200 and d["ok"], f"{s} {d}")
names = [c["name"] for c in d["data"]["clients"]] if s == 200 else []
check(P + "agent sees only its assigned client", len(names) == 1 and not leaks(d), names)
check(P + "client list carries id, name, website and modules only", s == 200 and set(d["data"]["clients"][0].keys()) == {"id", "name", "website_url", "modules"}, d)
s, d = api("get_client_context", {"client_id": C2})
check(P + "agent reads its client's context", s == 200 and d["data"]["client"]["id"] == C2 and len(d["data"]["services"]) == 4, f"{s} {str(d)[:300]}")
s, d = api("get_client_context", {"client_id": C3})
check(P + "cross-client: agent refused another client's context", s == 403 and code(d) == "FORBIDDEN" and not leaks(d), f"{s} {d}")
s, d = api("list_buyer_questions", {"client_id": C2})
check(P + "agent reads its client's buyer questions", s == 200 and len(d["data"]["questions"]) == 16 and not leaks(d), f"{s} {str(d)[:200]}")
s, d = api("list_website_pages", {"client_id": C2})
check(P + "agent reads its client's pages", s == 200 and len(d["data"]["pages"]) == 8, f"{s} {str(d)[:200]}")
s, d = api("list_clients", who="chatgpt")
check(P + "a second agent sees only its own client", s == 200 and [c["id"] for c in d["data"]["clients"]] == [C3], f"{s} {d}")
s, d = api("list_clients", who="fmm")
check(P + "account manager still works (Phase 2 behaviour kept)", s == 200 and [c["id"] for c in d["data"]["clients"]] == [C2], f"{s} {d}")
s, d = api("list_clients", who="designer")
check(P + "web designer still refused", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = http("/functions/v1/fulfillment-api", {"operation": "create_client_task", "input": {}})
check(P + "no token is refused on a write (401)", s == 401, f"{s} {d}")

P = "create task: "
base = {"client_id": C2, "module_key": "aeo", "title": f"ZZ test: answer the roof cost question ({RUN})",
        "acceptance_criteria": "The page answers the question with a price range.", "dedupe_key": f"zz-test:{RUN}:standard",
        "source_type": "buyer_question", "source_id": Q_C2}
s, d = api("create_client_task", base)
check(P + "agent creates a task for its client", s == 200 and d["data"]["duplicate"] is False, f"{s} {d}")
T1 = d["data"]["task"]["id"] if s == 200 else None
t = d["data"]["task"] if s == 200 else {}
check(P + "new task is pending for ClickUp and open", t.get("sync_state") == "pending" and t.get("work_state") == "open" and t.get("clickup_task_id") is None, t)
check(P + "internal ClickUp list and folder ids are not returned", "clickup_list_id" not in t and "clickup_folder_id" not in t, list(t.keys()))
s, d = api("create_client_task", dict(base, title="A different title"))
check(P + "duplicate: same key returns the same task", s == 200 and d["data"]["duplicate"] is True and d["data"]["task"]["id"] == T1 and d["data"]["task"]["title"] == base["title"], f"{s} {d}")
s, d = api("create_client_task", dict(base, client_id=C3, source_type="none", source_id=None) | {})
s, d = api("create_client_task", {k: v for k, v in dict(base, client_id=C3).items() if k not in ("source_type", "source_id")})
check(P + "cross-client: agent cannot create a task for another client", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("create_client_task", {k: v for k, v in dict(base, client_id=str(uuid.uuid4())).items() if k not in ("source_type", "source_id")})
check(P + "a client that does not exist gives the same refusal", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("create_client_task", {k: v for k, v in base.items() if k not in ("source_type", "source_id")}, who="chatgpt")
check(P + "cross-client: another client's agent cannot create a task here", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("create_client_task", {k: v for k, v in dict(base, client_id=C3, dedupe_key=f"zz-test:{RUN}:c3").items() if k not in ("source_type", "source_id")}, who="chatgpt")
check(P + "module not granted: refused with MODULE_DISABLED", s == 403 and code(d) == "MODULE_DISABLED", f"{s} {d}")
s, d = api("create_client_task", {k: v for k, v in dict(base, module_key="authority", dedupe_key=f"zz-test:{RUN}:auth").items() if k not in ("source_type", "source_id")})
check(P + "paused module: refused with MODULE_DISABLED", s == 403 and code(d) == "MODULE_DISABLED", f"{s} {d}")
s, d = api("create_client_task", {k: v for k, v in dict(base, module_key="seo", dedupe_key=f"zz-test:{RUN}:seo").items() if k not in ("source_type", "source_id")})
check(P + "wrong board guard: no list mapped for the module means no task (MAPPING_MISSING)", s == 409 and code(d) == "MAPPING_MISSING", f"{s} {d}")
s, d = api("create_client_task", dict(base, source_id=Q_C3, dedupe_key=f"zz-test:{RUN}:xsrc"))
check(P + "cross-client: a task cannot point at another client's record", s == 400 and code(d) == "INVALID_INPUT" and not leaks(d), f"{s} {d}")
s, d = api("create_client_task", dict(base, risk_level="high", dedupe_key=f"zz-test:{RUN}:hi0"))
check(P + "high-risk work must name its action", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("create_client_task", dict(base, clickup_list_id="123", dedupe_key=f"zz-test:{RUN}:inj"))
check(P + "caller cannot choose the ClickUp list (unknown field refused)", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("create_client_task", dict(base, dedupe_key="short"))
check(P + "a too-short key is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {d}")
s, d = api("create_client_task", {k: v for k, v in base.items() if k not in ("source_type", "source_id")}, who="designer")
check(P + "web designer cannot create tasks", s == 403, f"{s} {d}")
s, d = api("update_record", {"table": "clients", "payload": {}})
check(P + "there is no generic update operation", s == 404 and code(d) == "UNKNOWN_OPERATION", f"{s} {d}")

P = "read tasks: "
s, d = api("get_client_tasks", {"client_id": C2, "module_key": "aeo"})
check(P + "agent lists its client's tasks", s == 200 and any(x["id"] == T1 for x in d["data"]["tasks"]), f"{s} {str(d)[:200]}")
s, d = api("get_client_tasks", {"client_id": C2}, who="chatgpt")
check(P + "cross-client: another agent cannot list them", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("get_run_status", {"task_id": T1}, who="chatgpt")
r1 = (s, code(d), (d or {}).get("error", {}).get("message"))
s, d = api("get_run_status", {"task_id": str(uuid.uuid4())}, who="chatgpt")
check(P + "cross-client: another agent's status request is refused, same as a task that does not exist", r1[0] == 403 and r1 == (s, code(d), d["error"]["message"]), f"{r1} vs {s} {d}")
s, d = api("get_run_status", {"task_id": T1})
check(P + "run status shows the ClickUp create waiting in the outbox", s == 200 and [(o["kind"], o["state"]) for o in d["data"]["clickup_sync"]] == [("create_task", "pending")], f"{s} {str(d)[:300]}")

P = "receipts: "
rec = {"task_id": T1, "run_id": f"run-{RUN}-1", "idempotency_key": f"zz-test:{RUN}:r1", "result": "succeeded", "summary": "Drafted the answer section.",
       "changes": [{"kind": "draft", "target": "roof cost page"}], "evidence": [{"note": "draft saved"}]}
s, d = api("record_execution", rec)
check(P + "agent records a receipt", s == 200 and d["data"]["duplicate"] is False and d["data"]["receipt"]["actor_kind"] == "agent", f"{s} {d}")
R1 = d["data"]["receipt"]["id"] if s == 200 else None
s, d = api("record_execution", dict(rec, summary="A different summary"))
check(P + "replay: same key returns the first receipt unchanged", s == 200 and d["data"]["duplicate"] is True and d["data"]["receipt"]["id"] == R1 and d["data"]["receipt"]["summary"] == rec["summary"], f"{s} {d}")
s, d = api("record_execution", dict(rec, idempotency_key=f"zz-test:{RUN}:rx"), who="chatgpt")
check(P + "cross-client: another agent cannot record work on this task", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("record_execution", dict(rec, idempotency_key=f"zz-test:{RUN}:big", evidence=[{"blob": "x" * 40000}]))
check(P + "an oversized receipt is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {str(d)[:200]}")
s, d = api("record_execution", dict(rec, idempotency_key=f"zz-test:{RUN}:bad", result="done"))
check(P + "an unknown result value is refused", s == 400 and code(d) == "INVALID_INPUT", f"{s} {str(d)[:200]}")

P = "QA: "
s, d = api("submit_for_qa", {"task_id": T1, "receipt_id": R1})
check(P + "work is submitted for QA", s == 200 and d["data"]["qa_request"]["state"] == "pending", f"{s} {d}")
QA1 = d["data"]["qa_request"]["id"] if s == 200 else None
s, d = api("record_qa_result", {"qa_request_id": QA1, "passed": True, "notes": "Looks fine to me."})
check(P + "the maker cannot pass its own work", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
s, d = api("record_qa_result", {"qa_request_id": QA1, "passed": True, "notes": "x"}, who="chatgpt")
check(P + "cross-client: another client's agent cannot decide it", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("record_qa_result", {"qa_request_id": QA1, "passed": False, "notes": "No price range on the page.", "checks": [{"check": "price range", "passed": False}]}, who="claude")
check(P + "failed QA sends the task back", s == 200 and d["data"]["task_work_state"] == "qa_failed", f"{s} {d}")
s, d = api("get_run_status", {"task_id": T1})
check(P + "failed QA: task is not complete and nothing is queued to close it", s == 200 and d["data"]["task"]["work_state"] == "qa_failed" and all(o["kind"] != "close_task" for o in d["data"]["clickup_sync"]), f"{s} {str(d)[:300]}")
s, d = api("record_execution", dict(rec, run_id=f"run-{RUN}-2", idempotency_key=f"zz-test:{RUN}:r2", summary="Added the price range."))
R2 = d["data"]["receipt"]["id"] if s == 200 else None
s, d = api("submit_for_qa", {"task_id": T1, "receipt_id": R2})
QA2 = d["data"]["qa_request"]["id"] if s == 200 else None
s, d = api("record_qa_result", {"qa_request_id": QA2, "passed": True, "notes": "Price range present.", "checks": [{"check": "price range", "passed": True}]}, who="claude")
check(P + "a pass by a second account completes standard work", s == 200 and d["data"]["task_work_state"] == "complete", f"{s} {d}")
s, d = api("record_execution", dict(rec, idempotency_key=f"zz-test:{RUN}:late"))
check(P + "no work can be recorded on a closed task", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
s, d = api("get_run_status", {"task_id": T1})
check(P + "status shows two receipts, two QA requests and a queued close", s == 200 and len(d["data"]["receipts"]) == 2 and [q["state"] for q in d["data"]["qa_requests"]] == ["failed", "passed"]
      and sorted(o["kind"] for o in d["data"]["clickup_sync"]) == ["close_task", "create_task"], f"{s} {str(d)[:300]}")

P = "approvals: "
hi = {"client_id": C2, "module_key": "aeo", "title": f"ZZ test: publish the roof cost page ({RUN})", "acceptance_criteria": "The page is live.",
      "dedupe_key": f"zz-test:{RUN}:high", "risk_level": "high", "action_scope": "publish"}
s, d = api("create_client_task", hi)
T2 = d["data"]["task"]["id"] if s == 200 else None
check(P + "high-risk task is created", s == 200 and d["data"]["task"]["risk_level"] == "high", f"{s} {d}")
payload = {"title": "Roof cost", "body": "Draft v1", "slug": "roof-cost"}
target = "https://demo-construction.invalid/roof-cost"
s, d = api("check_approval", {"task_id": T2, "action_scope": "publish", "target": target, "payload": payload})
check(P + "no approval yet: the action is refused (APPROVAL_REQUIRED)", s == 403 and code(d) == "APPROVAL_REQUIRED", f"{s} {d}")
s, d = api("record_execution", {"task_id": T2, "run_id": f"run-{RUN}-h", "idempotency_key": f"zz-test:{RUN}:rh", "result": "succeeded", "summary": "Draft ready to publish."})
RH = d["data"]["receipt"]["id"] if s == 200 else None
s, d = api("submit_for_qa", {"task_id": T2, "receipt_id": RH})
QAH = d["data"]["qa_request"]["id"] if s == 200 else None
s, d = api("request_approval", {"task_id": T2, "action_scope": "publish", "target": target, "payload": payload, "expires_in_minutes": 60})
check(P + "agent asks for approval of the exact payload", s == 200 and d["data"]["approval"]["state"] == "pending" and len(d["data"]["approval"]["payload_hash"]) == 64, f"{s} {d}")
AP = d["data"]["approval"]["id"] if s == 200 else None
s, d = api("record_qa_result", {"qa_request_id": QAH, "passed": True, "notes": "Draft checked."}, who="claude")
check(P + "passing QA does not complete high-risk work", s == 200 and d["data"]["task_work_state"] == "awaiting_approval", f"{s} {d}")
s, d = api("decide_approval", {"approval_id": AP, "approve": True})
check(P + "the requesting agent cannot approve", s in (403, 409) and code(d) in ("FORBIDDEN", "CONFLICT"), f"{s} {d}")
s, d = api("decide_approval", {"approval_id": AP, "approve": True}, who="claude")
check(P + "another agent cannot approve", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("decide_approval", {"approval_id": AP, "approve": True}, who="chatgpt")
check(P + "cross-client: another client's agent cannot approve", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = api("get_run_status", {"task_id": T2})
check(P + "task still waiting after the refused attempts", s == 200 and d["data"]["task"]["work_state"] == "awaiting_approval", f"{s} {str(d)[:200]}")
s, d = api("decide_approval", {"approval_id": AP, "approve": True, "reason": "Reviewed."}, who="fmm")
check(P + "the assigned account manager approves and the task completes", s == 200 and d["data"]["task_work_state"] == "complete" and d["data"]["approval"]["state"] == "approved", f"{s} {d}")
s, d = api("decide_approval", {"approval_id": AP, "approve": False}, who="fmm")
check(P + "a decided approval cannot be decided again", s == 409 and code(d) == "CONFLICT", f"{s} {d}")
s, d = api("check_approval", {"task_id": T2, "action_scope": "publish", "target": target, "payload": payload})
check(P + "the approved payload now passes the check", s == 200 and d["data"]["approved"] is True, f"{s} {d}")
s, d = api("check_approval", {"task_id": T2, "action_scope": "publish", "target": target, "payload": dict(reversed(list(payload.items())))})
check(P + "the same payload with keys in another order still matches", s == 200 and d["data"]["approved"] is True, f"{s} {d}")
s, d = api("check_approval", {"task_id": T2, "action_scope": "publish", "target": target, "payload": dict(payload, body="Draft v2")})
check(P + "a changed payload is not covered", s == 403 and code(d) == "APPROVAL_REQUIRED", f"{s} {d}")
s, d = api("check_approval", {"task_id": T2, "action_scope": "publish", "target": target + "-2", "payload": payload})
check(P + "a different target is not covered", s == 403 and code(d) == "APPROVAL_REQUIRED", f"{s} {d}")
s, d = api("check_approval", {"task_id": T2, "action_scope": "spend", "target": target, "payload": payload})
check(P + "a different kind of action is not covered", s == 403 and code(d) == "APPROVAL_REQUIRED", f"{s} {d}")
s, d = api("check_approval", {"task_id": T2, "action_scope": "publish", "target": target, "payload": payload}, who="chatgpt")
check(P + "cross-client: another agent cannot even check", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")

P = "mcp: "
s, d = mcp("tools/list")
tools = {t["name"]: t for t in d["result"]["tools"]} if s == 200 else {}
expected = {"list_clients", "get_client_context", "list_website_pages", "list_buyer_questions", "get_client_tasks", "create_client_task",
            "record_execution", "submit_for_qa", "record_qa_result", "request_approval", "check_approval", "get_run_status"}
check(P + "offers exactly the twelve typed tools", set(tools) == expected, sorted(tools))
check(P + "there is no approve tool and no generic update or SQL tool", not any(k in tools for k in ("decide_approval", "update_record", "execute_sql", "query")), sorted(tools))
writes = {"create_client_task", "record_execution", "submit_for_qa", "record_qa_result", "request_approval"}
check(P + "write tools are marked as writes, read tools as read-only, none destructive",
      all(tools[n]["annotations"]["readOnlyHint"] is (n not in writes) and tools[n]["annotations"]["destructiveHint"] is False for n in tools), {n: tools[n]["annotations"] for n in tools})
check(P + "every tool refuses unknown fields", all(t["inputSchema"].get("additionalProperties") is False for t in tools.values()))
s, d, sc = tool("create_client_task", base)
check(P + "duplicate across surfaces: MCP create with the API's key returns the same task", s == 200 and sc and sc.get("duplicate") is True and sc["task"]["id"] == T1, f"{s} {d}")
s, d, sc = tool("get_run_status", {"task_id": T2})
check(P + "agent reads run status through MCP", s == 200 and sc and sc["task"]["work_state"] == "complete" and sc["approvals"][0]["state"] == "approved", f"{s} {str(d)[:300]}")
s, d, sc = tool("decide_approval", {"approval_id": AP, "approve": True})
check(P + "approve is not callable through MCP", s == 200 and "error" in d and "result" not in d, f"{s} {d}")
s, d, sc = tool("get_client_tasks", {"client_id": C2}, who="chatgpt")
check(P + "cross-client refusal through MCP", s == 200 and d["result"]["isError"] is True and sc["error"]["code"] == "FORBIDDEN", f"{s} {d}")
s, d, sc = tool("record_execution", {"task_id": T2, "run_id": "x", "idempotency_key": f"zz-test:{RUN}:mcp-late", "result": "succeeded", "summary": "late"})
check(P + "closed task refuses work through MCP", s == 200 and d["result"]["isError"] is True and sc["error"]["code"] == "CONFLICT", f"{s} {d}")
s, d = http("/functions/v1/fulfillment-mcp", {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, tok["designer"])
check(P + "web designer cannot list tools", s == 403, f"{s} {d}")

P = "worker: "
for who in ("viktor", "fmm", "designer"):
    s, d = http("/functions/v1/fulfillment-worker", {}, tok[who])
    check(P + f"{who} cannot run the worker", s == 403 and code(d) == "FORBIDDEN", f"{s} {d}")
s, d = http("/functions/v1/fulfillment-worker", {})
check(P + "no token cannot run the worker", s == 401, f"{s} {d}")
if "admin" in tok:
    s, d = http("/functions/v1/fulfillment-worker", {"limit": 50}, tok["admin"])
    ok = s == 200 and d["data"]["clickup_connected"] is False and d["data"]["claimed"] >= 1 and all(r["outcome"] == "blocked" for r in d["data"]["results"])
    check(P + "admin run with ClickUp not connected: rows are held, nothing is sent", ok, f"{s} {str(d)[:400]}")
    s, d = api("get_run_status", {"task_id": T1})
    sync = d["data"]["clickup_sync"] if s == 200 else []
    check(P + "held rows keep state pending with no attempt used and say why", s == 200 and all(o["state"] == "pending" and o["attempts"] == 0 and "not connected" in (o["last_error"] or "") for o in sync), sync)
    check(P + "task still shows it has not reached ClickUp", s == 200 and d["data"]["task"]["sync_state"] == "pending" and d["data"]["task"]["clickup_task_id"] is None, d)
else:
    print("SKIP worker admin run (no temporary admin account present)")

P = "webhook: "
s, d = http("/functions/v1/clickup-webhook", {"webhook_id": "w", "event": "taskStatusUpdated", "task_id": "x", "history_items": [{"id": "1"}]})
check(P + "unsigned delivery is refused", s in (401, 503), f"{s} {d}")
s, d = http("/functions/v1/clickup-webhook", {"webhook_id": "w", "event": "taskStatusUpdated", "history_items": [{"id": "1"}]}, headers={"X-Signature": "0" * 64})
check(P + "wrongly signed delivery is refused", s in (401, 503), f"{s} {d}")
s, d = http("/functions/v1/clickup-webhook", None, method="GET")
check(P + "GET is refused", s == 405, f"{s} {d}")

passed = sum(1 for r in results if r["pass"])
print(f"\n{passed}/{len(results)} passed")
json.dump({"run": RUN, "environment": "dev zlljsdaxsggkasvympku", "passed": passed, "total": len(results), "results": results},
          open(f"{SEC3}/api-results.json", "w"), indent=1)
sys.exit(0 if passed == len(results) else 1)
