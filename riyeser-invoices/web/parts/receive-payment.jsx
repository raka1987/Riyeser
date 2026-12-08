// Riyeser Invoices - Receive payment: money from a client, for one invoice or
// shared over their unpaid invoices oldest first. What's left over stays as
// credit on the client's account.
import { useMemo, useState } from 'react';
import { Modal, Field, Input, NumberInput, Select, Money, Picker } from './ui.jsx';
import { useData, toast } from '../data.jsx';
import { customerDues, allocateOldestFirst } from '../../shared/ledger.mjs';
import { r2 } from '../../shared/money.mjs';
import { shortDate } from '../../shared/dates.mjs';

export const METHODS = ['Bank transfer', 'Cash', 'Card', 'Cheque', 'PayID', 'Other'];

export default function ReceivePayment({ start = {}, existing, onClose }) {
  const { customers = [], docs, accounts = [], today, save } = useData();
  const [customerId, setCustomerId] = useState(existing?.customerId || start.customerId || '');
  const [text, setText] = useState(customers.find((c) => c.id === (existing?.customerId || start.customerId))?.name || '');
  const dues = useMemo(() => {
    const base = customerDues(docs, customerId);
    if (!existing) return base;
    // Editing: this payment's own amounts count as still owed.
    const back = Object.fromEntries((existing.allocations || []).map((a) => [a.documentId, a.amount]));
    const open = docs.filter((d) => d.customerId === customerId && d.type === 'invoice' && !d.cancelled && (d.balance > 0.004 || back[d.id]))
      .map((d) => ({ ...d, balance: r2(d.balance + (back[d.id] || 0)) }));
    return { owed: r2(open.reduce((s, d) => s + d.balance, 0)), open };
  }, [docs, customerId, existing]);
  const first = start.documentId ? dues.open.find((d) => d.id === start.documentId) : null;
  const [amount, setAmount] = useState(existing?.amount ?? (first ? first.balance : ''));
  const [chosen, setChosen] = useState(() => (existing ? Object.fromEntries((existing.allocations || []).map((a) => [a.documentId, a.amount])) : first ? { [first.id]: first.balance } : null));
  const [date, setDate] = useState(existing?.date || today);
  const [method, setMethod] = useState(existing?.method || 'Bank transfer');
  const [accountId, setAccountId] = useState(existing?.accountId || accounts.find((a) => a.kind === 'bank')?.id || '');
  const [reference, setReference] = useState(existing?.reference || '');
  const [busy, setBusy] = useState(false);

  // Unless invoices were picked one by one, the amount goes to the oldest first.
  const auto = allocateOldestFirst(Number(amount) || 0, dues.open);
  const allocations = chosen ? Object.entries(chosen).filter(([, v]) => Number(v) > 0).map(([documentId, v]) => ({ documentId, amount: r2(v) })) : auto.allocations;
  const allocated = r2(allocations.reduce((s, a) => s + a.amount, 0));
  const extra = r2((Number(amount) || 0) - allocated);

  const submit = async () => {
    if (!customerId) { toast('Pick the client who paid', 'bad'); return; }
    if (!(Number(amount) > 0)) { toast('Type the amount received', 'bad'); return; }
    if (extra < -0.004) { toast('The invoices ticked add up to more than the amount received', 'bad'); return; }
    setBusy(true);
    try {
      const c = customers.find((x) => x.id === customerId);
      const p = await save('payments', { ...(existing || {}), customerId, customerName: c?.name || text, date, amount: r2(amount), method, accountId, reference, allocations, onAccount: Math.max(0, extra) });
      toast(`Payment ${p.number} saved${extra > 0.004 ? ' · the rest is credit on their account' : ''}`);
      onClose();
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };

  return (
    <Modal title={existing ? `Payment ${existing.number}` : 'Receive payment'} onClose={onClose} wide
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn pri" onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Save payment'}</button></>}>
      <div className="grid2">
        <Field label="Received from">
          <Picker value={text} onText={(v) => { setText(v); setCustomerId(''); setChosen(null); }} placeholder="Client name"
            options={customers.map((c) => ({ key: c.id, label: c.name, extra: c.email || c.phone || '', value: c.id }))}
            onPick={(id) => { setCustomerId(id); setText(customers.find((c) => c.id === id)?.name || ''); setChosen(null); }} />
        </Field>
        <Field label="Amount received"><NumberInput value={amount} onChange={setAmount} min="0" /></Field>
      </div>
      <div className="grid3">
        <Field label="Date"><Input type="date" value={date} onChange={setDate} /></Field>
        <Field label="How they paid"><Select value={method} onChange={setMethod} options={METHODS} /></Field>
        <Field label="Paid into"><Select value={accountId} onChange={setAccountId} options={[['', accounts.length ? 'Choose…' : 'No accounts yet'], ...accounts.map((a) => [a.id, a.name])]} /></Field>
      </div>
      <Field label="Reference (optional)"><Input value={reference} onChange={setReference} placeholder="Bank reference, cheque number…" /></Field>
      {customerId && (
        <div className="card">
          <div className="card-head"><b>Unpaid invoices</b><span className="muted small">Owes <Money value={dues.owed} /></span><span className="spacer" />
            {chosen ? <button type="button" className="linkbtn small" onClick={() => setChosen(null)}>Settle oldest first</button> : <span className="muted small">Paying the oldest first</span>}</div>
          {dues.open.length === 0 ? <div className="empty" style={{ padding: 16 }}>Nothing unpaid. The payment will be credit on their account.</div> : (
            <table className="list"><thead><tr><th /><th>Invoice</th><th>Date</th><th className="num">Owing</th><th className="num">This payment</th></tr></thead><tbody>
              {dues.open.map((d) => {
                const val = chosen ? (chosen[d.id] ?? '') : (auto.allocations.find((a) => a.documentId === d.id)?.amount ?? '');
                return (
                  <tr key={d.id}>
                    <td><input type="checkbox" aria-label={`Pay ${d.number}`} checked={Number(val) > 0} onChange={(e) => {
                      const base = chosen || Object.fromEntries(auto.allocations.map((a) => [a.documentId, a.amount]));
                      setChosen({ ...base, [d.id]: e.target.checked ? d.balance : 0 });
                      if (e.target.checked && !(Number(amount) > 0)) setAmount(d.balance);
                    }} /></td>
                    <td>{d.number}</td><td>{shortDate(d.date)}</td><td className="num"><Money value={d.balance} /></td>
                    <td className="num" style={{ width: 140 }}><NumberInput value={val} onChange={(v) => setChosen({ ...(chosen || Object.fromEntries(auto.allocations.map((a) => [a.documentId, a.amount]))), [d.id]: v })} min="0" aria-label={`Amount for ${d.number}`} /></td>
                  </tr>
                );
              })}
            </tbody></table>
          )}
          <div className="row" style={{ padding: '10px 18px', borderTop: '1px solid #eef1f5' }}>
            <span className="muted">On invoices <b><Money value={allocated} /></b></span>
            {extra > 0.004 && <span className="muted">· Credit on account <b><Money value={extra} /></b></span>}
            {extra < -0.004 && <span style={{ color: 'var(--bad)' }}>· <Money value={-extra} /> more than received</span>}
          </div>
        </div>
      )}
    </Modal>
  );
}
