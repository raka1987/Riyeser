// Linked to Riyeser (the owner): Central keeps the business's people in %APPDATA%\Riyeser\people.json for every program's
// page. Names, roles, jobs and when they joined only; refreshed with the licence; a program can open Central at Your account.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const online = require('../src/core/online');

test('people.json: names, roles, jobs and joined dates of this business, nothing else', async () => {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-'));
  const o = new online.Online({ store: { get: () => null, set() {}, delete() {} }, appData, fetchFn: async () => ({}) });
  const asked = [];
  o.call = async (p) => { asked.push(p); return [
    { display_name: 'Demo Owner', role: 'owner', job_role: 'manager', joined_at: '2026-11-02T00:00:00Z', email: 'never@example.com' },
    { display_name: 'Sam Cashier', role: 'weird', job_role: 'cashier', joined_at: '2026-11-20T00:00:00Z' }]; };
  const people = await o.refreshPeople('w1', Date.UTC(2026, 10, 29));
  assert.match(asked[0], /^\/rest\/v1\/members\?select=user_id,display_name,role,job_role,joined_at,programs,levels,joined_with&workspace_id=eq\.w1/);
  const f = JSON.parse(fs.readFileSync(path.join(appData, 'Riyeser', 'people.json'), 'utf8'));
  assert.strictEqual(f.ws, 'w1'); assert.strictEqual(f.people.length, 2); assert.deepStrictEqual(people, f.people);
  assert.deepStrictEqual(f.people[1], { id: '', name: 'Sam Cashier', role: 'member', job: 'cashier', joined: '2026-11-20T00:00:00Z' }, 'an older server: no programs or access');
  assert.ok(!JSON.stringify(f).includes('example.com'), 'no emails');
});

test('people.json: each person\'s programs and access, once the server has them, with only levels Riyeser knows', async () => {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-'));
  const o = new online.Online({ store: { get: () => null, set() {}, delete() {} }, appData, fetchFn: async () => ({}) });
  o.call = async () => [{ user_id: 'u1', display_name: 'Kim', role: 'member', job_role: 'sales', joined_at: '2026-11-20T00:00:00Z', programs: ['pos', 'invoices'], levels: { sales: 2, setup: 9, hacked: 3, stock: 1 }, joined_with: 'JOIN-AAAA-BBBB' },
    { user_id: 'u2', display_name: 'Lee', role: 'admin', job_role: 'manager', joined_at: null, programs: null, levels: null }];
  const people = await o.refreshPeople('w1');
  assert.deepStrictEqual(people[0], { id: 'u1', name: 'Kim', role: 'member', job: 'sales', joined: '2026-11-20T00:00:00Z', programs: ['pos', 'invoices'], levels: { sales: 2, stock: 1 }, code: 'JOIN-AAAA-BBBB' });
  assert.deepStrictEqual([people[1].programs, people[1].levels], [null, null], 'null: every program, each program decides');
  assert.strictEqual(people[1].code, '', 'the code they joined with only: it was used, so it can\'t be used again');
  // an older server refuses the new columns: it asks again without them
  const asked = []; o.call = async (p) => { asked.push(p); if (p.includes('programs')) throw new Error('column members.programs does not exist'); return [{ user_id: 'u1', display_name: 'Kim', role: 'member' }]; };
  assert.strictEqual((await o.refreshPeople('w1')).length, 1); assert.strictEqual(asked.length, 2);
});

test('a program can open Central at Your account (--open=company), at start or while it runs', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'central-main.js'), 'utf8');
  assert.match(main, /--open=/); assert.match(main, /second-instance', \(_e, argv\)/); assert.match(main, /'central:open'/);
  const r = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'central.js'), 'utf8');
  assert.match(r, /bridge\.on\('central:open', \(v\) => \{ if \(v === 'company'\) setView\('company'\);/);   // (and admin:<section>: link-chat-manage-in-central.test.js)
});
