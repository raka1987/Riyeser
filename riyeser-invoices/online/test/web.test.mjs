// End to end: the PC and the web/phone app (web/cloud/backend.mjs) keep one business in step through the stand-in of
// Riyeser online. Needs PG_TEST (e.g. "-h /tmp/pg -p 5499 -U postgres"); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Company } from '../../server/store.mjs';
import { Online } from '../../server/sync.mjs';
import { recordRequest } from '../../shared/records.mjs';
import { CloudBackend } from '../../web/cloud/backend.mjs';
import { BrowserCompany } from '../../web/cloud/company.mjs';
import { standin } from './standin-server.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const PG = process.env.PG_TEST;
const DB = `inv_web_${process.pid}`;
const psql = (sql, db = DB) => execFileSync('psql', [...PG.split(' '), '-d', db, '-v', 'ON_ERROR_STOP=1', '-qtA', '-c', sql], { encoding: 'utf8' });
const file = (f) => execFileSync('psql', [...PG.split(' '), '-d', DB, '-v', 'ON_ERROR_STOP=1', '-q', '-f', f], { encoding: 'utf8' });
const A = '11111111-1111-1111-1111-111111111111'; const B = '22222222-2222-2222-2222-222222222222';
const WS = 'aaaaaaaa-0000-0000-0000-000000000001';

const memStorage = () => { const m = new Map(); return { read: (n) => m.get(n) ?? null, write: (n, v) => m.set(n, JSON.parse(JSON.stringify(v))) }; };
const memSnapshots = () => { const m = new Map(); return { m, load: async (ws) => m.get(ws) || null, save: async (ws, s) => { m.set(ws, s); }, clear: async () => m.clear() }; };

test('BrowserCompany keeps records like the company file', () => {
  const saved = [];
  const co = new BrowserCompany({}, { save: (s) => saved.push(s), newId: randomUUID });
  const c = co.insert('customers', { name: 'A' });
  assert.equal(co.list('customers').length, 1);
  co.update('customers', c.id, { ...c, name: 'B' });
  assert.equal(co.get('customers', c.id).name, 'B');
  assert.equal(co.dirtyRecords().length, 1);
  co.markSent(co.dirtyRecords());
  assert.equal(co.dirtyRecords().length, 0);
  assert.ok(co.trash('customers', c.id));
  assert.equal(co.list('customers').length, 0); assert.equal(co.list('customers', { trash: true }).length, 1);
  assert.throws(() => co.transaction(() => { co.insert('items', { name: 'x' }); throw new Error('stop'); }), /stop/);
  assert.equal(co.list('items').length, 0);    // rolled back
  co.setSettings({ lockDate: '2026-06-30' });
  assert.throws(() => recordRequest(co, { method: 'POST', head: 'documents', body: { type: 'invoice', date: '2026-06-01' } }), /closed up to 2026-06-30/);
  const again = new BrowserCompany(co.snapshot(), {});
  assert.equal(again.list('customers', { trash: true })[0].name, 'B');
});

test('the PC and the web app in step through Riyeser online', { skip: !PG && 'set PG_TEST to run' }, async (t) => {
  psql(`create database ${DB}`, 'postgres');
  const dir = mkdtempSync(join(tmpdir(), 'pc-'));
  const { server } = standin({ pg: PG, db: DB, users: [{ id: A, email: 'owner@arknet.com.au', password: 'pw' }, { id: B, email: 'stranger@example.com', password: 'pw' }, { id: '33333333-3333-3333-3333-333333333333', email: 'solo@example.com', password: 'pw' }, { id: '44444444-4444-4444-4444-444444444444', email: 'helper@example.com', password: 'pw' }] });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const online = { url: `http://127.0.0.1:${server.address().port}`, key: 'test' };
  try {
    file(join(HERE, 'supabase-standin.sql')); file(join(HERE, '..', 'invoices-online.sql'));
    psql(`insert into auth.users values ('${A}','owner@arknet.com.au'), ('${B}','stranger@example.com'); insert into workspaces (id, name) values ('${WS}','Arknet'); insert into members values ('${WS}','${A}','Owner','owner');`);
    const pc = { co: new Company(join(dir, 'a.riyeser')), on: new Online(dir, { online }) };
    await pc.on.signIn('owner@arknet.com.au', 'pw');
    pc.co.setSettings({ online: { on: true, workspaceId: WS, workspaceName: 'Arknet' }, country: 'AU', business: { name: 'Arknet' }, numbering: { invoice: { counter: 4 } } });
    const cust = pc.co.insert('customers', { name: 'Harbourside Cafe' });
    pc.co.insert('documents', { type: 'invoice', number: 'INV-0004', customerId: cust.id, date: '2026-12-01', lines: [] });
    await pc.on.syncCompany(pc.co);

    const snaps = memSnapshots();
    const web = new CloudBackend({ storage: memStorage(), snapshots: snaps, online, newId: randomUUID });

    await t.test('sign in on the phone and see the business', async () => {
      await assert.rejects(web.request('settings'), /Pick a business/);
      const r = await web.request('online/signin', { method: 'POST', body: { email: 'owner@arknet.com.au', password: 'pw' } });
      assert.equal(r.signedIn, true);
      const list = await web.request('online/businesses', { method: 'POST' });
      assert.deepEqual(list.map((b) => b.name), ['Arknet']);
      await web.openBusiness(list[0]);
      const s = await web.request('online/sync', { method: 'POST' });
      assert.equal(s.result.got, 2);
      assert.equal((await web.request('customers'))[0].name, 'Harbourside Cafe');
      assert.equal((await web.request('settings')).country, 'AU');
      assert.equal((await web.request('businesses')).list[0].name, 'Arknet');
    });

    await t.test('a quote made on the phone gets its own number and reaches the PC', async () => {
      const q = await web.request('documents', { method: 'POST', body: { type: 'quote', customerId: cust.id, date: '2026-12-09', lines: [{ name: 'Fit-out', qty: 1, price: 1200, taxRate: 10 }] } });
      assert.match(q.number, /^QU-\d{4}$/);
      const inv = await web.request('documents', { method: 'POST', body: { type: 'invoice', customerId: cust.id, date: '2026-12-09', lines: [] } });
      assert.ok(Number(inv.number.slice(4)) > 4, inv.number);       // after the PC's INV-0004
      await web.sync();
      await pc.on.syncCompany(pc.co);
      const onPc = pc.co.list('documents').map((d) => d.number).sort();
      assert.ok(onPc.includes(q.number) && onPc.includes(inv.number));
      // The PC's next invoice number never clashes with the phone's.
      const next = recordRequest(pc.co, { method: 'POST', head: 'documents', body: { type: 'invoice', date: '2026-12-09' } }, { takeNumber: (s) => pc.on.takeNumber(pc.co, s) });
      assert.notEqual(next.number, inv.number);
    });

    await t.test('the PC marks it paid; the phone sees it, and the copy is kept on the phone', async () => {
      const inv = pc.co.list('documents').find((d) => d.number === 'INV-0004');
      pc.co.insert('payments', { number: 'RCT-0001', date: '2026-12-09', amount: 0, allocations: [{ documentId: inv.id, amount: 0 }] });
      await pc.on.syncCompany(pc.co);
      await web.sync();
      assert.equal((await web.request('payments')).length, 1);
      await web.co.flush();
      assert.ok(snaps.m.get(WS).records);
    });

    await t.test('someone outside the business sees nothing', async () => {
      const other = new CloudBackend({ storage: memStorage(), snapshots: memSnapshots(), online, newId: randomUUID });
      await other.request('online/signin', { method: 'POST', body: { email: 'stranger@example.com', password: 'pw' } });
      assert.deepEqual(await other.request('online/businesses', { method: 'POST' }), []);
      await other.openBusiness({ id: WS, name: 'Arknet' });
      const r = await other.sync();
      assert.match(r.error, /belongs to this business/);
      assert.equal((await other.request('customers')).length, 0);
    });

    await t.test('online only: make a business, invite staff; staff can quote but not change settings', async () => {
      psql(`insert into auth.users values ('33333333-3333-3333-3333-333333333333','solo@example.com'), ('44444444-4444-4444-4444-444444444444','helper@example.com')`);
      const solo = new CloudBackend({ storage: memStorage(), snapshots: memSnapshots(), online, newId: randomUUID });
      await solo.request('online/signin', { method: 'POST', body: { email: 'solo@example.com', password: 'pw' } });
      assert.deepEqual(await solo.request('online/businesses', { method: 'POST' }), []);
      const b = await solo.request('online/create', { method: 'POST', body: { name: 'Solo Plumbing', yourName: 'Sam' } });
      await solo.openBusiness(b); await solo.sync();
      const st = await solo.request('online');
      assert.equal(st.me.role, 'owner'); assert.equal(st.pcLink, false); assert.equal(st.noPcYet, false);
      await solo.request('settings', { method: 'PUT', body: { country: 'FJ' } });
      await solo.request('online/team', { method: 'POST', body: { call: 'inv_invite', args: { email: 'helper@example.com', name: 'Hana', role: 'staff' } } });
      await solo.sync();
      const help = new CloudBackend({ storage: memStorage(), snapshots: memSnapshots(), online, newId: randomUUID });
      await help.request('online/signin', { method: 'POST', body: { email: 'helper@example.com', password: 'pw' } });
      const inv = await help.request('online/businesses', { method: 'POST' });
      assert.deepEqual(inv.map((x) => [x.name, x.role, x.pending]), [['Solo Plumbing', 'staff', true]]);
      await help.request('online/accept', { method: 'POST', body: { ws: inv[0].id } });
      await help.openBusiness(inv[0]); await help.sync();
      assert.equal((await help.request('online')).me.role, 'staff');
      assert.equal((await help.request('settings')).country, 'FJ');
      const q = await help.request('documents', { method: 'POST', body: { type: 'quote', date: '2026-12-09', lines: [] } });
      assert.equal(q.changedBy, 'Hana');
      await assert.rejects(help.request('settings', { method: 'PUT', body: { country: 'AU' } }), /Staff you can't change settings/);
      await assert.rejects(help.request('expenses', { method: 'POST', body: { date: '2026-12-09' } }), /Staff you can't change this/);
      await help.sync(); await solo.sync();
      assert.equal((await solo.request('documents')).find((d) => d.id === q.id).number, q.number);
    });

    await t.test('signing out removes the copy from the phone', async () => {
      await web.request('online/signout', { method: 'POST' });
      assert.equal(web.online.signedIn(), false);
      assert.equal(snaps.m.size, 0);
    });
  } finally {
    server.close(); rmSync(dir, { recursive: true, force: true });
    psql(`drop database ${DB} with (force)`, 'postgres');
  }
});
