import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profitAndLoss, taxReturn, auResidentTax, auIncomeTax } from '../shared/reports.mjs';

const range = { from: '2026-10-01', to: '2026-12-31' };
const books = {
  documents: [
    { type: 'invoice', date: '2026-10-05', lines: [{ qty: 1, price: 1000, taxRate: 10 }] },          // 1100, GST 100
    { type: 'credit', date: '2026-11-01', lines: [{ qty: 1, price: 100, taxRate: 10 }] },            // -110, GST -10
    { type: 'invoice', date: '2026-11-02', cancelled: true, lines: [{ qty: 1, price: 999, taxRate: 10 }] },
    { type: 'quote', date: '2026-11-02', lines: [{ qty: 1, price: 999, taxRate: 10 }] },
    { type: 'invoice', date: '2026-09-30', lines: [{ qty: 1, price: 500, taxRate: 10 }] },          // last quarter
  ],
  purchases: [{ date: '2026-10-10', inclusive: true, lines: [{ qty: 1, price: 330, taxRate: 10 }] }, { type: 'order', date: '2026-10-11', lines: [{ qty: 1, price: 9999, taxRate: 10 }] }],
  expenses: [{ date: '2026-12-01', amount: 55, taxAmount: 5, category: 'Fuel and vehicle' }],
};
test('BAS worksheet', () => {
  assert.deepEqual(taxReturn(books, range), { G1: 990, A1: 90, G11: 385, B1: 35, freeSales: 0, net: 55, invoices: 2, bills: 2 });
});
test('profit and loss', () => {
  const pl = profitAndLoss(books, range);
  assert.deepEqual([pl.income, pl.purchases, pl.expenses, pl.profit], [900, 300, 50, 550]);
  assert.deepEqual(pl.byCategory, { 'Fuel and vehicle': 50 });
});
test('Australian income tax (moneysmart.gov.au examples)', () => {
  assert.equal(auResidentTax(60000, '2026-27'), 8520);
  assert.equal(auResidentTax(45000, '2025-26'), 4288);
  assert.equal(auResidentTax(190000, '2026-27'), 51370);
  assert.deepEqual(auIncomeTax({ profit: 50000, year: '2026-27' }), { taxable: 50000, incomeTax: 5520, medicare: 1000, total: 6520 });
  assert.equal(auIncomeTax({ kind: 'company', profit: 100000 }).total, 25000);
});
