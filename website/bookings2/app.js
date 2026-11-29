/* Riyeser Bookings 2.0: the layout, for the owner's approval (29 Nov 2026). Made-up demo data only; nothing is saved.
   Follows the owner's guide: one app for owners, reception and staff; bookings never handle money (Open in POS /
   Invoicing passes the customer only); travel steps (On my way, Arrived) only for services at the customer's address. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LOGO = document.getElementById('logo-src').innerHTML;

  // ---------------------------------------------------------------- demo data (made up)
  const BIZ = 'Demo Plumbing & Salon Fiji';
  const STAFF = [{ id: 's1', name: 'John Tui', short: 'JT', job: 'Technician' }, { id: 's2', name: 'Mere Lal', short: 'ML', job: 'Technician' },
    { id: 's3', name: 'Asha Raj', short: 'AR', job: 'Stylist' }];
  const SERVICES = [
    { id: 'v1', name: 'Plumbing call-out', mins: 60, buffer: 15, visit: true, price: 'From $85', who: 'Technicians', capacity: 1, online: true },
    { id: 'v2', name: 'Hot water install', mins: 180, buffer: 30, visit: true, price: 'Quote', who: 'Technicians', capacity: 1, online: false },
    { id: 'v3', name: 'Haircut', mins: 45, buffer: 0, visit: false, price: '$35', who: 'Stylists', capacity: 1, online: true },
    { id: 'v4', name: 'Consultation', mins: 30, buffer: 5, visit: false, price: 'Free', who: 'Anyone', capacity: 1, online: true },
    { id: 'v5', name: 'Training room', mins: 120, buffer: 0, visit: false, price: '', who: 'Meeting room', capacity: 12, online: true }];
  const CUSTOMERS = [
    { id: 'c1', name: 'James Wilson', company: '', email: 'james@example.com', phone: '+679 900 1111', address: '12 Demo Street, Suva', n: 3 },
    { id: 'c2', name: 'Westin Demo Resort', company: 'Westin Demo Resort', email: 'facilities@example.com', phone: '+679 900 2222', address: 'Denarau Island, Nadi', n: 5 },
    { id: 'c3', name: 'Sarah Brown', company: '', email: 'sarah@example.com', phone: '+679 900 3333', address: '', n: 2 },
    { id: 'c4', name: 'Michael Lee', company: 'Lee Cafe', email: 'michael@example.com', phone: '+679 900 4444', address: '4 Harbour Road, Lautoka', n: 1 }];
  const B = [
    { id: 'BK-00121', at: '08:00', mins: 60, svc: 'v1', cust: 'c1', staff: 's1', status: 'completed', src: 'Phone' },
    { id: 'BK-00124', at: '10:00', mins: 120, svc: 'v2', cust: 'c2', staff: 's1', status: 'on_way', src: 'Website' },
    { id: 'BK-00125', at: '09:00', mins: 45, svc: 'v3', cust: 'c3', staff: 's3', status: 'checked_in', src: 'Booking page' },
    { id: 'BK-00126', at: '11:30', mins: 60, svc: 'v1', cust: 'c4', staff: null, status: 'requested', src: 'Booking page' },
    { id: 'BK-00127', at: '14:00', mins: 60, svc: 'v1', cust: 'c1', staff: 's2', status: 'confirmed', src: 'Office' },
    { id: 'BK-00128', at: '13:15', mins: 45, svc: 'v3', cust: 'c1', staff: 's3', status: 'confirmed', src: 'Office' },
    { id: 'BK-00129', at: '15:30', mins: 30, svc: 'v4', cust: 'c4', staff: 's3', status: 'confirmed', src: 'Website' }];
  const BLOCKS = [{ staff: 's2', at: '08:00', mins: 120, why: 'Leave (morning)' }];
  const svc = (id) => SERVICES.find((s) => s.id === id);
  const cust = (id) => CUSTOMERS.find((c) => c.id === id);
  const staff = (id) => STAFF.find((s) => s.id === id);

  // Status flows: at the customer's address (a visit) has the travel steps; everything else is checked in.
  const FLOW_VISIT = [['confirmed', 'Confirmed'], ['acknowledged', 'Acknowledged'], ['on_way', 'On my way'], ['arrived', 'Arrived'], ['in_progress', 'In progress'], ['completed', 'Completed']];
  const FLOW_HERE = [['confirmed', 'Confirmed'], ['checked_in', 'Checked in'], ['in_progress', 'In progress'], ['completed', 'Completed']];
  const LABEL = { requested: 'Requested', confirmed: 'Confirmed', acknowledged: 'Acknowledged', on_way: 'On my way', arrived: 'Arrived', checked_in: 'Checked in',
    in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled', no_show: 'No-show' };
  const TONE = { requested: 'warn', confirmed: 'bk', acknowledged: 'info', on_way: 'info', arrived: 'info', checked_in: 'info', in_progress: 'info', completed: 'ok', cancelled: 'bad', no_show: 'bad' };
  const flow = (b) => (svc(b.svc).visit ? FLOW_VISIT : FLOW_HERE);
  const pill = (st) => `<span class="pill ${TONE[st] || ''}">${esc(LABEL[st] || st)}</span>`;
  const end = (at, mins) => { const [h, m] = at.split(':').map(Number); const t = h * 60 + m + mins; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  const tags = (s) => (s.visit ? '<span class="tag visit">Visit · at the customer\'s address</span>' : '<span class="tag">At your premises</span>');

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
        <nav class="nav">${NAV.map(([id, label, i]) => `<a href="#${id}" class="${page === id ? 'on' : ''}">${ic(i)}<span>${label}</span>${id === 'bookings' ? '<span class="badge">2</span>' : ''}</a>`).join('')}</nav>
        <div class="foot">Signed in as <b>Demo Owner</b><br>Owner · all locations</div></aside>
      <div class="main"><header class="top"><span class="crumb">${esc(BIZ)} / <b>Bookings</b></span>
        <label class="search">${ic('search')}<input placeholder="Search bookings, customers or reference" aria-label="Search"></label><span class="grow"></span>
        <button class="iconbtn" aria-label="Notifications: 2 new">${ic('bell', 20)}<i class="dot"></i></button><span class="av" title="Demo Owner">DO</span></header>
        <main class="content">${body}</main></div></div>`;
  }

  // ---------------------------------------------------------------- 01 overview
  function overview() {
    const todays = [...B].sort((a, b) => a.at.localeCompare(b.at));
    const needs = B.filter((b) => b.status === 'requested' || !b.staff);
    return frame('overview', `<div class="head"><div><h1>Today at a glance</h1><p>Monday 30 November · ${esc(BIZ)}</p></div>
        <div class="row"><a class="btn" href="#calendar">Open the calendar</a><a class="btn pri" href="#new">+ New booking</a></div></div>
      <div class="grid4">${[['Bookings today', B.length, 'all', 'across 3 staff'], ['Upcoming', B.filter((b) => ['confirmed', 'requested'].includes(b.status)).length, 'upcoming', 'still to start'],
        ['Checked in or on site', B.filter((b) => ['checked_in', 'on_way', 'arrived', 'in_progress'].includes(b.status)).length, 'active', 'right now'],
        ['Unassigned', B.filter((b) => !b.staff).length, 'unassigned', 'need a person']].map(([l, n, f, s]) => `<a class="stat" href="#bookings?f=${f}"><span>${l}</span><b>${n}</b><small>${s}</small></a>`).join('')}</div>
      <div class="grid2"><section class="card"><h2>Needs you <span class="pill warn">${needs.length}</span></h2><div class="list">
          ${needs.map((b) => `<a class="li" href="#booking/${b.id}"><span class="t">${b.at}</span><span class="w"><b>${esc(cust(b.cust).name)}</b><small>${esc(svc(b.svc).name)} · ${b.status === 'requested' ? 'online request: confirm or decline' : 'no one assigned'}</small></span>${pill(b.status)}</a>`).join('')}</div></section>
        <section class="card"><h2>Today</h2><div class="list">
          ${todays.map((b) => `<a class="li" href="#booking/${b.id}"><span class="t">${b.at}</span><span class="w"><b>${esc(cust(b.cust).name)}</b><small>${esc(svc(b.svc).name)} · ${b.staff ? esc(staff(b.staff).name) : 'Unassigned'}</small></span>${pill(b.status)}</a>`).join('')}</div></section></div>`);
  }

  // ---------------------------------------------------------------- 02 calendar (team schedule, day view)
  function calendar(q) {
    const view = q.get('v') || 'day'; const startH = 7; const endH = 18; const slotsPer = 4; // 15-minute rows; times are any minute
    const cols = [...STAFF.map((s) => ({ id: s.id, name: s.name, sub: s.job, short: s.short })), { id: null, name: 'Unassigned', sub: 'requests and open jobs', short: '?' }];
    const top = (at) => { const [h, m] = at.split(':').map(Number); return ((h - startH) * 60 + m) * 72 / 60; };
    const hours = []; for (let h = startH; h < endH; h++) hours.push(h);
    const body = view !== 'day' ? `<div class="card"><p class="muted">The ${view} view shows the same bookings ${view === 'week' ? 'across seven days, one column a day' : view === 'month' ? 'as a month at a glance, with a count on each day' : 'as a simple list by date and time'}. (Drawn in the next round.)</p></div>`
      : `<div class="cal"><div class="calgrid" style="grid-template-columns:64px repeat(${cols.length}, minmax(170px, 1fr))">
        <div class="calh" style="border-right:1px solid var(--line)"></div>${cols.map((c) => `<div class="calh"><span class="av">${esc(c.short)}</span><span>${esc(c.name)}<br><small>${esc(c.sub)}</small></span></div>`).join('')}
        <div class="timecol">${hours.map((h) => `<div class="tl">${String(h).padStart(2, '0')}:00</div>`).join('')}</div>
        ${cols.map((c) => `<div class="col">${hours.map((h) => [0, 30].map((m) => `<a class="slot" href="#new?staff=${c.id || ''}&at=${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}" aria-label="New booking at ${h}:${String(m).padStart(2, '0')} with ${esc(c.name)}"></a>`).join('')).join('')}
          ${BLOCKS.filter((x) => x.staff === c.id).map((x) => `<div class="ev block" style="top:${top(x.at)}px;height:${x.mins * 72 / 60 - 4}px"><b>${esc(x.why)}</b><small>${x.at}–${end(x.at, x.mins)}</small></div>`).join('')}
          ${B.filter((b) => b.staff === c.id).map((b) => { const s = svc(b.svc); const t = TONE[b.status]; return `<a class="ev ${t === 'bk' ? '' : t === 'bad' ? 'grey' : t}" href="#booking/${b.id}" style="top:${top(b.at)}px;height:${b.mins * 72 / 60 - 4}px"><b>${b.at} ${esc(cust(b.cust).name)}</b><small>${esc(s.name)}${s.visit ? ' · visit' : ''} · ${esc(LABEL[b.status])}</small></a>`; }).join('')}
          ${c.id === null ? '' : ''}<div class="nowline" style="top:${top('10:40')}px" aria-hidden="true"></div></div>`).join('')}
      </div></div>`;
    return frame('calendar', `<div class="head"><div><h1>Team schedule</h1><p>Monday 30 November · click an empty time to book it; drag a booking to move it (checked by the server first)</p></div>
        <div class="row"><div class="seg" role="group" aria-label="Whose schedule"><button class="on">Team</button><button>My schedule</button></div>
        <div class="seg" role="group" aria-label="View">${['day', 'week', 'month', 'agenda'].map((v) => `<button class="${v === view ? 'on' : ''}" onclick="location.hash='calendar?v=${v}'">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div>
        <button class="btn sm">‹</button><button class="btn sm">Today</button><button class="btn sm">›</button></div></div>
      <div class="row"><select class="i" style="width:auto" aria-label="Location"><option>All locations</option><option>Suva</option><option>Nadi</option></select>
        <select class="i" style="width:auto" aria-label="Service"><option>All services</option>${SERVICES.map((s) => `<option>${esc(s.name)}</option>`).join('')}</select>
        <select class="i" style="width:auto" aria-label="Status"><option>All statuses</option>${Object.values(LABEL).map((l) => `<option>${l}</option>`).join('')}</select>
        <span class="grow"></span><span class="small muted">Hatched: not working (leave, closed)</span></div>${body}`);
  }

  // ---------------------------------------------------------------- bookings list
  function bookings(q) {
    const f = q.get('f') || 'all';
    const rows = B.filter((b) => f === 'all' || (f === 'unassigned' && !b.staff) || (f === 'upcoming' && ['confirmed', 'requested'].includes(b.status)) || (f === 'active' && ['checked_in', 'on_way', 'arrived', 'in_progress'].includes(b.status)));
    return frame('bookings', `<div class="head"><div><h1>Bookings</h1><p>Every booking, from the office, staff, your booking page and website</p></div><a class="btn pri" href="#new">+ New booking</a></div>
      <div class="tabs">${[['all', 'All today'], ['upcoming', 'Upcoming'], ['active', 'In progress'], ['unassigned', 'Unassigned'], ['requested', 'Requests (2)']].map(([k, l]) => `<a href="#bookings?f=${k}" class="${k === f ? 'on' : ''}">${l}</a>`).join('')}</div>
      <div class="card" style="padding:6px 12px"><table class="t"><thead><tr><th>Reference</th><th>When</th><th>Customer</th><th>Service</th><th>Assigned to</th><th>Source</th><th>Status</th></tr></thead><tbody>
        ${rows.map((b) => `<tr class="click" onclick="location.hash='booking/${b.id}'"><td><b>${b.id}</b></td><td>30 Nov · ${b.at}–${end(b.at, b.mins)}</td><td>${esc(cust(b.cust).name)}</td><td>${esc(svc(b.svc).name)}${svc(b.svc).visit ? ' <span class="tag visit">Visit</span>' : ''}</td><td>${b.staff ? esc(staff(b.staff).name) : '<span class="pill warn">Unassigned</span>'}</td><td class="muted">${esc(b.src)}</td><td>${pill(b.status)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No bookings here.</td></tr>'}
      </tbody></table></div>`);
  }

  // ---------------------------------------------------------------- 03 new booking
  function newBooking(q) {
    const sid = q.get('svc') || 'v1'; const s = svc(sid); const at = q.get('at') || '09:00';
    const times = ['08:00', '09:00', '09:45', '10:30', '11:15', '12:00', '13:30', '14:15', '15:00', '16:00'];
    const full = ['10:30', '12:00'];
    return frame('calendar', `<div class="head"><div><h1>New booking</h1><p>Only times that really are free are shown: staff, rooms and equipment are all checked.</p></div><a class="btn ghost" href="#calendar">Cancel</a></div>
      <div class="grid2"><section class="card"><div class="fields">
          <label class="f wide">Service<select class="i" onchange="location.hash='new?svc='+this.value">${SERVICES.map((x) => `<option value="${x.id}" ${x.id === sid ? 'selected' : ''}>${esc(x.name)} · ${x.mins} min${x.visit ? ' · visit' : ''}</option>`).join('')}</select>
            <small>${tags(s)} ${s.buffer ? `· ${s.buffer} min kept free after it${s.visit ? ' for travel' : ''}` : ''}</small></label>
          <label class="f">Date<input class="i" type="date" value="2026-11-30"></label>
          <label class="f">How long<span class="row"><input class="i" type="number" min="5" step="1" value="${s.mins}" style="width:110px"> <span class="muted">minutes</span></span><small>Any length, to the minute</small></label>
          <label class="f">${s.capacity > 1 ? 'How many people' : 'Who'}${s.capacity > 1 ? `<input class="i" type="number" min="1" max="${s.capacity}" value="1">` : `<select class="i"><option>Anyone available (Riyeser picks)</option>${STAFF.filter((x) => (s.visit ? x.job === 'Technician' : true)).map((x) => `<option ${q.get('staff') === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`}</label>
          <label class="f">Location<select class="i"><option>Suva</option><option>Nadi</option></select></label>
          <div class="f wide"><b>Time</b><div class="times" role="listbox" aria-label="Free times">${times.map((t) => full.includes(t) ? `<button class="time full" disabled aria-disabled="true">${t}<small>Full</small></button>` : `<button class="time ${t === at ? 'on' : ''}" role="option" aria-selected="${t === at}">${t}<small>to ${end(t, s.mins)}</small></button>`).join('')}</div>
            <span class="row small"><span class="muted">Or type any time:</span><input class="i" type="time" step="60" value="${at}" style="width:130px"><span class="muted">(checked when you confirm)</span></span></div>
          <label class="f wide">Customer<span class="row"><input class="i grow" placeholder="Search by name, phone or email" value="${q.get('svc') ? '' : 'James Wilson'}"><button class="btn">+ New customer</button></span>
            <small>Uses your customer list, shared with POS and Invoicing. A possible duplicate is shown before a new one is added.</small></label>
          ${s.visit ? '<label class="f wide">Where<input class="i" value="12 Demo Street, Suva"><small>The customer\'s address. Staff get directions to it.</small></label>' : ''}
          <label class="f wide">Notes for staff<textarea class="i" placeholder="e.g. Gate code 1234, dog in the yard"></textarea></label>
          <label class="check wide"><input type="checkbox" checked><span><b>Send the customer a confirmation</b><small>Email with the details and Add to calendar (Google, Apple, Outlook)</small></span></label>
        </div>
        <div class="row" style="margin-top:14px"><span class="grow"></span><a class="btn" href="#calendar">Cancel</a><button class="btn pri" onclick="this.disabled=true;this.textContent='Booking…';setTimeout(()=>location.hash='booking/BK-00127',600)">Confirm booking</button></div></section>
        <aside class="card"><h2>Summary</h2><div class="kv"><span>Service</span><b>${esc(s.name)}</b><span>When</span><b>Mon 30 Nov, ${at}–${end(at, s.mins)}</b><span>Where</span><b>${s.visit ? '12 Demo Street, Suva' : 'Suva (your premises)'}</b><span>With</span><b>Anyone available</b><span>Customer</span><b>James Wilson</b><span>Price guide</span><b>${esc(s.price || '—')}</b></div>
          <p class="note" style="margin-top:14px">Bookings doesn't take payment. After the work, staff can open POS or Invoicing with this customer already chosen, and add what to charge there.</p></aside></div>`);
  }

  // ---------------------------------------------------------------- 04 booking details
  function booking(id) {
    const b = B.find((x) => x.id === id) || B[1]; const s = svc(b.svc); const c = cust(b.cust); const fl = flow(b);
    const idx = fl.findIndex(([k]) => k === b.status); const next = idx >= 0 && idx < fl.length - 1 ? fl[idx + 1] : null;
    return frame('bookings', `<div class="head"><div><p class="small"><a href="#bookings">‹ Bookings</a></p><h1>${b.id} · ${esc(c.name)}</h1><p>${esc(s.name)} · Mon 30 Nov, ${b.at}–${end(b.at, b.mins)} · ${tags(s)}</p></div>
        <div class="row">${pill(b.status)}</div></div>
      <div class="card"><div class="steps" aria-label="Progress">${b.status === 'requested' ? '<span class="step now"><i>1</i>Requested online: confirm or decline</span>' : fl.map(([k, l], i) => `<span class="step ${i < idx ? 'done' : i === idx ? 'now' : ''}"><i>${i < idx ? '✓' : i + 1}</i>${l}</span>`).join('')}</div>
        <div class="row" style="margin-top:14px">${b.status === 'requested' ? '<button class="btn pri">Confirm booking</button><button class="btn">Decline</button>' : next ? `<button class="btn pri">${s.visit && next[0] === 'on_way' ? 'Mark: on my way' : next[1] === 'Completed' ? 'Complete' : 'Mark: ' + next[1].toLowerCase()}</button>` : ''}
          <a class="btn" href="#new?svc=${s.id}">Reschedule</a><button class="btn">Edit</button><button class="btn">Assign</button><span class="grow"></span><button class="btn danger">Cancel booking</button><button class="btn ghost danger" title="Only for a booking made by mistake: it is removed, with a record in the history">Delete</button></div></div>
      <div class="grid2"><section class="card"><h2>Details</h2><div class="kv">
          <span>Customer</span><b>${esc(c.name)}${c.company && c.company !== c.name ? ' · ' + esc(c.company) : ''}</b><span>Contact</span><span>${esc(c.phone)} · <a href="mailto:${esc(c.email)}">${esc(c.email)}</a></span>
          ${s.visit ? `<span>Address</span><span>${esc(c.address || '—')} · <a href="#">Directions</a></span>` : '<span>Where</span><span>Suva (your premises)</span>'}
          <span>Service</span><span>${esc(s.name)} · ${b.mins} min${s.buffer ? ` + ${s.buffer} min ${s.visit ? 'travel' : 'buffer'}` : ''}</span><span>Assigned to</span><span>${b.staff ? esc(staff(b.staff).name) : '<span class="pill warn">No one yet</span>'}</span>
          <span>Booked by</span><span>${esc(b.src)} · 28 Nov 2026, 4:12 pm</span><span>Notes</span><span>Gate code 1234. Ask for the facilities manager.</span><span>Confirmation</span><span>Emailed with Add to calendar · reminder goes the day before</span></div></section>
        <aside class="card"><h2>Charge the customer</h2><p class="small muted" style="margin-top:-4px">Bookings never takes payment. These open with <b>${esc(c.name)}</b> chosen and nothing else: you add what to charge.</p>
          <div class="row"><button class="btn" onclick="toast('Riyeser POS opens a new sale for ${esc(c.name)}. No items added.')">Open in POS</button><button class="btn" onclick="toast('Riyeser Invoicing opens a new invoice for ${esc(c.name)}. No items added.')">Open in Invoicing</button></div>
          <p class="small muted">Shown only when your business has POS or Invoicing and you can use them. A booking can be completed without being paid.</p>
          <h2 style="margin-top:18px">History</h2><div class="hist">
            <div><time>28 Nov 4:12 pm</time><span>Booked on your website</span></div><div><time>28 Nov 4:12 pm</time><span>Confirmation emailed</span></div>
            <div><time>29 Nov 9:03 am</time><span>Assigned to John Tui by Demo Owner</span></div><div><time>30 Nov 9:41 am</time><span>John: ${s.visit ? 'on my way' : 'checked in'}</span></div></div></aside></div>`);
  }

  // ---------------------------------------------------------------- 07 customers
  function customers() {
    return frame('customers', `<div class="head"><div><h1>Customers</h1><p>One customer list, shared with POS, Invoicing and Accounting</p></div><button class="btn pri">+ Add customer</button></div>
      <div class="row"><label class="search" style="max-width:420px">${ic('search')}<input placeholder="Search by name, phone or email" aria-label="Search customers"></label><span class="grow"></span><span class="small muted">Possible duplicates: 1 to review</span></div>
      <div class="card" style="padding:6px 12px"><table class="t"><thead><tr><th>Name</th><th>Company</th><th>Phone</th><th>Email</th><th>Bookings</th></tr></thead><tbody>
        ${CUSTOMERS.map((c) => `<tr class="click"><td><b>${esc(c.name)}</b></td><td>${esc(c.company)}</td><td>${esc(c.phone)}</td><td>${esc(c.email)}</td><td>${c.n}</td></tr>`).join('')}</tbody></table></div>
      <p class="note">Technicians see only the customers on their own bookings. Merging two customers is always checked by a person first.</p>`);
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
            <label class="choice ${s.visit ? '' : 'on'}"><input type="radio" name="where" ${s.visit ? '' : 'checked'}><span><b>At your premises</b><br><small class="muted">The customer comes to you. Steps: Confirmed → Checked in → In progress → Completed.</small></span></label>
            <label class="choice ${s.visit ? 'on' : ''}"><input type="radio" name="where" ${s.visit ? 'checked' : ''}><span><b>At the customer's address (a visit)</b><br><small class="muted">For trades and call-outs. Staff also get On my way and Arrived, the address and directions.</small></span></label></div>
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
  function reports() {
    return frame('reports', `<div class="head"><div><h1>Reports & settings</h1><p>How bookings are going (no money: that's in POS and Accounting)</p></div><select class="i" style="width:auto"><option>Last 30 days</option></select></div>
      <div class="grid4">${[['Bookings', '128'], ['Turned up', '92%'], ['No-shows', '3'], ['Booked online', '41%']].map(([l, n]) => `<div class="stat"><span>${l}</span><b>${n}</b></div>`).join('')}</div>
      <div class="grid2e"><section class="card"><h2>Most booked</h2><div class="list">${[['Plumbing call-out', 54], ['Haircut', 38], ['Consultation', 21]].map(([n, c]) => `<div class="li"><span class="w"><b>${n}</b></span><span>${c}</span></div>`).join('')}</div></section>
        <section class="card"><h2>How busy each person is</h2><div class="list">${STAFF.map((s, i) => `<div class="li"><span class="w"><b>${esc(s.name)}</b></span><span>${[78, 64, 71][i]}% booked</span></div>`).join('')}</div></section></div>
      <section class="card"><h2>Settings</h2><div class="list"><div class="li"><span class="w"><b>Time zone</b><small>Pacific/Fiji</small></span><button class="btn sm">Change</button></div>
        <div class="li"><span class="w"><b>Cancellation and no-show wording</b><small>Shown on your booking page</small></span><button class="btn sm">Edit</button></div>
        <div class="li"><span class="w"><b>Notifications to staff</b><small>New assignment, changes and cancellations: on their phone and by email</small></span><button class="btn sm">Edit</button></div></div>
        <details style="margin-top:8px"><summary class="small" style="cursor:pointer;min-height:44px;display:flex;align-items:center">Advanced</summary><p class="small muted">Booking reference format, how long cancelled bookings are kept, export.</p></details></section>`);
  }

  // ---------------------------------------------------------------- 05 + 06 staff on their phones
  function mobile() {
    const mine = B.filter((b) => b.staff === 's1');
    const visit = B.find((b) => b.id === 'BK-00124'); const here = B.find((b) => b.id === 'BK-00125');
    const ph = (inner, nav = 'Home') => `<div class="phone"><div class="ph-top">${LOGO}</div><div class="ph-body">${inner}</div><nav class="ph-nav">${['Home', 'Calendar', 'More'].map((n) => `<a href="#" class="${n === nav ? 'on' : ''}">${n}</a>`).join('')}</nav></div>`;
    const sched = ph(`<div><h2 style="margin:0;font-size:20px">Monday, 30 November</h2><span class="small muted">John Tui · my schedule</span></div>
      <div class="grid2e" style="gap:10px"><div class="stat"><span>Today</span><b>${mine.length}</b></div><div class="stat"><span>Completed</span><b>1</b></div></div>
      <div class="card" style="padding:4px 12px"><div class="list">${mine.map((b) => `<a class="li" href="#mobile"><span class="t">${b.at}</span><span class="w"><b>${esc(cust(b.cust).name)}</b><small>${esc(svc(b.svc).name)}</small></span>${pill(b.status)}</a>`).join('')}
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
        <p class="small muted" style="margin:10px 0 0">At your premises: no On my way or Arrived steps.</p></div>`, 'Home');
    return frame('mobile', `<div class="head"><div><h1>Staff on their phones</h1><p>The same app and sign-in. Staff see their own schedule first, with big buttons and one next step.</p></div></div>
      <div class="phones"><div>${sched}<p class="caption">My schedule: today's bookings, and new ones assigned to me.</p></div>
        <div>${visitPh}<p class="caption"><b>A visit</b> (at the customer's address): directions and call, then On my way → Arrived → In progress → Completed.</p></div>
        <div>${herePh}<p class="caption"><b>At your premises</b>: Checked in → In progress → Completed. No travel steps.</p></div></div>`);
  }

  // ---------------------------------------------------------------- router
  window.toast = (t) => { const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); };
  function route() {
    const h = location.hash.slice(1) || 'overview'; const [path, qs] = h.split('?'); const q = new URLSearchParams(qs || '');
    const [page, arg] = path.split('/');
    const view = { overview, calendar, bookings, new: newBooking, booking: () => booking(arg), customers, services, availability, online, public: publicPage, integrations, team, reports, mobile }[page] || overview;
    document.getElementById('root').innerHTML = view(q);
    window.scrollTo(0, 0);
  }
  addEventListener('hashchange', route); route();
})();
