/* Riyeser Bookings: the shared calendar on Riyeser's server (team-chat.sql, bk_*), for someone signed in at
   riyeser.com/link. Not signed in, or opened as a demo (?demo, or where the server can't be reached): the same screens
   with made-up data in this browser only (app.js). Every change goes through the server's functions (bk_book,
   bk_reschedule, bk_cancel, bk_set_status, ...), which check who may and whether the time is free; the screens only
   show what the server says. Other PCs' changes arrive live (realtime) and the screen redraws. */
(function () {
  const root = document.getElementById('root');
  const CFG = window.RIYESER_TEAM;
  // app.js with the version stamp the site build gives it (the prefetch link), so an old copy is never used
  const appSrc = (document.querySelector('link[rel=prefetch][href^="app.js"]') || { getAttribute: () => 'app.js' }).getAttribute('href');
  const demo = () => { const s = document.createElement('script'); s.src = appSrc; document.body.appendChild(s); };
  if (/[?&]demo\b/.test(location.search) || !window.supabase || !CFG || !CFG.supabaseUrl) { demo(); return; }
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, storageKey: 'riyeser.team.session' } });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const card = (html) => { root.innerHTML = `<div style="max-width:460px;margin:60px auto;padding:28px;border:1px solid #e3e6ec;border-radius:14px;font:15px/1.55 system-ui,Segoe UI,sans-serif;color:#172033">${html}</div>`; };
  const ok = (r) => { if (r.error) { const e = new Error(r.error.message || 'Riyeser couldn\'t do that. Try again.'); e.code = r.error.hint; throw e; } return r.data; };

  // ---------------------------------------------------------------- time zones: the business's local day and minute
  const parts = (d, tz) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
  const pad = (n) => String(n).padStart(2, '0');
  const local = (iso, tz) => { const p = parts(new Date(iso), tz); return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, min: p.hour * 60 + p.minute }; };
  /** The UTC time of a local day and minute in tz (two passes cover the change to and from daylight saving). */
  function toUtc(ds, min, tz) {
    const [y, m, d] = ds.split('-').map(Number); const want = Date.UTC(y, m - 1, d, 0, min); let t = want;
    for (let i = 0; i < 2; i++) { const p = parts(new Date(t), tz); t += want - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); }
    return new Date(t).toISOString();
  }
  // the server's steps and the screens' (the screens say Completed and Requested)
  const fromServer = (s) => ({ pending: 'requested', booked: 'confirmed', done: 'completed' }[s] || s);
  const toServer = (s) => ({ completed: 'done' }[s] || s);
  // BK-13: the business's currency (from its booking page settings), shown before every amount
  const money = (c, cur) => (c ? `${(cur || (window.BK_LIVE || {}).currency || 'USD') === 'USD' ? 'US$' : (cur || window.BK_LIVE.currency) + ' $'}${(c / 100).toFixed(c % 100 ? 2 : 0)}` : '');
  const initials = (n) => String(n || '?').split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();

  (async function start() {
    let session;
    try { session = ok(await sb.auth.getSession()).session; } catch { session = null; }
    if (!session) {
      card(`<h1 style="font-size:22px;margin:0 0 8px">Riyeser Bookings</h1><p>Sign in with your Riyeser account to open your business's bookings.</p>
        <p><a href="../?next=bookings" style="display:inline-block;background:#b3124d;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600">Sign in</a></p>
        <p style="color:#5d6a82;font-size:14px">Just looking? <a href="?demo">Try the demo</a> with made-up bookings.</p>`);
      return;
    }
    const me = session.user;
    let mem;
    try { mem = ok(await sb.from('members').select('workspace_id, role, display_name, workspaces(name)').eq('user_id', me.id)); } catch (e) { card(`<p>${esc(e.message)}</p>`); return; }
    if (!mem || !mem.length) { card('<h1 style="font-size:22px;margin:0 0 8px">Riyeser Bookings</h1><p>You\'re not in a business yet. Join one with the code you were given at <a href="../">riyeser.com/link</a>.</p>'); return; }
    let pick = ''; try { pick = localStorage.getItem('riyeser.bookings.ws') || ''; } catch { /* private window */ }
    const m = mem.find((x) => x.workspace_id === pick) || mem.find((x) => x.role === 'owner') || mem[0];
    const ws = m.workspace_id;
    const level = ok(await sb.rpc('bk_level', { ws }));
    if (level < 1) { card(`<h1 style="font-size:22px;margin:0 0 8px">Riyeser Bookings</h1><p>Bookings isn't ticked for you in ${esc((m.workspaces || {}).name || 'this business')}. Ask the owner (Riyeser Central → People).</p>`); return; }

    const L = window.BK_LIVE = {
      ws, level, me: { id: me.id, name: m.display_name, role: m.role }, biz: (m.workspaces || {}).name || 'Your business', businesses: mem.map((x) => ({ id: x.workspace_id, name: (x.workspaces || {}).name })),
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', loc: null, members: [], loaded: false, avail: {},
      local, toUtc, fromServer, toServer, money, initials,
    };

    /** Everything the screens show, read again (on start, after each change, and when another PC changes something). */
    L.load = async function load(ctx) {
      const [locs, res, hrs, svcs, needs, exc] = await Promise.all([
        sb.from('bk_locations').select('*').eq('workspace_id', ws).eq('active', true).order('created_at'),
        sb.from('bk_resources').select('*').eq('workspace_id', ws).order('name'),
        sb.from('bk_hours').select('*'), sb.from('bk_services').select('*').eq('workspace_id', ws).order('name'),
        sb.from('bk_service_needs').select('*'), sb.from('bk_exceptions').select('*').eq('workspace_id', ws)]);
      let loc = (ok(locs) || [])[0] || null;
      if (!loc && level >= 3) {     // the first time: the business's location, in this computer's time zone
        try { ok(await sb.rpc('bk_location_save', { ws, l: { name: 'Main', timezone: L.tz } })); } catch (e) { L.locError = e.message; }
        loc = (ok(await sb.from('bk_locations').select('*').eq('workspace_id', ws).order('created_at')) || [])[0] || null;
      }
      L.loc = loc; if (loc) L.tz = loc.timezone;
      try { const inf = ok(await sb.rpc('bk_info', { ws })) || {}; L.currency = inf.currency || 'USD'; L.page = inf; } catch { L.currency = L.currency || 'USD'; }
      const hours = ok(hrs) || [];
      const R = (ok(res) || []).filter((r) => r.active).map((r) => {
        const h = {}; hours.filter((x) => x.resource_id === r.id).forEach((x) => { h[x.weekday] = [Number(x.starts.slice(0, 2)) * 60 + Number(x.starts.slice(3, 5)), x.ends.startsWith('00:00') ? 1440 : Number(x.ends.slice(0, 2)) * 60 + Number(x.ends.slice(3, 5))]; });
        return { id: r.id, name: r.name, short: initials(r.name), job: r.kind === 'staff' ? 'Staff' : ({ room: 'Space', table: 'Table', vehicle: 'Vehicle', equipment: 'Equipment' }[r.kind] || r.kind) + (r.capacity > 1 ? ` · up to ${r.capacity}` : ''),
          room: r.kind !== 'staff', kind: r.kind, capacity: r.capacity, user_id: r.user_id, hours: Object.keys(h).length ? h : null };
      });
      const N = ok(needs) || [];
      const S = (ok(svcs) || []).filter((s) => s.active).map((s) => { const kinds = N.filter((n) => n.service_id === s.id).map((n) => n.kind);
        return { id: s.id, name: s.name, mins: s.minutes, travel: s.travel_minutes, buffer: s.buffer_after, visit: s.at_customer, price: money(s.price_cents), price_cents: s.price_cents,
          who: (kinds.length ? kinds : ['staff']).map((k) => ({ staff: 'staff', room: 'a space', table: 'a table', vehicle: 'a vehicle', equipment: 'equipment' }[k] || k)).join(' and ').replace(/^./, (c) => c.toUpperCase()), kinds: kinds.length ? kinds : ['staff'], capacity: s.max_quantity, online: s.online !== false, product_ref: s.product_ref || '' }; });
      const from = new Date(Date.now() - 45 * 864e5).toISOString(); const to = new Date(Date.now() + 180 * 864e5).toISOString();
      const [bk, al, cu] = await Promise.all([
        sb.from('bk_bookings').select('*').eq('workspace_id', ws).gte('starts_at', from).lte('starts_at', to).order('starts_at').limit(3000),
        sb.from('bk_allocations').select('booking_id, resource_id').eq('workspace_id', ws),
        level >= 2 ? sb.from('bk_customers').select('*').eq('workspace_id', ws).order('name').limit(5000) : Promise.resolve({ data: [] })]);
      const alloc = {}; (ok(al) || []).forEach((a) => { const r = R.find((x) => x.id === a.resource_id); if (!alloc[a.booking_id] || (r && !r.room)) alloc[a.booking_id] = a.resource_id; });
      const B = (ok(bk) || []).map((b) => { const lo = local(b.starts_at, b.timezone || L.tz);
        return { id: b.id, ref: b.ref, date: lo.date, start: lo.min, mins: Math.round((new Date(b.ends_at) - new Date(b.starts_at)) / 60000), svc: b.service_id, cust: b.customer_id,
          staff: alloc[b.id] || null, status: fromServer(b.status), src: { desk: 'Office', phone: 'Phone', web: 'Booking page', api: 'Website', import: 'Moved from the PC' }[b.source] || b.source,
          version: b.version, qty: b.quantity, notes: b.notes || '', where: b.site_address || '', bill: b.bill_state, billedRef: b.billed_ref, lateFee: b.late_fee, reason: b.cancel_reason || '',
          log: [{ at: new Date(b.created_at).getTime(), t: 'Booked' }, ...(b.updated_at !== b.created_at ? [{ at: new Date(b.updated_at).getTime(), t: `Last changed (${fromServer(b.status).replace('_', ' ')})` }] : [])] }; });
      const off = {}; if (level >= 2) {
        const [cx, nx] = await Promise.all(['cancelled', 'no_show'].map((st) => sb.from('bk_bookings').select('customer_id, starts_at, cancel_reason').eq('workspace_id', ws).eq('status', st).order('starts_at', { ascending: false }).limit(5000)));
        [[cx, 'cancelled'], [nx, 'noshow']].forEach(([r, k]) => (ok(r) || []).forEach((x) => { if (!x.customer_id) return; const o = off[x.customer_id] = off[x.customer_id] || { cancelled: 0, noshow: 0, last: null };
          o[k]++; if (!o.last || x.starts_at > o.last.at) o.last = { at: x.starts_at, why: k === 'noshow' ? 'No-show' : (x.cancel_reason || 'Cancelled') }; })); }
      const C = (ok(cu) || []).map((c) => ({ id: c.id, name: c.name, company: c.company || '', email: c.email || '', phone: c.phone || '', address: c.address || '',
        cancelled: (off[c.id] || {}).cancelled || 0, noshow: (off[c.id] || {}).noshow || 0, lastOff: (off[c.id] || {}).last || null }));
      const leave = (ok(exc) || []).filter((x) => x.resource_id).flatMap((x) => { const a = local(x.starts_at, L.tz); const z = local(x.ends_at, L.tz); const out = [];
        for (let d = a.date; d <= z.date; d = ctx.addDays(d, 1)) out.push({ res: x.resource_id, date: d, from: d === a.date ? a.min : 0, to: d === z.date ? z.min : 1440, why: x.note || (x.kind === 'leave' ? 'Leave' : 'Closed') });
        return out; });
      const put = (arr, items) => { arr.length = 0; items.forEach((x) => arr.push(x)); };
      put(ctx.RES, R); put(ctx.STAFF, R.filter((r) => !r.room)); put(ctx.SERVICES, S); put(ctx.B, B); put(ctx.CUSTOMERS, C); put(ctx.DB.leave, leave);
      L.avail = {}; L.loaded = true;
    };
    L.members = ok(await sb.from('members').select('user_id, display_name').eq('workspace_id', ws).order('display_name')) || [];

    // ---------------------------------------------------------------- changes (each one checked by the server)
    L.book = async (f) => {
      const args = { service_id: f.svc, start_at: toUtc(f.date, f.start, L.tz), quantity: f.qty || 1, source: 'desk', notes: f.notes || '', site_address: f.where || '',
        ...(L.loc ? { location_id: L.loc.id } : {}), ...(f.staff ? { resource_id: f.staff } : {}),
        customer: f.cust ? { id: f.cust } : { name: f.name, phone: f.phone || '', email: f.email || '', address: f.where || '', company: f.company || '' } };
      return ok(await sb.rpc('bk_book', { ws, args, idempotency_key: `desk-${me.id.slice(0, 8)}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }));
    };
    L.move = async (id, version, to) => ok(await sb.rpc('bk_reschedule', { booking: id, version, args: { start_at: toUtc(to.date, to.start, L.tz), ...(to.staff ? { resource_id: to.staff } : {}) } }));
    L.cancel = async (id, version, fee, reason) => ok(await sb.rpc('bk_cancel', { booking: id, version, reason: reason || null, late_fee: !!fee }));
    L.status = async (id, st) => ok(await sb.rpc('bk_set_status', { booking: id, status: toServer(st) }));
    L.free = async (svc, ds, mins, pref) => {
      const from = toUtc(ds, 0, L.tz); const to = toUtc(ds, 1440, L.tz);
      const r = ok(await sb.rpc('bk_availability', { ws, service: svc, from_at: from, to_at: to, quantity: 1, resource: pref || null, location: L.loc ? L.loc.id : null, step: 15 }));
      return (r.slots || []).map((x) => ({ t: local(x.start, L.tz).min, r: (x.resources || [])[0] }));
    };
    L.saveService = async (s) => ok(await sb.rpc('bk_service_save', { ws, s }));
    // BK-01 / BK-03 / BK-04: the booking page (Full access)
    L.pageGet = async () => ok(await sb.rpc('bk_page_get', { ws }));
    L.pageSave = async (settings) => ok(await sb.rpc('bk_page_save', { ws, settings }));
    // BK-06 / BK-07: Convert to Sale; BK-05: the customer emails a booking has had
    L.convert = async (id, dest, desc, cents, key) => ok(await sb.rpc('bk_convert', { booking: id, destination: dest, description: desc, amount_cents: cents, idempotency_key: key }));
    L.conversions = async (id) => ok(await sb.rpc('bk_conversions_of', { booking: id })) || [];
    L.conversionCancel = async (cid) => ok(await sb.rpc('bk_conversion_cancel', { conversion: cid }));
    L.emails = async (id) => ok(await sb.rpc('bk_emails_of', { booking: id })) || [];
    L.saveResource = async (r) => ok(await sb.rpc('bk_resource_save', { ws, r }));
    L.saveCustomer = async (c) => ok(await sb.rpc('bk_customer_save', { ws, c }));
    L.explain = async (svc, ds, start, pref) => ok(await sb.rpc('bk_explain', { ws, service: svc, start_at: toUtc(ds, start, L.tz), resource: pref || null, location: L.loc ? L.loc.id : null }));
    L.setTimezone = async (tz) => ok(await sb.rpc('bk_location_save', { ws, l: { ...(L.loc ? { id: L.loc.id } : { name: 'Main' }), timezone: tz } }));
    L.addLeave = async (res, ds, fromMin, toMin, note) => ok(await sb.rpc('bk_exception_add', { ws, resource: res, location: null, kind: 'leave', starts_at: toUtc(ds, fromMin, L.tz), ends_at: toUtc(ds, toMin, L.tz), note }));
    L.switchTo = (id) => { try { localStorage.setItem('riyeser.bookings.ws', id); } catch { /* private window */ } location.reload(); };
    L.signOut = async () => { await sb.auth.signOut(); location.href = '../'; };
    /** Other PCs and phones: redraw when anything in this business changes. */
    L.live = (onChange) => {
      let t = null; const poke = () => { clearTimeout(t); t = setTimeout(onChange, 400); };
      sb.channel(`bk-${ws}`).on('postgres_changes', { event: '*', schema: 'public', table: 'bk_bookings', filter: `workspace_id=eq.${ws}` }, poke)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'bk_allocations', filter: `workspace_id=eq.${ws}` }, poke).subscribe();
      setInterval(onChange, 60000);   // and once a minute anyway (a phone that slept, a lost connection)
    };
    demo();
  })().catch((e) => card(`<h1 style="font-size:22px;margin:0 0 8px">Riyeser Bookings</h1><p>Riyeser couldn't open your bookings: ${esc(e.message)}</p><p><a href="">Try again</a></p>`));
})();
