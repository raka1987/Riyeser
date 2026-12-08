// Riyeser Invoices - reports: profit and loss, the tax return worksheet, and
// income tax estimates. Pure; tested in tests/reports.test.mjs.
import { r2, documentTotals } from './money.mjs';
import { inRange } from './dates.mjs';
import { salesSign, totalsOf } from './ledger.mjs';

const billT = (b) => documentTotals(b.lines || [], { inclusive: !!b.inclusive });
const liveBills = (purchases, range) => purchases.filter((b) => (b.type || 'bill') === 'bill' && !b.cancelled && !b.deletedAt && inRange(b.date, range));

// Sales, purchases and expenses for a period, before tax.
export function profitAndLoss({ documents = [], purchases = [], expenses = [] }, range) {
  const sales = documents.filter((d) => salesSign(d) && inRange(d.date, range));
  const income = r2(sales.reduce((s, d) => s + salesSign(d) * totalsOf(d).net, 0));
  const bought = r2(liveBills(purchases, range).reduce((s, b) => s + billT(b).net, 0));
  const exp = expenses.filter((e) => !e.deletedAt && inRange(e.date, range));
  const spent = r2(exp.reduce((s, e) => s + (Number(e.amount) || 0) - (Number(e.taxAmount) || 0), 0));
  const byCategory = {};
  for (const e of exp) byCategory[e.category || 'Other'] = r2((byCategory[e.category || 'Other'] || 0) + (Number(e.amount) || 0) - (Number(e.taxAmount) || 0));
  return { income, purchases: bought, expenses: spent, profit: r2(income - bought - spent), byCategory };
}

// The sales tax worksheet: for Australia the BAS labels G1, 1A, G11 and 1B.
export function taxReturn({ documents = [], purchases = [], expenses = [] }, range) {
  const sales = documents.filter((d) => salesSign(d) && inRange(d.date, range));
  const bills = liveBills(purchases, range);
  const exp = expenses.filter((e) => !e.deletedAt && inRange(e.date, range));
  const G1 = r2(sales.reduce((s, d) => s + salesSign(d) * totalsOf(d).total, 0));
  const A1 = r2(sales.reduce((s, d) => s + salesSign(d) * totalsOf(d).tax, 0));
  const G11 = r2(bills.reduce((s, b) => s + billT(b).total, 0) + exp.reduce((s, e) => s + (Number(e.amount) || 0), 0));
  const B1 = r2(bills.reduce((s, b) => s + billT(b).tax, 0) + exp.reduce((s, e) => s + (Number(e.taxAmount) || 0), 0));
  const exportFree = r2(sales.reduce((s, d) => s + salesSign(d) * (totalsOf(d).taxes.find((t) => t.rate === 0)?.net || 0), 0));
  return { G1, A1, G11, B1, freeSales: exportFree, net: r2(A1 - B1), invoices: sales.length, bills: bills.length + exp.length };
}

// ---- Australian income tax (estimate) ------------------------------------------
// Resident rates without the Medicare levy (ATO; 2025-26 Budget: 16% -> 15% -> 14%).
const AU = {
  '2024-25': [[18200, 0], [45000, 0.16], [135000, 0.30], [190000, 0.37], [Infinity, 0.45]],
  '2025-26': [[18200, 0], [45000, 0.16], [135000, 0.30], [190000, 0.37], [Infinity, 0.45]],
  '2026-27': [[18200, 0], [45000, 0.15], [135000, 0.30], [190000, 0.37], [Infinity, 0.45]],
  '2027-28': [[18200, 0], [45000, 0.14], [135000, 0.30], [190000, 0.37], [Infinity, 0.45]],
};
export const AU_TAX_YEARS = Object.keys(AU);
export function auResidentTax(income, year) {
  const b = AU[year] || AU['2026-27'];
  let tax = 0; let lower = 0; const x = Math.max(0, Number(income) || 0);
  for (const [upper, rate] of b) { if (x > lower) tax += (Math.min(x, upper) - lower) * rate; lower = upper; }
  return r2(tax);
}
export function auIncomeTax({ kind = 'sole', profit = 0, otherIncome = 0, deductions = 0, year = '2026-27', baseRate = true } = {}) {
  if (kind === 'company') {
    const taxable = Math.max(0, r2(profit - deductions)); const rate = baseRate ? 0.25 : 0.30;
    return { taxable, incomeTax: r2(taxable * rate), medicare: 0, total: r2(taxable * rate), rate };
  }
  const taxable = Math.max(0, r2(Number(profit) + Number(otherIncome) - Number(deductions)));
  const incomeTax = auResidentTax(taxable, year); const medicare = r2(taxable * 0.02);
  return { taxable, incomeTax, medicare, total: r2(incomeTax + medicare) };
}
