"""Phase 7 (Step 2: expert records) access and behaviour tests for the expert operations of
fulfillment-api and fulfillment-mcp (Dev only, synthetic accounts and data).

Usage: python api_tests.py
Environment: FF_MAIN_ENV = path of the .env file that holds SUPABASE_ACCESS_TOKEN
(the token is read and used, never printed or written). FF_OUT = folder for
api-results.json (default: this folder).

The run creates its own synthetic people and clients inside Dev through the
Management API, signs in as each of them with a random password kept in memory
only, runs the checks over HTTP against the deployed functions, and removes
everything it created at the end: the clients (which cascade to their rows), the
people, and the audit and verification-history rows the run left behind. Nothing
is written to the demo client. Names start with "zz p7".
"""
import json, os, secrets, sys, time, urllib.request, urllib.error

REF = "zlljsdaxsggkasvympku"           # Dev. The only project this script talks to.
MAIN_ENV = os.environ["FF_MAIN_ENV"]
OUT = os.environ.get("FF_OUT", os.path.dirname(os.path.abspath(__file__)))
TOKEN = next(l.split("=", 1)[1].strip() for l in open(MAIN_ENV) if l.startswith("SUPABASE_ACCESS_TOKEN="))
URL = f"https://{REF}.supabase.co"
RUN = time.strftime("%Y%m%d%H%M%S")
DEMO = "00000000-0000-0000-0000-0000000000c2"   # Demo Construction Co (read-only use)
EMAIL_SECRET = "zz-p7-private@contact.invalid"
PHONE_SECRET = "555-0177-ZZP7"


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
    "X": "6f700000-0000-4000-8000-0000000000a1", "Y": "6f700000-0000-4000-8000-0000000000a2", "Z": "6f700000-0000-4000-8000-0000000000a3",
    "admin": "6f700000-0000-4000-8000-000000000001", "fmmX": "6f700000-0000-4000-8000-000000000002",
    "fmmY": "6f700000-0000-4000-8000-000000000003", "clientuser": "6f700000-0000-4000-8000-000000000004",
    "agentX": "6f700000-0000-4000-8000-000000000005", "agentY": "6f700000-0000-4000-8000-000000000006",
    "bizX": "6f700000-0000-4000-8000-0000000000b1", "annX": "6f700000-0000-4000-8000-0000000000b2", "bobX": "6f700000-0000-4000-8000-0000000000b3",
    "beaY": "6f700000-0000-4000-8000-0000000000b4", "catZ": "6f700000-0000-4000-8000-0000000000b5",
    "svc1": "6f700000-0000-4000-8000-0000000000c1", "svc2": "6f700000-0000-4000-8000-0000000000c2", "svcY": "6f700000-0000-4000-8000-0000000000c3",
    "contactX": "6f700000-0000-4000-8000-0000000000d1", "contactY": "6f700000-0000-4000-8000-0000000000d2",
}
ROLE = {"admin": "admin", "fmmX": "fmm", "fmmY": "fmm", "clientuser": "client", "agentX": "client", "agentY": "client"}
EMAIL = {w: f"zz-p7-{w.lower()}@fulfillment-test.invalid" for w in ROLE}
PW = {w: "Zz!" + secrets.token_urlsafe(18) for w in ROLE}
X, Y, Z = IDS["X"], IDS["Y"], IDS["Z"]
ANN, BOB, BEA, BIZ, CAT = IDS["annX"], IDS["bobX"], IDS["beaY"], IDS["bizX"], IDS["catZ"]
S1, S2, SY = IDS["svc1"], IDS["svc2"], IDS["svcY"]
CLIENT_IDS = f"'{X}', '{Y}', '{Z}'"


def setup():
    cleanup(quiet=True)
    sql(f"""
      INSERT INTO public.clients (id, name, website_url) VALUES
        ('{X}', 'zz p7 client X', 'https://zz-p7x.invalid'), ('{Y}', 'zz p7 client Y', 'https://zz-p7y.invalid'),
        ('{Z}', 'zz p7 client Z', 'https://zz-p7z.invalid');
      INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES
        ('{X}', 'authority', 'active'), ('{Y}', 'authority', 'active'), ('{Z}', 'authority', 'paused');
      INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary) VALUES
        ('{BIZ}', '{X}', 'business', 'zz p7 business X', true), ('{ANN}', '{X}', 'expert', 'zz p7 Ann', false),
        ('{BOB}', '{X}', 'expert', 'zz p7 Bob', false), ('{BEA}', '{Y}', 'expert', 'zz p7 Bea', false), ('{CAT}', '{Z}', 'expert', 'zz p7 Cat', false);
      INSERT INTO public.services (id, client_id, name) VALUES
        ('{S1}', '{X}', 'zz p7 Roofing'), ('{S2}', '{X}', 'zz p7 Decks'), ('{SY}', '{Y}', 'zz p7 Y service');
      INSERT INTO public.client_contacts (id, client_id, full_name, client_contact_email, phone) VALUES
        ('{IDS["contactX"]}', '{X}', 'zz p7 Contact Ann', '{EMAIL_SECRET}', '{PHONE_SECRET}'),
        ('{IDS["contactY"]}', '{Y}', 'zz p7 Contact Bea', 'zz-p7-y@contact.invalid', '555-0188-ZZP7');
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
        ('{IDS['agentX']}', 'zz-p7-agent-x', 'p7 agent X'), ('{IDS['agentY']}', 'zz-p7-agent-y', 'p7 agent Y');
      INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES ('{IDS['agentX']}', '{X}'), ('{IDS['agentY']}', '{Y}'), ('{IDS['agentX']}', '{Z}');
    """)


def cleanup(quiet=False):
    ids = ",".join(f"'{v}'" for k, v in IDS.items() if k in ROLE)
    sql(f"""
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
          (select count(*) from public.fulfillment_verifications where client_id in ({CLIENT_IDS})) v,
          (select count(*) from public.authority_expert_details where client_id in ({CLIENT_IDS})) d,
          (select count(*) from public.expert_permissions where client_id in ({CLIENT_IDS})) p""")
        print("cleanup: clients left", left[0]["c"], "users left", left[0]["u"], "audit rows left", left[0]["a"], "verification rows left", left[0]["v"])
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


def main():
    setup()
    try:
        for who in ROLE: login(who)
        run()
    finally:
        left = cleanup()
        results.append({"check": "cleanup: no synthetic client, person, expert record, audit row or verification row left",
                        "pass": left["c"] == 0 and left["u"] == 0 and left["a"] == 0 and left["v"] == 0 and left["d"] == 0 and left["p"] == 0})
        passed = sum(1 for r in results if r["pass"])
        with open(os.path.join(OUT, "api-results.json"), "w", encoding="utf-8") as f:
            json.dump({"run": RUN, "environment": "Dev (" + REF + ")", "passed": passed, "failed": len(results) - passed, "checks": results}, f, indent=1)
        print(f"\n{passed} of {len(results)} checks passed")
        sys.exit(0 if passed == len(results) else 1)


def run():
    P = "authorization: "
    s, d = api("list_experts", {"client_id": X}, token="not-a-token")
    check(P + "no valid sign-in is refused", s == 401, f"{s} {d}")
    s, d = api("list_experts", {"client_id": X}, who="clientuser")
    check(P + "a client user cannot use the API", not ok(s, d) and code(d) in ("FORBIDDEN", "UNAUTHENTICATED", None), f"{s} {d}")
    for who in ("admin", "fmmX", "agentX"):
        s, d = api("list_experts", {"client_id": X}, who=who)
        names = sorted(e["name"] for e in data(d).get("experts", []))
        check(P + f"{who} lists client X's two experts and not the business", ok(s, d) and names == ["zz p7 Ann", "zz p7 Bob"], f"{s} {d}")

    P = "isolation: "
    for op, inp in [("list_experts", {}), ("get_expert", {"entity_id": BEA}), ("save_expert_details", {"entity_id": BEA, "short_bio": "x"}),
                    ("set_expert_services", {"entity_id": BEA, "service_ids": []}),
                    ("upsert_authority_credential", {"entity_id": BEA, "credential_name": "x", "issuer": "y"}),
                    ("record_expert_permission", {"entity_id": BEA, "permission_type": "headshot_use"})]:
        s, d = api(op, {"client_id": Y, **inp}, who="fmmX")
        check(P + f"an FMM of client X cannot use {op} on client Y", code(d) == "FORBIDDEN", f"{s} {d}")
    for op, inp in [("list_experts", {}), ("save_expert_details", {"entity_id": ANN, "short_bio": "x"}),
                    ("upsert_authority_membership", {"entity_id": ANN, "organization": "zz"}),
                    ("upsert_media_feature", {"publication": "zz", "feature_url": "https://zz.invalid/a"})]:
        s, d = api(op, {"client_id": X, **inp}, who="agentY")
        check(P + f"an agent assigned to Y cannot use {op} on client X", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("get_expert", {"client_id": X, "entity_id": BEA}, who="fmmX")
    check(P + "client Y's expert cannot be read through client X's id", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("get_expert", {"client_id": X, "entity_id": BIZ}, who="fmmX")
    check(P + "the business entity is not an expert", code(d) == "INVALID_INPUT", f"{s} {d}")
    for who in ("admin", "agentX"):
        for op, inp in [("list_experts", {}), ("get_expert", {"entity_id": CAT}), ("save_expert_details", {"entity_id": CAT, "short_bio": "x"}),
                        ("set_expert_services", {"entity_id": CAT, "service_ids": []})]:
            s, d = api(op, {"client_id": Z, **inp}, who=who)
            check(P + f"module disabled: {who} cannot use {op} for client Z", code(d) == "MODULE_DISABLED", f"{s} {d}")
    s, d = api("get_expert", {"client_id": DEMO, "entity_id": "5eed0000-0000-4000-8000-0000000004e2"}, who="admin")
    ex = data(d).get("expert") or {}
    check(P + "the demo client's seeded expert is readable by an admin (read only)",
          ok(s, d) and ex.get("entity", {}).get("name") == "Alex Example" and ex.get("counts", {}).get("permissions", 0) >= 4, f"{s} {str(d)[:300]}")

    P = "details: "
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "short_bio": "Ann builds roofs.", "preferred_topics": ["Roofing", "Storm damage"]}, who="agentX")
    det = data(d).get("details", {})
    check(P + "an agent creates details; stage invited, needs_review, no contact link", ok(s, d) and data(d)["created"] and det["onboarding_stage"] == "invited"
          and det["verification_status"] == "needs_review" and det["client_contact_id"] is None, f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "onboarding_stage": "intake_received", "long_bio": "A longer story."}, who="fmmX")
    check(P + "an FMM updates the same row and the earlier fields are kept", ok(s, d) and not data(d)["created"] and data(d)["details"]["id"] == det["id"]
          and data(d)["details"]["short_bio"] == "Ann builds roofs.", f"{s} {d}")
    v1 = data(d)["details"]["updated_at"] if ok(s, d) else None
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "short_bio": "x" * 601}, who="fmmX")
    check(P + "a short bio over 600 characters is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "magic": 1}, who="fmmX")
    check(P + "an unknown field is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": BIZ, "short_bio": "x"}, who="fmmX")
    check(P + "details for a business entity are refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "onboarding_stage": "done"}, who="fmmX")
    check(P + "an unknown onboarding stage is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "headshot_url": "HTTPS://Photos.INVALID/ann.jpg/"}, who="fmmX")
    check(P + "the headshot address is stored normalized", ok(s, d) and data(d)["details"]["headshot_url"] == "https://photos.invalid/ann.jpg", f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "short_bio": "late", "expected_updated_at": "2020-01-01T00:00:00+00:00"}, who="fmmX")
    check(P + "a stale version is a conflict", code(d) == "CONFLICT", f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "verification_status": "verified"}, who="agentX")
    check(P + "an agent cannot save details as verified", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "client_contact_id": IDS["contactX"]}, who="agentX")
    check(P + "an agent cannot link a client contact", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "client_contact_id": IDS["contactY"]}, who="fmmX")
    check(P + "a contact of another client cannot be linked", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "client_contact_id": IDS["contactX"]}, who="fmmX")
    check(P + "an FMM links the client contact", ok(s, d) and data(d)["details"]["client_contact_id"] == IDS["contactX"], f"{s} {d}")

    P = "privacy: "
    s, d = api("get_expert", {"client_id": X, "entity_id": ANN}, who="fmmX")
    txt = json.dumps(d)
    check(P + "an FMM sees the contact's name and never the email or phone",
          ok(s, d) and data(d)["expert"]["details"].get("client_contact_name") == "zz p7 Contact Ann" and EMAIL_SECRET not in txt and PHONE_SECRET not in txt, f"{s} {txt[:300]}")
    s, d = api("get_expert", {"client_id": X, "entity_id": ANN}, who="agentX")
    txt = json.dumps(d)
    check(P + "an agent sees only the contact id: no name, email or phone",
          ok(s, d) and data(d)["expert"]["details"]["client_contact_id"] == IDS["contactX"] and "client_contact_name" not in data(d)["expert"]["details"]
          and "zz p7 Contact Ann" not in txt and EMAIL_SECRET not in txt and PHONE_SECRET not in txt, f"{s} {txt[:300]}")
    s, d = api("list_experts", {"client_id": X}, who="admin")
    txt = json.dumps(d)
    check(P + "the list holds no contact details", ok(s, d) and EMAIL_SECRET not in txt and PHONE_SECRET not in txt, f"{s} {txt[:200]}")

    P = "verification: "
    det_id = det["id"]
    s, d = api("set_verification", {"client_id": X, "record_type": "expert_details", "record_id": det_id, "verification_status": "verified", "source_url": "https://source.invalid/ann"}, who="agentX")
    check(P + "an agent cannot verify expert details", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("set_verification", {"client_id": X, "record_type": "expert_details", "record_id": det_id, "verification_status": "verified", "source_url": "https://source.invalid/ann"}, who="fmmX")
    check(P + "an FMM verifies expert details", ok(s, d) and data(d)["record"]["verification_status"] == "verified" and data(d)["record"]["verified_by"] == IDS["fmmX"], f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "short_bio": "Ann builds roofs and decks."}, who="agentX")
    check(P + "an agent changing verified details returns them to needs_review", ok(s, d) and data(d)["details"]["verification_status"] == "needs_review", f"{s} {d}")
    s, d = api("set_verification", {"client_id": X, "record_type": "expert_details", "record_id": det_id, "verification_status": "verified"}, who="admin")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "onboarding_stage": "interviewed", "availability_notes": "Fridays"}, who="fmmX")
    check(P + "a person changing the stage or availability keeps it verified", ok(s, d) and data(d)["details"]["verification_status"] == "verified", f"{s} {d}")
    s, d = api("save_expert_details", {"client_id": X, "entity_id": ANN, "long_bio": "A rewritten story."}, who="fmmX")
    check(P + "a person changing the long bio resets it to needs_review", ok(s, d) and data(d)["details"]["verification_status"] == "needs_review", f"{s} {d}")
    s, d = api("get_record_history", {"client_id": X, "record_type": "expert_details", "record_id": det_id}, who="agentX")
    check(P + "the history of expert details lists the changes and the verification decisions",
          ok(s, d) and len(data(d)["entries"]) >= 6 and len(data(d)["verifications"]) >= 4, f"{s} {str(d)[:300]}")

    P = "credentials: "
    s, d = api("upsert_authority_credential", {"client_id": X, "entity_id": ANN, "credential_name": "zz p7 Master Roofer", "issuer": "zz p7 Board",
                                              "credential_type": "licence", "issued_date": "2020-03-01", "evidence_url": "https://lookup.invalid/mr1"}, who="agentX")
    cred = data(d).get("credential", {})
    check(P + "an agent adds a credential with evidence; needs_review", ok(s, d) and data(d)["created"] and cred["evidence_url"] == "https://lookup.invalid/mr1"
          and cred["verification_status"] == "needs_review", f"{s} {d}")
    s, d = api("upsert_authority_credential", {"client_id": X, "entity_id": ANN, "credential_name": "ZZ P7 MASTER roofer", "issuer": "zz p7 board", "issued_date": "2020-03-01", "credential_status": "active"}, who="fmmX")
    check(P + "the same credential again updates the same row", ok(s, d) and not data(d)["created"] and data(d)["credential"]["id"] == cred["id"] and data(d)["credential"]["credential_status"] == "active", f"{s} {d}")
    s, d = api("upsert_authority_credential", {"client_id": X, "entity_id": ANN, "credential_name": "zz p7 Award", "issuer": "zz p7 Press", "credential_type": "award", "record_key": f"zz-p7-award-{RUN}"}, who="fmmX")
    award = data(d).get("credential", {})
    s, d = api("upsert_authority_credential", {"client_id": X, "entity_id": ANN, "credential_name": "zz p7 Award renamed", "issuer": "zz p7 Press", "credential_type": "award", "record_key": f"zz-p7-award-{RUN}"}, who="fmmX")
    check(P + "the same record_key updates the same credential", ok(s, d) and data(d)["credential"]["id"] == award.get("id") and not data(d)["created"], f"{s} {d}")
    s, d = api("upsert_authority_credential", {"client_id": X, "entity_id": ANN, "credential_name": "zz p7 Bad", "issuer": "zz p7 Board", "verification_status": "verified"}, who="agentX")
    check(P + "an agent cannot store a credential as verified", code(d) == "FORBIDDEN", f"{s} {d}")
    for label, inp in [("a malformed evidence address", {"evidence_url": "no"}), ("an unknown type", {"credential_type": "trophy"}),
                       ("an expiry before the issue date", {"issued_date": "2021-01-01", "expiry_date": "2020-01-01"}), ("an unknown field", {"surprise": True})]:
        s, d = api("upsert_authority_credential", {"client_id": X, "entity_id": ANN, "credential_name": "zz p7 Bad", "issuer": "zz p7 Board", **inp}, who="fmmX")
        check(P + f"{label} is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("update_authority_credential", {"client_id": X, "credential_id": cred["id"], "clear_issued_date": False, "expiry_date": "2030-01-01", "evidence_url": ""}, who="fmmX")
    check(P + "a credential is corrected by id; an empty evidence address clears it", ok(s, d) and data(d)["credential"]["expiry_date"] == "2030-01-01" and data(d)["credential"]["evidence_url"] is None, f"{s} {d}")
    s, d = api("update_authority_credential", {"client_id": X, "credential_id": award["id"], "credential_name": "zz p7 Master Roofer", "issuer": "zz p7 Board", "issued_date": "2020-03-01"}, who="fmmX")
    check(P + "a correction that would duplicate another credential is a conflict", code(d) == "CONFLICT", f"{s} {d}")
    s, d = api("update_authority_credential", {"client_id": X, "credential_id": cred["id"], "credential_name": "x"}, who="fmmY")
    check(P + "an FMM of client Y cannot edit client X's credential", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("update_authority_credential", {"client_id": Y, "credential_id": cred["id"], "credential_name": "x"}, who="fmmY")
    check(P + "nor by passing their own client id", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("set_verification", {"client_id": X, "record_type": "authority_credential", "record_id": cred["id"], "verification_status": "verified"}, who="fmmX")
    check(P + "the existing verification control still works for a credential", ok(s, d) and data(d)["record"]["verification_status"] == "verified", f"{s} {d}")

    P = "memberships: "
    s, d = api("upsert_authority_membership", {"client_id": X, "entity_id": ANN, "organization": "zz p7 Guild", "relationship_type": "board", "membership_status": "active"}, who="agentX")
    mem = data(d).get("membership", {})
    check(P + "an agent adds a membership", ok(s, d) and data(d)["created"] and mem["verification_status"] == "needs_review", f"{s} {d}")
    s, d = api("upsert_authority_membership", {"client_id": X, "entity_id": ANN, "organization": " ZZ P7 guild ", "relationship_type": "board", "membership_status": "lapsed"}, who="fmmX")
    check(P + "the same membership again updates the same row", ok(s, d) and not data(d)["created"] and data(d)["membership"]["id"] == mem["id"], f"{s} {d}")
    s, d = api("upsert_authority_membership", {"client_id": X, "entity_id": ANN, "organization": "zz p7 Guild", "relationship_type": "member"}, who="fmmX")
    mem2 = data(d).get("membership", {})
    s, d = api("update_authority_membership", {"client_id": X, "membership_id": mem2["id"], "relationship_type": "board"}, who="fmmX")
    check(P + "a correction that would duplicate another membership is a conflict", code(d) == "CONFLICT", f"{s} {d}")
    s, d = api("upsert_authority_membership", {"client_id": X, "entity_id": ANN, "organization": "zz p7 Bad", "relationship_type": "cousin"}, who="fmmX")
    check(P + "an unknown relationship is refused", code(d) == "INVALID_INPUT", f"{s} {d}")

    P = "media: "
    s, d = api("upsert_media_feature", {"client_id": X, "publication": "zz p7 Daily", "feature_url": "https://daily.invalid/ann/", "entity_id": ANN, "coverage_type": "expert_quote", "service_ids": [S1]}, who="agentX")
    feat = data(d).get("media_feature", {})
    check(P + "an agent adds expert-quote coverage with a service", ok(s, d) and data(d)["created"] and feat["coverage_type"] == "expert_quote" and data(d)["service_ids"] == [S1], f"{s} {d}")
    s, d = api("upsert_media_feature", {"client_id": X, "publication": "zz p7 Daily", "feature_url": "HTTPS://DAILY.invalid/ann", "entity_id": ANN, "coverage_type": "earned_editorial", "service_ids": [S2]}, who="fmmX")
    check(P + "the same address updates the same feature and replaces its services", ok(s, d) and not data(d)["created"] and data(d)["media_feature"]["id"] == feat["id"] and data(d)["service_ids"] == [S2], f"{s} {d}")
    s, d = api("upsert_media_feature", {"client_id": X, "publication": "zz p7 Sneaky", "feature_url": "https://sneaky.invalid/a", "entity_id": ANN, "service_ids": [SY]}, who="fmmX")
    check(P + "another client's service is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("upsert_media_feature", {"client_id": X, "publication": "zz p7 Bad", "feature_url": "https://bad.invalid/a", "coverage_type": "rumour"}, who="fmmX")
    check(P + "an unknown coverage type is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("update_media_feature", {"client_id": X, "media_feature_id": feat["id"], "clear_entity": True, "published_date": "2026-11-02", "service_ids": []}, who="fmmX")
    check(P + "a feature is corrected by id: the expert cleared, the date set, the services emptied",
          ok(s, d) and data(d)["media_feature"]["entity_id"] is None and data(d)["media_feature"]["published_date"] == "2026-11-02" and data(d)["service_ids"] == [], f"{s} {d}")
    s, d = api("update_media_feature", {"client_id": X, "media_feature_id": feat["id"], "entity_id": ANN}, who="agentX")
    check(P + "an agent can move a feature to an expert", ok(s, d) and data(d)["media_feature"]["entity_id"] == ANN, f"{s} {d}")
    s, d = api("update_media_feature", {"client_id": X, "media_feature_id": feat["id"], "publication": "x"}, who="agentY")
    check(P + "an agent of client Y cannot edit it", code(d) == "FORBIDDEN", f"{s} {d}")

    P = "services: "
    s, d = api("set_expert_services", {"client_id": X, "entity_id": ANN, "service_ids": [S1, S2]}, who="agentX")
    check(P + "an agent sets an expert's services", ok(s, d) and sorted(data(d)["service_ids"]) == sorted([S1, S2]), f"{s} {d}")
    s, d = api("set_expert_services", {"client_id": X, "entity_id": ANN, "service_ids": [S2]}, who="fmmX")
    check(P + "the list becomes exactly what is sent", ok(s, d) and data(d)["service_ids"] == [S2], f"{s} {d}")
    s, d = api("set_expert_services", {"client_id": X, "entity_id": ANN, "service_ids": [SY]}, who="fmmX")
    check(P + "another client's service is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("set_expert_services", {"client_id": X, "entity_id": BIZ, "service_ids": [S1]}, who="fmmX")
    check(P + "a business entity is refused", code(d) == "INVALID_INPUT", f"{s} {d}")

    P = "permissions: "
    s, d = api("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "name_and_likeness"}, who="agentX")
    check(P + "an agent cannot record a permission", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "name_and_likeness"}, who="clientuser")
    check(P + "a client user cannot record a permission", not ok(s, d), f"{s} {d}")
    s, d = api("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "name_and_likeness", "evidence_type": "signed_form",
                                           "scope_note": "Website and articles", "evidence_url": "https://forms.invalid/ann"}, who="fmmX")
    p1 = data(d).get("permission", {})
    check(P + "an FMM records a permission: granted, in force, recorded by them", ok(s, d) and data(d)["created"] and p1["status"] == "granted" and p1["is_active"] is True and p1["recorded_by"] == IDS["fmmX"], f"{s} {d}")
    s, d = api("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "name_and_likeness", "expires_on": "2099-01-01"}, who="admin")
    check(P + "recording it again renews the one grant instead of adding another", ok(s, d) and not data(d)["created"] and data(d)["permission"]["id"] == p1["id"]
          and data(d)["permission"]["expires_on"] == "2099-01-01" and data(d)["permission"]["scope_note"] == "Website and articles", f"{s} {d}")
    s, d = api("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "headshot_use", "granted_on": "2025-01-01", "expires_on": "2025-06-01"}, who="fmmX")
    p2 = data(d).get("permission", {})
    check(P + "a grant past its end date is stored as granted but reads as expired", ok(s, d) and p2["status"] == "granted" and p2["is_active"] is False and p2["is_expired"] is True, f"{s} {d}")
    s, d = api("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "topics_off_limits"}, who="fmmX")
    check(P + "topics off limits needs a scope note", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "headshot_use", "granted_on": "2099-01-01"}, who="fmmX")
    check(P + "a permission cannot start in the future", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "mind_reading"}, who="fmmX")
    check(P + "an unknown permission type is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "headshot_use", "granted_on": "2025-05-01", "expires_on": "2025-04-01"}, who="fmmX")
    check(P + "an end date before the start is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("record_expert_permission", {"client_id": X, "entity_id": BIZ, "permission_type": "headshot_use"}, who="fmmX")
    check(P + "a permission for the business entity is refused", code(d) == "INVALID_INPUT", f"{s} {d}")
    s, d = api("revoke_expert_permission", {"client_id": X, "permission_id": p1["id"]}, who="agentX")
    check(P + "an agent cannot revoke a permission", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("revoke_expert_permission", {"client_id": X, "permission_id": p1["id"], "reason": "Ann asked us to stop"}, who="fmmY")
    check(P + "an FMM of client Y cannot revoke client X's permission", code(d) == "FORBIDDEN", f"{s} {d}")
    s, d = api("revoke_expert_permission", {"client_id": X, "permission_id": p1["id"], "reason": "Ann asked us to stop"}, who="fmmX")
    check(P + "an FMM revokes it; who, when and why are recorded", ok(s, d) and data(d)["permission"]["status"] == "revoked" and data(d)["permission"]["revoked_by"] == IDS["fmmX"]
          and data(d)["permission"]["revoked_reason"] == "Ann asked us to stop" and data(d)["permission"]["is_active"] is False, f"{s} {d}")
    s, d = api("revoke_expert_permission", {"client_id": X, "permission_id": p1["id"]}, who="fmmX")
    check(P + "revoking twice changes nothing", ok(s, d) and data(d)["already_revoked"] is True, f"{s} {d}")
    s, d = api("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "name_and_likeness", "evidence_type": "email"}, who="fmmX")
    check(P + "after a revocation it can be granted again as a new record", ok(s, d) and data(d)["created"] and data(d)["permission"]["id"] != p1["id"], f"{s} {d}")
    s, d = api("get_record_history", {"client_id": X, "record_type": "expert_permission", "record_id": p1["id"]}, who="fmmX")
    check(P + "the history of a permission is readable", ok(s, d) and len(data(d)["entries"]) >= 3, f"{s} {str(d)[:300]}")

    P = "reads: "
    s, d = api("get_expert", {"client_id": X, "entity_id": ANN}, who="agentX")
    ex = data(d).get("expert", {})
    c = ex.get("counts", {})
    check(P + "get_expert counts credentials, memberships, permissions (in force and total), services and media features",
          ok(s, d) and c.get("credentials") == 2 and c.get("memberships") == 2 and c.get("permissions") == 3 and c.get("permissions_active") == 1
          and c.get("services") == 1 and c.get("media_features") == 1, f"{s} {c}")
    check(P + "get_expert says which permissions are in force, expired and revoked",
          {p["permission_type"] + ":" + p["status"]: (p["is_active"], p["is_expired"]) for p in ex.get("permissions", [])}.get("headshot_use:granted") == (False, True)
          and sum(1 for p in ex.get("permissions", []) if p["status"] == "revoked") == 1, str(ex.get("permissions"))[:300])
    s, d = api("list_experts", {"client_id": X}, who="fmmX")
    ann = next((e for e in data(d).get("experts", []) if e["name"] == "zz p7 Ann"), {})
    check(P + "list_experts shows stage, counts and verification for each expert", ok(s, d) and ann.get("onboarding_stage") == "interviewed" and ann.get("has_details") is True
          and ann.get("counts", {}).get("permissions_active") == 1 and ann.get("details_verification_status") == "needs_review", f"{s} {ann}")
    bob = next((e for e in data(d).get("experts", []) if e["name"] == "zz p7 Bob"), {})
    check(P + "an expert with no details reads has_details false", bob.get("has_details") is False and bob.get("onboarding_stage") is None, str(bob))
    s, d = api("get_authority_map", {"client_id": X}, who="agentX")
    check(P + "the existing authority map read still works", ok(s, d), f"{s} {str(d)[:200]}")
    s, d = api("upsert_authority_profile", {"client_id": X, "entity_id": ANN, "platform_name": "zz p7 Author page", "profile_url": "https://author.invalid/ann", "profile_type": "author_bio"}, who="fmmX")
    check(P + "the existing profile operation accepts the new profile types", ok(s, d) and data(d)["profile"]["profile_type"] == "author_bio", f"{s} {d}")
    s, d = api("upsert_authority_profile", {"client_id": X, "entity_id": ANN, "platform_name": "zz p7 Junk", "profile_url": "https://junk.invalid/ann", "profile_type": "junk"}, who="fmmX")
    check(P + "and still refuses junk", code(d) == "INVALID_INPUT", f"{s} {d}")

    P = "database: "
    s, d = http("/rest/v1/authority_expert_details?select=id,client_id", None, tok["fmmX"], "GET")
    check(P + "an FMM reads only their own client's expert details through the data API", s == 200 and len(d) == 1 and all(r["client_id"] == X for r in d), f"{s} {str(d)[:200]}")
    s, d = http("/rest/v1/expert_permissions?select=id,client_id", None, tok["agentX"], "GET")
    check(P + "an agent reads its client's permissions (and only those)", s == 200 and len(d) == 3 and all(r["client_id"] == X for r in d), f"{s} {str(d)[:200]}")
    for table in ("authority_expert_details", "expert_permissions", "authority_expert_services"):
        s, d = http(f"/rest/v1/{table}?select=client_id", None, tok["clientuser"], "GET")
        check(P + f"a client user reads no rows of {table}", s == 200 and d == [], f"{s} {d}")
        s, d = http(f"/rest/v1/{table}?select=client_id", None, tok["agentY"], "GET")
        check(P + f"an agent of another client reads none of {table} for client X", s == 200 and all(r["client_id"] != X for r in d), f"{s} {str(d)[:200]}")
    s, d = http("/rest/v1/expert_permissions?select=id", None, None, "GET")
    check(P + "anonymous access is refused", s in (401, 403), f"{s} {d}")
    s, d = http(f"/rest/v1/expert_permissions?client_id=eq.{X}", {"status": "granted"}, tok["admin"], "PATCH")
    check(P + "a permission cannot be changed through the data API, even by an admin", s in (401, 403), f"{s} {d}")
    s, d = http(f"/rest/v1/authority_expert_details?client_id=eq.{X}", None, tok["admin"], "DELETE")
    check(P + "details cannot be deleted through the data API", s in (401, 403), f"{s} {d}")
    s, d = http("/rest/v1/rpc/fulfillment_record_expert_permission", {"_client_id": X, "_entity_id": BOB, "_permission_type": "headshot_use"}, tok["agentX"])
    check(P + "the database itself refuses an agent recording a permission (called directly)", s >= 400 and "FORBIDDEN" in json.dumps(d), f"{s} {str(d)[:200]}")
    s, d = http("/rest/v1/rpc/fulfillment_record_expert_permission", {"_client_id": X, "_entity_id": BOB, "_permission_type": "headshot_use"}, None)
    check(P + "an anonymous call to the function is refused", s in (401, 403), f"{s} {d}")
    s, d = http("/rest/v1/rpc/ff_patch_url", {"_new": "https://x.invalid", "_old": None, "_what": "x"}, tok["admin"])
    check(P + "the internal helper functions are not callable", s in (401, 403, 404), f"{s}")
    s, d = http("/rest/v1/rpc/fulfillment_expert_has_permission", {"_client_id": X, "_entity_id": ANN, "_permission_type": "name_and_likeness"}, tok["agentX"])
    check(P + "has_permission answers for an agent of the client", s == 200 and d is True, f"{s} {d}")
    s, d = http("/rest/v1/rpc/fulfillment_expert_has_permission", {"_client_id": X, "_entity_id": ANN, "_permission_type": "name_and_likeness"}, tok["agentY"])
    check(P + "and answers false for an agent of another client", s == 200 and d is False, f"{s} {d}")

    P = "mcp: "
    s, d = mcp("tools/list", {}, "agentX")
    tools = {t["name"]: t for t in d.get("result", {}).get("tools", [])} if s == 200 and isinstance(d, dict) else {}
    wanted = {"list_experts", "get_expert", "save_expert_details", "upsert_authority_credential", "update_authority_credential", "upsert_authority_membership",
              "update_authority_membership", "upsert_media_feature", "update_media_feature", "set_expert_services"}
    check(P + "the ten expert tools are offered", wanted <= set(tools), sorted(wanted - set(tools)))
    check(P + "recording and revoking a permission are not offered as tools", "record_expert_permission" not in tools and "revoke_expert_permission" not in tools, [n for n in tools if "permission" in n])
    check(P + "the two reads are read-only; no write tool is destructive",
          tools.get("list_experts", {}).get("annotations", {}).get("readOnlyHint") is True and tools.get("get_expert", {}).get("annotations", {}).get("readOnlyHint") is True
          and all(not tools[n]["annotations"]["destructiveHint"] for n in wanted if n in tools), "")
    check(P + "every expert tool refuses unknown fields in its schema", all(tools[n]["inputSchema"].get("additionalProperties") is False for n in wanted if n in tools), "")
    s, d, sc, err = tool("get_expert", {"client_id": X, "entity_id": ANN}, "agentX")
    check(P + "an agent reads an expert through MCP", s == 200 and not err and (sc or {}).get("expert", {}).get("entity", {}).get("name") == "zz p7 Ann", f"{s} {str(d)[:300]}")
    s, d, sc, err = tool("save_expert_details", {"client_id": X, "entity_id": BOB, "short_bio": "Bob does decks."}, "agentX")
    check(P + "an agent saves details through MCP; needs_review", s == 200 and not err and (sc or {}).get("details", {}).get("verification_status") == "needs_review", f"{s} {str(d)[:300]}")
    s, d, sc, err = tool("set_expert_services", {"client_id": X, "entity_id": BOB, "service_ids": [S1]}, "agentX")
    check(P + "an agent sets services through MCP", s == 200 and not err and (sc or {}).get("service_ids") == [S1], f"{s} {str(d)[:300]}")
    s, d, sc, err = tool("upsert_authority_credential", {"client_id": X, "entity_id": BOB, "credential_name": "zz p7 Deck Card", "issuer": "zz p7 Council", "verification_status": "verified"}, "agentX")
    check(P + "an agent cannot store a credential as verified through MCP", bool(err) or s != 200, f"{s} {str(d)[:300]}")
    s, d, sc, err = tool("get_expert", {"client_id": Y, "entity_id": BEA}, "agentX")
    check(P + "MCP refuses another client's expert", bool(err) or s != 200, f"{s} {str(d)[:300]}")
    s, d, sc, err = tool("record_expert_permission", {"client_id": X, "entity_id": ANN, "permission_type": "headshot_use"}, "agentX")
    check(P + "calling a people-only operation as a tool is refused", bool(err) or s != 200 or "error" in (d or {}), f"{s} {str(d)[:200]}")
    s, d, sc, err = tool("list_experts", {"client_id": Z}, "agentX")
    check(P + "MCP refuses a client whose Authority module is paused", bool(err) or s != 200, f"{s} {str(d)[:300]}")


if __name__ == "__main__":
    main()
