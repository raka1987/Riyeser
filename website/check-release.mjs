// Release gate for riyeser.com (FIX-01, FIX-15). Run after build-combined.mjs, before uploading:
//   node website/check-release.mjs [website/public]
// Fails (exit 1) when:
//   - a route riyeser.com needs is missing: the website (/), Riyeser HQ (/hq/), Riyeser Link (/link/) and its old
//     address (/team/, which older desktop apps and sign-up emails open), each with the files it loads;
//   - any built page links to, or loads, a file on this site that isn't in the build (pages, scripts, styles, images);
//   - REQUIRE_MINIFY=1 and the scripts and styles weren't minified (terser/csso missing: run `npm ci` in website/);
//   - a size budget is exceeded (BUDGET_* below: the biggest page, script and stylesheet, and the whole site).
// Prints a short baseline (pages, files, sizes) for the release record. Exits 0 when everything passes.
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, dirname, relative, resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), 'public'));
const KB = 1024;
const BUDGET = {   // generous ceilings measured on the 1 Dec 2026 build (largest page 177 KB, JS 456 KB, CSS 123 KB)
  page: 400 * KB, script: 900 * KB, style: 250 * KB, site: 120 * 1024 * KB,
};
const problems = [];
const bad = (msg) => problems.push(msg);

if (!existsSync(ROOT)) { console.error(`No build at ${ROOT}: run node website/build-combined.mjs first.`); process.exit(1); }

// 1. Routes riyeser.com must have (a website-only build leaves out /hq/ and /link/: signing in would break).
const ROUTES = {
  '/': ['index.html', 'terms.html', 'sitemap.xml', 'robots.txt', '404.html', 'status/index.html'],
  '/hq/': ['hq/index.html', 'hq/hq.js', 'hq/hq.css'],
  '/account/': ['account/index.html', 'account/team.js', 'account/config.js'],
  '/link/': ['link/index.html', 'link/team.js', 'link/config.js'],
  '/team/': ['team/index.html', 'team/team.js', 'team/config.js'],
};
for (const [route, files] of Object.entries(ROUTES)) {
  for (const f of files) if (!existsSync(join(ROOT, f))) bad(`missing ${route}: ${f} (production needs the combined build: node website/build-combined.mjs)`);
}

// 2. Every local link and file reference in every built page resolves to a file in the build.
const all = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); const s = statSync(p); if (s.isDirectory()) walk(p); else all.push({ p, size: s.size }); } })(ROOT);
const pages = all.filter((x) => x.p.endsWith('.html'));
const REF = /\b(?:href|src)\s*=\s*["']([^"'#?]+)(?:[?#][^"']*)?["']/gi;
const SKIP = /^(?:[a-z][a-z0-9+.-]*:|\/\/|data:|mailto:|tel:|javascript:|\$\{|\{\{)/i;
let checked = 0;
const missing = new Map();
for (const { p } of pages) {
  const html = readFileSync(p, 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (m) => (/\bsrc=/.test(m.slice(0, m.indexOf('>'))) ? m.slice(0, m.indexOf('>') + 1) : ''));
  for (const m of html.matchAll(REF)) {
    let ref = m[1].trim();
    if (!ref || SKIP.test(ref)) continue;
    try { ref = decodeURI(ref); } catch { /* keep as written */ }
    const target = ref.startsWith('/') ? join(ROOT, ref) : join(dirname(p), ref);
    if (!resolve(target).startsWith(ROOT + sep) && resolve(target) !== ROOT) continue;   // outside the site (e.g. ../ above root)
    checked++;
    const ok = existsSync(target) && (statSync(target).isFile() || existsSync(join(target, 'index.html')));
    const okNoExt = !extname(target) && existsSync(target + '.html');
    if (!ok && !okNoExt) { const k = relative(ROOT, target); if (!missing.has(k)) missing.set(k, relative(ROOT, p)); }
  }
}
for (const [f, from] of missing) bad(`broken reference: ${f} (from ${from})`);

// 3. Minified (production) and size budgets.
const scripts = all.filter((x) => x.p.endsWith('.js') && !x.p.includes(`${sep}vendor${sep}`) && !x.p.endsWith('.min.js'));
const styles = all.filter((x) => x.p.endsWith('.css'));
if (process.env.REQUIRE_MINIFY === '1') {
  // the minifier removes comments and indentation: a big file whose lines are mostly short and indented wasn't minified
  const unmin = [...scripts, ...styles].filter(({ p, size }) => {
    if (size < 20 * KB) return false;
    const t = readFileSync(p, 'utf8'); const lines = t.split('\n').length;
    return size / lines < 120;
  });
  for (const { p } of unmin.slice(0, 10)) bad(`not minified: ${relative(ROOT, p)} (run npm ci in website/ so terser and csso are installed)`);
}
const biggest = (list) => list.reduce((a, b) => (b.size > (a?.size || 0) ? b : a), null);
for (const [kind, list, limit] of [['page', pages, BUDGET.page], ['script', scripts, BUDGET.script], ['style', styles, BUDGET.style]]) {
  for (const { p, size } of list) if (size > limit) bad(`over budget: ${kind} ${relative(ROOT, p)} is ${Math.round(size / KB)} KB (limit ${Math.round(limit / KB)} KB)`);
}
const total = all.reduce((t, x) => t + x.size, 0);
if (total > BUDGET.site) bad(`over budget: the whole site is ${Math.round(total / KB / KB)} MB (limit ${Math.round(BUDGET.site / KB / KB)} MB)`);

// Baseline for the release record.
const b = (x) => (x ? `${relative(ROOT, x.p)} ${Math.round(x.size / KB)} KB` : '-');
console.log(`Release check: ${ROOT}`);
console.log(`  routes: ${Object.keys(ROUTES).join(' ')}`);
console.log(`  ${pages.length} pages, ${all.length} files, ${Math.round(total / KB / KB)} MB; ${checked} local references checked`);
console.log(`  largest page ${b(biggest(pages))}; script ${b(biggest(scripts))}; style ${b(biggest(styles))}`);
console.log(`  minify required: ${process.env.REQUIRE_MINIFY === '1' ? 'yes' : 'no'}`);
if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const x of problems.slice(0, 60)) console.error(`  - ${x}`);
  if (problems.length > 60) console.error(`  ... and ${problems.length - 60} more`);
  process.exit(1);
}
console.log('RELEASE CHECK PASSED');
