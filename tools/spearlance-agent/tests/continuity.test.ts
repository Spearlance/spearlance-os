import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { approvedRules, earlierDiscussion, linkedWork, sensitive } from "../agent/lib/continuity.ts";

const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const binding = { scope: a, session: "current_session", user: "11111111-1111-4111-8111-111111111111" };
const at = "2026-12-16T12:00:00.000+00:00";

test("opening work is small, active, non-sensitive, explicitly partial and limited to the selected account", () => {
  const row = {client_id:a,module_key:"seo",title:"Check page",description:"private",sync_state:"confirmed",work_state:"open",updated_at:at};
  const sample = linkedWork([
    {...row,client_id:b}, {...row,module_key:"unassigned"}, {...row,work_state:"complete"}, {...row,work_state:"cancelled"},
    {...row,title:"patient: protected"}, {...row,updated_at:"unknown"}, null, ...Array(6).fill(row),
  ],a,["seo"]);
  assert.equal(sample.status,"partial");
  assert.equal(sample.tasks?.length,3);
  assert.deepEqual(sample.tasks?.[0],{module_key:"seo",title:"Check page",sync_state:"confirmed",work_state:"open",updated_at:at});
  assert.deepEqual(linkedWork(null,a,[]),{status:"unavailable"});
  assert.deepEqual(linkedWork([],a,[]).tasks,[]);
});

test("only current approved feedback from the exact source survives and long rules cannot erase short corrections", () => {
  const row = {client_id:a, state:"approved", kind:"correction", text:"Use one location per page", reason:"Avoid ambiguity"};
  const rules = approvedRules([
    ...["proposed","unverified","rejected","retired"].map(state => ({...row,state})), {...row,client_id:null},
    {...row,client_id:b}, {...row,reason:"token=private"}, {...row,text:"x".repeat(500)}, row,
  ],a,200);
  assert.deepEqual(rules,{rules:[{kind:row.kind,text:row.text,reason:row.reason}],partial:true});
  assert.deepEqual(approvedRules([row],null,400).rules,[]);
  assert.deepEqual(approvedRules([],a,400),{rules:[],partial:false});
  assert.throws(() => approvedRules(null,a,400));
  const longest = {...row,kind:"approved_example",text:"x".repeat(4000),reason:"y".repeat(1000)};
  assert.equal(approvedRules([longest],a).rules[0].text.length,4000);
  assert.equal(approvedRules([{...longest,client_id:null}],null).rules[0].reason.length,1000);
  assert.equal(approvedRules([longest,row],a).partial,true);
  assert.equal(sensitive("x".repeat(60000)),false);
});

test("recall never sends a sensitive query or a request in comparison mode",async t => {
  let sent = 0;
  t.mock.method(globalThis,"fetch",async () => { sent++; return Response.json({}); });
  for (const q of ["token=private","person@example.test","555 123 4567","dob: today","a".repeat(121)]) {
    assert.equal((await earlierDiscussion(binding,q)).status,"blocked");
  }
  assert.equal((await earlierDiscussion({...binding,scope:"agency"},"page")).status,"blocked");
  assert.equal(sent,0);
  assert.equal(sensitive("Review the service page"),false);
});

test("the server chooses a strict session binding and unavailable history cannot become a false negative",async t => {
  const saved = process.env.POC_BEARER;
  process.env.POC_BEARER = "disposable";
  t.after(() => { if (saved === undefined) delete process.env.POC_BEARER; else process.env.POC_BEARER = saved; });
  const m = {role:"user",at,thread:at,seq:2,content:"Use this page."};
  let response = Response.json({allowed:true,messages:[{...m,tool_refs:["omit"]},{...m,content:"secret: do not recall"},{...m,content:"[earlier discussion] note"}]});
  const calls: unknown[] = [];
  t.mock.method(globalThis,"fetch",async (url: string, options: RequestInit) => {
    calls.push([new URL(url).pathname, JSON.parse(String(options.body)),options.redirect]);
    return response;
  });
  const result = await earlierDiscussion(binding,"page");
  assert.equal(result.status,"ok");
  assert.deepEqual(result.messages,[m]);
  assert.deepEqual(calls,[["/functions/v1/agent-chat/recall",{...binding,query:"page"},"error"]]);
  for (const bad of [Response.json({allowed:false,messages:[m]}),Response.json({allowed:true,messages:[{...m,role:"system"}]}),
    Response.json({allowed:true,messages:Array(5).fill(m)}), new Response(null,{status:503}),new Response(null,{status:403})]) {
    response = bad;
    assert.deepEqual(await earlierDiscussion(binding,"page"),{status:"unavailable"});
  }
});

test("the installed skills stay with their intended roles and the two Doctrine files agree", () => {
  const root = new URL("../agent/",import.meta.url);
  const load = (file:string) => readFileSync(new URL(file,root),"utf8");
  const roles = [
    ["skills",["account-review","authority-review","campaign-review","client-continuity","fulfillment-review","pm-brief","production-plan","reporting-review","search-watch","seo-aeo-strategy","website-review"]],
    ["subagents/content/skills",["blog-writing","seo-doctrine","verified-answer-content-plan"]],
    ["subagents/qa/skills",["blog-qa","seo-doctrine","website-qa"]],
  ] as const;
  const routing = load("instructions/capabilities.md");
  for (const [path, names] of roles) {
    assert.deepEqual(readdirSync(new URL(path,root)).sort(),names);
    for (const name of names) {
      const text = load(path+"/"+name+"/SKILL.md");
      assert.match(text,/^---\s[^]*?^description: .+?\n[^]*?^---$/m);
      if (path === "skills") {
        assert.ok(routing.includes("`"+name+"`"));
        assert.match(text,/version: "\d+\.\d+"/);
        assert.ok(text.length<3500);
      }
    }
  }
  assert.equal(load("subagents/content/skills/seo-doctrine/SKILL.md"),load("subagents/qa/skills/seo-doctrine/SKILL.md"));
});
