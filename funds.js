// 2.6.0 Payroll country: which retirement fund a pay run works out (Fiji's FNPF, Australia's superannuation, New Zealand's
// KiwiSaver), what it and the income tax are called on screens and payslips, and the starting rates.
//
// Step 1 of Australian / New Zealand payroll. What this does NOT do yet (shown to people where it matters):
//  - Tax is still from the annual brackets entered in Settings → Payroll, not the ATO's PAYG withholding schedules or
//    Inland Revenue's PAYE tax codes (step 2).
//  - No Single Touch Payroll (ATO) or payday filing (Inland Revenue), no ESCT on KiwiSaver employer contributions,
//    no salary sacrifice, no super guarantee maximum contribution base, no study / student loan deductions.
//
// The starting rates are only starting values: the business checks them against the ATO / Inland Revenue / FNPF and
// ticks "I've checked these rates" (Payroll rules). Until then each pay run carries a note saying so.
// Database columns keep their old names (fnpf_employee, fnpf_employer, fnpf_no, paye, tin) so nothing is migrated:
// they now mean "fund employee contribution", "fund employer contribution", "fund member number", "income tax", "tax number".

const COUNTRIES = {
  FJ: { id: 'FJ', name: 'Fiji', fund: 'FNPF', fund_long: 'FNPF', tax: 'PAYE', tax_long: 'PAYE tax', tax_no: 'FRCS TIN', tax_no_short: 'TIN', fund_no: 'FNPF number',
    authority: 'FRCS and FNPF', tax_authority: 'FRCS', ee: 8, er: 10, base: 'gross', employee_choice: false, tax_year: '01-01',
    bank_ph: 'e.g. BSP, ANZ, BRED' },
  // Superannuation guarantee: paid by the employer on top of wages, on ordinary time earnings (so not on overtime or a
  // final payout of unused leave). Employee contributions (salary sacrifice) are left at 0.
  AU: { id: 'AU', name: 'Australia', fund: 'Super', fund_long: 'Superannuation', tax: 'PAYG', tax_long: 'PAYG withholding', tax_no: 'TFN', tax_no_short: 'TFN', fund_no: 'Super fund & member no.',
    authority: 'the ATO', tax_authority: 'the ATO', ee: 0, er: 12, base: 'ordinary', employee_choice: false, tax_year: '07-01',
    bank_ph: 'e.g. CBA, Westpac, ANZ, NAB', bsb: true },
  // KiwiSaver: the employee chooses their rate; the employer contributes on top. A person who has opted out is set to
  // "Not in KiwiSaver" (no employee or employer contribution).
  NZ: { id: 'NZ', name: 'New Zealand', fund: 'KiwiSaver', fund_long: 'KiwiSaver', tax: 'PAYE', tax_long: 'PAYE tax', tax_no: 'IRD number', tax_no_short: 'IRD no.', fund_no: 'KiwiSaver (IRD number)',
    authority: 'Inland Revenue', tax_authority: 'Inland Revenue', ee: 3.5, er: 3.5, base: 'gross', employee_choice: true, employee_rates: [3, 3.5, 4, 6, 8, 10], tax_year: '04-01',
    bank_ph: 'e.g. ANZ, ASB, BNZ, Westpac, Kiwibank' },
};
const IDS = Object.keys(COUNTRIES);

/** The country's settings and labels; anything unknown is Fiji (how Payroll worked before 2.6.0). */
function countryOf(id) { return COUNTRIES[String(id || '').toUpperCase()] || COUNTRIES.FJ; }

/** Overtime pay lines (payrules.js keys ot:… and wot:…) are not ordinary time earnings for Australian super. */
const isOvertime = key => /^w?ot:/.test(String(key || ''));

const round2 = n => Math.round((+n || 0) * 100) / 100;

/**
 * The fund contributions for one person's pay.
 * pay: { gross, pay_lines: [{ key, amount }], leave_lines: [{ kind, amount }] }
 * rates: { ee, er } company rates (%); person: { fund_ee_rate } — null / '' = the company's rate, -1 = not a member
 * Returns { base, employee, employer, member }
 */
function contributions(countryId, pay, rates, person = {}) {
  const c = countryOf(countryId);
  const gross = round2(pay.gross);
  let base = gross;
  if (c.base === 'ordinary') {
    const ot = (pay.pay_lines || []).filter(l => isOvertime(l.key)).reduce((a, l) => a + (+l.amount || 0), 0);
    const payout = (pay.leave_lines || []).filter(l => l.kind === 'payout').reduce((a, l) => a + (+l.amount || 0), 0);
    base = round2(Math.max(0, gross - ot - payout));
  }
  const own = person.fund_ee_rate;
  const hasOwn = own !== null && own !== undefined && own !== '';
  if (c.employee_choice && hasOwn && +own < 0) return { base, employee: 0, employer: 0, member: false };
  const eeRate = c.employee_choice && hasOwn ? +own : +rates.ee || 0;
  const erRate = +rates.er || 0;
  return { base, employee: round2(base * eeRate / 100), employer: round2(base * erRate / 100), member: true };
}

/** Labels the screens, payslips and emails use. */
function labels(countryId) {
  const c = countryOf(countryId);
  return { country: c.id, country_name: c.name, fund: c.fund, fund_long: c.fund_long, tax: c.tax, tax_long: c.tax_long, tax_no: c.tax_no, tax_no_short: c.tax_no_short, fund_no: c.fund_no,
    authority: c.authority, tax_authority: c.tax_authority, base: c.base, employee_choice: c.employee_choice, employee_rates: c.employee_rates || [], start_ee: c.ee, start_er: c.er, bank_ph: c.bank_ph,
    employer_on_top: true };
}

/** The note on each pay line while this country isn't Fiji: tax isn't the official schedule yet, and rates unchecked. */
function payNotes(countryId, checked) {
  const c = countryOf(countryId), out = [];
  if (c.id !== 'FJ') out.push(`${c.tax_long} is worked out from the annual brackets in Settings → Payroll, not ${c.tax_authority}'s official tables: check every amount before you pay.`);
  if (!checked && c.id !== 'FJ') out.push(`${c.fund_long} rates aren't checked yet: check them against ${c.authority} under Payroll rules and tick "I've checked these rates".`);
  return out;
}

module.exports = { COUNTRIES, IDS, countryOf, contributions, labels, payNotes, isOvertime };
