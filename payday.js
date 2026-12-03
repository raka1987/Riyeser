// 2.9.0 New Zealand payday filing: the Employment Information (EI) file for one paydate, uploaded by the business in myIR
// (myIR → Employment information → File upload, within 2 working days of payday). Inland Revenue's "Payday Filing File
// Upload Specification" 1 April 2026 – 31 March 2027 (July 2026): one HEI2 header line (28 fields) and one DEI line per
// payslip (27 fields), ASCII, comma-delimited, money in cents, dates CCYYMMDD, IRD numbers checked with modulus 11 (§5.8).
// Not included yet: the employee details file (new and departing staff: add them in myIR), amendments (EIA2 / DTI /
// DAI: amend in myIR), child support, payroll giving, ESS, schedular payments (WT) and SLCIR / SLBOR.
'use strict';

const TAX_CODES = ['M', 'ME', 'M SL', 'ME SL', 'NSW', 'SB', 'S', 'SH', 'ST', 'SA', 'SB SL', 'S SL', 'SH SL', 'ST SL', 'SA SL', 'CAE', 'EDW', 'ND', 'STC', 'WT'];
const CYCLES = { 52: 'WK', 26: 'FT', 12: 'MT', 24: 'HM', 13: '4W' };
// KiwiSaver employee rates (spec field 22 says 0, 3, 4, 6, 8 or 10%; 3.5% is the default rate from 1 April 2026)
const KS_RATES = [0, 3, 3.5, 4, 6, 8, 10];

/** Inland Revenue's IRD number check (spec §5.8): 8 or 9 digits, 10,000,000 – 200,000,000, modulus 11 with two weightings. */
function irdValid(v) {
  const s = String(v || '').replace(/[\s-]/g, '');
  if (!/^\d{8,9}$/.test(s)) return false;
  const n = +s; if (n < 10000000 || n > 200000000) return false;
  const base = s.slice(0, -1).padStart(8, '0'), check = +s.slice(-1);
  const digitWith = w => { const sum = [...base].reduce((a, d, i) => a + (+d) * w[i], 0), r = sum % 11; return r === 0 ? 0 : 11 - r; };
  let c = digitWith([3, 2, 7, 6, 5, 4, 3, 2]);
  if (c === 10) { c = digitWith([7, 4, 3, 2, 5, 2, 7, 6]); if (c === 10) return false; }
  return c === check;
}
const irdDigits = v => String(v || '').replace(/[\s-]/g, '');
const ascii = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7E]/g, '');
// ANAM: keyboard characters except , [ ] \ " ; trimmed
const anam = (s, max) => ascii(s).replace(/[,[\]\\"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// ANUM: letters, digits, spaces and "-" only
const anum = (s, max) => ascii(s).replace(/[^A-Za-z0-9 -]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const emailOk = s => /^[A-Za-z0-9._-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(s) && !s.includes('..') && s.length <= 60;
const cents = n => Math.max(0, Math.round((+n || 0) * 100));
const ymd = d => String(d || '').replace(/-/g, '');
const inside = (d, a, b) => !!d && d >= a && d <= b;

/** The tax code for the file: the person's code plus " SL" with a student loan (ND stays ND). */
function codeOf(code, studentLoan) {
  const c = String(code || '').toUpperCase().trim() || 'ND';
  if (studentLoan && ['M', 'ME', 'SB', 'S', 'SH', 'ST', 'SA'].includes(c)) return `${c} SL`;
  return c;
}

/**
 * Build the EI file. input: { payDate, periods, packageId, employer: { ird, contact_name, phone, email },
 *   slips: [{ name, ird, tax_code, student_loan_flag, start_date, end_date, period_start, period_end, hours, gross, paye,
 *     student_loan, ks_employee, ks_employer, esct }] }
 * Returns { csv, problems: [{ who, what, fix }], warnings: [...], totals, lines }. problems stop the file being used.
 */
function build(input) {
  const problems = [], warnings = [];
  const E = input.employer || {};
  const eIrd = irdDigits(E.ird);
  if (!input.payDate) problems.push({ who: 'Pay run', what: 'has no pay date', fix: 'Set the pay date on the pay run.' });
  if (!irdValid(eIrd)) problems.push({ who: 'Your business', what: eIrd ? `IRD number ${eIrd} isn't valid` : 'has no IRD number', fix: 'Settings → Business details: enter your business\'s IRD number as the tax number (in Riyeser Central if it fills your details).' });
  const contact = anam(E.contact_name, 20), phone = String(E.phone || '').replace(/\D/g, '').slice(0, 12), email = String(E.email || '').trim();   // phone: digits only (12 at most)
  if (!contact) problems.push({ who: 'Payroll contact', what: 'has no name', fix: 'The person making the file is the contact: sign in with your own name.' });
  if (!phone) problems.push({ who: 'Payroll contact', what: 'has no phone number', fix: 'Settings → Business details: add the business phone.' });
  if (!emailOk(email)) problems.push({ who: 'Payroll contact', what: email ? `email ${email} can't be used` : 'has no email', fix: 'Settings → Business details: add the business email (letters, numbers, . - _ and @ only).' });
  const cycle = CYCLES[+input.periods];
  if (!cycle) problems.push({ who: 'Pay periods', what: `${input.periods} a year isn't a pay cycle Inland Revenue knows`, fix: 'Payroll rules: pay weekly, fortnightly, twice a month, four-weekly or monthly.' });

  const lines = (input.slips || []).map(p => {
    const name = anam(p.name, 255) || 'Unknown';
    let ird = irdDigits(p.ird), code = codeOf(p.tax_code, p.student_loan_flag);
    if (!TAX_CODES.includes(code)) problems.push({ who: name, what: `tax code ${code} isn't one Inland Revenue accepts`, fix: 'Staff: choose their tax code from their IR330.' });
    if (!ird) {
      if (code !== 'ND') problems.push({ who: name, what: 'has no IRD number', fix: 'Staff: add their IRD number (or leave it empty only if they are on ND).' });
      ird = '000000000';
    } else if (!irdValid(ird)) problems.push({ who: name, what: `IRD number ${ird} isn't valid`, fix: 'Staff: check their IRD number (8 or 9 digits, from their IR330).' });
    const gross = cents(p.gross), ks = cents(p.ks_employee);
    if (gross > 0 && ks > 0) {
      const pct = ks / gross * 100;
      if (!KS_RATES.some(r => Math.abs(pct - r) < 0.05)) warnings.push({ who: name, what: `KiwiSaver ${pct.toFixed(2)}% of gross isn't one of Inland Revenue's rates (3, 3.5, 4, 6, 8 or 10%)` });
    }
    const netEr = Math.max(0, cents(p.ks_employer) - cents(p.esct));
    return {
      fields: ['DEI', ird.padStart(9, '0'), name, code,
        inside(p.start_date, p.period_start, p.period_end) ? ymd(p.start_date) : '', inside(p.end_date, p.period_start, p.period_end) ? ymd(p.end_date) : '',
        ymd(p.period_start), ymd(p.period_end), cycle || '', Math.max(0, Math.round((+p.hours || 0) * 100)),
        gross, 0, 0, 0, cents(p.paye), 0, 0, '', cents(p.student_loan), 0, 0, ks, netEr, cents(p.esct), 0, 0, 0],
      t: { gross, paye: cents(p.paye), sl: cents(p.student_loan), ks, netEr, esct: cents(p.esct) },
    };
  });
  if (!lines.length) problems.push({ who: 'Pay run', what: 'has nobody in it', fix: 'Only finalised pay runs with payslips can be filed.' });
  const sum = k => lines.reduce((a, l) => a + l.t[k], 0);
  const totals = { lines: lines.length, gross: sum('gross'), paye: sum('paye'), student_loan: sum('sl'), kiwisaver: sum('ks'), employer_net: sum('netEr'), esct: sum('esct') };
  // Total amounts deducted: PAYE (less payroll giving credits) + child support + student loans (incl. SLCIR / SLBOR)
  // + KiwiSaver deductions + net employer contributions + ESCT (the spec lists the parts; it gives no formula)
  totals.deducted = totals.paye + totals.student_loan + totals.kiwisaver + totals.employer_net + totals.esct;
  const head = ['HEI2', eIrd.padStart(9, '0'), ymd(input.payDate), 'N', 'N', '', contact, phone, email, totals.lines,
    totals.gross, 0, 0, totals.paye, 0, 0, totals.student_loan, 0, 0, totals.kiwisaver, totals.employer_net, totals.esct, totals.deducted,
    0, 0, 0, anam(input.packageId || 'Riyeser_Payroll', 80), '0001'];
  const csv = [head, ...lines.map(l => l.fields)].map(r => r.join(',')).join('\r\n') + '\r\n';
  return { csv, problems, warnings, totals, lines: lines.length };
}

module.exports = { build, irdValid, codeOf, TAX_CODES, CYCLES, anam, anum };
