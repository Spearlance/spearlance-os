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
// Only distinctive aliases. Shared trade names need corroboration from a citation.
function entityMentions(text:string,j:Row,entities:Row[],sources:string[]) {
  const readable=text.replace(/\]\(https?:\/\/[^)]+\)/gi,"]").replace(/https?:\/\/\S+/gi," ")
    .replace(/\\([.()#-])/g,"$1")
    .replace(/(?:[\w.+-]+@)?\b(?:[a-z0-9-]+\.)+(?:com|ca|org|net|edu|gov|au|co|ai|us|io|biz|info|pro|agency|marketing|design|nz|uk|dev|app|media)\b(?:[/?#][^\s\])<>]*)?/gi," ")
    .replace(/[*_]/g,"");
  const clientNames=new Set<string>(j.names||[]);
  if(clientNames.has("Spearlance Media"))clientNames.add("Spearlance");
  if(clientNames.has("MPC Engineering"))clientNames.add("MPC Engineers");
  if(clientNames.has("Invictus Northwest Group"))clientNames.delete("Invictus Asphalt");
  if(clientNames.has("Invictus Northwest Group")&&sources.some(s=>/(^|\.)invictusnorthwestgroup\.com$/.test(new URL(s).hostname)))clientNames.add("Invictus Asphalt");
  const names=[...clientNames,...(j.competition||[]),...entities.map(o=>o.title)].filter(x=>typeof x==='string'&&x.length>=3&&x.length<=180);
  const matches:Row[]=[];
  for(const name of new Set<string>(names)){
    const parts=name.split(/[^a-zA-Z0-9]+/).filter(Boolean);
    if(!parts.length)continue;
    const pattern=new RegExp("\\b"+parts.join("[^a-z0-9\\n]{0,4}")+"\\b","i");
    const pos=readable.search(pattern);
    if(pos<0)continue;
    const at=readable.lastIndexOf("\n",pos)+1;
    const line=readable.slice(at).split("\n")[0];
    const prev=readable.slice(Math.max(0,at-125),at).trimEnd().split("\n").pop()||"";
    const next=readable.slice(at+line.length,at+line.length+140).trimStart().split("\n")[0];
    const rank=Number(line.match(/^\s*(?:#{1,6}\s*)?(\d{1,2})[.)]\s+/)?.[1]);
    const ranked=rank>=1&&rank<=50;
    const listEntry=ranked||/^\s*[-•]\s+/.test(line);
    // A number gives a position. Only explicit wording signals an endorsement.
    const heading=listEntry && /^(?:#{1,6}\s*)?(?:(?:my|our|the)\s+)?(?:(?:top|best|strongest)\s+(?:\d{1,2}\s+)?)?(?:recommendations?\b|recommended\b|top picks?\b|best matches\b)/i.test(prev);
    const label=listEntry && /^\(?(?:best (?:overall |local )?(?:match|choice|fit|option)|top pick|highly recommended)\b/i.test(next);
    const neg=/\b(avoid|poor|not recommend(?:ed)?|never recommend|cannot recommend|can['’]t recommend|wouldn['’]t recommend|don['’]t recommend|unreliable)\b/i.test(line);
    const direct=/\b(recommend(?:ed)?|top pick|best choice)\b/i.test(line) && !/\?|(?:get|be|being) recommended\b/i.test(line);
    const recommended=!neg && line.length<=280 && (direct||heading||label);
    const sentiment=neg?"negative":recommended||/\b(excellent|strong choice|highly rated)\b/i.test(line)?"positive":null;
    const client=clientNames.has(name);
    const context=readable.slice(Math.max(0,pos-110),pos+name.length+115);
    matches.push({name,pos,client,context,position:ranked?rank:null,recommended,sentiment});
  }
  const unique:Row[]=[];
  for(const m of matches.sort((a,b)=>a.pos-b.pos||Number(b.client)-Number(a.client)||b.name.length-a.name.length)){
    if(m.client&&unique.some(x=>x.client))continue;
    if(!m.client&&matches.some(x=>x.client&&Math.abs(x.pos-m.pos)<2))continue;
    if(!unique.some(x=>Math.abs(x.pos-m.pos)<2))unique.push(m);
  }
  return unique.slice(0,50);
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
  const brands=entityMentions(answer,j,r.brand_entities||[],sources);
  return {answer,sources,fanout,brands,model:r.model||j.kind,observed_at:r.datetime,search_mode:j.kind==="chatgpt"?"forced web":"native",
    ...(google?{overview_present:Boolean(block.type),async_overview:Boolean(block.asynchronous_ai_overview)}:{})};
}

