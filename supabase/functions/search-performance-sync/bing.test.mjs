import {test} from "node:test";
import assert from "node:assert/strict";
import {parseBing, parseBingAI} from "./bing.ts";
const row = {Date:"/Date(1316156400000-0700)/",Clicks:15,Impressions:100};
const ranks = (...d) => parseBing("GetRankAndTrafficStats",{d});
const ai = (input,kind="daily")=>parseBingAI(input,kind,"2026-01-01","2026-12-31");
test("only verified sites with safe HTTP URLs",()=>{
  const good={Url:"https://example.org/sub/",IsVerified:true};
  assert.deepEqual(parseBing("GetUserSites",{d:[good,{Url:"https://else.org",IsVerified:false}]}),[good.Url]);
  for (const bad of [{Url:"http://abc"}, {...good,Url:"javascript:bad"}, {...good,Url:"https://ab:cd@example.org"}]) assert.throws(()=>parseBing("GetUserSites",{d:[bad]}));
  assert.throws(()=>parseBing("GetUserSites",{d:[good,good]}));
});
test("daily results honor WCF offsets across days",()=>{
  assert.deepEqual(ranks(row),[{metric_date:"2011-09-16",dimension_key:"",clicks:15,impressions:100,avg_position:null}]);
  assert.equal(ranks({...row,Date:"/Date(1316156400000-0800)/"})[0].metric_date,"2011-09-15");
  assert.equal(ranks({...row,Date:"/Date(1316156400000)/"})[0].metric_date,"2011-09-16");
  assert.equal(ranks({...row,Date:"2026-02-11T23:30:00-07:00"})[0].metric_date,"2026-02-11");
});
test("page and query use weekly key and impression position",()=>{
  const r={...row,Query:"https://example.org/a?b=c",AvgImpressionPosition:5.7,AvgClickPosition:6.1};
  assert.deepEqual(parseBing("GetPageStats",{d:[r]})[0],{metric_date:"2011-09-16",dimension_key:r.Query,clicks:15,impressions:100,avg_position:5.7});
  assert.equal(parseBing("GetQueryStats",{d:[{...r,Query:"two words"}]})[0].dimension_key,"two words");
  assert.throws(()=>parseBing("GetPageStats",{d:[{...r,Query:"two words"}]}));
});
test("reject malformed API response, duplicates, non-counts and invalid dates",()=>{
  for(const d of [null,[],{}, {error:"bad",d:[]}, {d:[{}]}, {d:[row,row]}]) assert.throws(()=>parseBing("GetRankAndTrafficStats",d));
  for(const value of [-1,0.33,NaN,"",null,undefined,9007199254740992]) assert.throws(()=>ranks({...row,Clicks:value}));
  for(const Date of ["2026-02-30","/Date(123+2361)/","xx"]) assert.throws(()=>ranks({...row,Date}));
});
test("daily export with BOM, quoted columns, zeroes and grouped counts",()=>{
  const result = ai('\uFEFF"Date","Cited pages","Total citations"\r\n2026-10-01,9,"1,202"\r\n2026-10-02,0,0\r\n');
  assert.deepEqual(result[0],{period_start:"2026-10-01",period_end:"2026-10-01",dimension_key:"",citations:1202,cited_pages:9});
  assert.equal(result[1].citations,0);
});
test("page and query retain interval and literal content",()=>{
  assert.deepEqual(ai('Grounding queries,Citations\n"Is ""A, B"" helpful?",7','query'), [{period_start:"2026-01-01",period_end:"2026-12-31",dimension_key:'Is "A, B" helpful?',citations:7,cited_pages:null}]);
  assert.equal(ai("Page URL;Citations\nhttps://example.org;12","page")[0].dimension_key,"https://example.org");
});
test("resolve dates only when unambiguous",()=>{
  assert.equal(ai("Date,Citations\n02/21/2026,3\n02/04/2026,4")[1].period_start,"2026-02-04");
  assert.equal(ai("Date,Citations\n21/02/2026,3\n02/04/2026,4")[1].period_start,"2026-04-02");
  assert.throws(()=>ai("Date,Citations\n02/04/2026,4"));
  assert.throws(()=>ai("Date,Citations\n2025-12-31,4"));
  assert.throws(()=>parseBingAI("Date,Citations\n2026-02-01,2","daily","2026-03-01","2026-02-01"));
});
test("reject unfamiliar columns, duplicate keys and invalid data",()=>{
  for (const bad of ["", "Date,Citations\n", "Date,Citations,Citations\n2026-01-01,2,2","Date,Citations,Bogus\n2026-01-01,2,2","Date,Citations\n2026-01-01,3\n2026-01-01,7","Date,Citations\n2026-01-01,","Date,Citations\n2026-01-01,-1","Date,Citations\n2026-01-01,0,1",'Date,Citations\n"2026-01-01,0']) assert.throws(()=>ai(bad));
});
