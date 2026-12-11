import json
exec(open('api_tests.py').read().split("# rows visible")[0])
C2f=C2
out=[]
def chk(name,ok,got): out.append((name,'PASS' if ok else 'FAIL',got)); print(name,'|','PASS' if ok else 'FAIL','|',got)
for k in ['client','web_designer','fmm','admin']: chk(f'Password sign-in works ({k})',bool(users[k][0]),'token issued')
ft,fu=users['fmm']; at,au=users['admin']; ct,cu=users['client']
c,d=req('PATCH',f'/rest/v1/profiles?id=eq.{fu}',ft,{'name':'ZZ Test FMM (synthetic) edited'},'return=representation'); chk('User can edit own name',c==200 and d and d[0]['name'].endswith('edited'),brief(c,d))
req('PATCH',f'/rest/v1/profiles?id=eq.{fu}',ft,{'name':'ZZ Test FMM (synthetic)'})
c,d=req('GET',f'/rest/v1/profiles?id=eq.{fu}&select=role,associated_client_ids',ft); chk('User can read own profile',c==200 and d[0]['role']=='fmm',json.dumps(d))
c,d=req('PATCH',f'/rest/v1/profiles?id=eq.{fu}',at,{'associated_client_ids':[C2,C3]},'return=representation'); chk('Admin can assign a client to a user',c==200 and d and len(d[0]['associated_client_ids'])==2,brief(c,d))
c,d=req('POST','/rest/v1/rpc/has_fulfillment_module',ft,{'_client_id':C3,'_module_key':'ai_visibility'}); chk('Newly assigned FMM gains access to that client',d is True,str(d))
c,d=req('PATCH',f'/rest/v1/profiles?id=eq.{fu}',at,{'associated_client_ids':[C2]},'return=representation'); chk('Admin can unassign a client',c==200 and d and d[0]['associated_client_ids']==[C2],brief(c,d))
c,d=req('POST','/rest/v1/rpc/has_fulfillment_module',ft,{'_client_id':C3,'_module_key':'ai_visibility'}); chk('Unassigned FMM loses access again',d is False,str(d))
c,d=req('PATCH',f'/rest/v1/profiles?id=eq.{cu}',at,{'role':'fmm'},'return=representation'); chk('Admin can change a user role',c==200 and d and d[0]['role']=='fmm',brief(c,d))
c,d=req('PATCH',f'/rest/v1/profiles?id=eq.{cu}',at,{'role':'client'},'return=representation'); chk('Admin can change it back',c==200 and d and d[0]['role']=='client',brief(c,d))
# team member removal by FMM: client user has [C2,C3]; fmm has [C2]. FMM removes C2 -> allowed only if new row still has a client fmm can access (existing rule), so give both C2 first via second client
c,d=req('PATCH',f'/rest/v1/profiles?id=eq.{cu}',ft,{'associated_client_ids':[C2,C3]},'return=representation'); chk('FMM cannot assign another user to a client',not(isinstance(d,list) and d),brief(c,d))
c,d=req('PATCH',f'/rest/v1/profiles?id=eq.{cu}',ft,{'role':'admin'},'return=representation'); chk('FMM cannot change another user role',not(isinstance(d,list) and d),brief(c,d))
json.dump(out,open('legit_results.json','w'),indent=1)
