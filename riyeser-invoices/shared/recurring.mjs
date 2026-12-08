// Riyeser Invoices - recurring invoices: when each one is next due.
import { addDays, addMonths } from './dates.mjs';

export const FREQUENCIES = [['weekly', 'Every week'], ['fortnightly', 'Every 2 weeks'], ['monthly', 'Every month'], ['quarterly', 'Every 3 months'], ['yearly', 'Every year']];
export function nextAfter(day, frequency) {
  if (frequency === 'weekly') return addDays(day, 7);
  if (frequency === 'fortnightly') return addDays(day, 14);
  if (frequency === 'quarterly') return addMonths(day, 3);
  if (frequency === 'yearly') return addMonths(day, 12);
  return addMonths(day, 1);
}
// The invoice dates a template owes up to `today` (at most `max`, so a long
// break doesn't flood the books), and its next date after them.
export function dueRuns(t, today, max = 12) {
  const dates = [];
  if (!t.active || !t.nextDate) return { dates, next: t.nextDate };
  let d = t.nextDate;
  while (d <= today && (!t.endDate || d <= t.endDate) && dates.length < max) { dates.push(d); d = nextAfter(d, t.frequency); }
  return { dates, next: d };
}
