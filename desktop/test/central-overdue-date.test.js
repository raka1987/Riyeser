// Riyeser Central's home screen marks invoices and bills "overdue" with the PC's own date, as Riyeser Accounting does.
// It used the UTC date, so in Australia from midnight until about 10–11 am an invoice due yesterday wasn't overdue yet.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { localDay, pendingPayments } = require('../src/central/sources');

// 8:30 am on 7 December in Adelaide is 10 pm on 6 December UTC.
const AT = '2026-12-06T22:00:00Z';
function inAdelaide(fn) {
  const RealDate = global.Date, tz = process.env.TZ;
  global.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [AT])); } };
  process.env.TZ = 'Australia/Adelaide';
  const done = () => { global.Date = RealDate; if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; };
  try { const r = fn(); return r && r.then ? r.finally(done) : (done(), r); } catch (e) { done(); throw e; }
}

test('Central: today is the PC\'s date, not the UTC date (Adelaide, 8:30 am)', () => {
  inAdelaide(() => {
    assert.equal(localDay(), '2026-12-07');
    assert.equal(localDay(new Date(AT)), '2026-12-07');
  });
});

let sqlJs = null; try { sqlJs = require('sql.js/dist/sql-wasm.js'); } catch { /* not installed: CI runs it */ }
test('Central: an invoice due yesterday is overdue first thing in the morning in Australia', { skip: !sqlJs && 'sql.js not installed' }, async () => {
  const SQL = await sqlJs({ locateFile: () => require.resolve('sql.js/dist/sql-wasm.wasm') });
  const db = new SQL.Database();
  db.run(`CREATE TABLE company (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE contacts (id INTEGER PRIMARY KEY, kind TEXT, name TEXT);
    CREATE TABLE documents (id INTEGER PRIMARY KEY, side TEXT, status TEXT, number TEXT, contact_id INTEGER, date TEXT, due_date TEXT, total INTEGER, amount_paid INTEGER);
    INSERT INTO contacts VALUES (1, 'customer', 'Bayside Cafe'), (2, 'supplier', 'CityPower');
    INSERT INTO documents VALUES (1, 'sale', 'open', 'INV1', 1, '2026-11-06', '2026-12-06', 22000, 0),
      (2, 'purchase', 'open', 'PO1', 2, '2026-11-07', '2026-12-07', 48400, 0);`);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acct-')), 'company.db');
  fs.writeFileSync(file, Buffer.from(db.export()));
  const r = await inAdelaide(() => pendingPayments(file));
  assert.equal(r.receivables[0].overdue, true);   // due 6 Dec, it's 7 Dec
  assert.equal(r.payables[0].overdue, false);     // due today: not overdue yet
  assert.deepEqual(r.totals, { owedToYou: 220, overdueToYou: 220, youOwe: 484, overdueYouOwe: 0 });
});
