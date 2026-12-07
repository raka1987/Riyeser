// Two-step sign-in off for customers (owner, 7 Dec 2026; team-chat.sql two_step_required()): when Riyeser's switch says
// no code is needed, Central's sign-in keeps the password-only sign-in even for an account with an authenticator app,
// and the Control centre opens with the password. When the switch is on, or the database is older (no answer), the
// code is asked for exactly as before.
const test = require('node:test');
const assert = require('node:assert');
const on = require('../src/core/online');
const { AdminLock } = require('../src/central/admin');

function online(required) {
  const calls = [];
  const res = (status, body) => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });
  const fetchFn = async (url, opts = {}) => {
    const u = new URL(url); calls.push([u.pathname, (opts.headers || {}).Authorization]);
    if (u.href.startsWith(on.CONFIG_URL)) return { ok: true, status: 200, text: async () => 'window.RIYESER_TEAM={supabaseUrl:"https://x.supabase.co",supabaseKey:"sb_publishable_k"};' };
    if (u.pathname === '/auth/v1/token') return res(200, { access_token: 'aal1-token', refresh_token: 'r1', expires_in: 3600,
      user: { id: 'u1', email: 'sam@x.test', factors: [{ id: 'f-1', factor_type: 'totp', status: 'verified' }] } });
    if (u.pathname === '/rest/v1/rpc/two_step_required') return required === undefined ? res(404, { message: 'no such function' }) : res(200, required);
    return res(404, {});
  };
  const mem = new Map(); const store = { get: (k, d) => (mem.has(k) ? mem.get(k) : d), set: (k, v) => mem.set(k, v), update: (k, d, f) => mem.set(k, f(mem.has(k) ? mem.get(k) : d)) };
  return { calls, o: new on.Online({ store, fetchFn, appData: '/tmp/none', appVersion: '1', deviceName: 'PC' }) };
}

test('switch off: signed in with the password, no code asked, even with an authenticator app', async () => {
  const { o, calls } = online(false);
  assert.deepStrictEqual(await o.signIn('sam@x.test', 'pw'), { email: 'sam@x.test' });
  assert.strictEqual(o.session.access_token, 'aal1-token');
  assert.ok(calls.some((c) => c[0] === '/rest/v1/rpc/two_step_required' && c[1] === 'Bearer aal1-token'), 'asked Riyeser with that sign-in');
  assert.ok(!calls.some((c) => /factors/.test(c[0])), 'no code challenge');
});

test('switch on, or an older database: the code is asked for as before', async () => {
  for (const req of [true, undefined]) {
    const { o } = online(req);
    assert.deepStrictEqual(await o.signIn('sam@x.test', 'pw'), { email: 'sam@x.test', needsCode: true }, `required=${req}`);
    assert.strictEqual(o.session, null);
  }
});

const WS = '11111111-2222-4333-8444-555555555555';
function lock(required) {
  const calls = [];
  const fake = {
    session: null,
    async signIn(email) { fake.session = { user: { id: 'u1', email } }; return { email }; },   // online.js: no code needed
    signOut() { calls.push('signOut'); },
    async memberships() { return [{ role: 'owner', display_name: 'Sam Carter', workspaces: { id: WS } }]; },
    async rpc(fn) { calls.push(fn); if (fn === 'two_step_required') return required; if (fn === 'two_step_policy_get') return { admins_required: true }; return null; },
  };
  return { calls, a: new AdminLock({ readCompany: () => ({ mode: 'online', workspace_id: WS, name: 'Sample Trading Co' }), isDemo: () => false, makeOnline: () => fake }) };
}

test('Control centre: switch off -> the owner is in with the password', async () => {
  const { a } = lock(false);
  assert.deepStrictEqual(await a.unlock('sam@x.test', 'pw'), { opened: true });
  assert.ok(a.state().open);
});

test('Control centre: switch on and no authenticator app -> still asks them to turn two-step on, as before', async () => {
  const { a, calls } = lock(true);
  await assert.rejects(a.unlock('sam@x.test', 'pw'), /needs two-step sign-in/);
  assert.ok(calls.includes('signOut'));
});
