// Riyeser Invoices - Suppliers: who you buy from and what you owe each.
import { useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar, go } from '../app.jsx';
import { useData } from '../data.jsx';
import { Money, Empty, useConfirm } from '../parts/ui.jsx';
import ClientForm from '../parts/client-form.jsx';
import { billTotals, billPaid } from './purchases.jsx';
import { r2 } from '../../shared/money.mjs';

export default function Suppliers() {
  const { suppliers = [], purchases = [], expenses = [], remove } = useData();
  const [confirm, confirmUi] = useConfirm();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const owe = (s) => r2(purchases.filter((b) => b.supplierId === s.id && (b.type || 'bill') === 'bill' && !b.cancelled).reduce((t, b) => t + Math.max(0, billTotals(b).total - billPaid(b)), 0) + (Number(s.opening) || 0));
  const bought = (s) => r2(purchases.filter((b) => b.supplierId === s.id && (b.type || 'bill') === 'bill').reduce((t, b) => t + billTotals(b).total, 0) + expenses.filter((e) => e.supplierId === s.id).reduce((t, e) => t + (Number(e.amount) || 0), 0));
  const rows = suppliers.filter((s) => !q || `${s.name} ${s.email || ''} ${s.phone || ''}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <PageBar title="Suppliers" meta={`${suppliers.length} supplier${suppliers.length === 1 ? '' : 's'}`}>
        <button type="button" className="btn" onClick={() => go('purchases')}><Icon name="cart" />Purchases</button>
        <button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New supplier</button>
      </PageBar>
      <section className="card">
        <div className="card-head"><label className="search" style={{ flex: '1 1 260px', width: 'auto' }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search suppliers…" aria-label="Search suppliers" /></label></div>
        {rows.length === 0 ? <Empty title="No suppliers yet" action={<button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New supplier</button>}>Suppliers are also saved when you type a new name on a bill.</Empty> : (
          <table className="list"><thead><tr><th>Name</th><th>Contact</th><th className="num">Bought</th><th className="num">You owe</th><th /></tr></thead>
            <tbody>{rows.map((s) => (
              <tr key={s.id} className="click" onClick={() => setEditing(s)}>
                <td><b style={{ color: 'var(--ink)' }}>{s.name}</b>{s.taxId && <div className="muted small">{s.taxId}</div>}</td>
                <td>{s.email}{s.phone && <div className="muted small">{s.phone}</div>}</td>
                <td className="num"><Money value={bought(s)} /></td>
                <td className="num">{owe(s) > 0.004 ? <b><Money value={owe(s)} /></b> : <span className="muted">—</span>}</td>
                <td onClick={(e) => e.stopPropagation()}><div className="actions"><button type="button" className="iconbtn" aria-label={`Delete ${s.name}`} onClick={async () => {
                  if (purchases.some((b) => b.supplierId === s.id)) { window.alert(`${s.name} has bills, so it stays.`); return; }
                  if (await confirm(`Delete ${s.name}?`, 'It moves to Trash.', 'Delete', true)) remove('suppliers', s.id);
                }}><Icon name="trash" /></button></div></td>
              </tr>
            ))}</tbody></table>
        )}
      </section>
      {editing && <ClientForm kind="suppliers" start={editing} onClose={() => setEditing(null)} />}
      {confirmUi}
    </>
  );
}
