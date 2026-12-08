// Riyeser Invoices - document numbers: a prefix and a counter ("INV-0001").
export const DEFAULT_PREFIX = { invoice: 'INV-', quote: 'QU-', credit: 'CN-', receipt: 'RCT-', purchase: 'PUR-', order: 'PO-' };
export const formatNumber = (prefix, n, digits = 4) => `${prefix || ''}${String(n).padStart(digits, '0')}`;
// The next number not already used: counter is the last one issued.
export function nextNumber({ prefix, counter = 0, digits = 4, used = new Set() }) {
  let n = Number(counter) || 0;
  let num;
  do { n += 1; num = formatNumber(prefix, n, digits); } while (used.has(num));
  return { number: num, counter: n };
}
