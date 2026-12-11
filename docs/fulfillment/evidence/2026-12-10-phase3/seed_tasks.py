"""Creates a few synthetic tasks in different states on the demo client (Dev only)."""
import json, urllib.request, urllib.error
SEC="/tmp/claude-0/s/930297463529/scratchpad/sec"; SEC3="/tmp/claude-0/s/930297463529/scratchpad/p3"
env = dict(l.replace("export ", "").strip().split("=", 1) for l in open(f"{SEC}/env.sh") if "=" in l)
URL = env["SB_URL"].strip('"'); ANON = env["SB_ANON"].strip('"'); assert "zlljsdaxsggkasvympku" in URL
C2="00000000-0000-0000-0000-0000000000c2"
def http(path, body, token=None):
    h={"Content-Type":"application/json","apikey":ANON}
    if token: h["Authorization"]=f"Bearer {token}"
    try:
        with urllib.request.urlopen(urllib.request.Request(URL+path, data=json.dumps(body).encode(), headers=h, method="POST"), timeout=60) as r: return json.loads(r.read())
    except urllib.error.HTTPError as e: return json.loads(e.read())
def login(n): return http("/auth/v1/token?grant_type=password", {"email": f"zz-ff-agent-{n}@fulfillment-test.invalid", "password": open(f"{SEC3}/pw_agent_{n}").read().strip()})["access_token"]
V, C = login("viktor"), login("claude")
def api(op, inp, t):
    d = http("/functions/v1/fulfillment-api", {"operation": op, "input": inp}, t)
    assert d.get("ok"), (op, d)
    return d["data"]
def task(key, title, crit, **kw): return api("create_client_task", dict(client_id=C2, module_key="aeo", title=title, acceptance_criteria=crit, dedupe_key=key, **kw), V)["task"]["id"]
def receipt(t, key, summary): return api("record_execution", dict(task_id=t, run_id=key, idempotency_key=key, result="succeeded", summary=summary, evidence=[{"note": "synthetic"}]), V)["receipt"]["id"]
a = task("zz-seed:open-1", "ZZ test: write an answer for 'how long does a roof last?'", "A clear answer with a year range is on the roofing page.", source_type="buyer_question", source_id="5eed0000-0000-4000-8000-0000000000d2")
b = task("zz-seed:in-qa-1", "ZZ test: add a warranty answer to the FAQ page", "The FAQ page states the warranty length.")
api("submit_for_qa", dict(task_id=b, receipt_id=receipt(b, "zz-seed:in-qa-1:r1", "Added the warranty answer to the FAQ draft.")), V)
c = task("zz-seed:approval-1", "ZZ test: publish the financing options page", "The financing page is live and linked from the roofing page.", risk_level="high", action_scope="publish")
qa = api("submit_for_qa", dict(task_id=c, receipt_id=receipt(c, "zz-seed:approval-1:r1", "Draft of the financing page is ready.")), V)["qa_request"]["id"]
if api("get_run_status", dict(task_id=c), V)["task"]["work_state"] == "in_qa":
    api("record_qa_result", dict(qa_request_id=qa, passed=True, notes="Draft reads well and matches the brief.", checks=[{"check": "matches brief", "passed": True}]), C)
st = api("get_run_status", dict(task_id=c), V)
if not any(x["state"] == "pending" and not x["expired"] for x in st["approvals"]):
    api("request_approval", dict(task_id=c, action_scope="publish", target="https://demo-construction.invalid/financing", payload={"slug": "financing", "title": "Financing options"}, expires_in_minutes=10080), V)
d = task("zz-seed:sent-back-1", "ZZ test: add a price range to the gutter page", "The gutter page shows a price range.")
q2 = api("submit_for_qa", dict(task_id=d, receipt_id=receipt(d, "zz-seed:sent-back-1:r1", "Added pricing paragraph.")), V)
if not q2.get("duplicate") or q2["qa_request"]["state"] == "pending":
    try: api("record_qa_result", dict(qa_request_id=q2["qa_request"]["id"], passed=False, notes="The paragraph mentions cost but gives no range.", checks=[{"check": "price range present", "passed": False}]), C)
    except AssertionError as e: print("skip", e)
print({k: api("get_run_status", dict(task_id=v), V)["task"]["work_state"] for k, v in dict(open=a, in_qa=b, approval=c, sent_back=d).items()})
