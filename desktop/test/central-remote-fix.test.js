'use strict';
// Remote fix (central/remote-fix.js): Riyeser Support's request is asked every time; Don't allow runs nothing; Allow runs
// only the matching built-in step; an unknown action or program is declined without asking; nothing in demo mode.
const test = require('node:test');
const assert = require('node:assert');
const { createRemoteFix, question, ACTIONS } = require('../src/central/remote-fix');

const DEV = 'd1000000-0000-4000-8000-000000000001';
function setup({ waiting, allow = true, demo = false, signedIn = true, fail = null }) {
  const calls = []; const ran = []; const asked = [];
  const online = { session: signedIn ? { user: { email: 'cara@shop.test' } } : null,
    async rpc(fn, args) { calls.push([fn, args]); if (fn === 'remote_fix_waiting') return waiting; if (fn === 'remote_fix_answer') return args.allow ? 'allowed' : 'declined'; return null; } };
  const step = (name) => async (r) => { ran.push(name + (r.program ? `:${r.program}` : '')); if (fail === name) throw new Error('No internet'); return `${name} ok`; };
  const fix = createRemoteFix({ online, deviceId: () => DEV, readCompany: () => ({ mode: 'online', workspace_id: 'ws1' }), isDemo: () => demo,
    programs: ['pos', 'invoices'], programName: (id) => ({ pos: 'Riyeser POS' })[id] || id,
    ask: async (q, r) => { asked.push(q); return typeof allow === 'function' ? allow(r) : allow; },
    actions: Object.fromEntries(Object.keys(ACTIONS).map((k) => [k, step(k)])) });
  return { fix, calls, ran, asked };
}
const req = (id, action, extra = {}) => ({ id, action, by: 'Ola', reason: 'POS won\'t open', ...extra });

test('Don\'t allow: nothing runs, and the answer goes back', async () => {
  const t = setup({ waiting: [req('r1', 'repair_program', { program: 'pos' })], allow: false });
  await t.fix.tick();
  assert.deepStrictEqual(t.ran, []);
  assert.strictEqual(t.asked.length, 1);
  assert.deepStrictEqual(t.calls.find((c) => c[0] === 'remote_fix_answer')[1], { req: 'r1', device: DEV, allow: false });
  assert.ok(!t.calls.some((c) => c[0] === 'remote_fix_done'));
});

test('Allow: only the matching step runs, and how it went is reported', async () => {
  const t = setup({ waiting: [req('r1', 'repair_program', { program: 'pos' }), req('r2', 'restart_sync')], allow: (r) => r.id === 'r1' });
  const st = await t.fix.tick();
  assert.deepStrictEqual(t.ran, ['repair_program:pos']);
  assert.deepStrictEqual(st.results, ['done', 'declined']);
  assert.deepStrictEqual(t.calls.filter((c) => c[0] === 'remote_fix_done').map((c) => c[1]), [{ req: 'r1', device: DEV, ok: true, outcome: 'repair_program ok' }]);
  assert.match(t.asked[0].message, /Riyeser Support \(Ola\) wants to:\nRepair Riyeser POS/);
  assert.match(t.asked[0].detail, /Reason: POS won't open/);
});

test('a step that fails is reported as failed with its message', async () => {
  const t = setup({ waiting: [req('r1', 'recheck_licence')], fail: 'recheck_licence' });
  await t.fix.tick();
  assert.deepStrictEqual(t.calls.find((c) => c[0] === 'remote_fix_done')[1], { req: 'r1', device: DEV, ok: false, outcome: 'No internet' });
});

test('an unknown action, or a program not on the list, is declined without asking', async () => {
  const t = setup({ waiting: [req('r1', 'run_command', { command: 'del C:\\' }), req('r2', 'repair_program', { program: 'C:\\evil.exe' }),
    req('r3', '__proto__')] });
  await t.fix.tick();
  assert.deepStrictEqual(t.ran, []);
  assert.strictEqual(t.asked.length, 0);
  assert.deepStrictEqual(t.calls.filter((c) => c[0] === 'remote_fix_answer').map((c) => [c[1].req, c[1].allow]), [['r1', false], ['r2', false], ['r3', false]]);   // 3 a tick at most
});

test('nothing in demo mode or when signed out', async () => {
  for (const o of [{ demo: true }, { signedIn: false }]) {
    const t = setup({ waiting: [req('r1', 'restart_sync')], ...o });
    await t.fix.tick();
    assert.deepStrictEqual(t.calls, []);
  }
});

test('the question box words come from this PC\'s own list', () => {
  const q = question({ action: 'check_updates', by: 'Ola', reason: 'x'.repeat(500), ticket: 'T-10234' });
  assert.match(q.message, /Check for program updates/);
  assert.match(q.detail, /Help request: T-10234/);
  assert.match(q.detail, /can't see your screen/);
  assert.ok(q.detail.length < 600, 'reason cut to 300 characters');
});
