// Shops for a business with one shop (owner, 11 Dec 2026): a café that turned on online reports from its till.
// Today opens on that shop's own page (takings, tax, refunds, sales by hour, how customers paid, tills, best sellers),
// with no "All shops" card, crumb or total row; Reports groups by product. A business with several shops is unchanged.
// Plain Node, no browser: node website/team/test/shops-one-shop-test.js
const assert = require('assert');
globalThis.__RIYESER_APPS_ON = true;   // Shops sits behind the apps switch (off on the live site while Riyeser is rebuilt)
const cc = require('../control-centre.js');

const now = Date.now();
const ctx = { admin: true, owner: true, biz: true, online: true, host: 'web', shops: true };
const only = (id) => {
  const m = cc.sample(now); const keep = (x) => x.site_id === id;
  const s = m.shops;
  m.shops = { ...s, sites: s.sites.filter((x) => x.id === id), devices: (s.devices || []).filter(keep), days: (s.days || []).filter(keep),
    events: (s.events || []).filter(keep), stock: (s.stock || []).filter(keep) };
  return m;
};
const page = (m, state) => cc.render(m, ctx, { sec: 'shops', ...state });
const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// one shop: Today is the shop itself
const one = only('s-suva');
assert.strictEqual(one.shops.sites.length, 1);
let h = page(one, { tab: 'today' });
assert.ok(/<h1[^>]*>Suva Central<\/h1>/.test(h), 'the shop’s name is the heading');
for (const w of ['Takings', 'Sales by hour', 'How customers paid', 'Tills', 'Best sellers']) assert.ok(text(h).includes(w), w);
assert.ok(!text(h).includes('All shops'), 'no “All shops” card, crumb or total');
assert.ok(!h.includes('data-cc-shop=""'), 'nowhere to go back to');
// Reports: by product, not by shop
h = page(one, { tab: 'reports' });
assert.ok(/<option value="item" selected/.test(h) || /data-cc-filter="rby"[\s\S]*?value="item"[^>]*selected/.test(h), 'grouped by product');
// the other tabs still draw
for (const tab of ['stock', 'pcs', 'sync']) assert.ok(page(one, { tab }).length > 200, tab);

// several shops: as before
const many = cc.sample(now);
h = page(many, { tab: 'today' });
assert.ok(text(h).includes('All shops'), 'the combined card stays for several shops');
h = page(many, { tab: 'reports' });
assert.ok(/<option value="shop" selected/.test(h) || /data-cc-filter="rby"[\s\S]*?value="shop"[^>]*selected/.test(h), 'grouped by shop');

// a shop plus head office isn't "one shop"
const two = cc.sample(now);
two.shops = { ...two.shops, sites: two.shops.sites.filter((x) => ['s-suva', 's-hq'].includes(x.id)) };
assert.ok(text(page(two, { tab: 'today' })).includes('All shops'));

// Download CSV gives the rows the screen shows ("a CSV with exactly the same rows"): by product for one shop, by shop for several
const csvOf = async (m, state = {}) => {
  let got = null;
  const act = cc.actions({ state: { sec: 'shops', tab: 'reports', ...state }, draw() {} }, { model: () => m, toast() {}, download: async (file, csv) => { got = { file, csv }; } });
  await act('shop-csv', {});
  return got;
};
(async () => {
  const c1 = await csvOf(one);
  assert.ok(/^Shops by item /.test(c1.file), `one shop's CSV is by product: ${c1.file}`);
  assert.ok(c1.csv.includes('Island Cold Brew 330 ml'), 'product rows in the CSV');
  const cm = await csvOf(many);
  assert.ok(/^Shops by shop /.test(cm.file), `several shops' CSV is by shop: ${cm.file}`);
  const ch = await csvOf(one, { rby: 'hour' });
  assert.ok(/^Shops by hour /.test(ch.file), 'a chosen grouping is kept');
  console.log('shops-one-shop-test: ok');
})().catch((e) => { console.error(e); process.exit(1); });
