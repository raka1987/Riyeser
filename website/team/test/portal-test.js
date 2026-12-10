// The customer portal (owner, 9 Dec 2026): riyeser.com/link after logging in. In the demo (two-step off, as for every
// customer), checks each tab and that its actions use the real calls: My Apps; Team (add a member by email with chosen
// apps, an app switched off for a person, invitation shown); Billing (?demo&billing: search, filter, receipt); Refunds
// (choose the payment in dispute); Access codes (a one-person join code); Support (a new request is listed).
// Run: build the site, serve website/public on port 8090 (LINK_BASE for another), then: node website/team/test/portal-test.js
// (CHROME_PATH to use an installed Chrome instead of Playwright's own browser.)
const { chromium } = require('playwright');
const assert = require('assert');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';

(async () => {
  const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}); const errs = []; let failed = 0;
  const check = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAILED:', name, '\n  ', e.message.split('\n')[0]); } };
  const open = async (url, w = 1440) => { const p = await b.newPage({ viewport: { width: w, height: 900 } }); await p.addInitScript(() => { globalThis.__RIYESER_TWO_STEP_OFF = true; });
    p.on('pageerror', (e) => errs.push(e.message)); await p.goto(BASE + url); await p.waitForTimeout(2200); return p; };
  try {
    await check('My Apps is the home page, with Invoices and POS', async () => { const p = await open('/link/?demo'); assert.equal(await p.textContent('.pt-head h1'), 'My Apps');
      assert.deepEqual(await p.$$eval('.pt-app', (a) => a.map((x) => x.dataset.app)), ['invoices', 'pos']); assert.ok(await p.isVisible('.pt-need')); });
    await check('My Apps counts only the people who can use each app, before Team is opened', async () => {
      const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => errs.push(e.message));
      await p.addInitScript(() => { globalThis.__RIYESER_TWO_STEP_OFF = true; sessionStorage.setItem('riyeser.demo.access', JSON.stringify({ 'u-jordan': { programs: ['invoices'] } })); });
      await p.goto(BASE + '/link/?demo'); await p.waitForTimeout(2200);
      const used = (app) => p.$eval(`.pt-app[data-app=${app}] .pt-stats div:nth-child(2) b`, (x) => Number(x.textContent));
      const inv = await used('invoices'); const pos = await used('pos'); assert.equal(pos, inv - 1, `Invoices ${inv}, POS ${pos}`);
      await p.evaluate(() => { location.hash = 'team'; }); await p.waitForTimeout(1000);
      assert.equal(await p.$eval('[data-acc="u-jordan"][data-mod="pos"]', (x) => x.getAttribute('aria-pressed')), 'false'); });
    await check('Team: add a member by email, with the apps chosen', async () => { const p = await open('/link/?demo#team'); assert.ok(await p.$eval('#ptaddf', (f) => f.hidden));
      await p.click('#ptadd'); await p.fill('#ptaddf [name=name]', 'Tom Wright'); await p.fill('#ptaddf [name=email]', 'tom@sample.test'); await p.selectOption('#ptaddf [name=job]', 'bookkeeper');
      await p.click('#ptaddf label.pt-chip:has(input[value=pos])'); await p.click('#ptaddf .btn.p'); await p.waitForTimeout(1200);
      const row = await p.innerText('.pt-pend'); assert.ok(/Tom Wright/.test(row) && /tom@sample.test/.test(row), row);
      assert.deepEqual(await p.$$eval('.pt-pend .pt-chip', (c) => c.map((x) => `${x.textContent}:${x.getAttribute('aria-pressed')}`)), ['Invoices:true', 'POS:false']); });
    await check('Team: switch an app off for a person', async () => { const p = await open('/link/?demo#team'); const sel = '[data-acc="u-sam"][data-mod="pos"]';
      assert.equal(await p.getAttribute(sel, 'aria-pressed'), 'true'); await p.click(sel); await p.waitForTimeout(1000); assert.equal(await p.getAttribute(sel, 'aria-pressed'), 'false'); });
    await check('Billing: search, filter and receipt; no refund button on each payment', async () => { const p = await open('/link/?demo&billing#billing');
      assert.equal(await p.$$eval('#ptpays tr', (r) => r.length), 6); await p.fill('#ptq', 'pos'); await p.waitForTimeout(200); assert.equal(await p.$$eval('#ptpays tr', (r) => r.length), 3);
      await p.fill('#ptq', ''); await p.click('[data-pf=inv]'); await p.waitForTimeout(300); assert.equal(await p.$$eval('#ptpays tr', (r) => r.length), 1);
      await p.click('[data-pf=all]'); await p.waitForTimeout(300); assert.ok(await p.isVisible('[data-rcpt2="P-1048"]')); assert.equal(await p.$$eval('[data-rf]', (x) => x.length), 0); });
    await check('Refunds: one tab; choose the payment in dispute, and the request is listed', async () => { const p = await open('/link/?demo&billing#refunds');
      const opts = await p.$$eval('#ptrf [name=pay] option', (o) => o.map((x) => x.value).filter(Boolean)); assert.deepEqual(opts, ['P-1048', 'P-1047', 'P-0992', 'P-0991']);
      await p.selectOption('#ptrf [name=pay]', 'P-1047'); await p.selectOption('#ptrf [name=reason_category]', 'cancelled'); await p.fill('#ptrf [name=explanation]', 'I cancelled POS on 2 December.');
      await p.click('#ptrf .btn.p'); await p.waitForTimeout(1200);
      const t = await p.innerText('.pt-two section'); assert.ok(/P-1047/.test(t) && /Sent/.test(t), t);
      assert.ok(!(await p.$$eval('#ptrf [name=pay] option', (o) => o.map((x) => x.value))).includes('P-1047')); });
    await check('Access codes: Business ID and a new one-person join code', async () => { const p = await open('/link/?demo#codes'); assert.ok(/RIY-/.test(await p.innerText('.pt-codes .pt-code')));
      const n = await p.$$eval('.pt-code.sm', (c) => c.length); await p.fill('#ptcodef [name=name]', 'Lia Brown'); await p.click('#ptcodef .btn.p'); await p.waitForTimeout(1000);
      assert.equal(await p.$$eval('.pt-code.sm', (c) => c.length), n + 1); });
    await check('Support: a new request is listed', async () => { const p = await open('/link/?demo#support'); await p.fill('#ptticket [name=subject]', 'Printer not printing');
      await p.fill('#ptticket [name=message]', 'It stopped this morning.'); await p.click('#ptticket .btn.p'); await p.waitForTimeout(1200); assert.equal(await p.textContent('[data-ticket] b'), 'Printer not printing'); });
    await check('Account: business details and Business ID', async () => { const p = await open('/link/?demo#account'); assert.ok(await p.isVisible('#hco')); assert.ok(await p.isVisible('#hcp')); });
    await check('phone: the menu wraps above My Apps', async () => { const p = await open('/link/?demo', 390); assert.ok(await p.isVisible('.pt-nav[href="#team"]')); assert.ok(await p.isVisible('.pt-app')); });
    await check('no script errors', async () => assert.deepEqual(errs, []));
  } finally { await b.close(); }
  console.log(failed ? `${failed} FAILED` : 'ALL PORTAL TESTS PASSED'); process.exit(failed ? 1 : 0);
})();
