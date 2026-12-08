// Riyeser Invoices - Purchases: bills from suppliers (stock comes in, tax credits
// count), purchase orders, and paying suppliers.
import { useMemo, useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar } from '../app.jsx';
import { useData, toast } from '../data.jsx';
import { Money, Empty, Modal, Field, Input, NumberInput, Select, Check, Picker, Pill, useConfirm, Text } from '../parts/ui.jsx';
import ClientForm from '../parts/client-form.jsx';
import { METHODS } from '../parts/receive-payment.jsx';
import { documentTotals, r2 } from '../../shared/money.mjs';
import { addDays, shortDate } from '../../shared/dates.mjs';

export const billTotals = (b) => documentTotals(b.lines || [], { inclusive: !!b.inclusive });
export const billPaid = (b) => r2((b.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0));
export function billStatus(b, today) {
  if (b.type === 'order') return b.received ? 'invoiced' : 'sent';
  if (b.cancelled) return 'cancelled';
  const left = r2(billTotals(b).total - billPaid(b));
  if (left <= 0.004) return 'paid';
  if (b.dueDate && b.dueDate < today) return 'overdue';
  return billPaid(b) > 0 ? 'part-paid' : 'unpaid';
}

function BillForm({ start, onClose }) {
  const { suppliers = [], items = [], settings, country, today, save } = useData();
  const rates = settings.taxRates || country.rates;
  const [b, setB] = useState({ type: 'bill', date: today, dueDate: addDays(today, 30), inclusive: true, lines: [{ name: '', qty: 1, price: '', taxRate: rates[0] }], ...start });
  const [supText, setSupText] = useState(start.supplierName || '');
  const [adding, setAdding] = useState(null);
  const set = (k) => (v) => setB((x) => ({ ...x, [k]: v }));
  const setLine = (i, patch) => setB((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const t = billTotals(b);
  const submit = async () => {
    if (!supText.trim()) { toast('Who is the bill from?', 'bad'); return; }
    if (!b.lines.some((l) => l.name && Number(l.price))) { toast('Add what was bought', 'bad'); return; }
    let supplierId = b.supplierId;
    if (!supplierId) supplierId = suppliers.find((s) => s.name.toLowerCase() === supText.trim().toLowerCase())?.id || (await save('suppliers', { name: supText.trim(), country: settings.country })).id;
    const lines = b.lines.filter((l) => l.name || Number(l.price)).map((l) => ({ ...l, qty: Number(l.qty) || 0, price: Number(l.price) || 0, taxRate: Number(l.taxRate) || 0 }));
    await save('purchases', { ...b, supplierId, supplierName: supText.trim(), lines, total: t.total, totalTax: t.tax });
    toast(b.type === 'order' ? 'Purchase order saved' : 'Bill saved'); onClose();
  };
  return (
    <Modal title={b.id ? `${b.type === 'order' ? 'Purchase order' : 'Bill'} ${b.number || b.billNumber || ''}` : b.type === 'order' ? 'New purchase order' : 'New bill'} onClose={onClose} wide
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn pri" onClick={submit}>Save</button></>}>
      <div className="grid3">
        <Field label="Supplier"><Picker value={supText} onText={(v) => { setSupText(v); set('supplierId')(''); }} options={suppliers.map((s) => ({ key: s.id, label: s.name, value: s.id }))}
          onPick={(id) => { set('supplierId')(id); setSupText(suppliers.find((s) => s.id === id)?.name || ''); }} onNew={(name) => setAdding({ name })} newLabel="Add supplier" placeholder="Who sent the bill" /></Field>
        {b.type === 'bill' && <Field label="Their bill number"><Input value={b.billNumber} onChange={set('billNumber')} /></Field>}
        <Field label="Date"><Input type="date" value={b.date} onChange={set('date')} /></Field>
      </div>
      {b.type === 'bill' && <div className="grid3"><Field label="Due"><Input type="date" value={b.dueDate} onChange={set('dueDate')} /></Field></div>}
      <Check checked={b.inclusive} onChange={set('inclusive')}>Prices include {settings.taxName || country.tax} (as on most supplier bills)</Check>
      <div>
        {b.lines.map((l, i) => (
          <div key={i} className="row" style={{ marginBottom: 6, flexWrap: 'nowrap' }}>
            <div style={{ flex: 3 }}><Picker value={l.name} onText={(v) => setLine(i, { name: v, itemId: '' })} placeholder="Item or description"
              options={items.map((it) => ({ key: it.id, label: it.name, extra: it.sku || '', value: it.id }))}
              onPick={(id) => { const it = items.find((x) => x.id === id); setLine(i, { itemId: id, name: it.name, price: it.cost ?? '', taxRate: it.taxRate ?? rates[0] }); }} /></div>
            <div style={{ width: 80 }}><NumberInput value={l.qty} onChange={(v) => setLine(i, { qty: v })} aria-label="Qty" /></div>
            <div style={{ width: 120 }}><NumberInput value={l.price} onChange={(v) => setLine(i, { price: v })} aria-label="Cost each" placeholder="Cost each" /></div>
            <div style={{ width: 110 }}><Select value={String(l.taxRate)} onChange={(v) => setLine(i, { taxRate: Number(v) })} options={rates.map((r) => [String(r), r ? `${r}%` : 'Free'])} aria-label="Tax" /></div>
            <button type="button" className="iconbtn" aria-label="Remove line" onClick={() => setB((x) => ({ ...x, lines: x.lines.length > 1 ? x.lines.filter((_, j) => j !== i) : x.lines }))}><Icon name="x" size={14} /></button>
          </div>
        ))}
        <div className="row"><button type="button" className="btn sm" onClick={() => setB((x) => ({ ...x, lines: [...x.lines, { name: '', qty: 1, price: '', taxRate: rates[0] }] }))}><Icon name="plus" size={14} />Add line</button>
          <span className="spacer" /><span className="muted">{settings.taxName || country.tax} <Money value={t.tax} /></span><b>Total <Money value={t.total} /></b></div>
        <p className="muted small" style={{ marginBottom: 0 }}>Lines picked from Products add to stock when the bill is saved{b.type === 'order' ? ' (orders don\'t; turn the order into a bill when the goods arrive)' : ''}.</p>
      </div>
      <Field label="Notes (private)"><Text value={b.notes} onChange={set('notes')} rows={2} /></Field>
      {adding && <ClientForm kind="suppliers" start={adding} onClose={() => setAdding(null)} onSaved={(s) => { setAdding(null); setSupText(s.name); set('supplierId')(s.id); }} />}
    </Modal>
  );
}

function PayBill({ bill, onClose }) {
  const { accounts = [], today, save } = useData();
  const left = r2(billTotals(bill).total - billPaid(bill));
  const [p, setP] = useState({ date: today, amount: left, method: 'Bank transfer', accountId: accounts.find((a) => a.kind === 'bank')?.id || '' });
  const set = (k) => (v) => setP((x) => ({ ...x, [k]: v }));
  const submit = async () => {
    if (!(Number(p.amount) > 0)) { toast('Type the amount paid', 'bad'); return; }
    await save('purchases', { ...bill, payments: [...(bill.payments || []), { ...p, amount: Number(p.amount), id: Math.random().toString(36).slice(2) }] });
    toast('Payment recorded'); onClose();
  };
  return (
    <Modal title={`Pay ${bill.supplierName}`} onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn pri" onClick={submit}>Save payment</button></>}>
      <p className="muted" style={{ margin: 0 }}>Bill {bill.billNumber || bill.number}: <Money value={left} /> left to pay.</p>
      <div className="grid2"><Field label="Amount paid"><NumberInput value={p.amount} onChange={set('amount')} /></Field><Field label="Date"><Input type="date" value={p.date} onChange={set('date')} /></Field></div>
      <div className="grid2"><Field label="How"><Select value={p.method} onChange={set('method')} options={METHODS} /></Field>
        <Field label="Paid from"><Select value={p.accountId} onChange={set('accountId')} options={[['', accounts.length ? 'Choose…' : 'No accounts yet'], ...accounts.map((a) => [a.id, a.name])]} /></Field></div>
      {(bill.payments || []).length > 0 && <div className="small muted">Already paid: {bill.payments.map((x) => `${shortDate(x.date)} ${x.amount}`).join(', ')}</div>}
    </Modal>
  );
}

export default function Purchases() {
  const { purchases = [], today, save, remove } = useData();
  const [confirm, confirmUi] = useConfirm();
  const [tab, setTab] = useState('bill');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const [paying, setPaying] = useState(null);
  const rows = useMemo(() => purchases.filter((b) => (b.type || 'bill') === tab && (!q || `${b.supplierName} ${b.billNumber || ''} ${b.number || ''}`.toLowerCase().includes(q.toLowerCase())))
    .map((b) => ({ ...b, t: billTotals(b), paid: billPaid(b), status: billStatus(b, today) })).sort((a, b) => (b.date || '').localeCompare(a.date || '')), [purchases, tab, q, today]);
  const owed = r2(purchases.filter((b) => (b.type || 'bill') === 'bill' && !b.cancelled).reduce((s, b) => s + Math.max(0, billTotals(b).total - billPaid(b)), 0));
  return (
    <>
      <PageBar title="Purchases" meta={<>you owe <Money value={owed} /></>}>
        <button type="button" className="btn" onClick={() => setEditing({ type: 'order' })}><Icon name="file" />New order</button>
        <button type="button" className="btn pri" onClick={() => setEditing({ type: 'bill' })}><Icon name="plus" />New bill</button>
      </PageBar>
      <section className="card">
        <div className="card-head">
          <div className="tabs">{[['bill', 'Bills'], ['order', 'Purchase orders']].map(([k, l]) => <button key={k} type="button" className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l} ({purchases.filter((b) => (b.type || 'bill') === k).length})</button>)}</div>
          <label className="search" style={{ flex: '1 1 240px', width: 'auto' }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search supplier or bill number…" aria-label="Search purchases" /></label>
        </div>
        {rows.length === 0 ? <Empty title={tab === 'bill' ? 'No bills yet' : 'No purchase orders'} action={<button type="button" className="btn pri" onClick={() => setEditing({ type: tab })}><Icon name="plus" />{tab === 'bill' ? 'New bill' : 'New order'}</button>}>{tab === 'bill' ? 'Enter supplier bills so stock and tax credits are counted.' : 'Send orders to suppliers, then turn them into bills when the goods arrive.'}</Empty> : (
          <div className="table-wrap"><table className="list">
            <thead><tr><th>Supplier</th><th>{tab === 'bill' ? 'Bill no.' : 'Order'}</th><th>Date</th>{tab === 'bill' && <th>Due</th>}<th className="num">Total</th>{tab === 'bill' && <th className="num">To pay</th>}<th>Status</th><th /></tr></thead>
            <tbody>{rows.map((b) => (
              <tr key={b.id} className="click" onClick={() => setEditing(b)}>
                <td><b style={{ color: 'var(--ink)' }}>{b.supplierName}</b></td><td>{b.billNumber || b.number}</td><td>{shortDate(b.date)}</td>{tab === 'bill' && <td>{shortDate(b.dueDate)}</td>}
                <td className="num"><Money value={b.t.total} /></td>{tab === 'bill' && <td className="num">{b.t.total - b.paid > 0.004 ? <Money value={b.t.total - b.paid} /> : ''}</td>}
                <td><Pill status={b.status}>{b.type === 'order' ? (b.received ? 'Received' : 'Ordered') : undefined}</Pill></td>
                <td onClick={(e) => e.stopPropagation()}><div className="actions">
                  {tab === 'bill' && b.t.total - b.paid > 0.004 && <button type="button" className="btn sm" onClick={() => setPaying(b)}>Pay</button>}
                  {tab === 'order' && !b.received && <button type="button" className="btn sm" onClick={async () => { await save('purchases', { ...b, received: true }); setEditing({ type: 'bill', supplierId: b.supplierId, supplierName: b.supplierName, lines: b.lines, inclusive: b.inclusive, fromOrder: b.id }); }}>Goods arrived</button>}
                  <button type="button" className="iconbtn" aria-label="Delete" onClick={async () => { if (await confirm('Delete this?', 'It moves to Trash, and its stock and payments stop counting.', 'Delete', true)) remove('purchases', b.id); }}><Icon name="trash" /></button>
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
      {editing && <BillForm start={editing} onClose={() => setEditing(null)} />}
      {paying && <PayBill bill={paying} onClose={() => setPaying(null)} />}
      {confirmUi}
    </>
  );
}
