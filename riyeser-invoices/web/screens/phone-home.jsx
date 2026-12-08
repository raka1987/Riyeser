// Riyeser Invoices - Home on the phone: the four numbers that matter, the last six months, and what needs you.
import { useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar, go } from '../app.jsx';
import { useData } from '../data.jsx';
import { Money } from '../parts/ui.jsx';
import ReceivePayment from '../parts/receive-payment.jsx';
import { GroupedBars } from '../parts/charts.jsx';
import { periods, MONTH_NAMES, daysBetween, shortDate } from '../../shared/dates.mjs';
import { salesSign } from '../../shared/ledger.mjs';
import { taxReturn } from '../../shared/reports.mjs';
import { r2 } from '../../shared/money.mjs';

export default function PhoneHome() {
  const data = useData();
  const { docs, payments = [], today, currency, taxName, settings } = data;
  const [paying, setPaying] = useState(null);
  const owing = docs.filter((d) => d.type === 'invoice' && !d.cancelled && !d.draft && d.balance > 0.004);
  const overdue = owing.filter((d) => d.status === 'overdue');
  const month = today.slice(0, 7);
  const paidNow = payments.filter((p) => (p.date || '').slice(0, 7) === month);
  const waiting = docs.filter((d) => d.type === 'quote' && !d.cancelled && d.status === 'sent');
  const accepted = docs.filter((d) => d.type === 'quote' && !d.cancelled && d.status === 'accepted');
  const q = periods('quarter', today, 1)[0]; const bas = taxReturn(data, q);
  const months = periods('month', today, 6).reverse();
  const labels = months.map((m) => MONTH_NAMES[Number(m.key.slice(5)) - 1]);
  const invoiced = months.map((m) => r2(docs.filter((d) => salesSign(d) && (d.date || '').slice(0, 7) === m.key).reduce((t, d) => t + salesSign(d) * d.total, 0)));
  const paid = months.map((m) => r2(payments.filter((p) => (p.date || '').slice(0, 7) === m.key).reduce((t, p) => t + (Number(p.amount) || 0), 0)));
  const sum = (l, f = (x) => x.total) => r2(l.reduce((t, x) => t + f(x), 0));
  const endsSoon = waiting.filter((x) => x.validUntil && daysBetween(today, x.validUntil) <= 7);
  const needs = [
    ...overdue.slice(0, 5).map((d) => ({ d, why: `${daysBetween(d.dueDate || d.date, today)} days overdue`, amt: d.balance })),
    ...endsSoon.slice(0, 3).map((d) => ({ d, why: daysBetween(today, d.validUntil) <= 0 ? 'Quote ends today' : `Quote ends in ${daysBetween(today, d.validUntil)} days`, amt: d.total })),
    ...accepted.slice(0, 3).map((d) => ({ d, why: 'Accepted: ready to invoice', amt: d.total })),
  ];
  const remind = () => {
    const emails = [...new Set(overdue.map((d) => d.customer?.email).filter(Boolean))];
    window.location.href = `mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${encodeURIComponent('Overdue invoice reminder')}&body=${encodeURIComponent(`Hi,\n\nA friendly reminder that an invoice from ${settings.business?.name || 'us'} is now overdue. Please pay at your earliest convenience, using the invoice number as the reference.\n\nThanks`)}`;
  };
  return (
    <>
      <PageBar title={settings.business?.name || 'Home'} />
      {data.online?.noPcYet && <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <b style={{ color: 'var(--ink)' }}>Waiting for your PC</b>
        <span className="muted">On the office PC, open Riyeser Invoices 2 → Settings → Online access, sign in with this same account and pick this business. Everything comes across here within a minute. Only using it online? Turn off “Use with Riyeser Invoices on a PC” in Settings → Online access.</span>
      </section>}
      <div className="ph-tiles">
        <button type="button" className="card ph-tile" onClick={() => go('invoices?status=unpaid')}><span className="l">Owed to you</span><span className="v"><Money value={sum(owing, (d) => d.balance)} /></span><span className="s">{overdue.length ? `${overdue.length} overdue` : `${owing.length} unpaid`}</span></button>
        <button type="button" className="card ph-tile" onClick={() => go('receipts')}><span className="l">Paid this month</span><span className="v"><Money value={sum(paidNow, (p) => Number(p.amount) || 0)} /></span><span className="s">{paidNow.length} payment{paidNow.length === 1 ? '' : 's'}</span></button>
        <button type="button" className="card ph-tile" onClick={() => go('tax')}><span className="l">{taxName} {bas.net >= 0 ? 'to pay' : 'refund'} ({q.label})</span><span className="v"><Money value={Math.abs(bas.net)} /></span><span className="s">so far this quarter</span></button>
        <button type="button" className="card ph-tile" onClick={() => go('quotes')}><span className="l">Quotes waiting</span><span className="v">{waiting.length}</span><span className="s"><Money value={sum(waiting)} /></span></button>
      </div>
      <section className="card pad">
        <div className="row" style={{ justifyContent: 'space-between' }}><b style={{ color: 'var(--ink)' }}>Invoiced and paid</b><div className="legend"><span><i style={{ background: '#9dbcff' }} />Invoiced</span><span><i style={{ background: '#0b5cff' }} />Paid</span></div></div>
        <GroupedBars labels={labels} a={invoiced} b={paid} aName="invoiced" bName="paid" currency={currency} />
      </section>
      <div className="ph-sec">Needs you</div>
      <section className="card pad">
        {needs.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing needs you right now.</p>
          : needs.map(({ d, why, amt }) => <button key={d.id + why} type="button" className="ph-row" onClick={() => go(`invoice/${d.id}`)}>
            <span className="t"><b>{d.number} · {d.customer?.name || '—'}</b><span>{why}</span></span><span className="ph-amt"><Money value={amt} currency={d.currency} /></span></button>)}
        <div className="btnrow">
          {overdue.length > 0 && <button type="button" className="btn" onClick={remind}><Icon name="send" size={16} />Remind overdue</button>}
          <button type="button" className="btn pri" onClick={() => setPaying({})}><Icon name="money" size={16} />Got paid</button>
        </div>
      </section>
      <p className="muted small" style={{ textAlign: 'center', margin: 0 }}>Last 6 months · today {shortDate(today)}</p>
      {paying && <ReceivePayment start={paying} onClose={() => setPaying(null)} />}
    </>
  );
}

// Invoices on the phone: a card per invoice, with search and a status filter.
const CHIPS = [['', 'All'], ['unpaid', 'Unpaid'], ['overdue', 'Overdue'], ['part-paid', 'Part paid'], ['paid', 'Paid']];
export function PhoneInvoices({ query = {} }) {
  const { docs } = useData();
  const [st, setSt] = useState(query.status || '');
  const [q, setQ] = useState('');
  const all = docs.filter((d) => d.type !== 'quote' && !d.cancelled);
  const rows = all.filter((d) => (!st || (st === 'unpaid' ? d.balance > 0.004 && !d.draft : d.status === st))
    && (!q || `${d.number} ${d.customer?.name || ''} ${d.reference || ''}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.number || '').localeCompare(a.number || ''));
  return (
    <>
      <PageBar title="Invoices" meta={`${all.length}`}>
        <button type="button" className="btn pri sm" onClick={() => go('invoice/new')}><Icon name="plus" size={16} />New</button>
      </PageBar>
      <div className="chips">{CHIPS.map(([k, l]) => <button key={k} type="button" className={`chip ${st === k ? 'on' : ''}`} onClick={() => setSt(k)}>{l}</button>)}</div>
      <label className="search" style={{ width: 'auto' }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search invoices…" aria-label="Search invoices" /></label>
      <section className="card pad">
        {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No invoices here.</p> : rows.slice(0, 200).map((d) => (
          <button key={d.id} type="button" className="ph-row" onClick={() => go(`invoice/${d.id}`)}>
            <span className="t"><b>{d.customer?.name || '—'}</b><span>{d.number} · {shortDate(d.date)}</span></span>
            <span className="ph-amt"><Money value={d.balance > 0.004 ? d.balance : d.total} currency={d.currency} /><small><span className={`pill ${d.status}`}>{d.status === 'part-paid' ? 'Part paid' : d.status === 'overdue' ? 'Overdue' : d.status === 'paid' ? 'Paid' : d.draft ? 'Draft' : 'Unpaid'}</span></small></span>
          </button>))}
      </section>
    </>
  );
}
