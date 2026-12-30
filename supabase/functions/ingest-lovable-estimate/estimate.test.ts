import {test} from "node:test";
import assert from "node:assert/strict";
import {channel,mapEstimate,receive} from "./estimate.ts";
const lead = { submission_id:"ef63429e-0315-47f1-a986-468840c785fe", created_at:"2026-01-01T12:34:56.123456Z",
  first_name:"Sample",phone:"+12025550101",project_type:"Driveway",project_zip:"03000",page_variant:"resurfacing",
  forward_status:"forwarded",utm_source:"google",utm_medium:"cpc",utm_campaign:"search" };
for(const [source,medium,expected] of [
  ["Google","cpc","google_ads"],["google","organic","organic"],["google_ads","","google_ads"],
  ["FB","paid-social","facebook_ads"],["ig","social","organic_social"],["Facebook","referral","referral"],
  ["bing","PPC","microsoft_ads"],["newsletter","email","email"],["","", "unattributed"],["unknown","cpc","other_paid"],
  ["linkedin","paid","linkedin_ads"],["direct","","direct"],["meta","cpm","facebook_ads"],
]) test(source + "/" + medium,()=>assert.equal(channel({utm_source:source,utm_medium:medium}),expected));
for(const click of ["gclid","wbraid","gbraid"]) test(click, () => assert.equal(channel({[click]:"click"}),"google_ads"));
test("allowlist and preserve time",()=>{
  const data=mapEstimate({...lead,client_id:"wrong",channel:"sms",status:"sale",sale_value:15})!;
  assert.equal(data.channel,"google_ads");
  assert.equal(data.occurred_at,lead.created_at);
  assert.equal(data.utm_campaign,"search");
  for(const key of ["client_id","status","sale_value","source_ref"]) assert.ok(!(key in data));
  for(const patch of [{is_test:true},{page_variant:"x"},{created_at:"not-a-date"},{phone:""},{submission_id:"test"}]) assert.equal(mapEstimate({...lead,...patch}),null);
});
const request = (token="a".repeat(64), body=JSON.stringify(lead)) => new Request("https://example.invalid",{
  method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body});
for(const [action,code] of [["inserted",200],["duplicate",200],["unauthorized",401],["unknown",503]] as const)
  test(action,async()=>{
    const response=await receive(request(),async (hash,data)=>{
      assert.match(hash,/^[a-f0-9]{64}$/);
      assert.notEqual(hash,"a".repeat(64));
      assert.equal(data.page_variant,"resurfacing");
      return action;
    });
    assert.equal(response.status,code);
    assert.deepEqual(await response.json(),{ok:code===200});
  });
test("reject malformed requests and fail closed",async()=>{
  const fail=async()=>{throw Error("do not echo errors")};
  assert.equal((await receive(request("invalid"),fail)).status,401);
  assert.equal((await receive(request(undefined,"{}"),fail)).status,422);
  assert.equal((await receive(request(undefined,"["),fail)).status,400);
  assert.equal((await receive(request(undefined,"a".repeat(65537)),fail)).status,413);
  assert.equal((await receive(request(),fail)).status,503);
});
