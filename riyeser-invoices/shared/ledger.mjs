// Riyeser Invoices - what is owed: invoices, payments and credit notes together.
// Pure; tested in tests/ledger.test.mjs.
import { r2, documentTotals, invoiceStatus } from './money.mjs';

export const totalsOf = (doc) => documentTotals(doc.lines || [], {
  inclusive: !!doc.inclusive, docDiscount: doc.docDiscount, docDiscountType: doc.docDiscountType,
  shipping: doc.shipping, rounding: doc.rounding,
});

// Each document with its totals, what is paid and credited, what is left and its status.
export function withBalances(documents = [], payments = [], today = '') {
  const paid = {};
  for (const p of payments) {
    if (p.deletedAt) continue;
    for (const a of p.allocations || []) paid[a.documentId] = r2((paid[a.documentId] || 0) + (Number(a.amount) || 0));
  }
  const credited = {};
  for (const d of documents) {
    if (d.type === 'credit' && d.creditFor && !d.cancelled && !d.deletedAt) credited[d.creditFor] = r2((credited[d.creditFor] || 0) + totalsOf(d).total);
  }
  return documents.map((d) => {
    const t = totalsOf(d);
    const p = paid[d.id] || 0; const c = credited[d.id] || 0;
    let status;
    if (d.type === 'invoice') status = invoiceStatus({ total: t.total, paid: p, credited: c, dueDate: d.dueDate, cancelled: d.cancelled, draft: d.draft }, today);
    else if (d.type === 'quote') status = d.cancelled ? 'cancelled' : d.convertedTo ? 'invoiced' : d.draft ? 'draft' : (d.quoteStatus || (d.validUntil && today && d.validUntil < today ? 'expired' : 'sent'));
    else status = d.cancelled ? 'cancelled' : (p >= t.total - 0.004 && t.total > 0 ? 'refunded' : 'issued');
    return { ...d, totals: t, total: t.total, paid: p, credited: c, balance: d.type === 'invoice' && !d.cancelled ? r2(t.total - p - c) : 0, status };
  });
}

// Counts toward sales: issued invoices, less credit notes; not quotes, drafts or cancelled.
export const salesSign = (d) => (d.cancelled || d.draft || d.deletedAt ? 0 : d.type === 'invoice' ? 1 : d.type === 'credit' ? -1 : 0);

// What one customer owes now, and their unpaid invoices oldest first.
export function customerDues(docs, customerId) {
  const open = docs.filter((d) => d.customerId === customerId && d.type === 'invoice' && !d.cancelled && !d.draft && !d.deletedAt && d.balance > 0.004)
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.number || '').localeCompare(b.number || ''));
  return { owed: r2(open.reduce((s, d) => s + d.balance, 0)), open };
}

// Share a payment over unpaid invoices, oldest first (or the ones chosen).
export function allocateOldestFirst(amount, openInvoices) {
  let left = r2(amount); const out = [];
  for (const d of openInvoices) {
    if (left <= 0) break;
    const part = r2(Math.min(left, d.balance));
    if (part > 0) { out.push({ documentId: d.id, amount: part }); left = r2(left - part); }
  }
  return { allocations: out, unallocated: left };
}

// How late the money owed is: not due, 1-30, 31-60, 61-90, over 90 days.
export function ageing(docs, today) {
  const buckets = { current: 0, d30: 0, d60: 0, d90: 0, over: 0 };
  const day = (s) => Date.parse(`${s}T00:00:00`);
  for (const d of docs) {
    if (d.type !== 'invoice' || d.cancelled || d.draft || d.deletedAt || d.balance <= 0.004) continue;
    const late = d.dueDate ? Math.floor((day(today) - day(d.dueDate)) / 86400000) : 0;
    const k = late <= 0 ? 'current' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : late <= 90 ? 'd90' : 'over';
    buckets[k] = r2(buckets[k] + d.balance);
  }
  return buckets;
}
