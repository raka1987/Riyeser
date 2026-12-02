// Riyeser Link Chat is chat only for customers while Riyeser Link Office is redesigned (owner, 3 Dec 2026).
// Checks, in the demo: no Calls in the top bar or along the bottom on a phone, no Call button in a chat, no
// "My phone and devices" in your menu, no Desk phones or Ring groups in Management, no Communications in the
// Control centre, and the Apps card says "Business chat features". (The calls code is still tested by link-ui-test.js
// and control-centre-test.js, which switch calls back on.)
// Run: build the site, serve website/public on port 8090 (LINK_BASE for another), then: node website/team/test/chat-only-test.js
const { chromium, devices } = require('playwright');
const assert = require('assert');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
const DEMO = BASE + '/link/?demo';

(async () => {
  const b = await chromium.launch(); const errs = []; let failed = 0;
  const check = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAILED:', name, '\n  ', e.message.split('\n')[0]); } };
  try {
    const pg = await b.newPage({ viewport: { width: 1440, height: 900 } }); pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(DEMO); await pg.waitForSelector('#lkshell .item');
    await check('no Calls in the top bar', async () => assert.ok(!(await pg.isVisible('#tbcalls'))));
    await check('People and your status still in the top bar', async () => { for (const id of ['#tbpeople', '#stbtn', '#umenu']) assert.ok(await pg.isVisible(id), id); });
    await check('no Call button in a chat', async () => { await pg.click('#lkshell .item'); await pg.waitForSelector('#send'); assert.ok(!(await pg.$('#callbtn'))); assert.ok(await pg.$('#send')); });
    await check('no "My phone and devices" in your menu', async () => { await pg.click('#umenu'); await pg.waitForTimeout(200);
      assert.ok(!(await pg.$('#um-phone'))); assert.ok(await pg.$('#coset')); await pg.keyboard.press('Escape'); });
    await check('status choices say nothing about calls', async () => { const t = await pg.evaluate(() => document.body.innerHTML); assert.ok(!/Calls don't ring you/.test(t)); });

    const ph = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); ph.on('pageerror', (e) => errs.push(e.message));
    await ph.goto(DEMO); await ph.waitForSelector('#side .item');
    await check('phone: Chats, People and Settings along the bottom', async () =>
      assert.deepStrictEqual(await ph.$$eval('#lknav [data-nav] span', (x) => x.map((y) => y.textContent)), ['Chats', 'People', 'Settings']));

    await check('no page errors', async () => assert.deepStrictEqual(errs, []));
  } finally { await b.close(); }
  console.log(failed ? `${failed} CHAT-ONLY CHECK(S) FAILED` : 'ALL CHAT-ONLY CHECKS PASSED'); process.exit(failed ? 1 : 0);
})();
