// Riyeser Invoices - Dashboard: getting started, the four totals, and every invoice.
import { useMemo, useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar, go } from '../app.jsx';
import { useData, toast, api } from '../data.jsx';
import { Money, Pill, Select, MenuButton, useConfirm, Empty } from '../parts/ui.jsx';
import ReceivePayment from '../parts/receive-payment.jsx';
import { GroupedBars, TwoLines, Spark, Meter, AGE_COLOURS } from '../parts/charts.jsx';
import { ageing } from '../../shared/ledger.mjs';
import { taxReturn } from '../../shared/reports.mjs';
import { periods, MONTH_NAMES } from '../../shared/dates.mjs';
import { quoteWinRate } from './quotes.jsx';
import { financialYears, shortDate, inRange, addDays } from '../../shared/dates.mjs';
import { salesSign } from '../../shared/ledger.mjs';
import { r2, money } from '../../shared/money.mjs';

const TYPE_NAME = { invoice: 'Invoice', quote: 'Quote', credit: 'Credit note' };

function GettingStarted() {
  const { settings, items = [], docs, accounts = [], saveSettings, country, taxName } = useData();
  if (settings.hideGettingStarted) return null;
  const b = settings.business || {}; const bank = settings.bank || {};
  const steps = [
    { done: !!(b.name && b.name !== 'My Business' && (b.street || b.taxId)), title: 'Add your business details', hint: `Name, address and ${country.taxId} - these print on every invoice`, cta: 'Open Settings', to: 'settings' },
    { done: docs.some((d) => d.type === 'invoice'), title: 'Make your first invoice', hint: `Client, what you sold, and the ${taxName} is worked out for you`, cta: 'Start', to: 'invoice/new' },
    { done: items.length > 0, title: 'Add your products or services', hint: 'Saves typing - pick them from a list on every invoice', cta: 'Open', to: 'products' },
    { done: !!(bank.account || bank.payId), title: country.code === 'AU' ? 'Add bank details or PayID' : 'Add your bank details', hint: 'So clients know how to pay you - prints on every invoice', cta: 'Open Settings', to: 'settings' },
    { done: settings.openingDone || accounts.length > 0, title: 'Set your cash and bank opening balances', hint: 'What was in cash and in each bank account on the day you started', cta: 'Open', to: 'cash', skip: true },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  return (
    <section className="card" aria-label="Getting started">
      <div className="card-head"><h2>Getting started</h2><div className="bar" aria-hidden="true"><div style={{ width: `${(done / steps.length) * 100}%` }} /></div>
        <span className="muted small">{done} of {steps.length} done</span><span className="spacer" />
        <button type="button" className="iconbtn" title="Hide this list" aria-label="Hide getting started" onClick={() => saveSettings({ hideGettingStarted: true })}><Icon name="x" /></button></div>
      {steps.map((s) => (
        <div key={s.title} className={`gs-row ${s.done ? 'done' : ''}`}>
          <span className={`gs-tick ${s.done ? 'done' : ''}`}>{s.done && <Icon name="check" size={14} />}</span>
          <div className="t"><b>{s.title}</b>{!s.done && <span className="muted small">{s.hint}</span>}</div>
          {!s.done && s.skip && <button type="button" className="linkbtn small" onClick={() => saveSettings({ openingDone: true })}>Skip</button>}
          {!s.done && <button type="button" className="btn sm" onClick={() => go(s.to)}>{s.cta}</button>}
        </div>
      ))}
    </section>
  );
}


const AGE_LABELS = [['current', 'Not due yet'], ['d30', '1–30 days late'], ['d60', '31–60 days late'], ['d90', '61–90 days late'], ['over', 'Over 90 days late']];
// When the BAS for a quarter is due (ATO: the 28th of the month after the quarter; Oct-Dec on 28 Feb).
const basDue = (to) => { const y = Number(to.slice(0, 4)); const m = Number(to.slice(5, 7)); return m === 12 ? `28 Feb ${y + 1}` : `28 ${MONTH_NAMES[m]} ${y}`; };

function Charts({ data, range, onRemind }) {
  const { docs, payments = [], expenses = [], purchases = [], moves = [], today, currency, country, taxName } = data;
  const months = periods('month', today, 12).reverse();
  const labels = months.map((m) => MONTH_NAMES[Number(m.key.slice(5)) - 1]);
  const inM = (d, m) => d && d.slice(0, 7) === m.key;
  const invoiced = months.map((m) => r2(docs.filter((d) => salesSign(d) && inM(d.date, m)).reduce((t, d) => t + salesSign(d) * d.total, 0)));
  const paid = months.map((m) => r2(payments.filter((p) => inM(p.date, m)).reduce((t, p) => t + (Number(p.amount) || 0), 0)));
  const moneyIn = months.map((m, i) => r2(paid[i] + moves.filter((x) => x.kind === 'in' && inM(x.date, m)).reduce((t, x) => t + (Number(x.amount) || 0), 0)));
  const moneyOut = months.map((m) => r2(expenses.filter((e) => inM(e.date, m)).reduce((t, e) => t + (Number(e.amount) || 0), 0)
    + purchases.reduce((t, b) => t + (b.payments || []).filter((p) => inM(p.date, m)).reduce((u, p) => u + (Number(p.amount) || 0), 0), 0)
    + moves.filter((x) => x.kind === 'out' && inM(x.date, m)).reduce((t, x) => t + (Number(x.amount) || 0), 0)));
  const age = ageing(docs, today); const owed = r2(Object.values(age).reduce((t, v) => t + v, 0));
  const overdue = docs.filter((d) => d.status === 'overdue');
  const inRangeDoc = (d) => !range || inRange(d.date, range);
  const byClient = Object.values(docs.filter((d) => salesSign(d) && inRangeDoc(d)).reduce((acc, d) => { const k = d.customer?.name || 'No name'; acc[k] = acc[k] || { name: k, value: 0 }; acc[k].value = r2(acc[k].value + salesSign(d) * d.total); return acc; }, {})).sort((a, b) => b.value - a.value).slice(0, 5);
  const quotes = docs.filter((d) => d.type === 'quote' && !d.cancelled && !d.draft && inRangeDoc(d));
  const rate = quoteWinRate(quotes);
  const won = quotes.filter((x) => ['accepted', 'invoiced'].includes(x.status)); const inv = quotes.filter((x) => x.status === 'invoiced');
  const q = periods('quarter', today, 1)[0]; const bas = taxReturn(data, q);
  const total = (l) => r2(l.reduce((t, x) => t + x.total, 0));
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr)', gap: 18 }}>
        <section className="card pad chart-card">
          <div className="row" style={{ justifyContent: 'space-between' }}><h2>Invoiced and paid, by month</h2><div className="legend"><span><i style={{ background: '#9dbcff' }} />Invoiced</span><span><i style={{ background: '#0b5cff' }} />Paid</span></div></div>
          <GroupedBars labels={labels} a={invoiced} b={paid} aName="invoiced" bName="paid" currency={currency} />
          <p className="muted small" style={{ margin: 0 }}>{labels[11]} so far: {money(invoiced[11], currency)} invoiced, {money(paid[11], currency)} paid. Point at a bar to see its figure.</p>
        </section>
        <section className="card pad chart-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2>Who owes you, by how late</h2>
          <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--ink)' }}><Money value={owed} /></div>
          {owed > 0 ? <div style={{ display: 'flex', height: 30, borderRadius: 8, overflow: 'hidden', gap: 2 }}>{AGE_LABELS.filter(([k]) => age[k] > 0).map(([k, l]) => <div key={k} title={`${l}: ${money(age[k], currency)}`} style={{ width: `${(age[k] / owed) * 100}%`, background: AGE_COLOURS[k] }} />)}</div> : <p className="muted" style={{ margin: 0 }}>Nobody owes you anything right now.</p>}
          <div>{AGE_LABELS.filter(([k]) => age[k] > 0 || k === 'current').map(([k, l]) => <div key={k} className="row" style={{ justifyContent: 'space-between', padding: '6px 0', borderTop: '1px solid #eef1f5', flexWrap: 'nowrap' }}><span><i style={{ display: 'inline-block', width: 11, height: 11, borderRadius: 3, background: AGE_COLOURS[k], marginRight: 8 }} />{l}</span><b><Money value={age[k]} /></b></div>)}</div>
          {overdue.length > 0 && <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={onRemind}><Icon name="send" size={14} />Remind the {overdue.length} overdue</button>}
        </section>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 18 }}>
        <section className="card pad chart-card"><h2>Money in and out</h2><TwoLines labels={labels} a={moneyIn} b={moneyOut} aName="in" bName="out" currency={currency} /><p className="muted small" style={{ margin: 0 }}>Payments received in; expenses and supplier payments out.</p></section>
        <section className="card pad chart-card"><h2>Top clients{range ? ' this period' : ''}</h2>
          {byClient.length === 0 ? <p className="muted">No sales yet.</p> : <div style={{ marginTop: 10 }}>{byClient.map((c) => <div key={c.name} style={{ display: 'grid', gridTemplateColumns: '140px 1fr 90px', gap: 10, alignItems: 'center', padding: '5px 0' }}><span className="small" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</span><Meter value={c.value} max={byClient[0].value} /><b className="small" style={{ textAlign: 'right' }}><Money value={c.value} /></b></div>)}</div>}
        </section>
        <section className="card pad chart-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h2>Quotes won</h2>
          <div><span style={{ fontSize: 24, fontWeight: 700, color: 'var(--ink)' }}>{rate.pct === null ? '—' : `${rate.pct}%`}</span> <span className="muted small">{rate.decided ? `${rate.won} of ${rate.decided} decided quotes accepted` : 'No quotes decided yet'}</span></div>
          {[['Quotes sent', quotes, 1], ['Accepted', won, 0.75], ['Invoiced', inv, 0.5]].map(([l, list, o]) => <div key={l} style={{ padding: '4px 0' }}><div className="row small" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}><span>{l}</span><span><b>{list.length}</b> · <Money value={total(list)} /></span></div><div style={{ marginTop: 4 }}><Meter value={list.length} max={quotes.length} opacity={o} /></div></div>)}
          <div className="notice" style={{ marginTop: 6 }}><span>{taxName}: {q.label}{country.code === 'AU' ? ` BAS due ${basDue(q.to)}` : ''}. <b>{money(Math.max(0, bas.net), currency)}</b> {bas.net >= 0 ? 'to pay so far' : 'refund so far'}.</span></div>
        </section>
      </div>
    </>
  );
}

export default function Dashboard() {
  const data = useData();
  const { docs, country, taxName, today, save, remove, restore, currency } = data;
  const [confirm, confirmUi] = useConfirm();
  const [period, setPeriod] = useState('all');
  const [tab, setTab] = useState('live');
  const [q, setQ] = useState('');
  const [year, setYear] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [paying, setPaying] = useState(null);
  const [trash, setTrash] = useState(null);

  const fys = financialYears(today, country.fyStartMonth, 4);
  const range = period === 'all' ? null : period === 'month' ? { from: `${today.slice(0, 7)}-01`, to: today }
    : period === 'last30' ? { from: addDays(today, -30), to: today } : fys.find((f) => f.key === period) || null;
  const inPeriod = (d) => !range || inRange(d.date, range);
  const sales = docs.filter((d) => salesSign(d) !== 0 && inPeriod(d));
  const totalInvoiced = r2(sales.reduce((s, d) => s + salesSign(d) * d.total, 0));
  const tax = r2(sales.reduce((s, d) => s + salesSign(d) * d.totals.tax, 0));
  const owing = docs.filter((d) => d.type === 'invoice' && !d.cancelled && !d.draft && d.balance > 0.004);
  const outstanding = r2(owing.reduce((s, d) => s + d.balance, 0));
  const overdue = owing.filter((d) => d.status === 'overdue');
  const invoiceCount = docs.filter((d) => d.type === 'invoice' && !d.cancelled && inPeriod(d)).length;

  const last6 = periods('month', today, 6).reverse();
  const spark = (f) => last6.map((m) => r2(f(m)));
  const sparkSales = spark((m) => docs.filter((d) => salesSign(d) && d.date?.slice(0, 7) === m.key).reduce((t, d) => t + salesSign(d) * d.total, 0));

  const loadTrash = async () => setTrash(await api('documents?trash=1'));
  const rows = useMemo(() => {
    const src = (tab === 'trash' ? (trash || []) : docs.filter((d) => (tab === 'cancelled' ? d.cancelled : !d.cancelled))).filter((d) => d.type !== 'quote');
    const s = q.toLowerCase().trim();
    return src.filter((d) => (!s || `${d.number} ${d.customer?.name || ''} ${d.reference || ''} ${d.customer?.phone || ''} ${d.customer?.email || ''}`.toLowerCase().includes(s))
      && (!year || inRange(d.date, fys.find((f) => f.key === year) || { from: '', to: '9' }))
      && (!type || d.type === type) && (!status || d.status === status)
      && (!from || d.date >= from) && (!to || d.date <= to))
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.number || '').localeCompare(a.number || ''));
  }, [docs, tab, trash, q, year, type, status, from, to, fys]);

  const cancel = async (d) => {
    if (!await confirm(`Cancel ${d.number}?`, 'It keeps its number but stops counting in totals, reports and tax returns. You can undo this from the Cancelled tab.', 'Cancel invoice', true)) return;
    await save('documents', { ...d, cancelled: true }); toast(`${d.number} cancelled`);
  };
  const undoCancel = async (d) => { await save('documents', { ...d, cancelled: false }); toast(`${d.number} is back`); };
  const toTrash = async (d) => {
    if (!await confirm(`Move ${d.number} to Trash?`, 'It leaves every list and total. You can restore it from the Trash tab.', 'Move to Trash', true)) return;
    await remove('documents', d.id); toast(`${d.number} moved to Trash`);
  };
  const duplicate = (d) => go(`invoice/new?copy=${d.id}`);
  const convert = (d) => go(`invoice/new?from=${d.id}`);

  return (
    <>
      <PageBar title="Dashboard" meta={`${invoiceCount} invoice${invoiceCount === 1 ? '' : 's'}`}>
        <span className="muted">Totals for</span>
        <div style={{ width: 170 }}><Select value={period} onChange={setPeriod} aria-label="Totals for"
          options={[['all', 'All time'], ['month', 'This month'], ['last30', 'Last 30 days'], ...fys.map((f) => [f.key, f.label])]} /></div>
      </PageBar>
      <GettingStarted />
      <section className="grid4" aria-label="Totals">
        <div className="card tile"><span className="ti"><Icon name="money" /></span><div><div className="lbl">Total invoiced</div><div className="val"><Money value={totalInvoiced} /></div><div className="sub">{period === 'all' ? 'All time' : 'This period'}, {taxName} inclusive</div><div style={{ marginTop: 6 }}><Spark values={sparkSales} /></div></div></div>
        <div className="card tile"><span className="ti"><Icon name="chart" /></span><div><div className="lbl">Tax collected ({taxName})</div><div className="val"><Money value={tax} /></div><div className="sub">For your next {country.taxReturn}</div><div style={{ marginTop: 6 }}><Spark values={sparkSales.map((v) => v / 11)} /></div></div></div>
        <div className="card tile"><span className={`ti ${overdue.length ? 'warn' : ''}`}><Icon name="calendar" /></span><div><div className="lbl">Outstanding</div><div className="val"><Money value={outstanding} /></div><div className="sub">{owing.length} unpaid{overdue.length ? ` · ${overdue.length} overdue` : ''}</div></div></div>
        <div className="card tile"><span className="ti ok"><Icon name="receipt" /></span><div><div className="lbl">Invoices</div><div className="val">{invoiceCount}</div><div className="sub">{(() => { const n = docs.filter((d) => d.type === 'quote' && d.status === 'sent').length; return `${n} quote${n === 1 ? '' : 's'} waiting`; })()}</div></div></div>
      </section>
      <Charts data={data} range={range} onRemind={() => { const o = docs.filter((d) => d.status === 'overdue'); const emails = [...new Set(o.map((d) => d.customer?.email).filter(Boolean))]; window.location.href = `mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${encodeURIComponent('Overdue invoice reminder')}&body=${encodeURIComponent(`Hi,\n\nA friendly reminder that an invoice from ${data.settings.business?.name || 'us'} is now overdue. Please pay at your earliest convenience, using the invoice number as the reference.\n\nThanks`)}`; }} />

      <section className="card" aria-label="Invoices">
        <div className="card-head">
          <h2>Invoices</h2>
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'live'} className={`tab ${tab === 'live' ? 'on' : ''}`} onClick={() => setTab('live')}><Icon name="receipt" size={16} />Invoices ({docs.filter((d) => !d.cancelled && d.type !== 'quote').length})</button>
            <button type="button" role="tab" aria-selected={tab === 'cancelled'} className={`tab ${tab === 'cancelled' ? 'on' : ''}`} onClick={() => setTab('cancelled')}><Icon name="ban" size={16} />Cancelled ({docs.filter((d) => d.cancelled && d.type !== 'quote').length})</button>
            <button type="button" role="tab" aria-selected={tab === 'trash'} className={`tab ${tab === 'trash' ? 'on' : ''}`} onClick={() => { setTab('trash'); loadTrash(); }}><Icon name="trash" size={16} />Trash{trash ? ` (${trash.length})` : ''}</button>
          </div>
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => setPaying({})}><Icon name="money" />Receive payment</button>
          <MenuButton className="btn pri" label="New Invoice" icon="plus" items={[
            { label: 'Invoice', icon: 'receipt', onClick: () => go('invoice/new') },
            { label: 'Credit note', icon: 'undo', onClick: () => go('invoice/new?type=credit') },
          ]} />
        </div>
        <div className="row no-print" style={{ padding: '10px 18px', borderBottom: '1px solid #eef1f5' }}>
          <label className="search" style={{ flex: '1 1 280px', width: 'auto' }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search client, invoice, order no, phone…" aria-label="Search invoices" /></label>
          <div style={{ width: 140 }}><Select value={year} onChange={setYear} aria-label="Year" options={[['', 'All Years'], ...fys.map((f) => [f.key, f.label])]} /></div>
          <div style={{ width: 140 }}><Select value={type} onChange={setType} aria-label="Type" options={[['', 'All Types'], ['invoice', 'Invoices'], ['credit', 'Credit notes']]} /></div>
          <div style={{ width: 140 }}><Select value={status} onChange={setStatus} aria-label="Status" options={[['', 'All Status'], ['unpaid', 'Unpaid'], ['part-paid', 'Part paid'], ['overdue', 'Overdue'], ['paid', 'Paid']]} /></div>
          <MenuButton label="Dates" icon="calendar" items={[
            { label: 'Pick a date range…', onClick: () => { const f = window.prompt('From (YYYY-MM-DD)', from || `${today.slice(0, 7)}-01`); if (f !== null) setFrom(f); const t = window.prompt('To (YYYY-MM-DD)', to || today); if (t !== null) setTo(t); } },
            (from || to) && { label: 'Clear dates', onClick: () => { setFrom(''); setTo(''); } },
          ]} />
          <button type="button" className="btn" onClick={() => window.print()}><Icon name="print" />Print</button>
        </div>
        {rows.length === 0 ? (
          <Empty title={tab === 'live' ? 'No invoices yet' : tab === 'cancelled' ? 'Nothing cancelled' : 'Trash is empty'}
            action={tab === 'live' && <button type="button" className="btn pri" onClick={() => go('invoice/new')}><Icon name="plus" />New Invoice</button>}>
            {tab === 'live' ? 'Your invoices, quotes and credit notes show here.' : ''}</Empty>
        ) : (
          <div className="table-wrap"><table className="list">
            <thead><tr><th>Number</th><th>Client</th><th>Date</th><th>Due</th><th className="num">Total</th><th className="num">Owing</th><th>Status</th><th className="no-print" /></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} className="click" onClick={() => tab !== 'trash' && go(`invoice/${d.id}`)}>
                  <td><b style={{ color: 'var(--ink)' }}>{d.number}</b>{d.type !== 'invoice' && <div className="muted small">{TYPE_NAME[d.type]}</div>}</td>
                  <td>{d.customer?.name || <span className="muted">No client</span>}{d.reference && <div className="muted small">Ref {d.reference}</div>}</td>
                  <td>{shortDate(d.date)}</td>
                  <td>{d.type === 'invoice' ? shortDate(d.dueDate) : d.type === 'quote' ? <span className="muted small">{d.validUntil ? `valid to ${shortDate(d.validUntil)}` : ''}</span> : ''}</td>
                  <td className="num"><Money value={d.type === 'credit' ? -d.total : d.total} currency={d.currency} /></td>
                  <td className="num">{d.type === 'invoice' && !d.cancelled ? <Money value={d.balance} currency={d.currency} /> : ''}</td>
                  <td><Pill status={d.status} /></td>
                  <td className="no-print" onClick={(e) => e.stopPropagation()}>
                    <div className="actions">
                      {tab === 'trash' ? <button type="button" className="btn sm" onClick={async () => { await restore('documents', d.id); setTrash(trash.filter((x) => x.id !== d.id)); toast(`${d.number} restored`); }}><Icon name="undo" size={14} />Restore</button> : <>
                        {d.type === 'invoice' && !d.cancelled && d.balance > 0.004 && <button type="button" className="iconbtn" title="Record payment" aria-label={`Record payment for ${d.number}`} onClick={() => setPaying({ customerId: d.customerId, documentId: d.id })}><Icon name="money" /></button>}
                        <button type="button" className="iconbtn" title="Print or save as PDF" aria-label={`Print ${d.number}`} onClick={() => go(`invoice/${d.id}?print=1`)}><Icon name="print" /></button>
                        <MenuButton className="iconbtn" icon="menu" items={[
                          { label: 'Edit', icon: 'pencil', onClick: () => go(`invoice/${d.id}`) },
                          { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(d) },
                          d.type === 'quote' && !d.convertedTo && { label: 'Turn into an invoice', icon: 'arrow', onClick: () => convert(d) },
                          d.type === 'invoice' && !d.cancelled && { label: 'Make a credit note', icon: 'undo', onClick: () => go(`invoice/new?type=credit&for=${d.id}`) },
                          d.cancelled ? { label: 'Undo cancel', icon: 'undo', onClick: () => undoCancel(d) } : { label: 'Cancel', icon: 'ban', onClick: () => cancel(d) },
                          { label: 'Move to Trash', icon: 'trash', onClick: () => toTrash(d) },
                        ]} />
                      </>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      {paying && <ReceivePayment start={paying} onClose={() => setPaying(null)} />}
      {confirmUi}
    </>
  );
}
