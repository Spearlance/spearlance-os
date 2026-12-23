import assert from 'node:assert/strict'
import test from 'node:test'
import { choose, dataRows, roster, site } from './core.ts'
const url='https://www.client.example/'
const google={account_id:url,date:'2026-06-01',search_type:'web',gen_ai_clicks:'1',gen_ai_impressions:'20'}
const read=rows=>dataRows(rows,'google_ai','daily',url,'2026-05-18','2026-06-30')
test('Google AI slices never combine with other sources or ordinary clicks',()=>{
 const got=read([google,{...google,search_type:'discover'},{...google,search_type:'webMultimodal'},{...google,account_id:'https://other.example/'}])
 assert.equal(got.length,1)
 assert.equal(got[0].clicks,1)
 assert.equal(got[0].impressions,20)
 assert.throws(()=>read([{...google,gen_ai_clicks:null,clicks:41}]))
 assert.throws(()=>read([google,google]))
 assert.throws(()=>read([{...google,search_type:''}]))
 assert.equal(read([{...google,gen_ai_clicks:0}])[0].clicks,0)
})
test('exact normalized domains and conflicts',()=>{
 assert.equal(site('sc-domain:client.example'),site(url))
 assert.equal(choose([url,url.slice(0,-1)],'client.example'),url)
 assert.equal(site('https://other.example/client.example'),'')
 assert.equal(site('https://client.example@else.example/'),'')
 const sites=roster([{id:'a',domain:'client.example'},{id:'b',website_url:url}],[],[])
 assert.deepEqual([...sites.values()],[[],[]])
 assert.deepEqual(roster([{id:'z',domain:'site.example',website_url:url}],[],[]).get('z'),[])
})
test('Bing weekly periods stay intact and partial weeks excluded',()=>{
 const rows=[{account_id:url,date:'2026-05-25',query:'tennis',clicks:1,impressions:3,position:2}]
 const query=to=>dataRows(rows,'bing_search','query',url,'2026-05-18',to)
 assert.equal(query('2026-05-30').length,0)
 assert.equal(query('2026-05-31')[0].period_end,'2026-05-31')
})
test('Google page facts cannot leak across hosts',()=>{
 const pages=dataRows([{...google,page:'https://other.example/'}],'google_ai','page',url,'2026-05-18','2026-06-30')
 assert.equal(pages.length,0)
})
