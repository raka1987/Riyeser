/* Riyeser Bookings on this PC: the same screens as the online Riyeser Bookings (app.js), with the bookings in this
   company file (riyeser/bk_local.py through /bk2/api). window.BK_LIVE is the same set of calls live.js gives online,
   so app.js doesn't know the difference; times are this PC's own date and clock. */
(function () {
  const C = window.BK_DESKTOP || {};
  const API = C.api || '/bk2/api';
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const initials = (n) => String(n || '?').split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
  const fromServer = (s) => ({ pending: 'requested', booked: 'confirmed', done: 'completed' }[s] || s);
  const toServer = (s) => ({ completed: 'done' }[s] || s);
  const money = (c) => (c ? `${L.currency || ''} ${L.symbol}${(c / 100).toFixed(c % 100 ? 2 : 0)}`.trim() : '');
  async function call(path, body) {
    let r;
    try { r = await fetch(API + path, body === undefined ? { cache: 'no-store', credentials: 'same-origin' }
      : { method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
    catch { throw new Error('Riyeser Bookings couldn\'t reach this program. Close it and open it again.'); }
    let j = null; try { j = await r.json(); } catch { /* not JSON */ }
    if (r.status === 401 || (r.redirected && /\/login/.test(r.url))) { location.href = '/login'; throw new Error('Sign in again.'); }
    if (!r.ok || (j && j.error)) { const e = new Error((j && j.error && j.error.message) || 'Riyeser couldn\'t do that. Try again.'); e.code = j && j.error && j.error.code; throw e; }
    return j;
  }
  const q = (o) => Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  // the PC's own date and minute (the business works in this PC's time)
  const local = (iso) => { const d = iso ? new Date(iso) : new Date(); return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, min: d.getHours() * 60 + d.getMinutes() }; };
  const at = (ds, min) => `${ds} ${hm(min)}`;
  const split = (s) => ({ date: s.slice(0, 10), min: Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16)) });
  const addDays = (ds, n) => { const d = new Date(`${ds}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

  const L = window.BK_LIVE = {
    desktop: true, ws: 'pc', level: C.level || 0, me: { id: C.user_id, name: C.user_name || 'You', role: C.role || '' }, biz: C.business || 'Your business',
    businesses: [], tz: C.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'This PC', loc: { id: 'pc' }, members: [], loaded: false, avail: {},
    links: C.links || [], currency: C.currency || 'AUD', settingsUrl: C.settings_url || '', symbol: C.symbol || '$', local, toUtc: at, fromServer, toServer, money, initials,
  };
  L.load = async function load(ctx) {
    const s = await call('/state');
    L.members = (s.members || []).map((m) => ({ ...m, user_id: String(m.user_id) })); L.currency = s.currency || L.currency; if (s.timezone) L.tz = s.timezone;
    const R = (s.resources || []).map((r) => ({ id: r.id, name: r.name, short: initials(r.name),
      job: r.kind === 'staff' ? 'Staff' : ({ room: 'Space', table: 'Table', vehicle: 'Vehicle', equipment: 'Equipment' }[r.kind] || r.kind) + (r.capacity > 1 ? ` · up to ${r.capacity}` : ''),
      room: r.kind !== 'staff', kind: r.kind, capacity: r.capacity, user_id: r.user_id == null ? null : String(r.user_id), hours: r.hours && Object.keys(r.hours).length ? r.hours : null }));
    const S = (s.services || []).map((x) => ({ id: x.id, name: x.name, mins: x.minutes, travel: x.travel, buffer: x.buffer, visit: x.visit, price: money(x.price_cents), price_cents: x.price_cents,
      who: x.kinds.map((k) => ({ staff: 'staff', room: 'a space', table: 'a table', vehicle: 'a vehicle', equipment: 'equipment' }[k] || k)).join(' and ').replace(/^./, (c) => c.toUpperCase()),
      kinds: x.kinds, capacity: x.capacity, online: x.online, product_ref: x.product_ref }));
    const B = (s.bookings || []).map((b) => { const lo = split(b.starts);
      return { id: b.id, ref: b.ref, date: lo.date, start: lo.min, mins: b.minutes, svc: b.svc, cust: b.cust == null ? null : String(b.cust), staff: b.staff || null, status: fromServer(b.status),
        src: { desk: 'Office', phone: 'Phone', web: 'Booking page', api: 'Website', import: 'Moved from the old Bookings' }[b.source] || b.source,
        version: b.version, qty: b.qty, notes: b.notes, where: b.where, bill: b.bill, billedRef: b.billed_ref, lateFee: b.late_fee, reason: b.reason,
        log: [{ at: new Date(b.created_at.replace(' ', 'T')).getTime(), t: 'Booked' }, ...(b.updated_at !== b.created_at ? [{ at: new Date(b.updated_at.replace(' ', 'T')).getTime(), t: `Last changed (${fromServer(b.status).replace('_', ' ')})` }] : [])] }; });
    const leave = (s.leave || []).flatMap((x) => { const a = split(x.starts); const z = split(x.ends); const out = [];
      for (let d = a.date; d <= z.date; d = addDays(d, 1)) out.push({ res: x.res, date: d, from: d === a.date ? a.min : 0, to: d === z.date ? z.min : 1440, why: x.why });
      return out; });
    const put = (arr, items) => { arr.length = 0; items.forEach((x) => arr.push(x)); };
    put(ctx.RES, R); put(ctx.STAFF, R.filter((r) => !r.room)); put(ctx.SERVICES, S); put(ctx.B, B); put(ctx.CUSTOMERS, (s.customers || []).map((c) => ({ ...c, id: String(c.id) })));   // ids as text, like the address bar's put(ctx.DB.leave, leave);
    L.avail = {}; L.loaded = true;
  };
  L.book = (f) => call('/book', { service_id: f.svc, start_at: at(f.date, f.start), quantity: f.qty || 1, source: 'desk', notes: f.notes || '', site_address: f.where || '',
    ...(f.staff ? { resource_id: f.staff } : {}), customer: f.cust ? { id: f.cust } : { name: f.name, phone: f.phone || '', email: f.email || '', address: f.where || '', company: f.company || '' } });
  L.move = (id, version, to) => call('/move', { id, version, start_at: at(to.date, to.start), resource_id: to.staff || null });
  L.cancel = (id, version, fee, reason) => call('/cancel', { id, version, late_fee: !!fee, reason: reason || null });
  L.status = (id, st) => call('/status', { id, status: toServer(st) });
  L.free = (svc, ds, mins, pref) => call('/free?' + q({ svc, d: ds, staff: pref || '' }));
  L.explain = (svc, ds, start, pref) => call('/explain?' + q({ svc, at: at(ds, start), staff: pref || '' }));
  L.saveService = (s) => call('/service', s);
  L.saveResource = (r) => call('/resource', r);
  L.saveCustomer = (c) => call('/customer', c);
  L.setTimezone = (tz) => call('/settings', { timezone: tz });
  L.saveSettings = (o) => call('/settings', o);
  L.addLeave = (res, ds, fromMin, toMin, note) => call('/leave', { resource: res, starts: at(ds, fromMin), ends: at(ds, toMin), note });
  L.convert = (id, dest, desc, cents) => call('/convert', { id, destination: dest, description: desc, amount_cents: cents });
  L.customerCheck = (id) => call('/customer-check?' + q({ id }));
  L.deleteCustomer = (id) => call('/customer-delete', { id });
  L.exportUrl = (what) => `${API}/export/${what}.csv`;
  L.conversions = (id) => call('/conversions?' + q({ id }));
  L.conversionCancel = (cid) => call('/conversion-close', { id: cid });
  /** Other tills and programs on this company file: look again every 20 seconds. */
  L.live = (onChange) => { setInterval(onChange, 20000); };
  const s = document.createElement('script'); s.src = C.app || 'app.js'; document.body.appendChild(s);
})();
