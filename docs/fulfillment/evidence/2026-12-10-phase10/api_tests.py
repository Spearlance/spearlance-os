"""Phase 10 (opportunities, pitches and expert approvals) HTTP tests against Dev: the staff and agent side in
`fulfillment-api` and `fulfillment-mcp`, and the expert's side in the public `expert-portal` Edge Function.
Synthetic accounts and data only.

Usage: python api_tests.py
Environment: FF_MAIN_ENV = path of the .env file that holds SUPABASE_ACCESS_TOKEN (read, used, never printed).
FF_OUT = folder for api-results.json (default: this folder).

The run creates its own synthetic people, clients and experts in Dev through the Management API, signs the experts in
with random passwords kept in memory only, runs the checks over HTTP, and removes everything it created (clients cascade,
people, audit rows). Names start with "zz p10". The public function is called WITHOUT any Supabase key, as the real page does.
Nothing is sent anywhere outside Dev; no provider (Featured.com or any other) is involved.
"""
import json, os, re, secrets, sys, time, urllib.request, urllib.error

REF = "zlljsdaxsggkasvympku"           # Dev. The only project this script talks to.
MAIN_ENV = os.environ["FF_MAIN_ENV"]
OUT = os.environ.get("FF_OUT", os.path.dirname(os.path.abspath(__file__)))
TOKEN = next(l.split("=", 1)[1].strip() for l in open(MAIN_ENV) if l.startswith("SUPABASE_ACCESS_TOKEN="))
URL = f"https://{REF}.supabase.co"
RUN = time.strftime("%Y%m%d%H%M%S")


def mgmt(path, body=None, method="POST"):
    req = urllib.request.Request(f"https://api.supabase.com/v1/projects/{REF}{path}",
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return json.loads(r.read().decode() or "null")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"management API {e.code}: {e.read().decode()[:300]}")


def sql(q):
    return mgmt("/database/query", {"query": q})


KEYS = {k["name"]: k["api_key"] for k in mgmt("/api-keys?reveal=true", method="GET")}
ANON = KEYS["anon"]


def http(path, body=None, token=None, method="POST", headers=None, key=True, url=None):
    h = {"Content-Type": "application/json"}
    if key: h["apikey"] = ANON
    if token: h["Authorization"] = f"Bearer {token}"
    if headers: h.update(headers)
    raw = body if isinstance(body, (bytes, str)) else (json.dumps(body) if body is not None else None)
    req = urllib.request.Request((url or URL + path), data=raw.encode() if isinstance(raw, str) else raw, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            raw_out, status, hdr = r.read(), r.status, dict(r.headers)
    except urllib.error.HTTPError as e:
        raw_out, status, hdr = e.read(), e.code, dict(e.headers)
    txt = raw_out.decode("utf-8", "replace")
    try: d = json.loads(txt) if txt else None
    except Exception: d = txt
    return status, d, txt, hdr


IDS = {
    "X": "6fa00000-0000-4000-8000-0000000000a1", "Y": "6fa00000-0000-4000-8000-0000000000a2",
    "admin": "6fa00000-0000-4000-8000-000000000001", "fmmX": "6fa00000-0000-4000-8000-000000000002",
    "fmmY": "6fa00000-0000-4000-8000-000000000003", "agentX": "6fa00000-0000-4000-8000-000000000005",
    "annX": "6fa00000-0000-4000-8000-0000000000b2", "bobX": "6fa00000-0000-4000-8000-0000000000b3",
    "catX": "6fa00000-0000-4000-8000-0000000000b4", "beaY": "6fa00000-0000-4000-8000-0000000000b5",
}
ROLE = {"admin": "admin", "fmmX": "fmm", "fmmY": "fmm", "agentX": "client"}
EMAIL = {w: f"zz-p10-{w.lower()}@fulfillment-test.invalid" for w in ROLE}
PW = {w: "Zz!" + secrets.token_urlsafe(18) for w in ROLE}
X, Y = IDS["X"], IDS["Y"]
ANN, BOB, CAT, BEA = IDS["annX"], IDS["bobX"], IDS["catX"], IDS["beaY"]
CLIENT_IDS = f"'{X}', '{Y}'"


def setup():
    cleanup(quiet=True)
    sql(f"""
      INSERT INTO public.clients (id, name, website_url) VALUES
        ('{X}', 'zz p10 client X', 'https://zz-p10x.invalid'), ('{Y}', 'zz p10 client Y', 'https://zz-p10y.invalid');
      INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES ('{X}', 'authority', 'active'), ('{Y}', 'authority', 'active');
      INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary) VALUES
        ('{ANN}', '{X}', 'expert', 'zz p10 Ann', false), ('{BOB}', '{X}', 'expert', 'zz p10 Bob', false),
        ('{CAT}', '{X}', 'expert', 'zz p10 Cat', false), ('{BEA}', '{Y}', 'expert', 'zz p10 Bea', false);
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
      UPDATE public.profiles SET associated_client_ids = ARRAY['{X}'::uuid] WHERE id = '{IDS['fmmX']}';
      UPDATE public.profiles SET associated_client_ids = ARRAY['{Y}'::uuid] WHERE id = '{IDS['fmmY']}';
      INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES ('{IDS['agentX']}', 'zz-p10-agent-x', 'p10 agent X');
      INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES ('{IDS['agentX']}', '{X}');
    """)


def cleanup(quiet=False):
    ids = ",".join(f"'{v}'" for k, v in IDS.items() if k in ROLE)
    sql(f"""
      UPDATE public.feature_flags SET enabled = true WHERE key = 'fulfillment_experts';
      DELETE FROM public.fulfillment_audit_log WHERE client_id IN ({CLIENT_IDS});
      DELETE FROM public.fulfillment_verifications WHERE client_id IN ({CLIENT_IDS});
      DELETE FROM public.clients WHERE id IN ({CLIENT_IDS});
      DELETE FROM public.fulfillment_agent_clients WHERE agent_user_id IN ({ids});
      DELETE FROM public.fulfillment_agents WHERE user_id IN ({ids});
      DELETE FROM auth.users WHERE id IN ({ids});
      DELETE FROM public.fulfillment_audit_log WHERE (before ->> 'client_id') IN ({CLIENT_IDS}) OR (after ->> 'client_id') IN ({CLIENT_IDS});
    """)
    if not quiet:
        left = sql(f"""select (select count(*) from public.clients where id in ({CLIENT_IDS})) c,
          (select count(*) from auth.users where id in ({ids})) u,
          (select count(*) from public.fulfillment_audit_log where client_id in ({CLIENT_IDS}) or (before ->> 'client_id') in ({CLIENT_IDS}) or (after ->> 'client_id') in ({CLIENT_IDS})) a,
          (select count(*) from public.expert_portal_links where client_id in ({CLIENT_IDS})) l,
          (select count(*) from public.expert_pitches where client_id in ({CLIENT_IDS})) p,
          (select count(*) from public.media_features where client_id in ({CLIENT_IDS})) m,
          (select count(*) from public.authority_opportunities where client_id in ({CLIENT_IDS})) o,
          (select count(*) from public.fulfillment_task_refs where client_id in ({CLIENT_IDS})) t,
          (select count(*) from public.fulfillment_outbox where client_id in ({CLIENT_IDS})) ob,
          (select enabled from public.feature_flags where key = 'fulfillment_experts') flag""")
        print("cleanup:", left[0])
        return left[0]


results = []
def check(name, cond, detail=""):
    results.append({"check": name, "pass": bool(cond)})
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {str(detail)[:400]}"))


tok = {}
def login(who):
    s, d, _, _ = http("/auth/v1/token?grant_type=password", {"email": EMAIL[who], "password": PW[who]})
    assert s == 200, f"login failed for {who}: {s}"
    tok[who] = d["access_token"]


def api(op, inp=None, who="agentX"):
    body = {"operation": op}
    if inp is not None: body["input"] = inp
    s, d, txt, _ = http("/functions/v1/fulfillment-api", body, tok.get(who))
    return s, d, txt
def ok(s, d): return s == 200 and isinstance(d, dict) and d.get("ok") is True
def data(d): return (d or {}).get("data") or {}
def code(d): return (d or {}).get("error", {}).get("code") if isinstance(d, dict) else None
_n = [0]
def mcp(method, params=None, who="agentX"):
    _n[0] += 1
    s, d, txt, _ = http("/functions/v1/fulfillment-mcp", {"jsonrpc": "2.0", "id": _n[0], "method": method, "params": params or {}}, tok[who])
    return s, d, txt


ALL_TEXT = []   # every response body seen by the public function, scanned at the end
def portal(action, fields=None, token=None, session=None, extra=None, raw=None):
    h = dict(extra or {})
    if session: h["x-expert-session"] = session
    body = raw if raw is not None else {"action": action, **(fields or {})}
    s, d, txt, hdr = http("/functions/v1/expert-portal", body, token, headers=h, key=False)
    ALL_TEXT.append(txt)
    return s, d, txt, hdr


def sign_in(entity, label):
    row = sql(f"select token, setup_code from public.expert_portal_links where entity_id = '{entity}' and status = 'active'")[0]
    pw = "correct horse battery " + secrets.token_hex(4)
    s, d, _, _ = portal("set_password", {"setup_code": row["setup_code"], "password": pw}, token=row["token"])
    assert s == 200, f"set password failed for {label}: {s}"
    return row["token"], d["session"], pw, row["setup_code"]


def pitch_row(pid):
    r = sql(f"select * from public.expert_pitches where id = '{pid}'")
    return r[0] if r else None


def main():
    setup()
    try:
        for who in ROLE: login(who)
        run()
    except BaseException as e:
        results.append({"check": "the run itself did not crash: " + repr(e)[:200], "pass": False})
        print("CRASH", repr(e))
    finally:
        left = cleanup()
        results.append({"check": "cleanup: no synthetic client, person, expert, link, opportunity, pitch, media feature, task, outbox row or audit row left, and the flag is back on",
                        "pass": all(left[k] == 0 for k in ("c", "u", "a", "l", "p", "m", "o", "t", "ob")) and left["flag"] is True})
        passed = sum(1 for r in results if r["pass"])
        with open(os.path.join(OUT, "api-results.json"), "w", encoding="utf-8") as f:
            json.dump({"run": RUN, "environment": "Dev (" + REF + ")", "passed": passed, "failed": len(results) - passed, "checks": results}, f, indent=1)
        print(f"\n{passed} of {len(results)} checks passed")
        sys.exit(0 if passed == len(results) else 1)


def run():
    NF = {"error": "not_found"}
    tokA, sesA, pwA, setupA = sign_in(ANN, "Ann")
    tokB, sesB, pwB, setupB = sign_in(BOB, "Bob")
    tokC, sesC, pwC, setupC = sign_in(BEA, "Bea")
    held = [tokA, tokB, tokC, setupA, setupB, setupC, pwA, pwB, pwC]
    sessions = [sesA, sesB, sesC]

    # ---------------------------------------------------------------- the tool list
    P = "tools: "
    s, d, txt = mcp("tools/list")
    names = {t["name"] for t in (d or {}).get("result", {}).get("tools", [])}
    added = {"list_pitch_pipeline", "get_pitch", "propose_expert_match", "save_pitch_draft", "request_pitch_approval", "record_pitch_submission", "record_pitch_outcome", "get_authority_building_summary"}
    check(P + "the eight pitch tools are MCP tools", added <= names, sorted(added - names))
    check(P + "approve_pitch_under_permission and withdraw_pitch are NOT MCP tools", "approve_pitch_under_permission" not in names and "withdraw_pitch" not in names, sorted(n for n in names if "approve" in n or "withdraw" in n))
    check(P + "there is no tool an agent could use to approve anything", not [n for n in names if "approve" in n and n != "request_pitch_approval"], sorted(names))

    # ---------------------------------------------------------------- an agent records an opportunity
    P = "opportunity: "
    s, d, txt = api("upsert_authority_opportunity", {
        "client_id": X, "record_key": f"zz-p10-opp-{RUN}", "opportunity_type": "media_feature", "title": f"zz p10 Rising material costs {RUN}",
        "provider": "featured", "provider_result_id": f"FEAT-{RUN}", "opportunity_kind": "media_query", "outlet": "zz p10 Builders Review (synthetic)",
        "request_summary": "A reporter wants a contractor's view on material costs.", "request_detail": "Three questions about lumber, roofing and labor costs. Reply with 150 words.",
        "internal_notes": "ZZINTERNAL-SECRET-NOTE staff only", "source_link": "https://zz-p10-outlet.invalid/query/1", "opportunity_deadline": time.strftime("%Y-%m-%d", time.gmtime(time.time() + 8 * 86400)),
        "opportunity_stage": "discovered", "data_source": "synthetic"})
    opp = data(d).get("opportunity", {})
    check(P + "the agent records an opportunity with provider, provider id, kind, outlet, summary, detail, internal notes and a learn-more link",
          ok(s, d) and opp.get("provider") == "featured" and opp.get("provider_result_id") == f"FEAT-{RUN}" and opp.get("opportunity_kind") == "media_query" and opp.get("opportunity_stage") == "discovered" and opp.get("source_link"), f"{s} {txt[:300]}")
    OPP = opp["id"]
    s, d, txt = api("upsert_authority_opportunity", {"client_id": X, "record_key": f"zz-p10-opp-dup-{RUN}", "opportunity_type": "media_feature", "title": "zz p10 dup", "provider": "featured", "provider_result_id": f"FEAT-{RUN}"})
    check(P + "the same provider and provider id again (another key) is refused as CONFLICT", code(d) == "CONFLICT", f"{s} {txt[:200]}")
    s, d, txt = api("upsert_authority_opportunity", {"client_id": X, "record_key": f"zz-p10-opp-bad-{RUN}", "opportunity_type": "media_feature", "title": "zz p10 bad", "provider": "twitter"})
    check(P + "an unknown provider is refused by the schema", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("upsert_authority_opportunity", {"client_id": X, "record_key": f"zz-p10-opp-bad2-{RUN}", "opportunity_type": "media_feature", "title": "zz p10 bad", "price": 5})
    check(P + "an unknown field is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("upsert_authority_opportunity", {"client_id": X, "record_key": f"zz-p10-opp-won-{RUN}", "opportunity_type": "media_feature", "title": "zz p10 won", "opportunity_stage": "won"})
    check(P + "an agent still cannot mark an opportunity won", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("update_authority_opportunity", {"client_id": X, "opportunity_id": OPP, "opportunity_stage": "approved"})
    check(P + "nor approve one, through update either", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("upsert_authority_opportunity", {"client_id": X, "record_key": f"zz-p10-opp-q-{RUN}", "opportunity_type": "media_feature", "title": f"zz p10 qualified {RUN}", "opportunity_stage": "qualified", "opportunity_kind": "podcast"})
    check(P + "the new stage qualified is accepted", ok(s, d) and data(d)["opportunity"]["opportunity_stage"] == "qualified", f"{s} {txt[:200]}")
    s, d, txt = api("upsert_authority_opportunity", {"client_id": Y, "record_key": f"zz-p10-opp-y-{RUN}", "opportunity_type": "media_feature", "title": "zz p10 Y", "provider": "featured", "provider_result_id": f"FEAT-{RUN}"}, "agentX")
    check(P + "an agent cannot record an opportunity for a client it does not hold", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("upsert_authority_opportunity", {"client_id": Y, "record_key": f"zz-p10-opp-y-{RUN}", "opportunity_type": "media_feature", "title": "zz p10 Y", "provider": "featured", "provider_result_id": f"FEAT-{RUN}"}, "fmmY")
    check(P + "the same provider id for another client is fine", ok(s, d), f"{s} {txt[:200]}")
    OPP_Y = data(d)["opportunity"]["id"]

    # ---------------------------------------------------------------- match, draft, request approval
    P = "pipeline: "
    s, d, txt = api("propose_expert_match", {"client_id": X, "opportunity_id": OPP, "entity_id": ANN, "match_score": 91, "match_rationale": "Ann has re-roofed 120 NH homes. ZZ-WHY-ANN"})
    pa = data(d).get("pitch", {})
    check(P + "the agent matches Ann: a pitch in stage matched", ok(s, d) and pa.get("stage") == "matched" and pa.get("expert_name") == "zz p10 Ann" and pa.get("match_score") == 91, f"{s} {txt[:300]}")
    PA = pa["id"]
    s, d, txt = api("propose_expert_match", {"client_id": X, "opportunity_id": OPP, "entity_id": ANN, "match_score": 120})
    check(P + "a score over 100 is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("propose_expert_match", {"client_id": X, "opportunity_id": OPP, "entity_id": BEA})
    check(P + "another client's expert cannot be matched", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("propose_expert_match", {"client_id": X, "opportunity_id": OPP, "entity_id": BOB, "match_score": 40, "match_rationale": "Bob does gutters"})
    PB = data(d)["pitch"]["id"]
    s, d, txt = api("propose_expert_match", {"client_id": X, "opportunity_id": OPP, "entity_id": CAT, "match_score": 30})
    PC = data(d)["pitch"]["id"]
    s, d, txt = api("request_pitch_approval", {"client_id": X, "pitch_id": PA})
    check(P + "approval cannot be requested before a draft exists", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("save_pitch_draft", {"client_id": X, "pitch_id": PA, "draft_text": "Material costs are up about 12% this year; here is what I tell homeowners."})
    check(P + "the agent saves a draft: matched to drafting", ok(s, d) and data(d)["pitch"]["stage"] == "drafting", f"{s} {txt[:200]}")
    s, d, txt = api("request_pitch_approval", {"client_id": X, "pitch_id": PA})
    check(P + "the agent requests approval: awaiting_approval", ok(s, d) and data(d)["pitch"]["stage"] == "awaiting_approval", f"{s} {txt[:300]}")
    task = data(d).get("task", {})
    check(P + "with no ClickUp mapping the approval request still succeeds and says why no task was made", task.get("created") is False and "mapping" in (task.get("reason") or ""), task)

    # ---------------------------------------------------------------- the expert's page
    P = "portal: "
    s, d, txt, hdr = portal("list_pitches", token=tokA, session=sesA)
    plist = (d or {}).get("pitches", [])
    mine = next((p for p in plist if p["id"] == PA), None)
    check(P + "Ann lists her pitches: this one needs her approval, with the wording, outlet, kind, summary, rationale, link and deadline",
          s == 200 and mine and mine["stage"] == "needs_approval" and mine["draft_text"].startswith("Material costs") and mine["outlet"] == "zz p10 Builders Review (synthetic)"
          and mine["kind"] == "media_query" and mine["request_summary"].startswith("A reporter") and "ZZ-WHY-ANN" in mine["match_rationale"] and mine["source_link"].startswith("https://zz-p10-outlet.invalid")
          and mine["deadline"], f"{s} {txt[:300]}")
    check(P + "the list says how many are waiting", (d or {}).get("waiting_count") == 1, txt[:200])
    check(P + "the answer is Cache-Control no-store", "no-store" in hdr.get("Cache-Control", ""), hdr)
    s, d, txt, _ = portal("list_pitches", token=tokB, session=sesB)
    check(P + "Bob sees his own pitch as 'preparing' (no wording) and nothing of Ann's", s == 200 and [p["stage"] for p in d["pitches"]] == ["preparing"] and d["pitches"][0]["draft_text"] is None and d["pitches"][0]["id"] == PB, txt[:300])
    check(P + "Bob's list never contains Ann's wording", "Material costs" not in txt and PA not in txt)
    s, d, txt, _ = portal("list_pitches", token=tokC, session=sesC)
    check(P + "an expert of another client sees nothing", s == 200 and d["pitches"] == [], txt[:200])
    flat = json.dumps(plist)
    check(P + "the expert's list never carries internal notes, the match score, a stored hash or staff fields",
          "ZZINTERNAL" not in flat and "match_score" not in flat and "internal_notes" not in flat and "approved_text_hash" not in flat and "created_by" not in flat and "expert_name" not in flat, flat[:300])
    s, d, txt, _ = portal("list_pitches", token=tokA, session=None)
    check(P + "no session is 401 signin_required", s == 401 and d == {"error": "signin_required"}, f"{s} {txt}")
    s, d, txt, _ = portal("list_pitches", token=None, session=sesA)
    check(P + "no link token is the generic 404", s == 404 and d == NF, f"{s} {txt}")
    s, d, txt, _ = portal("list_pitches", token=tokB, session=sesA)
    check(P + "Bob's link with Ann's session is 401", s == 401, f"{s} {txt}")
    s, d, txt, _ = portal("get_profile", token=tokA, session=sesA)
    check(P + "the profile carries waiting_count 1", s == 200 and d["profile"]["waiting_count"] == 1, txt[:200])

    s, d, txt, _ = portal("save_pitch_input", {"pitch_id": PA, "expert_input": "Please mention that I have done this for 22 years."}, tokA, sesA)
    check(P + "Ann saves her own notes", s == 200 and d["pitch"]["expert_input"].startswith("Please mention"), f"{s} {txt[:200]}")
    s, d, txt, _ = portal("save_pitch_input", {"pitch_id": PA, "draft_text": "Material costs are up about 12%; here is what I tell homeowners. (Ann's edit)"}, tokA, sesA)
    check(P + "Ann edits the wording while it waits: it stays awaiting approval", s == 200 and d["pitch"]["stage"] == "needs_approval", f"{s} {txt[:200]}")
    row = pitch_row(PA)
    check(P + "the database marks the draft as edited by the expert", row["draft_last_edited_by"] == "expert" and row["stage"] == "awaiting_approval", row)
    s, d, txt, _ = portal("save_pitch_input", {"pitch_id": PA, "match_score": 5}, tokA, sesA)
    check(P + "she cannot write a field of ours (match_score): refused by name", s == 400 and d["error"] == "invalid" and "match_score" in d["fields"], f"{s} {txt}")
    s, d, txt, _ = portal("save_pitch_input", {"pitch_id": PA, "draft_text": ""}, tokA, sesA)
    check(P + "empty wording is refused", s == 400 and d["error"] == "invalid", f"{s} {txt}")
    s, d, txt, _ = portal("save_pitch_input", {"pitch_id": PA, "expert_input": "x" * 10001}, tokA, sesA)
    check(P + "notes over 10,000 characters are refused", s == 400 and d["error"] == "invalid", f"{s} {txt[:100]}")
    for label, tk, se in (("Bob (same client)", tokB, sesB), ("Bea (another client)", tokC, sesC)):
        s, d, txt, _ = portal("save_pitch_input", {"pitch_id": PA, "expert_input": "hijack"}, tk, se)
        check(P + f"{label} writing notes on Ann's pitch is the generic 404", s == 404 and d == NF, f"{s} {txt}")
        s, d, txt, _ = portal("approve_pitch", {"pitch_id": PA, "typed_name": "Not Ann", "shown_text": "x"}, tk, se)
        check(P + f"{label} approving Ann's pitch is the generic 404", s == 404 and d == NF, f"{s} {txt}")
        s, d, txt, _ = portal("decline_pitch", {"pitch_id": PA}, tk, se)
        check(P + f"{label} declining Ann's pitch is the generic 404", s == 404 and d == NF, f"{s} {txt}")
    check(P + "none of that changed Ann's pitch", pitch_row(PA)["expert_input"].startswith("Please mention") and pitch_row(PA)["stage"] == "awaiting_approval")
    s, d, txt, _ = portal("approve_pitch", {"pitch_id": PB, "typed_name": "Bob Pitch", "shown_text": "x"}, tokB, sesB)
    check(P + "Bob cannot approve a pitch that is still being prepared", s == 400 and d["error"] == "invalid" and "pitch" in d["fields"], f"{s} {txt}")
    s, d, txt, _ = portal("approve_pitch", {"pitch_id": PA, "typed_name": "Ann", "shown_text": "something else"}, tokA, sesA)
    check(P + "approving wording that is not the current wording: 409 changed, nothing approved", s == 409 and d == {"error": "changed"} and pitch_row(PA)["stage"] == "awaiting_approval", f"{s} {txt}")
    s, d, txt, _ = portal("approve_pitch", {"pitch_id": PA, "typed_name": "A", "shown_text": row["draft_text"]}, tokA, sesA)
    check(P + "a typed name of one character is refused (field typed_name)", s == 400 and "typed_name" in d["fields"], f"{s} {txt}")
    s, d, txt, _ = portal("approve_pitch", {"pitch_id": PA, "shown_text": row["draft_text"]}, tokA, sesA)
    check(P + "a missing typed name is refused by name", s == 400 and d["error"] == "invalid" and "typed_name" in d["fields"], f"{s} {txt}")
    s, d, txt, _ = portal("approve_pitch", {"pitch_id": PA, "typed_name": "Ann Example", "shown_text": row["draft_text"], "approved_by": "admin"}, tokA, sesA)
    check(P + "an unknown field (approved_by) is refused by name", s == 400 and "approved_by" in d["fields"] and pitch_row(PA)["stage"] == "awaiting_approval", f"{s} {txt}")
    s, d, txt, _ = portal("approve_pitch", {"pitch_id": PA, "typed_name": "Ann Example", "shown_text": row["draft_text"]}, tokA, sesA)
    check(P + "Ann approves with her typed name: approved, waiting count 0", s == 200 and d["pitch"]["stage"] == "approved" and d["waiting_count"] == 0 and d["pitch"]["approved_name"] == "Ann Example", f"{s} {txt[:300]}")
    row = pitch_row(PA)
    check(P + "the database holds: approved via expert_portal, no staff approver, the hash of exactly that wording",
          row["approved_via"] == "expert_portal" and row["approved_by"] is None and re.fullmatch(r"[0-9a-f]{64}", row["approved_text_hash"] or "") is not None and row["approved_name"] == "Ann Example", row)
    hash1 = row["approved_text_hash"]
    check(P + "the stored hash is sha256 of the stored wording", sql(f"select encode(sha256(convert_to(draft_text,'UTF8')),'hex') = approved_text_hash ok from public.expert_pitches where id='{PA}'")[0]["ok"] is True)

    # ---------------------------------------------------------------- a change voids the approval; submission rules
    P = "approval: "
    s, d, txt = api("record_pitch_submission", {"client_id": X, "pitch_id": PB, "submission_channel": "email"})
    check(P + "submitting a pitch that is not approved is refused (APPROVAL_REQUIRED)", code(d) == "APPROVAL_REQUIRED", f"{s} {txt[:200]}")
    s, d, txt = api("save_pitch_draft", {"client_id": X, "pitch_id": PA, "draft_text": "Changed after approval: a different quote entirely."})
    check(P + "the agent changes the wording of the approved pitch: the approval is voided and it is back to awaiting approval",
          ok(s, d) and data(d)["pitch"]["stage"] == "awaiting_approval" and data(d)["approval_voided"] is True and data(d)["pitch"]["approved_at"] is None, f"{s} {txt[:300]}")
    s, d, txt = api("record_pitch_submission", {"client_id": X, "pitch_id": PA, "submission_channel": "email"})
    check(P + "submitting after a text change is refused", code(d) == "APPROVAL_REQUIRED" and pitch_row(PA)["stage"] == "awaiting_approval", f"{s} {txt[:200]}")
    s, d, txt, _ = portal("approve_pitch", {"pitch_id": PA, "typed_name": "Ann Example", "shown_text": "Changed after approval: a different quote entirely."}, tokA, sesA)
    check(P + "Ann approves the new wording", s == 200 and d["pitch"]["stage"] == "approved", f"{s} {txt[:200]}")
    check(P + "the new approval carries a different hash", pitch_row(PA)["approved_text_hash"] != hash1)
    s, d, txt, _ = portal("save_pitch_input", {"pitch_id": PA, "draft_text": "Sneaky"}, tokA, sesA)
    check(P + "after approving, Ann can no longer change the wording through her page", s == 400 and d["error"] == "invalid", f"{s} {txt}")

    # ---------------------------------------------------------------- an agent can not approve, by any path
    P = "agent: "
    s, d, txt = api("approve_pitch_under_permission", {"client_id": X, "pitch_id": PB}, "agentX")
    check(P + "approve_pitch_under_permission is refused for the agent (FORBIDDEN)", code(d) == "FORBIDDEN" and pitch_row(PB)["stage"] == "matched", f"{s} {txt[:200]}")
    api("save_pitch_draft", {"client_id": X, "pitch_id": PB, "draft_text": "Bob's gutters wording."})
    api("request_pitch_approval", {"client_id": X, "pitch_id": PB})
    s, d, txt = api("approve_pitch_under_permission", {"client_id": X, "pitch_id": PB}, "agentX")
    check(P + "also for a pitch that is waiting for approval", code(d) == "FORBIDDEN" and pitch_row(PB)["stage"] == "awaiting_approval", f"{s} {txt[:200]}")
    s, d, txt = api("withdraw_pitch", {"client_id": X, "pitch_id": PB}, "agentX")
    check(P + "withdraw_pitch is refused for the agent", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    for tool in ("approve_pitch_under_permission", "withdraw_pitch"):
        s, d, txt = mcp("tools/call", {"name": tool, "arguments": {"client_id": X, "pitch_id": PB}})
        check(P + f"{tool} through MCP is not a tool", (d or {}).get("error") is not None or (d or {}).get("result", {}).get("isError") is True, f"{s} {txt[:200]}")
    s, d, txt = api("approve_pitch", {"client_id": X, "pitch_id": PB}, "agentX")
    check(P + "there is no operation approve_pitch for anyone", code(d) == "UNKNOWN_OPERATION" or s == 404, f"{s} {txt[:200]}")
    # Straight at the database with the agent's own token (PostgREST): no table write, no engine, no portal functions.
    s, d, txt, _ = http(f"/rest/v1/expert_pitches?id=eq.{PB}", {"stage": "approved"}, tok["agentX"], method="PATCH")
    check(P + "the agent cannot update the pitch table directly", s in (401, 403) and pitch_row(PB)["stage"] == "awaiting_approval", f"{s} {txt[:200]}")
    for fn, body in (("ff_pitch_apply", {"_client_id": X, "_pitch_id": PB, "_action": "approve_expert", "_actor": "expert", "_args": {}}),
                     ("expert_portal_approve_pitch", {"_token": tokB, "_session": sesB, "_pitch_id": PB, "_typed_name": "Bob Pitch", "_shown_text": "Bob's gutters wording."}),
                     ("expert_portal_list_pitches", {"_token": tokB, "_session": sesB})):
        s, d, txt, _ = http(f"/rest/v1/rpc/{fn}", body, tok["agentX"])
        check(P + f"the agent cannot call {fn} through the data API", s in (401, 403, 404) and pitch_row(PB)["stage"] == "awaiting_approval", f"{s} {txt[:200]}")
        s, d, txt, _ = http(f"/rest/v1/rpc/{fn}", body, None)
        check(P + f"nor can anyone with only the anon key call {fn}", s in (401, 403, 404), f"{s} {txt[:200]}")
    s, d, txt, _ = http("/rest/v1/expert_pitches?select=draft_text", None, None, method="GET")
    check(P + "the anon key reads no pitch", s in (200, 401, 403) and (s != 200 or d == []), f"{s} {txt[:200]}")

    # ---------------------------------------------------------------- submission and outcome by the agent
    P = "outcome: "
    s, d, txt = api("record_pitch_submission", {"client_id": X, "pitch_id": PA, "submission_channel": "email", "provider_submission_id": f"SUB-{RUN}"})
    check(P + "the agent records the submission of the approved pitch", ok(s, d) and data(d)["pitch"]["stage"] == "submitted" and data(d)["pitch"]["submitted_by_kind"] == "agent" and data(d)["pitch"]["provider_submission_id"] == f"SUB-{RUN}", f"{s} {txt[:300]}")
    s, d, txt = api("save_pitch_draft", {"client_id": X, "pitch_id": PA, "draft_text": "Edit after submission"})
    check(P + "the wording is frozen once submitted", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("record_pitch_outcome", {"client_id": X, "pitch_id": PA, "outcome": "published", "placement_url": "https://zz-p10-news.invalid/story"})
    check(P + "published straight after submitted is refused (selected first)", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("record_pitch_outcome", {"client_id": X, "pitch_id": PA, "outcome": "selected"})
    check(P + "selected", ok(s, d) and data(d)["pitch"]["stage"] == "selected", f"{s} {txt[:200]}")
    s, d, txt = api("record_pitch_outcome", {"client_id": X, "pitch_id": PA, "outcome": "published"})
    check(P + "published without a placement address is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("record_pitch_outcome", {"client_id": X, "pitch_id": PA, "outcome": "published", "placement_url": "https://zz-p10-news.invalid/story"})
    mf = data(d).get("media_feature") or {}
    check(P + "published: a media feature exists, provider_reported, expert_quote, linked to the pitch and the expert, data source featured",
          ok(s, d) and data(d)["pitch"]["stage"] == "published" and mf.get("verification_status") == "provider_reported" and mf.get("coverage_type") == "expert_quote"
          and mf.get("pitch_id") == PA and mf.get("entity_id") == ANN and mf.get("data_source") == "featured" and mf.get("publication") == "zz p10 Builders Review (synthetic)", f"{s} {txt[:400]}")
    s, d, txt = api("record_pitch_outcome", {"client_id": X, "pitch_id": PA, "outcome": "published", "placement_url": "https://zz-p10-news.invalid/story"})
    n = sql(f"select count(*) c from public.media_features where client_id = '{X}' and pitch_id = '{PA}'")[0]["c"]
    check(P + "recording published again changes nothing: exactly one media feature", ok(s, d) and data(d)["changed"] is False and n == 1, f"{s} {n}")
    check(P + "the opportunity moved to won and nothing is 'verified'", sql(f"select (select opportunity_stage from public.authority_opportunities where id = '{OPP}') = 'won' a, (select count(*) from public.media_features where client_id = '{X}' and verification_status = 'verified') v")[0] == {"a": True, "v": 0})
    s, d, txt = api("get_expert", {"client_id": X, "entity_id": ANN}, "agentX")
    feats = data(d).get("expert", {}).get("media_features", []) if ok(s, d) else []
    check(P + "get_expert shows the placement as a media feature of Ann", any(f.get("id") == mf.get("id") for f in feats), f"{s} {txt[:200]}")
    s, d, txt, _ = portal("list_pitches", token=tokA, session=sesA)
    done = next((p for p in d["pitches"] if p["id"] == PA), {})
    check(P + "Ann's page shows it published with the link to the placement", done.get("stage") == "published" and done.get("placement_url", "").startswith("https://zz-p10-news.invalid/story"), txt[:300])
    s, d, txt, _ = portal("get_profile", token=tokA, session=sesA)
    check(P + "and it appears in her 'featured in' list", any(m["feature_url"].startswith("https://zz-p10-news.invalid/story") for m in d["profile"]["media_features"]), txt[:200])
    s, d, txt = api("set_verification", {"client_id": X, "record_type": "media_feature", "record_id": mf["id"], "verification_status": "verified"}, "agentX")
    check(P + "an agent cannot verify the placement", s != 200 or not ok(s, d), f"{s} {txt[:200]}")
    s, d, txt = api("set_verification", {"client_id": X, "record_type": "media_feature", "record_id": mf["id"], "verification_status": "verified"}, "fmmX")
    check(P + "a person can, with the existing control", ok(s, d), f"{s} {txt[:200]}")
    s, d, txt = api("get_authority_building_summary", {"client_id": X}, "agentX")
    sm = data(d)
    check(P + "the summary counts the opportunity, an approval by the expert, a submission, a placement and a verified placement",
          ok(s, d) and sm["opportunities_recorded"] >= 2 and sm["approvals"]["by_expert"] >= 1 and sm["submissions"] >= 1 and sm["placements"] == 1 and sm["placements_verified"] == 1 and sm["selection_rate"] == 1.0, f"{s} {txt[:400]}")

    # ---------------------------------------------------------------- the pipeline reads
    P = "read: "
    s, d, txt = api("list_pitch_pipeline", {"client_id": X}, "agentX")
    opps = data(d).get("opportunities", [])
    check(P + "the agent reads the pipeline: the opportunity, its three pitches with expert names and counts by stage, internal notes included for staff and agents",
          ok(s, d) and any(o["id"] == OPP and len(o["pitches"]) == 3 and "ZZINTERNAL" in (o.get("internal_notes") or "") for o in opps) and sum(data(d)["counts_by_stage"].values()) == 3, f"{s} {txt[:300]}")
    s, d, txt = api("list_pitch_pipeline", {"client_id": X, "stages": ["published"], "provider": "featured"}, "fmmX")
    check(P + "filters work (stage and provider)", ok(s, d) and [p["id"] for o in data(d)["opportunities"] for p in o["pitches"]] == [PA], f"{s} {txt[:200]}")
    s, d, txt = api("get_pitch", {"client_id": X, "pitch_id": PA}, "agentX")
    check(P + "get_pitch returns the pitch with its opportunity", ok(s, d) and data(d)["pitch"]["id"] == PA and data(d)["opportunity"]["id"] == OPP and data(d)["pitch"]["approval_valid"] is True, f"{s} {txt[:200]}")
    s, d, txt = api("get_pitch", {"client_id": X, "pitch_id": PA}, "fmmY")
    check(P + "another client's FMM cannot read it", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("list_pitch_pipeline", {"client_id": X}, "fmmY")
    check(P + "nor the pipeline", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("list_pitch_pipeline", {"client_id": Y}, "agentX")
    check(P + "an agent cannot read a client it does not hold", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("get_pitch", {"client_id": Y, "pitch_id": PA}, "fmmY")
    check(P + "client Y with client X's pitch id is 'not found for this client'", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("get_authority_building_summary", {"client_id": X, "from": "2030-01-01", "to": "2029-01-01"}, "agentX")
    check(P + "a reversed date range is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = mcp("tools/call", {"name": "list_pitch_pipeline", "arguments": {"client_id": X}})
    check(P + "the same read works through MCP", s == 200 and "ZZINTERNAL" in txt and "result" in (d or {}), f"{s} {txt[:200]}")
    s, d, txt = mcp("tools/call", {"name": "propose_expert_match", "arguments": {"client_id": X, "opportunity_id": OPP, "entity_id": ANN, "match_score": 93}})
    check(P + "and a write through MCP (propose again: the same pitch, unchanged because it is already published)", s == 200 and (d or {}).get("result", {}).get("isError") is not True and pitch_row(PA)["match_score"] == 91, f"{s} {txt[:300]}")

    # ---------------------------------------------------------------- standing permission: people only
    P = "permission: "
    s, d, txt = api("save_pitch_draft", {"client_id": X, "pitch_id": PC, "draft_text": "Cat's quote about flashing."})
    api("request_pitch_approval", {"client_id": X, "pitch_id": PC})
    s, d, txt = api("approve_pitch_under_permission", {"client_id": X, "pitch_id": PC}, "admin")
    check(P + "without a recorded permission even an admin cannot approve for the expert (APPROVAL_REQUIRED)", code(d) == "APPROVAL_REQUIRED" and pitch_row(PC)["stage"] == "awaiting_approval", f"{s} {txt[:200]}")
    s, d, txt = api("record_expert_permission", {"client_id": X, "entity_id": CAT, "permission_type": "quote_without_per_pitch_approval", "evidence_type": "signed_form"}, "admin")
    perm = data(d).get("permission", {})
    check(P + "an admin records the standing permission", ok(s, d) and perm.get("id"), f"{s} {txt[:200]}")
    s, d, txt = api("approve_pitch_under_permission", {"client_id": X, "pitch_id": PC}, "agentX")
    check(P + "the agent is still refused with the permission in force", code(d) == "FORBIDDEN" and pitch_row(PC)["stage"] == "awaiting_approval", f"{s} {txt[:200]}")
    s, d, txt = api("approve_pitch_under_permission", {"client_id": X, "pitch_id": PC}, "fmmY")
    check(P + "an FMM of another client is refused", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("approve_pitch_under_permission", {"client_id": X, "pitch_id": PC}, "fmmX")
    check(P + "an FMM of the client approves under the permission: approved via standing_permission, naming the permission and the person",
          ok(s, d) and data(d)["pitch"]["approved_via"] == "standing_permission" and data(d)["pitch"]["approval_permission_id"] == perm["id"] and data(d)["pitch"]["approved_by"] == IDS["fmmX"], f"{s} {txt[:300]}")
    s, d, txt = api("revoke_expert_permission", {"client_id": X, "permission_id": perm["id"], "reason": "test"}, "admin")
    s, d, txt = api("record_pitch_submission", {"client_id": X, "pitch_id": PC, "submission_channel": "form"}, "agentX")
    check(P + "once the permission is revoked the submission is refused", code(d) == "APPROVAL_REQUIRED" and pitch_row(PC)["stage"] == "approved", f"{s} {txt[:200]}")
    s, d, txt = api("withdraw_pitch", {"client_id": X, "pitch_id": PC, "reason": "permission withdrawn"}, "fmmX")
    check(P + "an FMM withdraws the pitch before submission", ok(s, d) and data(d)["pitch"]["stage"] == "withdrawn", f"{s} {txt[:200]}")
    s, d, txt, _ = portal("list_pitches", token=tokA, session=sesA)
    check(P + "withdrawn pitches never show on an expert's page", PC not in txt)

    # ---------------------------------------------------------------- tasks, when the client has a verified mapping
    P = "task: "
    sql(f"""INSERT INTO public.client_clickup_mappings (client_id, folder_id, mapping_state, workspace_id, space_id, board_url, verified_at) VALUES ('{X}', '1800239990000002', 'verified', '1800239990000000', '1800239990000003', 'https://app.clickup.com/1800239990000000/v/f/1800239990000002', now());
            INSERT INTO public.client_clickup_lists (client_id, module_key, list_id) VALUES ('{X}', 'authority', '1800239990000001');""")
    s, d, txt = api("propose_expert_match", {"client_id": X, "opportunity_id": OPP, "entity_id": CAT, "match_score": 10})
    check(P + "a withdrawn pitch stays withdrawn when proposed again (no new pitch, no change)", ok(s, d) and data(d)["pitch"]["stage"] == "withdrawn" and data(d)["created"] is False, f"{s} {txt[:200]}")
    s2, d2, txt2 = api("save_pitch_draft", {"client_id": X, "pitch_id": PB, "draft_text": "Bob's gutters wording, second version."})
    s, d, txt = api("request_pitch_approval", {"client_id": X, "pitch_id": PB})
    t = data(d).get("task", {})
    check(P + "with a verified mapping the approval request opens one task for the pitch, linked, with no wording in it", ok(s, d) and t.get("created") is True and t.get("task_id"), f"{s} {txt[:400]}")
    rowt = sql(f"select t.title, t.description, t.source_type, t.source_id, t.dedupe_key, p.task_ref_id, (select count(*) from public.fulfillment_outbox o where o.task_ref_id = t.id) ob from public.fulfillment_task_refs t join public.expert_pitches p on p.task_ref_id = t.id where p.id = '{PB}'")
    check(P + "the task has source expert_pitch, one dedupe key per pitch, one queued outbox row, and no pitch wording", rowt and rowt[0]["source_type"] == "expert_pitch" and rowt[0]["source_id"] == PB and rowt[0]["dedupe_key"] == f"expert-pitch-approval:{PB}"
          and rowt[0]["ob"] == 1 and "gutters" not in (rowt[0]["description"] or "") and "gutters" not in rowt[0]["title"], rowt)
    s, d, txt = api("request_pitch_approval", {"client_id": X, "pitch_id": PB})
    check(P + "asking again does not open a second task", ok(s, d) and sql(f"select count(*) c from public.fulfillment_task_refs where client_id = '{X}' and source_type = 'expert_pitch' and source_id = '{PB}'")[0]["c"] == 1, f"{s} {txt[:300]}")

    # ---------------------------------------------------------------- when a link must stop working
    P = "state: "
    sql("update public.feature_flags set enabled = false where key = 'fulfillment_experts'")
    s, d, txt, _ = portal("list_pitches", token=tokA, session=sesA)
    check(P + "flag off: the pitch list is the generic 404", s == 404 and d == NF, f"{s} {txt}")
    sql("update public.feature_flags set enabled = true where key = 'fulfillment_experts'")
    sql(f"update public.client_fulfillment_modules set state = 'paused' where client_id = '{X}' and module_key = 'authority'")
    s, d, txt, _ = portal("approve_pitch", {"pitch_id": PB, "typed_name": "Bob Pitch", "shown_text": "x"}, tokB, sesB)
    check(P + "Authority module paused: approving is the generic 404", s == 404 and d == NF, f"{s} {txt}")
    s, d, txt = api("list_pitch_pipeline", {"client_id": X}, "fmmX")
    check(P + "Authority module paused: staff get MODULE_DISABLED", code(d) == "MODULE_DISABLED", f"{s} {txt[:200]}")
    sql(f"update public.client_fulfillment_modules set state = 'active' where client_id = '{X}' and module_key = 'authority'")
    s, d, txt, _ = portal("list_pitches", token=tokA, session=sesA)
    check(P + "everything restored: the page works", s == 200 and len(d["pitches"]) >= 1, f"{s} {txt[:100]}")

    # ---------------------------------------------------------------- an expert declines
    P = "decline: "
    s, d, txt, _ = portal("decline_pitch", {"pitch_id": PB, "reason": "I am not an expert on this."}, tokB, sesB)
    check(P + "Bob declines with a reason", s == 200 and d["pitch"]["stage"] == "declined" and d["pitch"]["decline_reason"].startswith("I am not"), f"{s} {txt[:200]}")
    s, d, txt = api("record_pitch_submission", {"client_id": X, "pitch_id": PB, "submission_channel": "email"})
    check(P + "a declined pitch cannot be submitted", code(d) == "APPROVAL_REQUIRED", f"{s} {txt[:200]}")
    row = sql(f"select declined_by, decline_reason from public.expert_pitches where id = '{PB}'")[0]
    check(P + "recorded as declined by the expert", row["declined_by"] == "expert", row)

    # ---------------------------------------------------------------- headers, audit and secrecy
    P = "secrecy: "
    leaked = [i for i, sct in enumerate(held) if sct and any(sct in t for t in ALL_TEXT)]
    check(P + "no public response contained a link token, setup code or password", leaked == [], leaked)
    stray = [i for i, sct in enumerate(sessions) if sct and any(sct in t and '"session"' not in t for t in ALL_TEXT)]
    check(P + "a session token appears only in the response that issued it", stray == [], stray)
    check(P + "no public response mentioned the internal notes, match scores or the stored hash", not any(("ZZINTERNAL" in t or "approved_text_hash" in t or ("match_score" in t and "\"error\"" not in t)) for t in ALL_TEXT))
    esc = "|".join(x.replace("'", "''") for x in held + sessions if x)
    hits = sql(f"select count(*) c from fulfillment_audit_log a where a.client_id in ({CLIENT_IDS}) and (coalesce(a.before::text,'') || coalesce(a.after::text,'')) ~ '({esc})'")[0]["c"]
    check(P + "no secret appears in the audit log", hits == 0, hits)
    rows = sql(f"select actor_kind, count(*) c from fulfillment_audit_log where client_id in ({CLIENT_IDS}) and table_name = 'expert_pitches' group by 1")
    kinds = {r["actor_kind"] for r in rows}
    check(P + "pitch changes are audited with the actor kinds expert, agent, fmm", {"expert", "agent", "fmm"} <= kinds, kinds)
    ev = sql(f"select count(*) c from fulfillment_audit_log where client_id in ({CLIENT_IDS}) and table_name = 'expert_pitches' and after ->> 'event' = 'approval voided: text changed' and actor_kind = 'agent'")[0]["c"]
    check(P + "the voiding of the approval is in the audit log", ev == 1, ev)
    n = sql(f"select count(*) c from fulfillment_audit_log where client_id in ({CLIENT_IDS}) and table_name = 'expert_pitches' and actor_kind = 'agent' and after ->> 'stage' = 'approved'")[0]["c"]
    check(P + "no audit row shows an agent moving a pitch to approved", n == 0, n)


if __name__ == "__main__":
    main()
