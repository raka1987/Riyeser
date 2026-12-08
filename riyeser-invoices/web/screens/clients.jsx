// Riyeser Invoices - Clients: who you bill, what each owes, and their statement.
import { useMemo, useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar, go, useRoute } from '../app.jsx';
import { useData, toast } from '../data.jsx';
import { Money, Pill, Empty, useConfirm, Select } from '../parts/ui.jsx';
import ClientForm from '../parts/client-form.jsx';
import ReceivePayment from '../parts/receive-payment.jsx';
import { shortDate } from '../../shared/dates.mjs';
import { r2 } from '../../shared/money.mjs';
import { countryOf } from '../../shared/countries.mjs';

// What a client owes: unpaid invoices + opening balance - payments not on an invoice.
export function clientOwes(c, docs, payments) {
  const inv = docs.filter((d) => d.customerId === c.id && d.type === 'invoice' && !d.cancelled && !d.draft).reduce((s, d) => s + d.balance, 0);
  const onAccount = payments.filter((p) => p.customerId === c.id).reduce((s, p) => s + (Number(p.onAccount) || 0), 0);
  return r2(inv + (Number(c.opening) || 0) - onAccount);
}

export default function Clients() {
  const { id } = useRoute();
  return id ? <ClientPage id={id} /> : <ClientList />;
}

function ClientList() {
  const { customers = [], docs, payments = [] } = useData();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('name');
  const newFromMenu = useRoute().query?.new === '1';
  const [editing, setEditing] = useState(newFromMenu ? {} : null);
  const rows = useMemo(() => {
    const s = q.toLowerCase().trim();
    return customers.filter((c) => !s || `${c.name} ${c.email || ''} ${c.phone || ''} ${c.town || ''} ${c.taxId || ''}`.toLowerCase().includes(s))
      .map((c) => ({ ...c, owes: clientOwes(c, docs, payments), sales: r2(docs.filter((d) => d.customerId === c.id && d.type === 'invoice' && !d.cancelled).reduce((t, d) => t + d.total, 0)) }))
      .sort((a, b) => (sort === 'owes' ? b.owes - a.owes : sort === 'sales' ? b.sales - a.sales : a.name.localeCompare(b.name)));
  }, [customers, docs, payments, q, sort]);
  const totalOwed = r2(rows.reduce((s, c) => s + Math.max(0, c.owes), 0));
  return (
    <>
      <PageBar title="Clients" meta={`${customers.length} client${customers.length === 1 ? '' : 's'}`}>
        <button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New client</button>
      </PageBar>
      <section className="card">
        <div className="card-head">
          <label className="search" style={{ flex: '1 1 260px', width: 'auto' }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, phone, suburb…" aria-label="Search clients" /></label>
          <div style={{ width: 170 }}><Select value={sort} onChange={setSort} aria-label="Sort" options={[['name', 'Sort: A to Z'], ['owes', 'Sort: owes most'], ['sales', 'Sort: biggest sales']]} /></div>
          <span className="spacer" /><span className="muted">Owed to you: <b><Money value={totalOwed} /></b></span>
        </div>
        {rows.length === 0 ? <Empty title={customers.length ? 'No match' : 'No clients yet'} action={!customers.length && <button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New client</button>}>
          {customers.length ? 'Try another word.' : 'Clients are also saved for you when you type a new name on an invoice.'}</Empty> : (
          <div className="table-wrap"><table className="list">
            <thead><tr><th>Name</th><th>Contact</th><th>Location</th><th className="num">Sales</th><th className="num">Owes</th></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.id} className="click" onClick={() => go(`clients/${c.id}`)}>
                <td><b style={{ color: 'var(--ink)' }}>{c.name}</b>{c.contact && <div className="muted small">{c.contact}</div>}</td>
                <td>{c.email}{c.phone && <div className="muted small">{c.phone}</div>}</td>
                <td>{[c.town, c.region].filter(Boolean).join(' ')}</td>
                <td className="num"><Money value={c.sales} /></td>
                <td className="num">{c.owes > 0.004 ? <b><Money value={c.owes} /></b> : <span className="muted">—</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
      {editing && <ClientForm start={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function ClientPage({ id }) {
  const { customers = [], docs, payments = [], settings, remove } = useData();
  const [confirm, confirmUi] = useConfirm();
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [statement, setStatement] = useState(false);
  const c = customers.find((x) => x.id === id);
  if (!c) return <Empty title="Client not found" action={<button type="button" className="btn" onClick={() => go('clients')}>Back to Clients</button>} />;
  const mine = docs.filter((d) => d.customerId === id).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const pays = payments.filter((p) => p.customerId === id).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const owes = clientOwes(c, docs, payments);
  const overdue = mine.filter((d) => d.status === 'overdue');
  const del = async () => {
    if (mine.length) { toast("This client has invoices, so it can't be deleted. Their history stays.", 'bad'); return; }
    if (!await confirm(`Delete ${c.name}?`, 'They move to Trash.', 'Delete', true)) return;
    await remove('customers', id); go('clients');
  };
  // Statement: every invoice, credit and payment in date order with a running balance.
  const lines = [
    ...(Number(c.opening) ? [{ date: '', text: 'Opening balance', amount: Number(c.opening) }] : []),
    ...mine.filter((d) => d.type !== 'quote' && !d.cancelled).map((d) => ({ date: d.date, text: `${d.type === 'credit' ? 'Credit note' : 'Invoice'} ${d.number}`, amount: d.type === 'credit' ? -d.total : d.total })),
    ...pays.map((p) => ({ date: p.date, text: `Payment ${p.number} (${p.method})`, amount: -p.amount })),
  ].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  let run = 0;
  return (
    <>
      <PageBar title={c.name} meta={owes > 0.004 ? <>owes <Money value={owes} /></> : 'nothing owing'}>
        <button type="button" className="btn" onClick={() => go('clients')}><Icon name="left" />Clients</button>
        <button type="button" className="btn" onClick={() => setStatement(true)}><Icon name="print" />Statement</button>
        <button type="button" className="btn" onClick={() => setPaying(true)}><Icon name="money" />Receive payment</button>
        <button type="button" className="btn pri" onClick={() => go(`invoice/new?customer=${id}`)}><Icon name="plus" />New invoice</button>
      </PageBar>
      {!statement && <>
        <div className="grid4">
          <div className="card tile"><div><div className="lbl">Owes you</div><div className="val"><Money value={owes} /></div><div className="sub">{overdue.length ? `${overdue.length} overdue` : 'Nothing overdue'}</div></div></div>
          <div className="card tile"><div><div className="lbl">Invoiced, all time</div><div className="val"><Money value={r2(mine.filter((d) => d.type === 'invoice' && !d.cancelled).reduce((s, d) => s + d.total, 0))} /></div><div className="sub">{mine.filter((d) => d.type === 'invoice').length} invoices</div></div></div>
          <div className="card tile"><div><div className="lbl">Paid, all time</div><div className="val"><Money value={r2(pays.reduce((s, p) => s + p.amount, 0))} /></div><div className="sub">{pays.length} payments</div></div></div>
          <div className="card tile"><div><div className="lbl">Quotes</div><div className="val">{mine.filter((d) => d.type === 'quote').length}</div><div className="sub">{mine.filter((d) => d.type === 'quote' && d.status === 'sent').length} waiting</div></div></div>
        </div>
        <section className="card pad">
          <div className="row"><h2 style={{ fontSize: 16 }}>Details</h2><span className="spacer" /><button type="button" className="btn sm" onClick={() => setEditing(true)}><Icon name="pencil" size={14} />Edit</button><button type="button" className="btn sm danger" onClick={del}><Icon name="trash" size={14} />Delete</button></div>
          <div className="grid3" style={{ marginTop: 10 }}>
            <div><div className="muted small">Contact</div>{c.contact || '—'}<div>{c.email}</div><div>{c.phone}</div></div>
            <div><div className="muted small">Address</div>{c.street || '—'}<div>{[c.town, c.region, c.postcode].filter(Boolean).join(' ')}</div></div>
            <div><div className="muted small">{countryOf(c.country || settings.country).taxId}</div>{c.taxId || '—'}<div className="muted small" style={{ marginTop: 6 }}>Pays within</div>{c.dueDays !== undefined && c.dueDays !== '' ? `${c.dueDays} days` : `${settings.invoice?.dueDays ?? 14} days (default)`}</div>
          </div>
          {c.notes && <p className="muted" style={{ marginBottom: 0 }}>{c.notes}</p>}
        </section>
        <section className="card">
          <div className="card-head"><h2>Invoices, quotes and credit notes</h2></div>
          {mine.length === 0 ? <Empty title="Nothing yet" /> : <div className="table-wrap"><table className="list">
            <thead><tr><th>Number</th><th>Date</th><th>Due</th><th className="num">Total</th><th className="num">Owing</th><th>Status</th></tr></thead>
            <tbody>{mine.map((d) => <tr key={d.id} className="click" onClick={() => go(`invoice/${d.id}`)}><td><b>{d.number}</b></td><td>{shortDate(d.date)}</td><td>{d.type === 'invoice' ? shortDate(d.dueDate) : ''}</td><td className="num"><Money value={d.total} currency={d.currency} /></td><td className="num">{d.type === 'invoice' && !d.cancelled ? <Money value={d.balance} /> : ''}</td><td><Pill status={d.status} /></td></tr>)}</tbody>
          </table></div>}
        </section>
      </>}
      {statement && (
        <section className="card pad">
          <div className="row no-print"><button type="button" className="btn" onClick={() => setStatement(false)}><Icon name="left" />Back</button><span className="spacer" /><button type="button" className="btn pri" onClick={() => window.print()}><Icon name="print" />Print / PDF</button></div>
          <div className="paper" style={{ marginTop: 14 }}>
            <div className="ph"><div className="from"><b>{settings.business?.name}</b><div>{settings.business?.street}</div><div>{[settings.business?.town, settings.business?.region, settings.business?.postcode].filter(Boolean).join(' ')}</div></div><div style={{ textAlign: 'right' }}><h1>Statement</h1><div>{shortDate(new Date().toISOString().slice(0, 10))}</div></div></div>
            <div className="parties"><div><div className="lab">To</div><b>{c.name}</b><div>{c.street}</div><div>{[c.town, c.region, c.postcode].filter(Boolean).join(' ')}</div></div></div>
            <table><thead><tr><th>Date</th><th>Details</th><th className="r">Amount</th><th className="r">Balance</th></tr></thead>
              <tbody>{lines.map((l, i) => { run = r2(run + l.amount); return <tr key={i}><td>{shortDate(l.date)}</td><td>{l.text}</td><td className="r"><Money value={l.amount} /></td><td className="r"><Money value={run} /></td></tr>; })}</tbody></table>
            <div className="ptotals"><div className="g"><span>Balance owing</span><span><Money value={owes} /></span></div></div>
          </div>
        </section>
      )}
      {editing && <ClientForm start={c} onClose={() => setEditing(false)} />}
      {paying && <ReceivePayment start={{ customerId: id }} onClose={() => setPaying(false)} />}
      {confirmUi}
    </>
  );
}
