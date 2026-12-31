// Heading order on the website (31 Dec 2026: pricing.html went from its H1 straight to the H3s of the price cards, so
// someone using a screen reader's list of headings found Invoices and POS under nothing). On every page build.mjs makes,
// a heading is at most one level below the one before it (h1 -> h2 -> h3, never h1 -> h3), and there is one H1.
// Run: `node website/build-combined.mjs`, then `node website/team/test/heading-order-test.js`. Exits 1 on failure.
const fs = require('fs');
const path = require('path');
const PUB = path.join(__dirname, '..', '..', 'public');
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };

(async () => {
const { PRODUCTS } = await import(path.join(__dirname, '..', '..', 'content', 'products.mjs'));
const pages = ['index.html', 'pricing.html', 'terms.html', '404.html', ...PRODUCTS.filter((p) => p.status === 'available').map((p) => `products/${p.id}.html`)];
for (const f of pages) {
  const html = fs.readFileSync(path.join(PUB, f), 'utf8').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  const hs = [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => [Number(m[1]), m[2].replace(/<[^>]+>/g, '').trim().slice(0, 30)]);
  const jumps = []; let last = 0;
  for (const [n, t] of hs) { if (last && n > last + 1) jumps.push(`H${n} "${t}" after H${last}`); last = n; }
  check(hs.filter(([n]) => n === 1).length === 1, `${f}: one H1`);
  check(!jumps.length, `${f}: heading levels in order${jumps.length ? ' (' + jumps.join('; ') + ')' : ''}`);
}
console.log(failed ? `\n${failed} FAILED` : '\nALL HEADING ORDER TESTS PASSED');
process.exit(failed ? 1 : 0);
})();
