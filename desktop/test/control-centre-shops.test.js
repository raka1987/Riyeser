// Multi-shop step A: Control centre → Shops (Today, one shop, Reports with CSV, Stock, Shops & PCs, Sync) and
// People → Access (roles with switches, per-person exceptions, shops and programs, the history). The database side
// (who may, per shop, costs, the safety rules, the PCs' one door) is website/team/test/multishop-test.sql; the POS
// side (the outbox, the sync agent, the same report definitions) is tests/test_multishop.py on the main branch.
globalThis.__RIYESER_APPS_ON = true;   // these test Applications, Billing and Shops, which are off for customers while Riyeser is rebuilt
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const CC = require('../src/renderer/control-centre');
const { AdminLock, shapeBusiness } = require('../src/central/admin');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

const NOW = new Date('2026-12-04T15:30:00').getTime();
const owner = { host: 'central', admin: true, owner: true, biz: true, online: true, locked: true, now: NOW, demo: true };
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const page = (m, ctx, st) => CC.render(m, ctx, { sec: 'shops', tab: 'today', ...st });

test('the same report totals as the POS: shopReport gives what pos_insights gives on the same sales (shared vectors)', () => {
  const v = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'multishop-report-vectors.json'), 'utf8'));
  assert.ok(v.events.length >= 4 && v.reports.length === 5);
  for (const r of v.reports) {
    const got = CC.shopReport(v.events, r.by, {}, {});
    for (const k of Object.keys(r.total)) assert.strictEqual(got.total[k], r.total[k], `${r.by}: ${k}`);
    const rows = got.rows.map((x) => ({ name: x.name, count: x.count, net_qty: x.net_qty, gross: x.gross, refunds: x.refunds, discount: x.discount, net: x.net, tax: x.tax, profit: x.profit }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    assert.deepStrictEqual(rows, r.rows, r.by);
  }
  // a voided sale is left out, as at the till
  const ev = v.events.filter((e) => e.kind === 'sale').slice(0, 1);
  const before = CC.shopReport(ev, 'shop').total.net;
  assert.ok(before > 0);
  assert.strictEqual(CC.shopReport([...ev, { kind: 'void', site_id: ev[0].site_id, payload: { sale_id: ev[0].payload.sale_id } }], 'shop').total.net, 0);
});

test('Shops is in the menu after Overview, with Today, Reports, Stock, Shops & PCs, Sync and Requests; on the website only for a business with shops', () => {
  assert.strictEqual(CC.sections(owner)[1].id, 'shops');
  assert.deepStrictEqual(CC.tabsOf('shops', owner).map((t) => t.label), ['Today', 'Reports', 'Stock', 'Shops & PCs', 'Sync', 'Requests']);
  const web = { ...owner, host: 'web', chat: true };
  assert.ok(!CC.sections(web).some((s) => s.id === 'shops'), 'a chat-only business sees no Shops');
  assert.ok(CC.sections({ ...web, shops: true }).some((s) => s.id === 'shops'));
  assert.deepStrictEqual([...CC.barHtml(CC.sample(NOW), { ...owner, shops: true }, { sec: 'shops' }).matchAll(/<span>([^<]+)<\/span>/g)].map((x) => x[1]), ['Home', 'Shops', 'People', 'Link', 'More'], 'Shops on a phone’s bottom bar');
  assert.deepStrictEqual(CC.sections({ ...owner, admin: false, owner: false }), [], 'staff still see nothing');
});

test('Today: every shop and all shops together, with takings, GST, refunds, payment mix, tills and Needs you', () => {
  const m = CC.sample(NOW); const html = page(m, owner, {}); const t = text(html);
  for (const n of ['Suva Central', 'Nadi Airport', 'Beach Kiosk']) assert.ok(t.includes(n), n);
  assert.match(t, /All shops · today US\$[\d,]+\.\d\d/);
  assert.match(html, /<th class="cc-r">GST<\/th>/, 'the tax word from the country (Australia: GST)');
  assert.match(t, /How customers paid, all shops/); assert.match(t, /Card US\$/); assert.match(t, /Cash US\$/);
  // the table's All shops row is the sum of the shops, and the big number is the same
  const sh = m.shops; const day = sh.today;
  const sum = sh.days.filter((d) => d.business_date === day && sh.sites.find((s) => s.id === d.site_id).kind === 'shop').reduce((n, d) => n + CC.dayFigures(d).takings, 0);
  const big = /All shops · today (US\$[\d,.]+)/.exec(t)[1];
  assert.strictEqual(big, `US$${(sum / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  assert.match(t, new RegExp(`All shops ${(sum / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[.]/g, '\\.')}`));
  // yesterday: the kiosk's till wasn't closed, Suva's Till 2 was short, a PC is quiet, stock is low: each in Needs you
  const y = t;
  assert.match(y, /Beach Kiosk: Till 1 wasn’t closed/); assert.match(y, /Suva Central: Till 2 was short by US\$4\.50/);
  assert.match(y, /KIOSK-TILL-1 hasn’t sent anything for 3 h/); assert.match(y, /products are low at/);
  assert.match(html, /data-cc-act="shop-ack" data-key="out:s-suva:/, 'view and acknowledge only');
  assert.ok(!/>Approve<|>Write off<|>Make the transfer</.test(html), 'nothing that changes data in step A');
  // VAT for a Fiji business
  assert.match(page({ ...m, business: { ...m.business, country: 'Fiji' } }, owner, {}), /<th class="cc-r">VAT<\/th>/);
  assert.strictEqual(CC.taxWord('Fiji'), 'VAT'); assert.strictEqual(CC.taxWord('New Zealand'), 'GST'); assert.strictEqual(CC.taxWord(''), 'GST');
  // marking as seen hides it
  const key = /data-key="(out:s-suva:[^"]+)"/.exec(html)[1];
  assert.ok(!page({ ...m, shops: { ...m.shops, acks: [{ key }] } }, owner, {}).includes(key));
  assert.ok(!/undefined|NaN/.test(t));
});

test('one shop: its own takings, sales by hour, payment mix, tills, best sellers, PCs and low stock', () => {
  const m = CC.sample(NOW); const html = page(m, owner, { shop: 's-nadi' }); const t = text(html);
  assert.match(html, /data-cc-shop="">[\s\S]*All shops/, 'back to all shops');
  assert.match(t, /Nadi Airport NADI · Pacific\/Fiji · the day ends when the till closes/);
  for (const s of ['Takings', 'Sales by hour', 'How customers paid', 'Tills', 'Best sellers', 'NADI-TILL-1']) assert.ok(t.includes(s), s);
  assert.match(t, /Gross profit/, 'the owner sees margins');
  assert.match(t, /Island Cold Brew 330 ml Reorder at 24 18 left/, 'low here');
});

test('Reports: by product, category, cashier, shop or hour, filtered, with a total row and a CSV with the same rows', () => {
  const m = CC.sample(NOW); const sh = m.shops; const from = '2026-11-28'; const to = sh.today;
  const html = CC.render(m, owner, { sec: 'shops', tab: 'reports', rby: 'category', rfrom: from, rto: to }); const t = text(html);
  assert.match(html, /data-cc-filter="rfrom"[^>]*value="2026-11-28"/); assert.match(html, /data-cc-filter="rby"/); assert.match(html, /data-cc-act="shop-csv"/);
  const rep = CC.shopReport(sh.events, 'category', { from, to });
  assert.ok(rep.rows.length >= 4);
  assert.match(t, new RegExp(`Total ${rep.total.count} `));
  const csv = CC.reportCsv(rep, 'category', { costs: true, tax: 'GST' }).replace(/^﻿/, '').trim().split('\r\n');
  assert.strictEqual(csv[0], 'Category,Sales,Qty,Sold,Refunded,Discounts,Net,GST,Gross profit');
  assert.strictEqual(csv.length, rep.rows.length + 2, 'a row each and the total');
  assert.strictEqual(csv[csv.length - 1].split(',')[6], (rep.total.net / 100).toFixed(2), 'the same total');
  // one shop only
  const nadi = CC.shopReport(sh.events, 'shop', { site: 's-nadi', from, to });
  assert.deepStrictEqual(nadi.rows.map((r) => r.key), ['s-nadi']);
  const all = CC.shopReport(sh.events, 'shop', { from, to });
  assert.strictEqual(all.rows.reduce((n, r) => n + r.net, 0), all.total.net);
  // by hour sorts by hour; profit shown only with costs
  const hrs = CC.shopReport(sh.events, 'hour', { from, to }).rows.map((r) => r.key); assert.deepStrictEqual(hrs, [...hrs].sort((a, b) => a - b));
  assert.ok(!CC.reportCsv(rep, 'category', { costs: false }).includes('Gross profit'));
});

test('access control on the pages: an area manager sees their shops only; a shop manager or cashier sees no costs', () => {
  const m = CC.sample(NOW); const ac = m.accessControl;
  const alex = ac.people.find((p) => p.name === 'Alex Morgan'); const mele = ac.people.find((p) => p.name === 'Mele Tupou');
  const a = CC.shopsAs(m.shops, ac, alex.user_id);
  assert.deepStrictEqual(a.sites.map((s) => s.name).sort(), ['Beach Kiosk', 'Suva Central']);
  assert.ok(a.events.every((e) => e.site_id !== 's-nadi') && a.days.every((d) => d.site_id !== 's-nadi') && a.stock.every((s) => s.site_id !== 's-nadi'));
  assert.ok(a.costs, 'area managers see costs and margins (owner’s decision)');
  const t = text(CC.render(m, owner, { sec: 'shops', tab: 'today', viewAs: alex.user_id }));
  assert.ok(!t.includes('Nadi Airport') && t.includes('Suva Central'), 'Alex: no Nadi'); assert.match(t, /You’re seeing what Alex Morgan sees: 2 shops, with costs/);
  // Mele (cashier): reports are off for cashiers as they come, so nothing
  const c = CC.shopsAs(m.shops, ac, mele.user_id); assert.deepStrictEqual([c.events.length, c.days.length, c.costs], [0, 0, false]);
  // with reports switched on for cashiers: her shop only and NO costs anywhere
  const ac2 = { ...ac, roles: { ...ac.roles, cashier: { ...ac.roles.cashier, reports: true } } };
  const c2 = CC.shopsAs(m.shops, ac2, mele.user_id);
  assert.ok(c2.events.length && c2.events.every((e) => e.site_id === 's-nadi' && (e.payload.lines || []).every((l) => !('cost' in l))));
  assert.ok(c2.stock.every((s) => s.cost == null));
  const r = text(CC.render({ ...m, accessControl: ac2 }, owner, { sec: 'shops', tab: 'reports', viewAs: mele.user_id }));
  assert.ok(!/Gross profit|Value at cost/.test(r), 'no margin column'); assert.match(r, /Costs and margins aren’t shown/);
  assert.ok(!/Value at cost/.test(text(CC.render({ ...m, accessControl: ac2 }, owner, { sec: 'shops', tab: 'stock', viewAs: mele.user_id }))));
  // the live service: the page shows exactly what the server sent (no See-it-as outside demo mode)
  assert.ok(!/data-cc-filter="viewAs"/.test(CC.render(m, { ...owner, demo: false }, { sec: 'shops', tab: 'today' })));
});

test('Stock: every shop and the warehouse, low and spare marked, move-spare-stock ideas shown but never acted on', () => {
  const m = CC.sample(NOW); const html = CC.render(m, owner, { sec: 'shops', tab: 'stock' }); const t = text(html);
  assert.match(t, /Product Warehouse Suva Central Nadi Airport Beach Kiosk All/);
  assert.match(t, /18 low/); assert.match(t, /38 spare/);
  const ideas = CC.moveIdeas(m.shops);
  assert.ok(ideas.some((i) => i.key === 'towel' && i.to === 's-kiosk' && i.from === 's-suva'), 'towels from Suva to the kiosk');
  assert.ok(ideas.some((i) => i.key === 'cb' && i.from === 's-wh' && i.to === 's-nadi'), 'cold brew from the warehouse to Nadi');
  assert.match(t, /Suggestions only: nothing moves from here/);
  const box = html.slice(html.indexOf('Move spare stock'), html.indexOf('cc-fbar'));
  assert.ok(!/<button/.test(box), 'no buttons on the suggestions');
  assert.match(html, /data-cc-act="stock-csv"/); assert.match(t, /Value at cost/);
});

test('Shops & PCs: the group (one company or separate companies), the pricing placeholder, each shop’s day end, and joining PCs', () => {
  const m = CC.sample(NOW); const html = CC.render(m, owner, { sec: 'shops', tab: 'pcs' }); const t = text(html);
  assert.match(html, /name="structure" value="one_company" checked/); assert.match(html, /name="structure" value="separate_companies"/);
  assert.match(t, /How multi-shop is charged Placeholder/); assert.match(t, /Not connected to billing: nothing is charged and your plan doesn’t change\./);
  assert.match(t, /Nadi Airport NADI · Shop Pacific\/Fiji Till close/);
  assert.match(html, /data-cc-form="pcjoin" data-id="d1"/, 'a linked PC can be joined to a shop');
  assert.match(html, /data-cc-act="site-edit" data-id="new"/);
  const form = CC.render(m, owner, { sec: 'shops', tab: 'pcs', siteEdit: 's-nadi' });
  assert.match(form, /name="day_end" value="till_close" checked/); assert.match(form, /name="why"/);
  // an admin who isn't the owner can't change the group
  assert.match(CC.render(m, { ...owner, owner: false }, { sec: 'shops', tab: 'pcs' }), /name="structure" value="one_company" checked disabled/);
  // separate companies: each shop's company
  const sep = { ...m, shops: { ...m.shops, group: { structure: 'separate_companies', pricing: 'addon_per_shop' } } };
  assert.match(CC.render(sep, owner, { sec: 'shops', tab: 'pcs', siteEdit: 's-nadi' }), /name="company_name"/);
  assert.match(CC.render(sep, owner, { sec: 'shops', tab: 'pcs' }), /name="pricing" value="addon_per_shop" checked/);
});

test('Sync: each PC, its shop, when it last sent, and whether it is quiet or missing anything', () => {
  const m = CC.sample(NOW); const t = text(CC.render(m, owner, { sec: 'shops', tab: 'sync' }));
  assert.match(t, /NADI-TILL-1 Nadi Airport/); assert.match(t, /Up to date/); assert.match(t, /Quiet for 3 h/);
  assert.match(t, /Offline · 3 sales waiting to send/);
  const g = { ...m, shops: { ...m.shops, devices: m.shops.devices.map((d) => (d.device_id === 'p-n1' ? { ...d, gaps: 2 } : d)) } };
  assert.match(text(CC.render(g, owner, { sec: 'shops', tab: 'sync' })), /2 missing/);
  assert.match(text(CC.render(g, owner, { sec: 'shops', tab: 'today' })), /NADI-TILL-1 is missing 2 events/);
});

test('before the server has shops: plain words, nothing made up; no shops yet: how to start', () => {
  const m = CC.sample(NOW);
  assert.match(text(CC.render({ ...m, shops: null, shopsOff: true }, owner, { sec: 'shops' })), /Shops isn’t ready yet/);
  assert.match(text(CC.render({ ...m, shops: null }, { ...owner, online: false }, { sec: 'shops' })), /Shops needs an internet connection/);
  const none = { ...m, shops: { ...m.shops, sites: [], days: [], events: [], stock: [], devices: [] } };
  assert.match(text(CC.render(none, owner, { sec: 'shops' })), /No shops yet Add your shops/);
});

test('People → Access: the five roles with switches, everyone’s role, shops, exceptions and programs, and the history', () => {
  const m = CC.sample(NOW); const html = CC.render(m, owner, { sec: 'people', tab: 'access' }); const t = text(html);
  assert.match(html, /data-cc-tab="access">Access</); assert.ok(!/Access requests <span class="cc-pln">/.test(html));
  for (const r of ['Owner', 'Area manager', 'Shop manager', 'Cashier', 'Accounts']) assert.ok(t.includes(r), r);
  for (const [, l] of CC.PERMS) assert.ok(t.includes(l), l);
  // as the owner decided: shop managers send and receive transfers, area managers see costs, shop managers and cashiers don't
  assert.match(html, /name="p_shop_manager_transfers" checked/); assert.match(html, /name="p_area_manager_costs" checked/);
  assert.ok(!/name="p_shop_manager_costs" checked/.test(html) && !/name="p_cashier_costs" checked/.test(html));
  assert.ok(!/name="p_owner_/.test(html), 'the owner role has no switches: always everything');
  assert.match(t, /Tevita Fifita Shop manager · Nadi Airport Shop manager Nadi Airport \+ See costs and margins/, 'a per-person exception');
  assert.match(t, /Alex Morgan Area manager · Suva Central, Beach Kiosk/);
  assert.match(t, /Sam Carter changed Tevita Fifita’s access \(Shop manager\) “Tevita may see margins at Nadi”/, 'who, what and why');
  for (const r of ['Only an owner can make someone an owner', 'Nobody can give themselves more access', 'at least one owner']) assert.ok(t.includes(r), r);
  // not an owner: the roles are read-only
  const notOwner = { ...m, accessControl: { ...m.accessControl, me: { ...m.accessControl.me, owner_level: false } } };
  const ro = CC.render(notOwner, owner, { sec: 'people', tab: 'access' });
  assert.ok(!/role="switch"/.test(ro)); assert.match(text(ro), /Only an owner changes what a role can do/);
});

test('one person’s access: role (owner level only from an owner), shops ticked, exceptions, programs and a reason', () => {
  const m = CC.sample(NOW); const tev = m.accessControl.people.find((p) => p.name === 'Tevita Fifita');
  const html = CC.render(m, owner, { sec: 'people', tab: 'access', accessPerson: tev.user_id });
  assert.match(html, /data-cc-form="accessperson"/); assert.match(html, /name="site" value="s-nadi" checked/);
  assert.match(html, /name="x_costs"[\s\S]*?<option value="on" selected>Always on/); assert.match(html, /name="why"/);
  assert.match(html, /name="prog" value="pos" checked/);
  const nonOwner = { ...m, accessControl: { ...m.accessControl, me: { ...m.accessControl.me, owner_level: false } } };
  assert.match(CC.render(nonOwner, owner, { sec: 'people', tab: 'access', accessPerson: tev.user_id }), /<option value="owner" disabled>Owner \(an owner gives this\)/);
  const me = { ...m, me: { ...m.me, id: tev.user_id } };
  assert.match(text(CC.render(me, owner, { sec: 'people', tab: 'access', accessPerson: tev.user_id })), /You can lower your own access, but never raise it/);
  assert.match(text(CC.render(m, owner, { sec: 'people', tab: 'access', accessPerson: tev.user_id, accessForm: { error: 'Say why, in a few words. It goes in the history.' } })), /Say why, in a few words/);
});

test('what Central sends: each change through its own server function, with checked arguments, for this business only', async () => {
  const calls = []; const WS = '11111111-1111-4111-8111-111111111111'; const U = (n) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
  const fake = { session: { user: { id: U(1), email: 's@x.example' } }, async signIn(e) { return { email: e, needsCode: true }; }, signOut() {}, async verifyCode() { return true; },
    async memberships() { return [{ role: 'owner', display_name: 'Sam', workspaces: { id: WS } }]; }, async call(p) { calls.push(['call', p]); return []; },
    async rpc(fn, args) { calls.push(['rpc', fn, args]); return fn === 'site_device_join' ? { token: 'ab'.repeat(32), site: { id: U(9), name: 'Nadi Airport' } } : null; } };
  const joined = [];
  const a = new AdminLock({ readCompany: () => ({ mode: 'online', workspace_id: WS, name: 'Sample Trading Co' }), isDemo: () => false, makeOnline: () => fake, deviceId: () => U(900), shopJoin: async (r) => joined.push(r) });
  await a.unlock('s@x.example', 'pw'); await a.unlockCode('123456');
  await a.act('accessPersonSave', { id: U(2), role: 'shop_manager', exceptions: { costs: true, hacked: true }, allShops: false, sites: [U(9), 'not-an-id'], programs: ['pos', 'nope'], why: 'Runs Nadi' });
  assert.deepStrictEqual(calls.pop(), ['rpc', 'access_person_save', { ws: WS, person: U(2), role: 'shop_manager', exceptions: { costs: true }, all_shops: false, site_ids: [U(9)], programs: ['pos'], why: 'Runs Nadi' }]);
  await a.act('accessRoleSave', { role: 'cashier', perms: { reports: true, fly: true }, why: 'Takings for cashiers' });
  assert.deepStrictEqual(calls.pop(), ['rpc', 'access_role_save', { ws: WS, role: 'cashier', perms: { reports: true }, why: 'Takings for cashiers' }]);
  const r = await a.act('pcJoin', { id: U(900), site: U(9), role: 'till' });
  assert.deepStrictEqual(calls.pop(), ['rpc', 'site_device_join', { ws: WS, device: U(900), site: U(9), role: 'till', this_pc: true }]);
  assert.ok(r.handedOver && joined[0].token.length === 64, 'this PC: the program gets its shop and key straight away');
  const r2 = await a.act('pcJoin', { id: U(901), site: U(9), role: 'robot' });
  assert.ok(!r2.handedOver && calls.pop()[2].role === 'till', 'another PC: not handed to this one; an unknown role is a till');
  await a.act('shopsAck', { key: 'out:x' }); assert.deepStrictEqual(calls.pop(), ['rpc', 'shops_ack', { ws: WS, key: 'out:x' }]);
  await a.act('siteSave', { name: 'Nadi Airport', code: 'nadi', kind: 'spaceship', dayEnd: 'till_close', why: 'Late flights' });
  assert.deepStrictEqual(calls.pop()[2], { ws: WS, site: null, code: 'NADI', name: 'Nadi Airport', kind: 'shop', timezone: null, day_end: 'till_close', company_name: null, why: 'Late flights' });
  await a.act('groupSave', { structure: 'separate_companies', pricing: 'free', why: 'Two companies' });
  assert.deepStrictEqual(calls.pop()[2], { ws: WS, structure: 'separate_companies', pricing: 'undecided', why: 'Two companies' });
  await assert.rejects(a.act('accessPersonSave', { id: 'x', why: 'x y z' }), /doesn’t look right/);
  // what comes back: the shops part is null until the server has it (the page says "isn't ready yet")
  const b = shapeBusiness({ biz: [{ name: 'X' }], shops: null }, { now: NOW });
  assert.strictEqual(b.shops, null); assert.ok(b.shopsOff);
  const b2 = shapeBusiness({ biz: [{ name: 'X' }], shops: { sites: [], days: [], devices: [] }, shopEvents: [], shopStock: [], today: '2026-12-04', from: '2026-10-31' }, { now: NOW });
  assert.deepStrictEqual([b2.shops.today, b2.shops.eventsFrom, b2.shopsOff], ['2026-12-04', '2026-10-31', false]);
});

test('demo mode: changes to shops and access stay in memory, with the same rules and a reason each time', async () => {
  const a = new AdminLock({ readCompany: () => null, isDemo: () => true, makeOnline: () => { throw new Error('never online in demo mode'); }, now: () => NOW });
  await a.unlock('', ''); await a.unlockCode('123456');
  const b = await a.business(); const tev = b.accessControl.people.find((p) => p.name === 'Tevita Fifita');
  await assert.rejects(a.act('accessPersonSave', { id: tev.user_id, role: 'area_manager', why: '' }), /Say why/);
  await a.act('accessPersonSave', { id: tev.user_id, role: 'area_manager', allShops: true, why: 'Promoted' });
  await assert.rejects(a.act('accessPersonSave', { id: b.me.id, role: 'cashier', why: 'Me' }), /business’s owner always has everything/);
  await a.act('shopsAck', { key: 'quiet:p-k1' });
  const b2 = await a.business();
  assert.strictEqual(b2.accessControl.people.find((p) => p.user_id === tev.user_id).role, 'area_manager');
  assert.strictEqual(b2.accessControl.history[0].why, 'Promoted'); assert.ok(b2.shops.acks.some((x) => x.key === 'quiet:p-k1'));
});

test('the pages hold together: no undefined or NaN anywhere, every Shops tab and the Access screen, as each person', () => {
  const m = CC.sample(NOW);
  for (const viewAs of ['', ...m.accessControl.people.map((p) => p.user_id)]) for (const tab of ['today', 'reports', 'stock', 'pcs', 'sync']) {
    const t = text(CC.render(m, owner, { sec: 'shops', tab, viewAs }));
    assert.ok(!/undefined|NaN|\[object/.test(t), `${tab} as ${viewAs}`);
  }
  assert.ok(!/undefined|NaN|\[object/.test(text(CC.render(m, owner, { sec: 'people', tab: 'access' }))));
  assert.strictEqual(fs.readFileSync(path.join(__dirname, '..', '..', 'website', 'team', 'control-centre.js'), 'utf8'), fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'control-centre.js'), 'utf8'), 'the same file on the website');
});

// ---------------------------------------------------------------- after the owner's "go" (5 Dec 2026)
const WS2 = '22222222-2222-4222-8222-222222222222'; const V = (n) => `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, '0')}`;
function viewerOnline({ role = 'member', perms = { reports: true, costs: true }, accessRole = 'area_manager' } = {}) {
  const calls = [];
  return { calls, session: { user: { id: V(1), email: 'alex@x.example' } }, async signIn(e) { return { email: e, needsCode: true }; }, signOut() { calls.push(['signOut']); }, async verifyCode() { return true; },
    async memberships() { return [{ role, display_name: 'Alex Morgan', workspaces: { id: WS2 } }]; },
    async call(p) { calls.push(['call', p]); return p.startsWith('/rest/v1/workspaces') ? [{ name: 'Sample Trading Co', country: 'Fiji' }] : []; },
    async rpc(fn, args) { calls.push(['rpc', fn, args]);
      if (fn === 'access_overview') return { me: { role: accessRole, perms }, people: [], roles: {}, history: [] };
      if (fn === 'shops_overview') return { sites: [{ id: V(9), code: 'SUVA', name: 'Suva Central', kind: 'shop' }], days: [], devices: [], acks: [], costs: !!perms.costs, me: { role: accessRole, perms } };
      return []; } };
}
async function viewerLock(opts) {
  const f = viewerOnline(opts);
  const a = new AdminLock({ readCompany: () => ({ mode: 'online', workspace_id: WS2, name: 'Sample Trading Co' }), isDemo: () => false, makeOnline: () => f, deviceId: () => V(900), now: () => NOW });
  await a.unlock('alex@x.example', 'pw'); return { a, f };
}

test('an area manager who is not an admin unlocks the Control centre at Shops only; nothing else is read or allowed', async () => {
  const { a, f } = await viewerLock();
  const st = await a.unlockCode('123456');
  assert.deepStrictEqual([st.open, st.level, st.accessRole, st.perms.reports, st.perms.people], [true, 'viewer', 'area_manager', true, false]);
  const b = await a.business();
  assert.ok(b.viewer && b.shops && b.shops.sites[0].name === 'Suva Central' && b.people === null && b.pcs === null);
  const asked = f.calls.filter((c) => c[0] === 'rpc').map((c) => c[1]).sort();
  assert.deepStrictEqual(asked, ['access_overview', 'shops_events', 'shops_overview', 'shops_stock'], 'only the shops (and who they are)');
  assert.ok(!f.calls.some((c) => c[0] === 'call' && !/^\/rest\/v1\/workspaces\?select=name,country&/.test(c[1])), 'no people, PCs, audit log or billing');
  await a.act('shopsAck', { key: 'quiet:x' });
  for (const n of ['removePc', 'removePerson', 'setAccess', 'pcJoin', 'siteSave', 'groupSave', 'accessRoleSave', 'accessPersonSave', 'paypalCancel', 'billingQuote'])
    await assert.rejects(a.act(n, { id: V(2), site: V(9), mods: ['plus'] }), /owner or an admin/, n);
  assert.throws(() => a.require(), /owner or an admin/, 'fresh start, restore, updates and the rest stay locked');
  // what the page shows: Shops only, no Shops & PCs controls
  const ctx = { host: 'central', admin: false, viewer: true, perms: st.perms, accessRole: 'area_manager', biz: true, online: true, locked: true, now: NOW };
  assert.deepStrictEqual(CC.sections(ctx).map((s) => s.id), ['shops']);
  const m = CC.sample(NOW);
  for (const sec of ['overview', 'devices', 'security', 'billing', 'settings', 'people', 'applications']) assert.match(CC.render(m, ctx, { sec, tab: '' }), /<h1[^>]*>Shops</, `${sec} → Shops`);
  const pcs = CC.render(m, ctx, { sec: 'shops', tab: 'pcs' });
  assert.ok(!/data-cc-form="pcjoin"|data-cc-act="site-edit"|name="why"/.test(pcs), 'shops and PCs are the owner’s and the admins’');
  assert.match(pcs, /name="structure" value="one_company" checked disabled/);
  assert.match(CC.navHtml(m, ctx, { sec: 'shops' }), /Area manager · your shops only/);
  assert.deepStrictEqual([...CC.barHtml(m, ctx, { sec: 'shops' }).matchAll(/<span>([^<]+)<\/span>/g)].map((x) => x[1]), ['Shops', 'Lock']);
});

test('“Manage people and access” adds People → Access (and nothing else of People); no switch at all: refused as before', async () => {
  const { a } = await viewerLock({ perms: { reports: true, people: true }, accessRole: 'shop_manager' });
  const st = await a.unlockCode('123456'); await a.act('accessPersonSave', { id: V(3), role: 'cashier', sites: [V(9)], why: 'Sells at Suva' });
  const ctx = { host: 'central', admin: false, viewer: true, perms: st.perms, accessRole: 'shop_manager', biz: true, online: true, locked: true, now: NOW };
  assert.deepStrictEqual(CC.sections(ctx).map((s) => s.id), ['shops', 'people']);
  assert.deepStrictEqual(CC.tabsOf('people', ctx).map((t) => t.id), ['access']);
  const m = CC.sample(NOW); m.accessControl.me = { ...m.accessControl.me, owner_level: false, manage: true };
  const html = CC.render(m, ctx, { sec: 'people', tab: 'everyone' });
  assert.match(html, /What each role can do/); assert.ok(!/data-cc-act="person-add"|Copy Company ID|data-cc-tab="codes"/.test(html), 'no invitations or codes');
  assert.ok(!/role="switch"/.test(html), 'roles are the owners’');
  const { a: c, f } = await viewerLock({ perms: {}, accessRole: 'cashier' });
  await assert.rejects(c.unlockCode('123456'), /owner, an admin, or someone People → Access lets see the shops/);
  assert.ok(f.calls.some((x) => x[0] === 'signOut') && c.state().open === false);
  const staff = { host: 'central', admin: false, viewer: false, biz: true, online: true };
  assert.deepStrictEqual(CC.sections(staff), []); assert.strictEqual(CC.render(m, staff, { sec: 'shops' }), '');
});

test('a PC joined from another PC: no key is made there; this PC collects its own, once, when its program answers', async () => {
  const { createShopPickup } = require('../src/central/shop-pickup');
  const joins = []; let answering = false; let waiting = true; let failJoin = 0; const rpcs = [];
  const online = { session: { user: { id: V(1) } }, async rpc(fn, args) { rpcs.push([fn, args]); if (fn !== 'site_device_pickup' || !waiting) return null; waiting = false;
    return { token: 'ef'.repeat(32), picked_up: true, role: 'till', workspace_id: WS2, site: { id: V(9), name: 'Beach Kiosk' } }; } };
  const local = { async peek() { return answering ? { ok: true } : null; }, async request(p, o) { if (failJoin-- > 0) throw new Error('not running'); joins.push([p, o.body]); return { ok: true }; } };
  const p = createShopPickup({ online, local, deviceId: () => V(900), readCompany: () => ({ mode: 'online', workspace_id: WS2 }) });
  assert.strictEqual((await p.tick()).state, 'no-program'); assert.strictEqual(rpcs.length, 0, 'never collected while the program can’t take it');
  answering = true; failJoin = 1;
  assert.strictEqual((await p.tick()).state, 'holding', 'the program stopped: the key is held in memory');
  assert.deepStrictEqual(rpcs, [['site_device_pickup', { device: V(900) }]]);
  assert.strictEqual((await p.tick()).state, 'joined'); assert.strictEqual(rpcs.length, 1, 'collected once');
  assert.deepStrictEqual(joins[0][0], 'shop/join'); assert.ok(joins[0][1].picked_up && joins[0][1].token.length === 64 && joins[0][1].site.name === 'Beach Kiosk');
  assert.strictEqual((await p.tick()).state, 'nothing');
  const demo = createShopPickup({ online, local, deviceId: () => V(900), readCompany: () => ({ mode: 'online', workspace_id: WS2 }), isDemo: () => true });
  assert.strictEqual((await demo.tick()).state, 'demo');
  // Central asks for a key only for this PC; the Control centre says the other PC is collecting
  const { a, f } = await viewerLock({ role: 'admin' }); await a.unlockCode('123456');
  await a.act('pcJoin', { id: V(901), site: V(9), role: 'till' });
  assert.deepStrictEqual(f.calls.filter((c) => c[1] === 'site_device_join').pop()[2], { ws: WS2, device: V(901), site: V(9), role: 'till', this_pc: false });
  await a.act('pcJoin', { id: V(900), site: V(9), role: 'till' });
  assert.strictEqual(f.calls.filter((c) => c[1] === 'site_device_join').pop()[2].this_pc, true);
  const m = CC.sample(NOW); m.shops.devices = m.shops.devices.map((d) => (d.device_id === 'p-k1' ? { ...d, collecting: true } : d));
  const t = text(CC.render(m, owner, { sec: 'shops', tab: 'sync' }));
  assert.match(t, /KIOSK-TILL-1 Beach Kiosk .*Collecting its key/);
  assert.ok(!/KIOSK-TILL-1 hasn’t sent/.test(text(CC.render(m, owner, { sec: 'shops', tab: 'today' }))), 'not "quiet" while it collects');
  assert.match(src('central-main.js'), /require\('\.\/central\/shop-pickup'\)\.createShopPickup/);
});

test('phones: the Access roles and the PCs’ shops stack into cards (no sideways scroll at 390)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'control-centre.css'), 'utf8');
  const phone = css.slice(css.lastIndexOf('@media (max-width: 760px)'));
  for (const sel of ['.cc-sh-roles thead { display: none; }', '.cc-sh-roles td.cc-c::before { content: attr(data-label);', '.cc-sh-pcs thead { display: none; }', '.cc-sh-pcs td[data-label]::before { content: attr(data-label);']) assert.ok(phone.includes(sel), sel);
  const m = CC.sample(NOW);
  assert.match(CC.render(m, owner, { sec: 'people', tab: 'access' }), /<td class="cc-c" data-label="Area manager">/);
  const pcs = CC.render(m, owner, { sec: 'shops', tab: 'pcs' });
  assert.match(pcs, /<td data-label="Shop"><select name="site"/); assert.match(pcs, /<td data-label="What it does"><select name="role"/);
});

// 1.14.1 (the owner's report, 5 Dec 2026): Add a shop suggests the short code and only says what's wrong after Save
test('Add a shop: a short code is suggested from the name, never one already used', () => {
  const CCs = require('../src/renderer/control-centre.js');
  assert.strictEqual(CCs.suggestCode('Nadi Airport'), 'NADI');
  assert.strictEqual(CCs.suggestCode('Nadi Airport', ['NADI']), 'NADIA');
  assert.strictEqual(CCs.suggestCode('Nadi Airport', ['NADI', 'NADIA']), 'NADI2');
  assert.strictEqual(CCs.suggestCode('Beach Kiosk'), 'BEACH');
  assert.strictEqual(CCs.suggestCode('Warehouse'), 'WAREHOUS');
  assert.strictEqual(CCs.suggestCode('  '), '');
  assert.strictEqual(CCs.suggestCode('Café Ōtara'), 'CAFE');
});
test('Add a shop: no message on an untouched form; each field says its own', () => {
  const CCs = require('../src/renderer/control-centre.js');
  const sample = CCs.sample(Date.now(), { full: true });
  const html = CCs.render(sample, { admin: true, owner: true, biz: true, host: 'central', online: true, shops: true, now: Date.now() },
    { sec: 'shops', tab: 'pcs', siteEdit: 'new', siteForm: null, q: '' });
  assert.ok(/data-cc-form="site"/.test(html), 'the form is drawn');
  assert.ok(!/class="cc-fe"[^>]*>[^<]+</.test(html) && !/cc-err/.test(html), 'no message before Save');
  assert.ok(!/placeholder="NADI"/.test(html), 'the code box has no NADI placeholder that looks like a value');
  assert.deepStrictEqual(Object.keys(CCs.siteErrors({ name: '', code: '', why: '' })), ['name', 'code', 'why']);
  assert.deepStrictEqual(CCs.siteErrors({ name: 'Lautoka Market', code: 'LAUTOKA', why: 'Opening' }), {});
  const tried = CCs.render(sample, { admin: true, owner: true, biz: true, host: 'central', online: true, shops: true, now: Date.now() },
    { sec: 'shops', tab: 'pcs', siteEdit: 'new', siteForm: { tried: true, values: { name: 'Lautoka Market', code: 'LAUTOKA', why: '' } }, q: '' });
  assert.ok(/Say why/.test(tried) && !/Type the shop/.test(tried) && /value="Lautoka Market"/.test(tried), 'after Save: only the reason is asked for, and what was typed stays');
});
