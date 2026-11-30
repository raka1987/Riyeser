// Timezone-aware due dates and recurrence rules for Riyeser Tasks. Pure functions (unit-tested in Node).

export class RecurError extends Error {}

export const localTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidDate(s) {
  const m = DATE_RE.exec(s || ''); if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
export const isValidTime = (s) => TIME_RE.test(s || '');
export function isValidTz(tz) { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }

/** Wall-clock parts of an instant in a time zone. */
export function partsInTz(ms, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}
/** Today's date (YYYY-MM-DD) in a time zone. */
export const todayIn = (tz, now = Date.now()) => partsInTz(now, tz).date;

/** Convert a wall-clock date/time in `tz` to a UTC instant (ms). Handles DST by iteration. */
export function zonedToUtc(date, time, tz) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = (time || '00:00').split(':').map(Number);
  const target = Date.UTC(y, mo - 1, d, h, mi);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = partsInTz(guess, tz);
    const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
    guess += target - asUtc;
  }
  return guess;
}

/**
 * Moment after which a task counts as overdue. Date-only tasks are due at the END of that day.
 * @param {{date:string,time?:string|null,tz:string}} due
 */
export function dueInstant(due) {
  if (due.time) return zonedToUtc(due.date, due.time, due.tz);
  return zonedToUtc(addDays(due.date, 1), '00:00', due.tz) - 1;
}

/** Bucket for list views: 'overdue' | 'today' | 'upcoming' | 'none'. Uses the viewer's zone for "today". */
export function bucket(due, now = Date.now(), viewerTz = localTz()) {
  if (!due || !due.date) return 'none';
  if (dueInstant(due) < now) return 'overdue';
  const viewerToday = todayIn(viewerTz, now);
  const dueLocalDate = due.time ? partsInTz(zonedToUtc(due.date, due.time, due.tz), viewerTz).date : due.date;
  return dueLocalDate <= viewerToday ? 'today' : 'upcoming';
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}
function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
function addMonths(date, n, anchorDay) {
  const [y, m, d] = date.split('-').map(Number);
  const total = (y * 12 + (m - 1)) + n;
  const ny = Math.floor(total / 12), nm = (total % 12) + 1;
  const day = Math.min(anchorDay || d, daysInMonth(ny, nm));
  return `${ny}-${String(nm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
const weekday = (date) => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

/** Validate and normalise a recurrence rule. Throws RecurError with a user-facing message. */
export function validateRule(rule) {
  if (!rule) return null;
  const freq = rule.freq;
  if (!['daily', 'weekly', 'monthly', 'yearly'].includes(freq)) throw new RecurError('Choose how often the task repeats.');
  const interval = Number(rule.interval ?? 1);
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) throw new RecurError('Repeat interval must be a whole number from 1 to 365.');
  const out = { freq, interval };
  if (freq === 'weekly' && rule.weekdays?.length) {
    const wd = [...new Set(rule.weekdays.map(Number))].sort();
    if (wd.some((x) => !Number.isInteger(x) || x < 0 || x > 6)) throw new RecurError('Invalid weekday.');
    out.weekdays = wd;
  }
  if (freq === 'monthly' && rule.anchorDay != null) {
    const a = Number(rule.anchorDay);
    if (!Number.isInteger(a) || a < 1 || a > 31) throw new RecurError('Day of month must be 1–31.');
    out.anchorDay = a;
  }
  if (rule.until) {
    if (!isValidDate(rule.until)) throw new RecurError('"Repeat until" must be a valid date.');
    out.until = rule.until;
  }
  return out;
}

/** Next occurrence date after `date` according to rule, or null if past `until`. */
export function nextOccurrence(date, rule) {
  const r = validateRule(rule); if (!r) return null;
  let next;
  if (r.freq === 'daily') next = addDays(date, r.interval);
  else if (r.freq === 'weekly') {
    if (r.weekdays?.length) {
      const cur = weekday(date);
      const later = r.weekdays.find((w) => w > cur);
      next = later !== undefined ? addDays(date, later - cur) : addDays(date, 7 * r.interval - cur + r.weekdays[0]);
    } else next = addDays(date, 7 * r.interval);
  } else if (r.freq === 'monthly') next = addMonths(date, r.interval, r.anchorDay || Number(date.slice(8)));
  else next = addMonths(date, 12 * r.interval, Number(date.slice(8)));
  if (r.until && next > r.until) return null;
  return next;
}

/** Deterministic id for the occurrence that follows a task — guarantees it is generated only once. */
export const occurrenceId = (seriesId, date) => `${seriesId}@${date}`;
