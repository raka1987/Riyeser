// Riyeser Invoices - dates as 'YYYY-MM-DD' strings in local time (no time zones).
const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
export const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + Number(n || 0)); return iso(d); };
export const addMonths = (s, n) => {
  const d = parse(s); const day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + Number(n || 0));
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return iso(d);
};
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES = MONTHS;
// "9 Dec 2026"
export const shortDate = (s) => { if (!s) return ''; const d = parse(s); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
export const inRange = (s, r) => !!s && s.slice(0, 10) >= r.from && s.slice(0, 10) <= r.to;

// The financial year holding `day`, for a year starting in month `startMonth` (1-12).
export function financialYear(day, startMonth = 7) {
  const d = parse(day); const y = d.getFullYear(); const m = d.getMonth() + 1;
  const startYear = m >= startMonth ? y : y - 1;
  const from = `${startYear}-${pad(startMonth)}-01`;
  const to = addDays(addMonths(from, 12), -1);
  const label = startMonth === 1 ? `${startYear}` : `${startYear}-${String(startYear + 1).slice(2)}`;
  return { key: label, label: startMonth === 1 ? `Year ${startYear}` : `FY ${label}`, from, to };
}
export const financialYears = (day, startMonth, count = 4) => {
  const out = []; let d = day;
  for (let i = 0; i < count; i++) { const fy = financialYear(d, startMonth); out.push(fy); d = addDays(fy.from, -1); }
  return out;
};
// Calendar months / quarters up to `day`, newest first.
export function periods(kind, day, count = 8) {
  const d = parse(day); const out = [];
  if (kind === 'month') {
    for (let i = 0; i < count; i++) {
      const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const from = iso(x); const to = iso(new Date(x.getFullYear(), x.getMonth() + 1, 0));
      out.push({ key: from.slice(0, 7), label: `${MONTHS[x.getMonth()]} ${x.getFullYear()}`, from, to });
    }
    return out;
  }
  const q0 = Math.floor(d.getMonth() / 3);
  for (let i = 0; i < count; i++) {
    const x = new Date(d.getFullYear(), (q0 - i) * 3, 1);
    const from = iso(x); const to = iso(new Date(x.getFullYear(), x.getMonth() + 3, 0));
    out.push({ key: `${x.getFullYear()}-Q${Math.floor(x.getMonth() / 3) + 1}`, label: `${MONTHS[x.getMonth()]} – ${MONTHS[x.getMonth() + 2]} ${x.getFullYear()}`, from, to });
  }
  return out;
}
