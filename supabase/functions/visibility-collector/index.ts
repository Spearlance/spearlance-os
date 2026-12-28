import {requestFor,extract} from "./extract.ts";
type Job=Record<string,any>;
const env=(k:string)=>Deno.env.get(k)||"";
const token=env("SUPABASE_SERVICE_ROLE_KEY");
const creds=btoa(env("DATAFORSEO_EMAIL")+":"+env("DATAFORSEO_API_KEY"));
async function rpc(name:string,body:Job){
 const r=await fetch(env("SUPABASE_URL")+"/rest/v1/rpc/"+name,{method:"POST",
 headers:{Authorization:"Bearer "+token,apikey:token,"Content-Type":"application/json"},
 body:JSON.stringify(body),signal:AbortSignal.timeout(16000)});
 if(!r.ok){const err=await r.json().catch(()=>({}));throw Error(name+" "+r.status+" "+(err.code||""))}
 return r.status===204?null:r.json();
}
async function provider(path:string,body:Job|null){
 const r=await fetch("https://api.dataforseo.com/v3/"+path,{method:body?"POST":"GET",
  headers:{"Content-Type":"application/json",Authorization:"Basic "+creds},
  body:body?JSON.stringify([body]):undefined,signal:AbortSignal.timeout(45000)});
 if(!r.ok)throw Error("Provider "+r.status);
 return r.json();
}
async function processJob(j:Job){
 const finish=(state:string,id:string|null=null,cost:number|null=null,data:Job={},reason:string|null=null)=>
  rpc("search_finish",{p_job:j.id,p_lease:j.attempts+j.polls,p_state:state,p_provider:id,p_cost:cost,p_data:data,p_error:reason});
 const {path,body}=requestFor(j);
 let response;
 try {response=await provider(path,body)}
 catch{return finish(j.provider_id?"waiting":"review",null,null,{},"Unconfirmed request. Retain hold.")}
 const t=response.tasks?.[0],code=t?.status_code??response.status_code;
 const cost=t?.cost??response.cost??null;
 if(!j.provider_id&&code===20100&&t?.id)return finish("waiting",t.id,cost);
 if(j.provider_id&&[20100,40601,40602,40603,50301,50303,50401,50000].includes(code))
   return finish("waiting",j.provider_id,null,{},"Pending "+code);
 if(code===40102)return finish("empty",t?.id,cost,{},"No result");
 if(code!==20000||!t?.result?.length){
   const retry=!j.provider_id&&[40202,40209,40101,50301,50303,50401].includes(code)&&cost===0;
   return finish(retry?"retry":"failed",retry?null:t?.id,cost,{},"Provider status "+code);
 }
 const data:Job=extract(j,t.result[0]);
 const empty="answer" in data&&!data.answer.trim();
 return finish(empty?"empty":"done",t.id,cost,data,empty?(j.kind==="google_ai"&&!data.overview_present?"No AI Overview":"Empty answer"):null);
}
// The Supabase gateway verifies the JWT signature (verify_jwt=true). Vault and
// the runtime may hold different valid service JWTs during a signing-key rotation.
function authorized(req:Request) {
  const auth=req.headers.get("authorization")||"";
  if(!/^Bearer /i.test(auth))return false;
  try {
    const claim=JSON.parse(atob(auth.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));
    return claim.role==="service_role" && (!claim.ref || new URL(env("SUPABASE_URL")).hostname.split(".")[0]===claim.ref);
  }catch{return false}
}
Deno.serve(async req=>{
 if(req.method!=="POST"||!token||!authorized(req))return new Response(null,{status:403});
 const input=await req.json().catch(()=>({}));
 const started=new Date().toISOString();
 let balance:number|null=null;
 try{
   if(env("DATAFORSEO_EMAIL")&&env("DATAFORSEO_API_KEY")){
    const account=(await provider("appendix/user_data",null)).tasks?.[0]?.result?.[0];
    const raw=account?.money?.balance;
    if((typeof raw==="number" || (typeof raw==="string" && raw.trim())) && Number.isFinite(Number(raw)))
      balance=Number(raw);
   }
 }catch{balance=null}
 // A probe records the balance without claiming work. Database reservations
 // check each estimated charge against this snapshot, including overlapping runs.
 const submit=await rpc("search_wallet_update",{p_started:started,p_balance:balance})===true;
 if(input?.probe)return Response.json({can_submit:submit});
 const report:Record<string,number>={};
 const start=Date.now(),limit=Math.min(60,Math.max(1,Number(input?.limit)||60));
 let worked=0;
 // Small leases prevent an interrupted worker from tying up a whole cycle.
 while(worked<limit&&Date.now()-start<36000){
  const jobs:Job[]=await rpc("search_claim",{p_limit:Math.min(6,limit-worked),p_submit:submit});
  if(!jobs.length)break;
  worked+=jobs.length;
  await Promise.all(jobs.map(async j=>{
   let result;
   try{result=await processJob(j)}catch(e){result="unsettled";console.error("Claim",j.id,e instanceof Error?e.message.slice(0,60):"save error")}
   report[result]=(report[result]||0)+1;
  }));
 }
 return Response.json({worked,report,can_submit:submit});
});
