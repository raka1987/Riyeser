// Riyeser Invoices - Reports: overview, profit and loss, who owes you, clients and products.
import { useMemo, useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar } from '../app.jsx';
import { useData } from '../data.jsx';
import { Money, Select, Empty } from '../parts/ui.jsx';
import { profitAndLoss } from '../../shared/reports.mjs';
import { ageing, salesSign } from '../../shared/ledger.mjs';
import { financialYears, periods, inRange, addDays, MONTH_NAMES } from '../../shared/dates.mjs';
import { r2, money } from '../../shared/money.mjs';

function Bars({ rows, currency }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))`, gap: 8, alignItems: 'end', height: 180, borderBottom: '1px solid var(--line)', padding: '0 4px' }}>
      {rows.map((r) => (
        <div key={r.label} title={`${r.label}: ${money(r.value, currency)}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
          <div style={{ width: '70%', maxWidth: 34, height: `${(Math.max(0, r.value) / max) * 100}%`, minHeight: r.value > 0 ? 3 : 0, background: 'var(--brand)', borderRadius: '4px 4px 0 0' }} />
        </div>
      ))}
    </div>
  );
}

export default function Reports() {
  const data = useData();
  const { docs, items = [], country, today, currency } = data;
  const fys = financialYears(today, country.fyStartMonth, 4);
  const [tab, setTab] = useState('overview');
  const [period, setPeriod] = useState(fys[0].key);
  const range = period === 'month' ? { from: `${today.slice(0, 7)}-01`, to: today } : period === 'quarter' ? periods('quarter', today, 1)[0] : period === 'last12' ? { from: addDays(today, -365), to: today } : fys.find((f) => f.key === period);
  const pl = useMemo(() => profitAndLoss(data, range), [data, range]);
  const months = periods('month', range.to > today ? today : range.to, 12).reverse().filter((m) => m.to >= range.from);
  const monthly = months.map((m) => ({ label: MONTH_NAMES[Number(m.key.slice(5)) - 1], value: profitAndLoss(data, m).income, pl: profitAndLoss(data, m) }));
  const age = ageing(docs, today);
  const owedTotal = r2(Object.values(age).reduce((s, v) => s + v, 0));
  const sales = docs.filter((d) => salesSign(d) && inRange(d.date, range));
  const byClient = Object.values(sales.reduce((acc, d) => { const k = d.customer?.name || 'No name'; acc[k] = acc[k] || { name: k, value: 0, count: 0 }; acc[k].value = r2(acc[k].value + salesSign(d) * d.totals.net); acc[k].count += 1; return acc; }, {})).sort((a, b) => b.value - a.value);
  const byItem = Object.values(sales.reduce((acc, d) => { for (const l of d.lines || []) { const k = l.name || 'Other'; acc[k] = acc[k] || { name: k, qty: 0, value: 0 }; acc[k].qty = r2(acc[k].qty + salesSign(d) * (Number(l.qty) || 0)); acc[k].value = r2(acc[k].value + salesSign(d) * (Number(l.qty) || 0) * (Number(l.price) || 0)); } return acc; }, {})).sort((a, b) => b.value - a.value);
  const owing = docs.filter((d) => d.type === 'invoice' && !d.cancelled && d.balance > 0.004).sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  const TABS = [['overview', 'Overview'], ['pl', 'Profit & loss'], ['owed', 'Who owes you'], ['clients', 'Clients'], ['products', 'Products']];
  return (
    <>
      <PageBar title="Reports" meta={range.label || `${range.from} – ${range.to}`}>
        <div style={{ width: 190 }}><Select value={period} onChange={setPeriod} aria-label="Period" options={[...fys.map((f) => [f.key, f.label]), ['quarter', 'This quarter'], ['month', 'This month'], ['last12', 'Last 12 months']]} /></div>
        <button type="button" className="btn" onClick={() => window.print()}><Icon name="print" />Print</button>
      </PageBar>
      <div className="tabs no-print">{TABS.map(([k, l]) => <button key={k} type="button" className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>

      {tab === 'overview' && <>
        <div className="grid4">
          <div className="card tile"><div><div className="lbl">Sales (before {data.taxName})</div><div className="val"><Money value={pl.income} /></div></div></div>
          <div className="card tile"><div><div className="lbl">Costs (purchases + expenses)</div><div className="val"><Money value={r2(pl.purchases + pl.expenses)} /></div></div></div>
          <div className="card tile"><div><div className="lbl">Profit</div><div className="val" style={{ color: pl.profit < 0 ? 'var(--bad)' : undefined }}><Money value={pl.profit} /></div></div></div>
          <div className="card tile"><div><div className="lbl">Owed to you now</div><div className="val"><Money value={owedTotal} /></div></div></div>
        </div>
        <section className="card pad"><h2 style={{ fontSize: 16, marginBottom: 12 }}>Sales by month (before {data.taxName})</h2><Bars rows={monthly} currency={currency} />
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${monthly.length}, minmax(0, 1fr))`, gap: 8, fontSize: 12, color: 'var(--muted)', textAlign: 'center', marginTop: 6 }}>{monthly.map((m) => <span key={m.label}>{m.label}</span>)}</div></section>
      </>}

      {tab === 'pl' && <section className="card pad" style={{ maxWidth: 720 }}>
        <h2 style={{ fontSize: 16 }}>Profit and loss · {range.label || `${range.from} to ${range.to}`}</h2>
        <table className="list" style={{ marginTop: 10 }}><tbody>
          <tr><td>Sales (invoices less credit notes, before {data.taxName})</td><td className="num"><Money value={pl.income} /></td></tr>
          <tr><td>Purchases (supplier bills, before {data.taxName})</td><td className="num">−<Money value={pl.purchases} /></td></tr>
          {Object.entries(pl.byCategory).sort((a, b) => b[1] - a[1]).map(([k, v]) => <tr key={k}><td style={{ paddingLeft: 28 }}>{k}</td><td className="num">−<Money value={v} /></td></tr>)}
          <tr><td>Expenses (before {data.taxName})</td><td className="num">−<Money value={pl.expenses} /></td></tr>
          <tr><td><b>Profit</b></td><td className="num"><b><Money value={pl.profit} /></b></td></tr>
        </tbody></table>
        <p className="muted small">Counted by invoice and bill date. Cancelled invoices, quotes and purchase orders are left out.</p>
        <h2 style={{ fontSize: 16, marginTop: 18 }}>By month</h2>
        <table className="list"><thead><tr><th>Month</th><th className="num">Sales</th><th className="num">Costs</th><th className="num">Profit</th></tr></thead><tbody>
          {monthly.map((m) => <tr key={m.label}><td>{m.label}</td><td className="num"><Money value={m.pl.income} /></td><td className="num"><Money value={r2(m.pl.purchases + m.pl.expenses)} /></td><td className="num"><Money value={m.pl.profit} /></td></tr>)}
        </tbody></table>
      </section>}

      {tab === 'owed' && <section className="card">
        <div className="grid4" style={{ padding: 16 }}>
          {[['current', 'Not due yet'], ['d30', '1–30 days late'], ['d60', '31–60 days late'], ['d90', '61–90 days late'], ['over', 'Over 90 days late']].map(([k, l]) => <div key={k}><div className="muted small">{l}</div><b style={{ fontSize: 18 }}><Money value={age[k]} /></b></div>)}
        </div>
        {owing.length === 0 ? <Empty title="Nobody owes you anything" /> : <table className="list"><thead><tr><th>Invoice</th><th>Client</th><th>Due</th><th className="num">Owing</th></tr></thead><tbody>
          {owing.map((d) => <tr key={d.id} className="click" onClick={() => { window.location.hash = `#/invoice/${d.id}`; }}><td>{d.number}</td><td>{d.customer?.name}</td><td>{d.dueDate}</td><td className="num"><Money value={d.balance} /></td></tr>)}
        </tbody></table>}
      </section>}

      {tab === 'clients' && <section className="card">{byClient.length === 0 ? <Empty title="No sales in this period" /> : <table className="list"><thead><tr><th>Client</th><th className="num">Invoices</th><th className="num">Sales (before {data.taxName})</th></tr></thead><tbody>
        {byClient.map((c) => <tr key={c.name}><td>{c.name}</td><td className="num">{c.count}</td><td className="num"><Money value={c.value} /></td></tr>)}</tbody></table>}</section>}

      {tab === 'products' && <section className="card">{byItem.length === 0 ? <Empty title="No sales in this period" /> : <table className="list"><thead><tr><th>Item</th><th className="num">Quantity</th><th className="num">Sales</th><th className="num">Cost price</th></tr></thead><tbody>
        {byItem.map((r) => { const it = items.find((i) => i.name === r.name); return <tr key={r.name}><td>{r.name}</td><td className="num">{r.qty}</td><td className="num"><Money value={r.value} /></td><td className="num">{it?.cost ? <Money value={r2(it.cost * r.qty)} /> : ''}</td></tr>; })}</tbody></table>}</section>}
    </>
  );
}
