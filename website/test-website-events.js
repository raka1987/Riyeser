// Phase 4: riyeser.com tells HQ about page views and button presses (download, start free, buy, contact) with no cookies
// and nothing personal, and sends nothing with Do Not Track. The pages are served locally as riyeser.com (the tracker
// only runs there) and the database calls are caught, so nothing leaves the machine.
// Run: build the site, serve website/public on 8090, then `node website/test-website-events.js`.
const { chromium } = require('playwright');
let failed = 0; const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
(async () => { const b = await chromium.launch({ args: ['--host-resolver-rules=MAP riyeser.com:80 127.0.0.1:8090'] });
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'; const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, userAgent: UA }); const sent = [];
  await ctx.route(/^https?:\/\/(?!riyeser\.com|127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/supabase\.co\/rest\/v1\/rpc\/track_(event|visit)/, (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); sent.push([r.request().url().split('/').pop(), JSON.parse(r.request().postData())]); r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }); });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); pg.on('console', (m) => { if (/Refused|Content Security/.test(m.text())) errs.push(m.text()); });
  await pg.goto('http://riyeser.com/programs/pos.html'); await pg.waitForTimeout(500);
  const click = async (sel) => { await pg.evaluate((sel) => { const a = document.querySelector(sel); if (!a) throw new Error('no ' + sel); a.addEventListener('click', (e) => e.preventDefault(), { once: true }); a.click(); }, sel); await pg.waitForTimeout(250); };
  await click('a[href*="download/pos.html"]');
  await click('a[href*="/account/?signup&add="]');   // a program's Start your free trial (the header's has no program)
  await pg.goto('http://riyeser.com/pricing.html'); await pg.waitForTimeout(400); await click('#calcpay');
  await click('a[href*="/account/?contact"]');
  const got = sent.map(([u, b]) => u + ':' + (b.k || 'visit') + ':' + (b.pr || ''));
  const want = ['track_visit:visit:', 'track_event:download_click:pos', 'track_event:trial_click:pos', 'track_visit:visit:', 'track_event:buy_click:basic', 'track_event:contact_click:'];
  check(JSON.stringify(got) === JSON.stringify(want), 'page views and button presses are sent, each with its kind and product: ' + got.join(', '));
  check(sent.every(([, b]) => !JSON.stringify(b).match(/@|cookie|token/i)), 'nothing personal is sent');
  check(!errs.length, 'no page errors or blocked requests ' + errs.join(' | '));
  // Do Not Track: nothing sent
  const c2 = await b.newContext({ userAgent: UA }); const sent2 = []; await c2.route(/supabase\.co/, (r) => { sent2.push(1); r.fulfill({ status: 204 }); });
  const p2 = await c2.newPage(); await p2.addInitScript(() => { Object.defineProperty(navigator, 'doNotTrack', { get: () => '1' }); Object.defineProperty(navigator, 'webdriver', { get: () => false }); }); await p2.goto('http://riyeser.com/programs/pos.html'); await p2.waitForTimeout(300);
  await p2.evaluate(() => { const a = document.querySelector('a[href*="download/pos.html"]'); a.addEventListener('click', (e) => e.preventDefault(), { once: true }); a.click(); }); await p2.waitForTimeout(300);
  check(sent2.length === 0, 'with Do Not Track on, nothing is sent');
  await b.close();
  console.log(failed ? `${failed} WEBSITE EVENT CHECK(S) FAILED` : 'ALL WEBSITE EVENT CHECKS PASSED'); process.exit(failed ? 1 : 0); })();
