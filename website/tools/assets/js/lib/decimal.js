// Exact decimal arithmetic for money using BigInt fixed point (12 decimal places internally).
// Rounding: half away from zero ("commercial rounding") unless stated otherwise.

const SCALE = 12;
const F = 10n ** BigInt(SCALE);

export class DecimalError extends Error {}

/** Parse a user string/number into an internal scaled BigInt. Accepts "1,234.50", "  -3 ", "12.". */
export function parse(input) {
  if (typeof input === 'bigint') return input;
  let s = String(input ?? '').trim().replace(/[\s,]/g, '');
  if (s === '' ) throw new DecimalError('Enter a number.');
  if (/^[$€£¥₹]/.test(s)) s = s.slice(1);
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) throw new DecimalError(`"${input}" is not a valid number.`);
  const neg = s[0] === '-'; s = s.replace(/^[-+]/, '');
  let [i, f = ''] = s.split('.');
  if (f.length > SCALE) throw new DecimalError('Too many decimal places.');
  if (i.replace(/^0+/, '').length > 15) throw new DecimalError('Number is too large.');
  const v = BigInt(i || '0') * F + BigInt((f + '0'.repeat(SCALE)).slice(0, SCALE) || '0');
  return neg ? -v : v;
}
export const fromInt = (n) => BigInt(n) * F;
export const ZERO = 0n;
export const ONE = F;

function divRound(a, b) {
  if (b === 0n) throw new DecimalError('Cannot divide by zero.');
  const neg = (a < 0n) !== (b < 0n);
  const A = a < 0n ? -a : a, B = b < 0n ? -b : b;
  let q = A / B; const r = A % B;
  if (r * 2n >= B) q += 1n;
  return neg ? -q : q;
}
export const add = (a, b) => a + b;
export const sub = (a, b) => a - b;
export const mul = (a, b) => divRound(a * b, F);
export const div = (a, b) => divRound(a * F, b);
export const neg = (a) => -a;
export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const isZero = (a) => a === 0n;
/** Percentage string ("10" meaning 10%) -> rate (0.10). */
export const pct = (s) => div(parse(s), fromInt(100));

/** Round to `dp` places (half away from zero). */
export function round(a, dp = 2) {
  const unit = 10n ** BigInt(SCALE - dp);
  return divRound(a, unit) * unit;
}

/** Format with fixed decimals, thousands separators optional. */
export function format(a, dp = 2, { grouping = true } = {}) {
  const r = round(a, dp);
  const neg = r < 0n; const abs = neg ? -r : r;
  const ip = abs / F; const fp = abs % F;
  let is = ip.toString();
  if (grouping) is = is.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fs = dp > 0 ? '.' + fp.toString().padStart(SCALE, '0').slice(0, dp) : '';
  return (neg && (ip !== 0n || /[1-9]/.test(fs)) ? '-' : '') + is + fs;
}
export const toNumber = (a) => Number(format(a, SCALE, { grouping: false }));

/** Integer power by squaring (exact up to internal precision). */
export function powInt(base, n) {
  if (n < 0) return div(ONE, powInt(base, -n));
  let result = ONE, b = base, e = n;
  while (e > 0) { if (e & 1) result = mul(result, b); b = mul(b, b); e >>= 1; }
  return result;
}

// ---------------- Business calculators ----------------

/** Add tax to a net amount. Returns { net, tax, gross }. */
export function taxAdd(netIn, ratePct) {
  const net = parse(netIn); const r = pct(ratePct);
  if (r < 0n) throw new DecimalError('Tax rate cannot be negative.');
  const tax = round(mul(net, r));
  return { net: round(net), tax, gross: round(net) + tax };
}
/** Remove tax from a gross (tax-inclusive) amount. gross / (1 + rate). */
export function taxRemove(grossIn, ratePct) {
  const gross = parse(grossIn); const r = pct(ratePct);
  if (r < 0n) throw new DecimalError('Tax rate cannot be negative.');
  const net = round(div(gross, ONE + r));
  return { net, tax: round(gross) - net, gross: round(gross) };
}
/** Margin = profit / selling price; markup = profit / cost. */
export function marginMarkup(costIn, priceIn) {
  const cost = parse(costIn), price = parse(priceIn);
  if (cost < 0n || price < 0n) throw new DecimalError('Cost and price cannot be negative.');
  const profit = price - cost;
  return {
    profit,
    margin: price === 0n ? null : mul(div(profit, price), fromInt(100)),
    markup: cost === 0n ? null : mul(div(profit, cost), fromInt(100)),
  };
}
/** Selling price needed for a target margin %: cost / (1 - m). */
export function priceForMargin(costIn, marginPct) {
  const cost = parse(costIn); const m = pct(marginPct);
  if (m >= ONE) throw new DecimalError('Margin must be below 100%.');
  return round(div(cost, ONE - m));
}
/** Selling price for a markup %: cost × (1 + k). */
export function priceForMarkup(costIn, markupPct) {
  return round(mul(parse(costIn), ONE + pct(markupPct)));
}
/** Discount: price after a % off. */
export function discount(priceIn, offPct) {
  const price = parse(priceIn); const off = pct(offPct);
  if (off < 0n || off > ONE) throw new DecimalError('Discount must be between 0% and 100%.');
  const saving = round(mul(price, off));
  return { saving, final: round(price) - saving };
}
/** Percentage change from a to b. */
export function percentChange(aIn, bIn) {
  const a = parse(aIn), b = parse(bIn);
  if (a === 0n) throw new DecimalError('Starting value cannot be zero for a percentage change.');
  return mul(div(b - a, a < 0n ? -a : a), fromInt(100));
}
/**
 * Amortising loan estimate. Assumes a fixed nominal annual rate compounded once per payment period,
 * equal payments in arrears, no fees, no rate changes.
 */
export function loan(principalIn, annualRatePct, years, periodsPerYear = 12) {
  const P = parse(principalIn);
  if (P <= 0n) throw new DecimalError('Loan amount must be greater than zero.');
  const yrs = Number(years);
  if (!Number.isFinite(yrs) || yrs <= 0 || yrs > 50) throw new DecimalError('Term must be between 0 and 50 years.');
  const n = Math.round(yrs * periodsPerYear);
  if (n < 1) throw new DecimalError('Term is too short.');
  const annual = pct(annualRatePct);
  if (annual < 0n) throw new DecimalError('Interest rate cannot be negative.');
  const r = divRound(annual, BigInt(periodsPerYear));
  let payment;
  if (r === 0n) payment = div(P, fromInt(n));
  else {
    const f = powInt(ONE + r, n);
    payment = div(mul(P, mul(r, f)), f - ONE);
  }
  payment = round(payment);
  const total = payment * BigInt(n);
  return { payment, periods: n, total, interest: total - round(P) };
}
