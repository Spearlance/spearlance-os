type Row=Record<string,any>
export function site(raw:unknown, page=false):string {
 if(typeof raw!=='string'||!raw.trim()||/[,\\\s]/.test(raw)) return ''
 const v=raw.trim().replace(/^sc-domain:/i,'')
 try {
  const u=new URL(/^https?:\/\//i.test(v)?v:'https://'+v)
  if(u.port||u.username||u.password||!u.hostname.includes('.')||(!page&&(u.pathname!=='/'||u.search||u.hash)))return ''
  return u.hostname.toLowerCase().replace(/^www\./,'')
 } catch {return ''}
}
export function roster(clients:Row[],accounts:Row[],profiles:Row[]) {
 const out=new Map<string,string[]>()
 for (const c of clients){
  if(['ABC Company','Stripe Test','Unassigned'].includes(c.name))continue
  const keys=(values:unknown[])=>[...new Set(values.map(v=>site(v)).filter(Boolean))]
  const domains=keys([c.domain,c.website_url])
  const configured=keys(accounts.filter(x=>x.client_id===c.id).map(x=>x.account_id))
  const fallback=keys(profiles.filter(x=>x.client_id===c.id).map(x=>x.website_url))
  const targets=domains.length?domains:configured.length?configured:fallback
  out.set(c.id,targets.length===1?targets:[])
 }
 const hosts=[...out.values()].flat()
 for(const [id,[host]] of out) if(hosts.filter(h=>h===host).length!==1) out.set(id,[])
 return out
}
export function choose(raw:string[],domain:string){
 const candidates=[...new Set(raw.filter(x=>domain && site(x)===domain))]
 const score=(v:string)=>/^sc-domain:/i.test(v)?0:/^https:\/\/www\./i.test(v)?1:/^https:/i.test(v)?2:/^http:/i.test(v)?4:3
 return candidates.sort((x,y)=>score(x)-score(y)||y.length-x.length||x.localeCompare(y))[0]
}
export const datePlus=(d:string,n:number)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
export function dateOK(d:string){
 return typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&datePlus(d,0)===d
}
export function dataRows(rows:Row[],provider:string,report:string,property:string,from:string,to:string){
 const google=provider==='google_ai', seen=new Set(), result:Row[]=[]
 const count=(v:unknown)=>{
  if(typeof v!=='number' && !(typeof v==='string' && /^\d+(\.0+)?$/.test(v)))throw Error('invalid count')
  if(!Number.isSafeInteger(Number(v))||Number(v)<0)throw Error('invalid count')
  return Number(v)
 }
 for(const r of rows){
  const a=r.account_id||r.account_name
  if(!site(a))throw Error('missing account')
  const normalize=(v:string)=>v.toLowerCase().replace(/\/$/,'').replace(/^sc-domain:/,'')
  if(normalize(a)!==normalize(property))continue
  if(google){
   if(!r.search_type)throw Error('missing scope')
   if(String(r.search_type).toLowerCase()!=='web')continue
  }
  const day=r.date
  if(!dateOK(day)) throw Error('invalid date')
  const end=google||report==='daily'?day:datePlus(day,6)
  if(day<from||end>to)continue
  const key=report==='daily'?'':r[report]
  if(typeof key!=='string'||(report!=='daily'&&!key.trim())||key.includes('\0')) throw Error('missing dimension')
  if(report==='page'&&(!/^https?:\/\//i.test(key)||site(key,true)!==site(property)))continue
  const id=day+'|'+key
  if(seen.has(id))throw Error('duplicate row')
  seen.add(id)
  const pos=google||report==='daily'||r.position==null?null:Number(r.position)
  if(pos!=null&&(!Number.isFinite(pos)||pos<0))throw Error('invalid position')
  result.push({period_start:day,period_end:end,dimension_key:key,clicks:count(google?r.gen_ai_clicks:r.clicks),
   impressions:count(google?r.gen_ai_impressions:r.impressions),avg_position:pos})
 }
 return result
}
