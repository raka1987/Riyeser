// The website's Content-Security-Policy (a <meta> on every page built by build.mjs): nothing on the pages is refused,
// and what they do still works: the phone menu, the price calculator and its Buy links, the Help Centre search,
// "Sign in" to Riyeser Link, fonts and images, the hosted booking page (/book/), the signing page (/sign/); an injected inline script
// is refused.
// Run: build the site, serve website/public on 8090 (or LINK_BASE), then `node website/team/test/csp-test.js`. Exits 1 on failure.
const { chromium } = require('playwright');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch(); const errs = [];
  const open = async (path, w = 1280) => {
    const pg = await b.newPage({ viewport: { width: w, height: 900 } }); const refused = [];
    pg.on('pageerror', (e) => errs.push(path + ': ' + e.message));
    pg.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) refused.push(m.text().slice(0, 140)); });
    await pg.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + (e.blockedURI || 'inline'))); });
    await pg.goto(BASE + path); await pg.waitForTimeout(500);
    pg.refused = async () => [...refused, ...(await pg.evaluate(() => window.__csp))];
    return pg;
  };
  const pages = ['/index.html', '/pricing.html', '/programs.html', '/downloads.html', '/help.html', '/help/link.html', '/programs/payroll.html', '/programs/link-office.html', '/help/link-office.html', '/terms.html', '/developers/', '/developers/api.html', '/developers/widget.html', '/book/?b=demo', '/sign/', '/404.html'];
  for (const path of pages) {
    const pg = await open(path);
    const meta = await pg.$eval('meta[http-equiv="Content-Security-Policy"]', (m) => m.content).catch(() => '');
    check(/default-src 'self'/.test(meta) && /script-src 'self' (https:\/\/static\.cloudflareinsights\.com ?)?('sha256-|;)/.test(meta) && !/unsafe-inline'[^;]*;?\s*style/.test(meta.split('script-src')[1].split(';')[0]), `${path}: has the policy (scripts by hash only)`);
    if (path === '/index.html') check(/connect-src [^;]*https:\/\/[a-z0-9]+\.supabase\.co/.test(meta), 'website traffic (track_visit) may reach Riyeser\'s Supabase project');
    const fonts = await pg.evaluate(() => document.fonts.status);
    const imgs = await pg.$$eval('img', (x) => x.filter((i) => i.getAttribute('src') && i.complete && i.naturalWidth === 0 && i.getAttribute('loading') !== 'lazy').map((i) => i.src));
    const r = await pg.refused();
    check(!r.length && fonts === 'loaded' && !imgs.length, `${path}: nothing refused, fonts and images load ${r.join(' | ')} ${imgs.join(' ')}`);
    await pg.close();
  }
  // what the pages do still works
  { const pg = await open('/pricing.html');
    // pricing v4 (numbers from HQ's published list): Pro Tools + Business Suite with 7 Business Suite users
    const M = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'price-manifest.json'), 'utf8'));
    const want = M.plans.pro.founding + M.plans.business.founding + 2 * M.extra_user;
    await pg.check('[data-m=business]'); await pg.fill('[data-u=business]', '7'); await pg.dispatchEvent('[data-u=business]', 'input');
    check((await pg.textContent('#total')) === `US$${want} per business/month` && /u=business:7/.test(await pg.getAttribute('#calcpay', 'href')), `pricing: the calculator works (both plans, 7 users = US$${want})`);
    const bad = await pg.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.__ran = 1'; document.body.appendChild(s); return window.__ran === 1; });
    check(!bad, 'an injected inline script is refused');
    await pg.close(); }
  { const pg = await open('/index.html', 390);
    await pg.click('#rmenu-toggle'); check(await pg.getAttribute('#rmenu-toggle', 'aria-expanded') === 'true' && await pg.evaluate(() => !!document.querySelector('.open #rnav, #rnav')?.closest('.open')), 'phone menu opens (no inline onclick)');
    check(!(await pg.refused()).length, 'phone menu: nothing refused'); await pg.close(); }
  { const pg = await open('/book/?b=demo');   // the hosted booking page: the flow works, it may reach the API, nothing refused
    const meta = await pg.$eval('meta[http-equiv="Content-Security-Policy"]', (m) => m.content);
    check(/connect-src [^;]*https:\/\/[a-z0-9]+\.supabase\.co/.test(meta) && /img-src 'self' data:/.test(meta), 'booking page: may reach the Riyeser API, and show a logo (data:)');
    await pg.waitForSelector('[data-svc=CUT]'); await pg.click('[data-svc=CUT]'); await pg.waitForSelector('.times [data-slot]'); await pg.click('.times [data-slot="0"]');
    check(!!(await pg.$('#f-name')) && !(await pg.refused()).length, 'booking page: service, time, details; nothing refused');
    await pg.close(); }
  { const pg = await open('/help.html');
    await pg.fill('#hq', 'password'); await pg.dispatchEvent('#hq', 'input'); await pg.waitForTimeout(200);
    const first = await pg.$eval('#hres a', (a) => a.href).catch(() => null);
    await pg.click('.hsearch-wrap .go'); await pg.waitForTimeout(500);
    check(!!first && pg.url() === first, `Help Centre search: the search button opens the first result (${first})`);
    await pg.close(); }
  { const pg = await open('/index.html');
    await pg.click('a.rsignin'); await pg.waitForSelector('#gf', { timeout: 8000 });
    check(pg.url().includes('/link/'), 'Sign in goes to Riyeser Link (its page has no meta policy: Supabase, PayPal and calls are set by config)');
    await pg.close(); }
  // the download hand-off page: its inline script runs (by hash) and may ask the download counter (Supabase)
  { const pg = await b.newPage({ viewport: { width: 1280, height: 900 } }); const asked = [];
    pg.on('pageerror', (e) => errs.push('/download/central.html: ' + e.message));
    await pg.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + (e.blockedURI || 'inline'))); });
    await pg.route('https://*.supabase.co/functions/v1/download/**', (r) => { asked.push(r.request().url()); return r.abort(); });
    await pg.route('https://github.com/raka1987/riyeser-downloads/releases/**', (r) => r.fulfill({ status: 200, contentType: 'application/octet-stream', headers: { 'content-disposition': 'attachment; filename=setup.exe' }, body: 'MZ' }));
    await pg.route('https://api.github.com/**', (r) => r.abort());
    await pg.goto(BASE + '/download/central.html', { waitUntil: 'commit' }); await pg.waitForSelector('#dlgo'); await pg.waitForTimeout(800);
    const r = await pg.evaluate(() => window.__csp);
    check(!r.length && asked.some((u) => /\.supabase\.co\/functions\/v1\/download\/central\?/.test(u)) && /started/.test(await pg.textContent('#dlst')),
      `/download/central.html: the hand-off script runs, asks the counter, nothing refused ${r.join(' | ')}`);
    await pg.close(); }
  check(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close();
  console.log(failed ? `${failed} CSP CHECK(S) FAILED` : 'ALL CSP CHECKS PASSED'); process.exit(failed ? 1 : 0);
})();
