// 2.7.0 Australian PAYG withholding and New Zealand PAYE (taxcalc.js), checked against the official examples and tables
const test = require('node:test'), assert = require('node:assert');
const T = require('../taxcalc');

// ---------- Australia: ATO Schedule 1 / Schedule 8, payments from 1 July 2026
const AU = (e, per, p = {}) => T.auWithholding(e, per, { tfn: true, resident: 'resident', tft: true, medicare: 'none', stsl: false, ...p });

test('ATO weekly tax table example: $563 a week, $33 with the tax-free threshold, $108 without', () => {
  assert.equal(AU(563, 52).tax, 33); assert.equal(AU(563, 52).scale, 2);
  assert.equal(AU(563, 52, { tft: false }).tax, 108); assert.equal(AU(563, 52, { tft: false }).scale, 1);
  assert.equal(AU(563.95, 52).tax, 33);   // cents are ignored
});

test('scale 2: nothing withheld under $362 a week', () => { assert.equal(AU(361, 52).tax, 0); assert.equal(AU(0, 52).tax, 0); });

test('the coefficients join up at every threshold (each scale is continuous to within a dollar)', () => {
  for (const [s, rows] of Object.entries(T.AU.scales)) for (let i = 0; i < rows.length - 1; i++) {
    const x = rows[i][0], [, a1, b1] = rows[i], [, a2, b2] = rows[i + 1];
    if (!a1) continue;
    assert.ok(Math.abs((a1 * x - b1) - (a2 * x - b2)) < 1, `scale ${s} at ${x}`);
  }
});

test('scale 3 foreign resident, scale 5 / 6 Medicare exemptions', () => {
  assert.equal(AU(1000, 52, { resident: 'foreign' }).scale, 3);
  assert.equal(AU(1000, 52, { resident: 'foreign' }).tax, Math.floor(0.30 * 1000.99 - 0.30 + 0.5));
  assert.equal(AU(1000, 52, { medicare: 'full' }).scale, 5);
  assert.equal(AU(1000, 52, { medicare: 'half' }).scale, 6);
  assert.ok(AU(1000, 52, { medicare: 'full' }).tax < AU(1000, 52, { medicare: 'half' }).tax);
  assert.ok(AU(1000, 52, { medicare: 'half' }).tax < AU(1000, 52).tax);
  // without the tax-free threshold a Medicare exemption can't use scale 5 / 6: scale 1 and a note
  const r = AU(1000, 52, { medicare: 'full', tft: false }); assert.equal(r.scale, 1); assert.match(r.notes[0], /scale 1 used/);
});

test('scale 4: no TFN, 47% (resident) or 45% (foreign) of whole dollars, cents ignored', () => {
  const r = T.auWithholding(1000.75, 52, { tfn: false, resident: 'resident' }); assert.equal(r.tax, 470); assert.equal(r.scale, 4); assert.match(r.notes[0], /No TFN/);
  assert.equal(T.auWithholding(999, 26, { tfn: false, resident: 'foreign' }).tax, 449);
  // applied for a TFN: normal scale for now
  assert.equal(T.auWithholding(563, 52, { tfn: false, tfn_applied: true, tft: true }).tax, 33);
  // no study loan component without a TFN
  assert.equal(T.auWithholding(3000, 52, { tfn: false, stsl: true }).stsl, 0);
});

test('fortnightly = weekly equivalent (half, cents ignored) × 2; monthly = × 3 ÷ 13 and back × 13 ÷ 3 to the dollar', () => {
  assert.equal(AU(1126, 26).tax, 66);                 // $563 a week → $33 × 2
  assert.equal(AU(1127.98, 26).tax, 66);              // 563.99 → still $563 a week
  const m = AU(2439.67, 12);                          // × 3 ÷ 13 = 563.0007 → $563 a week → 33 × 13 ÷ 3 = 143
  assert.equal(m.tax, 143);
  assert.equal(T._.auPeriod(2439.33, 12).x, T._.dollarsDown((2439.34) * 3 / 13) + 0.99);   // 33 cents: add one cent
});

test('ATO Schedule 8 worked examples: study and training support loan component', () => {
  assert.equal(AU(2608.36, 52, { stsl: true }).stsl, 193);                 // example 1: weekly, threshold claimed
  assert.equal(AU(4409.75, 26, { stsl: true }).stsl, 260);                 // example 2: fortnightly
  assert.equal(AU(10627.88, 12, { stsl: true, tft: false }).stsl, 979);    // example 3: monthly, threshold not claimed
  assert.equal(AU(1336, 52, { stsl: true }).stsl, 0);                      // under the threshold
  // the component is part of the amount withheld
  assert.equal(AU(2608.36, 52, { stsl: true }).tax, AU(2608.36, 52).tax + 193);
});

test('twice a month has no ATO method: worked out from the weekly equivalent, with a note', () => {
  const r = AU(2439.67, 24); assert.ok(r.tax > 0); assert.match(r.notes[0], /twice a month/);
});

// ---------- New Zealand: Inland Revenue 2026–27
test('IR340 weekly table (1 April 2026): $500 → M 75.25, ME 65.25, student loan 4.32; $400 → 56.00 both', () => {
  assert.equal(T.nzPaye(500, 52, { code: 'M' }).tax, 75.25);
  assert.equal(T.nzPaye(500, 52, { code: 'ME' }).tax, 65.25);
  assert.equal(T.nzPaye(500, 52, { code: 'M', student_loan: true }).student_loan, 4.32);
  assert.equal(T.nzPaye(400, 52, { code: 'M' }).tax, 56);
  assert.equal(T.nzPaye(400, 52, { code: 'ME' }).tax, 56);
  assert.equal(T.nzPaye(400, 52, { code: 'M', student_loan: true }).student_loan, 0);   // under $464 a week
});

test('M code: annualised, brackets, ACC levy, weekly truncated to cents, other periods from the weekly figure', () => {
  // $1,000 a week: 52,000 × 17.5% − 1,092 = 8,008; ACC 910; 8,918 ÷ 52 = 171.50
  assert.equal(T.nzPaye(1000, 52, { code: 'M' }).tax, 171.5);
  // $2,000 a fortnight: the same annual income → 171.50 × 2
  assert.equal(T.nzPaye(2000, 26, { code: 'M' }).tax, 343);
  // monthly $5,000: 60,000 × 30% − 7,779.50 = 10,220.50; ACC 1,050; 11,270.50 ÷ 52 = 216.74 (truncated); × 52 ÷ 12 = 939.2066 → 939.20
  assert.equal(T.nzPaye(5000, 12, { code: 'M' }).tax, 939.2);
  // ACC is capped at $2,741.22 a year
  const hi = T.nzPaye(5000, 52, { code: 'M' }).tax;   // 260,000: 260,000 × 39% − 20,922.50 = 80,477.50 + 2,741.22 = 83,218.72 ÷ 52 = 1600.36
  assert.equal(hi, 1600.36);
});

test('ME: the independent earner tax credit, $520 a year from $24,000 to $66,000, abating to nothing at $70,000', () => {
  const m = T.nzPaye(1000, 52, { code: 'M' }).tax, me = T.nzPaye(1000, 52, { code: 'ME' }).tax;
  assert.equal(Math.round((m - me) * 100), 1000);                            // 520 ÷ 52 = 10.00
  assert.equal(T.nzPaye(1400, 52, { code: 'ME' }).tax, T.nzPaye(1400, 52, { code: 'M' }).tax);   // 72,800: none
});

test('secondary codes and ND: flat rates including ACC, whole dollars, truncated to cents', () => {
  assert.equal(T.nzPaye(300.99, 52, { code: 'SB' }).tax, 36.75);   // 300 × 12.25%
  assert.equal(T.nzPaye(300, 52, { code: 'S' }).tax, 57.75);
  assert.equal(T.nzPaye(300, 52, { code: 'SH' }).tax, 95.25);
  assert.equal(T.nzPaye(300, 52, { code: 'ST' }).tax, 104.25);
  assert.equal(T.nzPaye(300, 52, { code: 'SA' }).tax, 122.25);
  assert.equal(T.nzPaye(300, 52, { code: 'ND' }).tax, 140.25);
  assert.equal(T.nzPaye(300, 52, { code: 'S', student_loan: true }).student_loan, 36);   // 12% of all of it on a secondary code
});

test('no tax code: ND with a note (Inland Revenue rule)', () => {
  const r = T.nzPaye(300, 52, {}); assert.equal(r.code, 'ND'); assert.equal(r.tax, 140.25); assert.match(r.notes[0], /ND/);
});

test('student loan thresholds per pay period', () => {
  assert.equal(T.nzPaye(1000, 26, { code: 'M', student_loan: true }).student_loan, 8.64);    // (1000 − 928) × 12%
  assert.equal(T.nzPaye(2100.5, 12, { code: 'M', student_loan: true }).student_loan, 10.72); // (2100 − 2010.66) × 12% = 10.7208
});

// ---------- dates and the staff record
test('pays outside the built-in tables\' dates get a note', () => {
  assert.equal(T.dateNote('AU', '2026-12-03'), ''); assert.match(T.dateNote('AU', '2026-06-30'), /earlier rates/); assert.match(T.dateNote('AU', '2027-07-01'), /Update Riyeser Payroll/);
  assert.equal(T.dateNote('NZ', '2027-03-31'), ''); assert.match(T.dateNote('NZ', '2027-04-01'), /out of date/);
});

test('incomeTax reads the staff record: TFN from the tax number, tax-free threshold on unless unticked, NZ code and student loan', () => {
  assert.equal(T.incomeTax('AU', 563, 52, { tin: '123 456 782' }, '2026-12-01').tax, 33);
  assert.equal(T.incomeTax('AU', 563, 52, { tin: '123 456 782', tax_tft: 0 }, '2026-12-01').tax, 108);
  assert.equal(T.incomeTax('AU', 563, 52, { tin: '' }, '2026-12-01').tax, 264);   // 47% of 563
  const nz = T.incomeTax('NZ', 500, 52, { tax_code: 'M', tax_sl: 1 }, '2026-12-01');
  assert.equal(nz.tax, 75.25); assert.equal(nz.study_loan_deduction, 4.32);
  assert.equal(T.incomeTax('FJ', 500, 52, {}), null);
});

// ---------- the official printed tables, row by row
test('ATO weekly tax table (NAT 1005, payments from 1 July 2026): every band, both columns', () => {
  const rows = [[100, 0, 15], [250, 0, 41], [361, 0, 64], [362, 0, 65], [450, 13, 81], [537, 26, 99], [538, 27, 100], [600, 42, 120], [672, 60, 143], [673, 60, 143], [720, 68, 158], [721, 68, 159],
    [800, 83, 184], [864, 94, 205], [865, 94, 205], [1000, 138, 249], [1281, 229, 339], [1282, 229, 339], [1500, 299, 409], [2000, 459, 569], [2595, 649, 784], [2596, 649, 784], [3000, 807, 942]];
  for (const [e, withTft, noTft] of rows) {
    assert.equal(AU(e, 52).tax, withTft, `$${e} with the tax-free threshold`);
    assert.equal(AU(e, 52, { tft: false }).tax, noTft, `$${e} without`);
  }
});

test('IR340 (1 April 2026): weekly and fortnightly M / ME / student loan rows, and the secondary-code student loan', () => {
  const weekly = [[3110, 884.35, 317.52], [3170, 904.15, 324.72], [3230, 923.95, 331.92], [3290, 943.75, 339.12], [3350, 963.55, 346.32], [3410, 983.35, 353.52],
    [3470, 1003.66, 360.72], [3530, 1027.06, 367.92], [3590, 1050.46, 375.12], [3650, 1073.86, 382.32], [3710, 1097.26, 389.52], [3770, 1120.66, 396.72]];
  const fortnightly = [[3202, 723.36, 272.88], [3280, 750.46, 282.24], [3360, 778.26, 291.84], [3440, 806.06, 301.44], [3520, 833.86, 311.04], [3600, 861.66, 320.64],
    [3680, 889.46, 330.24], [3760, 917.26, 339.84], [3840, 945.06, 349.44], [3920, 972.86, 359.04], [4000, 1000.66, 368.64], [4080, 1028.46, 378.24],
    [7510, 2229.62, 789.84], [7540, 2241.32, 793.44], [7600, 2264.72, 800.64], [7692, 2300.6, 811.68]];
  for (const [per, rows] of [[52, weekly], [26, fortnightly]]) for (const [e, paye, sl] of rows) {
    const m = T.nzPaye(e, per, { code: 'M', student_loan: true });
    assert.equal(m.tax, paye, `M $${e} (${per})`); assert.equal(m.student_loan, sl, `SL $${e} (${per})`);
    assert.equal(T.nzPaye(e, per, { code: 'ME' }).tax, paye, `ME $${e} (${per}): over $70,000 a year, no IETC`);
  }
  for (const [e, sl] of [[3287, 394.44], [3519, 422.28], [3796, 455.52]]) assert.equal(T.nzPaye(e, 52, { code: 'S', student_loan: true }).student_loan, sl);
});
