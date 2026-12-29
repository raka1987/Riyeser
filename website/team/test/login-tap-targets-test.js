// riyeser.com/account on a phone: every button and link on Log in, Create account and the join-code box is at least
// 24 x 24 px (WCAG 2.2 target size, the same rule as website/test-site-audit.js). "Forgot password?", "Have a join code
// from a business?" and "Contact Riyeser support" were 17 px tall (29 Dec 2026).
// Run: build the site, serve website/public on port 8090 (LINK_BASE for another), then
// node website/team/test/login-tap-targets-test.js (CHROME_PATH to use an installed Chrome).
const { chromium } = require('playwright');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';

(async () => {
  const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}); let failed = 0; const errs = [];
  const tiny = (pg) => pg.evaluate(() => {
    const vis = (e) => { const s = getComputedStyle(e); const x = e.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && x.width > 0 && x.height > 0; };
    const inline = (e) => e.tagName === 'A' && e.parentElement && (e.parentElement.textContent || '').trim().length > (e.textContent || '').trim().length + 20;
    const box = (e) => (e.matches('input[type=checkbox], input[type=radio]') && e.closest('label')) ? e.closest('label') : e;
    return [...document.querySelectorAll('#gf a[href], #gf button, #gf input:not([type=hidden]), #gf select')].filter(vis).filter((e) => !e.closest('p, td') && !inline(e))
      .filter((e) => { const x = box(e).getBoundingClientRect(); return x.width < 24 || x.height < 24; })
      .map((e) => `${(e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 40)} (${Math.round(box(e).getBoundingClientRect().height)} px tall)`);
  });
  const check = async (name, url, w, then) => {
    const pg = await b.newPage({ viewport: { width: w, height: 844 } }); pg.on('pageerror', (e) => errs.push(e.message));
    await pg.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (x) => x.abort());   // nothing leaves the machine
    await pg.goto(BASE + url); await pg.waitForSelector('#gf'); if (then) await then(pg);
    const t = await tiny(pg); if (t.length) failed++;
    console.log(t.length ? 'FAILED:' : 'ok  ', `${name} at ${w} px${t.length ? `: ${t.join(' | ')}` : ''}`); await pg.close();
  };
  try {
    for (const w of [320, 390]) {
      await check('Log in', '/account/', w);
      await check('Create account', '/account/?signup', w);
      await check('Have a join code (box open)', '/account/', w, async (pg) => { await pg.click('#gjoinbtn'); await pg.waitForSelector('#gjoincode'); });
    }
  } catch (e) { failed++; console.log('FAILED:', e.message.split('\n')[0]); }
  if (errs.length) { failed++; console.log('FAILED: page errors:', errs.join(' | ')); }
  await b.close();
  console.log(failed ? `\n${failed} FAILED` : '\nALL LOG-IN TAP TARGET TESTS PASSED');
  process.exit(failed ? 1 : 0);
})();
