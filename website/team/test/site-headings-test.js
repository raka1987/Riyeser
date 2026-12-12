// riyeser.com's pages read in order for screen readers: every page in the sitemap (and the 404 page) starts at one h1,
// heading levels never skip (h1 -> h3 left the pricing page's Invoices and POS cards outside any section), and
// "Skip to the content" goes to a <main id="main"> that is there.
// Plain Node, no browser: build the site (`cd website && node build-combined.mjs`), then
// `node website/team/test/site-headings-test.js` (OUT=folder to read another build). Exits 1 on failure.
const fs = require('fs');
const path = require('path');
const OUT = process.env.OUT || path.join(__dirname, '..', '..', 'public');
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };

const sitemap = fs.readFileSync(path.join(OUT, 'sitemap.xml'), 'utf8');
const pages = [...sitemap.matchAll(/<loc>https?:\/\/[^/]+\/([^<]*)<\/loc>/g)].map((m) => m[1] || 'index.html').map((u) => (u.endsWith('/') ? `${u}index.html` : u));
pages.push('404.html');
check(pages.includes('pricing.html') && pages.length >= 4, `the sitemap lists the pages (${pages.join(', ')})`);
for (const p of pages) {
  const html = fs.readFileSync(path.join(OUT, p), 'utf8');
  const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
  if (!levels.length) { check(!/<h[1-6]/.test(html), `${p}: no headings`); continue; }
  const jumps = []; let last = 0;
  levels.forEach((n, i) => { if ((i === 0 && n !== 1) || (last && n > last + 1)) jumps.push(`h${n} after ${last ? `h${last}` : 'nothing'}`); last = n; });
  check(!jumps.length, `${p}: heading levels in order ${jumps.join('; ')}`);
  check(levels.filter((n) => n === 1).length === 1, `${p}: one h1`);
  const skip = html.match(/<a class="skip" href="#([^"]+)"/);
  check(!skip || new RegExp(`<main id="${skip[1]}"`).test(html), `${p}: "Skip to the content" lands on the page's main part`);
}
console.log(failed ? `\n${failed} FAILED` : '\nALL SITE HEADING CHECKS PASSED');
process.exit(failed ? 1 : 0);
