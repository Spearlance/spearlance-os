import {inspectSite} from './site.ts';
const env=(k:string)=>Deno.env.get(k)||"";
const token=env('SUPABASE_SERVICE_ROLE_KEY');
const login=env('DATAFORSEO_EMAIL'), pass=env('DATAFORSEO_API_KEY');
const base=env('SUPABASE_URL')+'/rest/v1/';
async function rpc(fn:string,args:any) {
 const r=await fetch(base+'rpc/'+fn,{method:'POST',headers:{'Content-Type':'application/json',apikey:token,Authorization:'Bearer '+token},body:JSON.stringify(args)});
 if(!r.ok)throw new Error('Internal RPC '+fn+' '+r.status);
 return r.status===204?null:r.json();
}
function slim(b:any) {
 return {name:b.title,place_id:b.place_id,cid:b.cid,domain:b.domain,url:b.url,category:b.category,category_ids:b.category_ids,
  city:b.address_info?.city,state:b.address_info?.region,addr:b.address,lat:b.latitude,lng:b.longitude,
  reviews:b.rating?.votes_count,stars:b.rating?.value,closed:b.is_closed||b.is_temporarily_closed,updated:b.last_updated_time,claimed:b.is_claimed};
}
async function processOne(j:any) {
 const end=(outcome:string,cost:number|null,info:any,msg:string|null=null,provider:string|null=null,delay_seconds=60)=>rpc('research_finish',
  {k:j.key,attempt:j.attempts,outcome,cost,provider,info,msg,delay_seconds});
 if(j.kind==='site') {
  const p=j.payload;
  try{return await end('ready',0,await inspectSite(p.domain,p.city,p.state))}
  catch{return await end('failed',0,null,'Site unavailable')}
 }
 const ai=j.kind==='ai';
 const endpoint=({discover:'business_data/business_listings/search/live',profile:'business_data/google/my_business_info/live',
  organic:'serp/google/organic/live/advanced',ai:'ai_optimization/'+j.platform+'/llm_scraper/live/advanced'} as Record<string,string>)[j.kind];
 if(!endpoint||ai&&!['chat_gpt','gemini'].includes(j.platform))return end('failed',0,null,'Unsupported task');
 let response:any;
 try{
  const res=await fetch('https://api.dataforseo.com/v3/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Basic '+btoa(login+':'+pass)},body:JSON.stringify([j.payload]),signal:AbortSignal.timeout(ai?126000:45000)});
  response=await res.json();
 }catch{return end('reconcile',null,null,'Provider request incomplete. Check charges before any retry.')}
 const t=response.tasks?.[0]; const cost=response.cost??t?.cost??null;
 const result=t?.result?.[0], items=result?.items||[];
 if(t?.status_code!==20000&&t?.status_code!==40102||!result) {
  return end('failed',cost,null,String(t?.status_code||response.status_code)+' '+(t?.status_message||response.status_message||'No result'),t?.id);
 }
 let info:any;
 if(j.kind==='discover')info={total:result.total_count,items:items.map(slim)};
 if(j.kind==='profile')info=items.length?slim(items[0]):{};
 if(j.kind==='organic')info={items:items.filter((v:any)=>v.type==='organic').map((v:any)=>({url:v.url,title:v.title,description:v.description}))};
 if(ai){
  const body=items.filter((v:any)=>v.type?.endsWith('_text')||v.type==='text');
  const text=body.map((v:any)=>v.markdown||v.text).filter(Boolean).join('\n')||result.markdown||result.answer||'';
  const sources=[...new Set([...(result.sources||[]),...items.flatMap((v:any)=>v.sources||[])].map((s:any)=>s.url).filter(Boolean))];
  if(!text) return end('failed',cost,{types:items.map((v:any)=>v.type),fields:Object.keys(result)},'Empty answer',t.id);
  info={text,sources,model:result.model||null,observed_at:result.datetime||new Date().toISOString()};
 }
 return end('ready',cost,info,null,t.id);
}
// The gateway has already checked the signature (verify_jwt); this checks whose key it is.
function isServiceRole(req: Request): boolean {
  const part = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").split(".")[1];
  try {
    return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role";
  } catch {
    return false;
  }
}

Deno.serve(async(req:Request)=>{
 if(!token||req.method!=='POST'||!isServiceRole(req))return new Response('Forbidden',{status:403});
 if(!login||!pass)return new Response('DataForSEO not configured',{status:503});
 const jobs=await rpc('research_claim',{n:10});
 const task=Promise.allSettled(jobs.map(processOne)).then(rows=>{for(const t of rows)if(t.status==='rejected')console.error('Job settlement error')});
 EdgeRuntime.waitUntil(task);
 return Response.json({claimed:jobs.length});
});

