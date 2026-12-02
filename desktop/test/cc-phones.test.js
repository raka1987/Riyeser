// Calls and Riyeser Link Office are off for customers (owner, 3 Dec 2026); these tests switch them back on.
globalThis.__RIYESER_CALLS_ON = true;
// Riyeser Central 1.13.0: every office-phone setting inside the Control centre (cc-phones.js), nothing opening another
// window or the website. What each tab shows with the phones running here and not, and that each button does its
// work through a channel the phone system answers (link/host.js) or an action Central's admin knows (central/admin.js).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const CC = require('../src/renderer/control-centre');
const P = require('../src/renderer/cc-phones');

const now = Date.UTC(2026, 10, 30);
const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const sys = () => ({ state: 'running', host: '192.168.1.20', offline: false, addressStable: true, firewall: true, siteName: 'Suva', startWithWindows: true, allowPublic: false, signedIn: true, business: 'Arknet Fiji',
  people: [{ id: 'team:1', ext: '101', name: 'Ricky Mcculloch', source: 'team', state: 'ready', device: 'desk phone' }, { id: 'l2', ext: '102', name: 'Front desk', shared: true, state: 'not connected', dnd: true }],
  found: [{ mac: '805ec01a243e', macText: '80:5E:C0:1A:24:3E', vendor: 'yealink', vendorName: 'Yealink', model: 'T31P', ip: '192.168.1.60' }],
  phones: [{ mac: '001565000001', ext: '101', label: 'Desk', name: 'Ricky Mcculloch', vendor: 'yealink', vendorName: 'Yealink', model: 'T33G', ip: '192.168.1.41', registered: true, caps: { displayName: true, timeFormat: true, ringVolume: true }, settings: { timeFormat: '24' } }],
  recent: [{ start: new Date(now - 6e5).toISOString(), from: '101', fromName: 'Ricky', to: '102', toName: 'Front desk', result: 'answered', answeredAt: 1, duration: 120 }],
  history: [{ at: new Date(now).toISOString(), by: 'This PC', what: 'Gave phone 80:5E:C0:1A:24:3E to extension 101' }],
  adapters: { current: { name: 'Ethernet', address: '192.168.1.20', gateway: '192.168.1.1', dhcp: true }, list: [{ name: 'Ethernet', address: '192.168.1.20' }, { name: 'Wi-Fi', address: '192.168.1.33' }] },
  names: { mode: 'address', server: '192.168.1.20', router: 'msi.lan' }, relay: { connected: false, state: 'off', detail: 'Off' }, relayHost: null, addressChanges: [] });
const base = { host: 'central', admin: true, owner: true, biz: true, online: true, now, phonesUi: P };
const on = (o = {}) => ({ ...base, phones: { running: true, here: true, state: 'running' }, phoneSys: sys(), ...o });
const off = { ...base, phones: { running: false, here: false, state: 'off' } };
const model = () => { const m = CC.sample(now); m.branches = m.branches.map((b, i) => ({ ...b, code: `BR-${i}` })); m.comms.relay.devices = [{ id: '33333333-3333-4333-8333-333333333333', extension: '101', label: 'Sam at home', online: true }];
  m.comms.relay.offices = [{ office_id: 'lo1', pc_name: 'HQ-SERVER', version: '1.12.0', last_seen: new Date(now).toISOString(), relay_seen: true, revoked: false }]; return m; };
const page = (tab, ctx = on(), m = model()) => CC.render(m, ctx, { sec: 'communications', tab });
const reset = () => Object.assign(P.S, { editPhone: '', editGroup: null, manual: null, homeOut: null, bulk: { text: '', rows: [], prev: null, mode: 'wait', start: '101' } });

test('Communications in Central, in setup order (1.13.1): every tab draws without gaps, phones running here or not', () => {
  reset();
  const tabs = CC.tabsOf('communications', base, 'simple').filter((t) => !t.planned).map((t) => t.id);
  assert.deepStrictEqual(tabs, ['overview', 'system', 'extensions', 'phones', 'groups', 'sites', 'check', 'calls']);
  for (const ctx of [on(), off]) for (const t of tabs) assert.ok(!/undefined|NaN|\[object/.test(text(page(t, ctx))), `${t} ${ctx.phones.running ? 'running' : 'not running'}`);
});

test('nothing opens another window or the website for the phones: no Office phones buttons, no riyeser.com links', () => {
  reset();
  for (const t of ['overview', 'system', 'extensions', 'phones', 'groups', 'sites', 'check', 'calls']) {
    const h = page(t, on({ relayChecks: { unused: false, steps: [{ k: 'service', s: 'fail', t: 'x', fix: { act: 'relayhost', label: 'Set it up' } }] } }));
    assert.ok(!/phones-open|data-web=|Open Office phones|Open Riyeser Link Office/.test(h), t);
  }
});

test('not running here: a banner says where the phones ran, with Run the office phones here, and the full screens still show', () => {
  reset();
  assert.match(text(page('system', off)), /Run the phones on this PC .*They last ran on HQ-SERVER.*Run the office phones on this PC/);
  for (const t of ['phones', 'check', 'sites']) {
    const h = page(t, off);
    assert.match(text(h), /The office phones aren’t running on this PC\. They last ran on HQ-SERVER/, t);
    assert.match(h, /data-cc-act="phones-on">Run the office phones here/, t);
  }
  assert.match(text(page('phones', off)), /Add a phone by hand Brand .*MAC address \(on the sticker\).*Rings extension.*Where is it\?/);
  assert.match(text(page('sites', off)), /Calls between sites \(Riyeser relay\).*Connect a branch.*Phones at home/);
});

test('Extensions: each with Do not disturb, phone settings and a new password; people from Riyeser Link can’t be removed here; add one', () => {
  reset();
  const h = page('extensions');
  assert.match(h, /data-cc-act="ext-dnd" data-ext="102" checked/);
  assert.match(h, /data-cc-act="ext-newpw" data-ext="101"/);
  assert.ok(!/ext-remove" data-id="team:1"/.test(h), 'a Riyeser Link person comes from the business');
  assert.match(h, /data-cc-act="ext-remove" data-id="l2"/);
  assert.match(h, /data-ccp-form="ext-add"[\s\S]*name="kind"[\s\S]*data-cc-act="ext-add"/);
});

test('Desk phones: Edit opens the phone’s name, place, extension, Take it back, Replace and its maker’s own settings', () => {
  reset(); P.S.editPhone = '001565000001';
  const h = page('phones'); const t = text(h);
  assert.match(t, /This phone Name Where it is Rings extension .* Note Save Take it back/);
  assert.match(t, /Replace it with a new phone/);
  assert.match(t, /Yealink’s own settings Name on the screen Clock .*Ring volume \(1–15\)/);
  assert.match(h, /<option value="24" selected>24-hour<\/option>/);
  assert.ok(!/Language|Ringtone/.test(t), 'only what this phone supports');
  reset(); assert.match(text(page('phones', on({ phoneSys: { ...sys(), phones: [] } }))), /No desk phones yet .*Add desk phones .*Add a phone by hand/);
});

test('Add phone: found phones get an extension and Add; by hand with brand and MAC; several from a CSV with a check first', () => {
  reset();
  const h = page('phones');
  assert.match(h, /class="cc-card"[\s\S]*Yealink T31P[\s\S]*<select data-cc-ext>[\s\S]*data-cc-act="phone-assign" data-mac="805ec01a243e"/);
  assert.match(h, /data-ccp-form="byhand"[\s\S]*name="brand"[\s\S]*name="mac"[\s\S]*name="ext"[\s\S]*name="location"[\s\S]*data-cc-act="phone-byhand"/);
  assert.match(h, /data-cc-act="bulk-file"[\s\S]*data-cc-act="bulk-template"[\s\S]*data-cc-act="bulk-check"/);
  P.S.bulk.prev = { rows: [{ macText: '00:15:65:12:34:56', vendorName: 'Yealink', ext: '103', newExt: true, extName: 'Phone 103', state: 'ok', notes: [] }], counts: { add: 1, skip: 0, error: 0, warn: 0 } };
  assert.match(text(page('phones')), /Add 1 phone .*00:15:65:12:34:56 Yealink 103 \(new: Phone 103\) Ready/);
  reset();
});

test('Connection check: the service, each desk phone with Ring it, and a test call; the address fix stays on this page', () => {
  reset();
  const h = page('check', on({ phoneSys: { ...sys(), addressStable: false } }));
  assert.match(h, /data-cc-go="communications:system"[^>]*>Fix it/);
  assert.match(h, /data-ccp-form="test"[\s\S]*name="mac"[\s\S]*data-cc-act="phone-find"/);
});

test('Ring groups: cards with Edit and Delete, a form for who answers and what happens next, and Keep them when some need a look', () => {
  reset();
  const m = model(); m.comms.groups[0].needs_review = true; m.comms.groups[0].members = [{ user_id: 'u-sam', name: 'Sam Carter' }];
  const h = page('groups', on(), m);
  assert.match(text(h), /People joined or left, .*Keep them/);
  assert.match(h, /data-cc-act="grp-edit"/); assert.match(h, /\+ New ring group/);
  P.S.editGroup = m.comms.groups[0].id;
  const f = text(page('groups', on(), m));
  assert.match(f, /How it rings .*Ring each person for \(seconds\) .*If nobody answers after \(seconds\) .*Then .*Who answers, in this order/);
  assert.match(page('groups', on(), m), /name="m\[\]" value="u-sam" checked/);
  reset();
  assert.strictEqual(page('groups', on(), { ...model(), comms: null }).includes('needs an internet connection'), true, 'offline: the usual card');
});

test('Sites & relay: turn calls between sites on or off, disconnect a site, branches with their codes, phones at home, the relay PC', () => {
  reset();
  const h = page('sites', on({ relayChecks: { unused: true } })); const t = text(h);
  assert.match(h, /data-cc-act="relay-set" data-on=""/, 'on: a button to turn it off');
  assert.match(h, /data-cc-act="relay-revoke" data-office="lo1" data-allow=""/);
  assert.match(t, /Harbour Street .*BR-0 Copy/); assert.match(h, /data-cc-act="branch-create"/);
  assert.match(t, /101 · Sam at home Connected now/); assert.match(h, /data-cc-act="relay-device-add"/);
  assert.match(h, /data-cc-act="relay-host"/); assert.match(h, /data-cc-act="site-name"/);
  P.S.homeOut = { server: 'relay.riyeser.com', username: 'u123', password: 'secret-pw' };
  const o = page('sites', on({ relayChecks: { unused: true } }));
  assert.match(text(o), /shown once.*relay\.riyeser\.com.*u123.*Password Hidden/); assert.ok(!o.includes('secret-pw'), 'passwords are copied, never drawn');
  reset();
});

test('Call history, Phone system and Troubleshoot come from this PC', () => {
  reset();
  assert.match(text(page('calls')), /101 · Ricky 102 · Front desk 2 min/);
  const s = page('system'); const t = text(s);
  assert.match(s, /data-cc-act="set-sww" checked/); assert.match(s, /data-cc-act="set-pub">/);
  assert.match(t, /1\. Run the phones on this PC .*2\. Keep its address steady Address 192\.168\.1\.20 .*Router 192\.168\.1\.1.*3\. Windows and the internet/); assert.match(s, /data-cc-act="set-adapter"/); assert.match(s, /data-cc-act="fixed-set"/);
  assert.match(s, /data-cc-act="ph-export"[\s\S]*data-cc-act="ph-import"/); assert.match(page('check'), /data-cc-act="ph-logs"/);
  assert.match(text(page('check')), /Change history Open the logs folder Gave phone 80:5E:C0:1A:24:3E to extension 101/);
  assert.match(t, /Signed in Arknet Fiji/);
});

test('the buttons: every one drawn is handled, needs the phones here when it changes this PC, and uses channels and actions that exist', async () => {
  reset();
  const all = ['overview', 'system', 'extensions', 'phones', 'groups', 'sites', 'check', 'calls'].map((t) => page(t, on({ relayChecks: { unused: false, steps: [{ k: 'test', s: 'warn', t: '', fix: { act: 'testcall', label: 'Test call' } }] } }))).join('');
  P.S.editPhone = '001565000001'; const m = model(); P.S.editGroup = m.comms.groups[0].id; const more = page('phones') + page('groups', on(), m); reset();
  const central = src('renderer/central.js'); const cc = src('renderer/control-centre.js');
  for (const a of new Set([...(all + more).matchAll(/data-cc-act="([a-z-]+)"/g)].map((x) => x[1]))) assert.ok(P.ACTS.has(a) || central.includes(`name === '${a}'`) || cc.includes(`name === '${a}'`), `handled: ${a}`);
  const mine = src('renderer/cc-phones.js'); const host = src('link/host.js'); const admin = src('central/admin.js');
  for (const ch of new Set([...mine.matchAll(/call\('(link:[a-zA-Z-]+)'/g)].map((x) => x[1]))) assert.ok(host.includes(`handle('${ch}'`), `the phone system answers ${ch}`);
  for (const n of new Set([...mine.matchAll(/admin\('([a-zA-Z]+)'/g)].map((x) => x[1]))) assert.ok(admin.includes(`case '${n}':`), `Central's admin does ${n}`);
  // a change to this PC's phones when they don't run here: says so, calls nothing
  const calls = []; const toasts = [];
  P.init({ call: async (...a) => { calls.push(a); return {}; }, admin: async (...a) => { calls.push(['admin', ...a]); return {}; }, model: () => m, draw() {}, toast: (t) => toasts.push(t), confirm: async () => true,
    reloadPhones: async () => {}, reloadBiz: async () => {}, loadRelay() {}, running: () => false });
  assert.strictEqual(await P.act('ext-dnd', { ext: '101' }, { checked: true }), true);
  assert.deepStrictEqual(calls, []); assert.match(toasts[0], /Run the office phones on this PC first/);
  // ring groups are online: they work from any PC
  const form = { closest: (s) => (s === '[data-ccp-form]' ? { querySelectorAll: () => [{ name: 'name', value: 'Sales' }, { name: 'extension', value: '250' }, { name: 'strategy', value: 'order' },
    { name: 'm[]', value: 'u-sam', checked: true, type: 'checkbox' }, { name: 'm[]', value: 'u-alex', checked: false, type: 'checkbox' }] } : null) };
  assert.strictEqual(await P.act('grp-save', { id: '' }, form), true);
  assert.deepStrictEqual(calls[0], ['admin', 'ringGroupSave', { id: null, info: { name: 'Sales', extension: '250', strategy: 'order', ring_seconds: undefined, timeout_seconds: undefined, fallback: undefined, fallback_group: undefined, fallback_user: undefined }, people: [{ user_id: 'u-sam' }] }]);
  assert.strictEqual(await P.act('not-a-phone-button', {}), false);
  reset();
});

test('Central’s admin: ring groups, the relay, phones at home and branches go to Riyeser online with checked arguments; demo mode refuses', () => {
  const admin = src('central/admin.js');
  for (const [n, rpc] of [['ringGroupSave', 'ring_group_save'], ['ringGroupDelete', 'ring_group_delete'], ['ringGroupsConfirm', 'ring_groups_confirm'], ['relaySet', 'link_relay_set'], ['relayRevoke', 'link_relay_revoke'],
    ['relayDeviceAdd', 'link_relay_device_add'], ['relayDeviceRemove', 'link_relay_device_remove'], ['relayEnrollCode', 'link_relay_enroll_code'], ['branchCreate', 'create_branch']])
    assert.match(admin, new RegExp(`case '${n}':[\\s\\S]{0,1600}?o\\.rpc\\('${rpc}', \\{ ws`), n);
  assert.match(admin, /Demo mode doesn’t change the phones/);
  assert.match(src('renderer/central.html'), /control-centre\.js"><\/script>\s*<script src="link-bulk\.js"><\/script>\s*<script src="cc-phones\.js"><\/script>\s*<script src="central\.js">/);
});
