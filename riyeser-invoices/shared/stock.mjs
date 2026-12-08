// Riyeser Invoices - stock on hand, worked out from the records (never stored,
// so it can't drift): opening + bought - sold + returned by customers +/- adjustments.
import { r2 } from './money.mjs';

export function stockLevels(items = [], { documents = [], purchases = [], adjustments = [] } = {}) {
  const qty = Object.fromEntries(items.filter((i) => i.trackStock).map((i) => [i.id, Number(i.opening) || 0]));
  const add = (id, n) => { if (id in qty) qty[id] = r2(qty[id] + n); };
  for (const d of documents) {
    if (d.cancelled || d.draft || d.deletedAt) continue;
    const sign = d.type === 'invoice' ? -1 : d.type === 'credit' && d.restock !== false ? 1 : 0;
    if (sign) for (const l of d.lines || []) add(l.itemId, sign * (Number(l.qty) || 0));
  }
  for (const p of purchases) {
    if (p.deletedAt || p.type === 'order' || p.cancelled) continue;
    for (const l of p.lines || []) add(l.itemId, Number(l.qty) || 0);
  }
  for (const a of adjustments) if (!a.deletedAt) add(a.itemId, Number(a.qty) || 0);
  return qty;
}
export const lowStock = (items, levels) => items.filter((i) => i.trackStock && !i.archived && i.reorderAt !== undefined && i.reorderAt !== '' && (levels[i.id] ?? 0) <= Number(i.reorderAt));

// A unique EAN-13 barcode for an item (prefix 2: for use inside your own shop).
export function makeBarcode(seed = Date.now()) {
  const body = `2${String(seed).replace(/\D/g, '').slice(-11).padStart(11, '0')}`;
  const sum = body.split('').reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return body + ((10 - (sum % 10)) % 10);
}
