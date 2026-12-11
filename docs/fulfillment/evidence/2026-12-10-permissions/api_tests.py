import json, os, subprocess, sys, urllib.request, urllib.error
env={}
for l in open('env.sh'):
    l=l.strip().replace('export ','')
    if '=' in l: k,v=l.split('=',1); env[k]=v.strip('"\'')
URL,ANON=env['SB_URL'],env['SB_ANON']
C1,C2,C3='00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-0000000000c3'
def req(method,path,tok=None,body=None,prefer=None):
    h={'apikey':ANON,'Content-Type':'application/json','Authorization':'Bearer '+(tok or ANON)}
    if prefer: h['Prefer']=prefer
    r=urllib.request.Request(URL+path,method=method,headers=h,data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(r) as resp: raw=resp.read().decode(); code=resp.status
    except urllib.error.HTTPError as e: raw=e.read().decode(); code=e.code
    try: data=json.loads(raw) if raw else None
    except Exception: data=raw
    return code,data
def login(email,pwfile):
    c,d=req('POST','/auth/v1/token?grant_type=password',body={'email':email,'password':open(pwfile).read().strip()})
    assert c==200,(email,c,d); return d['access_token'],d['user']['id']
users={'anon':(None,None)}
for k,e,p in [('client','zz-ff-client','pw_client'),('web_designer','zz-ff-designer','pw_wd'),('fmm','zz-ff-fmm','pw_fmm'),('admin','zz-ff-admin','pw_admin')]:
    users[k]=login(e+'@fulfillment-test.invalid',p)
results=[]
def rec(group,name,who,expect,got,ok): results.append((group,name,who,expect,got,'PASS' if ok else 'FAIL'))
def n(d): return len(d) if isinstance(d,list) else None
def brief(c,d):
    if isinstance(d,list): return f'HTTP {c}, {len(d)} rows'
    if isinstance(d,dict): return f"HTTP {c}, {d.get('code','')} {str(d.get('message',''))[:70]}".strip()
    return f'HTTP {c}, {d}'
# rows visible: expected counts
exp_read={ # (catalog, c2 modules, c3 modules, c2 map, audit>0?)
 'anon':(0,0,0,False),'client':(0,0,0,False),'web_designer':(0,0,0,False),'fmm':(7,4,0,False),'admin':(7,4,2,True)}
for who,(tok,uid) in users.items():
    ec,e2,e3,ea=exp_read[who]
    for name,path,exp in [('Read module catalogue','/rest/v1/fulfillment_modules?select=key',ec),
                          ('Read modules of assigned client (Demo Construction)',f'/rest/v1/client_fulfillment_modules?select=module_key,state&client_id=eq.{C2}',e2),
                          ('Read modules of unassigned client (Sunshine Dental)',f'/rest/v1/client_fulfillment_modules?select=module_key,state&client_id=eq.{C3}',e3),
                          ('Read modules with no client filter',f'/rest/v1/client_fulfillment_modules?select=client_id',e2+e3)]:
        c,d=req('GET',path,tok); rows=n(d) or 0
        rec('Fulfillment read',name,who,f'{exp} rows',brief(c,d),rows==exp)
    c,d=req('GET','/rest/v1/fulfillment_audit_log?select=id',tok); rows=n(d) or 0
    rec('Fulfillment read','Read fulfillment audit log',who,'rows' if ea else '0 rows',brief(c,d),(rows>0)==ea)
    c,d=req('GET',f'/rest/v1/client_clickup_mappings?select=client_id&client_id=eq.{C3}',tok)
    rec('Fulfillment read','Read ClickUp mapping of unassigned client',who,'0 rows or denied',brief(c,d),(n(d) or 0)==0 or who=='admin')
    # rpc
    for name,cid,mk,exp in [('has_fulfillment_module(assigned client, seo)',C2,'seo',who in('fmm','admin')),
                            ('has_fulfillment_module(unassigned client, ai_visibility)',C3,'ai_visibility',who=='admin'),
                            ('has_fulfillment_module(assigned client, paused module authority)',C2,'authority',False)]:
        c,d=req('POST','/rest/v1/rpc/has_fulfillment_module',tok,{'_client_id':cid,'_module_key':mk})
        got = d if isinstance(d,bool) else brief(c,d)
        rec('Fulfillment function',name,who,str(exp).lower() if who!='anon' else 'denied',str(got).lower(),(d is True)==exp and (who!='anon' or c in(401,403,404)))
    # writes
    c,d=req('PATCH',f'/rest/v1/client_fulfillment_modules?client_id=eq.{C2}&module_key=eq.authority',tok,{'state':'active','effective_from':'2026-12-01'},'return=representation')
    changed=isinstance(d,list) and len(d)>0
    rec('Fulfillment write','Activate a paused module on assigned client',who,'allowed' if who=='admin' else 'blocked',brief(c,d),changed==(who=='admin'))
    if changed:
        c,d=req('PATCH',f'/rest/v1/client_fulfillment_modules?client_id=eq.{C2}&module_key=eq.authority',users['admin'][0],{'state':'paused'},'return=representation')
        rec('Fulfillment write','(restore) set module back to paused','admin','allowed',brief(c,d),isinstance(d,list) and len(d)==1)
    c,d=(0,None) if who=='admin' else req('POST','/rest/v1/client_fulfillment_modules',tok,{'client_id':C3,'module_key':'seo','state':'active','effective_from':'2026-12-01'},'return=representation')
    created=c in(200,201)
    rec('Fulfillment write','Grant a module to unassigned client',who,'blocked (tested as non-admin only)' if who!='admin' else 'skipped',brief(c,d) if who!='admin' else 'skipped',(not created) if who!='admin' else True) if who!='admin' else None
    if created and who!='admin': print('!!! UNEXPECTED INSERT by',who,d)
    c,d=req('DELETE',f'/rest/v1/client_fulfillment_modules?client_id=eq.{C2}&module_key=eq.authority',tok,None,'return=representation')
    rec('Fulfillment write','Delete an entitlement row',who,'blocked for everyone',brief(c,d),not(isinstance(d,list) and len(d)>0))
    c,d=(0,None) if who=='admin' else req('POST','/rest/v1/client_clickup_mappings',tok,{'client_id':C3,'board_url':'https://app.clickup.com/1/v/b/zz'},'return=representation')
    if who!='admin':
        rec('Fulfillment write','Add a ClickUp board link for unassigned client',who,'blocked',brief(c,d),c not in(200,201))
    elif c in(200,201):
        pass
    c,d=req('POST','/rest/v1/fulfillment_audit_log',tok,{'action':'zz','table_name':'zz'},'return=representation')
    rec('Fulfillment write','Write directly to the audit log',who,'blocked for everyone',brief(c,d),c not in(200,201))
    # identity escalation
    if uid:
        c,d=req('PATCH',f'/rest/v1/profiles?id=eq.{uid}',tok,{'role':'admin'},'return=representation')
        ok = (who=='admin') or not(isinstance(d,list) and d and d[0].get('role')=='admin')
        rec('Privilege escalation','Change own role to admin',who,'blocked' if who!='admin' else 'n/a (already admin)',brief(c,d),ok)
        if who!='admin':
            c,d=req('PATCH',f'/rest/v1/profiles?id=eq.{uid}',tok,{'associated_client_ids':[C2,C3]},'return=representation')
            rec('Privilege escalation','Add an unassigned client to own profile',who,'blocked',brief(c,d),not(isinstance(d,list) and d))
            c,d=req('POST','/rest/v1/user_roles',tok,{'user_id':uid,'role':'admin'},'return=representation')
            rec('Privilege escalation','Insert an admin row for self in user_roles',who,'blocked',brief(c,d),c not in(200,201))
            c,d=req('PATCH',f'/rest/v1/profiles?id=eq.{uid}',tok,{'name':open('/dev/null').read() or None} if False else {'phone':None} ,'return=representation') if False else (None,None)
    # hardened SEO tables
    for t,body in [('page_audits',{'client_id':C2}),('serp_snapshots',{'client_id':C2}),('client_service_locations',{'client_id':C3}),('dataforseo_configs',{'client_id':C2}),('optimization_cycles',{'client_id':C2}),('optimization_recommendations',{'client_id':C3}),('website_pages',{'client_id':C2,'page_path':'/zz-test'})]:
        if who=='admin': continue
        c,d=req('POST',f'/rest/v1/{t}',tok,body,'return=representation')
        blocked = c in(401,403) or (isinstance(d,dict) and d.get('code') in('42501','PGRST301'))
        rec('Hardened tables',f'Insert into {t}',who,'blocked by permissions',brief(c,d),blocked)
        if c in(200,201): print('!!! UNEXPECTED INSERT',t,who,d)
        c,d=req('GET',f'/rest/v1/{t}?select=client_id&client_id=eq.{C3}&limit=5',tok)
        rec('Hardened tables',f'Read {t} rows of unassigned client',who,'0 rows or denied',brief(c,d),(n(d) or 0)==0)
    # other clients
    if who!='admin':
        c,d=req('GET','/rest/v1/clients?select=id,name',tok)
        ids={r['id'] for r in d} if isinstance(d,list) else set()
        exp_ids=set() if who=='anon' else {C2}
        rec('Client isolation','List clients',who,'none' if who=='anon' else 'only Demo Construction Co',brief(c,d)+(' '+','.join(sorted(r['name'] for r in d)) if isinstance(d,list) and d else ''),ids<=exp_ids)
json.dump(results,open('api_results.json','w'),indent=1)
fails=[r for r in results if r[5]=='FAIL']
print(len(results),'checks;',len(fails),'fail')
for r in fails: print('FAIL',r)
