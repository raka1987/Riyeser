// Riyeser Invoices - Receipts: money received from clients, and a printable receipt.
import { useMemo, useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar, useRoute } from '../app.jsx';
import { useData, toast } from '../data.jsx';
import { Money, Empty, Select, useConfirm, Modal } from '../parts/ui.jsx';
import ReceivePayment, { METHODS } from '../parts/receive-payment.jsx';
import { shortDate, financialYears, inRange } from '../../shared/dates.mjs';
import { money, r2 } from '../../shared/money.mjs';

export default function Receipts() {
  const { payments: raw = [], customers = [], docs, accounts = [], country, today, remove, settings, currency } = useData();
  const payments = raw.map((p) => (p.customerName ? p : { ...p, customerName: customers.find((c) => c.id === p.customerId)?.name || '' }));
  const [confirm, confirmUi] = useConfirm();
  const [q, setQ] = useState('');
  const [method, setMethod] = useState('');
  const [year, setYear] = useState('');
  const newFromMenu = useRoute().query?.new === '1';
  const [editing, setEditing] = useState(newFromMenu ? {} : null);
  const [printing, setPrinting] = useState(null);
  const fys = financialYears(today, country.fyStartMonth, 4);
  const num = (id) => docs.find((d) => d.id === id)?.number || '';
  const rows = useMemo(() => {
    const s = q.toLowerCase().trim();
    return payments.filter((p) => (!s || `${p.number} ${p.customerName || ''} ${p.reference || ''} ${(p.allocations || []).map((a) => num(a.documentId)).join(' ')}`.toLowerCase().includes(s))
      && (!method || p.method === method) && (!year || inRange(p.date, fys.find((f) => f.key === year))))
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.number || '').localeCompare(a.number || ''));
  }, [payments, q, method, year, docs]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = r2(rows.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const del = async (p) => {
    if (!await confirm(`Delete receipt ${p.number}?`, 'The invoices it paid will show as owing again. It moves to Trash.', 'Delete', true)) return;
    await remove('payments', p.id); toast(`${p.number} deleted`);
  };
  return (
    <>
      <PageBar title="Receipts" meta={`${payments.length} payment${payments.length === 1 ? '' : 's'}`}>
        <button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New receipt</button>
      </PageBar>
      <section className="card">
        <div className="card-head">
          <label className="search" style={{ flex: '1 1 260px', width: 'auto' }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search client, receipt or invoice number…" aria-label="Search receipts" /></label>
          <div style={{ width: 150 }}><Select value={year} onChange={setYear} aria-label="Year" options={[['', 'All Years'], ...fys.map((f) => [f.key, f.label])]} /></div>
          <div style={{ width: 150 }}><Select value={method} onChange={setMethod} aria-label="How paid" options={[['', 'All methods'], ...METHODS]} /></div>
          <span className="spacer" /><span className="muted">Total <b><Money value={total} /></b></span>
        </div>
        {rows.length === 0 ? <Empty title="No receipts yet" action={<button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New receipt</button>}>Record a payment here, or from an invoice with Receive payment.</Empty> : (
          <div className="table-wrap"><table className="list">
            <thead><tr><th>Receipt</th><th>Date</th><th>Client</th><th>For</th><th>How</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id} className="click" onClick={() => setEditing({ existing: p })}>
                <td><b>{p.number}</b></td><td>{shortDate(p.date)}</td><td>{p.customerName}</td>
                <td className="small">{(p.allocations || []).map((a) => num(a.documentId)).filter(Boolean).join(', ') || <span className="muted">On account</span>}{Number(p.onAccount) > 0.004 && (p.allocations || []).length > 0 && <span className="muted"> + credit</span>}</td>
                <td>{p.method}{p.accountId && <div className="muted small">{accounts.find((a) => a.id === p.accountId)?.name}</div>}</td>
                <td className="num"><b><Money value={p.amount} /></b></td>
                <td onClick={(e) => e.stopPropagation()}><div className="actions">
                  <button type="button" className="iconbtn" title="Print receipt" aria-label={`Print ${p.number}`} onClick={() => setPrinting(p)}><Icon name="print" /></button>
                  <button type="button" className="iconbtn" title="Delete" aria-label={`Delete ${p.number}`} onClick={() => del(p)}><Icon name="trash" /></button>
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
      {editing && <ReceivePayment existing={editing.existing} onClose={() => setEditing(null)} />}
      {printing && (
        <Modal title={`Receipt ${printing.number}`} onClose={() => setPrinting(null)} footer={<button type="button" className="btn pri" onClick={() => window.print()}><Icon name="print" />Print / PDF</button>}>
          <div className="paper print-target">
            <div className="ph"><div className="from"><b>{settings.business?.name}</b><div>{settings.business?.taxId && `${country.taxId} ${settings.business.taxId}`}</div></div><div style={{ textAlign: 'right' }}><h1>Receipt</h1><div><b>{printing.number}</b></div><div>{shortDate(printing.date)}</div></div></div>
            <p style={{ marginTop: 20 }}>Received from <b>{printing.customerName}</b> the sum of <b>{money(printing.amount, currency)}</b> by {printing.method.toLowerCase()}{printing.reference ? ` (ref ${printing.reference})` : ''}.</p>
            {(printing.allocations || []).length > 0 && <table><thead><tr><th>For invoice</th><th className="r">Amount</th></tr></thead><tbody>{printing.allocations.map((a) => <tr key={a.documentId}><td>{num(a.documentId)}</td><td className="r">{money(a.amount, currency)}</td></tr>)}</tbody></table>}
            {Number(printing.onAccount) > 0.004 && <p>Credit on account: {money(printing.onAccount, currency)}</p>}
            <p style={{ marginTop: 24 }}>Thank you.</p>
          </div>
        </Modal>
      )}
      {confirmUi}
    </>
  );
}
