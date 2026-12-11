"""Phase 9 (expert photos) HTTP tests against Dev: the public `expert-portal` Edge Function (image actions),
real uploads through signed URLs to the private `expert-media` bucket, and the staff and agent side in
`fulfillment-api` and `fulfillment-mcp`. Synthetic accounts and data only.

Usage: python api_tests.py
Environment: FF_MAIN_ENV = path of the .env file that holds SUPABASE_ACCESS_TOKEN (read, used, never printed).
FF_OUT = folder for api-results.json (default: this folder).

The run creates its own synthetic people, clients and experts in Dev through the Management API, signs the
experts in with random passwords kept in memory only, runs the checks over HTTP, and removes everything it
created: rows (clients cascade), people, audit rows AND the stored files. The service-role key is read through the
Management API only to delete test files and to read an object back; it is never printed. Names start with "zz p9".
The public function is called WITHOUT any Supabase key, as the real page does.
"""
import json, os, re, secrets, struct, sys, time, urllib.request, urllib.error, zlib, base64, uuid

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
ANON, SERVICE = KEYS["anon"], KEYS["service_role"]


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


# ------------------------------------------------------------------ test files, built locally
def png(size=8):
    def chunk(t, b): return struct.pack(">I", len(b)) + t + b + struct.pack(">I", zlib.crc32(t + b) & 0xffffffff)
    raw = b"".join(b"\x00" + bytes([(x * 30) % 256, 90, 160]) * size for x in range(size))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


JPEG = base64.b64decode("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=")
WEBP = base64.b64decode("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==")
FAKE = b"hello, this is not an image at all"
SVG = b'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><script>alert(1)</script></svg>'


IDS = {
    "X": "6f900000-0000-4000-8000-0000000000a1", "Y": "6f900000-0000-4000-8000-0000000000a2",
    "admin": "6f900000-0000-4000-8000-000000000001", "fmmX": "6f900000-0000-4000-8000-000000000002",
    "fmmY": "6f900000-0000-4000-8000-000000000003", "agentX": "6f900000-0000-4000-8000-000000000005",
    "annX": "6f900000-0000-4000-8000-0000000000b2", "bobX": "6f900000-0000-4000-8000-0000000000b3", "beaY": "6f900000-0000-4000-8000-0000000000b4",
}
ROLE = {"admin": "admin", "fmmX": "fmm", "fmmY": "fmm", "agentX": "client"}
EMAIL = {w: f"zz-p9-{w.lower()}@fulfillment-test.invalid" for w in ROLE}
PW = {w: "Zz!" + secrets.token_urlsafe(18) for w in ROLE}
X, Y = IDS["X"], IDS["Y"]
ANN, BOB, BEA = IDS["annX"], IDS["bobX"], IDS["beaY"]
CLIENT_IDS = f"'{X}', '{Y}'"


def setup():
    cleanup(quiet=True)
    sql(f"""
      INSERT INTO public.clients (id, name, website_url) VALUES
        ('{X}', 'zz p9 client X', 'https://zz-p9x.invalid'), ('{Y}', 'zz p9 client Y', 'https://zz-p9y.invalid');
      INSERT INTO public.client_fulfillment_modules (client_id, module_key, state) VALUES ('{X}', 'authority', 'active'), ('{Y}', 'authority', 'active');
      INSERT INTO public.authority_entities (id, client_id, entity_type, name, is_primary) VALUES
        ('{ANN}', '{X}', 'expert', 'zz p9 Ann', false), ('{BOB}', '{X}', 'expert', 'zz p9 Bob', false), ('{BEA}', '{Y}', 'expert', 'zz p9 Bea', false);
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
      INSERT INTO public.fulfillment_agents (user_id, agent_key, label) VALUES ('{IDS['agentX']}', 'zz-p9-agent-x', 'p9 agent X');
      INSERT INTO public.fulfillment_agent_clients (agent_user_id, client_id) VALUES ('{IDS['agentX']}', '{X}');
    """)


def storage_delete(paths):
    paths = list(paths)
    for i in range(0, len(paths), 50):
        http(f"/storage/v1/object/expert-media", {"prefixes": paths[i:i + 50]}, SERVICE, method="DELETE", key=False)


def cleanup(quiet=False):
    ids = ",".join(f"'{v}'" for k, v in IDS.items() if k in ROLE)
    # Stored files first (they are not removed by deleting rows), then the rows.
    try:
        paths = [r["name"] for r in sql(f"select name from storage.objects where bucket_id = 'expert-media' and (name like '{X}/%' or name like '{Y}/%')")]
        storage_delete(paths)
    except Exception as e:
        print("storage cleanup problem:", repr(e)[:200])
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
          (select count(*) from public.authority_expert_images where client_id in ({CLIENT_IDS})) i,
          (select count(*) from storage.objects where bucket_id = 'expert-media' and (name like '{X}/%' or name like '{Y}/%')) o,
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


ALL_TEXT = []   # every response body seen by the public function, scanned at the end
def portal(action, fields=None, token=None, session=None, extra=None, raw=None):
    h = dict(extra or {})
    if session: h["x-expert-session"] = session
    body = raw if raw is not None else {"action": action, **(fields or {})}
    s, d, txt, hdr = http("/functions/v1/expert-portal", body, token, headers=h, key=False)
    ALL_TEXT.append(txt)
    return s, d, txt, hdr


def fetch_bytes(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.status, r.read(), r.headers.get("Content-Type", "")


def put_file(upload_url, content, ctype, multipart=False):
    """The browser's upload: PUT to the one-time signed URL (no Supabase key)."""
    if multipart:
        b = "----zzp9" + secrets.token_hex(8)
        body = (f"--{b}\r\nContent-Disposition: form-data; name=\"cacheControl\"\r\n\r\n3600\r\n--{b}\r\nContent-Disposition: form-data; name=\"\"; filename=\"f\"\r\nContent-Type: {ctype}\r\n\r\n").encode() + content + f"\r\n--{b}--\r\n".encode()
        return http("", body, method="PUT", headers={"Content-Type": f"multipart/form-data; boundary={b}"}, key=False, url=upload_url)
    return http("", content, method="PUT", headers={"Content-Type": ctype}, key=False, url=upload_url)


def sign_in(entity, entity_label):
    row = sql(f"select token, setup_code from public.expert_portal_links where entity_id = '{entity}' and status = 'active'")[0]
    pw = "correct horse battery " + secrets.token_hex(4)
    s, d, _, _ = portal("set_password", {"setup_code": row["setup_code"], "password": pw}, token=row["token"])
    assert s == 200, f"set password failed for {entity_label}: {s}"
    return row["token"], d["session"], pw, row["setup_code"]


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
        results.append({"check": "cleanup: no synthetic client, person, expert, link, image row, stored file or audit row left, and the flag is back on",
                        "pass": left["c"] == 0 and left["u"] == 0 and left["a"] == 0 and left["l"] == 0 and left["i"] == 0 and left["o"] == 0 and left["flag"] is True})
        passed = sum(1 for r in results if r["pass"])
        with open(os.path.join(OUT, "api-results.json"), "w", encoding="utf-8") as f:
            json.dump({"run": RUN, "environment": "Dev (" + REF + ")", "passed": passed, "failed": len(results) - passed, "checks": results}, f, indent=1)
        print(f"\n{passed} of {len(results)} checks passed")
        sys.exit(0 if passed == len(results) else 1)


def strip_urls(o):
    """The signed URLs are the one place a path may appear. Remove them before looking for anything else."""
    if isinstance(o, dict): return {k: strip_urls(v) for k, v in o.items() if k not in ("url", "upload_url")}
    if isinstance(o, list): return [strip_urls(v) for v in o]
    return o


def upload(tokA, sesA, content, declared_mime, kind, size=None, put_ctype=None, caption=None):
    """begin + PUT + confirm. Returns (begin response, put status, confirm response)."""
    bs, bd, btxt, _ = portal("begin_image_upload", {"mime_type": declared_mime, "size_bytes": size or len(content), "image_kind": kind}, tokA, sesA)
    if bs != 200: return (bs, bd, btxt), None, None
    ps, pd, ptxt, _ = put_file(bd["upload_url"], content, put_ctype or declared_mime)
    cs, cd, ctxt, _ = portal("confirm_image_upload", {"image_id": bd["image_id"], "width": 8, "height": 8}, tokA, sesA)
    return (bs, bd, btxt), (ps, ptxt), (cs, cd, ctxt)


def object_exists(path):
    s, _, _, _ = http(f"/storage/v1/object/expert-media/{path}", None, SERVICE, method="GET", key=False)
    return s == 200


def row_path(image_id):
    r = sql(f"select storage_path, status, image_kind, verification_status from public.authority_expert_images where id = '{image_id}'")
    return r[0] if r else None


def run():
    NF = {"error": "not_found"}
    tokA, sesA, pwA, setupA = sign_in(ANN, "Ann")
    tokB, sesB, pwB, setupB = sign_in(BOB, "Bob")
    tokC, sesC, pwC, setupC = sign_in(BEA, "Bea")
    held = [tokA, tokB, tokC, setupA, setupB, setupC, pwA, pwB, pwC]
    sessions = [sesA, sesB, sesC]

    # ---------------------------------------------------------------- begin: validation and transport
    P = "begin: "
    s, d, txt, _ = portal("begin_image_upload", {"mime_type": "image/png", "size_bytes": 100, "image_kind": "main"}, tokA, None)
    check(P + "no session is 401 signin_required", s == 401 and d == {"error": "signin_required"}, f"{s} {txt}")
    s, d, txt, _ = portal("begin_image_upload", {"mime_type": "image/png", "size_bytes": 100, "image_kind": "main"}, None, sesA)
    check(P + "no link token is the generic 404", s == 404 and d == NF, f"{s} {txt}")
    s, d, txt, _ = portal("begin_image_upload", {"mime_type": "image/png", "size_bytes": 100, "image_kind": "main"}, tokB, sesA)
    check(P + "Bob's link with Ann's session is 401 (sessions belong to one link)", s == 401, f"{s} {txt}")
    for mime in ("image/gif", "image/svg+xml", "image/heic", "text/html", "application/octet-stream"):
        s, d, txt, _ = portal("begin_image_upload", {"mime_type": mime, "size_bytes": 100, "image_kind": "main"}, tokA, sesA)
        check(P + f"{mime} is refused before anything is created, naming only the field", s == 400 and d.get("error") == "invalid" and d.get("fields") == ["mime_type"], f"{s} {txt}")
    s, d, txt, _ = portal("begin_image_upload", {"mime_type": "image/png", "size_bytes": 10 * 1024 * 1024 + 1, "image_kind": "main"}, tokA, sesA)
    check(P + "a declared size over 10 MB is refused", s == 400 and d.get("fields") == ["size_bytes"], f"{s} {txt}")
    s, d, txt, _ = portal("begin_image_upload", {"mime_type": "image/png", "size_bytes": 100, "image_kind": "main", "bucket": "other"}, tokA, sesA)
    check(P + "an unknown field (a bucket or path of the caller's choosing) is refused by name", s == 400 and "bucket" in (d.get("fields") or []), f"{s} {txt}")
    n = sql(f"select count(*) c from public.authority_expert_images where client_id = '{X}'")[0]["c"]
    check(P + "none of the refusals created a row", n == 0, n)

    # ---------------------------------------------------------------- a real upload through a signed URL
    P = "upload: "
    P1 = png(8)
    (bs, bd, btxt), put, conf = upload(tokA, sesA, P1, "image/png", "main")
    check(P + "begin returns 200 with an image id and a one-time upload URL", bs == 200 and bd.get("ok") and bd.get("image_id") and "upload_url" in bd, f"{bs} {btxt[:200]}")
    check(P + "the answer carries no storage_path and no bucket name outside the URL itself", "storage_path" not in btxt and "expert-media" not in json.dumps(strip_urls(bd)), btxt[:300])
    check(P + "the URL is a signed Storage upload URL for the private bucket", re.match(r"^https://[^/]+/storage/v1/object/upload/sign/expert-media/6f900000-0000-4000-8000-0000000000a1/6f900000-0000-4000-8000-0000000000b2/[0-9a-f-]{36}\.png\?token=", bd["upload_url"]) is not None, bd["upload_url"][:140])
    ps, ptxt = put
    if ps >= 400:   # fall back to the browser's multipart form, as storage-js sends it
        ps, _, ptxt, _ = put_file(bd["upload_url"], P1, "image/png", multipart=True)
    check(P + "the file is accepted by Storage at the signed URL (no key sent)", ps in (200, 201), f"{ps} {ptxt[:200]}")
    cs, cd, ctxt = conf if ps == put[0] else portal("confirm_image_upload", {"image_id": bd["image_id"], "width": 8, "height": 8}, tokA, sesA)
    if cs != 200:
        cs, cd, ctxt, _ = portal("confirm_image_upload", {"image_id": bd["image_id"], "width": 8, "height": 8}, tokA, sesA)
    imgs = ((cd or {}).get("profile") or {}).get("images") or []
    check(P + "confirm activates the image: it is the main photo with a signed read URL and an expiry", cs == 200 and len(imgs) == 1 and imgs[0]["kind"] == "main" and imgs[0].get("url", "").startswith("https://") and imgs[0].get("url_expires_at"), f"{cs} {ctxt[:300]}")
    check(P + "the image entry has id, kind, caption, alt text, review label, size and url, and no path, bucket or status", set(imgs[0]) == {"id", "kind", "caption", "alt_text", "width", "height", "review", "url", "url_expires_at"} and imgs[0]["review"] == "awaiting_review", imgs[0].keys() if imgs else ctxt)
    check(P + "the confirm answer does not include the storage path or bucket name outside the signed URL", "storage_path" not in ctxt and "expert-media" not in json.dumps(strip_urls(cd)), ctxt[:300])
    rs, rbytes, rct = fetch_bytes(imgs[0]["url"])
    check(P + "the signed read URL works (no key) and returns exactly the bytes that were uploaded", rs == 200 and rbytes == P1 and rct.startswith("image/png"), f"{rs} {rct} {len(rbytes)}")
    id_main1 = imgs[0]["id"]
    row = row_path(id_main1)
    check(P + "the database row is active, main, self_reported, and the path is client/expert/uuid.png", row and row["status"] == "active" and row["image_kind"] == "main" and row["verification_status"] == "self_reported" and re.match(rf"^{X}/{ANN}/[0-9a-f-]{{36}}\.png$", row["storage_path"]), row)
    ps2, _, ptxt2, _ = put_file(bd["upload_url"], P1, "image/png")
    check(P + "the signed upload URL is one-time: a second upload to it is refused", ps2 >= 400, f"{ps2} {ptxt2[:100]}")

    # ---------------------------------------------------------------- files that must be refused, and their objects deleted
    P = "validation: "
    (bs, bd, _), put, conf = upload(tokA, sesA, FAKE, "image/png", "additional")
    cs, cd, ctxt = conf
    path = row_path(bd["image_id"])["storage_path"]
    check(P + "text claiming to be a PNG: the upload is stored but confirm refuses it (400, field 'file')", put[0] in (200, 201) and cs == 400 and cd.get("fields") == ["file"], f"{put} {cs} {ctxt}")
    check(P + "...and the stored object is deleted and the row is removed", not object_exists(path) and row_path(bd["image_id"])["status"] == "removed", row_path(bd["image_id"]))
    (bs, bd, _), put, conf = upload(tokA, sesA, JPEG, "image/png", "additional")
    path = row_path(bd["image_id"])["storage_path"]
    check(P + "a real JPEG declared as PNG is refused (the first bytes decide, not the declared type) and deleted", conf[0] == 400 and not object_exists(path), f"{conf[0]}")
    (bs, bd, _), put, conf = upload(tokA, sesA, SVG, "image/png", "additional")
    path = row_path(bd["image_id"])["storage_path"]
    check(P + "an SVG with a script, uploaded as image/png, is refused and deleted", conf[0] == 400 and not object_exists(path), f"{conf[0]}")
    (bs, bd, _), put, conf = upload(tokA, sesA, P1, "image/png", "additional", put_ctype="image/gif")
    path = row_path(bd["image_id"])["storage_path"]
    check(P + "Storage itself refuses a content type outside the bucket's list, and confirm cannot activate it", put[0] >= 400 and conf[0] == 400 and not object_exists(path), f"{put[0]} {conf[0]}")
    big = b"\x89PNG\r\n\x1a\n" + b"\x00" * (10 * 1024 * 1024 + 4096)
    (bs, bd, _), put, conf = upload(tokA, sesA, big, "image/png", "additional", size=1000)
    path = row_path(bd["image_id"])["storage_path"]
    check(P + "a file over 10 MB (declared small) is refused by Storage and cannot be confirmed", put[0] >= 400 and conf[0] == 400 and not object_exists(path), f"{put[0]} {conf[0]}")
    s, d, txt, _ = portal("confirm_image_upload", {"image_id": str(uuid.uuid4())}, tokA, sesA)
    check(P + "confirming an image id that does not exist is the generic 404", s == 404 and d == NF, f"{s} {txt}")
    s, d, txt, _ = portal("confirm_image_upload", {"image_id": id_main1}, tokA, sesA)
    check(P + "confirming an already active image is the generic 404", s == 404 and d == NF, f"{s} {txt}")

    # ---------------------------------------------------------------- more images, one main, edit, make main
    P = "gallery: "
    (bs, bd2, _), put, conf = upload(tokA, sesA, JPEG, "image/jpeg", "additional")
    id_jpg = bd2["image_id"]
    check(P + "a JPEG is accepted as an additional photo", conf[0] == 200 and len(conf[1]["profile"]["images"]) == 2, conf[2][:200])
    (bs, bd3, _), put, conf = upload(tokA, sesA, WEBP, "image/webp", "additional")
    id_webp = bd3["image_id"]
    check(P + "a WebP is accepted as an additional photo", conf[0] == 200 and len(conf[1]["profile"]["images"]) == 3, conf[2][:200])
    (bs, bd4, _), put, conf = upload(tokA, sesA, png(9), "image/png", "main")
    id_main2 = bd4["image_id"]
    imgs = conf[1]["profile"]["images"]
    check(P + "a new main photo replaces the old one: exactly one main, listed first, the old one is now additional", conf[0] == 200 and sum(1 for i in imgs if i["kind"] == "main") == 1 and imgs[0]["id"] == id_main2 and next(i for i in imgs if i["id"] == id_main1)["kind"] == "additional", conf[2][:300])
    s, d, txt, _ = portal("update_image", {"image_id": id_jpg, "caption": "On the roof", "alt_text": "A roofer at work"}, tokA, sesA)
    e = next((i for i in (d or {}).get("profile", {}).get("images", []) if i["id"] == id_jpg), {})
    check(P + "caption and alt text are saved", s == 200 and e.get("caption") == "On the roof" and e.get("alt_text") == "A roofer at work", f"{s} {txt[:200]}")
    s, d, txt, _ = portal("update_image", {"image_id": id_jpg, "caption": "x" * 301}, tokA, sesA)
    check(P + "a caption over 300 characters is refused by name", s == 400 and d.get("fields") in (["caption"],), f"{s} {txt}")
    s, d, txt, _ = portal("update_image", {"image_id": id_jpg, "make_main": True}, tokA, sesA)
    imgs = (d or {}).get("profile", {}).get("images", [])
    check(P + "make main swaps the main photo and keeps exactly one", s == 200 and imgs[0]["id"] == id_jpg and sum(1 for i in imgs if i["kind"] == "main") == 1, f"{s} {txt[:200]}")
    s, d, txt, _ = portal("update_image", {"image_id": id_jpg, "caption": "x"}, tokA, None)
    check(P + "editing needs a session", s == 401, f"{s} {txt}")
    s, d, txt, _ = portal("update_image", {"image_id": id_jpg, "colour": "red"}, tokA, sesA)
    check(P + "an unknown field is refused", s == 400 and "colour" in d.get("fields", []), f"{s} {txt}")

    # ---------------------------------------------------------------- another expert, another client
    P = "isolation: "
    for who, (t, ss) in {"Bob (same client)": (tokB, sesB), "Bea (another client)": (tokC, sesC)}.items():
        for action, f in (("update_image", {"caption": "hijack"}), ("remove_image", {}), ("confirm_image_upload", {})):
            s, d, txt, _ = portal(action, {"image_id": id_main1, **f}, t, ss)
            check(P + f"{who} calling {action} with Ann's image id gets the generic 404", s == 404 and d == NF, f"{s} {txt}")
    still = row_path(id_main1)
    check(P + "Ann's image is unchanged after those attempts", still and still["status"] == "active" and object_exists(still["storage_path"]), still)
    s, d, txt, _ = portal("get_profile", token=tokB, session=sesB)
    check(P + "Bob's profile lists none of Ann's images", s == 200 and d["profile"]["images"] == [], txt[:200])
    s, d, txt, _ = portal("get_profile", token=tokA, session=sesA)
    check(P + "Ann's profile lists her 4 active images, each with a signed URL", s == 200 and len(d["profile"]["images"]) == 4 and all(i.get("url") for i in d["profile"]["images"]), txt[:200])

    # ---------------------------------------------------------------- remove
    P = "remove: "
    path_webp = row_path(id_webp)["storage_path"]
    s, d, txt, _ = portal("remove_image", {"image_id": id_webp}, tokA, sesA)
    check(P + "remove succeeds and the image is gone from the page", s == 200 and all(i["id"] != id_webp for i in d["profile"]["images"]) and "storage_path" not in txt, f"{s} {txt[:200]}")
    check(P + "it is a soft delete in the database (status removed) and the stored file is deleted", row_path(id_webp)["status"] == "removed" and not object_exists(path_webp), row_path(id_webp))
    s, d, txt, _ = portal("remove_image", {"image_id": id_webp}, tokA, sesA)
    check(P + "removing it again is the generic 404", s == 404 and d == NF, f"{s} {txt}")
    s, d, txt, _ = portal("remove_image", {"image_id": id_main1}, tokA, None)
    check(P + "removing needs a session", s == 401, f"{s} {txt}")

    # ---------------------------------------------------------------- caps
    P = "caps: "
    sql(f"""insert into public.authority_expert_images (client_id, entity_id, storage_path, image_kind, mime_type, size_bytes, status, uploaded_by_kind, created_at)
            select '{X}', '{BOB}', '{X}/{BOB}/' || gen_random_uuid() || '.jpg', 'additional', 'image/jpeg', 100, 'active', 'admin', now() - interval '3 hours' from generate_series(1, 20)""")
    s, d, txt, _ = portal("begin_image_upload", {"mime_type": "image/jpeg", "size_bytes": 100, "image_kind": "additional"}, tokB, sesB)
    check(P + "with 20 active photos the 21st upload is refused (400, field images)", s == 400 and d.get("fields") == ["images"], f"{s} {txt}")
    sql(f"""insert into public.authority_expert_images (client_id, entity_id, storage_path, image_kind, mime_type, size_bytes, status, uploaded_by_kind, created_at)
            select '{Y}', '{BEA}', '{Y}/{BEA}/' || gen_random_uuid() || '.png', 'additional', 'image/png', 100, 'removed', 'expert', now() - interval '5 minutes' from generate_series(1, 20)""")
    s, d, txt, _ = portal("begin_image_upload", {"mime_type": "image/png", "size_bytes": 100, "image_kind": "additional"}, tokC, sesC)
    check(P + "after 20 uploads in an hour the next one is 429 rate_limited", s == 429 and d == {"error": "rate_limited"}, f"{s} {txt}")

    # ---------------------------------------------------------------- staff and agents
    P = "staff: "
    s, d, txt = api("get_expert", {"client_id": X, "entity_id": ANN}, "fmmX")
    imgs = data(d).get("expert", {}).get("images", [])
    check(P + "an FMM of the client sees Ann's 3 images with signed URLs, main first, and no storage path", ok(s, d) and len(imgs) == 3 and imgs[0]["image_kind"] == "main" and all(i.get("url") for i in imgs) and "storage_path" not in txt, f"{s} {txt[:300]}")
    rs, _, _, rh = http("", None, method="GET", key=False, url=imgs[0]["url"])
    check(P + "a staff signed URL works", rs == 200 and rh.get("Content-Type", "").startswith("image/"), rs)
    s, d, txt = api("get_expert", {"client_id": X, "entity_id": ANN}, "agentX")
    aimgs = data(d).get("expert", {}).get("images", [])
    check(P + "an agent sees the same images (metadata, verification fields and signed URL) and no storage path", ok(s, d) and len(aimgs) == 3 and all(i.get("url") and "verification_status" in i for i in aimgs) and "storage_path" not in txt, f"{s} {txt[:300]}")
    s, d, txt = api("list_experts", {"client_id": X}, "agentX")
    ex = {e["name"]: e for e in data(d).get("experts", [])}
    check(P + "list_experts carries only the count of images (no urls)", ok(s, d) and ex["zz p9 Ann"]["counts"]["images"] == 3 and "url" not in txt and "storage_path" not in txt, f"{s} {txt[:300]}")
    s, d, txt = api("get_expert", {"client_id": X, "entity_id": ANN}, "fmmY")
    check(P + "the FMM of another client is refused", code(d) == "FORBIDDEN", f"{s} {txt[:200]}")
    target = imgs[-1]["id"]
    s, d, txt = api("remove_expert_image", {"client_id": X, "image_id": target}, "agentX")
    check(P + "an AGENT is refused remove_expert_image", code(d) == "FORBIDDEN" and row_path(target)["status"] == "active", f"{s} {txt[:200]}")
    s, d, txt = api("set_verification", {"client_id": X, "record_type": "expert_image", "record_id": target, "verification_status": "verified"}, "agentX")
    check(P + "an AGENT cannot verify an image", not ok(s, d) and row_path(target)["verification_status"] != "verified", f"{s} {txt[:200]}")
    s, d, txt = api("set_verification", {"client_id": X, "record_type": "expert_image", "record_id": target, "verification_status": "verified", "note": "Looks right"}, "fmmX")
    check(P + "an FMM of the client verifies the image", ok(s, d) and row_path(target)["verification_status"] == "verified", f"{s} {txt[:200]}")
    s, d, txt = api("get_record_history", {"client_id": X, "record_type": "expert_image", "record_id": target}, "agentX")
    check(P + "the image's history is readable by an agent and shows the expert as the actor", ok(s, d) and '"actor_kind":"expert"' in txt.replace(" ", ""), f"{s} {txt[:200]}")
    s, d, txt, _ = http("/functions/v1/fulfillment-mcp", {"jsonrpc": "2.0", "id": 99, "method": "tools/list", "params": {}}, tok["agentX"])
    check(P + "remove_expert_image is not an MCP tool, while get_expert is", "remove_expert_image" not in txt and "get_expert" in txt, txt[:200])
    s, d, txt = mcp("tools/call", {"name": "get_expert", "arguments": {"client_id": X, "entity_id": ANN}})
    check(P + "an agent reads the photos through the MCP get_expert tool too", s == 200 and "url_expires_at" in txt and "storage_path" not in txt, txt[:200])
    s, d, txt = api("remove_expert_image", {"client_id": X, "image_id": target}, "fmmY")
    check(P + "the FMM of another client cannot remove it", code(d) == "FORBIDDEN" and row_path(target)["status"] == "active", f"{s} {txt[:200]}")
    tpath = row_path(target)["storage_path"]
    s, d, txt = api("remove_expert_image", {"client_id": X, "image_id": target}, "fmmX")
    check(P + "an FMM of the client removes the photo: soft delete in the database and the file is deleted", ok(s, d) and row_path(target)["status"] == "removed" and not object_exists(tpath) and "storage_path" not in txt, f"{s} {txt[:200]}")
    s, d, txt = api("remove_expert_image", {"client_id": X, "image_id": target}, "fmmX")
    check(P + "removing it again is refused (INVALID_INPUT)", code(d) == "INVALID_INPUT", f"{s} {txt[:200]}")
    s, d, txt = api("get_expert", {"client_id": X, "entity_id": ANN}, "admin")
    check(P + "the removed photo no longer appears for staff", ok(s, d) and len(data(d)["expert"]["images"]) == 2, f"{s} {txt[:200]}")

    # ---------------------------------------------------------------- when a link must stop working
    P = "state: "
    sql("update public.feature_flags set enabled = false where key = 'fulfillment_experts'")
    s, d, txt, _ = portal("begin_image_upload", {"mime_type": "image/png", "size_bytes": 100, "image_kind": "additional"}, tokA, sesA)
    check(P + "flag off: begin is the generic 404", s == 404 and d == NF, f"{s} {txt}")
    sql("update public.feature_flags set enabled = true where key = 'fulfillment_experts'")
    sql(f"update public.client_fulfillment_modules set state = 'paused' where client_id = '{X}' and module_key = 'authority'")
    s, d, txt, _ = portal("remove_image", {"image_id": id_main2}, tokA, sesA)
    check(P + "Authority module paused: remove is the generic 404", s == 404 and d == NF, f"{s} {txt}")
    sql(f"update public.client_fulfillment_modules set state = 'active' where client_id = '{X}' and module_key = 'authority'")
    s, d, txt, _ = portal("get_profile", token=tokA, session=sesA)
    check(P + "everything restored: the page works and the images are still there", s == 200 and len(d["profile"]["images"]) == 2, f"{s} {txt[:100]}")

    # ---------------------------------------------------------------- headers and secrecy
    P = "secrecy: "
    s, d, txt, hdr = portal("get_profile", token=tokA, session=sesA)
    check(P + "responses with images are still Cache-Control no-store", "no-store" in hdr.get("Cache-Control", ""), hdr)
    leaked = [i for i, sct in enumerate(held) if sct and any(sct in t for t in ALL_TEXT)]
    check(P + "no public response contained a link token, setup code or password", leaked == [], leaked)
    stray = [i for i, sct in enumerate(sessions) if sct and any(sct in t and '"session"' not in t for t in ALL_TEXT)]
    check(P + "a session token appears only in the response that issued it", stray == [], stray)
    pathy = []
    for t in ALL_TEXT:
        try: j = json.loads(t)
        except Exception: continue
        flat = json.dumps(strip_urls(j))
        if "storage_path" in flat or "expert-media" in flat or re.search(r"[0-9a-f]{8}-[0-9a-f-]{27}/[0-9a-f]{8}-[0-9a-f-]{27}/", flat): pathy.append(flat[:80])
    check(P + "no public response shows a storage path or the bucket name outside a signed URL", pathy == [], pathy[:2])
    esc = "|".join(x.replace("'", "''") for x in held + sessions if x)
    hits = sql(f"select count(*) c from fulfillment_audit_log a where a.client_id in ({CLIENT_IDS}) and (coalesce(a.before::text,'') || coalesce(a.after::text,'')) ~ '({esc})'")[0]["c"]
    check(P + "no secret appears in the audit log", hits == 0, hits)
    rows = sql(f"select actor_kind, count(*) c from fulfillment_audit_log where client_id in ({CLIENT_IDS}) and table_name = 'authority_expert_images' group by 1")
    kinds = {r["actor_kind"] for r in rows}
    check(P + "image changes are audited with actor kinds expert and fmm", {"expert", "fmm"} <= kinds, kinds)


if __name__ == "__main__":
    main()
