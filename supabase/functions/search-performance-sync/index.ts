import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.75.0'
import {roster,choose,site,dataRows,dateOK,datePlus} from './core.ts'
import {parseBingAI,parseBing} from './bing.ts'

const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const admin=createClient(Deno.env.get('SUPABASE_URL')!,service,{auth:{persistSession:false,autoRefreshToken:false}})
const db=admin.schema('reporting')
const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
const json=(payload:unknown,status=200)=>new Response(JSON.stringify(payload),{status,headers})
const key=Deno.env.get('WINDSOR_API_KEY')
const bing=Deno.env.get('BING_WEBMASTER_API_KEY')
type Row=Record<string,any>
async function request(url:URL){
 const response=await fetch(url,{signal:AbortSignal.timeout(65000),redirect:'error'})
 if(!response.ok)throw Error('Provider HTTP '+response.status)
 const data=await response.json()
 if(data?.error||data?.errors?.length||data?.truncated||data?.next_page||data?.next_page_token)throw Error('Incomplete provider response')
 return data
}
const safe=(e:unknown)=>e instanceof Error&&/^Provider HTTP \d{3}$/.test(e.message)?e.message:e instanceof Error&&e.name==='TimeoutError'?'Provider timeout':'Invalid or incomplete response'
async function accounts(source:string):Promise<string[]>{
 if(!key)throw Error('No connector')
 const url=new URL('https://onboard.windsor.ai/api/common/ds-accounts')
 url.searchParams.set('api_key',key)
 url.searchParams.set('datasource',source)
 const body=await request(url)
 const list=Array.isArray(body)?body:body.data||body.accounts
 if(!Array.isArray(list))throw Error('Invalid accounts')
 return list.map((x:Row)=>String(x.account_id||x.account_name||'')).filter(x=>site(x))
}
async function direct(method:Parameters<typeof parseBing>[0],property?:string){
 const url=new URL('https://ssl.bing.com/webmaster/api.svc/json/'+method)
 url.searchParams.set('apikey',bing!)
 if(property)url.searchParams.set('siteUrl',property)
 return parseBing(method,await request(url))
}
async function pull(google:boolean,report:string,properties:string[],from:string,to:string):Promise<Row[]> {
 const url=new URL('https://connectors.windsor.ai/'+(google?'searchconsole':'bing_webmaster'))
 const fields=['account_id','date',...(google?['search_type','gen_ai_clicks','gen_ai_impressions']:['clicks','impressions'])]
 if(report!=='daily')fields.push(report,...(google?[]:['position']))
 for(const [k,v] of Object.entries({api_key:key!,date_from:from,date_to:to,select_accounts:properties.join(','),fields:fields.join(',')}))url.searchParams.set(k,v)
 const payload=await request(url)
 if(!Array.isArray(payload.data))throw Error('Invalid rows')
 return payload.data
}
async function run(req:Request){
 if(req.method==='OPTIONS')return new Response('ok',{headers})
 if(req.method!=='POST')return json({error:'POST required'},405)
 const token=req.headers.get('authorization')?.replace(/^Bearer /i,'')
 if(!token||!service)return json({error:'Unauthorized'},401)
 const body=await req.json()
 let cron=token===service
 if(!cron&&body.action!=='import'){
  const caller=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{
   global:{headers:{Authorization:'Bearer '+token}},auth:{persistSession:false,autoRefreshToken:false}
  })
  const verified=await caller.schema('reporting').rpc('search_sync_authorized')
  if(verified.error||verified.data!==true)return json({error:'Service authorization required'},403)
  cron=true
 }
 if(!cron){
  const {data:{user}}=await admin.auth.getUser(token)
  if(!user)return json({error:'Unauthorized'},401)
  const {data}=await admin.from('user_roles').select('role').eq('user_id',user.id).eq('role','admin').limit(1)
  if(!data?.length)return json({error:'Administrator required'},403)
 }

 const [cl,ac,gb,mon,bound]=await Promise.all([
  admin.from('clients').select('id,name,domain,website_url').eq('status','active').eq('account_type','managed'),
  db.from('connector_accounts').select('client_id,account_id').eq('connector','searchconsole').eq('is_active',true),
  admin.from('gbp_profiles').select('client_id,website_url'),
  admin.from('monitored_sites').select('client_id,site_url'),
  db.from('search_site_bindings').select('client_id,domain')
 ])
 if(cl.error||ac.error||gb.error||mon.error||bound.error)return json({error:'Roster unavailable'},500)
 const clients=roster(cl.data,ac.data,[...gb.data,
  ...mon.data.map(x=>({client_id:x.client_id,website_url:x.site_url})),
  ...bound.data.map(x=>({client_id:x.client_id,website_url:x.domain}))])
 const today=new Date().toISOString().slice(0,10)
 const status=async (list:Row[])=>{
  if(!list.length)return
  const {error}=await db.from('search_sync_status').upsert(list.map(x=>({checked_at:new Date().toISOString(),rows_written:0,from_date:null,to_date:null,...x})),{onConflict:'client_id,provider,report'})
  if(error)throw Error('status write')
 }
 const save=async (client_id:string,provider:string,property:string,report:string,rows:Row[])=>{
  if(!rows.length)return
  const {error,data}=await db.rpc('store_search_rows',{p_client:client_id,p_provider:provider,p_property:property,p_report:report,p_rows:rows})
  if(error||data!==rows.length)throw Error('write')
 }
 if(body.action==='import'){
  const {client_id,kind,start,end,csv}=body
  const domain=clients.get(client_id)?.[0]
  if(!domain||site(body.property)!==domain||!/^https?:\/\//i.test(body.property))return json({error:'Use the client’s verified root website URL.'},400)
  if(!dateOK(start)||!dateOK(end)||end>today||typeof csv!=='string'||new TextEncoder().encode(csv).length>4194304)return json({error:'Invalid dates or file size'},400)
  const property='https://'+domain+'/'
  let rows:Row[]
  try { rows=parseBingAI(csv,kind,start,end) } catch(e){return json({error:e instanceof Error&&e.message.startsWith('Bing:')?e.message:'Check CSV format'},400)}
  if(rows.length>20000||kind==='page'&&rows.some(x=>site(x.dimension_key,true)!==domain))return json({error:'Wrong website or too many rows'},400)
  await save(client_id,'bing_ai',property,kind,rows)
  await status([{client_id,provider:'bing_ai',property,report:kind,status:'ok',from_date:start,to_date:end,rows_written:rows.length,detail:'Bing Webmaster AI Performance CSV'}])
  return json({rows:rows.length})
 }
 const google=body.provider==='google_ai'
 if(!google&&body.provider!=='bing_search')return json({error:'Select provider'},400)
 const native=!google&&!!bing
 const provider=body.provider,report=body.report||'daily'
 if(!(google?['daily','page']:['daily','page','query']).includes(report))return json({error:'Invalid report'},400)
 let from=body.start||datePlus(today,google?-14:-28)
 const to=body.end||datePlus(today,-1)
 if(!dateOK(from)||!dateOK(to)||from>to||to>today||(google&&from<'2026-05-18'))return json({error:'Invalid dates'},400)
 let available:string[]=[]
 let discovery=''
 try{available=native?await direct('GetUserSites'):await accounts(google?'searchconsole':'bing_webmaster')}
 catch(e){discovery=safe(e)}
 const jobs:Row[]=[], log:Row[]=[]
 const fallback=google&&(!available.length||discovery)?ac.data.map(x=>x.account_id):[]
 for(const [client_id,[host]] of clients){
  if(body.hosts&&(!host||!body.hosts.includes(host)))continue
  const property=choose(available,host)||choose(fallback,host)
  const meta={client_id,provider,report,property:property||host||'',from_date:from,to_date:to}
  if(property)jobs.push(meta)
  else log.push({...meta,status:host&&discovery?'error':'unmapped',detail:!host?'No unique site on file':discovery||'No matched provider site'})
 }
 if(body.action==='discover')return json({verified:available.filter(x=>jobs.some(j=>site(j.property)===site(x))),available:available.length,matched:jobs.map(x=>x.property),unmatched:available.filter(x=>!jobs.some(j=>site(j.property)===site(x))),discovery,native,eligible:clients.size})
 if(body.action!=='sync')return json({error:'Unknown action'},400)
 // First connection to Bing requests its historical window before rolling refreshes.
 if(!google&&!body.start&&jobs.length){
  const {data,error}=await db.from('search_sync_status').select('client_id,property').eq('provider',provider).eq('report',report).eq('status','ok')
  if(error)return json({error:'Coverage lookup failed'},500)
  if(jobs.some(j=>!data.some(r=>r.client_id===j.client_id&&r.property===j.property))){
   const left=new Date(today+'T00:00:00Z')
   left.setUTCMonth(left.getUTCMonth()-16)
   from=left.toISOString().slice(0,10)
   for(const x of jobs)x.from_date=from
  }
 }
 const size=native?1:report==='daily'?30:3
 const batchCount=Math.ceil(jobs.length/size)
 const selected=jobs.sort((a,b)=>a.property.localeCompare(b.property))
 const errors:string[]=[]
 const missing:string[]=[]
 for(let i=0;i<jobs.length;i+=size){
  if(body.batch!=null&&body.batch!==i/size)continue
  if(body.group!=null&&(i/size)%body.groups!==body.group)continue
  const batch=selected.slice(i,i+size)
  let raw:Row[]
  try{
   if(native){
    const rows=await direct(report==='daily'?'GetRankAndTrafficStats':report==='query'?'GetQueryStats':'GetPageStats',batch[0].property)
    raw=rows.map(r=>({account_id:batch[0].property,date:r.metric_date,clicks:r.clicks,impressions:r.impressions,position:r.avg_position,[report]:r.dimension_key}))
   }else raw=await pull(google,report,batch.map(x=>x.property),from,to)
  }catch(e){
   const detail=safe(e)
   errors.push(detail)
   for(const x of batch)log.push({...x,status:'error',detail})
   continue
  }
  for(const x of batch){
   try{
    const rows=dataRows(raw,provider,report,x.property,from,to)
    if(!rows.length)missing.push(x.property)
    await save(x.client_id,provider,x.property,report,rows)
    log.push({...x,status:rows.length?'ok':'empty',rows_written:rows.length,detail:rows.length?(native?'Bing Webmaster API':'Windsor'):'No matching rows returned'})
   }catch(e){
    const detail=e instanceof Error&&e.message==='write'?'Database write failed':'Invalid provider rows'
    log.push({...x,status:'error',detail});errors.push(detail)
   }
  }
 }
 await status(log)
 return json({provider,report,from,to,batchCount,matched:jobs.length,sites:log.filter(x=>x.status==='ok').length,rows:log.reduce((n,r)=>n+(r.rows_written||0),0),errors,discovery,missing})
}
Deno.serve(async req=>{try{return await run(req)}catch{return json({error:'Search sync failed'},500)}})

