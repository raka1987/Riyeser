import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueRuns, nextAfter } from '../shared/recurring.mjs';
import { accountLedger } from '../shared/cashbook.mjs';

test('recurring: what is due, and the next date', () => {
  assert.equal(nextAfter('2026-01-31', 'monthly'), '2026-02-28');
  assert.deepEqual(dueRuns({ active: true, nextDate: '2026-10-01', frequency: 'monthly' }, '2026-12-09'), { dates: ['2026-10-01', '2026-11-01', '2026-12-01'], next: '2027-01-01' });
  assert.deepEqual(dueRuns({ active: true, nextDate: '2026-12-01', frequency: 'weekly', endDate: '2026-12-08' }, '2026-12-31').dates, ['2026-12-01', '2026-12-08']);
  assert.deepEqual(dueRuns({ active: false, nextDate: '2026-10-01', frequency: 'monthly' }, '2026-12-09').dates, []);
});
test('cash book: running balance from every source', () => {
  const acct = { id: 'bank', opening: 1000 };
  const l = accountLedger(acct, {
    payments: [{ accountId: 'bank', date: '2026-12-02', amount: 500, number: 'RCT-0001', customerName: 'Ellis' }],
    expenses: [{ paidFrom: 'bank', date: '2026-12-03', amount: 110, description: 'Fuel' }],
    purchases: [{ supplierName: 'Reece', payments: [{ accountId: 'bank', date: '2026-12-04', amount: 200 }] }],
    moves: [{ accountId: 'cash', toAccountId: 'bank', kind: 'transfer', date: '2026-12-01', amount: 300 }],
  });
  assert.deepEqual(l.rows.map((r) => r.balance), [1300, 1800, 1690, 1490]);
  assert.equal(l.balance, 1490);
});

import { stockLevels, lowStock, makeBarcode } from '../shared/stock.mjs';
test('stock on hand and low stock', () => {
  const items = [{ id: 'hws', trackStock: true, opening: 4, reorderAt: 2 }, { id: 'lab' }];
  const lv = stockLevels(items, {
    documents: [{ type: 'invoice', lines: [{ itemId: 'hws', qty: 3 }, { itemId: 'lab', qty: 2 }] }, { type: 'invoice', cancelled: true, lines: [{ itemId: 'hws', qty: 9 }] }, { type: 'credit', lines: [{ itemId: 'hws', qty: 1 }] }],
    purchases: [{ lines: [{ itemId: 'hws', qty: 2 }] }, { type: 'order', lines: [{ itemId: 'hws', qty: 50 }] }],
    adjustments: [{ itemId: 'hws', qty: -1 }],
  });
  assert.deepEqual(lv, { hws: 3 });
  assert.equal(lowStock(items, { hws: 2 }).length, 1);
  const bc = makeBarcode(123456789);
  assert.equal(bc.length, 13);
});
