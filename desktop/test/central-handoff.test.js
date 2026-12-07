'use strict';
// Opening a program from Riyeser Central signs that person in (owner, 7 Dec 2026): Central's half (central/handoff.js).
// The program's half (riyeser/handoff.py on main) has its own tests (tests/test_central_handoff.py).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const H = require('../src/central/handoff');

const company = { mode: 'online', workspace_id: 'w1', name: 'Demo Cafe' };
const lock = (over = {}, state = {}) => ({ admin: { userId: 'u-1', email: 'sam@cafe.test', ws: 'w1', ...over },
  state: () => ({ open: true, demo: false, level: 'full', ...state }) });

test('only while the Control centre is unlocked online, for this PC\'s business', () => {
  assert.deepStrictEqual(H.personFrom(lock(), company), { id: 'u-1', email: 'sam@cafe.test', ws: 'w1' });
  assert.ok(H.personFrom(lock({}, { level: 'viewer' }), company), 'Shops-only people too (the program checks what they may open)');
  assert.strictEqual(H.personFrom(lock({}, { open: false, level: 'none' }), company), null, 'locked: the usual sign-in');
  assert.strictEqual(H.personFrom({ admin: null, state: () => ({ open: false, level: 'none' }) }, company), null);
  assert.strictEqual(H.personFrom(lock({}, { level: 'offline' }), company), null, 'unlocked offline: not checked by Riyeser');
  assert.strictEqual(H.personFrom(lock({}, { demo: true }), company), null, 'demo mode');
  assert.strictEqual(H.personFrom(lock({}, { level: 'local', open: true }), { mode: 'local' }), null, 'a PC with no online business');
  assert.strictEqual(H.personFrom(lock({ ws: 'other' }), company), null, 'unlocked for another business');
  assert.strictEqual(H.personFrom(lock({ userId: null }), company), null);
});

test('the file holds a hash of the token (never the token or a password), for 60 seconds, for one program', () => {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-'));
  const now = Date.UTC(2026, 11, 7, 9, 0, 0);
  const token = H.prepare({ appData, programId: 'pos', person: { id: 'u-1', email: 'sam@cafe.test', ws: 'w1' }, now });
  assert.match(token, /^[0-9a-f]{64}$/, '32 random bytes');
  const f = path.join(appData, 'Riyeser', 'handoff', 'pos.json');
  const raw = fs.readFileSync(f, 'utf8'); const d = JSON.parse(raw);
  assert.ok(!raw.includes(token), 'the token itself is never written');
  assert.strictEqual(d.token_sha256, crypto.createHash('sha256').update(token).digest('hex'));
  assert.deepStrictEqual({ program: d.program, user_id: d.user_id, email: d.email, workspace_id: d.workspace_id },
    { program: 'pos', user_id: 'u-1', email: 'sam@cafe.test', workspace_id: 'w1' });
  assert.strictEqual(d.expires_at, now / 1000 + 60);
  assert.ok(!/pass/i.test(Object.keys(d).join(' ')), 'no password');
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600, 'only this user can read it');
  const again = H.prepare({ appData, programId: 'pos', person: { id: 'u-1', ws: 'w1' }, now });
  assert.notStrictEqual(again, token, 'a new token every time');
  assert.notStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).token_sha256, d.token_sha256, 'and it replaces the older one');
});

test('nothing for programs that don\'t take a hand-off, or no one to hand over', () => {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-'));
  for (const id of ['payroll', 'team', 'pdf', 'central', '../x']) assert.strictEqual(H.prepare({ appData, programId: id, person: { id: 'u-1', ws: 'w1' } }), null, id);
  assert.strictEqual(H.prepare({ appData, programId: 'pos', person: null }), null);
  assert.ok(!fs.existsSync(path.join(appData, 'Riyeser', 'handoff')), 'nothing written');
});

test('the token goes only to the program Central starts', () => {
  const base = { PATH: 'x', RIYESER_HANDOFF: 'inherited' };
  assert.deepStrictEqual(H.childEnv(base, 'abc'), { PATH: 'x', RIYESER_HANDOFF: 'abc' });
  assert.deepStrictEqual(H.childEnv(base, null), { PATH: 'x' }, 'never passed on from elsewhere');
  assert.strictEqual(base.RIYESER_HANDOFF, 'inherited', 'Central\'s own environment is untouched');
});

test('Central opens programs with it: only from an unlocked Control centre, not in demo mode, not as a command line argument', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'central-main.js'), 'utf8');
  const open = src.slice(src.indexOf("handle('central:open'"), src.indexOf("handle('central:get'"));
  assert.match(open, /handoff\.prepare\(\{ appData, programId: id, person: handoff\.personFrom\(admin, online\.readCompany\(appData\)\) \}\)/);
  assert.match(open, /if \(!demoOn\(\) && \/\\\.exe\$\/i\.test\(exe\)\)/);
  assert.match(open, /launch\(exe, \[`--page=\$\{page\}`\], token\)/);
  assert.match(open, /if \(token\) \{ launch\(exe, \[\], token\); return true; \}/);
  assert.doesNotMatch(open, /--handoff/, 'never on the command line, where other programs can read it');
  assert.match(src, /function launchEnv\(handoffToken = null\) \{\r?\n\s+const env = handoff\.childEnv\(process\.env, handoffToken\)/);
});
