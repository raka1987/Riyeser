// Calls and Riyeser Link Office are off for customers (owner, 3 Dec 2026); these tests switch them back on.
globalThis.__RIYESER_CALLS_ON = true;
// The owner's Phase 2: Riyeser Central runs the office phones (the same engine Link Office had, on the same data), so
// Riyeser Link Office can be uninstalled. Works during Riyeser Link's free trial or paid (the engine checks).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createCentralPhones, centralRunsPhones, MARKER } = require('../src/central/phones');
const CC = require('../src/renderer/control-centre');

function rig() {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-'));
  const data = {}; const handlers = {}; const launched = []; const login = [];
  const store = { get: (k, d) => (k in data ? data[k] : d), set: (k, v) => { data[k] = v; }, update: (k, d, fn) => { data[k] = fn(k in data ? data[k] : d); } };
  const events = [];
  const service = { started: false, start: async () => { service.started = true; }, stop: () => events.push('stop'), watch: () => {},
    status: () => ({ state: 'running', counts: { phones: 3, onCalls: 1 }, found: [{}] }), sync: async () => {}, checkLicence: async () => {}, checkNetwork: async () => {} };
  const host = { makeService: () => service, registerIpc: () => events.push('ipc'), checkPc: async () => {}, get service() { return service; },
    cloud: { start: () => events.push('cloud'), stop: () => events.push('cloud-stop') } };
  const app = { getPath: () => appData, getLoginItemSettings: () => ({ openAtLogin: login.at(-1) || false }), setLoginItemSettings: (x) => login.push(x.openAtLogin) };
  const electron = { powerSaveBlocker: { start: () => 7, isStarted: () => true, stop: () => events.push('awake-off') }, powerMonitor: { on: () => {} } };
  const p = createCentralPhones({ app, electron, store, handle: (n, fn) => { handlers[n] = fn; }, launch: (exe, args) => launched.push([exe, args]),
    findLinkOffice: () => 'C:\\Program Files\\Riyeser Link Office\\Riyeser Link Office.exe', getMainWin: () => null, notify: () => {}, createHost: () => host });
  return { p, handlers, launched, login, appData, service, events };
}

test('Run the office phones on this PC: Link Office steps aside, Central starts the engine on the same data and with Windows', async (t) => {
  const r = rig();
  const orig = global.setTimeout; global.setTimeout = (fn) => { fn(); return 0; }; t.after(() => { global.setTimeout = orig; });
  const st = await r.handlers['phones:on']();
  assert.deepStrictEqual(r.launched, [['C:\\Program Files\\Riyeser Link Office\\Riyeser Link Office.exe', ['--quit']]]);
  assert.ok(r.service.started && r.events.includes('ipc') && r.events.includes('cloud'));
  assert.ok(centralRunsPhones(r.appData), 'Link Office will step aside at its next start');
  assert.ok(fs.existsSync(path.join(r.appData, 'Riyeser Link Office', MARKER)));
  assert.deepStrictEqual(r.login, [true]);
  assert.strictEqual(st.running, true); assert.strictEqual(st.phones, 3); assert.strictEqual(st.linkOffice, true);
  assert.ok(r.p.keepRunning(), 'closing Central keeps it by the clock');
  const off = r.handlers['phones:off']();
  assert.ok(!off.running && !off.here && !centralRunsPhones(r.appData));
  assert.ok(r.events.includes('stop') && r.events.includes('cloud-stop') && r.events.includes('awake-off'));
  assert.ok(!r.p.keepRunning());
});

test('Communications shows Office phones on this PC: Run the phones here, then Phone settings (on this page) and Uninstall Link Office', () => {
  const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const ctx = { host: 'central', admin: true, owner: true, biz: true, online: true, locked: true, now: Date.UTC(2026, 10, 29) };
  const off = text(CC.render(CC.sample(), { ...ctx, phones: { running: false, linkOffice: true } }, { sec: 'communications', tab: '' }));
  assert.match(off, /Office phones on this PC .*taking over from Riyeser Link Office.*free trial or paid.*Run the office phones on this PC/);
  const on = text(CC.render(CC.sample(), { ...ctx, phones: { running: true, state: 'running', pc: 'OFFICE-PC', phones: 3, onCalls: 0, found: 0, linkOffice: true } }, { sec: 'communications', tab: '' }));
  assert.match(on, /Riyeser Central runs the office phones on OFFICE-PC .*3 desk phones connected.*Running.*Phone settings.*Add a desk phone.*Uninstall Riyeser Link Office.*Stop running the phones here/);
  assert.doesNotMatch(on, /phones-open/, 'nothing opens another window: the settings are on this page');
  assert.doesNotMatch(on, /Read-only for now/);
  const wait = text(CC.render(CC.sample(), { ...ctx, phones: { running: true, state: 'waiting-licence', pc: 'OFFICE-PC', phones: 0, found: 0 } }, { sec: 'communications', tab: '' }));
  assert.match(wait, /Waiting for Riyeser Link.*free trial or paid/);
});

test('Link Office steps aside once Central runs the phones; Central stays by the clock and starts hidden', () => {
  const lo = fs.readFileSync(path.join(__dirname, '..', 'src', 'link-main.js'), 'utf8');
  assert.match(lo, /centralRunsPhones\(app\.getPath\('appData'\)\)\) \{\s*startWithWindows\(false\);/);
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'central-main.js'), 'utf8');
  assert.match(main, /app\.on\('window-all-closed', \(\) => \{ if \(phones && phones\.running && !quitting\) return; app\.quit\(\); \}\)/);
  assert.match(main, /show: !\(process\.argv\.includes\('--hidden'\) && phones && phones\.wanted\(\)\)/);
});
