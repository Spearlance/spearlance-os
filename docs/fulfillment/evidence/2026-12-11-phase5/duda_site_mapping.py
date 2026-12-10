import csv, re, sys
from urllib.parse import urlparse
duda = """222a9c2e www.nationalsigningservices.net
8bc4a0d7 www.mpcengineers.com
67188304 www.soleaaesthetics.com
aa207fb7 www.horsepowerus.com
7df4857a www.brookhavenlp.com
7d85d179 www.ppt4vip.com
5517e1f7 www.marcuscondolaw.com
18c07821 www.morsportsgroup.com
bacb352f www.trophyexcavations.com
53a37844 www.myhomevineyard.com
fa8ffd18 www.trophyelectricllc.com
1ab0e333 www.invictusnorthwestgroup.com
991d3a39 www.perrymgmt.com
0b1870c8 www.invictussnowfighters.com
c06da799 www.corewellnesscollective.net
f2eef22e www.empireworks.com
7a58f29d www.tellmystory.org
22c5b98e hub.empireworks.com
8fc8cfa4 www.baystatebuilder.com
0bc38c81 www.mor-pavingandgrading.com
c19d8483 www.ppt4kids.com
029532b9 www.ppt4ed.org
7738b9cd www.jnabuildsinc.com
134b2cb1 www.ohanlonconstruction.us
ded8dd84 www.arkhamtechnology.com
f682e8d7 www.perennialempire.com
7676c9f3 www.cleremodelingco.com
4645f66f www.luxedesignsde.com
be0e9cc5 www.comfortadu.com
1b3968dd www.gamegen.com
1721648e www.sunshinestatepro.net
f27d7f01 www.nationalservicesgroup.com
0df9deb8 www.salemmh.com
1383dbad www.theestateatoakhollow.com
1cb2185f www.kathleenthompson.net
2b278a3f www.gajraj-acq.com
44f67189 www.becuriouskids.com
9190ed84 www.kassthetics.com
e8531a5e www.spearlance.com
c8b097ad www.oliveirapaintingcarpentry.co
e1316b41 www.trevieresearch.com
03b5aabc www.garretthandley.com"""
# (name, domain, website_url, site_id, subscription_status) from the production clients table, read-only, 2026-12-10
clients = [l.split("|") for l in """ABC Company||http://abccompanywebsite.com/|c060ee07|active
Arkham Technology|||ded8dd84|active
Baystate Group Builders|||8fc8cfa4|active
CLE Remodeling||https://www.cleremodelingco.com/|7676c9f3|active
Creekmore Marketing||https://www.creekmoremarketing.com/||active
Dwyer Property Investment||https://www.dwyerpropertyinvestments.com.au/||active
Ed Wilkinson||||active
EmpireWorks|empireworks.com|https://www.empireworks.com/|f2eef22e|active
Fairs.com||||active
Game Gen||https://www.gamegen.com|1b3968dd|active
Grounded Columbus|groundedcolumbus.com|https://www.groundedcolumbus.com/|de894b52|active
Indispensable Marketing||||active
Invictus Northwest Group|||1ab0e333|active
Invictus Snowfighters||https://www.invictusnorthwestgroup.com/|0b1870c8|active
JNA Builds||https://www.jnabuildsinc.com/|7738b9cd|active
Kassthetics Studio||https://www.kassthetics.com/|9190ed84|active
Luxe Designs||https://www.luxedesignsde.com/|4645f66f|trialing
Lyon Brand||||active
Marcus Condo Law|||5517e1f7|trialing
Mor Sports Group|morsportsgroup.com|https://www.morsportsgroup.com/|18c07821|active
Mor-Paving & Grading||https://www.mor-pavingandgrading.com/|0bc38c81|active
MPC Engineering|||8bc4a0d7|active
MyHomeVineyard.com||https://www.myhomevineyard.com|53a37844|trialing
National Signing Services||https://www.nationalsigningservices.net/|222a9c2e|trialing
Neologic||||active
O'Hanlon Construction||https://www.ohanlonconstruction.us/|134b2cb1|trialing
Oliveira Painting & Carpentry|||c8b097ad|trialing
Palladini, Inc.|||7b86ae79|trialing
Perennial Empire||https://www.perennialempire.com|f682e8d7|trialing
Perry Construction Management||https://www.perrymgmt.com/|491a8408|active
PPT4kids||https://www.ppt4kids.com|c19d8483|active
Prosperity Tax Advisors||||trialing
Robyn Langevin||||active
Solea Aesthetics|||67188304|trialing
Spearlance Media||https://www.spearlance.com|e8531a5e|active
Stripe Test||https://www.handleywedding.com/|299a2263|trialing
Sunshine State|sunshinestatepro.net|https://www.sunshinestatepro.net/|1721648e|active
Team Ryan Automotive|teamryanautomotive.com|https://www.teamryanautomotive.com/||active
Tell My Story|||7a58f29d|active
Tenacious Leadership Institute||||active
The Estate at Oak Hollow||https://www.theestateatoakhollow.com/|1383dbad|active
Titanium Construction|||91cba780|trialing
Trophy Electric LLC||https://www.trophyelectricllc.com|fa8ffd18|active
Trophy Excavation|||bacb352f|trialing
Unassigned||||trialing
Veteran Vibes||https://Veteran Vibes LLC||trialing
WishWell||||trialing
www.garretthandley.com|||03b5aabc|trialing""".splitlines()]
def bare(h): return re.sub(r"^www\.", "", h.lower())
def host(u):
    try: return bare(urlparse(u).hostname or "")
    except Exception: return ""
by_id = {}; by_host = {}
for n, d, w, sid, sub in clients:
    if sid: by_id.setdefault(sid, []).append(n)
    for h in {bare(d) if d else "", host(w) if w else ""}:
        if h and "." in h and " " not in h: by_host.setdefault(h, []).append(n)
cl = {c[0]: c for c in clients}
rows = []; used = set()
for line in duda.splitlines():
    sid, dom = line.split(); b = bare(dom)
    sub = dom.count(".") > 1 and not dom.startswith("www.")
    canon = f"https://{dom}/"
    a = by_id.get(sid, []); h = by_host.get(b, [])
    notes = []
    if len(a) == 1 and (not h or h == a):
        res, client = "matched", a[0]
        basis = "Duda site id" + (" and website address" if h == a else "")
        w = host(cl[client][2]) if cl[client][2] else ""
        if w and w != b: notes.append(f"client record's website address is {w}, not this domain: correct the record")
        if not cl[client][2]: notes.append("client record has no website address")
    elif len(a) == 1 and h and h != a:
        res, client, basis = "conflict", a[0], "Duda site id"
        notes.append(f"this domain is the website address on another client record: {', '.join(h)}")
    elif not a and len(h) == 1:
        res, client, basis = "review", h[0], "website address only"
        osid = cl[client][3]
        notes.append(f"client record holds a different Duda site id ({osid})" if osid else "client record has no Duda site id")
    elif not a and not h:
        res, client, basis = "unmatched", "", ""
        if sub: notes.append("subdomain: may be a second site of an existing client")
    else:
        res, client, basis = "ambiguous", "; ".join(sorted(set(a + h))), "more than one candidate"
    if client and res in ("matched", "conflict"): used.add(client)
    rows.append(dict(duda_site_id=sid, domain=dom, canonical_site_url=canon, is_subdomain="yes" if sub else "no", result=res,
                     client=client, match_basis=basis, client_subscription=cl[client][4] if client in cl else "",
                     website_management_entitled="not confirmed", notes="; ".join(notes)))
out = sys.argv[1]
with open(out + ".csv", "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
from collections import Counter
c = Counter(r["result"] for r in rows); print(dict(c))
for r in rows:
    if r["result"] != "matched" or r["notes"]: print(r["result"], r["domain"], "|", r["client"], "|", r["notes"])
matched_clients = {r["client"] for r in rows if r["result"] in ("matched","conflict","review")}
print("--- clients with a Duda site id not among the 42:")
ids = {l.split()[0] for l in duda.splitlines()}
for n, d, w, sid, sub in clients:
    if sid and sid not in ids: print(n, sid, w)
print("--- clients with no Duda site in the 42:")
print([c[0] for c in clients if c[0] not in matched_clients and not (c[3] and c[3] not in ids)])
import json; json.dump(rows, open(out + ".json", "w"), indent=1)
