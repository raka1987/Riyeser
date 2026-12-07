/* Riyeser Bookings 2.0: the layout, for the owner's approval (29 Nov 2026). Made-up demo data only; nothing is saved.
   Follows the owner's guide: one app for owners, reception and staff; bookings never handle money (Open in POS /
   Invoicing passes the customer only); travel steps (On my way, Arrived) only for services at the customer's address. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LOGO = document.getElementById('logo-src').innerHTML;

  // ---------------------------------------------------------------- demo data (made up) and the calendar's rules
  // The same rules as the server's engine (team-chat.sql, bk_book / bk_reschedule): any start minute; a visit holds
  // the person for its travel before and the time kept free after; working hours; leave; capacity; a move that can't
  // be had leaves the booking as it was; On my way / Arrived only for a visit. This copy keeps everything in this
  // browser only (made-up data): the real one keeps it on Riyeser's server for every PC and phone.
  const LIVE = window.BK_LIVE || null;     // signed in at riyeser.com/link: the business's real calendar (live.js)
  const BIZ = LIVE ? LIVE.biz : 'Demo Plumbing & Salon Fiji';
  const STAFF = LIVE ? [] : [{ id: 's1', name: 'John Tui', short: 'JT', job: 'Technician' }, { id: 's2', name: 'Mere Lal', short: 'ML', job: 'Technician' },
    { id: 's3', name: 'Asha Raj', short: 'AR', job: 'Stylist' }];
  const ROOMS = LIVE ? [] : [{ id: 'r1', name: 'Training room', short: 'TR', job: 'Room · up to 12 people', room: true, capacity: 12 }];
  const RES = [...STAFF, ...ROOMS];
  const SERVICES = LIVE ? [] : [
    { id: 'v1', name: 'Plumbing call-out', mins: 60, travel: 30, buffer: 15, visit: true, price: 'From $85', who: 'Technicians', capacity: 1, online: true },
    { id: 'v2', name: 'Hot water install', mins: 180, travel: 30, buffer: 30, visit: true, price: 'Quote', who: 'Technicians', capacity: 1, online: false },
    { id: 'v3', name: 'Haircut', mins: 45, travel: 0, buffer: 0, visit: false, price: '$35', who: 'Stylists', capacity: 1, online: true },
    { id: 'v4', name: 'Consultation', mins: 30, travel: 0, buffer: 5, visit: false, price: 'Free', who: 'Anyone', capacity: 1, online: true },
    { id: 'v5', name: 'Training room', mins: 120, travel: 0, buffer: 0, visit: false, price: '', who: 'Meeting room', capacity: 12, online: true }];
  // working hours in minutes from midnight, by weekday (0 Sunday): technicians Mon–Fri 8–17, stylists Tue–Sat 9–17
  const HOURS = { Technician: { 1: [480, 1020], 2: [480, 1020], 3: [480, 1020], 4: [480, 1020], 5: [480, 1020] },
    Stylist: { 2: [540, 1020], 3: [540, 1020], 4: [540, 1020], 5: [540, 1020], 6: [540, 1020] } };
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // the business's own day and minute: signed in, its location's time zone (known once loaded, see reload), not this PC's
  const here = () => { const n = new Date(); return LIVE ? LIVE.local(n.toISOString(), LIVE.tz) : { date: iso(n), min: n.getHours() * 60 + n.getMinutes() }; };
  let TODAY = here().date;
  const addDays = (ds, n) => { const d = new Date(`${ds}T12:00:00`); d.setDate(d.getDate() + n); return iso(d); };
  // the same day n months on, or that month's last day (31 Jan + 1 is 28 Feb, not 3 March)
  const addMonths = (ds, n) => { const d = new Date(`${ds.slice(0, 8)}01T12:00:00`); d.setMonth(d.getMonth() + n);
    d.setDate(Math.min(Number(ds.slice(8)), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return iso(d); };
  const dow = (ds) => new Date(`${ds}T12:00:00`).getDay();
  const nice = (ds, o = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(`${ds}T12:00:00`).toLocaleDateString('en-AU', o);
  const hm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  // the demo's day: today, or the next Tuesday when today is the weekend (so there's something on the calendar)
  let HOME = LIVE || ![0, 6].includes(dow(TODAY)) ? TODAY : addDays(TODAY, dow(TODAY) === 0 ? 2 : 3);
  const KEY = 'riyeser-bookings2-demo-v1';
  function seed() {
    const c = [
      { id: 'c1', name: 'James Wilson', company: '', email: 'james@example.com', phone: '+679 900 1111', address: '12 Demo Street, Suva' },
      { id: 'c2', name: 'Westin Demo Resort', company: 'Westin Demo Resort', email: 'facilities@example.com', phone: '+679 900 2222', address: 'Denarau Island, Nadi' },
      { id: 'c3', name: 'Sarah Brown', company: '', email: 'sarah@example.com', phone: '+679 900 3333', address: '' },
      { id: 'c4', name: 'Michael Lee', company: 'Lee Cafe', email: 'michael@example.com', phone: '+679 900 4444', address: '4 Harbour Road, Lautoka' }];
    // today's bookings, on whatever day today is (made up); moved to Tuesday if today is the weekend
    const d = HOME;
    const mk = (n, start, mins, svc, cust, staff, status, src) => ({ id: `BK-00${n}`, date: d, start, mins, svc, cust, staff, status, src, version: 1, notes: '', where: '', qty: 1,
      log: [{ at: Date.now() - 864e5, t: `Booked (${src})` }] });
    return { c, b: [mk(121, 510, 60, 'v1', 'c1', 's1', 'completed', 'Phone'), mk(124, 645, 120, 'v2', 'c2', 's1', 'on_way', 'Website'),
      mk(125, 600, 45, 'v3', 'c3', 's3', 'checked_in', 'Booking page'), mk(126, 690, 60, 'v1', 'c4', null, 'requested', 'Booking page'),
      mk(127, 840, 60, 'v1', 'c1', 's2', 'confirmed', 'Office'), mk(128, 795, 45, 'v3', 'c1', 's3', 'confirmed', 'Office'), mk(129, 930, 30, 'v4', 'c4', 's3', 'confirmed', 'Website')],
      leave: [{ res: 's2', date: d, from: 480, to: 600, why: 'Leave (morning)' }], next: 130 };
  }
  let DB = null; if (!LIVE) { try { DB = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { DB = null; } }
  if (LIVE) DB = { c: [], b: [], leave: [], next: 0 }; else if (!DB || !DB.b) DB = seed();
  const save = () => { if (LIVE) return; try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch { /* private window: this visit only */ } };
  const CUSTOMERS = DB.c; const B = DB.b;
  const svc = (id) => SERVICES.find((s) => s.id === id);
  const cust = (id) => CUSTOMERS.find((c) => c.id === id) || { name: 'Customer', phone: '', email: '', address: '', company: '' };
  const shown = () => CUSTOMERS.filter((c) => !c.hidden);   // a deleted customer still named on old bookings isn't offered again
  const staff = (id) => RES.find((s) => s.id === id);
  const active = (b) => !['cancelled', 'no_show'].includes(b.status);
  const hold = (b, s = svc(b.svc)) => [b.start - (s.visit ? s.travel : 0), b.start + b.mins + s.buffer];
  const canDo = (r, s) => (s.kinds ? s.kinds.includes(r.room ? r.kind : 'staff') : s.who === 'Meeting room' ? !!r.room : r.room ? false : s.who === 'Technicians' ? r.job === 'Technician' : s.who === 'Stylists' ? r.job === 'Stylist' : true);
  const hoursOf = (r, ds) => (LIVE ? (r.hours ? r.hours[dow(ds)] || null : [0, 1440]) : r.room ? [420, 1260] : (HOURS[r.job] || {})[dow(ds)] || null);
  /** Why this person or room can't take it, or '' when they can. */
  function whyNot(r, s, ds, start, mins, qty, skip, override) {
    if (!canDo(r, s)) return `${r.name} doesn't do ${s.name}.`;
    const h = hoursOf(r, ds);
    if (!override && (!h || start < h[0] || start + mins > h[1])) return h ? `${r.name} works ${hm(h[0])} to ${hm(h[1])} that day.` : `${r.name} doesn't work that day.`;
    const [a, z] = [start - (s.visit ? s.travel : 0), start + mins + s.buffer];
    const lv = DB.leave.find((x) => x.res === r.id && x.date === ds && x.from < z && x.to > a);
    if (lv) return `${r.name} is away then (${lv.why.toLowerCase()}).`;
    const take = r.capacity > 1 ? qty : 1;
    const used = B.filter((b) => b.id !== skip && active(b) && b.staff === r.id && b.date === ds).filter((b) => { const [x, y] = hold(b); return x < z && y > a; })
      .reduce((n, b) => n + (r.capacity > 1 ? b.qty || 1 : 1), 0);
    if (used + take > (r.capacity || 1)) return `${r.name} isn't free then${s.visit ? ' (including travel time)' : ''}.`;
    return '';
  }
  function pick(s, ds, start, mins, pref, qty, skip, override) {
    const list = pref ? [staff(pref)] : RES.filter((r) => canDo(r, s)).sort((x, y) => x.name.localeCompare(y.name));
    for (const r of list) if (r && !whyNot(r, s, ds, start, mins, qty, skip, override)) return r.id;
    return null;
  }
  const BK = window.BK = {
    free(s, ds, mins, pref, qty) {           // free start times every 15 minutes (any minute can still be typed)
      const out = []; const nowMin = ds === TODAY ? here().min : ds < TODAY ? 9999 : -1;
      for (let t = 360; t + mins <= 1320; t += 15) { if (t <= nowMin) continue; const r = pick(s, ds, t, mins, pref, qty); if (r) out.push({ t, r }); }
      return out;
    },
    book(f) {
      const s = svc(f.svc); if (!s) throw new Error('Choose a service.');
      if (!f.date) throw new Error('Choose a day.'); if (!/^\d{1,2}:\d{2}$/.test(f.at || '')) throw new Error('Choose a time.');
      const start = toMin(f.at); const mins = Math.max(5, parseInt(f.mins, 10) || s.mins); const qty = Math.max(1, parseInt(f.qty, 10) || 1);
      if (!String(f.name || '').trim() && !f.cust) throw new Error('Type the customer\'s name.');
      const r = pick(s, f.date, start, mins, f.staff || null, qty, null, false);
      if (!r) { const who = f.staff ? staff(f.staff) : null;
        throw new Error(who ? whyNot(who, s, f.date, start, mins, qty, null, false) + ' Choose another time or person.' : `Nobody who does ${s.name} is free at ${f.at}. Choose another time.`); }
      let c = f.cust ? cust(f.cust) : shown().find((x) => f.email && x.email.toLowerCase() === String(f.email).trim().toLowerCase());
      if (!c || !c.id) { c = { id: `c${Date.now()}`, name: String(f.name).trim(), company: String(f.company || '').trim(), email: String(f.email || '').trim(), phone: String(f.phone || '').trim(), address: String(f.where || '').trim() }; CUSTOMERS.push(c); }
      const b = { id: `BK-00${DB.next++}`, date: f.date, start, mins, svc: s.id, cust: c.id, staff: r, status: 'confirmed', src: 'Office', version: 1, qty,
        notes: String(f.notes || ''), where: s.visit ? String(f.where || c.address || '') : '', log: [{ at: Date.now(), t: `Booked in the office with ${staff(r).name}` }] };
      B.push(b); save(); return b;
    },
    move(id, version, to) {
      const b = B.find((x) => x.id === id); if (!b) throw new Error('That booking isn\'t there any more.');
      if (b.version !== version) throw new Error('Someone else changed this booking just now. It has been reloaded: check it and try again.');
      if (!active(b) || b.status === 'completed') throw new Error('A finished or cancelled booking can\'t be moved.');
      const s = svc(b.svc); const ds = to.date || b.date; const start = to.at != null ? toMin(to.at) : b.start; const pref = to.staff === undefined ? b.staff : to.staff || null;
      const r = pick(s, ds, start, b.mins, pref, b.qty || 1, b.id, false);
      if (!r) { const who = pref ? staff(pref) : null; throw new Error((who ? whyNot(who, s, ds, start, b.mins, b.qty || 1, b.id, false) : 'Nobody is free then.') + ' The booking stays where it was.'); }
      const was = `${nice(b.date, { weekday: 'short', day: 'numeric', month: 'short' })} ${hm(b.start)} with ${b.staff ? staff(b.staff).name : 'nobody'}`;
      Object.assign(b, { date: ds, start, staff: r, version: b.version + 1, status: b.status === 'requested' ? 'confirmed' : b.status });
      b.log.push({ at: Date.now(), t: `Moved from ${was} to ${nice(ds, { weekday: 'short', day: 'numeric', month: 'short' })} ${hm(start)} with ${staff(r).name}` }); save(); return b;
    },
    cancel(id, fee, reason) { const b = B.find((x) => x.id === id); if (!b || !active(b)) return; b.status = 'cancelled'; b.reason = reason || ''; b.lateFee = !!fee; if (fee) b.bill = 'ready'; b.version++; b.log.push({ at: Date.now(), t: 'Cancelled. The time is free again.' }); save(); },
    status(id, st) {
      const b = B.find((x) => x.id === id); const s = svc(b.svc);
      if (['on_way', 'arrived'].includes(st) && !s.visit) throw new Error('On my way and Arrived are only for visits at the customer\'s address.');
      b.status = st; b.version++; if (st === 'completed' && !b.bill) b.bill = 'ready'; b.log.push({ at: Date.now(), t: LABEL[st] }); save(); return b;
    },
    reset() { try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } location.hash = '#overview'; location.reload(); },
  };

  const ref = (b) => b.ref || b.id;
  if (LIVE) {
    const ctx = { RES, STAFF, SERVICES, B, CUSTOMERS, DB, addDays };
    // BK-12: a refresh that takes too long gives up (and says so) instead of leaving the screen waiting
    const reload = () => Promise.race([LIVE.load(ctx).then((x) => { TODAY = HOME = here().date; return x; }), new Promise((_, no) => setTimeout(() => no(new Error('Riyeser took too long to answer.')), 20000))]);
    const find = (id) => B.find((x) => x.id === id);
    Object.assign(BK, {
      ctx, reload,
      free(s, ds, mins, pref) {
        const k = `${s.id}|${ds}|${pref || ''}`; if (LIVE.avail[k]) return LIVE.avail[k];
        if (!LIVE.avail[`${k}:asked`]) { LIVE.avail[`${k}:asked`] = 1; LIVE.free(s.id, ds, mins, pref).then((x) => { LIVE.avail[k] = x; route(true); }).catch((e) => { LIVE.avail[k] = []; toast(e.message); route(true); }); }
        return null;
      },
      async book(f) {
        const s = svc(f.svc); if (!s) throw new Error('Choose a service.');
        if (!f.date) throw new Error('Choose a day.'); if (!/^\d{1,2}:\d{2}$/.test(f.at || '')) throw new Error('Choose a time.');
        if (!String(f.name || '').trim() && !f.cust) throw new Error('Type the customer\'s name.');
        const r = await LIVE.book({ ...f, start: toMin(f.at), qty: Math.max(1, parseInt(f.qty, 10) || 1) }); await reload(); return find(r.id);
      },
      async move(id, version, to) { const b = find(id); const r = await LIVE.move(id, version, { date: to.date || b.date, start: to.at != null ? toMin(to.at) : b.start, staff: to.staff === undefined ? b.staff : to.staff || null }); await reload(); return find(r.id); },
      async cancel(id, fee, reason) { const b = find(id); await LIVE.cancel(id, b.version, fee, reason); await reload(); },
      async status(id, st) { await LIVE.status(id, st); await reload(); return find(id); },
      reset() { location.reload(); },
    });
  }

  // Status flows: at the customer's address (a visit) has the travel steps; everything else is checked in.
  const FLOW_VISIT = [['confirmed', 'Confirmed'], ['acknowledged', 'Acknowledged'], ['on_way', 'On my way'], ['arrived', 'Arrived'], ['in_progress', 'In progress'], ['completed', 'Completed']];
  const FLOW_HERE = [['confirmed', 'Confirmed'], ['checked_in', 'Checked in'], ['in_progress', 'In progress'], ['completed', 'Completed']];
  const LABEL = { requested: 'Requested', confirmed: 'Confirmed', acknowledged: 'Acknowledged', on_way: 'On my way', arrived: 'Arrived', checked_in: 'Checked in',
    in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled', no_show: 'No-show' };
  const TONE = { requested: 'warn', confirmed: 'bk', acknowledged: 'info', on_way: 'info', arrived: 'info', checked_in: 'info', in_progress: 'info', completed: 'ok', cancelled: 'bad', no_show: 'bad' };
  const flow = (b) => (svc(b.svc).visit ? FLOW_VISIT : FLOW_HERE);
  const pill = (st) => `<span class="pill ${TONE[st] || ''}">${esc(LABEL[st] || st)}</span>`;
  const when = (b) => `${hm(b.start)}–${hm(b.start + b.mins)}`;
  const tags = (s) => (s.visit ? '<span class="tag visit">Call-out · at the customer\'s address</span>' : '<span class="tag">In-house</span>');
  const today = () => B.filter((b) => b.date === HOME);

  const IC = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>', users: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M16 4a4 4 0 0 1 0 8M22 21c0-3-2-5-4-5.5"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    plug: '<path d="M9 2v6M15 2v6M7 8h10v4a5 5 0 0 1-10 0zM12 17v5"/>', shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>', chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21h4"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>' };
  const ic = (k, sz = 18) => `<svg class="ic" viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]}</svg>`;

  const NAV = [['overview', 'Overview', 'home'], ['calendar', 'Calendar', 'cal'], ['bookings', 'Bookings', 'list'], ['customers', 'Customers', 'users'],
    ['services', 'Services & resources', 'box'], ['availability', 'Availability', 'clock'], ['online', 'Online bookings', 'globe'], ['integrations', 'Integrations & API', 'plug'],
    ['team', 'Team & privileges', 'shield'], ['reports', 'Reports & settings', 'chart'], ['mobile', 'Staff on their phones', 'phone']];

  // ---------------------------------------------------------------- frame
  function frame(page, body) {
    return `<div class="app"><aside class="side" aria-label="Bookings menu">
        <a class="brand" href="#overview" aria-label="Riyeser Bookings home">${LOGO}<small>BOOKINGS</small></a>
        <a class="btn pri newbtn" href="#new">+ New booking</a>
        <nav class="nav">${(LIVE ? NAV.filter(([id]) => ['overview', 'calendar', 'bookings', 'customers', 'services', 'reports'].includes(id)).map(([id, l, i]) => [id, { services: 'Set up', reports: 'Settings' }[id] || l, i]) : NAV).map(([id, label, i]) => `<a href="#${id}" class="${page === id ? 'on' : ''}">${ic(i)}<span>${label}</span>${id === 'bookings' && B.some((b) => b.status === 'requested') ? `<span class="badge">${B.filter((b) => b.status === 'requested').length}</span>` : ''}</a>`).join('')}</nav>
        <div class="foot">${LIVE ? `Signed in as <b>${esc(LIVE.me.name)}</b><br>${esc(LIVE.me.role === 'owner' ? 'Owner' : LIVE.me.role === 'admin' ? 'Admin' : ['', 'Own schedule', 'Bookings', 'Full access'][LIVE.level])}
          ${LIVE.businesses.length > 1 ? `<br><select class="i" style="margin-top:6px" aria-label="Business" onchange="BK_LIVE.switchTo(this.value)">${LIVE.businesses.map((x) => `<option value="${x.id}" ${x.id === LIVE.ws ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}
          ${LIVE.desktop ? `<br><span class="small">${(LIVE.links || []).map((l) => `<a href="${esc(l.href)}">${esc(l.label)}</a>`).join(' · ')}</span>` : '<br><a href="../">Riyeser Link Chat</a> · <a href="#" onclick="BK_LIVE.signOut();return false">Sign out</a>'}` : 'Signed in as <b>Demo Owner</b><br>Owner · all locations · <a href="../">Sign in for real</a>'}</div></aside>
      <div class="scrim navscrim" onclick="document.body.classList.remove('navopen')" aria-hidden="true"></div>
      <div class="main"><header class="top"><button class="iconbtn menubtn" aria-label="Menu" onclick="document.body.classList.toggle('navopen')">${ic('list', 20)}</button><span class="crumb">${esc(BIZ)} / <b>Bookings</b></span>
        <label class="search">${ic('search')}<input placeholder="Search bookings, customers or reference" aria-label="Search"></label><span class="grow"></span>
        ${LIVE ? '' : `<button class="iconbtn" aria-label="Notifications: 2 new">${ic('bell', 20)}<i class="dot"></i></button>`}<span class="av" title="${esc(LIVE ? LIVE.me.name : 'Demo Owner')}">${esc(LIVE ? LIVE.initials(LIVE.me.name) : 'DO')}</span></header>
        <main class="content">${body}</main></div></div>`;
  }

  // ---------------------------------------------------------------- 01 overview
  function overview() {
    const t = today(); const todays = [...t].sort((a, b) => a.start - b.start);
    const needs = B.filter((b) => b.date >= HOME && (b.status === 'requested' || (!b.staff && active(b))));
    return frame('overview', `<div class="head"><div><h1>${HOME === TODAY ? 'Today' : esc(nice(HOME, { weekday: 'long' }))} at a glance</h1><p>${esc(nice(HOME))} · ${esc(BIZ)}</p></div>
        <div class="row"><a class="btn" href="#calendar">Open the calendar</a><a class="btn pri" href="#new">+ New booking</a></div></div>
      <div class="grid4">${[['Bookings today', t.filter(active).length, 'all', `across ${STAFF.length} staff`], ['Upcoming', t.filter((b) => ['confirmed', 'requested'].includes(b.status)).length, 'upcoming', 'still to start'],
        ['Checked in or on site', t.filter((b) => ['checked_in', 'on_way', 'arrived', 'in_progress'].includes(b.status)).length, 'active', 'right now'],
        ['Unassigned', t.filter((b) => !b.staff && active(b)).length, 'unassigned', 'need a person']].map(([l, n, f, s]) => `<a class="stat" href="#bookings?f=${f}"><span>${l}</span><b>${n}</b><small>${s}</small></a>`).join('')}</div>
      <div class="grid2"><section class="card"><h2>Needs you <span class="pill warn">${needs.length}</span></h2><div class="list">
          ${needs.map((b) => `<a class="li" href="#booking/${b.id}"><span class="t">${hm(b.start)}</span><span class="w"><b>${esc(cust(b.cust).name)}</b><small>${esc(svc(b.svc).name)} · ${b.status === 'requested' ? 'online request: choose who goes' : 'no one assigned'}</small></span>${pill(b.status)}</a>`).join('') || '<p class="muted small">Nothing waiting.</p>'}</div></section>
        <section class="card"><h2>Today</h2><div class="list">
          ${todays.map((b) => `<a class="li" href="#booking/${b.id}"><span class="t">${hm(b.start)}</span><span class="w"><b>${esc(cust(b.cust).name)}</b><small>${esc(svc(b.svc).name)} · ${b.staff ? esc(staff(b.staff).name) : 'Unassigned'}</small></span>${pill(b.status)}</a>`).join('') || '<p class="muted small">No bookings today.</p>'}</div></section></div>
      ${LIVE && !LIVE.loc ? `<div class="errbox">Your time zone isn't saved yet${LIVE.locError ? ` (${esc(LIVE.locError)})` : ''}. Set it under <a href="#reports">Reports & settings</a>, or bookings may be checked at the wrong time of day.</div>` : ''}
      ${LIVE ? `<p class="note">Live: every PC and phone in ${esc(BIZ)} sees the same bookings, and changes show straight away.${!SERVICES.length || !STAFF.length ? ' To start, <a href="#services">add your services and staff</a>.' : ''}</p>`
        : '<p class="note">This is a working demo with made-up data, kept in this browser only. Book, move, cancel and change steps: the same rules the real shared calendar uses. <button class="btn sm" onclick="BK.reset()">Start the demo again</button></p>'}`);
  }

  // ---------------------------------------------------------------- 02 calendar (team schedule)
  const PX = 72; const H0 = 7; const H1 = 19;            // 72 px an hour, 07:00 to 19:00
  const y = (m) => (m - H0 * 60) * PX / 60;
  function calendar(q) {
    const view = q.get('v') || 'day'; const ds = q.get('d') || HOME;
    const step = view === 'month' ? 30 : view === 'week' ? 7 : 1;
    const go = (n) => `#calendar?v=${view}&d=${view === 'month' ? addMonths(ds, n) : addDays(ds, n * step)}`;
    let body;
    if (view === 'day') {
      const cols = [...RES, { id: null, name: 'Unassigned', job: 'requests and open jobs', short: '?' }];
      const hours = []; for (let h = H0; h < H1; h++) hours.push(h);
      const nowM = here().min;
      body = `<div class="cal"><div class="calgrid" style="grid-template-columns:64px repeat(${cols.length}, minmax(160px, 1fr))">
        <div class="calh" style="border-right:1px solid var(--line)"></div>${cols.map((c) => `<div class="calh"><span class="av">${esc(c.short)}</span><span>${esc(c.name)}<br><small>${esc(c.job)}</small></span></div>`).join('')}
        <div class="timecol">${hours.map((h) => `<div class="tl">${pad(h)}:00</div>`).join('')}</div>
        ${cols.map((c) => { const r = c.id ? staff(c.id) : null; const h = r ? hoursOf(r, ds) : null;
          const off = r ? (h ? `<div class="offhrs" style="top:0;height:${Math.max(0, y(h[0]))}px"></div><div class="offhrs" style="top:${y(h[1])}px;bottom:0"></div>` : '<div class="offhrs" style="top:0;bottom:0"></div>') : '';
          return `<div class="col" data-res="${c.id || ''}">${off}${hours.map((hh) => [0, 30].map((m) => `<a class="slot" href="#new?staff=${c.id || ''}&d=${ds}&at=${pad(hh)}:${pad(m)}" aria-label="New booking at ${hh}:${pad(m)} with ${esc(c.name)}"></a>`).join('')).join('')}
          ${DB.leave.filter((x) => x.res === c.id && x.date === ds).map((x) => `<div class="ev block" style="top:${y(x.from)}px;height:${(x.to - x.from) * PX / 60 - 4}px"><b>${esc(x.why)}</b><small>${hm(x.from)}–${hm(x.to)}</small></div>`).join('')}
          ${B.filter((b) => b.date === ds && (b.staff || null) === c.id && active(b)).map((b) => { const s = svc(b.svc); const t = TONE[b.status]; const [a, z] = hold(b, s);
            return `${a < b.start ? `<div class="hold" style="top:${y(a)}px;height:${(b.start - a) * PX / 60}px" title="Travel time">travel</div>` : ''}${z > b.start + b.mins ? `<div class="hold" style="top:${y(b.start + b.mins)}px;height:${(z - b.start - b.mins) * PX / 60}px" title="Kept free after">${s.visit ? '' : 'buffer'}</div>` : ''}
              <a class="ev ${t === 'bk' ? '' : t === 'bad' ? 'grey' : t}" data-id="${b.id}" draggable="false" href="#booking/${b.id}" style="top:${y(b.start)}px;height:${Math.max(20, b.mins * PX / 60 - 4)}px"><b>${hm(b.start)} ${esc(cust(b.cust).name)}</b><small>${esc(s.name)}${s.visit ? ' · call-out' : ''} · ${esc(LABEL[b.status])}</small></a>`; }).join('')}
          ${ds === TODAY && nowM >= H0 * 60 && nowM < H1 * 60 ? `<div class="nowline" style="top:${y(nowM)}px" aria-hidden="true"></div>` : ''}</div>`; }).join('')}
      </div></div>`;
    } else if (view === 'week') {
      const start = addDays(ds, -((dow(ds) + 6) % 7)); const days = [...Array(7)].map((_, i) => addDays(start, i));
      body = `<div class="week">${days.map((d) => { const list = B.filter((b) => b.date === d && active(b)).sort((a, b) => a.start - b.start);
        return `<div class="wday ${d === TODAY ? 'today' : ''}"><a class="wh" href="#calendar?v=day&d=${d}"><b>${esc(nice(d, { weekday: 'short' }))}</b> ${esc(nice(d, { day: 'numeric', month: 'short' }))}</a>
          ${list.map((b) => `<a class="wev ${TONE[b.status]}" href="#booking/${b.id}"><b>${hm(b.start)}</b> ${esc(cust(b.cust).name)}<small>${esc(svc(b.svc).name)} · ${b.staff ? esc(staff(b.staff).name) : 'Unassigned'}</small></a>`).join('') || '<small class="muted">Nothing booked</small>'}
          <a class="wadd" href="#new?d=${d}">+ Book</a></div>`; }).join('')}</div>`;
    } else if (view === 'month') {
      const first = `${ds.slice(0, 8)}01`; const lead = (dow(first) + 6) % 7; const cells = [];
      for (let i = 0; i < 42; i++) cells.push(addDays(first, i - lead));
      body = `<div class="month">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => `<div class="mh">${x}</div>`).join('')}${cells.map((d) => { const n = B.filter((b) => b.date === d && active(b)).length;
        return `<a class="mday ${d.slice(0, 7) !== ds.slice(0, 7) ? 'other' : ''} ${d === TODAY ? 'today' : ''}" href="#calendar?v=day&d=${d}"><span>${Number(d.slice(8))}</span>${n ? `<b>${n} booking${n === 1 ? '' : 's'}</b>` : ''}</a>`; }).join('')}</div>`;
    } else {
      const list = B.filter((b) => b.date >= ds && active(b)).sort((a, b) => (a.date + hm(a.start)).localeCompare(b.date + hm(b.start))).slice(0, 60);
      body = `<div class="card" style="padding:6px 12px"><table class="t"><thead><tr><th>Day</th><th>Time</th><th>Customer</th><th>Service</th><th>With</th><th>Status</th></tr></thead><tbody>
        ${list.map((b) => `<tr class="click" onclick="location.hash='booking/${b.id}'"><td>${esc(nice(b.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</td><td>${when(b)}</td><td>${esc(cust(b.cust).name)}</td><td>${esc(svc(b.svc).name)}</td><td>${b.staff ? esc(staff(b.staff).name) : 'Unassigned'}</td><td>${pill(b.status)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Nothing booked from this day on.</td></tr>'}</tbody></table></div>`;
    }
    const label = view === 'month' ? nice(ds, { month: 'long', year: 'numeric' }) : view === 'week' ? `Week of ${nice(addDays(ds, -((dow(ds) + 6) % 7)), { day: 'numeric', month: 'long' })}` : nice(ds);
    return frame('calendar', `<div class="head"><div><h1>Team schedule</h1><p>${esc(label)}${view === 'day' ? ' · click an empty time to book it · drag a booking to another time or person to move it' : ''}</p></div>
        <div class="row"><div class="seg" role="group" aria-label="View">${['day', 'week', 'month', 'agenda'].map((v) => `<a class="${v === view ? 'on' : ''}" href="#calendar?v=${v}&d=${ds}">${v[0].toUpperCase() + v.slice(1)}</a>`).join('')}</div>
        <a class="btn sm" href="${go(-1)}" aria-label="Earlier">‹</a><a class="btn sm" href="#calendar?v=${view}&d=${TODAY}">Today</a><a class="btn sm" href="${go(1)}" aria-label="Later">›</a>
        <input class="i" type="date" value="${ds}" aria-label="Go to a day" style="width:auto" onchange="location.hash='calendar?v=${view}&d='+this.value">${view === 'day' || view === 'agenda' ? printBtn : ''}</div></div>
      ${view === 'day' ? '<div class="row"><span class="small muted"><span class="key hatch"></span> not working (outside hours, leave) · <span class="key holdk"></span> travel and time kept free</span></div>' : ''}${body}`);
  }

  // ---------------------------------------------------------------- bookings list
  function bookings(q) {
    const f = q.get('f') || 'all';
    // Today: everything on today; Upcoming: every booking from today on that's still to happen (owner, 30 Nov: a
    // booking for Friday didn't show, as these all looked at today only); Unassigned: from today on, nobody yet
    const keep = { all: (b) => b.date === HOME, upcoming: (b) => b.date >= HOME && active(b) && b.status !== 'completed',
      active: (b) => b.date === HOME && ['checked_in', 'on_way', 'arrived', 'in_progress'].includes(b.status),
      unassigned: (b) => b.date >= HOME && !b.staff && active(b), requested: (b) => b.status === 'requested' }[f] || ((b) => b.date === HOME);
    const rows = B.filter(keep).sort((a, b) => (a.date + hm(a.start)).localeCompare(b.date + hm(b.start))).slice(0, 300);
    const req = B.filter((b) => b.status === 'requested').length;
    return frame('bookings', `<div class="head"><div><h1>Bookings</h1><p>${esc(nice(HOME))} · every booking, from the office, staff, your booking page and website</p></div><div class="row">${LIVE && LIVE.exportUrl && LIVE.level >= 3 ? `<a class="btn" href="${LIVE.exportUrl('bookings')}" download>Export to Excel (CSV)</a>` : ''}${printBtn}<a class="btn pri" href="#new">+ New booking</a></div></div>
      <div class="tabs">${[['all', 'Today'], ['upcoming', 'Upcoming'], ['active', 'In progress'], ['unassigned', 'Unassigned'], ['requested', `Requests (${req})`]].map(([k, l]) => `<a href="#bookings?f=${k}" class="${k === f ? 'on' : ''}">${l}</a>`).join('')}</div>
      <div class="card" style="padding:6px 12px"><table class="t"><thead><tr><th>Reference</th><th>When</th><th>Customer</th><th>Service</th><th>Assigned to</th><th>Source</th><th>Status</th></tr></thead><tbody>
        ${rows.map((b) => `<tr class="click" onclick="location.hash='booking/${b.id}'"><td><b>${esc(ref(b))}</b></td><td>${esc(nice(b.date, { day: 'numeric', month: 'short' }))} · ${when(b)}</td><td>${esc(cust(b.cust).name)}</td><td>${esc(svc(b.svc).name)}${svc(b.svc).visit ? ' <span class="tag visit">Call-out</span>' : ''}</td><td>${b.staff ? esc(staff(b.staff).name) : '<span class="pill warn">Unassigned</span>'}</td><td class="muted">${esc(b.src)}</td><td>${pill(b.status)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No bookings here.</td></tr>'}
      ${rows.length ? '' : `<tr><td colspan="7" class="muted">${f === 'all' ? 'Nothing booked today. Upcoming shows the days ahead.' : 'None.'}</td></tr>`}</tbody></table></div>`);
  }

  // ---------------------------------------------------------------- printing: the day's schedule and the lists
  // Print on Calendar (Day and Agenda) and Bookings, or Ctrl + P there: a clean page of its own (the business, what
  // and which day, then each booking), printed from a hidden frame. No new window, so it works in the Windows apps and
  // with pop-ups blocked; the same way as the Control centre's printFrame (team/control-centre.js).
  const PRINT_CSS = `body{font:13px/1.45 system-ui,"Segoe UI",Arial,sans-serif;color:#111827;margin:28px}
    header{border-bottom:2px solid #111827;padding-bottom:8px;margin-bottom:12px}.biz{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#4b5563}
    h1{font-size:21px;margin:2px 0 2px}.meta{margin:0;color:#4b5563}h2{font-size:14px;margin:16px 0 4px;break-after:avoid}h2 small{font-weight:400;color:#6b7280}
    table{width:100%;border-collapse:collapse}th{text-align:left;font-size:11px;letter-spacing:.05em;text-transform:uppercase;color:#4b5563;border-bottom:1px solid #9ca3af;padding:5px 6px}
    td{padding:6px;border-bottom:1px solid #e5e7eb;vertical-align:top}tr{break-inside:avoid}td.t{white-space:nowrap;font-variant-numeric:tabular-nums}td small{display:block;color:#6b7280}
    .none{color:#6b7280;font-style:italic;margin:4px 0}footer{margin-top:16px;color:#6b7280;font-size:11px}@page{margin:14mm}`;
  function printFrame(body, title) {
    document.querySelectorAll('iframe[data-rr-print]').forEach((x) => x.remove());
    const fr = document.createElement('iframe'); fr.setAttribute('aria-hidden', 'true'); fr.setAttribute('tabindex', '-1'); fr.setAttribute('title', title); fr.dataset.rrPrint = '1';
    fr.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    document.body.appendChild(fr); const doc = fr.contentDocument; doc.open();
    doc.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>${body}</body></html>`); doc.close();
    const go = typeof window.__RIYESER_PRINT === 'function' ? window.__RIYESER_PRINT : (w) => { w.focus(); w.print(); };
    setTimeout(() => { try { go(fr.contentWindow); } catch { /* printing isn't available here */ } setTimeout(() => fr.remove(), 60000); }, 50);
  }
  const pRow = (b, withDay) => `<tr><td class="t">${withDay ? `${esc(nice(b.date, { weekday: 'short', day: 'numeric', month: 'short' }))}<small>${when(b)}</small>` : when(b)}</td>
    <td><b>${esc(cust(b.cust).name)}</b>${cust(b.cust).phone ? `<small>${esc(cust(b.cust).phone)}</small>` : ''}</td>
    <td>${esc((svc(b.svc) || {}).name || '')}${(b.qty || 1) > 1 ? ` · ${b.qty} people` : ''}${b.where ? `<small>${esc(b.where)}</small>` : ''}${b.notes ? `<small>${esc(b.notes)}</small>` : ''}</td>
    <td>${b.staff ? esc((staff(b.staff) || {}).name || '') : 'Unassigned'}</td><td>${esc(LABEL[b.status] || b.status)}</td><td class="t">${esc(ref(b))}</td></tr>`;
  const pTable = (rows, withDay) => (rows.length ? `<table><thead><tr><th>${withDay ? 'Day and time' : 'Time'}</th><th>Customer</th><th>Service</th><th>With</th><th>Status</th><th>Ref</th></tr></thead><tbody>${rows.map((b) => pRow(b, withDay)).join('')}</tbody></table>` : '<p class="none">Nothing booked.</p>');
  const pPage = (title, sub, body) => `<header><div class="biz">${esc(BIZ)}</div><h1>${esc(title)}</h1><p class="meta">${esc(sub)}</p></header>${body}
    <footer>Printed ${esc(new Date().toLocaleString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }))} from Riyeser Bookings.</footer>`;
  /** What's on screen can be printed: Calendar's Day or Agenda, or Bookings. Null otherwise. */
  function printable() {
    const [path, qs] = (location.hash.slice(1) || 'overview').split('?'); const q = safeQuery(qs); const page = path.split('/')[0];
    const byTime = (a, b) => (a.date + hm(a.start)).localeCompare(b.date + hm(b.start));
    if (page === 'calendar' && (q.get('v') || 'day') === 'day') {
      const ds = q.get('d') || HOME; const day = B.filter((b) => b.date === ds && active(b)).sort(byTime);
      const cols = [...RES, { id: null, name: 'Unassigned', job: 'requests and open jobs' }];
      const body = cols.map((c) => { const list = day.filter((b) => (b.staff || null) === c.id); const r = c.id ? staff(c.id) : null; const h = r ? hoursOf(r, ds) : null;
        const off = DB.leave.filter((x) => x.res === c.id && x.date === ds);
        if (!c.id && !list.length) return '';
        return `<h2>${esc(c.name)} <small>${esc(c.job || '')}${r ? ` · ${h ? `works ${hm(h[0])}–${hm(h[1])}` : 'not working'}` : ''}${off.map((x) => ` · ${esc(x.why)} ${hm(x.from)}–${hm(x.to)}`).join('')}</small></h2>${pTable(list, false)}`; }).join('');
      return { title: `Schedule · ${nice(ds)}`, html: pPage('Team schedule', `${nice(ds, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${day.length} booking${day.length === 1 ? '' : 's'}`, body) };
    }
    if (page === 'calendar' && q.get('v') === 'agenda') {
      const ds = q.get('d') || HOME; const list = B.filter((b) => b.date >= ds && active(b)).sort(byTime).slice(0, 60);
      return { title: `Agenda from ${nice(ds)}`, html: pPage('Agenda', `From ${nice(ds, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${list.length === 60 ? ' · the next 60 bookings' : ''}`, pTable(list, true)) };
    }
    if (page === 'bookings') {
      const f = q.get('f') || 'all';
      const keep = { all: (b) => b.date === HOME, upcoming: (b) => b.date >= HOME && active(b) && b.status !== 'completed',
        active: (b) => b.date === HOME && ['checked_in', 'on_way', 'arrived', 'in_progress'].includes(b.status),
        unassigned: (b) => b.date >= HOME && !b.staff && active(b), requested: (b) => b.status === 'requested' }[f] || ((b) => b.date === HOME);
      const name = { all: 'Today', upcoming: 'Upcoming', active: 'In progress', unassigned: 'Unassigned', requested: 'Requests' }[f] || 'Today';
      const rows = B.filter(keep).sort(byTime).slice(0, 300);
      return { title: `Bookings · ${name}`, html: pPage(`Bookings: ${name}`, `${nice(HOME, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${rows.length} booking${rows.length === 1 ? '' : 's'}`, pTable(rows, f !== 'all' && f !== 'active')) };
    }
    return null;
  }
  BK.print = () => { const p = printable(); if (p) printFrame(p.html, p.title); return !!p; };
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'p' || e.key === 'P') && printable()) { e.preventDefault(); BK.print(); }
  });
  const printBtn = '<button class="btn" type="button" id="bkprint" onclick="BK.print()">Print</button>';

  // ---------------------------------------------------------------- 03 new booking
  const draft = {};       // what's typed for the customer, kept while the page redraws
  function newBooking(q) {
    if (!SERVICES.length) return frame('calendar', `<div class="head"><div><h1>New booking</h1><p>First add what customers book.</p></div></div><div class="card"><p>There are no services yet. <a class="btn pri" href="#services">Add a service (Set up)</a></p></div>`);
    const sid = svc(q.get('svc')) ? q.get('svc') : svc(draft.svc) ? draft.svc : SERVICES[0].id; const s = svc(sid); const ds = q.get('d') || HOME; const pref = q.get('staff') || '';
    const mins = parseInt(q.get('mins'), 10) || s.mins; const at = q.get('at') || '';
    const eligible = RES.filter((r) => canDo(r, s));
    const link = (k, v) => { const p = new URLSearchParams({ svc: sid, d: ds, staff: pref, mins: String(mins), at }); p.set(k, v); return `#new?${p}`; };
    const sec = (n, t) => `<h3 class="step"><span>${n}</span>${t}</h3>`;
    return frame('calendar', `<div class="head"><div><h1>New booking</h1><p>Tap a day, then a free time.${LIVE ? ` Times are ${esc(LIVE.tz)} time (<a href="#reports">change</a>).` : ''}</p></div></div>
      <div id="bkerr">${missingNeed(s) ? `<div class="errbox" role="alert">${esc(missingNeed(s))}</div>` : ''}</div>
      <div class="grid2"><section class="card bkform">
        ${sec(1, 'Service')}
        <div class="stack">
          <label class="f"><select class="i" id="bksvc" aria-label="Service" onchange="BK.set('svc',this.value)">${SERVICES.map((x) => `<option value="${x.id}" ${x.id === sid ? 'selected' : ''}>${esc(x.name)} (${x.visit ? 'call-out' : 'in-house'})</option>`).join('')}</select>
            <small>${s.visit ? 'Call-out: you go to the customer' : 'In-house: the customer comes to you'}${[s.visit && s.travel ? `${s.travel} min travel before` : '', s.buffer ? `${s.buffer} min kept free after` : ''].filter(Boolean).map((x) => ` · ${x}`).join('')}</small></label>
          <div class="pair">
            <label class="f">How long (minutes)<input class="i" id="bkmins" type="number" min="5" step="1" inputmode="numeric" value="${mins}" onchange="BK.set('mins',this.value)"></label>
            <label class="f">Who<select class="i" id="bkwho" onchange="BK.set('staff',this.value)"><option value="">Anyone free</option>${eligible.filter((r) => !r.room).map((x) => `<option value="${x.id}" ${pref === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
          </div>
          ${s.capacity > 1 ? `<label class="f">How many people<input class="i" id="bkqty" type="number" min="1" max="${s.capacity}" value="1"></label>` : ''}
        </div>
        ${sec(2, 'Day')}
        <div class="days" role="listbox" aria-label="Day">${[...Array(14)].map((_, i) => addDays(TODAY, i)).map((d) => `<a class="day ${d === ds ? 'on' : ''} ${hoursOfAny(s, d) ? '' : 'off'}" role="option" aria-selected="${d === ds}" href="${link('d', d).replace(/&at=[^&]*/, '&at=')}"><small>${d === TODAY ? 'Today' : esc(nice(d, { weekday: 'short' }))}</small><b>${Number(d.slice(8))}</b><small>${esc(nice(d, { month: 'short' }))}</small></a>`).join('')}</div>
        <label class="f inline">Another date<input class="i" id="bkday" type="date" value="${ds}" onchange="BK.set('d',this.value)"></label>
        ${sec(3, `Time on ${esc(nice(ds, { weekday: 'short', day: 'numeric', month: 'short' }))}`)}
        ${(() => { const need = missingNeed(s); if (need) return `<p class="muted small">${esc(need)}</p>`;
          const people = (pref ? [staff(pref)] : eligible.filter((r) => !r.room)).filter(Boolean);
          if (!people.length) return `<p class="muted small">Nobody does ${esc(s.name)} yet. Add who does it under <a href="#services?t=staff">Set up → Staff and hours</a>.</p>`;
          return `<div class="avail">${people.map((r) => { const h = hoursOf(r, ds); const list = h ? BK.free(s, ds, mins, r.id, 1) : [];
            const pick = (t) => { const p = new URLSearchParams({ svc: sid, d: ds, staff: r.id, mins: String(mins), at: hm(t) }); return `#new?${p}`; };
            return `<div class="arow"><div class="who"><span class="av">${esc(r.short || r.name.slice(0, 2))}</span><span><b>${esc(r.name)}</b><small>${h ? `Works ${hm(h[0])}–${hm(h[1] % 1440 || 1440).replace('24:00', '00:00')}` : `Not working ${WD[dow(ds)].replace(/s$/, '')}`}</small></span></div>
              <div class="times">${!h ? '<span class="muted small">Not working this day</span>' : list === null ? '<span class="muted small">Finding free times…</span>' : list.length ? list.map((x) => `<a class="time ${hm(x.t) === at && (pref === r.id) ? 'on' : ''}" role="option" href="${pick(x.t)}">${hm(x.t)}</a>`).join('') : `<span class="muted small">${ds < TODAY ? 'That day has passed' : 'Fully booked or away'}</span>`}</div></div>`; }).join('')}</div>`; })()}
        <label class="f inline">Or type a time<input class="i" id="bkat" type="time" step="60" value="${at || draft.at || ''}" oninput="BK.draft('at',this.value)"></label>
        ${sec(4, 'Customer')}
        <div class="stack">
          <p class="muted small" style="margin:0">A person's name, a business name, or both.</p>
          <div class="pair">
            <label class="f">Name<input class="i" id="bkname" list="bkcust" autocomplete="off" value="${esc(draft.name || '')}" oninput="BK.draft('name',this.value);BK.fillCust(this.value)" placeholder="Start typing to find"><datalist id="bkcust">${shown().map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist><span id="bkcustnote">${custWarn(shown().find((c) => c.name.toLowerCase() === String(draft.name || '').trim().toLowerCase()))}</span></label>
            <label class="f">Business name<input class="i" id="bkcompany" value="${esc(draft.company || '')}" oninput="BK.draft('company',this.value)" placeholder="If it's a business"></label>
          </div>
          <div class="pair">
            <label class="f">Phone<input class="i" id="bkphone" type="tel" value="${esc(draft.phone || '')}" oninput="BK.draft('phone',this.value)"></label>
            <label class="f">Email<input class="i" id="bkemail" type="email" value="${esc(draft.email || '')}" oninput="BK.draft('email',this.value)"></label>
          </div>
          <label class="f">${s.visit ? 'Address (where to go)' : 'Address'}<input class="i" id="bkwhere" autocomplete="street-address" value="${esc(draft.where || '')}" oninput="BK.draft('where',this.value)" placeholder="${s.visit ? 'Street, town' : 'Optional'}"></label>
          <label class="f">Notes for staff<textarea class="i" id="bknotes" oninput="BK.draft('notes',this.value)" placeholder="For example gate code 1234, dog in the yard">${esc(draft.notes || '')}</textarea></label>
        </div>
        <div class="actions"><a class="btn" href="#calendar?d=${ds}">Cancel</a><button class="btn pri" onclick="BK.confirm('${sid}','${ds}','${pref}',${mins})">Confirm booking</button></div></section>
        <aside class="card"><h2>Summary</h2><div class="kv"><span>Service</span><b>${esc(s.name)}</b><span>When</span><b>${esc(nice(ds, { weekday: 'short', day: 'numeric', month: 'short' }))}${at ? `, ${at}–${hm(toMin(at) + mins)}` : ' (choose a time)'}</b>
            <span>With</span><b>${pref ? esc(staff(pref).name) : 'Anyone free'}</b><span>Price guide</span><b>${esc(s.price || '—')}</b></div>
          <p class="note" style="margin-top:14px">Bookings doesn't take payment. After the work, open POS or Invoicing with this customer already chosen and add what to charge there.</p></aside></div>`);
  }
  BK.draft = (k, v) => { draft[k] = v; const e = document.getElementById('bkerr'); if (e && /name or their business/.test(e.textContent)) e.innerHTML = ''; };
  /** Picking an existing customer fills in their business, phone, email and address (only boxes still empty). */
  BK.fillCust = (n) => { const c = shown().find((x) => x.name.toLowerCase() === String(n).trim().toLowerCase()); const note = document.getElementById('bkcustnote'); if (note) note.innerHTML = c ? BK.custWarn(c) : ''; if (!c) return;
    [['bkcompany', 'company', c.company], ['bkphone', 'phone', c.phone], ['bkemail', 'email', c.email], ['bkwhere', 'where', c.address]].forEach(([id, k, v]) => { const el = document.getElementById(id); if (el && !el.value && v) { el.value = v; draft[k] = v; } }); };
  const hoursOfAny = (s, d) => RES.some((r) => !r.room && canDo(r, s) && hoursOf(r, d));
  const KIND = { room: 'a space (room, chair or bay)', table: 'a table', vehicle: 'a vehicle', equipment: 'equipment', staff: 'a staff member' };
  /** What a service needs that the business hasn't set up (a room, a vehicle…): the plain reason, or ''. */
  const missingNeed = (s) => { const k = (s.kinds || []).find((x) => x !== 'staff' && !RES.some((r) => r.room && r.kind === x));
    return k ? `${s.name} is set to need ${KIND[k]} as well, and there isn't one yet. Go to Set up → Services, tap ${s.name} and press Save: it will then be done by your staff only.` : ''; };
  BK.missingNeed = missingNeed;
  const WD = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  /** Why a time can't be had, in plain words: in the past, nobody works that day, or each person's own reason. */
  function why(s, ds, start, mins, pref, skip) {
    const nowDs = TODAY; const nowMin = here().min;
    if (!LIVE && false) return '';
    if (ds < nowDs || (ds === nowDs && start < nowMin)) return 'That time has already passed. Choose a later time.';
    const need = missingNeed(s); if (need) return need;
    const who = pref ? [staff(pref)].filter(Boolean) : RES.filter((r) => canDo(r, s) && !r.room);
    if (!who.length) return `Nobody does ${s.name} yet. Add who does it under Set up.`;
    if (who.every((r) => !hoursOf(r, ds))) return `${who.length === 1 ? `${who[0].name} doesn't` : 'Nobody who does ' + s.name + ' does'} work on ${WD[dow(ds)]}. Choose another day, or change working days under Set up → Staff and hours.`;
    const r = [...new Set(who.map((x) => whyNot(x, s, ds, start, mins, 1, skip, false)).filter(Boolean))].slice(0, 3);
    return r.length ? `That time isn't free: ${r.join(' ')}` : 'That time isn\'t free. Choose another time.';
  }
  BK.why = why;
  BK.setCurrency = async (c) => { try { if (LIVE.saveSettings) await LIVE.saveSettings({ currency: c }); LIVE.currency = c; await BK.reload(); route(); toast(`Prices are now in ${c}.`); } catch (e) { toast(e.message); } };
  BK.setTz = async (tz) => { try { await LIVE.setTimezone(tz); await BK.reload(); LIVE.tz = (LIVE.loc && LIVE.loc.timezone) || tz; route(); toast(`Times are now ${tz} time.`); } catch (e) { toast(e.message); } };
  BK.set = (k, v) => { const [p, qs] = location.hash.slice(1).split('?'); const q = new URLSearchParams(qs || ''); q.set(k, v); if (k !== 'at') q.delete('at'); delete draft.at; location.hash = `${p}?${q}`; };
  BK.confirm = async (sid, ds, pref, mins) => {
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const at0 = v('bkat'); if (/^\d{1,2}:\d{2}$/.test(at0) && /already passed/.test(why(svc(sid), ds, toMin(at0), mins, pref || null))) { document.getElementById('bkerr').innerHTML = '<div class="errbox" role="alert">That time has already passed. Choose a later time.</div>'; window.scrollTo(0, 0); return; }
    const name = v('bkname').trim() || v('bkcompany').trim(); const existing = shown().find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!name) { document.getElementById('bkerr').innerHTML = '<div class="errbox" role="alert">Type the customer\'s name or their business name.</div>'; window.scrollTo(0, 0); return; }
    try {
      const b = await BK.book({ svc: sid, date: ds, staff: pref, mins, at: v('bkat'), cust: existing ? existing.id : null, name, company: v('bkcompany'), phone: v('bkphone'), email: v('bkemail'), where: v('bkwhere'), notes: v('bknotes'), qty: v('bkqty') });
      Object.keys(draft).forEach((k) => delete draft[k]);
      location.hash = `booking/${b.id}`; toast(`Booked: ${ref(b)}${b.staff ? ' with ' + staff(b.staff).name : ''}. Everyone sees it straight away.`);
    } catch (e) {
      const at = (document.getElementById('bkat') || {}).value || '';
      const msg = (e.code === 'conflict' || /isn't free|already passed/.test(e.message)) && /^\d{1,2}:\d{2}$/.test(at) ? why(svc(sid), ds, toMin(at), mins, pref || null) : e.message;
      document.getElementById('bkerr').innerHTML = `<div class="errbox" role="alert">${esc(msg)}<div id="bkwhy" class="small" style="font-weight:400;margin-top:6px"></div></div>`; window.scrollTo(0, 0);
      // what the server itself checked (time zone, each person's hours that day, leave, bookings then)
      if (LIVE && e.code === 'conflict' && /^\d{1,2}:\d{2}$/.test(at)) LIVE.explain(sid, ds, toMin(at), pref || null).then((x) => { const el = document.getElementById('bkwhy'); if (!el) return;
        el.innerHTML = `Riyeser checked ${esc(x.local_start)} (${esc(x.timezone)}${x.locations ? '' : ', no business time zone saved'}): ` + (x.resources || []).map((r) => `${esc(r.name)}: ${r.in_hours ? 'working' : `not working then (hours that day: ${esc((r.hours_that_day || []).join(', ') || 'none')})`}${r.away ? ', away' : ''}${r.booked_then ? `, ${r.booked_then} booking(s) then` : ''}`).join(' · ') || 'nobody can do this service.'; }).catch(() => null);
    }
  };

  // ---------------------------------------------------------------- 04 booking details
  function booking(id) {
    const b = B.find((x) => x.id === id); if (!b) return frame('bookings', '<div class="card"><p>That booking isn\'t here. <a href="#bookings">Back to bookings</a></p></div>');
    const s = svc(b.svc); const c = cust(b.cust); const fl = flow(b);
    const idx = fl.findIndex(([k]) => k === b.status); const next = idx >= 0 && idx < fl.length - 1 ? fl[idx + 1] : null; const live = active(b) && b.status !== 'completed';
    const eligible = RES.filter((r) => canDo(r, s));
    return frame('bookings', `<div class="head"><div><p class="small"><a href="#calendar?d=${b.date}">‹ Calendar</a></p><h1>${esc(ref(b))} · ${esc(c.name)}</h1><p>${esc(s.name)} · ${esc(nice(b.date, { weekday: 'short', day: 'numeric', month: 'short' }))}, ${when(b)} · ${tags(s)}</p></div>
        <div class="row">${pill(b.status)}${b.bill === 'ready' ? ' <span class="pill warn">Ready to bill</span>' : b.bill === 'billed' ? ` <span class="pill ok">Billed${b.billedRef ? ' · ' + esc(b.billedRef) : ''}</span>` : ''}</div></div><div id="bkerr"></div>
      <div class="card"><div class="steps" aria-label="Progress">${b.status === 'requested' ? '<span class="step now"><i>1</i>Requested online: choose who goes (Move, below)</span>' : b.status === 'cancelled' ? '<span class="step now"><i>×</i>Cancelled</span>' : fl.map(([k, l], i) => `<span class="step ${i < idx ? 'done' : i === idx ? 'now' : ''}"><i>${i < idx ? '✓' : i + 1}</i>${l}</span>`).join('')}</div>
        <div class="row" style="margin-top:14px">${live && next && b.status !== 'requested' ? `<button class="btn pri" onclick="BK.step('${b.id}','${next[0]}')">${next[0] === 'on_way' ? 'On my way' : next[0] === 'arrived' ? 'I\'ve arrived' : next[1] === 'Completed' ? 'Complete' : next[1]}</button>` : ''}
          ${b.status === 'requested' ? `<button class="btn pri" onclick="BK.step('${b.id}','confirmed')">Confirm request</button>` : ''}
          <span class="grow"></span>${live ? `<button class="btn danger" onclick="BK.cancelPanel(true)">${b.status === 'requested' ? 'Decline' : 'Cancel booking'}</button>` : ''}</div>
        ${live ? `<div id="cancelpanel" class="cancelpanel" hidden><h3>${b.status === 'requested' ? 'Decline this request' : 'Cancel this booking'}</h3>
          <label class="f">Reason<select class="i" id="cxwhy">${CX_REASONS.map((r) => `<option>${esc(r)}</option>`).join('')}</select></label>
          <label class="f">More detail (optional)<input class="i" id="cxmore" maxlength="200" placeholder="For example: rang at 8am, rebooking next week"></label>
          ${b.status === 'requested' ? '' : '<label class="chk"><input type="checkbox" id="cxfee"> Charge a cancellation fee (it can then be billed in POS or Invoices)</label>'}
          <div class="row"><button class="btn" onclick="BK.cancelPanel(false)">Keep the booking</button><button class="btn danger" id="cxgo" onclick="BK.cancelIt('${b.id}')">${b.status === 'requested' ? 'Decline' : 'Cancel booking'}</button></div>
          <p class="small muted">The time becomes free straight away. The reason is kept on the customer's record.</p></div>` : ''}
        ${b.status === 'cancelled' ? `<p class="small" style="margin-top:12px"><b>Cancelled:</b> ${esc(b.reason || 'no reason given')}${b.lateFee ? ' · cancellation fee to bill' : ''}</p>` : ''}</div>
      ${live ? `<section class="card"><h2>Move or reassign</h2><div class="fields"><label class="f">Day<input class="i" id="mvd" type="date" value="${b.date}"></label><label class="f">Time<input class="i" id="mvt" type="time" step="60" value="${hm(b.start)}"></label>
          <label class="f">Who<select class="i" id="mvs"><option value="">Anyone free (Riyeser picks who's free)</option>${eligible.map((x) => `<option value="${x.id}" ${x.id === b.staff ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label></div>
        <div class="row" style="margin-top:12px"><button class="btn pri" id="mvgo" type="button" onclick="BK.moveIt('${b.id}',${b.version})">Save change</button><span class="small muted">Change the day, time or person, then press Save change. It's checked first: if that time isn't free, nothing changes.</span></div></section>` : ''}
      <div class="grid2"><section class="card"><h2>Details</h2><div class="kv">
          <span>Customer</span><b>${esc(c.name)}${c.company && c.company !== c.name ? ' · ' + esc(c.company) : ''}${c.id ? ` <a class="small" href="#customers?edit=${c.id}">Edit details</a>` : ''}${custWarn(c, b.id)}</b><span>Contact</span><span>${esc(c.phone || '—')}${c.email ? ` · <a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}</span>
          ${s.visit ? `<span>Address</span><span>${esc(b.where || c.address || '—')}</span>` : '<span>Where</span><span>In-house</span>'}
          <span>Service</span><span>${esc(s.name)} · ${b.mins} min${[s.visit && s.travel ? `${s.travel} min travel before` : '', s.buffer ? `${s.buffer} min kept free after` : ''].filter(Boolean).map((x) => ` · ${x}`).join('')}</span><span>Assigned to</span><span>${b.staff ? esc(staff(b.staff).name) : '<span class="pill warn">No one yet</span>'}</span>
          <span>Booked by</span><span>${esc(b.src)}</span><span>Notes</span><span>${esc(b.notes || '—')}</span></div></section>
        <aside class="card"><h2>Bill this booking</h2><div id="bkbill"><p class="small muted">Loading…</p></div>
          ${LIVE && LIVE.emails ? '<h2 style="margin-top:18px">Emails to the customer</h2><div id="bkmail" class="small muted">Loading…</div>' : ''}
          <h2 style="margin-top:18px">History</h2><div class="hist">${b.log.slice().reverse().map((h) => `<div><time>${esc(new Date(h.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</time><span>${esc(h.t)}</span></div>`).join('')}</div></aside></div>`);
  }
  // ---------------------------------------------------------------- BK-06 / BK-07 Convert to Sale, BK-05 emails
  // Filled in after the page is drawn (it asks the server). A booking goes to POS or Invoices once: it's Billed only
  // when that program reports the finished sale's or issued invoice's own number.
  const convKey = {};      // one key per booking while this page is open: pressing twice sends the same conversion
  const DEST = { pos: 'POS', invoices: 'Invoices' };
  const PAY = { unpaid: 'Unpaid', part_paid: 'Part paid', paid: 'Paid', refunded: 'Refunded' };
  const centsOf = (v) => { const t = String(v || '').replace(/[^0-9.]/g, ''); if (t === '') return null; const n = Math.round(parseFloat(t) * 100); return Number.isFinite(n) ? n : NaN; };
  const cur = () => (LIVE && LIVE.currency) || 'USD';
  const amt = (c) => (c == null ? 'not priced' : LIVE && LIVE.desktop ? `${cur()} ${LIVE.symbol || '$'}${(c / 100).toFixed(2)}` : `${cur() === 'USD' ? 'US$' : cur() + ' $'}${(c / 100).toFixed(2)}`);
  BK.fillBilling = async (id) => {
    const el = document.getElementById('bkbill'); if (!el) return; const b = B.find((x) => x.id === id); if (!b) return; const s = svc(b.svc);
    const canBill = !LIVE || LIVE.level >= 2;
    let list = [];
    if (LIVE && canBill) { try { list = await LIVE.conversions(id); } catch (e) { el.innerHTML = `<p class="errbox">${esc(e.message)}</p>`; return; } }
    const open = list.find((c) => ['requested', 'draft', 'billed'].includes(c.state));
    const past = list.filter((c) => c !== open);
    const hist = past.length ? `<p class="small muted" style="margin-top:10px">${past.map((c) => `${esc(DEST[c.destination])}: ${c.state === 'voided' ? `voided${c.financial_ref ? ' (' + esc(c.financial_ref) + ')' : ''}` : 'draft closed'}`).join(' · ')}</p>` : '';
    if (!canBill) { el.innerHTML = '<p class="small muted">The office bills bookings.</p>'; return; }
    if (open && open.state === 'billed') {
      el.innerHTML = `<p><span class="pill ok">Billed</span> ${esc(DEST[open.destination])} · <b>${esc(open.financial_ref)}</b>${open.payment ? ` · ${esc(PAY[open.payment] || open.payment)}` : ''}</p><p class="small muted">${esc(open.description)} · ${esc(amt(open.amount_cents))}</p>${hist}`;
    } else if (open && open.state === 'draft') {
      el.innerHTML = LIVE && LIVE.desktop ? `<p><span class="pill warn">Draft linked</span> ${esc(DEST[open.destination])} · ${esc(open.draft_ref)}</p>
        <p class="small muted">${open.destination === 'pos' ? 'It\'s waiting in <b>Riyeser POS</b> under held sales (Orders), with the customer chosen: add what to charge and take payment.' : 'It\'s a quote with the customer and this line: check the price, then <b>Convert to invoice</b> to issue it.'} It shows Billed here once the sale is done or the invoice is issued.</p>
        <div class="row">${open.document_id ? `<a class="btn sm" href="/document/${Number(open.document_id)}">Open the quote</a>` : ''}<button class="btn sm" onclick="BK.unconvert('${open.id}','${id}')">Close the draft</button></div>${hist}`
        : `<p><span class="pill warn">Draft linked</span> ${esc(DEST[open.destination])} · ${esc(open.draft_ref)}</p><p class="small muted">Finish it in ${esc(DEST[open.destination])} on your PC. It shows Billed here once the sale is done or the invoice is issued. Closing the draft there doesn't bill it.</p>${hist}`;
    } else if (open) {
      el.innerHTML = `<p><span class="pill">Sent to ${esc(DEST[open.destination])}</span> ${esc(open.description)} · ${esc(amt(open.amount_cents))}</p><p class="small muted">Waiting for ${esc(DEST[open.destination])} on your PC to open it (Bookings tab). Nothing is billed yet.</p>
        <div class="row"><button class="btn sm" onclick="BK.unconvert('${open.id}','${id}')">Take it back</button></div>${hist}`;
    } else if (['cancelled', 'no_show'].includes(b.status) && !b.lateFee) {
      el.innerHTML = `<p><span class="pill">Locked</span> ${b.status === 'no_show' ? 'No-show' : 'Cancelled'} without a fee: nothing to bill.</p>${b.reason ? `<p class="small muted">Reason: ${esc(b.reason)}</p>` : ''}${hist}`;
    } else if (['cancelled', 'no_show'].includes(b.status) && !BK.feeOpen[id]) {
      el.innerHTML = `<p><span class="pill warn">Cancellation fee</span> A fee was chosen when this was cancelled${b.reason ? ` (${esc(b.reason)})` : ''}. Nothing is billed until you choose to.</p>
        <div class="row"><button class="btn" onclick="BK.feeOpen['${id}']=1;BK.fillBilling('${id}')">Bill the cancellation fee</button></div>${hist}`;
    } else {
      const price = s.price_cents ? (s.price_cents / 100).toFixed(2) : '';
      el.innerHTML = `<p class="small muted" style="margin-top:-4px">Opens a draft in POS or Invoices${LIVE && LIVE.desktop ? ' straight away (the same company file)' : ''} with ${esc(cust(b.cust).name)} and this line. Products and materials are added there. Bookings never takes payment.</p>
        <div class="stack"><label class="f">What the sale is for<input class="i" id="cvdesc" maxlength="200" value="${esc(b.lateFee && ['cancelled', 'no_show'].includes(b.status) ? 'Late cancellation fee: ' + s.name : s.name)}"></label>
          <label class="f">Amount (${esc(cur())}, optional)<input class="i" id="cvamt" inputmode="decimal" placeholder="Leave empty to price it there" value="${price}"></label>
          <fieldset class="f"><legend>Send to</legend><div class="seg2"><label><input type="radio" name="cvdest" value="pos" checked> POS</label><label><input type="radio" name="cvdest" value="invoices"> Invoices</label></div></fieldset>
          <button class="btn pri" id="cvgo" onclick="BK.convertIt('${id}')">Convert to Sale</button></div>${hist}`;
    }
    const m = document.getElementById('bkmail');
    if (m && LIVE && LIVE.emails) { try { const em = await LIVE.emails(id); const KIND = { request: 'Request received', booked: 'Booked', confirmed: 'Confirmed', moved: 'Changed', cancelled: 'Cancelled' };
      const ST = { queued: 'waiting to send', sent: 'sent', failed: 'not sent', held: 'not sent (no address)' };
      m.innerHTML = em.length ? em.map((x) => `<div>${esc(KIND[x.kind] || x.kind)}: <b>${esc(ST[x.status] || x.status)}</b>${x.sent_at ? ' · ' + esc(new Date(x.sent_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : ''}${x.error ? ' · ' + esc(x.error) : ''}</div>`).join('')
        : (cust(b.cust).email ? 'None yet.' : 'No email address for this customer.'); } catch (e) { m.textContent = e.message; } }
  };
  BK.feeOpen = {};
  /** Repeat cancellers and double bookings: what the office should see about this customer (empty when nothing). */
  function custWarn(c, exceptId) {
    if (!c || !c.id) return '';
    const off = (c.cancelled || 0) + (c.noshow || 0);
    const next = B.filter((b) => b.cust === c.id && b.id !== exceptId && active(b) && b.status !== 'completed' && b.date >= HOME).sort((a, b) => (a.date + hm(a.start)).localeCompare(b.date + hm(b.start)));
    const bits = [];
    if (off) bits.push(`${off >= 2 ? '<b>Repeat canceller:</b> ' : ''}cancelled ${c.cancelled || 0} time${c.cancelled === 1 ? '' : 's'}${c.noshow ? `, didn't turn up ${c.noshow} time${c.noshow === 1 ? '' : 's'}` : ''}${c.lastOff ? ` (last: ${esc(c.lastOff.why)})` : ''}`);
    if (next.length) bits.push(`<b>Already booked:</b> ${next.slice(0, 3).map((b) => `<a href="#booking/${b.id}">${esc(nice(b.date, { weekday: 'short', day: 'numeric', month: 'short' }))} ${hm(b.start)}</a>`).join(', ')}`);
    return bits.length ? `<div class="custwarn ${off >= 2 ? 'bad' : ''}">${bits.join('<br>')}</div>` : '';
  }
  BK.custWarn = custWarn;
  BK.convertIt = async (id) => {
    const desc = document.getElementById('cvdesc').value.trim(); const cents = centsOf(document.getElementById('cvamt').value);
    const dest = (document.querySelector('input[name=cvdest]:checked') || {}).value;
    if (!desc) return fail(new Error('Type what the sale is for.'));
    if (Number.isNaN(cents) || (cents != null && cents < 0)) return fail(new Error('The amount should be a number, like 150 or 150.50 (or leave it empty).'));
    if (!LIVE) { toast(`Demo: this would open a draft in ${DEST[dest]} for ${cust(B.find((x) => x.id === id).cust).name}. Nothing is sent.`); return; }
    const btn = document.getElementById('cvgo'); btn.disabled = true; btn.textContent = 'Sending…';
    convKey[id] = convKey[id] || `web-${id.slice(0, 8)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    try { await LIVE.convert(id, dest, desc, cents, convKey[id]); delete convKey[id]; toast(LIVE.desktop ? (dest === 'pos' ? 'Ready in POS as a held sale.' : 'Quote made in Invoices.') : `Sent to ${DEST[dest]}. Open the Bookings tab there on your PC.`); BK.fillBilling(id); }
    catch (e) { btn.disabled = false; btn.textContent = 'Convert to Sale'; fail(e); }
  };
  BK.unconvert = async (cid, id) => { if (LIVE && LIVE.desktop && !confirm('Close this draft without billing? The held sale or quote is removed.')) return;
    try { await LIVE.conversionCancel(cid); BK.fillBilling(id); toast('Closed. Nothing was billed.'); } catch (e) { fail(e); } };
  const fail = (e) => { const x = document.getElementById('bkerr'); if (x) { x.innerHTML = `<div class="errbox" role="alert">${esc(e.message)}</div>`; window.scrollTo(0, 0); } else toast(e.message); };
  BK.step = async (id, st) => { try { await BK.status(id, st); route(); toast(`${LABEL[st]}. The office sees it straight away.`); } catch (e) { fail(e); } };
  const CX_REASONS = ['Customer cancelled', 'Customer didn\'t turn up', 'Rescheduled (new booking made)', 'We cancelled', 'Weather', 'Booked by mistake', 'Other'];
  BK.cancelPanel = (open) => { const p = document.getElementById('cancelpanel'); if (!p) return; p.hidden = !open; if (open) p.scrollIntoView({ block: 'center' }); };
  BK.cancelIt = async (id) => {
    const why = document.getElementById('cxwhy').value; const more = document.getElementById('cxmore').value.trim(); const feeBox = document.getElementById('cxfee'); const fee = !!(feeBox && feeBox.checked);
    const btn = document.getElementById('cxgo'); btn.disabled = true;
    try { await BK.cancel(id, fee, (why + (more ? `: ${more}` : '')).slice(0, 300)); route(); toast(fee ? 'Cancelled. The fee can be billed from this booking.' : 'Cancelled. The time is free again, and billing is locked.'); }
    catch (e) { btn.disabled = false; fail(e); } };
  BK.moveIt = async (id, v) => { const g = (x) => document.getElementById(x).value;
    try { const anyone = !g('mvs'); const b = await BK.move(id, v, { date: g('mvd'), at: g('mvt'), staff: g('mvs') }); route();
      const who = b.staff ? staff(b.staff).name : ''; const only = STAFF.length <= 1;
      toast(`Saved: ${nice(b.date, { day: 'numeric', month: 'short' })} at ${hm(b.start)}${who ? ' with ' + who : ''}.${anyone && who && LIVE && LIVE.desktop ? (only ? ` ${who} is the only staff member set up.` : ` Anyone free: ${who} had the fewest jobs that day.`) : ''}`); }
    catch (e) { const b = B.find((x) => x.id === id); fail(e.code === 'conflict' && b ? new Error(why(svc(b.svc), g('mvd'), toMin(g('mvt')), b.mins, g('mvs') || null, b.id) + ' The booking stays where it was.') : e); } };

  // drag a booking on the day view to another time or person (snaps to 5 minutes; checked like any move)
  let drag = null;
  document.addEventListener('dragstart', (e) => { if (e.target.closest && e.target.closest('.ev[data-id]')) e.preventDefault(); });
  document.addEventListener('pointerdown', (e) => { const ev = e.target.closest('.col .ev[data-id]'); if (!ev || e.button) return;
    drag = { el: ev, id: ev.dataset.id, x: e.clientX, y: e.clientY, top: parseFloat(ev.style.top), moved: false }; });
  document.addEventListener('pointercancel', () => { if (drag) { drag.el.style.transform = ''; drag.el.classList.remove('dragging'); drag = null; } });
  document.addEventListener('pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return; drag.moved = true; drag.el.classList.add('dragging'); drag.el.style.transform = `translate(${dx}px, ${dy}px)`; });
  document.addEventListener('pointerup', async (e) => { if (!drag) return; const d = drag; drag = null; if (!d.moved) return;
    d.el.style.transform = ''; d.el.classList.remove('dragging'); d.el.addEventListener('click', (c) => c.preventDefault(), { once: true });
    const col = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.classList && x.classList.contains('col'));
    if (!col) return; const b = B.find((x) => x.id === d.id); const minute = Math.round(((d.top + e.clientY - d.y) * 60 / PX + H0 * 60) / 5) * 5;
    try { await BK.move(b.id, b.version, { date: b.date, at: hm(minute), staff: col.dataset.res || null }); route(); toast(`Moved to ${hm(minute)}${col.dataset.res ? ' with ' + staff(col.dataset.res).name : ''}.`); }
    catch (err) { route(); toast(err.message); } });

  // ---------------------------------------------------------------- 07 customers
  function customers(q) {
    const edit = q && q.get('edit'); const c = edit === 'new' ? {} : edit ? cust(edit) : null; const look = String((q && q.get('q')) || '').toLowerCase();
    const list = shown().filter((x) => !look || `${x.name} ${x.company} ${x.email} ${x.phone}`.toLowerCase().includes(look));
    return frame('customers', `<div class="head"><div><h1>Customers</h1><p>Shared with POS and Invoices: pick them there when you bill</p></div><div class="row">${LIVE && LIVE.exportUrl && LIVE.level >= 3 ? `<a class="btn" href="${LIVE.exportUrl('customers')}" download>Export to Excel (CSV)</a>` : ''}<a class="btn pri" href="#customers?edit=new">+ Add customer</a></div></div>
      <div id="bkerr"></div>${c ? customerForm(c) : ''}
      <div class="row"><label class="search" style="max-width:420px">${ic('search')}<input placeholder="Search by name, business, phone or email" aria-label="Search customers" value="${esc(look)}" onchange="location.hash='customers?q='+encodeURIComponent(this.value)"></label></div>
      <div class="card" style="padding:6px 12px"><table class="t"><thead><tr><th>Name</th><th>Business</th><th>Phone</th><th>Email</th><th>Bookings</th><th>Cancelled</th><th></th></tr></thead><tbody>
        ${list.map((x) => `<tr class="click" onclick="location.hash='customers?edit=${x.id}'"><td><b>${esc(x.name)}</b></td><td>${esc(x.company)}</td><td>${esc(x.phone)}</td><td>${esc(x.email)}</td><td>${B.filter((b) => b.cust === x.id).length}</td><td>${(x.cancelled || 0) + (x.noshow || 0) ? `<span class="pill ${(x.cancelled || 0) + (x.noshow || 0) >= 2 ? 'bad' : ''}">${(x.cancelled || 0) + (x.noshow || 0)}</span>` : ''}</td><td><a class="btn sm" href="#customers?edit=${x.id}">Edit</a></td></tr>`).join('') || '<tr><td colspan="7" class="muted">No customers yet. They\'re added when you book.</td></tr>'}</tbody></table></div>`);
  }

  // ---------------------------------------------------------------- set up (live): services, staff and their hours, rooms
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dollars = (c) => (c ? (c / 100).toFixed(2).replace(/\.00$/, '') : '');
  function setup(q) {
    const tab = ['services', 'staff'].includes(q.get('t')) ? q.get('t') : 'services'; const edit = q.get('edit'); const full = LIVE.level >= 3;
    const tabs = `<div class="tabs">${[['services', 'Services'], ['staff', 'Staff and hours']].map(([k, l]) => `<a href="#services?t=${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>`;
    let body = '';
    if (tab === 'services') {
      const x = edit ? svc(edit) || {} : null;
      body = `<div class="card" style="padding:6px 12px"><table class="t"><thead><tr><th>Service</th><th>Where</th><th>Length</th><th>Price guide</th><th></th></tr></thead><tbody>
        ${SERVICES.map((v) => `<tr${full ? ` class="click" onclick="location.hash='services?t=services&edit=${v.id}'"` : ''}><td><b>${esc(v.name)}</b></td><td>${tags(v)}</td><td>${v.mins} min${v.visit && v.travel ? ` · ${v.travel} travel` : ''}${v.buffer ? ` · ${v.buffer} after` : ''}</td><td>${esc(v.price || '—')}</td><td>${full ? `<a class="btn sm" href="#services?t=services&edit=${v.id}">Edit</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No services yet.</td></tr>'}</tbody></table></div>
        ${full ? `<form class="card" onsubmit="BK.saveSvc(event)"><h2>${x && x.id ? `Change ${esc(x.name)}` : 'Add a service'}</h2><input type="hidden" name="id" value="${esc((x && x.id) || '')}"><div class="fields">
          <label class="f wide">Name<input class="i" name="name" required value="${esc((x && x.name) || '')}" placeholder="For example Plumbing call-out"></label>
          <div class="f wide"><b>Where is it done?</b><label class="choice"><input type="radio" name="visit" value="0" ${x && x.visit ? '' : 'checked'}><span><b>In-house</b><br><small class="muted">The customer comes to you</small></span></label>
            <label class="choice"><input type="radio" name="visit" value="1" ${x && x.visit ? 'checked' : ''}><span><b>Call-out</b><br><small class="muted">You go to the customer's address: On my way and Arrived, the address, travel time</small></span></label></div>
          <label class="f">Length (minutes)<input class="i" name="minutes" type="number" min="5" max="10080" value="${(x && x.mins) || 60}"></label>
          <label class="f">Price guide (${esc((LIVE && LIVE.currency) || 'USD')})<input class="i" name="price" inputmode="decimal" value="${esc(x ? dollars(x.price_cents) : '')}"><small>Optional. Shown only; Bookings never charges</small></label>
          <label class="chk f wide"><input type="checkbox" name="online" value="1" ${!x || x.online !== false ? 'checked' : ''}> Show on the booking page</label>
          <details class="f wide more"${x && (x.travel || x.buffer || x.product_ref) ? ' open' : ''}><summary>More options</summary><div class="fields">
          <label class="f">Travel before (minutes)<input class="i" name="travel" type="number" min="0" max="480" value="${(x && x.travel) || 0}"><small>Call-outs only</small></label>
          <label class="f">Kept free after (minutes)<input class="i" name="after" type="number" min="0" max="480" value="${(x && x.buffer) || 0}"><small>Time to pack up or clean before the next one</small></label>
          <label class="f">POS / Invoices product code<input class="i" name="product" value="${esc((x && x.product_ref) || '')}" placeholder="Optional"><small>Suggested when you bill it</small></label>
          <input type="hidden" name="needs" value="staff">
          </div></details>
        </div><div class="row" style="margin-top:12px">${x && x.id ? `<button type="button" class="btn danger" onclick="BK.archiveSvc('${x.id}')">Stop offering it</button>` : ''}<span class="grow"></span>${x ? '<a class="btn" href="#services">Cancel</a>' : ''}<button class="btn pri">${x && x.id ? 'Save' : 'Add service'}</button></div></form>` : ''}`;
    } else if (tab === 'staff') {
      const x = edit ? RES.find((r) => r.id === edit) || {} : null; const h = (x && x.hours) || { 1: [480, 1020], 2: [480, 1020], 3: [480, 1020], 4: [480, 1020], 5: [480, 1020] };
      const first = Object.values(h)[0] || [480, 1020]; const used = new Set(STAFF.map((r) => r.user_id).filter(Boolean));
      body = `<div class="card" style="padding:6px 12px"><table class="t"><thead><tr><th>Staff</th><th>Works</th><th></th></tr></thead><tbody>
        ${STAFF.map((r) => `<tr${full ? ` class="click" onclick="if(!event.target.closest('a'))location.hash='services?t=staff&edit=${r.id}'"` : ''}><td><b>${esc(r.name)}</b></td><td>${r.hours ? Object.keys(r.hours).map((d) => DAYS[d]).join(', ') + ` · ${hm(Object.values(r.hours)[0][0])}–${hm(Object.values(r.hours)[0][1])}` : 'Any time'}</td>
          <td class="r">${full ? `<a class="btn sm" href="#services?t=staff&edit=${r.id}">Edit</a>` : ''}<a class="btn sm" href="#services?t=staff&leave=${r.id}">Add leave</a></td></tr>`).join('') || '<tr><td colspan="3" class="muted">No staff yet.</td></tr>'}</tbody></table></div>
        ${q.get('leave') ? `<form class="card" onsubmit="BK.saveLeave(event,'${esc(q.get('leave'))}')"><h2>Leave for ${esc((staff(q.get('leave')) || {}).name || '')}</h2><div class="fields">
          <label class="f">Day<input class="i" name="d" type="date" value="${HOME}"></label><label class="f">From<input class="i" name="a" type="time" value="00:00"></label><label class="f">To<input class="i" name="z" type="time" value="23:59"></label>
          <label class="f wide">Note<input class="i" name="note" value="Leave"></label></div><div class="row" style="margin-top:12px"><span class="grow"></span><a class="btn" href="#services?t=staff">Cancel</a><button class="btn pri">Add leave</button></div></form>` : ''}
        ${full ? `<form class="card" onsubmit="BK.saveStaff(event)"><h2>${x && x.id ? `Change ${esc(x.name)}` : 'Add a staff member'}</h2><input type="hidden" name="id" value="${esc((x && x.id) || '')}"><div class="fields">
          <label class="f">Person<select class="i" name="user"><option value="">${LIVE.desktop ? 'Not a user here (name only)' : 'Not in Riyeser (name only)'}</option>${LIVE.members.filter((p) => !used.has(p.user_id) || (x && x.user_id === p.user_id)).map((p) => `<option value="${p.user_id}" ${x && x.user_id === p.user_id ? 'selected' : ''}>${esc(p.display_name)}</option>`).join('')}</select><small>${LIVE.desktop ? 'A user of this program (Users &amp; roles): they see their own jobs when they sign in' : 'From Riyeser Central → People: they see their own jobs on their phone'}</small></label>
          <label class="f">Name on the calendar<input class="i" name="name" value="${esc((x && x.name) || '')}" placeholder="Same as the person"></label>
          <div class="f wide"><b>Working days</b><div class="row">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="check sm"><input type="checkbox" name="day" value="${d}" ${h[d] ? 'checked' : ''}> ${DAYS[d]}</label>`).join('')}</div></div>
          <label class="f">Starts<input class="i" name="a" type="time" value="${hm(first[0])}"></label><label class="f">Finishes<input class="i" name="z" type="time" value="${hm(first[1] % 1440)}"></label>
        </div><div class="row" style="margin-top:12px">${x && x.id ? `<button type="button" class="btn danger" onclick="BK.archiveRes('${x.id}')">Remove from the calendar</button>` : ''}<span class="grow"></span>${x ? '<a class="btn" href="#services?t=staff">Cancel</a>' : ''}<button class="btn pri">${x && x.id ? 'Save' : 'Add staff'}</button></div></form>` : ''}`;
    } else {
      const rooms = RES.filter((r) => r.room);
      body = `<div class="card" style="padding:6px 12px"><table class="t"><thead><tr><th>Name</th><th>Type</th><th>Capacity</th><th></th></tr></thead><tbody>
        ${rooms.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.kind)}</td><td>${r.capacity}</td><td>${full ? `<button class="btn sm" onclick="BK.archiveRes('${r.id}')">Remove</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">None yet.</td></tr>'}</tbody></table></div>
        ${full ? `<form class="card" onsubmit="BK.saveRoom(event)"><h2>Add a space, vehicle or equipment</h2><div class="fields"><label class="f">Name<input class="i" name="name" required placeholder="For example Chair 1, Bay 2 or Van 1"></label>
          <label class="f">Type<select class="i" name="kind"><option value="room">Space (room, chair, bay)</option><option value="table">Table</option><option value="vehicle">Vehicle</option><option value="equipment">Equipment</option></select></label>
          <label class="f">How many at once<input class="i" name="cap" type="number" min="1" max="1000" value="1"></label></div><div class="row" style="margin-top:12px"><span class="grow"></span><button class="btn pri">Add</button></div></form>` : ''}`;
    }
    return frame('services', `<div class="head"><div><h1>Set up</h1><p>${full ? 'What customers book, who does it and when they work' : 'Only someone with Full access to Bookings can change these.'}</p></div></div>${tabs}<div id="bkerr"></div>${body}`);
  }
  const form = (e) => { e.preventDefault(); return Object.fromEntries(new FormData(e.target)); };
  const done = async (text, to) => { await BK.reload(); location.hash = to; route(); toast(text); };
  BK.saveSvc = async (e) => { const f = form(e); const kinds = f.needs.split(',');
    try { await LIVE.saveService({ ...(f.id ? { id: f.id } : {}), name: f.name, minutes: +f.minutes, travel_minutes: f.visit === '1' ? +f.travel : 0, buffer_after: +f.after, at_customer: f.visit === '1',
      price_cents: Math.round((parseFloat(String(f.price).replace(/[^0-9.]/g, '')) || 0) * 100), product_ref: f.product || null, online: f.online === '1', needs: kinds.map((k) => ({ kind: k })) });
      if (!STAFF.length) await done('Saved. Now add who does it: their working days and times.', '#services?t=staff'); else await done('Saved. Every PC has it now.', '#services?t=services'); } catch (err) { fail(err); } };
  BK.archiveSvc = async (id) => { if (!confirm('Stop offering this service? Its old bookings keep their details.')) return; try { await LIVE.saveService({ id, active: false }); await done('It\'s no longer offered.', '#services'); } catch (err) { fail(err); } };
  BK.saveStaff = async (e) => { const f = form(e); const days = new FormData(e.target).getAll('day'); const a = f.a || '08:00'; const z = f.z || '17:00';
    const name = f.name || ((LIVE.members.find((p) => p.user_id === f.user) || {}).display_name) || '';
    if (!name) { fail(new Error('Choose the person or type a name.')); return; } if (!days.length) { fail(new Error('Tick the days they work.')); return; }
    try { await LIVE.saveResource({ ...(f.id ? { id: f.id } : {}), name, kind: 'staff', user_id: f.user || null, hours: days.map((d) => ({ weekday: +d, starts: a, ends: z })) });
      await done('Saved. Their hours apply straight away.', '#services?t=staff'); } catch (err) { fail(err); } };
  BK.saveRoom = async (e) => { const f = form(e); try { await LIVE.saveResource({ name: f.name, kind: f.kind, capacity: +f.cap || 1 }); await done('Added.', '#services?t=rooms'); } catch (err) { fail(err); } };
  BK.archiveRes = async (id) => { if (!confirm('Take this off the calendar? Their past bookings keep their details.')) return; try { await LIVE.saveResource({ id, active: false }); await done('Removed from the calendar.', '#services?t=staff'); } catch (err) { fail(err); } };
  BK.saveLeave = async (e, id) => { const f = form(e); try { await LIVE.addLeave(id, f.d, toMin(f.a), Math.max(toMin(f.z), toMin(f.a) + 5), f.note || 'Leave'); await done('Leave added. That time can\'t be booked.', '#services?t=staff'); } catch (err) { fail(err); } };

  // customers: anyone with Add & edit can fix a name, business name, email, phone or address
  BK.saveCust = async (e) => { const f = form(e);
    if (!f.name.trim()) { fail(new Error('Type the customer\'s name.')); return; }
    if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) { fail(new Error('That email address doesn\'t look right.')); return; }
    try {
      if (LIVE) { await LIVE.saveCustomer({ ...(f.id ? { id: f.id } : {}), name: f.name, company: f.company, email: f.email, phone: f.phone, address: f.address }); await BK.reload(); }
      else { const c = f.id ? cust(f.id) : (() => { const n = { id: `c${Date.now()}` }; CUSTOMERS.push(n); return n; })(); Object.assign(c, { name: f.name.trim(), company: f.company, email: f.email, phone: f.phone, address: f.address }); save(); }
      location.hash = '#customers'; route(); toast('Saved. Every booking for them shows the new details.');
    } catch (err) { fail(err); } };
  // Delete a customer (desktop): asks first what it would do. Nothing uses them: gone for good. Used on bookings,
  // sales or invoices: their phone, email and address are cleared and they're hidden; the name stays on those records.
  BK.delCustOpen = async (id) => { const p = document.getElementById('delpanel'); if (!p) return;
    try { const r = await LIVE.customerCheck(id);
      p.innerHTML = r.can_delete ? `<h3>Delete ${esc(r.name)}?</h3><p class="small" style="margin:0">Nothing in this company file uses them, so they're removed for good.</p>
        <div class="row"><button type="button" class="btn danger" id="delgo" onclick="BK.delCust('${esc(id)}')">Delete for good</button><button type="button" class="btn" onclick="document.getElementById('delpanel').hidden=true">Keep them</button></div>`
        : `<h3>Clear ${esc(r.name)}?</h3><p class="small" style="margin:0">They're on ${esc(r.uses.join(', '))}. Those stay as they are, with the name, so your records and tax figures still add up.</p>
        <p class="small" style="margin:0">Their phone, email and address are cleared, and they no longer show in any list. This can't be undone.</p>
        <div class="row"><button type="button" class="btn danger" id="delgo" onclick="BK.delCust('${esc(id)}')">Clear and hide</button><button type="button" class="btn" onclick="document.getElementById('delpanel').hidden=true">Keep them</button></div>`;
      p.hidden = false; p.scrollIntoView({ block: 'center' }); } catch (e) { fail(e); } };
  BK.delCust = async (id) => { const b = document.getElementById('delgo'); if (b) b.disabled = true;
    try { const r = await LIVE.deleteCustomer(id); await BK.reload(); location.hash = '#customers'; route();
      toast(r.done === 'deleted' ? 'Customer deleted.' : 'Contact details cleared. Their past records keep the name.'); }
    catch (e) { if (b) b.disabled = false; fail(e); } };
  function customerForm(c) {
    return `<form class="card" onsubmit="BK.saveCust(event)"><h2>${c.id ? `Change ${esc(c.name)}` : 'Add a customer'}</h2>${c.id ? custWarn(c) : ''}<input type="hidden" name="id" value="${esc(c.id || '')}"><div class="fields">
      <label class="f">Name<input class="i" name="name" value="${esc(c.name || '')}" placeholder="Person or contact name"></label>
      <label class="f">Business name<input class="i" name="company" value="${esc(c.company || '')}" placeholder="If it's a business"></label>
      <label class="f">Phone<input class="i" name="phone" value="${esc(c.phone || '')}"></label><label class="f">Email<input class="i" name="email" type="email" value="${esc(c.email || '')}"></label>
      <label class="f wide">Address<input class="i" name="address" value="${esc(c.address || '')}"></label></div>
      <div class="row" style="margin-top:12px">${c.id && LIVE && LIVE.deleteCustomer && LIVE.level >= 3 ? `<button type="button" class="btn danger" onclick="BK.delCustOpen('${esc(c.id)}')">Delete customer</button>` : ''}<span class="grow"></span><a class="btn" href="#customers">Cancel</a><button class="btn pri">Save</button></div>
      <div class="cancelpanel" id="delpanel" hidden></div></form>`;
  }

  // ---------------------------------------------------------------- 08 services & resources
  function services(q) {
    const tab = q.get('t') || 'services'; const edit = q.get('edit');
    const s = edit ? svc(edit) : null;
    const table = tab === 'services' ? `<table class="t"><thead><tr><th>Service</th><th>Where</th><th>Length</th><th>Who or what it needs</th><th>Price guide</th><th>Online</th><th></th></tr></thead><tbody>
        ${SERVICES.map((x) => `<tr class="click" onclick="location.hash='services?edit=${x.id}'"><td><b>${esc(x.name)}</b></td><td>${tags(x)}</td><td>${x.mins} min${x.buffer ? ` + ${x.buffer}` : ''}</td><td>${esc(x.who)}${x.capacity > 1 ? ` · up to ${x.capacity}` : ''}</td><td>${esc(x.price || '—')}</td><td>${x.online ? '<span class="pill ok">Yes</span>' : '<span class="pill">No</span>'}</td><td><span class="pill ok">Active</span></td></tr>`).join('')}</tbody></table>`
      : tab === 'resources' ? `<table class="t"><thead><tr><th>Resource</th><th>Type</th><th>Capacity</th><th>Location</th><th></th></tr></thead><tbody>
        ${[['Training room', 'Room', '12 people', 'Suva'], ['Van 1', 'Vehicle', '1', 'Suva'], ['Ladder (pool of 3)', 'Equipment', '3', 'Suva'], ['Chair 1', 'Station', '1', 'Suva']].map((r) => `<tr><td><b>${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td><span class="pill ok">Active</span></td></tr>`).join('')}</tbody></table>`
        : `<table class="t"><thead><tr><th>Staff</th><th>Does</th><th>Location</th><th>Bookable online</th></tr></thead><tbody>${STAFF.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${x.job === 'Technician' ? 'Plumbing call-out, Hot water install' : 'Haircut, Consultation'}</td><td>Suva</td><td><span class="pill ok">Yes</span></td></tr>`).join('')}</tbody></table>
        <p class="small muted">Staff are the people in your business (Riyeser Central → People). Here you only choose what each one does.</p>`;
    const drawer = s ? `<div class="scrim" onclick="location.hash='services'"></div><aside class="drawer" role="dialog" aria-modal="true" aria-label="Edit ${esc(s.name)}"><header><h2>${esc(s.name)}</h2><span class="grow"></span><a class="btn ghost" href="#services">Close</a></header>
        <div class="body"><label class="f">Name<input class="i" value="${esc(s.name)}"></label>
          <div class="f"><b>Where is it done?</b>
            <label class="choice ${s.visit ? '' : 'on'}"><input type="radio" name="where" ${s.visit ? '' : 'checked'}><span><b>In-house</b><br><small class="muted">The customer comes to you. Steps: Confirmed → Checked in → In progress → Completed.</small></span></label>
            <label class="choice ${s.visit ? 'on' : ''}"><input type="radio" name="where" ${s.visit ? 'checked' : ''}><span><b>Call-out (at the customer's address)</b><br><small class="muted">For trades and call-outs. Staff also get On my way and Arrived, the address and directions.</small></span></label></div>
          <div class="fields"><label class="f">Length (minutes)<input class="i" type="number" min="5" step="1" value="${s.mins}"></label><label class="f">${s.visit ? 'Travel time after (minutes)' : 'Kept free after (minutes)'}<input class="i" type="number" min="0" step="1" value="${s.buffer}"></label>
          <label class="f">Price guide<input class="i" value="${esc(s.price)}"><small>Shown to customers only; Bookings never charges</small></label><label class="f">How many at once<input class="i" type="number" min="1" value="${s.capacity}"></label>
          <label class="f wide">Who or what it needs<select class="i"><option>One technician</option><option>One stylist</option><option>The training room</option><option>One technician and Van 1</option></select></label>
          <label class="f wide">Who does it<select class="i"><option>Riyeser picks someone free (fairly, in turn)</option><option>The office chooses (bookings wait as Unassigned)</option></select></label></div>
          <label class="check"><input type="checkbox" ${s.online ? 'checked' : ''}><span><b>Customers can book it online</b><small>On your booking page and website</small></span></label>
          <p class="note">A service with bookings in its history is archived, never deleted, so old bookings keep their details.</p></div>
        <footer><button class="btn">Archive</button><span class="grow"></span><a class="btn" href="#services">Cancel</a><a class="btn pri" href="#services">Save</a></footer></aside>` : '';
    return frame('services', `<div class="head"><div><h1>Services & resources</h1><p>What customers book, and the people, rooms and equipment it needs</p></div><button class="btn pri">+ Add ${tab === 'staff' ? 'what someone does' : tab === 'resources' ? 'resource' : 'service'}</button></div>
      <div class="tabs">${[['services', 'Services'], ['resources', 'Resources'], ['staff', 'Staff']].map(([k, l]) => `<a href="#services?t=${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>
      <div class="card" style="padding:6px 12px">${table}</div>${drawer}`);
  }

  // ---------------------------------------------------------------- 09 availability
  function availability() {
    const days = [['Monday – Friday', '08:00 – 17:00', true], ['Saturday', '09:00 – 13:00', true], ['Sunday', 'Closed', false]];
    return frame('availability', `<div class="head"><div><h1>Availability</h1><p>Opening hours, each person's hours, leave and closures. Times are Fiji time.</p></div><button class="btn pri">+ Add an exception</button></div>
      <div class="grid2e"><section class="card"><h2>Opening hours <span class="r"><a href="#">Edit</a></span></h2><div class="list">${days.map(([d, h, o]) => `<div class="li"><span class="w"><b>${d}</b></span><span>${h}</span>${o ? '<span class="pill ok">Open</span>' : '<span class="pill">Closed</span>'}</div>`).join('')}</div></section>
        <section class="card"><h2>Staff hours <span class="r"><a href="#">Edit</a></span></h2><div class="list">${STAFF.map((s) => `<div class="li"><span class="av" style="width:32px;height:32px;font-size:12px">${s.short}</span><span class="w"><b>${esc(s.name)}</b><small>${s.job === 'Stylist' ? 'Tue – Sat, 09:00 – 17:00' : 'Mon – Fri, 08:00 – 17:00'}</small></span></div>`).join('')}</div></section></div>
      <section class="card"><h2>Exceptions</h2><table class="t"><thead><tr><th>When</th><th>Who or what</th><th>Why</th><th></th></tr></thead><tbody>
        <tr><td>Mon 30 Nov, 08:00 – 10:00</td><td>Mere Lal</td><td>Leave (morning)</td><td><span class="pill">Blocked</span></td></tr><tr><td>Fri 25 Dec</td><td>Whole business</td><td>Christmas Day</td><td><span class="pill">Closed</span></td></tr></tbody></table></section>
      <section class="card"><h2>Booking rules</h2><div class="fields"><label class="f">Earliest a customer can book<select class="i"><option>2 hours ahead</option></select></label><label class="f">Furthest ahead<select class="i"><option>60 days</option></select></label></div></section>
      <p class="note">Changing hours never cancels a booking: bookings that no longer fit are listed for you to review.</p>`);
  }

  // ---------------------------------------------------------------- 10 online bookings + 11 public page
  function online() {
    return frame('online', `<div class="head"><div><h1>Online bookings</h1><p>Your booking page: customers book without an account, and nothing to pay online</p></div><button class="btn pri">Publish changes</button></div>
      <div class="grid2"><div style="display:flex;flex-direction:column;gap:18px">
        <section class="card"><h2>Your booking page <span class="pill ok">Live</span></h2><p class="muted small" style="margin-top:-4px">riyeser.com/book/demo-plumbing</p>
          <div class="row"><button class="btn">Copy link</button><button class="btn">Download QR code</button><a class="btn" href="#public">Preview</a></div></section>
        <section class="card"><h2>When someone books</h2><label class="choice on"><input type="radio" name="mode" checked><span><b>Confirm straight away</b><br><small class="muted">The time is theirs as soon as they book</small></span></label>
          <label class="choice" style="margin-top:8px"><input type="radio" name="mode"><span><b>Ask me first</b><br><small class="muted">They see "Requested, we'll confirm shortly"; you confirm or decline under Needs you</small></span></label></section>
        <section class="card"><h2>Customers can</h2><label class="check"><input type="checkbox" checked><span><b>Change or cancel online</b><small>Up to 24 hours before, from a secure link in their email</small></span></label>
          <label class="check"><input type="checkbox" checked><span><b>See prices</b><small>The price guide from each service</small></span></label><label class="check"><input type="checkbox"><span><b>Choose a staff member</b><small>Otherwise Riyeser picks someone free</small></span></label></section>
        <section class="card"><h2>Emails to customers <span class="r"><a href="#">Edit wording</a></span></h2><div class="list"><div class="li"><span class="w"><b>Confirmation</b><small>With Add to calendar (Google, Apple, Outlook)</small></span><span class="pill ok">On</span></div>
          <div class="li"><span class="w"><b>Reminder</b><small>The day before</small></span><span class="pill ok">On</span></div><div class="li"><span class="w"><b>Changed or cancelled</b><small>With the new time for their calendar</small></span><span class="pill ok">On</span></div></div></section></div>
        <aside class="card"><h2>Share it</h2><div class="qr" role="img" aria-label="QR code for your booking page"></div><p class="small muted">Print it at the counter or on invoices. Your logo and colours come from Business details & branding.</p></aside></div>`);
  }
  function publicPage() {
    return `<div style="max-width:440px;margin:24px auto;padding:0 12px"><div class="phone" style="width:100%;height:auto;border-width:0;border-radius:16px;box-shadow:0 10px 30px rgba(15,23,42,.12)">
      <div class="ph-top" style="display:flex;align-items:center;gap:10px"><span class="av" style="background:#0a1a4f;color:#fff">DP</span><b>${esc(BIZ)}</b></div>
      <div class="ph-body"><h2 style="margin:0;font-size:20px">Book a visit</h2>
        <label class="f">What do you need?<select class="i"><option>Plumbing call-out · 60 min · from $85</option><option>Haircut · 45 min · $35</option></select></label>
        <label class="f">Day<input class="i" type="date" value="2026-11-30"></label>
        <div class="f"><b>Free times (Fiji time)</b><div class="times"><button class="time">09:00<small>Available</small></button><button class="time on">11:15<small>Available</small></button><button class="time">14:15<small>Available</small></button></div></div>
        <label class="f">Your name<input class="i" placeholder="Name"></label><label class="f">Email<input class="i" type="email" placeholder="you@example.com"></label><label class="f">Phone<input class="i" placeholder="Mobile"></label>
        <label class="f">Address for the visit<input class="i" placeholder="Street and town"></label>
        <p class="small muted">No account needed and nothing to pay now. You can change or cancel up to 24 hours before. Price is a guide; the business charges you after.</p>
        <button class="btn pri bigbtn">Book 11:15</button></div></div><p class="caption" style="margin:12px auto;text-align:center"><a href="#online">‹ Back to Online bookings</a></p></div>`;
  }

  // ---------------------------------------------------------------- 12 integrations & API
  function integrations() {
    return frame('integrations', `<div class="head"><div><h1>Integrations & API</h1><p>Connect your own website. Everything uses the same free times as the office.</p></div></div>
      <div class="grid2e">${[['Booking link', 'A ready page, nothing to install', 'Copy link', 'Ready'], ['Website widget', 'Paste one line into your website; choose colours, services and which websites may show it', 'Set up and copy', 'Ready'],
        ['Developer API', 'For your own developer: test and live keys, documented, with limits', 'Manage keys', 'Admins only'], ['Webhooks', 'Tell your systems when bookings are made, changed or cancelled', 'Manage', 'Admins only']]
        .map(([t, d, a, s]) => `<section class="card"><h2>${t} <span class="r">${s === 'Ready' ? '<span class="pill ok">Ready</span>' : '<span class="pill">' + s + '</span>'}</span></h2><p class="muted small">${d}</p><button class="btn">${a}</button></section>`).join('')}</div>
      <p class="note">Keys are shown once and can be revoked at any time. Test keys never change your real bookings.</p>`);
  }

  // ---------------------------------------------------------------- 13 team & privileges
  function team() {
    const perms = [['See their own schedule', true, true, true], ['See the team schedule', true, true, false], ['Make and change bookings', true, true, false], ['Update their own booking steps', true, true, true],
      ['Assign bookings to people', true, true, false], ['Customers: see all', true, true, false], ['Services, hours and online settings', true, false, false], ['Integrations & API', true, false, false]];
    const mark = (v) => (v ? '<span class="pill ok">Yes</span>' : '<span class="pill">No</span>');
    return frame('team', `<div class="head"><div><h1>Team & privileges</h1><p>People come from your Riyeser business: added once in Riyeser Central → People, with what they can use</p></div><button class="btn pri">Add a person</button></div>
      <div class="card" style="padding:6px 12px"><table class="t"><thead><tr><th>Bookings access</th><th>Manager</th><th>Reception</th><th>Staff</th></tr></thead><tbody>${perms.map(([p, a, b, c]) => `<tr><td>${p}</td><td>${mark(a)}</td><td>${mark(b)}</td><td>${mark(c)}</td></tr>`).join('')}</tbody></table></div>
      <section class="card"><h2>People</h2><div class="list">${[['Demo Owner', 'Owner', 'Everything'], ...STAFF.map((s) => [s.name, 'Staff', s.job + ' · own bookings'])].map(([n, r, d]) => `<div class="li"><span class="av" style="width:32px;height:32px;font-size:12px">${n.split(' ').map((x) => x[0]).join('')}</span><span class="w"><b>${esc(n)}</b><small>${esc(d)}</small></span><span class="pill bk">${r}</span><button class="btn sm">Change</button></div>`).join('')}</div></section>
      <p class="note">Each person can also have their own changes, and be limited to one location. The server checks every request, not only what the screen shows.</p>`);
  }

  // ---------------------------------------------------------------- 14 reports & settings
  function settings() {
    const full = LIVE.level >= 3; const zones = [...new Set([LIVE.tz, Intl.DateTimeFormat().resolvedOptions().timeZone, 'Australia/Adelaide', 'Australia/Darwin', 'Australia/Sydney', 'Australia/Brisbane', 'Australia/Perth', 'Pacific/Fiji', 'Pacific/Auckland', 'Pacific/Tongatapu', 'Pacific/Apia', 'Pacific/Port_Moresby', 'UTC'])];
    return frame('reports', `<div class="head"><div><h1>Settings</h1><p>${esc(BIZ)}</p></div></div>
      ${LIVE.desktop ? `<section class="card"><h2>Date and time</h2><p class="small muted" style="margin:0">Bookings use this PC's own date and clock (Windows settings).</p></section>` : ''}
      <section class="card" ${LIVE.desktop ? 'hidden' : ''}><h2>Time zone</h2><p class="small muted" style="margin-top:-4px">Every booking time is in this time zone, on every PC and phone.</p>
        ${full ? `<select class="i" style="max-width:320px" aria-label="Time zone" onchange="BK.setTz(this.value)">${zones.map((z) => `<option ${z === LIVE.tz ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select>` : `<b>${esc(LIVE.tz)}</b>`}
        ${LIVE.loc ? '' : `<p class="errbox" style="margin-top:10px">Not saved yet${LIVE.locError ? ` (${esc(LIVE.locError)})` : ''}. Choose it above.</p>`}</section>
      ${full && LIVE.pageGet ? '<section class="card" id="bkpage"><h2>Booking page</h2><p class="small muted">Loading…</p></section>' : ''}
      ${LIVE.desktop ? `<section class="card"><h2>Currency</h2><p style="margin:0"><b>${esc(LIVE.currency)}</b></p><p class="small muted" style="margin-bottom:0">The same as POS and Invoices: it comes from your business's country${LIVE.settingsUrl && full ? `. Change it in <a href="${esc(LIVE.settingsUrl)}">Business settings → Country</a>` : ''}.</p></section>` : ''}
      <section class="card"><h2>Who can use Bookings</h2><p>Your access: <b>${esc(LEVEL_NAME[LIVE.level] || 'None')}</b></p>
        <p class="small muted">${LIVE.desktop ? 'People and what each can do (Full, Add & edit, or View their own jobs) are set in <b>Users &amp; roles</b> in this program, or in <b>Riyeser Central → Control centre → People</b> when this PC is linked.' : 'People and what each can do (Full, Add & edit, or View their own jobs) are set in one place: <b>Riyeser Central → Control centre → People</b>, or <a href="../">Riyeser Link Chat</a> → People.'}</p></section>`);
  }
  const LEVEL_NAME = { 3: 'Full (set up, booking page, everything)', 2: 'Add & edit bookings', 1: 'View their own jobs' };
  // ---------------------------------------------------------------- BK-01 / BK-03 / BK-04 the booking page (Full access)
  // Saved on the server; the page at riyeser.com/book/<address> only takes bookings while it's Live.
  BK.fillPage = async () => {
    const el = document.getElementById('bkpage'); if (!el || !LIVE) return;
    let p; try { p = await LIVE.pageGet(); } catch (e) { el.innerHTML = `<h2>Booking page</h2><p class="errbox">${esc(e.message)}</p>`; return; }
    const STATE = { live: ['ok', 'Live: taking bookings'], unpublished: ['warn', 'Not published: takes no bookings'], draft: ['', 'Draft: not saved yet'] };
    const st = STATE[p.state] || ['', p.state]; const chk = (k, l) => `<label class="chk"><input type="checkbox" id="pg_${k}" ${p[k] ? 'checked' : ''}> ${l}</label>`;
    el.innerHTML = `<div class="row" style="justify-content:space-between"><h2 style="margin:0">Booking page</h2><span class="pill ${st[0]}">${esc(st[1])}</span></div>
      <p class="small muted">Customers book themselves at your own address, with the same free times as the office. No account needed and no payment taken.</p>
      ${p.state === 'live' ? `<div class="share"><div><b class="url">${esc(p.url)}</b><div class="row" style="margin-top:8px"><button class="btn sm" id="pgcopy" onclick="BK.copyLink()">Copy link</button><a class="btn sm" href="${esc(p.url)}" target="_blank" rel="noopener">Open</a><button class="btn sm" onclick="BK.qrDownload()">Download QR</button></div></div><div id="pgqr" class="qr" aria-label="QR code for ${esc(p.url)}"></div></div>` : ''}
      ${p.ready ? '' : `<p class="errbox">${esc(p.not_ready)}</p>`}
      <div class="stack" style="margin-top:12px">
        <label class="f">Address<span class="addr"><span>riyeser.com/book/</span><input class="i" id="pg_slug" maxlength="40" value="${esc(p.slug)}" autocapitalize="off" spellcheck="false"></span></label>
        <label class="f">Welcome text (optional)<input class="i" id="pg_intro" maxlength="300" value="${esc(p.intro || '')}"></label>
        <div class="pair"><label class="f">New bookings<select class="i" id="pg_confirm_mode"><option value="instant" ${p.confirm_mode === 'instant' ? 'selected' : ''}>Confirm straight away</option><option value="request" ${p.confirm_mode === 'request' ? 'selected' : ''}>I'll confirm each one</option></select></label>
          <label class="f">Requests not confirmed are let go after (hours)<input class="i" id="pg_request_hours" type="number" min="1" max="168" value="${p.request_hours}"></label></div>
        <div class="pair"><label class="f">Customers can cancel online up to (hours before)<input class="i" id="pg_cancel_hours" type="number" min="0" max="720" value="${p.cancel_hours}"></label>
          <label class="f">Earliest booking (minutes from now)<input class="i" id="pg_notice_minutes" type="number" min="0" max="10080" value="${p.notice_minutes}"></label></div>
        <div class="pair"><label class="f">How far ahead (days)<input class="i" id="pg_days_ahead" type="number" min="1" max="365" value="${p.days_ahead}"></label>
          <label class="f">Currency<select class="i" id="pg_currency">${['AUD', 'NZD', 'FJD', 'USD'].map((c) => `<option ${c === p.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></label></div>
        ${chk('show_prices', 'Show prices')}${chk('show_staff', 'Let customers choose who')}${chk('show_contact', 'Show our address and phone')}
        <p class="small muted">Which services are on the page: Set up → Services → "Show on the booking page". ${p.online_services} shown now.</p>
        <div class="actions" style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" onclick="BK.savePage(null)">Save</button>
          ${p.state === 'live' ? '<button class="btn danger" onclick="BK.savePage(false)">Unpublish</button>' : `<button class="btn pri" onclick="BK.savePage(true)" ${p.ready ? '' : 'disabled'}>Save and publish</button>`}</div></div>`;
    if (p.state === 'live' && window.qrcode) { const q = window.qrcode(0, 'M'); q.addData(p.url); q.make(); document.getElementById('pgqr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); BK.pageUrl = p.url; }
  };
  BK.savePage = async (publish) => {
    const g = (k) => document.getElementById('pg_' + k); const n = (k) => parseInt(g(k).value, 10);
    const settings = { slug: g('slug').value, intro: g('intro').value, confirm_mode: g('confirm_mode').value, request_hours: n('request_hours'), cancel_hours: n('cancel_hours'),
      notice_minutes: n('notice_minutes'), days_ahead: n('days_ahead'), currency: g('currency').value, show_prices: g('show_prices').checked, show_staff: g('show_staff').checked, show_contact: g('show_contact').checked };
    if (publish !== null) settings.enabled = publish;
    try { await LIVE.pageSave(settings); LIVE.currency = settings.currency; await BK.fillPage(); toast(publish === true ? 'Published. Customers can book now.' : publish === false ? 'Unpublished. The page takes no bookings.' : 'Saved.'); }
    catch (e) { fail(e); }
  };
  BK.copyLink = async () => { const u = BK.pageUrl; try { await navigator.clipboard.writeText(u); toast('Link copied.'); }
    catch { const t = document.createElement('textarea'); t.value = u; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); toast('Link copied.'); } catch { prompt('Copy this link:', u); } t.remove(); } };
  BK.qrDownload = () => { if (!window.qrcode || !BK.pageUrl) return; const q = window.qrcode(0, 'M'); q.addData(BK.pageUrl); q.make();
    const a = document.createElement('a'); a.href = q.createDataURL(10, 16); a.download = 'booking-page-qr.gif'; document.body.appendChild(a); a.click(); a.remove(); };
  function reports() {
    return frame('reports', `<div class="head"><div><h1>Reports & settings</h1><p>How bookings are going (no money: that's in POS and Accounting)</p></div><select class="i" style="width:auto"><option>Last 30 days</option></select></div>
      <div class="grid4">${[['Bookings', '128'], ['Turned up', '92%'], ['No-shows', '3'], ['Booked online', '41%']].map(([l, n]) => `<div class="stat"><span>${l}</span><b>${n}</b></div>`).join('')}</div>
      <div class="grid2e"><section class="card"><h2>Most booked</h2><div class="list">${[['Plumbing call-out', 54], ['Haircut', 38], ['Consultation', 21]].map(([n, c]) => `<div class="li"><span class="w"><b>${n}</b></span><span>${c}</span></div>`).join('')}</div></section>
        <section class="card"><h2>How busy each person is</h2><div class="list">${STAFF.map((s, i) => `<div class="li"><span class="w"><b>${esc(s.name)}</b></span><span>${[78, 64, 71][i]}% booked</span></div>`).join('')}</div></section></div>
      <section class="card"><h2>Settings</h2><div class="list"><div class="li"><span class="w"><b>Time zone</b><small>${LIVE ? `${esc(LIVE.tz)}${LIVE.loc ? '' : ' (not saved yet' + (LIVE.locError ? ': ' + esc(LIVE.locError) : '') + ')'}` : 'Pacific/Fiji'}</small></span>
          ${LIVE && LIVE.level >= 3 ? `<select class="i" style="width:auto" aria-label="Time zone" onchange="BK.setTz(this.value)">${[...new Set([LIVE.tz, Intl.DateTimeFormat().resolvedOptions().timeZone, 'Australia/Adelaide', 'Australia/Sydney', 'Australia/Brisbane', 'Australia/Perth', 'Pacific/Fiji', 'Pacific/Auckland', 'Pacific/Tongatapu', 'Pacific/Apia', 'Pacific/Port_Moresby', 'UTC'])].map((z) => `<option ${z === LIVE.tz ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select>` : '<button class="btn sm">Change</button>'}</div>
        <div class="li"><span class="w"><b>Cancellation and no-show wording</b><small>Shown on your booking page</small></span><button class="btn sm">Edit</button></div>
        <div class="li"><span class="w"><b>Notifications to staff</b><small>New assignment, changes and cancellations: on their phone and by email</small></span><button class="btn sm">Edit</button></div></div>
        <details style="margin-top:8px"><summary class="small" style="cursor:pointer;min-height:44px;display:flex;align-items:center">Advanced</summary><p class="small muted">Booking reference format, how long cancelled bookings are kept, export.</p></details></section>`);
  }

  // ---------------------------------------------------------------- 05 + 06 staff on their phones
  function mobile() {
    const mine = B.filter((b) => b.staff === 's1' && active(b)).sort((a, b) => (a.date + hm(a.start)).localeCompare(b.date + hm(b.start))).slice(0, 5);
    const visit = B.find((b) => b.id === 'BK-00124') || B[0]; const here = B.find((b) => b.id === 'BK-00125') || B[0];
    const ph = (inner, nav = 'Home') => `<div class="phone"><div class="ph-top">${LOGO}</div><div class="ph-body">${inner}</div><nav class="ph-nav">${['Home', 'Calendar', 'More'].map((n) => `<a href="#" class="${n === nav ? 'on' : ''}">${n}</a>`).join('')}</nav></div>`;
    const sched = ph(`<div><h2 style="margin:0;font-size:20px">Monday, 30 November</h2><span class="small muted">John Tui · my schedule</span></div>
      <div class="grid2e" style="gap:10px"><div class="stat"><span>Today</span><b>${mine.length}</b></div><div class="stat"><span>Completed</span><b>1</b></div></div>
      <div class="card" style="padding:4px 12px"><div class="list">${mine.map((b) => `<a class="li" href="#mobile"><span class="t">${hm(b.start)}</span><span class="w"><b>${esc(cust(b.cust).name)}</b><small>${esc(svc(b.svc).name)}</small></span>${pill(b.status)}</a>`).join('')}
        <a class="li" href="#mobile"><span class="t">14:00</span><span class="w"><b>Lee Cafe</b><small>Plumbing call-out</small></span><span class="pill warn">New</span></a></div></div>`);
    const visitPh = ph(`<div><span class="small muted">10:00 – 12:00 · Hot water install</span><h2 style="margin:2px 0 0;font-size:20px">${esc(cust(visit.cust).name)}</h2></div>
      <div class="card"><div class="kv" style="grid-template-columns:84px 1fr"><span>Where</span><span>Denarau Island, Nadi</span><span>Contact</span><span>Facilities manager</span><span>Notes</span><span>Gate code 1234</span></div>
        <div class="row" style="margin-top:12px"><button class="btn grow">Directions</button><button class="btn grow">Call</button></div></div>
      <div class="card"><span class="small muted">Now</span><div style="margin:4px 0 10px">${pill('on_way')}</div><button class="btn pri bigbtn">I've arrived</button>
        <p class="small muted" style="margin:10px 0 0">Next: In progress, then Completed. The office sees each step straight away.</p></div>
      <p class="small muted">No signal? Your steps are kept and sent when you're back online (marked "waiting to send").</p>`);
    const herePh = ph(`<div><span class="small muted">09:00 – 09:45 · Haircut</span><h2 style="margin:2px 0 0;font-size:20px">${esc(cust(here.cust).name)}</h2></div>
      <div class="card"><div class="kv" style="grid-template-columns:84px 1fr"><span>Where</span><span>Suva (here)</span><span>Notes</span><span>First visit</span></div></div>
      <div class="card"><span class="small muted">Now</span><div style="margin:4px 0 10px">${pill('checked_in')}</div><button class="btn pri bigbtn">Start</button>
        <p class="small muted" style="margin:10px 0 0">In-house: no On my way or Arrived steps.</p></div>`, 'Home');
    return frame('mobile', `<div class="head"><div><h1>Staff on their phones</h1><p>The same app and sign-in. Staff see their own schedule first, with big buttons and one next step.</p></div></div>
      <div class="phones"><div>${sched}<p class="caption">My schedule: today's bookings, and new ones assigned to me.</p></div>
        <div>${visitPh}<p class="caption"><b>A call-out</b> (at the customer's address): directions and call, then On my way → Arrived → In progress → Completed.</p></div>
        <div>${herePh}<p class="caption"><b>In-house</b>: Checked in → In progress → Completed. No travel steps.</p></div></div>`);
  }

  // ---------------------------------------------------------------- router
  window.toast = (t) => { const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), Math.max(2600, String(t).length * 70)); };
  // BK-11: anything taken from the address bar is checked against what it should look like before it's used anywhere
  // (so a crafted link can't put script into the page or into a button).
  const ID = /^[A-Za-z0-9_-]{1,64}$/;
  const SHAPES = { d: /^\d{4}-\d{2}-\d{2}$/, at: /^\d{2}:\d{2}$/, mins: /^\d{1,4}$/, v: /^(day|week|month|agenda)$/, f: /^[a-z_]{1,20}$/, t: /^[a-z]{1,20}$/, svc: ID, staff: ID, edit: ID, leave: ID, q: /^[^]{0,80}$/ };
  function safeQuery(qs) { const raw = new URLSearchParams(qs || ''); const out = new URLSearchParams();
    raw.forEach((v, k) => { if (SHAPES[k] && SHAPES[k].test(v)) out.set(k, v); }); return out; }
  function route(keep) {
    const h = location.hash.slice(1) || 'overview'; const [path, qs] = h.split('?'); const q = safeQuery(qs);
    const [page, raw] = path.split('/'); const arg = ID.test(raw || '') ? raw : '';
    // BK-10: signed in, only finished screens can be opened (no demo booking page, integrations, reports or permissions)
    const views = LIVE ? { overview, calendar, bookings, new: newBooking, booking: () => booking(arg), customers, services: setup, reports: settings }
      : { overview, calendar, bookings, new: newBooking, booking: () => booking(arg), customers, services, availability, online, public: publicPage, integrations, team, reports, mobile };
    const view = views[page] || overview;
    document.body.classList.remove('navopen');
    const y = window.scrollY;
    // redrawn in place (keep): the box being typed in keeps the cursor where it was
    const a = document.activeElement; const fid = keep && a && a.id && document.getElementById('root').contains(a) ? a.id : null;
    let sel = null; try { sel = fid && a.selectionStart != null ? [a.selectionStart, a.selectionEnd] : null; } catch { sel = null; }
    document.getElementById('root').innerHTML = view(q);
    state.touched = false;   // a fresh screen: nothing typed on it yet
    if (fid) { const n = document.getElementById(fid); if (n) { n.focus({ preventScroll: true }); if (sel) { try { n.setSelectionRange(sel[0], sel[1]); } catch { /* not a text box */ } } } }
    if (page === 'booking' && arg) BK.fillBilling(arg);
    if (LIVE && page === 'reports') BK.fillPage();
    window.scrollTo(0, keep ? y : 0);
    bar();
  }
  addEventListener('hashchange', () => { state.waiting = false; route(); });
  // ---------------------------------------------------------------- BK-12 refresh and recovery
  // Other PCs' changes arrive while someone is typing: the screen isn't redrawn under them (nothing typed is lost, the
  // cursor and scroll stay); a bar offers "Show changes" instead. Offline, or a refresh that failed: a bar says so,
  // with the time of the last good refresh, and Try again. Saving always asks the server, so nothing is saved twice.
  // Owner, 30 Nov: the bar kept popping up with nothing changed. Now: a refresh that brings nothing new is silent, and
  // "editing" means the person typed or picked something on this screen (boxes the screen filled in itself don't count).
  const state = { waiting: false, offline: !navigator.onLine, failed: null, at: Date.now(), touched: false };
  const rootEl = document.getElementById('root');
  ['input', 'change'].forEach((ev) => rootEl.addEventListener(ev, (e) => { if (e.isTrusted) state.touched = true; }));
  const editing = () => { const a = document.activeElement;
    if (a && rootEl.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && !a.readOnly) return true;
    return state.touched && [...rootEl.querySelectorAll('input, textarea, select')].some((x) => !x.closest('[hidden]')); };
  const snapshot = () => { try { return JSON.stringify([B, CUSTOMERS, RES, SERVICES, DB.leave]); } catch { return String(Math.random()); } };
  const clock = (t) => new Date(t).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
  function bar() {
    let b = document.getElementById('bkbar'); if (!LIVE) return;
    const msg = state.offline ? [`You're offline. Showing bookings as at ${clock(state.at)}. Changes can't be saved until you're back online.`, '']
      : state.failed ? [`Couldn't refresh (${state.failed}). Showing bookings as at ${clock(state.at)}.`, 'Try again']
        : state.waiting ? ['Bookings changed on another screen.', 'Show changes'] : null;
    if (!msg) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('div'); b.id = 'bkbar'; b.className = 'bkbar'; b.setAttribute('role', 'status'); document.body.appendChild(b); }
    b.innerHTML = `<span>${esc(msg[0])}</span>${msg[1] ? `<button class="btn sm" type="button" id="bkbarbtn">${esc(msg[1])}</button>` : ''}`;
    const x = document.getElementById('bkbarbtn'); if (x) x.onclick = () => refresh(true);
  }
  async function refresh(force) {
    if (state.offline) return bar();
    const before = snapshot(); const wasFailed = !!state.failed;
    try { await BK.reload(); state.failed = null; state.at = Date.now(); }
    catch (e) { state.failed = e.message || 'no answer'; return bar(); }
    if (!force && !state.waiting && !wasFailed && snapshot() === before) return bar();   // nothing new: leave the screen alone
    if (!force && editing()) { state.waiting = true; return bar(); }
    state.waiting = false; route(true);
  }
  addEventListener('offline', () => { state.offline = true; bar(); });
  addEventListener('online', () => { state.offline = false; refresh(false); });
  if (LIVE) {
    document.getElementById('root').innerHTML = '<p style="padding:40px">Opening your bookings…</p>';
    const first = () => BK.reload().then(() => { state.at = Date.now(); route(); LIVE.live(() => refresh(false)); })
      .catch((e) => { document.getElementById('root').innerHTML = `<div class="card" style="margin:40px"><p>Riyeser couldn't open your bookings: ${esc(e.message)}</p><p><button class="btn pri" type="button" id="bkretry">Try again</button></p></div>`;
        document.getElementById('bkretry').onclick = () => { document.getElementById('root').innerHTML = '<p style="padding:40px">Opening your bookings…</p>'; first(); }; });
    first();
  } else route();
})();
