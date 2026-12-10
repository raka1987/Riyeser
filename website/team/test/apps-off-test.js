// No programs and no Riyeser Link Chat while Riyeser is rebuilt (owner, 9 Dec 2026). Checks, in the demo: logging in
// opens the account home (welcome, "New Riyeser apps are on the way", Account, Help) with no plans, applications,
// downloads, Billing or Apps; ?chat and the chat views go back to the home; sign-up doesn't offer a trial; the Control
// centre has no Applications or Billing (Shops only once the business has a shop online, shops-visible-test.js); HQ has no Products & pricing, Downloads or Products workspace.
// Run: build the site, serve website/public on port 8090 (LINK_BASE for another), then: node website/team/test/apps-off-test.js
// (CHROME_PATH to use an installed Chrome instead of Playwright's own browser.)
const { chromium } = require('playwright');
const assert = require('assert');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';

(async () => {
  const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}); const errs = []; let failed = 0;
  const check = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAILED:', name, '\n  ', e.message.split('\n')[0]); } };
  const open = async (url, w = 1280) => { const p = await b.newPage({ viewport: { width: w, height: 900 } }); p.on('pageerror', (e) => errs.push(e.message)); await p.goto(BASE + url); await p.waitForTimeout(2000); return p; };
  const NO_APPS = /Applications for your computer|Your applications|Download for Windows|Business Suite|Pro Tools|Start free trial|Get Riyeser Central|Riyeser Link Chat/;
  try {
    const pg = await open('/link/?demo');
    await check('logging in opens the account home, not chat', async () => { assert.ok(!(await pg.$('#lkshell'))); assert.ok(await pg.isVisible('.pt .pt-app')); assert.ok(await pg.isVisible('.pt-nav[href="#account"]')); });   // the customer portal, on My Apps
    await check('no plans, applications, downloads or chat on the home', async () => { const t = await pg.evaluate(() => document.body.innerText); assert.ok(!NO_APPS.test(t), (t.match(NO_APPS) || [])[0]); });
    await check('My Apps: each product with its trial state, Open and a download', async () => {
      await pg.waitForSelector('.pt-app[data-app]');
      assert.deepEqual(await pg.$$eval('.pt-app[data-app]', (a) => a.map((x) => x.dataset.app)), ['invoices', 'pos']);
      const t = await pg.innerText('.pt-apps'); assert.ok(/Free trial: 21 days left/.test(t), t); assert.ok(/Download it, then log in to it/.test(t), t);
      assert.equal(await pg.getAttribute('.pt-app[data-app=invoices] a.btn.p', 'href'), '/invoices/?ws=w-demo');
      assert.equal(await pg.getAttribute('.pt-app[data-app=pos] a.pt-more', 'href'), '/products/pos.html'); });
    await check('menu: My Apps, Team, Billing, Refunds, Access codes, Support, Account (no chat)', async () => assert.deepEqual(await pg.$$eval('.pt-nav > span:first-of-type', (a) => a.map((x) => x.textContent.trim())), ['My Apps', 'Team', 'Billing', 'Refunds', 'Access codes', 'Support', 'Account']));
    await check('no Apps or Billing sections', async () => { assert.ok(!(await pg.$('#cx-apps'))); assert.ok(!(await pg.$('#cx-billing'))); });
    await check('?chat goes to the home too', async () => { const p = await open('/link/?demo&chat'); assert.ok(!(await p.$('#lkshell'))); assert.ok(await p.isVisible('.pt .pt-app')); });
    await check('chat views go back to the home', async () => { await pg.evaluate(() => window.RiyeserTeam && window.RiyeserTeam.setNav && window.RiyeserTeam.setNav('chat')); await pg.waitForTimeout(500);
      assert.ok(!(await pg.$('#lkshell .item'))); assert.ok(await pg.isVisible('.pt .pt-app')); });
    await check('phone: the same home', async () => { const p = await open('/link/?demo', 390); assert.ok(await p.isVisible('.pt .pt-app')); const t = await p.evaluate(() => document.body.innerText); assert.ok(!NO_APPS.test(t)); });
    await check('sign-up offers an account, not a trial', async () => { const p = await open('/link/?signup'); const t = await p.evaluate(() => document.body.innerText);
      assert.ok(/Create your Riyeser account/.test(t), t.slice(0, 200)); assert.ok(!/free trial|30 days/i.test(t), (t.match(/.{0,30}(free trial|30 days).{0,30}/i) || [])[0]); });
    await check('HQ: no Products & pricing, Downloads or Products workspace', async () => { const p = await open('/hq/?demo'); await p.waitForTimeout(1500);
      const nav = await p.evaluate(() => (document.querySelector('#nav2') || document.body).innerText); assert.ok(!/Products & pricing|Downloads|Website listing/.test(nav), nav.match(/Products & pricing|Downloads|Website listing/));
      await p.goto(BASE + '/hq/?demo#/prices'); await p.waitForTimeout(1500); assert.ok(/Turned off while Riyeser is rebuilt/.test(await p.evaluate(() => document.body.innerText))); });
    await check('no script errors', async () => assert.deepEqual(errs, []));
  } finally { await b.close(); }
  console.log(failed ? `${failed} FAILED` : 'ALL APPS-OFF TESTS PASSED'); process.exit(failed ? 1 : 0);
})();
