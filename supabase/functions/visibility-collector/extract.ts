type Row = Record<string, any>;
const escapeTerm = (t:string) => t.replaceAll("%","%25").replaceAll("+","%2B");
export function requestFor(j:Row) {
  const loc=({"en-US":2840,"en-AU":2036,"en-CA":2124} as Record<string,number>)[j.locale];
  if(!loc) throw Error("Unsupported locale");
  const scope={location_code:loc,language_code:"en",tag:j.id};
  if(j.kind==="volume") return {path:"ai_optimization/ai_keyword_data/keywords_search_volume/live",body:{...scope,
    keywords:[...new Set(Object.values(j.payload).map(q=>escapeTerm(String(q))))]}};
  if(j.kind==="mentions") return {path:"ai_optimization/llm_mentions/top_domains/live",body:{...scope,
    target:[{domain:j.prompt,include_subdomains:true,search_scope:["sources"]}],platform:loc===2840?"chat_gpt":"google",
    items_list_limit:10,internal_list_limit:10,links_scope:"sources"}};
  const base=({google_ai:"serp/google/organic",chatgpt:"ai_optimization/chat_gpt/llm_scraper",
    gemini:"ai_optimization/gemini/llm_scraper"} as Row)[j.kind];
  if(!base) throw Error("Invalid source");
  if(j.provider_id){
    if(!/^[a-z0-9-]+$/i.test(j.provider_id)) throw Error("Invalid task");
    return {path:base+"/task_get/advanced/"+j.provider_id,body:null};
  }
  return {path:base+"/task_post",body:{...scope,keyword:escapeTerm(j.prompt),priority:1,
    ...(j.kind==="google_ai"?{depth:10,load_async_ai_overview:true}:j.kind==="chatgpt"?{force_web_search:true}:{})}};
}
function sourceUrls(input:Row[]) {
  const urls=new Set<string>();
  for(const o of input) {
    try{
      const u=new URL(typeof o==="string"?o:o.url);
      if(!/^https?:$/.test(u.protocol)||u.username||u.password||!u.hostname.includes(".")||u.hostname.length>253)continue;
      u.hash="";
      if(u.href.length<=2000)urls.add(u.href);
    }catch{continue}
    if(urls.size>=100)break;
  }
  return [...urls];
}
function entityMentions(text:string,j:Row,entities:Row[]) {
  const readable=text.replace(/\]\(https?:\/\/[^)]+\)/gi,"]").replace(/https?:\/\/\S+/gi," ").replace(/[*_]/g,"");
  const names=[...(j.names||[]),...(j.competition||[]),...entities.map(o=>o.title)].filter(x=>typeof x==='string'&&x.length>=3&&x.length<=180);
  const matches:Row[]=[];
  for(const name of new Set<string>(names)){
    const parts=name.split(/[^a-zA-Z0-9]+/).filter(Boolean);
    if(!parts.length)continue;
    const pattern=new RegExp("\\b"+parts.join("[^a-z0-9\\n]{0,4}")+"\\b","i");
    const pos=readable.search(pattern);
    if(pos<0)continue;
    const line=readable.slice(readable.lastIndexOf("\n",pos)+1).split("\n")[0];
    const context=readable.slice(Math.max(0,pos-65),pos+name.length+105);
    const neg=/\b(avoid|poor|not recommend(?:ed)?|unreliable)\b/i.test(line);
    const posCue=/\b(recommend(?:ed)?|excellent|strong choice|highly rated)\b/i.test(line.replace(/\bnot recommend(?:ed)?\b/gi,""));
    const sentiment=neg&&posCue?"mixed":neg?"negative":posCue?"positive":null;
    const rank=Number(line.match(/^\s*#?(\d{1,2})[.)\s:]/)?.[1]);
    const client=(j.names||[]).includes(name);
    if(client&&matches.some(m=>m.client))continue;
    if(matches.some(m=>Math.abs(m.pos-pos)<2))continue;
    matches.push({name,pos,client,context,position:rank>=1&&rank<=50?rank:null,
      recommended:!neg&&/\b(recommend(?:ed)?|top pick|best choice)\b/i.test(line)&&line.length<=280,sentiment});
  }
  return matches.sort((a,b)=>a.pos-b.pos).slice(0,50);
}
export function extract(j:Row,r:Row){
  const items:Row[]=r.items||[];
  if(j.kind==="volume"){
    const values=new Map(items.map(o=>[o.keyword?.toLowerCase(),o.ai_search_volume]));
    const volume_by_question=Object.fromEntries(Object.entries(j.payload).map(([id,q])=>[id,values.get(String(q).toLowerCase())??null]));
    return {volume_by_question,matched:items.filter(x=>x.ai_search_volume!=null).length};
  }
  if(j.kind==="mentions"){
    const domains=new Set<string>();
    const visit=(v:any,depth=0)=>{
      if(!v||typeof v!=='object'||depth>8)return;
      if(Array.isArray(v))return v.forEach(x=>visit(x,depth+1));
      for(const x of [v.key,v.domain,v.sources_domain,v.source_domain])if(typeof x==="string"&&/^[\w.-]+\.[a-z]{2,}$/i.test(x))domains.add(x.toLowerCase());
      Object.values(v).forEach(x=>visit(x,depth+1));
    };
    visit(r);
    return {domains:[...domains].slice(0,100),rows:items.length,platform:j.locale==="en-US"?"chat_gpt":"google"};
  }
  const google=j.kind==="google_ai";
  const block:Row=google?(items.find(x=>x.type==="ai_overview")||{}):r;
  const blocks:Row[]=block.items||[];
  const prose=(o:Row)=>o.text||o.markdown||o.description||"";
  const answer=String((google?blocks.map(prose):blocks.filter(o=>/(^|_)text$/.test(o.type)).map(prose)).filter(Boolean).join("\n")
    ||block.markdown||block.answer||block.text||"").slice(0,20000);
  const sources=sourceUrls([...(block.sources||[]),...(block.references||[]),...blocks.flatMap(o=>[...(o.references||[]),...(o.sources||[])])]);
  const fanout=(r.fan_out_queries||[]).map((f:any)=>typeof f==="string"?f:f?.query||f?.keyword).filter(Boolean).slice(0,50);
  const brands=entityMentions(answer,j,r.brand_entities||[]);
  return {answer,sources,fanout,brands,model:r.model||j.kind,observed_at:r.datetime,search_mode:j.kind==="chatgpt"?"forced web":"native",
    ...(google?{overview_present:Boolean(block.type),async_overview:Boolean(block.asynchronous_ai_overview)}:{})};
}

