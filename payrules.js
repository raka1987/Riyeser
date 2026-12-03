// Pay rules (2.5.0): overtime, weekend and night rates, and public holidays, for any country.
//
// Every rate here is a setting the business sets for its own award, agreement, wage order or contract. Payroll ships
// with GENERIC starting values (DEFAULT_RULES) that are not any country's law, and they change nobody's pay until an
// admin has checked them and ticked "I've checked these rules" (rules.confirmed). Pure functions: no database here.
//
// Salaried staff, and anyone ticked "No overtime or penalty rates" on their Staff record, are paid as before.
// How an hour's rate is chosen: each paid hour gets the HIGHEST rate that applies to it (rates never stack):
//   public holiday worked > daily overtime step / weekly overtime > night hours > the day's rate (e.g. Sunday) > 1×.
// Daily overtime counts every shift that starts on the same day together, so a double (split) shift is one day.

const round2 = n => Math.round((+n || 0) * 100) / 100;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const DEFAULT_RULES = {
  version: 1,
  enabled: true,            // the rules are on…
  confirmed: false,         // …but nobody's pay changes until an admin ticks "I've checked these rules"
  confirmed_by: '', confirmed_at: '',
  daily: { on: true, after_hours: 8, steps: [{ hours: 2, rate: 1.5 }, { hours: null, rate: 2 }] },
  weekly: { on: true, after_hours: 40, rate: 1.5 },
  days: { on: true, rates: { 0: 2, 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1.5 } },   // 0 = Sunday … 6 = Saturday
  night: { on: false, from: '22:00', to: '06:00', rate: 1.25 },
  min_overtime_hours: 0,    // a day with any overtime pays at least this many overtime hours (0 = off)
  holiday_worked: { on: true, rate: 2, plus_normal_day: false },   // plus_normal_day: their normal day's pay on top
  holiday_off: { on: true, usual_day_only: true, need_day_before_after: false },
};

const num = (v, lo, hi, d) => { const n = +v; return Number.isFinite(n) && n >= lo && n <= hi ? round2(n) : d; };
const isTime = s => /^\d{2}:\d{2}$/.test(String(s || ''));
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

/** Rules from settings (JSON), with anything missing or out of range set back to the generic starting values. */
function normalize(raw) {
  let r = raw; if (typeof r === 'string') { try { r = JSON.parse(r || '{}'); } catch { r = {}; } }
  r = r && typeof r === 'object' ? r : {};
  const D = DEFAULT_RULES, d = r.daily || {}, w = r.weekly || {}, dy = r.days || {}, n = r.night || {}, hw = r.holiday_worked || {}, ho = r.holiday_off || {};
  let steps = Array.isArray(d.steps) ? d.steps.map(s => ({ hours: s.hours === null || s.hours === '' || s.hours === undefined ? null : num(s.hours, 0.25, 24, null), rate: num(s.rate, 1, 10, 1.5) })) : D.daily.steps;
  steps = steps.slice(0, 6); if (!steps.length) steps = D.daily.steps;
  steps = steps.map((s, i) => (i === steps.length - 1 ? { ...s, hours: null } : s));   // the last step runs to the end of the day
  const rates = {}; for (let i = 0; i < 7; i++) rates[i] = num((dy.rates || {})[i], 0, 10, D.days.rates[i]);
  return {
    version: 1,
    enabled: r.enabled === undefined ? D.enabled : !!r.enabled,
    confirmed: !!r.confirmed, confirmed_by: String(r.confirmed_by || '').slice(0, 80), confirmed_at: String(r.confirmed_at || '').slice(0, 30),
    daily: { on: d.on === undefined ? D.daily.on : !!d.on, after_hours: num(d.after_hours, 0.5, 24, D.daily.after_hours), steps },
    weekly: { on: w.on === undefined ? D.weekly.on : !!w.on, after_hours: num(w.after_hours, 1, 168, D.weekly.after_hours), rate: num(w.rate, 1, 10, D.weekly.rate) },
    days: { on: dy.on === undefined ? D.days.on : !!dy.on, rates },
    night: { on: !!n.on, from: isTime(n.from) ? n.from : D.night.from, to: isTime(n.to) ? n.to : D.night.to, rate: num(n.rate, 1, 10, D.night.rate) },
    min_overtime_hours: num(r.min_overtime_hours, 0, 12, 0),
    holiday_worked: { on: hw.on === undefined ? D.holiday_worked.on : !!hw.on, rate: num(hw.rate, 1, 10, D.holiday_worked.rate), plus_normal_day: !!hw.plus_normal_day },
    holiday_off: { on: ho.on === undefined ? D.holiday_off.on : !!ho.on, usual_day_only: ho.usual_day_only === undefined ? true : !!ho.usual_day_only, need_day_before_after: !!ho.need_day_before_after },
  };
}

/** Public holidays from settings: [{ date: 'YYYY-MM-DD', name }], sorted, one per date. */
function holidaysOf(raw) {
  let l = raw; if (typeof l === 'string') { try { l = JSON.parse(l || '[]'); } catch { l = []; } }
  const by = {}; for (const h of Array.isArray(l) ? l : []) if (h && isDate(h.date)) by[h.date] = { date: h.date, name: String(h.name || 'Public holiday').trim().slice(0, 60) || 'Public holiday' };
  return Object.values(by).sort((a, b) => a.date.localeCompare(b.date));
}

const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const dow = d => new Date(d + 'T00:00:00Z').getUTCDay();
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const stampMin = s => Date.parse(s.slice(0, 16) + ':00Z') / 60000;   // local wall-clock minutes (no time zone maths: both ends are local)

/** Minutes of a shift inside the night window (which may run past midnight), counted across every day it touches. */
function nightMinutes(clockIn, clockOut, from, to) {
  const a = stampMin(clockIn), b = stampMin(clockOut); if (!(b > a)) return 0;
  const f = mins(from), t = mins(to); let total = 0;
  for (let day = clockIn.slice(0, 10), i = 0; i < 3; i++, day = addDays(day, 1)) {
    const d0 = Date.parse(day + 'T00:00:00Z') / 60000;
    const wins = f < t ? [[d0 + f, d0 + t]] : [[d0, d0 + t], [d0 + f, d0 + 1440]];   // e.g. 22:00–06:00 is two pieces of each day
    for (const [x, y] of wins) total += Math.max(0, Math.min(b, y) - Math.max(a, x));
  }
  return total;
}

/**
 * Work out one person's pay lines for some dates.
 * shifts: [{ clock_in, clock_out, paid_hours }] (finished shifts, paid hours = after the unpaid break)
 * ctx: { rules, holidays, from, to, week_start (0–6), day_hours (normal day for a public holiday off),
 *        ot_after_day (this person's own daily overtime start, or null), history: [{ date, paid_hours }] (the 5 weeks before `from`, and 7 days after `to`) }
 * Returns { ordinary_hours, lines: [{ key, label, hours, rate }], extra_hours, warnings, holidays_in_period }
 *   ordinary_hours are paid at 1×; each line is hours × rate × the person's hourly rate.
 */
function compute(shifts, ctx) {
  const R = ctx.rules, hol = {}; for (const h of ctx.holidays || []) hol[h.date] = h.name;
  const out = { ordinary_hours: 0, lines: [], extra_hours: 0, warnings: [], holidays_in_period: [] };
  const add = (key, label, hours, rate) => { hours = round2(hours); if (!(hours > 0)) return; if (rate === 1 && !key.startsWith('hol')) { out.ordinary_hours = round2(out.ordinary_hours + hours); return; }
    const l = out.lines.find(x => x.key === key); if (l) l.hours = round2(l.hours + hours); else out.lines.push({ key, label, hours, rate }); };
  // each day's shifts (by the day the shift starts), paid hours and night hours
  const days = {};
  for (const s of shifts) {
    const d = s.clock_in.slice(0, 10), total = (stampMin(s.clock_out) - stampMin(s.clock_in)) / 60, paid = +s.paid_hours || 0;
    const night = R.night.on && total > 0 ? nightMinutes(s.clock_in, s.clock_out, R.night.from, R.night.to) / 60 * (paid / total) : 0;
    const x = days[d] = days[d] || { paid: 0, night: 0, shifts: 0 }; x.paid += paid; x.night += night; x.shifts++;
  }
  const dayRate = d => (R.days.on ? +R.days.rates[dow(d)] || 1 : 1);
  const weekOf = d => addDays(d, -((dow(d) - (ctx.week_start ?? 1) + 7) % 7));
  const weekOrd = {};   // ordinary hours so far in each week (for weekly overtime)
  for (const d of Object.keys(days).sort()) {
    const x = days[d], paid = round2(x.paid);
    if (x.shifts > 1 && R.daily.on) out.warnings.push(`${d}: ${x.shifts} shifts (${paid} h) counted together as one day for overtime.`);
    // public holiday worked: every hour at the holiday rate (higher than anything else), plus their normal day if that's the rule
    if (hol[d] && R.holiday_worked.on) {
      add(`holw:${d}`, `Public holiday worked: ${hol[d]} (${d}) ×${R.holiday_worked.rate}`, paid, R.holiday_worked.rate);
      if (R.holiday_worked.plus_normal_day) { const h = normalDay(d, ctx); if (h > 0) { add(`holn:${d}`, `Public holiday: ${hol[d]} (${d}), normal day's pay`, h, 1); out.extra_hours = round2(out.extra_hours + h); } }
      out.holidays_in_period.push({ date: d, name: hol[d], worked: true, hours: paid });
      continue;
    }
    // daily overtime: hours past the day's start of overtime go through the steps (e.g. 2 h at 1.5×, then 2×)
    const after = R.daily.on ? (ctx.ot_after_day > 0 ? +ctx.ot_after_day : R.daily.after_hours) : Infinity;
    let ord = Math.min(paid, after), ot = round2(paid - ord);
    if (ot > 0 && R.min_overtime_hours > ot) { out.extra_hours = round2(out.extra_hours + R.min_overtime_hours - ot); out.warnings.push(`${d}: ${ot} h overtime paid as the minimum ${R.min_overtime_hours} h.`); ot = R.min_overtime_hours; }
    const dr = dayRate(d), dn = DAYS[dow(d)];
    let left = ot;
    for (const st of R.daily.steps) {
      if (!(left > 0)) break;
      const h = st.hours === null ? left : Math.min(left, st.hours); left = round2(left - h);
      const rate = Math.max(st.rate, dr);
      // overtime keys start with "ot:" even when the day's rate is higher (e.g. Sunday ×2): super and other "ordinary
      // earnings" rules (funds.js isOvertime) must still see these hours as overtime
      add(rate === st.rate ? `ot:${st.rate}` : `ot:${dow(d)}:${rate}`, rate === st.rate ? `Overtime ×${st.rate}` : `${dn} overtime ×${rate}`, h, rate);
    }
    // weekly overtime: ordinary hours past the week's limit (counted in date order)
    const wk = weekOf(d), before = weekOrd[wk] || 0;
    let wkOt = R.weekly.on ? Math.max(0, Math.min(ord, before + ord - R.weekly.after_hours)) : 0;
    weekOrd[wk] = round2(before + ord - wkOt);
    ord = round2(ord - wkOt);
    if (wkOt > 0) { const rate = Math.max(R.weekly.rate, dr); add(rate === R.weekly.rate ? `wot:${rate}` : `wot:${dow(d)}:${rate}`, rate === R.weekly.rate ? `Overtime (over ${R.weekly.after_hours} h a week) ×${rate}` : `${dn} overtime (over ${R.weekly.after_hours} h a week) ×${rate}`, wkOt, rate); }
    // the day's ordinary hours: night hours at the night rate (or the day's rate, if that's higher), the rest at the day's rate
    const night = Math.min(ord, round2(x.night * (paid > 0 ? ord / paid : 0)));
    if (night > 0 && R.night.rate > dr) { add(`night:${R.night.rate}`, `Night hours (${R.night.from}–${R.night.to}) ×${R.night.rate}`, night, R.night.rate); ord = round2(ord - night); }
    add(dr === 1 ? 'ord' : `day:${dow(d)}:${dr}`, `${dn} ×${dr}`, ord, dr);
  }
  // public holidays not worked: their normal day's hours, when it's a day they usually work (and, if set, they worked the days either side)
  for (const h of ctx.holidays || []) {
    if (h.date < ctx.from || h.date > ctx.to || days[h.date]) continue;
    const info = { date: h.date, name: h.name, worked: false, hours: 0, why: '' };
    if (!R.holiday_off.on) { info.why = 'public holidays not worked are not paid (Overtime & public holidays)'; out.holidays_in_period.push(info); continue; }
    const usual = usualDays(ctx);
    if (R.holiday_off.usual_day_only && !usual.has(dow(h.date))) { info.why = `not paid: ${DAYS[dow(h.date)]} isn't a day they usually work`; out.holidays_in_period.push(info); continue; }
    if (R.holiday_off.need_day_before_after && !workedEitherSide(h.date, { ...ctx, worked_dates: [...(ctx.worked_dates || []), ...Object.keys(days)] }, usual)) { info.why = "not paid: they didn't work their working day before and after"; out.holidays_in_period.push(info); continue; }
    const hrs = normalDay(h.date, ctx);
    if (hrs > 0) { add(`holo:${h.date}`, `Public holiday: ${h.name} (${h.date})`, hrs, 1); out.extra_hours = round2(out.extra_hours + hrs); info.hours = hrs; }
    out.holidays_in_period.push(info);
  }
  for (const i of out.holidays_in_period) out.warnings.push(i.worked ? `${i.date} ${i.name} (public holiday): worked ${i.hours} h, paid ×${R.holiday_worked.rate}${R.holiday_worked.plus_normal_day ? ' plus their normal day' : ''}.` : `${i.date} ${i.name} (public holiday): ${i.hours ? `not worked, paid ${i.hours} h (their normal day)` : i.why}.`);
  return out;
}
// the weekdays someone usually works: worked on that weekday in at least 2 of the 4 weeks before
function usualDays(ctx) {
  const n = {}, start = addDays(ctx.from, -28);
  for (const s of ctx.history || []) if (s.date >= start && s.date < ctx.from) { const k = dow(s.date); (n[k] = n[k] || new Set()).add(s.date); }
  return new Set(Object.entries(n).filter(([, v]) => v.size >= 2).map(([k]) => +k));
}
// their normal day: the average paid hours on that weekday in the 4 weeks before; otherwise the hours a leave day pays
function normalDay(d, ctx) {
  const k = dow(d), start = addDays(ctx.from, -28), per = {};
  for (const s of ctx.history || []) if (s.date >= start && s.date < ctx.from && dow(s.date) === k) per[s.date] = (per[s.date] || 0) + (+s.paid_hours || 0);
  const v = Object.values(per); return round2(v.length ? v.reduce((a, b) => a + b, 0) / v.length : (+ctx.day_hours || 8));
}
// worked their last usual working day before the holiday and their first one after (in the 7 days each side)
function workedEitherSide(d, ctx, usual) {
  const worked = new Set([...(ctx.history || []).map(s => s.date), ...(ctx.worked_dates || [])]), hol = new Set((ctx.holidays || []).map(h => h.date));
  const find = step => { for (let i = 1, x = addDays(d, step); i <= 7; i++, x = addDays(x, step)) if (usual.has(dow(x)) && !hol.has(x)) return x; return null; };
  const b = find(-1), a = find(1);
  return !!(b && a && worked.has(b) && worked.has(a));
}

module.exports = { DEFAULT_RULES, normalize, holidaysOf, compute, nightMinutes, DAYS };
