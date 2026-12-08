// Riyeser Invoices - Recurring: invoices that repeat (rent, maintenance contracts...).
// Due ones are made when the program opens (if "make automatically" is on) or here.
import { useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar } from '../app.jsx';
import { useData, toast } from '../data.jsx';
import { Money, Empty, Modal, Field, Input, NumberInput, Select, Check, Picker, Pill, useConfirm } from '../parts/ui.jsx';
import { FREQUENCIES, dueRuns } from '../../shared/recurring.mjs';
import { documentTotals } from '../../shared/money.mjs';
import { addDays, shortDate } from '../../shared/dates.mjs';

// Make the invoices every active template owes up to today. Returns how many.
export async function makeDueInvoices({ recurring = [], customers = [], settings, today, save }, only = null) {
  let made = 0;
  for (const t of recurring) {
    if (only && t.id !== only) continue;
    const { dates, next } = dueRuns(t, today);
    if (!dates.length) continue;
    const c = customers.find((x) => x.id === t.customerId) || {};
    for (const date of dates) {
      await save('documents', { type: 'invoice', date, dueDate: addDays(date, t.dueDays ?? settings.invoice?.dueDays ?? 14), customerId: t.customerId,
        customer: { name: c.name || t.customerName, email: c.email, street: c.street, town: c.town, region: c.region, postcode: c.postcode, taxId: c.taxId },
        lines: t.lines, inclusive: !!t.inclusive, currency: t.currency || settings.currency, notes: t.notes || '', terms: settings.invoice?.terms || '', recurringId: t.id });
      made += 1;
    }
    await save('recurring', { ...t, nextDate: next, lastRun: today });
  }
  return made;
}

function TemplateForm({ start, onClose }) {
  const data = useData();
  const { customers = [], items = [], settings, country, today, save } = data;
  const rates = settings.taxRates || country.rates;
  const [t, setT] = useState({ frequency: 'monthly', nextDate: today, active: true, auto: true, lines: [{ name: '', qty: 1, price: '', taxRate: settings.invoice?.taxRate ?? rates[0] }], ...start });
  const [clientText, setClientText] = useState(customers.find((c) => c.id === t.customerId)?.name || '');
  const set = (k) => (v) => setT((x) => ({ ...x, [k]: v }));
  const setLine = (i, patch) => setT((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const total = documentTotals(t.lines, { inclusive: t.inclusive }).total;
  const submit = async () => {
    if (!t.customerId) { toast('Pick a client (add them under Clients first)', 'bad'); return; }
    if (!t.lines.some((l) => l.name && Number(l.price))) { toast('Add what you charge each time', 'bad'); return; }
    await save('recurring', { ...t, name: t.name || `${clientText} – ${FREQUENCIES.find((f) => f[0] === t.frequency)[1].toLowerCase()}`, customerName: clientText, total });
    toast('Recurring invoice saved'); onClose();
  };
  return (
    <Modal title={t.id ? 'Edit recurring invoice' : 'New recurring invoice'} onClose={onClose} wide
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn pri" onClick={submit}>Save</button></>}>
      <div className="grid2">
        <Field label="Client"><Picker value={clientText} onText={setClientText} options={customers.map((c) => ({ key: c.id, label: c.name, value: c.id }))} onPick={(id) => { set('customerId')(id); setClientText(customers.find((c) => c.id === id)?.name || ''); }} placeholder="Type a client's name" /></Field>
        <Field label="Name (optional)"><Input value={t.name} onChange={set('name')} placeholder="e.g. Monthly maintenance" /></Field>
      </div>
      <div className="grid3">
        <Field label="How often"><Select value={t.frequency} onChange={set('frequency')} options={FREQUENCIES} /></Field>
        <Field label="Next invoice date"><Input type="date" value={t.nextDate} onChange={set('nextDate')} /></Field>
        <Field label="Stop after (optional)"><Input type="date" value={t.endDate} onChange={set('endDate')} /></Field>
      </div>
      <div>
        {t.lines.map((l, i) => (
          <div key={i} className="row" style={{ marginBottom: 6, flexWrap: 'nowrap' }}>
            <div style={{ flex: 3 }}><Picker value={l.name} onText={(v) => setLine(i, { name: v })} options={items.map((it) => ({ key: it.id, label: it.name, value: it.id }))} onPick={(id) => { const it = items.find((x) => x.id === id); setLine(i, { name: it.name, price: it.price, taxRate: it.taxRate ?? rates[0], unit: it.unit }); }} placeholder="What you charge for" /></div>
            <div style={{ width: 80 }}><NumberInput value={l.qty} onChange={(v) => setLine(i, { qty: v })} aria-label="Qty" /></div>
            <div style={{ width: 110 }}><NumberInput value={l.price} onChange={(v) => setLine(i, { price: v })} aria-label="Price" placeholder="Price" /></div>
            <div style={{ width: 110 }}><Select value={String(l.taxRate)} onChange={(v) => setLine(i, { taxRate: Number(v) })} options={rates.map((r) => [String(r), r ? `${r}%` : 'Free'])} aria-label="Tax" /></div>
            <button type="button" className="iconbtn" aria-label="Remove line" onClick={() => setT((x) => ({ ...x, lines: x.lines.length > 1 ? x.lines.filter((_, j) => j !== i) : x.lines }))}><Icon name="x" size={14} /></button>
          </div>
        ))}
        <div className="row"><button type="button" className="btn sm" onClick={() => setT((x) => ({ ...x, lines: [...x.lines, { name: '', qty: 1, price: '', taxRate: rates[0] }] }))}><Icon name="plus" size={14} />Add line</button><span className="spacer" />Each invoice: <b><Money value={total} /></b></div>
      </div>
      <Check checked={t.auto} onChange={set('auto')}>Make these invoices automatically when Riyeser Invoices opens</Check>
      <Check checked={t.active} onChange={set('active')}>Active</Check>
    </Modal>
  );
}

export default function Recurring() {
  const data = useData();
  const { recurring = [], today, save, remove } = data;
  const [confirm, confirmUi] = useConfirm();
  const [editing, setEditing] = useState(null);
  const due = recurring.filter((t) => dueRuns(t, today).dates.length);
  const run = async (only) => { const n = await makeDueInvoices(data, only); toast(n ? `${n} invoice${n === 1 ? '' : 's'} made` : 'Nothing due'); };
  return (
    <>
      <PageBar title="Recurring" meta={`${recurring.filter((t) => t.active).length} active`}>
        <button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New recurring invoice</button>
      </PageBar>
      {due.length > 0 && <div className="notice warn"><Icon name="calendar" /><span>{due.length} recurring invoice{due.length === 1 ? ' is' : 's are'} due.</span><span className="spacer" /><button type="button" className="btn sm pri" onClick={() => run()}>Make them now</button></div>}
      <section className="card">
        {recurring.length === 0 ? <Empty title="No recurring invoices" action={<button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New recurring invoice</button>}>For rent, maintenance contracts, subscriptions: made for you on the day.</Empty> : (
          <table className="list"><thead><tr><th>Name</th><th>Client</th><th>How often</th><th>Next</th><th className="num">Each</th><th>Status</th><th /></tr></thead>
            <tbody>{recurring.map((t) => (
              <tr key={t.id} className="click" onClick={() => setEditing(t)}>
                <td><b>{t.name}</b>{t.auto && <div className="muted small">Made automatically</div>}</td><td>{t.customerName}</td>
                <td>{FREQUENCIES.find((f) => f[0] === t.frequency)?.[1]}</td><td>{shortDate(t.nextDate)}{t.endDate && <div className="muted small">until {shortDate(t.endDate)}</div>}</td>
                <td className="num"><Money value={t.total} /></td><td><Pill status={t.active ? 'active' : 'paused'} /></td>
                <td onClick={(e) => e.stopPropagation()}><div className="actions">
                  <button type="button" className="btn sm" onClick={() => run(t.id)} disabled={!dueRuns(t, today).dates.length} title="Make the invoices that are due">Make now</button>
                  <button type="button" className="btn sm" onClick={() => save('recurring', { ...t, active: !t.active })}>{t.active ? 'Pause' : 'Start'}</button>
                  <button type="button" className="iconbtn" aria-label="Delete" onClick={async () => { if (await confirm('Delete this recurring invoice?', 'Invoices already made stay.', 'Delete', true)) remove('recurring', t.id); }}><Icon name="trash" /></button>
                </div></td>
              </tr>
            ))}</tbody></table>
        )}
      </section>
      {editing && <TemplateForm start={editing} onClose={() => setEditing(null)} />}
      {confirmUi}
    </>
  );
}
