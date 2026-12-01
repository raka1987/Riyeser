// FIX-14: the Free Tools. Every live tool (catalogue.mjs, status 'live') opens at /tools/<id>/ without signing in: no
// redirect to Riyeser Link, no sign-in form, no page errors, and something to use on the page. Every tool still in
// development has an information page (products/<id>.html) that says so, with no trial, price or "Open" button, and is
// labelled wherever it is listed (Free Tools page, the menu, the footer). Desktop and phone (390 px).
// Run: node website/build-combined.mjs, serve website/public on 8090 (or SITE_URL), then `node website/test-free-tools.js`.
const { chromium } = require('playwright');
const BASE = (process.env.SITE_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
(async () => {
  const { PRODUCTS } = await import('./catalogue.mjs');
  const free = PRODUCTS.filter((p) => p.collection === 'free' && !p.hidden);
  const live = free.filter((p) => p.status === 'live'), dev = free.filter((p) => p.status === 'dev');
  check(live.length >= 6 && dev.length >= 1, `${live.length} live tools, ${dev.length} in development`);
  const b = await chromium.launch();
  for (const w of [1280, 390]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 850 } });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
    const pg = await ctx.newPage(); let errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    for (const p of live) {
      errs = [];
      await pg.goto(`${BASE}/tools/${p.id}/`, { waitUntil: 'load' }); await pg.waitForTimeout(400);
      const r = await pg.evaluate(() => ({ url: location.pathname, pw: !!document.querySelector('input[type=password]'),
        signin: /sign in to (use|continue)|create (an|your) account to/i.test(document.body.innerText),
        controls: document.querySelectorAll('main button, main input, main textarea, main select, button, input, textarea, select').length, over: document.documentElement.scrollWidth - innerWidth }));
      check(r.url.startsWith(`/tools/${p.id}`) && !r.pw && !r.signin && r.controls > 0 && !errs.length,
        `${w}px ${p.name}: opens without signing in (${r.controls} controls${errs.length ? '; ' + errs[0] : ''})`);
      check(r.over <= 0, `${w}px ${p.name}: no sideways scroll (${r.over}px)`);
    }
    for (const p of dev) {
      await pg.goto(`${BASE}/${p.href.replace(/^\//, '')}`);
      const t = (await pg.textContent('main')).replace(/\s+/g, ' ');
      check(/Coming soon|In development/i.test(t) && !/Start free|Buy now|Open (the )?tool/i.test(t) && !/US\$\d/.test(t), `${w}px ${p.name}: its page says it's in development, no trial, price or Open`);
    }
    await pg.goto(`${BASE}/tools/`);
    const tiles = await pg.$$eval('main a[href]', (as) => as.map((a) => [a.getAttribute('href'), a.closest('[data-dev="1"], .is-dev') ? 1 : 0, a.innerText.replace(/\s+/g, ' ')]));
    for (const p of dev) {
      const t = tiles.filter(([h]) => h.includes(`products/${p.id}.html`));
      check(t.length > 0 && t.every(([, d, txt]) => d || /Coming soon|In development|Soon/i.test(txt)), `${w}px Free Tools page: ${p.name} labelled in development`);
    }
    for (const p of live) check(tiles.some(([h]) => h === `/tools/${p.id}/` || h.endsWith(`tools/${p.id}/`)), `${w}px Free Tools page: ${p.name} links to the tool`);
    await ctx.close();
  }
  await b.close();
  console.log(failed ? `${failed} FREE TOOLS CHECK(S) FAILED` : 'ALL FREE TOOLS CHECKS PASSED');
  process.exit(failed ? 1 : 0);
})();
