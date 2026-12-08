// End to end: two PCs keep one business in step through the stand-in of Riyeser online.
// Needs PG_TEST (e.g. "-h /tmp/pg -p 5499 -U postgres"); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Company } from '../../server/store.mjs';
import { Online } from '../../server/sync.mjs';
import { standin } from './standin-server.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const PG = process.env.PG_TEST;
const DB = `inv_sync_${process.pid}`;
const psql = (sql, db = DB) => execFileSync('psql', [...PG.split(' '), '-d', db, '-v', 'ON_ERROR_STOP=1', '-qtA', '-c', sql], { encoding: 'utf8' });
const file = (f) => execFileSync('psql', [...PG.split(' '), '-d', DB, '-v', 'ON_ERROR_STOP=1', '-q', '-f', f], { encoding: 'utf8' });
const A = '11111111-1111-1111-1111-111111111111'; const WS = 'aaaaaaaa-0000-0000-0000-000000000001';

test('two PCs in step through Riyeser online', { skip: !PG && 'set PG_TEST to run' }, async (t) => {
  psql(`create database ${DB}`, 'postgres');
  const dirs = [mkdtempSync(join(tmpdir(), 'pc1-')), mkdtempSync(join(tmpdir(), 'pc2-'))];
  const { server } = standin({ pg: PG, db: DB, users: [{ id: A, email: 'owner@arknet.com.au', password: 'pw', totp: true }] });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const online = { url: `http://127.0.0.1:${server.address().port}`, key: 'test' };
  try {
    file(join(HERE, 'supabase-standin.sql')); file(join(HERE, '..', 'invoices-online.sql'));
    psql(`insert into auth.users values ('${A}','owner@arknet.com.au'); insert into workspaces (id, name) values ('${WS}','Arknet'); insert into members values ('${WS}','${A}','Owner','owner');`);
    const pc1 = { co: new Company(join(dirs[0], 'a.riyeser')), on: new Online(dirs[0], { online }) };
    const pc2 = { co: new Company(join(dirs[1], 'b.riyeser')), on: new Online(dirs[1], { online }) };

    await t.test('sign in with a two-step code and find the business', async () => {
      await assert.rejects(pc1.on.signIn('owner@arknet.com.au', 'wrong'), /Invalid login/);
      assert.deepEqual(await pc1.on.signIn('owner@arknet.com.au', 'pw'), { needCode: true });
      await assert.rejects(pc1.on.verifyCode('000000'), /Invalid TOTP/);
      await pc1.on.verifyCode('123 456');
      assert.ok(pc1.on.signedIn());
      assert.deepEqual((await pc1.on.businesses()).map((b) => b.name), ['Arknet']);
      await pc2.on.signIn('owner@arknet.com.au', 'pw'); await pc2.on.verifyCode('123456');
      for (const pc of [pc1, pc2]) pc.co.setSettings({ online: { on: true, workspaceId: WS, workspaceName: 'Arknet' } });
    });

    await t.test('what PC 1 makes shows up on PC 2, settings too (not the sign-in)', async () => {
      pc1.co.setSettings({ country: 'AU', business: { name: 'Arknet' }, numbering: { invoice: { counter: 1 } } });
      const c = pc1.co.insert('customers', { name: 'Harbourside Cafe' });
      pc1.co.insert('documents', { type: 'invoice', number: 'INV-0001', customerId: c.id, lines: [{ name: 'Labour', qty: 2, price: 95, taxRate: 10 }] });
      const r1 = await pc1.on.syncCompany(pc1.co);
      assert.equal(r1.sent, 2);
      const r2 = await pc2.on.syncCompany(pc2.co);
      assert.equal(r2.got, 2);
      assert.equal(pc2.co.list('customers')[0].name, 'Harbourside Cafe');
      assert.equal(pc2.co.list('documents')[0].number, 'INV-0001');
      assert.equal(pc2.co.getSettings().country, 'AU');
      assert.equal(pc2.co.getSettings().online.workspaceId, WS);
      assert.equal((await pc1.on.syncCompany(pc1.co)).sent, 0);      // nothing new
    });

    await t.test('an edit and a delete travel back', async () => {
      const c = pc2.co.list('customers')[0];
      pc2.co.update('customers', c.id, { ...c, phone: '0412 345 678' });
      const d = pc2.co.list('documents')[0]; pc2.co.trash('documents', d.id);
      await pc2.on.syncCompany(pc2.co); await pc1.on.syncCompany(pc1.co);
      assert.equal(pc1.co.list('customers')[0].phone, '0412 345 678');
      assert.equal(pc1.co.list('documents').length, 0);
      assert.equal(pc1.co.list('documents', { trash: true }).length, 1);
    });

    await t.test('changed on both PCs before syncing: the later one wins and a notice is shown', async () => {
      const c1 = pc1.co.list('customers')[0]; const c2 = pc2.co.list('customers')[0];
      pc1.co.update('customers', c1.id, { ...c1, email: 'old@harbourside.com.au' });
      await new Promise((r) => setTimeout(r, 20));
      pc2.co.update('customers', c2.id, { ...c2, email: 'mia@harbourside.com.au' });
      await pc2.on.syncCompany(pc2.co);
      const r = await pc1.on.syncCompany(pc1.co);
      assert.equal(r.conflicts, 1);
      assert.equal(pc1.co.list('customers')[0].email, 'mia@harbourside.com.au');
      assert.equal(pc1.co.syncGet('notices')[0].kept, 'yours');
    });

    await t.test('number blocks: the two PCs never hand out the same number', async () => {
      const a = []; const b = [];
      for (let i = 0; i < 5; i++) { a.push(pc1.on.takeNumber(pc1.co, 'invoice')); b.push(pc2.on.takeNumber(pc2.co, 'invoice')); }
      assert.ok(a.every((n) => n !== null) && b.every((n) => n !== null));
      assert.equal(new Set([...a, ...b]).size, 10);
      assert.ok(Math.min(...a, ...b) >= 2, 'carries on after INV-0001');
    });
  } finally {
    server.close();
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
    psql(`drop database ${DB}`, 'postgres');
  }
});
