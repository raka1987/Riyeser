// Easier two-step sign-in in Riyeser Central (owner, 5 Dec 2026): the Control centre's lock.
//   "Trust this PC for 30 days": a 64-hex key is made here, sent once (Riyeser keeps only its SHA-256) and kept in this
//   PC's store; the next unlock with the password opens without a code while the server says the window is open, asks
//   again when it isn't, and forgets a key the server no longer knows. A backup code (how many left), "Email me a code"
//   (sent by the two-step-email function with the password-only sign-in), an admin of a business that made two-step
//   optional; the owner's sign-in rules and "Seen" go to the server with the right words; the demo; and online.js keeps
//   the password-only sign-in in memory until the server unlocks it.
const test = require('node:test');
const assert = require('node:assert');
const { AdminLock } = require('../src/central/admin');
const on = require('../src/core/online');

const WS = '11111111-2222-4333-8444-555555555555';
const company = { mode: 'online', workspace_id: WS, name: 'Sample Trading Co' };
function fakeOnline({ factor = true, window: win = 8, policy = { admins_required: true }, role = 'owner' } = {}) {
  const calls = []; const srv = { trusted: new Map(), lastCode: new Map(), left: 9 };
  const o = {
    calls, srv, session: null, pending: null,
    async signIn(email) { calls.push(['signIn']); if (!factor) { o.session = { user: { id: 'u1', email } }; return { email }; } o.pending = true; return { email, needsCode: true }; },
    signOut() { calls.push(['signOut']); },
    async verifyCode(code) { calls.push(['verifyCode', code]); if (code !== '123456') throw new Error('That code isn\'t right.'); o.pending = null; o.session = { user: { id: 'u1' } }; return true; },
    acceptPending() { calls.push(['acceptPending']); o.pending = null; o.session = { user: { id: 'u1' } }; },
    async emailCode() { calls.push(['emailCode']); return { ok: true, to: 's•••@sampletrading.example' }; },
    async memberships() { return [{ role, display_name: 'Sam Carter', workspaces: { id: WS } }]; },
    async rpcPending(fn, args) {
      calls.push(['rpcPending', fn, args]); assert.ok(o.pending, `${fn} with the password-only sign-in`);
      if (fn === 'two_step_status') return { rules: { window_hours: win, email_codes: true, required: true }, email_available: true };
      if (fn === 'two_step_use_device') { if (!srv.trusted.has(args.token)) return { ok: false, why: 'not_trusted' }; if (!win) return { ok: false, why: 'every_time' };
        return Date.now() - srv.lastCode.get(args.token) < win * 3600e3 ? { ok: true, until: 'later' } : { ok: false, why: 'window' }; }
      if (fn === 'two_step_use_backup') return args.code === 'abcde-23456' ? { ok: true, left: --srv.left } : { ok: false, error: 'That backup code isn’t right, or it has been used.' };
      if (fn === 'two_step_email_verify') return args.code === '246810' ? { ok: true } : { ok: false, error: 'That code isn’t right.' };
      throw new Error(`unexpected ${fn}`);
    },
    async rpc(fn, args) {
      calls.push(['rpc', fn, args]);
      if (fn === 'two_step_trust_device') { assert.match(args.token, /^[0-9a-f]{64}$/); assert.match(args.label, /^Riyeser Central on /); srv.trusted.set(args.token, true); srv.lastCode.set(args.token, Date.now()); return { id: 'dev-1' }; }
      if (fn === 'two_step_policy_get') return policy;
      return null;
    },
    async call() { return []; },
  };
  return o;
}
const memTrust = () => { const m = new Map(); return { m, get: (e) => m.get(e) || null, set: (e, r) => m.set(e, r), del: (e) => m.delete(e) }; };
const lockWith = (fake, trust, extra = {}) => new AdminLock({ readCompany: () => company, isDemo: () => false, makeOnline: () => fake, trust, pcName: () => 'HQ-FRONT-01', ...extra });

test('Trust this PC: a key is kept here, the next unlock needs no code inside the window, and asks again outside it', async () => {
  const trust = memTrust(); let fake = fakeOnline();
  let a = lockWith(fake, trust);
  const r1 = await a.unlock('sam@sampletrading.example', 'pw');
  assert.deepStrictEqual(r1, { needsCode: true });
  assert.deepStrictEqual(a.state().code, { windowHours: 8, email: true, backup: true }, 'the code step offers Trust (8 hours), backup codes and email');
  await a.unlockCode('123456', { trust: true });
  assert.strictEqual(a.state().open, true); assert.strictEqual(a.state().via, 'app');
  const kept = trust.get('sam@sampletrading.example'); assert.match(kept.token, /^[0-9a-f]{64}$/); assert.strictEqual(kept.id, 'dev-1');
  // a new unlock on this PC: the password, then no code
  const fake2 = fakeOnline(); fake2.srv.trusted = fake.srv.trusted; fake2.srv.lastCode = fake.srv.lastCode;
  a = lockWith(fake2, trust);
  const r2 = await a.unlock('sam@sampletrading.example', 'pw');
  assert.deepStrictEqual(r2, { opened: true, trusted: true }); assert.strictEqual(a.state().open, true); assert.strictEqual(a.state().via, 'device');
  assert.ok(fake2.calls.some((c) => c[0] === 'acceptPending') && !fake2.calls.some((c) => c[0] === 'verifyCode'), 'the server unlocked the password-only sign-in');
  // the window has passed: a code again (and typing it starts the window again, without ticking)
  fake2.srv.lastCode.set(kept.token, Date.now() - 9 * 3600e3);
  a = lockWith(fake2, trust);
  assert.deepStrictEqual(await a.unlock('sam@sampletrading.example', 'pw'), { needsCode: true });
  await a.unlockCode('123456');
  assert.ok(Date.now() - fake2.srv.lastCode.get(kept.token) < 5000, 'a code typed on a trusted PC starts its window again');
  // removed in Riyeser Link Chat (the server forgets it): this PC forgets it too
  fake2.srv.trusted.clear(); a = lockWith(fake2, trust);
  assert.deepStrictEqual(await a.unlock('sam@sampletrading.example', 'pw'), { needsCode: true });
  assert.strictEqual(trust.get('sam@sampletrading.example'), null);
});

test('"Every time": no Trust tick box, and a trusted PC still asks', async () => {
  const trust = memTrust(); trust.set('sam@sampletrading.example', { token: 'a'.repeat(64), id: 'd' });
  const fake = fakeOnline({ window: 0 }); fake.srv.trusted.set('a'.repeat(64), true); fake.srv.lastCode.set('a'.repeat(64), Date.now());
  const a = lockWith(fake, trust);
  assert.deepStrictEqual(await a.unlock('sam@sampletrading.example', 'pw'), { needsCode: true });
  assert.strictEqual(a.state().code.windowHours, 0);
  const js = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'renderer', 'central.js'), 'utf8');
  assert.match(js, /mode !== 'email' && c\.windowHours > 0 && c\.backup \? `<label class="ts-trust">/, 'the tick box only when the window is more than "every time"');
});

test('a backup code says how many are left; an emailed code; wrong ones are refused', async () => {
  let a = lockWith(fakeOnline(), memTrust());
  await a.unlock('sam@sampletrading.example', 'pw');
  await assert.rejects(a.unlockBackup('zzzzz-zzzzz'), /isn’t right/);
  const r = await a.unlockBackup('abcde-23456'); assert.strictEqual(r.open, true); assert.strictEqual(r.left, 8); assert.strictEqual(r.via, 'backup');
  const fake = fakeOnline(); a = lockWith(fake, memTrust());
  await a.unlock('sam@sampletrading.example', 'pw');
  assert.deepStrictEqual(await a.emailSend(), { ok: true, to: 's•••@sampletrading.example' });
  await assert.rejects(a.unlockEmail('111111'), /isn’t right/);
  const e = await a.unlockEmail('246810'); assert.strictEqual(e.open, true); assert.strictEqual(e.via, 'email');
});

test('Optional for admins: an admin without two-step opens with the password; Required still refuses', async () => {
  let fake = fakeOnline({ factor: false, policy: { admins_required: false }, role: 'admin' }); let a = lockWith(fake, memTrust());
  assert.deepStrictEqual(await a.unlock('alex@sampletrading.example', 'pw'), { opened: true });
  assert.strictEqual(a.state().open, true); assert.strictEqual(a.state().via, 'password');
  fake = fakeOnline({ factor: false, policy: { admins_required: true } }); a = lockWith(fake, memTrust());
  await assert.rejects(a.unlock('alex@sampletrading.example', 'pw'), /needs two-step sign-in/);
  assert.ok(fake.calls.some((c) => c[0] === 'signOut'));
});

test('the sign-in rules and "Seen" go to the server with checked words; the demo has them too', async () => {
  const fake = fakeOnline(); const a = lockWith(fake, memTrust());
  await a.unlock('sam@sampletrading.example', 'pw'); await a.unlockCode('123456');
  await a.act('twoStepPolicySave', { required: false, window: 24, email: false, why: '  Tevita has no smartphone  ' });
  assert.deepStrictEqual(fake.calls.find((c) => c[1] === 'two_step_policy_set')[2], { ws: WS, admins_required: false, code_window_hours: 24, email_codes: false, why: 'Tevita has no smartphone' });
  await assert.rejects(a.act('twoStepPolicySave', { window: 12, why: 'x' }), /Choose how often/);
  await a.act('twoStepSeen', { id: '9001' });
  assert.deepStrictEqual(fake.calls.find((c) => c[1] === 'two_step_alert_seen')[2], { ws: WS, alert: 9001 });
  // the demo: unlocked by a backup code, the rules can't be changed; with the app's code they can
  let d = new AdminLock({ readCompany: () => company, isDemo: () => true, now: Date.now });
  await d.unlock('', ''); await d.unlockBackup('DEMO2 CODES');
  let biz = await d.business(); assert.strictEqual(biz.twoStep.policy.can_change_now, false);
  await assert.rejects(d.act('twoStepPolicySave', { required: true, window: 8, email: true, why: 'test' }), /type a code/);
  d = new AdminLock({ readCompany: () => company, isDemo: () => true, now: Date.now });
  await d.unlock('', ''); await d.unlockCode('123456', { trust: true });
  biz = await d.business(); assert.strictEqual(biz.twoStep.policy.can_change_now, true); assert.strictEqual(biz.twoStep.alerts[0].name, 'Priya Nair');
  await d.act('twoStepPolicySave', { required: true, window: 168, email: true, why: 'Locked office' });
  assert.strictEqual((await d.business()).twoStep.policy.code_window_hours, 168);
  d.lock(); assert.deepStrictEqual(await d.unlock('', ''), { opened: true, trusted: true, demo: true }, 'demo: trusted in memory');
});

test('online.js: the password-only sign-in stays in memory until Riyeser unlocks it, and email codes go to the function', async () => {
  const calls = [];
  const res = (status, body) => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });
  const fetchFn = async (url, opts = {}) => {
    const u = new URL(url); calls.push([u.pathname, (opts.headers || {}).Authorization]);
    if (u.href.startsWith(on.CONFIG_URL)) return { ok: true, status: 200, text: async () => 'window.RIYESER_TEAM={supabaseUrl:"https://x.supabase.co",supabaseKey:"sb_publishable_k"};' };
    if (u.pathname === '/auth/v1/token') return res(200, { access_token: 'aal1-token', refresh_token: 'r1', expires_in: 3600, user: { id: 'u1', email: 'sam@x.test', factors: [{ id: 'f-1', factor_type: 'totp', status: 'verified' }] } });
    if (u.pathname === '/rest/v1/rpc/two_step_use_device') return res(200, { ok: true });
    if (u.pathname === '/functions/v1/two-step-email/send') return res(200, { ok: true, to: 's•••@x.test' });
    return res(404, {});
  };
  const mem = new Map(); const store = { get: (k, d) => (mem.has(k) ? mem.get(k) : d), set: (k, v) => mem.set(k, v), update: (k, d, f) => mem.set(k, f(mem.has(k) ? mem.get(k) : d)) };
  const o = new on.Online({ store, fetchFn, appData: '/tmp/none', appVersion: '1', deviceName: 'PC' });
  assert.deepStrictEqual(await o.signIn('sam@x.test', 'pw'), { email: 'sam@x.test', needsCode: true });
  assert.strictEqual(o.session, null, 'nothing saved yet');
  assert.deepStrictEqual(await o.rpcPending('two_step_use_device', { token: 'k' }), { ok: true });
  assert.deepStrictEqual(await o.emailCode(), { ok: true, to: 's•••@x.test' });
  assert.ok(calls.filter((c) => /two_step|two-step/.test(c[0])).every((c) => c[1] === 'Bearer aal1-token'), 'with the password-only sign-in');
  o.acceptPending(); assert.strictEqual(o.session.access_token, 'aal1-token', 'kept once Riyeser unlocked it');
  await assert.rejects(o.rpcPending('two_step_status', {}), /Sign in again/);
});
