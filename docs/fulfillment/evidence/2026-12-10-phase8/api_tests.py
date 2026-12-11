"""Phase 8 (Step 3: expert approvals link, password, profile) HTTP tests against Dev:
the public `expert-portal` Edge Function and the people-only operations of `fulfillment-api`
and `fulfillment-mcp`. Synthetic accounts and data only.

Usage: python api_tests.py
Environment: FF_MAIN_ENV = path of the .env file that holds SUPABASE_ACCESS_TOKEN (read, used,
never printed). FF_OUT = folder for api-results.json (default: this folder).

The run creates its own synthetic people, clients and experts inside Dev through the Management
API, signs the people in with random passwords kept in memory only, runs the checks over HTTP
against the deployed functions, and removes everything it created at the end (clients cascade to
their experts, links, sessions and records; people; audit rows). Names start with "zz p8".
The public function is called WITHOUT any Supabase key, as the real page does.

Temporary Dev changes, always restored in `finally`: the feature flag fulfillment_experts is turned
off for one check and back on; client X's Authority module is paused for one check and back to active.
"""
import json, os, secrets, sys, time, urllib.request, urllib.error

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


ANON = next(k["api_key"] for k in mgmt("/api-keys?reveal=true", method="GET") if k["name"] == "anon")


def http(path, body=None, token=None, method="POST", headers=None, key=True):
    h = {"Content-Type": "application/json"}
    if key: h["apikey"] = ANON
    if token: h["Authorization"] = f"Bearer {token}"
    if headers: h.update(headers)
    raw = body if isinstance(body, (bytes, str)) else (json.dumps(body) if body is not None else None)
    req = urllib.request.Request(URL + path, data=raw.encode() if isinstance(raw, str) else raw, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            txt, status, hdr = r.read().decode(), r.status, dict(r.headers)
    except urllib.error.HTTPError as e:
        txt, status, hdr = e.read().decode(), e.code, dict(e.headers)
    try: d = json.loads(txt) if txt else None
    except Exception: d = txt
    return status, d, txt, hdr


IDS = {
    "X": "6f800000-0000-4000-8000-0000000000a1", "Y": "6f800000-0000-4000-8000-0000000000a2",
    "admin": "6f800000-0000-4000-8000-000000000001", "fmmX": "6f800000-0000-4000-8000-000000000002",
    "fmmY": "6f800000-0000-4000-8000-000000000003", "clientuser": "6f800000-0000-4000-8000-000000000004",
    "agentX": "6f800000-0000-4000-8000-000000000005",
    "bizX": "6f800000-0000-4000-8000-0000000000b1", "annX": "6f800000-0000-4000-8000-0000000000b2", "bobX": "6f800000-0000-4000-8000-0000000000b3",
    "beaY": "6f800000-0000-4000-8000-0000000000b4",
    "credBob": "6f800000-0000-4000-8000-0000000000c1", "credBea": "6f800000-0000-4000-8000-0000000000c2",
    "contactX": "6f800000-0000-4000-8000-0000000000d1",
}
ROLE = {"admin": "admin", "fmmX": "fmm", "fmmY": "fmm", "clientuser": "client", "agentX": "client"}
EMAIL = {w: f"zz-p8-{w.lower()}@fulfillment-test.invalid" for w in ROLE}
PW = {w: "Zz!" + secrets.token_urlsafe(18) for w in ROLE}
X, Y = IDS["X"], IDS["Y"]
ANN, BOB, BEA, BIZ = IDS["annX"], IDS["bobX"], IDS["beaY"], IDS["bizX"]
CLIENT_IDS = f"'{X}', '{Y}'"
SECRET_EMAIL = "zz-p8-private@contact.invalid"


def setup():
    cleanup(quiet=True)
    sql(f"""
      INSERT INTO public.clients (id, name, website_url) VALUES
        ('{X}', 'zz p8 client X', 'https://zz-p8x.invalid'), ('{Y}', 'zz p8 client Y', 'https://zz-p8y.invalid');
      INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES ('{X}', 'authority', 'active'), ('{Y}', 'authority', 'active');
      INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary) VALUES
        ('{BIZ}', '{X}', 'business', 'zz p8 business X', true), ('{ANN}', '{X}', 'expert', 'zz p8 Ann', false),
        ('{BOB}', '{X}', 'expert', 'zz p8 Bob', false), ('{BEA}', '{Y}', 'expert', 'zz p8 Bea', false);
      INSERT INTO public.client_contacts (id, client_id, full_name, client_contact_email) VALUES ('{IDS["contactX"]}', '{X}', 'zz p8 Contact', '{SECRET_EMAIL}');
      INSERT INTO public.authority_credentials (id, client_id, entity_id, credential_name, issuer) VALUES
        ('{IDS["credBob"]}', '{X}', '{BOB}', 'zz p8 Bob private licence', 'zz board'), ('{IDS["credBea"]}', '{Y}', '{BEA}', 'zz p8 Bea licence', 'zz board');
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
      UPDATE public.profiles SET associated_client_ids = ARRAY['{X}'::uuid] WHERE id IN ('{IDS['fmmX']}', '{IDS['clientuser']}');
      UPDATE public.profiles SET associated_client_ids = ARRAY['{Y}'::uuid] WHERE id = '{IDS['fmmY']}';
      INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES ('{IDS['agentX']}', 'zz-p8-agent-x', 'p8 agent X');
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
          (select count(*) from public.authority_entities where client_id in ({CLIENT_IDS})) e,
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


def api(op, inp=None, who="fmmX"):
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


ALL_TEXT = []   # every response body seen by the public function, scanned for secrets at the end
def portal(action, fields=None, token=None, session=None, extra=None, method="POST", raw=None, key=False):
    h = dict(extra or {})
    if session: h["x-expert-session"] = session
    body = raw if raw is not None else {"action": action, **(fields or {})}
    s, d, txt, hdr = http("/functions/v1/expert-portal", body, token, method=method, headers=h, key=key)
    ALL_TEXT.append(txt)
    return s, d, txt, hdr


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
        results.append({"check": "cleanup: no synthetic client, person, expert, link or audit row left, and the flag is back on",
                        "pass": left["c"] == 0 and left["u"] == 0 and left["a"] == 0 and left["l"] == 0 and left["e"] == 0 and left["flag"] is True})
        passed = sum(1 for r in results if r["pass"])
        with open(os.path.join(OUT, "api-results.json"), "w", encoding="utf-8") as f:
            json.dump({"run": RUN, "environment": "Dev (" + REF + ")", "passed": passed, "failed": len(results) - passed, "checks": results}, f, indent=1)
        print(f"\n{passed} of {len(results)} checks passed")
        sys.exit(0 if passed == len(results) else 1)


def get_link(who, client, entity):
    s, d, _ = api("get_expert_portal_link", {"client_id": client, "entity_id": entity}, who)
    return s, d, (data(d).get("link") or {})


def run():
    NF = {"error": "not_found"}
    # ---------------------------------------------------------------- the people operations
    P = "staff link: "
    s, d, a = get_link("admin", X, ANN)
    check(P + "an admin gets the link, the setup code and 'password not set'", ok(s, d) and len(a.get("token", "")) >= 43 and len(a.get("setup_code", "")) == 10 and a.get("password_set") is False, f"{s} {d}")
    s, d, f = get_link("fmmX", X, ANN)
    check(P + "an FMM of the client gets the same link", ok(s, d) and f.get("token") == a.get("token"), f"{s} {d}")
    s, d, _ = get_link("fmmY", X, ANN)
    check(P + "the FMM of another client is refused (FORBIDDEN)", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d, _ = get_link("clientuser", X, ANN)
    check(P + "a client user is refused", not ok(s, d), f"{s} {d}")
    s, d, _ = get_link("fmmX", X, BIZ)
    check(P + "the business entity has no link (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d, _ = get_link("fmmX", X, BEA)
    check(P + "another client's expert cannot be asked for through this client (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {d}")
    for op in ("get_expert_portal_link", "regenerate_expert_portal_link", "revoke_expert_portal_link", "reset_expert_portal_password"):
        s, d, txt = api(op, {"client_id": X, "entity_id": ANN}, "agentX")
        check(P + f"an AGENT is refused {op}", code(d) == "FORBIDDEN" and a["token"] not in txt and a["setup_code"] not in txt, f"{s} {d}")
    s, d, _ = mcp("tools/list")
    names = [t["name"] for t in ((d or {}).get("result") or {}).get("tools", [])]
    check(P + "none of the four link operations is an MCP tool", s == 200 and not any("portal" in n for n in names), names)
    s, d, txt = mcp("tools/call", {"name": "get_expert_portal_link", "arguments": {"client_id": X, "entity_id": ANN}})
    check(P + "calling a link operation as an MCP tool is refused", "error" in (d or {}) and a["token"] not in txt, txt[:300])
    s, d, txt = api("list_experts", {"client_id": X}, "agentX")
    exp = {e["name"]: e for e in data(d).get("experts", [])}
    check(P + "an agent's list_experts shows has_portal_link and portal_last_used_at but no secret",
          ok(s, d) and exp["zz p8 Ann"]["has_portal_link"] is True and "portal_last_used_at" in exp["zz p8 Ann"] and a["token"] not in txt and a["setup_code"] not in txt and "token" not in txt, f"{s} {txt[:300]}")
    s, d, txt = api("get_expert", {"client_id": X, "entity_id": ANN}, "agentX")
    check(P + "an agent's get_expert carries no token, setup code, hash or password field",
          ok(s, d) and a["token"] not in txt and a["setup_code"] not in txt and not any(w in txt for w in ("setup_code", "token_hash", "password")), f"{s}")
    tokA = a["token"]; setupA = a["setup_code"]

    # ---------------------------------------------------------------- transport and the token alone
    P = "transport: "
    s, d, txt, h = portal("check")
    check(P + "no Authorization header: the generic 404", s == 404 and d == NF, f"{s} {txt}")
    check(P + "responses are never cacheable", "no-store" in (h.get("Cache-Control") or h.get("cache-control") or ""), h)
    s, d, txt, _ = portal("check", token="short")
    check(P + "a malformed token: the same 404", s == 404 and d == NF, f"{s} {txt}")
    unknown = secrets.token_urlsafe(32)
    s, d, txt, _ = portal("check", token=unknown)
    check(P + "an unknown token: the same 404 body", s == 404 and d == NF and unknown not in txt, f"{s} {txt}")
    s, d, txt, _ = http(f"/functions/v1/expert-portal?token={tokA}", {"action": "check"}, key=False)
    check(P + "the token in the query string is ignored (404) and not echoed", s == 404 and d == NF and tokA not in txt, f"{s} {txt}")
    s, d, txt, _ = http("/functions/v1/expert-portal", {"action": "check"}, headers={"x-expert-token": tokA}, key=False)
    check(P + "the token in any header other than Authorization is not accepted (404)", s == 404 and d == NF, f"{s} {txt}")
    s, d, txt, _ = portal("check", fields={"token": tokA}, token=unknown)
    check(P + "a token in the body is refused (400, field name only) and not echoed", s == 400 and d.get("error") == "invalid" and tokA not in txt and unknown not in txt, f"{s} {txt}")
    s, _, _, h = http("/functions/v1/expert-portal", None, method="OPTIONS", key=False)
    check(P + "OPTIONS answers 204 with POST, OPTIONS and the session header allowed", s == 204 and "POST" in h.get("Access-Control-Allow-Methods", h.get("access-control-allow-methods", "")) and "x-expert-session" in h.get("Access-Control-Allow-Headers", h.get("access-control-allow-headers", "")), h)
    s, d, txt, _ = http("/functions/v1/expert-portal", None, method="GET", key=False)
    check(P + "GET is refused (405)", s == 405, f"{s} {txt}")
    s, d, txt, _ = portal("check", token=tokA, raw="{not json")
    check(P + "a body that is not JSON is a 400", s == 400 and d.get("error") == "invalid", f"{s} {txt}")
    s, d, txt, _ = portal("nope", token=tokA)
    check(P + "an unknown action is a 400 with field names only", s == 400 and d.get("error") == "invalid", f"{s} {txt}")

    # ---------------------------------------------------------------- the token alone reveals nothing
    P = "two factors: "
    s, d, txt, _ = portal("check", token=tokA)
    check(P + "a valid token says only that setup is needed", s == 200 and d == {"ok": True, "state": "setup_required"}, f"{s} {txt}")
    s, d, txt, _ = portal("get_profile", token=tokA)
    check(P + "token without a session: 401 signin_required, no names", s == 401 and d == {"error": "signin_required"} and "zz p8" not in txt, f"{s} {txt}")
    s, d, txt, _ = portal("get_profile", token=tokA, session=secrets.token_urlsafe(32))
    check(P + "token with a made-up session: the same 401", s == 401 and d == {"error": "signin_required"}, f"{s} {txt}")
    for act, fl in (("update_profile", {"patch": {"short_bio": "zz sneaky"}}), ("save_credential", {"data": {"credential_name": "zz sneaky", "issuer": "x"}}),
                    ("save_membership", {"data": {"organization": "zz sneaky"}}), ("save_profile_url", {"data": {"platform_name": "zz sneaky", "profile_url": "https://example.invalid/x"}}),
                    ("submit_onboarding", {})):
        s, d, txt, _ = portal(act, fl, token=tokA)
        check(P + f"{act} without a session is 401 and writes nothing", s == 401 and d == {"error": "signin_required"}, f"{s} {txt}")
    n = sql(f"select (select count(*) from authority_credentials where credential_name = 'zz sneaky') + (select count(*) from authority_memberships where organization = 'zz sneaky') + (select count(*) from authority_entity_profiles where platform_name = 'zz sneaky') + (select count(*) from authority_expert_details where short_bio = 'zz sneaky') c")[0]["c"]
    check(P + "nothing was written by the refused data actions", n == 0, n)
    s, d, txt, _ = portal("sign_in", {"password": "not the password at all"}, token=tokA)
    s2, d2, txt2, _ = portal("set_password", {"setup_code": "ZZZZZZZZZZ", "password": "a long enough passphrase 1"}, token=tokA)
    check(P + "sign-in before setup and a wrong setup code are the same generic 401", s == 401 and d == {"error": "invalid_credentials"} and txt == txt2, f"{s} {txt} / {s2} {txt2}")
    s, d, txt, _ = portal("set_password", {"setup_code": setupA, "password": "short one"}, token=tokA)
    check(P + "a password under 12 characters is a 400 naming only 'password'", s == 400 and d == {"error": "invalid", "fields": ["password"]}, f"{s} {txt}")
    s, d, txt, _ = portal("set_password", {"setup_code": setupA, "password": "contains zz p8 ann in it"}, token=tokA)
    check(P + "a password containing the expert's name is refused", s == 400 and d.get("fields") == ["password"], f"{s} {txt}")
    pwA = "Correct-horse-" + secrets.token_urlsafe(10)
    s, d, txt, _ = portal("set_password", {"setup_code": setupA.lower(), "password": pwA}, token=tokA)
    sesA = (d or {}).get("session", "")
    check(P + "the right setup code and a good password sign the expert in (a session comes back)", s == 200 and len(sesA) == 43 and pwA not in txt and setupA not in txt and tokA not in txt, f"{s} {txt[:200]}")
    s, d, txt, _ = portal("set_password", {"setup_code": setupA, "password": pwA + "2"}, token=tokA)
    check(P + "the setup code works once", s == 401 and d == {"error": "invalid_credentials"}, f"{s} {txt}")
    s2, d2, link = get_link("admin", X, ANN)
    check(P + "staff now see 'password set', a last sign-in and no setup code", link.get("password_set") is True and link.get("setup_code") is None and link.get("last_signin_at"), link)
    s, d, txt, _ = portal("sign_in", {"password": pwA}, token=tokA)
    sesA2 = (d or {}).get("session", "")
    check(P + "signing in with the password gives a fresh session", s == 200 and len(sesA2) == 43 and sesA2 != sesA, f"{s} {txt[:100]}")

    # ---------------------------------------------------------------- reading
    P = "profile: "
    s, d, txt, _ = portal("get_profile", token=tokA, session=sesA2)
    prof = (d or {}).get("profile") or {}
    check(P + "token + session returns the expert's profile and the client's business name",
          s == 200 and prof.get("expert", {}).get("name") == "zz p8 Ann" and prof.get("business_name") == "zz p8 client X", f"{s} {txt[:300]}")
    check(P + "nothing about another expert, the contact, the business entity, or any id of another record",
          not any(w in txt for w in ("Bob", "Bea", "zz p8 Contact", SECRET_EMAIL, "zz p8 business X", IDS["credBob"], IDS["credBea"], "client_id", "entity_id", "verification_status", "onboarding_stage")), txt[:300])
    check(P + "approvals is an empty list in this step", prof.get("approvals") == [], prof.get("approvals"))
    s, d, txt, _ = portal("get_profile", token=tokA, session=sesA2.replace(sesA2[:3], "AAA") if sesA2[:3] != "AAA" else "BBB" + sesA2[3:])
    check(P + "a session with a changed character is refused", s == 401, f"{s}")

    # ---------------------------------------------------------------- writing
    P = "writes: "
    s, d, txt, _ = portal("update_profile", {"patch": {"role_title": "Founder", "short_bio": "I build roofs.", "headshot_url": "HTTPS://Example.INVALID/ann.jpg/", "preferred_topics": [" Roofing ", "Roofing", "Storms"], "availability_notes": "Weekdays"}}, token=tokA, session=sesA2)
    p2 = (d or {}).get("profile") or {}
    check(P + "the expert updates their own profile (normalized, de-duplicated)", s == 200 and p2["details"]["short_bio"] == "I build roofs." and p2["details"]["headshot_url"] == "https://example.invalid/ann.jpg" and p2["details"]["preferred_topics"] == ["Roofing", "Storms"] and p2["expert"]["role_title"] == "Founder", f"{s} {txt[:300]}")
    row = sql(f"select d.data_source, d.verification_status, d.verified_by, d.created_by, e.data_source es, e.verification_status ev from authority_expert_details d join authority_entities e on e.id = d.entity_id where d.entity_id = '{ANN}'")[0]
    check(P + "stored as expert_portal / self_reported with no verifier or creator", row["data_source"] == "expert_portal" and row["verification_status"] == "self_reported" and row["verified_by"] is None and row["created_by"] is None and row["es"] == "expert_portal" and row["ev"] == "self_reported", row)
    for name, fields in (("an unknown field (onboarding_stage)", {"patch": {"onboarding_stage": "ready"}}), ("a javascript: address", {"patch": {"headshot_url": "javascript:alert(1)"}}),
                         ("a 601-character short bio", {"patch": {"short_bio": "x" * 601}}), ("21 topics", {"patch": {"preferred_topics": [f"t{i}" for i in range(21)]}})):
        s, d, txt, _ = portal("update_profile", fields, token=tokA, session=sesA2)
        check(P + f"{name} is a 400 with field names only", s == 400 and d.get("error") == "invalid" and isinstance(d.get("fields"), list), f"{s} {txt}")
    s, d, txt, _ = portal("save_credential", {"data": {"credential_name": "Roofing Master", "issuer": "ZZ Board", "credential_type": "licence", "credential_status": "active", "issued_date": "2024-05-01", "evidence_url": "https://example.invalid/lic"}}, token=tokA, session=sesA2)
    cid = (d or {}).get("saved_id")
    check(P + "a credential is added", s == 200 and cid and any(c["id"] == cid for c in d["profile"]["credentials"]), f"{s} {txt[:200]}")
    s, d, txt, _ = portal("save_credential", {"id": cid, "data": {"credential_status": "expired"}}, token=tokA, session=sesA2)
    check(P + "a credential can be marked expired (there is no delete)", s == 200 and [c for c in d["profile"]["credentials"] if c["id"] == cid][0]["credential_status"] == "expired", f"{s} {txt[:200]}")
    for name, rid in (("another expert's credential", IDS["credBob"]), ("another client's credential", IDS["credBea"]), ("a credential that does not exist", secrets.token_hex(16)[:8] + "-0000-4000-8000-000000000000")):
        s, d, txt, _ = portal("save_credential", {"id": rid, "data": {"credential_name": "Hijacked"}}, token=tokA, session=sesA2)
        check(P + f"editing {name} is the generic 404", s == 404 and d == NF, f"{s} {txt}")
    s, d, txt, _ = portal("save_credential", {"id": "not-a-uuid", "data": {"credential_name": "x"}}, token=tokA, session=sesA2)
    check(P + "an id that is not a UUID is a 400", s == 400 and d.get("error") == "invalid", f"{s} {txt}")
    still = sql(f"select credential_name from authority_credentials where id in ('{IDS['credBob']}', '{IDS['credBea']}') order by 1")
    check(P + "the other experts' credentials are untouched", [r["credential_name"] for r in still] == ["zz p8 Bea licence", "zz p8 Bob private licence"], still)
    s, d, txt, _ = portal("save_membership", {"data": {"organization": "ZZ Chamber", "relationship_type": "member", "membership_status": "active"}}, token=tokA, session=sesA2)
    mid = (d or {}).get("saved_id")
    check(P + "a membership is added", s == 200 and mid, f"{s} {txt[:200]}")
    s, d, txt, _ = portal("save_membership", {"id": mid, "data": {"membership_status": "lapsed"}}, token=tokA, session=sesA2)
    check(P + "a membership can be marked lapsed", s == 200 and [m for m in d["profile"]["memberships"] if m["id"] == mid][0]["membership_status"] == "lapsed", f"{s} {txt[:200]}")
    s, d, txt, _ = portal("save_profile_url", {"data": {"platform_name": "LinkedIn", "profile_type": "professional", "profile_url": "HTTPS://Example.INVALID/in/ann/"}}, token=tokA, session=sesA2)
    check(P + "a profile link is added, normalized", s == 200 and any(p["profile_url"] == "https://example.invalid/in/ann" for p in d["profile"]["profile_links"]), f"{s} {txt[:200]}")
    s, d, txt, _ = portal("save_profile_url", {"data": {"platform_name": "Bad", "profile_url": "ftp://example.invalid/x"}}, token=tokA, session=sesA2)
    check(P + "a non-http profile address is a 400 naming profile_url", s == 400 and d.get("fields") == ["profile_url"], f"{s} {txt}")
    s, d, txt, _ = portal("submit_onboarding", token=tokA, session=sesA2)
    stage = sql(f"select onboarding_stage from authority_expert_details where entity_id = '{ANN}'")[0]["onboarding_stage"]
    check(P + "submit for review moves the stage to intake_received", s == 200 and stage == "intake_received" and d["profile"]["onboarding_submitted"] is True, f"{s} {stage}")
    aud = sql(f"select count(*) c from fulfillment_audit_log where client_id = '{X}' and actor_kind = 'expert' and actor_id is null and table_name in ('authority_credentials','authority_memberships','authority_entity_profiles','authority_expert_details','authority_entities')")[0]["c"]
    check(P + "the changes are in the audit log with actor kind expert", aud >= 6, aud)
    cnt = sql(f"select count(*) c from authority_credentials where entity_id = '{ANN}' and verification_status = 'verified'")[0]["c"]
    check(P + "no record the expert touched is, or became, verified", cnt == 0, cnt)

    # ---------------------------------------------------------------- lockout, sign out
    P = "lockout and sessions: "
    s, d, txt, _ = portal("sign_out", token=tokA, session=sesA2)
    s2, d2, _, _ = portal("get_profile", token=tokA, session=sesA2)
    check(P + "sign out ends the session at once", s == 200 and s2 == 401, f"{s} {s2}")
    codes = [portal("sign_in", {"password": f"wrong password number {i}"}, token=tokA)[0] for i in range(5)]
    s6, d6, txt6, _ = portal("sign_in", {"password": pwA}, token=tokA)
    check(P + "five wrong passwords are 401; the sixth, even with the right password, is 429 locked", codes == [401] * 5 and s6 == 429 and d6 == {"error": "locked"}, f"{codes} {s6} {txt6}")
    s, d, link = get_link("fmmX", X, ANN)
    check(P + "staff see the lock on the link", link.get("locked_until") and link.get("failed_attempts") == 0, link)
    sql(f"update expert_portal_links set locked_until = now() - interval '1 minute' where entity_id = '{ANN}' and status = 'active'")
    s, d, txt, _ = portal("sign_in", {"password": pwA}, token=tokA)
    sesA3 = (d or {}).get("session", "")
    check(P + "after the lock ends, sign-in works", s == 200 and len(sesA3) == 43, f"{s} {txt[:100]}")

    # ---------------------------------------------------------------- reset, regenerate, revoke
    P = "staff actions: "
    s, d, txt = api("reset_expert_portal_password", {"client_id": X, "entity_id": ANN}, "fmmX")
    link = data(d).get("link") or {}
    newSetup = link.get("setup_code")
    check(P + "reset keeps the link and issues a new setup code", ok(s, d) and link.get("token") == tokA and newSetup and newSetup != setupA and link.get("password_set") is False, f"{s} {txt[:200]}")
    s1, _, _, _ = portal("get_profile", token=tokA, session=sesA3)
    s2, d2, txt2, _ = portal("sign_in", {"password": pwA}, token=tokA)
    check(P + "after a reset the old session and the old password are dead", s1 == 401 and s2 == 401 and d2 == {"error": "invalid_credentials"}, f"{s1} {s2} {txt2}")
    pwA2 = "Another-pass-" + secrets.token_urlsafe(10)
    s, d, txt, _ = portal("set_password", {"setup_code": newSetup, "password": pwA2}, token=tokA)
    sesA4 = (d or {}).get("session", "")
    check(P + "the new setup code lets the expert choose a new password", s == 200 and len(sesA4) == 43, f"{s} {txt[:100]}")
    s, d, txt = api("regenerate_expert_portal_link", {"client_id": X, "entity_id": ANN}, "admin")
    link = data(d).get("link") or {}
    tokA2 = link.get("token", "")
    check(P + "regenerate returns a new token, a new setup code and no password", ok(s, d) and tokA2 != tokA and len(tokA2) == 43 and link.get("password_set") is False and link.get("setup_code"), f"{s} {txt[:200]}")
    s1, d1, txt1, _ = portal("check", token=tokA)
    s2, d2, txt2, _ = portal("get_profile", token=tokA, session=sesA4)
    s3, d3, txt3, _ = portal("sign_in", {"password": pwA2}, token=tokA)
    check(P + "the old token, with its old session or password, is the generic 404", s1 == s2 == s3 == 404 and d1 == d2 == d3 == NF, f"{s1} {s2} {s3}")
    s, d, txt, _ = portal("get_profile", token=tokA2, session=sesA4)
    check(P + "the old session does not work on the new link", s == 401, f"{s}")
    n = sql(f"select count(*) c from expert_portal_links where entity_id = '{ANN}' and status = 'active'")[0]["c"]
    check(P + "exactly one active link per expert", n == 1, n)
    s, d, txt = api("revoke_expert_portal_link", {"client_id": X, "entity_id": ANN}, "fmmX")
    s2, d2, txt2, _ = portal("check", token=tokA2)
    check(P + "revoke ends the link: its token is the generic 404", ok(s, d) and data(d).get("revoked") is True and s2 == 404 and d2 == NF, f"{s} {txt} {s2}")
    s, d, link = get_link("admin", X, ANN)
    check(P + "after a revoke staff see no active link", ok(s, d) and data(d).get("link") is None, f"{s} {d}")
    s, d, txt = api("regenerate_expert_portal_link", {"client_id": X, "entity_id": ANN}, "admin")
    check(P + "regenerate after a revoke creates one active link again", ok(s, d) and len((data(d).get("link") or {}).get("token", "")) == 43, f"{s} {txt[:100]}")

    # ---------------------------------------------------------------- rate limits (Bob)
    P = "rate limits: "
    s, d, bob = get_link("admin", X, BOB)
    tokB = bob["token"]
    pwB = "Bobs-secret-" + secrets.token_urlsafe(10)
    s, d, txt, _ = portal("set_password", {"setup_code": bob["setup_code"], "password": pwB}, token=tokB)
    sesB = (d or {}).get("session", "")
    sql(f"delete from expert_portal_link_hits where link_id = (select id from expert_portal_links where entity_id = '{BOB}' and status = 'active')")
    reads = [portal("get_profile", token=tokB, session=sesB)[0] for _ in range(122)]
    check(P + "reads: 120 per rolling hour pass (the sign-in counted as one), then 429", reads[:119] == [200] * 119 and 429 in reads[119:] and reads[-1] == 429, reads[110:])
    s, d, txt, _ = portal("get_profile", token=tokB, session=sesB)
    check(P + "the 429 body is {error: rate_limited}", s == 429 and d == {"error": "rate_limited"}, f"{s} {txt}")
    sql(f"delete from expert_portal_link_hits where link_id = (select id from expert_portal_links where entity_id = '{BOB}' and status = 'active')")
    writes = [portal("update_profile", {"patch": {"availability_notes": f"w{i}"}}, token=tokB, session=sesB)[0] for i in range(32)]
    check(P + "writes: 30 per rolling hour pass, then 429", writes[:30] == [200] * 30 and writes[30:] == [429, 429], writes[28:])
    last = sql(f"select availability_notes n from authority_expert_details where entity_id = '{BOB}'")[0]["n"]
    check(P + "the refused writes changed nothing", last == "w29", last)
    uc = sql(f"select use_count, last_used_at from expert_portal_links where entity_id = '{BOB}' and status = 'active'")[0]
    check(P + "use_count and last_used_at are kept", uc["use_count"] >= 150 and uc["last_used_at"], uc)

    # ---------------------------------------------------------------- when a link must stop working
    P = "state: "
    sql("update public.feature_flags set enabled = false where key = 'fulfillment_experts'")
    sql(f"delete from expert_portal_link_hits where link_id = (select id from expert_portal_links where entity_id = '{BOB}' and status = 'active')")
    s, d, txt, _ = portal("get_profile", token=tokB, session=sesB)
    check(P + "flag off: the generic 404", s == 404 and d == NF, f"{s} {txt}")
    sql("update public.feature_flags set enabled = true where key = 'fulfillment_experts'")
    sql(f"update public.client_fulfillment_modules set state = 'paused' where client_id = '{X}' and module_key = 'authority'")
    s, d, txt, _ = portal("get_profile", token=tokB, session=sesB)
    check(P + "Authority module paused: the generic 404", s == 404 and d == NF, f"{s} {txt}")
    sql(f"update public.client_fulfillment_modules set state = 'active' where client_id = '{X}' and module_key = 'authority'")
    sql(f"update public.authority_entities set status = 'former' where id = '{BOB}'")
    s, d, txt, _ = portal("get_profile", token=tokB, session=sesB)
    check(P + "expert no longer active: the generic 404", s == 404 and d == NF, f"{s} {txt}")
    sql(f"update public.authority_entities set status = 'active' where id = '{BOB}'")
    s, d, txt, _ = portal("get_profile", token=tokB, session=sesB)
    check(P + "everything restored: the link works again", s == 200, f"{s} {txt[:100]}")

    # ---------------------------------------------------------------- no secret anywhere
    P = "secrecy: "
    secrets_seen = [tokA, tokA2, tokB, setupA, newSetup, pwA, pwA2, pwB, sesA, sesA2, sesA3, sesA4, sesB, bob["setup_code"]]
    held = [tokA, tokA2, tokB, setupA, newSetup, pwA, pwA2, pwB, bob["setup_code"]]
    sessions = [sesA, sesA2, sesA3, sesA4, sesB]
    leaked = [i for i, sct in enumerate(held) if sct and any(sct in t for t in ALL_TEXT)]
    check(P + "no public response ever contained a link token, setup code or password (nothing is echoed)", leaked == [], leaked)
    stray = [i for i, sct in enumerate(sessions) if sct and any(sct in t and '"session"' not in t for t in ALL_TEXT)]
    check(P + "a session token appears only in the one response that issued it", stray == [], stray)
    esc = "|".join(x.replace("'", "''") for x in secrets_seen if x)
    hits = sql(f"select count(*) c from fulfillment_audit_log a where a.client_id in ({CLIENT_IDS}) and (coalesce(a.before::text,'') || coalesce(a.after::text,'')) ~ '({esc})'")[0]["c"]
    check(P + "no secret appears in the audit log", hits == 0, hits)
    s, d, txt = api("get_record_history", {"client_id": X, "record_type": "authority_credential", "record_id": cid}, "agentX")
    check(P + "record history read by an agent holds no secret and shows the expert as the actor", ok(s, d) and not any(x in txt for x in secrets_seen if x) and '"actor_kind":"expert"' in txt.replace(" ", ""), f"{s} {txt[:200]}")


if __name__ == "__main__":
    main()
