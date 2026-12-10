// Till staff online (owner, 11 Dec 2026): Shops → Till staff lists each shop's till staff from its PC (job, whether a
// till PIN is set, on or off); the owner or an admin adds a person or changes one's job or switches them off (a 'staff'
// change, kept under Changes); never a PIN (set at the till by a manager) and never an administrator. Plain Node:
// node website/team/test/shops-till-staff-test.js (the database rules are in stock-online-test.sql).
const assert = require('assert');
globalThis.__RIYESER_APPS_ON = true;
const cc = require('../control-centre.js');

const now = Date.now();
const admin = { admin: true, owner: true, biz: true, online: true, host: 'web', shops: true };
const viewer = { viewer: true, biz: true, online: true, host: 'web', shops: true, perms: { reports: true, people: true } };
const m = cc.sample(now); m.shopChanges = { can_change: true, changes: [] };
m.tillStaff = { can_change: true, staff: m.shops.staff };
const page = (ctx, state) => cc.render(m, ctx, { sec: 'shops', ...state });
const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

let h = page(admin, { tab: 'staff' });
for (const w of ['Suva Central', 'Mere Rokotuiveikau', 'Supervisor / shift manager', 'Not set yet', 'Off', 'Managed at the shop’s PC', 'Add a person', 'never online']) assert.ok(text(h).includes(w), w);
assert.ok(!h.includes('data-key="admin"'), 'no Change for an administrator');
assert.ok(!/name="pin"|PIN number/.test(h), 'no PIN box anywhere');
h = page(viewer, { tab: 'staff' });
assert.ok(text(h).includes('Ana Kioa') && !h.includes('staff-edit'), 'people who manage people see the list, not the buttons');
const m2 = { ...m, tillStaff: null }; assert.ok(text(cc.render(m2, admin, { sec: 'shops', tab: 'staff' })).includes('isn’t ready yet'));

h = page(admin, { tab: 'staff', staffForm: { site: '', key: '' } });
assert.ok(h.includes('data-cc-form="staff"') && text(h).includes('Add a person to a till') && !h.includes('name="pin"'));
h = page(admin, { tab: 'staff', staffForm: { site: 's-nadi', key: 'ana' } });
assert.ok(text(h).includes('Change Ana Kioa') && h.includes('name="off"'));

const get = (o) => (k) => (o[k] === undefined ? null : o[k]);
const ts = m.tillStaff;
assert.deepStrictEqual(cc.staffChangeOf(get({ site: 's-nadi', name: 'Losana', job: 'cashier', why: 'New starter' }), { site: '', key: '' }, ts),
  { kind: 'staff', site: 's-nadi', payload: { new: true, name: 'Losana', job: 'cashier' }, why: 'New starter' });
assert.deepStrictEqual(cc.staffChangeOf(get({ job: 'supervisor', why: 'Promoted' }), { site: 's-nadi', key: 'ana' }, ts).payload, { key: 'ana', job: 'supervisor', name: 'Ana Kioa' });
assert.deepStrictEqual(cc.staffChangeOf(get({ job: 'cashier', off: 'on', why: 'Left' }), { site: 's-nadi', key: 'ana' }, ts).payload, { key: 'ana', active: false, name: 'Ana Kioa' });
assert.ok(/Nothing has changed/.test(cc.staffChangeOf(get({ job: 'cashier', why: 'Hmm hm' }), { site: 's-nadi', key: 'ana' }, ts).error));
assert.ok(/Say why/.test(cc.staffChangeOf(get({ site: 's-nadi', name: 'X', job: 'cashier', why: '' }), { site: '', key: '' }, ts).error));
assert.ok(/name/.test(cc.staffChangeOf(get({ site: 's-nadi', job: 'cashier', why: 'New one' }), { site: '', key: '' }, ts).error));

// in the record
m.shopChanges.changes = [{ id: 9, kind: 'staff', site_id: 's-nadi', payload: { new: true, name: 'Losana', job: 'cashier' }, why: 'New starter', made_by: 'Sam Carter', made_at: new Date(now).toISOString(), status: 'waiting' }];
assert.ok(text(page(admin, { tab: 'changes' })).includes('Nadi Airport: New: Losana (Cashier)'));
console.log('shops-till-staff-test: ok');
