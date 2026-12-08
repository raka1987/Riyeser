import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withBalances, customerDues, allocateOldestFirst, ageing, salesSign } from '../shared/ledger.mjs';

const inv = (id, date, dueDate, price, extra = {}) => ({ id, type: 'invoice', number: id, date, dueDate, customerId: 'c1', lines: [{ qty: 1, price, taxRate: 10 }], ...extra });
const docs = [
  inv('INV-1', '2026-10-01', '2026-10-15', 100),   // 110
  inv('INV-2', '2026-11-01', '2026-12-31', 200),   // 220
  { id: 'CN-1', type: 'credit', creditFor: 'INV-2', lines: [{ qty: 1, price: 20, taxRate: 10 }] }, // 22
  inv('INV-3', '2026-11-05', '2026-11-20', 50, { cancelled: true }),
  { id: 'QU-1', type: 'quote', customerId: 'c1', lines: [{ qty: 1, price: 999 }], validUntil: '2026-11-01' },
];
const pays = [{ id: 'p1', allocations: [{ documentId: 'INV-1', amount: 50 }] }];
const b = withBalances(docs, pays, '2026-12-09');
const by = Object.fromEntries(b.map((d) => [d.id, d]));

test('balances and status', () => {
  assert.deepEqual([by['INV-1'].total, by['INV-1'].paid, by['INV-1'].balance, by['INV-1'].status], [110, 50, 60, 'overdue']);
  assert.deepEqual([by['INV-2'].credited, by['INV-2'].balance, by['INV-2'].status], [22, 198, 'part-paid']);
  assert.equal(by['INV-3'].status, 'cancelled'); assert.equal(by['INV-3'].balance, 0);
  assert.equal(by['QU-1'].status, 'expired');
});
test('what a customer owes, and paying oldest first', () => {
  const dues = customerDues(b, 'c1');
  assert.equal(dues.owed, 258);
  assert.deepEqual(dues.open.map((d) => d.id), ['INV-1', 'INV-2']);
  assert.deepEqual(allocateOldestFirst(100, dues.open), { allocations: [{ documentId: 'INV-1', amount: 60 }, { documentId: 'INV-2', amount: 40 }], unallocated: 0 });
  assert.equal(allocateOldestFirst(300, dues.open).unallocated, 42);
});
test('ageing and what counts as sales', () => {
  assert.deepEqual(ageing(b, '2026-12-09'), { current: 198, d30: 0, d60: 60, d90: 0, over: 0 });
  assert.deepEqual(docs.map(salesSign), [1, 1, -1, 0, 0]);
});
