// Convert to Sale from Riyeser Bookings, relayed by Central for POS and Invoices on this PC (handover BK-06 / BK-07):
// the programs' answers go up oldest first and are removed once taken; a refused answer moves to failed\ (never sent
// again); offline keeps them for next time; what's waiting comes down to bookings-handoff.json. Not linked: nothing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const on = require('../src/core/online');
const { Store } = require('../src/core/store');

const C1 = '11111111-aaaa-4bbb-8ccc-000000000001'; const C2 = '11111111-aaaa-4bbb-8ccc-000000000002';
function setup({ linked = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bkh-')); const rd = path.join(dir, 'Riyeser'); fs.mkdirSync(rd, { recursive: true });
  fs.writeFileSync(path.join(rd, 'company.json'), JSON.stringify(linked ? { name: 'Test Plumbing', mode: 'online', workspace_id: 'w1' } : { name: 'Solo', mode: 'local' }));
  const calls = []; let down = false; const refuse = new Set();
  const res = (status, body) => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });
  const fetchFn = async (url, opts = {}) => {
    if (url.startsWith(on.CONFIG_URL)) return res(200, 'x') && { ok: true, status: 200, text: async () => 'window.RIYESER_TEAM={supabaseUrl:"https://x.supabase.co",supabaseKey:"sb_publishable_k"};' };
    if (down) throw new Error('offline');
    const name = url.split('/rpc/')[1]; const body = JSON.parse(opts.body || '{}'); calls.push([name, body]);
    if (name === 'bk_conversion_report') return refuse.has(body.conversion) ? res(400, { message: 'That conversion was closed. Convert the booking again.', hint: 'invalid' }) : res(200, { id: body.conversion, state: body.what });
    if (name === 'bk_conversions_waiting') return res(200, body.destination === 'pos' ? [{ id: C1, description: 'Call-out', booking_ref: 'BK-1' }] : []);
    return res(404, {});
  };
  const o = new on.Online({ store: new Store(path.join(dir, 'data')), fetchFn, appData: dir });
  o.setSession({ access_token: 't', refresh_token: 'r', expires_in: 3600, user: { id: 'u1', email: 'a@b.c' } });
  const out = path.join(rd, 'bookings-handoff-out'); fs.mkdirSync(out, { recursive: true });
  const put = (name, body) => fs.writeFileSync(path.join(out, name), JSON.stringify(body));
  return { dir, rd, out, o, calls, put, setDown: (v) => { down = v; }, refuse };
}

test('answers go up oldest first, then what is waiting comes down', async () => {
  const t = setup();
  t.put('2-b.json', { id: C1, what: 'billed', ref: 'S-0099', pay: 'paid' }); t.put('1-a.json', { id: C1, what: 'draft', ref: 'Parked sale 4' });
  const r = await t.o.syncBookingHandoff(Date.parse('2026-11-30T10:00:00Z'));
  assert.deepStrictEqual(r, { sent: 2, refused: 0, waiting: 1 });
  assert.deepStrictEqual(t.calls.filter(([n]) => n === 'bk_conversion_report').map(([, b]) => [b.what, b.ref]), [['draft', 'Parked sale 4'], ['billed', 'S-0099']]);
  assert.deepStrictEqual(fs.readdirSync(t.out), []);
  const w = JSON.parse(fs.readFileSync(path.join(t.rd, 'bookings-handoff.json'), 'utf8'));
  assert.strictEqual(w.ws, 'w1'); assert.strictEqual(w.pos[0].id, C1); assert.deepStrictEqual(w.invoices, []); assert.strictEqual(w.at, '2026-11-30T10:00:00.000Z');
});

test('offline: answers are kept and sent next time', async () => {
  const t = setup(); t.put('1-a.json', { id: C1, what: 'draft', ref: 'Q-0007' }); t.setDown(true);
  const r = await t.o.syncBookingHandoff();
  assert.strictEqual(r.sent, 0); assert.deepStrictEqual(fs.readdirSync(t.out), ['1-a.json']);
  t.setDown(false); assert.strictEqual((await t.o.syncBookingHandoff()).sent, 1); assert.deepStrictEqual(fs.readdirSync(t.out), []);
});

test('a refused answer moves to failed with the reason and is not sent again', async () => {
  const t = setup(); t.refuse.add(C2);
  t.put('1-a.json', { id: C2, what: 'billed', ref: 'S-1' }); t.put('2-b.json', { id: 'not-a-uuid', what: 'billed' }); t.put('3-c.json', { id: C1, what: 'draft', ref: 'P-1' });
  const r = await t.o.syncBookingHandoff();
  assert.deepStrictEqual([r.sent, r.refused], [1, 2]);
  const failed = fs.readdirSync(path.join(t.out, 'failed')).sort(); assert.deepStrictEqual(failed, ['1-a.json', '2-b.json']);
  assert.match(JSON.parse(fs.readFileSync(path.join(t.out, 'failed', '1-a.json'), 'utf8')).error, /closed/);
  t.calls.length = 0; await t.o.syncBookingHandoff();
  assert.strictEqual(t.calls.filter(([n]) => n === 'bk_conversion_report').length, 0);
});

test('not linked: nothing is sent or written', async () => {
  const t = setup({ linked: false }); t.put('1-a.json', { id: C1, what: 'draft', ref: 'P-1' });
  assert.strictEqual(await t.o.syncBookingHandoff(), null);
  assert.strictEqual(t.calls.length, 0); assert.ok(!fs.existsSync(path.join(t.rd, 'bookings-handoff.json')));
});
