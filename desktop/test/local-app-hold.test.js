// Owner, 8 Dec 2026: Setup said "Riyeser Invoices is using files" when nobody had it open. Central had started it
// without a window for online connections. While a program updates, Central closes that copy and doesn't restart it.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os'); const path = require('path'); const fs = require('fs');
const { LocalApp } = require('../src/central/local-app');

test('hold(true) closes the copy Central started and starts no new one until hold(false)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'la-'));
  let spawned = 0; let killed = 0;
  const child = () => ({ exitCode: null, killed: false, on() {}, kill() { killed++; this.exitCode = 0; } });
  const app = new LocalApp({ dbPath: path.join(dir, 'riyeser.db'), findExe: () => 'C:\\x\\Riyeser Invoices.exe',
    spawnFn: () => { spawned++; return child(); }, fetchFn: async () => { throw new Error('down'); }, waitMs: 5, pollMs: 1, sleep: async () => {} });
  await assert.rejects(app.ensure());          // started one (it never answers here)
  assert.strictEqual(spawned, 1);
  app.hold(true);
  assert.strictEqual(killed, 1, 'the hidden copy is closed before the installer runs');
  await assert.rejects(app.ensure(), /updates/);
  assert.strictEqual(spawned, 1, 'not started again while the update runs');
  app.hold(false);
  await assert.rejects(app.ensure());
  assert.strictEqual(spawned, 2, 'started again after the update');
});

test('Central holds the hidden copy around each program update', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/central-main.js'), 'utf8');
  assert.match(src, /closeProgram: \(u\) => \{ if \(localApp && prog\(u\)\.length\) localApp\.hold\(true\)/);
  assert.match(src, /\.finally\(\(\) => \{ if \(localApp\) localApp\.hold\(false\); \}\)/);
});
