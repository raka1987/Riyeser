// Riyeser Invoices - checking tax numbers and bank codes as they are typed.
// Each check answers '' (fine, or empty) or a short message.

// Australian Business Number: 11 digits with a check (ATO's method).
export function abnProblem(value) {
  const digits = String(value || '').replace(/\s/g, '');
  if (!digits) return '';
  if (!/^\d{11}$/.test(digits)) return 'An ABN has 11 digits.';
  const w = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  const n = digits.split('').map(Number); n[0] -= 1;
  return n.reduce((s, d, i) => s + d * w[i], 0) % 89 === 0 ? '' : "That ABN doesn't look right: check the digits.";
}
export const formatAbn = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length === 11 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : v; };
// Australian BSB: 6 digits, shown as 123-456.
export const bsbProblem = (v) => { const d = String(v || '').replace(/[\s-]/g, ''); return !d || /^\d{6}$/.test(d) ? '' : 'A BSB has 6 digits (123-456).'; };
export const formatBsb = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length === 6 ? `${d.slice(0, 3)}-${d.slice(3)}` : v; };
// New Zealand GST number: 8 or 9 digits.
export const nzGstProblem = (v) => { const d = String(v || '').replace(/[\s-]/g, ''); return !d || /^\d{8,9}$/.test(d) ? '' : 'An NZ GST number has 8 or 9 digits.'; };

// The tax number check for a country ('' when there is none).
export function taxIdProblem(country, value) {
  if (country === 'AU') return abnProblem(value);
  if (country === 'NZ') return nzGstProblem(value);
  return '';
}
export function postcodeProblem(pattern, value, label = 'Postcode') {
  if (!value || !pattern) return '';
  return pattern.test(String(value).trim()) ? '' : `That ${label.toLowerCase()} doesn't look right.`;
}
