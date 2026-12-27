import assert from "node:assert/strict";
import {test} from "node:test";
import {requestFor,extract} from "./extract.ts";
const j={kind:"chatgpt",id:"test",locale:"en-US",prompt:"some A+B",names:["Example & Co"],competition:["Another Company"]};
test("standard collection with market and forced search",()=>{
 const {path,body}=requestFor(j);
 assert.equal(path,"ai_optimization/chat_gpt/llm_scraper/task_post");
 assert.ok(body && "keyword" in body && "force_web_search" in body);
 assert.equal(body.keyword,"some A%2BB");assert.equal(body.force_web_search,true);
 assert.equal(requestFor({...j,kind:"gemini",locale:"en-CA"}).body?.location_code,2124);
 assert.equal(requestFor({...j,kind:"google_ai",locale:"en-AU"}).body?.location_code,2036);
 assert.throws(()=>requestFor({...j,locale:"bad"}));
 assert.equal(requestFor({...j,provider_id:"aaa-123"}).body,null);
});
test("deduplicate links, identify evidence and exclude source titles",()=>{
 const r:any=extract(j,{items:[{type:"chat_gpt_text",text:"1. Example & Co is recommended."}],fan_out_queries:["nearby"],
 sources:[{url:"https://abc.com/a",title:"Another Company"},{url:"https://abc.com/a#xx"},{url:"javascript:x"}]});
 assert.equal(r.brands.length,1);assert.equal(r.brands[0].position,1);assert.equal(r.brands[0].recommended,true);
 assert.deepEqual(r.sources,["https://abc.com/a"]);assert.deepEqual(r.fanout,["nearby"]);
});
test("a missing overview is distinct from a negative answer",()=>{
 const g={...j,kind:"google_ai"};
 assert.equal((extract(g,{items:[{type:"organic",text:"Example & Co"}]}) as any).answer,"");
 const r:any=extract(g,{items:[{type:"ai_overview",items:[{text:"Do not recommend Example & Co."}],references:[{url:"https://example.com"}]}]});
 assert.equal(r.brands[0].recommended,false);assert.equal(r.brands[0].sentiment,"negative");assert.equal(r.sources.length,1)
});
test("missing volume stays unknown and distinct domains survive",()=>{
 const v:any=extract({...j,kind:"volume",payload:{q:"Test",b:"Missing"}},{items:[{keyword:"test",ai_search_volume:0}]});
 assert.deepEqual(v.volume_by_question,{q:0,b:null});
 const m:any=extract({...j,kind:"mentions"},{items:[{sources_domain:[{key:"foo.com"}]}]});
 assert.deepEqual(m.domains,["foo.com"]);
});

test("bare hostnames are citations only, visible anchor text is a mention",()=>{
 const job={...j,names:["Spearlance Media"]};
 const a:any=extract(job,{answer:"See [www.spearlance.com] or user@spearlance.com."});
 assert.equal(a.brands.length,0);
 const b:any=extract(job,{answer:"## My top recommendations\n\n1\\. [Spearlance](https://spearlance.com)\n\n(Best overall match)"});
 assert.equal(b.brands[0].recommended,true);assert.equal(b.brands[0].position,1);
 assert.equal(b.brands[0].client,true);
});
test("numbered alternatives alone do not signal an endorsement",()=>{
 for(const answer of ["### 2\\. Example & Co","1. I cannot recommend Example & Co.","Is Example & Co recommended?"]){
   const result:any=extract(j,{answer});
   assert.equal(result.brands[0].recommended,false);
 }
});
test("ambiguous local name requires the right source",()=>{
 const job={...j,names:["Invictus Northwest Group","Invictus Asphalt"]};
 const answer="Invictus Asphalt";
 assert.equal((extract(job,{answer}) as any).brands.length,0);
 assert.equal((extract(job,{answer,sources:["https://www.invictusnorthwestgroup.com/"]}) as any).brands[0].client,true);
});
