// Riyeser Invoices - Expenses: running costs (fuel, rent, phone...), with the tax you can claim back.
import { useMemo, useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar, useRoute } from '../app.jsx';
import { useData, toast } from '../data.jsx';
import { Money, Empty, Modal, Field, Input, NumberInput, Select, Picker, useConfirm } from '../parts/ui.jsx';
import { METHODS } from '../parts/receive-payment.jsx';
import { r2 } from '../../shared/money.mjs';
import { shortDate, financialYears, inRange } from '../../shared/dates.mjs';

export const CATEGORIES = ['Advertising', 'Bank fees', 'Fuel and vehicle', 'Insurance', 'Materials and supplies', 'Office supplies', 'Phone and internet', 'Rent', 'Repairs and maintenance', 'Software and subscriptions', 'Tools and equipment', 'Travel', 'Utilities', 'Wages', 'Other'];

function ExpenseForm({ start, onClose }) {
  const { suppliers = [], accounts = [], settings, country, today, save } = useData();
  const rates = settings.taxRates || country.rates;
  const tax = settings.taxName || country.tax;
  const [e, setE] = useState({ date: today, category: 'Materials and supplies', taxRate: rates[0], method: 'Card', ...start });
  const [vendor, setVendor] = useState(start.vendor || '');
  const set = (k) => (v) => setE((x) => ({ ...x, [k]: v }));
  // The amount paid includes the tax; the tax inside it is what you claim back.
  const taxIn = r2((Number(e.amount) || 0) * (Number(e.taxRate) || 0) / (100 + (Number(e.taxRate) || 0)));
  const submit = async () => {
    if (!(Number(e.amount) > 0)) { toast('Type what you paid', 'bad'); return; }
    await save('expenses', { ...e, vendor, supplierId: suppliers.find((s) => s.name === vendor)?.id || '', amount: Number(e.amount), taxAmount: e.taxAmount !== undefined && e.taxEdited ? Number(e.taxAmount) : taxIn });
    toast('Expense saved'); onClose();
  };
  return (
    <Modal title={e.id ? 'Expense' : 'New expense'} onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn pri" onClick={submit}>Save</button></>}>
      <div className="grid2">
        <Field label="Date"><Input type="date" value={e.date} onChange={set('date')} /></Field>
        <Field label="Category"><Select value={e.category} onChange={set('category')} options={CATEGORIES} /></Field>
      </div>
      <Field label="What for"><Input value={e.description} onChange={set('description')} placeholder="e.g. Fuel for the ute" /></Field>
      <Field label="Paid to (optional)"><Picker value={vendor} onText={setVendor} options={suppliers.map((s) => ({ key: s.id, label: s.name, value: s.name }))} onPick={setVendor} placeholder="Shop or supplier" /></Field>
      <div className="grid3">
        <Field label={`Amount paid (incl. ${tax})`}><NumberInput value={e.amount} onChange={set('amount')} min="0" /></Field>
        <Field label={`${tax} rate`}><Select value={String(e.taxRate)} onChange={(v) => setE((x) => ({ ...x, taxRate: Number(v), taxEdited: false }))} options={rates.map((r) => [String(r), r ? `${r}%` : `No ${tax}`])} /></Field>
        <Field label={`${tax} in it`} hint="Worked out; change it if the receipt says otherwise"><NumberInput value={e.taxEdited ? e.taxAmount : taxIn} onChange={(v) => setE((x) => ({ ...x, taxAmount: v, taxEdited: true }))} /></Field>
      </div>
      <div className="grid2">
        <Field label="How you paid"><Select value={e.method} onChange={set('method')} options={METHODS} /></Field>
        <Field label="Paid from"><Select value={e.paidFrom || ''} onChange={set('paidFrom')} options={[['', accounts.length ? 'Choose…' : 'No accounts yet'], ...accounts.map((a) => [a.id, a.name])]} /></Field>
      </div>
    </Modal>
  );
}

export default function Expenses() {
  const { expenses = [], country, today, remove, taxName } = useData();
  const [confirm, confirmUi] = useConfirm();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const fys = financialYears(today, country.fyStartMonth, 4);
  const [year, setYear] = useState(fys[0].key);
  const newFromMenu = useRoute().query?.new === '1';
  const [editing, setEditing] = useState(newFromMenu ? {} : null);
  const rows = useMemo(() => expenses.filter((e) => (!cat || e.category === cat) && (!year || inRange(e.date, fys.find((f) => f.key === year))) && (!q || `${e.description || ''} ${e.vendor || ''} ${e.category}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '')), [expenses, cat, year, q, fys]);
  const total = r2(rows.reduce((s, e) => s + (Number(e.amount) || 0), 0));
  const tax = r2(rows.reduce((s, e) => s + (Number(e.taxAmount) || 0), 0));
  return (
    <>
      <PageBar title="Expenses" meta={`${rows.length} this period`}>
        <button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New expense</button>
      </PageBar>
      <section className="card">
        <div className="card-head">
          <label className="search" style={{ flex: '1 1 240px', width: 'auto' }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search expenses…" aria-label="Search expenses" /></label>
          <div style={{ width: 160 }}><Select value={year} onChange={setYear} aria-label="Year" options={[['', 'All Years'], ...fys.map((f) => [f.key, f.label])]} /></div>
          <div style={{ width: 200 }}><Select value={cat} onChange={setCat} aria-label="Category" options={[['', 'All categories'], ...CATEGORIES]} /></div>
          <span className="spacer" /><span className="muted">Total <b><Money value={total} /></b> · {taxName} to claim <b><Money value={tax} /></b></span>
        </div>
        {rows.length === 0 ? <Empty title="No expenses here" action={<button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New expense</button>}>Fuel, rent, phone, tools: the {taxName} in them comes off what you owe.</Empty> : (
          <table className="list"><thead><tr><th>Date</th><th>What for</th><th>Category</th><th className="num">Amount</th><th className="num">{taxName}</th><th /></tr></thead>
            <tbody>{rows.map((e) => (
              <tr key={e.id} className="click" onClick={() => setEditing(e)}>
                <td>{shortDate(e.date)}</td><td><b style={{ color: 'var(--ink)' }}>{e.description || e.category}</b>{e.vendor && <div className="muted small">{e.vendor}</div>}</td><td>{e.category}</td>
                <td className="num"><Money value={e.amount} /></td><td className="num"><Money value={e.taxAmount} /></td>
                <td onClick={(ev) => ev.stopPropagation()}><div className="actions"><button type="button" className="iconbtn" aria-label="Delete" onClick={async () => { if (await confirm('Delete this expense?', 'It moves to Trash.', 'Delete', true)) remove('expenses', e.id); }}><Icon name="trash" /></button></div></td>
              </tr>
            ))}</tbody></table>
        )}
      </section>
      {editing && <ExpenseForm start={editing} onClose={() => setEditing(null)} />}
      {confirmUi}
    </>
  );
}
