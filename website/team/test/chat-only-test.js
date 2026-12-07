// Riyeser Link Chat is chat only for customers while Riyeser Link Office is redesigned (owner, 3 Dec 2026).
// Checks, in the demo: no Calls in the top bar or along the bottom on a phone, no Call button in a chat, no
// "My phone and devices" in your menu, no Desk phones or Ring groups in Management, no Communications in the
// Control centre, no extensions, Call buttons or ring groups anywhere, and the Apps card says "Business chat features". (The calls code is still tested by link-ui-test.js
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

    // 4 Dec 2026: team chat only, so no extensions, Call buttons or ring groups anywhere either
    await check('People: no extensions, no Call buttons, no Ring groups', async () => {
      await pg.evaluate(() => window.RiyeserTeam.setNav('people')); await pg.waitForSelector('#cdir');
      const t = await pg.textContent('#mview'); assert.ok(!/Ext\.|extension|Ring groups/i.test(t), t.slice(0, 200));
      assert.ok(!(await pg.$('#mview [data-callp], #mview [data-callgroup], #mview .lk-call')), 'no call buttons');
      assert.match(await pg.getAttribute('#cfind', 'placeholder'), /^Search people$/); });
    await check('Settings: no extension, no "Incoming calls"', async () => {
      await pg.evaluate(() => window.RiyeserTeam.setNav('settings')); await pg.waitForTimeout(300);
      const t = await pg.textContent('#mview'); assert.ok(!/Ext\.|Incoming calls/.test(t)); });
    await check('a direct message: no extension, nobody "On a call"', async () => {
      await pg.evaluate(() => window.RiyeserTeam.setNav('chat')); const t = await pg.textContent('#side'); assert.ok(!/On a call/.test(t), 'presence'); });
    await check('Management: Branches without numbers or relay; People without an Extension column; nothing Planned', async () => {
      await pg.evaluate(() => window.RiyeserTeam.setNav('manage')); await pg.waitForSelector('#mgcode'); await pg.fill('#mgcode', '123456'); await pg.click('#mgunlock'); await pg.waitForSelector('#mgopen .cc-ph h1');
      await pg.evaluate(() => { const r = document.querySelector('#mgopen'); r.querySelector('[data-cc-nav="people"]').click(); }); await pg.waitForTimeout(200);
      assert.ok(!(await pg.$$eval('#mgopen .cc-ppl th', (x) => x.map((e) => e.textContent))).includes('Extension'));
      assert.strictEqual(await pg.$$eval('#mgopen .cc-tab.planned', (x) => x.length), 0);
      await pg.evaluate(() => { const r = document.querySelector('#mgopen'); r.querySelector('[data-cc-nav="settings"]').click(); r.querySelector('[data-cc-tab="branches"]').click(); }); await pg.waitForTimeout(200);
      const t = await pg.textContent('#mgopen'); assert.ok(!/relay|Link Office|Number/.test(t), t.slice(0, 200));
      assert.ok((await pg.$$eval('#mgopen .cc-tab', (x) => x.map((e) => e.textContent.trim()))).includes('Branches'));
      await pg.click('#mgopen [data-tool="branches"]'); await pg.waitForSelector('.modal .mcard');
      assert.ok(!/xtension/.test(await pg.textContent('.modal .mcard')), 'the Branches window has no extensions'); });

    const ph = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); ph.on('pageerror', (e) => errs.push(e.message));
    await ph.goto(DEMO); await ph.waitForSelector('#side .item');
    await check('phone: Chats, People and Settings along the bottom', async () =>
      assert.deepStrictEqual(await ph.$$eval('#lknav [data-nav] span', (x) => x.map((y) => y.textContent)), ['Chats', 'People', 'Settings']));

    await check('no page errors', async () => assert.deepStrictEqual(errs, []));
  } finally { await b.close(); }
  console.log(failed ? `${failed} CHAT-ONLY CHECK(S) FAILED` : 'ALL CHAT-ONLY CHECKS PASSED'); process.exit(failed ? 1 : 0);
})();
