// 2.6.0 Payroll country: which retirement fund a pay run works out (Fiji's FNPF, Australia's superannuation, New Zealand's
// KiwiSaver), what it and the income tax are called on screens and payslips, and the starting rates.
//
// Income tax for Australia and New Zealand is in taxcalc.js (2.7.0: the official formulas). Not done yet:
//  - No Single Touch Payroll (ATO) or payday filing (Inland Revenue) (ESCT: 2.8.1, below),
//    no salary sacrifice, no super guarantee maximum contribution base, no study / student loan deductions.
//
// The starting rates are only starting values: the business checks them against the ATO / Inland Revenue / FNPF and
// ticks "I've checked these rates" (Payroll rules). Until then each pay run carries a note saying so.
// Database columns keep their old names (fnpf_employee, fnpf_employer, fnpf_no, paye, tin) so nothing is migrated:
// they now mean "fund employee contribution", "fund employer contribution", "fund member number", "income tax", "tax number".

const COUNTRIES = {
  FJ: { id: 'FJ', name: 'Fiji', fund: 'FNPF', fund_long: 'FNPF', tax: 'PAYE', tax_long: 'PAYE tax', tax_no: 'FRCS TIN', tax_no_short: 'TIN', fund_no: 'FNPF number',
    authority: 'FRCS and FNPF', tax_authority: 'FRCS', ee: 8, er: 8,   // FNPF: 8% employer is compulsory from 1 Aug 2026 to 31 Jul 2027 (was 10%)
    base: 'gross', employee_choice: false, tax_year: '01-01',
    currency: 'FJD', fy_start: '01-01', timezones: [['Pacific/Fiji', 'Fiji']], leave: { annual: 10, sick: 10 },
    bank_ph: 'e.g. BSP, ANZ, BRED' },
  // Superannuation guarantee: paid by the employer on top of wages, on qualifying earnings (from 1 July 2026, Payday
  // Super): ordinary hours, leave taken, allowances and bonuses; not overtime or unused leave paid out on finishing.
  // Up to the maximum contributions base each financial year (1 July – 30 June); none on earnings above it.
  // Employee contributions (salary sacrifice) are left at 0.
  AU: { id: 'AU', name: 'Australia', fund: 'Super', fund_long: 'Superannuation', tax: 'PAYG', tax_long: 'PAYG withholding', tax_no: 'TFN', tax_no_short: 'TFN', fund_no: 'Super fund & member no.',
    authority: 'the ATO', tax_authority: 'the ATO', ee: 0, er: 12, base: 'ordinary', employee_choice: false, tax_year: '07-01',
    // the National Employment Standards: 4 weeks' annual leave and 10 days' personal / carer's leave (full-time, 5-day week)
    currency: 'AUD', fy_start: '07-01', leave: { annual: 20, sick: 10 },
    // ATO: maximum contributions base, a year from each date (2026–27: $32,500 × 100 ÷ 12, rounded down to $10). Add each year's.
    max_base: [['2026-07-01', 270830]],
    timezones: [['Australia/Sydney', 'New South Wales / ACT'], ['Australia/Melbourne', 'Victoria'], ['Australia/Brisbane', 'Queensland'], ['Australia/Adelaide', 'South Australia'],
      ['Australia/Perth', 'Western Australia'], ['Australia/Hobart', 'Tasmania'], ['Australia/Darwin', 'Northern Territory']],
    bank_ph: 'e.g. CBA, Westpac, ANZ, NAB', bsb: true },
  // KiwiSaver: the employee chooses their rate; the employer contributes on top. A person who has opted out is set to
  // "Not in KiwiSaver" (no employee or employer contribution).
  NZ: { id: 'NZ', name: 'New Zealand', fund: 'KiwiSaver', fund_long: 'KiwiSaver', tax: 'PAYE', tax_long: 'PAYE (incl. ACC levy)', tax_no: 'IRD number', tax_no_short: 'IRD no.', fund_no: 'KiwiSaver (IRD number)',
    authority: 'Inland Revenue', tax_authority: 'Inland Revenue', ee: 3.5, er: 3.5, base: 'gross', employee_choice: true, employee_rates: [3, 3.5, 4, 6, 8, 10], tax_year: '04-01',
    // the Holidays Act: 4 weeks' annual holidays; 10 days' sick leave a year (after 6 months)
    currency: 'NZD', fy_start: '04-01', timezones: [['Pacific/Auckland', 'New Zealand'], ['Pacific/Chatham', 'Chatham Islands']], leave: { annual: 20, sick: 10 },
    bank_ph: 'e.g. ANZ, ASB, BNZ, Westpac, Kiwibank' },
};
const IDS = Object.keys(COUNTRIES);

/** The country's settings and labels; anything unknown is Fiji (how Payroll worked before 2.6.0). */
function countryOf(id) { return COUNTRIES[String(id || '').toUpperCase()] || COUNTRIES.FJ; }

/** Overtime pay lines (payrules.js keys ot:… and wot:…) are not qualifying earnings for Australian super. */
const isOvertime = key => /^w?ot:/.test(String(key || ''));

const round2 = n => Math.round((+n || 0) * 100) / 100;

/**
 * The fund contributions for one person's pay.
 * pay: { gross, pay_lines: [{ key, amount }], leave_lines: [{ kind, amount }] }
 * rates: { ee, er } company rates (%); person: { fund_ee_rate } — null / '' = the company's rate, -1 = not a member
 * ytd: Australia only, { base: qualifying earnings already paid this financial year, date: the pay's date }: super stops
 * at the maximum contributions base for that year.
 * Returns { base, employee, employer, member, capped }
 */
function maxBaseFor(countryId, date) {
  const rows = (countryOf(countryId).max_base || []).filter(r => !date || r[0] <= date);
  return rows.length ? rows[rows.length - 1][1] : null;
}
/** The 1 July that starts the Australian financial year a date is in. */
const auYearStart = date => { const y = +String(date).slice(0, 4), md = String(date).slice(5); return `${md >= '07-01' ? y : y - 1}-07-01`; };
function contributions(countryId, pay, rates, person = {}, ytd = null) {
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
  let erBase = base, capped = false;
  const max = ytd ? maxBaseFor(c.id, ytd.date) : null;
  if (max != null) { const room = Math.max(0, max - (+ytd.base || 0)); if (base > room) { erBase = round2(room); capped = true; } }
  return { base, employee: round2(base * eeRate / 100), employer: round2(erBase * erRate / 100), member: true, ...(capped && { capped: true }) };
}

/** Labels the screens, payslips and emails use. */
function labels(countryId) {
  const c = countryOf(countryId);
  return { country: c.id, country_name: c.name, fund: c.fund, fund_long: c.fund_long, tax: c.tax, tax_long: c.tax_long, tax_no: c.tax_no, tax_no_short: c.tax_no_short, fund_no: c.fund_no,
    currency: c.currency, fy_start: c.fy_start, timezones: c.timezones, leave: c.leave,
    authority: c.authority, tax_authority: c.tax_authority, base: c.base, employee_choice: c.employee_choice, employee_rates: c.employee_rates || [], start_ee: c.ee, start_er: c.er, bank_ph: c.bank_ph,
    employer_on_top: true };
}

/** The note on each pay line while this country's fund rates aren't checked (Australia and New Zealand). */
function payNotes(countryId, checked) {
  const c = countryOf(countryId), out = [];
  if (!checked && c.id !== 'FJ') out.push(`${c.fund_long} rates aren't checked yet: check them against ${c.authority} under Payroll rules and tick "I've checked these rates".`);
  return out;
}

/**
 * 2.7.0 the settings a country brings: currency, time zone, financial year start, fund rates and starting leave.
 * Currency and fund rates always follow the country. The time zone stays if it is already one of the new country's
 * (e.g. Perth), else it is the timezone asked for, else the country's first. The financial year and leave days only
 * change while they are still the previous country's starting values, so a business's own choices are kept.
 * s: the current settings; prevId: the country before; timezone: one the person chose (optional).
 */
function presetFor(id, s = {}, prevId = 'FJ', timezone = '') {
  const c = countryOf(id), p = countryOf(prevId), zones = c.timezones.map(z => z[0]);
  const out = { payroll_country: c.id, currency: c.currency, fnpf_employee_rate: String(c.ee), fnpf_employer_rate: String(c.er) };
  out.timezone = zones.includes(timezone) ? timezone : zones.includes(s.timezone) ? s.timezone : zones[0];
  if (!s.financial_year_start || s.financial_year_start === p.fy_start) out.financial_year_start = c.fy_start;
  if (!s.leave_annual_days || +s.leave_annual_days === p.leave.annual) out.leave_annual_days = String(c.leave.annual);
  if (!s.leave_sick_days || +s.leave_sick_days === p.leave.sick) out.leave_sick_days = String(c.leave.sick);
  return out;
}

// 2.8.1 New Zealand ESCT (employer superannuation contribution tax), Inland Revenue's Payroll calculations and business
// rules specification 2026-27 §5.20-5.21: the rate comes from the ESCT rate threshold amount (the person's salary or wages
// plus the employer's gross super contributions for the last tax year, 1 April - 31 March; for someone not employed all of
// that year, an estimate for the current year), is set at the start of the tax year and doesn't change until the next.
// ESCT = the employer contribution with the cents dropped × the rate, truncated to whole cents (IR340: $17.50 → $17 ×
// 10.5% = 1.785 → $1.78). The employer pays the net contribution to KiwiSaver and the ESCT to Inland Revenue.
const ESCT_BANDS = [[18720, 10.5], [64200, 17.5], [93720, 30], [216000, 33], [Infinity, 39]];
const ESCT_RATES = ESCT_BANDS.map(b => b[1]);
const esctRateFor = threshold => ESCT_BANDS.find(b => (+threshold || 0) <= b[0])[1];
const esctOf = (contribution, rate) => Math.floor(Math.round(Math.floor(Math.round((+contribution || 0) * 1e6) / 1e6) * (+rate || 0) / 100 * 1e6) / 1e4 + 1e-6) / 100;
/** The New Zealand tax year (1 April) a date is in. */
const nzYearStart = date => { const y = +String(date).slice(0, 4), md = String(date).slice(5); return `${md >= '04-01' ? y : y - 1}-04-01`; };

module.exports = { COUNTRIES, IDS, countryOf, contributions, labels, payNotes, isOvertime, presetFor, maxBaseFor, auYearStart, ESCT_BANDS, ESCT_RATES, esctRateFor, esctOf, nzYearStart };
