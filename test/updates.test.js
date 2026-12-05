// Help → Updates in Riyeser Payroll: the version and whether Riyeser Central has an update ready; Update now and
// Choose a time… ask Central to do it (desktop/updates/client.js, the same as the other Riyeser programs).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../desktop/updates/client');
const P = require('../desktop/updates/updates-panel');

const NOW = new Date(2026, 11, 8, 10, 0).getTime();
const PAY = { id: 'payroll', name: 'Riyeser Payroll', version: '2.4.0', admin: false, centralInstalled: true, local: true };
const status = (x = {}) => ({ v: 1, central: { version: '1.15.0', at: NOW - 5000 }, mode: 'outside', inWork: false, workEnd: '17:00', canApprove: false, demo: false, checkedAt: NOW - 60000,
  programs: { payroll: { installed: '2.4.0', latest: '2.5.0', notes: 'Clearer payslips', scheduled: null } }, ...x });

test('Payroll: up to date, update ready, admin only, and without Riyeser Central', () => {
  assert.equal(C.viewFor({ ...PAY, version: '2.5.0' }, status(), NOW).line, 'Up to date');
  const v = C.viewFor(PAY, status(), NOW);
  assert.equal(v.title, 'Riyeser Payroll 2.4.0'); assert.equal(v.line, '2.5.0 is ready'); assert.equal(v.now, true); assert.equal(v.tonight, 'Tonight, after 5:00 pm');
  assert.match(P.render(v), /Update now/); assert.match(P.render(v), /Clearer payslips/);
  const staff = C.viewFor(PAY, status({ mode: 'approve' }), NOW);
  assert.equal(staff.message, 'Your administrator will update this.'); assert.doesNotMatch(P.render(staff), /Update now|Choose a time/);
  assert.equal(C.viewFor({ ...PAY, admin: true }, status({ mode: 'approve', inWork: true }), NOW).now, true);
  const none = C.viewFor({ ...PAY, centralInstalled: false }, null, NOW);
  assert.equal(none.state, 'no-central'); assert.equal(none.download.url, 'https://riyeser.com/download/payroll.html');
});

test('Payroll asks Riyeser Central through the updates folder, and says so when Central doesn’t answer', async () => {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'pay-upd-'));
  const dir = path.join(appData, 'Riyeser', 'updates');
  const r = await C.ask(appData, { id: 'payroll', action: 'at', at: 0, version: '2.4.0', by: 'Alex' }, { wait: async () => {
    const f = path.join(dir, 'request-payroll.json');
    if (fs.existsSync(f)) { const q = JSON.parse(fs.readFileSync(f, 'utf8')); fs.writeFileSync(path.join(dir, 'reply-payroll.json'), JSON.stringify({ v: 1, id: 'payroll', nonce: q.nonce, ok: true, state: 'scheduled', message: 'Scheduled.' })); fs.rmSync(f); }
  }, timeoutMs: 5, pollMs: 1 });
  assert.equal(r.state, 'scheduled');
  const none = await C.ask(fs.mkdtempSync(path.join(os.tmpdir(), 'pay-upd-')), { id: 'payroll', action: 'now' }, { wait: async () => {}, timeoutMs: 2, pollMs: 1 });
  assert.equal(none.state, 'no-answer');
});

test('Payroll’s Help menu has Updates…, the window can only ask about updates, and it is packaged', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'main.js'), 'utf8');
  assert.match(main, /updates\.menuLabel\(updates\.statusNow\(UPDATES\(\)\)\)/);
  assert.match(main, /require\('\.\/updates\/client'\)/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'desktop', 'updates', 'preload.js'), 'utf8'), /\^updates:/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'desktop', 'prepare.js'), 'utf8'), /path\.join\(__dirname, 'updates'\)/);
  assert.equal(C.menuLabel({ dot: true, latest: '2.5.0' }), 'Updates… (2.5.0 is ready)');
  assert.equal(C.menuLabel({ dot: false }), 'Updates…');
});

test('a pay run in progress: no Update now, "Update after I close Payroll", and Central is told too', async () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'main.js'), 'utf8');
  assert.match(main, /busy: 'payrun', message: 'Finish or save the pay run first/);
  assert.match(main, /later: 'Update after I close Payroll'/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'public', 'staff.js'), 'utf8'), /window\.__riyeserPayRunOpen = \(\) => !!document\.getElementById\('pr-final'\)/);
  const html = P.renderBusy({ name: 'Riyeser Payroll' }, 'Finish or save the pay run first.', 'Update after I close Payroll');
  assert.match(html, /Before Riyeser Payroll updates/); assert.match(html, /Update after I close Payroll/); assert.doesNotMatch(html, /Update now/);
  // the window's handlers: the pay run check is what "unsaved" answers, and Update now's request carries busy: payrun
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'pay-upd-')); const h = {};
  C.register((n, fn) => { h[n] = fn; }, { id: 'payroll', name: 'Riyeser Payroll', version: '2.4.0', appData, shell: {}, later: 'Update after I close Payroll',
    unsaved: async () => ({ busy: 'payrun', message: 'Finish or save the pay run first.' }) });
  assert.equal(await h['updates:unsaved'](), 'Finish or save the pay run first.');
  assert.equal((await h['updates:status']()).later, 'Update after I close Payroll');
  const dir = path.join(appData, 'Riyeser', 'updates'); const f = path.join(dir, 'request-payroll.json');
  const asked = h['updates:ask']('now');
  for (let i = 0; i < 50 && !fs.existsSync(f); i++) await new Promise((ok) => setTimeout(ok, 20));
  const q = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(q.busy, 'payrun');
  fs.writeFileSync(path.join(dir, 'reply-payroll.json'), JSON.stringify({ v: 1, id: 'payroll', nonce: q.nonce, ok: false, state: 'busy', message: 'Finish or save the pay run first, or choose Update after I close Payroll.' }));
  const r = await asked;
  assert.equal(r.state, 'busy'); assert.equal(r.message, 'Finish or save the pay run first.'); assert.equal(r.later, 'Update after I close Payroll');
});
