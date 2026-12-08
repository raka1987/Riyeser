// Riyeser: the Income Tax tab for a business outside India. Australia gets an
// estimate of the year's income tax on the business profit (sole trader rates
// plus the Medicare levy, or the company rate). Other countries are told that
// their rules are not built in yet. India keeps its own Income Tax screen.
import { useEffect, useMemo, useState } from 'react';
import { getAllBills, getAllPurchases, getAllExpenses, getAllDebitNotes, getProfile } from '../store';
import { formatCurrency, toLocalIsoDate } from '../utils';
import * as ov from '../utils/overview';
import { auFinancialYears, auIncomeTax } from '../utils/countryTax';
import PageHeader from './PageHeader';

const num = (v) => (v === '' || v === null || v === undefined ? 0 : Number(v) || 0);

export default function IncomeTaxAU() {
  const [data, setData] = useState(null);
  const today = toLocalIsoDate(new Date());
  const years = useMemo(() => auFinancialYears(today, 3), [today]);
  const [yearKey, setYearKey] = useState(years[0].key);
  const [kind, setKind] = useState('sole');
  const [otherIncome, setOtherIncome] = useState('');
  const [deductions, setDeductions] = useState('');
  const [baseRate, setBaseRate] = useState(true);

  useEffect(() => {
    let live = true;
    Promise.all([getAllBills(), getAllPurchases().catch(() => []), getAllExpenses().catch(() => []), getAllDebitNotes().catch(() => []), getProfile().catch(() => null)])
      .then(([bills, purchases, expenses, debitNotes, profile]) => { if (live) setData({ bills, purchases, expenses, debitNotes, profile }); })
      .catch(() => { if (live) setData({ bills: [], purchases: [], expenses: [], debitNotes: [], profile: null }); });
    return () => { live = false; };
  }, []);

  const country = data?.profile?.country || 'Australia';
  const year = years.find((y) => y.key === yearKey) || years[0];
  const prep = useMemo(() => (data ? ov.prepare({ ...data }) : null), [data]);
  // The year's profit as Profit & Loss counts it: sales before GST less purchases and expenses before GST.
  const pl = useMemo(() => {
    if (!prep) return null;
    const inYear = (d) => !!d && String(d).slice(0, 10) >= year.from && String(d).slice(0, 10) <= year.to;
    const sales = prep.sales.filter((b) => inYear(b.invoiceDate)).reduce((s, b) => s + ov.netSale(b), 0);
    const purchases = prep.purchases.filter((p) => inYear(p.date)).reduce((s, p) => s + (Number(p.totalAmount) || 0) - (Number(p.totalTax) || 0), 0);
    const expenses = prep.expenses.filter((e) => inYear(e.date)).reduce((s, e) => s + (Number(e.amount) || 0) - (Number(e.gstAmount) || 0), 0);
    const r = (n) => Math.round(n * 100) / 100;
    return { sales: r(sales), costs: r(purchases + expenses), profit: r(sales - purchases - expenses) };
  }, [prep, year]);

  const est = pl ? auIncomeTax({ kind, profit: pl.profit, otherIncome: num(otherIncome), deductions: num(deductions), year: year.key, baseRateEntity: baseRate }) : null;
  const money = (n) => formatCurrency(n, prep?.base || 'AUD');

  if (data && country !== 'Australia') {
    return (
      <div className="dashboard-container">
        <PageHeader title="Income Tax" subtitle="Income tax estimate" />
        <div className="glass-panel" style={{ padding: '1.25rem' }}>
          <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>Income tax rules for {country} aren&apos;t built in yet</h2>
          <p className="text-muted" style={{ marginBottom: 0 }}>
            Riyeser Invoices has income tax estimates for Australia so far, and more countries are on the way. Your profit for the year is under Reports → Profit &amp; loss; your accountant can work out the tax from it.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-container">
      <PageHeader title="Income Tax" subtitle="An estimate of this year's Australian income tax on your business profit" />
      <div className="glass-panel" style={{ padding: '1rem 1.25rem', display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>Financial year
          <select className="form-input" value={year.key} onChange={(e) => setYearKey(e.target.value)}>
            {years.map((y) => <option key={y.key} value={y.key}>{y.label}</option>)}
          </select>
        </label>
        <div role="radiogroup" aria-label="Business structure" style={{ display: 'flex', gap: 4 }}>
          {[['sole', 'Sole trader'], ['company', 'Company (Pty Ltd)']].map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={`btn ${kind === k ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setKind(k)}>{label}</button>
          ))}
        </div>
      </div>

      {!pl ? <div className="glass-panel" style={{ padding: '1.25rem', marginTop: '1rem' }}>Loading…</div> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: '1rem', marginTop: '1rem' }}>
          <div className="glass-panel" style={{ padding: '1.25rem' }}>
            <h2 style={{ marginTop: 0, fontSize: '1.05rem' }}>Your business this year</h2>
            <table className="data-table" style={{ width: '100%' }}><tbody>
              <tr><td>Sales (before GST)</td><td style={{ textAlign: 'right' }}>{money(pl.sales)}</td></tr>
              <tr><td>Purchases and expenses (before GST)</td><td style={{ textAlign: 'right' }}>−{money(pl.costs)}</td></tr>
              <tr><td><strong>Business profit</strong></td><td style={{ textAlign: 'right' }}><strong>{money(pl.profit)}</strong></td></tr>
            </tbody></table>
            <div className="form-group" style={{ marginTop: '1rem' }}>
              {kind === 'sole' && <>
                <label className="form-label" htmlFor="au-other">Other income (wages, interest…)</label>
                <input id="au-other" type="number" min="0" step="any" className="form-input" value={otherIncome} onChange={(e) => setOtherIncome(e.target.value)} placeholder="0" />
              </>}
              <label className="form-label" htmlFor="au-ded" style={{ marginTop: '0.75rem' }}>Other deductions not entered as expenses</label>
              <input id="au-ded" type="number" min="0" step="any" className="form-input" value={deductions} onChange={(e) => setDeductions(e.target.value)} placeholder="0" />
              {kind === 'company' && (
                <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', marginTop: '0.75rem', cursor: 'pointer' }}>
                  <input type="checkbox" checked={baseRate} onChange={(e) => setBaseRate(e.target.checked)} style={{ marginTop: 3 }} />
                  <span>Base rate entity (turnover under $50 million and mostly trading income): 25%. Untick for 30%.</span>
                </label>
              )}
            </div>
          </div>

          <div className="glass-panel" style={{ padding: '1.25rem' }}>
            <h2 style={{ marginTop: 0, fontSize: '1.05rem' }}>Estimated tax for FY {year.key}</h2>
            <table className="data-table" style={{ width: '100%' }}><tbody>
              <tr><td>Taxable income</td><td style={{ textAlign: 'right' }}>{money(est.taxable)}</td></tr>
              <tr><td>{kind === 'company' ? `Company tax (${Math.round(est.rate * 100)}%)` : 'Income tax (resident rates)'}</td><td style={{ textAlign: 'right' }}>{money(est.incomeTax)}</td></tr>
              {kind === 'sole' && <tr><td>Medicare levy (2%)</td><td style={{ textAlign: 'right' }}>{money(est.medicareLevy)}</td></tr>}
              <tr><td><strong>Estimated total</strong></td><td style={{ textAlign: 'right' }}><strong>{money(est.total)}</strong></td></tr>
            </tbody></table>
            <div className="notice notice-info" style={{ marginTop: '1rem' }}>
              <span>
                An estimate only, not tax advice. {kind === 'sole'
                  ? 'It uses the resident tax rates for the year and a flat 2% Medicare levy; it leaves out tax offsets, the Medicare levy reduction for low incomes, the Medicare levy surcharge, HELP repayments and PAYG instalments already paid.'
                  : 'It uses the company tax rate only; it leaves out franking, losses carried forward and PAYG instalments already paid.'}
                {' '}Check it with your accountant or the ATO.
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
