// Riyeser Invoices - the rules for adding, changing and removing records, the same on the PC (server/main.mjs) and
// on the web and phone (web/cloud). `co` is a company: the PC's SQLite file or the browser's copy.
import { nextNumber, formatNumber, DEFAULT_PREFIX } from './numbering.mjs';
import { canWrite, ROLES } from './roles.mjs';

export const KINDS = ['customers', 'items', 'documents', 'payments', 'recurring', 'suppliers', 'purchases', 'expenses', 'accounts', 'moves', 'adjustments'];

// documents: type invoice | quote | credit; payments: receipts; purchases: bills | orders.
export function seriesOf(kind, rec) {
  if (kind === 'documents') return ({ invoice: 'invoice', quote: 'quote', credit: 'credit' })[rec.type] || 'invoice';
  if (kind === 'payments') return 'receipt';
  if (kind === 'purchases') return rec.type === 'order' ? 'order' : 'purchase';
  return null;
}

// takeNumber(series) -> a number reserved online for this device, or null (then the local counter carries on).
export function assignNumber(co, kind, rec, takeNumber = () => null) {
  const series = seriesOf(kind, rec);
  if (!series || rec.number) return rec;
  const numbering = co.getSettings().numbering || {};
  const cfg = numbering[series] || {};
  const used = new Set(co.list(kind).concat(co.list(kind, { trash: true })).map((r) => r.number).filter(Boolean));
  const prefix = cfg.prefix ?? DEFAULT_PREFIX[series];
  for (let n = takeNumber(series); n !== null && n !== undefined; n = takeNumber(series)) {
    const number = formatNumber(prefix, n, cfg.digits || 4);
    if (used.has(number)) continue;
    co.setSettings({ numbering: { ...numbering, [series]: { ...cfg, counter: Math.max(Number(cfg.counter) || 0, n) } } });
    return { ...rec, number };
  }
  const { number, counter } = nextNumber({ prefix, counter: cfg.counter || 0, digits: cfg.digits || 4, used });
  co.setSettings({ numbering: { ...numbering, [series]: { ...cfg, counter } } });
  return { ...rec, number };
}

// Closed periods: nothing dated on or before the lock date can change.
export function lockedBy(co, rec) {
  const lock = co.getSettings().lockDate;
  const day = rec && (rec.date || rec.issueDate);
  return lock && day && String(day).slice(0, 10) <= lock ? lock : null;
}

export class RecordError extends Error { constructor(status, message) { super(message); this.status = status; } }

// /<kind>[/<id>[/restore]] -> the answer, or throws RecordError. Returns undefined when it isn't a record request.
// role: the person's role (shared/roles.mjs); none = the PC's only user, who can do everything.
export function recordRequest(co, { method, head, id, action, query = {}, body }, { takeNumber, changed = () => {}, role } = {}) {
  if (!KINDS.includes(head)) return undefined;
  if (method !== 'GET' && !canWrite(role, head)) throw new RecordError(403, `As ${ROLES[role]?.label || role} you can't change this. Ask the owner.`);
  if (method === 'GET' && !id) return co.list(head, { trash: query.trash === '1' });
  if (method === 'GET' && id) { const r = co.get(head, id); if (!r) throw new RecordError(404, 'Not found'); return r; }
  if (method === 'POST' && !id) {
    const lock = lockedBy(co, body);
    if (lock) throw new RecordError(409, `The books are closed up to ${lock}. Pick a later date, or open the period in Settings.`);
    const made = co.transaction(() => co.insert(head, assignNumber(co, head, body, takeNumber)));
    changed(); return made;
  }
  if (method === 'PUT' && id) {
    const old = co.get(head, id);
    if (!old) throw new RecordError(404, 'Not found');
    const lock = lockedBy(co, old) || lockedBy(co, body);
    if (lock) throw new RecordError(409, `The books are closed up to ${lock}: this can't change. Open the period in Settings first.`);
    const out = co.update(head, id, { ...body, number: body.number || old.number });
    changed(); return out;
  }
  if (method === 'DELETE' && id) {
    const old = co.get(head, id);
    if (old && lockedBy(co, old)) throw new RecordError(409, `The books are closed up to ${lockedBy(co, old)}.`);
    if (query.forever === '1') return { ok: co.purge(head, id) };
    const ok = co.trash(head, id); changed();
    return { ok };
  }
  if (method === 'POST' && id && action === 'restore') { const ok = co.restore(head, id); changed(); return { ok }; }
  throw new RecordError(404, 'Unknown request');
}
