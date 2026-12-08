// Riyeser: the tax screens for a business outside India (Australia first).
// Pure functions; tested in scripts/country-tax-test.mjs.
//
// - taxReturn(): the sales tax for a period (GST / VAT ...): tax on sales less
//   tax on purchases and expenses. For Australia the figures carry their BAS
//   labels (G1, 1A, 1B).
// - auIncomeTax(): an estimate of Australian income tax on a year's profit,
//   for a sole trader (resident individual rates + Medicare levy) or a company.

import { salesSign } from '../utils.js';
import { purchaseTotals } from './purchaseOrders.js';
import { purchaseReturnsTax } from './debitNotes.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const sum = (list, f) => r2(list.reduce((s, x) => s + (Number(f(x)) || 0), 0));
const inRange = (d, range) => !!d && String(d).slice(0, 10) >= range.from && String(d).slice(0, 10) <= range.to;

const purchaseTax = (p) => Number(p.totalTax) || (Array.isArray(p.items) && p.items.length ? purchaseTotals(p.items).tax : 0);

// prep: utils/overview.js prepare() - this business's records, in its own currency.
export function taxReturn(prep, range) {
  const sales = (prep.sales || []).filter((b) => inRange(b.invoiceDate, range));
  const purchases = (prep.purchases || []).filter((p) => inRange(p.date, range));
  const expenses = (prep.expenses || []).filter((e) => inRange(e.date, range));
  // Goods sent back to suppliers (debit notes) take their tax back off.
  const ret = purchaseReturnsTax(prep.debitNotes || [], (d) => inRange(d, range));
  const returnedTax = r2(ret.igst + ret.cgst + ret.sgst + ret.cess);
  const salesTotal = sum(sales, (b) => salesSign(b) * (Number(b.totalAmount) || 0));
  const taxOnSales = sum(sales, (b) => salesSign(b) * (Number(b.totalTaxAmount) || 0));
  const purchasesTotal = r2(sum(purchases, (p) => p.totalAmount) + sum(expenses, (e) => e.amount));
  const taxOnPurchases = r2(sum(purchases, purchaseTax) + sum(expenses, (e) => e.gstAmount) - returnedTax);
  return {
    invoices: sales.length,
    bills: purchases.length + expenses.length,
    salesTotal, taxOnSales, purchasesTotal, taxOnPurchases,
    net: r2(taxOnSales - taxOnPurchases),   // more than 0: to pay; less than 0: a refund
  };
}

// ---- Periods ------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(y, m, 0).getDate();   // m: 1-12
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The last `count` months or quarters up to today, newest first: { key, label, from, to }.
// Quarters are calendar quarters (Australia's BAS quarters: Jul-Sep, Oct-Dec, Jan-Mar, Apr-Jun).
export function taxPeriods(kind, today, count = 8) {
  const y0 = Number(today.slice(0, 4)); const m0 = Number(today.slice(5, 7));
  const out = [];
  if (kind === 'month') {
    for (let i = 0; i < count; i++) {
      const d = new Date(y0, m0 - 1 - i, 1); const y = d.getFullYear(); const m = d.getMonth() + 1;
      out.push({ key: `${y}-${pad(m)}`, label: `${MONTHS[m - 1]} ${y}`, from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay(y, m))}` });
    }
    return out;
  }
  const q0 = Math.floor((m0 - 1) / 3);
  for (let i = 0; i < count; i++) {
    const qi = q0 - i; const y = y0 + Math.floor(qi / 4); const q = ((qi % 4) + 4) % 4;
    const m1 = q * 3 + 1; const m3 = m1 + 2;
    out.push({ key: `${y}-Q${q + 1}`, label: `${MONTHS[m1 - 1]} – ${MONTHS[m3 - 1]} ${y}`, from: `${y}-${pad(m1)}-01`, to: `${y}-${pad(m3)}-${pad(lastDay(y, m3))}` });
  }
  return out;
}

// Australia's financial years (1 July - 30 June), newest first: { key: '2026-27', from, to }.
export function auFinancialYears(today, count = 3) {
  const y = Number(today.slice(0, 4)); const m = Number(today.slice(5, 7));
  const start = m >= 7 ? y : y - 1;
  return Array.from({ length: count }, (_, i) => {
    const s = start - i;
    return { key: `${s}-${String(s + 1).slice(2)}`, label: `FY ${s}-${String(s + 1).slice(2)} (1 Jul ${s} – 30 Jun ${s + 1})`, from: `${s}-07-01`, to: `${s + 1}-06-30` };
  });
}

// ---- Australian income tax (estimate) -----------------------------------------
// Resident individual rates, without the Medicare levy. Sole traders pay these
// on their business profit plus any other income.
// Sources: ATO "Tax rates - Australian resident"; 2025-26 Budget (16% -> 15% -> 14%).
const AU_RESIDENT = {
  '2024-25': [[18200, 0], [45000, 0.16], [135000, 0.30], [190000, 0.37], [Infinity, 0.45]],
  '2025-26': [[18200, 0], [45000, 0.16], [135000, 0.30], [190000, 0.37], [Infinity, 0.45]],
  '2026-27': [[18200, 0], [45000, 0.15], [135000, 0.30], [190000, 0.37], [Infinity, 0.45]],
  '2027-28': [[18200, 0], [45000, 0.14], [135000, 0.30], [190000, 0.37], [Infinity, 0.45]],
};
export const AU_YEARS = Object.keys(AU_RESIDENT);
export const MEDICARE_LEVY = 0.02;

export function auResidentTax(income, year) {
  const brackets = AU_RESIDENT[year] || AU_RESIDENT['2026-27'];
  let tax = 0; let lower = 0;
  const x = Math.max(0, Number(income) || 0);
  for (const [upper, rate] of brackets) {
    if (x > lower) tax += (Math.min(x, upper) - lower) * rate;
    lower = upper;
  }
  return r2(tax);
}

// kind: 'sole' (sole trader) or 'company' (base rate entity 25%, otherwise 30%).
export function auIncomeTax({ kind = 'sole', profit = 0, otherIncome = 0, deductions = 0, year = '2026-27', baseRateEntity = true, medicare = true } = {}) {
  if (kind === 'company') {
    const taxable = Math.max(0, r2(profit - deductions));
    const rate = baseRateEntity ? 0.25 : 0.30;
    const tax = r2(taxable * rate);
    return { taxable, incomeTax: tax, medicareLevy: 0, total: tax, rate };
  }
  const taxable = Math.max(0, r2(Number(profit) + Number(otherIncome) - Number(deductions)));
  const incomeTax = auResidentTax(taxable, year);
  // The levy is 2% of taxable income; low incomes pay less or none (not modelled: shown as a note).
  const medicareLevy = medicare ? r2(taxable * MEDICARE_LEVY) : 0;
  const total = r2(incomeTax + medicareLevy);
  return { taxable, incomeTax, medicareLevy, total, rate: taxable > 0 ? r2((total / taxable) * 100) / 100 : 0 };
}
