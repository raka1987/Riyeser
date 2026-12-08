// Riyeser: the "GST Returns" tab for a business outside India - the tax on
// sales less the tax on purchases and expenses, by quarter or month. For an
// Australian business the figures carry their BAS labels (G1, 1A, 1B).
// India keeps its own GST Returns screen (GSTR-1 / 3B).
import { useEffect, useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { getAllBills, getAllPurchases, getAllExpenses, getAllDebitNotes, getProfile } from '../store';
import { formatCurrency, getCountryConfig, taxWord, toLocalIsoDate } from '../utils';
import * as ov from '../utils/overview';
import PageHeader from './PageHeader';
import { taxReturn, taxPeriods } from '../utils/countryTax';

export default function TaxSummary({ onOpenPurchases }) {
  const [data, setData] = useState(null);
  const [kind, setKind] = useState('quarter');
  const [periodKey, setPeriodKey] = useState('');
  const today = toLocalIsoDate(new Date());

  useEffect(() => {
    let live = true;
    Promise.all([getAllBills(), getAllPurchases().catch(() => []), getAllExpenses().catch(() => []), getAllDebitNotes().catch(() => []), getProfile().catch(() => null)])
      .then(([bills, purchases, expenses, debitNotes, profile]) => { if (live) setData({ bills, purchases, expenses, debitNotes, profile }); })
      .catch(() => { if (live) setData({ bills: [], purchases: [], expenses: [], debitNotes: [], profile: null }); });
    return () => { live = false; };
  }, []);

  const periods = useMemo(() => taxPeriods(kind, today, kind === 'month' ? 12 : 8), [kind, today]);
  const period = periods.find((p) => p.key === periodKey) || periods[0];
  const prep = useMemo(() => (data ? ov.prepare({ ...data }) : null), [data]);
  const r = useMemo(() => (prep ? taxReturn(prep, period) : null), [prep, period]);

  const country = data?.profile?.country || 'Australia';
  const cc = getCountryConfig(country);
  const au = country === 'Australia';
  const tw = taxWord();
  const money = (n) => formatCurrency(n, prep?.base);

  const rows = r ? [
    { label: au ? 'G1 · Total sales (including GST)' : `Total sales (including ${tw})`, value: r.salesTotal, note: `${r.invoices} invoice${r.invoices === 1 ? '' : 's'} and credit notes` },
    { label: au ? '1A · GST on sales' : `${tw} on sales`, value: r.taxOnSales, strong: true },
    { label: au ? 'G10 + G11 · Purchases and expenses (including GST)' : `Purchases and expenses (including ${tw})`, value: r.purchasesTotal, note: `${r.bills} bill${r.bills === 1 ? '' : 's'} and expenses` },
    { label: au ? '1B · GST on purchases' : `${tw} on purchases (credits)`, value: r.taxOnPurchases, strong: true },
  ] : [];

  return (
    <div className="dashboard-container">
      <PageHeader title={`${tw} Returns`}
        subtitle={au ? 'Your GST for each BAS period, from your invoices, bills and expenses.' : `Your ${tw} for each period, from your invoices, bills and expenses.`}
        primary={<button type="button" className="btn btn-secondary" onClick={() => window.print()} title="Print this summary"><Printer size={16} /> Print</button>} />
      <p className="text-muted" style={{ margin: '0 0 1rem' }}>
        {au ? 'Your GST for each BAS period, worked out from your invoices, bills and expenses.' : `Your ${tw} for each period, worked out from your invoices, bills and expenses.`}
      </p>

      <div className="glass-panel" style={{ padding: '1rem 1.25rem', display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <div role="tablist" aria-label="Period type" style={{ display: 'flex', gap: 4 }}>
          {[['quarter', au ? 'Quarterly BAS' : 'By quarter'], ['month', au ? 'Monthly BAS' : 'By month']].map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} className={`btn ${kind === k ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => { setKind(k); setPeriodKey(''); }}>{label}</button>
          ))}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>Period
          <select className="form-input" value={period.key} onChange={(e) => setPeriodKey(e.target.value)} style={{ minWidth: 200 }}>
            {periods.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </label>
        <span className="text-muted" style={{ fontSize: '0.85rem' }}>Amounts in {cc.currency}</span>
      </div>

      {!r ? <div className="glass-panel" style={{ padding: '1.25rem', marginTop: '1rem' }}>Loading…</div> : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginTop: '1rem' }}>
            <div className="glass-panel" style={{ padding: '1rem 1.25rem' }}><p className="stat-label">{tw} on sales</p><h2 className="stat-value">{money(r.taxOnSales)}</h2></div>
            <div className="glass-panel" style={{ padding: '1rem 1.25rem' }}><p className="stat-label">{tw} credits on purchases</p><h2 className="stat-value">{money(r.taxOnPurchases)}</h2></div>
            <div className="glass-panel" style={{ padding: '1rem 1.25rem' }}>
              <p className="stat-label">{r.net >= 0 ? `${tw} to pay` : `${tw} refund due to you`}</p>
              <h2 className="stat-value" style={{ color: r.net >= 0 ? 'var(--text-primary)' : 'var(--success, #137333)' }}>{money(Math.abs(r.net))}</h2>
            </div>
          </div>

          <div className="glass-panel" style={{ marginTop: '1rem', overflow: 'hidden' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead><tr><th>{au ? 'BAS label' : 'Line'}</th><th style={{ textAlign: 'right' }}>{period.label}</th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label}>
                    <td>{row.strong ? <strong>{row.label}</strong> : row.label}{row.note && <div className="text-muted" style={{ fontSize: '0.8rem' }}>{row.note}</div>}</td>
                    <td style={{ textAlign: 'right', fontWeight: row.strong ? 700 : 400 }}>{money(row.value)}</td>
                  </tr>
                ))}
                <tr>
                  <td><strong>{au ? (r.net >= 0 ? '1A less 1B · GST to pay' : '1A less 1B · GST refund') : (r.net >= 0 ? `${tw} to pay` : `${tw} refund`)}</strong></td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{money(Math.abs(r.net))}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="notice notice-info" style={{ marginTop: '1rem' }}>
            <span>
              {au
                ? <>This is a worksheet to help you fill in your BAS; it is not lodged for you. Check it with your accountant or registered BAS agent, then lodge through ATO Online services or your agent. </>
                : <>This is a summary to help you fill in your {tw} return; it is not filed for you. Check it with your accountant before you file. </>}
              Bills you haven&apos;t entered aren&apos;t counted: add them under <button type="button" className="btn-link" onClick={onOpenPurchases}>Purchases</button> or Expenses.
            </span>
          </div>
        </>
      )}
    </div>
  );
}
