// Calls and Riyeser Link Office are off for customers (owner, 3 Dec 2026); these tests switch them back on.
globalThis.__RIYESER_APPS_ON = true;   // these test Applications, Billing and Shops, which are off for customers while Riyeser is rebuilt
globalThis.__RIYESER_CALLS_ON = true;
// The Control centre (phase 1): the 🔒 Admin pop-up became a full page with a left menu, in Riyeser Central and on
// riyeser.com/link. These tests cover the parts that can be checked without a window:
//   the lock (owner or admin, two-step, 15 minutes), staff see none of it, billing for the owner only, every old
//   Admin function still reachable (OLD_ADMIN_MAP), no internet ("this PC only"), Simple / Full chosen automatically,
//   the honesty rule (Planned pills have no controls; roles are labels), demo data, and that Central only ever asks
//   Riyeser's server about this PC's own business. The window itself is checked by test/ui/control-centre-ui.js
//   (Playwright; see docs/control-centre/). The ten acceptance checks of the plan are at the end: what phase 1 can
//   already prove is tested; the rest are marked todo, so they show as pending until their phase ships.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const CC = require('../src/renderer/control-centre');
const { AdminLock, OFFLINE_NEEDS, shapeBusiness } = require('../src/central/admin');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const WS = '11111111-1111-4111-8111-111111111111'; const OTHER = '22222222-2222-4222-8222-222222222222';
const U = (n) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
const company = { mode: 'online', workspace_id: WS, name: 'Sample Trading Co' };
const owner = { host: 'central', admin: true, owner: true, biz: true, online: true, locked: true, now: Date.UTC(2026, 10, 28) };
const admin = { ...owner, owner: false };
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
/** A pretend Riyeser online: records every request, answers like the real one would for business WS. */
function fakeOnline({ role = 'owner', offline = false, userId = U(1) } = {}) {
  const calls = [];
  const down = () => { const e = new Error('Can\'t reach Riyeser. Check your internet and try again.'); e.status = 0; return e; };
  return { calls, session: { user: { id: userId, email: 'sam@sampletrading.example' } },
    async signIn(email) { if (offline) throw down(); return { email, needsCode: true }; }, signOut() { calls.push(['signOut']); },
    async verifyCode() { return true; }, async memberships() { return [{ role, display_name: 'Sam Carter', workspaces: { id: WS } }]; },
    async call(p, o = {}) { calls.push(['call', p, o.method || 'GET', o.body]); if (offline) throw down();
      if (/paypal\/subscribe/.test(p)) return { approve_url: this.approve || 'https://www.paypal.com/webapps/billing/subscriptions?ba_token=BA-1', ref: 'RI-1' };
      if (/paypal\/status/.test(p)) return { ready: true };
      if (/members/.test(p)) return [{ user_id: userId, display_name: 'Sam Carter', role: 'owner', job_role: 'manager', extension: 101 }];
      return []; },
    async rpc(fn, args) { calls.push(['rpc', fn, args]); if (offline) throw down();
      if (fn === 'my_billing') { if (role !== 'owner') throw new Error('Only the business owner can see billing.'); return { licence: { modules: {} }, subscription: null, orders: [], payments: [] }; }
      if (fn === 'billing_quote') return { amount: 25 }; return null; } };
}
async function unlocked(opts = {}, extra = {}) {
  const fake = fakeOnline(opts); const opened = [];
  const a = new AdminLock({ readCompany: () => company, isDemo: () => false, makeOnline: () => fake, deviceId: () => U(900), openExternal: async (u) => { opened.push(u); }, ...extra });
  await a.unlock('sam@sampletrading.example', 'pw'); await a.unlockCode('123456');
  return { a, fake, opened };
}

// ---------------------------------------------------------------- the same file in both places, Central's own colours
test('control-centre.js and control-centre.css are the very same files in Riyeser Central and on riyeser.com/link', () => {
  for (const f of ['control-centre.js', 'control-centre.css']) {
    const web = path.join(__dirname, '..', '..', 'website', 'team', f);
    if (!fs.existsSync(web)) continue;   // the desktop folder on its own
    assert.strictEqual(fs.readFileSync(web, 'utf8'), src(`renderer/${f}`), `${f} differs: copy desktop/src/renderer/${f} to website/team/`);
  }
  const css = src('renderer/central.css'); const cc = src('renderer/control-centre.css');
  const vars = (block) => Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const light = vars(/:root \{([\s\S]*?)\n\}/.exec(css)[1]); const dark = vars(/:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/.exec(css)[1]);
  const ccLight = vars(/\.cc-root \{([\s\S]*?)\n\}/.exec(cc)[1]); const ccDark = vars(/:root\[data-theme="dark"\] \.cc-root \{([\s\S]*?)\n\}/.exec(cc)[1]);
  for (const k of ['bg', 'panel', 'panel-2', 'line', 'head', 'text', 'muted', 'accent', 'accent-soft', 'bad', 'bad-soft', 'ok', 'ok-soft', 'warn', 'warn-soft']) {
    assert.strictEqual(ccLight[`cc-${k}`], light[k], `light --${k} is Central's`); assert.strictEqual(ccDark[`cc-${k}`], dark[k], `dark --${k} is Central's`);
  }
  assert.strictEqual(ccLight['cc-font'], light.font, 'Central\'s font');
  assert.ok([...cc.matchAll(/(^|[\s,{}>+~])\.([a-z][a-z0-9-]*)/g)].every((m) => m[2].startsWith('cc-') || m[2].startsWith('is-')), 'every class in control-centre.css is its own (cc-…, is-…)');
});

// ---------------------------------------------------------------- the menu, the lock, who sees what
test('the menu: Overview, People, Applications, Communications, Devices (PCs, Updates, Backups), Security (Audit log), Monitoring, Billing, Settings', () => {
  assert.deepStrictEqual(CC.sections(owner).map((s) => s.label), ['Overview', 'Shops', 'People', 'Applications', 'Communications', 'Devices', 'Security', 'Monitoring', 'Billing', 'Settings']);
  const tabs = (sec, ctx = owner, mode = 'full') => CC.tabsOf(sec, ctx, mode).filter((t) => !t.planned).map((t) => t.label);
  assert.deepStrictEqual(tabs('devices'), ['PCs', 'Updates', 'Backups']);
  assert.deepStrictEqual(tabs('security'), ['Overview', 'Sign-in rules', 'Audit log']);   // easier two-step: the owner's sign-in rules
  assert.deepStrictEqual(tabs('settings'), ['Organisation', 'Branches & relay', 'Online connections', 'This PC']);   // no View (owner, 7 Dec 2026)
  assert.deepStrictEqual(tabs('settings', { ...owner, host: 'web' }), ['Organisation', 'Branches & relay', 'Online connections'], 'the website has no "This PC"');
  const html = src('renderer/central.html'); const js = src('renderer/central.js');
  assert.match(html, /id="adminbtn"[^>]*aria-controls="ccv"[\s\S]*?Control centre<\/span><\/button>/, 'the locked Admin button is now Control centre');
  assert.ok(!/>\s*Admin\s*</.test(html) && !html.includes('🔒 Admin'), 'no "Admin" button left');
  assert.match(html, /<section id="ccv"[^>]*hidden>[\s\S]*data-cc-navbox[\s\S]*data-cc-main[\s\S]*data-cc-bar/, 'a page with the left menu, the main area and the phone bar');
  assert.ok(!js.includes('🔒 Admin<') && !/toast\('[^']*🔒 Admin/.test(js), 'no button or message still says 🔒 Admin');
});

test('staff see none of it: no menu, no page, and the lock refuses anyone who is not the owner or an admin', async () => {
  const staff = { ...owner, admin: false, owner: false };
  assert.deepStrictEqual(CC.sections(staff), []);
  for (const s of CC.SECTIONS) assert.strictEqual(CC.render(CC.sample(), staff, { sec: s.id, tab: '' }), '', `${s.id}: nothing for staff`);
  const fake = fakeOnline({ role: 'member' });
  const a = new AdminLock({ readCompany: () => company, isDemo: () => false, makeOnline: () => fake });
  await a.unlock('staff@sampletrading.example', 'pw');
  await assert.rejects(a.unlockCode('123456'), /Only Sample Trading Co's owner, an admin, or someone People → Access lets see the shops can open the Control centre/);
  assert.strictEqual(a.state().open, false); assert.strictEqual(a.state().level, 'none');
  await assert.rejects(a.business(), /Unlock the Control centre first/);
  await assert.rejects(a.act('removePc', { id: U(5) }), /Unlock the Control centre first/);
  // the page is only drawn once the lock is open (central.js: ctx.admin is the lock's own answer)
  assert.match(src('renderer/central.js'), /admin: !!s\.open && s\.level !== 'viewer', viewer: !!s\.open && s\.level === 'viewer',/);
  assert.match(src('renderer/central.js'), /\$\('#cclockv'\)\.hidden = !!s\.open; \$\('#ccroot'\)\.hidden = !s\.open;\s*\n\s*if \(!s\.open\) \{[^\n]*\n[^\n]*\n\s*\['#ccbody', '#ccroot \[data-cc-navbox\]', '#ccroot \[data-cc-bar\]'\]\.forEach\(\(q\) => \{ \$\(q\)\.innerHTML = ''; \}\);\s*\n\s*return renderLockView/, 'locked: the page is emptied');
});

test('billing is for the owner only: not in an admin\'s menu, not drawn for them, not read for them', async () => {
  assert.ok(CC.sections(owner).some((s) => s.id === 'billing'));
  assert.ok(!CC.sections(admin).some((s) => s.id === 'billing'), 'an admin has no Billing in the menu');
  const asAdmin = CC.render(CC.sample(), admin, { sec: 'billing', tab: '' });
  assert.ok(!/US\$|Receipts|PayPal/.test(asAdmin) && /<h1[^>]*>Overview</.test(asAdmin), 'asking for Billing as an admin shows Overview, never an amount');
  // (Shops shows takings to whoever People → Access lets see reports, an admin included; the server decides: multishop-test.sql)
  for (const s of CC.sections(admin).filter((x) => x.id !== 'shops')) assert.ok(!/US\$\s?\d/.test(CC.render(CC.sample(), admin, { sec: s.id, tab: '' })), `${s.id}: no amounts for an admin`);
  assert.match(text(CC.render(CC.sample(), owner, { sec: 'billing', tab: '' })), /Only you, the owner, see this\. All amounts in US dollars\./);
  const { a, fake } = await unlocked({ role: 'admin' });
  const b = await a.business();
  assert.strictEqual(b.billing, null);
  assert.ok(!fake.calls.some((c) => c[1] === 'my_billing' || /paypal/.test(String(c[1]))), 'my_billing and PayPal are never asked for an admin');
  const o = await unlocked({ role: 'owner' }); const ob = await o.a.business();
  assert.ok(ob.billing && ob.billing.paypalReady === true); assert.ok(o.fake.calls.some((c) => c[1] === 'my_billing'));
});

// ---------------------------------------------------------------- everything the old Admin pop-up did is still there
test('nothing lost: every section of the old Admin pop-up has a place in the Control centre, and old links land there', () => {
  const OLD = ['overview', 'pcs', 'people', 'updates', 'online', 'branches', 'backups', 'help', 'demo', 'fresh', 'advanced'];   // SECS in Central 1.9
  assert.deepStrictEqual(CC.OLD_ADMIN_MAP.map((m) => m.old), OLD);
  for (const m of CC.OLD_ADMIN_MAP) {
    const [sec, tab] = CC.resolve(m.old);
    assert.ok(CC.sections(owner).some((s) => s.id === sec), `${m.label} → ${sec}`);
    if (tab) assert.ok(CC.tabsOf(sec, owner, 'full').some((t) => t.id === tab && !t.planned), `${m.label} → ${sec} → ${tab}`);
  }
  assert.deepStrictEqual(['pcs', 'updates', 'backups', 'online', 'fresh', 'help'].map((x) => CC.resolve(x).join(':')), ['devices:pcs', 'devices:updates', 'devices:backups', 'settings:online', 'settings:thispc', 'monitoring:']);
  const html = src('renderer/central.html'); const js = src('renderer/central.js'); const os2 = src('renderer/online-sync-ui.js');
  const model = { ...CC.sample(), thisPc: { central: '1.9.2', programs: [{ id: 'central', name: 'Riyeser Central', version: '1.9.2', latest: '1.9.2' }], licence: 'Your plan.', updates: { ready: 0 }, backups: { last: null }, attention: [], checks: [{ title: 'Updates', detail: 'Up to date', go: 'devices:updates', label: 'Updates' }] } };
  const page = (sec, tab) => CC.render(model, { ...owner, hasLinkOffice: true }, { sec, tab });
  const has = (where, re, what) => assert.match(where, re, what);
  // Overview: needs attention, this PC, the business, updates, last backup
  has(page('overview', ''), /Needs you[\s\S]*Applications on this PC[\s\S]*Riyeser Central/, 'Overview');
  has(js, /attention: att\.map/, 'this PC\'s "Needs attention" items feed Needs you');
  // PCs & licences: the plan, Plan details / Licence, Check now, the PCs
  has(page('applications', 'plan'), /On your plan[\s\S]*data-lic="open"[\s\S]*data-lic="refresh"/, 'Your plan, Plan details, Check now');
  has(page('devices', 'pcs'), /HQ-FRONT-01[\s\S]*data-cc-act="pc-remove"/, 'the PCs linked to the business (and Remove, which the pop-up sent to the website)');
  // People & access: Company ID with Copy, people, join requests
  has(page('people', 'everyone'), /data-cc-act="invite"[\s\S]*Sam Carter[\s\S]*Owner/, 'people and their roles');
  has(page('settings', 'organisation'), /RIY-7K3M-Q2[\s\S]*data-cc-act="copy"/, 'Company ID with Copy');
  has(page('people', 'requests'), /Tevita Fifita[\s\S]*Approve/, 'join requests (approved here now)');
  // Updates, Backups, Online connections, Demo mode, Fresh start, Advanced: this PC's own parts, kept in the page
  for (const [slot, sec, tab, ids] of [['updates', 'devices', 'updates', ['updates', 'adm-updates']], ['backups', 'devices', 'backups', ['adm-backups']], ['online', 'settings', 'online', ['onlinep', 'onlinenow', 'online', 'adm-online', 'osset']],
    ['thispc', 'settings', 'thispc', ['adm-demo', 'adm-fresh', 'adm-advanced']]]) {
    has(page(sec, tab), new RegExp(`data-cc-slot="${slot}"`), `${sec} → ${tab} shows this PC's ${slot}`);
    const block = new RegExp(`data-slot="${slot}"[\\s\\S]*?(?=data-slot=|<nav class="cc-bar")`).exec(html)[0];
    for (const id of ids) assert.ok(block.includes(`id="${id}"`), `#${id} is in the ${slot} part`);
  }
  has(js, /if \(sec === 'devices' && tab === 'updates'\) renderAdminSection\('updates'\)/, 'Updates is drawn');
  has(js, /function autoHtml\(au\)[\s\S]*When to install updates[\s\S]*name="updwhen"[\s\S]*data-wday[\s\S]*id="whstart"/, 'when updates install and the work hours');
  has(js, /id="admcheck">Check now[\s\S]*id="admchan"[\s\S]*Early access/, 'Check now and the updates channel');
  has(js, /data-bk="all">Back up everything…[\s\S]*data-bk="restore">Restore everything from a backup…[\s\S]*data-bk="folder">Open the backups folder[\s\S]*Latest backups/, 'Backups');
  has(os2, /\$\('#osset'\)[\s\S]*name === 'osmode'|name="osmode"/, 'which PC brings in website orders');
  has(js, /data-os="guide">Connect your website[\s\S]*data-os="trail">Activity/, 'Connect your website and Activity');
  has(js, /data-demo="leave"[\s\S]*data-demo="try"/, 'Demo mode');
  has(js, /function freshBox\(\)[\s\S]*#adm-fresh[\s\S]*Start fresh…[\s\S]*Bring back a fresh start…/, 'Fresh start');
  has(js, /data-advshow[\s\S]*data-view="apps">Add a program<\/button> → Locate…[\s\S]*data-admlock>Lock the Control centre now/, 'Advanced');
  // Branches & relay
  has(page('settings', 'branches'), /Harbour Street[\s\S]*Calls between sites \(relay\)[\s\S]*HQ-SERVER[\s\S]*data-cc-go="communications:sites"[\s\S]*Communications › Sites &amp; relay/, 'Branches & relay');   // 1.13.0: in Central, not Link Office or the website
  // Get help & diagnostics
  has(page('monitoring', ''), /data-cc-act="report"[\s\S]*Ask me each time[\s\S]*data-cc-act="gethelp"[\s\S]*data-help="central"/, 'Report an issue, Get help, Help pages');
  has(page('monitoring', ''), /T-1042[\s\S]*data-cc-act="ticket-open"/, 'Your help requests (listed here now)');
  // the old ways in still work: the attention pop-over, "Unlock" from Update now?, Manage this PC
  has(js, /data-adm-go="overview">Control centre<\/button>/); has(js, /if \(k === 'unlock'\) \{ d\.close\(\); openAdmin\('updates'\)/); has(js, /if \(a === 'manage'\) openAdmin\('overview'\)/);
  has(js, /if \(sec\) \{ const \[s, t\] = CCX\.resolve\(sec\)/, 'openAdmin takes the old section names');
  // and the things only an unlocked Control centre may do are still guarded in the main process
  const main = src('central-main.js');
  for (const h of ['central:licenceRemove', 'onlineSync:setMode', 'central:setUpdateWhen', 'central:setWorkHours', 'fresh:start', 'fresh:bringBack', 'central:setChannel', 'central:uninstall'])
    assert.match(main, new RegExp(`handle\\('${h}'[\\s\\S]{0,400}?admin\\.require\\(\\)`), `${h} needs the unlocked Control centre`);
});

// ---------------------------------------------------------------- Simple and Full
test('Simple or Full is chosen automatically: 1 branch and up to 5 PCs is Simple; the owner can choose in Settings', () => {
  assert.strictEqual(CC.viewMode({ branches: 1, pcs: 5 }), 'simple'); assert.strictEqual(CC.viewMode({ branches: 0, pcs: 0 }), 'simple');
  assert.strictEqual(CC.viewMode({ branches: 2, pcs: 1 }), 'full', 'a second branch'); assert.strictEqual(CC.viewMode({ branches: 1, pcs: 6 }), 'full', 'a sixth PC');
  assert.strictEqual(CC.viewMode({ branches: 3, pcs: 9, pref: 'simple' }), 'simple'); assert.strictEqual(CC.viewMode({ branches: 1, pcs: 1, pref: 'full' }), 'full');
  const small = CC.sample(Date.now(), { full: false }); const big = CC.sample();
  assert.deepStrictEqual([small.branches.length, small.pcs.length, big.branches.length, big.pcs.length], [1, 3, 3, 7]);
  const s = (m, sec, tab) => CC.render(m, owner, { sec, tab });
  for (const [sec, tab, re] of [['people', 'everyone', /Groups|Access requests|All branches|<th[^>]*>Branch</], ['communications', 'overview', /Queues|>Numbers |>Voicemail /], ['devices', 'pcs', /Organisation rules/]]) {
    assert.ok(!re.test(s(small, sec, tab)), `Simple hides it: ${sec} ${re}`); assert.ok(re.test(s(big, sec, tab)), `Full shows it: ${sec} ${re}`);
  }
  // owner, 7 Dec 2026: no Settings → View any more; the Control centre always chooses Simple or Full by itself
  assert.ok(!/data-cc-view|How much the Control centre shows/.test(s(small, 'settings', 'view') + s(big, 'settings', 'organisation')), 'no View choice');
  assert.ok(!/data-cc-tab="view"|>View</.test(s(big, 'settings', 'organisation')), 'no View tab');
  assert.ok(!/All branches/.test(CC.render(small, { ...owner, viewPref: 'full' }, { sec: 'people', tab: 'everyone' })), 'an old stored choice is ignored');
  assert.ok(!/cc-view|viewPref/.test(src('renderer/central.js')), 'nothing kept on this PC');
});

// ---------------------------------------------------------------- no internet
test('no internet: it opens for the owner or admin signed in on this PC, at "this PC only"; staff and strangers stay out', async () => {
  const saved = { ws: WS, email: 'sam@sampletrading.example', role: 'owner' };
  const mk = (role) => new AdminLock({ readCompany: () => company, isDemo: () => false, makeOnline: () => fakeOnline({ offline: true }), savedRole: () => (role ? { ...saved, role } : null) });
  const a = mk('owner');
  assert.deepStrictEqual(await a.unlock('Sam@SampleTrading.example', 'anything'), { offline: true });
  const st = a.state(); assert.deepStrictEqual([st.open, st.level, st.role], [true, 'offline', 'owner']);
  assert.deepStrictEqual(await a.business(), { online: false, me: { email: saved.email, role: 'owner' } }, 'nothing about the business can be read');
  assert.throws(() => a.require(), new RegExp(OFFLINE_NEEDS.slice(0, 40)), 'fresh start, restore, uninstall and the rest stay locked');
  await assert.rejects(a.act('removePc', { id: U(1) }), /needs an internet connection/);
  await assert.rejects(mk('member').unlock(saved.email, 'x'), /only opens for the owner or admin whose Riyeser account is signed in on this PC/);
  await assert.rejects(mk(null).unlock(saved.email, 'x'), /Can’t reach Riyeser/);
  await assert.rejects(mk('owner').unlock('someone@else.example', 'x'), /Can’t reach Riyeser/, 'another email than the one signed in here');
  await assert.rejects(new AdminLock({ readCompany: () => company, isDemo: () => false, makeOnline: () => fakeOnline({ offline: true }), savedRole: () => ({ ...saved, ws: OTHER }) }).unlock(saved.email, 'x'), /Can’t reach Riyeser/, 'an owner of another business');
  // what the page shows: this PC's sections work, the others say plainly that they need a connection
  const off = { ...owner, online: false, offlineLevel: true };
  const m = { online: false, me: { email: saved.email, role: 'owner' }, business: { name: 'Sample Trading Co' }, thisPc: { central: '1.9.2', programs: [{ id: 'central', name: 'Riyeser Central', version: '1.9.2' }], updates: { ready: 0 }, backups: { last: null }, attention: [], checks: [] } };
  assert.deepStrictEqual(CC.needConnection(off), ['Shops', 'People', 'Communications', 'Billing']);
  const ov = text(CC.render(m, off, { sec: 'overview', tab: '' }));
  assert.match(ov, /No internet right now These sections need a connection: Shops, People, Communications, Billing \. Everything about this PC still works\./);
  for (const sec of ['people', 'communications', 'billing']) assert.match(text(CC.render(m, off, { sec, tab: '' })), /needs an internet connection .* Nothing is lost\. Try again/, sec);
  assert.match(CC.render(m, off, { sec: 'devices', tab: 'updates' }), /data-cc-slot="updates"/); assert.match(CC.render(m, off, { sec: 'devices', tab: 'backups' }), /data-cc-slot="backups"/);
  assert.match(CC.render(m, off, { sec: 'applications', tab: 'thispc' }), /Riyeser Central/); assert.match(text(CC.render(m, off, { sec: 'devices', tab: 'pcs' })), /The list of PCs needs an internet connection/);
  assert.match(CC.navHtml(m, off, { sec: 'overview' }), /this PC only until you’re online/);
  assert.ok(!/undefined|NaN/.test(ov));
  // the main process marks "couldn't reach Riyeser" so the lock can tell it from a wrong password
  assert.match(src('core/online.js'), /catch \{ const e = new Error\(plain\(0\)\); e\.status = 0; throw e; \}/);
});

// ---------------------------------------------------------------- the honesty rule
test('honesty: what is not real yet carries a Planned pill and no controls; roles are labels and the person page says so', () => {
  const m = CC.sample();
  for (const s of CC.sections(owner)) for (const t of [{ id: '' }, ...CC.tabsOf(s.id, owner, 'full').filter((x) => !x.planned)]) {
    const html = CC.render(m, owner, { sec: s.id, tab: t.id });
    // a planned tab is plain text, never a button; a row with a Planned pill has no button, input, select or switch in it
    for (const tab of html.match(/<span class="cc-tab planned"[\s\S]*?<\/span>\s*<\/span>|<span class="cc-tab planned"[^>]*>[^<]*<span class="cc-pln">Planned<\/span><\/span>/g) || []) assert.ok(!/<button|<input|data-cc-tab/.test(tab), `${s.id}: a planned tab can't be pressed`);
    for (const row of html.match(/<div class="cc-li">(?:(?!<div class="cc-li">)[\s\S])*?<span class="cc-pln">Planned<\/span><\/div>/g) || []) assert.ok(!/<button|<input|<select|cc-sw|data-cc-act|data-cc-go/.test(row), `${s.id}: a planned row has no controls: ${row.slice(0, 80)}`);
    assert.ok(!/Remind them|Fix all|Approve<\/button>\s*<\/div>\s*<\/div>\s*<div class="cc-li"|Lock a lost PC<\/button>|Export audit log<\/button>|Weekly email/.test(html), `${s.id}: nothing from the pictures that isn't built`);
    assert.ok(!/type="checkbox"[^>]*data-cc-bulk|class="cc-ckc"/.test(html), `${s.id}: no bulk tick boxes`);
  }
  // before Riyeser's server has people's programs and access (model.access null), the page says roles are labels
  const old = { ...m, access: null, invites: null };
  const p = CC.render(old, owner, { sec: 'people', tab: 'everyone', person: 'u-priya' });
  assert.match(text(p), /Job roles are labels for now\. Choosing “Bookkeeper” or “Sales” doesn’t yet change what the person can open or do inside a program\./);
  assert.match(p, /Privileges inside each program<\/b>[\s\S]*?<span class="cc-pln">Planned<\/span>/);
  assert.deepStrictEqual([...p.matchAll(/<input type="checkbox" name="([a-z]+)"/g)].map((x) => x[1]).filter((n) => n !== 'br'), ['admin'], 'the only ticks are Admin and the branches: both real');
  assert.match(text(CC.render(old, owner, { sec: 'people', tab: 'everyone' })), /Job roles are labels for now : they say what someone’s job is, and the programs don’t check them yet\./);
  assert.ok(!/person-add/.test(CC.render(old, owner, { sec: 'people', tab: 'everyone' })), 'no Add a person until the server can make codes');
  assert.match(text(CC.render(old, owner, { sec: 'people', tab: 'codes' })), /Join codes aren’t ready yet/);
  // once it has them: real programs and access on the person page, and no "labels" note
  const now = CC.render(m, owner, { sec: 'people', tab: 'everyone', person: 'u-priya' });
  assert.ok(!/labels for now/.test(now) && /data-cc-form="access"/.test(now) && /name="lv_payroll"/.test(now));
  assert.match(text(CC.render(m, owner, { sec: 'security', tab: 'overview' })), /Everyone must use two-step sign-in Not only owners and admins\. From a date you choose, with reminders first\. Planned/);
  assert.match(text(CC.render(m, owner, { sec: 'security', tab: 'overview' })), /Owners and admins with two-step sign-in on All of them\./, 'who has it on is real now (easier two-step)');
  assert.match(text(CC.render(m, owner, { sec: 'communications', tab: 'overview' })), /Read-only for now/);
  assert.ok(!/<button[^>]*>(Manage|Edit|\+ Extension)/.test(CC.render(m, owner, { sec: 'communications', tab: 'extensions' })), 'Communications changes nothing in this phase');
  assert.ok(CC.PLANNED.length >= 12 && CC.PLANNED.every((x) => x.phase >= 2 && x.label && x.where));
});

test('demo mode: Sample Trading Co with made-up people only (Sam, Alex, Priya, Tevita), and changes stay in memory', async () => {
  const m = CC.sample();
  assert.strictEqual(m.business.name, 'Sample Trading Co');
  const names = [...m.people.map((p) => p.name), ...m.requests.map((r) => r.name)];
  for (const n of ['Sam Carter', 'Alex Morgan', 'Priya Nair', 'Tevita Fifita']) assert.ok(names.includes(n), n);
  assert.ok(JSON.stringify(m).match(/@[a-z.]+/g).every((d) => d === '@sampletrading.example'), 'only the made-up address');
  // (Suva Central, Nadi Airport and Beach Kiosk are the owner's own made-up shops for multi-shop, 4 Dec 2026)
  assert.ok(!/Ricky|Josefa|Litia|Lautoka/.test(JSON.stringify(m) + src('central/admin.js')), 'no names that could be real people or places from earlier demos');
  assert.ok(!/demoState\.on \? 'Ricky/.test(src('renderer/central.js')));
  const a = new AdminLock({ readCompany: () => null, isDemo: () => true, makeOnline: () => { throw new Error('never online in demo mode'); } });
  await a.unlock('', ''); await a.unlockCode('123456');
  const before = await a.business(); assert.strictEqual(before.demo, true);
  await a.act('decideJoin', { id: 'r1', approve: true, job: 'sales', admin: false, branches: ['b-ng'] });
  await a.act('removePc', { id: 'd7' }); await a.act('setAccess', { id: 'u-priya', job: 'payroll', admin: true, branches: ['b-rv'] });
  const after = await a.business();
  assert.ok(after.people.some((p) => p.name === 'Tevita Fifita' && p.job === 'sales')); assert.strictEqual(after.requests.length, 0);
  assert.strictEqual(after.pcs.length, before.pcs.length - 1); assert.deepStrictEqual([after.people.find((p) => p.id === 'u-priya').role, after.branches.find((b) => b.id === 'b-rv').people.includes('u-priya')], ['admin', true]);
  assert.strictEqual(after.audit.length, before.audit.length + 3, 'each change is in the demo\'s history');
  await assert.rejects(a.act('paypalSubscribe', { mods: ['plus'] }), /Demo mode never takes a payment/);
});

// ---------------------------------------------------------------- what Central asks Riyeser's server
test('changes: only the listed ones, with checked arguments, always for this PC\'s own business; PayPal is the only page that opens', async () => {
  const { a, fake, opened } = await unlocked();
  fake.calls.length = 0;
  await a.act('setAccess', { id: U(2), job: 'bookkeeper', admin: true, branches: [U(50), 'not-an-id'] });
  assert.deepStrictEqual(fake.calls.pop(), ['rpc', 'set_access', { ws: WS, person: U(2), job_role: 'bookkeeper', make_admin: true, branch_ids: [U(50)] }]);
  await a.act('setAccess', { id: U(2), job: 'superuser', admin: false, branches: [] });
  assert.strictEqual(fake.calls.pop()[2].job_role, 'staff', 'an unknown job role is never sent');
  await a.act('decideJoin', { id: U(3), approve: false, job: 'manager', admin: true, branches: [U(50)] });
  assert.deepStrictEqual(fake.calls.pop()[2], { request: U(3), approve: false, job_role: null, make_admin: false, branch_ids: [] }, 'declining gives nothing');
  await a.act('removePerson', { id: U(2) });
  assert.deepStrictEqual(fake.calls.pop().slice(1, 3), [`/rest/v1/members?workspace_id=eq.${WS}&user_id=eq.${U(2)}`, 'DELETE']);
  await a.act('removePc', { id: U(7) });
  assert.deepStrictEqual(fake.calls.pop().slice(1, 3), [`/rest/v1/devices?workspace_id=eq.${WS}&id=eq.${U(7)}`, 'DELETE'], 'a PC is only ever removed from this business');
  // an id that isn't an id never reaches the address (no way to widen the filter)
  for (const bad of ['', '*', `${U(7)}&workspace_id=neq.${WS}`, `eq.${U(7)},workspace_id.eq.${OTHER}`, '../devices']) {
    await assert.rejects(a.act('removePc', { id: bad }), /doesn’t look right/); await assert.rejects(a.act('removePerson', { id: bad }), /doesn’t look right/);
    await assert.rejects(a.act('setAccess', { id: bad }), /doesn’t look right/); await assert.rejects(a.act('decideJoin', { id: bad, approve: true }), /doesn’t look right/);
  }
  assert.strictEqual(fake.calls.length, 0, 'nothing was sent for any of them');
  // a business can't be chosen from the window: ws in the arguments is ignored
  await a.act('billingQuote', { ws: OTHER, mods: ['plus', 'hacked'], users: { plus: 9999, other: 2 }, people: 4, period: 'weekly', tills: 0 });
  assert.deepStrictEqual(fake.calls.pop(), ['rpc', 'billing_quote', { ws: WS, mods: ['plus'], people: 4, billing_period: 'monthly', users: { plus: 500 }, tills: 1 }]);
  await assert.rejects(a.act('billingQuote', { mods: [] }), /Tick at least one program/);
  for (const name of ['deleteWorkspace', 'rpc', 'call', '__proto__', 'constructor', '']) await assert.rejects(a.act(name, {}), /can’t do that from here/, name);
  // Buy now, and the browser: only PayPal's own approval page
  const r = await a.act('paypalSubscribe', { mods: ['estimate'], users: { estimate: 3 }, people: 3, period: 'monthly', buyNow: true });
  assert.deepStrictEqual(fake.calls.pop().slice(1), ['/functions/v1/paypal/subscribe', 'POST', { ws: WS, modules: ['estimate'], people: 3, billing: 'monthly', users: { estimate: 3 }, tills: 1, buy_now: true }]);
  assert.deepStrictEqual([r, opened], [{ opened: true, ref: 'RI-1' }, ['https://www.paypal.com/webapps/billing/subscriptions?ba_token=BA-1']]);
  for (const url of ['https://paypal.com.evil.example/pay', 'http://www.paypal.com/x', 'https://evil.example/?https://www.paypal.com/', 'javascript:alert(1)', '']) {
    fake.approve = url || ' '; opened.length = 0;
    await assert.rejects(a.act('paypalSubscribe', { mods: ['plus'] }), /nothing was started/); assert.deepStrictEqual(opened, [], `not opened: ${url}`);
  }
  await a.act('openManage', {}); assert.deepStrictEqual(opened, ['https://www.paypal.com/myaccount/autopay/']);
  assert.match(src('central-main.js'), /handle\('admin:act', \(name, args\) => admin\.act\(String\(name \|\| ''\), args && typeof args === 'object' \? args : \{\}\)\)/);
  // the Billing page says it, and has both ways to start (when the trial ends, or Buy now)
  const form = { mods: ['estimate'], typed: {}, users: { estimate: 3 }, period: 'monthly', start: 'now', quote: { amount: 20, charge_from: '2027-01-08', charged_today: false }, nowQuote: { due_now: 20, buy_now: true } };
  const page = CC.render(CC.sample(), { ...owner, prices: { estimate: 20, users_included: 3 } }, { sec: 'billing', tab: '', billForm: form });
  assert.match(text(page), /Start paying when my free trial ends .* Buy now: start my paid plan today .* Charged today when you pay: US\$20\.00/);
  assert.match(text(page), /Only the PayPal approval opens your browser/); assert.match(page, /<button class="cc-btn">Pay with PayPal/);
});

test('reading: every request is about this PC\'s business, and what comes back is shaped to what the pages show', async () => {
  const { a, fake } = await unlocked();
  fake.calls.length = 0; await a.business();
  const rest = fake.calls.filter((c) => c[0] === 'call' && /^\/rest\/v1\//.test(c[1]));
  assert.deepStrictEqual(rest.map((c) => /^\/rest\/v1\/([a-z_]+)/.exec(c[1])[1]).sort(), ['audit_log', 'branches', 'devices', 'join_requests', 'members', 'members', 'person_invites', 'workspaces']);
  for (const c of rest) assert.ok(new RegExp(`(workspace_id|id)=eq\\.${WS}`).test(c[1]) && !c[1].includes(OTHER) && c[2] === 'GET', c[1]);
  const rpcs = fake.calls.filter((c) => c[0] === 'rpc');
  assert.deepStrictEqual(rpcs.map((c) => c[1]).sort(), ['access_overview', 'company_licence', 'link_overview', 'link_relay_status', 'link_status', 'my_billing', 'my_tickets', 'ring_groups_list', 'shops_events', 'shops_overview', 'shops_stock', 'two_step_alerts', 'two_step_policy_get', 'users_licences']);
  for (const c of rpcs) assert.ok(c[1] === 'my_tickets' ? Object.keys(c[2]).length === 0 : c[2].ws === WS, `${c[1]} for this business`);
  const b = shapeBusiness({ pcs: [{ id: U(1), device_name: 'OLD', retired_at: '2026-01-01' }, { id: U(2), device_name: 'HQ', programs: [{ id: 'pos', version: '1.6.0' }, { nope: 1 }], user_id: U(9) }], people: [{ user_id: U(9), display_name: 'Sam', role: 'owner' }] }, { deviceId: U(2) });
  assert.deepStrictEqual(b.pcs.map((p) => [p.name, p.thisPc, p.programs]), [['HQ', true, [{ id: 'pos', version: '1.6.0' }]]], 'a PC that was replaced counts once');
  assert.deepStrictEqual(CC.perProgram([{ programs: [{ id: 'pos', version: '1.6.0' }] }, { programs: [{ id: 'pos', version: '1.5.9' }, { id: 'pdf', version: '0.26.0' }] }]), [{ id: 'pos', pcs: 2, versions: ['1.5.9', '1.6.0'] }, { id: 'pdf', pcs: 1, versions: ['0.26.0'] }]);
});

test('Needs you: only real things (people waiting to join, this PC\'s own problems, a locked program that is installed)', () => {
  const m = CC.sample(); m.requests = [];
  // shop linking: PCs that rang head office and wait (the demo has 3) come first, to Shops → Requests
  assert.deepStrictEqual(CC.needsYou(m, owner).map((n) => [n.title, n.detail, n.go, n.label])[0], ['3 PCs ask to link', 'FRONT-COUNTER-2 (Nadi Airport), KIOSK-TILL-2 (Beach Kiosk) and WH-LAPTOP (Warehouse)', 'shops:requests', 'See the requests']);
  m.link.requests = [];
  // easier two-step: someone signed in with an emailed code (check it was them) goes to Security
  assert.deepStrictEqual(CC.needsYou(m, owner).map((n) => [n.title, n.go]), [['Priya Nair signed in with an emailed code', 'security:overview']]);
  m.twoStep.alerts = []; assert.deepStrictEqual(CC.needsYou(m, owner), []);
  m.requests = [{ id: 'r', name: 'Tevita Fifita' }];
  assert.deepStrictEqual(CC.needsYou(m, owner).map((n) => [n.title, n.go]), [['1 person is waiting to join', 'people:requests']]);
  m.thisPc = { programs: [], updates: { ready: 2 }, attention: [{ id: 'backup', title: 'No backup for over a week', go: 'devices:backups' }] };
  assert.deepStrictEqual(CC.needsYou(m, owner).map((n) => n.go), ['people:requests', 'devices:backups', 'devices:updates']);
  assert.deepStrictEqual(CC.badges(m, owner), { overview: 3, shops: 0, people: 1, devices: 2, monitoring: 0, billing: 0, security: 0 });
  m.plan.rows.push({ id: 'basic', name: 'Accounting Basics', text: 'Trial ended', tone: 'bad' });
  assert.strictEqual(CC.needsYou(m, owner).length, 3, 'a program nobody has installed is never nagged about');
  m.pcs[0].programs.push({ id: 'accounting-basics', version: '3.4.1' });
  assert.deepStrictEqual([CC.needsYou(m, owner).pop().go, CC.needsYou(m, admin).pop().go], ['billing', 'applications:plan'], 'the owner is sent to Billing, an admin to the plan');
});

// ---------------------------------------------------------------- the plan's ten acceptance checks
// 1 is tested here for Central (and in website/team/test/security-test.sql and rules-test.sql for the database, which
// refuses another business whatever a program sends). 8 and 10 are tested as far as phase 1 goes. The rest need the
// database work of phases 2 to 4: they are todo here, so each one shows as pending until it is built.
test('acceptance 1: a request for another business\'s data is refused (Central never sends one; the database refuses the rest)', async () => {
  const { a, fake } = await unlocked();
  fake.calls.length = 0;
  await a.business(); await a.act('removePc', { id: U(7), ws: OTHER, workspace_id: OTHER }); await a.act('setAccess', { id: U(2), ws: OTHER });
  assert.ok(!JSON.stringify(fake.calls).includes(OTHER), 'another business\'s id never leaves this PC');
  const other = fakeOnline(); other.memberships = async () => [{ role: 'owner', workspaces: { id: OTHER } }];
  const b = new AdminLock({ readCompany: () => company, isDemo: () => false, makeOnline: () => other });
  await b.unlock('owner@other.example', 'pw');
  await assert.rejects(b.unlockCode('123456'), /Only Sample Trading Co's owner, an admin, or someone People → Access/, 'the owner of another business can\'t open this PC\'s Control centre');
  const sql = path.join(__dirname, '..', '..', 'website', 'team', 'test', 'security-test.sql');
  if (fs.existsSync(sql)) { const t = fs.readFileSync(sql, 'utf8');
    for (const fn of ['set_access', 'decide_join', 'company_licence', 'my_billing', 'link_status', 'ring_groups_list', 'link_relay_status', 'billing_quote'])
      assert.ok(t.includes(fn) || fs.readFileSync(path.join(path.dirname(sql), 'rules-test.sql'), 'utf8').includes(fn), `${fn} is in the database's cross-business tests`); }
});
test('acceptance 2: turning a program off for a person refuses every action in it', { todo: 'phase 3: privileges per program (new tables)' }, () => { /* pending: written with its phase */ });
test('acceptance 3: branch scope is enforced (a Northgate cashier cannot see Riverside records)', { todo: 'phase 3: record scope' }, () => { /* pending: written with its phase */ });
test('acceptance 4: an IT admin cannot give themselves payroll access; the attempt is refused and logged', { todo: 'phase 3: no one edits their own grants; refused attempts in the log' }, () => { /* pending: written with its phase */ });
test('acceptance 5: a grant past its end date stops working without anyone acting', { todo: 'phase 3: end dates on grants' }, () => { /* pending: written with its phase */ });
test('acceptance 6: an approval over the person\'s limit is refused on the server', { todo: 'phase 3: approval limits' }, () => { /* pending: written with its phase */ });
test('acceptance 7: a sensitive grant with one approver does not take effect; nobody approves twice', { todo: 'phase 3: second approver' }, () => { /* pending: written with its phase */ });
test('acceptance 8 (phase 1 part): the audit log is shown as it is and offers no way to edit or delete it', () => {
  const m = CC.sample(); const html = CC.render(m, owner, { sec: 'security', tab: 'audit' });
  assert.strictEqual((html.match(/<tr><td>/g) || []).length, m.audit.length, 'every entry');
  assert.ok(!/<button|<input|<select|data-cc-act/.test(/<table[\s\S]*<\/table>/.exec(html)[0]), 'no controls in the log');
  assert.match(text(html), /nobody can edit or delete it\. Passwords and private content are never recorded\. Refused attempts, old and new values for every change, and export are Planned/);
  assert.deepStrictEqual(CC.auditLine({ actor: 'u1', action: 'members.update', details: { user_id: 'u2', job_role: { was: 'staff', now: 'bookkeeper' } } }, { u1: 'Sam Carter', u2: 'Priya Nair' }), { who: 'Sam Carter', what: 'changed someone\'s access', about: 'Priya Nair', changed: 'job role' });
  assert.ok(![...Object.keys(require('../src/central/admin').AdminLock.prototype), 'x'].some((k) => /audit/i.test(k)), 'Central has no function that writes the log');
  assert.ok(!/audit_log[^`']*`,\s*\{\s*method: '(POST|PATCH|DELETE)'/.test(src('central/admin.js')));
});
test('acceptance 8 (rest): every change stores old and new values; refused attempts are logged', { todo: 'phase 2: audit log additions' }, () => { /* pending: written with its phase */ });
test('acceptance 9: after the phone move every extension, ring group and desk phone still works', { todo: 'phase 4: Communications takes over Link Office (checklist in docs/control-centre/link-office-checklist.md)' }, () => { /* pending: written with its phase */ });
test('acceptance 10 (phase 1 part): the same jobs on a phone and on a PC: one set of pages, a bottom bar with Home, People, Link, More', () => {
  const m = CC.sample(); const bar = CC.barHtml(m, owner, { sec: 'overview' });
  assert.deepStrictEqual([...bar.matchAll(/<span>([^<]+)<\/span>/g)].map((x) => x[1]), ['Home', 'People', 'Link', 'More']);
  const more = CC.render(m, owner, { sec: 'overview', more: true });
  assert.deepStrictEqual([...more.matchAll(/data-cc-nav="([a-z]+)"/g)].map((x) => x[1]), ['shops', 'applications', 'communications', 'devices', 'security', 'monitoring', 'billing', 'settings'], 'everything else is under More');
  const css = src('renderer/control-centre.css');
  assert.match(css, /@media \(max-width: 760px\) \{[\s\S]*\.cc-nav \{ display: none; \}[\s\S]*\.cc-bar \{ display: grid;/);
  assert.ok(!/1366|1280/.test(css), 'no layout tied to one screen size');
});

test('Billing: Add people is its own button; it ticks the programs the business pays for (not free trials), and says to change the numbers', async () => {
  const b = { modules: { basic: { status: 'active' }, bookings: { status: 'active' }, estimate: { status: 'trial', days_left: 88 }, pos: { status: 'none' } }, payments: [], orders: [] };
  const m = { ...CC.sample(), billing: b };
  const page = text(CC.render(m, owner, { sec: 'billing', tab: '' }));
  assert.match(page, /Add people .*Add programs/);
  assert.match(page, /Programs marked Paid are paid for\. The others are free for 30 days/); assert.doesNotMatch(page, /aren’t paying for anything/);
  const st = { billForm: null }; const cc = { state: st, draw() {} };
  const act = CC.actions(cc, { model: () => m, toast() {}, reload: async () => {}, api: {} });
  await act('bill-add', { mode: 'people' });
  assert.deepStrictEqual([st.billForm.mode, st.billForm.mods.sort()], ['people', ['basic', 'bookings']]);
  const form = text(CC.render(m, { ...owner, prices: { users_included: 3 } }, { sec: 'billing', tab: '', billForm: st.billForm }));
  assert.match(form, /Add people .*Change the number next to a program to how many people will use it/);
  await act('bill-add', { mode: 'programs' });
  assert.deepStrictEqual(st.billForm.mods, []);
  assert.match(text(CC.render(m, owner, { sec: 'billing', tab: '', billForm: st.billForm })), /Add programs .*Tick a program to add it/);
});
