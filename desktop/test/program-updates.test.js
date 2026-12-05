// Help → Updates inside every program: the programs ask Riyeser Central (central/program-updates.js) through a small
// folder next to company.json; Central applies its own rules and does the update with its existing updater.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('../src/central/program-updates');
const C = require('../src/core/program-updates-client');
const P = require('../src/renderer/updates-panel');
const U = require('../src/central/updates');

const KNOWN = ['desk', 'pdf', 'pos', 'invoices', 'accounting', 'team', 'services', 'linkoffice', 'payroll', 'bookings', 'estimate', 'accounting-basics'];
const NOW = new Date(2026, 11, 8, 10, 0).getTime();   // a Monday, 10 am: work hours
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ru-'));
const req = (x = {}) => ({ v: 1, id: 'pos', action: 'now', at: 0, version: '2.14.0', admin: false, by: 'Sam', nonce: 'abcdef123', ts: NOW, ...x });

test('requests: only a known program, asking about itself, recently, with a choice Central knows', () => {
  const ok = B.validateRequest(JSON.stringify(req()), { fileId: 'pos', known: KNOWN, now: NOW });
  assert.equal(ok.ok, true); assert.equal(ok.req.by, 'Sam'); assert.equal(ok.req.admin, false);
  const bad = (x, fileId = 'pos') => B.validateRequest(JSON.stringify(req(x)), { fileId, known: KNOWN, now: NOW }).ok;
  assert.equal(bad({}, 'pdf'), false);                    // the file names another program
  assert.equal(bad({ id: 'central' }, 'central'), false);  // Central has its own Update now
  assert.equal(bad({ id: 'evil' }, 'evil'), false);
  assert.equal(bad({ action: 'install', url: 'https://evil.example/x.exe' }), false);
  assert.equal(bad({ ts: NOW - 11 * 60000 }), false);     // too old
  assert.equal(bad({ nonce: '../x' }), false);
  assert.equal(bad({ v: 2 }), false);
  assert.equal(bad({ action: 'at', at: NOW + 30 * 86400000 }), false);   // more than a week ahead
  assert.equal(B.validateRequest('not json', { fileId: 'pos', known: KNOWN, now: NOW }).ok, false);
  assert.equal(B.validateRequest('[]', { fileId: 'pos', known: KNOWN, now: NOW }).ok, false);
  // admin is only ever true when it's exactly true
  assert.equal(B.validateRequest(JSON.stringify(req({ admin: 'yes' })), { fileId: 'pos', known: KNOWN, now: NOW }).req.admin, false);
});

test('rules: the same as Central’s Update now? box and “When to install updates”', () => {
  const now = req(); const later = req({ action: 'at', at: NOW + 9 * 3600000 }); const tonight = req({ action: 'at', at: 0 });
  assert.match(B.gate(now, { mode: 'approve' }).message, /Your administrator will update this/);
  assert.equal(B.gate(now, { mode: 'approve', admin: true }), null);
  assert.match(B.gate(tonight, { mode: 'approve' }).message, /administrator/);   // not even a time
  assert.match(B.gate(now, { mode: 'outside', inWorkNow: true }).message, /work hours/);
  assert.equal(B.gate(now, { mode: 'outside', inWorkNow: false }), null);          // after hours: anyone
  assert.equal(B.gate(later, { mode: 'outside', inWorkNow: true, inWorkAt: false }), null);   // a time after work: anyone
  assert.match(B.gate(req({ action: 'at', at: NOW + 3600000 }), { mode: 'outside', inWorkNow: true, inWorkAt: true }).message, /inside work hours/);
  assert.equal(B.gate(tonight, { mode: 'outside', inWorkNow: true }), null);
  assert.equal(B.gate(now, { mode: 'outside', inWorkNow: true, admin: true }), null);
  assert.equal(B.gate(now, { mode: 'asap', inWorkNow: true }), null);
  assert.match(B.gate(now, { mode: 'asap', admin: true, demo: true }).message, /Demo mode/);
});

test('a time chosen in a program never moves another program’s update earlier', () => {
  assert.deepEqual(B.mergeSchedule(null, { id: 'pos', to: '2.15.0', after: 100, tonightAt: 50 }), { items: { pos: '2.15.0' }, after: 100 });
  assert.deepEqual(B.mergeSchedule({ items: { pdf: '0.27.0' }, after: 500 }, { id: 'pos', to: '2.15.0', after: 100, tonightAt: 50 }), { items: { pdf: '0.27.0', pos: '2.15.0' }, after: 500 });
  assert.deepEqual(B.mergeSchedule({ items: { pdf: '0.27.0' } }, { id: 'pos', to: '2.15.0', after: 10, tonightAt: 50 }), { items: { pdf: '0.27.0', pos: '2.15.0' }, after: 50 });
});

test('what’s new in one line: versions.json notes, else the rest of the release notes’ line', () => {
  const asset = (n) => ({ name: n, browser_download_url: `https://github.com/raka1987/riyeser-downloads/releases/download/t/${n}` });
  const rel = { tag_name: 't', body: '### In this release\n- Riyeser POS 2.15.0: Faster end of day and a clearer till count\n- Riyeser PDF 0.27.0\n- Riyeser Link Office 1.4.0 — Ring groups\n', assets: ['RiyeserPOS-Setup.exe', 'RiyeserPDF-Setup.exe', 'RiyeserLinkOffice-Setup.exe'].map(asset) };
  const l = U.latestFromRelease(rel);
  assert.equal(l.products.pos.notes, 'Faster end of day and a clearer till count');
  assert.equal(l.products.linkoffice.notes, 'Ring groups');
  assert.equal('notes' in l.products.pdf, false);
  assert.equal(U.latestFromRelease(rel, { pos: '2.15.1', notes: { pos: 'New **promotion** rules' } }).products.pos.notes, 'New promotion rules');
  assert.equal(U.latestFromRelease(rel, { pos: '2.15.1' }).products.pos.notes, undefined);   // the line was about 2.15.0
});

const status = (x = {}) => ({ v: 1, central: { version: '1.15.0', at: NOW - 20000 }, mode: 'outside', inWork: true, workEnd: '18:00', canApprove: false, demo: false, checkedAt: NOW - 3600000,
  programs: { pos: { installed: '2.14.0', latest: '2.15.0', notes: 'Faster end of day', waiting: '', scheduled: null } }, ...x });
const POS = { id: 'pos', name: 'Riyeser POS', version: '2.14.0', admin: false, centralInstalled: true, local: true };

test('the Updates screen: up to date, ready, admin only, work hours, and without Central', () => {
  const up = C.viewFor({ ...POS, version: '2.15.0' }, status(), NOW);
  assert.equal(up.title, 'Riyeser POS 2.15.0'); assert.equal(up.line, 'Up to date'); assert.equal(up.dot, false); assert.equal(up.now, false);
  const ready = C.viewFor(POS, status({ inWork: false }), NOW);
  assert.equal(ready.line, '2.15.0 is ready'); assert.equal(ready.notes, 'Faster end of day'); assert.equal(ready.dot, true);
  assert.equal(ready.now, true); assert.equal(ready.schedule, true); assert.equal(ready.tonight, 'Tonight, after 6:00 pm');
  const work = C.viewFor(POS, status(), NOW);
  assert.equal(work.now, false); assert.equal(work.schedule, true); assert.match(work.message, /work hours/);
  assert.equal(C.viewFor({ ...POS, admin: true }, status(), NOW).now, true);
  assert.equal(C.viewFor(POS, status({ canApprove: true }), NOW).now, true);   // an owner signed in to Central
  const staff = C.viewFor(POS, status({ mode: 'approve' }), NOW);
  assert.equal(staff.adminOnly, true); assert.equal(staff.now, false); assert.equal(staff.schedule, false); assert.equal(staff.message, 'Your administrator will update this.');
  assert.equal(C.viewFor({ ...POS, admin: true }, status({ mode: 'approve' }), NOW).now, true);
  assert.equal(C.viewFor(POS, status({ mode: 'asap' }), NOW).now, true);
  assert.match(C.viewFor(POS, status({ demo: true }), NOW).message, /Demo mode/);
  const sch = C.viewFor(POS, status({ programs: { pos: { installed: '2.14.0', latest: '2.15.0', scheduled: new Date(2026, 11, 8, 19, 30).getTime() } } }), NOW);
  assert.equal(sch.message, 'Scheduled: today, 7:30 pm.');
  // Central closed (an old central.json) and Central not installed: the version and riyeser.com
  const closed = C.viewFor(POS, status({ central: { at: NOW - 10 * 60000 } }), NOW);
  assert.equal(closed.state, 'central-closed'); assert.equal(closed.latest, '2.15.0'); assert.equal(closed.download.url, 'https://riyeser.com/download/pos.html');
  const none = C.viewFor({ ...POS, centralInstalled: false }, null, NOW);
  assert.equal(none.state, 'no-central'); assert.equal(none.line, 'Version 2.14.0'); assert.match(none.message, /riyeser\.com/);
  assert.equal(C.viewFor(POS, status({ central: { at: 0 } }), NOW).state, 'central-closed');   // Central said it closed
});

test('the box shows only the buttons that apply', () => {
  const html = (v) => P.render(v);
  const ready = html(C.viewFor(POS, status({ inWork: false }), NOW));
  assert.match(ready, /Update now/); assert.match(ready, /Choose a time…/); assert.match(ready, /What’s new:<\/span> Faster end of day/);
  const work = html(C.viewFor(POS, status(), NOW));
  assert.doesNotMatch(work, /data-ru="now"/); assert.match(work, /Choose a time…/);
  const staff = html(C.viewFor(POS, status({ mode: 'approve' }), NOW));
  assert.doesNotMatch(staff, /Update now|Choose a time/); assert.match(staff, /Your administrator will update this/);
  const none = html(C.viewFor({ ...POS, centralInstalled: false }, null, NOW));
  assert.match(none, /Get Riyeser Central/); assert.match(none, /Download from riyeser\.com/); assert.match(none, /You have version 2\.14\.0/);
  assert.match(html(C.viewFor({ ...POS, version: '2.15.0' }, status(), NOW)), /✓ <\/span>Up to date/);
  assert.match(P.renderBusy({ name: 'Riyeser POS' }, 'A sale is open on the till.', 'Update after closing the till'), /Update after closing the till/);
  assert.equal(P.esc('<b>&"'), '&lt;b&gt;&amp;&quot;');
});

/** A Central bridge over a temporary folder, with stand-ins for Central's updater. */
function rig(x = {}) {
  const appData = tmp(); const did = []; const queued = []; let clock = NOW;
  const latest = { products: { pos: { version: '2.15.0', notes: 'Faster end of day' }, pdf: { version: '0.27.0' } } };
  const bridge = B.createBridge({
    appData, version: '1.15.0', known: KNOWN, now: () => clock, later: (fn) => { did.push('later'); queued.push(fn); },
    info: () => ({ mode: 'outside', hours: { end: '18:00' }, inWorkAt: (t) => new Date(t).getHours() < 18, afterWork: () => new Date(2026, 11, 8, 18, 0).getTime(), newer: U.newer,
      demo: false, installed: { pos: '2.14.0', pdf: '0.27.0' }, latest, checkedAt: NOW - 1000, summary: { tonight: x.tonight || null, waiting: {} }, ...(x.info || {}) }),
    canApprove: async () => x.approver || null, busy: async () => x.busy || {},
    updateNow: async (id) => { did.push(`update ${id}`); return { done: [id], failed: [] }; },
    schedule: (s) => did.push(['schedule', s]), checkSoon: () => did.push('check'), reopen: (id) => did.push(`reopen ${id}`), log: () => {},
  });
  const ask = (r) => C.ask(appData, r, { now: () => clock, wait: async () => { await bridge.poll(); }, timeoutMs: 3, pollMs: 1 });
  return { appData, bridge, did, ask, tick: (ms) => { clock += ms; }, after: async () => { for (const fn of queued.splice(0)) await fn(); } };
}

test('Central publishes what it knows for the programs (central.json)', async () => {
  const r = rig();
  const s = await r.bridge.publish();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(r.appData, 'Riyeser', 'updates', 'central.json'), 'utf8')), s);
  assert.equal(s.programs.pos.latest, '2.15.0'); assert.equal(s.programs.pos.notes, 'Faster end of day'); assert.equal(s.inWork, true);
  assert.equal(C.viewFor(POS, C.readStatus(r.appData), NOW).line, '2.15.0 is ready');
  r.bridge.stop();
  assert.equal(C.viewFor(POS, C.readStatus(r.appData), NOW).state, 'central-closed');
});

test('Update now from a program: Central answers “closing”, updates with its own updater, then opens it again', async () => {
  const r = rig({ approver: 'owner@sample-trading.example' });
  const a = await r.ask({ id: 'pos', action: 'now', version: '2.14.0', by: 'Priya' });
  assert.equal(a.state, 'closing'); assert.match(a.message, /Closing to update to 2\.15\.0/);
  await r.after();
  assert.deepEqual(r.did.filter((x) => typeof x === 'string'), ['later', 'update pos', 'reopen pos']);
  const reply = JSON.parse(fs.readFileSync(path.join(r.appData, 'Riyeser', 'updates', 'reply-pos.json'), 'utf8'));
  assert.equal(reply.state, 'done'); assert.equal(reply.message, 'Updated to 2.15.0.');
  assert.deepEqual(fs.readdirSync(path.join(r.appData, 'Riyeser', 'updates')).filter((f) => f.startsWith('request-')), []);   // read once, then gone
});

test('Update now during work hours from staff is refused; a time after work is scheduled', async () => {
  const r = rig();
  const a = await r.ask({ id: 'pos', action: 'now', version: '2.14.0' });
  assert.equal(a.state, 'refused'); assert.match(a.message, /work hours/);
  r.tick(11000);
  const b = await r.ask({ id: 'pos', action: 'at', at: 0, version: '2.14.0', by: 'Sam' });
  assert.equal(b.state, 'scheduled');
  const s = r.did.find((x) => Array.isArray(x))[1];
  assert.deepEqual(s.items, { pos: '2.15.0' }); assert.equal(s.after, new Date(2026, 11, 8, 18, 0).getTime()); assert.match(s.by, /Sam/);
  assert.ok(r.did.includes('check'));   // downloads it now, so it's ready at that time
});

test('a till shift still open: Update now waits, “after closing the till” is scheduled', async () => {
  const r = rig({ approver: 'owner', busy: { pos: 'till-open' } });
  const a = await r.ask({ id: 'pos', action: 'now', version: '2.14.0' });
  assert.equal(a.state, 'busy'); assert.match(a.message, /till is still open/);
  r.tick(11000);
  const b = await r.ask({ id: 'pos', action: 'after-close', version: '2.14.0' });
  assert.equal(b.state, 'scheduled'); assert.equal(b.closeFirst, true); assert.match(b.message, /till is closed/);
  assert.equal(r.did.find((x) => Array.isArray(x))[1].after, NOW + 11000);
});

test('Central refuses quickly repeated, unknown or up-to-date requests; no answer means Central isn’t running', async () => {
  const r = rig({ approver: 'owner' });
  assert.equal((await r.ask({ id: 'pdf', action: 'now', version: '0.27.0' })).state, 'up-to-date');
  assert.match((await r.ask({ id: 'pdf', action: 'now', version: '0.27.0' })).message, /Just a moment/);
  const dir = path.join(r.appData, 'Riyeser', 'updates');
  fs.writeFileSync(path.join(dir, 'request-pos.json'), JSON.stringify(req({ id: 'pdf' })));
  fs.writeFileSync(path.join(dir, 'request-pos.json.tmp'), 'x'); fs.writeFileSync(path.join(dir, 'request-x.json'), 'x'.repeat(5000));
  await r.bridge.poll();
  assert.equal(fs.existsSync(path.join(dir, 'request-pos.json')), false); assert.equal(fs.existsSync(path.join(dir, 'reply-pos.json')), false);
  const none = await C.ask(tmp(), { id: 'pos', action: 'now' }, { wait: async () => {}, timeoutMs: 3, pollMs: 1 });
  assert.equal(none.state, 'no-answer'); assert.match(none.message, /Open Riyeser Central/);
});

test('“Only when I approve”: an admin in the program may update; staff may not', async () => {
  const r = rig({ info: { mode: 'approve', inWorkAt: () => false } });
  assert.match((await r.ask({ id: 'pos', action: 'now', version: '2.14.0' })).message, /Your administrator will update this/);
  r.tick(11000);
  assert.equal((await r.ask({ id: 'pos', action: 'now', version: '2.14.0', admin: true, by: 'Alex' })).state, 'closing');
});

test('every program has Help → Updates, and Central runs the bridge', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
  for (const f of ['main.js', 'pdf-main.js', 'services-main.js', 'team-main.js', 'link-main.js']) assert.match(src(f), /program-updates-client/, f);
  for (const f of ['renderer/documents.html', 'renderer/editor.html', 'renderer/link.html', 'renderer/updates.html']) assert.match(src(f), /updates-panel\.js/, f);
  assert.match(src('renderer/documents.js'), /data-act="updates"/);
  assert.match(src('renderer/editor.html'), /data-cmd="updates"/);
  assert.match(src('services-main.js'), /label: 'Help', submenu/);
  assert.match(src('central-main.js'), /programUpdates\.createBridge\(/);
  assert.match(src('central-main.js'), /programBridge\.start\(\)/);
  // one installer only: the programs never download or run one themselves
  for (const f of ['core/program-updates-client.js', 'renderer/updates-panel.js']) assert.doesNotMatch(src(f), /installRun|runInstaller|net\.fetch|\.exe['"]\s*,\s*\[['"]\/S/);
});

test('work still open in the program (a pay run, unsaved changes, photos being sent): Central refuses Update now', async () => {
  assert.equal(B.validateRequest(JSON.stringify(req({ busy: 'payrun' })), { fileId: 'pos', known: KNOWN, now: NOW }).req.busy, 'payrun');
  assert.equal(B.validateRequest(JSON.stringify(req({ busy: 'rm -rf' })), { fileId: 'pos', known: KNOWN, now: NOW }).req.busy, '');
  const r = rig({ approver: 'owner' });
  const a = await r.ask({ id: 'pos', action: 'now', version: '2.14.0', busy: 'payrun' });
  assert.equal(a.state, 'busy'); assert.match(a.message, /Finish or save the pay run first/);
  assert.equal(r.did.includes('update pos'), false);
  r.tick(11000);
  assert.equal((await r.ask({ id: 'pos', action: 'after-close', version: '2.14.0', busy: 'payrun' })).state, 'scheduled');   // "after I close" still works
  r.tick(11000);
  assert.match((await r.ask({ id: 'pos', action: 'now', version: '2.14.0', busy: 'uploading' })).message, /Photos are still being sent/);
});

test('a program’s own open-work check comes first, and its request carries it to Central', async () => {
  const appData = tmp(); const handlers = {};
  C.register((n, fn) => { handlers[n] = fn; }, { id: 'services', name: 'As Built', version: '1.2.2', appData, shell: {}, later: 'Update when I close As Built',
    unsaved: () => ({ busy: 'uploading', message: '2 photos are still being sent to your online account.' }) });
  assert.equal(await handlers['updates:unsaved'](), '2 photos are still being sent to your online account.');
  assert.equal((await handlers['updates:status']()).later, 'Update when I close As Built');
  // the request it writes says so (Central not answering here, so it's read straight from the folder)
  const p = handlers['updates:ask']('now');
  const f = path.join(appData, 'Riyeser', 'updates', 'request-services.json');
  for (let i = 0; i < 50 && !fs.existsSync(f); i++) await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).busy, 'uploading');
  fs.rmSync(f);
  await p;
  assert.match(P.renderBusy({ name: 'Riyeser Payroll' }, 'Finish or save the pay run first.', 'Update after I close Payroll'), /Update after I close Payroll/);
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services-main.js'), 'utf8');
  assert.match(src, /Data\.state\.photos/); assert.match(src, /unsaved: asBuiltWork/);
});
