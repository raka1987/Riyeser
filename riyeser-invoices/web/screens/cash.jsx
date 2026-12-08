// Riyeser Invoices - Cash & bank: each account's balance and every movement in it.
import { useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar } from '../app.jsx';
import { useData, toast } from '../data.jsx';
import { Money, Empty, Modal, Field, Input, NumberInput, Select, useConfirm } from '../parts/ui.jsx';
import { accountLedger, MOVE } from '../../shared/cashbook.mjs';
import { shortDate } from '../../shared/dates.mjs';

function AccountForm({ start, onClose }) {
  const { save, today, saveSettings } = useData();
  const [a, setA] = useState({ kind: 'bank', opening: 0, openingDate: today, ...start });
  const set = (k) => (v) => setA((x) => ({ ...x, [k]: v }));
  const submit = async () => {
    if (!a.name?.trim()) { toast('Name the account', 'bad'); return; }
    await save('accounts', { ...a, opening: Number(a.opening) || 0 }); await saveSettings({ openingDone: true });
    toast(`${a.name} saved`); onClose();
  };
  return (
    <Modal title={a.id ? a.name : 'New account'} onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn pri" onClick={submit}>Save</button></>}>
      <div className="grid2">
        <Field label="Name"><Input value={a.name} onChange={set('name')} placeholder="e.g. CBA business account, Cash tin" autoFocus /></Field>
        <Field label="Kind"><Select value={a.kind} onChange={set('kind')} options={[['bank', 'Bank account'], ['cash', 'Cash']]} /></Field>
      </div>
      <div className="grid2">
        <Field label="Balance on the day you started" hint="From your bank statement, or what's in the till"><NumberInput value={a.opening} onChange={set('opening')} /></Field>
        <Field label="That day"><Input type="date" value={a.openingDate} onChange={set('openingDate')} /></Field>
      </div>
    </Modal>
  );
}

function MoveForm({ start, onClose }) {
  const { accounts = [], save, today } = useData();
  const [m, setM] = useState({ kind: 'in', date: today, accountId: accounts[0]?.id, ...start });
  const set = (k) => (v) => setM((x) => ({ ...x, [k]: v }));
  const submit = async () => {
    if (!(Number(m.amount) > 0)) { toast('Type the amount', 'bad'); return; }
    if (m.kind === 'transfer' && (!m.toAccountId || m.toAccountId === m.accountId)) { toast('Pick the account it went to', 'bad'); return; }
    await save('moves', { ...m, amount: Number(m.amount) }); toast('Saved'); onClose();
  };
  return (
    <Modal title="Move money" onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn pri" onClick={submit}>Save</button></>}>
      <div className="tabs">{Object.entries(MOVE).map(([k, l]) => <button key={k} type="button" className={`tab soft ${m.kind === k ? 'on' : ''}`} onClick={() => set('kind')(k)}>{l}</button>)}</div>
      <div className="grid2">
        <Field label={m.kind === 'transfer' ? 'From' : 'Account'}><Select value={m.accountId} onChange={set('accountId')} options={accounts.map((a) => [a.id, a.name])} /></Field>
        {m.kind === 'transfer' ? <Field label="To"><Select value={m.toAccountId || ''} onChange={set('toAccountId')} options={[['', 'Choose…'], ...accounts.filter((a) => a.id !== m.accountId).map((a) => [a.id, a.name])]} /></Field>
          : <Field label="Amount"><NumberInput value={m.amount} onChange={set('amount')} min="0" /></Field>}
      </div>
      <div className="grid2">
        {m.kind === 'transfer' && <Field label="Amount"><NumberInput value={m.amount} onChange={set('amount')} min="0" /></Field>}
        <Field label="Date"><Input type="date" value={m.date} onChange={set('date')} /></Field>
      </div>
      <Field label="What for"><Input value={m.text} onChange={set('text')} placeholder={m.kind === 'in' ? "Owner's money put in, a loan, interest…" : m.kind === 'out' ? 'Owner drawings, bank fees…' : 'Cash banked'} /></Field>
    </Modal>
  );
}

export default function CashBank() {
  const data = useData();
  const { accounts = [], remove } = data;
  const [confirm, confirmUi] = useConfirm();
  const [open, setOpen] = useState(accounts[0]?.id || null);
  const [editing, setEditing] = useState(null);
  const [moving, setMoving] = useState(null);
  const ledgers = Object.fromEntries(accounts.map((a) => [a.id, accountLedger(a, data)]));
  const acct = accounts.find((a) => a.id === open);
  return (
    <>
      <PageBar title="Cash & bank" meta={`${accounts.length} account${accounts.length === 1 ? '' : 's'}`}>
        {accounts.length > 0 && <button type="button" className="btn" onClick={() => setMoving({ accountId: open })}><Icon name="repeat" />Move money</button>}
        <button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New account</button>
      </PageBar>
      {accounts.length === 0 ? <section className="card"><Empty title="No accounts yet" action={<button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />Add your bank account</button>}>Add your bank account and cash with what was in each the day you started. Payments you receive and expenses you pay then keep the balances up to date.</Empty></section> : <>
        <div className="grid4">{accounts.map((a) => (
          <button key={a.id} type="button" className="card tile" style={{ textAlign: 'left', cursor: 'pointer', border: a.id === open ? '2px solid var(--brand)' : undefined }} onClick={() => setOpen(a.id)}>
            <span className="ti"><Icon name={a.kind === 'cash' ? 'money' : 'bank'} /></span>
            <div><div className="lbl">{a.name}</div><div className="val"><Money value={ledgers[a.id].balance} /></div><div className="sub">{ledgers[a.id].rows.length} movements</div></div>
          </button>
        ))}</div>
        {acct && <section className="card">
          <div className="card-head"><h2>{acct.name}</h2><span className="muted small">Started with <Money value={acct.opening} /> on {shortDate(acct.openingDate)}</span><span className="spacer" />
            <button type="button" className="btn sm" onClick={() => setEditing(acct)}><Icon name="pencil" size={14} />Edit</button>
            <button type="button" className="btn sm danger" onClick={async () => { if (ledgers[acct.id].rows.length) { toast('This account has movements, so it stays.', 'bad'); return; } if (await confirm(`Delete ${acct.name}?`, 'It moves to Trash.', 'Delete', true)) { await remove('accounts', acct.id); setOpen(null); } }}><Icon name="trash" size={14} />Delete</button></div>
          {ledgers[acct.id].rows.length === 0 ? <Empty title="No movements yet">Payments received into this account, expenses paid from it and money moved show here.</Empty> : (
            <table className="list"><thead><tr><th>Date</th><th>Details</th><th className="num">In</th><th className="num">Out</th><th className="num">Balance</th></tr></thead>
              <tbody>{[...ledgers[acct.id].rows].reverse().map((r, i) => (
                <tr key={i}><td>{shortDate(r.date)}</td><td>{r.text}</td><td className="num">{r.amount > 0 ? <Money value={r.amount} /> : ''}</td><td className="num">{r.amount < 0 ? <Money value={-r.amount} /> : ''}</td><td className="num"><b><Money value={r.balance} /></b></td></tr>
              ))}</tbody></table>
          )}
        </section>}
      </>}
      {editing && <AccountForm start={editing} onClose={() => setEditing(null)} />}
      {moving && <MoveForm start={moving} onClose={() => setMoving(null)} />}
      {confirmUi}
    </>
  );
}
