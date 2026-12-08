// Tests invoices-online.sql on a real PostgreSQL with Supabase stand-ins.
// Needs PG_TEST (e.g. "-h /tmp/pg -p 5499 -U postgres"); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const PG = process.env.PG_TEST;
const DB = `inv_test_${process.pid}`;
const psql = (sql, db = DB) => execFileSync('psql', [...PG.split(' '), '-d', db, '-v', 'ON_ERROR_STOP=1', '-qtA', '-c', sql], { encoding: 'utf8' }).trim();
const file = (f, db = DB) => execFileSync('psql', [...PG.split(' '), '-d', db, '-v', 'ON_ERROR_STOP=1', '-q', '-f', f], { encoding: 'utf8' });
const A = '11111111-1111-1111-1111-111111111111'; const B = '22222222-2222-2222-2222-222222222222'; const STRANGER = '33333333-3333-3333-3333-333333333333';
const WS = 'aaaaaaaa-0000-0000-0000-000000000001';
// Run a call as a signed-in person, as Supabase's API does (role authenticated, claims set).
const as = (uid, sql) => psql(`begin; set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true); ${sql}; commit;`);
const call = (uid, sql) => JSON.parse(as(uid, `select ${sql}`).split('\n').filter(Boolean).pop());

test('online invoices database', { skip: !PG && 'set PG_TEST to run' }, async (t) => {
  psql(`create database ${DB}`, 'postgres');
  try {
    file(join(HERE, 'supabase-standin.sql'));
    file(join(HERE, '..', 'invoices-online.sql'));
    file(join(HERE, '..', 'invoices-online.sql'));   // running it twice is safe
    psql(`insert into auth.users values ('${A}','a@x.com'),('${B}','b@x.com'),('${STRANGER}','s@x.com');
          insert into workspaces (id, name) values ('${WS}', 'Arknet');
          insert into members values ('${WS}','${A}','Owner','owner'),('${WS}','${B}','Staff','member');`);

    await t.test('a member sees the business; a stranger cannot read or write', () => {
      assert.deepEqual(call(A, 'inv_my_businesses()').map((b) => b.name), ['Arknet']);
      assert.deepEqual(call(STRANGER, 'inv_my_businesses()'), []);
      assert.throws(() => as(STRANGER, `select inv_pull('${WS}', 0)`), /belongs to this business/);
      assert.throws(() => as(STRANGER, `select inv_push('${WS}', 'x', '[]')`), /belongs to this business/);
      assert.throws(() => as(A, `select * from inv_records`), /permission denied/);
    });

    await t.test('users: the Link owner becomes the Invoices owner; others are invited, within the plan', () => {
      // B is in the Link workspace but not an Invoices user: nothing until invited.
      assert.deepEqual(call(B, 'inv_my_businesses()'), []);
      assert.throws(() => as(B, `select inv_pull('${WS}', 0)`), /belongs to this business/);
      const team = call(A, `inv_team('${WS}')`);
      assert.equal(team.me.role, 'owner');
      assert.deepEqual([team.plan.plan, team.plan.limit, team.plan.used, Number(team.plan.monthly_usd)], ['team', 5, 1, 20]);
      assert.throws(() => as(B, `select inv_invite('${WS}', 'b@x.com', 'Bea', 'owner')`), /belongs to this business/);
      call(A, `inv_invite('${WS}', 'B@X.COM', 'Bea', 'staff')`);
      assert.deepEqual(call(B, 'inv_my_businesses()').map((b) => [b.name, b.role, b.pending]), [['Arknet', 'staff', true]]);
      assert.throws(() => as(STRANGER, `select inv_accept_invite('${WS}')`), /no invitation/);
      assert.equal(call(B, `inv_accept_invite('${WS}')`).role, 'staff');
      assert.deepEqual(call(B, 'inv_my_businesses()').map((b) => [b.role, b.pending]), [['staff', false]]);
      // Staff can't manage users or the plan.
      assert.throws(() => as(B, `select inv_set_plan('${WS}', 'team', 1)`), /role in this business \(staff\)/);
      // Individual = 1 user: with two, it can't change to Individual.
      assert.throws(() => as(A, `select inv_set_plan('${WS}', 'individual', 0)`), /more users than the plan has \(1\)/);
      // Team: 5 users; a 6th needs an extra user (US$5).
      for (const e of ['c@x.com', 'd@x.com', 'e@x.com']) call(A, `inv_invite('${WS}', '${e}', '', 'staff')`);
      assert.throws(() => as(A, `select inv_invite('${WS}', 'f@x.com', '', 'staff')`), /US\$5\/month/);
      call(A, `inv_invite('${WS}', 'acc@x.com', 'Accountant', 'accountant')`);   // free, not counted
      const more = call(A, `inv_set_plan('${WS}', 'team', 1)`);
      assert.deepEqual([more.plan.limit, Number(more.plan.monthly_usd)], [6, 25]);
      call(A, `inv_invite('${WS}', 'f@x.com', '', 'staff')`);
      assert.equal(call(A, `inv_team('${WS}')`).plan.used, 6);
      for (const e of ['c@x.com', 'd@x.com', 'e@x.com', 'f@x.com']) call(A, `inv_cancel_invite('${WS}', '${e}')`);
      assert.equal(psql(`select count(*) from inv_plan_log`).trim().split('\n').pop(), '1');
      // The last owner can't be removed or demoted.
      assert.throws(() => as(A, `select inv_set_user('${WS}', '${A}', 'manager')`), /at least one owner/);
      call(A, `inv_set_user('${WS}', '${B}', 'manager', 'Bea')`);
    });

    let pcRev = 0;
    await t.test('roles: staff change only clients, invoices and payments; accountants nothing', () => {
      call(A, `inv_set_user('${WS}', '${B}', 'staff')`);
      const r = call(B, `inv_push('${WS}', 'phone', '[{"kind":"documents","id":"d9","data":{"type":"quote"},"changed_at":"2026-12-09T01:00:00Z","base":0},{"kind":"expenses","id":"e9","data":{},"changed_at":"2026-12-09T01:00:00Z","base":0}]', '[{"key":"lockDate","value":"2027-01-01","changed_at":"2026-12-09T01:00:00Z"},{"key":"numbering","value":{},"changed_at":"2026-12-09T01:00:00Z"}]')`);
      assert.equal(r.applied, 1);
      assert.deepEqual(r.refused, [{ kind: 'expenses', id: 'e9' }, { key: 'lockDate' }]);
      call(A, `inv_set_user('${WS}', '${B}', 'accountant')`);
      assert.throws(() => as(B, `select inv_reserve_numbers('${WS}', 'invoice', 5, 1)`), /accountant/);
      assert.equal(call(B, `inv_push('${WS}', 'phone', '[{"kind":"customers","id":"c9","data":{},"changed_at":"2026-12-09T01:00:00Z","base":0}]')`).applied, 0);
      as(A, `select inv_push('${WS}', 'pc', '[{"kind":"documents","id":"d9","data":{},"changed_at":"2026-12-09T01:00:01Z","deleted_at":"2026-12-09T01:00:01Z","base":0}]')`);
      as('00000000-0000-0000-0000-000000000000', 'select 1');
      psql(`delete from inv_records where workspace_id = '${WS}'; delete from inv_settings where workspace_id = '${WS}';`);
      call(A, `inv_set_user('${WS}', '${B}', 'manager')`);
    });

    await t.test('the PC pushes; the phone pulls the same', () => {
      const r = call(A, `inv_push('${WS}', 'pc', '[{"kind":"customers","id":"c1","data":{"name":"Harbourside Cafe"},"changed_at":"2026-12-09T01:00:00Z","base":0}]', '[{"key":"country","value":"AU","changed_at":"2026-12-09T01:00:00Z"}]')`);
      assert.equal(r.applied, 1);
      const p = call(B, `inv_pull('${WS}', 0)`);
      assert.deepEqual(p.records.map((x) => [x.kind, x.id, x.data.name]), [['customers', 'c1', 'Harbourside Cafe']]);
      assert.deepEqual(p.settings.map((x) => [x.key, x.value]), [['country', 'AU']]);
      pcRev = p.rev;
      assert.deepEqual(call(B, `inv_pull('${WS}', ${pcRev})`).records, []);
    });

    await t.test('changed in two places: the later change wins, the other is kept', () => {
      const base = call(A, `inv_pull('${WS}', 0)`).records[0].rev;
      // The phone changes it first (10:00), then the PC (who hasn't seen that) changes it at 09:00 by its clock.
      call(B, `inv_push('${WS}', 'phone', '[{"kind":"customers","id":"c1","data":{"name":"Harbourside Café"},"changed_at":"2026-12-09T10:00:00Z","base":${base}}]')`);
      const r = call(A, `inv_push('${WS}', 'pc', '[{"kind":"customers","id":"c1","data":{"name":"Harbourside (old)"},"changed_at":"2026-12-09T09:00:00Z","base":${base}}]')`);
      assert.deepEqual(r.conflicts, [{ kind: 'customers', id: 'c1', kept: 'yours' }]);
      assert.equal(call(A, `inv_pull('${WS}', 0)`).records[0].data.name, 'Harbourside Café');
      assert.equal(as(A, `select data->>'name' from inv_kept`).split('\n').filter(Boolean).pop(), 'Harbourside (old)');
      // A later change made where the other wasn't seen wins, and the earlier one is kept.
      const r2 = call(A, `inv_push('${WS}', 'pc', '[{"kind":"customers","id":"c1","data":{"name":"Harbourside Cafe Pty Ltd"},"changed_at":"2026-12-09T11:00:00Z","base":${base}}]')`);
      assert.deepEqual(r2.conflicts, [{ kind: 'customers', id: 'c1', kept: 'theirs' }]);
      assert.equal(call(B, `inv_pull('${WS}', 0)`).records[0].data.name, 'Harbourside Cafe Pty Ltd');
    });

    await t.test('trash travels too', () => {
      const rev = call(A, `inv_pull('${WS}', 0)`).records[0].rev;
      call(A, `inv_push('${WS}', 'pc', '[{"kind":"customers","id":"c1","data":{"name":"x"},"changed_at":"2026-12-09T12:00:00Z","deleted_at":"2026-12-09T12:00:00Z","base":${rev}}]')`);
      assert.ok(call(B, `inv_pull('${WS}', 0)`).records[0].deleted_at);
    });

    await t.test('number blocks never overlap and carry on from the PC', () => {
      const pc = call(A, `inv_reserve_numbers('${WS}', 'invoice', 20, 63)`);
      const phone = call(B, `inv_reserve_numbers('${WS}', 'invoice', 20, 1)`);
      assert.deepEqual([pc, phone], [{ from: 63, to: 82 }, { from: 83, to: 102 }]);
    });

    await t.test('paging: more than max_items comes in parts', () => {
      const many = Array.from({ length: 30 }, (_, i) => ({ kind: 'items', id: `i${i}`, data: { name: `Item ${i}` }, changed_at: '2026-12-09T13:00:00Z', base: 0 }));
      call(A, `inv_push('${WS}', 'pc', '${JSON.stringify(many)}')`);
      let since = 0; let got = 0; let rounds = 0;
      for (;;) { const p = call(B, `inv_pull('${WS}', ${since}, 10)`); got += p.records.length; since = p.rev; rounds += 1; if (!p.more) break; }
      assert.equal(got, 31); assert.ok(rounds >= 4);
    });
  } finally {
    psql(`drop database ${DB}`, 'postgres');
  }
});
