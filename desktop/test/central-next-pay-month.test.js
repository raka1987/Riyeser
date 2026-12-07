'use strict';
// Central's "next pay run" for monthly pay: one month on must not skip into the month after (31 Jan → 3 Mar),
// and a month-end pay day stays at the month's end (30 Nov → 31 Dec).
const test = require('node:test');
const assert = require('node:assert');
const sources = require('../src/central/sources');

const monthly = (start, end, pay) => sources.nextPayRun({ period_start: start, period_end: end, pay_date: pay }).pay_date;

test('monthly pay: the next pay date stays in the next month', () => {
  assert.strictEqual(monthly('2026-01-01', '2026-01-31', '2026-01-31'), '2026-02-28');
  assert.strictEqual(monthly('2028-01-01', '2028-01-31', '2028-01-31'), '2028-02-29');
  assert.strictEqual(monthly('2026-10-01', '2026-10-31', '2026-10-31'), '2026-11-30');
  assert.strictEqual(monthly('2026-03-01', '2026-03-31', '2026-03-30'), '2026-04-30');
});

test('monthly pay: a month-end pay day stays at the end of the month', () => {
  assert.strictEqual(monthly('2026-11-01', '2026-11-30', '2026-11-30'), '2026-12-31');
  assert.strictEqual(monthly('2026-02-01', '2026-02-28', '2026-02-28'), '2026-03-31');
  assert.strictEqual(monthly('2026-12-01', '2026-12-31', '2026-12-31'), '2027-01-31');
});

test('monthly pay: other days keep the same day of the month', () => {
  assert.strictEqual(monthly('2026-11-01', '2026-11-30', '2026-11-15'), '2026-12-15');
  assert.strictEqual(monthly('2026-12-01', '2026-12-31', '2026-12-28'), '2027-01-28');
});
