// Calls and Riyeser Link Office are off for customers (owner, 3 Dec 2026); these tests switch them back on.
globalThis.__RIYESER_CALLS_ON = true;
// The Riyeser Link Office capability checklist (link-office-checklist.js): every line names a test that exists, and
// the few admin actions that had no test of their own get one here. Phase 0 of the Control centre: nothing in Link
// Office changes; this is what has to keep passing while phone administration moves into Communications.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CHECKLIST } = require('./link-office-checklist');
const { Store } = require('../src/core/store');
const { CallLog, KEEP_DAYS } = require('../src/link/calllog');
const { Directory } = require('../src/link/directory');
const { selfTest } = require('../src/link/selftest');
const specs = require('../src/core/backup-specs');

const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'riyeser-lo-checklist-'));

test('the checklist: every admin action in Link Office has a line, and every line names a test that exists', () => {
  assert.ok(CHECKLIST.length >= 50);
  for (const [area, what, where, file, title] of CHECKLIST) {
    assert.ok(area && what && where && file && title, what);
    const p = path.join(__dirname, file);
    if (!fs.existsSync(p)) { assert.ok(file.startsWith('../../website/'), `${file} is missing`); continue; }   // the desktop folder on its own
    const text = fs.readFileSync(p, 'utf8').replace(/\\'/g, '\'');
    assert.ok(file.endsWith('.sql') ? text.includes(title) : text.includes(`test('${title}`), `${file} has no test called "${title}" (for: ${what})`);
  }
  // every action the Link Office window can ask for (link-main.js) is on the list, or is not an admin action
  const NOT_ADMIN = ['link:status', 'link:copy', 'link:openFile', 'link:openPhonePage', 'link:openTeam', 'link:openPhonesPage', 'link:signIn', 'link:signOut', 'link:report', 'link:site-name', 'link:relay-host-state',
    'link:relay-mute', 'link:relay-ns', 'link:relay-admin-code', 'link:relay-admin-lock', 'link:relay-admin', 'link:relay-retry', 'link:phoneAddress', 'link:recheckAddress', 'link:openRouter', 'link:dismissIp',
    'link:saveTemplate', 'link:phoneSettings'];   // the last two are covered by the bulk tests' "each phone" lines
  const listed = CHECKLIST.map((x) => x[2]).join(' ');
  const handlers = [...(fs.readFileSync(path.join(__dirname, '..', 'src', 'link-main.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'src', 'link', 'host.js'), 'utf8')).matchAll(/handle\('([a-zA-Z:_-]+)'/g)].map((m) => m[1]);
  assert.ok(handlers.length > 50);
  for (const h of handlers) assert.ok(listed.includes(h) || NOT_ADMIN.includes(h), `${h} is in Link Office but not on the checklist`);
  // every change the website can send to the office PC is on the list
  for (const kind of [...fs.readFileSync(path.join(__dirname, '..', 'src', 'link', 'cloud.js'), 'utf8').matchAll(/case '([a-z_]+)'/g)].map((m) => m[1]))
    assert.ok(listed.includes(kind) || kind === 'phone_settings', `the website's ${kind} is not on the checklist`);
  const doc = path.join(__dirname, '..', '..', 'docs', 'control-centre', 'link-office-checklist.md');
  if (fs.existsSync(doc)) for (const [, what] of CHECKLIST) assert.ok(fs.readFileSync(doc, 'utf8').includes(what.replace(/\|/g, '\\|')), `the written checklist is out of date: ${what}`);
});

test('Link Office: recent calls are kept for 90 days, newest first, then dropped', () => {
  const dir = tmp(); const log = new CallLog(new Store(dir)); const DAY = 86400000; const now = Date.UTC(2026, 10, 28);
  assert.strictEqual(KEEP_DAYS, 90);
  const at = (days) => new Date(now - days * DAY).toISOString();
  log.add({ from: '101', to: '102', start: at(120), answeredAt: at(120), end: new Date(now - 120 * DAY + 65000).toISOString(), result: 'answered' }, now - 120 * DAY);
  log.add({ from: '101', to: '103', start: at(89), result: 'missed' }, now - 89 * DAY);
  const last = log.add({ from: '102', to: '101', start: at(0.01), answeredAt: at(0.01), end: new Date(now - 0.01 * DAY + 30000).toISOString(), result: 'answered' }, now);
  assert.strictEqual(last.duration, 30);
  assert.deepStrictEqual(log.list({ now }).map((c) => c.to), ['101', '103'], 'the call from 120 days ago is gone; newest first');
  assert.deepStrictEqual(log.list({ now: now + 2 * DAY }).map((c) => c.to), ['101'], 'day 91: the older one drops off the list');
  assert.strictEqual(new Store(dir).get('phone-calls', []).length, 2, 'and it is removed from the file when the next call is written');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Link Office: a person added by hand can be removed; a person from Riyeser Link cannot', () => {
  const dir = tmp(); const d = new Directory(new Store(dir));
  const p = d.addPerson({ name: 'Reception', ext: '150', shared: true });
  d.applyTeam({ business: 'Sample Trading Co', people: [{ id: 'team:u1', name: 'Sam Carter', ext: '101', source: 'team' }], groups: [] });
  assert.ok(d.person(p.ext) && d.person('101'));
  assert.throws(() => d.removePerson('team:u1'), /comes from Riyeser Link\. Change them there\./);
  assert.strictEqual(d.removePerson(p.id), true); assert.strictEqual(d.person(p.ext), null); assert.ok(d.person('101'), 'nobody else is touched');
  assert.strictEqual(d.removePerson('local:nobody'), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Link Office: the self-test call passes (register, ring, answer, hang up, phone settings)', async () => {
  const r = await selfTest();
  assert.deepStrictEqual([r.sip, r.provisioning, r.error], [true, true, undefined]);
  assert.deepStrictEqual(r.steps.slice(1), ['registered', 'called']);
});

test('Link Office: its settings, phones and extensions are in its own backup and in Central\'s Back up everything', () => {
  const appData = path.join(os.tmpdir(), 'riyeser-x');
  const own = specs.programSpec('linkoffice', { appData });
  assert.deepStrictEqual(own.parts.map((p) => [p.id, p.dir]), [['linkoffice', path.join(appData, 'Riyeser Link Office', 'data')]]);
  assert.ok(own.accepts.includes('Everything'), 'it can restore from Central\'s all-in-one backup');
  assert.ok(specs.everythingSpec({ appData }, ['linkoffice']).parts.some((p) => p.id === 'linkoffice'));
  assert.ok(!specs.everythingSpec({ appData }, ['pdf']).parts.some((p) => p.id === 'linkoffice'), 'only on a PC that has Link Office');
  const main = (fs.readFileSync(path.join(__dirname, '..', 'src', 'link-main.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'src', 'link', 'host.js'), 'utf8'));
  for (const h of ['backup:now', 'backup:restore', 'backup:folder', 'link:export', 'link:import']) assert.ok(main.includes(`handle('${h}'`), h);
});

test('Link Office: Start with Windows and Open logs are wired to Windows, and only to that', () => {
  const main = (fs.readFileSync(path.join(__dirname, '..', 'src', 'link-main.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'src', 'link', 'host.js'), 'utf8'));
  assert.match(main, /const startWithWindows = \(on\) => app\.setLoginItemSettings\(\{ openAtLogin: on, \.\.\.LOGIN \}\)/);
  assert.match(main, /handle\('link:startWithWindows', \(on\) => \{ startWithWindows\(!!on\); return startsWithWindows\(\); \}\)/);
  assert.match(main, /handle\('link:openLogs'[^\n]*shell\.(openPath|showItemInFolder)/);
  assert.match(main, /handle\('link:allowPublic', async \(on\) => \{ service\.setSettings\(\{ allowPublic: !!on \}\)/, 'Allow phones outside the office is one setting, off unless turned on');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'link', 'pbx.js'), 'utf8'), /allowed\(ip\) \{ return this\.allowPublic \|\| isPrivate\(ip\); \}/);
});
