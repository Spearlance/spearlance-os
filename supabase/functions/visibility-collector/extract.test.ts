import assert from "node:assert/strict";
import {test} from "node:test";
import {requestFor,extract} from "./extract.ts";
const j={kind:"chatgpt",id:"test",locale:"en-US",prompt:"some A+B",names:["Example & Co"],competition:["Another Company"]};
test("standard collection with market and forced search",()=>{
 const {path,body}=requestFor(j);
 assert.equal(path,"ai_optimization/chat_gpt/llm_scraper/task_post");
 assert.equal(body?.keyword,"some A%2BB");assert.equal((body as any).force_web_search,true);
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

