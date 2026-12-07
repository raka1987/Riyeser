#!/usr/bin/env node
// The Control centre in Riyeser Central's own window code (central.html, central.css, central.js, control-centre.js),
// opened in Chromium with a pretend main process, to check what only a window can show:
//   the lock (email and password, then the code; staff refused; nothing behind it), every section at 1366x768,
//   1280x720 and 390 wide (no sideways scroll, nothing cut off), the keyboard, no internet ("this PC only"), Simple and
//   Full, billing for the owner only, and that a change asks first and goes to the main process with the right words.
// Not part of `npm test` (it needs Playwright's Chromium): run it by hand or in a job that has it.
//   node desktop/test/ui/control-centre-ui.js [--out=<folder for screenshots>]
// The business data is control-centre.js's own sample (Sample Trading Co), the same the real demo mode shows.
const path = require('path'); const fs = require('fs');
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const R = path.join(__dirname, '..', '..', 'src', 'renderer');
const CC = require(path.join(R, 'control-centre.js'));
const out = (process.argv.find((a) => a.startsWith('--out=')) || '').slice(6);
if (out) fs.mkdirSync(out, { recursive: true });
let failed = 0; const check = (ok, what) => { if (!ok) { failed++; console.log('  FAIL', what); } };

/** The pretend main process: answers what the window asks at start, and the Control centre's own calls. */
function stub(sc) {
  const calls = []; window.__calls = calls;
  const progs = [['accounting', 'Accounting Plus', '3.4.1'], ['payroll', 'Payroll', '2.8.1'], ['pos', 'POS', '1.6.0'], ['team', 'Link', '1.3.1'], ['linkoffice', 'Link Office', '1.3.1'], ['desk', 'Documents', '1.2.0'], ['pdf', 'PDF', '0.26.0'], ['bookings', 'Bookings', '1.4.2'], ['estimate', 'Estimate', '1.1.0'], ['invoices', 'Invoices', '1.2.0']]
    .map(([id, name, v], i) => ({ id, name, full: `Riyeser ${name}`, desc: '', status: i < 7 ? 'installed' : 'missing', version: v }));
  const st = { open: false, level: 'none', pending: false, role: null, email: null };
  const state = () => ({ needed: sc.linked, open: !sc.linked || st.open, email: st.email, until: Date.now() + 9e5, idle: 9e5, demo: false, pendingCode: st.pending, level: !sc.linked ? 'local' : !st.open ? 'none' : st.level, role: st.role,
    code: st.pending ? { windowHours: 8, email: true, backup: true } : null,   // easier two-step: what the code step offers
    perms: st.level === 'viewer' ? sc.viewer.perms : null, accessRole: st.level === 'viewer' ? sc.viewer.role : null });
  const company = sc.linked ? { mode: 'online', name: 'Sample Trading Co', company_code: 'RIY-7K3M-Q2', workspace_id: 'w', your_name: sc.role === 'member' ? 'Mele Tupou' : 'Sam Carter', kind: 'business' } : sc.individual ? null : { mode: 'local', name: 'Sample Trading Co', your_name: 'Sam Carter', kind: 'business' };
  const biz = sc.biz;
  const act = (name, a) => {
    if (name === 'billingQuote') return { amount: 20 * a.mods.length, charge_from: '2027-01-08', charged_today: false, buy_now: !!a.buyNow, due_now: 20 * a.mods.length, early_bird: false };
    if (name === 'paypalSubscribe') return { opened: true, ref: 'RI-TEST-1' };
    if (name === 'removePc') biz.pcs = biz.pcs.filter((p) => p.id !== a.id);
    if (name === 'decideJoin') biz.requests = biz.requests.filter((r) => r.id !== a.id);
    return true;
  };
  const A = {
    'app:version': () => '1.9.2', 'app:platform': () => 'win32', 'demo:get': () => ({ on: false, business: 'Sample Trading Co', neverSetUp: false }),
    'central:programs': () => progs, 'central:today': () => ({ calendars: 0, meetings: [], meetingErrors: [], tasks: [], taskCount: 0, money: { found: false }, recent: [], payroll: { found: false, lastRun: null }, organisedRoot: '' }),
    'central:checklist': () => ({ hidden: true, items: [], done: 0, total: 0, planMissing: [] }), 'onlineSync:status': () => ({ view: 'off', syncing: false, mode: 'auto', recent: [] }),
    'backup:status': () => ({ folder: 'C:\\Users\\sam\\Documents\\Riyeser\\Backups\\Everything', backups: [{ name: 'Riyeser backup 2026-11-28.zip', when: new Date(Date.now() - 5 * 3600000).toISOString() }] }), 'backup:result': () => null,
    'central:autoUpdate': () => ({ mode: 'outside', hours: { days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' }, inWork: false, demo: false, allowed: true, last: null, history: [], waiting: {}, attention: [], pending: [], ready: [], week: false }),
    'central:updates': () => ({ checkedAt: Date.now(), updates: [{ id: 'payroll', name: 'Riyeser Payroll', from: '2.8.1', to: '2.8.2' }] }),
    'central:versions': () => ({ installed: Object.fromEntries([['central', '1.9.2'], ...progs.filter((p) => p.status === 'installed').map((p) => [p.id, p.version])]), latest: Object.fromEntries([['central', '1.9.2'], ...progs.map((p) => [p.id, p.id === 'payroll' ? '2.8.2' : p.version])]), channel: 'stable', release: 'Riyeser 2026.11.28' }),
    'central:licence': () => ({ mode: 'trial', daysLeft: 60, trialEnds: new Date(Date.now() + 60 * 864e5).toISOString() }),
    'company:get': () => ({ company, role: sc.linked ? sc.role : null, kind: company ? 'business' : null, onlineReady: true, signedIn: sc.linked ? (sc.role === 'member' ? 'mele@sampletrading.example' : 'sam@sampletrading.example') : null, pendingJoin: null, skipped: !company, unlinked: false, signedOut: false, lastEmail: '' }),
    'firstrun:get': () => ({ show: false, run: null }), 'central:prefs': () => ({ startWithWindows: true, notify: true, canStart: true }), 'central:usageGet': () => ({ on: true }),
    'admin:state': state, 'admin:touch': state, 'admin:lock': () => { Object.assign(st, { open: false, pending: false, level: 'none', role: null, email: null }); return state(); },
    'admin:unlock': (email) => { if (sc.offline) { if (sc.role === 'member') throw new Error('Can’t reach Riyeser, so it can’t check who you are. Without internet the Control centre only opens for the owner or admin whose Riyeser account is signed in on this PC. Check the internet and try again.');
      Object.assign(st, { open: true, level: 'offline', role: sc.role, email }); return { offline: true }; } st.pending = true; st.email = email; return { needsCode: true }; },
    'admin:email-send': () => ({ ok: true, to: 's•••@sampletrading.example' }),
    'admin:code': (code, opts) => { window.__trust = !!(opts && opts.trust); if (code !== '123456') throw new Error('That code isn’t right.'); if (sc.role === 'member' && !sc.viewer) { st.pending = false; throw new Error('Only Sample Trading Co\'s owner or an admin can open the Control centre.'); }
      Object.assign(st, { open: true, pending: false, level: sc.viewer ? 'viewer' : 'full', role: sc.role }); return state(); },
    'admin:business': () => (st.level === 'viewer' ? { online: true, viewer: true, business: { name: biz.business.name, country: biz.business.country }, me: { id: 'u-alex', name: 'Alex Morgan', email: 'alex@sampletrading.example', role: 'member' }, people: null, pcs: null, shops: sc.viewer.shops, accessControl: null }
      : st.level === 'offline' ? { online: false, me: { email: st.email, role: st.role } } : { online: true, ...biz, me: { ...biz.me, role: sc.role }, billing: sc.role === 'owner' ? biz.billing : null }),
    'admin:prices': () => ({ basic: 25, plus: 39, bookings: 25, calls: 20, payroll: 25, pos: 29, as_built: 29, estimate: 20, users_included: 3 }),
    'admin:act': act, 'company:copy': () => true, 'support:prepare': () => ({ signedIn: true, products: [{ id: 'central', name: 'Riyeser Central' }], business: 'Sample Trading Co' }),
  };
  window.api = { on() {}, call: async (name, ...args) => { calls.push([name, ...args]); const f = A[name]; return JSON.parse(JSON.stringify(f ? f(...args) ?? null : null)); } };
}
const SIZES = [[1366, 768], [1280, 720], [390, 844]];
const PAGES = [['overview', ''], ['shops', 'today'], ['shops', 'reports'], ['shops', 'stock'], ['shops', 'pcs'], ['shops', 'sync'], ['shops', 'requests'], ['people', 'access'], ['people', 'everyone'], ['people', 'requests'], ['applications', 'plan'], ['applications', 'thispc'], ['communications', 'overview'], ['communications', 'extensions'], ['communications', 'phones'], ['communications', 'groups'], ['communications', 'calls'],
  ['devices', 'pcs'], ['devices', 'updates'], ['devices', 'backups'], ['security', 'overview'], ['security', 'signin'], ['security', 'audit'], ['monitoring', ''], ['billing', ''], ['settings', 'organisation'], ['settings', 'branches'], ['settings', 'online'], ['settings', 'thispc'], ['settings', 'view']]
  .filter(([s]) => CC.sections({ admin: true, owner: true, biz: true, host: 'central' }).some((x) => x.id === s));   // Communications is hidden while Link Office is redesigned (3 Dec 2026)
const MENU = CC.sections({ admin: true, owner: true, biz: true, host: 'central' }).map((x) => x.label);
/** Nothing wider than the window, no page scrolling sideways, no text cut off (ellipsis and boxes that scroll by themselves are fine). */
const layout = () => {
  const bad = []; const root = document.querySelector('#ccroot'); const main = document.querySelector('#ccmain');
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('the window scrolls sideways');
  if (main.scrollWidth > main.clientWidth + 1) bad.push('the page scrolls sideways');
  for (const el of root.querySelectorAll('b, small, span, td, th, h1, h2, h3, p, button, label, select')) {
    if (!el.offsetParent || el.classList.contains('cc-sr')) continue; const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    const box = el.closest('.cc-tblwrap, .tblwrap, .cc-tabs');   // these scroll inside their own box
    if (!box && r.width && (r.right > innerWidth + 1 || r.left < -1)) bad.push(`off the side: ${el.textContent.trim().slice(0, 40)}`);
    if (el.children.length === 0 && el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && cs.display !== 'inline') bad.push(`cut off: ${el.textContent.trim().slice(0, 40)}`);
  }
  return bad.slice(0, 6);
};
async function open(b, sc, [w, h]) {
  const pg = await b.newPage({ viewport: { width: w, height: h } }); const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  const sample = CC.sample(Date.now(), { full: sc.full !== false });
  if (sc.viewer) { const alex = sample.accessControl.people.find((p) => p.name === 'Alex Morgan'); sc = { ...sc, role: 'member', viewer: { role: 'area_manager', perms: { reports: true, costs: true }, shops: CC.shopsAs(sample.shops, sample.accessControl, alex.user_id) } }; delete sc.viewer.shops.viewing; }
  await pg.addInitScript(stub, { ...sc, biz: sample });
  await pg.goto('file://' + path.join(R, 'central.html')); await pg.waitForSelector('#tiles .tile');
  return { pg, errs };
}
const unlock = async (pg) => { await pg.click('#adminbtn'); await pg.waitForSelector('#admunf'); await pg.fill('#admunf [name=password]', 'pw'); await pg.click('#admunf .btn:not(.s)');
  await pg.waitForSelector('#admcode'); await pg.fill('#admcode', '123456'); await pg.click('#admcodef .btn:not(.s)'); await pg.waitForSelector('#ccroot:not([hidden]) h1'); await pg.waitForTimeout(250); };
const go = (pg, s, t) => pg.evaluate(([s, t]) => window.RiyeserCentralHome.controlCentre.open(s, t), [s, t]);

(async () => {
  const b = await chromium.launch();
  const owner = { linked: true, role: 'owner' };
  // 1. the lock, then every section at each size
  for (const size of SIZES) {
    const { pg, errs } = await open(b, owner, size); const tag = size[0];
    await pg.click('#adminbtn'); await pg.waitForSelector('#admunf');
    check(await pg.isHidden('#ccroot') && await pg.isHidden('#main'), `${tag}: locked: only the lock card shows`);
    check(/The Control centre is locked/.test(await pg.textContent('#cclockv')), `${tag}: the lock says so`);
    check(!(await pg.$('#ccbody h1')), `${tag}: nothing is drawn behind the lock`);
    if (out) await pg.screenshot({ path: path.join(out, `ui-locked-${tag}.png`) });
    // owner, 7 Dec 2026: switching to another window while typing (Central refreshes when it gets the focus back, and
    // every 5 minutes) wiped what was typed on the lock
    const email0 = await pg.inputValue('#admunf [name=email]');
    await pg.fill('#admunf [name=email]', 'typed@sampletrading.example'); await pg.fill('#admunf [name=password]', 'half-typ');
    await pg.evaluate(() => document.activeElement.blur());
    await pg.evaluate(() => window.dispatchEvent(new Event('focus'))); await pg.waitForTimeout(400);
    check(await pg.inputValue('#admunf [name=email]') === 'typed@sampletrading.example' && await pg.inputValue('#admunf [name=password]') === 'half-typ',
      `${tag}: coming back to the window keeps the email and password being typed`);
    await pg.fill('#admunf [name=email]', email0); await pg.fill('#admunf [name=password]', '');
    await pg.fill('#admunf [name=password]', 'pw'); await pg.click('#admunf .btn:not(.s)'); await pg.waitForSelector('#admcode');
    await pg.fill('#admcode', '000000'); await pg.click('#admcodef .btn:not(.s)'); await pg.waitForSelector('#cclockv .werr');
    check(await pg.isHidden('#ccroot'), `${tag}: a wrong code opens nothing`);
    // easier two-step: "Trust this PC for 30 days", a backup code and "Email me a code" on the code step
    check(await pg.isVisible('#admtrust') && /8 hours/.test(await pg.textContent('.ts-trust')), `${tag}: the code step offers Trust this PC (8 hours)`);
    check(await pg.isVisible('[data-admmode="backup"]') && await pg.isVisible('[data-admmode="email"]'), `${tag}: backup code and Email me a code`);
    check(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: the code step: no sideways scroll`);
    if (out) await pg.screenshot({ path: path.join(out, `central-code-trust-${tag}.png`) });
    await pg.click('[data-admmode="email"]'); await pg.waitForFunction(() => /emailed a code to s•••@sampletrading\.example/.test(document.querySelector('#admsay').textContent));
    check(!(await pg.$('#admtrust')), `${tag}: no Trust with an emailed code`);
    if (out) await pg.screenshot({ path: path.join(out, `central-email-code-${tag}.png`) });
    await pg.click('[data-admmode="app"]'); await pg.waitForSelector('#admtrust'); await pg.check('#admtrust');
    await pg.fill('#admcode', '123456'); await pg.click('#admcodef .btn:not(.s)'); await pg.waitForSelector('#ccroot:not([hidden]) h1'); await pg.waitForTimeout(250);
    check(await pg.evaluate(() => window.__trust === true), `${tag}: the tick reaches the main process`);
    for (const [s, t] of PAGES) {
      await go(pg, s, t); await pg.waitForTimeout(120);
      const got = await pg.evaluate(() => [document.querySelector('#ccroot').dataset.sec, (document.querySelector('#ccbody h1') || {}).textContent]);
      check(got[0] === s && !!got[1], `${tag}: ${s} ${t} opens (${got})`);
      const bad = await pg.evaluate(layout); check(!bad.length, `${tag}: ${s} ${t}: ${bad.join('; ')}`);
      if (out) await pg.screenshot({ path: path.join(out, `ui-${s}${t ? '-' + t : ''}-${tag}.png`) });
      if (out && tag === 390 && ((s === 'shops' && t === 'pcs') || (s === 'people' && t === 'access'))) {   // the phone cards, scrolled to
        const el = await pg.$(s === 'shops' ? '.cc-sh-pcs' : '.cc-sh-ppl'); if (el) { await el.scrollIntoViewIfNeeded(); await pg.screenshot({ path: path.join(out, `ui-${s}-${t}-cards-${tag}.png`) }); }
      }
    }
    if (tag === 390) {
      check(await pg.isHidden('.cc-nav') && await pg.isVisible('.cc-bar'), '390: the bottom bar replaces the left menu');
      check((await pg.$$eval('.cc-bar button span', (x) => x.map((e) => e.textContent))).join() === 'Home,Shops,People,Link,More', '390: Home, Shops, People, Link, More');
      await pg.click('.cc-bar [data-cc-more]'); check((await pg.$$eval('.cc-more [data-cc-nav]', (x) => x.map((e) => e.dataset.ccNav))).join() === CC.sections({ admin: true, owner: true, biz: true, host: 'central' }).map((x) => x.id).filter((x) => !['overview', 'people'].includes(x)).join(), '390: More has the rest');
      await pg.click('.cc-more [data-cc-nav="devices"]'); check((await pg.textContent('#ccbody h1')) === 'Devices', '390: More → Devices');
    } else {
      check((await pg.$$eval('.cc-menu button span', (x) => x.map((e) => e.textContent))).join() === MENU.join(), `${tag}: the left menu`);
    }
    check(!errs.length, `${tag}: no script errors: ${errs.join(' | ')}`); await pg.close();
  }
  // 1a. Applications → On this PC: Repair / Uninstall… / Install on each row, the ⋯ menu's own confirm (owner, 7 Dec 2026)
  { const { pg, errs } = await open(b, owner, SIZES[0]); await unlock(pg);
    await pg.evaluate(() => { const call = window.api.call; window.api.call = (n, ...a) => (n === 'central:uninstall' ? (window.__calls.push([n, ...a]), Promise.resolve({ ok: true })) : call(n, ...a)); });
    await go(pg, 'applications', 'thispc'); await pg.waitForTimeout(150);
    check(await pg.isVisible('[data-cc-act="app-uninstall"][data-id="pos"]') && await pg.isVisible('[data-cc-act="app-repair"][data-id="pos"]'), 'On this PC: Repair and Uninstall… on an installed program');
    check(!!(await pg.$('[data-cc-act="app-install"]')), 'On this PC: Install on a program not on this PC');
    check(!(await pg.$('[data-cc-act^="app-"][data-id="central"]')), 'On this PC: nothing to uninstall Riyeser Central');
    const bad = await pg.evaluate(layout); check(!bad.length, `On this PC with buttons: ${bad.join('; ')}`);
    if (out) await pg.screenshot({ path: path.join(out, 'ui-applications-thispc-actions.png') });
    await pg.click('[data-cc-act="app-uninstall"][data-id="pos"]'); await pg.waitForSelector('dialog.askdlg');
    check(/Uninstall Riyeser POS\?/.test(await pg.textContent('dialog.askdlg h2')), 'Uninstall asks first, like the ⋯ menu');
    await pg.click('dialog.askdlg button[value="yes"]'); await pg.waitForTimeout(200);
    check(await pg.evaluate(() => window.__calls.some((c) => c[0] === 'central:uninstall' && c[1] === 'pos')), 'Uninstall reaches the main process for that program');
    check(!errs.length, `On this PC: no script errors: ${errs.join(' | ')}`); await pg.close(); }
  // 1b. Shops and People → Access (multi-shop step A): one shop, the report's filters, Mark as seen, a person's access
  for (const size of [SIZES[0], SIZES[2]]) {
    const { pg, errs } = await open(b, owner, size); const tag = size[0]; await unlock(pg);
    await go(pg, 'shops', 'today'); await pg.click('.cc-sh-card[data-cc-shop="s-nadi"]'); await pg.waitForTimeout(150);
    check((await pg.textContent('#ccbody h1')) === 'Nadi Airport', `${tag}: a shop card opens that shop`);
    let bad = await pg.evaluate(layout); check(!bad.length, `${tag}: one shop: ${bad.join('; ')}`);
    if (out) await pg.screenshot({ path: path.join(out, `ui-shops-shop-${tag}.png`) });
    await pg.click('[data-cc-shop=""]'); await pg.waitForTimeout(100); check((await pg.textContent('#ccbody h1')) === 'Shops', `${tag}: back to all shops`);
    const ack = await pg.$('[data-cc-act="shop-ack"]'); if (ack) { await ack.click(); await pg.waitForTimeout(150);
      check(await pg.evaluate(() => window.__calls.some((c) => c[0] === 'admin:act' && c[1] === 'shopsAck' && /^(quiet|out|open|gap):/.test(c[2].key))), `${tag}: Mark as seen → admin:act shopsAck`); }
    await go(pg, 'shops', 'reports'); await pg.selectOption('[data-cc-filter="rby"]', 'category'); await pg.waitForTimeout(120);
    check(/Category/.test(await pg.textContent('.cc-sh-rep thead')) && /Total/.test(await pg.textContent('.cc-sh-rep tbody')), `${tag}: Group by category, with a total row`);
    bad = await pg.evaluate(layout); check(!bad.length, `${tag}: report by category: ${bad.join('; ')}`);
    if (out) await pg.screenshot({ path: path.join(out, `ui-shops-report-category-${tag}.png`) });
    await go(pg, 'people', 'access'); await pg.click('[data-cc-act="access-person"][data-id="u-tevita"]'); await pg.waitForTimeout(150);
    check(await pg.isVisible('[data-cc-form="accessperson"]'), `${tag}: Change opens a person's access`);
    bad = await pg.evaluate(layout); check(!bad.length, `${tag}: a person's access: ${bad.join('; ')}`);
    if (out) await pg.screenshot({ path: path.join(out, `ui-access-person-${tag}.png`), fullPage: false });
    await pg.click('[data-cc-form="accessperson"] button.cc-btn:not(.s)'); await pg.waitForTimeout(120);
    check(/Say why/.test(await pg.textContent('[data-cc-form="accessperson"] .cc-err')), `${tag}: no reason, no save`);
    await pg.fill('[data-cc-form="accessperson"] [name=why]', 'Tevita now looks after Nadi'); await pg.click('[data-cc-form="accessperson"] button.cc-btn:not(.s)'); await pg.waitForTimeout(200);
    const sent = await pg.evaluate(() => window.__calls.filter((c) => c[0] === 'admin:act' && c[1] === 'accessPersonSave').pop());
    check(sent && sent[2].id === 'u-tevita' && sent[2].why === 'Tevita now looks after Nadi' && sent[2].sites.includes('s-nadi'), `${tag}: Save → admin:act accessPersonSave with the reason`);
    check(!errs.length, `${tag} shops: no script errors: ${errs.join(' | ')}`); await pg.close();
  }
  // 1b2. the owner's report on 1.14.0 (5 Dec 2026): Shops & PCs → Add a shop fits and lines up at every width (a 1280 x 720
  // laptop at 125%, a narrow Central window, 1920, a phone), shows no message until Save is pressed or an edited field is
  // left, and suggests the short code from the name. People → Access → a person's form is checked at the same sizes.
  const fits = () => { const main = document.querySelector('#ccmain').getBoundingClientRect(); const bad = [];
    for (const f of document.querySelectorAll('#ccbody form')) { const r = f.getBoundingClientRect(); if (r.right > main.right + 1 || r.left < main.left - 1) bad.push('the form runs past the page');
      for (const el of f.querySelectorAll('input, select, button, .cc-check, label > span')) { const q = el.getBoundingClientRect(); if (q.width && (q.right > r.right + 1 || q.right > innerWidth + 1)) bad.push(`past the form: ${(el.name || el.textContent || '').trim().slice(0, 30)}`); } }
    const save = [...document.querySelectorAll('#ccbody form .cc-frow .cc-btn:not(.s)')].pop(); if (save) { const q = save.getBoundingClientRect(); if (q.right > innerWidth || q.left < 0) bad.push('Save is off the screen'); }
    return bad.slice(0, 6); };
  for (const [w, h, dpr] of [[1024, 768, 1], [1229, 691, 1.25], [1366, 768, 1], [1920, 1080, 1], [900, 640, 1], [390, 844, 1]]) {
    const fb = { newPage: async (o) => (await b.newContext({ ...o, deviceScaleFactor: dpr })).newPage() };
    const { pg, errs } = await open(fb, owner, [w, h]); const tag = `${w}${dpr !== 1 ? `@${dpr}` : ''}`; await unlock(pg);
    await go(pg, 'shops', 'pcs'); await pg.click('[data-cc-act="site-edit"][data-id="new"]'); await pg.waitForTimeout(150);
    check(!(await pg.$eval('[data-cc-form="site"]', (f) => [...f.querySelectorAll('.cc-fe, .cc-err')].some((x) => x.textContent.trim()))), `${tag}: Add a shop opens with no message`);
    let bad = [...await pg.evaluate(layout), ...await pg.evaluate(fits)]; check(!bad.length, `${tag}: Add a shop fits: ${bad.join('; ')}`);
    if (out) await pg.screenshot({ path: path.join(out, `ui-shops-add-shop-${tag}.png`) });
    await pg.fill('[data-cc-form="site"] [name=name]', 'Lautoka Market');
    check((await pg.inputValue('[data-cc-form="site"] [name=code]')) === 'LAUTOKA', `${tag}: the short code is suggested from the name`);
    await pg.fill('[data-cc-form="site"] [name=name]', 'Nadi Airport');
    check((await pg.inputValue('[data-cc-form="site"] [name=code]')) === 'NADIA', `${tag}: a code already used isn't suggested (NADI is Nadi's)`);
    await pg.fill('[data-cc-form="site"] [name=name]', ''); await pg.press('[data-cc-form="site"] [name=name]', 'Tab');
    check(/Type the shop’s name/.test(await pg.textContent('[data-fe="name"]')) && !(await pg.textContent('[data-fe="why"]')), `${tag}: leaving an edited field says what's wrong there, and only there`);
    await pg.fill('[data-cc-form="site"] [name=name]', 'Lautoka Market');
    check(!(await pg.textContent('[data-fe="name"]')), `${tag}: the message goes once it's put right`);
    await pg.press('[data-cc-form="site"] [name=name]', 'Enter'); await pg.waitForTimeout(80);
    check(await pg.evaluate(() => document.activeElement && document.activeElement.name === 'code') && !(await pg.textContent('[data-fe="why"]')), `${tag}: Enter moves on instead of saving`);
    await pg.click('[data-cc-form="site"] .cc-frow .cc-btn:not(.s)'); await pg.waitForTimeout(120);
    check(/Say why/.test(await pg.textContent('[data-fe="why"]')) && (await pg.inputValue('[data-cc-form="site"] [name=name]')) === 'Lautoka Market', `${tag}: Save without a reason: the message, and nothing typed is lost`);
    bad = await pg.evaluate(fits); check(!bad.length, `${tag}: with a message it still fits: ${bad.join('; ')}`);
    if (out && (w === 1229 || w === 390)) await pg.screenshot({ path: path.join(out, `ui-shops-add-shop-why-${tag}.png`) });
    await pg.fill('[data-cc-form="site"] [name=why]', 'Opening the market shop'); await pg.click('[data-cc-form="site"] .cc-frow .cc-btn:not(.s)'); await pg.waitForTimeout(200);
    const sent = await pg.evaluate(() => window.__calls.filter((c) => c[0] === 'admin:act' && c[1] === 'siteSave').pop());
    check(sent && sent[2].code === 'LAUTOKA' && sent[2].name === 'Lautoka Market', `${tag}: Add the shop → admin:act siteSave with the suggested code`);
    await go(pg, 'shops', 'pcs'); const ch = await pg.$('[data-cc-act="site-edit"]:not([data-id="new"])');
    if (ch) { await ch.click(); await pg.waitForTimeout(120); bad = await pg.evaluate(fits); check(!bad.length, `${tag}: Change a shop fits: ${bad.join('; ')}`);
      check(!(await pg.$eval('[data-cc-form="site"]', (f) => [...f.querySelectorAll('.cc-fe, .cc-err')].some((x) => x.textContent.trim()))), `${tag}: Change a shop opens with no message`); }
    await go(pg, 'people', 'access'); await pg.click('[data-cc-act="access-person"][data-id="u-tevita"]'); await pg.waitForTimeout(120);
    bad = [...await pg.evaluate(layout), ...await pg.evaluate(fits)]; check(!bad.length, `${tag}: a person's access fits: ${bad.join('; ')}`);
    check(!(await pg.$eval('[data-cc-form="accessperson"]', (f) => [...f.querySelectorAll('.cc-err')].some((x) => x.textContent.trim()))), `${tag}: a person's access opens with no message`);
    check(!errs.length, `${tag} add a shop: no script errors: ${errs.join(' | ')}`); await pg.context().close();
  }
  // 1c. an area manager who isn't an admin (People → Access lets them see the shops): Shops only, their shops only
  for (const size of [SIZES[0], SIZES[2]]) {
    const { pg, errs } = await open(b, { linked: true, viewer: true }, size); const tag = size[0];
    await pg.click('#adminbtn'); await pg.waitForSelector('#admunf'); await pg.fill('#admunf [name=email]', 'alex@sampletrading.example'); await pg.fill('#admunf [name=password]', 'pw'); await pg.click('#admunf .btn:not(.s)');
    await pg.waitForSelector('#admcode'); await pg.fill('#admcode', '123456'); await pg.click('#admcodef .btn:not(.s)'); await pg.waitForSelector('#ccroot:not([hidden]) h1'); await pg.waitForTimeout(250);
    const menu = tag === 390 ? await pg.$$eval('.cc-bar button span', (x) => x.map((e) => e.textContent)) : await pg.$$eval('.cc-menu button span', (x) => x.map((e) => e.textContent));
    check(menu.join() === (tag === 390 ? 'Shops,Lock' : 'Shops'), `${tag} area manager: only Shops (${menu})`);
    check((await pg.textContent('#ccbody h1')) === 'Shops', `${tag} area manager: opens at Shops`);
    const t = await pg.textContent('#ccbody');
    check(/Suva Central/.test(t) && /Beach Kiosk/.test(t) && !/Nadi Airport/.test(t), `${tag} area manager: their two shops only`);
    let bad = await pg.evaluate(layout); check(!bad.length, `${tag} area manager today: ${bad.join('; ')}`);
    if (out) await pg.screenshot({ path: path.join(out, `area-manager-shops-today-${tag}.png`) });
    await go(pg, 'shops', 'pcs'); check(!(await pg.$('[data-cc-form="pcjoin"]')) && !(await pg.$('[data-cc-act="site-edit"]')), `${tag} area manager: no shop or PC changes`);
    await go(pg, 'security', 'audit'); check((await pg.textContent('#ccbody h1')) === 'Shops', `${tag} area manager: Security stays locked`);
    await go(pg, 'shops', 'reports'); bad = await pg.evaluate(layout); check(!bad.length, `${tag} area manager reports: ${bad.join('; ')}`);
    if (out) await pg.screenshot({ path: path.join(out, `area-manager-shops-reports-${tag}.png`) });
    check(!errs.length, `${tag} area manager: no script errors: ${errs.join(' | ')}`); await pg.close();
  }
  // 1d. shop linking by code (6 Dec 2026): the codes with a real QR, Requests, Accept with the matching number, Decline with a reason, This PC
  for (const size of [SIZES[0], SIZES[2]]) {
    const { pg, errs } = await open(b, owner, size); const tag = size[0]; await unlock(pg);
    await go(pg, 'shops', 'pcs');
    check(/HQ-3MZT-8RWK/.test(await pg.textContent('.cc-lk-hq')), `${tag}: head office's code first`);
    let bad = await pg.evaluate(layout); check(!bad.length, `${tag}: Shops & PCs with the codes fits: ${bad.join('; ')}`);
    await pg.click('.cc-lk-hq [data-cc-act="link-qr"]'); await pg.waitForSelector('.cc-modal .cc-lk-qr svg');
    check(await pg.evaluate(() => { const r = document.querySelector('.cc-modal').getBoundingClientRect(); return r.right <= innerWidth + 1 && r.left >= -1; }), `${tag}: the QR fits`);
    if (out) await pg.screenshot({ path: path.join(out, `ui-link-qr-${tag}.png`) });
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(80); check(!(await pg.$('.cc-modal')) && await pg.isVisible('#ccroot'), `${tag}: Escape closes the QR (and only the QR)`);
    await go(pg, 'shops', 'requests');
    check(/FRONT-COUNTER-2[\s\S]*4827/.test(await pg.textContent('#ccbody')), `${tag}: Requests show the PC and its matching number`);
    bad = await pg.evaluate(layout); check(!bad.length, `${tag}: Requests fit: ${bad.join('; ')}`);
    await pg.click('[data-cc-act="link-accept"][data-id="lr1"]'); await pg.waitForSelector('.cc-modal [data-cc-act="link-accept-ok"]');
    check((await pg.textContent('.cc-modal .cc-lk-num')).replace(/\s/g, '') === '4827', `${tag}: Accept shows the same number`);
    if (out) await pg.screenshot({ path: path.join(out, `ui-link-accept-${tag}.png`) });
    await pg.click('.cc-modal [data-cc-act="link-accept-ok"]'); await pg.waitForTimeout(200);
    let sent = await pg.evaluate(() => window.__calls.filter((c) => c[0] === 'admin:act' && c[1] === 'linkDecide').pop());
    check(sent && sent[2].accept === true && sent[2].matching === '4827' && sent[2].id === 'lr1', `${tag}: Accept → admin:act linkDecide with the matching number`);
    await pg.click('[data-cc-act="link-decline"][data-id="lr3"]'); await pg.waitForSelector('.cc-modal select');
    await pg.selectOption('.cc-modal select', 'other'); await pg.waitForSelector('.cc-modal [name=other]'); await pg.click('.cc-modal .cc-btn.danger'); await pg.waitForTimeout(100);
    check(/Say why/.test(await pg.textContent('.cc-modal')), `${tag}: Decline with Other needs a few words`);
    await pg.fill('.cc-modal [name=other]', 'A laptop we sold'); await pg.click('.cc-modal .cc-btn.danger'); await pg.waitForTimeout(200);
    sent = await pg.evaluate(() => window.__calls.filter((c) => c[0] === 'admin:act' && c[1] === 'linkDecide').pop());
    check(sent && sent[2].accept === false && sent[2].reason === 'A laptop we sold', `${tag}: Decline → admin:act linkDecide with the reason`);
    await go(pg, 'settings', 'thispc'); check(/Link this PC to a shop/.test(await pg.textContent('#ccbody')), `${tag}: This PC can be linked by code from Central`);
    bad = await pg.evaluate(layout); check(!bad.length, `${tag}: This PC fits: ${bad.join('; ')}`);
    check(!errs.length, `${tag} shop linking: no script errors: ${errs.join(' | ')}`); await pg.close();
  }
  // 2. keyboard, changes ask first, Escape goes back, Lock now
  { const { pg, errs } = await open(b, owner, SIZES[0]); await unlock(pg);
    await pg.focus('.cc-menu button.on'); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(150);
    check((await pg.textContent('#ccbody h1')) === 'People', 'keyboard: arrow down (past Shops) and Enter open People');
    check(await pg.evaluate(() => document.activeElement && document.activeElement.id === 'cc-title'), 'keyboard: the page heading takes the focus');
    await pg.keyboard.press('Tab'); check(await pg.evaluate(() => { const a = document.activeElement; const o = getComputedStyle(a); return !!a.closest('#ccbody') && (o.outlineStyle !== 'none' || a.matches(':focus-visible')); }), 'keyboard: Tab moves into the page with a visible focus');
    await go(pg, 'devices', 'pcs'); await pg.click('[data-cc-act="pc-remove"][data-id="d7"]'); await pg.waitForSelector('dialog.askdlg[open]');
    check(/Remove RV-TILL-01 from the business\?/.test(await pg.textContent('dialog.askdlg')), 'Remove a PC asks first, by name');
    check(await pg.evaluate(() => document.activeElement.value === 'no'), 'the safe answer has the focus');
    await pg.click('dialog.askdlg button[value=no]'); check(!(await pg.evaluate(() => window.__calls.some((c) => c[0] === 'admin:act'))), 'Cancel changes nothing');
    await pg.click('[data-cc-act="pc-remove"][data-id="d7"]'); await pg.click('dialog.askdlg button[value=yes]'); await pg.waitForTimeout(300);
    check(JSON.stringify(await pg.evaluate(() => window.__calls.find((c) => c[0] === 'admin:act'))) === '["admin:act","removePc",{"id":"d7"}]', 'Remove this PC → admin:act removePc');
    check(!(await pg.$('[data-cc-act="pc-remove"][data-id="d7"]')), 'the PC is gone from the list');
    await go(pg, 'people', 'requests'); await pg.selectOption('[data-cc-form="join"] [name=job]', 'sales'); await pg.click('[data-cc-form="join"] button.cc-btn:not(.s)'); await pg.waitForTimeout(300);
    const dj = await pg.evaluate(() => window.__calls.filter((c) => c[0] === 'admin:act').pop());
    check(dj[1] === 'decideJoin' && dj[2].approve === true && dj[2].job === 'sales' && dj[2].id === 'r1' && dj[2].branches.join() === 'b-ng', `Approve → decideJoin with the job and branch (${JSON.stringify(dj)})`);
    // billing: Buy now; only PayPal's approval leaves the window (the main process opens it)
    await go(pg, 'billing', ''); await pg.click('[data-cc-act="bill-add"][data-mode="programs"]'); await pg.check('#cc-billform input[value=estimate]'); await pg.waitForSelector('#cc-billform input[name=start]');
    await pg.check('#cc-billform input[name=start][value=now]'); await pg.waitForSelector('[data-cc-duenow]');
    check(/Charged today when you pay: US\$20\.00/.test(await pg.textContent('[data-cc-duenow]')), 'Buy now says what is charged today');
    await pg.click('#cc-billform button.cc-btn:not(.s)'); await pg.waitForSelector('.cc-wait');
    const pay = await pg.evaluate(() => window.__calls.filter((c) => c[0] === 'admin:act').pop());
    check(pay[1] === 'paypalSubscribe' && pay[2].buyNow === true && pay[2].mods.join() === 'estimate', `Pay with PayPal → paypalSubscribe, buy now (${JSON.stringify(pay)})`);
    check(/Waiting for PayPal to confirm RI-TEST-1/.test(await pg.textContent('.cc-wait')), 'then it waits for PayPal here, in the window');
    check(!(await pg.evaluate(() => window.__opened)), 'the window itself opens nothing');
    await pg.keyboard.press('Escape'); await pg.focus('#adminbtn'); await pg.keyboard.press('Escape');
    check(await pg.isHidden('#ccv') && await pg.isVisible('#tiles'), 'Escape goes back to the programs');
    await pg.click('#adminbtn'); await pg.waitForSelector('#ccroot:not([hidden])'); await pg.click('.cc-foot [data-cc-act="lock"]'); await pg.waitForSelector('#admunf');
    check(await pg.isHidden('#ccroot') && !(await pg.$('#ccbody h1, #ccbody table')), 'Lock now: locked, and the page is emptied');
    check(!errs.length, `no script errors: ${errs.join(' | ')}`); await pg.close(); }
  // 3. an admin: no Billing; staff: refused, nothing shown
  { const { pg } = await open(b, { linked: true, role: 'admin' }, SIZES[0]); await unlock(pg);
    check(!(await pg.$('.cc-menu [data-cc-nav="billing"]')), 'an admin has no Billing in the menu');
    await go(pg, 'billing', ''); check((await pg.textContent('#ccbody h1')) === 'Overview' && !/US\$\d/.test(await pg.textContent('#ccroot')), 'asking for Billing as an admin shows Overview, no amounts');
    check(!(await pg.evaluate(() => window.__calls.some((c) => /billing|paypal/i.test(JSON.stringify(c))))), 'nothing about billing is asked for an admin');
    await pg.close(); }
  { const { pg } = await open(b, { linked: true, role: 'member' }, SIZES[0]);
    await pg.click('#adminbtn'); await pg.waitForSelector('#admunf'); await pg.fill('#admunf [name=email]', 'mele@sampletrading.example'); await pg.fill('#admunf [name=password]', 'pw'); await pg.click('#admunf .btn:not(.s)');
    await pg.waitForSelector('#admcode'); await pg.fill('#admcode', '123456'); await pg.click('#admcodef .btn:not(.s)'); await pg.waitForSelector('#cclockv .werr');
    check(/Only Sample Trading Co's owner or an admin can open the Control centre/.test(await pg.textContent('#cclockv .werr')), 'staff: refused, plainly');
    check(await pg.isHidden('#ccroot') && (await pg.textContent('#ccbody')).trim() === '' && (await pg.textContent('[data-cc-navbox]')).trim() === '', 'staff see none of it: no menu, no page');
    check(!(await pg.evaluate(() => window.__calls.some((c) => c[0] === 'admin:business' || c[0] === 'admin:act'))), 'and nothing about the business was read');
    await pg.close(); }
  // 4. no internet: this PC's sections, and a plain note on the rest; staff still refused
  for (const size of [SIZES[0], SIZES[2]]) { const { pg, errs } = await open(b, { linked: true, role: 'owner', offline: true }, size); const tag = size[0];
    await pg.click('#adminbtn'); await pg.waitForSelector('#admunf'); await pg.fill('#admunf [name=password]', 'pw'); await pg.click('#admunf .btn:not(.s)'); await pg.waitForSelector('#ccroot:not([hidden]) h1'); await pg.waitForTimeout(200);
    const offList = CC.needConnection({ admin: true, owner: true, biz: true, host: 'central', online: false }).join(', ');
    check(new RegExp(`No internet right now.*These sections need a connection: ${offList}\\..*Everything about this PC still works\\.`, 's').test(await pg.textContent('#ccbody')), `${tag} offline: Overview says which sections need a connection (${offList})`);
    if (out) await pg.screenshot({ path: path.join(out, `ui-offline-overview-${tag}.png`) });
    for (const [s, t, re] of [['people', '', /People needs an internet connection/], ['shops', 'today', /Shops needs an internet connection/], ['billing', '', /Billing needs an internet connection/], ['devices', 'pcs', /The list of PCs needs an internet connection/]]) {
      await go(pg, s, t); check(re.test(await pg.textContent('#ccbody')), `${tag} offline: ${s} says it needs a connection`); const bad = await pg.evaluate(layout); check(!bad.length, `${tag} offline ${s}: ${bad.join('; ')}`); }
    await go(pg, 'devices', 'updates'); await pg.waitForSelector('#ccbody #adm-updates table'); check(/Riyeser Payroll.*Update ready/s.test(await pg.textContent('#adm-updates')), `${tag} offline: this PC's updates still show`);
    check(await pg.isDisabled('#adm-updates input[name=updwhen]'), `${tag} offline: the update setting can't be changed without a sign-in`);
    await go(pg, 'devices', 'backups'); check(/Back up everything…/.test(await pg.textContent('#ccbody')) && /Latest backups/.test(await pg.textContent('#ccbody')), `${tag} offline: this PC's backups still show`);
    await go(pg, 'applications', 'thispc'); check(/Riyeser Central.*1\.9\.2/s.test(await pg.textContent('#ccbody')), `${tag} offline: this PC's programs still show`);
    if (out && tag === 1366) { await go(pg, 'people', ''); await pg.screenshot({ path: path.join(out, 'ui-offline-people-1366.png') }); }
    check(!errs.length, `${tag} offline: no script errors: ${errs.join(' | ')}`); await pg.close(); }
  { const { pg } = await open(b, { linked: true, role: 'member', offline: true }, SIZES[0]);
    await pg.click('#adminbtn'); await pg.waitForSelector('#admunf'); await pg.fill('#admunf [name=email]', 'mele@sampletrading.example'); await pg.fill('#admunf [name=password]', 'pw'); await pg.click('#admunf .btn:not(.s)'); await pg.waitForSelector('#cclockv .werr');
    check(await pg.isHidden('#ccroot'), 'offline: staff still get nothing'); await pg.close(); }
  // 5. Simple (1 branch, 3 PCs) and Full (3 branches, 7 PCs), chosen by itself
  { const { pg } = await open(b, { linked: true, role: 'owner', full: false }, SIZES[0]); await unlock(pg);
    check(await pg.evaluate(() => document.querySelector('#ccroot').dataset.mode) === 'simple', 'one branch and 3 PCs: Simple');
    await go(pg, 'people', 'everyone'); check(!/Groups|Access requests|All branches/.test(await pg.textContent('#ccbody')), 'Simple: no Groups, no branch filter');
    await go(pg, 'communications', 'overview'); check(!/Queues/.test(await pg.textContent('#ccbody')), 'Simple: no Queues');
    if (out) { await go(pg, 'people', 'everyone'); await pg.screenshot({ path: path.join(out, 'ui-simple-people-1366.png') }); }
    await go(pg, 'settings', 'view'); await pg.check('[data-cc-view="full"]'); await go(pg, 'people', 'everyone'); check(/All branches/.test(await pg.innerHTML('#ccbody')), 'the owner can choose Full in Settings → View');
    await pg.close(); }
  { const { pg } = await open(b, owner, SIZES[0]); await unlock(pg); check(await pg.evaluate(() => document.querySelector('#ccroot').dataset.mode) === 'full', '3 branches and 7 PCs: Full'); await pg.close(); }
  // 6. a PC on its own (no business): Manage this PC opens without a lock, with this PC's sections only
  { const { pg, errs } = await open(b, { linked: false, individual: true }, SIZES[0]);
    check(await pg.isHidden('#adminbtn'), 'someone on their own has no Control centre button');
    await pg.evaluate(() => window.RiyeserCentralHome.openAdmin('overview')); await pg.waitForSelector('#ccroot:not([hidden]) h1');
    check((await pg.$$eval('.cc-menu button span', (x) => x.map((e) => e.textContent))).join() === 'Overview,Applications,Devices,Monitoring,Settings', 'this PC only: Overview, Applications, Devices, Monitoring, Settings');
    check(!errs.length, `individual: no script errors: ${errs.join(' | ')}`); await pg.close(); }
  await b.close();
  console.log(failed ? `CONTROL CENTRE UI: ${failed} FAILED` : 'CONTROL CENTRE UI: ALL PASSED');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
