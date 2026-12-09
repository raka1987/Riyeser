// FIX-13: every page of the combined site on a 390px phone and at 200% zoom (1280px window = 640 CSS px):
// no sideways scroll, no page errors, and the first Tab goes to something visible with a focus ring.
// Run: node website/build-combined.mjs, serve website/public on 8090 (or SITE_URL), then `node website/test-mobile.js`.
// LIMIT=n checks only the first n website pages (all by default). Exits 1 on failure.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const BASE = (process.env.SITE_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');
const ROOT = path.join(__dirname, 'public');
const pages = [];
(function walk(d, rel) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f); const r = rel + f;
    if (fs.statSync(p).isDirectory()) { if (!['hq', 'team', 'link', 'downloads', 'assets', 'img'].includes(f)) walk(p, r + '/'); }
    else if (f.endsWith('.html') && f !== '404.html' && !/(^|\/)download\//.test(r)) pages.push('/' + r);   // download pages hand straight over to the installer
  }
})(ROOT, '');
pages.sort();
const limit = +process.env.LIMIT || pages.length;
const urls = pages.slice(0, limit).concat(['/hq/?demo', '/hq/?demo&v2=1', '/team/', '/account/']);
(async () => {
  const b = await chromium.launch(); const bad = [];
  for (const [w, scale, label] of [[390, 1, '390px'], [640, 2, '200% zoom']]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: scale });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());   // nothing leaves the machine
    const pg = await ctx.newPage(); let errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    for (const u of urls) {
      errs = [];
      try { await pg.goto(BASE + u, { waitUntil: 'load', timeout: 20000 }); } catch (e) { bad.push(`${label} ${u}: didn't load (${e.message.split('\n')[0]})`); continue; }
      await pg.waitForTimeout(u.startsWith('/hq') || u.startsWith('/team') || u.startsWith('/link') ? 900 : 150);
      const r = await pg.evaluate(() => {
        const over = document.documentElement.scrollWidth - innerWidth;
        // what sticks out (for the report)
        const wide = over > 0 ? [...document.querySelectorAll('body *')].filter((e) => { const b = e.getBoundingClientRect(); return b.right > innerWidth + 1 && b.width > 0 && getComputedStyle(e).position !== 'fixed'; })
          .slice(0, 3).map((e) => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '')) : [];
        return { over, wide };
      });
      if (r.over > 0) bad.push(`${label} ${u}: sideways scroll ${r.over}px (${r.wide.join(', ')})`);
      await pg.keyboard.press('Tab');
      const f = await pg.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return null;
        const s = getComputedStyle(a); const box = a.getBoundingClientRect();
        return { ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 || s.boxShadow !== 'none', seen: box.width > 0 && box.height > 0 }; });
      if (!f) bad.push(`${label} ${u}: Tab reaches nothing`);
      else if (!f.seen || !f.ring) bad.push(`${label} ${u}: first Tab stop ${f.seen ? 'has no focus ring' : 'is invisible'}`);
      if (errs.length) bad.push(`${label} ${u}: page error ${errs[0]}`);
    }
    await ctx.close();
  }
  await b.close();
  console.log(`checked ${urls.length} pages at 390px and 200% zoom`);
  if (bad.length) { console.log(bad.join('\n')); console.log(bad.length + ' MOBILE CHECK(S) FAILED'); process.exit(1); }
  console.log('ALL MOBILE CHECKS PASSED');
})();
