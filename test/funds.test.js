// 2.6.0 Payroll country (funds.js): FNPF, Australian superannuation and New Zealand KiwiSaver contributions and labels
const test = require('node:test'), assert = require('node:assert');
const F = require('../funds');

const pay = (gross, o = {}) => ({ gross, pay_lines: [], leave_lines: [], ...o });

test('unknown or empty country is Fiji (how Payroll worked before)', () => {
  assert.equal(F.countryOf('').id, 'FJ'); assert.equal(F.countryOf(undefined).id, 'FJ'); assert.equal(F.countryOf('xx').id, 'FJ'); assert.equal(F.countryOf('au').id, 'AU');
});

test('Fiji: FNPF employee and employer % of gross, unchanged', () => {
  const r = F.contributions('FJ', pay(1000), { ee: 8, er: 10 }, {});
  assert.deepEqual(r, { base: 1000, employee: 80, employer: 100, member: true });
});

test('Fiji: a person\'s own rate is ignored (no employee choice in FNPF)', () => {
  const r = F.contributions('FJ', pay(1000), { ee: 8, er: 10 }, { fund_ee_rate: 3 });
  assert.equal(r.employee, 80);
});

test('Australia: super is employer-only on ordinary time earnings (no overtime)', () => {
  const r = F.contributions('AU', pay(1300, { pay_lines: [{ key: 'ot:1.5', amount: 150 }, { key: 'wot:1.5', amount: 50 }, { key: 'day:6:1.5', amount: 100 }] }), { ee: 0, er: 12 }, {});
  assert.equal(r.base, 1100);         // 1300 less 200 overtime; the Saturday rate is ordinary time
  assert.equal(r.employer, 132);
  assert.equal(r.employee, 0);
});

test('Australia: a final payout of unused annual leave is not ordinary time earnings', () => {
  const r = F.contributions('AU', pay(2000, { leave_lines: [{ kind: 'annual', amount: 400 }, { kind: 'payout', amount: 600 }] }), { ee: 0, er: 12 }, {});
  assert.equal(r.base, 1400); assert.equal(r.employer, 168);
});

test('New Zealand: KiwiSaver on gross; the company rate, a person\'s own rate, or not a member', () => {
  assert.deepEqual(F.contributions('NZ', pay(1000), { ee: 3.5, er: 3.5 }, { fund_ee_rate: null }), { base: 1000, employee: 35, employer: 35, member: true });
  assert.deepEqual(F.contributions('NZ', pay(1000), { ee: 3.5, er: 3.5 }, { fund_ee_rate: 6 }), { base: 1000, employee: 60, employer: 35, member: true });
  assert.deepEqual(F.contributions('NZ', pay(1000), { ee: 3.5, er: 3.5 }, { fund_ee_rate: -1 }), { base: 1000, employee: 0, employer: 0, member: false });
  assert.equal(F.contributions('NZ', pay(1000, { pay_lines: [{ key: 'ot:1.5', amount: 100 }] }), { ee: 4, er: 3 }, {}).base, 1000);   // overtime counts in New Zealand
});

test('rounding to cents', () => {
  assert.equal(F.contributions('AU', pay(333.33), { ee: 0, er: 12 }, {}).employer, 40);
  assert.equal(F.contributions('FJ', pay(123.45), { ee: 8, er: 10 }, {}).employee, 9.88);
});

test('labels: Fiji keeps FNPF / PAYE / TIN; Australia and New Zealand get their own', () => {
  const fj = F.labels('FJ'), au = F.labels('AU'), nz = F.labels('NZ');
  assert.equal(fj.fund, 'FNPF'); assert.equal(fj.tax_long, 'PAYE tax'); assert.equal(fj.tax_no_short, 'TIN');
  assert.equal(au.fund, 'Super'); assert.equal(au.tax_long, 'PAYG withholding'); assert.equal(au.tax_no_short, 'TFN'); assert.equal(au.base, 'ordinary');
  assert.equal(nz.fund, 'KiwiSaver'); assert.equal(nz.tax_no_short, 'IRD no.'); assert.ok(nz.employee_choice); assert.ok(nz.employee_rates.includes(3.5));
});

test('pay notes: none for Fiji; an unchecked-rate note for Australia and New Zealand until the rates are checked', () => {
  assert.deepEqual(F.payNotes('FJ', false), []);
  assert.equal(F.payNotes('AU', false).length, 1); assert.match(F.payNotes('AU', false)[0], /Superannuation rates aren't checked/);
  assert.deepEqual(F.payNotes('AU', true), []);
  assert.deepEqual(F.payNotes('NZ', true), []);
});

test('presetFor: the country brings currency, time zone, financial year and leave; a business\'s own choices are kept', () => {
  const fresh = { timezone: 'Pacific/Fiji', financial_year_start: '01-01', leave_annual_days: '10', leave_sick_days: '10' };
  assert.deepEqual(F.presetFor('AU', fresh, 'FJ'), { payroll_country: 'AU', currency: 'AUD', fnpf_employee_rate: '0', fnpf_employer_rate: '12', timezone: 'Australia/Sydney', financial_year_start: '07-01', leave_annual_days: '20', leave_sick_days: '10' });
  const own = F.presetFor('AU', { ...fresh, financial_year_start: '08-01', leave_annual_days: '12' }, 'FJ', 'Australia/Perth');
  assert.equal(own.timezone, 'Australia/Perth'); assert.equal(own.financial_year_start, undefined); assert.equal(own.leave_annual_days, undefined);
  assert.equal(F.presetFor('AU', { ...fresh, timezone: 'Australia/Darwin' }, 'FJ').timezone, 'Australia/Darwin');   // already in Australia: kept
  const nz = F.presetFor('NZ', { timezone: 'Australia/Sydney', financial_year_start: '07-01', leave_annual_days: '20', leave_sick_days: '10' }, 'AU');
  assert.equal(nz.currency, 'NZD'); assert.equal(nz.timezone, 'Pacific/Auckland'); assert.equal(nz.financial_year_start, '04-01');
  assert.equal(F.presetFor('FJ', { timezone: 'Pacific/Auckland', financial_year_start: '04-01', leave_annual_days: '20' }, 'NZ').leave_annual_days, '10');
});

test('Riyeser Central saves the country by name: Payroll turns it into its code', () => {
  const { countryCode } = require('../brand');
  assert.equal(countryCode('Australia'), 'AU'); assert.equal(countryCode('New Zealand'), 'NZ'); assert.equal(countryCode('fiji'), 'FJ');
  assert.equal(countryCode('AU'), 'AU'); assert.equal(countryCode('Other'), ''); assert.equal(countryCode(''), '');
});

test('Australian super stops at the maximum contributions base (ATO example: Michael, 2026–27)', () => {
  assert.equal(F.maxBaseFor('AU', '2027-05-17'), 270830); assert.equal(F.maxBaseFor('AU', '2026-06-30'), null); assert.equal(F.maxBaseFor('NZ', '2027-05-17'), null);
  assert.equal(F.auYearStart('2027-05-17'), '2026-07-01'); assert.equal(F.auYearStart('2026-07-01'), '2026-07-01'); assert.equal(F.auYearStart('2026-06-30'), '2025-07-01');
  const rates = { ee: 0, er: 12 };
  // 3 May 2027: $18,750 base pay, $187,500 earned so far → $2,250
  assert.equal(F.contributions('AU', pay(18750), rates, {}, { date: '2027-05-03', base: 187500 }).employer, 2250);
  // 17 May 2027: a $100,000 bonus with $206,250 earned so far → only $64,580 counts → $7,749.60
  const r = F.contributions('AU', pay(100000), rates, {}, { date: '2027-05-17', base: 206250 });
  assert.equal(r.employer, 7749.6); assert.ok(r.capped); assert.equal(r.base, 100000);
  // after that, none for the rest of the year
  assert.equal(F.contributions('AU', pay(18750), rates, {}, { date: '2027-06-03', base: 306250 }).employer, 0);
  // Fiji and New Zealand have no cap here
  assert.equal(F.contributions('NZ', pay(100000), { ee: 3.5, er: 3.5 }, {}, { date: '2027-05-17', base: 500000 }).employer, 3500);
});

test('ESCT (Inland Revenue 2026-27): the bands, and the IR340 weekly $500 row (3.5% = $17.50 → $17 × rate, truncated to cents)', () => {
  for (const [rate, esct] of [[10.5, 1.78], [17.5, 2.97], [30, 5.1], [33, 5.61], [39, 6.63]]) assert.equal(F.esctOf(17.5, rate), esct, `${rate}%`);
  // the specification's worked examples
  assert.equal(F.esctOf(79.04, 17.5), 13.82); assert.equal(F.esctOf(39.52, 17.5), 6.82);
  assert.equal(F.esctRateFor(54216), 17.5); assert.equal(F.esctRateFor(14425.88), 10.5); assert.equal(F.esctRateFor(23577.43), 17.5); assert.equal(F.esctRateFor(38625), 17.5);
  assert.equal(F.esctRateFor(18720), 10.5); assert.equal(F.esctRateFor(18721), 17.5); assert.equal(F.esctRateFor(64200), 17.5); assert.equal(F.esctRateFor(93720), 30);
  assert.equal(F.esctRateFor(216000), 33); assert.equal(F.esctRateFor(216001), 39);
  assert.equal(F.nzYearStart('2026-12-03'), '2026-04-01'); assert.equal(F.nzYearStart('2027-03-31'), '2026-04-01'); assert.equal(F.nzYearStart('2027-04-01'), '2027-04-01');
});

test('Fiji starts at FNPF 8% employer (compulsory rate from 1 Aug 2026)', () => {
  assert.equal(F.presetFor('FJ', {}, 'AU').fnpf_employer_rate, '8'); assert.equal(F.presetFor('FJ', {}, 'AU').fnpf_employee_rate, '8');
});
