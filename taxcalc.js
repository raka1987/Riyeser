// 2.7.0 Income tax for Australia and New Zealand, from the official formulas (step 2 of Australian / New Zealand payroll).
// Fiji keeps the annual PAYE brackets in Settings (server.js annualTax); this file is only used for AU and NZ.
//
// AUSTRALIA: PAYG withholding, ATO "Schedule 1 – Statement of formulas for calculating amounts to be withheld", for
// payments made from 1 July 2026 (coefficients published 17 June 2026), and "Schedule 8 – Statement of formulas for
// calculating study and training support loans components", for payments made from 1 July 2026.
//   https://www.ato.gov.au/tax-rates-and-codes/payg-withholding-schedule-1-statement-of-formulas-for-calculating-amounts-to-be-withheld
// NEW ZEALAND: PAYE, Inland Revenue "Payroll calculations and business rules specification", 1 April 2026 – 31 March 2027
// (version 1.0, 24 March 2026): tax brackets, ACC earners' levy, IETC, secondary codes and student loans.
//   https://www.ird.govt.nz/digital-service-providers/services-catalogue/... (payroll-calculations-and-business-rules-specification.pdf)
//
// When a new tax year's rates are published, add a table here with its dates; pays outside every table's dates get a note.
// Not covered (each pay run says so where it matters): ATO Schedule 5 (back payments, bonuses), Schedule 7 (unused
// leave on termination), tax offsets claimed on a withholding declaration, Medicare levy adjustment for families;
// Inland Revenue extra pay rates (bonuses), special tax codes / tailored rates, CAE / EDW / NSW / WT / STC codes, ESCT.

const r6 = n => Math.round(n * 1e6) / 1e6;                  // remove floating-point noise before truncating or rounding
const dollarsDown = n => Math.floor(r6(n));                  // "ignore cents"
const nearestDollar = n => Math.floor(r6(n) + 0.5);          // to the nearest dollar, 50 cents rounded up
const centsDown = n => Math.floor(r6(n) * 100 + 1e-6) / 100; // truncate to whole cents (IRD)

// ---------------------------------------------------------------- Australia
// Weekly coefficients: [earnings less than, a, b]; the last row's limit is Infinity. a = 0 means nothing withheld.
const AU = {
  from: '2026-07-01', to: '2027-06-30', name: 'ATO Schedule 1 and Schedule 8 (payments from 1 July 2026)',
  scales: {
    1: [[188, 0.15, 0.15], [371, 0.2084, 11.0185], [515, 0.1790, 0.1066], [932, 0.3227, 74.1674], [2246, 0.3200, 71.6508], [3303, 0.3900, 228.8816], [Infinity, 0.4700, 493.1893]],
    2: [[362, 0, 0], [538, 0.15, 54.3462], [673, 0.25, 108.2135], [721, 0.17, 54.3473], [865, 0.1790, 60.8377], [1282, 0.3227, 185.1935], [2596, 0.3200, 181.7319], [3653, 0.3900, 363.4627], [Infinity, 0.4700, 655.7704]],
    3: [[2596, 0.30, 0.30], [3653, 0.37, 181.7308], [Infinity, 0.45, 474.0385]],
    5: [[362, 0, 0], [721, 0.15, 54.3462], [865, 0.1590, 60.8365], [1282, 0.3027, 185.1923], [2596, 0.3000, 181.7308], [3653, 0.3700, 363.4615], [Infinity, 0.4500, 655.7692]],
    6: [[362, 0, 0], [721, 0.15, 54.3462], [865, 0.1590, 60.8365], [908, 0.3027, 185.1923], [1135, 0.3527, 230.6135], [1282, 0.3127, 185.1923], [2596, 0.3100, 181.7308], [3653, 0.3800, 363.4615], [Infinity, 0.4600, 655.7692]],
  },
  noTfn: { resident: 0.47, foreign: 0.45 },   // Scale 4: no TFN provided
  // Schedule 8 STSL component (marginal): tax-free threshold claimed or foreign resident / not claimed
  stsl: {
    claimed: [[1337, 0, 0], [2494, 0.15, 200.5615], [3577, 0.17, 250.4527], [Infinity, 0.10, 0]],
    not_claimed: [[987, 0, 0], [2144, 0.15, 148.0615], [2727, 0.17, 190.9527], [Infinity, 0.10, 0]],
  },
};
const coeffY = (table, x) => { const row = table.find(r => x < r[0]); const y = row[1] * x - row[2]; return row[1] ? Math.max(0, y) : 0; };

/** The weekly equivalent x of a pay (whole dollars + 99 cents), and how to turn a weekly amount back into this pay's. */
function auPeriod(earnings, periods) {
  const E = Math.max(0, +earnings || 0), notes = [];
  if (periods === 52) return { x: dollarsDown(E) + 0.99, back: w => w, notes };
  if (periods === 26) return { x: dollarsDown(E / 2) + 0.99, back: w => w * 2, notes };
  if (periods === 12) {
    let m = r6(E); if (Math.round(m * 100) % 100 === 33) m = r6(m + 0.01);   // "if it ends in 33 cents, add one cent"
    return { x: dollarsDown(m * 3 / 13) + 0.99, back: w => nearestDollar(w * 13 / 3), notes };
  }
  // twice a month (24): the ATO publishes no method; worked out from the weekly equivalent (pay × 24 ÷ 52)
  notes.push("The ATO has no withholding method for paying twice a month: worked out from the weekly equivalent. Check it, or pay weekly, fortnightly or monthly.");
  return { x: dollarsDown(E * periods / 52) + 0.99, back: w => nearestDollar(w * 52 / periods), notes };
}

/**
 * PAYG withholding for one pay. p: { tfn: bool, tfn_applied: bool, resident: 'resident'|'foreign', tft: bool (tax-free
 * threshold claimed), medicare: 'none'|'half'|'full', stsl: bool }. Returns { tax (whole dollars, includes the study
 * loan component), stsl (the study loan part of it), scale, notes }.
 */
function auWithholding(earnings, periods, p = {}) {
  const notes = [], E = Math.max(0, +earnings || 0);
  const foreign = p.resident === 'foreign';
  if (!p.tfn && !p.tfn_applied) {
    const rate = foreign ? AU.noTfn.foreign : AU.noTfn.resident;
    notes.push(`No TFN on their Staff record: ${Math.round(rate * 100)}% withheld (ATO scale 4). Add their TFN, or tick "Applied for a TFN" for up to 28 days.`);
    return { tax: dollarsDown(dollarsDown(E) * rate), stsl: 0, scale: 4, notes };
  }
  let scale = foreign ? 3 : p.tft === false ? 1 : 2;
  if (!foreign && (p.medicare === 'full' || p.medicare === 'half')) {
    if (scale === 2) scale = p.medicare === 'full' ? 5 : 6;
    else notes.push('A Medicare levy exemption needs the tax-free threshold claimed (ATO scales 5 and 6): scale 1 used.');
  }
  const P = auPeriod(E, periods); notes.push(...P.notes);
  const wTax = nearestDollar(coeffY(AU.scales[scale], P.x));
  let wStsl = 0;
  if (p.stsl) wStsl = nearestDollar(coeffY(scale === 1 ? AU.stsl.not_claimed : AU.stsl.claimed, P.x));
  const tax = P.back(wTax), stsl = P.back(wStsl);
  return { tax: tax + stsl, stsl, scale, notes };
}

// ---------------------------------------------------------------- New Zealand
const NZ = {
  from: '2026-04-01', to: '2027-03-31', name: 'Inland Revenue payroll specification 2026–27',
  // annual income (whole dollars) → tax: [up to, rate, less]
  brackets: [[15600, 0.105, 0], [53500, 0.175, 1092], [78100, 0.30, 7779.5], [180000, 0.33, 10122.5], [Infinity, 0.39, 20922.5]],
  acc: { rate: 0.0175, max_earnings: 156641, max_levy: 2741.22 },
  ietc: { from: 24000, full_to: 66000, end: 70000, amount: 520, abate: 0.13 },
  secondary: { SB: 0.1225, S: 0.1925, SH: 0.3175, ST: 0.3475, SA: 0.4075, ND: 0.4675 },   // these include the ACC levy
  student_loan: { rate: 0.12, annual_threshold: 24128, threshold: { 52: 464, 26: 928, 13: 1856, 12: 2010.66 } },
};
const NZ_CODES = ['M', 'ME', 'SB', 'S', 'SH', 'ST', 'SA', 'ND'];

/** PAYE (including the ACC earners' levy) and the student loan deduction for one pay. p: { code, student_loan: bool } */
function nzPaye(earnings, periods, p = {}) {
  const notes = [], E = Math.max(0, +earnings || 0);
  let code = String(p.code || '').toUpperCase();
  if (!NZ_CODES.includes(code)) { notes.push('No tax code on their Staff record: ND (non-declaration, 45% plus ACC) used, as Inland Revenue requires. Choose their tax code from their IR330.'); code = 'ND'; }
  if (![52, 26, 13, 12].includes(periods)) notes.push("Inland Revenue's PAYE rules cover weekly, fortnightly, four-weekly and monthly pay: twice a month is worked out the same way (× 24). Check it.");
  const whole = dollarsDown(E);
  let paye, sl = 0;
  if (code === 'M' || code === 'ME') {
    const annual = dollarsDown(E * periods);
    const b = NZ.brackets.find(x => annual <= x[0]);
    const tax = annual * b[1] - b[2];
    const acc = annual >= NZ.acc.max_earnings ? NZ.acc.max_levy : annual * NZ.acc.rate;
    let ietc = 0;
    if (code === 'ME') { const I = NZ.ietc; ietc = annual < I.from || annual >= I.end ? 0 : annual <= I.full_to ? I.amount : Math.max(0, I.amount - (annual - I.full_to) * I.abate); }
    const weekly = centsDown(Math.max(0, tax + acc - ietc) / 52);
    paye = periods === 52 ? weekly : centsDown(weekly * 52 / periods);
    if (p.student_loan) { const thr = NZ.student_loan.threshold[periods] || centsDown(NZ.student_loan.annual_threshold / periods); if (whole > thr) sl = centsDown((whole - thr) * NZ.student_loan.rate); }
  } else {
    paye = centsDown(whole * NZ.secondary[code]);
    if (p.student_loan) sl = centsDown(whole * NZ.student_loan.rate);
  }
  return { tax: paye, student_loan: sl, code, notes };
}

// ---------------------------------------------------------------- both
const TABLES = { AU, NZ };
/** A note when the pay's date is outside the dates the built-in rates are for. */
function dateNote(country, date) {
  const T = TABLES[country]; if (!T || !date) return '';
  if (date < T.from) return `These pays use ${T.name}. Pays before ${T.from} were taxed at earlier rates: check any amount for those dates.`;
  if (date > T.to) return `Riyeser Payroll has ${T.name}, which may be out of date for pays after ${T.to}. Update Riyeser Payroll, and check the amounts.`;
  return '';
}

/** Tax for one person and pay in AU or NZ. person: the staff record (users row). Returns { tax, study_loan_deduction, notes, detail } */
function incomeTax(country, earnings, periods, person = {}, date = '') {
  const notes = []; const dn = dateNote(country, date); if (dn) notes.push(dn);
  if (country === 'AU') {
    const r = auWithholding(earnings, periods, { tfn: !!String(person.tin || '').trim(), tfn_applied: !!person.tax_tfn_applied, resident: person.tax_resident === 'foreign' ? 'foreign' : 'resident',
      tft: person.tax_tft === null || person.tax_tft === undefined ? true : !!person.tax_tft, medicare: person.tax_medicare || 'none', stsl: !!person.tax_stsl });
    return { tax: r.tax, study_loan_deduction: 0, notes: [...notes, ...r.notes], detail: { scale: r.scale, stsl: r.stsl } };
  }
  if (country === 'NZ') {
    const r = nzPaye(earnings, periods, { code: person.tax_code, student_loan: !!person.tax_sl });
    return { tax: r.tax, study_loan_deduction: r.student_loan, notes: [...notes, ...r.notes], detail: { code: r.code } };
  }
  return null;
}

module.exports = { AU, NZ, NZ_CODES, auWithholding, nzPaye, incomeTax, dateNote, _: { dollarsDown, nearestDollar, centsDown, auPeriod } };
