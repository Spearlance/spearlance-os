const { chromium } = require('playwright');
const fs = require('fs');
const SEC='./secrets-not-in-repo/';
const OUT='./';
const BASE='http://127.0.0.1:8080';
const C2='00000000-0000-0000-0000-0000000000c2', C3='00000000-0000-0000-0000-0000000000c3';
const roles = (process.argv[2]||'fmm,web_designer,client,admin').split(',');
const acct={fmm:['zz-ff-fmm','pw_fmm'],web_designer:['zz-ff-designer','pw_wd'],client:['zz-ff-client','pw_client'],admin:['zz-ff-admin','pw_admin']};
const log=[];
(async()=>{
  const browser = await chromium.launch({ proxy:{ server:'http://127.0.0.1:36363', bypass:'127.0.0.1,localhost' } });
  for (const role of roles) {
    const ctx = await browser.newContext({ viewport:{width:1360,height:860}, deviceScaleFactor:2 });
    const page = await ctx.newPage();
    const shot = async (name)=>{ await page.waitForTimeout(1500); await page.screenshot({path:OUT+name+'.png'}); };
    const note = async (step, extra='')=>{
      const body=(await page.locator('body').innerText()).replace(/\s+/g,' ');
      const side=await page.locator('text=Fulfillment').count();
      log.push({role, step, url:page.url().replace(BASE,''), fulfillmentTextCount:side, extra, text:body.slice(0,2000)});
    };
    const go = async (path)=>{ await page.goto(BASE+path,{waitUntil:'domcontentloaded'}); await page.waitForTimeout(3500); };
    await go('/auth');
    await page.fill('#email', acct[role][0]+'@fulfillment-test.invalid');
    await page.fill('#password', fs.readFileSync(SEC+acct[role][1],'utf8').trim());
    await page.click('form button[type="submit"]');
    await page.waitForTimeout(6000);
    await note('after-login'); await shot(`${role}-01-after-login`);
    await go('/fulfillment'); await note('fulfillment-overview'); await shot(`${role}-02-fulfillment-overview`);
    await go('/fulfillment/seo'); await note('module-seo (active for Demo Construction)'); await shot(`${role}-03-module-seo`);
    if (role==='fmm' || role==='admin') {
      await go('/fulfillment/authority'); await note('module-authority (paused)'); await shot(`${role}-04-module-paused`);
      await go('/fulfillment/google-ads'); await note('module-google-ads (not granted / unavailable)'); await shot(`${role}-05-module-not-granted`);
    }
    if (role!=='admin') {
      await page.evaluate((id)=>localStorage.setItem('selectedClientId', id), C3);
      await go('/fulfillment'); await note('forced selectedClientId = Sunshine Dental (unassigned)', await page.evaluate(()=>localStorage.getItem('selectedClientId'))); await shot(`${role}-06-unassigned-client-attempt`);
      await go('/admin'); await note('admin page attempt'); await shot(`${role}-07-admin-attempt`);
    } else {
      await page.evaluate((id)=>localStorage.setItem('selectedClientId', id), C3);
      await go('/fulfillment'); await note('admin viewing Sunshine Dental'); await shot(`admin-06-other-client-overview`);
      await go('/admin'); await note('admin page'); await shot(`admin-07-admin-page`);
    }
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync('log.json', JSON.stringify(log,null,1));
  for (const l of log) console.log(`[${l.role}] ${l.step} -> ${l.url} | F:${l.fulfillmentTextCount} ${l.extra}\n    ${l.text.slice(0,330)}`);
})().catch(e=>{console.error(e); process.exit(1)});
