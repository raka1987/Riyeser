// 2.9.0 New Zealand payday filing file (payday.js): Inland Revenue's Payday Filing File Upload Specification 2026-27
const test = require('node:test'), assert = require('node:assert');
const P = require('../payday');

test('IRD numbers: Inland Revenue\'s modulus 11 check (both weightings, range, 8 or 9 digits)', () => {
  for (const ok of ['49091850', '35901981', '49098576', '136410132', '049-091-850', '49 091 850']) assert.ok(P.irdValid(ok), ok);
  for (const bad of ['136410133', '9125568', '12345678', '000000000', '', 'abc', '1234567890', '200000001']) assert.ok(!P.irdValid(bad), bad);
});

test('tax codes: SL added for a student loan on M, ME and secondary codes; ND stays ND', () => {
  assert.equal(P.codeOf('M', true), 'M SL'); assert.equal(P.codeOf('me', true), 'ME SL'); assert.equal(P.codeOf('S', true), 'S SL');
  assert.equal(P.codeOf('M', false), 'M'); assert.equal(P.codeOf('ND', true), 'ND'); assert.equal(P.codeOf('', false), 'ND');
});

const employer = { ird: '49-091-850', contact_name: 'Hine Te Ao', phone: '+64 (9) 555-0100', email: 'payroll@example.co.nz' };
const slip = (o = {}) => ({ name: 'Tāne Mahuta, Jr', ird: '136410132', tax_code: 'M', student_loan_flag: true, start_date: '2026-12-01', end_date: '',
  period_start: '2026-11-30', period_end: '2026-12-06', hours: 30.5, gross: 568.75, paye: 87.04, student_loan: 12.36, ks_employee: 19.91, ks_employer: 19.91, esct: 2.97, ...o });

test('the file: one HEI2 header (28 fields) and one DEI line (27 fields) per payslip, ASCII, cents, CCYYMMDD, CRLF', () => {
  const r = P.build({ payDate: '2026-12-08', periods: 52, packageId: 'Riyeser_Payroll_v2.9.0', employer, slips: [slip(), slip({ name: 'Ana Smith', ird: '', tax_code: 'ND', student_loan_flag: false, start_date: '2025-01-01', student_loan: 0, ks_employee: 0, ks_employer: 0, esct: 0, hours: 0, gross: 100, paye: 46.75 })] });
  assert.deepEqual(r.problems, []);
  const lines = r.csv.split('\r\n'); assert.equal(lines.pop(), ''); assert.equal(lines.length, 3);
  assert.ok(/^[\x20-\x7E\r\n]*$/.test(r.csv), 'ASCII only');
  const h = lines[0].split(','), d = lines[1].split(','), nd = lines[2].split(',');
  assert.equal(h.length, 28); assert.equal(d.length, 27); assert.equal(nd.length, 27);
  assert.deepEqual(h.slice(0, 10), ['HEI2', '049091850', '20261208', 'N', 'N', '', 'Hine Te Ao', '6495550100', 'payroll@example.co.nz', '2']);
  assert.equal(h[26], 'Riyeser_Payroll_v2.9.0'); assert.equal(h[27], '0001');
  assert.deepEqual(d, ['DEI', '136410132', 'Tane Mahuta Jr', 'M SL', '20261201', '', '20261130', '20261206', 'WK', '3050', '56875', '0', '0', '0', '8704', '0', '0', '', '1236', '0', '0', '1991', '1694', '297', '0', '0', '0']);
  assert.deepEqual(nd.slice(0, 6), ['DEI', '000000000', 'Ana Smith', 'ND', '', '']);   // no IRD number: 000000000 with ND; start date only inside the period
  // header totals add up the lines; total deducted = PAYE + student loan + KiwiSaver + net employer + ESCT
  assert.equal(+h[10], 56875 + 10000); assert.equal(+h[13], 8704 + 4675); assert.equal(+h[16], 1236); assert.equal(+h[19], 1991); assert.equal(+h[20], 1694); assert.equal(+h[21], 297);
  assert.equal(+h[22], 8704 + 4675 + 1236 + 1991 + 1694 + 297);
  assert.equal(r.totals.deducted, +h[22]);
});

test('problems stop the file: the business\'s and staff IRD numbers, contact details, tax codes, pay cycle', () => {
  const r = P.build({ payDate: '2026-12-08', periods: 26, employer: { ird: '123', contact_name: '', phone: '', email: 'bad@' }, slips: [slip({ ird: '136410133' }), slip({ ird: '', tax_code: 'M' }), slip({ tax_code: 'XYZ' })] });
  const text = r.problems.map(p => `${p.who} ${p.what}`).join(' | ');
  for (const want of [/Your business IRD number 123/, /Payroll contact has no name/, /no phone/, /email bad@/, /IRD number 136410133 isn't valid/, /has no IRD number/, /tax code XYZ/]) assert.match(text, want);
  assert.match(P.build({ payDate: '2026-12-08', periods: 7, employer, slips: [slip()] }).problems.map(p => p.what).join(), /pay cycle/);
  assert.match(P.build({ payDate: '2026-12-08', periods: 52, employer, slips: [] }).problems.map(p => p.what).join(), /nobody/);
});

test('pay cycles and KiwiSaver rate warnings', () => {
  assert.deepEqual(P.CYCLES, { 52: 'WK', 26: 'FT', 12: 'MT', 24: 'HM', 13: '4W' });
  assert.equal(P.build({ payDate: '2026-12-08', periods: 52, employer, slips: [slip({ ks_employee: 28.44 })] }).warnings.length, 1);   // 5%
  assert.equal(P.build({ payDate: '2026-12-08', periods: 52, employer, slips: [slip({ ks_employee: 19.91 })] }).warnings.length, 0);   // 3.5%
});
