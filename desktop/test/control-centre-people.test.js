// Calls and Riyeser Link Office are off for customers (owner, 3 Dec 2026); these tests switch them back on.
globalThis.__RIYESER_CALLS_ON = true;
// Control centre → People, phase 3: Add a person (a one-time join code with their programs and access already set),
// Join codes, and each person's programs and what they can do, in one place. The database side (who may make, cancel
// and use codes; the 10-a-hour limit; History) is tested in website/team/test/person-codes-test.sql.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const CC = require('../src/renderer/control-centre');
const { AdminLock, shapeBusiness } = require('../src/central/admin');
const online = require('../src/core/online');

const WS = '11111111-1111-4111-8111-111111111111';
const U = (n) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
const owner = { host: 'central', admin: true, owner: true, biz: true, online: true, locked: true, now: Date.UTC(2026, 10, 28) };
const admin = { ...owner, owner: false };
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

function fake() {
  const calls = [];
  return { calls, session: { user: { id: U(1), email: 'sam@sampletrading.example' } },
    async signIn(email) { return { email, needsCode: true }; }, signOut() {}, async verifyCode() { return true; },
    async memberships() { return [{ role: 'owner', display_name: 'Sam Carter', workspaces: { id: WS } }]; },
    async call(p, o = {}) { calls.push(['call', p, o.method || 'GET']); return []; },
    async rpc(fn, args) { calls.push(['rpc', fn, args]); if (fn === 'person_invite_create') return { id: U(50), code: 'JOIN-AAAA-BBBB', expires_at: '2026-12-05T00:00:00Z', display_name: args.display_name }; return null; } };
}
async function unlocked() {
  const f = fake(); const a = new AdminLock({ readCompany: () => ({ mode: 'online', workspace_id: WS, name: 'Sample Trading Co' }), isDemo: () => false, makeOnline: () => f, deviceId: () => U(900), openExternal: async () => {} });
  await a.unlock('sam@sampletrading.example', 'pw'); await a.unlockCode('123456');
  return { a, f };
}

test('People: Email an invitation, Make a join code, Copy Company ID, a Programs column and the Join codes tab', () => {
  const m = CC.sample(); const html = CC.render(m, owner, { sec: 'people', tab: 'everyone' });
  // 3 Dec 2026: the two ways to add someone are their own buttons, each opening Add a person with that way ticked
  assert.match(html, /data-cc-act="person-add" data-how="email"[^>]*>[\s\S]*?Email an invitation/);
  assert.match(html, /data-cc-act="person-add" data-how="code"[^>]*>[\s\S]*?Make a join code/);
  assert.match(html, /Copy Company ID/);
  assert.match(html, /<th class="cc-hide-s">Programs<\/th>/);
  assert.match(html, /data-cc-tab="codes">Invitations &amp; codes <i class="cc-cnt">1<\/i>/, 'one code waiting');
  assert.match(text(CC.render(m, owner, { sec: 'overview' })), /Add a person/, 'Overview has it too');
});

test('Add a person: name, job, admin (owner only), branches, programs, what they can do, an optional extension', () => {
  const m = CC.sample(); const html = CC.render(m, owner, { sec: 'people', tab: 'everyone', adding: {} });
  assert.match(html, /data-cc-form="add"/);
  for (const n of ['name', 'job', 'admin', 'br', 'progmode', 'prog', 'preset', 'ext', ...CC.AREAS.map((x) => `lv_${x[0]}`)]) assert.match(html, new RegExp(`name="${n}"`), n);
  assert.match(html, /value="all" checked/, 'every program, until they choose');
  assert.match(html, /<option value="cashier" selected>Cashier<\/option>/, 'Staff starts as a Cashier');
  assert.match(html, /Make their join code/);
  assert.match(CC.render(m, admin, { sec: 'people', adding: {} }), /name="admin" disabled/, 'only the owner makes admins');
  assert.match(text(CC.render(m, owner, { sec: 'people', adding: { error: 'Type their name.' } })), /Type their name\./);
});

test('the code: shown big with Copy and Print, and what the person does with it, in plain words', () => {
  const html = CC.render(CC.sample(), owner, { sec: 'people', adding: { done: { code: 'JOIN-T8VA-2QHK', name: 'Ana Kioa', expires: '2026-12-05T00:00:00Z' } } });
  assert.match(html, /<p class="cc-joincode" data-cc-code>JOIN-T8VA-2QHK<\/p>/);
  assert.match(html, /data-cc-act="copy" data-text="JOIN-T8VA-2QHK"/); assert.match(html, /data-cc-act="code-print"/);
  const t = text(html);
  assert.match(t, /Ana Kioa’s join code/); assert.match(t, /It works once, until 5 Dec 2026/);
  assert.match(t, /Open Riyeser Central .* riyeser\.com\/link .* Sign in .* type the code/);
  assert.match(t, /never asks for a password/);
  // 5 Dec 2026 (owner): every code asks first, a join code too: the words say so, and never "nothing to approve"
  assert.match(t, /That sends you a request to join: approve it under Join requests/); assert.match(t, /Declining the request cancels the code/);
  assert.doesNotMatch(t, /nothing to approve|straight away/i);
});

test('Join codes: who each is for, waiting ones can be copied or cancelled, used ones say who used them', () => {
  const m = CC.sample(); const html = CC.render(m, owner, { sec: 'people', tab: 'codes' });
  const rows = html.split('<tr>').slice(2);
  assert.match(rows[0], /Ana Kioa/); assert.match(rows[0], /data-cc-act="code-cancel"/); assert.match(rows[0], /Waiting/);
  assert.match(rows[1], /Used by Mele Tupou/); assert.ok(!/code-cancel|data-cc-act="copy"/.test(rows[1]), 'a used code has nothing to press');
  assert.match(text(CC.render({ ...m, invites: [] }, owner, { sec: 'people', tab: 'codes' })), /No invitations or codes yet/);
});

test('a person\'s page: programs and what they can do, joined with which code; the owner and (for admins) other admins can\'t be changed', () => {
  const m = CC.sample();
  const mele = CC.render(m, owner, { sec: 'people', person: 'u-mele' });
  assert.match(text(mele), /joined with code JOIN-M3LE-7TQ2/);
  assert.match(mele, /value="some" checked/); assert.match(mele, /name="prog" value="pos" checked/); assert.ok(!/name="prog" value="payroll" checked/.test(mele));
  assert.match(mele, /Save programs and access/);
  assert.match(text(CC.render(m, owner, { sec: 'people', person: 'u-sam' })), /The owner can open every program and do everything in it/);
  assert.ok(!/data-cc-form="access"/.test(CC.render(m, admin, { sec: 'people', person: 'u-alex' })), 'an admin can\'t change another admin');
  assert.match(text(CC.render({ ...m, access: { ...m.access, 'u-priya': { programs: null, levels: null } } }, owner, { sec: 'people', person: 'u-priya' })), /Not set here yet/);
});

test('starting points: the same as the programs\' own (perms.py), and a grid that matches one says so', () => {
  const by = Object.fromEntries(CC.PRESETS.map((p) => [p[0], p[2]]));
  assert.deepStrictEqual(by.cashier, { sales: 2, purchases: 0, banking: 0, stock: 0, bookings: 0, kitchen: 0, payroll: 0, expenses: 0, accounts: 0, setup: 0 });
  assert.strictEqual(by.manager.payroll, 0); assert.strictEqual(by.bookkeeper.setup, 2); assert.strictEqual(by.readonly.payroll, 0);
  assert.strictEqual(CC.presetOf(by.supervisor), 'supervisor'); assert.strictEqual(CC.presetOf({ ...by.supervisor, payroll: 3 }), '');
  for (const j of CC.JOBS) assert.ok(CC.JOB_PRESET[j[0]], `${j[0]} has a starting point`);
});

test('Central sends only what Riyeser knows: programs from the list, levels 0 to 3 for known areas, a real extension', async () => {
  const { a, f } = await unlocked(); f.calls.length = 0;
  const r = await a.act('personInvite', { name: '  Kim Cashier ', job: 'boss', admin: true, branches: ['nope', U(3)], programs: ['pos', 'hacked', 'pos', 'link'], levels: { sales: '2', setup: 9, nope: 3 }, ext: '105', ws: 'other' });
  assert.strictEqual(r.code, 'JOIN-AAAA-BBBB');
  assert.deepStrictEqual(f.calls[0], ['rpc', 'person_invite_create', { ws: WS, display_name: 'Kim Cashier', job_role: 'staff', make_admin: true, branch_ids: [U(3)], programs: ['pos', 'link'], levels: { sales: 2, setup: 3 }, extension: 105 }]);
  await a.act('personInvite', { name: 'Lee', programs: null, levels: null, ext: '' });
  assert.deepStrictEqual([f.calls[1][2].programs, f.calls[1][2].levels, f.calls[1][2].extension], [null, null, null], 'every program; each program decides; no phone');
  await assert.rejects(a.act('personInvite', { name: ' ' }), /Type their name/);
  await assert.rejects(a.act('personInvite', { name: 'X', ext: '5' }), /2 to 4 numbers/);
  await a.act('personInviteCancel', { id: U(50) }); assert.deepStrictEqual(f.calls.at(-1), ['rpc', 'person_invite_cancel', { invite: U(50) }]);
  await a.act('setPersonAccess', { id: U(2), programs: ['invoices'], levels: { sales: 3 } });
  assert.deepStrictEqual(f.calls.at(-1), ['rpc', 'set_person_access', { ws: WS, person: U(2), programs: ['invoices'], levels: { sales: 3 } }]);
  await assert.rejects(a.act('setPersonAccess', { programs: [] }), /person/);
});

test('what comes back: codes waiting, used, cancelled or run out; each person\'s programs and the code they joined with', () => {
  const now = Date.UTC(2026, 10, 29);
  const b = shapeBusiness({ people: [{ user_id: U(2), display_name: 'Kim' }],
    access: [{ user_id: U(2), programs: ['pos'], levels: { sales: 2 }, joined_with: 'JOIN-AAAA-BBBB' }],
    invites: [{ id: 'a', code: 'JOIN-1', display_name: 'A', expires_at: '2026-12-01T00:00:00Z' }, { id: 'b', code: 'JOIN-2', display_name: 'B', expires_at: '2026-12-01T00:00:00Z', used_at: '2026-11-28T00:00:00Z', used_by: U(2) },
      { id: 'c', code: 'JOIN-3', display_name: 'C', expires_at: '2026-12-01T00:00:00Z', cancelled_at: '2026-11-28T00:00:00Z' }, { id: 'd', code: 'JOIN-4', display_name: 'D', expires_at: '2026-11-20T00:00:00Z' }] }, { now });
  assert.deepStrictEqual(b.invites.map((c) => c.open), [true, false, false, false]);
  assert.deepStrictEqual(b.access[U(2)], { programs: ['pos'], levels: { sales: 2 }, joinedWith: 'JOIN-AAAA-BBBB' });
  const old = shapeBusiness({ people: [] }, { now }); assert.strictEqual(old.access, null); assert.strictEqual(old.invites, null);
});

test('demo mode: Add a person makes a made-up code in memory, and cancelling it works', async () => {
  const a = new AdminLock({ readCompany: () => null, isDemo: () => true, deviceId: () => null, openExternal: async () => {} });
  a.admin = { demo: true }; a.lockedAt = null; a.require = () => a.admin; a.state = () => ({ open: true }); a.touch = () => {};
  const r = await a.act('personInvite', { name: 'Test Person', job: 'sales', programs: ['pos'] });
  assert.match(r.code, /^JOIN-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  const d = a.demoData; assert.strictEqual(d.invites[0].name, 'Test Person'); assert.ok(d.invites[0].open);
  await a.act('personInviteCancel', { id: d.invites[0].id }); assert.ok(!d.invites[0].open);
  await assert.rejects(a.act('setPersonAccess', { id: 'u-sam', programs: null }), /owner/);
});

test('joining with a person\'s code in Central: a request like any code (approved with what the code says); a bad code says so plainly', async () => {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'rj-'));
  const o = new online.Online({ store: { get: () => null, set() {}, update() {}, delete() {} }, appData, fetchFn: async () => ({}) });
  const asked = []; o.rpc = async (fn, args) => { asked.push([fn, args]); return args.code === 'JOIN-GOOD-CODE' ? { status: 'member', workspace_id: WS, company_name: 'Sample' } : { status: 'invalid', message: 'That code isn’t working.' }; };
  o.finishJoin = async () => ({ name: 'Sample' });
  assert.deepStrictEqual(await o.requestJoin(' join-good-code ', 'Kim'), { status: 'approved', company: { name: 'Sample' } });
  assert.deepStrictEqual(asked[0], ['join_with_person_code', { code: 'JOIN-GOOD-CODE', your_name: 'Kim' }]);
  await assert.rejects(o.requestJoin('JOIN-BAD0-CODE', 'Kim'), /That code isn’t working/);
  await o.requestJoin('RIY-7K3M-Q2', 'Kim', 'hi').catch(() => null); assert.strictEqual(asked.at(-1)[0], 'request_join', 'a Company ID still asks to join');
  // since 5 Dec 2026 the database answers a join code with a request: Central waits for the approval, like any code
  o.rpc = async (fn, args) => { asked.push([fn, args]); return fn === 'request_join' && args.code === 'RIY-NOPE-00' ? { status: 'invalid', message: 'We couldn’t find a business with that code.' }
    : { status: 'pending', workspace_id: WS, company_name: 'Sample' }; };
  const stored = {}; o.store = { get: () => null, set() {}, delete() {}, update: (k, d, fn) => { stored[k] = fn(stored[k]); } };
  assert.deepStrictEqual(await o.requestJoin('JOIN-T8VA-2QHK', 'Kim'), { status: 'pending', company_name: 'Sample' });
  assert.strictEqual(stored['company-setup'].pendingJoin.workspace_id, WS, 'waiting for that business');
  await assert.rejects(o.requestJoin('RIY-NOPE-00', 'Kim'), /couldn’t find a business/, 'a wrong Company ID says so, not "waiting"');
});
test('the join screens say every code asks first (Central and riyeser.com/link)', () => {
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
  for (const [where, src] of [['Central', read('src', 'renderer', 'company.js')], ['website', read('..', 'website', 'team', 'team.js')]]) {
    assert.doesNotMatch(src, /gets you in straight away|nothing to approve/, `${where}: no "straight in" with a code`);
    assert.match(src, /an owner or admin approves you/, `${where}: says it's a request`);
  }
});
