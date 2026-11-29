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
  assert.match(asked[0], /^\/rest\/v1\/members\?select=display_name,role,job_role,joined_at&workspace_id=eq\.w1/);
  const f = JSON.parse(fs.readFileSync(path.join(appData, 'Riyeser', 'people.json'), 'utf8'));
  assert.strictEqual(f.ws, 'w1'); assert.strictEqual(f.people.length, 2); assert.deepStrictEqual(people, f.people);
  assert.deepStrictEqual(f.people[1], { name: 'Sam Cashier', role: 'member', job: 'cashier', joined: '2026-11-20T00:00:00Z' });
  assert.ok(!JSON.stringify(f).includes('example.com'), 'no emails');
});

test('a program can open Central at Your account (--open=company), at start or while it runs', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'central-main.js'), 'utf8');
  assert.match(main, /--open=/); assert.match(main, /second-instance', \(_e, argv\)/); assert.match(main, /'central:open'/);
  const r = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'central.js'), 'utf8');
  assert.match(r, /bridge\.on\('central:open', \(v\) => \{ if \(v === 'company'\) setView\('company'\); \}\)/);
});
