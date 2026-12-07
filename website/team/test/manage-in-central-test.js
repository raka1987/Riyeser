// The Windows Link Chat app doesn't show the Control centre pages: Management opens in Riyeser Central (owner,
// 7 Dec 2026). In the app (its user agent says "RiyeserLinkChatApp/…"), every way into Management asks the app to open
// Central (window.open('riyeser-central:admin/<section>')) and shows a one-line note; in a normal browser (riyeser.com/link
// for people without Central) Management is still there. And the Control centre's Settings → View choice is gone.
// Run: build the site, serve website/public on port 8090 (LINK_BASE for another), then: node website/team/test/manage-in-central-test.js
const { chromium } = require('playwright');
const assert = require('assert');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
const DEMO = BASE + '/link/?demo';
const APP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) riyeser-team/1.1.4 Chrome/130.0.0.0 Electron/33.0.0 Safari/537.36 RiyeserLinkChatApp/1.1.4';

(async () => {
  const b = await chromium.launch(); const errs = []; let failed = 0;
  const check = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAILED:', name, '\n  ', e.message.split('\n')[0]); } };
  const open = async (ua) => {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, ...(ua ? { userAgent: ua } : {}) });
    await ctx.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
    const pg = await ctx.newPage(); pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(DEMO); await pg.waitForSelector('#lkshell .item'); return pg;
  };
  try {
    const app = await open(APP_UA);
    await check('in the app: Management opens Riyeser Central at the overview, and no Control centre page shows', async () => {
      await app.evaluate(() => window.RiyeserTeam.setNav('manage')); await app.waitForTimeout(300);
      assert.deepStrictEqual(await app.evaluate(() => window.__opened), ['riyeser-central:admin/overview']);
      assert.ok(!(await app.$('#mgopen, #mglocked, #mgcode')), 'no Management page');
      assert.match(await app.textContent('body'), /Opening the Control centre in Riyeser Central\. Not on this PC\? Download Riyeser Central/);
    });
    await check('in the app: the menu says where Management opens, and clicking it opens Central', async () => {
      await app.click('#umenu'); await app.waitForSelector('#um-mgmt');
      assert.match(await app.textContent('#um-mgmt'), /Opens in Riyeser Central/);
      await app.click('#um-mgmt'); await app.waitForTimeout(200);
      assert.strictEqual((await app.evaluate(() => window.__opened)).length, 2);
      assert.ok(!(await app.$('#mgopen, #mglocked')));
    });
    await check('in the app: Settings → Management → Open does the same', async () => {
      await app.evaluate(() => window.RiyeserTeam.setNav('settings')); await app.waitForSelector('#set-mgmt');
      await app.click('#set-mgmt'); await app.waitForTimeout(200);
      assert.strictEqual((await app.evaluate(() => window.__opened)).length, 3);
      assert.ok(!(await app.$('#mgopen, #mglocked')));
    });
    await app.context().close();

    const web = await open(null);
    await check('in a browser (riyeser.com/link): Management is still there, and Central isn\'t asked', async () => {
      await web.click('#umenu'); await web.waitForSelector('#um-mgmt'); assert.ok(!/Opens in Riyeser Central/.test(await web.textContent('#um-mgmt')));
      await web.keyboard.press('Escape');
      await web.evaluate(() => window.RiyeserTeam.setNav('manage')); await web.waitForSelector('#mgcode');
      await web.fill('#mgcode', '123456'); await web.click('#mgunlock'); await web.waitForSelector('#mgopen');
      assert.deepStrictEqual(await web.evaluate(() => window.__opened), []);
    });
    await check('in a browser: Settings has no "View" tab and no Simple/Full choice any more', async () => {
      await web.evaluate(() => { document.querySelector('#mgopen [data-cc-nav="settings"]').click(); }); await web.waitForTimeout(300);
      const tabs = await web.$$eval('#mgopen .cc-tab', (x) => x.map((e) => e.textContent.trim()));
      assert.ok(tabs.length && !tabs.includes('View'), tabs.join(', '));
      assert.ok(!(await web.$('#mgopen [data-cc-view]')) && !/How much the Control centre shows/.test(await web.textContent('#mgopen')));
    });
    await web.context().close();
    await check('no page errors', async () => assert.deepStrictEqual(errs, []));
  } finally { await b.close(); }
  if (failed) { console.log(`${failed} FAILED`); process.exit(1); }
  console.log('ALL MANAGE-IN-CENTRAL TESTS PASSED');
})();
