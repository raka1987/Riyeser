// Riyeser Invoices - money: rounding, formatting, and the totals of a document.
// Pure; shared by the server and the screens; tested in tests/money.test.mjs.

// Round to cents, half away from zero (0.005 -> 0.01), avoiding float drift.
export const r2 = (n) => {
  const x = Number(n) || 0;
  return Math.sign(x) * Math.round((Math.abs(x) + Number.EPSILON) * 100) / 100;
};

const LOCALE = { AUD: 'en-AU', NZD: 'en-NZ', FJD: 'en-FJ', GBP: 'en-GB', EUR: 'en-IE', SGD: 'en-SG', CAD: 'en-CA', USD: 'en-US', ZAR: 'en-ZA', AED: 'en-AE', PGK: 'en-PG', WST: 'en-WS', INR: 'en-IN', JPY: 'ja-JP', CNY: 'zh-CN' };

// "$1,234.50" for AUD in Australia. `home` is the business's own currency:
// another currency is shown with its code so it can't be mistaken ("US$", "NZ$").
export function money(amount, currency = 'AUD', home = currency) {
  const code = currency || 'AUD';
  const locale = code === home ? (LOCALE[code] || 'en-AU') : (LOCALE[home] || 'en-AU');
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(r2(amount));
  } catch {
    return `${code} ${r2(amount).toFixed(2)}`;
  }
}

export const moneySymbol = (currency = 'AUD') => money(0, currency).replace(/[\d.,\s ]/g, '') || currency;

// ---- Totals ---------------------------------------------------------------------
// A line: { qty, price, discount, discountType: 'percent'|'amount', taxRate }.
// `inclusive`: prices already include tax (common for shops); otherwise tax is added.
// The document discount (`docDiscount`, percent or amount) is shared over the
// lines in proportion to their value, before tax, so tax is on what is charged.
// Tax is worked out per line and rounded per line, then summed by rate.
export function lineAmount(line) {
  const qty = Number(line.qty) || 0;
  const price = Number(line.price) || 0;
  const gross = qty * price;
  const d = Number(line.discount) || 0;
  const off = line.discountType === 'amount' ? Math.min(Math.abs(d), Math.abs(gross)) * Math.sign(gross || 1) : gross * Math.min(Math.max(d, 0), 100) / 100;
  return r2(gross - off);
}

export function documentTotals(lines = [], { inclusive = false, docDiscount = 0, docDiscountType = 'percent', shipping = 0, shippingTaxRate = null, rounding = 0 } = {}) {
  const amounts = lines.map(lineAmount);
  const sumLines = r2(amounts.reduce((s, a) => s + a, 0));
  let discountTotal = docDiscountType === 'amount' ? Math.min(Number(docDiscount) || 0, Math.max(sumLines, 0)) : sumLines * Math.min(Math.max(Number(docDiscount) || 0, 0), 100) / 100;
  discountTotal = r2(discountTotal);
  // Share the discount over the lines (the last line takes the rounding cents).
  let left = discountTotal;
  const shared = amounts.map((a, i) => {
    if (i === amounts.length - 1) return r2(a - left);
    const part = sumLines ? r2(discountTotal * a / sumLines) : 0;
    left = r2(left - part);
    return r2(a - part);
  });
  const ship = r2(shipping);
  const shipRate = shippingTaxRate === null || shippingTaxRate === undefined
    ? Math.max(0, ...lines.map((l) => Number(l.taxRate) || 0))   // shipping is taxed like the goods it carries
    : Number(shippingTaxRate) || 0;
  const rows = shared.map((amt, i) => ({ amt, rate: Number(lines[i].taxRate) || 0 }));
  if (ship) rows.push({ amt: ship, rate: shipRate });
  const byRate = {};
  let net = 0; let tax = 0;
  for (const { amt, rate } of rows) {
    const t = inclusive ? r2(amt - amt / (1 + rate / 100)) : r2(amt * rate / 100);
    const n = inclusive ? r2(amt - t) : amt;
    net += n; tax += t;
    const k = String(rate);
    byRate[k] = byRate[k] || { rate, net: 0, tax: 0 };
    byRate[k].net = r2(byRate[k].net + n); byRate[k].tax = r2(byRate[k].tax + t);
  }
  net = r2(net); tax = r2(tax);
  const beforeRound = r2(net + tax);
  // Cash rounding (e.g. 0.05 in Australia for cash sales); 0 = none.
  const step = Number(rounding) || 0;
  const total = step ? r2(Math.round(beforeRound / step) * step) : beforeRound;
  return {
    subtotal: sumLines, discount: discountTotal, shipping: ship, inclusive: !!inclusive,
    net, tax, taxes: Object.values(byRate).filter((x) => x.tax || x.net).sort((a, b) => b.rate - a.rate),
    rounding: r2(total - beforeRound), total,
  };
}

// What is still owed on a document after payments and credits.
export const balanceDue = (total, paid = 0, credited = 0) => r2((Number(total) || 0) - (Number(paid) || 0) - (Number(credited) || 0));

// Status of an invoice from what is paid and its due date (today: 'YYYY-MM-DD').
export function invoiceStatus({ total, paid = 0, credited = 0, dueDate, cancelled, draft }, today) {
  if (cancelled) return 'cancelled';
  if (draft) return 'draft';
  const due = balanceDue(total, paid, credited);
  if (due <= 0.004) return 'paid';
  if (dueDate && today && dueDate < today) return 'overdue';
  if ((Number(paid) || 0) + (Number(credited) || 0) > 0) return 'part-paid';
  return 'unpaid';
}

// Amount in words for the printed invoice: "One Thousand Two Hundred Dollars and Fifty Cents".
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function words999(n) {
  const h = Math.floor(n / 100); const r = n % 100;
  const parts = [];
  if (h) parts.push(`${ONES[h]} Hundred`);
  if (r) parts.push(r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? `-${ONES[r % 10]}` : ''}`);
  return parts.join(' and ');
}
export function numberWords(n) {
  n = Math.floor(Math.abs(n));
  if (!n) return 'Zero';
  const scales = [['Billion', 1e9], ['Million', 1e6], ['Thousand', 1e3]];
  const out = [];
  for (const [name, size] of scales) {
    if (n >= size) { out.push(`${words999(Math.floor(n / size))} ${name}`); n %= size; }
  }
  if (n) out.push(words999(n));
  return out.join(' ');
}
const UNIT_WORDS = { AUD: ['Dollars', 'Cents'], NZD: ['Dollars', 'Cents'], FJD: ['Dollars', 'Cents'], USD: ['Dollars', 'Cents'], SGD: ['Dollars', 'Cents'], CAD: ['Dollars', 'Cents'], WST: ['Tala', 'Sene'], PGK: ['Kina', 'Toea'], GBP: ['Pounds', 'Pence'], EUR: ['Euro', 'Cent'], ZAR: ['Rand', 'Cents'], AED: ['Dirhams', 'Fils'] };
export function amountWords(amount, currency = 'AUD') {
  const [major, minor] = UNIT_WORDS[currency] || [currency, 'Cents'];
  const a = r2(Math.abs(amount));
  const whole = Math.floor(a); const cents = Math.round((a - whole) * 100);
  return `${numberWords(whole)} ${major}${cents ? ` and ${numberWords(cents)} ${minor}` : ''}`;
}
