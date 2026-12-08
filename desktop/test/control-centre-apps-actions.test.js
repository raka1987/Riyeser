// Applications → On this PC (owner, 7 Dec 2026: "in Central you cannot even delete an application"): each installed
// program has Repair and Uninstall… right there, a program not on this PC has Install, and Riyeser Central itself has
// none. The buttons call the same code as the home screen's ⋯ menu (tileAction / installApp in central.js).
globalThis.__RIYESER_APPS_ON = true;   // these test Applications, Billing and Shops, which are off for customers while Riyeser is rebuilt
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const CC = require('../src/renderer/control-centre');

const ctx = { host: 'central', admin: true, owner: true, biz: true, online: true, locked: true, now: Date.UTC(2026, 11, 7) };
const model = { ...CC.sample(ctx.now), thisPc: { central: '1.16.1', updates: { ready: 0 }, backups: { last: null }, checks: [], attention: [],
  programs: [{ id: 'central', name: 'Riyeser Central', version: '1.16.1' }, { id: 'pos', name: 'Riyeser POS', version: '1.6.0' },
    { id: 'payroll', name: 'Riyeser Payroll', version: '', missing: true }] } };
const row = (html, name) => (html.split('<tr>').find((r) => r.includes(`<b>${name}</b>`)) || '');

test('On this PC: Repair and Uninstall for an installed program, Install for one not here, nothing for Central', () => {
  const html = CC.render(model, ctx, { sec: 'applications', tab: 'thispc' });
  assert.match(row(html, 'Riyeser POS'), /data-cc-act="app-repair" data-id="pos"[^>]*>Repair</);
  assert.match(row(html, 'Riyeser POS'), /data-cc-act="app-uninstall" data-id="pos"[^>]*>Uninstall…</);
  assert.match(row(html, 'Riyeser Payroll'), /Not installed/);
  assert.match(row(html, 'Riyeser Payroll'), /data-cc-act="app-install" data-id="payroll"[^>]*>Install</);
  assert.doesNotMatch(row(html, 'Riyeser Central'), /data-cc-act="app-/);
  assert.doesNotMatch(html, /use its ⋯ menu on the home screen/);
});

test('the buttons are only in Riyeser Central (riyeser.com/link has no "this PC")', () => {
  const html = CC.render(model, { ...ctx, host: 'web' }, { sec: 'applications', tab: 'thispc' });
  assert.doesNotMatch(html, /data-cc-act="app-/);
});

test('Central wires them to the ⋯ menu\'s own Repair / Uninstall (with its confirm) and Install', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'central.js'), 'utf8');
  assert.match(js, /if \(name === 'app-repair' \|\| name === 'app-uninstall'\) \{ await tileAction\(name\.slice\(4\), data\.id\);/);
  assert.match(js, /if \(name === 'app-install'\) \{ if \(await installApp\(data\.id\)\) await refresh\(\);/);
  assert.match(js, /\.\.\.notHere\.map\(\(p\) => \(\{ id: p\.id, name: p\.full \|\| p\.name, version: '', missing: true \}\)\)/);
});
