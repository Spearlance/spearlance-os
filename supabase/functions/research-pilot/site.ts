// Public US pilot websites. Signals are evidence for review, never proof of an award or indexation.
const unique = (rows: string[]) => [...new Set(rows)];
const clean = (s: string) => s.replace(/&(?:nbsp|#160);/gi," ").replace(/&amp;/gi,"&")
  .replace(/&(?:rsquo|apos|#39|#8217);/gi,"'").replace(/&[^; ]{1,14};/g," ")
  .replace(/\S{1,70}@\S{1,90}/g,"").replace(/(?:\+?1[. -]?)?\(?\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}\b/g,"")
  .replace(/[\u0000-\u0020<>]+/g," ").trim();
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const plain = (s: string) => clean(s.replace(/<[^>]{1,3000}>/g," "));
const dnsEndpoint = "https://dns.google/resolve";
function publicIP(address: string): boolean {
  if(address.includes(":")) return /^(?:2[0-9a-f]{3}|3[0-9a-f]{3}):/i.test(address) &&
    !/^(?:2001:0*(?:0|1|2|10|20|db8):|2002:|3fff:)/i.test(address);
  const [a,b,c,d,...rest] = address.split(".").map(Number);
  return !rest.length && [a,b,c,d].every(v=>Number.isInteger(v)&&v>=0&&v<=255) && a>0 && a<224 &&
    ![10,127].includes(a) && !(a===100&&b>=64&&b<=127) && !(a===169&&b===254) &&
    !(a===172&&b>=16&&b<=31) && !(a===192&&[0,88,168].includes(b)) &&
    !(a===198&&[18,19,51].includes(b)) && !(a===203&&b===0&&c===113);
}

async function publicHost(host: string, signal: AbortSignal): Promise<boolean> {
  try {
    const records=await Promise.all(["A","AAAA"].map(async type=>{
      const response=await fetch(dnsEndpoint+"?name="+encodeURIComponent(host)+"&type="+type,
        {redirect:"error",signal,headers:{"accept":"application/dns-json"}});
      if(!response.ok) throw new Error("DNS unavailable");
      const result=await response.json();
      if(result.Status!==0) throw new Error("Name unresolved");
      return (result.Answer||[]).filter((r:{type:number})=>r.type===1||r.type===28)
        .map((r:{data:string})=>String(r.data)) as string[];
    }));
    const addrs=records.flat();
    return addrs.length>0 && addrs.every(publicIP);
  } catch {return false;}
}

async function boundedBody(response: Response, limit: number){
  const reader=response.body?.getReader();
  if(!reader)return "";
  const decoder=new TextDecoder();
  let s="";
  try{
    while(limit>0){
      const {done,value}=await reader.read();
      if(done)break;
      s+=decoder.decode(value.subarray(0,limit),{stream:true});
      limit-=value.length;
    }
    return s+decoder.decode();
  }finally{await reader.cancel().catch(()=>{});}
}

function blockedPaths(body: string) {
  const paths: string[]=[];
  let applicable=false,rules=false;
  for(const row of body.split("\n").slice(0,500)){
    const line=row.split("#")[0].trim();
    const at=line.indexOf(":");
    if(at<0)continue;
    const key=line.slice(0,at).trim().toLowerCase(), value=line.slice(at+1).trim();
    if(key==="user-agent"){
      if(rules)applicable=false;
      rules=false;
      applicable ||= ["*","spearlanceresearch"].includes(value.toLowerCase());
    }else if(["allow","disallow"].includes(key)){
      rules=true;
      if(applicable&&key==="disallow"&&value) paths.push(value);
    }
  }
  return paths;
}

export async function inspectSite(domain:string, city:string, state:string):Promise<any>{
  const out={
    status:"unavailable",scanned:0,location_pages:"unknown",
    page_urls:[] as string[],location_count_evidence:[] as string[],multi_location:null as boolean|null,
    award_mentions:[] as string[],award_urls:[] as string[],owner_evidence:[] as string[],
    scanned_urls:[] as string[],sitemap_read:false, location_source:"", evidence_scope:"bounded public page sample"
  };
  const raw=String(domain).trim().toLowerCase().replace(/^https?:\/\//,"").replace(/\/$/,"");
  const host=raw.replace(/^www\./,"");
  if(host.length>200 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(host) ||
    /\.(?:internal|localhost|home|arpa|local|lan|test|invalid|onion|example)$/.test(host))return {...out,status:"rejected_host"};
  const allowed=new Map<string, Promise<boolean>>();
  const master=new AbortController(), timer=setTimeout(()=>master.abort(),10500);
  const safe=(target:string,base:string)=>{
    if(!target||target.length>400||/[?#\\@]/.test(target))return null;
    try{
      const url=new URL(target,base);
      if(url.protocol!=="https:"||url.username||url.password||url.port||
        ![host,"www."+host].includes(url.hostname)||url.pathname.includes("//")||
        /%(?:2f|5c|00|0a|0d)|\.(?:pdf|zip|png|jpg|gif|js|css|jpeg|svg|webp)|\/(?:logout|login|admin|wp-admin|private|cart|account|signin|api)(?:\/|$)/i.test(url.pathname))return null;
      return url;
    } catch {return null;}
  };
  let blocked:string[]=[];
  const read=async (start:string,limit:number)=>{
    const controller=new AbortController(),id=setTimeout(()=>controller.abort(),3300);
    const signal=AbortSignal.any([master.signal,controller.signal]);
    try{
      let target=safe(start,start);
      for(let hop=0;hop<3&&target;hop++){
        const {hostname,pathname,href}=target;
        if(blocked.some(p=>pathname.startsWith(p.split("*")[0].replace(/\$$/,""))))return null;
        if(!allowed.has(hostname))allowed.set(hostname,publicHost(hostname,signal));
        if(!await allowed.get(hostname))return null;
        const res=await fetch(href,{signal,redirect:"manual",credentials:"omit",headers:{
          "User-Agent":"SpearlanceResearch/1.0 (+https://www.spearlance.com/)",
          "Accept":"text/html, application/xhtml+xml, application/xml, text/xml, text/plain"}});
        if([301,302,303,307,308].includes(res.status)){
          await res.body?.cancel();
          target=safe(res.headers.get("location")||"",href);
          continue;
        }
        if(!res.ok||!/text\/(?:html|plain|xml)|application\/(?:xml|xhtml\+xml)/i.test(res.headers.get("content-type")||"text/html")){
          await res.body?.cancel();return null;
        }
        const body=await boundedBody(res,limit);
        if(/<title>\s*(?:just a moment|access denied|attention required|captcha|403 forbidden|404|page not found)/i.test(body))return null;
        return {url:href,body};
      }
    } catch { /* Per-page faults remain missing evidence. */ }
    finally{clearTimeout(id);}
    return null;
  };
  try {
    let base="https://"+raw+"/";
    let robots=await read(base+"robots.txt",32000);
    if(!robots&&await allowed.get(raw)===false){
      base="https://"+(raw===host?"www."+host:host)+"/";
      robots=await read(base+"robots.txt",32000);
    }
    blocked=blockedPaths(robots?.body||"");
    if(blocked.includes("/"))return {...out,status:"robots_blocked"};
    if(robots)base=new URL(robots.url).origin+"/";
    const sitemapPath=robots?.body.match(/^sitemap:\s*(https:\/\/[^\s#]+)/im)?.[1];
    const [home,map]=await Promise.all([read(base,460000),read(safe(sitemapPath||"",base)?.href||base+"sitemap.xml",180000)]);
    const links=new Set<string>(),mapLinks=new Set<string>(),addresses=new Set<string>();
    const add=(ref:string,src:string,sitemap=false)=>{
      const url=safe(ref.trim(),src);
      if(url&&url.pathname!=="/"&&links.size<1500){
        links.add(url.href);
        if(sitemap)mapLinks.add(url.href);
      }
    };
    let multiple=false,single=false,ambiguous=false;
    const analyze=(doc:{url:string,body:string}|null)=>{
      if(!doc||out.scanned_urls.includes(doc.url))return;
      const {url,body}=doc;
      if(!/<(?:html|body|a |main|title|h1|div)\b/i.test(body))return;
      for(const m of body.matchAll(/"streetAddress"\s*:\s*"([^"<>]{4,100})"/gi)){
        const s=clean(m[1]);if(/^\d+\s/.test(s))addresses.add(s);
      }
      const html=body.replace(/<(script|style|svg|noscript)\b[\s\S]*?<\/\1\s*>/gi," ");
      const text=plain(html);
      if(text.length<65)return;
      out.scanned++;out.scanned_urls.push(url);
      for(const m of html.matchAll(/<a\s[^>]{0,500}?\bhref=["']([^"'<>]{1,400})["']/gi))add(m[1],url);
      const images=Array.from(html.matchAll(/<img\s[^>]{0,600}?\balt=["']([^"<>]{2,150})["']/gi),m=>clean(m[1])).slice(0,160);
      const words=text+" "+images.join(" ");
      const snippets=(rx:RegExp)=>Array.from(words.matchAll(rx)).slice(0,4).map(m=>words.slice(Math.max(0,(m.index||0)-38),(m.index||0)+m[0].length+47));
      const awards=snippets(/\b(?:award(?:s|ed)?|best of (?:houzz|the city|[A-Z][a-z]{2,30})|super service|inc\.? ?5000|top workplaces?|neighborhood favou?rite|winner|finalist|ang[iI]e?'?s? list|readers'? choice)\b/gi);
      if(awards.length){
        out.award_mentions.push(...awards.map(a=>url+" | "+a));
        out.award_urls.push(url);
      }
      for(const s of snippets(/\b(?:family[- ](?:owned|run)|locally[- ]owned|independently[- ](?:owned|operated)|owner[- ]operated|franchis(?:e|es|ee|ing)|part of (?:the )?\w+ group)\b/gi))
        out.owner_evidence.push(url+" | "+s);
      const plural=/\b(?:our (?:\d{1,2}|two|three|four|five|six|multiple) (?:locations|offices|branches|clinics)|(?:visit|choose|select) (?:any |one )?of our (?:locations|offices|clinics)|(?:we have|we operate|visit us at) (?:[2-9]|[1-9]\d|two|three|four|five|multiple) (?:locations|offices|clinics))\b/gi;
      const one=/\b(?:our (?:one and only|only|single) (?:location|office|clinic)|we have (?:only )?one (?:location|office|clinic)|single[- ]location (?:business|practice|company))\b/gi;
      const unclear=/\b(?:our (?:offices|locations|clinics)|find a location|other locations|all locations)\b/gi;
      multiple ||= words.search(plural)>=0; single ||= words.search(one)>=0;ambiguous ||= words.search(unclear)>=0;
      for(const rx of [plural,one,unclear])for(const s of snippets(rx))out.location_count_evidence.push(url+" | "+s);
    };
    analyze(home);
    if(map&&/<(?:urlset|sitemapindex)\b/i.test(map.body)){
      out.sitemap_read=/<urlset\b/i.test(map.body);
      for(const m of map.body.matchAll(/<loc>\s*([^<\s]{1,400})\s*<\/loc>/gi))add(m[1],map.url,true);
    }
    const first=[...links].filter(s=>!s.endsWith(".xml")&&!/\/blog\//.test(s));
    const options=[/\/(?:contact(?:-us)?|get-in-touch)\/?$/i,/\/(?:about(?:-us)?|our-company|our-story)\/?$/i,/\/(?:our-)?(?:locations|offices|service-areas|areas-we-serve|areas-served|where-we-work)\/?$/i,/\/(?:awards|recognition|awards-and-recognition)\/?$/i];
    const targets=unique(options.map(re=>first.find(v=>re.test(new URL(v).pathname))||"").filter(Boolean));
    const pages=await Promise.all(targets.map(t=>read(t,280000)));
    pages.forEach(analyze);
    const targetCity=slug(city),region=slug(state);
    for(const page of links){
      const path=new URL(page).pathname.toLowerCase().replace(/\/$/,"");
      if(/\/(?:blogs?|news|articles|tag|portfolio|gallery|projects?|testimonials?|jobs?|careers|case-studies|reviews?|events?|post|press|author|category|properties|archive|community|photos|\d{4})\b|\.xml$/.test(path))continue;
      const words="-"+slug(path)+"-";
      const dedicated=/\/(?:locations|service-areas|areas-we-serve|cities|areas-served|where-we-work|offices)\/[a-z][a-z0-9-]{2,}/.test(path);
      const namedCity=targetCity.length>1&&words.includes("-"+targetCity+"-");
      const namedPlace=region.length===2&&new RegExp("[a-z]{3,}-"+region+"(?:/|$)").test(path);
      if(dedicated||namedCity||namedPlace)out.page_urls.push(page);
    }
    out.page_urls=unique(out.page_urls).slice(0,15);
    out.location_source=out.page_urls.some(v=>mapLinks.has(v))?"sitemap":out.page_urls.length?"on-site link":"";
    out.location_pages=out.page_urls.length?"found":out.scanned>0&&(out.sitemap_read||out.scanned>1)?"none_found":"unknown";
    if(addresses.size)out.location_count_evidence.push("Structured street addresses on sampled pages: "+[...addresses].slice(0,4).join(" | "));
    out.multi_location=multiple?true:single&&!ambiguous&&addresses.size<=1?false:null;
    out.status=out.scanned?(out.sitemap_read||out.scanned>1?"ok":"limited"):out.sitemap_read?"sitemap_only":"unavailable";
    out.location_count_evidence=unique(out.location_count_evidence).slice(-10);
    out.award_mentions=unique(out.award_mentions).slice(0,10);
    out.owner_evidence=unique(out.owner_evidence).slice(0,8);
    return out;
  }finally{clearTimeout(timer);}
}
