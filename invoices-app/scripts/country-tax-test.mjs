// Riyeser: the tax screens for a business outside India (src/utils/countryTax.js).
import { auResidentTax, auIncomeTax, taxPeriods, auFinancialYears, taxReturn } from '../src/utils/countryTax.js';
import { formatCurrency, setBusinessCountry, taxWord, getBaseCurrency } from '../src/utils.js';

let fails = 0;
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fails++; console.error('FAIL', msg, '\n  got', a, '\n  want', b); } };

// ATO resident rates. 2026-27: 15% band; $60,000 -> 4,020 + 4,500 = 8,520 (moneysmart.gov.au example).
eq(auResidentTax(60000, '2026-27'), 8520, '2026-27 $60k');
eq(auResidentTax(50000, '2026-27'), 5520, '2026-27 $50k');
eq(auResidentTax(18200, '2026-27'), 0, 'tax-free threshold');
eq(auResidentTax(45000, '2025-26'), 4288, '2025-26 top of 16% band');
eq(auResidentTax(135000, '2026-27'), 31020, '2026-27 $135k');
eq(auResidentTax(190000, '2026-27'), 51370, '2026-27 $190k');
eq(auResidentTax(45000, '2027-28'), 3752, '2027-28 14% band');
const sole = auIncomeTax({ kind: 'sole', profit: 50000, year: '2026-27' });
eq([sole.taxable, sole.incomeTax, sole.medicareLevy, sole.total], [50000, 5520, 1000, 6520], 'sole trader with Medicare levy');
const co = auIncomeTax({ kind: 'company', profit: 100000, baseRateEntity: true });
eq([co.incomeTax, co.total], [25000, 25000], 'base rate entity 25%');
eq(auIncomeTax({ kind: 'company', profit: 100000, baseRateEntity: false }).total, 30000, 'company 30%');
eq(auIncomeTax({ kind: 'sole', profit: -5000 }).total, 0, 'a loss pays nothing');

// Periods: BAS quarters and Australian financial years.
eq(taxPeriods('quarter', '2026-12-09', 2).map(p => [p.key, p.from, p.to]), [['2026-Q4', '2026-10-01', '2026-12-31'], ['2026-Q3', '2026-07-01', '2026-09-30']], 'quarters');
eq(taxPeriods('quarter', '2026-02-01', 2)[1].key, '2025-Q4', 'quarter before Q1 is last year Q4');
eq(taxPeriods('month', '2026-03-15', 2).map(p => p.to), ['2026-03-31', '2026-02-28'], 'months');
eq(auFinancialYears('2026-12-09', 2).map(y => [y.key, y.from, y.to]), [['2026-27', '2026-07-01', '2027-06-30'], ['2025-26', '2025-07-01', '2026-06-30']], 'FY from Dec');
eq(auFinancialYears('2026-03-01', 1)[0].key, '2025-26', 'FY from March');

// A BAS quarter: an invoice with $100 GST, a credit note with $10 GST, a bill with $30 GST, an expense with $5 GST.
const prep = {
  sales: [
    { invoiceType: 'tax-invoice', invoiceDate: '2026-10-05', totalAmount: 1100, totalTaxAmount: 100, data: {} },
    { invoiceType: 'credit-note', invoiceDate: '2026-11-01', totalAmount: 110, totalTaxAmount: 10, data: {} },
    { invoiceType: 'tax-invoice', invoiceDate: '2026-06-30', totalAmount: 999, totalTaxAmount: 99, data: {} },
  ],
  purchases: [{ date: '2026-10-10', totalAmount: 330, totalTax: 30 }],
  expenses: [{ date: '2026-12-01', amount: 55, gstAmount: 5 }],
  debitNotes: [],
};
const r = taxReturn(prep, { from: '2026-10-01', to: '2026-12-31' });
eq([r.salesTotal, r.taxOnSales, r.purchasesTotal, r.taxOnPurchases, r.net], [990, 90, 385, 35, 55], 'BAS worksheet');

// Money and tax wording follow the business's country.
eq(formatCurrency(1234.5), '₹1,234.50', 'scripts keep INR until a country is set');
setBusinessCountry('Australia');
eq([getBaseCurrency(), taxWord(), formatCurrency(1234.5)], ['AUD', 'GST', '$1,234.50'], 'Australia');
setBusinessCountry('United Kingdom');
eq([getBaseCurrency(), taxWord(), formatCurrency(10)], ['GBP', 'VAT', '£10.00'], 'United Kingdom');
setBusinessCountry('Fiji');
eq([getBaseCurrency(), taxWord()], ['FJD', 'VAT'], 'Fiji');
setBusinessCountry('India');
eq([getBaseCurrency(), taxWord(), formatCurrency(1234.5)], ['INR', 'GST', '₹1,234.50'], 'India');

if (fails) { console.error(`country-tax-test: ${fails} failed`); process.exit(1); }
console.log('country-tax-test: all passed');
