// Riyeser Invoices - cash and bank accounts: every movement and the running balance.
import { r2 } from './money.mjs';

// All the money in and out of one account, oldest first, with a running balance.
// payments: received from clients; expenses / purchasePayments: paid out;
// moves: deposits, withdrawals, transfers and owner's money.
export function accountLedger(account, { payments = [], expenses = [], purchases = [], moves = [] }) {
  const rows = [];
  for (const p of payments) if (p.accountId === account.id) rows.push({ date: p.date, text: `Payment ${p.number || ''} from ${p.customerName || ''}`.trim(), amount: Number(p.amount) || 0, ref: { kind: 'payments', id: p.id } });
  for (const e of expenses) if (e.paidFrom === account.id) rows.push({ date: e.date, text: `Expense: ${e.description || e.category || ''}`, amount: -(Number(e.amount) || 0), ref: { kind: 'expenses', id: e.id } });
  for (const b of purchases) for (const pp of b.payments || []) if (pp.accountId === account.id) rows.push({ date: pp.date, text: `Paid ${b.supplierName || ''} ${b.number || b.billNumber || ''}`.trim(), amount: -(Number(pp.amount) || 0), ref: { kind: 'purchases', id: b.id } });
  for (const m of moves) {
    if (m.accountId === account.id) rows.push({ date: m.date, text: m.text || MOVE[m.kind] || 'Money moved', amount: (m.kind === 'in' ? 1 : -1) * (Number(m.amount) || 0), ref: { kind: 'moves', id: m.id } });
    if (m.kind === 'transfer' && m.toAccountId === account.id) rows.push({ date: m.date, text: m.text || 'Transfer in', amount: Number(m.amount) || 0, ref: { kind: 'moves', id: m.id } });
  }
  rows.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  let bal = Number(account.opening) || 0;
  const out = rows.map((r) => ({ ...r, balance: (bal = r2(bal + r.amount)) }));
  return { rows: out, balance: r2(bal) };
}
export const MOVE = { in: 'Money in', out: 'Money out', transfer: 'Transfer' };
