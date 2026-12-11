"""Phase 6 access and behaviour tests for the AI Visibility operations of
fulfillment-api and fulfillment-mcp (Dev only, synthetic accounts and data).

Usage: python api_tests.py
Environment: FF_MAIN_ENV = path of the .env file that holds SUPABASE_ACCESS_TOKEN
(the token is read and used, never printed or written). FF_OUT = folder for
api-results.json (default: this folder).

The run creates its own synthetic people and clients inside Dev through the
Management API, signs in as each of them with a random password kept in memory
only, runs the checks over HTTP against the deployed functions, and removes
everything it created at the end (clients cascade to their rows; the people are
deleted). Nothing is written to the demo client. Names start with "zz p6".
"""
import json, os, re, secrets, sys, time, urllib.request, urllib.error

REF = "zlljsdaxsggkasvympku"           # Dev. The only project this script talks to.
MAIN_ENV = os.environ["FF_MAIN_ENV"]
OUT = os.environ.get("FF_OUT", os.path.dirname(os.path.abspath(__file__)))
TOKEN = next(l.split("=", 1)[1].strip() for l in open(MAIN_ENV) if l.startswith("SUPABASE_ACCESS_TOKEN="))
URL = f"https://{REF}.supabase.co"
RUN = time.strftime("%Y%m%d%H%M%S")
DEMO = "00000000-0000-0000-0000-0000000000c2"   # Demo Construction Co (read-only use)


def mgmt(path, body=None, method="POST"):
    req = urllib.request.Request(f"https://api.supabase.com/v1/projects/{REF}{path}",
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "null")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"management API {e.code}: {e.read().decode()[:300]}")


def sql(q):
    return mgmt("/database/query", {"query": q})


ANON = next(k["api_key"] for k in mgmt("/api-keys?reveal=true", method="GET") if k["name"] == "anon")


def http(path, body=None, token=None, method="POST"):
    h = {"Content-Type": "application/json", "apikey": ANON}
    if token: h["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(URL + path, data=json.dumps(body).encode() if body is not None else None, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            txt, status = r.read().decode(), r.status
    except urllib.error.HTTPError as e:
        txt, status = e.read().decode(), e.code
    try: d = json.loads(txt) if txt else None
    except Exception: d = txt
    return status, d


# ---- Synthetic people and clients ------------------------------------------------------------------
IDS = {
    "X": "6f600000-0000-4000-8000-0000000000a1", "Y": "6f600000-0000-4000-8000-0000000000a2", "Z": "6f600000-0000-4000-8000-0000000000a3",
    "admin": "6f600000-0000-4000-8000-000000000001", "fmmX": "6f600000-0000-4000-8000-000000000002",
    "fmmY": "6f600000-0000-4000-8000-000000000003", "clientuser": "6f600000-0000-4000-8000-000000000004",
    "agentX": "6f600000-0000-4000-8000-000000000005", "agentY": "6f600000-0000-4000-8000-000000000006",
}
ROLE = {"admin": "admin", "fmmX": "fmm", "fmmY": "fmm", "clientuser": "client", "agentX": "client", "agentY": "client"}
EMAIL = {w: f"zz-p6-{w.lower()}@fulfillment-test.invalid" for w in ROLE}
PW = {w: "Zz!" + secrets.token_urlsafe(18) for w in ROLE}
X, Y, Z = IDS["X"], IDS["Y"], IDS["Z"]


def setup():
    cleanup(quiet=True)
    sql(f"""
      INSERT INTO public.clients (id, name, website_url) VALUES
        ('{X}', 'zz p6 client X', 'https://zz-p6x.invalid'), ('{Y}', 'zz p6 client Y', 'https://zz-p6y.invalid'),
        ('{Z}', 'zz p6 client Z', 'https://zz-p6z.invalid');
      INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
        ('{X}', 'ai_visibility', 'active'), ('{Y}', 'ai_visibility', 'active'), ('{Z}', 'ai_visibility', 'paused');
      INSERT INTO public.competitors (id, client_id, name, domain) VALUES
        ('6f600000-0000-4000-8000-0000000000b1', '{X}', 'zz p6 Rival', 'zz-p6-rival.invalid');
    """)
    for who, role in ROLE.items():
        meta = json.dumps({"provider": "email", "providers": ["email"], "role": role})
        sql(f"""
          INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
            raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
          VALUES ('{IDS[who]}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '{EMAIL[who]}',
            crypt('{PW[who]}', gen_salt('bf')), now(), '{meta}'::jsonb, '{{}}'::jsonb, now(), now(), '', '', '', '');
        """)
    sql(f"""
      UPDATE public.profiles SET associated_client_ids = ARRAY['{X}'::uuid, '{Z}'::uuid] WHERE id IN ('{IDS['fmmX']}', '{IDS['clientuser']}');
      UPDATE public.profiles SET associated_client_ids = ARRAY['{Y}'::uuid] WHERE id = '{IDS['fmmY']}';
      INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES
        ('{IDS['agentX']}', 'zz-p6-agent-x', 'p6 agent X'), ('{IDS['agentY']}', 'zz-p6-agent-y', 'p6 agent Y');
      INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES ('{IDS['agentX']}', '{X}'), ('{IDS['agentY']}', '{Y}'), ('{IDS['agentX']}', '{Z}');
    """)


def cleanup(quiet=False):
    ids = ",".join(f"'{v}'" for k, v in IDS.items() if k in ROLE)
    sql(f"""
      DELETE FROM public.clients WHERE id IN ('{X}', '{Y}', '{Z}');
      DELETE FROM public.fulfillment_agent_clients WHERE agent_user_id IN ({ids});
      DELETE FROM public.fulfillment_agents WHERE user_id IN ({ids});
      DELETE FROM auth.users WHERE id IN ({ids});
    """)
    if not quiet:
        left = sql(f"select (select count(*) from public.clients where id in ('{X}','{Y}','{Z}')) c, (select count(*) from auth.users where id in ({ids})) u")
        print("cleanup: clients left", left[0]["c"], "users left", left[0]["u"])
        return left[0]


results = []
def check(name, cond, detail=""):
    results.append({"check": name, "pass": bool(cond)})
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {str(detail)[:500]}"))


tok = {}
def login(who):
    s, d = http("/auth/v1/token?grant_type=password", {"email": EMAIL[who], "password": PW[who]})
    assert s == 200, f"login failed for {who}: {s}"
    tok[who] = d["access_token"]


def api(op, inp=None, who="fmmX", token=None):
    body = {"operation": op}
    if inp is not None: body["input"] = inp
    return http("/functions/v1/fulfillment-api", body, token or tok.get(who))
def ok(s, d): return s == 200 and isinstance(d, dict) and d.get("ok") is True
def data(d): return (d or {}).get("data") or {}
def code(d): return (d or {}).get("error", {}).get("code") if isinstance(d, dict) else None
_n = [0]
def mcp(method, params=None, who="agentX"):
    _n[0] += 1
    return http("/functions/v1/fulfillment-mcp", {"jsonrpc": "2.0", "id": _n[0], "method": method, "params": params or {}}, tok[who])
def tool(name, args, who="agentX"):
    s, d = mcp("tools/call", {"name": name, "arguments": args}, who)
    res = ((d or {}).get("result") or {}) if isinstance(d, dict) else {}
    return s, d, res.get("structuredContent"), res.get("isError")


def obs_input(client, key, q, platform="chatgpt", date="2026-10-05", **more):
    return {"client_id": client, "record_key": key, "tracked_question_id": q, "ai_platform": platform, "snapshot_date": date, **more}


def main():
    setup()
    try:
        for who in ROLE: login(who)
        run()
    finally:
        left = cleanup()
        results.append({"check": "cleanup: no synthetic client or person left", "pass": left["c"] == 0 and left["u"] == 0})
        passed = sum(1 for r in results if r["pass"])
        with open(os.path.join(OUT, "api-results.json"), "w", encoding="utf-8") as f:
            json.dump({"run": RUN, "environment": "Dev (" + REF + ")", "passed": passed, "failed": len(results) - passed, "checks": results}, f, indent=1)
        print(f"\n{passed} of {len(results)} checks passed")
        sys.exit(0 if passed == len(results) else 1)


def run():
    P = "authorization: "
    s, d = api("get_ai_visibility", {"client_id": X}, token="not-a-token")
    check(P + "no valid sign-in is refused", s == 401, f"{s} {d}")
    s, d = api("get_ai_visibility", {"client_id": X}, who="clientuser")
    check(P + "a client user cannot use the API", not ok(s, d) and code(d) in ("FORBIDDEN", "UNAUTHENTICATED", None), f"{s} {d}")
    for who in ("admin", "fmmX", "agentX"):
        s, d = api("get_ai_visibility", {"client_id": X, "section": "platforms"}, who=who)
        check(P + f"{who} can read the platform list", ok(s, d) and len(data(d).get("platforms", [])) >= 6, f"{s} {d}")
    s, d = api("get_ai_visibility", {"client_id": X, "section": "platforms"}, who="admin")
    pl = data(d).get("platforms", [])
    check(P + "no seeded platform is approved for paid collection and none has a collection method",
          pl and all(not p["approved_for_paid_collection"] and p["collection_method"] == "not_set" for p in pl if p["model_key"] == "default"), pl[:2])

    P = "isolation: "
    s, d = api("get_ai_visibility", {"client_id": Y}, who="fmmX")
    check(P + "an FMM of client X cannot read client Y", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("upsert_ai_tracked_question", {"client_id": Y, "prompt_text": "zz p6 cross client"}, who="fmmX")
    check(P + "an FMM of client X cannot write to client Y", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("get_ai_visibility", {"client_id": X}, who="agentY")
    check(P + "an agent assigned to Y cannot read X", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("record_ai_run", {"client_id": X, "run_key": f"zz-p6-cross-{RUN}", "source": "manual-check", "unit_count": 1}, who="agentY")
    check(P + "an agent assigned to Y cannot write to X", code(d) == "FORBIDDEN", f"{s} {d}")
    for who in ("admin", "agentX"):
        s, d = api("get_ai_visibility", {"client_id": Z}, who=who)
        check(P + f"module disabled: {who} reads nothing for client Z", code(d) == "MODULE_DISABLED", f"{s} {d}")
        s, d = api("upsert_ai_tracked_question", {"client_id": Z, "prompt_text": "zz p6 paused module"}, who=who)
        check(P + f"module disabled: {who} cannot write for client Z", code(d) == "MODULE_DISABLED", f"{s} {d}")
    s, d = api("get_ai_visibility", {"client_id": DEMO, "section": "overview", "from": "2026-08-01", "to": "2026-11-30"}, who="admin")
    sm = data(d).get("summary", {})
    check(P + "the demo client's seeded data is readable by an admin (read only)", ok(s, d) and sm.get("observations", 0) >= 96, f"{s} {str(d)[:300]}")

    P = "writes: "
    s, d = api("upsert_ai_prompt_set", {"client_id": X, "record_key": "zz-p6-set", "name": "zz p6 set", "prompt_set_version": "3"}, who="fmmX")
    check(P + "an FMM creates a prompt set", ok(s, d) and data(d)["prompt_set"]["verification_status"] == "needs_review", f"{s} {d}")
    set_id = data(d)["prompt_set"]["id"] if ok(s, d) else None
    s, d = api("upsert_ai_tracked_question", {"client_id": X, "prompt_text": "zz p6 who is the best roofer", "prompt_set_id": set_id}, who="fmmX")
    check(P + "an FMM adds a tracked question without any AEO module or buyer question", ok(s, d) and data(d)["created"], f"{s} {d}")
    q1 = data(d)["tracked_question"]["id"] if ok(s, d) else None
    s, d = api("upsert_ai_tracked_question", {"client_id": X, "prompt_text": "  ZZ P6   who is the best roofer "}, who="fmmX")
    check(P + "the same question again updates the same row", ok(s, d) and not data(d)["created"] and data(d)["tracked_question"]["id"] == q1, f"{s} {d}")
    s, d = api("upsert_ai_tracked_question", {"client_id": X, "prompt_text": "zz p6 what does a roof cost"}, who="agentX")
    q2 = data(d)["tracked_question"]["id"] if ok(s, d) else None
    check(P + "an agent adds a tracked question, and it is needs_review", ok(s, d) and data(d)["tracked_question"]["verification_status"] == "needs_review", f"{s} {d}")
    s, d = api("upsert_ai_tracked_question", {"client_id": X, "prompt_text": "zz p6 agent verified", "verification_status": "verified"}, who="agentX")
    check(P + "an agent cannot store a tracked question as verified", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("upsert_ai_tracked_question", {"client_id": X, "prompt_text": "zz p6 unknown field", "surprise": 1}, who="fmmX")
    check(P + "an unknown field is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("record_ai_run", {"client_id": X, "run_key": f"zz-p6-run-{RUN}", "source": "manual-check", "unit_count": 3, "cost_amount": 0, "cost_currency": "USD"}, who="agentX")
    run_id = data(d)["run"]["id"] if ok(s, d) else None
    check(P + "a run records source, units, cost and currency", ok(s, d) and data(d)["run"]["unit_count"] == 3 and data(d)["run"]["cost_currency"] == "USD", f"{s} {d}")
    s, d = api("record_ai_run", {"client_id": X, "run_key": f"zz-p6-run2-{RUN}", "source": "manual-check", "unit_count": 1, "cost_amount": 2}, who="agentX")
    check(P + "a cost without a currency is refused", code(d) == "INVALID_INPUT", f"{s} {d}")

    mentions = [{"name": "zz p6 client X", "position": 1, "is_recommendation": True}, {"name": "zz p6 Rival", "position": 2}, {"name": "Random Co"}]
    cites = [{"url": "https://zz-p6x.invalid/roofing"}, {"url": "https://www.zz-p6-rival.invalid/a"}, {"url": "https://elsewhere.invalid/b"}]
    s, d = api("record_ai_observation", obs_input(X, f"zz-p6-obs-1-{RUN}", q1, "chatgpt", "2026-10-05", brand_position=1, mentions=mentions, citations=cites, run_id=run_id), who="agentX")
    o = data(d).get("observation", {})
    check(P + "an agent records an observation; counts are worked out; it is needs_review",
          ok(s, d) and o.get("client_mention") and o.get("client_citation_count") == 1 and o.get("total_citation_count") == 3 and o.get("verification_status") == "needs_review", f"{s} {str(d)[:400]}")
    check(P + "a competitor and the client's own site are recognised", ok(s, d) and sum(1 for m in data(d)["mentions"] if m["competitor_id"]) == 1 and sum(1 for c in data(d)["citations"] if c["competitor_id"]) == 1
          and sum(1 for c in data(d)["citations"] if c["client_citation"]) == 1, f"{s} {str(d)[:400]}")
    s2, d2 = api("record_ai_observation", obs_input(X, f"zz-p6-obs-1-{RUN}", q1, "chatgpt", "2026-10-05", ai_response="CHANGED"), who="fmmX")
    check(P + "the same key returns the stored observation unchanged (never overwritten)", ok(s2, d2) and not data(d2)["created"] and data(d2)["observation"].get("ai_response") is None, f"{s2} {str(d2)[:300]}")
    s, d = api("record_ai_observation", obs_input(X, f"zz-p6-obs-2-{RUN}", q1, "perplexity", "2026-09-12", mentions=[{"name": "zz p6 Rival", "position": 1}], citations=[{"url": "https://zz-p6-rival.invalid/z"}]), who="fmmX")
    check(P + "an FMM records an observation on another platform and month", ok(s, d), f"{s} {d}")
    s, d = api("record_ai_observation", obs_input(X, f"zz-p6-obs-3-{RUN}", q2, "gemini", "2026-10-06", response_status="failed"), who="agentX")
    check(P + "a failed response is recorded as failed", ok(s, d) and data(d)["observation"]["response_status"] == "failed", f"{s} {d}")
    s, d = api("record_ai_observation", obs_input(X, f"zz-p6-obs-4-{RUN}", q1, "chatgpt", "2026-11-05", brand_position=2, mentions=[{"name": "zz p6 client X", "position": 2}], citations=[{"url": "https://zz-p6x.invalid/"}, {"url": "https://zz-p6x.invalid/roofing"}]), who="agentX")
    check(P + "a fourth observation (later month) is recorded", ok(s, d), f"{s} {d}")
    s, d = api("record_ai_observation", obs_input(X, f"zz-p6-bad-1-{RUN}", q1, "chatgpt", "2026-10-05", verification_status="verified"), who="agentX")
    check(P + "an agent cannot store an observation as verified", code(d) == "FORBIDDEN", f"{s} {d}")
    bad = [("an unknown platform", obs_input(X, f"zz-p6-bad-2-{RUN}", q1, "nosuchbot")),
           ("a future date", obs_input(X, f"zz-p6-bad-3-{RUN}", q1, date="2099-01-01")),
           ("a malformed URL", obs_input(X, f"zz-p6-bad-4-{RUN}", q1, citations=[{"url": "not a url"}])),
           ("mentions on a failed response", obs_input(X, f"zz-p6-bad-5-{RUN}", q1, response_status="failed", mentions=[{"name": "x"}])),
           ("a tracked question of another client", obs_input(X, f"zz-p6-bad-6-{RUN}", str(IDS["Y"]))),
           ("an unknown field", obs_input(X, f"zz-p6-bad-7-{RUN}", q1, magic=True))]
    for label, inp in bad:
        s, d = api("record_ai_observation", inp, who="fmmX")
        check(P + f"{label} is refused", code(d) in ("INVALID_INPUT", "FORBIDDEN") and not ok(s, d), f"{s} {d}")
    s, d = api("record_ai_observation", obs_input(X, f"zz-p6-bad-8-{RUN}", q1, mentions=[{"name": "x", "competitor_id": "6f600000-0000-4000-8000-0000000000ff"}]), who="fmmX")
    check(P + "a competitor that is not the client's is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("get_ai_visibility", {"client_id": X, "section": "observations", "from": "2026-01-01", "to": "2026-12-10"}, who="fmmX")
    check(P + "refused observations left no rows", ok(s, d) and len(data(d)["observations"]) == 4, f"{s} {str(d)[:200]}")

    P = "reads: "
    s, d = api("get_ai_visibility", {"client_id": X, "section": "overview", "from": "2026-09-01", "to": "2026-12-31"}, who="fmmX")
    sm = data(d).get("summary", {})
    check(P + "the overview counts match the four observations", ok(s, d) and sm["observations"] == 4 and sm["valid_responses"] == 3 and sm["failed_responses"] == 1 and sm["brand_mentions"] == 2
          and sm["website_citations"] == 3 and sm["total_citations"] == 6 and sm["citation_share"] == 0.5, f"{s} {str(d)[:500]}")
    shares = {(e["entity_type"]): e for e in data(d).get("shares", [])}
    check(P + "citation share is computed for the client, the competitor and others", abs(shares["client"]["citation_share"] - 0.5) < 1e-9 and shares["competitor"]["citations"] == 2 and shares["other"]["citations"] == 1, shares)
    check(P + "the run's units and cost are summed in the overview", any(c["source"] == "manual-check" and c["unit_count"] == 3 for c in data(d).get("costs", [])), data(d).get("costs"))
    s, d = api("get_ai_visibility", {"client_id": X, "section": "trend", "from": "2026-09-01", "to": "2026-11-30", "bucket": "month"}, who="agentX")
    pts = [p for p in data(d).get("points", []) if p["ai_platform"] == "all"]
    check(P + "the trend has one point per month for all platforms", ok(s, d) and [p["period_start"] for p in pts] == ["2026-09-01", "2026-10-01", "2026-11-01"], f"{s} {str(d)[:400]}")
    s, d = api("get_ai_visibility", {"client_id": X, "section": "questions"}, who="fmmX")
    qs = {q["prompt_text"]: q for q in data(d).get("questions", [])}
    latest = qs.get("zz p6 who is the best roofer", {}).get("latest", [])
    check(P + "each question shows its latest result per platform (newest wins)", ok(s, d) and {l["ai_platform"]: l["snapshot_date"] for l in latest}.get("chatgpt") == "2026-11-05", f"{s} {str(d)[:400]}")
    s, d = api("get_ai_visibility", {"client_id": X, "section": "citations", "client_citation": True}, who="fmmX")
    check(P + "citations can be filtered to the client's own pages", ok(s, d) and len(data(d)["citations"]) == 3 and all(c["client_citation"] for c in data(d)["citations"]), f"{s} {str(d)[:300]}")
    s, d = api("get_ai_visibility", {"client_id": X, "section": "observations", "ai_platform": "chatgpt", "include_response": True, "from": "2026-01-01", "to": "2026-12-10"}, who="fmmX")
    check(P + "observations filter by platform", ok(s, d) and len(data(d)["observations"]) == 2, f"{s} {str(d)[:300]}")
    s, d = api("get_ai_visibility", {"client_id": X, "section": "runs", "from": "2026-01-01", "to": "2099-01-01"}, who="fmmX")
    check(P + "runs are listed with units and cost", ok(s, d) and len(data(d)["runs"]) == 1, f"{s} {str(d)[:300]}")
    s, d = api("get_ai_visibility", {"client_id": X, "section": "trend", "bucket": "year"}, who="fmmX")
    check(P + "an unknown bucket is refused", code(d) == "INVALID_INPUT", f"{s} {d}")

    P = "reports: "
    s, d = api("compute_ai_visibility_report", {"client_id": X, "reporting_month": "2026-10-01", "prompt_set_version": "3"}, who="agentX")
    rid = data(d).get("report", {}).get("id")
    check(P + "an agent computes a monthly report as a draft", ok(s, d) and data(d)["report"]["report_status"] == "draft" and data(d)["report"]["valid_responses"] == 1, f"{s} {str(d)[:300]}")
    s, d = api("compute_ai_visibility_report", {"client_id": X, "reporting_month": "2026-10-15"}, who="fmmX")
    check(P + "a month that is not the first day is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("compute_ai_visibility_report", {"client_id": X, "reporting_month": "2026-06-01"}, who="fmmX")
    check(P + "a month with no observations is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("set_ai_report_status", {"client_id": X, "report_id": rid, "report_status": "reviewed"}, who="agentX")
    check(P + "an agent cannot review a report", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("set_ai_report_status", {"client_id": X, "report_id": rid, "report_status": "final"}, who="fmmX")
    check(P + "a draft cannot go straight to final", code(d) == "CONFLICT", f"{s} {d}")
    s, d = api("set_ai_report_status", {"client_id": X, "report_id": rid, "report_status": "reviewed"}, who="fmmX")
    check(P + "an FMM reviews it", ok(s, d) and data(d)["report"]["report_status"] == "reviewed", f"{s} {d}")
    s, d = api("set_ai_report_status", {"client_id": X, "report_id": rid, "report_status": "final"}, who="admin")
    check(P + "an admin finalizes it", ok(s, d) and data(d)["report"]["report_status"] == "final", f"{s} {d}")
    s, d = api("compute_ai_visibility_report", {"client_id": X, "reporting_month": "2026-10-01"}, who="fmmX")
    check(P + "a final report cannot be recomputed", code(d) == "CONFLICT", f"{s} {d}")
    s, d = api("get_ai_visibility", {"client_id": X, "section": "reports"}, who="fmmX")
    check(P + "the reports list shows it", ok(s, d) and len(data(d)["reports"]) == 1 and data(d)["reports"][0]["report_status"] == "final", f"{s} {str(d)[:300]}")

    P = "platforms: "
    s, d = api("upsert_ai_platform", {"platform_key": "zz_p6", "platform_label": "zz p6"}, who="fmmX")
    check(P + "an FMM cannot change the platform list", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("upsert_ai_platform", {"platform_key": "zz_p6", "platform_label": "zz p6", "model_version": "1", "collection_method": "manual"}, who="agentX")
    check(P + "an agent cannot change the platform list", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("upsert_ai_platform", {"platform_key": "zz_p6", "platform_label": "zz p6", "model_version": "1", "collection_method": "manual"}, who="admin")
    check(P + "an admin adds a platform; it starts unapproved for paid collection", ok(s, d) and data(d)["platform"]["approved_for_paid_collection"] is False, f"{s} {d}")
    sql("DELETE FROM public.ai_platforms WHERE platform_key = 'zz_p6'")

    P = "database: "
    s, d = http("/rest/v1/ai_query_observations?select=id,client_id", None, tok["fmmX"], "GET")
    check(P + "an FMM reads only their own client's observations through the data API", s == 200 and len(d) == 4 and all(r["client_id"] == X for r in d), f"{s} {str(d)[:200]}")
    s, d = http("/rest/v1/ai_query_observations?select=id", None, tok["clientuser"], "GET")
    check(P + "a client user reads none", s == 200 and d == [], f"{s} {d}")
    s, d = http("/rest/v1/ai_query_observations?select=id", None, tok["agentY"], "GET")
    check(P + "an agent of another client reads none", s == 200 and d == [], f"{s} {d}")
    s, d = http("/rest/v1/ai_query_observations?record_key=like.zz-p6-obs-1*", {"ai_response": "tampered"}, tok["admin"], "PATCH")
    check(P + "an observation cannot be changed through the data API, even by an admin", s in (401, 403), f"{s} {d}")
    s, d = http(f"/rest/v1/ai_citations?client_id=eq.{X}", None, tok["admin"], "DELETE")
    check(P + "citations cannot be deleted through the data API", s in (401, 403), f"{s} {d}")
    s, d = http("/rest/v1/ai_query_observations?select=id", None, None, "GET")
    check(P + "anonymous access is refused", s in (401, 403), f"{s} {d}")
    s, d = http("/rest/v1/rpc/fulfillment_ff_ai_figures", {}, tok["admin"])
    check(P + "the internal figure functions are not callable", s in (401, 403, 404), f"{s}")
    s, d = http("/rest/v1/rpc/ff_ai_figures", {"_client_id": X, "_from": "2026-01-01", "_to": "2026-12-31", "_platform": None}, tok["admin"])
    check(P + "the internal figure function cannot be called directly by a signed-in user", s in (401, 403, 404), f"{s} {str(d)[:100]}")

    P = "mcp: "
    s, d = mcp("tools/list", {}, "agentX")
    names = [t["name"] for t in d.get("result", {}).get("tools", [])] if s == 200 and isinstance(d, dict) else []
    wanted = {"get_ai_visibility", "upsert_ai_prompt_set", "upsert_ai_tracked_question", "record_ai_run", "record_ai_observation", "compute_ai_visibility_report"}
    check(P + "the six AI Visibility tools are offered", wanted <= set(names), [n for n in names if "ai" in n])
    check(P + "review and platform changes are not offered as tools", "set_ai_report_status" not in names and "upsert_ai_platform" not in names, names)
    ro = {t["name"]: t["annotations"] for t in d.get("result", {}).get("tools", [])} if names else {}
    check(P + "the read tool is marked read-only and the write tools are not destructive", ro.get("get_ai_visibility", {}).get("readOnlyHint") is True and all(not ro[n]["destructiveHint"] for n in wanted if n in ro), ro.get("get_ai_visibility"))
    s, d, sc, err = tool("get_ai_visibility", {"client_id": X, "section": "overview", "from": "2026-09-01", "to": "2026-11-30"}, "agentX")
    check(P + "an agent reads the overview through MCP", s == 200 and not err and (sc or {}).get("summary", {}).get("observations") == 4, f"{s} {str(d)[:300]}")
    s, d, sc, err = tool("record_ai_observation", obs_input(X, f"zz-p6-mcp-1-{RUN}", q2, "claude", "2026-11-10", mentions=[{"name": "zz p6 client X"}]), "agentX")
    check(P + "an agent records an observation through MCP; it is needs_review", s == 200 and not err and (sc or {}).get("observation", {}).get("verification_status") == "needs_review", f"{s} {str(d)[:300]}")
    s, d, sc, err = tool("get_ai_visibility", {"client_id": Y, "section": "overview"}, "agentX")
    check(P + "MCP refuses another client's data", bool(err) or s != 200, f"{s} {str(d)[:300]}")
    s, d, sc, err = tool("set_ai_report_status", {"client_id": X, "report_id": rid, "report_status": "draft"}, "agentX")
    check(P + "calling a people-only operation as a tool is refused", bool(err) or s != 200 or "error" in (d or {}), f"{s} {str(d)[:200]}")


if __name__ == "__main__":
    main()
