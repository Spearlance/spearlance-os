"""Phase 11 (expert interviews, transcripts and the verified knowledge base) HTTP tests against Dev: the staff and agent side in
`fulfillment-api` and `fulfillment-mcp`, and the expert's side in the public `expert-portal` Edge Function.
Synthetic accounts and data only.

Usage: python api_tests.py
Environment: FF_MAIN_ENV = path of the .env file that holds SUPABASE_ACCESS_TOKEN (read, used, never printed).
FF_OUT = folder for api-results.json (default: this folder).

The run creates its own synthetic people, clients and experts in Dev through the Management API, signs the experts in
with random passwords kept in memory only, runs the checks over HTTP, and removes everything it created (clients cascade,
people, audit rows). Names start with "zz p11". The public function is called WITHOUT any Supabase key, as the real page does.
Nothing is sent anywhere outside Dev; no transcription or AI provider is involved.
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
    "X": "6fb00000-0000-4000-8000-0000000000a1", "Y": "6fb00000-0000-4000-8000-0000000000a2",
    "admin": "6fb00000-0000-4000-8000-000000000001", "fmmX": "6fb00000-0000-4000-8000-000000000002",
    "fmmY": "6fb00000-0000-4000-8000-000000000003", "agentX": "6fb00000-0000-4000-8000-000000000005",
    "annX": "6fb00000-0000-4000-8000-0000000000b2", "bobX": "6fb00000-0000-4000-8000-0000000000b3",
    "beaY": "6fb00000-0000-4000-8000-0000000000b5",
}
ROLE = {"admin": "admin", "fmmX": "fmm", "fmmY": "fmm", "agentX": "client"}
EMAIL = {w: f"zz-p11-{w.lower()}@fulfillment-test.invalid" for w in ROLE}
PW = {w: "Zz!" + secrets.token_urlsafe(18) for w in ROLE}
X, Y = IDS["X"], IDS["Y"]
ANN, BOB, BEA = IDS["annX"], IDS["bobX"], IDS["beaY"]
CLIENT_IDS = f"'{X}', '{Y}'"


def setup():
    cleanup(quiet=True)
    sql(f"""
      INSERT INTO public.clients (id, name, website_url) VALUES
        ('{X}', 'zz p11 client X', 'https://zz-p11x.invalid'), ('{Y}', 'zz p11 client Y', 'https://zz-p11y.invalid');
      INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES ('{X}', 'authority', 'active'), ('{Y}', 'authority', 'active');
      INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary) VALUES
        ('{ANN}', '{X}', 'expert', 'zz p11 Ann', false), ('{BOB}', '{X}', 'expert', 'zz p11 Bob', false),
        ('{BEA}', '{Y}', 'expert', 'zz p11 Bea', false);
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
      INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES ('{IDS['agentX']}', 'zz-p11-agent-x', 'p11 agent X');
      INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES ('{IDS['agentX']}', '{X}');
    """)


def drop_files():
    """Removes any recording this run left in storage, through the Storage API with the service key (never printed)."""
    names = [r["name"] for r in sql(f"select name from storage.objects where bucket_id = 'expert-interviews' and (name like '{X}/%' or name like '{Y}/%')")]
    for n in names:
        req = urllib.request.Request(f"{URL}/storage/v1/object/expert-interviews/{n}", method="DELETE",
                                     headers={"Authorization": f"Bearer {KEYS['service_role']}", "apikey": KEYS["service_role"]})
        try: urllib.request.urlopen(req, timeout=60).read()
        except Exception: pass


def cleanup(quiet=False):
    drop_files()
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
          (select count(*) from public.expert_interviews where client_id in ({CLIENT_IDS})) iv,
          (select count(*) from public.expert_knowledge_items where client_id in ({CLIENT_IDS})) k,
          (select count(*) from public.authority_opportunities where client_id in ({CLIENT_IDS})) o,
          (select count(*) from public.fulfillment_task_refs where client_id in ({CLIENT_IDS})) t,
          (select count(*) from public.fulfillment_outbox where client_id in ({CLIENT_IDS})) ob,
          (select count(*) from storage.objects where bucket_id = 'expert-interviews' and name like '{X}/%') f,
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



def put_file(upload_url, content, ctype):
    """The browser's upload: PUT to the one-time signed URL (no Supabase key)."""
    return http("", content, method="PUT", headers={"Content-Type": ctype}, key=False, url=upload_url)


def krow(i):
    r = sql(f"select * from public.expert_knowledge_items where id = '{i}'")
    return r[0] if r else None


def ivrow(i):
    r = sql(f"select id, transcript_status, transcript_source, media_path is not null has_path, media_uploaded_at, media_delete_after, media_purged_at from public.expert_interviews where id = '{i}'")
    return r[0] if r else None


def strip_paths(o):
    """Everything except the one-time signed URL."""
    if isinstance(o, dict): return {k: strip_paths(v) for k, v in o.items() if k != "upload_url"}
    if isinstance(o, list): return [strip_paths(v) for v in o]
    return o


TRANSCRIPT = ("Interviewer: Tell me about permits.\nAnn: Always check the county rules before pulling a permit, because every county differs. "
              "Spring brings permit delays of two to four weeks. We have re-roofed 120 homes in New Hampshire since 2004. "
              "I never discuss pricing publicly.\nInterviewer: Anything else?\nAnn: Keep copies of every inspection report.")
NOCHECK = ("team_status", "expert_status", "sensitivity", "proposed_by_kind", "statement_hash", "team_confirmed_by", "created_by", "client_id", "entity_id", "interview_id", "is_usable")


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
        results.append({"check": "cleanup: no synthetic client, person, expert, link, interview, statement, pitch, opportunity, task, outbox row, stored recording or audit row left, and the flag is back on",
                        "pass": all(left[k] == 0 for k in ("c", "u", "a", "l", "p", "iv", "k", "o", "t", "ob", "f")) and left["flag"] is True})
        passed = sum(1 for r in results if r["pass"])
        with open(os.path.join(OUT, "api-results.json"), "w", encoding="utf-8") as f:
            json.dump({"run": RUN, "environment": "Dev (" + REF + ")", "passed": passed, "failed": len(results) - passed, "checks": results}, f, indent=1)
        print(f"\n{passed} of {len(results)} checks passed")
        sys.exit(0 if passed == len(results) else 1)


def run():
    import uuid
    NF = {"error": "not_found"}
    tokA, sesA, pwA, setupA = sign_in(ANN, "Ann")
    tokB, sesB, pwB, setupB = sign_in(BOB, "Bob")
    tokC, sesC, pwC, setupC = sign_in(BEA, "Bea")
    held = [tokA, tokB, tokC, setupA, setupB, setupC, pwA, pwB, pwC]
    sessions = [sesA, sesB, sesC]
    seen_from = len(ALL_TEXT)   # the sign-in answers legitimately carry the session; look at what comes after

    # ---------------------------------------------------------------- the tool list
    P = "tools: "
    s, d, txt = mcp("tools/list")
    names = {t["name"] for t in (d or {}).get("result", {}).get("tools", [])}
    added = {"list_expert_interviews", "get_expert_interview", "save_expert_interview", "set_interview_transcript", "propose_knowledge_items", "list_expert_knowledge", "update_knowledge_item"}
    check(P + "the seven interview and knowledge tools are MCP tools", added <= names, sorted(added - names))
    people = ["review_knowledge_item", "begin_interview_media_upload", "confirm_interview_media_upload", "remove_interview_media", "get_interview_media_url", "purge_expired_interview_media"]
    check(P + "the people-only operations are NOT MCP tools", not (set(people) & names), sorted(set(people) & names))
    check(P + "no tool lets an agent confirm or approve anything", not [n for n in names if ("confirm" in n or "approve" in n) and n not in ("request_pitch_approval",)], sorted(n for n in names if "confirm" in n or "approve" in n))
    t_ = {t["name"]: t for t in (d or {}).get("result", {}).get("tools", [])}
    check(P + "every new tool's schema refuses unknown fields", all(t_[n]["inputSchema"].get("additionalProperties") is False for n in added), "")

    # ---------------------------------------------------------------- the agent records an interview and its transcript
    P = "interview: "
    s, d, txt = api("save_expert_interview", {"client_id": X, "entity_id": ANN, "title": f"zz p11 Ann on permits {RUN}", "interview_date": time.strftime("%Y-%m-%d", time.gmtime(time.time() - 5 * 86400)),
                                              "format": "call", "topics": ["permits", "roofing"], "interviewer_name": "zz p11 Interviewer"})
    iv = data(d).get("interview", {})
    check(P + "the agent records an interview for Ann", ok(s, d) and iv.get("title", "").startswith("zz p11 Ann") and iv.get("transcript_status") == "none" and iv.get("created_by_kind") == "agent" and data(d).get("created") is True, f"{s} {txt[:300]}")
    IV = iv["id"]
    check(P + "the answer carries no storage path, no notes and no transcript text", all(k not in iv for k in ("media_path", "notes", "transcript_text")), list(iv))
    s, d, txt = api("save_expert_interview", {"client_id": X, "entity_id": ANN, "title": "zz p11 with notes", "notes": "secret"})
    check(P + "an agent cannot write notes (FORBIDDEN)", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("save_expert_interview", {"client_id": X, "entity_id": ANN, "title": "zz p11 x", "price": 3})
    check(P + "an unknown field is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("save_expert_interview", {"client_id": X, "entity_id": ANN, "title": "zz p11 x", "format": "carrier_pigeon"})
    check(P + "an unknown format is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("save_expert_interview", {"client_id": X, "entity_id": BEA, "title": "zz p11 foreign expert"})
    check(P + "another client's expert cannot be interviewed under this client", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("save_expert_interview", {"client_id": Y, "entity_id": BEA, "title": "zz p11 other client"}, "agentX")
    check(P + "an agent cannot record an interview for a client it does not hold (FORBIDDEN)", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("save_expert_interview", {"client_id": Y, "entity_id": BEA, "title": f"zz p11 Bea {RUN}"}, "fmmY")
    IVY = data(d)["interview"]["id"]
    s, d, txt = api("set_interview_transcript", {"client_id": X, "interview_id": IV, "transcript": TRANSCRIPT, "source": "pasted"})
    check(P + "the agent sets a pasted transcript: ready, length reported, text not echoed", ok(s, d) and data(d)["interview"]["transcript_status"] == "ready" and data(d)["interview"]["transcript_chars"] == len(TRANSCRIPT) and "transcript_text" not in data(d)["interview"], f"{s} {txt[:300]}")
    s, d, txt = api("set_interview_transcript", {"client_id": X, "interview_id": IV, "transcript": "x" * 500001})
    check(P + "a transcript over 500,000 characters is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:120]}")
    s, d, txt = api("set_interview_transcript", {"client_id": X, "interview_id": IV, "transcript": "   "})
    check(P + "an empty transcript is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:120]}")
    s, d, txt = api("set_interview_transcript", {"client_id": X, "interview_id": IV, "transcript": "x", "source": "dictation"})
    check(P + "an unknown transcript source is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:120]}")
    s, d, txt = api("get_expert_interview", {"client_id": X, "interview_id": IV})
    check(P + "the agent reads the transcript of its own client", ok(s, d) and data(d)["interview"]["transcript_text"] == TRANSCRIPT, f"{s} {txt[:200]}")
    s, d, txt = api("get_expert_interview", {"client_id": X, "interview_id": IV}, "fmmY")
    check(P + "another client's FMM cannot read it (FORBIDDEN)", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("list_expert_interviews", {"client_id": X})
    lst = data(d).get("interviews", [])
    check(P + "the list has the interview with the length but not the text", ok(s, d) and len(lst) == 1 and lst[0]["transcript_chars"] == len(TRANSCRIPT) and "transcript_text" not in lst[0] and TRANSCRIPT[:30] not in txt, f"{s} {txt[:200]}")
    s, d, txt = api("list_expert_interviews", {"client_id": Y}, "agentX")
    check(P + "the agent's list for a client it does not hold is FORBIDDEN", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("save_expert_interview", {"client_id": X, "entity_id": ANN, "interview_id": IV, "notes": "Call back about the contract"}, "fmmX")
    check(P + "an FMM can write notes", ok(s, d) and data(d)["interview"]["notes"] == "Call back about the contract", f"{s} {txt[:200]}")
    s, d, txt = api("get_expert_interview", {"client_id": X, "interview_id": IV})
    check(P + "the agent still does not see the notes", ok(s, d) and "notes" not in data(d)["interview"] and "Call back" not in txt, f"{s} {txt[:200]}")
    r = sql(f"select count(*) c from public.fulfillment_audit_log where table_name = 'expert_interviews' and (coalesce(before::text,'') || coalesce(after::text,'')) like '%permits, because every county%'")[0]["c"]
    check(P + "the transcript text is not in the audit log", r == 0, r)
    s, d, txt, _ = http(f"/rest/v1/expert_interviews?id=eq.{IV}&select=notes", None, tok["agentX"], method="GET")
    check(P + "the agent cannot read notes straight from the table (permission denied)", s in (401, 403) or (isinstance(d, dict) and d.get("code") == "42501"), f"{s} {txt[:200]}")
    s, d, txt, _ = http(f"/rest/v1/expert_interviews?id=eq.{IV}&select=title,transcript_text", None, tok["agentX"], method="GET")
    check(P + "the agent can read the transcript from the table under the Authority policy", s == 200 and isinstance(d, list) and len(d) == 1 and d[0]["transcript_text"] == TRANSCRIPT, f"{s} {txt[:200]}")
    s, d, txt, _ = http(f"/rest/v1/expert_interviews?id=eq.{IVY}&select=title", None, tok["agentX"], method="GET")
    check(P + "and nothing of another client's interviews", s == 200 and d == [], f"{s} {txt[:200]}")
    s, d, txt, _ = http(f"/rest/v1/expert_interviews?id=eq.{IV}", {"title": "hijack"}, tok["agentX"], method="PATCH")
    check(P + "no API role can write the table", s in (401, 403) and sql(f"select title from public.expert_interviews where id = '{IV}'")[0]["title"].startswith("zz p11 Ann"), f"{s} {txt[:200]}")

    # ---------------------------------------------------------------- proposing statements
    P = "propose: "
    items = [
        {"statement": "Always check county rules before pulling a permit.", "topic": "permits", "item_type": "fact", "source_excerpt": "Always check the county rules before pulling a permit", "source_offset": 55},
        {"statement": "Spring brings permit delays of two to four weeks.", "item_type": "statistic", "source_excerpt": "Spring brings permit delays of two to four weeks"},
        {"statement": "Ann has re-roofed 120 homes in New Hampshire since 2004.", "item_type": "fact", "source_excerpt": "re-roofed 120 homes in New Hampshire since 2004"},
        {"statement": "Ann does not discuss pricing publicly.", "item_type": "opinion", "sensitivity": "never", "source_excerpt": "I never discuss pricing publicly"},
        {"statement": "Keep copies of every inspection report.", "item_type": "process", "source_excerpt": "Keep copies of every inspection report"},
    ]
    s, d, txt = api("propose_knowledge_items", {"client_id": X, "entity_id": ANN, "interview_id": IV, "items": items})
    created = data(d).get("created", [])
    check(P + "the agent proposes five statements from the transcript: all proposed, not asked, not usable, with their passage", ok(s, d) and len(created) == 5 and all(c["team_status"] == "proposed" and c["expert_status"] == "not_asked" and c["is_usable"] is False and c["proposed_by_kind"] == "agent" and c["source_excerpt"] for c in created), f"{s} {txt[:300]}")
    K = [c["id"] for c in created]
    check(P + "no hash is returned", all("statement_hash" not in c for c in created))
    s, d, txt = api("propose_knowledge_items", {"client_id": X, "entity_id": ANN, "interview_id": IV, "items": [items[0], {"statement": "A new one about gutters."}]})
    check(P + "the same statement again is not added twice (existing), the new one is", ok(s, d) and len(data(d)["existing"]) == 1 and len(data(d)["created"]) == 1 and data(d)["existing"][0]["id"] == K[0], f"{s} {txt[:300]}")
    KG = data(d)["created"][0]["id"]
    s, d, txt = api("propose_knowledge_items", {"client_id": X, "entity_id": ANN, "interview_id": IV, "items": [{"statement": "Invented quote.", "source_excerpt": "this was never said in the interview"}]})
    check(P + "a passage that is not in the transcript is skipped (excerpt_not_in_transcript)", ok(s, d) and data(d)["created"] == [] and data(d)["skipped"][0]["reason"] == "excerpt_not_in_transcript", f"{s} {txt[:300]}")
    s, d, txt = api("propose_knowledge_items", {"client_id": X, "entity_id": ANN, "items": [{"statement": "x", "item_type": "rumour"}]})
    check(P + "an unknown type is refused by the schema", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("propose_knowledge_items", {"client_id": X, "entity_id": ANN, "items": []})
    check(P + "an empty batch is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("propose_knowledge_items", {"client_id": X, "entity_id": ANN, "items": [{"statement": f"bulk {i}"} for i in range(51)]})
    check(P + "51 statements are refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("propose_knowledge_items", {"client_id": X, "entity_id": BEA, "items": [{"statement": "foreign"}]})
    check(P + "statements for another client's expert are refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("propose_knowledge_items", {"client_id": X, "entity_id": BOB, "interview_id": IV, "items": [{"statement": "wrong expert"}]})
    check(P + "an interview of another expert is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("propose_knowledge_items", {"client_id": Y, "entity_id": BEA, "items": [{"statement": "Bea statement"}]}, "agentX")
    check(P + "an agent cannot propose for a client it does not hold", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = mcp("tools/call", {"name": "list_expert_knowledge", "arguments": {"client_id": X}})
    check(P + "the MCP tool list_expert_knowledge answers", s == 200 and (d or {}).get("result", {}).get("isError") in (False, None) and "Always check county rules" in txt, f"{s} {txt[:200]}")

    # ---------------------------------------------------------------- an agent can never confirm
    P = "agent: "
    for act in ("confirm", "reject", "ask_expert"):
        s, d, txt = api("review_knowledge_item", {"client_id": X, "item_id": K[0], "action": act})
        check(P + f"review_knowledge_item {act} is refused for the agent (FORBIDDEN)", code(d) == "FORBIDDEN" and krow(K[0])["team_status"] == "proposed" and krow(K[0])["expert_status"] == "not_asked", f"{s} {txt[:200]}")
    for tool in ("review_knowledge_item", "begin_interview_media_upload", "purge_expired_interview_media"):
        s, d, txt = mcp("tools/call", {"name": tool, "arguments": {"client_id": X, "item_id": K[0], "action": "confirm"}})
        check(P + f"{tool} through MCP is not a tool", (d or {}).get("error") is not None or (d or {}).get("result", {}).get("isError") is True, f"{s} {txt[:200]}")
    s, d, txt, _ = http(f"/rest/v1/expert_knowledge_items?id=eq.{K[0]}", {"team_status": "confirmed", "team_confirmed_at": "2026-01-01T00:00:00Z"}, tok["agentX"], method="PATCH")
    check(P + "the agent cannot update the knowledge table directly", s in (401, 403) and krow(K[0])["team_status"] == "proposed", f"{s} {txt[:200]}")
    for fn, bod in (("ff_knowledge_apply", {"_client_id": X, "_item_id": K[0], "_action": "team_confirm", "_actor": "admin", "_args": {}}),
                    ("expert_portal_review_knowledge", {"_token": tokA, "_session": sesA, "_item_id": K[0], "_action": "confirm", "_typed_name": "Ann", "_shown_text": "x"}),
                    ("expert_portal_list_knowledge", {"_token": tokA, "_session": sesA}),
                    ("fulfillment_review_knowledge_item", {"_client_id": X, "_item_id": K[0], "_action": "confirm"})):
        s, d, txt, _ = http(f"/rest/v1/rpc/{fn}", bod, tok["agentX"])
        check(P + f"the agent cannot confirm through the data API ({fn})", s in (400, 401, 403, 404) and "team_status" not in txt, f"{s} {txt[:200]}")
        check(P + f"... and the statement is untouched after {fn}", krow(K[0])["team_status"] == "proposed" and krow(K[0])["expert_status"] == "not_asked")
        s, d, txt, _ = http(f"/rest/v1/rpc/{fn}", bod, None)
        check(P + f"nor can anyone with only the anon key call {fn}", s in (401, 403, 404), f"{s} {txt[:200]}")
    s, d, txt, _ = http("/rest/v1/expert_knowledge_items?select=statement", None, None, method="GET")
    check(P + "the anon key reads no statement", s in (200, 401, 403) and (s != 200 or d == []), f"{s} {txt[:200]}")
    s, d, txt = api("update_knowledge_item", {"client_id": X, "item_id": K[3], "sensitivity": "public"})
    check(P + "an agent cannot loosen a never-use statement (FORBIDDEN)", code(d) == "FORBIDDEN" and krow(K[3])["sensitivity"] == "never", f"{s} {txt[:200]}")

    # ---------------------------------------------------------------- staff confirm, ask the expert
    P = "staff: "
    s, d, txt = api("review_knowledge_item", {"client_id": X, "item_id": K[0], "action": "ask_expert"}, "fmmX")
    check(P + "the expert cannot be asked before the team confirms (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("review_knowledge_item", {"client_id": X, "item_id": K[0], "action": "confirm"}, "fmmY")
    check(P + "another client's FMM cannot confirm (FORBIDDEN)", code(d) == "FORBIDDEN" and krow(K[0])["team_status"] == "proposed", f"{s} {txt[:200]}")
    for i in (0, 1, 2, 4):
        s, d, txt = api("review_knowledge_item", {"client_id": X, "item_id": K[i], "action": "confirm"}, "fmmX")
        check(P + f"an FMM confirms statement {i + 1}", ok(s, d) and data(d)["item"]["team_status"] == "confirmed" and data(d)["item"]["team_confirmed_by"] == IDS["fmmX"] and data(d)["item"]["is_usable"] is False, f"{s} {txt[:200]}")
    s, d, txt = api("review_knowledge_item", {"client_id": X, "item_id": K[0], "action": "confirm"}, "admin")
    check(P + "confirming again changes nothing", ok(s, d) and data(d)["changed"] is False, f"{s} {txt[:200]}")
    api("review_knowledge_item", {"client_id": X, "item_id": K[3], "action": "confirm"}, "fmmX")
    s, d, txt = api("review_knowledge_item", {"client_id": X, "item_id": K[3], "action": "ask_expert"}, "fmmX")
    check(P + "a never-use statement is not put to the expert", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    for i in (0, 1, 2):
        s, d, txt = api("review_knowledge_item", {"client_id": X, "item_id": K[i], "action": "ask_expert"}, "fmmX")
        check(P + f"an FMM asks the expert about statement {i + 1}: awaiting", ok(s, d) and data(d)["item"]["expert_status"] == "awaiting", f"{s} {txt[:200]}")
    s, d, txt = api("review_knowledge_item", {"client_id": X, "item_id": K[4], "action": "reject", "reason": "Not for publication"}, "admin")
    check(P + "an admin rejects a statement with a reason", ok(s, d) and data(d)["item"]["team_status"] == "rejected" and data(d)["item"]["reject_reason"] == "Not for publication", f"{s} {txt[:200]}")
    s, d, txt = api("review_knowledge_item", {"client_id": X, "item_id": K[4], "action": "confirm"}, "admin")
    check(P + "a rejected statement cannot then be confirmed", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("review_knowledge_item", {"client_id": X, "item_id": K[0], "action": "approve"}, "fmmX")
    check(P + "an unknown action is refused by the schema", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")

    # ---------------------------------------------------------------- the expert's page
    P = "portal: "
    s, d, txt, hdr = portal("list_knowledge", token=tokA, session=sesA)
    its = (d or {}).get("items", [])
    check(P + "Ann sees the three statements put to her, each needing her", s == 200 and sorted(i["id"] for i in its) == sorted(K[:3]) and all(i["state"] == "needs_you" for i in its), f"{s} {txt[:300]}")
    check(P + "the waiting count is 3 (all statements, no pitches) with both parts", d.get("waiting_count") == 3 and d.get("waiting_knowledge") == 3 and d.get("waiting_pitches") == 0, txt[:200])
    one = next(i for i in its if i["id"] == K[0])
    check(P + "each card has the words, the passage and the interview it came from", one["statement"] == items[0]["statement"] and "county rules" in one["source_excerpt"] and one["interview_title"].startswith("zz p11 Ann") and one["interview_date"], one)
    flat = json.dumps(its)
    check(P + "the expert's answer carries no internal field (statuses, sensitivity, who proposed it, ids of people, notes, hash)",
          all(k not in flat for k in NOCHECK + ("Call back about the contract", "Not for publication")), flat[:300])
    check(P + "the never-use and the team-rejected statements are not shown", not any(i["id"] in (K[3], K[4]) for i in its) and "does not discuss pricing" not in flat and "Not for publication" not in txt)
    check(P + "the answer is no-store", "no-store" in hdr.get("Cache-Control", ""), hdr)
    s, d, txt, _ = portal("list_knowledge", token=tokB, session=sesB)
    check(P + "Bob sees none of Ann's statements", s == 200 and d["items"] == [], txt[:200])
    s, d, txt, _ = portal("list_knowledge", token=tokC, session=sesC)
    check(P + "an expert of another client sees nothing", s == 200 and d["items"] == [], txt[:200])
    s, d, txt, _ = portal("list_knowledge", token=tokA, session=None)
    check(P + "no session is 401 signin_required", s == 401 and d == {"error": "signin_required"}, f"{s} {txt}")
    s, d, txt, _ = portal("list_knowledge", token=None, session=sesA)
    check(P + "no link token is the generic 404", s == 404 and d == NF, f"{s} {txt}")
    s, d, txt, _ = portal("list_knowledge", token=tokB, session=sesA)
    check(P + "Bob's link with Ann's session is 401", s == 401, f"{s} {txt}")
    s, d, txt, _ = portal("get_profile", token=tokA, session=sesA)
    check(P + "the profile's waiting count is 3 with the parts", s == 200 and d["profile"]["waiting_count"] == 3 and d["profile"]["waiting_knowledge"] == 3 and d["profile"]["waiting_pitches"] == 0, txt[:200])
    for label, tk, se in (("Bob (same client)", tokB, sesB), ("Bea (another client)", tokC, sesC)):
        for dec, extra in (("confirm", {"typed_name": "Not Ann", "shown_text": items[0]["statement"]}), ("reject", {"reason": "hijack"}), ("correct", {"typed_name": "Not Ann", "shown_text": items[0]["statement"], "statement": "Hijacked words."})):
            s, d, txt, _ = portal("review_knowledge", {"item_id": K[0], "decision": dec, **extra}, tk, se)
            check(P + f"{label} cannot {dec} Ann's statement (the generic 404)", s == 404 and d == NF and krow(K[0])["expert_status"] == "awaiting" and krow(K[0])["statement"] == items[0]["statement"], f"{s} {txt}")
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[3], "decision": "confirm", "typed_name": "Ann Example", "shown_text": items[3]["statement"]}, tokA, sesA)
    check(P + "Ann cannot confirm a statement that was never put to her (404)", s == 404 and d == NF, f"{s} {txt}")
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[4], "decision": "reject"}, tokA, sesA)
    check(P + "nor one the team rejected (404)", s == 404 and d == NF, f"{s} {txt}")
    s, d, txt, _ = portal("review_knowledge", {"item_id": str(uuid.uuid4()), "decision": "reject"}, tokA, sesA)
    check(P + "nor an unknown one (the same 404)", s == 404 and d == NF, f"{s} {txt}")
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[0], "decision": "confirm", "typed_name": "Ann Example", "shown_text": "different words"}, tokA, sesA)
    check(P + "confirming words that are not the current words: 409 changed, nothing confirmed", s == 409 and d == {"error": "changed"} and krow(K[0])["expert_status"] == "awaiting", f"{s} {txt}")
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[0], "decision": "confirm", "shown_text": items[0]["statement"]}, tokA, sesA)
    check(P + "a missing typed name is refused by name", s == 400 and d["error"] == "invalid" and "typed_name" in d["fields"], f"{s} {txt}")
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[0], "decision": "confirm", "typed_name": "A", "shown_text": items[0]["statement"]}, tokA, sesA)
    check(P + "a one-letter typed name is refused (typed_name)", s == 400 and "typed_name" in d["fields"], f"{s} {txt}")
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[0], "decision": "confirm", "typed_name": "Ann Example", "shown_text": items[0]["statement"], "team_status": "confirmed"}, tokA, sesA)
    check(P + "an unknown field (team_status) is refused by name", s == 400 and "team_status" in d["fields"] and krow(K[0])["expert_status"] == "awaiting", f"{s} {txt}")
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[0], "decision": "wipe"}, tokA, sesA)
    check(P + "an unknown decision is refused", s == 400 and d["error"] == "invalid", f"{s} {txt}")
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[0], "decision": "confirm", "typed_name": "Ann Example", "shown_text": items[0]["statement"]}, tokA, sesA)
    check(P + "Ann confirms with her typed name: confirmed, waiting count down to 2", s == 200 and d["item"]["state"] == "confirmed" and d["waiting_count"] == 2, f"{s} {txt[:300]}")
    r = krow(K[0])
    check(P + "the database holds both confirmations: usable, with her typed name and time, and the FMM's id on the team side", r["is_usable"] is True and r["expert_confirmed_name"] == "Ann Example" and r["expert_confirmed_at"] and r["team_confirmed_by"] == IDS["fmmX"], r)
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[1], "decision": "correct", "typed_name": "Ann Example", "shown_text": items[1]["statement"], "statement": "Spring permit delays run two to four weeks in most counties."}, tokA, sesA)
    r = krow(K[1])
    check(P + "Ann corrects the wording: her words are stored, she is confirmed, the team is not, not usable", s == 200 and d["item"]["team_review_pending"] is True and r["statement"].startswith("Spring permit delays run") and r["expert_status"] == "confirmed" and r["team_status"] == "proposed" and r["is_usable"] is False, f"{s} {txt[:300]}")
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[2], "decision": "reject", "reason": "x" * 2001}, tokA, sesA)
    check(P + "a reason over 2,000 characters is refused", s == 400 and "reason" in d["fields"], f"{s} {txt[:200]}")
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[2], "decision": "reject", "reason": "I do not publish my project counts"}, tokA, sesA)
    r = krow(K[2])
    check(P + "Ann rejects one with a reason: not usable, the reason is kept for staff", s == 200 and d["item"]["state"] == "not_right" and r["expert_status"] == "rejected" and r["reject_reason"] == "I do not publish my project counts" and r["is_usable"] is False, f"{s} {txt[:300]}")
    s, d, txt, _ = portal("list_knowledge", token=tokA, session=sesA)
    states = {i["id"]: i["state"] for i in d["items"]}
    check(P + "her page now shows confirmed, confirmed (our team still to check) and not right, and nothing waiting", states == {K[0]: "confirmed", K[1]: "confirmed", K[2]: "not_right"} and d["waiting_count"] == 0, txt[:300])

    # ---------------------------------------------------------------- the team confirms the expert's own wording; usable; the pitch
    P = "usable: "
    s, d, txt = api("review_knowledge_item", {"client_id": X, "item_id": K[1], "action": "confirm"}, "fmmX")
    check(P + "the team confirms the expert's corrected wording: now usable", ok(s, d) and data(d)["item"]["is_usable"] is True, f"{s} {txt[:200]}")
    s, d, txt = api("list_expert_knowledge", {"client_id": X, "usable_only": True})
    ids_ = sorted(i["id"] for i in data(d).get("items", []))
    check(P + "the agent's usable-only list holds exactly the two statements both sides confirmed", ok(s, d) and ids_ == sorted([K[0], K[1]]) and data(d)["counts"]["usable"] == 2, f"{s} {txt[:300]}")
    s, d, txt = api("list_expert_knowledge", {"client_id": X, "entity_id": ANN})
    rej = next((i for i in data(d).get("items", []) if i["id"] == K[2]), {})
    check(P + "staff and agents see why the expert rejected one", rej.get("reject_reason") == "I do not publish my project counts" and rej.get("expert_status") == "rejected", f"{s} {txt[:300]}")
    s, d, txt = api("update_knowledge_item", {"client_id": X, "item_id": K[0], "statement": "Always check county rules before pulling any permit."})
    r = krow(K[0])
    check(P + "an agent's edit of the words clears both confirmations at once: no longer usable", ok(s, d) and data(d)["item"]["is_usable"] is False and r["team_status"] == "proposed" and r["expert_status"] == "not_asked" and r["expert_confirmed_at"] is None and r["team_confirmed_at"] is None, f"{s} {txt[:300]}")
    s, d, txt, _ = portal("list_knowledge", token=tokA, session=sesA)
    check(P + "and it disappears from Ann's page until it is asked again", all(i["id"] != K[0] for i in d["items"]), txt[:300])
    s, d, txt = api("update_knowledge_item", {"client_id": X, "item_id": K[0], "statement": "Spring permit delays run two to four weeks in most counties."})
    check(P + "words equal to another statement of the same expert are refused (CONFLICT)", code(d) == "CONFLICT", f"{s} {txt[:200]}")
    api("review_knowledge_item", {"client_id": X, "item_id": K[0], "action": "confirm"}, "fmmX")
    api("review_knowledge_item", {"client_id": X, "item_id": K[0], "action": "ask_expert"}, "fmmX")
    s, d, txt, _ = portal("review_knowledge", {"item_id": K[0], "decision": "confirm", "typed_name": "Ann Example", "shown_text": "Always check county rules before pulling any permit."}, tokA, sesA)
    check(P + "after the edit it has to go through both confirmations again; both done: usable", s == 200 and krow(K[0])["is_usable"] is True, f"{s} {txt[:200]}")

    s, d, txt = api("upsert_authority_opportunity", {"client_id": X, "record_key": f"zz-p11-opp-{RUN}", "opportunity_type": "media_feature", "title": f"zz p11 Permit delays {RUN}", "provider": "manual", "opportunity_kind": "media_query", "outlet": "zz p11 Outlet", "opportunity_stage": "qualified"})
    OPP = data(d)["opportunity"]["id"]
    s, d, txt = api("propose_expert_match", {"client_id": X, "opportunity_id": OPP, "entity_id": ANN, "match_score": 80})
    PA = data(d)["pitch"]["id"]
    s, d, txt = api("save_pitch_draft", {"client_id": X, "pitch_id": PA, "draft_text": "Permit delays are the biggest surprise for homeowners.", "knowledge_item_ids": [K[0], K[1], K[2]]})
    p_ = data(d).get("pitch", {})
    check(P + "the agent links three statements to the pitch draft: two usable, one (rejected by the expert) not; the pitch shows the count", ok(s, d) and len(p_["knowledge_items"]) == 3 and p_["unverified_knowledge_count"] == 1, f"{s} {txt[:300]}")
    s, d, txt = api("request_pitch_approval", {"client_id": X, "pitch_id": PA})
    check(P + "asking the expert to approve is not blocked by an unusable statement", ok(s, d) and data(d)["pitch"]["stage"] == "awaiting_approval" and data(d)["pitch"]["unverified_knowledge_count"] == 1, f"{s} {txt[:300]}")
    s, d, txt = api("get_pitch", {"client_id": X, "pitch_id": PA})
    check(P + "get_pitch carries the unverified count and the statements", ok(s, d) and data(d)["pitch"]["unverified_knowledge_count"] == 1 and len(data(d)["pitch"]["knowledge_items"]) == 3, f"{s} {txt[:300]}")
    s, d, txt = api("list_pitch_pipeline", {"client_id": X})
    pit = next((p for o in data(d).get("opportunities", []) for p in o["pitches"] if p["id"] == PA), {})
    check(P + "the pipeline carries it too", pit.get("unverified_knowledge_count") == 1, f"{s} {txt[:300]}")
    s, d, txt = api("save_pitch_draft", {"client_id": X, "pitch_id": PA, "draft_text": "Permit delays are the biggest surprise for homeowners.", "knowledge_item_ids": [K[0], K[1]]})
    check(P + "relinking only the usable ones brings the count to zero (wording unchanged, stage unchanged)", ok(s, d) and data(d)["pitch"]["unverified_knowledge_count"] == 0 and data(d)["pitch"]["stage"] == "awaiting_approval", f"{s} {txt[:300]}")
    s, d, txt = api("save_pitch_draft", {"client_id": X, "pitch_id": PA, "draft_text": "Permit delays are the biggest surprise for homeowners.", "knowledge_item_ids": [KG]})
    check(P + "a statement of the pitch's expert is accepted even when not usable (counted as unverified)", ok(s, d) and data(d)["pitch"]["unverified_knowledge_count"] == 1, f"{s} {txt[:300]}")
    s, d, txt = api("save_pitch_draft", {"client_id": X, "pitch_id": PA, "draft_text": "Permit delays are the biggest surprise for homeowners.", "knowledge_item_ids": [str(uuid.uuid4())]})
    check(P + "an unknown statement id is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("save_pitch_draft", {"client_id": X, "pitch_id": PA, "draft_text": "x", "knowledge_item_ids": ["not-a-uuid"]})
    check(P + "a malformed id is refused", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt, _ = portal("list_pitches", token=tokA, session=sesA)
    check(P + "Ann's pitch list never mentions the statements a pitch relies on", s == 200 and "knowledge_item" not in txt and "unverified" not in txt, txt[:300])
    s, d, txt, _ = portal("get_profile", token=tokA, session=sesA)
    check(P + "the waiting count now adds the pitch and statements: 1 pitch + 0 statements", s == 200 and d["profile"]["waiting_count"] == 1 and d["profile"]["waiting_pitches"] == 1 and d["profile"]["waiting_knowledge"] == 0, txt[:300])

    # ---------------------------------------------------------------- recordings
    P = "recording: "
    s, d, txt = api("begin_interview_media_upload", {"client_id": X, "interview_id": IV, "mime_type": "audio/mpeg", "size_bytes": 2048}, "agentX")
    check(P + "an agent cannot store a recording (FORBIDDEN)", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("begin_interview_media_upload", {"client_id": X, "interview_id": IV, "mime_type": "audio/mpeg", "size_bytes": 2048}, "fmmX")
    check(P + "without the interview_recording permission even a person is refused (APPROVAL_REQUIRED)", code(d) == "APPROVAL_REQUIRED" and "permission" in txt.lower(), f"{s} {txt[:300]}")
    s, d, txt = api("begin_interview_media_upload", {"client_id": X, "interview_id": IV, "mime_type": "image/png", "size_bytes": 2048}, "fmmX")
    check(P + "an image type is refused by the schema", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("begin_interview_media_upload", {"client_id": X, "interview_id": IV, "mime_type": "audio/mpeg", "size_bytes": 524288001}, "fmmX")
    check(P + "over 500 MB is refused by the schema", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "interview_recording", "evidence_type": "email"}, "fmmX")
    check(P + "a person records the interview_recording permission (the new type)", ok(s, d) and data(d)["permission"]["permission_type"] == "interview_recording" and data(d)["permission"]["is_active"] is True, f"{s} {txt[:200]}")
    s, d, txt = api("begin_interview_media_upload", {"client_id": X, "interview_id": IV, "mime_type": "audio/mpeg", "size_bytes": 2048}, "fmmY")
    check(P + "another client's FMM cannot begin an upload (FORBIDDEN)", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("begin_interview_media_upload", {"client_id": X, "interview_id": IV, "mime_type": "audio/mpeg", "size_bytes": 2048}, "fmmX")
    up = data(d).get("upload_url", "")
    check(P + "with the permission, begin returns a one-time signed upload URL for the private recordings bucket", ok(s, d) and re.match(r"^https://[^/]+/storage/v1/object/upload/sign/expert-interviews/6fb00000-0000-4000-8000-0000000000a1/6fb00000-0000-4000-8000-0000000000b2/[0-9a-f-]{36}\.mp3\?token=", up) is not None, f"{s} {txt[:300]}")
    check(P + "the answer names no storage path outside the signed URL", "storage_path" not in json.dumps(strip_paths(d)) and "media_path" not in json.dumps(strip_paths(d)), txt[:200])
    s, d, txt = api("confirm_interview_media_upload", {"client_id": X, "interview_id": IV}, "fmmX")
    check(P + "confirming before anything was uploaded is refused and the pending upload is cleared", code(d) == "INVALID_INPUT" and ivrow(IV)["has_path"] is False, f"{s} {txt[:200]}")
    s, d, txt = api("begin_interview_media_upload", {"client_id": X, "interview_id": IV, "mime_type": "audio/mpeg", "size_bytes": 2048}, "fmmX")
    up = data(d)["upload_url"]
    AUDIO = b"ID3\x03\x00\x00\x00\x00\x00\x00" + secrets.token_bytes(2000)   # synthetic bytes, not real audio
    ps, pd, ptxt, _ = put_file(up, AUDIO, "audio/mpeg")
    check(P + "the browser's PUT to the signed URL is accepted", ps in (200, 201), f"{ps} {ptxt[:200]}")
    ps2, pd2, ptxt2, _ = put_file(up, AUDIO, "audio/mpeg")
    check(P + "the one-time URL cannot be used a second time", ps2 >= 400, f"{ps2} {ptxt2[:200]}")
    s, d, txt = api("confirm_interview_media_upload", {"client_id": X, "interview_id": IV}, "agentX")
    check(P + "an agent cannot confirm an upload", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("confirm_interview_media_upload", {"client_id": X, "interview_id": IV}, "fmmX")
    r = ivrow(IV)
    expected_due = sql(f"select (interview_date + 90)::text d from public.expert_interviews where id = '{IV}'")[0]["d"]
    check(P + "confirm: stored; deletion due 90 days after the interview date; the transcript stays ready", ok(s, d) and data(d)["interview"]["has_media"] is True and str(r["media_delete_after"]) == expected_due and r["transcript_status"] == "ready", f"{s} {txt[:300]} {r}")
    check(P + "the answer shows the due date and no path", data(d)["interview"]["media_delete_after"] == expected_due and "media_path" not in data(d)["interview"] and "storage_path" not in txt, txt[:300])
    s, d, txt = api("get_interview_media_url", {"client_id": X, "interview_id": IV}, "fmmX")
    url = data(d).get("url", "")
    gs, gd, gtxt, _ = http("", None, None, method="GET", key=False, url=url) if url else (0, None, "", {})
    check(P + "a person gets a short-lived listening link that serves the file", ok(s, d) and gs == 200 and len(gtxt) > 1000, f"{s} {gs}")
    s, d, txt = api("get_interview_media_url", {"client_id": X, "interview_id": IV}, "agentX")
    check(P + "an agent cannot get one (FORBIDDEN)", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    path_ = sql(f"select media_path p from public.expert_interviews where id = '{IV}'")[0]["p"]
    ds, dd, dtxt, _ = http(f"/storage/v1/object/public/expert-interviews/{path_}", None, None, method="GET")
    check(P + "the bucket is private: the public address does not serve it", ds in (400, 401, 403, 404), f"{ds} {dtxt[:100]}")
    ds, dd, dtxt, _ = http(f"/storage/v1/object/expert-interviews/{path_}", None, tok["agentX"], method="GET")
    check(P + "an agent with its own token cannot read the object straight from Storage", ds in (400, 401, 403, 404), f"{ds} {dtxt[:100]}")
    ds, dd, dtxt, _ = http(f"/storage/v1/object/expert-interviews/{path_}", None, None, method="GET")
    check(P + "nor can anyone with only the anon key", ds in (400, 401, 403, 404), f"{ds} {dtxt[:100]}")
    s, d, txt = api("begin_interview_media_upload", {"client_id": X, "interview_id": IV, "mime_type": "audio/mpeg", "size_bytes": 2048}, "fmmX")
    check(P + "a second recording for the same interview is refused (CONFLICT) until the first is removed", code(d) == "CONFLICT", f"{s} {txt[:200]}")
    s, d, txt = api("purge_expired_interview_media", {"client_id": X}, "agentX")
    check(P + "purging is refused for an agent", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("purge_expired_interview_media", {"client_id": X}, "fmmX")
    check(P + "purging before the due date removes nothing", ok(s, d) and data(d)["purged"] == 0 and ivrow(IV)["has_path"] is True, f"{s} {txt[:200]}")
    sql(f"update public.expert_interviews set media_delete_after = current_date - 1 where id = '{IV}'")
    s, d, txt = api("purge_expired_interview_media", {"client_id": X}, "fmmY")
    check(P + "another client's FMM cannot purge (FORBIDDEN)", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("purge_expired_interview_media", {"client_id": X}, "fmmX")
    r = ivrow(IV)
    still = sql(f"select count(*) c from storage.objects where bucket_id = 'expert-interviews' and name = '{path_}'")[0]["c"]
    kept = sql(f"select transcript_text = $t${TRANSCRIPT}$t$ as ok from public.expert_interviews where id = '{IV}'")[0]["ok"]
    check(P + "after the due date the purge removes the recording: path cleared, time recorded, the stored file deleted, the transcript kept", ok(s, d) and data(d)["purged"] == 1 and data(d)["file_delete_failed"] == 0 and r["has_path"] is False and r["media_purged_at"] and still == 0 and kept is True, f"{s} {txt[:200]} {still}")
    s, d, txt = api("purge_expired_interview_media", {"client_id": X}, "fmmX")
    check(P + "purging again changes nothing", ok(s, d) and data(d)["purged"] == 0, f"{s} {txt[:200]}")
    s, d, txt = api("save_expert_interview", {"client_id": X, "entity_id": ANN, "title": f"zz p11 Ann follow-up {RUN}"})
    IV2 = data(d)["interview"]["id"]
    s, d, txt = api("begin_interview_media_upload", {"client_id": X, "interview_id": IV2, "mime_type": "video/mp4", "size_bytes": 3000}, "fmmX")
    put_file(data(d)["upload_url"], b"\x00\x00\x00\x18ftypmp42" + secrets.token_bytes(2500), "video/mp4")
    s, d, txt = api("confirm_interview_media_upload", {"client_id": X, "interview_id": IV2}, "fmmX")
    check(P + "a recording of an interview with no transcript is stored as awaiting_transcription, nothing transcribed", ok(s, d) and data(d)["interview"]["transcript_status"] == "awaiting_transcription" and sql(f"select transcript_text is null n from public.expert_interviews where id = '{IV2}'")[0]["n"] is True, f"{s} {txt[:300]}")
    s, d, txt = api("remove_interview_media", {"client_id": X, "interview_id": IV2}, "agentX")
    check(P + "an agent cannot remove a recording", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    s, d, txt = api("remove_interview_media", {"client_id": X, "interview_id": IV2}, "fmmX")
    r = ivrow(IV2)
    left_files = sql(f"select count(*) c from storage.objects where bucket_id = 'expert-interviews' and name like '{X}/%'")[0]["c"]
    check(P + "a person can remove one at once: file deleted, no longer awaiting a transcription", ok(s, d) and data(d)["removed"] is True and data(d)["file_delete_failed"] == 0 and r["has_path"] is False and r["transcript_status"] == "none" and left_files == 0, f"{s} {txt[:200]} {left_files}")
    s, d, txt = api("begin_interview_media_upload", {"client_id": Y, "interview_id": IVY, "mime_type": "audio/mpeg", "size_bytes": 2048}, "fmmY")
    check(P + "another client's expert has no permission either (APPROVAL_REQUIRED)", code(d) == "APPROVAL_REQUIRED", f"{s} {txt[:200]}")

    # ---------------------------------------------------------------- flag off, module paused, secrets
    P = "gates: "
    sql("UPDATE public.feature_flags SET enabled = false WHERE key = 'fulfillment_experts'")
    s, d, txt, _ = portal("list_knowledge", token=tokA, session=sesA)
    check(P + "with the feature off the expert's page answers 404 for knowledge too", s == 404 and d == NF, f"{s} {txt}")
    sql("UPDATE public.feature_flags SET enabled = true WHERE key = 'fulfillment_experts'")
    sql(f"UPDATE public.client_fulfillment_modules SET state = 'paused' WHERE client_id = '{X}' AND module_key = 'authority'")
    for op, inp in (("list_expert_interviews", {"client_id": X}), ("list_expert_knowledge", {"client_id": X}), ("propose_knowledge_items", {"client_id": X, "entity_id": ANN, "items": [{"statement": "paused"}]}),
                    ("set_interview_transcript", {"client_id": X, "interview_id": IV, "transcript": "paused"}), ("review_knowledge_item", {"client_id": X, "item_id": K[0], "action": "confirm"})):
        s, d, txt = api(op, inp, "fmmX")
        check(P + f"with the module paused {op} is refused (MODULE_DISABLED)", code(d) == "MODULE_DISABLED", f"{s} {txt[:200]}")
    s, d, txt, _ = portal("list_knowledge", token=tokA, session=sesA)
    check(P + "and the expert's page answers 404", s == 404 and d == NF, f"{s} {txt}")
    sql(f"UPDATE public.client_fulfillment_modules SET state = 'active' WHERE client_id = '{X}' AND module_key = 'authority'")
    s, d, txt, _ = portal("list_knowledge", token=tokA, session=sesA)
    check(P + "back on: the page works again", s == 200, f"{s} {txt[:100]}")
    P = "secrets: "
    big = "\n".join(ALL_TEXT[seen_from:])
    check(P + "no link token, setup code, password or session appears in any answer of the public function", all(h not in big for h in held + sessions), "")
    audit = json.dumps(sql(f"select before, after from public.fulfillment_audit_log where client_id in ({CLIENT_IDS})"))
    check(P + "nor in the audit log", all(h not in audit for h in held + sessions), "")
    check(P + "the audit log holds no storage path of a recording", path_ not in audit)
    cnt = sql(f"select (select count(*) from public.fulfillment_audit_log where table_name = 'expert_knowledge_items' and actor_kind = 'expert' and after ->> 'expert_status' = 'confirmed') e, (select count(*) from public.fulfillment_audit_log where table_name = 'expert_knowledge_items' and actor_kind = 'agent' and before is not null and after ->> 'team_status' = 'confirmed' and before ->> 'team_status' <> 'confirmed') a")[0]
    check(P + "the audit log shows the expert's confirmations as made by the expert, and none by an agent as confirmed", cnt["e"] >= 2 and cnt["a"] == 0, cnt)


if __name__ == "__main__":
    main()
