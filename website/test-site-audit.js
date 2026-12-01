// Phase 4 release gate for the public website: every page of the combined build (website/public), at 320, 375, 390,
// 768, 1024 and 1440 px, plus dark mode at 390 px. For each route, one line: pass or the reasons it failed.
//   - loads with no page errors, no Content-Security-Policy violations and no missing local files (images, icons, scripts)
//   - no sideways scrolling at any width
//   - indexable pages: a title, a description, exactly one H1 (after scripts run) and a browser tab icon that loads
//   - redirect pages: the page they forward to exists
//   - tap targets: no link or button smaller than 24 x 24 px (WCAG 2.2 minimum); smaller than 44 px is counted as advice
// Optional SHOTS=<folder>: a 1440 px and a 390 px screenshot of every route. ONLY=<substring> checks matching routes.
// Run: node website/build-combined.mjs, serve website/public on 8090 (or SITE_URL), then `node website/test-site-audit.js`.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const BASE = (process.env.SITE_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');
const ROOT = path.join(__dirname, 'public');
const SHOTS = process.env.SHOTS || ''; const ONLY = process.env.ONLY || '';
const WIDTHS = [320, 375, 390, 768, 1024, 1440];
const routes = [];
(function walk(d, rel) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f); const r = rel + f;
    if (fs.statSync(p).isDirectory()) { if (!['assets', 'downloads', 'vendor', 'hq', 'team', 'link', 'app'].includes(f) && !/^(assets|vendor)$/.test(f)) walk(p, r + '/'); }
    else if (f.endsWith('.html')) routes.push(r);
  }
})(ROOT, '');
routes.sort();
const list = routes.filter((r) => !ONLY || r.includes(ONLY));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  const b = await chromium.launch(); const report = []; let failed = 0;
  for (const r of list) {
    const html = fs.readFileSync(path.join(ROOT, r), 'utf8');
    const redirect = /http-equiv="refresh"/i.test(html) && html.length < 4000;
    const download = r.startsWith('download/');
    const noindex = /name="robots" content="[^"]*noindex/i.test(html);
    const url = BASE + '/' + r.replace(/index\.html$/, '');
    const bad = []; const advice = [];
    if (redirect) {
      const to = (html.match(/url=([^"'>]+)/i) || [])[1] || '';
      const clean = to.split('#')[0].split('?')[0]; const dest = to.startsWith('http') ? null : path.normalize(clean.startsWith('/') ? path.join(ROOT, clean) : path.join(path.dirname(path.join(ROOT, r)), clean));
      if (dest && !(fs.existsSync(dest) && (fs.statSync(dest).isFile() || fs.existsSync(path.join(dest, 'index.html'))))) bad.push(`redirects to a missing page (${to})`);
      report.push({ r, ok: !bad.length, bad, advice, kind: 'redirect' }); if (bad.length) failed++; continue;
    }
    for (const [w, dark] of [...WIDTHS.map((w) => [w, false]), [390, true]]) {
      const ctx = await b.newContext({ viewport: { width: w, height: 900 }, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
      await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (x) => x.abort());   // nothing leaves the machine
      const pg = await ctx.newPage(); const errs = []; const missing = []; const csp = [];
      pg.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
      pg.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text().slice(0, 140)); });
      // /releases.json is written by the release workflow on riyeser.com; the release notes fall back without it
      pg.on('response', (res) => { const u = res.url(); if (u.startsWith(BASE) && res.status() >= 400 && !/\/releases\.json$/.test(u)) missing.push(`${res.status()} ${u.slice(BASE.length)}`); });
      const tag = `${w}px${dark ? ' dark' : ''}`;
      if (download) { await pg.route('**/*.exe', (x) => x.abort()); }
      try { await pg.goto(url, { waitUntil: 'load', timeout: 25000 }); } catch (e) { bad.push(`${tag}: didn't load`); await ctx.close(); continue; }
      await pg.waitForTimeout(r.startsWith('tools/') ? 600 : 200);
      if (download) { await ctx.close(); if (w === 390 && !dark) break; else continue; }   // hands over to the installer; checked once below
      const m = await pg.evaluate(() => {
        const over = document.documentElement.scrollWidth - innerWidth;
        const wide = over > 0 ? [...document.querySelectorAll('body *')].filter((e) => { const x = e.getBoundingClientRect(); return x.right > innerWidth + 1 && x.width > 0 && getComputedStyle(e).position !== 'fixed'; }).slice(0, 2).map((e) => e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : '')) : [];
        const vis = (e) => { const s = getComputedStyle(e); const x = e.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && x.width > 0 && x.height > 0; };
        // links inside a sentence are exempt (WCAG 2.2 "inline" exception): the link is part of a longer run of text
        const inline = (e) => e.tagName === 'A' && e.parentElement && (e.parentElement.textContent || '').trim().length > (e.textContent || '').trim().length + 20;
        const taps = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, summary')].filter(vis).filter((e) => !e.closest('p, td, .prose') && !inline(e));
        // a box or radio inside its own label is tapped through the label, so the label's size is what counts
        const box = (e) => (e.matches('input[type=checkbox], input[type=radio]') && e.closest('label')) ? e.closest('label') : e;
        const tiny = taps.filter((e) => { const x = box(e).getBoundingClientRect(); return x.width < 24 || x.height < 24; });
        const small = taps.filter((e) => { const x = e.getBoundingClientRect(); return x.height < 44; }).length;
        return { over, wide, h1: [...document.querySelectorAll('h1')].filter(vis).length + [...document.querySelectorAll('h1.sr-only, h1.vh, h1.visually-hidden')].length,
          title: document.title.trim(), desc: (document.querySelector('meta[name=description]') || {}).content || '', icon: (document.querySelector('link[rel=icon]') || {}).href || '',
          tiny: tiny.slice(0, 3).map((e) => (e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 24)), tinyN: tiny.length, small };
      });
      if (m.over > 0) bad.push(`${tag}: sideways scroll ${m.over}px (${m.wide.join(', ')})`);
      if (errs.length) bad.push(`${tag}: page error: ${errs[0]}`);
      if (csp.length) bad.push(`${tag}: blocked by the security policy: ${csp[0]}`);
      if (missing.length) bad.push(`${tag}: missing file(s): ${[...new Set(missing)].slice(0, 3).join(', ')}`);
      if (w === 1440 && !dark) {
        if (!m.title) bad.push('no title');
        if (!noindex && !m.desc) bad.push('no description');
        if (!noindex && m.h1 !== 1) bad.push(`${m.h1} H1 headings (should be 1)`);
        if (!m.icon) bad.push('no browser tab icon');
        else { const ir = await pg.request.get(m.icon).catch(() => null); if (!ir || !ir.ok()) bad.push(`tab icon doesn't load (${m.icon.slice(BASE.length)})`); }
      }
      if (w === 390 && !dark) { if (m.tinyN) bad.push(`390px: ${m.tinyN} tap target(s) under 24px (${m.tiny.join(' | ')})`); if (m.small) advice.push(`${m.small} tap targets under 44px tall at 390px`); }
      if (SHOTS && !dark && (w === 1440 || w === 390)) await pg.screenshot({ path: path.join(SHOTS, `${r.replace(/[\\/]/g, '__').replace(/\.html$/, '')}-${w}.png`) });
      await ctx.close();
    }
    if (download) { // download pages hand over to the installer: check the page itself once, without following
      const ctx = await b.newContext(); const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      await pg.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (x) => x.abort());
      const res = await pg.request.get(url); if (!res.ok()) bad.push(`download page ${res.status()}`);
      if (!/<h1/.test(await res.text())) bad.push('download page has no H1');
      await ctx.close();
    }
    report.push({ r, ok: !bad.length, bad, advice, kind: download ? 'download' : noindex ? 'noindex' : 'page' }); if (bad.length) failed++;
    console.log(`${bad.length ? 'FAIL' : 'ok  '} ${r}${bad.length ? '\n     - ' + bad.join('\n     - ') : ''}`);
  }
  await b.close();
  fs.writeFileSync(path.join(__dirname, '..', 'site-audit.json'), JSON.stringify(report, null, 1));
  console.log(`\n${list.length} routes at ${WIDTHS.join(', ')} px and dark mode: ${list.length - failed} pass, ${failed} fail`);
  console.log(failed ? `${failed} ROUTE(S) FAILED` : 'ALL ROUTES PASSED');
  process.exit(failed ? 1 : 0);
})();
