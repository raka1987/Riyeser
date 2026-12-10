// Stock and products from online (owner, 11 Dec 2026): Shops → Stock has Adjust stock, Record a delivery, Move stock,
// Add a product and Change on each product for the owner and admins only (others see it read-only); the forms make what
// shop_change_add takes (a reason every time); Shops → Changes is the record (who, when, why, what happened) with
// Cancel only while waiting; the demo keeps the record in memory. Plain Node: node website/team/test/shops-stock-online-test.js
// (the database rules are in stock-online-test.sql).
const assert = require('assert');
globalThis.__RIYESER_APPS_ON = true;
const cc = require('../control-centre.js');

const now = Date.now();
const admin = { admin: true, owner: true, biz: true, online: true, host: 'web', shops: true };
const viewer = { viewer: true, biz: true, online: true, host: 'web', shops: true, perms: { reports: true } };
const m = cc.sample(now); m.shopChanges = { can_change: true, changes: [] };
const page = (ctx, state) => cc.render(m, ctx, { sec: 'shops', ...state });
const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// the owner and admins can change; someone who only sees reports can't
let h = page(admin, { tab: 'stock' });
for (const w of ['Adjust stock', 'Record a delivery', 'Move stock', 'Add a product', 'Price']) assert.ok(text(h).includes(w), w);
assert.ok(h.includes('data-cc-act="product-edit" data-sku="CB330"'), 'Change on each product');
h = page(viewer, { tab: 'stock' });
assert.ok(!h.includes('data-cc-act="stock-form"') && !h.includes('product-edit'), 'no buttons for people who only see reports');
assert.ok(text(h).includes('Only the owner or an admin'));
m.shopChanges = { can_change: false, changes: [] };
assert.ok(!page(admin, { tab: 'stock' }).includes('data-cc-act="stock-form"'), 'the server says no: no buttons');
m.shopChanges = null;
assert.ok(!page(admin, { tab: 'stock' }).includes('data-cc-act="stock-form"'), 'no record from the server (not updated yet): read only');
m.shopChanges = { can_change: true, changes: [] };

// the forms
h = page(admin, { tab: 'stock', stockForm: { kind: 'stock_adjust', rows: [{}] } });
assert.ok(text(h).includes('Set to (I counted)') && h.includes('name="why"') && text(h).includes('Send to the shop'));
h = page(admin, { tab: 'stock', stockForm: { kind: 'stock_receive', rows: [{}] } });
assert.ok(h.includes('name="supplier"') && h.includes('name="c_0"'));
h = page(admin, { tab: 'stock', stockForm: { kind: 'transfer', rows: [{}] } });
assert.ok(h.includes('name="to_site"'));
h = page(admin, { tab: 'stock', productEdit: { sku: 'CB330' } });
assert.ok(text(h).includes('Change Island Cold Brew 330 ml') && h.includes('value="4.40"') && h.includes('readonly'));

// what the forms send (shop_change_add's arguments)
const sh = m.shops; const form = (o) => ({ get: (k) => (o[k] === undefined ? null : o[k]) });
const of = (kind, o, rows, site = 's-suva', sku = '') => cc.stockChangeOf({ ...form(o), kind, rows, site, sku }, sh);
assert.deepStrictEqual(of('stock_adjust', { why: 'Counted' }, [{ key: 'cb', qty: '12', mode: 'set' }]),
  { kind: 'stock_adjust', site: 's-suva', payload: { lines: [{ key: 'cb', sku: 'CB330', name: 'Island Cold Brew 330 ml', qty: 12, mode: 'set' }] }, why: 'Counted' });
assert.ok(/Say why/.test(of('stock_adjust', { why: '' }, [{ key: 'cb', qty: '1' }]).error));
assert.ok(/below 0/.test(of('stock_adjust', { why: 'Count' }, [{ key: 'cb', qty: '-1', mode: 'set' }]).error));
assert.ok(!of('stock_adjust', { why: 'Broken' }, [{ key: 'cb', qty: '-1', mode: 'add' }]).error, 'take away with add');
assert.ok(/supplier/.test(of('stock_receive', { why: 'Delivery' }, [{ key: 'cb', qty: '5' }]).error));
const rc = of('stock_receive', { why: 'Delivery', supplier: 'Pacific Wholesale', reference: 'INV-1' }, [{ key: 'cb', qty: '24', cost: 210 }]);
assert.deepStrictEqual(rc.payload, { lines: [{ key: 'cb', sku: 'CB330', name: 'Island Cold Brew 330 ml', qty: 24, cost: 210 }], supplier: 'Pacific Wholesale', reference: 'INV-1' });
const mv = of('transfer', { why: 'Low at Nadi', to_site: 's-nadi' }, [{ key: 'sun', qty: '6' }]);
assert.strictEqual(mv.payload.to_site, 's-nadi'); assert.strictEqual(mv.payload.lines[0].qty, 6);
assert.deepStrictEqual(of('product', { sku: 'CB330', name: 'Island Cold Brew 330 ml', price: '4.80', category: 'Drinks', reorder: '', why: 'New prices' }, [], null, 'CB330'),
  { kind: 'product', site: null, payload: { sku: 'CB330', price: 480 }, why: 'New prices' }, 'only what changed');
assert.ok(/Nothing has changed/.test(of('product', { sku: 'CB330', name: 'Island Cold Brew 330 ml', price: '4.40', category: 'Drinks', why: 'x y z' }, [], null, 'CB330').error));
assert.deepStrictEqual(of('product', { sku: 'NEW1', name: 'Hat', price: '25', category: 'Clothing', why: 'New line' }, [], null, '').payload, { sku: 'NEW1', new: true, name: 'Hat', price: 2500, category: 'Clothing' });

// the demo keeps a record; a move is two rows; only a waiting change can be cancelled; a reason every time
const d = { shops: JSON.parse(JSON.stringify(sh)), accessControl: { people: [{ user_id: 'u-me', name: 'Sam Carter' }], history: [] } };
assert.throws(() => cc.demoShopsAct(d, 'shopChange', { kind: 'stock_adjust', site: 's-suva', payload: { lines: [] }, why: '' }), /Say why/);
cc.demoShopsAct(d, 'shopChange', { ...mv }, { me: 'u-me', now });
assert.deepStrictEqual(d.shops.changes.map((c) => [c.kind, c.site_id, c.payload.other_name]), [['transfer_in', 's-nadi', 'Suva Central'], ['transfer_out', 's-suva', 'Nadi Airport']]);
cc.demoShopsAct(d, 'shopChangeCancel', { id: d.shops.changes[0].id, why: 'Wrong shop' }, { me: 'u-me', now });
assert.strictEqual(d.shops.changes[0].status, 'cancelled');
assert.throws(() => cc.demoShopsAct(d, 'shopChangeCancel', { id: d.shops.changes[0].id, why: 'Again' }), /already started/);

// the record
m.shopChanges = { can_change: true, changes: [
  { id: 3, kind: 'product', site_id: null, payload: { sku: 'CB330', price: 480 }, why: 'New prices', made_by: 'Sam Carter', made_at: new Date(now).toISOString(), status: 'waiting', pcs: 3, pcs_done: 1 },
  { id: 2, kind: 'stock_adjust', site_id: 's-suva', payload: { lines: [{ name: 'Island Cold Brew 330 ml', qty: 12, mode: 'set' }] }, why: 'Counted the fridge', made_by: 'Alex Morgan', made_at: new Date(now).toISOString(), status: 'done', result: 'Island Cold Brew 330 ml 14 → 12' },
  { id: 1, kind: 'transfer_out', site_id: 's-suva', payload: { other_name: 'Nadi Airport', lines: [{ name: 'Sunscreen', qty: 500 }] }, why: 'Too many', made_by: 'Sam Carter', made_at: new Date(now).toISOString(), status: 'failed', result: 'Only 12 at Suva Central' }] };
h = page(admin, { tab: 'changes' });
for (const w of ['1 of 3 PCs', 'CB330 · price 4.80', 'Suva Central: = 12 Island Cold Brew 330 ml', 'Counted the fridge', 'Alex Morgan', 'Done', 'Not done', 'Only 12 at Suva Central', 'to Nadi Airport: 500 Sunscreen']) assert.ok(text(h).includes(w), w);
assert.strictEqual((h.match(/data-cc-act="change-cancel" data-id="\d+"/g) || []).length, 1, 'Cancel only on the waiting one');
assert.ok(!page(viewer, { tab: 'changes' }).includes('change-cancel'), 'people who only see reports can’t cancel');
assert.ok(page(admin, { tab: 'changes', cancelChange: '3' }).includes('data-cc-form="cancelchange"'));

console.log('shops-stock-online-test: ok');
