import { test } from 'node:test';
import assert from 'node:assert/strict';
import { r2, money, documentTotals, invoiceStatus, amountWords, balanceDue } from '../shared/money.mjs';
import { financialYear, periods, addMonths, shortDate } from '../shared/dates.mjs';
import { nextNumber } from '../shared/numbering.mjs';
import { countryOf, COUNTRIES } from '../shared/countries.mjs';

test('rounding to cents', () => {
  assert.equal(r2(1.005), 1.01); assert.equal(r2(-1.005), -1.01); assert.equal(r2(0.1 + 0.2), 0.3);
});
test('money in the local style', () => {
  assert.equal(money(1234.5, 'AUD'), '$1,234.50');
  assert.equal(money(10, 'GBP'), '£10.00');
  assert.match(money(10, 'USD', 'AUD'), /USD|US\$/);
});
test('tax added on top (Australia, GST 10%)', () => {
  const t = documentTotals([{ qty: 2, price: 50, taxRate: 10 }, { qty: 1, price: 100, taxRate: 0 }]);
  assert.deepEqual([t.subtotal, t.net, t.tax, t.total], [200, 200, 10, 210]);
  assert.deepEqual(t.taxes.map((x) => [x.rate, x.net, x.tax]), [[10, 100, 10], [0, 100, 0]]);
});
test('prices including tax', () => {
  const t = documentTotals([{ qty: 1, price: 110, taxRate: 10 }], { inclusive: true });
  assert.deepEqual([t.net, t.tax, t.total], [100, 10, 110]);
});
test('line discounts and a document discount before tax', () => {
  const t = documentTotals([{ qty: 1, price: 100, discount: 10, taxRate: 10 }, { qty: 1, price: 50, discount: 5, discountType: 'amount', taxRate: 10 }], { docDiscount: 10 });
  // lines 90 + 45 = 135, less 10% = 121.50, GST 12.15
  assert.deepEqual([t.subtotal, t.discount, t.net, t.tax, t.total], [135, 13.5, 121.5, 12.15, 133.65]);
});
test('shipping is taxed at the goods rate', () => {
  const t = documentTotals([{ qty: 1, price: 100, taxRate: 10 }], { shipping: 20 });
  assert.deepEqual([t.tax, t.total], [12, 132]);
});
test('cash rounding to 5 cents', () => {
  const t = documentTotals([{ qty: 1, price: 10.02, taxRate: 0 }], { rounding: 0.05 });
  assert.deepEqual([t.total, t.rounding], [10, -0.02]);
});
test('invoice status', () => {
  assert.equal(invoiceStatus({ total: 100, paid: 100 }, '2026-12-09'), 'paid');
  assert.equal(invoiceStatus({ total: 100, paid: 10, dueDate: '2026-12-31' }, '2026-12-09'), 'part-paid');
  assert.equal(invoiceStatus({ total: 100, dueDate: '2026-12-01' }, '2026-12-09'), 'overdue');
  assert.equal(invoiceStatus({ total: 100, cancelled: true }, '2026-12-09'), 'cancelled');
  assert.equal(balanceDue(100, 30, 20), 50);
});
test('amount in words', () => {
  assert.equal(amountWords(1250.5, 'AUD'), 'One Thousand Two Hundred and Fifty Dollars and Fifty Cents');
  assert.equal(amountWords(21, 'FJD'), 'Twenty-One Dollars');
});
test('financial years and periods', () => {
  assert.deepEqual(financialYear('2026-12-09', 7), { key: '2026-27', label: 'FY 2026-27', from: '2026-07-01', to: '2027-06-30' });
  assert.equal(financialYear('2026-03-01', 7).key, '2025-26');
  assert.deepEqual(financialYear('2026-12-09', 1).from, '2026-01-01');
  assert.deepEqual(periods('quarter', '2026-12-09', 2).map((p) => p.from), ['2026-10-01', '2026-07-01']);
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(shortDate('2026-12-09'), '9 Dec 2026');
});
test('numbers skip ones already used', () => {
  assert.deepEqual(nextNumber({ prefix: 'INV-', counter: 1, used: new Set(['INV-0002']) }), { number: 'INV-0003', counter: 3 });
});
test('countries: Australia first and Fiji at 12.5%', () => {
  assert.equal(countryOf().code, 'AU');
  assert.deepEqual(countryOf('FJ').rates, [12.5, 0]);
  assert.ok(COUNTRIES.every((c) => c.currency && c.tax && c.taxId));
});

import { abnProblem, formatAbn, bsbProblem, formatBsb } from '../shared/validate.mjs';
import { addressOf } from '../shared/countries.mjs';
test('ABN, BSB and Australian addresses', () => {
  assert.equal(abnProblem('51 824 753 556'), '');          // the ATO's example ABN
  assert.match(abnProblem('51 824 753 557'), /check the digits/);
  assert.match(abnProblem('1234'), /11 digits/);
  assert.equal(formatAbn('51824753556'), '51 824 753 556');
  assert.equal(bsbProblem('062000'), ''); assert.equal(formatBsb('062000'), '062-000');
  assert.equal(addressOf('AU').regions[0][0], 'NSW');
  assert.ok(addressOf('AU').postcodePattern.test('2000'));
});
