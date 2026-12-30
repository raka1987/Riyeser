// Share previews (og:image): a link to a product page shared on Facebook, WhatsApp, LinkedIn or Messages shows that
// product's own picture, not another product's (30 Dec 2026: the POS page showed the Invoices dashboard).
// Each product page's og:image is its first screenshot (shots[0] in content/products.mjs), and the file is there.
// Run: `node website/build-combined.mjs`, then `node website/team/test/share-preview-test.js`. Exits 1 on failure.
const fs = require('fs');
const path = require('path');
const PUB = path.join(__dirname, '..', '..', 'public');
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };

(async () => {
  const { PRODUCTS } = await import(path.join(__dirname, '..', '..', 'content', 'products.mjs'));
  const live = PRODUCTS.filter((p) => p.status === 'available');
  check(live.length >= 2, `${live.length} products on the site`);
  for (const p of live) {
    const html = fs.readFileSync(path.join(PUB, 'products', `${p.id}.html`), 'utf8');
    const img = (html.match(/<meta property="og:image" content="([^"]+)"/) || [])[1] || '';
    const want = `/assets/${p.shots[0][0]}`;
    check(img.endsWith(want), `products/${p.id}.html: the share preview is ${p.name}'s own picture (${img.replace(/^https?:\/\/[^/]+/, '')}, want ${want})`);
    check(fs.existsSync(path.join(PUB, want)), `products/${p.id}.html: ${want} is on the site`);
  }
  // the other pages keep a picture too
  for (const f of ['index.html', 'pricing.html']) {
    const img = (fs.readFileSync(path.join(PUB, f), 'utf8').match(/<meta property="og:image" content="[^"]*\/assets\/([^"]+)"/) || [])[1];
    check(img && fs.existsSync(path.join(PUB, 'assets', img)), `${f}: has a share preview picture (${img})`);
  }
  console.log(failed ? `\n${failed} FAILED` : '\nALL SHARE PREVIEW TESTS PASSED');
  process.exit(failed ? 1 : 0);
})();
