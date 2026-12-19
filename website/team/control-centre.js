// Riyeser Control centre (phase 1): one layout for the business's owner and admins, in Riyeser Central and on
// riyeser.com/account (website/team). The Windows copy in Riyeser Central was deleted with Central (owner, 9 Dec 2026).
//
// It only draws. Each host (central.js, team.js) gives it a plain "model" of what it could read just now and handles
// the actions; nothing here talks to a server. Parts of the model that are null couldn't be read (no internet, or
// this PC isn't linked): the section says so plainly instead of showing empty or made-up numbers.
//
// Honesty rule: anything that isn't real yet is either left out or carries a small "Planned" pill and has no controls.
// Roles are labels in this phase: the person page says so and shows no privilege ticks.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.RiyeserCC = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;
  const listWords = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

  // ---------------------------------------------------------------- the menu
  // tabs: [id, label, planned?, fullOnly?]. need: 'online' = read from Riyeser online; 'pc' = this PC (Central only).
  // Owner, 9 Dec 2026: no programs while Riyeser is rebuilt. Applications, Billing and Shops (the till's takings and stock)
  // are hidden; the code stays (billing and POS shops come back with the rebuilt products). Nothing sets
  // __RIYESER_APPS_ON on the live site.
  const APPS_ON = globalThis.__RIYESER_APPS_ON === true;
  const APP_SECTIONS = ['applications', 'billing', 'shops'];
  // Shops shows by itself once the business has a shop online (owner, 11 Dec 2026: "make them visible if online"): a
  // POS business that turned on online reports sees its takings even while the other apps stay hidden.
  // ...and for a business with POS on trial or paid, so its owner finds where to turn online reports on (11 Dec 2026)
  const shopsOn = (ctx) => APPS_ON || !!(ctx && (ctx.shops || ctx.pos));
  const SECTIONS = [
    { id: 'overview', label: 'Overview', icon: 'home', tabs: [] },
    // multi-shop step A (owner, 4 Dec 2026): every shop's takings, reports, stock and PCs, view only
    { id: 'shops', label: 'Shops', icon: 'store', need: 'online', biz: true, tabs: [['today', 'Today'], ['reports', 'Reports'], ['stock', 'Stock'], ['staff', 'Till staff'], ['changes', 'Changes'], ['pcs', 'Shops & PCs'], ['sync', 'Sync'], ['requests', 'Requests']] },
    { id: 'people', label: 'People', icon: 'users', need: 'online', biz: true,
      tabs: [['everyone', 'Everyone'], ['licences', 'Users & licences'], ['codes', 'Invitations & codes'], ['requests', 'Join requests'], ['access', 'Access'], ['groups', 'Groups', true, true]] },
    { id: 'applications', label: 'Applications', icon: 'grid', tabs: [['plan', 'Your plan'], ['thispc', 'On this PC', false, false, 'pc']] },
    { id: 'devices', label: 'Devices', icon: 'pc', tabs: [['pcs', 'PCs', false, false, 'biz'], ['updates', 'Updates'], ['backups', 'Backups'], ['rules', 'Organisation rules', true, true]] },
    { id: 'security', label: 'Security', icon: 'shield', biz: true, tabs: [['overview', 'Overview'], ['signin', 'Log-in rules'], ['audit', 'Audit log']] },
    { id: 'monitoring', label: 'Monitoring', icon: 'pulse', tabs: [] },
    { id: 'billing', label: 'Billing', icon: 'card', need: 'online', biz: true, ownerOnly: true, tabs: [] },
    { id: 'settings', label: 'Settings', icon: 'sliders',
      tabs: [['organisation', 'Organisation', false, false, 'biz'], ['branches', 'Branches & relay', false, false, 'biz'], ['online', 'Online connections', false, false, 'biz'],
        ['thispc', 'This PC', false, false, 'pc']] },
  ];
  const sectionOf = (id) => SECTIONS.find((s) => s.id === id) || SECTIONS[0];

  // Everything the old 🔒 Admin pop-up did, and where it is now. `has` is text the new place must show (a test checks).
  const OLD_ADMIN_MAP = [
    { old: 'overview', label: 'Overview', to: ['overview', ''], what: 'Needs attention, this PC, business, logged in, updates, last backup' },
    { old: 'pcs', label: 'PCs & licences', to: ['devices', 'pcs'], also: [['applications', 'plan']], what: 'Your plan, Plan details / Licence, Check now, the PCs linked to the business' },
    { old: 'people', label: 'People & access', to: ['people', 'everyone'], what: 'Company ID with Copy, people and their roles, join requests waiting' },
    { old: 'updates', label: 'Updates', to: ['devices', 'updates'], what: 'When updates install, work hours, each program\'s version, Check now, Updates channel, Update all' },
    { old: 'online', label: 'Online connections', to: ['settings', 'online'], what: 'Status, Sync now, which PC brings in website orders, Connect your website, Activity' },
    { old: 'branches', label: 'Branches & relay', to: ['settings', 'branches'], also: [['communications', 'overview']], what: 'Branches, calls between sites (relay), office PCs; in Riyeser Central all of it is in Communications › Sites & relay' },
    { old: 'backups', label: 'Backups', to: ['devices', 'backups'], what: 'Back up everything, Restore everything from a backup, Open the backups folder, latest backups' },
    { old: 'help', label: 'Get help & diagnostics', to: ['monitoring', ''], what: 'Report an issue, Get help, Your help requests, Help pages' },
    { old: 'demo', label: 'Demo mode', to: ['settings', 'thispc'], what: 'Try demo mode / Leave demo mode' },
    { old: 'fresh', label: 'Fresh start', to: ['settings', 'thispc'], what: 'Start fresh, Bring back a fresh start' },
    { old: 'advanced', label: 'Advanced', to: ['settings', 'thispc'], what: 'Central\'s version, show Getting started again, Locate a program, Lock now' },
  ];
  /** An old Admin section id (or a new "sec" / "sec:tab") -> [sec, tab]. */
  function resolve(target) {
    const t = String(target || 'overview');
    const old = OLD_ADMIN_MAP.find((m) => m.old === t);
    if (old && !SECTIONS.some((s) => s.id === t)) return old.to.slice();
    if (old && t === 'overview') return ['overview', ''];
    const [sec, tab] = t.split(':');
    return SECTIONS.some((s) => s.id === sec) ? [sec, tab || ''] : ['overview', ''];
  }

  // What is not real yet (phase 2 and later). Shown with a "Planned" pill and no controls, or left out.
  const PLANNED = [
    { id: 'groups', where: 'People', label: 'Groups and departments', phase: 2 },
    { id: 'privileges', where: 'People', label: 'Privileges inside each program', phase: 3 },
    { id: 'access-requests', where: 'People', label: 'Access requests with a second approver', phase: 3 },
    { id: 'everyone-two-step', where: 'Security', label: 'Everyone (not only owners and admins) must use two-step log-in, from a date you choose', phase: 2 },
    { id: 'assign-programs', where: 'Applications', label: 'Give a program to a person or group; install by rule', phase: 2 },
    { id: 'org-rules', where: 'Devices', label: 'Organisation rules for updates and backups, with per-PC exceptions', phase: 2 },
    { id: 'pc-backup-status', where: 'Devices', label: 'Backup status of every PC', phase: 2 },
    { id: 'bulk', where: 'Devices and People', label: 'Bulk actions on several PCs or people', phase: 2 },
    { id: 'lock-pc', where: 'Devices', label: 'Lock a lost PC', phase: 2 },
    { id: 'comms-write', where: 'Communications', label: 'Changing extensions and ring groups from here', phase: 4 },
    { id: 'queues', where: 'Communications', label: 'Queues, phone numbers and voicemail', phase: 5 },
    { id: 'business-checks', where: 'Monitoring', label: 'Checks across every PC, and standing consent for diagnostics', phase: 2 },
    { id: 'weekly', where: 'Overview', label: 'Weekly one-line summary by email', phase: 2 },
    { id: 'program-defaults', where: 'Settings', label: 'Program defaults pushed to every PC', phase: 5 },
  ];
  const planned = (text = 'Planned') => `<span class="cc-pln">${esc(text)}</span>`;

  /**
   * Simple or Full, chosen automatically: Simple for one branch (or none) and up to 5 PCs; Full for anything bigger.
   * pref 'simple' | 'full' forces one (kept for callers; the Settings -> View choice was removed, owner 7 Dec 2026:
   * the Control centre always chooses for you).
   */
  function viewMode({ branches = 0, pcs = 0, pref = '' } = {}) {
    if (pref === 'simple' || pref === 'full') return pref;
    return Number(branches) <= 1 && Number(pcs) <= 5 ? 'simple' : 'full';
  }
  const modeOf = (model) => viewMode({ branches: (model.branches || []).length, pcs: (model.pcs || []).length });

  // Riyeser Link Chat's Management (ctx.chat, owner 3 Dec 2026) is only about the chat: people, joining, branches,
  // security and the business's details. Plans, billing, programs and PCs are in Riyeser home and Riyeser Central.
  const CHAT_SECTIONS = ['overview', 'shops', 'people', 'security', 'settings'];   // Shops: a business with shops (ctx.shops) or POS (ctx.pos)
  const CHAT_HIDDEN_TABS = ['settings:online'];
  // Riyeser Link Chat while the phones are off: team chat only, so no extensions, branch numbers or calls between sites
  const chatOnly = (ctx) => !!ctx.chat;   // Users & licences stays: who may use what, and the users each plan has
  /** The menu for this person: staff get nothing; only the owner gets Billing; a PC on its own has no business sections. */
  /**
   * Someone who isn't the owner or an admin, but whom People → Access lets see takings and reports (an area manager,
   * accounts…) or manage people (ctx.viewer, ctx.perms from Riyeser online): only Shops, and People → Access when they
   * may manage people. Everything else (Security, Billing, Devices, Settings, the rest of People) stays the owner's
   * and the admins'. Riyeser online checks the same on every request (multishop-test.sql).
   */
  function viewerSections(ctx) {
    const p = ctx.perms || {};
    return SECTIONS.filter((s) => ((s.id === 'shops' && p.reports && shopsOn(ctx)) || (s.id === 'people' && p.people)));
  }
  // POS online (owner, 11 Dec 2026: "POS should show income and reports, the same as the back end of POS, nothing else"):
  // My Apps → Open POS online shows only Shops, with its POS tabs. Anyone who may see shop reports gets it.
  const POS_TABS = ['today', 'reports', 'stock', 'staff', 'changes'];
  function sections(ctx = {}) {
    if (ctx.posApp) return (ctx.admin || (ctx.viewer && (ctx.perms || {}).reports)) ? SECTIONS.filter((s) => s.id === 'shops') : [];
    if (!ctx.admin) return ctx.viewer && ctx.biz !== false ? viewerSections(ctx) : [];
    // Communications (the office phones) is hidden while Riyeser Link Office is redesigned (owner, 3 Dec 2026).
    return SECTIONS.filter((s) => (!s.ownerOnly || ctx.owner) && (!s.biz || ctx.biz) && (APPS_ON || !APP_SECTIONS.includes(s.id) || (s.id === 'shops' && shopsOn(ctx))) && (!ctx.chat || CHAT_SECTIONS.includes(s.id))
      && (s.id !== 'shops' || !ctx.chat || ctx.shops || ctx.pos));   // POS on trial, paid or cancelled-but-working: Shops, to turn online reports on (11 Dec 2026)
  }
  function tabsOf(sec, ctx = {}, mode = 'full') {
    if (!ctx.admin && ctx.viewer && sec === 'people') return [{ id: 'access', label: 'Access', planned: false, fullOnly: false, need: '' }];
    return sectionOf(sec).tabs.map(([id, label, isPlanned, fullOnly, need]) => ({ id, label, planned: !!isPlanned, fullOnly: !!fullOnly, need: need || '' }))
      .filter((t) => (!t.fullOnly || mode === 'full') && (t.need !== 'pc' || ctx.host === 'central') && (t.need !== 'biz' || ctx.biz) && !(ctx.chat && CHAT_HIDDEN_TABS.includes(`${sec}:${t.id}`)))
      .filter((t) => !(ctx.chat && t.planned))
      .filter((t) => !(ctx.posApp && sec === 'shops' && !POS_TABS.includes(t.id)))   // nothing "Planned" in the chat: only what works today
      .map((t) => (chatOnly(ctx) && sec === 'settings' && t.id === 'branches' ? { ...t, label: 'Branches' } : t));
  }
  /** Sections that can't be shown right now because they need Riyeser online. */
  function needConnection(ctx = {}) { return ctx.online || ctx.loading ? [] : sections(ctx).filter((s) => s.need === 'online').map((s) => s.label); }

  // ---------------------------------------------------------------- small pieces
  const IC = {
    home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16 14.2c2.4 0 4 1.5 4.5 4.3"/>',
    user: '<circle cx="12" cy="8.5" r="3.6"/><path d="M4.5 20c.9-3.8 3.9-6 7.5-6s6.6 2.2 7.5 6"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z"/>',
    pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    shield: '<path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.500-7-5.500-7-10V6z"/>',
    pulse: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',
    sliders: '<path d="M5 4v6M5 14v6M12 4v2M12 10v10M19 4v9M19 17v3"/><path d="M3 12h4M10 8h4M17 15h4"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.200-4.200"/>',
    check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    more: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    cloudoff: '<path d="M4 4l16 16"/><path d="M8 18h9a4 4 0 0 0 2.200-7.300M17 9.500A6 6 0 0 0 7.300 7.300M6 9.200A4.500 4.500 0 0 0 7 18"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
    clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
    send: '<path d="M4 12l16-8-6 16-3-7z"/>',
    chat: '<path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.300-5.600"/><path d="M20 4v5h-5"/>',
    disk: '<ellipse cx="12" cy="6.500" rx="7" ry="2.500"/><path d="M5 6.500v11c0 1.400 3.100 2.500 7 2.500s7-1.100 7-2.500v-11M5 12c0 1.400 3.100 2.500 7 2.500s7-1.100 7-2.500"/>',
    building: '<rect x="5" y="3" width="14" height="18" rx="1.500"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>',
    store: '<path d="M4 9.500 5.500 4h13L20 9.500M4 9.500h16M4 9.500a2.700 2.700 0 0 0 5.300 0 2.700 2.700 0 0 0 5.400 0 2.700 2.700 0 0 0 5.300 0M5.500 12v8h13v-8M10 20v-5h4v5"/>',
    ext: '<path d="M14 5h5v5M19 5l-8 8M11 7H6a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-5"/>',
  };
  const ic = (n, cls = '') => `<svg class="cc-ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${IC[n] || IC.info}</svg>`;
  const tn = (t) => (t ? `is-${t}` : '');
  const pill = (text, tone = '') => `<span class="cc-pl ${tn(tone)}">${tone ? '<i class="cc-dot"></i>' : ''}${esc(text)}</span>`;
  const JOIN_URL = 'https://riyeser.com/account/?join=';   // a join code as a link (owner, 7 Dec 2026)
  const btn = (label, attrs = '', cls = '') => `<button type="button" class="cc-btn ${cls}" ${attrs}>${label}</button>`;
  const empty = (title, text = '') => `<div class="cc-empty"><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ''}</div>`;
  const panel = (title, body, { sub = '', right = '', cls = '', id = '' } = {}) => `<section class="cc-panel ${cls}"${id ? ` id="${id}"` : ''}>${title ? `<h2 class="cc-pt"><span>${esc(title)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}${right ? `<span class="cc-ptr">${right}</span>` : ''}</h2>` : ''}${body}</section>`;
  const note = (html, icon = 'info') => `<p class="cc-note">${ic(icon)}<span>${html}</span></p>`;
  const go = (label, sec, tab = '') => `<button type="button" class="cc-lnk" data-cc-go="${sec}${tab ? ':' + tab : ''}">${esc(label)}</button>`;
  const stat = (icon, n, label, sub = '', tone = '', target = '') => `<${target ? `button type="button" data-cc-go="${target}"` : 'div'} class="cc-stat cc-panel"><span class="cc-ib ${tn(tone)}">${ic(icon)}</span><span class="cc-st"><b>${esc(n)}</b><small>${esc(label)}${sub ? ` · ${esc(sub)}` : ''}</small></span></${target ? 'button' : 'div'}>`;
  /** When a section can't be read: say why, plainly, with one thing to do. */
  const offlineCard = (what, ctx) => (ctx.loading ? `<div class="cc-panel"><p class="cc-p cc-meta" role="status">Reading ${esc(what.toLowerCase())}…</p></div>` : `<div class="cc-panel cc-off" data-cc-offline>${ic('cloudoff')}<div><b>${esc(what)} needs an internet connection</b><span>${ctx.host === 'central'
    ? 'This PC can’t reach Riyeser right now. Everything about this PC still works: Applications, Devices, Monitoring and Settings.' : 'Riyeser can’t be reached right now.'} Nothing is lost.</span></div>${btn('Try again', 'data-cc-act="retry"', 's')}</div>`);

  const ago = (t, now = Date.now()) => {
    if (!t) return '—';
    const m = Math.round((now - new Date(t).getTime()) / 60000);
    if (m < 1) return 'Just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24); return d === 1 ? 'Yesterday' : d < 7 ? `${d} days ago` : new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: d > 300 ? 'numeric' : undefined });
  };
  const day = (t) => (t ? new Date(String(t).length === 10 ? `${t}T00:00:00` : t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const money = (n) => `US$${Number(n || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const initials = (n) => (String(n || '').trim().split(/\s+/).map((w) => (w.match(/[\p{L}\p{N}]/u) || [''])[0]).join('').slice(0, 2) || '?').toUpperCase();
  const avatar = (name, i = 0) => `<span class="cc-pav c${(Math.abs(i) % 6) + 1}" aria-hidden="true">${esc(initials(name))}</span>`;

  // Job roles are labels today (nothing inside the programs reads them yet). The same six as Riyeser Link Chat.
  const JOBS = [['manager', 'Manager'], ['bookkeeper', 'Bookkeeper'], ['sales', 'Sales'], ['payroll', 'Payroll'], ['staff', 'Staff'], ['readonly', 'Read-only']];
  const jobName = (k) => (JOBS.find((j) => j[0] === k) || [k, k ? String(k)[0].toUpperCase() + String(k).slice(1) : 'Staff'])[1];
  const accessName = (p) => (p.role === 'owner' ? 'Owner' : p.role === 'admin' ? 'Admin' : 'Staff');

  // The programs: paid ones by their plan name (company_licence), and the id each PC reports for it.
  const MODS = [['basic', 'Accounting Basics', 'accounting-basics'], ['plus', 'Accounting Plus', 'accounting'], ['bookings', 'Bookings', 'bookings'], ['calls', 'Riyeser Link Chat', 'team'],
    ['payroll', 'Payroll', 'payroll'], ['pos', 'POS', 'pos'], ['as_built', 'As Built', 'services'], ['estimate', 'Riyeser Estimate', 'estimate']];
  const FREE = [['central', 'Riyeser Central'], ['invoices', 'Invoices'], ['desk', 'Riyeser Documents'], ['pdf', 'PDF Plus']];
  const PROG = { central: ['Ce', '#1d4ed8'], 'accounting-basics': ['Ab', '#16a05a'], accounting: ['P.', '#1a5fd6'], bookings: ['Bk', '#e11d48'], team: ['Li', '#a21caf'], linkoffice: ['Lo', '#0e7490'],
    payroll: ['Py', '#5b54d6'], pos: ['Po', '#0f8f82'], services: ['As', '#d98a0b'], estimate: ['Es', '#ea580c'], invoices: ['In', '#0284c7'], desk: ['Do', '#0e7c86'], pdf: ['Pd', '#d6423a'] };
  const PROG_NAME = { central: 'Riyeser Central', 'accounting-basics': 'Accounting Basics', accounting: 'Accounting Plus', bookings: 'Bookings', team: 'Riyeser Link Chat', linkoffice: 'Riyeser Link Office',
    payroll: 'Payroll', pos: 'POS', services: 'As Built', estimate: 'Riyeser Estimate', invoices: 'Invoices', desk: 'Riyeser Documents', pdf: 'PDF Plus' };
  const progName = (id) => PROG_NAME[id] || id;
  // Each program's letters in its colour (the host never set program icons: setIcons wasn't exported, so it was removed).
  const chip = (id) => {
    const p = PROG[id] || [String(id).slice(0, 2), '#5d6a82']; return `<span class="cc-logo" style="background:${p[1]}" title="${esc(progName(id))}" aria-hidden="true">${esc(p[0])}</span>`; };

  // A person's programs and what they can do inside them. The ids are the server's (valid_programs); the areas, levels
  // and starting points are the programs' own (riyeser/perms.py), so a person set up here looks the same in every program.
  // [server id, name, the id each PC reports for it]
  const PERSON_PROGS = [['accounting-basics', 'Accounting Basics', 'accounting-basics'], ['accounting', 'Accounting Plus', 'accounting'], ['pos', 'POS', 'pos'],
    ['invoices', 'Invoices', 'invoices'], ['bookings', 'Bookings', 'bookings'], ['estimate', 'Riyeser Estimate', 'estimate'], ['payroll', 'Payroll', 'payroll'],
    ['link', 'Riyeser Link Chat (phones and chat)', 'team'], ['documents', 'Riyeser Documents', 'desk'], ['pdf', 'PDF Plus', 'pdf'], ['asbuilt', 'As Built', 'services']];
  const AREAS = [['sales', 'Sales', 'Invoices, quotes, customers, payments and the shop counter'], ['purchases', 'Purchases', 'Bills, purchase orders, suppliers and paying bills'],
    ['banking', 'Banking', 'Bank accounts, money in and out, reconciling'], ['stock', 'Stock', 'Stock items, stocktake and adjustments'],
    ['bookings', 'Bookings', 'The bookings calendar: jobs and appointments'], ['kitchen', 'Kitchen screen', 'POS order tickets to cook. No prices or customers'],
    ['payroll', 'Payroll', 'Employees, pay rates, pay runs and payslips'], ['expenses', 'Expense claims', 'Add & edit: claim their own. Full: approve and pay everyone’s'],
    ['accounts', 'Accounts & reports', 'Chart of accounts, journals, reports and GST'], ['setup', 'Setup', 'Company details, tax codes, budgets and the audit trail']];
  const AREA_IDS = AREAS.map((a) => a[0]);
  const LEVELS = [[0, 'Hidden'], [1, 'View'], [2, 'Add & edit'], [3, 'Full']];
  const lvAll = (n, extra = {}) => ({ ...Object.fromEntries(AREA_IDS.map((a) => [a, n])), ...extra });
  const PRESETS = [['manager', 'Manager', lvAll(3, { payroll: 0 })], ['bookkeeper', 'Bookkeeper', lvAll(3, { setup: 2 })],
    ['sales', 'Sales staff', lvAll(0, { sales: 2, bookings: 2, kitchen: 2, stock: 1, expenses: 2 })], ['payroll', 'Payroll officer', lvAll(0, { bookings: 1, banking: 1, payroll: 3, expenses: 2 })],
    ['cashier', 'Cashier', lvAll(0, { sales: 2 })], ['supervisor', 'Supervisor / shift manager', lvAll(0, { sales: 3, kitchen: 2, stock: 1, bookings: 2 })],
    ['stock_staff', 'Stock & products', lvAll(0, { stock: 3, purchases: 2 })], ['kitchen', 'Kitchen staff', lvAll(0, { kitchen: 2 })],
    ['readonly', 'Read-only (no payroll)', lvAll(1, { payroll: 0 })], ['full', 'Everything', lvAll(3)]];
  const JOB_PRESET = { manager: 'manager', bookkeeper: 'bookkeeper', sales: 'sales', payroll: 'payroll', staff: 'cashier', readonly: 'readonly' };
  const presetOf = (levels) => (PRESETS.find((p) => AREA_IDS.every((a) => (p[2][a] || 0) === ((levels || {})[a] || 0))) || [''])[0];

  // The change history's plain words (audit_log.action), the same as Riyeser Link Chat's History.
  const AUDIT = {
    'workspaces.update': 'changed the company details', 'members.insert': 'added someone to the company', 'members.update': 'changed someone\'s access',
    'members.delete': 'removed someone from the company', 'branches.insert': 'added a branch', 'branches.update': 'changed a branch', 'branches.delete': 'removed a branch',
    'branch_members.insert': 'put someone in a branch', 'branch_members.delete': 'took someone out of a branch', 'devices.insert': 'linked a PC', 'devices.delete': 'unlinked a PC',
    'join_request.approved': 'approved a join request', 'join_request.declined': 'declined a join request',
    'person_invite.create': 'made a join code', 'person_invite.cancel': 'cancelled a join code',
    'channel.rename': 'renamed a channel', 'channel.archive': 'archived a channel', 'channel.unarchive': 'brought back a channel', 'channel.topic': 'changed a channel\'s topic', 'channel.members': 'changed who\'s in a private channel',
    'ring_group.insert': 'made a ring group', 'ring_group.update': 'changed who answers a ring group', 'ring_group.delete': 'deleted a ring group', 'ring_group.confirm': 'kept who answers the branch numbers',
    'link.assign_phone': 'gave a desk phone to someone', 'link.add_phone': 'added a desk phone', 'link.unassign_phone': 'took a desk phone off someone', 'link.new_password': 'made a new phone password',
    'link.set_dnd': 'changed Do not disturb', 'link.reveal_password': 'looked at a phone password', 'link.reveal_own': 'looked at their own phone password', 'link.set_dnd_own': 'changed their own Do not disturb',
    'link.name_phone': 'named or moved a desk phone', 'link.bulk_phones': 'changed several desk phones at once', 'link.phone_action': 'restarted, rang, ignored or removed a desk phone',
    'link.phone_settings': 'changed a desk phone\'s settings', 'link.bulk_done': 'Riyeser Link Office finished a change to several phones',
    'link.support_allowed': 'let Riyeser help with the phones for an hour', 'link.support_ended': 'ended Riyeser\'s help with the phones',
    'api_key.create': 'made an API key', 'api_key.rename': 'renamed an API key', 'api_key.access': 'changed where an API key works', 'api_key.revoke': 'revoked an API key',
    'api_webhook.create': 'added a webhook', 'api_webhook.update': 'changed a webhook', 'api_webhook.rotate': 'made a new webhook secret', 'api_webhook.delete': 'deleted a webhook', 'api_inbox.retry': 'tried a post box item again',
    'support.reported': 'reported an issue to Riyeser', 'support.reopened': 'told Riyeser an issue is still happening', 'support.fixed': 'confirmed an issue is fixed',
    'two_step.policy': 'changed the log-in rules', 'two_step.email_code': 'logged in with an emailed code',
  };
  // Riyeser Link Chat and Link Office were deleted (owner, 9 Dec 2026): their old entries (desk phones, extensions, Do not
  // disturb, ring groups, channels) stay in the Audit log but no longer fill Recent activity.
  const shownAudit = (h) => !/^(link\.|ring_group\.|channel\.)/.test(String((h && h.action) || ''));
  /** One history row -> { who, what, about } in plain words. names: user id -> display name. */
  function auditLine(h, names = {}) {
    const d = h.details || {}; const v = (k) => (d[k] && typeof d[k] === 'object' && 'now' in d[k] ? d[k].now : d[k]);
    const who = h.actor ? names[h.actor] || 'Someone who left' : 'Riyeser';
    const about = [v('display_name'), v('device_name'), v('name'), d.user_id ? names[v('user_id')] : null, d.extension ? `extension ${d.extension}` : null, d.why ? `“${d.why}”` : null].filter((x) => x && typeof x !== 'object')[0] || '';
    const changed = String(h.action || '').endsWith('.update') ? Object.keys(d).filter((k) => d[k] && typeof d[k] === 'object' && 'was' in d[k]).map((k) => k.replace(/_/g, ' ')).join(', ') : '';
    return { who, what: AUDIT[h.action] || String(h.action || '').replace(/[._]/g, ' '), about: String(about), changed };
  }

  // ---------------------------------------------------------------- what needs the owner
  /** Real things only: people waiting to join, this PC's own problems, updates ready, a late backup, a plan that needs a look. */
  function needsYou(model = {}, ctx = {}) {
    const out = [];
    // shop linking by code: PCs that rang head office and wait for an owner or admin (model.link: link_overview)
    const asks = ((model.link || {}).requests || []);
    if (asks.length) out.push({ id: 'pclink', icon: 'pc', tone: 'acc', title: `${plural(asks.length, 'PC asks', 'PCs ask')} to link`, detail: listWords(asks.slice(0, 3).map((r) => `${r.device_name} (${r.site_name})`)) + (asks.length > 3 ? ` and ${asks.length - 3} more` : ''), go: 'shops:requests', label: 'See the requests' });
    const reqs = model.requests || [];
    if (reqs.length) out.push({ id: 'requests', icon: 'user', tone: 'acc', title: `${plural(reqs.length, 'person is', 'people are')} waiting to join`, detail: reqs.slice(0, 3).map((r) => r.name).filter(Boolean).join(', '), go: 'people:requests', label: 'Review' });
    const pc = model.thisPc;
    if (pc) {
      for (const a of pc.attention || []) out.push({ id: `pc-${a.id}`, icon: 'pc', tone: 'warn', title: a.title, detail: a.detail || '', go: a.go || 'monitoring', label: a.label || 'See' });
      if (pc.updates && pc.updates.ready && !(pc.attention || []).some((a) => /update/i.test(a.id))) out.push({ id: 'updates', icon: 'refresh', tone: 'acc', title: `${plural(pc.updates.ready, 'update is', 'updates are')} ready on this PC`, detail: pc.updates.line || '', go: 'devices:updates', label: 'See updates' });
    }
    const plan = model.plan;
    const on = new Set((model.pcs || []).flatMap((d) => (d.programs || []).map((p) => p.id)).concat(pc ? pc.programs.map((p) => p.id) : []));
    if (plan && APPS_ON) for (const r of plan.rows || []) if (r.tone === 'bad' && on.has((MODS.find((m) => m[0] === r.id) || [])[2])) out.push({ id: `plan-${r.id}`, icon: 'card', tone: 'warn', title: `${r.name}: ${r.text}`, detail: ctx.owner ? '' : 'The owner can pay for it under Billing.', go: ctx.owner ? 'billing' : 'applications:plan', label: ctx.owner ? 'Billing' : 'See plan' });
    // easier two-step: someone logged in with an emailed code (couldn't use their app). Check it was them.
    for (const a of ((model.twoStep || {}).alerts || [])) out.push({ id: `ts-${a.id}`, icon: 'shield', tone: 'warn', title: `${a.name || 'Someone'} logged in with an emailed code`, detail: `${ago(a.at, ctx.now)} · check it was them`, go: 'security:overview', label: 'Review' });
    return out;
  }
  const badges = (model, ctx) => { const n = needsYou(model, ctx); const by = (p) => n.filter((x) => String(x.go).startsWith(p)).length;
    return { overview: n.length, shops: by('shops'), people: by('people'), devices: by('devices'), monitoring: by('monitoring'), billing: by('billing'), security: by('security') }; };

  // ---------------------------------------------------------------- the frame: left menu, page head, tabs, phone bar
  function navHtml(model, ctx, state) {
    const secs = sections(ctx); const b = badges(model, ctx); const mode = modeOf(model, ctx);
    const biz = model.business || {}; const br = (model.branches || []).length; const ppl = (model.people || []).length;
    const sub = !ctx.biz ? 'This PC' : [mode === 'full' && br ? plural(br, 'branch', 'branches') : '', ppl ? plural(ppl, 'person', 'people') : ''].filter(Boolean).join(' · ') || 'Your business';
    const me = model.me || {};
    return `${ctx.host === 'web' ? `<button type="button" class="cc-backlink" data-cc-act="link">${ic('back')}<span>Riyeser home</span></button>` : ''}<div class="cc-hd"><b>${esc(biz.name || (ctx.biz ? 'Your business' : 'This PC'))}</b><span>${esc(sub)}</span></div>
      <ul class="cc-menu" role="list">${secs.map((s) => `<li><button type="button" data-cc-nav="${s.id}"${state.sec === s.id ? ' class="on" aria-current="page"' : ''}>${ic(s.icon)}<span>${esc(s.label)}</span>${s.need === 'online' && !ctx.online && !ctx.loading ? `<i class="cc-noff" title="Needs a connection">${ic('cloudoff')}</i>` : b[s.id] ? `<i class="cc-nb">${b[s.id]}</i>` : ''}</button></li>`).join('')}</ul>
      <div class="cc-foot"><div class="cc-who"><b title="${esc(me.email || '')}">${ctx.locked === false ? 'Not locked' : esc(me.name || me.email || 'Unlocked')}</b><small>${ctx.locked === false ? 'This PC isn’t linked to an online business' : `${esc(ctx.viewer && !ctx.admin ? `${roleName(ctx.accessRole)} · your shops only` : ctx.owner ? 'Owner' : 'Admin')} · ${ctx.offlineLevel ? 'this PC only until you’re online' : 'unlocked · locks after 15 min'}`}</small></div>
        ${ctx.locked === false ? '' : `<button type="button" class="cc-iconbtn" data-cc-act="lock" aria-label="Lock the Control centre now" title="Lock now">${ic('lock')}</button>`}</div>`;
  }
  /** The bar along the bottom on a phone: Home, People, Link, More. */
  function barHtml(model, ctx, state) {
    const b = badges(model, ctx); const cur = state.more ? 'more' : state.sec === 'overview' ? 'home' : state.sec === 'people' ? 'people' : state.sec === 'shops' ? 'shops' : 'more';
    const item = (k, icon, label, attrs, n = 0) => `<button type="button" ${attrs}${cur === k ? ' class="on" aria-current="page"' : ''}>${ic(icon)}<span>${label}</span>${n ? `<i class="cc-nb">${n}</i>` : ''}</button>`;
    // POS online: its takings, and My Apps to leave
    if (ctx.posApp) return `<button type="button" data-cc-nav="shops"${!state.more ? ' class="on" aria-current="page"' : ''}>${ic('store')}<span>POS</span></button>`
      + `<button type="button" data-cc-act="link">${ic('grid')}<span>My Apps</span></button>`;
    // someone who only sees Shops (and maybe Access): those, and Lock
    if (!ctx.admin && ctx.viewer) return sections(ctx).map((s) => item(s.id, s.icon, esc(s.label), `data-cc-nav="${s.id}"`)).join('')
      + (ctx.chat ? `<button type="button" data-cc-act="link">${ic('grid')}<span>My Apps</span></button>` : `<button type="button" data-cc-act="lock">${ic('lock')}<span>Lock</span></button>`);
    // Riyeser Link Chat: its few sections along the bottom, and Chats to go back (no "More" page)
    if (ctx.chat) {
      const on = (k) => (state.sec === k && !state.more ? ' class="on" aria-current="page"' : '');
      return sections(ctx).map((s) => `<button type="button" data-cc-nav="${s.id}"${on(s.id)}>${ic(s.icon)}<span>${esc(s.id === 'overview' ? 'Home' : s.label)}</span>${b[s.id] ? `<i class="cc-nb">${b[s.id]}</i>` : ''}</button>`).join('')
        + `<button type="button" data-cc-act="link">${ic('grid')}<span>My Apps</span></button>`;
    }
    return item('home', 'home', 'Home', 'data-cc-nav="overview"') + (ctx.shops && sections(ctx).some((s) => s.id === 'shops') ? item('shops', 'store', 'Shops', 'data-cc-nav="shops"') : '')
      + (ctx.biz ? item('people', 'users', 'People', 'data-cc-nav="people"', b.people) : '')
      + item('link', 'phone', 'Link', 'data-cc-act="link"') + item('more', 'more', 'More', 'data-cc-more');
  }
  function moreHtml(model, ctx, state) {
    const secs = sections(ctx).filter((s) => !['overview', 'people'].includes(s.id));
    return `<div class="cc-ph"><div><h1>More</h1><p>${esc((model.business || {}).name || 'This PC')}</p></div></div>
      <div class="cc-panel cc-more">${secs.map((s) => `<button type="button" data-cc-nav="${s.id}">${ic(s.icon)}<span>${esc(s.label)}</span>${s.need === 'online' && !ctx.online ? '<small>Needs a connection</small>' : ''}</button>`).join('')}
      ${ctx.locked === false ? '' : `<button type="button" data-cc-act="lock">${ic('lock')}<span>Lock now</span></button>`}</div>`;
  }
  function headHtml(title, sub, acts = '') { return `<div class="cc-ph"><div><h1 id="cc-title" tabindex="-1">${esc(title)}</h1><p>${sub}</p></div>${acts ? `<div class="cc-acts">${acts}</div>` : ''}</div>`; }
  function tabsHtml(sec, cur, ctx, mode, counts = {}) {
    const tabs = tabsOf(sec, ctx, mode); if (tabs.length < 2) return '';
    return `<div class="cc-tabs" role="tablist" aria-label="${esc(sectionOf(sec).label)}">${tabs.map((t) => (t.planned
      ? `<span class="cc-tab planned" role="tab" aria-disabled="true" aria-selected="false">${esc(t.label)} ${planned()}</span>`
      : `<button type="button" role="tab" class="cc-tab${t.id === cur ? ' on' : ''}" aria-selected="${t.id === cur}" data-cc-tab="${t.id}">${esc(t.label)}${counts[t.id] != null ? ` <i class="cc-cnt${counts[t.id + ':warn'] ? ' w' : ''}">${counts[t.id]}</i>` : ''}</button>`)).join('')}</div>`;
  }
  const firstTab = (sec, ctx, mode) => (tabsOf(sec, ctx, mode).find((t) => !t.planned) || { id: '' }).id;

  // ---------------------------------------------------------------- Overview
  function overview(model, ctx) {
    const mode = modeOf(model, ctx); const needs = needsYou(model, ctx); const off = needConnection(ctx); const nc = ctx.loading ? 'reading…' : 'needs a connection';
    const names = Object.fromEntries((model.people || []).map((p) => [p.id, p.name]));
    const today = new Date(ctx.now || Date.now()).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const pcs = model.pcs; const people = model.people; const plan = model.plan; const pc = model.thisPc;
    const paid = plan ? (plan.rows || []).filter((r) => r.active).length : null;
    if (ctx.chat) return chatOverview(model, ctx, needs, today);
    const tiles = [
      ctx.biz ? stat('users', people ? people.length : '—', 'People', people ? ((model.requests || []).length ? `${model.requests.length} waiting to join` : 'in the business') : nc, '', 'people') : '',
      !APPS_ON ? '' : stat('grid', plan ? paid + FREE.length : pc ? pc.programs.length : '—', 'Applications', plan ? `${paid} paid, ${FREE.length} free` : pc ? 'on this PC' : '', '', 'applications'),
      ctx.biz ? stat('pc', pcs ? pcs.length : '—', pcs && pcs.length === 1 ? 'PC' : 'PCs', pcs ? 'linked' : nc, '', 'devices:pcs') : (pc ? stat('pc', pc.central || '—', 'Riyeser Central', 'on this PC', '', 'devices:updates') : ''),
      ctx.biz ? stat('shield', model.audit ? model.audit.length : '—', 'Changes recorded', model.audit ? 'audit log' : nc, '', 'security:audit')
        : (pc ? stat('disk', pc.backups && pc.backups.last ? ago(pc.backups.last, ctx.now) : 'Not yet', 'Last backup', 'this PC', pc.backups && pc.backups.last ? 'ok' : 'warn', 'devices:backups') : ''),
    ].filter(Boolean).join('');
    const quick = [
      ctx.biz && ctx.online ? ['clock', 'Open Bookings', ctx.host === 'central' ? 'data-web="bookings"' : 'data-cc-act="open-bookings"'] : null,
      ctx.biz && ctx.online ? ['user', 'Join requests', 'data-cc-go="people:requests"'] : null,
      ctx.biz ? (model.invites ? ['plus', 'Add a person', 'data-cc-act="person-add"'] : (model.business || {}).code ? ['plus', 'Invite staff', 'data-cc-act="invite"'] : null) : null,
      ctx.host === 'central' ? ['refresh', 'Updates', 'data-cc-go="devices:updates"'] : null,
      ctx.host === 'central' ? ['disk', 'Back up this PC', 'data-cc-go="devices:backups"'] : null,
      ctx.biz && ctx.online ? ['pc', 'See every PC', 'data-cc-go="devices:pcs"'] : null,
      ['send', 'Report an issue', 'data-cc-act="report"'],
    ].filter(Boolean);
    const acts = (model.audit || []).filter(shownAudit).slice(0, 5).map((h) => { const l = auditLine(h, names); return `<div class="cc-actrow"><time>${esc(ago(h.at, ctx.now))}</time><span><b>${esc(l.who)}</b> ${esc(l.what)}${l.about ? ` · ${esc(l.about)}` : ''}</span></div>`; }).join('');
    const apps = pc ? pc.programs.slice(0, 5).map((p) => `<div class="cc-li"><span class="cc-lic">${chip(p.id)}</span><div class="cc-t"><b>${esc(p.name)}</b><small>${esc(p.version ? `Version ${p.version}` : 'Installed')}</small></div>${p.update ? pill('Update ready', 'warn') : pill('Up to date', 'ok')}</div>`).join('')
      : pcs ? perProgram(pcs).slice(0, 5).map((p) => `<div class="cc-li"><span class="cc-lic">${chip(p.id)}</span><div class="cc-t"><b>${esc(progName(p.id))}</b><small>On ${plural(p.pcs, 'PC')}${p.versions.length ? ` · ${p.versions.length === 1 ? `version ${esc(p.versions[0])}` : `${p.versions.length} versions`}` : ''}</small></div></div>`).join('') : '';
    return `${headHtml('Overview', `${esc(today)}${ctx.biz && mode === 'full' ? ' · every branch, managed from here' : ''}`, needs.length ? pill(`${needs.length} ${needs.length === 1 ? 'thing needs' : 'things need'} you`, 'warn') : pill('Nothing needs you', 'ok'))}
      ${ctx.notice || ''}
      ${off.length ? `<div class="cc-panel cc-off" data-cc-offline>${ic('cloudoff')}<div><b>No internet right now</b><span>These sections need a connection: <b>${esc(off.join(', '))}</b>. Everything about this PC still works.</span></div>${btn('Try again', 'data-cc-act="retry"', 's')}</div>` : ''}
      ${panel('Needs you', needs.length ? needs.map((n) => `<div class="cc-li"><span class="cc-ib ${tn(n.tone)}">${ic(n.icon)}</span><div class="cc-t"><b>${esc(n.title)}</b>${n.detail ? `<small>${esc(n.detail)}</small>` : ''}</div>${btn(esc(n.label), `data-cc-go="${n.go}"`, 'sm')}</div>`).join('')
        : `<div class="cc-okline">${ic('check')}<span>Nothing needs you. ${ctx.host === 'central' ? 'Everything on this PC is working.' : 'Nobody is waiting to join.'}</span></div>`, { sub: 'Everything else is looked after', id: 'cc-needs' })}
      <div class="cc-stats">${tiles}</div>
      <div class="cc-g3">
        ${panel('Quick actions', `<div class="cc-quick">${quick.map(([i, l, a]) => `<button type="button" class="cc-qa" ${a}>${ic(i)}<span>${esc(l)}</span></button>`).join('')}</div>`)}
        ${ctx.biz ? panel('Recent activity', acts || (model.audit ? empty('Nothing yet', 'Changes to people, access, branches and PCs show here.') : empty('Needs a connection')), { right: model.audit ? go('Audit log', 'security', 'audit') : '' }) : ''}
        ${!APPS_ON ? '' : panel(pc ? 'Applications on this PC' : 'Applications on your PCs', apps || empty(pcs ? 'No programs reported yet' : 'Needs a connection', pcs ? 'Each PC reports its programs when Riyeser Central checks in.' : ''), { right: go('See all', 'applications') })}
      </div>
      ${ctx.tools ? panel('Tools', ctx.tools, { sub: 'Everything you could do here before, in one place' }) : ''}`;
  }
  // Riyeser Link Chat's Overview: who's in, who's waiting, how to invite, and what changed. Nothing about programs or PCs.
  function chatOverview(model, ctx, needs, today) {
    const nc = ctx.loading ? 'reading…' : 'needs a connection'; const names = Object.fromEntries((model.people || []).map((p) => [p.id, p.name]));
    const people = model.people; const reqs = model.requests || []; const open = (model.invites || []).filter((c) => c.open);
    const tiles = [
      stat('users', people ? people.length : '—', 'People', people ? 'in the business' : nc, '', 'people'),
      stat('user', people ? reqs.length : '—', 'Waiting to join', people ? (reqs.length ? 'to approve' : 'nobody waiting') : nc, reqs.length ? 'warn' : '', 'people:requests'),
      stat('send', model.invites ? open.length : '—', open.length === 1 ? 'Invitation out' : 'Invitations out', model.invites ? 'not used yet' : nc, '', 'people:codes'),
      stat('shield', model.audit ? model.audit.length : '—', 'Changes recorded', model.audit ? 'audit log' : nc, '', 'security:audit'),
    ].join('');
    const quick = [
      model.invites ? ['send', 'Email an invitation', 'data-cc-act="person-add" data-how="email"'] : (model.business || {}).code ? ['plus', 'Invite staff', 'data-cc-act="invite"'] : null,
      model.invites ? ['plus', 'Make a join code', 'data-cc-act="person-add" data-how="code"'] : null,
      ['user', 'Join requests', 'data-cc-go="people:requests"'],
      ['send', 'Report an issue', 'data-cc-act="report"'],
    ].filter(Boolean);
    const acts = (model.audit || []).filter(shownAudit).slice(0, 5).map((h) => { const l = auditLine(h, names); return `<div class="cc-actrow"><time>${esc(ago(h.at, ctx.now))}</time><span><b>${esc(l.who)}</b> ${esc(l.what)}${l.about ? ` · ${esc(l.about)}` : ''}</span></div>`; }).join('');
    return `${headHtml('Overview', esc(today), needs.length ? pill(`${needs.length} ${needs.length === 1 ? 'thing needs' : 'things need'} you`, 'warn') : pill('Nothing needs you', 'ok'))}
      ${ctx.notice || ''}
      ${panel('Needs you', needs.length ? needs.map((n) => `<div class="cc-li"><span class="cc-ib ${tn(n.tone)}">${ic(n.icon)}</span><div class="cc-t"><b>${esc(n.title)}</b>${n.detail ? `<small>${esc(n.detail)}</small>` : ''}</div>${btn(esc(n.label), `data-cc-go="${n.go}"`, 'sm')}</div>`).join('')
        : `<div class="cc-okline">${ic('check')}<span>Nothing needs you. Nobody is waiting to join.</span></div>`, { id: 'cc-needs' })}
      <div class="cc-stats">${tiles}</div>
      <div class="cc-g2">
        ${panel('Quick actions', `<div class="cc-quick">${quick.map(([i, l, a]) => `<button type="button" class="cc-qa" ${a}>${ic(i)}<span>${esc(l)}</span></button>`).join('')}</div>
          <p class="cc-p cc-meta cc-qnote">Invitations and join requests are emailed from Riyeser (info@riyeser.com). People who only have your Company ID ask to join, and you approve them here.</p>`)}
        ${panel('Recent activity', acts || (model.audit ? empty('Nothing yet', 'Changes to people, access and branches show here.') : empty('Needs a connection')), { right: model.audit ? go('Audit log', 'security', 'audit') : '' })}
      </div>
      ${panel('Plans, billing and programs', `<p class="cc-p">Your plan, paying and your Riyeser programs (Invoices and POS) are in My Apps.</p>${btn('Open My Apps', 'data-cc-act="link"', 's')}`)}
      ${ctx.tools ? panel('Tools', ctx.tools) : ''}`;
  }
  /** From the PCs' own reports: program -> how many PCs have it, and which versions. */
  function perProgram(pcs) {
    const m = new Map();
    for (const d of pcs || []) for (const p of d.programs || []) { const x = m.get(p.id) || { id: p.id, pcs: 0, versions: new Set() }; x.pcs++; if (p.version) x.versions.add(p.version); m.set(p.id, x); }
    return [...m.values()].map((x) => ({ ...x, versions: [...x.versions].sort() })).sort((a, b) => b.pcs - a.pcs || a.id.localeCompare(b.id));
  }

  // ---------------------------------------------------------------- People
  const branchNames = (p, branches) => (branches || []).filter((b) => (b.people || []).includes(p.id)).map((b) => b.name);
  function people(model, ctx, state) {
    const mode = modeOf(model, ctx);
    if (!ctx.admin && ctx.viewer) return `${headHtml('People', 'Who can do what, and at which shops')}${tabsHtml('people', 'access', ctx, mode)}${accessPage(model, ctx, state)}`;
    if (!model.people) return headHtml('People', 'Everyone in the business and what they can open') + offlineCard('People', ctx);
    if (state.adding) return addPerson(model, ctx, state.adding);
    if (state.person) { const p = model.people.find((x) => x.id === state.person); if (p) return person(p, model, ctx, mode); }
    const tab = ['requests', 'codes', 'licences', 'access'].includes(state.tab) ? state.tab : 'everyone'; const reqs = model.requests || [];
    const open = (model.invites || []).filter((c) => c.open);
    const head = headHtml('People', mode === 'full' ? 'Everyone in every branch, what they can open and what they can do' : 'Everyone in the business, what they can open and what they can do',
      (model.invites ? btn(`${ic('send')} Email an invitation`, 'data-cc-act="person-add" data-how="email"') + btn('Make a join code', 'data-cc-act="person-add" data-how="code"', 's') : '') + ((model.business || {}).code ? btn(model.invites ? 'Copy Company ID' : `${ic('plus')} Invite staff`, 'data-cc-act="invite"', model.invites ? 's' : '') : ''));
    const tabs = tabsHtml('people', tab, ctx, mode, { everyone: model.people.length, codes: open.length || null, requests: reqs.length, 'requests:warn': reqs.length > 0 });
    if (tab === 'requests') return `${head}${tabs}${requests(model, ctx)}`;
    if (tab === 'codes') { const e = state.invEdit && (model.invites || []).find((c) => c.id === state.invEdit && c.open); if (e) return invEdit(e, model, ctx, state);
      return `${head}${tabs}${codes(model, ctx)}`; }
    if (tab === 'licences') return `${head}${tabs}${licences(model, ctx)}`;
    if (tab === 'access') return `${head}${tabs}${accessPage(model, ctx, state)}`;
    const q = String(state.q || '').trim().toLowerCase(); const br = state.branch || ''; const role = state.role || '';
    const list = model.people.filter((p) => (!q || `${p.name} ${p.ext || ''} ${p.email || ''}`.toLowerCase().includes(q))
      && (!br || ((model.branches || []).find((b) => b.id === br) || { people: [] }).people.includes(p.id)) && (!role || (role === 'admin' ? p.role !== 'member' : p.job === role && p.role === 'member')));
    const full = mode === 'full'; const acc = model.access; const showExt = !chatOnly(ctx);
    return `${head}${tabs}
      <div class="cc-fbar"><label class="cc-find">${ic('search')}<input type="search" data-cc-filter="q" value="${esc(state.q || '')}" placeholder="Search people" aria-label="Search people" autocomplete="off"></label>
        ${full && (model.branches || []).length ? `<select data-cc-filter="branch" aria-label="Branch"><option value="">All branches</option>${model.branches.map((b) => `<option value="${esc(b.id)}"${b.id === br ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select>` : ''}
        <select data-cc-filter="role" aria-label="Job role"><option value="">All job roles</option><option value="admin"${role === 'admin' ? ' selected' : ''}>Owner and admins</option>${JOBS.map(([k, l]) => `<option value="${k}"${role === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <span class="cc-fcnt" aria-live="polite">Showing ${list.length} of ${model.people.length}</span></div>
      <div class="cc-panel cc-tblwrap"><table class="cc-tbl cc-ppl"><thead><tr><th>Person</th>${full ? '<th class="cc-hide-s">Branch</th>' : ''}<th class="cc-hide-s">Job role</th><th>Access</th>${acc ? '<th class="cc-hide-s">Programs</th>' : ''}${showExt ? '<th class="cc-hide-s">Extension</th>' : ''}<th><span class="cc-sr">Manage</span></th></tr></thead><tbody>
        ${list.map((p, i) => `<tr><td><span class="cc-cell">${avatar(p.name, i)}<span><b>${esc(p.name)}${p.id === (model.me || {}).id ? ' <i class="cc-you">you</i>' : ''}</b><small class="cc-show-s">${esc([p.role === 'owner' ? 'Owner' : jobName(p.job), full ? branchNames(p, model.branches).join(', ') : ''].filter(Boolean).join(' · '))}</small></span></span></td>
          ${full ? `<td class="cc-hide-s">${esc(branchNames(p, model.branches).join(', ') || '—')}</td>` : ''}<td class="cc-hide-s">${esc(p.role === 'owner' ? 'Owner' : jobName(p.job))}</td>
          <td>${p.role === 'member' ? pill('Staff') : pill(accessName(p), 'acc')}</td>${acc ? `<td class="cc-hide-s">${progsCell(p, acc[p.id])}</td>` : ''}${showExt ? `<td class="cc-hide-s">${esc(p.ext || '—')}</td>` : ''}
          <td class="cc-r"><button type="button" class="cc-lnk" data-cc-person="${esc(p.id)}" aria-label="Manage ${esc(p.name)}">Manage</button></td></tr>`).join('') || `<tr><td colspan="7">${empty('Nobody matches', 'Clear the search or the filters.')}</td></tr>`}
      </tbody></table></div>
      ${acc ? note(model.invites ? '<b>Email an invitation</b> or <b>Make a join code</b> sets up their programs and access first. An invitation link lets them straight in; with a join code, you approve their request under <b>Join requests</b> and they’re in with what the code says. <b>Manage</b> changes anything later, in one place.' : '<b>Add a person</b> makes a one-time join code with their programs and access already set. They type it in Riyeser Central or at riyeser.com/account, and you approve their request under <b>Join requests</b>: they’re in with what the code says. <b>Manage</b> changes anything later, in one place.')
        : note('Job roles are <b>labels for now</b>: they say what someone’s job is, and the programs don’t check them yet. What works today is <b>Owner</b>, <b>Admin</b> and <b>Staff</b>, and which branches a person is in. Who has two-step log-in on, person by person, is ' + planned() + '.')}`;
  }
  const progsCell = (p, a) => (p.role === 'owner' ? 'Everything' : !a || !a.programs ? 'Every program' : a.programs.length ? `<span class="cc-chips-s">${a.programs.slice(0, 5).map((id) => chip((PERSON_PROGS.find((x) => x[0] === id) || [])[2] || id)).join('')}${a.programs.length > 5 ? ` +${a.programs.length - 5}` : ''}</span>` : 'None');
  /** The programs and the "what they can do" grid: the same on Add a person and on a person's page. */
  function accessFields(a, job, { lockAdmin = false } = {}) {
    const some = !!(a && a.programs); const have = (a && a.programs) || [];
    const lv = (a && a.levels) || (PRESETS.find((p) => p[0] === (JOB_PRESET[job] || 'cashier')) || PRESETS[4])[2]; const pre = presetOf(lv);
    return `<fieldset class="cc-fs"><legend>Programs they can open</legend>
        <label class="cc-check sm"><input type="radio" name="progmode" value="all"${some ? '' : ' checked'}><span><b>Every program the business has</b></span></label>
        <label class="cc-check sm"><input type="radio" name="progmode" value="some"${some ? ' checked' : ''}><span><b>Only the ones I tick</b></span></label>
        <div class="cc-pprogs" data-cc-progs${some ? '' : ' style="display:none"'}>${PERSON_PROGS.map(([id, name, pc]) => `<label class="cc-check sm"><input type="checkbox" name="prog" value="${id}"${have.includes(id) ? ' checked' : ''}>${chip(pc)}<span>${esc(name)}</span></label>`).join('')}</div></fieldset>
      <fieldset class="cc-fs"><legend>What they can do inside the programs</legend>
        <label class="cc-f"><span>Start from</span><select name="preset" data-cc-preset>${PRESETS.map(([k, l]) => `<option value="${k}"${k === pre ? ' selected' : ''}>${esc(l)}</option>`).join('')}<option value=""${pre ? '' : ' selected'}>Custom</option></select></label>
        <div class="cc-tblwrap"><table class="cc-tbl cc-lv"><thead><tr><th>Area</th><th>They can</th></tr></thead><tbody>
          ${AREAS.map(([k, l, hint]) => `<tr><td><b>${esc(l)}</b><small>${esc(hint)}</small></td><td><select name="lv_${k}" aria-label="${esc(l)}">${LEVELS.map(([n, t]) => `<option value="${n}"${n === (lv[k] || 0) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></td></tr>`).join('')}
        </tbody></table></div>${lockAdmin ? '' : ''}</fieldset>`;
  }
  function addPerson(model, ctx, f) {
    const back = `<button type="button" class="cc-crumb" data-cc-act="add-close">${ic('back')} People</button>`;
    if (f.done && f.done.email) { const d = f.done;
      return `${back}${headHtml(d.emailed ? `Invitation sent to ${d.name}` : `${d.name}’s new link`, d.emailed ? `We emailed <b>${esc(d.email)}</b>. The link works once, until ${esc(day(d.expires))}.` : `The earlier link no longer works. This one works once, until ${esc(day(d.expires))}.`)}
        <div class="cc-g2"><section class="cc-panel"><h2 class="cc-pt"><span>Their link</span></h2>
          <p class="cc-p">${d.emailed ? 'If the email doesn’t arrive, copy the link and send it another way (text or chat).' : 'Send it to them by text or chat.'} It only works for <b>${esc(d.email)}</b>.</p>
          <div class="cc-frow">${btn('Copy the link', `data-cc-act="copy" data-text="${esc(d.link)}"`)}</div>
          ${note('Riyeser never asks for a password in an invitation. Don’t post the link in a public place.', 'shield')}</section>
        ${panel(`What ${d.name} does`, `<ol class="cc-steps"><li>Open the link${d.emailed ? ' in the email' : ''}.</li><li><b>Log in</b> with ${esc(d.email)}, or make a free account with it and confirm the email.</li><li>Choose <b>Accept</b>. They’re in, with the programs and access you chose.</li></ol>
          <p class="cc-p">Then they log in to <b>Riyeser Central</b> on their PC and see only the programs you chose. Their user is held for them until then, and freed if the invitation runs out or you cancel it.</p>`)}</div>
        <div class="cc-frow">${btn(`${ic('plus')} Add another person`, 'data-cc-act="person-add"', 's')}<span class="cc-grow"></span>${btn('Done', 'data-cc-act="add-close"')}</div>`; }
    if (f.done) { const d = f.done;
      return `${back}${headHtml(`${d.name}’s join code`, `Give this to ${esc(d.name)}. It works once, until ${esc(day(d.expires))}.`)}
        <div class="cc-g2"><section class="cc-panel"><h2 class="cc-pt"><span>Their code</span></h2>
          <p class="cc-joincode" data-cc-code>${esc(d.code)}</p>
          <div class="cc-frow">${btn('Copy', `data-cc-act="copy" data-text="${esc(d.code)}"`)}${btn('Print', `data-cc-act="code-print" data-code="${esc(d.code)}" data-name="${esc(d.name)}" data-expires="${esc(d.expires)}"`, 's')}</div>
          ${note('Give it to them in person, by text or on paper. Riyeser never asks for a password with a code.', 'shield')}</section>
        ${panel(`What ${d.name} does with it`, `<ol class="cc-steps"><li><b>Open Riyeser Central</b> on their PC (free from riyeser.com), or go to <b>riyeser.com/account</b> on a phone.</li>
          <li><b>Log in</b>, or make a free account with their own email.</li><li>Choose <b>Join</b> (“Join an existing company” in Riyeser Central) and type the code.</li></ol>
          <p class="cc-p">That sends you a request to join: approve it under <b>Join requests</b>, and they’re in with the programs and access you chose. Then you’ll see them under <b>Everyone</b>, and the code under <b>Invitations &amp; codes</b> shows who used it. Declining the request cancels the code.</p>`)}</div>
        <div class="cc-frow">${btn(`${ic('plus')} Add another person`, 'data-cc-act="person-add"', 's')}<span class="cc-grow"></span>${btn('Done', 'data-cc-act="add-close"')}</div>`; }
    const v = f.typed || {};
    return `${back}${headHtml('Add a person', model.seats ? 'Set up what they can open and do. Riyeser emails them an invitation, or makes a one-time join code.' : 'Set up what they can open and do. Riyeser makes a one-time join code for them.')}
      <form class="cc-panel cc-form" data-cc-form="add" novalidate>
        <div class="cc-g2 tight"><label class="cc-f"><span>Their full name <small>(as everyone will see it)</small></span><input name="name" maxlength="60" autocomplete="off" value="${esc(v.name || '')}" placeholder="For example Ana Kioa"></label>
          <label class="cc-f"><span>Job role</span><select name="job">${JOBS.map(([k, l]) => `<option value="${k}"${k === (v.job || 'staff') ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
        ${model.seats ? `<fieldset class="cc-fs"><legend>How they get in</legend>
          <label class="cc-check sm"><input type="radio" name="how" value="email"${v.how === 'code' ? '' : ' checked'}><span><b>Email them an invitation</b><small>They open the link, log in with that email, and they’re in.</small></span></label>
          <label class="cc-check sm"><input type="radio" name="how" value="code"${v.how === 'code' ? ' checked' : ''}><span><b>Make a join code to give them</b><small>For someone without email: print it or read it out.</small></span></label>
          <label class="cc-f" data-cc-email${v.how === 'code' ? ' style="display:none"' : ''}><span>Their email</span><input name="email" type="email" maxlength="254" autocomplete="off" inputmode="email" value="${esc(v.email || '')}" placeholder="ana@example.com"></label></fieldset>
          ${seatWarn(model, ctx)}` : ''}
        <label class="cc-check"><input type="checkbox" name="admin"${ctx.owner ? '' : ' disabled'}><span><b>Admin</b><small>Can open the Control centre and change people, branches and PCs. Never billing. ${ctx.owner ? 'For your IT person.' : 'Only the owner can make someone an admin.'}</small></span></label>
        ${(model.branches || []).length ? `<fieldset class="cc-fs"><legend>Branches</legend>${model.branches.map((b) => `<label class="cc-check sm"><input type="checkbox" name="br" value="${esc(b.id)}"><span>${esc(b.name)}</span></label>`).join('')}</fieldset>` : ''}
        ${accessFields(null, v.job || 'staff')}
        <label class="cc-f cc-ext"><span>Phone extension <small>(optional: only if they use the office phones)</small></span><input name="ext" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="For example 105"></label>
        ${note('No username or password to make here: when they use the code, they log in with their own email and choose their own password. Nobody else ever sees it.', 'lock')}
        ${f.error ? `<p class="cc-err" role="alert">${esc(f.error)}</p>` : ''}
        <div class="cc-frow">${btn('Cancel', 'data-cc-act="add-close"', 's')}<span class="cc-grow"></span><button class="cc-btn"${f.busy ? ' disabled' : ''}>${f.busy ? 'Working…' : model.seats ? 'Add them' : 'Make their join code'}</button></div></form>`;
  }
  /** "Users & licences": what each plan has, who is using it, what's held for invitations, and what's free. */
  const planState = (p) => (!p.on ? pill('Off', '') : p.paid ? pill('Paid', 'ok') : pill('Free trial', 'acc'));
  function seatWarn(model, ctx) {
    const full = ((model.seats || {}).plans || []).filter((p) => p.on && p.assigned + p.reserved >= p.seats);
    if (!full.length) return '';
    return `<div class="cc-seatwarn" role="status">${note(`<b>${esc(full.map((p) => p.name).join(' and '))} ${full.length === 1 ? 'is' : 'are'} full</b> (${full.map((p) => `${p.assigned + p.reserved} of ${p.seats}`).join(', ')}). You can still add an accountant (free), or someone who only uses the other plan’s programs. ${ctx.owner ? 'To add more, buy another user first.' : 'Ask the owner to buy another user.'}`, 'info')}${ctx.owner ? `<div class="cc-frow">${btn(`${ic('plus')} Buy more users`, 'data-cc-act="bill-add" data-mode="people"', 's')}</div>` : ''}</div>`;
  }
  function licences(model, ctx) {
    const s = model.seats;
    if (!s) return `<div class="cc-panel">${empty('Users & licences isn’t ready yet', 'Riyeser’s server needs its next update first. People and join codes still work.')}</div>`;
    const bar = (p) => { const t = Math.max(p.seats, p.assigned + p.reserved, 1); const w = (n) => `${Math.round((n / t) * 1000) / 10}%`;
      return `<div class="cc-seatbar" role="img" aria-label="${esc(`${p.assigned} in use, ${p.reserved} held for invitations, ${Math.max(0, p.seats - p.assigned - p.reserved)} free, of ${p.seats}`)}"><i class="u" style="width:${w(p.assigned)}"></i><i class="r" style="width:${w(p.reserved)}"></i></div>`; };
    const card = (p) => { const free = Math.max(0, p.seats - p.assigned - p.reserved);
      return `<section class="cc-panel cc-seat"><h2 class="cc-pt"><span>${esc(p.name)}</span><span class="cc-ptr">${planState(p)}</span></h2>
        ${p.on ? `<p class="cc-seatn"><b>${free}</b> <span>${free === 1 ? 'user' : 'users'} free of ${p.seats}</span></p>${bar(p)}
        <dl class="cc-seatkv"><div><dt>Bought</dt><dd>${p.seats} <small>(${p.included} included${p.seats > p.included ? `, ${p.seats - p.included} extra` : ''})</small></dd></div><div><dt><i class="cc-sw u"></i>In use</dt><dd>${p.assigned}</dd></div><div><dt title="Held for waiting invitations and codes"><i class="cc-sw r"></i>Held</dt><dd>${p.reserved}</dd></div><div><dt><i class="cc-sw f"></i>Free</dt><dd>${free}</dd></div></dl>`
        : '<p class="cc-p cc-meta">No program in this plan is on a free trial or paid, so there’s nothing to count.</p>'}</section>`; };
    const names = Object.fromEntries((model.people || []).map((p) => [p.id, p]));
    const planNames = { business: 'Business Suite', pro: 'Pro Tools' };
    const rows = (s.people || []).map((x) => ({ ...x, p: names[x.id] })).filter((x) => x.p);
    const waiting = (model.invites || []).filter((c) => c.open);
    return `<div class="cc-g2">${(s.plans || []).map(card).join('')}</div>
      <div class="cc-frow">${btn(`${ic('plus')} Add a person`, 'data-cc-act="person-add"')}${ctx.owner ? btn(`${ic('plus')} Buy more users`, 'data-cc-act="bill-add" data-mode="people"', 's') : ''}</div>
      ${panel('Who uses which plan', `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Person</th><th>Uses a user in</th></tr></thead><tbody>
        ${rows.map((x, i) => `<tr><td><span class="cc-cell">${avatar(x.p.name, i)}<span><b>${esc(x.p.name)}</b><small>${esc(x.p.role === 'owner' ? 'Owner' : jobName(x.p.job))}</small></span></span></td><td>${x.free ? pill('Free: the accountant', 'ok') : x.plans.length ? x.plans.map((k) => pill(planNames[k] || k, 'acc')).join(' ') : pill('Free programs only')}</td></tr>`).join('') || `<tr><td colspan="2">${empty('Nobody yet')}</td></tr>`}
        ${waiting.map((c, i) => `<tr><td><span class="cc-cell">${avatar(c.name, i + rows.length)}<span><b>${esc(c.name)}</b><small>${esc(c.email || 'Join code')} · waiting until ${esc(day(c.expires))}</small></span></span></td><td>${pill('Held', 'warn')}</td></tr>`).join('')}
      </tbody></table></div>`, { sub: `${plural(rows.length, 'person', 'people')}${waiting.length ? `, ${waiting.length} waiting` : ''}` })}
      <div class="cc-g2">${panel('Tills and PCs', `<div class="cc-kv"><span>POS tills (Business Suite)</span><b>${esc(String((s.tills || {}).total || 0))} <small>(${esc(String((s.tills || {}).included || 0))} included)</small></b></div>
        <div class="cc-kv"><span>PCs linked to the business</span><b>${esc(String(s.devices || 0))}</b></div>
        <p class="cc-p cc-meta">Tills and PCs are counted separately from users. Linking a PC is under Devices.</p>`)}
      ${panel('How users are counted', `<ul class="cc-ul"><li>Each plan includes <b>${esc(String(((s.plans || [])[0] || {}).included || 5))} users</b>. ${ctx.owner ? `Extra users are <b>US$${esc(String(s.extra_user_price || 5))} a month each, per plan</b>.` : 'The owner buys extra users, per plan.'}</li>
        <li>The <b>owner</b> counts. <b>One accountant</b> (job role Bookkeeper) is free.</li><li>Someone who uses programs from both plans uses one user in each.</li>
        <li>A waiting invitation or join code holds a user for 7 days. Cancel it to free the user.</li><li>Nobody already in the business is ever removed by these numbers.</li></ul>`)}</div>`;
  }
  function codes(model, ctx) {
    if (!model.invites) return `<div class="cc-panel">${empty('Join codes aren’t ready yet', 'Riyeser’s server needs its next update first. Until then, give people the Company ID and approve them under Join requests.')}</div>`;
    const names = Object.fromEntries((model.people || []).map((p) => [p.id, p.name]));
    const list = model.invites;
    if (!list.length) return `<div class="cc-panel">${empty('No invitations or codes yet', 'Choose Add a person: Riyeser emails them an invitation, or makes a code, with their programs and access already set.')}</div>`;
    const state = (c) => (c.usedAt ? pill(`${c.email ? 'Accepted' : 'Used'} by ${names[c.usedBy] || c.name}`, 'ok') : c.cancelled ? pill('Cancelled') : c.open ? pill(`Waiting · until ${day(c.expires)}`, 'acc') : pill('Ran out', 'warn'));
    return `<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>For</th><th>Code</th><th class="cc-hide-s">Made</th><th>Status</th><th><span class="cc-sr">Actions</span></th></tr></thead><tbody>
      ${list.map((c, i) => `<tr><td><span class="cc-cell">${avatar(c.name, i)}<span><b>${esc(c.name)}</b><small>${esc([jobName(c.job), c.admin ? 'Admin' : '', c.programs ? plural(c.programs.length, 'program') : 'Every program'].filter(Boolean).join(' · '))}</small></span></span></td>
        <td>${c.email ? `<span class="cc-cell">${ic('send')}<span><b>Email invitation</b><small>${esc(c.email)}${c.sent ? ` · sent ${plural(c.sent, 'time')}` : ''}</small></span></span>` : `<code class="cc-mono">${esc(c.code)}</code>`}</td><td class="cc-hide-s">${esc(ago(c.at, ctx.now))}</td><td>${state(c)}${c.usedAt ? `<small class="cc-meta"> ${esc(day(c.usedAt))}</small>` : ''}</td>
        <td class="cc-r">${c.open ? btn('Edit', `data-cc-act="inv-edit" data-id="${esc(c.id)}"`, 's') : ''}${c.email && !c.usedAt && !c.cancelled ? btn('Resend', `data-cc-act="inv-resend" data-id="${esc(c.id)}" data-name="${esc(c.name)}"`, 's') + btn('New link', `data-cc-act="inv-link" data-id="${esc(c.id)}" data-name="${esc(c.name)}"`, 's') : ''}${c.open ? (c.email ? '' : btn('Copy', `data-cc-act="copy" data-text="${esc(c.code)}"`, 's') + btn('Copy link', `data-cc-act="copy" data-what="joinlink" data-text="${esc(JOIN_URL + encodeURIComponent(c.code))}" title="A link that opens Riyeser with this code filled in"`, 's')) + btn('Cancel', `data-cc-act="code-cancel" data-id="${esc(c.id)}" data-name="${esc(c.name)}" data-kind="${c.email ? 'invitation' : 'code'}"`, 's danger') : ''}</td></tr>`).join('')}
      </tbody></table></div>
      ${list.some((c) => c.open && !c.email) ? note('<b>Where they type a join code:</b> on riyeser.com/account (or in Riyeser Link Chat) choose <b>Have a join code?</b> under Log in, or in Riyeser Central choose <b>Join an existing company</b>. Or send them the <b>Copy link</b>: it opens with the code filled in. Then you approve them under Join requests.') : ''}
      ${note('Each invitation or code works once, for 7 days. An email invitation only works for the email it was sent to, after they confirm it. <b>Resend</b> or <b>New link</b> makes a fresh link and the old one stops working. <b>Cancel</b> stops it straight away and frees its user.')}`;
  }
  /** Edit a waiting invitation or join code (owner, 7 Dec 2026: a wrong email or name couldn't be fixed). A new email cancels the
   *  old invitation and sends a new one; the rest is changed in place. */
  function invEdit(c, model, ctx, state) {
    const v = state.invForm || {};
    const some = !!(c.programs && c.programs.length);
    return `<button type="button" class="cc-crumb" data-cc-act="inv-edit-close">${ic('back')} Invitations &amp; codes</button>
      ${headHtml(`Edit ${c.email ? 'the invitation for' : 'the join code for'} ${c.name}`, c.email ? 'Change their name, email, job role or programs. A new email cancels the old invitation and sends a fresh one.' : `Code ${c.code}. Change their name, job role or programs. The code stays the same.`)}
      <form class="cc-panel cc-form" data-cc-form="invedit" data-id="${esc(c.id)}" novalidate>
        <div class="cc-g2 tight"><label class="cc-f"><span>Their full name</span><input name="name" maxlength="60" autocomplete="off" value="${esc(v.name != null ? v.name : c.name)}"></label>
          <label class="cc-f"><span>Job role</span><select name="job">${JOBS.map(([k, l]) => `<option value="${k}"${k === (v.job || c.job) ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
        ${c.email ? `<label class="cc-f"><span>Their email</span><input name="email" type="email" maxlength="254" autocomplete="off" inputmode="email" value="${esc(v.email != null ? v.email : c.email)}"></label>` : ''}
        <label class="cc-check"><input type="checkbox" name="admin"${(v.admin != null ? v.admin : c.admin) ? ' checked' : ''}${ctx.owner ? '' : ' disabled'}><span><b>Admin</b><small>${ctx.owner ? 'For your IT person.' : 'Only the owner can make someone an admin.'}</small></span></label>
        <fieldset class="cc-fs"><legend>Programs they can open</legend>
          <label class="cc-check sm"><input type="radio" name="progmode" value="all"${some ? '' : ' checked'}><span><b>Every program the business has</b></span></label>
          <label class="cc-check sm"><input type="radio" name="progmode" value="some"${some ? ' checked' : ''}><span><b>Only the ones I tick</b></span></label>
          <div class="cc-pprogs" data-cc-progs${some ? '' : ' style="display:none"'}>${PERSON_PROGS.map(([id, name, pc]) => `<label class="cc-check sm"><input type="checkbox" name="prog" value="${id}"${(c.programs || []).includes(id) ? ' checked' : ''}>${chip(pc)}<span>${esc(name)}</span></label>`).join('')}</div></fieldset>
        ${v.error ? `<p class="cc-err" role="alert">${esc(v.error)}</p>` : ''}
        <div class="cc-frow">${btn('Cancel', 'data-cc-act="inv-edit-close"', 's')}<span class="cc-grow"></span><button class="cc-btn"${v.busy ? ' disabled' : ''}>${v.busy ? 'Saving…' : 'Save changes'}</button></div></form>`;
  }
  function person(p, model, ctx, mode) {
    const owner = p.role === 'owner'; const me = p.id === (model.me || {}).id; const mine = (model.branches || []).filter((b) => (b.people || []).includes(p.id)).map((b) => b.id);
    const canRemove = !owner && !me && (p.role !== 'admin' || ctx.owner); const a = model.access ? model.access[p.id] || { programs: null, levels: null } : null;
    const canAccess = a && !owner && (p.role !== 'admin' || ctx.owner);
    const joined = a && a.joinedWith ? ` · joined with code ${esc(a.joinedWith)}` : p.joined ? ` · joined ${esc(day(p.joined))}` : '';
    return `<button type="button" class="cc-crumb" data-cc-person="">${ic('back')} People</button>
      ${headHtml(p.name, `${esc(owner ? 'Owner' : jobName(p.job))}${p.role === 'admin' ? ' · Admin' : ''}${p.ext ? ` · extension ${esc(p.ext)}` : ''}${joined}`)}
      <div class="cc-g2">
        <form class="cc-panel cc-form" data-cc-form="person" data-id="${esc(p.id)}"><h2 class="cc-pt"><span>Name, job and access</span></h2>
          <label class="cc-f"><span>Name <small>(as everyone sees it)</small></span><input name="name" maxlength="60" autocomplete="off" value="${esc(p.name)}" data-was="${esc(p.name)}"${owner && !ctx.owner ? ' disabled' : ''}></label>
          ${p.email ? `<div class="cc-kv"><span>Log-in email</span><b>${esc(p.email)}</b></div>` : ''}<p class="cc-p cc-meta">${me ? 'To change your log-in email: Settings → Your details → Change my email.' : 'Their log-in email belongs to their own Riyeser account: they change it themselves in Settings → Your details → Change my email.'}</p>
          ${owner ? '<p class="cc-p">The owner can do everything, and can’t be made an admin or staff here.</p>' : `<label class="cc-f"><span>Job role</span><select name="job">${JOBS.map(([k, l]) => `<option value="${k}"${k === p.job ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="cc-check"><input type="checkbox" name="admin"${p.role === 'admin' ? ' checked' : ''}${ctx.owner ? '' : ' disabled'}><span><b>Admin</b><small>Can open the Control centre and change people, branches and PCs. Never billing. ${ctx.owner ? 'For the owner’s IT person.' : 'Only the owner can change this.'}</small></span></label>`}
          ${(model.branches || []).length ? `<fieldset class="cc-fs"><legend>Branches</legend>${model.branches.map((b) => `<label class="cc-check sm"><input type="checkbox" name="br" value="${esc(b.id)}"${mine.includes(b.id) ? ' checked' : ''}><span>${esc(b.name)}</span></label>`).join('')}</fieldset>` : ''}
          <div class="cc-frow">${canRemove ? btn('Remove from the business', `data-cc-act="person-remove" data-id="${esc(p.id)}" data-name="${esc(p.name)}"`, 'danger') : ''}<span class="cc-grow"></span><button class="cc-btn">Save</button></div></form>
        ${!a ? panel('What this person can do', `${note('<b>Job roles are labels for now.</b> Choosing “Bookkeeper” or “Sales” doesn’t yet change what the person can open or do inside a program. Today everyone who can open a program can use all of it.')}
          <div class="cc-li"><span class="cc-ib">${ic('grid')}</span><div class="cc-t"><b>Privileges inside each program</b><small>Comes with Riyeser’s next server update.</small></div>${planned()}</div>`)
        : owner ? panel('What this person can do', '<p class="cc-p">The owner can open every program and do everything in it. That can’t be changed.</p>')
        : !canAccess ? panel('What this person can do', `<p class="cc-p">${esc(progsCell(p, a).replace(/<[^>]+>/g, '') || 'Every program')}.</p><p class="cc-p">Only the owner can change an admin’s access.</p>`)
        : `<form class="cc-panel cc-form" data-cc-form="access" data-id="${esc(p.id)}"><h2 class="cc-pt"><span>Programs and what they can do</span></h2>
          ${a.levels ? '' : note('Not set here yet: until you save, each program uses what it already had for this person.')}
          ${accessFields(a, p.job)}
          ${note('Programs on PCs linked to the business follow this, and say “Set in Riyeser Central → People”. A program used on its own, not linked, keeps its own Users & roles.')}
          <div class="cc-frow"><span class="cc-grow"></span><button class="cc-btn">Save programs and access</button></div></form>`}
      </div>`;
  }
  function requests(model, ctx) {
    const reqs = model.requests || []; const code = (model.business || {}).code;
    // where a request comes from, in plain words, always on top (the owner: "it needs to be very obvious")
    const where = `<section class="cc-panel cc-where"><h2 class="cc-pt"><span>Where join requests come from</span></h2>
      <ol class="cc-steps"><li>Someone types your <b>Company ID</b>${code ? ` (<code class="cc-mono">${esc(code)}</code>)` : ''}, a branch code or a join code you made in <b>Riyeser Central → Join an existing company</b>, or at <b>riyeser.com/account</b>. Every code asks first: nobody gets in with a code alone.</li>
        <li>Their request shows here, with their name, email and note. Nothing is given to them yet.</li>
        <li>You choose their job and branch, then <b>Approve</b> or <b>Decline</b>. After approving, set their programs and access under <b>Everyone → Manage</b>. A request made with a join code (its note says so) is approved with what the code says.</li></ol>
      ${model.invites ? `<p class="cc-p">Quicker: <b>Add a person</b> makes a one-time code with their programs and access already set, so approving it is one click.</p><div class="cc-frow">${btn(`${ic('plus')} Add a person`, 'data-cc-act="person-add"', 's')}${code ? btn('Copy Company ID', 'data-cc-act="invite"', 's') : ''}</div>` : ''}</section>`;
    if (!reqs.length) return `${where}<div class="cc-panel">${empty('Nobody is waiting', 'When someone asks to join with your Company ID, they show here.')}</div>`;
    return where + reqs.map((r, i) => { const br = (model.branches || []).find((b) => b.id === r.branchId);
      return `<form class="cc-panel cc-form cc-req" data-cc-form="join" data-id="${esc(r.id)}"><div class="cc-cell">${avatar(r.name, i)}<div class="cc-t"><b>${esc(r.name)}</b><small>${esc([r.email, br ? `asked for ${br.name}` : '', ago(r.at, ctx.now)].filter(Boolean).join(' · '))}</small></div></div>
        ${r.note ? `<p class="cc-quote">“${esc(r.note)}”</p>` : ''}
        <div class="cc-g2 tight"><label class="cc-f"><span>Job role</span><select name="job">${JOBS.map(([k, l]) => `<option value="${k}"${k === 'staff' ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="cc-check"><input type="checkbox" name="admin"${ctx.owner ? '' : ' disabled'}><span><b>Admin</b><small>${ctx.owner ? 'Only for your IT person.' : 'Only the owner can make someone an admin.'}</small></span></label></div>
        ${(model.branches || []).length ? `<fieldset class="cc-fs"><legend>Branches</legend>${model.branches.map((b) => `<label class="cc-check sm"><input type="checkbox" name="br" value="${esc(b.id)}"${b.id === r.branchId ? ' checked' : ''}><span>${esc(b.name)}</span></label>`).join('')}</fieldset>` : ''}
        <div class="cc-frow"><span class="cc-grow"></span>${btn('Decline', `data-cc-act="join-decline" data-id="${esc(r.id)}" data-name="${esc(r.name)}"`, 's')}<button class="cc-btn">Approve</button></div></form>`; }).join('');
  }

  // ---------------------------------------------------------------- Applications
  function applications(model, ctx, state) {
    const mode = modeOf(model, ctx); const tab = state.tab === 'thispc' && ctx.host === 'central' ? 'thispc' : 'plan';
    const head = headHtml('Applications', 'The programs on your plan, and where each one is installed');
    const tabs = tabsHtml('applications', tab, ctx, mode);
    if (tab === 'thispc') { const pc = model.thisPc || { programs: [] };
      // Repair, Uninstall… and Install here too, not only in the home screen's ⋯ menu (owner, 7 Dec 2026); never for Central itself
      const acts = (p) => (ctx.host !== 'central' || p.id === 'central' ? '' : p.missing ? btn('Install', `data-cc-act="app-install" data-id="${esc(p.id)}"`, 'sm')
        : `${btn('Repair', `data-cc-act="app-repair" data-id="${esc(p.id)}"`, 's sm')}${btn('Uninstall…', `data-cc-act="app-uninstall" data-id="${esc(p.id)}"`, 's sm')}`);
      return `${head}${tabs}<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Program</th><th>On this PC</th><th>Newest</th><th>Status</th><th></th></tr></thead><tbody>
        ${pc.programs.map((p) => `<tr><td><span class="cc-cell">${chip(p.id)}<b>${esc(p.name)}</b></span></td><td>${p.missing ? 'Not installed' : esc(p.version || '—')}</td><td>${esc(p.latest || '—')}</td><td>${p.missing ? pill('Not on this PC') : p.update ? pill('Update ready', 'warn') : p.latest ? pill('Up to date', 'ok') : pill('Installed')}</td><td class="cc-acts">${acts(p)}</td></tr>`).join('') || `<tr><td colspan="5">${empty('No programs on this PC yet')}</td></tr>`}</tbody></table></div>
        <div class="cc-frow">${btn('Add a program', 'data-view="apps"', 's')}${go('Updates for this PC', 'devices', 'updates')}</div>
        ${note('Repair installs a program again over the top and keeps your information. Uninstall removes it from this PC; your records stay on this PC and in your backups. Installing a program on other PCs from here is ' + planned() + '.')}`; }
    const plan = model.plan; const per = model.pcs ? perProgram(model.pcs) : null; const pcCount = (id) => (per ? (per.find((x) => x.id === id) || { pcs: 0 }).pcs : null);
    const rows = plan ? MODS.filter(([k]) => (plan.rows || []).some((r) => r.id === k)).map(([k, name, pid]) => { const r = plan.rows.find((x) => x.id === k); const n = pcCount(pid);
      return `<tr><td><span class="cc-cell">${chip(pid)}<b>${esc(name)}</b></span></td><td>${pill(r.text, r.tone === 'ok' ? 'ok' : r.tone === 'bad' ? 'bad' : r.tone === 'warn' ? 'warn' : '')}</td>
        <td class="cc-hide-s">${esc(r.seats || '—')}</td><td>${n == null ? '—' : n ? `On ${plural(n, 'PC')}` : 'Not installed'}</td></tr>`; }).join('') : '';
    return `${head}${tabs}
      ${plan ? `<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Program</th><th>On your plan</th><th class="cc-hide-s">People</th><th>Installed</th></tr></thead><tbody>${rows || `<tr><td colspan="4">${empty('No paid programs yet', 'The free programs are always free.')}</td></tr>`}</tbody></table></div>
        <p class="cc-p cc-meta">${esc(plan.people || '')}${plan.billing ? ` · billed ${esc(plan.billing)}` : ''}${plan.checked ? ` · checked ${esc(plan.checked)}` : ''}</p>`
        : (ctx.biz ? offlineCard('Your plan', ctx) : panel('Your plan', `<p class="cc-p">${esc((model.thisPc && model.thisPc.licence) || 'This PC isn’t linked to an online business.')}</p>`))}
      ${panel('Always free', `<div class="cc-free">${FREE.map(([id, name]) => `<span class="cc-cell">${chip(id)}<span><b>${esc(name)}</b>${pcCount(id) ? `<small>On ${plural(pcCount(id), 'PC')}</small>` : ''}</span></span>`).join('')}</div>`)}
      <div class="cc-frow">${ctx.host === 'central' ? btn('Plan details', 'data-lic="open"', 's') + btn('Check now', 'data-lic="refresh"', 's') : ''}${ctx.owner && ctx.online ? btn('Add programs or people', 'data-cc-go="billing"') : ''}</div>
      ${note(`${ctx.owner ? '' : 'Only the owner can pay for programs or change the plan. '}Giving a program to one person or a group, and installing it on other PCs from here, are ${planned()}.`)}`;
  }


  // ---------------------------------------------------------------- Devices
  function devices(model, ctx, state) {
    const mode = modeOf(model, ctx); const tabs0 = tabsOf('devices', ctx, mode).filter((t) => !t.planned);
    const tab = tabs0.some((t) => t.id === state.tab) ? state.tab : tabs0[0].id;
    const head = headHtml('Devices', ctx.biz ? 'Every PC linked to the business, with its programs and versions' : 'This PC’s updates and backups');
    const tabs = tabsHtml('devices', tab, ctx, mode, { pcs: model.pcs ? model.pcs.length : undefined });
    if (tab === 'updates') return `${head}${tabs}${ctx.host === 'central' ? '<div data-cc-slot="updates"></div>' : versionsByPc(model, ctx)}
      ${ctx.biz ? note(`When updates install is set on each PC for now${ctx.host === 'central' ? ' (this page sets it for this PC)' : ', in Riyeser Central → Control centre → Devices → Updates'}. One rule for every PC, with marked exceptions, is ${planned()}.`) : ''}`;
    if (tab === 'backups') return `${head}${tabs}${ctx.host === 'central' ? '<div data-cc-slot="backups"></div>' : panel('Backups', '<p class="cc-p">Every PC backs up its own Riyeser programs once a day into <b>Documents\\Riyeser</b> on that PC, and keeps the last 30. Back up, restore and open the folder from Riyeser Central on the PC itself.</p>')}
      ${ctx.biz ? note(`Seeing every PC’s backup status here is ${planned()}. A restore always happens at the PC it restores.`) : ''}`;
    if (!model.pcs) return `${head}${tabs}${offlineCard('The list of PCs', ctx)}`;
    const names = Object.fromEntries((model.people || []).map((p) => [p.id, p.name]));
    const q = String(state.q || '').trim().toLowerCase(); const list = model.pcs.filter((d) => !q || `${d.name} ${names[d.userId] || ''}`.toLowerCase().includes(q));
    const open = state.pc || '';
    return `${head}${tabs}
      <div class="cc-fbar"><label class="cc-find">${ic('search')}<input type="search" data-cc-filter="q" value="${esc(state.q || '')}" placeholder="Search PCs" aria-label="Search PCs" autocomplete="off"></label><span class="cc-fcnt" aria-live="polite">Showing ${list.length} of ${model.pcs.length}</span></div>
      <div class="cc-panel cc-tblwrap"><table class="cc-tbl cc-pcs"><thead><tr><th>PC</th><th class="cc-hide-s">Linked by</th><th>Central</th><th>Programs</th><th class="cc-hide-s">Last seen</th><th><span class="cc-sr">Actions</span></th></tr></thead><tbody>
        ${list.map((d) => `<tr${d.id === open ? ' class="cur"' : ''}><td><span class="cc-cell">${ic('pc')}<b>${esc(d.name)}</b>${d.thisPc ? ' <small class="cc-you">this PC</small>' : ''}</span></td><td class="cc-hide-s">${esc(names[d.userId] || '—')}</td><td>${esc(d.version || '—')}</td>
          <td><button type="button" class="cc-lnk" data-cc-pc="${esc(d.id === open ? '' : d.id)}" aria-expanded="${d.id === open}">${(d.programs || []).length ? plural(d.programs.length, 'program') : 'Not reported'}</button></td><td class="cc-hide-s">${esc(ago(d.lastSeen, ctx.now))}</td>
          <td class="cc-r">${btn('Remove', `data-cc-act="pc-remove" data-id="${esc(d.id)}" data-name="${esc(d.name)}"`, 'sm s')}</td></tr>
          ${d.id === open ? `<tr class="cc-sub-row"><td colspan="6"><div class="cc-progs">${(d.programs || []).map((p) => `<span class="cc-cell">${chip(p.id)}<span><b>${esc(progName(p.id))}</b><small>${esc(p.version || 'version not reported')}</small></span></span>`).join('') || '<span class="cc-meta">This PC hasn’t reported its programs yet. It does when Riyeser Central next checks in.</span>'}</div>
            <p class="cc-p cc-meta">${d.programsAt ? `Reported ${esc(ago(d.programsAt, ctx.now).toLowerCase())}. ` : ''}Linked ${esc(day(d.linkedAt))}${d.platform ? ` · ${esc(d.platform)}` : ''}.</p></td></tr>` : ''}`).join('') || `<tr><td colspan="6">${empty('No PCs match')}</td></tr>`}
      </tbody></table></div>
      ${note(`<b>Remove</b> unlinks a PC from the business: it stops getting the business’s plan and information until someone links it again. Nothing on the PC is deleted. Locking a lost PC, backup status and bulk actions are ${planned()}.`)}`;
  }
  function versionsByPc(model, ctx) {
    if (!model.pcs) return offlineCard('Versions on each PC', ctx);
    const per = perProgram(model.pcs.map((d) => ({ programs: [{ id: 'central', version: d.version }, ...(d.programs || []).filter((p) => p.id !== 'central')] })));
    return `<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Program</th><th>PCs</th><th>Versions in use</th></tr></thead><tbody>${per.map((p) => `<tr><td><span class="cc-cell">${chip(p.id)}<b>${esc(progName(p.id))}</b></span></td><td>${p.pcs}</td><td>${esc(p.versions.join(', ') || '—')}${p.versions.length > 1 ? ` ${pill('More than one version', 'warn')}` : ''}</td></tr>`).join('') || `<tr><td colspan="3">${empty('No PCs yet')}</td></tr>`}</tbody></table></div>
      <p class="cc-p cc-meta">From what each PC last reported. Each PC installs its own updates by itself, outside work hours.</p>`;
  }

  // ---------------------------------------------------------------- Security
  // Easier two-step log-in (owner, 5 Dec 2026): the business's log-in rules (model.twoStep.policy, from
  // two_step_policy_get) and emailed-code sign-ins to check (model.twoStep.alerts). Riyeser's server enforces the rules;
  // only the owner changes them, with a real code from their app and a reason (two_step_policy_set).
  const WINDOW_OPTS = [[0, 'Every time', 'A code every time management is unlocked, on every device.'], [8, '8 hours', 'Recommended. A trusted PC or browser asks again after a working day.'],
    [24, '1 day', 'A trusted PC or browser asks once a day.'], [168, '7 days', 'A trusted PC or browser asks once a week. Only for PCs in a locked office.']];
  const windowLabel = (h) => (WINDOW_OPTS.find((w) => w[0] === Number(h)) || [0, `${h} hours`])[1];
  /** The log-in rules form as it stands: { required, window, email, why }. */
  function readTwoStep(form) {
    const val = (n) => { const x = form.querySelector(`[name="${n}"]:checked`); return x ? x.value : null; };
    return { required: val('required') !== 'false', window: Number(val('window') ?? 8), email: !!(form.querySelector('[name="email"]') || {}).checked, why: String((form.querySelector('[name="why"]') || {}).value || '') };
  }
  function signinRulesForm(ts, ctx, state) {
    const p = ts.policy; const f = state.tsForm || {};
    const req = f.required != null ? f.required : p.admins_required; const win = f.window != null ? Number(f.window) : Number(p.code_window_hours); const em = f.email != null ? f.email : p.email_codes;
    const off = !p.can_change || !p.can_change_now;
    const radio = (name, val, cur, title, sub, extra = '') => `<label class="cc-check${String(cur) === String(val) ? ' on' : ''}"><input type="radio" name="${name}" value="${val}"${String(cur) === String(val) ? ' checked' : ''}${off ? ' disabled' : ''}><span><b>${title}</b><small>${sub}</small>${extra}</span></label>`;
    const warn = `<span class="cc-tswarn" role="note">${ic('info')}<span>Admins without two-step log-in can manage people, access and settings with just their password. If that password is guessed or stolen, someone else can too. Billing and these rules still need a code.</span></span>`;
    return `<form class="cc-panel cc-tsform" data-cc-form="twostep">
      ${!p.can_change ? note('Only the business’s owner can change these. Ask them if something should be different.', 'lock')
        : !p.can_change_now ? `<div class="cc-tsneed">${note('To change these, type a code from your authenticator app first. A trusted device or an emailed code isn’t enough for this.', 'lock')}${btn(`${ic('shield')} Type a code`, 'data-cc-act="twostep-code"', 's')}</div>` : ''}
      <fieldset class="cc-fs"><legend>Two-step log-in for owners and admins</legend>
        ${radio('required', 'true', req ? 'true' : 'false', 'Required (recommended)', 'Owners and admins need a code from their authenticator app (or a trusted device, a backup code or an emailed code) to manage the business.')}
        ${radio('required', 'false', req ? 'true' : 'false', 'Optional', 'Each owner or admin chooses. Once someone turns it on, it’s always needed for them.', req ? '' : warn)}</fieldset>
      <fieldset class="cc-fs"><legend>How often a trusted PC or browser asks for a code</legend>
        <div class="cc-tswin">${WINDOW_OPTS.map(([v, t, sub]) => radio('window', v, win, t, sub)).join('')}</div>
        <p class="cc-p cc-meta">When someone types a code they can tick “Trust this PC/browser for 30 days”. It then doesn’t ask again until this time has passed since their last code. Anyone can remove their trusted devices in Riyeser Link Chat, under Settings → Login and security.</p></fieldset>
      <fieldset class="cc-fs"><legend>Email codes</legend>
        <label class="cc-check"><input type="checkbox" name="email" value="1"${em ? ' checked' : ''}${off ? ' disabled' : ''}><span><b>Allow “Can’t use your app? Email me a code”</b>
          <small>Only after the password, a few times an hour, and never in the week after a password reset. You and your admins are told each time someone uses one.${p.email_ready ? '' : ' <b>Not available yet:</b> Riyeser hasn’t switched on instant email sending, so nobody sees the option until it has.'}</small></span></label></fieldset>
      <label class="cc-f cc-why"><span>Why are you changing this?</span><input name="why" maxlength="300" placeholder="For example: Tevita has no smartphone" value="${esc(f.why || '')}"${off ? ' disabled' : ''}><small>It goes in the audit log with what changed.</small></label>
      ${f.error ? `<p class="cc-err" role="alert">${esc(f.error)}</p>` : ''}
      <div class="cc-frow"><button type="submit" class="cc-btn"${off || f.busy ? ' disabled' : ''}>${f.busy ? 'Saving…' : 'Save the log-in rules'}</button></div>
      ${p.updated_at ? `<p class="cc-p cc-meta">Last changed ${esc(ago(p.updated_at, ctx.now))}${p.updated_by ? ` by ${esc(p.updated_by)}` : ''}.</p>` : ''}</form>`;
  }
  function security(model, ctx, state) {
    const mode = modeOf(model, ctx); const tab = ['audit', 'signin'].includes(state.tab) ? state.tab : 'overview';
    const head = headHtml('Security', 'Who can run the business’s systems, how they log in, and a record of every change that nobody can alter', ctx.locked === false ? '' : btn(`${ic('lock')} Lock now`, 'data-cc-act="lock"', 's'));
    const tabs = tabsHtml('security', tab, ctx, mode);
    const names = Object.fromEntries((model.people || []).map((p) => [p.id, p.name]));
    const rows = (list) => list.map((h) => { const l = auditLine(h, names); return `<tr><td>${esc(ago(h.at, ctx.now))}</td><td><b>${esc(l.who)}</b><small class="cc-sub">${esc(l.what)}${l.about ? ` · ${esc(l.about)}` : ''}${l.changed ? ` (${esc(l.changed)})` : ''}</small></td><td>${pill('Recorded', 'ok')}</td></tr>`; }).join('');
    const table = (list) => `<table class="cc-tbl cc-audit"><thead><tr><th>When</th><th>Who and what</th><th>Outcome</th></tr></thead><tbody>${rows(list) || `<tr><td colspan="3">${empty('Nothing yet')}</td></tr>`}</tbody></table>`;
    if (tab === 'audit') return `${head}${tabs}${model.audit ? `<div class="cc-panel cc-tblwrap">${table(model.audit)}</div><p class="cc-p cc-meta">The newest ${model.audit.length} changes. The record is written by Riyeser’s database itself: nobody can edit or delete it. Passwords and private content are never recorded. Refused attempts, old and new values for every change, and export are ${planned()}.</p>` : offlineCard('The audit log', ctx)}`;
    const ts = model.twoStep || {}; const p = ts.policy;
    if (tab === 'signin') return `${head}${tabs}${p ? signinRulesForm(ts, ctx, state) : ts.off ? `<div class="cc-panel">${empty('Not available yet', 'Riyeser’s server needs its latest update for log-in rules. Until then, owners and admins always need a code from their app.')}</div>` : offlineCard('The log-in rules', ctx)}`;
    const ppl = model.people; const admins = ppl ? ppl.filter((x) => x.role !== 'member') : null;
    const without = p && Array.isArray(p.without) ? p.without : null; const alerts = ts.alerts || [];
    const rule = (ok, title, sub, right) => `<div class="cc-li"><span class="cc-ib ${ok ? 'is-ok' : 'is-warn'}">${ic(ok ? 'check' : 'info')}</span><div class="cc-t"><b>${title}</b><small>${sub}</small></div>${right}</div>`;
    const rules = p ? `${rule(p.admins_required, 'Two-step log-in for owners and admins', p.admins_required ? 'Required: checked by Riyeser’s server for every admin change.' : 'Optional: admins without it can manage with just their password.', pill(p.admins_required ? 'Required' : 'Optional', p.admins_required ? 'ok' : 'warn'))}
        ${rule(true, 'Trusted PCs and browsers', Number(p.code_window_hours) ? `Ask for a code again ${esc(windowLabel(p.code_window_hours).toLowerCase())} after the last one. Trust lasts 30 days.` : 'A code every time, even on a trusted device.', pill(windowLabel(p.code_window_hours), 'ok'))}
        ${rule(true, 'Email codes', !p.email_codes ? 'Turned off for this business.' : p.email_ready ? 'Allowed, after the password. You’re told each time.' : 'Allowed, once Riyeser switches on instant email sending.', pill(!p.email_codes ? 'Off' : p.email_ready ? 'Allowed' : 'Not yet', p.email_codes && p.email_ready ? 'ok' : ''))}
        ${without ? rule(!without.length, 'Owners and admins with two-step log-in on', without.length ? `Not yet: ${esc(without.join(', '))}.` : 'All of them.', pill(without.length ? `${without.length} without` : 'Everyone', without.length ? 'warn' : 'ok')) : ''}`
      : `<div class="cc-li"><span class="cc-ib is-ok">${ic('check')}</span><div class="cc-t"><b>The owner and admins must use two-step log-in</b><small>Enforced today: the Control centre and every admin change need a code from an authenticator app, checked by Riyeser’s server.</small></div>${pill('On', 'ok')}</div>`;
    return `${head}${tabs}
      ${alerts.length ? panel('Emailed-code sign-ins to check', alerts.map((a) => `<div class="cc-li"><span class="cc-ib is-warn">${ic('shield')}</span><div class="cc-t"><b>${esc(a.name || 'Someone')} logged in with an emailed code</b><small>${esc(ago(a.at, ctx.now))}. They couldn’t use their authenticator app. If it wasn’t them, remove them from the business and ask them to change their password.</small></div>${btn('Seen', `data-cc-act="twostep-seen" data-id="${esc(a.id)}"`, 'sm s')}</div>`).join(''), { id: 'cc-tsalerts' }) : ''}
      <div class="cc-stats">${stat('users', admins ? admins.length : '—', 'Owner and admins', admins ? `1 owner, ${plural(admins.length - 1, 'admin')}` : 'needs a connection')}
        ${stat('shield', ctx.locked === false ? 'Off' : ctx.offlineLevel ? 'Offline' : 'On', 'Your two-step log-in', ctx.locked === false ? 'this PC isn’t linked' : ctx.offlineLevel ? 'checked when you’re online' : 'checked to open this', ctx.locked === false || ctx.offlineLevel ? 'warn' : 'ok')}
        ${stat('lock', '15 min', 'Idle lock', 'locks by itself')}${stat('clock', model.audit ? model.audit.length : '—', 'Changes recorded', model.audit ? 'cannot be altered' : 'needs a connection', '', 'security:audit')}</div>
      <div class="cc-g2">
        ${panel('Log-in rules', `${rules}
          <div class="cc-li"><span class="cc-ib is-ok">${ic('check')}</span><div class="cc-t"><b>Only the owner can make or unmake an admin</b><small>And the owner can’t be demoted.</small></div>${pill('On', 'ok')}</div>
          <div class="cc-li"><span class="cc-ib">${ic('users')}</span><div class="cc-t"><b>Everyone must use two-step log-in</b><small>Not only owners and admins. From a date you choose, with reminders first.</small></div>${planned()}</div>
          <div class="cc-frow">${p ? btn(ctx.owner ? 'Change the log-in rules' : 'See the log-in rules', 'data-cc-go="security:signin"', 's') : ''}${ctx.host === 'central' ? btn('My login and security', 'data-web="people"', 's') : btn('My login and security', 'data-cc-act="tool" data-tool="security"', 's')}</div>`)}
        ${panel('Audit log', model.audit ? table(model.audit.slice(0, 6)) : empty('Needs a connection'), { sub: 'Cannot be edited or deleted', right: model.audit ? go('See all', 'security', 'audit') : '' })}
      </div>
      ${admins ? panel('Owner and admins', `<div class="cc-chips">${admins.map((x, i) => `<span class="cc-cell">${avatar(x.name, i)}<span><b>${esc(x.name)}</b><small>${esc(accessName(x))}${without && without.includes(x.name) ? ' · no two-step yet' : ''}</small></span></span>`).join('')}</div>`) : ''}`;
  }

  // ---------------------------------------------------------------- Monitoring
  const TICKET = { new: ['Received', 'acc'], investigating: ['We’re looking into it', 'acc'], waiting_us: ['With Riyeser', 'acc'], waiting_customer: ['Waiting for your reply', 'warn'], done: ['Resolved', 'ok'] };
  function monitoring(model, ctx) {
    const pc = model.thisPc; const t = model.tickets;
    const checks = pc ? (pc.checks || []).map((c) => `<div class="cc-li"><i class="cc-dot ${tn(c.tone || 'ok')}"></i><div class="cc-t"><b>${esc(c.title)}</b><small>${esc(c.detail || '')}</small></div>${c.go ? go(c.label || 'Open', ...String(c.go).split(':')) : pill(c.state || 'Working', c.tone || 'ok')}</div>`).join('') : '';
    return `${headHtml('Monitoring', 'What Riyeser checks by itself, and your requests to Riyeser Support', btn(`${ic('send')} Report an issue`, 'data-cc-act="report"'))}
      <div class="cc-g2">
        ${ctx.host === 'central' ? panel('This PC', checks || empty('Nothing to show yet'), { sub: 'Checked by Riyeser Central' }) : panel('Checks', `<p class="cc-p">Each PC checks its own updates, backups and website connection, and shows anything broken under “Needs attention” in Riyeser Central on that PC.</p>`)}
        ${panel('Diagnostics and consent', `<div class="cc-li"><span class="cc-ib is-ok">${ic('check')}</span><div class="cc-t"><b>Ask me each time</b><small>Riyeser sends technical details only when you press Report an issue, and shows you exactly what will be sent first.</small></div>${pill('On', 'ok')}</div>
          <p class="cc-p cc-meta">Only versions, error messages and log lines. Never invoices, payroll, customers, files or messages. Emails, long numbers and anything after “password” are hidden on this PC and again by Riyeser.</p>
          <div class="cc-li"><div class="cc-t"><b>Standing consent, and checks across every PC</b></div>${planned()}</div>`)}
      </div>
      ${panel('Your requests to Riyeser Support', t ? (t.length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Request</th><th>About</th><th>Status</th><th class="cc-hide-s">Updated</th><th><span class="cc-sr">Open</span></th></tr></thead><tbody>
        ${t.slice(0, 20).map((x) => { const s = TICKET[x.status] || [x.status || 'Open', '']; return `<tr><td><b>${esc(x.ref)}</b></td><td>${esc(x.subject || '')}</td><td>${pill(s[0], s[1])}</td><td class="cc-hide-s">${esc(ago(x.updated, ctx.now))}</td><td class="cc-r"><button type="button" class="cc-lnk" data-cc-act="ticket-open" data-ref="${esc(x.ref)}" aria-label="Open ${esc(x.ref)}">Open</button></td></tr>`; }).join('')}</tbody></table></div>`
        : empty('No requests yet', 'Report an issue and it shows here with its number and Riyeser’s reply.')) : empty('Needs a connection', 'Your requests are kept with your Riyeser account.'),
      { right: btn('Get help', 'data-cc-act="gethelp"', 'sm s') + (ctx.host === 'central' ? btn('Help pages', 'data-help="central"', 'sm s') : '') })}`;
  }

  // ---------------------------------------------------------------- Billing (the owner only)
  const SUB = { pending: ['Waiting for PayPal to confirm', 'warn'], active: ['Paid · renews by itself', 'ok'], payment_failed: ['Payment didn’t go through', 'bad'], suspended: ['PayPal stopped this subscription', 'bad'], cancelled: ['Cancelled', 'warn'] };
  const modName = (k) => (MODS.find((m) => m[0] === k) || [k, k])[1];
  const orderWhat = (o) => `${(o.modules || []).map(modName).join(', ')} · ${plural(o.people || 1, 'person', 'people')} · ${o.billing === 'yearly' ? 'yearly' : 'monthly'}`;
  function billing(model, ctx, state) {
    const head = headHtml('Billing', 'Only you, the owner, see this. All amounts in US dollars.');
    if (!ctx.owner) return `${head}<div class="cc-panel">${empty('Only the owner sees billing')}</div>`;
    const b = model.billing; if (!b) return head + (ctx.online && model.billingOff ? `<div class="cc-panel">${empty('Paying online isn’t switched on yet', 'Email info@riyeser.com with the programs you want and Riyeser will send an invoice.')}</div>` : offlineCard('Billing', ctx));
    const sub = b.subscription; const st = sub ? SUB[sub.status] || [sub.status, ''] : null; const plan = model.plan;
    const pays = b.payments || []; const invoices = (b.orders || []).filter((o) => o.method === 'bank');
    const form = state.billForm;
    return `${head}
      ${state.billWait ? `<div class="cc-panel cc-wait" role="status">${ic('clock')}<div><b>Waiting for PayPal to confirm ${esc(state.billWait.ref || '')}</b><span>Approve the payment in the browser window that opened, then come back here. This checks by itself every few seconds.</span></div>${btn('Check now', 'data-cc-act="bill-check"', 's')}</div>` : ''}
      <div class="cc-g2">
        <section class="cc-panel" id="cc-plan"><h2 class="cc-pt"><span>Your plan</span>${st ? `<span class="cc-ptr">${pill(st[0], st[1])}</span>` : ''}</h2>
          ${sub ? `<div class="cc-price"><b>${money(sub.amount)}</b><span>a ${sub.billing === 'yearly' ? 'year' : 'month'}</span>${sub.next_charge_at ? `<small>Next payment <b>${esc(day(sub.next_charge_at))}</b> · PayPal</small>` : ''}</div><p class="cc-p cc-meta">${esc(orderWhat(sub))} · ${esc(sub.ref || '')}</p>` : Object.values(b.modules || {}).some((v) => v && v.status === 'active') ? '<p class="cc-p">Programs marked Paid are paid for. The others are free for 30 days from first use.</p>' : '<p class="cc-p">You aren’t paying for anything yet. Paid programs are free for 30 days from first use.</p>'}
          ${plan ? (plan.rows || []).map((r) => `<div class="cc-li"><div class="cc-t"><b>${esc(r.name)}</b>${r.seats ? `<small>${esc(r.seats)}</small>` : ''}</div>${pill(r.text, r.tone === 'ok' ? 'ok' : r.tone === 'bad' ? 'bad' : r.tone === 'warn' ? 'warn' : '')}</div>`).join('') : ''}
          <div class="cc-frow">${form ? '' : btn(`${ic('plus')} Add people`, 'data-cc-act="bill-add" data-mode="people"') + btn(`${ic('plus')} Add programs`, 'data-cc-act="bill-add" data-mode="programs"', 's')}${sub && b.manageUrl ? btn(`Manage in PayPal ${ic('ext')}`, 'data-cc-act="bill-manage"', 's') : ''}<span class="cc-grow"></span>${sub && ['active', 'payment_failed', 'suspended'].includes(sub.status) ? btn('Cancel plan', 'data-cc-act="bill-cancel"', 'danger') : ''}</div>
        </section>
        ${form ? billForm(model, ctx, form) : panel('Receipts', pays.length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Date</th><th>Receipt</th><th class="cc-r">Amount</th><th>Status</th></tr></thead><tbody>
          ${pays.slice(0, 12).map((p) => `<tr><td>${esc(day(p.at))}</td><td>${esc(p.ref || '—')}<small class="cc-sub">${esc((p.module_names || []).join(', '))}</small></td><td class="cc-r">${p.amount != null ? money(p.amount) : ''}</td><td>${p.practice ? pill('Test: not charged') : p.status === 'completed' ? pill('Paid', 'ok') : pill('Didn’t go through', 'bad')}</td></tr>`).join('')}</tbody></table></div>` : empty('No payments yet'))
          + (invoices.length ? panel('Bank transfer invoices', `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Invoice</th><th>For</th><th class="cc-r">Amount</th><th>Status</th></tr></thead><tbody>${invoices.map((o) => `<tr><td><b>${esc(o.ref)}</b></td><td>${esc(orderWhat(o))}</td><td class="cc-r">${money(o.total)}</td><td>${o.status === 'paid' ? pill('Paid', 'ok') : o.status === 'void' ? pill('Cancelled') : pill(`Due ${day(o.due_date)}`, 'warn')}</td></tr>`).join('')}</tbody></table></div>`) : '')}
      </div>
      ${note(`You choose everything here. <b>Only the PayPal approval opens your browser</b>${ctx.host === 'central' ? ', then you come back to Riyeser Central' : ''}. Programs keep working offline between payments. Printing a receipt, bank transfer and refunds are on your Riyeser home page at riyeser.com/account for now. Hints about unused seats are ${planned()}.`, 'lock')}`;
  }
  function billForm(model, ctx, form) {
    const b = model.billing || {}; const q = form.quote; const mods = form.mods || []; const L = (b.modules || {});
    const state = (m) => { const v = L[m] || {}; return v.status === 'active' ? `Paid to ${day(v.paid_until)}` : v.status === 'trial' ? (v.days_left != null ? `Free trial · ${plural(v.days_left, 'day')} left` : 'Free for 30 days from first use') : v.status === 'cancelled' && v.active ? `Works to ${day(v.paid_until)}` : 'Not active'; };
    const price = ctx.prices || {}; const unit = { calls: 'People', payroll: 'Office users', bookings: 'Staff calendars', pos: 'Tills' };
    const onTrial = q && q.charge_from && q.charged_today === false;
    const people = form.mode === 'people';
    return `<form class="cc-panel cc-form" data-cc-form="billing" id="cc-billform"><h2 class="cc-pt"><span>${people ? 'Add people' : 'Add programs'}</span></h2>
      <p class="cc-p" data-cc-howto>${people ? '<b>Change the number next to a program</b> to how many people will use it. Programs you already pay for are ticked.' : '<b>Tick a program</b> to add it. To add people to it, change the number next to it.'}</p>
      <p class="cc-p cc-meta">Prices are per business, a month, in US dollars${price.users_included ? `, with ${price.users_included} users included in each plan` : ''}. Any program brings its whole plan: Pro Tools (Accounting Basics, Estimate and the other Pro Tools) or Business Suite (Accounting Plus, Bookings, Riyeser Link Chat, Payroll and POS). Riyeser works the total out for you.</p>
      <div class="cc-mods">${MODS.filter(([k]) => k !== 'as_built' || mods.includes(k)).map(([k, name]) => `<div class="cc-mod${mods.includes(k) ? ' on' : ''}"><label class="cc-check"><input type="checkbox" name="m" value="${k}"${mods.includes(k) ? ' checked' : ''}><span><b>${esc(name)}</b><small>${price[k] ? `US$${price[k]} a month · ` : ''}${esc(state(k))}</small></span></label>
        <label class="cc-n"><span>${esc(unit[k] || 'Users')}</span><input type="number" name="u_${k}" min="1" max="${k === 'pos' ? 100 : 500}" value="${esc((form.typed || {})[k] || (k === 'pos' ? 1 : (k === 'calls' ? Math.max(3, (model.people || []).length) : 3)))}" inputmode="numeric" aria-label="${esc(`${unit[k] || 'Users'} for ${name}`)}"></label></div>`).join('')}</div>
      <fieldset class="cc-fs cc-inline"><legend>Pay</legend><label class="cc-check sm"><input type="radio" name="period" value="monthly"${form.period !== 'yearly' ? ' checked' : ''}><span>Monthly</span></label><label class="cc-check sm"><input type="radio" name="period" value="yearly"${form.period === 'yearly' ? ' checked' : ''}><span>Yearly (2 months free)</span></label></fieldset>
      <div class="cc-quoteline" aria-live="polite">${!mods.length ? '<span class="cc-meta">Tick a program to see the total.</span>' : form.quoting ? '<span class="cc-meta">Working out the total…</span>' : form.error ? `<span class="cc-err" role="alert">${esc(form.error)}</span>` : q ? (q.early_bird && q.first_amount != null ? `<b>${money(q.first_amount)}</b> a ${form.period === 'yearly' ? 'year' : 'month'} <small>Founding price for your first 12 months, then ${money(q.amount)}</small>` : `<b>${money(q.amount)}</b> a ${form.period === 'yearly' ? 'year' : 'month'}`) : ''}</div>
      ${onTrial ? `<fieldset class="cc-fs"><legend>When to start paying</legend>
        <label class="cc-check"><input type="radio" name="start" value="later"${form.start === 'now' ? '' : ' checked'}><span><b>Start paying when my free trial ends</b><small>Nothing is charged today. The first payment is on ${esc(day(q.charge_from))}.</small></span></label>
        <label class="cc-check"><input type="radio" name="start" value="now"${form.start === 'now' ? ' checked' : ''}><span><b>Buy now: start my paid plan today</b><small>The first payment is today, and your paid time starts today.</small></span></label></fieldset>${form.start === 'now' && form.nowQuote ? `<p class="cc-p cc-meta" data-cc-duenow>Charged today when you pay: <b>${money(form.nowQuote.due_now)}</b>. Your remaining free days end today, for these programs only.</p>` : ''}` : q && mods.length && !form.quoting && q.due_now != null ? `<p class="cc-p cc-meta">Charged today when you pay with PayPal: ${money(q.due_now)}.</p>` : ''}
      <div class="cc-frow">${btn('Cancel', 'data-cc-act="bill-close"', 's')}<span class="cc-grow"></span><button class="cc-btn"${mods.length && q && !form.quoting && b.paypalReady && !form.busy ? '' : ' disabled'}>${form.busy ? 'Opening PayPal…' : `Pay with PayPal ${ic('ext')}`}</button></div>
      ${b.paypalReady ? '<p class="cc-p cc-meta">PayPal opens in your browser to approve the payment (card or PayPal balance). Nothing else leaves this page.</p>' : '<p class="cc-p cc-meta">Paying by PayPal isn’t switched on for this business yet. Use Add to my plan on your Riyeser home page, or email info@riyeser.com.</p>'}</form>`;
  }

  // ---------------------------------------------------------------- Settings
  function settings(model, ctx, state) {
    const mode = modeOf(model, ctx); const tabs0 = tabsOf('settings', ctx, mode); const tab = tabs0.some((t) => t.id === state.tab) ? state.tab : (tabs0[0] || {}).id;
    const head = headHtml('Settings', chatOnly(ctx) ? 'Your organisation and its branches' : ctx.biz ? 'Your organisation, its branches, and this PC' : 'This PC');
    const tabs = tabsHtml('settings', tab, ctx, mode); const biz = model.business || {};
    if (tab === 'organisation') {
      const kv = (k, v) => `<div class="cc-kv"><span>${esc(k)}</span><b>${esc(v || '—')}</b></div>`;
      return `${head}${tabs}<div class="cc-g2">
        ${panel('Organisation profile', `${kv('Business name', biz.name)}${kv('Legal name', biz.legal_name)}${kv('Tax number', biz.tax_number)}${kv('Address', biz.address)}${kv('Phone', biz.phone)}${kv('Email', biz.email)}${kv('Country', biz.country)}
          <div class="cc-frow">${ctx.host === 'central' ? btn('Change in Your account', 'data-view="company"', 's') : btn('Change the details', 'data-cc-act="tool" data-tool="company"', 's')}</div>`)}
        ${panel('Company ID', biz.code ? `<div class="cc-code"><span>${esc(biz.code)}</span>${btn('Copy', `data-cc-act="copy" data-text="${esc(biz.code)}"`, 'sm')}</div><p class="cc-p cc-meta">Staff and other PCs join with this Company ID (or a branch code). An owner or admin approves each one.</p>` : empty('Needs a connection'))}
      </div>${note(`Logo and colours, and program defaults pushed to every PC (tax codes, invoice numbers, receipts), are ${planned()}. They are still set inside each program.`)}`;
    }
    if (tab === 'branches' && chatOnly(ctx)) {
      const br = model.branches; const names = Object.fromEntries((model.people || []).map((p) => [p.id, p.name]));
      return `${head}${tabs}${panel('Branches', br ? (br.length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Branch</th><th>People</th></tr></thead><tbody>${br.map((b) => `<tr><td><b>${esc(b.name)}</b></td><td>${esc((b.people || []).map((u) => names[u] || '').filter(Boolean).join(', ') || '—')}</td></tr>`).join('')}</tbody></table></div>` : empty('No branches', 'Everyone is in one place.')) : empty('Needs a connection'),
        { right: btn('Branches and join codes', 'data-cc-act="tool" data-tool="branches"', 'sm s') })}`;
    }
    if (tab === 'branches') {
      const br = model.branches; const relay = model.comms && model.comms.relay;
      return `${head}${tabs}<div class="cc-g2">
        ${panel('Branches', br ? (br.length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Branch</th><th>Number</th><th>People</th></tr></thead><tbody>${br.map((b) => `<tr><td><b>${esc(b.name)}</b></td><td>${esc(b.ext || '—')}</td><td>${(b.people || []).length}</td></tr>`).join('')}</tbody></table></div>` : empty('No branches', 'Everyone is in one place.')) : empty('Needs a connection'),
        { right: ctx.host === 'web' ? btn('Branches and join codes', 'data-cc-act="tool" data-tool="branches"', 'sm s') : '' })}
        ${panel('Calls between sites (relay)', model.comms ? `<p class="cc-p">${relay ? (relay.enabled ? `On · ${plural(relay.sites || 0, 'site')} joined` : 'Off') : 'Riyeser Link Office isn’t set up for this business.'}</p>
          ${(model.comms.offices || []).length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Office PC</th><th>Link Office</th><th>Last seen</th></tr></thead><tbody>${model.comms.offices.map((o) => `<tr><td><b>${esc(o.pc_name || '—')}</b></td><td>${esc(o.version || '—')}</td><td>${esc(ago(o.last_seen, ctx.now))}</td></tr>`).join('')}</tbody></table></div>` : ''}
          <div class="cc-frow">${ctx.host === 'central' ? btn('Sites &amp; relay', 'data-cc-go="communications:sites"', 's') : btn('Sites and the Riyeser relay', 'data-cc-act="tool" data-tool="phones"', 's')}</div>` : empty('Needs a connection'))}
      </div>${ctx.host === 'central' ? note('New branches, their codes, calls between sites and phones at home are in Communications › Sites &amp; relay.') : ''}`;
    }
    if (tab === 'online') return `${head}${tabs}${ctx.host === 'central' ? '<div data-cc-slot="online"></div>' : panel('Website connections', `<p class="cc-p">Bookings, orders and payments from your website: API keys, the booking widget and webhooks.</p><div class="cc-frow">${btn('Open Connections', 'data-cc-act="tool" data-tool="connections"')}</div>`)}`;
    if (tab === 'thispc') return `${head}${tabs}${ctx.host === 'central' && ctx.biz && ctx.admin ? pcLinkPanel(state.pcLink, ctx) : ''}<div data-cc-slot="thispc"></div>`;
    return `${head}${tabs}${empty('Nothing to set here.')}`;
  }

  // ---------------------------------------------------------------- Shops (multi-shop step A: view only) and People → Access
  // What every shop sold, side by side and together; one shop in detail; the POS's own reports across shops (the same
  // definitions as riyeser/pos_insights.py, so the totals match the till); stock at every shop; which PC is in which
  // shop and whether it is sending. All of it read from Riyeser online (shops_overview, shops_events, shops_stock),
  // which only gives each person the shops they may see, and costs only to people allowed to see them: the server
  // decides, these pages just show what came back. Nothing here changes sales or stock (approvals come later).
  const SHOP_TABS = [['today', 'Today'], ['reports', 'Reports'], ['stock', 'Stock'], ['staff', 'Till staff'], ['changes', 'Changes'], ['pcs', 'Shops & PCs'], ['sync', 'Sync'], ['requests', 'Requests']];
  // the switches on People → Access, in plain words: [key, label, what it means]
  const PERMS = [['reports', 'See takings and reports', 'Today, one shop and the reports, for their shops'],
    ['costs', 'See costs and margins', 'Cost of goods, gross profit and stock value'],
    ['transfers', 'Send and receive transfers', 'Stock moving between their shops'],
    ['specials', 'Approve specials', 'A shop’s own short-term price, when asked'],
    ['write_off', 'Write off stock', 'Damaged or missing stock, with a reason'],
    ['prices_own', 'Change prices for their own shop', 'Only at the shops ticked for them'],
    ['people', 'Manage people and access', 'Change who can do what (never more than they have)']];
  const ROLES = [['owner', 'Owner', 'Everything, every shop'], ['area_manager', 'Area manager', 'Looks after a few shops'], ['shop_manager', 'Shop manager', 'Runs one shop'],
    ['cashier', 'Cashier', 'Sells at their shop'], ['accounts', 'Accounts', 'Keeps the books']];
  const ROLE_DEFAULTS = {
    owner: { transfers: true, costs: true, specials: true, write_off: true, prices_own: true, reports: true, people: true },
    area_manager: { transfers: true, costs: true, specials: true, write_off: true, prices_own: true, reports: true, people: false },
    shop_manager: { transfers: true, costs: false, specials: false, write_off: false, prices_own: false, reports: true, people: false },
    cashier: { transfers: false, costs: false, specials: false, write_off: false, prices_own: false, reports: false, people: false },
    accounts: { transfers: false, costs: true, specials: false, write_off: false, prices_own: false, reports: true, people: false },
  };
  const roleName = (r) => (ROLES.find((x) => x[0] === r) || [r, r ? String(r) : 'Cashier'])[1];
  const permName = (k) => (PERMS.find((x) => x[0] === k) || [k, k])[1];
  /** The tax's name follows the business's country (GST, VAT…), as the programs do (riyeser/countries.json). */
  const VAT_COUNTRIES = ['fiji', 'fj', 'united kingdom', 'uk', 'gb', 'ireland', 'ie', 'south africa', 'za', 'vanuatu', 'vu', 'tonga', 'to', 'kenya', 'ke', 'germany', 'france', 'netherlands', 'philippines', 'uae', 'united arab emirates', 'mauritius'];
  function taxWord(country) {
    const c = String(country || '').trim().toLowerCase();
    if (VAT_COUNTRIES.includes(c)) return 'VAT';
    if (c === 'samoa' || c === 'ws') return 'VAGST';
    if (c === 'united states' || c === 'us' || c === 'usa') return 'Sales tax';
    return 'GST';
  }
  const SHOP_COLOURS = ['#2563eb', '#0f8f6e', '#c2410c', '#7c3aed', '#0e7490', '#b45309', '#be185d'];
  const dollars = (c) => (Number(c || 0) / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // a shop's own takings, in its own currency (not Riyeser's US$ prices): just the $ sign, as the till shows it
  const usd = (c) => `${Number(c || 0) < 0 ? '−' : ''}$${dollars(Math.abs(Number(c || 0)))}`;
  const qtyTxt = (q) => Number(q || 0).toLocaleString('en-AU', { maximumFractionDigits: 2 });
  const isoDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return isoDay(d); };
  const dayName = (iso, today) => (iso === today ? 'Today' : iso === addDays(today, -1) ? 'Yesterday' : new Date(`${iso}T12:00:00`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }));
  const longDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' });
  const hourLabel = (h) => `${(h % 12) || 12} ${h < 12 ? 'am' : 'pm'}`;
  const shopsOf = (sh) => (sh.sites || []).filter((s) => s.kind === 'shop');
  /** The business's one shop, when it has exactly one and no warehouse or head office; else null. */
  const onlyShop = (sh) => ((sh.sites || []).length === 1 && shopsOf(sh).length === 1 ? shopsOf(sh)[0] : null);
  // Reports' grouping: the one chosen, else by product for one shop and by shop for several (the screen and its CSV alike)
  const reportBy = (sh, rby) => (REPORT_BY.some((x) => x[0] === rby) ? rby : onlyShop(sh) ? 'item' : 'shop');
  const colourOf = (sh, id) => { const i = (sh.sites || []).findIndex((s) => s.id === id); return SHOP_COLOURS[(i < 0 ? 0 : i) % SHOP_COLOURS.length]; };
  const swatch = (c) => `<i class="cc-sh-dot" style="background:${c}"></i>`;

  /**
   * What one person may see, from the whole demo data: their shops only, and no costs unless they may (on the live
   * service Riyeser online has already done this, so it changes nothing there). viewAs: a person id or ''.
   */
  function shopsAs(sh, ac, viewAs) {
    if (!sh || !viewAs || !ac) return sh;
    const p = (ac.people || []).find((x) => x.user_id === viewAs); if (!p) return sh;
    const perms = p.role === 'owner' ? ROLE_DEFAULTS.owner : { ...((ac.roles || {})[p.role] || ROLE_DEFAULTS[p.role] || {}), ...(p.exceptions || {}) };
    const all = p.all_shops || p.role === 'owner'; const see = new Set(all ? (sh.sites || []).map((s) => s.id) : p.sites || []);
    const ok = (id) => see.has(id); const strip = (e) => (perms.costs ? e : { ...e, payload: { ...e.payload, lines: (e.payload.lines || []).map(({ cost, ...l }) => l) } });
    return { ...sh, me: { role: p.role, perms, all_shops: !!all, manage: !!perms.people }, costs: !!perms.costs, viewing: p.name,
      sites: (sh.sites || []).filter((s) => ok(s.id)), days: perms.reports ? (sh.days || []).filter((d) => ok(d.site_id)) : [], devices: (sh.devices || []).filter((d) => ok(d.site_id)),
      events: perms.reports ? (sh.events || []).filter((e) => ok(e.site_id)).map(strip) : [], stock: perms.reports ? (sh.stock || []).filter((s) => ok(s.site_id)).map((s) => (perms.costs ? s : { ...s, cost: null })) : [] };
  }

  /** One shop's day (shop_daily) in the till's words: takings after refunds and voids, tax, refunds, sales. */
  function dayFigures(d) {
    if (!d) return { takings: 0, tax: 0, refunds: 0, sales: 0, avg: 0, tenders: {}, hours: {}, tills: {} };
    const sales = Math.max(0, (d.sales || 0) - (d.voids || 0)); const sold = (d.gross || 0) - (d.void_amount || 0);
    return { takings: sold - (d.refunds || 0), tax: (d.tax || 0) - (d.void_tax || 0) - (d.refund_tax || 0), refunds: d.refunds || 0, sales,
      avg: sales ? Math.round(sold / sales) : 0, tenders: d.tenders || {}, hours: d.hours || {}, tills: d.tills || {} };
  }
  const sumFig = (list) => list.reduce((a, f) => { a.takings += f.takings; a.tax += f.tax; a.refunds += f.refunds; a.sales += f.sales;
    for (const [k, v] of Object.entries(f.tenders)) a.tenders[k] = (a.tenders[k] || 0) + Number(v || 0); return a; }, { takings: 0, tax: 0, refunds: 0, sales: 0, tenders: {} });
  const METHOD_WORDS = { cash: 'Cash', card: 'Card', credit: 'Store credit', voucher: 'Voucher', account: 'On account', eftpos: 'EFTPOS', mobile: 'Mobile money', other: 'Other' };
  const METHOD_COLOURS = { card: '#0f8f6e', cash: '#2563eb', credit: '#c98a04', voucher: '#7c3aed', account: '#64748b', mobile: '#0e7490', other: '#94a3b8' };
  /** Each till at a shop on a day: closed (with how far out) or still open. Tills are the shop's PCs that are tills. */
  function tillsOf(sh, siteId, d) {
    const known = (sh.devices || []).filter((x) => x.site_id === siteId && x.role === 'till' && !x.retired).map((x) => x.till || x.name);
    const closed = Object.entries((d && d.tills) || {});
    const names = [...new Set([...known, ...closed.map(([k]) => k)])];
    return names.map((n) => { const c = ((d && d.tills) || {})[n]; return { name: n, closed: !!(c && c.closed), variance: c ? Number(c.variance || 0) : 0 }; });
  }

  /** "Needs you": real things only, each one can be marked as seen (nothing here changes data in step A). */
  function shopNeeds(sh, ctx, day) {
    const out = []; const now = ctx.now || Date.now(); const acks = new Set((sh.acks || []).map((a) => a.key));
    const siteName = (id) => ((sh.sites || []).find((s) => s.id === id) || {}).name || 'A shop';
    for (const d of sh.devices || []) {
      if (d.retired || d.collecting) continue;   // a PC still collecting its key: Shops & PCs and Sync say so
      const quiet = d.last_push_at ? (now - new Date(d.last_push_at).getTime()) / 3600e3 : null;
      if (quiet == null || quiet >= 2) out.push({ key: `quiet:${d.device_id}:${isoDay(now)}`, icon: 'cloudoff', tone: 'warn', title: quiet == null ? `${d.name} hasn’t sent anything yet` : `${d.name} hasn’t sent anything for ${quiet >= 48 ? `${Math.round(quiet / 24)} days` : `${Math.round(quiet)} h`}`,
        detail: `${siteName(d.site_id)} · its sales wait safely on the PC until it’s back online` });
      if (d.gaps > 0) out.push({ key: `gap:${d.device_id}:${d.last_seq}`, icon: 'info', tone: 'warn', title: `${d.name} is missing ${plural(d.gaps, 'event')}`, detail: `${siteName(d.site_id)} · the PC sends them again by itself; if this stays, check the PC` });
    }
    const prev = addDays(day, -1);
    for (const s of shopsOf(sh)) {
      for (const dd of [day, prev]) { const row = (sh.days || []).find((x) => x.site_id === s.id && x.business_date === dd); if (!row) continue;
        for (const t of tillsOf(sh, s.id, row)) {
          if (t.closed && t.variance) out.push({ key: `out:${s.id}:${dd}:${t.name}`, icon: 'card', tone: 'warn', title: `${s.name}: ${t.name} was ${t.variance > 0 ? 'over' : 'short'} by ${usd(Math.abs(t.variance))}`, detail: `${dayName(dd, sh.today || isoDay(now))} · the reason is on the till’s close report` });
          else if (!t.closed && dd < (sh.today || isoDay(now))) out.push({ key: `open:${s.id}:${dd}:${t.name}`, icon: 'clock', tone: 'warn', title: `${s.name}: ${t.name} wasn’t closed`, detail: `${dayName(dd, sh.today || isoDay(now))} · close it at the till, so the day is counted` });
        }
      }
    }
    const low = (sh.stock || []).filter((x) => x.reorder > 0 && x.qty <= x.reorder);
    if (low.length) { const shopsLow = new Set(low.map((x) => x.site_id));
      out.push({ key: '', icon: 'info', tone: 'warn', title: `${plural(new Set(low.map((x) => x.key)).size, 'product is', 'products are')} low at ${plural(shopsLow.size, 'shop')}`,
        detail: low.slice(0, 3).map((x) => `${x.name} at ${siteName(x.site_id)}`).join(' · '), go: 'shops:stock', label: 'See stock' }); }
    return out.filter((n) => !n.key || !acks.has(n.key));
  }

  /**
   * The POS's grouped reports from events (riyeser/pos_insights.py _grouped, as riyeser/multishop.py
   * report_from_events): sales less refunds, voided sales left out, gross profit only when every line's cost is known.
   * by: item | category | cashier | shop | hour. f: { site, from, to }. names: site id -> name.
   */
  const REPORT_BY = [['item', 'Product'], ['category', 'Category'], ['cashier', 'Cashier'], ['shop', 'Shop'], ['hour', 'Hour']];
  function shopReport(events, by, f = {}, names = {}) {
    const ev = (events || []).filter((e) => (!f.site || e.site_id === f.site) && (!f.from || e.business_date >= f.from) && (!f.to || e.business_date <= f.to));
    const voided = new Set(ev.filter((e) => e.kind === 'void').map((e) => `${e.site_id}|${e.payload.sale_id}`));
    const key = (e, l) => { const p = e.payload || {};
      if (by === 'item') return [l.item_uid || l.sku || l.name || '', l.name || ''];
      if (by === 'category') { const c = l.cat || 'No category'; return [c, c]; }
      if (by === 'cashier') { const n = (p.cashier || {}).name || 'Unknown'; return [n, n]; }
      if (by === 'shop') return [e.site_id || '', names[e.site_id] || e.site_name || e.site_id || ''];
      return [p.hour, p.hour]; };
    const groups = new Map();
    const g = (k) => { if (!groups.has(k[0])) groups.set(k[0], { key: k[0], name: k[1], sales: new Set(), qty: 0, gross: 0, refunds: 0, refund_qty: 0, discount: 0, tax: 0, cost: 0, cost_known: true }); return groups.get(k[0]); };
    for (const e of ev) {
      const p = e.payload || {};
      if (e.kind === 'sale' && !voided.has(`${e.site_id}|${p.sale_id}`)) for (const l of p.lines || []) { const x = g(key(e, l));
        x.sales.add(`${e.site_id}|${p.sale_id}`); x.qty += l.qty; x.gross += l.gross; x.tax += l.tax; x.discount += l.discount || 0;
        if (l.cost == null) x.cost_known = false; else x.cost += l.cost; }
      else if (e.kind === 'refund' || e.kind === 'return') for (const l of p.lines || []) { const x = g(key(e, l));
        x.refunds += l.gross; x.refund_qty += l.qty; x.tax -= l.tax; x.cost -= l.cost || 0; }
    }
    const rows = [...groups.values()].map(({ sales, ...x }) => { const net = x.gross - x.refunds; const netEx = net - x.tax;
      return { ...x, count: sales.size, net_qty: Math.round((x.qty - x.refund_qty) * 1000) / 1000, net, net_ex: netEx, profit: x.cost_known ? netEx - x.cost : null }; });
    rows.sort(by === 'hour' ? (a, b) => (a.key ?? 99) - (b.key ?? 99) : (a, b) => b.net - a.net || String(a.name).localeCompare(String(b.name)));
    const total = ['net_qty', 'gross', 'refunds', 'discount', 'net', 'tax', 'profit'].reduce((t, k) => { t[k] = rows.reduce((s, r) => s + (r[k] || 0), 0); return t; }, {});
    total.net_qty = Math.round(total.net_qty * 1000) / 1000; total.count = new Set(ev.filter((e) => e.kind === 'sale' && !voided.has(`${e.site_id}|${e.payload.sale_id}`)).map((e) => `${e.site_id}|${e.payload.sale_id}`)).size;
    return { rows, total };
  }
  const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  /** The report as a CSV: the same rows and total as the screen, money in dollars with two decimals. */
  function reportCsv(rep, by, { costs = false, tax = 'GST' } = {}) {
    const head = [(REPORT_BY.find((x) => x[0] === by) || ['', 'Group'])[1], 'Sales', 'Qty', 'Sold', 'Refunded', 'Discounts', 'Net', tax, ...(costs ? ['Gross profit'] : [])];
    const line = (r, name) => [name, r.count ?? '', qtyTxt(r.net_qty).replace(/,/g, ''), dollars(r.gross).replace(/,/g, ''), dollars(r.refunds).replace(/,/g, ''), dollars(r.discount).replace(/,/g, ''),
      dollars(r.net).replace(/,/g, ''), dollars(r.tax).replace(/,/g, ''), ...(costs ? [r.profit == null ? '' : dollars(r.profit).replace(/,/g, '')] : [])];
    return `﻿${[head, ...rep.rows.map((r) => line(r, by === 'hour' ? hourLabel(r.key) : r.name)), line(rep.total, 'Total')].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
  }

  /** Stock at every shop: product rows, a column per site; and "move spare stock" ideas (display only). */
  function stockMatrix(sh) {
    // head office holds no stock of its own unless a shop file there sends some
    const sites = [...(sh.sites || [])].filter((s) => s.kind !== 'head_office' || (sh.stock || []).some((r) => r.site_id === s.id)).sort((a, b) => (a.kind === 'warehouse' ? -1 : b.kind === 'warehouse' ? 1 : 0));
    const items = new Map();
    for (const s of sh.stock || []) { const x = items.get(s.key) || { key: s.key, name: s.name, sku: s.sku, category: s.category, at: {} }; x.at[s.site_id] = s; items.set(s.key, x); }
    return { sites, items: [...items.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))) };
  }
  function moveIdeas(sh) {
    const { sites, items } = stockMatrix(sh); const name = (id) => (sites.find((s) => s.id === id) || {}).name || '';
    const out = [];
    for (const it of items) for (const s of sites) { const x = it.at[s.id]; if (!x || !(x.reorder > 0) || x.qty > x.reorder || s.kind === 'warehouse') continue;
      const want = Math.ceil(x.reorder * 2 - x.qty);
      const donors = sites.filter((d) => d.id !== s.id && it.at[d.id]).map((d) => { const y = it.at[d.id]; return { d, spare: Math.floor(y.qty - Math.max(y.reorder || 0, 0) * 2), y }; })
        .filter((z) => z.spare > 0).sort((a, b) => (b.d.kind === 'warehouse') - (a.d.kind === 'warehouse') || b.spare - a.spare);
      const best = donors[0]; if (!best || want <= 0) continue;
      const n = Math.min(best.spare, want);
      out.push({ item: it.name, key: it.key, from: best.d.id, to: s.id, qty: n,
        title: `Send ${qtyTxt(n)} ${it.name} from ${name(best.d.id)} to ${name(s.id)}`,
        why: `${name(s.id)} has ${qtyTxt(x.qty)} (reorder at ${qtyTxt(x.reorder)}). ${name(best.d.id)} has ${qtyTxt(best.y.qty)}${best.y.reorder ? ` (reorder at ${qtyTxt(best.y.reorder)})` : ''}.` });
    }
    return out.slice(0, 6);
  }

  // ---- the pages
  const notReady = (what) => `<div class="cc-panel">${empty(`${what} isn’t ready yet`, 'Riyeser’s server needs its next update first. Nothing is lost: each shop’s sales wait on its PC and arrive when it’s switched on.')}</div>`;
  function shopsHead(sh, ctx, state, sub, acts = '') {
    const ac = sh.accessPeople || [];
    const view = ctx.demo && ctx.admin && ac.length ? `<label class="cc-sh-sel"><span class="cc-sr">See it as</span><select data-cc-filter="viewAs" aria-label="See it as">${[['', 'Everyone (as you)'], ...ac.map((p) => [p.user_id, `As ${p.name} · ${roleName(p.role)}`])].map(([v, l]) => `<option value="${esc(v)}"${(state.viewAs || '') === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>` : '';
    return headHtml('Shops', sub, view + acts);
  }
  function shopsPage(model, ctx, state) {
    const mode = modeOf(model, ctx);
    if (!model.shops) return headHtml('Shops', 'Every shop’s takings, reports, stock and PCs, side by side') + (model.shopsOff ? notReady('Shops') : offlineCard('Shops', ctx));
    const ac = model.accessControl;
    const sh = { ...shopsAs(model.shops, ac, ctx.demo && ctx.admin ? state.viewAs : ''), accessPeople: ctx.demo && ctx.admin && ac ? (ac.people || []).filter((p) => p.member_role !== 'owner') : [] };
    const tab = SHOP_TABS.some((t) => t[0] === state.tab) ? state.tab : 'today';
    const tw = taxWord((model.business || {}).country);
    const counts = { stock: (sh.stock || []).filter((x) => x.reorder > 0 && x.qty <= x.reorder).length || null, 'stock:warn': true, requests: ((model.link || {}).requests || []).length || null };
    const tabs = tabsHtml('shops', tab, ctx, mode, counts);
    const viewing = sh.viewing ? note(`You’re seeing what <b>${esc(sh.viewing)}</b> sees: ${sh.me.all_shops ? 'every shop' : plural((sh.sites || []).length, 'shop')}, ${sh.costs ? 'with' : 'without'} costs and margins. Riyeser online gives each person only this, whatever the screen.`, 'shield') : '';
    if (!(sh.sites || []).length && tab !== 'pcs' && tab !== 'requests' && tab !== 'changes' && tab !== 'staff') {
      return `${shopsHead(sh, ctx, state, 'Every shop’s takings, reports, stock and PCs, side by side')}${tabs}${viewing}
        <div class="cc-panel">${empty(sh.viewing ? `${sh.viewing} can’t see any shop yet` : 'No shop online yet', sh.viewing ? 'Tick shops for them in People → Access.' : 'One shop: on the till (Riyeser POS 2.19.0 or newer), go to Settings → Link to a shop and press Turn on online reports. Its takings, stock and till staff show here from then on. Several shops, a warehouse or head office: add them under Shops & PCs, then link each PC.')}
        ${sh.viewing ? '' : `<div class="cc-frow">${btn(`${ic('plus')} Set up shops`, 'data-cc-tab="pcs"')}</div>`}</div>`;
    }
    if (tab === 'today' && state.shop && (sh.sites || []).some((s) => s.id === state.shop)) return shopDrill(sh, model, ctx, state, tw, tabs, viewing);
    // one shop (a café or shop with no head office, owner 11 Dec 2026): Today is that shop's own page, no "All shops"
    if (tab === 'today' && onlyShop(sh)) return shopDrill(sh, model, ctx, { ...state, shop: onlyShop(sh).id }, tw, tabs, viewing);
    const body = { today: shopsToday, reports: shopsReports, stock: shopsStock, staff: shopsStaff, changes: shopsChanges, pcs: shopsPcs, sync: shopsSync, requests: shopsRequests }[tab](sh, model, ctx, state, tw);
    return `${body.head}${tabs}${viewing}${body.html}${linkDialog(sh, model, ctx, state)}`;
  }
  /** The day the Today page opens on: today once a shop has sold something, else yesterday (the morning look). */
  function defaultDay(sh, ctx) {
    const today = sh.today || isoDay(ctx.now || Date.now());
    return (sh.days || []).some((d) => d.business_date === today && (d.sales || 0) > 0) ? today : addDays(today, -1);
  }
  function daySelect(sh, ctx, state) {
    const today = sh.today || isoDay(ctx.now || Date.now()); const cur = state.day || defaultDay(sh, ctx);
    const opts = [...Array(7)].map((_, i) => addDays(today, -i));
    return `<label class="cc-sh-sel">${ic('clock')}<span class="cc-sr">Day</span><select data-cc-filter="day" aria-label="Day">${opts.map((d) => `<option value="${d}"${d === cur ? ' selected' : ''}>${esc(`${dayName(d, today)}${d === today || d === addDays(today, -1) ? `, ${new Date(`${d}T12:00:00`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}`)}</option>`).join('')}</select></label>`;
  }
  function bars(hours, colour, from = 7, to = 22) {
    const vals = []; for (let h = from; h <= to; h++) vals.push(Number((hours || {})[h] || 0));
    const max = Math.max(1, ...vals);
    return `<div class="cc-sh-bars" aria-hidden="true">${vals.map((v) => `<i style="height:${Math.max(4, Math.round((v / max) * 100))}%;background:${v ? colour : 'var(--cc-line)'}"></i>`).join('')}</div>
      <div class="cc-sh-axis" aria-hidden="true"><span>${hourLabel(from)}</span><span>${hourLabel(Math.round((from + to) / 2))}</span><span>${hourLabel(to)}</span></div>`;
  }
  function mixBar(tenders) {
    const parts = Object.entries(tenders || {}).map(([k, v]) => [k, Number(v || 0)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const tot = parts.reduce((s, [, v]) => s + v, 0);
    if (!tot) return '<p class="cc-p cc-meta">No payments yet.</p>';
    return `<div class="cc-sh-mix" role="img" aria-label="${esc(parts.map(([k, v]) => `${METHOD_WORDS[k] || k} ${usd(v)}`).join(', '))}">${parts.map(([k, v]) => `<i style="width:${(v / tot) * 100}%;background:${METHOD_COLOURS[k] || '#94a3b8'}"></i>`).join('')}</div>
      <div class="cc-sh-legend">${parts.map(([k, v]) => `<span>${swatch(METHOD_COLOURS[k] || '#94a3b8')}${esc(METHOD_WORDS[k] || k)} ${esc(usd(v))}</span>`).join('')}</div>`;
  }
  function tillPill(ts) {
    if (!ts.length) return pill('No tills yet');
    const closed = ts.filter((t) => t.closed); const out = closed.filter((t) => t.variance);
    if (closed.length < ts.length) return pill(`${closed.length} of ${ts.length} closed`, 'warn');
    return out.length ? pill(`Closed · ${out.length} out`, 'warn') : pill(ts.length === 1 ? 'Closed' : `All ${ts.length} closed`, 'ok');
  }
  function shopsToday(sh, model, ctx, state, tw) {
    const today = sh.today || isoDay(ctx.now || Date.now()); const day = state.day || defaultDay(sh, ctx);
    const shops = shopsOf(sh); const row = (id) => (sh.days || []).find((d) => d.site_id === id && d.business_date === day);
    const figs = shops.map((s) => ({ s, f: dayFigures(row(s.id)), ts: tillsOf(sh, s.id, row(s.id)) }));
    const all = sumFig(figs.map((x) => x.f)); const avg = all.sales ? Math.round((all.takings + all.refunds) / all.sales) : 0;
    const needs = shopNeeds(sh, ctx, day);
    const head = shopsHead(sh, ctx, state, `${esc(longDay(today))} · ${day === today ? 'today’s takings so far' : `${esc(dayName(day, today).toLowerCase())}’s takings`} and what needs you, every shop side by side`, daySelect(sh, ctx, state));
    const share = figs.filter((x) => x.f.takings > 0);
    const tot = share.reduce((s, x) => s + x.f.takings, 0) || 1;
    const combined = `<section class="cc-panel cc-sh-card cc-sh-all"><small class="cc-meta">All shops · ${esc(dayName(day, today).toLowerCase())}</small><b class="cc-sh-big">${esc(usd(all.takings))}</b>
      <span class="cc-meta">${plural(all.sales, 'sale')}${all.sales ? ` · average ${esc(usd(avg))}` : ''}</span>
      <div class="cc-sh-share" aria-hidden="true">${share.map((x) => `<i style="width:${(x.f.takings / tot) * 100}%;background:${colourOf(sh, x.s.id)}"></i>`).join('') || '<i style="width:100%;background:var(--cc-line)"></i>'}</div>
      <div class="cc-sh-legend">${share.map((x) => `<span>${swatch(colourOf(sh, x.s.id))}${esc(x.s.name.split(' ')[0])} ${Math.round((x.f.takings / tot) * 100)}%</span>`).join('')}</div></section>`;
    const cards = figs.map(({ s, f }) => `<button type="button" class="cc-panel cc-sh-card" data-cc-shop="${esc(s.id)}" aria-label="Open ${esc(s.name)}"><span class="cc-sh-name">${swatch(colourOf(sh, s.id))}<b>${esc(s.name)}</b></span>
      <b class="cc-sh-mid">${esc(usd(f.takings))}</b><span class="cc-meta">${plural(f.sales, 'sale')}${f.sales ? ` · average ${esc(usd(f.avg))}` : ''}</span>${bars(f.hours, colourOf(sh, s.id))}</button>`).join('');
    const tbl = `<div class="cc-tblwrap"><table class="cc-tbl cc-sh-tbl"><thead><tr><th>Shop</th><th class="cc-r">Takings</th><th class="cc-r">${esc(tw)}</th><th class="cc-r cc-hide-s">Refunds</th><th class="cc-r">Tills</th></tr></thead><tbody>
      ${figs.map(({ s, f, ts }) => `<tr><td><button type="button" class="cc-lnk cc-sh-lnk" data-cc-shop="${esc(s.id)}">${swatch(colourOf(sh, s.id))}${esc(s.name)}</button></td><td class="cc-r">${esc(dollars(f.takings))}</td><td class="cc-r">${esc(dollars(f.tax))}</td><td class="cc-r cc-hide-s">${esc(dollars(f.refunds))}</td><td class="cc-r">${tillPill(ts)}</td></tr>`).join('')}
      <tr class="cc-sh-total"><td>All shops</td><td class="cc-r">${esc(dollars(all.takings))}</td><td class="cc-r">${esc(dollars(all.tax))}</td><td class="cc-r cc-hide-s">${esc(dollars(all.refunds))}</td><td class="cc-r">${figs.reduce((n, x) => n + x.ts.filter((t) => t.closed).length, 0)} of ${figs.reduce((n, x) => n + x.ts.length, 0)}</td></tr></tbody></table></div>
      <h3 class="cc-sh-h3">How customers paid, all shops</h3>${mixBar(all.tenders)}`;
    const needsHtml = (needs.length ? needs.map((n) => `<div class="cc-li"><span class="cc-ib ${tn(n.tone)}">${ic(n.icon)}</span><div class="cc-t"><b>${esc(n.title)}</b>${n.detail ? `<small>${esc(n.detail)}</small>` : ''}</div>${n.go ? btn(esc(n.label), `data-cc-go="${n.go}"`, 'sm s') : btn('Mark as seen', `data-cc-act="shop-ack" data-key="${esc(n.key)}"`, 'sm s')}</div>`).join('') : '')
      + `<div class="cc-li"><span class="cc-ib is-ok">${ic('check')}</span><div class="cc-t"><b>${needs.length ? 'Everything else is looked after' : 'Nothing needs you'}</b><small>${figs.length ? `${figs.reduce((n, x) => n + x.ts.filter((t) => t.closed && !t.variance).length, 0)} of ${figs.reduce((n, x) => n + x.ts.length, 0)} tills closed and balanced · ${(sh.devices || []).filter((d) => !d.retired).length} PCs sending` : 'Sales arrive here as each till sells.'}</small></div></div>`;
    return { head, html: `<div class="cc-sh-cards">${combined}${cards}</div>
      <div class="cc-g2 cc-sh-g2">${panel('Needs you', needsHtml, { sub: sh.me && !sh.me.all_shops ? 'Your shops' : 'Across all shops', id: 'cc-shneeds' })}
        ${panel(`Each shop ${dayName(day, today).toLowerCase()}`, tbl, { right: go('Open report', 'shops', 'reports') })}</div>
      ${note(`Takings are what customers paid (with ${esc(tw)}), less refunds and voided sales, on each shop’s own business day (${shops.some((s) => s.day_end === 'till_close') ? 'some shops count their day until the till closes' : 'midnight in each shop’s time zone'}). They match each till’s own Today screen. Marking a line as seen doesn’t change anything at the shop.`)}` };
  }
  function shopDrill(sh, model, ctx, state, tw, tabs, viewing) {
    const s = sh.sites.find((x) => x.id === state.shop); const today = sh.today || isoDay(ctx.now || Date.now()); const day = state.day || defaultDay(sh, ctx);
    const row = (sh.days || []).find((d) => d.site_id === s.id && d.business_date === day); const f = dayFigures(row); const ts = tillsOf(sh, s.id, row);
    const best = shopReport((sh.events || []).filter((e) => e.site_id === s.id), 'item', { from: day, to: day }).rows.slice(0, 5);
    const pcs = (sh.devices || []).filter((d) => d.site_id === s.id);
    const low = (sh.stock || []).filter((x) => x.site_id === s.id && x.reorder > 0 && x.qty <= x.reorder);
    const back = onlyShop(sh) ? '' : `<button type="button" class="cc-crumb" data-cc-shop="">${ic('back')} All shops</button>`;
    const head = headHtml(s.name, `${esc(s.code)} · ${esc(s.timezone || 'the PC’s own time zone')} · the day ends ${s.day_end === 'till_close' ? 'when the till closes' : 'at midnight'} · ${esc(longDay(day))}`, daySelect(sh, ctx, state));
    return `${back}${head}${tabs}${viewing}
      <div class="cc-stats">${stat('card', usd(f.takings), 'Takings', dayName(day, today).toLowerCase())}${stat('info', usd(f.tax), tw, 'collected')}${stat('refresh', usd(f.refunds), 'Refunds', row ? plural(row.refund_count || 0, 'refund') : 'none')}${stat('grid', String(f.sales), 'Sales', f.sales ? `average ${usd(f.avg)}` : 'none yet')}</div>
      <div class="cc-g2 cc-sh-g2">${panel('Sales by hour', `${bars(f.hours, colourOf(sh, s.id))}<h3 class="cc-sh-h3">How customers paid</h3>${mixBar(f.tenders)}`)}
        ${panel('Tills', ts.length ? ts.map((t) => `<div class="cc-li"><i class="cc-dot ${t.closed ? (t.variance ? 'is-warn' : 'is-ok') : 'is-warn'}"></i><div class="cc-t"><b>${esc(t.name)}</b><small>${t.closed ? (t.variance ? `${t.variance > 0 ? 'Over' : 'Short'} by ${esc(usd(Math.abs(t.variance)))}` : 'Closed and balanced') : 'Still open'}</small></div>${t.closed ? pill(t.variance ? 'Out' : 'Balanced', t.variance ? 'warn' : 'ok') : pill('Open', 'warn')}</div>`).join('') : empty('No tills yet', 'Join this shop’s tills under Shops & PCs.'))}</div>
      <div class="cc-g2 cc-sh-g2">${panel('Best sellers', best.length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Product</th><th class="cc-r">Qty</th><th class="cc-r">Net</th>${sh.costs ? '<th class="cc-r">Gross profit</th>' : ''}</tr></thead><tbody>${best.map((r) => `<tr><td>${esc(r.name)}</td><td class="cc-r">${esc(qtyTxt(r.net_qty))}</td><td class="cc-r">${esc(dollars(r.net))}</td>${sh.costs ? `<td class="cc-r">${r.profit == null ? '—' : esc(dollars(r.profit))}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : empty('No sales yet'), { right: go('All reports', 'shops', 'reports') })}
        ${panel('PCs and stock', `${pcs.map((d) => syncLine(d, ctx)).join('') || empty('No PCs joined yet')}${low.length ? `<h3 class="cc-sh-h3">Low here</h3>${low.slice(0, 4).map((x) => `<div class="cc-li"><span class="cc-ib is-warn">${ic('info')}</span><div class="cc-t"><b>${esc(x.name)}</b><small>Reorder at ${esc(qtyTxt(x.reorder))}</small></div>${pill(`${qtyTxt(x.qty)} left`, 'warn')}</div>`).join('')}` : ''}`)}</div>`;
  }
  function shopsReports(sh, model, ctx, state, tw) {
    const today = sh.today || isoDay(ctx.now || Date.now()); const from = state.rfrom || addDays(today, -6); const to = state.rto || today;
    const by = reportBy(sh, state.rby); const site = (sh.sites || []).some((s) => s.id === state.rsite) ? state.rsite : '';
    const names = Object.fromEntries((sh.sites || []).map((s) => [s.id, s.name]));
    const rep = shopReport(sh.events, by, { site, from, to }, names); const costs = !!sh.costs;
    const outside = sh.eventsFrom && from < sh.eventsFrom;
    const head = shopsHead(sh, ctx, state, 'The till’s own reports, across every shop you can see. Filters, a total row, and a CSV with exactly the same rows', btn(`${ic('ext')} Download CSV`, 'data-cc-act="shop-csv"', 's'));
    const first = (REPORT_BY.find((x) => x[0] === by) || [])[1];
    const cell = (r) => (by === 'hour' ? esc(r.key == null ? '—' : hourLabel(r.key)) : by === 'shop' ? `${swatch(colourOf(sh, r.key))}${esc(r.name)}` : esc(r.name));
    const html = `<div class="cc-fbar cc-sh-fbar">
        <label class="cc-sh-f"><span>From</span><input type="date" data-cc-filter="rfrom" value="${esc(from)}" max="${esc(to)}"></label>
        <label class="cc-sh-f"><span>To</span><input type="date" data-cc-filter="rto" value="${esc(to)}" min="${esc(from)}" max="${esc(today)}"></label>
        <label class="cc-sh-f"><span>Shop</span><select data-cc-filter="rsite"><option value="">${sh.me && !sh.me.all_shops ? 'All my shops' : 'All shops'}</option>${(sh.sites || []).filter((s) => s.kind === 'shop').map((s) => `<option value="${esc(s.id)}"${s.id === site ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        <label class="cc-sh-f"><span>Group by</span><select data-cc-filter="rby">${REPORT_BY.map(([k, l]) => `<option value="${k}"${k === by ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <span class="cc-fcnt" aria-live="polite">${plural(rep.total.count, 'sale')} · ${plural(rep.rows.length, 'row')}</span></div>
      ${outside ? note(`These pages hold sales from ${esc(day(sh.eventsFrom))}. Earlier days are being read…`) : ''}
      <div class="cc-panel cc-tblwrap"><table class="cc-tbl cc-sh-rep"><thead><tr><th>${esc(first)}</th><th class="cc-r">Sales</th><th class="cc-r cc-hide-s">Qty</th><th class="cc-r cc-hide-s">Sold</th><th class="cc-r cc-hide-s">Refunded</th><th class="cc-r cc-hide-s">Discounts</th><th class="cc-r">Net</th><th class="cc-r cc-hide-s">${esc(tw)}</th>${costs ? '<th class="cc-r">Gross profit</th>' : ''}</tr></thead><tbody>
        ${rep.rows.map((r) => `<tr><td>${cell(r)}</td><td class="cc-r">${r.count}</td><td class="cc-r cc-hide-s">${esc(qtyTxt(r.net_qty))}</td><td class="cc-r cc-hide-s">${esc(dollars(r.gross))}</td><td class="cc-r cc-hide-s">${esc(dollars(r.refunds))}</td><td class="cc-r cc-hide-s">${esc(dollars(r.discount))}</td><td class="cc-r"><b>${esc(dollars(r.net))}</b></td><td class="cc-r cc-hide-s">${esc(dollars(r.tax))}</td>${costs ? `<td class="cc-r">${r.profit == null ? '—' : esc(dollars(r.profit))}</td>` : ''}</tr>`).join('') || `<tr><td colspan="9">${empty('No sales in these dates', 'Choose other dates or another shop.')}</td></tr>`}
        ${rep.rows.length ? `<tr class="cc-sh-total"><td>Total</td><td class="cc-r">${rep.total.count}</td><td class="cc-r cc-hide-s">${esc(qtyTxt(rep.total.net_qty))}</td><td class="cc-r cc-hide-s">${esc(dollars(rep.total.gross))}</td><td class="cc-r cc-hide-s">${esc(dollars(rep.total.refunds))}</td><td class="cc-r cc-hide-s">${esc(dollars(rep.total.discount))}</td><td class="cc-r">${esc(dollars(rep.total.net))}</td><td class="cc-r cc-hide-s">${esc(dollars(rep.total.tax))}</td>${costs ? `<td class="cc-r">${esc(dollars(rep.total.profit))}</td>` : ''}</tr>` : ''}
      </tbody></table></div>
      ${note(`The same definitions as the till’s reports (sales less refunds, voided sales left out, each shop’s own business day), so a shop’s total here is its total on the till. All amounts are in each shop’s own currency, ${esc(tw)} included in Sold and Net.${costs ? ' Gross profit is net sales before tax less what the items cost when they were sold.' : ' Costs and margins aren’t shown: ask an owner if you need them.'}`)}`;
    return { head, html };
  }
  function shopsStock(sh, model, ctx, state, tw) {
    const { sites, items } = stockMatrix(sh); const q = String(state.q || '').trim().toLowerCase();
    const list = items.filter((x) => !q || `${x.name} ${x.sku} ${x.category}`.toLowerCase().includes(q));
    const ideas = moveIdeas(sh); const costs = !!sh.costs; const can = canChangeStock(sh, model, ctx);
    const stockSites = (sh.sites || []).filter((x) => x.kind !== 'head_office' && x.active !== false);
    const acts = (can ? btn(`${ic('plus')} Adjust stock`, 'data-cc-act="stock-form" data-kind="stock_adjust"', 's') + btn('Record a delivery', 'data-cc-act="stock-form" data-kind="stock_receive"', 's')
      + (stockSites.length > 1 ? btn('Move stock', 'data-cc-act="stock-form" data-kind="transfer"', 's') : '') + btn('Add a product', 'data-cc-act="product-edit" data-sku=""', 's') : '')
      + btn(`${ic('ext')} Download CSV`, 'data-cc-act="stock-csv"', 's');
    const head = shopsHead(sh, ctx, state, 'Stock at every shop and the warehouse, from each shop’s latest figures less what it has sold since', acts);
    if (can && state.stockForm) return { head, html: stockForm(sh, state) };
    if (can && state.productEdit) return { head, html: productForm(sh, state) };
    const priceOf = (it) => { const x = Object.values(it.at).find((y) => y.price != null); return x ? x.price : null; };
    const cell = (it, s) => { const x = it.at[s.id]; if (!x) return '<span class="cc-meta">—</span>';
      const lowp = x.reorder > 0 && x.qty <= x.reorder; const spare = !lowp && x.reorder > 0 && x.qty >= x.reorder * 3 && sites.some((o) => o.id !== s.id && it.at[o.id] && it.at[o.id].reorder > 0 && it.at[o.id].qty <= it.at[o.id].reorder);
      return lowp ? `<span class="cc-pl is-warn cc-sh-q">${esc(qtyTxt(x.qty))} low</span>` : spare ? `<span class="cc-pl is-acc cc-sh-q">${esc(qtyTxt(x.qty))} spare</span>` : esc(qtyTxt(x.qty)); };
    const html = `${panel('Move spare stock', ideas.length ? ideas.map((m) => `<div class="cc-li"><span class="cc-ib">${ic('send')}</span><div class="cc-t"><b>${esc(m.title)}</b><small>${esc(m.why)}</small></div></div>`).join('')
        : `<div class="cc-okline">${ic('check')}<span>Nothing to move: no shop is low on something another shop has spare.</span></div>`, { sub: 'Suggestions only: nothing moves from here. Transfers between shops come in a later step.' })}
      <div class="cc-fbar"><label class="cc-find">${ic('search')}<input type="search" data-cc-filter="q" value="${esc(state.q || '')}" placeholder="Search products" aria-label="Search products" autocomplete="off"></label><span class="cc-fcnt" aria-live="polite">Showing ${list.length} of ${items.length}</span></div>
      <div class="cc-panel cc-tblwrap"><table class="cc-tbl cc-sh-stock"><thead><tr><th>Product</th>${sites.map((s) => `<th class="cc-r">${swatch(colourOf(sh, s.id))}${esc(s.name)}</th>`).join('')}<th class="cc-r">All</th><th class="cc-r cc-hide-s">Price</th>${costs ? '<th class="cc-r cc-hide-s">Value at cost</th>' : ''}</tr></thead><tbody>
        ${list.map((it) => { const all = sites.reduce((n, s) => n + Number((it.at[s.id] || {}).qty || 0), 0); const val = sites.reduce((n, s) => n + Number((it.at[s.id] || {}).qty || 0) * Number((it.at[s.id] || {}).cost || 0), 0);
          return `<tr><td><b>${esc(it.name)}</b><small class="cc-meta cc-sh-sku">${esc(it.sku || '')}</small>${can && it.sku ? ` <button type="button" class="cc-lnk" data-cc-act="product-edit" data-sku="${esc(it.sku)}" aria-label="Change ${esc(it.name)}">Change</button>` : ''}</td>${sites.map((s) => `<td class="cc-r">${cell(it, s)}</td>`).join('')}<td class="cc-r"><b>${esc(qtyTxt(all))}</b></td><td class="cc-r cc-hide-s">${priceOf(it) == null ? '—' : esc(dollars(priceOf(it)))}</td>${costs ? `<td class="cc-r cc-hide-s">${esc(dollars(val))}</td>` : ''}</tr>`; }).join('') || `<tr><td colspan="${sites.length + 4}">${empty(items.length ? 'Nothing matches' : 'No stock figures yet', items.length ? 'Clear the search.' : 'Each shop sends its stock when its PC joins and after every till close.')}</td></tr>`}
      </tbody></table></div>
      ${note(can ? '“Low” means at or below that shop’s own reorder level. A change made here goes to the shop’s PC the next time it’s online, and is kept under Changes with who, when and why.'
        : '“Low” means at or below that shop’s own reorder level. Only the owner or an admin can change stock and products from here.')}`;
    return { head, html };
  }
  // ---- Stock and products from online (owner, 11 Dec 2026): the owner or an admin only; every change is kept (Changes)
  const CHANGE_WORDS = { stock_adjust: 'Stock count or adjustment', stock_receive: 'Delivery', transfer_out: 'Stock moved out', transfer_in: 'Stock moved in', product: 'Product or price', staff: 'Till staff' };
  // till staff online (11 Dec 2026): the till's own jobs (riyeser/perms.py on main); PINs are set at the till, never here
  const TILL_JOBS = [['cashier', 'Cashier'], ['supervisor', 'Supervisor / shift manager'], ['stock_staff', 'Stock & products'], ['kitchen', 'Kitchen staff'], ['manager', 'Manager'], ['readonly', 'Read-only']];
  const jobWord = (j) => ((TILL_JOBS.find((x) => x[0] === j) || [])[1]) || (j ? 'Custom' : '—');
  function shopsStaff(sh, model, ctx, state) {
    const ts = model.tillStaff; const can = canChangeStock(sh, model, ctx) && !!ts && ts.can_change === true;
    const shops = (sh.sites || []).filter((x) => x.kind !== 'head_office' && x.active !== false);
    const head = shopsHead(sh, ctx, state, 'Who works the tills at each shop, from each shop’s PC. Till PINs are set at the till by a manager, never online.', can ? btn(`${ic('plus')} Add a person`, 'data-cc-act="staff-edit" data-key=""', 's') : '');
    if (!ts) return { head, html: `<div class="cc-panel">${empty('Till staff isn’t ready yet', 'Riyeser’s server needs its next update, and each shop’s PC sends its list the next time it’s online.')}</div>` };
    if (can && state.staffForm) return { head, html: staffForm(sh, ts, state) };
    const list = ts.staff || [];
    const html = shops.map((s) => { const ppl = list.filter((p) => p.site_id === s.id);
      return panel(s.name, ppl.length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Name</th><th>Job</th><th>Till PIN</th><th>On</th><th></th></tr></thead><tbody>${ppl.map((p) => `<tr${p.active ? '' : ' class="cc-meta"'}><td><b>${esc(p.name || p.key)}</b></td>
          <td>${p.admin ? 'Administrator' : esc(jobWord(p.job))}</td><td>${p.has_pin ? pill('Set', 'ok') : pill('Not set yet', 'warn')}</td><td>${p.active ? pill('On', 'ok') : pill('Off')}</td>
          <td class="cc-r">${p.admin ? '<small class="cc-meta">Managed at the shop’s PC</small>' : can ? btn('Change', `data-cc-act="staff-edit" data-site="${esc(s.id)}" data-key="${esc(p.key)}"`, 's sm') : ''}</td></tr>`).join('')}</tbody></table></div>`
        : empty('No list from this shop yet', 'Its PC sends it the next time it’s online.'), { sub: ppl.length ? `${plural(ppl.filter((p) => p.active).length, 'person', 'people')} on` : '' }); }).join('') || `<div class="cc-panel">${empty('No shops yet')}</div>`;
    return { head, html: `${html}${note('Someone added here appears at the shop’s till; a manager then sets their PIN at the till (Settings → Users). Switching a person off stops them using the till. Every change is kept under Changes.')}` };
  }
  function staffForm(sh, ts, state) {
    const f = state.staffForm; const shops = (sh.sites || []).filter((x) => x.kind !== 'head_office' && x.active !== false);
    const p = f.key ? (ts.staff || []).find((x) => x.site_id === f.site && x.key === f.key) || {} : null; const v = { name: p ? p.name : '', job: p ? p.job : 'cashier', active: p ? p.active !== false : true, ...(f.values || {}) };
    const opt = (val, l, on) => `<option value="${esc(val)}"${on ? ' selected' : ''}>${esc(l)}</option>`;
    return `<button type="button" class="cc-crumb" data-cc-act="staff-close">${ic('back')} Till staff</button>
      <form class="cc-panel cc-form cc-sh-form cc-sh-edit" data-cc-form="staff" data-key="${esc(f.key || '')}" novalidate><h2 class="cc-pt"><span>${p ? `Change ${esc(p.name || p.key)}` : 'Add a person to a till'}</span><small>Their till PIN is set at the till by a manager.</small></h2>
        <div class="cc-g2 tight"><label class="cc-f"><span>Shop</span><select name="site"${p ? ' disabled' : ''}>${shops.map((x) => opt(x.id, x.name, x.id === (f.site || (shops[0] || {}).id))).join('')}</select></label>
          <label class="cc-f"><span>Name</span><input name="name" maxlength="80" value="${esc(v.name || '')}" autocomplete="off"${p ? ' readonly' : ''}></label></div>
        <div class="cc-g2 tight"><label class="cc-f"><span>Job</span><select name="job">${TILL_JOBS.map(([k, l]) => opt(k, l, k === v.job)).join('')}${v.job && !TILL_JOBS.some((x) => x[0] === v.job) ? opt('', 'Custom (keep as it is)', true) : ''}</select></label>
          ${p ? `<label class="cc-check"><input type="checkbox" name="off"${v.active ? '' : ' checked'}><span>Switch off (can’t use the till)</span></label>` : '<span></span>'}</div>
        <label class="cc-f"><span>Why <small>(kept with the change: who, when and why)</small></span><input name="why" maxlength="300" value="${esc(v.why || '')}" autocomplete="off" placeholder="For example: New starter on Monday"></label>
        ${f.error ? `<p class="cc-err" role="alert">${esc(f.error)}</p>` : ''}
        <div class="cc-frow">${btn('Cancel', 'data-cc-act="staff-close"', 's')}<span class="cc-grow"></span><button class="cc-btn">Send to the shop</button></div></form>`;
  }
  /** The staff form as a 'staff' change for shop_change_add (only what changed), or { error }. */
  function staffChangeOf(get, f, ts) {
    const why = String(get('why') || '').trim(); const p = f.key ? (ts.staff || []).find((x) => x.site_id === f.site && x.key === f.key) : null;
    const job = String(get('job') || ''); const name = String(get('name') || '').trim(); const site = f.key ? f.site : String(get('site') || f.site || '');
    let payload;
    if (!p) { if (!name) return { error: 'Type the person’s name.' }; if (!job) return { error: 'Choose the person’s job.' }; payload = { new: true, name, job }; }
    else { payload = { key: p.key }; if (job && job !== p.job) payload.job = job; const on = !get('off'); if (on !== (p.active !== false)) payload.active = on; if (Object.keys(payload).length < 2) return { error: 'Nothing has changed.' }; if (p.name) payload.name = p.name; }
    if (!site) return { error: 'Choose the shop.' };
    if (why.length < 3) return { error: 'Say why, in a few words. It goes in the record.' };
    return { kind: 'staff', site, payload, why };
  }
  const FORM_WORDS = { stock_adjust: ['Adjust stock', 'Set a product to what you counted, or add or take some away.'], stock_receive: ['Record a delivery', 'What arrived from a supplier. The shop’s PC makes the supplier bill.'],
    transfer: ['Move stock', 'Stock leaves one shop and arrives at the other once it has left.'] };
  // the buttons need the record: no answer from Riyeser online (its next update not applied yet) = read only
  function canChangeStock(sh, model, ctx) { return !!ctx.admin && !sh.viewing && !!model.shopChanges && model.shopChanges.can_change === true; }
  const amt = (c) => (c == null || c === '' ? '' : (Number(c) / 100).toFixed(2));
  const cents = (v) => { const n = parseFloat(String(v || '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) ? Math.round(n * 100) : null; };
  function stockForm(sh, state) {
    const f = state.stockForm; const { items } = stockMatrix(sh); const shops = (sh.sites || []).filter((x) => x.kind !== 'head_office' && x.active !== false);
    const site = f.site || (shops[0] || {}).id || ''; const here = items.filter((it) => it.at[site]);
    const rows = f.rows && f.rows.length ? f.rows : [{}]; const [title, sub] = FORM_WORDS[f.kind] || ['Change stock', ''];
    const opt = (v, l, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(l)}</option>`;
    const line = (r, i) => `<div class="cc-g2 tight cc-sc-line"><label class="cc-f"><span>Product</span><select name="p_${i}">${opt('', 'Choose a product', !r.key)}${here.map((it) => opt(it.key, `${it.name}${it.sku ? ` · ${it.sku}` : ''} (${qtyTxt(it.at[site].qty)} here)`, it.key === r.key)).join('')}</select></label>
      <div class="cc-frow">${f.kind === 'stock_adjust' ? `<label class="cc-f"><span>How</span><select name="m_${i}">${opt('set', 'Set to (I counted)', (r.mode || 'set') === 'set')}${opt('add', 'Add (− to take away)', r.mode === 'add')}</select></label>` : ''}
        <label class="cc-f"><span>${f.kind === 'stock_adjust' && (r.mode || 'set') === 'set' ? 'Counted' : 'Quantity'}</span><input name="q_${i}" inputmode="decimal" value="${esc(r.qty == null ? '' : r.qty)}" autocomplete="off" style="max-width:110px"></label>
        ${f.kind === 'stock_receive' ? `<label class="cc-f"><span>Cost each (ex tax)</span><input name="c_${i}" inputmode="decimal" value="${esc(r.cost == null ? '' : amt(r.cost))}" placeholder="Last cost" autocomplete="off" style="max-width:120px"></label>` : ''}
        ${rows.length > 1 ? btn('Remove', `data-cc-act="stock-row-del" data-i="${i}"`, 's sm') : ''}</div></div>`;
    return `<button type="button" class="cc-crumb" data-cc-act="stock-close">${ic('back')} Stock</button>
      <form class="cc-panel cc-form cc-sh-form cc-sh-edit" data-cc-form="stock" data-kind="${esc(f.kind)}" novalidate><h2 class="cc-pt"><span>${esc(title)}</span><small>${esc(sub)}</small></h2>
        <div class="cc-g2 tight"><label class="cc-f"><span>${f.kind === 'transfer' ? 'From' : 'Shop'}</span><select name="site">${shops.map((x) => opt(x.id, x.name, x.id === site)).join('')}</select></label>
          ${f.kind === 'transfer' ? `<label class="cc-f"><span>To</span><select name="to_site">${shops.filter((x) => x.id !== site).map((x) => opt(x.id, x.name, x.id === f.to)).join('')}</select></label>` : ''}
          ${f.kind === 'stock_receive' ? `<label class="cc-f"><span>Supplier</span><input name="supplier" maxlength="120" value="${esc(f.supplier || '')}" autocomplete="off" placeholder="For example Pacific Wholesale"></label>` : ''}</div>
        ${f.kind === 'stock_receive' ? `<label class="cc-f"><span>Their invoice or delivery number <small>(optional)</small></span><input name="reference" maxlength="60" value="${esc(f.reference || '')}" autocomplete="off"></label>` : ''}
        ${here.length ? rows.map(line).join('') : empty('No stock figures from this shop yet', 'They arrive when its PC joins and after each till close.')}
        ${here.length ? `<div class="cc-frow">${btn(`${ic('plus')} Another product`, 'data-cc-act="stock-row-add"', 's sm')}</div>` : ''}
        <label class="cc-f"><span>Why <small>(kept with the change: who, when and why)</small></span><input name="why" maxlength="300" value="${esc(f.why || '')}" autocomplete="off" placeholder="${f.kind === 'stock_receive' ? 'For example: Tuesday’s delivery' : f.kind === 'transfer' ? 'For example: Nadi is running low' : 'For example: Counted the shelf'}"></label>
        ${f.error ? `<p class="cc-err" role="alert">${esc(f.error)}</p>` : ''}
        <div class="cc-frow">${btn('Cancel', 'data-cc-act="stock-close"', 's')}<span class="cc-grow"></span><button class="cc-btn">Send to the shop</button></div></form>`;
  }
  function productForm(sh, state) {
    const f = state.productEdit; const { items } = stockMatrix(sh); const it = items.find((x) => x.sku && x.sku === f.sku) || null;
    const at = it ? Object.values(it.at)[0] || {} : {}; const v = { name: it ? it.name : '', price: at.price, category: it ? it.category : '', reorder: at.reorder, ...(f.values || {}) };
    return `<button type="button" class="cc-crumb" data-cc-act="stock-close">${ic('back')} Stock</button>
      <form class="cc-panel cc-form cc-sh-form cc-sh-edit" data-cc-form="product" data-sku="${esc(it ? it.sku : '')}" novalidate><h2 class="cc-pt"><span>${it ? `Change ${esc(it.name)}` : 'Add a product'}</span><small>At every shop. Each shop’s PC takes it the next time it’s online.</small></h2>
        <div class="cc-g2 tight"><label class="cc-f"><span>SKU</span><input name="sku" maxlength="64" value="${esc(it ? it.sku : (v.sku || ''))}"${it ? ' readonly' : ''} autocomplete="off" spellcheck="false"></label>
          <label class="cc-f"><span>Name</span><input name="name" maxlength="120" value="${esc(v.name || '')}" autocomplete="off"></label></div>
        <div class="cc-g2 tight"><label class="cc-f"><span>Price <small>(as the till sells it)</small></span><input name="price" inputmode="decimal" value="${esc(amt(v.price))}" autocomplete="off"></label>
          <label class="cc-f"><span>Category</span><input name="category" maxlength="40" value="${esc(v.category || '')}" autocomplete="off"></label></div>
        <div class="cc-g2 tight"><label class="cc-f"><span>Reorder when down to</span><input name="reorder" inputmode="decimal" value="${esc(v.reorder == null ? '' : v.reorder)}" autocomplete="off"></label>
          ${it ? `<label class="cc-check"><input type="checkbox" name="off"${v.off ? ' checked' : ''}><span>Take it off sale</span></label>` : '<span></span>'}</div>
        <label class="cc-f"><span>Why <small>(kept with the change: who, when and why)</small></span><input name="why" maxlength="300" value="${esc(v.why || '')}" autocomplete="off" placeholder="For example: New price list"></label>
        ${f.error ? `<p class="cc-err" role="alert">${esc(f.error)}</p>` : ''}
        <div class="cc-frow">${btn('Cancel', 'data-cc-act="stock-close"', 's')}<span class="cc-grow"></span><button class="cc-btn">Send to every shop</button></div></form>`;
  }
  /** What a stock or product form asks for, for shop_change_add: { kind, site, payload, why } (error: what to put right). */
  function stockChangeOf(f, sh) {
    const d = (k) => f.get(k); const why = String(d('why') || '').trim(); const kind = f.kind;
    if (kind === 'product') {
      const { items } = stockMatrix(sh); const it = items.find((x) => x.sku && x.sku === f.sku); const at = it ? Object.values(it.at)[0] || {} : {};
      const sku = String(d('sku') || '').trim(); const name = String(d('name') || '').trim(); const price = cents(d('price')); const cat = String(d('category') || '').trim();
      const ro = String(d('reorder') || '').trim() === '' ? null : Number(d('reorder'));
      if (!sku) return { error: 'Type the product’s SKU.' };
      if (!it && (!name || price == null)) return { error: 'A new product needs a name and a price.' };
      if (ro != null && !(ro >= 0)) return { error: 'The reorder level is a number, 0 or more.' };
      const payload = { sku }; if (!it) payload.new = true;
      if (name && (!it || name !== it.name)) payload.name = name;
      if (price != null && (!it || price !== at.price)) payload.price = price;
      if (!it ? cat : cat !== (it.category || '')) payload.category = cat;
      if (ro != null && (!it || ro !== at.reorder)) payload.reorder = ro;
      if (it && d('off')) payload.active = false;
      if (Object.keys(payload).length < 2) return { error: 'Nothing has changed.' };
      if (why.length < 3) return { error: 'Say why, in a few words. It goes in the record.' };
      return { kind, site: null, payload, why };
    }
    const { items } = stockMatrix(sh); const lines = [];
    for (const r of f.rows) {
      if (!r.key && (r.qty == null || r.qty === '')) continue;
      const it = items.find((x) => x.key === r.key); if (!it) return { error: 'Choose a product on each line.' };
      const qty = Number(r.qty); if (r.qty === '' || r.qty == null || !Number.isFinite(qty)) return { error: `${it.name}: type a quantity.` };
      if ((kind !== 'stock_adjust' || (r.mode || 'set') === 'set') && qty < 0) return { error: `${it.name}: the quantity can’t be below 0.` };
      if (kind !== 'stock_adjust' && qty === 0) return { error: `${it.name}: type how many.` };
      lines.push({ key: it.key, sku: it.sku, name: it.name, qty, ...(kind === 'stock_adjust' ? { mode: r.mode || 'set' } : {}), ...(kind === 'stock_receive' && r.cost != null ? { cost: r.cost } : {}),
        ...(kind === 'transfer' && it.at[f.site] && it.at[f.site].cost != null ? { cost: it.at[f.site].cost } : {}) });
    }
    if (!lines.length) return { error: 'Add at least one product.' };
    if (kind === 'stock_receive' && !String(d('supplier') || '').trim()) return { error: 'Type the supplier’s name.' };
    if (kind === 'transfer' && !d('to_site')) return { error: 'Choose the shop it goes to.' };
    if (why.length < 3) return { error: 'Say why, in a few words. It goes in the record.' };
    const payload = { lines, ...(kind === 'stock_receive' ? { supplier: String(d('supplier')).trim(), reference: String(d('reference') || '').trim() || undefined } : {}), ...(kind === 'transfer' ? { to_site: d('to_site') } : {}) };
    return { kind, site: f.site, payload, why };
  }
  function changeLine(c, names) {
    const p = c.payload || {}; const shop = names[c.site_id] || '';
    if (c.kind === 'staff') return `${shop ? `${shop}: ` : ''}${p.new ? `New: ${p.name} (${jobWord(p.job)})` : [p.name || p.key, p.job ? `job ${jobWord(p.job)}` : '', p.active === false ? 'switched off' : p.active === true ? 'switched on' : ''].filter(Boolean).join(' · ')}`;
    if (c.kind === 'product') return [p.new ? `New: ${p.name} (${p.sku})` : p.sku, p.price != null ? `price ${dollars(p.price)}` : '', p.name && !p.new ? `name ${p.name}` : '', p.category != null && !p.new ? `category ${p.category || 'none'}` : '',
      p.reorder != null ? `reorder at ${qtyTxt(p.reorder)}` : '', p.active === false ? 'taken off sale' : ''].filter(Boolean).join(' · ');
    const ls = (p.lines || []).map((l) => `${c.kind === 'stock_adjust' ? (l.mode === 'add' ? `${l.qty > 0 ? '+' : ''}${qtyTxt(l.qty)}` : `= ${qtyTxt(l.qty)}`) : qtyTxt(l.qty)} ${l.name || l.sku}`).join(', ');
    return `${shop ? `${shop}: ` : ''}${c.kind === 'stock_receive' ? `from ${p.supplier}${p.reference ? ` (${p.reference})` : ''}: ` : c.kind === 'transfer_out' ? `to ${p.other_name}: ` : c.kind === 'transfer_in' ? `from ${p.other_name}: ` : ''}${ls}`;
  }
  const CH_STATUS = { waiting: ['Waiting for the shop’s PC', 'warn'], started: ['Being done', 'warn'], done: ['Done', 'ok'], failed: ['Not done', 'bad'], cancelled: ['Cancelled', ''] };
  function shopsChanges(sh, model, ctx, state) {
    const ch = model.shopChanges; const can = canChangeStock(sh, model, ctx);
    const names = Object.fromEntries((sh.sites || []).map((s) => [s.id, s.name]));
    const head = shopsHead(sh, ctx, state, 'Every stock and product change made online: who, when, why, and what each shop’s PC did. Kept for good; never edited.', can ? btn(`${ic('plus')} Change stock`, 'data-cc-go="shops:stock"', 's') : '');
    if (!ch) return { head, html: `<div class="cc-panel">${empty('The record isn’t ready yet', 'Riyeser’s server needs its next update first.')}</div>` };
    const list = ch.changes || [];
    const row = (c) => { const [w, tone] = CH_STATUS[c.status] || [c.status, '']; const canCancel = can && c.status === 'waiting';
      return `<tr><td>${esc(day(c.made_at))}<small class="cc-meta cc-sh-sku">${esc(new Date(c.made_at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }))}</small></td>
        <td><b>${esc(CHANGE_WORDS[c.kind] || c.kind)}</b><small class="cc-meta cc-sh-sku">${esc(changeLine(c, names))}</small></td><td class="cc-hide-s">${esc(c.made_by || '—')}</td><td>${esc(c.why || '')}</td>
        <td>${pill(c.kind === 'product' && c.status === 'waiting' && c.pcs ? `${c.pcs_done || 0} of ${c.pcs} PCs` : w, tone)}${c.result ? `<small class="cc-meta cc-sh-sku">${esc(c.result)}</small>` : ''}${c.cancel_why ? `<small class="cc-meta cc-sh-sku">${esc(c.cancel_why)}</small>` : ''}
          ${canCancel ? (state.cancelChange === String(c.id) ? `<form class="cc-frow" data-cc-form="cancelchange" data-id="${esc(c.id)}"><input name="why" maxlength="300" placeholder="Why cancel?" aria-label="Why cancel this change" autocomplete="off">${btn('Keep it', 'data-cc-act="change-cancel" data-id=""', 's sm')}<button class="cc-btn sm">Cancel it</button></form>`
            : btn('Cancel…', `data-cc-act="change-cancel" data-id="${esc(c.id)}"`, 's sm')) : ''}</td></tr>`; };
    return { head, html: `${state.changeSaid ? note(esc(state.changeSaid), 'check') : ''}<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>When</th><th>What</th><th class="cc-hide-s">By</th><th>Why</th><th>What happened</th></tr></thead><tbody>
      ${list.map(row).join('') || `<tr><td colspan="5">${empty('No changes yet', can ? 'Adjust stock, record a delivery, move stock or change a product under Stock.' : 'The owner or an admin makes them under Stock.')}</td></tr>`}</tbody></table></div>
      ${note('A shop’s change is done once, by one of its PCs, when it’s online; a move arrives only after it has left the other shop. A product change goes to every PC that was linked when it was made. The online change wins.')}` };
  }
  const TZS = ['Australia/Sydney', 'Australia/Melbourne', 'Australia/Brisbane', 'Australia/Adelaide', 'Australia/Darwin', 'Australia/Perth', 'Australia/Hobart', 'Pacific/Auckland', 'Pacific/Fiji', 'Pacific/Apia', 'Pacific/Tongatapu', 'Pacific/Efate', 'Pacific/Port_Moresby', 'Pacific/Guadalcanal', 'Pacific/Honolulu', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'UTC'];
  const KIND_WORDS = { shop: 'Shop', warehouse: 'Warehouse', head_office: 'Head office' };
  const DEV_ROLES = [['till', 'A till'], ['shop_office', 'The shop’s office'], ['head_office', 'Head office']];
  function shopsPcs(sh, model, ctx, state, tw) {
    const manage = !!ctx.admin && !sh.viewing; const owner = !!ctx.owner && !sh.viewing;   // shops and PCs: the owner and admins only
    const g = sh.group || { structure: 'one_company', pricing: 'undecided' };
    const head = shopsHead(sh, ctx, state, 'Your shops, the warehouse and head office, and which PC is in which', manage ? btn(`${ic('plus')} Add a shop`, 'data-cc-act="site-edit" data-id="new"') : '');
    if (state.siteEdit) return { head, html: siteForm(sh, model, state.siteEdit, state) };
    const cards = linkCards(sh, model, ctx, state);
    const pcs = new Map(); for (const p of model.pcs || []) pcs.set(p.id, { id: p.id, name: p.name, lastSeen: p.lastSeen, thisPc: p.thisPc });
    for (const d of sh.devices || []) if (!pcs.has(d.device_id)) pcs.set(d.device_id, { id: d.device_id, name: d.name, lastSeen: d.last_seen });
    const joined = Object.fromEntries((sh.devices || []).filter((d) => !d.retired).map((d) => [d.device_id, d]));
    const siteName = (id) => ((sh.sites || []).find((s) => s.id === id) || {}).name || '—';
    const opt = (v, cur, l) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`;
    const html = `${cards}<div class="cc-g2 cc-sh-g2">
      ${panel('How the group is set up', `<form data-cc-form="group" class="cc-form cc-sh-form">
        <fieldset class="cc-fs"><legend>The shops are</legend>
          <label class="cc-check sm"><input type="radio" name="structure" value="one_company"${g.structure !== 'separate_companies' ? ' checked' : ''}${owner ? '' : ' disabled'}><span><b>One company</b><small>Every shop is a location in one set of books.</small></span></label>
          <label class="cc-check sm"><input type="radio" name="structure" value="separate_companies"${g.structure === 'separate_companies' ? ' checked' : ''}${owner ? '' : ' disabled'}><span><b>Separate companies</b><small>Each shop is its own company. Its own books come in a later step; for now this is recorded.</small></span></label></fieldset>
        <fieldset class="cc-fs"><legend>How multi-shop is charged <span class="cc-pln">Placeholder</span></legend>
          <label class="cc-check sm"><input type="radio" name="pricing" value="addon_per_shop"${g.pricing === 'addon_per_shop' ? ' checked' : ''}${owner ? '' : ' disabled'}><span><b>An add-on for each shop</b><small>A price for each shop beyond the first.</small></span></label>
          <label class="cc-check sm"><input type="radio" name="pricing" value="higher_plan"${g.pricing === 'higher_plan' ? ' checked' : ''}${owner ? '' : ' disabled'}><span><b>A higher plan</b><small>Multi-shop comes with a bigger plan.</small></span></label>
          <label class="cc-check sm"><input type="radio" name="pricing" value="undecided"${!['addon_per_shop', 'higher_plan'].includes(g.pricing) ? ' checked' : ''}${owner ? '' : ' disabled'}><span><b>Not decided yet</b><small>Nothing changes.</small></span></label>
          <p class="cc-p cc-meta">Not connected to billing: nothing is charged and your plan doesn’t change.</p></fieldset>
        <div class="cc-kv"><span>Tax</span><b>${esc(tw)} <small>(from the country: ${esc((model.business || {}).country || 'not set')})</small></b></div>
        ${owner ? `<label class="cc-f"><span>Why the change <small>(for the history)</small></span><input name="why" maxlength="300" autocomplete="off" placeholder="For example: setting up the group"></label><div class="cc-frow"><span class="cc-grow"></span><button class="cc-btn">Save</button></div>` : '<p class="cc-p cc-meta">Only an owner changes how the group is set up.</p>'}</form>`)}
      ${panel('Shops', `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Shop</th><th class="cc-hide-s">Time zone</th><th>The day ends</th><th class="cc-r">PCs</th>${manage ? '<th aria-label="Change"></th>' : ''}</tr></thead><tbody>
        ${(sh.sites || []).map((s) => `<tr><td><span class="cc-cell">${swatch(colourOf(sh, s.id))}<span><b>${esc(s.name)}</b><small>${esc(s.code)} · ${esc(KIND_WORDS[s.kind] || s.kind)}${g.structure === 'separate_companies' && s.company_name ? ` · ${esc(s.company_name)}` : ''}</small></span></span></td>
          <td class="cc-hide-s">${esc(s.timezone || '—')}</td><td>${s.day_end === 'till_close' ? 'Till close' : 'Midnight'}</td><td class="cc-r">${(sh.devices || []).filter((d) => d.site_id === s.id && !d.retired).length}</td>${manage ? `<td class="cc-r">${btn('Change', `data-cc-act="site-edit" data-id="${esc(s.id)}"`, 'sm s')}</td>` : ''}</tr>`).join('') || `<tr><td colspan="5">${empty('No shops yet', manage ? 'Add a shop to start.' : '')}</td></tr>`}
      </tbody></table></div>`)}</div>
      ${panel('PCs and tills', `<div class="cc-tblwrap"><table class="cc-tbl cc-sh-pcs"><thead><tr><th>PC</th><th>Shop</th><th>What it does</th>${manage ? '<th aria-label="Join or take out"></th>' : ''}</tr></thead><tbody>
        ${[...pcs.values()].map((p) => { const j = joined[p.id];
          return `<tr><td><span class="cc-cell">${ic('pc')}<span><b>${esc(p.name)}${p.thisPc ? ' <i class="cc-you">this PC</i>' : ''}</b><small>${esc(j && j.collecting ? 'Collects its key the next time it’s online' : p.lastSeen ? `Seen ${ago(p.lastSeen, ctx.now).toLowerCase()}` : 'Not seen yet')}</small></span></span></td>
            ${manage && (sh.sites || []).length ? `<td data-label="Shop"><select name="site" form="pcj-${esc(p.id)}" aria-label="${esc(p.name)}: shop">${j ? '' : '<option value="">Not in a shop</option>'}${(sh.sites || []).map((s) => opt(s.id, j && j.site_id, s.name)).join('')}</select></td>
              <td data-label="What it does"><select name="role" form="pcj-${esc(p.id)}" aria-label="${esc(p.name)}: what it does">${DEV_ROLES.map(([k, l]) => opt(k, j ? j.role : 'till', l)).join('')}</select></td>
              <td class="cc-r"><form id="pcj-${esc(p.id)}" data-cc-form="pcjoin" data-id="${esc(p.id)}" data-name="${esc(p.name)}" class="cc-sh-inl"><button class="cc-btn sm">${j ? 'Save' : 'Join'}</button>${j ? btn('Take out', `data-cc-act="pc-leave" data-id="${esc(p.id)}" data-name="${esc(p.name)}"`, 'sm s danger') : ''}</form></td>`
              : `<td>${esc(j ? siteName(j.site_id) : 'Not in a shop')}</td><td>${esc(j ? (DEV_ROLES.find((r) => r[0] === j.role) || ['', j.role])[1] : '—')}</td>${manage ? '<td></td>' : ''}`}</tr>`; }).join('') || `<tr><td colspan="4">${empty('No PCs linked yet', 'Each PC links to the business when someone signs in to Riyeser Central on it (Devices → PCs).')}</td></tr>`}
      </tbody></table></div>
      ${note('Joining a PC gives it its own sync key, made by Riyeser online and kept on that PC. Riyeser online only accepts its sales for the shop it is in. Take it out and it stops at once; anything it hasn’t sent stays on the PC.', 'shield')}`)}`;
    return { head, html };
  }
  /** A short code from a shop's name: "Nadi Airport" → NADI, "Beach Kiosk" → BEACH; one already used gets a letter
   *  from the next word or a number (NADIA, NADI2). Empty when the name has no letters or numbers yet. */
  function suggestCode(name, taken = []) {
    const words = String(name || '').toUpperCase().normalize('NFKD').replace(/[^A-Z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length) return '';
    const used = new Set((taken || []).map((x) => String(x || '').toUpperCase()));
    let base = words[0].slice(0, 8);
    if (base.length < 2) base = words.map((w) => w[0]).join('').slice(0, 8);
    if (base.length < 2) return '';
    const tries = [base, ...(words.length > 1 ? [(base.slice(0, 7) + words[1][0])] : []), ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => base.slice(0, 7) + n)];
    return tries.find((c) => !used.has(c)) || '';
  }
  /** A new shop's time zone from the business's country (Australia first, CLAUDE.md). */
  function tzFor(country) {
    const c = String(country || '').trim().toLowerCase();
    return { nz: 'Pacific/Auckland', 'new zealand': 'Pacific/Auckland', fj: 'Pacific/Fiji', fiji: 'Pacific/Fiji', ws: 'Pacific/Apia', samoa: 'Pacific/Apia',
      to: 'Pacific/Tongatapu', tonga: 'Pacific/Tongatapu', vu: 'Pacific/Efate', vanuatu: 'Pacific/Efate', pg: 'Pacific/Port_Moresby', sg: 'Asia/Singapore',
      gb: 'Europe/London', uk: 'Europe/London', 'united kingdom': 'Europe/London' }[c] || 'Australia/Sydney';
  }
  /** What's wrong with the shop form, field by field (none: {}). */
  function siteErrors(f) {
    const e = {};
    if (!f.name) e.name = 'Type the shop’s name.';
    if (!/^[A-Z0-9]{2,8}$/.test(f.code || '')) e.code = f.code ? 'Use 2 to 8 letters or numbers, with no spaces.' : 'Type a short code, like NADI.';
    if ((f.why || '').length < 3) e.why = 'Say why, in a few words. It goes in the history.';
    return e;
  }
  // 2.14.1 (owner, 5 Dec 2026): a message shows only after Save is pressed, or once someone leaves a field they changed.
  function siteForm(sh, model, id, state) {
    const s = (sh.sites || []).find((x) => x.id === id) || { code: '', name: '', kind: 'shop', timezone: tzFor((model.business || {}).country), day_end: 'midnight', company_name: '' };
    const sep = (sh.group || {}).structure === 'separate_companies'; const f = state.siteForm || {};
    const v = { ...s, ...(f.values || {}) }; const errs = f.tried ? siteErrors({ ...v, why: (f.values || {}).why || '' }) : {};
    const fe = (k) => `<small class="cc-fe" data-fe="${k}" role="alert">${errs[k] ? esc(errs[k]) : ''}</small>`;
    const bad = (k) => (errs[k] ? ' bad' : '');
    const zones = [...new Set([v.timezone, ...TZS].filter(Boolean))];
    return `<button type="button" class="cc-crumb" data-cc-act="site-close">${ic('back')} Shops &amp; PCs</button>
      <form class="cc-panel cc-form cc-sh-form cc-sh-edit" data-cc-form="site" data-id="${esc(id === 'new' ? '' : id)}" data-codes="${esc((sh.sites || []).filter((x) => x.id !== id).map((x) => x.code).join(','))}" novalidate><h2 class="cc-pt"><span>${id === 'new' ? 'Add a shop' : `Change ${esc(s.name)}`}</span></h2>
        <div class="cc-g2 tight"><label class="cc-f${bad('name')}"><span>Name</span><input name="name" maxlength="60" value="${esc(v.name)}" placeholder="For example Nadi Airport" autocomplete="off">${fe('name')}</label>
          <label class="cc-f${bad('code')}"><span>Short code</span><input name="code" maxlength="8" value="${esc(v.code)}" autocomplete="off" spellcheck="false" style="text-transform:uppercase"${id === 'new' && !(f.values || {}).codeTyped ? ' data-auto="1"' : ''}>${errs.code ? fe('code') : `<small class="cc-fh" data-fh="code">2 to 8 letters or numbers.${id === 'new' ? ' Suggested from the name.' : ''}</small>${fe('code')}`}</label></div>
        <div class="cc-g2 tight"><label class="cc-f"><span>It is</span><select name="kind">${Object.entries(KIND_WORDS).map(([k, l]) => `<option value="${k}"${k === v.kind ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="cc-f"><span>Time zone</span><select name="timezone">${zones.map((z) => `<option${z === v.timezone ? ' selected' : ''}>${esc(z)}</option>`).join('')}</select></label></div>
        <fieldset class="cc-fs"><legend>The shop’s day ends</legend>
          <label class="cc-check sm"><input type="radio" name="day_end" value="midnight"${v.day_end !== 'till_close' ? ' checked' : ''}><span><b>At midnight</b><small>In the shop’s own time zone.</small></span></label>
          <label class="cc-check sm"><input type="radio" name="day_end" value="till_close"${v.day_end === 'till_close' ? ' checked' : ''}><span><b>When the till is closed</b><small>For late nights: a sale at 1 am counts on the evening’s day until the till closes.</small></span></label></fieldset>
        ${sep ? `<label class="cc-f"><span>Its company <small>(separate companies)</small></span><input name="company_name" maxlength="120" value="${esc(v.company_name || '')}" autocomplete="off"></label>` : ''}
        <label class="cc-f${bad('why')}"><span>Why <small>(for the history)</small></span><input name="why" maxlength="300" autocomplete="off" value="${esc((f.values || {}).why || '')}" placeholder="${id === 'new' ? 'For example: opening the airport shop' : 'For example: the airport stays open late'}">${fe('why')}</label>
        ${f.error ? `<p class="cc-err" role="alert">${esc(f.error)}</p>` : ''}
        <div class="cc-frow">${btn('Cancel', 'data-cc-act="site-close"', 's')}<span class="cc-grow"></span><button class="cc-btn">${id === 'new' ? 'Add the shop' : 'Save'}</button></div></form>`;
  }
  /** The shop form as someone types: the suggested code, Enter moving on, and a field's message once they leave it. */
  function siteFormEvent(f, e) {
    const t = e.target; if (!t || !t.name) return;
    const field = (n) => f.querySelector(`[name="${n}"]`);
    const show = (n) => { const box = f.querySelector(`[data-fe="${n}"]`); if (!box) return;
      const d = new FormData(f); const errs = siteErrors({ name: String(d.get('name') || '').trim(), code: String(d.get('code') || '').trim().toUpperCase(), why: String(d.get('why') || '').trim() });
      box.textContent = errs[n] || ''; const lab = box.closest('.cc-f'); if (lab) lab.classList.toggle('bad', !!errs[n]);
      const hint = f.querySelector(`[data-fh="${n}"]`); if (hint) hint.hidden = !!errs[n]; };
    if (e.type === 'input') {
      t.dataset.dirty = '1';
      if (t.name === 'code') { delete t.dataset.auto; t.value = t.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); }
      if (t.name === 'name') { const c = field('code'); if (c && c.dataset.auto) { c.value = suggestCode(t.value, (f.dataset.codes || '').split(',')); c.dataset.dirty = c.value ? '1' : ''; if (c.closest('.bad')) show('code'); } }
      if (t.closest('.bad')) show(t.name);   // a message already showing goes away as soon as it's put right
    } else if (e.type === 'focusout') {
      if (t.dataset.dirty && ['name', 'code', 'why'].includes(t.name)) show(t.name);
      if (t.name === 'name' && field('code') && field('code').dataset.dirty) show('code');
    } else if (e.type === 'keydown' && e.key === 'Enter' && t.tagName === 'INPUT' && t.name !== 'why') {
      e.preventDefault();   // Enter moves to the next box; only the last one (or the button) saves
      const all = [...f.querySelectorAll('input:not([type=radio]), select')]; const nx = all[all.indexOf(t) + 1]; if (nx) nx.focus();
    }
  }
  function syncState(d, now) {
    if (d.retired) return ['Taken out', ''];
    if (d.collecting) return ['Collecting its key', ''];
    if (!d.last_push_at) return ['Not sent yet', 'warn'];
    const h = (now - new Date(d.last_push_at).getTime()) / 3600e3;
    if (d.gaps > 0) return [`${d.gaps} missing`, 'warn'];
    return h < 0.5 ? ['Up to date', 'ok'] : h < 2 ? ['Quiet for a while', ''] : [`Quiet for ${h >= 48 ? `${Math.round(h / 24)} days` : `${Math.round(h)} h`}`, 'warn'];
  }
  const syncLine = (d, ctx) => { const [t, tone] = syncState(d, ctx.now || Date.now());
    return `<div class="cc-li"><span class="cc-lic">${ic('pc')}</span><div class="cc-t"><b>${esc(d.name)}</b><small>${esc((DEV_ROLES.find((r) => r[0] === d.role) || ['', d.role])[1])} · last sent ${esc(d.last_push_at ? ago(d.last_push_at, ctx.now).toLowerCase() : 'never')}</small></div>${pill(t, tone)}</div>`; };
  function shopsSync(sh, model, ctx, state) {
    const name = (id) => ((sh.sites || []).find((s) => s.id === id) || {}).name || '—'; const now = ctx.now || Date.now();
    const head = shopsHead(sh, ctx, state, 'Is every PC sending? Each till keeps selling without internet and sends its sales, once each, when it’s back');
    const html = `<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>PC</th><th>Shop</th><th class="cc-hide-s">What it does</th><th>Last sent</th><th class="cc-r cc-hide-s">Received</th><th class="cc-r">Status</th></tr></thead><tbody>
      ${(sh.devices || []).map((d) => { const [t, tone] = syncState(d, now); return `<tr><td><span class="cc-cell">${ic('pc')}<span><b>${esc(d.name)}</b><small class="cc-show-s">${esc(name(d.site_id))}</small></span></span></td><td>${esc(name(d.site_id))}</td><td class="cc-hide-s">${esc((DEV_ROLES.find((r) => r[0] === d.role) || ['', d.role])[1])}</td>
        <td>${esc(d.last_push_at ? ago(d.last_push_at, now) : 'Never')}</td><td class="cc-r cc-hide-s">${esc(String(d.received || 0))}</td><td class="cc-r">${pill(t, tone)}</td></tr>`; }).join('') || `<tr><td colspan="6">${empty('No PCs joined to a shop yet', 'Join them under Shops & PCs.')}</td></tr>`}
    </tbody></table></div>
    <div class="cc-g2 cc-sh-g2">${panel('What happens without internet', `<ul class="cc-ul"><li>The till keeps selling. It shows one small note, <b>“Offline · 3 sales waiting to send”</b>, and never a pop-up.</li>
      <li>When the internet is back, the sales go up by themselves, in order. Each one has its own id, so a sale sent twice is only ever counted once.</li>
      <li>Sales are only ever added. A correction is a new refund or void, never an edit.</li></ul>`)}
      ${panel('What “missing” means', `<p class="cc-p">Each PC numbers what it sends. A gap in the numbers shows here until the PC fills it, which it does by itself. A PC quiet for more than 2 hours while a shop is open shows under <b>Needs you</b>.</p>`)}</div>`;
    return { head, html };
  }


  // ---- Shop linking by code (owner approved the mock-ups, 6 Dec 2026)
  // Every shop, the warehouse and head office has its own link code (HQ-3MZT-8RWK). A new PC rings head office's code
  // from Settings → Link to a shop, says which branch and what it is, and waits; an owner, an admin or someone allowed to
  // manage people accepts it here after checking the 4-digit matching number the PC shows (or declines, with a reason
  // the PC is told). Riyeser online keeps every code on one master list, checks who may answer, and keeps the history.
  // model.link is link_overview(ws): { codes, requests, settings, pcs, online, recent }; null for anyone else.
  const LINK_DECLINE = [['unknown', 'We don’t know this PC'], ['branch', 'Wrong branch: ask again for the right one'], ['kind', 'It should be something else (a till, the warehouse or head office)'],
    ['replaced', 'This PC is being replaced'], ['other', 'Other']];
  const linkKind = (r) => (r.pc_kind === 'head_office' ? 'Head office' : r.pc_kind === 'warehouse' ? 'The warehouse' : r.role === 'till' ? 'A shop (till)' : 'A shop (office)');
  const pcWord = (d, kind) => (d.role === 'till' ? 'A till' : d.role === 'head_office' ? 'Head office' : kind === 'warehouse' ? 'The warehouse' : 'The shop’s office');
  const shortDay = (t) => (t ? new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) : '');
  const clock = (t) => new Date(t).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '').toLowerCase();
  function whenLine(t, now = Date.now()) {
    if (!t) return ''; const d = isoDay(new Date(t).getTime()); const today = isoDay(now);
    if (d === today) return `${new Date(t).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', hour12: false })} today`;
    if (d === addDays(today, -1)) return `yesterday, ${clock(t)}`;
    return `${shortDay(t)}, ${clock(t)}`;
  }
  const digits = (n, cls = '') => `<span class="cc-lk-num ${cls}" aria-label="${esc(String(n || '').split('').join(' '))}">${String(n || '').split('').map((c) => `<i>${esc(c)}</i>`).join('')}</span>`;
  /** A QR code of the text, drawn here (vendor qrcode-1.4.4.js, MIT, loaded by the page): nothing leaves the PC. */
  function qrSvg(text) {
    const make = typeof globalThis !== 'undefined' && typeof globalThis.qrcode === 'function' ? globalThis.qrcode : null;
    if (!make) return '';
    try { const q = make(0, 'M'); q.addData(String(text)); q.make(); return q.createSvgTag({ cellSize: 6, margin: 0, scalable: true }); } catch { return ''; }
  }
  function linkCards(sh, model, ctx, state) {
    const L = model.link; if (!L || sh.viewing) return '';
    const admin = !!ctx.admin;
    const codeOf = (id) => ((L.codes || []).find((c) => c.site_id === id) || {}).code || '';
    const sinceOf = (id) => ((L.pcs || []).find((p) => p.device_id === id) || {}).since;
    const order = [...(sh.sites || [])].sort((a, b) => (a.kind === 'head_office' ? -1 : b.kind === 'head_office' ? 1 : a.kind === 'warehouse' ? 1 : b.kind === 'warehouse' ? -1 : 0));
    const card = (s) => { const hq = s.kind === 'head_office'; const code = codeOf(s.id);
      const pcs = (sh.devices || []).filter((d) => d.site_id === s.id && !d.retired);
      return `<section class="cc-panel cc-lk-card${hq ? ' cc-lk-hq' : ''}" aria-label="${esc(s.name)}">
        <div class="cc-lk-top"><span class="cc-lk-name">${swatch(hq ? 'var(--cc-text)' : colourOf(sh, s.id))}<b>${esc(s.name)}</b><small>${hq ? 'Head office · the number new PCs call first' : esc(KIND_WORDS[s.kind] || s.kind)}</small></span>${admin ? btn('Change', `data-cc-act="site-edit" data-id="${esc(s.id)}"`, 'sm s') : ''}</div>
        <div class="cc-lk-code">${code ? `<code>${esc(code)}</code><span class="cc-lk-acts">${btn('Copy', `data-cc-act="copy" data-text="${esc(code)}" data-what="link"`, 'sm s')}${btn('Show QR', `data-cc-act="link-qr" data-id="${esc(s.id)}"`, 'sm s')}${admin ? btn('Make a new code', `data-cc-act="link-new" data-id="${esc(s.id)}" data-name="${esc(s.name)}"`, 'sm s') : ''}</span>` : '<span class="cc-meta">No link code yet: Riyeser’s server makes one as soon as it has its next update.</span>'}</div>
        <div class="cc-lk-inv">${btn('Invite a PC', `data-cc-act="link-invite" data-id="${esc(s.id)}" data-name="${esc(s.name)}"`, 'sm')}<small class="cc-meta">A one-time code you email or read out. No log-in needed on the PC.</small></div>
        <div class="cc-lk-pcs">${pcs.map((d) => { const since = sinceOf(d.device_id); const fresh = since && (ctx.now || Date.now()) - new Date(since).getTime() < 864e5;
          return `<div class="cc-lk-pc"><i class="cc-dot ${d.collecting ? 'is-warn' : 'is-ok'}"></i><b>${esc(d.name)}</b><small>${esc(d.collecting ? 'Collecting its key' : pcWord(d, s.kind))}</small><span>${since ? `since ${esc(shortDay(since))}${fresh ? ' · new' : ''}` : ''}</span></div>`; }).join('')
          || `<p class="cc-meta cc-lk-none">No PCs yet. ${hq ? 'Give this code to a new PC: it rings head office, then says which branch it’s for.' : 'A new PC can ring head office, or this code, and ask for this branch.'}</p>`}</div></section>`; };
    const hq = order.filter((s) => s.kind === 'head_office'); const rest = order.filter((s) => s.kind !== 'head_office');
    return `<div class="cc-lk-cards">${hq.map(card).join('')}<div class="cc-lk-grid">${rest.map(card).join('')}</div></div>${linkRules(L, ctx, state)}`;
  }
  function linkRules(L, ctx, state) {
    const admin = !!ctx.admin; const r = state.linkRules || {}; const was = !!(L.settings || {}).link_password; const on = r.on != null ? r.on : was;
    return panel('How new PCs link', `<form data-cc-form="linkrules" class="cc-form cc-lk-rules">
      <label class="cc-check cc-lk-opt"><input type="checkbox" checked disabled><span><b>Show a matching number on both sides</b><small>Like pairing a Bluetooth speaker: the PC and the Accept screen show the same 4 numbers, so whoever accepts can check on the phone that it’s the right PC. Always on.</small></span></label>
      <label class="cc-check cc-lk-opt"><input type="checkbox" name="pw_on"${on ? ' checked' : ''}${admin ? '' : ' disabled'}><span><b>Also ask for a link password <i class="cc-pln">Optional</i></b><small>Head office sets a password and gives it out by phone. A PC types it when it sends its request; without it, the request isn’t sent.</small></span></label>
      <label class="cc-f cc-lk-pw"><span>Link password</span><input type="password" name="pw" maxlength="72" autocomplete="new-password" placeholder="${on && was ? 'Leave empty to keep the one you set' : 'At least 8 characters'}"${on && admin ? '' : ' disabled'}></label>
      ${r.dirty ? `<label class="cc-f"><span>Why the change <small>(for the history)</small></span><input name="why" maxlength="300" autocomplete="off" placeholder="For example: a shop we don’t visit is joining"></label>
        ${r.error ? `<p class="cc-err" role="alert">${esc(r.error)}</p>` : ''}<div class="cc-frow"><span class="cc-grow"></span>${btn('Keep it as it was', 'data-cc-act="linkrules-undo"', 's')}<button class="cc-btn">Save</button></div>` : ''}
      <div class="cc-lk-rec"><b>Our recommendation: the matching number, on for everyone; the link password, off unless you want it.</b><span>A PC can only ever ask, never join by itself: an owner or admin always accepts. The matching number makes sure they accept the right PC, with nothing extra to remember. A link password adds a second secret to share and forget, so turn it on only for shops you don’t visit, or if a code has been passed around.</span></div>
    </form>`, { id: 'cc-lkrules' });
  }
  function shopsRequests(sh, model, ctx, state) {
    const L = model.link; const now = ctx.now || Date.now();
    const head = shopsHead(sh, ctx, state, 'Your shops, the warehouse and head office, and which PC is in which');
    if (!L) return { head, html: `<div class="cc-panel">${empty(model.shops && !ctx.admin ? 'Requests are for the owner and admins' : 'Requests aren’t ready yet', model.shops && !ctx.admin ? 'The owner, admins and anyone People → Access lets manage people see the PCs that ask to link.' : 'Riyeser’s server needs its next update first.')}</div>` };
    const rs = L.requests || [];
    const rows = rs.map((r) => `<tr><td><b class="cc-lk-pcn">${esc(r.device_name)}</b><small class="cc-meta cc-lk-who">${r.by_invite ? `With an invite code${r.asked_name && r.asked_name !== r.device_name ? ` (${esc(firstName(r.asked_name))})` : ''}` : `Asked by ${esc(firstName(r.asked_name))}`} in ${esc(r.program_name || progName(r.program))} · ${esc(whenLine(r.sent_at, now))}</small></td>
      <td data-label="Branch">${esc(r.site_name)}</td><td data-label="It will be">${esc(linkKind(r))}</td><td data-label="Matching number">${r.by_invite ? '<span class="cc-meta">Ask the PC</span>' : `<b class="cc-lk-mono">${esc(r.matching)}</b>`}</td>
      <td class="cc-r cc-lk-btns">${btn('Decline…', `data-cc-act="link-decline" data-id="${esc(r.id)}"`, 'sm danger')}${btn('Accept', `data-cc-act="link-accept" data-id="${esc(r.id)}"`, 'sm')}</td></tr>`).join('');
    const recent = (L.recent || []).slice(0, 6);
    const invs = (L.invites || []).slice(0, 10);
    const invWord = { waiting: ['Waiting to be used', 'is-warn'], used: ['Used', 'is-ok'], cancelled: ['Cancelled', 'is-bad'], expired: ['Ran out (24 hours)', 'is-bad'] };
    const invPanel = invs.length ? panel('Invite codes', invs.map((v) => { const w = invWord[v.status] || invWord.expired;
      return `<div class="cc-li"><i class="cc-dot ${w[1]}"></i><div class="cc-t"><b>PC-…${esc(v.hint)} · ${esc(v.site_name)}</b><small>${esc(w[0])} · made by ${esc(v.made_name)} ${esc(whenLine(v.created_at, now))}${v.emailed_to ? ` · emailed to ${esc(v.emailed_to)}` : ''}</small></div>${v.status === 'waiting' ? btn('Cancel', `data-cc-act="link-invite-cancel" data-id="${esc(v.id)}"`, 'sm s') : ''}</div>`; }).join('')
      + '<p class="cc-p cc-meta">Each code works once, for 24 hours. Only its last 4 characters are kept here.</p>') : '';
    const html = `${panel('', `<h2 class="cc-pt"><span>Requests to link</span>${pill(`${rs.length} waiting`)}</h2>
      ${rs.length ? `<div class="cc-tblwrap"><table class="cc-tbl cc-lk-req"><thead><tr><th>PC</th><th>Branch</th><th>It will be</th><th>Matching number</th><th aria-label="Accept or decline"></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : empty('Nobody is waiting', 'When a new PC rings head office’s code and says which branch it’s for, it shows here (and under Needs you).')}
      <p class="cc-p cc-meta cc-lk-foot">Owners, admins, and anyone People → Access allows to manage people see these. If you don’t know a PC, decline it: it’s told plainly and nothing changes. Requests not answered in 7 days are dropped.</p>`)}
      ${invPanel}${recent.length ? panel('Answered lately', recent.map((r) => `<div class="cc-li"><i class="cc-dot ${r.status === 'accepted' ? 'is-ok' : 'is-bad'}"></i><div class="cc-t"><b>${esc(r.device_name)}</b><small>${r.status === 'accepted' ? 'Accepted' : 'Declined'} by ${esc(r.decided_name || 'an admin')} · ${esc(whenLine(r.decided_at, now))}${r.reason ? ` · “${esc(r.reason)}”` : ''}</small></div></div>`).join('')) : ''}`;
    return { head, html };
  }
  const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || 'someone';
  /** The pop-ups of Shops & PCs and Requests (drawn in the page, not the system's): the QR, Accept with the matching number, Decline with a reason. */
  function linkDialog(sh, model, ctx, state) {
    const d = state.linkDlg; const L = model.link; if (!d || !L) return '';
    const wrap = (inner, label) => `<div class="cc-modal-bg"><div class="cc-modal" role="dialog" aria-modal="true" aria-labelledby="cc-dlg-t" aria-label="${esc(label)}">${inner}</div></div>`;
    if (d.kind === 'qr') { const s = (sh.sites || []).find((x) => x.id === d.id) || {}; const code = ((L.codes || []).find((c) => c.site_id === d.id) || {}).code || ''; const svg = qrSvg(code);
      return wrap(`<h2 id="cc-dlg-t" class="cc-dlg-c">${esc(s.kind === 'head_office' ? 'Head office’s' : `${s.name || 'The shop'}’s`)} link code</h2><p class="cc-p cc-meta cc-dlg-c">Scan it with the new PC’s camera, or type the code underneath.</p>
        <div class="cc-lk-qr">${svg || '<p class="cc-meta">The QR picture can’t be made here. Type the code instead.</p>'}</div><p class="cc-lk-big">${esc(code)}</p>
        <div class="cc-frow cc-dlg-btns cc-dlg-mid">${btn('Print', `data-cc-act="link-print" data-id="${esc(d.id)}"`, 's')}${btn('Done', 'data-cc-act="link-close"')}</div>`, 'Link code'); }
    if (d.kind === 'invite') {
      const v = d.res; const spoken = v ? String(v.code).replace(/-/g, '').split('').join(' ') : '';
      return wrap(`<h2 id="cc-dlg-t">Invite a PC to ${esc(d.name || 'this branch')}</h2>
        ${!v ? `<p class="cc-p cc-meta">${d.error ? '' : 'Making a one-time code…'}</p>` : `<p class="cc-p cc-meta">Give this code to the person at the new PC: copy it, email it, or read it out over the phone. On the PC: <b>Link to a shop → I have an invite code</b>.</p>
        <p class="cc-lk-big" aria-label="${esc(spoken)}">${esc(v.code)}</p><p class="cc-p cc-meta cc-dlg-c">Works once, until ${esc(whenLine(v.expires_at))}. Then the PC shows 4 numbers: you type them in <b>Requests</b> to finish (that’s the pairing).</p>
        <div class="cc-frow cc-dlg-c">${btn('Copy', `data-cc-act="copy" data-text="${esc(v.code)}" data-what="invite"`, 's')}</div>
        <form data-cc-form="linkinvitemail" class="cc-form cc-frow"><label class="cc-f cc-grow"><span>Email it to</span><input name="email" type="email" maxlength="200" autocomplete="off" placeholder="manager@yourshop.com.au" value="${esc(d.email || '')}"></label><button class="cc-btn s"${d.busy ? ' disabled' : ''}>${d.busy ? 'Sending…' : 'Email it'}</button></form>
        ${d.sent ? `<p class="cc-p" role="status">Emailed to ${esc(d.sent)}.</p>` : ''}`}
        ${d.error ? `<p class="cc-err" role="alert">${esc(d.error)}</p>` : ''}<div class="cc-frow cc-dlg-btns cc-dlg-mid">${btn('Done', 'data-cc-act="link-close"')}</div>`, 'Invite a PC');
    }
    const r = (L.requests || []).find((x) => x.id === d.id); if (!r) return '';
    if (d.kind === 'accept' && r.by_invite) return wrap(`<form data-cc-form="linkpair" data-id="${esc(r.id)}"><h2 id="cc-dlg-t">Accept ${esc(r.device_name)}?</h2><p class="cc-p cc-meta">It used an invite code and becomes ${esc(linkKind(r) === 'A shop (till)' ? 'a till' : linkKind(r) === 'A shop (office)' ? 'the shop’s office PC' : linkKind(r).toLowerCase())} at ${esc(r.site_name)}.</p>
      <label class="cc-f"><span>Type the 4 numbers the PC shows</span><input name="matching" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required placeholder="0000" class="cc-lk-mono"></label>
      <p class="cc-p cc-meta">Ask the person at the PC to read them out. Only that PC knows them, so typing them proves it’s the right one.</p>
      ${d.error ? `<p class="cc-err" role="alert">${esc(d.error)}</p>` : ''}<div class="cc-frow cc-dlg-btns">${btn('Not now', 'data-cc-act="link-close"', 's')}<button class="cc-btn"${d.busy ? ' disabled' : ''}>${d.busy ? 'Accepting…' : 'Accept'}</button></div></form>`, 'Accept a PC');
    if (d.kind === 'accept') return wrap(`<h2 id="cc-dlg-t">Accept ${esc(r.device_name)}?</h2><p class="cc-p cc-meta">It becomes ${esc(linkKind(r) === 'A shop (till)' ? 'a till' : linkKind(r) === 'A shop (office)' ? 'the shop’s office PC' : linkKind(r).toLowerCase())} at ${esc(r.site_name)}. Asked by ${esc(firstName(r.asked_name))} in ${esc(r.program_name || progName(r.program))} at ${esc(new Date(r.sent_at).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', hour12: false }))}.</p>
      <b class="cc-lk-h">Check the matching number</b><div class="cc-lk-match">${digits(r.matching, 'big')}<span class="cc-meta">The PC shows the same number. If you’re on the phone with ${esc(firstName(r.asked_name))}, ask them to read it out.</span></div>
      ${d.error ? `<p class="cc-err" role="alert">${esc(d.error)}</p>` : ''}<div class="cc-frow cc-dlg-btns">${btn('Not now', 'data-cc-act="link-close"', 's')}${btn(d.busy ? 'Accepting…' : 'The numbers match: accept', `data-cc-act="link-accept-ok" data-id="${esc(r.id)}" data-matching="${esc(r.matching)}"${d.busy ? ' disabled' : ''}`)}</div>`, 'Accept a PC');
    const why = d.why || 'unknown';
    return wrap(`<form data-cc-form="linkdecline" data-id="${esc(r.id)}"><h2 id="cc-dlg-t">Decline ${esc(r.device_name)}?</h2><p class="cc-p cc-meta">The PC is told, with your reason. Nothing changes on it.</p>
      <label class="cc-f"><span>Why</span><select name="why">${LINK_DECLINE.map(([k, l]) => `<option value="${k}"${k === why ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      ${why === 'other' ? `<label class="cc-f"><span>In a few words</span><input name="other" maxlength="200" autocomplete="off" value="${esc(d.other || '')}"></label>` : ''}
      ${d.error ? `<p class="cc-err" role="alert">${esc(d.error)}</p>` : ''}<div class="cc-frow cc-dlg-btns">${btn('Back', 'data-cc-act="link-close"', 's')}<button class="cc-btn danger">Decline</button></div></form>`, 'Decline a PC');
  }
  /** A page with the link code and its QR, printed from a hidden frame (for the shop's wall or the new PC's box). */
  function printLinkCode({ code = '', name = '', business = '', svg = '' } = {}) {
    if (typeof document === 'undefined') return;
    const fr = document.createElement('iframe'); fr.setAttribute('aria-hidden', 'true'); fr.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    document.body.appendChild(fr); const doc = fr.contentDocument; doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>Link code</title><style>body{font:15px/1.5 system-ui,Segoe UI,sans-serif;margin:40px;color:#1b2433;text-align:center}h1{font-size:22px;margin:0 0 4px}.q{width:240px;margin:24px auto}.q svg{width:100%;height:auto}.c{font:700 30px/1.2 Consolas,monospace;letter-spacing:.08em;margin:10px 0 24px}ol{text-align:left;max-width:460px;margin:0 auto}li{margin:6px 0}small{color:#5d6a82}</style></head><body>
      <h1>${esc(business)} · ${esc(name)}</h1><small>The link code new PCs call</small><div class="q">${svg}</div><div class="c">${esc(code)}</div>
      <ol><li>On the new PC, open Riyeser POS or Accounting and log in with your Riyeser account.</li><li>Go to <b>Settings → Link to a shop</b> (Accounting: <b>Setup → Link to a shop</b>) and type this code.</li><li>Say which branch, then <b>Send request</b>. Head office accepts after checking the 4-digit matching number.</li></ol></body></html>`);
    doc.close(); setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch { /* printing isn't available here */ } setTimeout(() => fr.remove(), 60000); }, 50);
  }


  /** Riyeser Central, Settings → This PC: link THIS PC to a shop by code, the same phone call as the programs'
   *  (Settings → Link to a shop). Central hands the key to the program with the company file, which runs the test. */
  function pcLinkPanel(pl, ctx) {
    const p = pl || {}; const c = p.call; const q = p.req; const a = p.answer;
    const kindWord = (k) => ({ shop: 'a shop', warehouse: 'the warehouse', head_office: 'head office' }[k] || 'a shop');
    const say = a ? `<p class="cc-err" role="alert">${esc(a.message || 'That didn’t work. Try again.')}</p>` : '';
    let body;
    if (q && q.linked) {
      const t = (q.test || {}).result || {}; const ok = !!(q.test && q.test.ok);
      body = `<div class="cc-okline">${ic(ok ? 'check' : 'info')}<span><b>${ok ? 'Linked and tested ✓' : 'Linked'} · ${esc((q.site || {}).name || '')} (${esc(KIND_WORDS[(q.site || {}).kind] || 'Shop')})</b>${q.decided_name ? ` · accepted by ${esc(q.decided_name)}` : ''}</span></div>
        ${ok ? '' : `<p class="cc-p cc-meta">${esc((t.ping && t.ping.why) || (t.sync && t.sync.why) || 'The test didn’t get through yet. Open the program on this PC (Settings → Link to a shop) and press Try again.')}</p>`}`;
    } else if (q && q.status === 'pending') {
      body = `<p class="cc-p"><b>Waiting for ${esc(q.business || 'head office')} to accept</b> · ${esc(kindWord(q.pc_kind))} at ${esc((q.site || {}).name || '')}. It checks quietly by itself.</p>
        <div class="cc-lk-match">${digits(q.matching, 'big')}<span class="cc-meta">Head office sees the same number when they accept. If they ring you, read it out.</span></div>
        <div class="cc-frow" style="margin-top:12px">${btn('Cancel request', 'data-cc-act="pclink-cancel"', 's')}</div>`;
    } else if (q && (q.status === 'declined' || q.status === 'expired' || q.status === 'cancelled' || q.status === 'gone')) {
      body = `<p class="cc-err" role="alert">${q.status === 'declined' ? `Head office declined: ${esc(q.decided_name || '')} said “${esc(q.reason || '')}”. Nothing changed on this PC.` : 'This request isn’t waiting any more. Nothing changed on this PC.'}</p><div class="cc-frow">${btn('Start again', 'data-cc-act="pclink-cancel"')}</div>`;
    } else if (q && q.status === 'accepted') {
      body = `<p class="cc-p">Accepted by ${esc(q.decided_name || 'head office')}. ${q.handedOver === false ? 'Open Riyeser POS or Accounting on this PC: Central hands it the key as soon as it answers.' : 'Collecting the key…'}</p>`;
    } else if (c) {
      const shops = (c.sites || []).filter((s) => s.kind !== 'head_office');
      body = `<form data-cc-form="pclink-send" class="cc-form"><p class="cc-p"><b>${esc(c.business)} · Head office</b> · ${c.online ? 'Online ✓' : 'reachable, taking requests'}</p>
        <label class="cc-f"><span>This PC is</span><select name="kind"><option value="shop">A shop (branch)</option><option value="warehouse">The warehouse</option><option value="head_office">Head office</option></select></label>
        <label class="cc-f"><span>Which branch</span><select name="site">${shops.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} · ${esc(KIND_WORDS[s.kind] || s.kind)}</option>`).join('')}</select></label>
        ${c.password ? '<label class="cc-f"><span>Link password <small>(head office gives it by phone)</small></span><input type="password" name="password" autocomplete="off" required></label>' : ''}${say}
        <div class="cc-frow">${btn('Back', 'data-cc-act="pclink-cancel"', 's')}<span class="cc-grow"></span><button class="cc-btn">Send request</button></div></form>`;
    } else {
      body = `<form data-cc-form="pclink-call" class="cc-form"><label class="cc-f"><span>Head office’s link code</span><input name="code" autocomplete="off" spellcheck="false" placeholder="HQ-XXXX-XXXX" required style="font-family:ui-monospace,Consolas,monospace;letter-spacing:.08em"></label>${say}
        <div class="cc-frow"><span class="cc-grow"></span><button class="cc-btn">Call head office</button></div></form>`;
    }
    return panel('Link this PC to a shop', `<p class="cc-p cc-meta">The same as Settings → Link to a shop in Riyeser POS or Accounting: ring head office’s code, say which branch, and an owner or admin accepts after checking the matching number. The program with the company file then sends this PC’s sales.</p>${body}`, { id: 'cc-pclink' });
  }

  // ---- People → Access
  function accessPage(model, ctx, state) {
    const ac = model.accessControl;
    if (!ac) return model.accessOff ? notReady('Access') : `<div class="cc-panel">${empty('Reading who can do what…')}</div>`;
    const me = ac.me || {}; const ownerLevel = !!me.owner_level && !state.viewAs; const manage = !!me.manage;
    const sites = ((model.shops || {}).sites || []); const siteName = (id) => (sites.find((s) => s.id === id) || {}).name || 'a shop';
    const people = ac.people || []; const names = Object.fromEntries((model.people || []).map((p) => [p.id, p.name]).concat(people.map((p) => [p.user_id, p.name])));
    if (state.accessPerson) { const p = people.find((x) => x.user_id === state.accessPerson); if (p) return accessPerson(p, ac, model, ctx, state); }
    const roles = ac.roles || ROLE_DEFAULTS;
    const sw = (r, k) => { const on = !!(roles[r] || {})[k];
      if (r === 'owner' || !ownerLevel) return on ? `<span class="cc-sh-tick" title="On">${ic('check')}<span class="cc-sr">On</span></span>` : '<span class="cc-sh-off" title="Off">–<span class="cc-sr">Off</span></span>';
      return `<label class="cc-tg"><input type="checkbox" role="switch" name="p_${r}_${k}"${on ? ' checked' : ''} aria-label="${esc(roleName(r))}: ${esc(permName(k))}"><i aria-hidden="true"></i></label>`; };
    const shopsTxt = (p) => (p.role === 'owner' || p.all_shops ? 'Every shop' : (p.sites || []).length ? (p.sites.length > 2 ? plural(p.sites.length, 'shop') : p.sites.map(siteName).join(', ')) : 'No shop yet');
    const exc = (p) => Object.entries(p.exceptions || {}).map(([k, v]) => `${v ? '+' : '−'} ${permName(k)}`);
    const hist = (ac.history || []).slice(0, 12);
    return `${panel('What each role can do', `<form data-cc-form="roles" class="cc-sh-form"><div class="cc-tblwrap"><table class="cc-tbl cc-sh-roles"><thead><tr><th>Can</th>${ROLES.map(([k, l, h]) => `<th class="cc-c"><b>${esc(l)}</b><small>${esc(h)}</small></th>`).join('')}</tr></thead><tbody>
        ${PERMS.map(([k, l, h]) => `<tr><td><b>${esc(l)}</b><small>${esc(h)}</small></td>${ROLES.map(([r]) => `<td class="cc-c" data-label="${esc(roleName(r))}">${sw(r, k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        ${ownerLevel ? `<div class="cc-sh-why"><label class="cc-f"><span>Why the change <small>(for the history)</small></span><input name="why" maxlength="300" autocomplete="off" placeholder="For example: shop managers can see margins"></label><button class="cc-btn">Save the roles</button></div>`
          : note('Only an owner changes what a role can do. An owner can always do everything.', 'lock')}</form>`, { sub: 'Ready-made roles. Switch anything on or off for everyone in that role.' })}
      ${panel('People', `<div class="cc-tblwrap"><table class="cc-tbl cc-sh-ppl"><thead><tr><th>Person</th><th>Role</th><th>Shops</th><th class="cc-hide-s">Just for them</th><th class="cc-hide-s">Programs</th>${manage ? '<th aria-label="Change"></th>' : ''}</tr></thead><tbody>
        ${people.map((p, i) => `<tr><td><span class="cc-cell">${avatar(p.name, i)}<span><b>${esc(p.name)}${p.user_id === (model.me || {}).id ? ' <i class="cc-you">you</i>' : ''}</b><small class="cc-show-s">${esc(roleName(p.role))} · ${esc(shopsTxt(p))}</small></span></span></td>
          <td>${p.role === 'owner' ? pill('Owner', 'acc') : esc(roleName(p.role))}</td><td>${esc(shopsTxt(p))}</td><td class="cc-hide-s">${exc(p).length ? exc(p).map((x) => `<span class="cc-sh-exc">${esc(x)}</span>`).join(' ') : '<span class="cc-meta">—</span>'}</td>
          <td class="cc-hide-s">${p.role === 'owner' && p.member_role === 'owner' ? 'Everything' : p.programs ? `<span class="cc-chips-s">${p.programs.slice(0, 5).map((id) => chip((PERSON_PROGS.find((x) => x[0] === id) || [])[2] || id)).join('')}</span>` : 'Every program'}</td>
          ${manage ? `<td class="cc-r">${p.member_role === 'owner' ? '' : `<button type="button" class="cc-lnk" data-cc-act="access-person" data-id="${esc(p.user_id)}" aria-label="Change ${esc(p.name)}’s access">Change</button>`}</td>` : ''}</tr>`).join('')}
      </tbody></table></div>`, { sub: 'Their role, which shops they see, and anything just for them' })}
      <div class="cc-g2 cc-sh-g2">${panel('The safety rules', `<ul class="cc-ul"><li>Only an owner can make someone an owner, or change an owner’s access.</li><li>Nobody can give themselves more access. Lowering your own is fine.</li>
        <li>Nobody can give a switch or a shop they don’t have themselves.</li><li>There is always at least one owner: the business’s owner always has everything.</li>
        <li>Riyeser online checks every one of these on every request, not just this screen.</li></ul>`)}
      ${panel('Changes', hist.length ? hist.map((h) => `<div class="cc-actrow"><time>${esc(ago(h.at, ctx.now))}</time><span><b>${esc(names[h.actor] || 'Someone')}</b> ${esc(auditWhat(h, names, siteName))}<small class="cc-sh-whyl">“${esc(h.why)}”</small></span></div>`).join('') : empty('No changes yet', 'Every change shows here: who, when and why.'), { sub: 'Who, when and why' })}</div>`;
  }
  function auditWhat(h, names, siteName) {
    if (h.what === 'access.person') { const a = h.after || {}; return `changed ${names[h.target] || 'someone'}’s access${a.role ? ` (${roleName(a.role)})` : ''}`; }
    if (/^role\./.test(h.what)) return `changed what the ${roleName(h.what.slice(5)).toLowerCase()} role can do`;
    if (h.what === 'group') return 'changed how the group is set up';
    if (h.what === 'shop.add') return `added ${(h.after || {}).name || 'a shop'}`;
    if (h.what === 'shop.change') return `changed ${(h.after || {}).name || 'a shop'}`;
    if (h.what === 'pc.join') return `joined a PC to ${siteName((h.after || {}).site_id)}`;
    if (h.what === 'pc.remove') return 'took a PC out of its shop';
    return String(h.what || '').replace(/[._]/g, ' ');
  }
  function accessPerson(p, ac, model, ctx, state) {
    const me = ac.me || {}; const ownerLevel = !!me.owner_level; const self = p.user_id === (model.me || {}).id;
    const sites = ((model.shops || {}).sites || []); const roles = ac.roles || ROLE_DEFAULTS; const f = state.accessForm || {};
    const exc = p.exceptions || {}; const base = p.role === 'owner' ? ROLE_DEFAULTS.owner : (roles[p.role] || {});
    const progs = p.programs; const all = p.all_shops || p.role === 'owner';
    return `<button type="button" class="cc-crumb" data-cc-act="access-person" data-id="">${ic('back')} Access</button>
      <form class="cc-panel cc-form cc-sh-form" data-cc-form="accessperson" data-id="${esc(p.user_id)}" novalidate><h2 class="cc-pt"><span>${esc(p.name)}</span><small>${esc(roleName(p.role))}</small></h2>
        ${self ? note('This is you. You can lower your own access, but never raise it: ask an owner for more.', 'shield') : ''}
        <label class="cc-f"><span>Role</span><select name="role" data-cc-arole>${ROLES.map(([k, l]) => `<option value="${k}"${k === p.role ? ' selected' : ''}${k === 'owner' && !ownerLevel ? ' disabled' : ''}>${esc(l)}${k === 'owner' && !ownerLevel ? ' (an owner gives this)' : ''}</option>`).join('')}</select></label>
        <fieldset class="cc-fs"><legend>Shops they can see</legend>
          <label class="cc-check sm"><input type="radio" name="shops" value="all"${all ? ' checked' : ''}><span><b>Every shop</b><small>Including shops added later.</small></span></label>
          <label class="cc-check sm"><input type="radio" name="shops" value="some"${all ? '' : ' checked'}><span><b>Only the ones I tick</b></span></label>
          <div class="cc-pprogs">${sites.map((s) => `<label class="cc-check sm"><input type="checkbox" name="site" value="${esc(s.id)}"${(p.sites || []).includes(s.id) ? ' checked' : ''}><span>${esc(s.name)}</span></label>`).join('') || '<p class="cc-p cc-meta">No shops yet.</p>'}</div></fieldset>
        <fieldset class="cc-fs"><legend>Just for ${esc(p.name.split(' ')[0])} <small class="cc-meta">(otherwise they get what their role has)</small></legend>
          <div class="cc-tblwrap"><table class="cc-tbl cc-sh-exct"><tbody>${PERMS.map(([k, l]) => { const v = k in exc ? (exc[k] ? 'on' : 'off') : '';
            return `<tr><td><b>${esc(l)}</b><small>The role says: ${base[k] ? 'on' : 'off'}</small></td><td><select name="x_${k}" aria-label="${esc(l)}"><option value=""${v === '' ? ' selected' : ''}>As the role (${base[k] ? 'on' : 'off'})</option><option value="on"${v === 'on' ? ' selected' : ''}>Always on</option><option value="off"${v === 'off' ? ' selected' : ''}>Always off</option></select></td></tr>`; }).join('')}</tbody></table></div></fieldset>
        <fieldset class="cc-fs"><legend>Programs they can open</legend>
          <label class="cc-check sm"><input type="radio" name="progmode" value="all"${progs ? '' : ' checked'}><span><b>Every program the business has</b></span></label>
          <label class="cc-check sm"><input type="radio" name="progmode" value="some"${progs ? ' checked' : ''}><span><b>Only the ones I tick</b></span></label>
          <div class="cc-pprogs" data-cc-progs${progs ? '' : ' style="display:none"'}>${PERSON_PROGS.map(([id, name, pc]) => `<label class="cc-check sm"><input type="checkbox" name="prog" value="${id}"${(progs || []).includes(id) ? ' checked' : ''}>${chip(pc)}<span>${esc(name)}</span></label>`).join('')}</div></fieldset>
        <label class="cc-f"><span>Why <small>(for the history: who, when and why)</small></span><input name="why" maxlength="300" autocomplete="off" value="${esc(f.why || '')}" placeholder="For example: Tevita now runs Nadi Airport"></label>
        ${f.error ? `<p class="cc-err" role="alert">${esc(f.error)}</p>` : ''}
        <div class="cc-frow">${btn('Cancel', 'data-cc-act="access-person" data-id=""', 's')}<span class="cc-grow"></span><button class="cc-btn">Save</button></div></form>`;
  }

  /** Demo mode's Shops and Access changes, on the made-up data in memory (both hosts use it). d: { shops, accessControl, pcs }. */
  const DEMO_SHOP_ACTS = ['shopsAck', 'siteSave', 'groupSave', 'pcJoin', 'pcLeave', 'accessRoleSave', 'accessPersonSave', 'linkCodeNew', 'linkDecide', 'linkSettingsSave', 'shopChange', 'shopChangeCancel',
    'linkInviteNew', 'linkInviteEmail', 'linkInviteCancel'];
  function demoShopsAct(d, name, args = {}, { me = '', now = Date.now() } = {}) {
    if (name === 'shopsAck') { d.shops.acks.push({ key: String(args.key || ''), at: new Date(now).toISOString() }); return true; }
    const why = () => { if (String(args.why || '').trim().length < 3) throw new Error('Say why, in a few words. It goes in the history.'); return String(args.why).trim(); };
    const hist = (what, target, after) => d.accessControl.history.unshift({ id: Date.now(), at: new Date(now).toISOString(), actor: me, target, what, why: why(), after });
    // stock and products from online in the demo: the record grows; the made-up shops' PCs "do" a change at once
    if (name === 'shopChange') { const w = why(); const ch = (d.shops.changes = d.shops.changes || []); const who = ((d.accessControl.people || []).find((p) => p.user_id === me) || {}).name || 'Sam Carter';
      const at = new Date(now).toISOString(); const nm = (id) => ((d.shops.sites || []).find((x) => x.id === id) || {}).name || '';
      const add = (kind, site, payload) => { const c = { id: (ch[0] ? ch[0].id : 100) + 1, kind, site_id: site, payload, why: w, made_by: who, made_at: at, status: 'waiting', pcs: kind === 'product' ? (d.shops.devices || []).filter((x) => !x.retired).length : null, pcs_done: 0 }; ch.unshift(c); return c.id; };
      if (args.kind === 'transfer') { const { to_site: to, ...rest } = args.payload; return { ids: [add('transfer_out', args.site, { ...rest, other_site: to, other_name: nm(to) }), add('transfer_in', to, { ...rest, other_site: args.site, other_name: nm(args.site) })] }; }
      return { ids: [add(args.kind, args.kind === 'product' ? null : args.site, args.payload)] }; }
    if (name === 'shopChangeCancel') { why(); const c = (d.shops.changes || []).find((x) => x.id === args.id); if (!c || c.status !== 'waiting') throw new Error('A PC has already started on that change, so it can’t be cancelled.');
      Object.assign(c, { status: 'cancelled', cancel_why: args.why }); return true; }
    if (name === 'siteSave') { hist(args.id ? 'shop.change' : 'shop.add', null, { name: args.name });
      const s = args.id ? d.shops.sites.find((x) => x.id === args.id) : null; const v = { code: String(args.code || '').toUpperCase(), name: String(args.name || ''), kind: args.kind || 'shop', timezone: args.timezone || null, day_end: args.dayEnd === 'till_close' ? 'till_close' : 'midnight', company_name: args.companyName || null };
      if (d.shops.sites.some((x) => x.code === v.code && x.id !== args.id)) throw new Error(`Another shop already has the code ${v.code}.`);
      if (s) Object.assign(s, v); else d.shops.sites.push({ id: `s-${Date.now()}`, active: true, ...v }); return true; }
    if (name === 'groupSave') { hist('group', null, { structure: args.structure }); Object.assign(d.shops.group, { structure: args.structure === 'separate_companies' ? 'separate_companies' : 'one_company', pricing: args.pricing || 'undecided' }); return true; }
    if (name === 'pcJoin') { const pc = (d.pcs || []).find((x) => x.id === args.id); const dv = d.shops.devices.find((x) => x.device_id === args.id);
      if (dv) Object.assign(dv, { site_id: args.site, role: args.role, retired: false }); else d.shops.devices.push({ device_id: args.id, name: (pc || {}).name || 'A PC', site_id: args.site, role: args.role || 'till', last_push_at: null, last_seq: 0, retired: false, received: 0, gaps: 0 });
      d.accessControl.history.unshift({ id: Date.now(), at: new Date(now).toISOString(), actor: me, what: 'pc.join', why: `Joined ${(pc || dv || {}).name || 'a PC'}`, after: { site_id: args.site } }); return { handedOver: false }; }
    if (name === 'pcLeave') { const dv = d.shops.devices.find((x) => x.device_id === args.id); if (dv) dv.retired = true; return true; }
    // shop linking in the demo: a made-up new code, accept (the PC joins its branch) or decline, the link password switch
    if (name === 'linkCodeNew') { const s = d.shops.sites.find((x) => x.id === args.site); const c = (d.link.codes || []).find((x) => x.site_id === args.site); if (!s || !c) throw new Error('That shop isn’t in this business.');
      const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const pick = () => Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
      c.code = `${s.code}-${pick()}-${pick()}`; c.made_at = new Date(now).toISOString(); return c.code; }
    if (name === 'linkDecide') { const i = (d.link.requests || []).findIndex((x) => x.id === args.id); if (i < 0) throw new Error('That request has already been dealt with.'); const r = d.link.requests[i];
      if (args.accept && args.matching !== r.matching) throw new Error('The numbers don’t match. Check the matching number on the PC, or decline it.');
      if (!args.accept && String(args.reason || '').trim().length < 3) throw new Error('Say why, in a few words. The PC is told.');
      d.link.requests.splice(i, 1); const who = ((d.accessControl.people || []).find((p) => p.user_id === me) || {}).name || 'Sam Carter';
      d.link.recent.unshift({ id: r.id, device_name: r.device_name, site_id: r.site_id, status: args.accept ? 'accepted' : 'declined', asked_name: r.asked_name, decided_name: who, decided_at: new Date(now).toISOString(), reason: args.accept ? null : args.reason });
      if (args.accept) { d.shops.devices.push({ device_id: r.device_id, name: r.device_name, site_id: r.site_id, role: r.role, last_push_at: null, last_seq: 0, retired: false, received: 0, gaps: 0, collecting: true });
        d.link.pcs.push({ device_id: r.device_id, site_id: r.site_id, since: new Date(now).toISOString(), asked_name: r.asked_name, accepted_name: who }); }
      return { status: args.accept ? 'accepted' : 'declined' }; }
    if (name === 'linkSettingsSave') { why(); d.link.settings.link_password = !!args.passwordOn; return d.link.settings; }
    // invite codes in the demo: a made-up one-time code (24 hours), emailed or cancelled; the list keeps its last 4 characters only
    if (name === 'linkInviteNew') { const s = d.shops.sites.find((x) => x.id === args.site); if (!s) throw new Error('That branch isn’t in this business.');
      const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const pick = () => Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
      const code = `PC-${pick()}-${pick()}`; const v = { id: `inv-${now}-${Math.random().toString(36).slice(2, 6)}`, site_id: s.id, site_name: s.name, hint: code.slice(-4), made_name: ((d.accessControl.people || []).find((p) => p.user_id === me) || {}).name || 'Sam Carter',
        by_hq: false, emailed_to: null, created_at: new Date(now).toISOString(), expires_at: new Date(now + 864e5).toISOString(), status: 'waiting' };
      (d.link.invites = d.link.invites || []).unshift(v); return { id: v.id, code, hint: v.hint, site_id: s.id, site_name: s.name, expires_at: v.expires_at }; }
    if (name === 'linkInviteEmail') { const v = (d.link.invites || []).find((x) => x.id === args.id); if (!v || v.status !== 'waiting') throw new Error('That invite code can’t be used any more. Make a new one.');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(args.email || ''))) throw new Error('Type the email address to send it to.'); v.emailed_to = String(args.email); return { ok: true, emailed_to: v.emailed_to }; }
    if (name === 'linkInviteCancel') { const v = (d.link.invites || []).find((x) => x.id === args.id); if (!v) throw new Error('That invite code isn’t this business’s.'); if (v.status === 'waiting') v.status = 'cancelled'; return v; }
    if (name === 'accessRoleSave') { if (args.role === 'owner') throw new Error('An owner can always do everything.'); why(); Object.assign(d.accessControl.roles[args.role], args.perms || {}); hist(`role.${args.role}`, null, args.perms); return true; }
    if (name === 'accessPersonSave') { const p = d.accessControl.people.find((x) => x.user_id === args.id); if (!p || p.member_role === 'owner') throw new Error('The business’s owner always has everything.');
      if (args.id === me) throw new Error('Nobody can give themselves more access. Ask an owner.');
      why(); Object.assign(p, { role: args.role, exceptions: args.exceptions || {}, all_shops: !!args.allShops, sites: args.allShops ? [] : args.sites || [], programs: (Array.isArray(args.programs) ? args.programs : null) });
      hist('access.person', p.user_id, { role: p.role }); return true; }
    throw new Error('The Control centre can’t do that from here.');
  }
  // ---- demo mode: Suva Central, Nadi Airport, Beach Kiosk and the Warehouse (made-up sales and stock only)
  /** Synthetic shops for Sample Trading Co: 35 days of sales, refunds, a void, till closes, stock, PCs and access. */
  function sampleShops(now = Date.now(), people = []) {
    let seed = 20261204; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const today = isoDay(now); const t = (min) => new Date(now - min * 60000).toISOString();
    const sites = [['s-suva', 'SUVA', 'Suva Central', 'shop', 'midnight'], ['s-nadi', 'NADI', 'Nadi Airport', 'shop', 'till_close'], ['s-kiosk', 'KIOSK', 'Beach Kiosk', 'shop', 'midnight'], ['s-wh', 'WH', 'Warehouse', 'warehouse', 'midnight'], ['s-hq', 'HQ', 'Head office', 'head_office', 'midnight']]
      .map(([id, code, name, kind, dayEnd]) => ({ id, code, name, kind, timezone: 'Pacific/Fiji', day_end: dayEnd, company_name: null, active: true }));
    const items = [['cb', 'CB330', 'Island Cold Brew 330 ml', 'Drinks', 440, 210], ['sun', 'SUN100', 'Reef-safe Sunscreen 100 ml', 'Beach', 1450, 620], ['wat', 'WAT600', 'Bottled water 600 ml', 'Drinks', 250, 80],
      ['kava', 'KAVA250', 'Kava pack 250 g', 'Gifts', 1890, 900], ['sulu', 'SULU', 'Sulu wrap', 'Clothing', 2400, 1100], ['towel', 'TOWEL', 'Beach towel', 'Beach', 1500, 640], ['pillow', 'PILLOW', 'Neck pillow', 'Travel', 1990, 850]];
    const shopMix = { 's-suva': { n: 46, hours: [8, 20], items: [0, 1, 2, 3, 4, 5, 6] }, 's-nadi': { n: 58, hours: [5, 23], items: [0, 2, 3, 6, 1] }, 's-kiosk': { n: 22, hours: [9, 18], items: [0, 1, 2, 5] } };
    const cashiers = { 's-suva': ['Alex Morgan', 'Ines Duarte'], 's-nadi': ['Tevita Fifita', 'Mele Tupou'], 's-kiosk': ['Noor Rahman'] };
    const tills = { 's-suva': ['Till 1', 'Till 2'], 's-nadi': ['Till 1'], 's-kiosk': ['Till 1'] };
    const events = []; const days = []; let sid = 0;
    for (let back = 34; back >= 0; back--) {
      const d = addDays(today, -back); const dow = new Date(`${d}T12:00:00`).getDay();
      for (const [site, mx] of Object.entries(shopMix)) {
        const row = { site_id: site, business_date: d, sales: 0, gross: 0, tax: 0, refunds: 0, refund_tax: 0, refund_count: 0, voids: 0, void_amount: 0, void_tax: 0, tenders: {}, hours: {}, tills: {} };
        const nowH = back === 0 ? new Date(now).getHours() : 24;
        const n = Math.round(mx.n * (dow === 0 ? 0.7 : dow === 6 ? 1.25 : 1) * (0.85 + rnd() * 0.3) * (back === 0 ? Math.max(0, Math.min(1, (nowH - mx.hours[0]) / (mx.hours[1] - mx.hours[0]))) : 1));
        for (let i = 0; i < n; i++) {
          sid++; const h = mx.hours[0] + Math.floor(rnd() * (mx.hours[1] - mx.hours[0] + 1)); const lines = [];
          const k = 1 + Math.floor(rnd() * 2.4);
          for (let j = 0; j < k; j++) { const it = items[mx.items[Math.floor(rnd() * mx.items.length)]]; const qty = 1 + Math.floor(rnd() * 2.2);
            const price = site === 's-nadi' && it[0] === 'cb' ? 550 : it[4]; const disc = rnd() < 0.06 ? Math.round(price * qty * 0.1) : 0; const gross = price * qty - disc; const tax = Math.round(gross * 15 / 115);
            lines.push({ item_uid: it[0], sku: it[1], name: it[2], cat: it[3], qty, gross, tax, net: gross - tax, discount: disc, promo: 0, manual: disc, cost: it[5] * qty }); }
          const total = lines.reduce((s, l) => s + l.gross, 0); const tax = lines.reduce((s, l) => s + l.tax, 0);
          const method = rnd() < 0.58 ? 'card' : rnd() < 0.93 ? 'cash' : 'credit';
          const who = cashiers[site][Math.floor(rnd() * cashiers[site].length)];
          events.push({ event_id: `e${sid}`, kind: 'sale', site_id: site, business_date: d, payload: { sale_id: sid, hour: h, total, tax, tenders: { [method]: total }, cashier: { name: who }, till: { name: tills[site][i % tills[site].length] }, lines } });
          row.sales++; row.gross += total; row.tax += tax; row.hours[h] = (row.hours[h] || 0) + total; row.tenders[method] = (row.tenders[method] || 0) + total;
          if (rnd() < 0.02) { const l = lines[0]; sid++;
            events.push({ event_id: `r${sid}`, kind: 'refund', site_id: site, business_date: d, payload: { refund_id: sid, sale_id: sid - 1, hour: h, method, amount: l.gross, tax: l.tax, cashier: { name: who }, lines: [{ item_uid: l.item_uid, sku: l.sku, name: l.name, cat: l.cat, qty: l.qty, gross: l.gross, tax: l.tax, cost: l.cost }] } });
            row.refunds += l.gross; row.refund_tax += l.tax; row.refund_count++; row.tenders[method] -= l.gross; }
        }
        if (back === 3 && site === 's-suva' && events.length) { const last = events.filter((e) => e.kind === 'sale' && e.site_id === site && e.business_date === d).pop();
          if (last) { events.push({ event_id: `v${last.payload.sale_id}`, kind: 'void', site_id: site, business_date: d, payload: { sale_id: last.payload.sale_id, total: last.payload.total, tax: last.payload.tax } });
            row.voids++; row.void_amount += last.payload.total; row.void_tax += last.payload.tax; row.hours[last.payload.hour] -= last.payload.total; const m = Object.keys(last.payload.tenders)[0]; row.tenders[m] -= last.payload.total; } }
        if (back > 0) for (const tl of tills[site]) row.tills[tl] = { closed: !(back === 1 && site === 's-kiosk'), variance: back === 1 && site === 's-suva' && tl === 'Till 2' ? -450 : 0 };
        days.push(row);
      }
    }
    const stockRows = [];
    const qty = { cb: [240, 36, 18, 30], sun: [60, 41, 22, 15], wat: [1200, 180, 260, 96], kava: [80, 26, 60, null], sulu: [45, 22, 14, 8], towel: [0, 38, 12, 3], pillow: [120, 15, 40, null] };
    const reorder = { cb: [0, 24, 24, 12], sun: [0, 12, 10, 8], wat: [0, 60, 80, 40], kava: [0, 10, 10, 0], sulu: [0, 8, 6, 4], towel: [0, 10, 6, 6], pillow: [0, 6, 12, 0] };
    const order = ['s-wh', 's-suva', 's-nadi', 's-kiosk'];
    for (const it of items) order.forEach((site, i) => { const q = qty[it[0]][i]; if (q == null) return;
      stockRows.push({ site_id: site, key: it[0], sku: it[1], name: it[2], category: it[3], qty: q, reorder: reorder[it[0]][i], cost: it[5], price: it[4], as_of: t(40) }); });
    const devices = [['p-s1', 'SUVA-TILL-1', 's-suva', 'till', 2], ['p-s2', 'SUVA-TILL-2', 's-suva', 'till', 3], ['p-so', 'SUVA-OFFICE', 's-suva', 'shop_office', 9], ['p-n1', 'NADI-TILL-1', 's-nadi', 'till', 1],
      ['p-k1', 'KIOSK-TILL-1', 's-kiosk', 'till', 60 * 3 + 10], ['p-w1', 'WH-PC', 's-wh', 'shop_office', 25], ['d1', 'HQ-FRONT-01', 's-hq', 'head_office', 4]]
      .map(([id, name, site, role, ago_], i) => ({ device_id: id, name, site_id: site, role, last_push_at: t(ago_), last_seq: 1000 + i * 137, retired: false, last_seen: t(ago_), version: '2.13.0', received: 1000 + i * 137, gaps: 0,
        till: role === 'till' ? (id === 'p-s2' ? 'Till 2' : 'Till 1') : undefined }));
    const id = (first) => (people.find((p) => p.name.startsWith(first)) || {}).id;
    const boss = (people.find((p) => p.role === 'owner') || {}).id || id('Sam');
    const ppl = [[boss, 'owner', true, []], [id('Alex'), 'area_manager', false, ['s-suva', 's-kiosk']], ['u-tevita', 'shop_manager', false, ['s-nadi']], [id('Priya'), 'accounts', true, []],
      [id('Mele'), 'cashier', false, ['s-nadi']], [id('Noor'), 'cashier', false, ['s-kiosk']], [id('Ines'), 'cashier', false, ['s-suva']]].filter((x, i, a) => x[0] && a.findIndex((y) => y[0] === x[0]) === i);
    const nm = (uid) => (uid === 'u-tevita' ? 'Tevita Fifita' : (people.find((p) => p.id === uid) || {}).name || '');
    const roles = JSON.parse(JSON.stringify(ROLE_DEFAULTS));
    const accessControl = { me: { role: 'owner', perms: ROLE_DEFAULTS.owner, all_shops: true, owner_level: true, manage: true }, keys: PERMS.map((p) => p[0]), roles, defaults: ROLE_DEFAULTS,
      people: ppl.map(([uid, role, allShops, s]) => ({ user_id: uid, name: nm(uid), member_role: uid === boss ? 'owner' : (people.find((p) => p.id === uid) || {}).role || (uid === id('Alex') ? 'admin' : 'member'), role, exceptions: uid === 'u-tevita' ? { costs: true } : {},
        all_shops: allShops, sites: s, programs: { [id('Priya')]: ['accounting', 'payroll', 'invoices'], [id('Mele')]: ['pos'], [id('Noor')]: ['pos'], [id('Ines')]: ['pos', 'bookings'], 'u-tevita': ['pos', 'accounting'] }[uid] || null })),
      history: [{ id: 3, at: t(60 * 26), actor: boss, target: 'u-tevita', what: 'access.person', why: 'Tevita may see margins at Nadi', after: { role: 'shop_manager' } },
        { id: 2, at: t(60 * 50), actor: boss, target: id('Alex'), what: 'access.person', why: 'Alex looks after Suva and the kiosk', after: { role: 'area_manager' } },
        { id: 1, at: t(60 * 24 * 6), actor: boss, what: 'group', why: 'Setting up the shops', after: { structure: 'one_company' } }] };
    // shop linking by code: each site's link code (made up: never a real code), PCs waiting to link, how each PC was linked
    const codes = { 's-hq': 'HQ-3MZT-8RWK', 's-suva': 'SUVA-4HXP-7QD2', 's-nadi': 'NADI-7K4Q-92XM', 's-kiosk': 'KIOSK-RW3N-6TJA', 's-wh': 'WH-9CLV-2FKE' };
    const link = { codes: sites.map((s) => ({ site_id: s.id, code: codes[s.id], made_at: t(60 * 24 * 9) })), settings: { matching_number: true, link_password: false }, online: true,
      pcs: devices.map((d, i) => ({ device_id: d.device_id, site_id: d.site_id, since: t(60 * 24 * (2 + (i % 3))), asked_name: 'Alex Morgan', accepted_name: 'Sam Carter' })), recent: [],
      requests: [['lr1', 'FRONT-COUNTER-2', 's-nadi', 'shop', 'till', 'pos', 'Priya Nair', '4827', 18], ['lr2', 'KIOSK-TILL-2', 's-kiosk', 'shop', 'till', 'pos', 'Tevita Fifita', '3159', 45], ['lr3', 'WH-LAPTOP', 's-wh', 'warehouse', 'shop_office', 'accounting', 'Alex Morgan', '7604', 60 * 18]]
        .map(([rid, dn, site, kind, role, prog, who, m, mins]) => ({ id: rid, device_id: `pc-${rid}`, device_name: dn, program: prog, program_name: prog === 'pos' ? 'Riyeser POS' : 'Accounting Plus', asked_name: who, site_id: site,
          site_name: (sites.find((s) => s.id === site) || {}).name, pc_kind: kind, role, matching: m, sent_at: t(mins), expires_at: new Date(now + 6 * 864e5).toISOString(),
          by_invite: rid === 'lr2' })),
      // invite codes (7 Dec 2026): KIOSK-TILL-2 asked with one; another is waiting to be used (only their last 4 characters)
      invites: [{ id: 'inv-1', site_id: 's-kiosk', site_name: (sites.find((s) => s.id === 's-kiosk') || {}).name, hint: '7Q4M', made_name: 'Sam Carter', by_hq: false, emailed_to: 'kiosk@sampletrading.example',
          created_at: t(70), expires_at: new Date(now + 864e5 - 70 * 6e4).toISOString(), status: 'used' },
        { id: 'inv-2', site_id: 's-suva', site_name: (sites.find((s) => s.id === 's-suva') || {}).name, hint: 'K8RW', made_name: 'Sam Carter', by_hq: false, emailed_to: null,
          created_at: t(20), expires_at: new Date(now + 864e5 - 20 * 6e4).toISOString(), status: 'waiting' }] };
    return { shops: { today, sites, devices, days, events, eventsFrom: addDays(today, -34), stock: stockRows, acks: [], changes: [], costs: true,
      staff: [['s-suva', 'mere', 'Mere Rokotuiveikau', 'supervisor', true, true], ['s-suva', 'jone', 'Jone Tora', 'cashier', true, true], ['s-suva', 'admin', 'Sam Carter', null, true, true, true],
        ['s-nadi', 'ana', 'Ana Kioa', 'cashier', true, false], ['s-nadi', 'tevita', 'Tevita Fifita', 'cashier', false, true], ['s-kiosk', 'sera', 'Sera Vula', 'cashier', true, true]]
        .map(([site_id, key, name, job, active, has_pin, admin]) => ({ site_id, key, name, job, active, has_pin, admin: !!admin })), group: { structure: 'one_company', pricing: 'undecided' },
      me: { role: 'owner', perms: ROLE_DEFAULTS.owner, all_shops: true, manage: true } }, accessControl, link };
  }
  // ---------------------------------------------------------------- one page
  const VIEWS = { overview, shops: shopsPage, people, applications, devices, security, monitoring, billing, settings };
  /** The main area's HTML for state { sec, tab, q, branch, role, person, pc, billForm, more }. */
  function render(model, ctx, state) {
    if (!ctx.admin && !ctx.viewer) return '';   // staff see none of it
    if (!sections(ctx).length) return '';
    if (state.more) return moreHtml(model, ctx, state);
    const ok = sections(ctx).some((s) => s.id === state.sec); const sec = ok ? state.sec : sections(ctx)[0].id;
    return VIEWS[sec](model || {}, ctx, { ...state, sec });
  }

  // ---------------------------------------------------------------- the page's own behaviour (menu, tabs, filters)
  /**
   * create(root, host) wires one Control centre. root holds [data-cc-navbox], [data-cc-main] and [data-cc-bar].
   * host: { model(): the newest model, ctx(): who is looking, act(name, data, el, form): the host does it,
   *         slot(name, el): the host fills its own part, afterRender(state) }.
   */
  function create(root, host) {
    const state = { sec: 'overview', tab: '', q: '', branch: '', role: '', person: '', pc: '', billForm: null, billWait: null, more: false, adding: null,
      shop: '', day: '', viewAs: '', rfrom: '', rto: '', rsite: '', rby: '', siteEdit: '', siteForm: null, accessPerson: '', accessForm: null, invEdit: '', invForm: null, tsForm: null, linkDlg: null, linkRules: null, stockForm: null, productEdit: null, cancelChange: '', changeSaid: '', staffForm: null };
    const $ = (s) => root.querySelector(s);
    function draw({ focus = false, keep = false } = {}) {
      if (host.beforeRender) host.beforeRender(state);
      const model = host.model() || {}; const ctx = host.ctx();
      if (!sections(ctx).some((s) => s.id === state.sec)) state.sec = (sections(ctx)[0] || { id: 'overview' }).id;
      const main = $('[data-cc-main]'); const nav = $('[data-cc-navbox]'); const bar = $('[data-cc-bar]');
      const act = keep && document.activeElement && main.contains(document.activeElement) ? document.activeElement : null;
      const key = act && (act.dataset.ccFilter ? `[data-cc-filter="${act.dataset.ccFilter}"]` : act.name ? `[name="${act.name}"]${act.type === 'checkbox' || act.type === 'radio' ? `[value="${act.value}"]` : ''}` : '');
      const pos = act && typeof act.selectionStart === 'number' ? act.selectionStart : null; const top = main.scrollTop;
      if (nav) nav.innerHTML = navHtml(model, ctx, state);
      if (bar) bar.innerHTML = barHtml(model, ctx, state);
      const body = main.querySelector('[data-cc-body]') || main;
      body.innerHTML = render(model, ctx, state);
      root.dataset.sec = state.sec; root.dataset.tab = state.tab || ''; root.dataset.mode = modeOf(model, ctx);
      body.querySelectorAll('[data-cc-slot]').forEach((el) => host.slot && host.slot(el.dataset.ccSlot, el));
      if (host.afterRender) host.afterRender(state);
      if (key) { const again = body.querySelector(key); if (again) { again.focus(); if (pos != null && again.setSelectionRange) { try { again.setSelectionRange(pos, pos); } catch { /* not a text box */ } } } main.scrollTop = top; }
      else if (focus) { main.scrollTop = 0; const h = body.querySelector('#cc-title'); if (h) h.focus({ preventScroll: true }); }
    }
    function open(target, tab) {
      const [sec, t] = resolve(tab ? `${target}:${tab}` : target);
      Object.assign(state, { sec, tab: t, q: '', branch: '', role: '', person: '', pc: '', more: false, adding: null, shop: '', siteEdit: '', siteForm: null, accessPerson: '', accessForm: null, invEdit: '', invForm: null, tsForm: null, linkDlg: null, linkRules: null, stockForm: null, productEdit: null, cancelChange: '', changeSaid: '', staffForm: null }); if (sec !== 'billing') state.billForm = null;
      draw({ focus: true });
    }
    root.addEventListener('click', (e) => {
      const el = (sel) => e.target.closest(sel);
      let x;
      if ((x = el('[data-cc-nav]'))) { open(x.dataset.ccNav); return; }
      if ((x = el('[data-cc-more]'))) { state.more = !state.more; draw({ focus: true }); return; }
      if ((x = el('[data-cc-go]'))) { open(x.dataset.ccGo); return; }
      if ((x = el('[data-cc-shop]'))) { state.shop = x.dataset.ccShop; draw({ focus: true }); return; }
      if ((x = el('[data-cc-tab]'))) { Object.assign(state, { tab: x.dataset.ccTab, q: '', person: '', pc: '', adding: null, shop: '', siteEdit: '', siteForm: null, accessPerson: '', accessForm: null, invEdit: '', invForm: null, tsForm: null, linkDlg: null, linkRules: null, stockForm: null, productEdit: null, cancelChange: '', changeSaid: '', staffForm: null }); draw(); const again = root.querySelector(`[data-cc-tab="${state.tab}"]`); if (again) again.focus(); return; }
      if ((x = el('[data-cc-person]'))) { state.person = x.dataset.ccPerson; draw({ focus: true }); return; }
      if ((x = el('[data-cc-pc]'))) { state.pc = x.dataset.ccPc; draw({ keep: true }); const again = root.querySelector('[data-cc-pc][aria-expanded="true"]'); if (again) again.focus(); return; }
      if ((x = el('[data-cc-act]'))) { host.act(x.dataset.ccAct, { ...x.dataset }, x, null); }
    });
    root.addEventListener('input', (e) => {
      const sf = e.target.closest('[data-cc-form="site"]'); if (sf) siteFormEvent(sf, e);
      if (e.target.name === 'why' && e.target.closest('[data-cc-form="twostep"]')) { state.tsForm = { ...(state.tsForm || {}), why: e.target.value }; return; }
      const f = e.target.closest('[data-cc-filter]');
      if (f && f.tagName === 'INPUT' && f.type !== 'date') { state[f.dataset.ccFilter] = f.value; draw({ keep: true }); }
    });
    root.addEventListener('change', (e) => {
      const f = e.target.closest('[data-cc-filter]'); if (f && (f.tagName === 'SELECT' || f.type === 'date')) { state[f.dataset.ccFilter] = f.value; draw({ keep: true }); return; }
      const sk = e.target.closest('[data-cc-form="stock"]'); if (sk && state.stockForm) { keepStock(state, sk); if (e.target.name === 'site' || /^[pm]_/.test(e.target.name || '')) draw({ keep: true }); return; }
      const lr = e.target.closest('[data-cc-form="linkrules"]'); if (lr && e.target.name === 'pw_on') { state.linkRules = { on: e.target.checked, dirty: true }; draw({ keep: true }); return; }
      const ld = e.target.closest('[data-cc-form="linkdecline"]'); if (ld && e.target.name === 'why' && state.linkDlg) { state.linkDlg = { ...state.linkDlg, why: e.target.value, error: '' }; draw({ keep: true }); return; }
      const tf = e.target.closest('[data-cc-form="twostep"]'); if (tf) { state.tsForm = { ...(state.tsForm || {}), ...readTwoStep(tf) }; if (e.target.name !== 'why') draw({ keep: true }); return; }   // the reason box: no redraw (its change fires as Save is pressed)
      const af = e.target.closest('[data-cc-form="add"], [data-cc-form="access"], [data-cc-form="accessperson"]');
      if (af) { accessChange(af, e.target); return; }
      const bf = e.target.closest('[data-cc-form="billing"]');
      if (bf && e.target.type === 'number' && /^u_/.test(e.target.name || '')) {   // a new number of people ticks that program
        const box = bf.querySelector(`input[name="m"][value="${e.target.name.slice(2)}"]`); if (box && !box.checked) box.checked = true;
      }
      if (bf) host.act('bill-change', {}, e.target, bf);
    });
    root.addEventListener('submit', (e) => {
      const f = e.target.closest('[data-cc-form]'); if (!f) return;
      e.preventDefault(); host.act(`${f.dataset.ccForm}-save`, { ...f.dataset }, f, f);
    });
    root.addEventListener('focusout', (e) => { const sf = e.target.closest && e.target.closest('[data-cc-form="site"]'); if (sf) siteFormEvent(sf, e); });
    // the menu from the keyboard: up and down move, like a list; tabs: left and right
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.linkDlg) { e.stopPropagation(); e.preventDefault(); state.linkDlg = null; draw({ keep: true }); return; }   // only the pop-up closes
      const sf = e.target.closest('[data-cc-form="site"]'); if (sf) siteFormEvent(sf, e);
      const nav = e.target.closest('.cc-menu'); const tabs = e.target.closest('.cc-tabs');
      if (nav && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { const items = [...nav.querySelectorAll('button')]; const i = items.indexOf(document.activeElement); if (i < 0) return;
        e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
      if (tabs && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { const items = [...tabs.querySelectorAll('button')]; const i = items.indexOf(document.activeElement); if (i < 0) return;
        e.preventDefault(); items[(i + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length].focus(); }
    });
    return { state, draw, open };
  }
  /** The stock form's rows as typed, kept in the state so redrawing (another line, another shop) loses nothing. */
  function keepStock(state, form) {
    const d = new FormData(form); const f = state.stockForm; const n = (f.rows || [{}]).length; const rows = [];
    for (let i = 0; i < n; i++) rows.push({ key: String(d.get(`p_${i}`) || ''), mode: String(d.get(`m_${i}`) || 'set'), qty: d.get(`q_${i}`) == null ? '' : String(d.get(`q_${i}`)).trim(), cost: d.get(`c_${i}`) == null || String(d.get(`c_${i}`)).trim() === '' ? null : cents(d.get(`c_${i}`)) });
    const site = String(d.get('site') || f.site || '');
    Object.assign(f, { rows: site !== f.site && f.site ? [{}] : rows, site, to: String(d.get('to_site') || f.to || ''), supplier: String(d.get('supplier') || ''), reference: String(d.get('reference') || ''), why: String(d.get('why') || ''), error: '' });
  }
  /** What a form holds, for the host: the person / join request forms, and the billing form. */
  function readForm(f) {
    const d = new FormData(f); const all = (k) => d.getAll(k).map(String);
    if (f.dataset.ccForm === 'billing') {
      const mods = all('m'); const users = {}; let tills = 1;
      for (const m of mods) { const n = Math.max(1, Math.min(m === 'pos' ? 100 : 500, parseInt(d.get(`u_${m}`), 10) || 1)); if (m === 'pos') tills = n; else users[m] = n; }
      const typed = {}; f.querySelectorAll('input[type=number]').forEach((i) => { typed[i.name.slice(2)] = i.value; });
      return { mods: mods.includes('plus') ? mods.filter((m) => m !== 'basic') : mods, users, typed, tills, people: Math.max(1, ...Object.values(users)), period: d.get('period') === 'yearly' ? 'yearly' : 'monthly', start: d.get('start') === 'now' ? 'now' : 'later' };
    }
    if (f.dataset.ccForm === 'roles') {
      const roles = {}; for (const [r] of ROLES.slice(1)) { roles[r] = {}; for (const [k] of PERMS) roles[r][k] = d.get(`p_${r}_${k}`) === 'on'; }
      return { roles, why: String(d.get('why') || '').trim() };
    }
    if (f.dataset.ccForm === 'accessperson') {
      const exceptions = {}; for (const [k] of PERMS) { const v = d.get(`x_${k}`); if (v === 'on' || v === 'off') exceptions[k] = v === 'on'; }
      const allShops = d.get('shops') === 'all';
      return { id: f.dataset.id, role: String(d.get('role') || 'cashier'), exceptions, allShops, sites: allShops ? [] : all('site'),
        programs: d.get('progmode') === 'some' ? all('prog').filter((x) => PERSON_PROGS.some((p) => p[0] === x)) : null, why: String(d.get('why') || '').trim() };
    }
    if (f.dataset.ccForm === 'site') return { id: f.dataset.id || null, name: String(d.get('name') || '').trim(), code: String(d.get('code') || '').trim().toUpperCase(), kind: String(d.get('kind') || 'shop'),
      timezone: String(d.get('timezone') || '') || null, dayEnd: d.get('day_end') === 'till_close' ? 'till_close' : 'midnight', companyName: String(d.get('company_name') || '').trim(), why: String(d.get('why') || '').trim() };
    if (f.dataset.ccForm === 'linkrules') return { passwordOn: !!d.get('pw_on'), password: String(d.get('pw') || ''), why: String(d.get('why') || '').trim() };
    if (f.dataset.ccForm === 'linkdecline') { const k = String(d.get('why') || 'unknown'); const other = String(d.get('other') || '').trim();
      return { id: f.dataset.id, why: k, other, reason: k === 'other' ? other : (LINK_DECLINE.find((x) => x[0] === k) || LINK_DECLINE[0])[1] }; }
    if (f.dataset.ccForm === 'linkinvitemail') return { email: String(d.get('email') || '').trim() };
    if (f.dataset.ccForm === 'linkpair') return { id: f.dataset.id, matching: String(d.get('matching') || '').replace(/\D/g, '').slice(0, 4) };
    if (f.dataset.ccForm === 'pclink-call') return { code: String(d.get('code') || '').trim() };
    if (f.dataset.ccForm === 'pclink-send') return { kind: String(d.get('kind') || 'shop'), site: String(d.get('site') || ''), password: String(d.get('password') || '') };
    if (f.dataset.ccForm === 'group') return { structure: d.get('structure') === 'separate_companies' ? 'separate_companies' : 'one_company', pricing: ['addon_per_shop', 'higher_plan'].includes(d.get('pricing')) ? d.get('pricing') : 'undecided', why: String(d.get('why') || '').trim() };
    if (f.dataset.ccForm === 'pcjoin') return { id: f.dataset.id, name: f.dataset.name || '', site: String(d.get('site') || ''), role: ['till', 'shop_office', 'head_office'].includes(d.get('role')) ? d.get('role') : 'till' };
    if (f.dataset.ccForm === 'invedit') return { id: f.dataset.id, name: String(d.get('name') || '').trim(), email: d.has('email') ? String(d.get('email') || '').trim().toLowerCase() : null,
      job: String(d.get('job') || 'staff'), admin: !!d.get('admin'), programs: d.get('progmode') === 'some' ? all('prog').filter((x) => PERSON_PROGS.some((p) => p[0] === x)) : null };
    if (f.dataset.ccForm === 'add' || f.dataset.ccForm === 'access') {
      const levels = {}; for (const a of AREA_IDS) levels[a] = Math.max(0, Math.min(3, parseInt(d.get(`lv_${a}`), 10) || 0));
      const out = { id: f.dataset.id, programs: d.get('progmode') === 'some' ? all('prog').filter((x) => PERSON_PROGS.some((p) => p[0] === x)) : null, levels };
      if (f.dataset.ccForm === 'add') Object.assign(out, { name: String(d.get('name') || '').trim(), job: String(d.get('job') || 'staff'), admin: !!d.get('admin'), branches: all('br'), ext: String(d.get('ext') || '').trim(),
        how: d.get('how') === 'email' ? 'email' : 'code', email: String(d.get('email') || '').trim().toLowerCase() });
      return out;
    }
    const nm = f.querySelector('[name="name"]');
    return { id: f.dataset.id, job: String(d.get('job') || 'staff'), admin: !!d.get('admin'), branches: all('br'), name: nm && !nm.disabled && nm.value.trim() !== (nm.dataset.was || '') ? nm.value.trim() : null };
  }
  /** Add a person / a person's access: the programs box, "Start from" filling the grid, and the grid saying "Custom". */
  function accessChange(f, t) {
    const sel = (n) => f.querySelector(`[name="${n}"]`);
    const fill = (k) => { const p = PRESETS.find((x) => x[0] === k); if (!p) return; for (const a of AREA_IDS) { const s = sel(`lv_${a}`); if (s) s.value = String(p[2][a] || 0); } };
    if (t.name === 'how') { const e = f.querySelector('[data-cc-email]'); if (e) e.style.display = t.value === 'email' ? '' : 'none'; return; }
    if (t.name === 'progmode') { const box = f.querySelector('[data-cc-progs]'); if (box) box.style.display = t.value === 'some' ? '' : 'none'; return; }
    if (t.name === 'preset') { fill(t.value); return; }
    if (/^lv_/.test(t.name || '')) { const lv = {}; for (const a of AREA_IDS) lv[a] = parseInt((sel(`lv_${a}`) || {}).value, 10) || 0; const pr = sel('preset'); if (pr) pr.value = presetOf(lv); return; }
    if (t.name === 'job' && f.dataset.ccForm === 'add') { const pr = sel('preset'); const k = JOB_PRESET[t.value]; if (pr && k) { pr.value = k; fill(k); } }
  }

  // ---------------------------------------------------------------- what the buttons do (the same in both hosts)
  /**
   * actions(cc, h) -> act(name, data, el, form). h: { api: { setAccess, removePerson, decideJoin, removePc, billingQuote,
   * paypalSubscribe, paypalCancel, openManage }, confirm({ title, body, ok }) -> Promise<bool>, toast(text),
   * reload() -> Promise (reads the model again), model(), own(name, data, el, form) -> true when the host did it itself }.
   * Every change is made by Riyeser's server, which checks again who is asking; this only asks and shows the answer.
   */
  /** A small page with the code and the steps, printed from a hidden frame (no new window, no pop-up). */
  function printCode({ code = '', name = '', expires = '' } = {}) {
    if (typeof document === 'undefined') return;
    const fr = document.createElement('iframe'); fr.setAttribute('aria-hidden', 'true'); fr.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    document.body.appendChild(fr);
    const doc = fr.contentDocument; doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>Join code</title><style>body{font:15px/1.5 system-ui,Segoe UI,sans-serif;margin:40px;color:#1b2433}h1{font-size:22px;margin:0 0 6px}.c{font:700 30px/1.2 Consolas,monospace;letter-spacing:.06em;border:2px dashed #94a3b8;border-radius:10px;padding:18px;text-align:center;margin:22px 0}li{margin:6px 0}small{color:#5d6a82}</style></head><body>
      <h1>${esc(name)}, here’s your Riyeser join code</h1><small>It works once${expires ? `, until ${esc(day(expires))}` : ''}.</small><div class="c">${esc(code)}</div>
      <ol><li>Open <b>Riyeser Central</b> on your PC (free from riyeser.com), or go to <b>riyeser.com/account</b> on your phone.</li><li><b>Log in</b>, or make a free account with your own email.</li><li>Choose <b>Join</b> (“Join an existing company” in Riyeser Central) and type the code.</li></ol>
      <small>Riyeser never asks for your password with a code. Keep your password to yourself.</small></body></html>`);
    doc.close();
    setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch { /* printing isn't available here */ } setTimeout(() => fr.remove(), 60000); }, 50);
  }
  /** Save a file from the page (a CSV): the browser's own download, or Riyeser Central's save box. */
  function download(name, text) {
    if (typeof document === 'undefined') return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function actions(cc, h) {
    let seq = 0; let poll = null;
    const st = cc.state; const say = (e) => h.toast((e && e.message) || String(e));
    const done = async (text) => { await h.reload(); cc.draw({ keep: true }); if (text) h.toast(text); };
    async function quote() {
      const f = st.billForm; if (!f) return;
      Object.assign(f, { quote: null, nowQuote: null, error: '' });
      if (!f.mods.length) { f.quoting = false; cc.draw({ keep: true }); return; }
      const n = ++seq; f.quoting = true; cc.draw({ keep: true });
      const ask = (buyNow) => h.api.billingQuote({ mods: f.mods, people: f.people, period: f.period, users: f.users, tills: f.tills, buyNow });
      try {
        const q = await ask(false); if (n !== seq || st.billForm !== f) return;
        f.quote = q;
        if (q && q.charge_from && q.charged_today === false && f.start === 'now') {
          const qq = await ask(true).catch(() => null); if (n !== seq || st.billForm !== f) return;
          if (qq && qq.buy_now) f.nowQuote = qq; else f.error = 'Buy now isn’t switched on yet. Choose “Start paying when my free trial ends”.';
        }
      } catch (e) { if (n !== seq) return; f.error = (e && e.message) || 'Couldn’t work out the total. Try again.'; }
      f.quoting = false; cc.draw({ keep: true });
    }
    function watch(ref) {
      clearInterval(poll); let tries = 0;
      poll = setInterval(async () => {
        if (!st.billWait || ++tries > 60) { clearInterval(poll); if (st.billWait) { st.billWait = null; cc.draw({ keep: true }); h.toast('PayPal hasn’t confirmed it yet. It can take a few minutes: check Billing again later.'); } return; }
        await h.reload().catch(() => null);
        const o = (((h.model() || {}).billing || {}).orders || []).find((x) => x.ref === ref) || ((h.model() || {}).billing || {}).subscription;
        if (o && (!ref || o.ref === ref) && ['active', 'paid'].includes(o.status)) { clearInterval(poll); st.billWait = null; cc.draw({ keep: true }); h.toast('Payment confirmed. Your plan is up to date.'); }
        else if (st.sec === 'billing') cc.draw({ keep: true });
      }, 5000);
    }
    return async function act(name, data = {}, el = null, form = null) {
      try {
        if (h.own && (await h.own(name, data, el, form)) === true) return;
        if (name === 'retry') { await h.reload(); cc.draw(); return; }
        // easier two-step: the owner's log-in rules, and "Seen" on an emailed-code log-in
        if (name === 'twostep-save') {
          const f = st.tsForm = { ...(st.tsForm || {}), ...readTwoStep(form), error: '' };
          const was = ((h.model() || {}).twoStep || {}).policy || {};
          if (f.why.trim().length < 3) { f.error = 'Say why you’re changing it (a few words). It goes in the audit log.'; cc.draw({ keep: true }); return; }
          if (!f.required && was.admins_required !== false && !(await h.confirm({ title: 'Make two-step log-in optional for admins?', body: 'Admins who haven’t turned it on could then manage people, access and settings with just their password. If that password is guessed or stolen, someone else could too. Billing and these rules still need a code.', ok: 'Make it optional', cancel: 'Keep it required' }))) return;
          f.busy = true; cc.draw({ keep: true });
          try { await h.api.twoStepPolicySave({ required: f.required, window: f.window, email: f.email, why: f.why.trim() }); st.tsForm = null; await done('Saved. The new log-in rules work straight away.'); }
          catch (e) { f.busy = false; f.error = (e && e.message) || 'Couldn’t save. Try again.'; cc.draw({ keep: true }); }
          return;
        }
        if (name === 'twostep-seen') { await h.api.twoStepSeen({ id: Number(data.id) }); await done('Marked as seen.'); return; }
        if (name === 'twostep-code') { h.toast('Lock the Control centre, then unlock it with a code from your authenticator app.'); return; }
        if (name === 'person-add') { Object.assign(st, { sec: 'people', tab: 'everyone', person: '', pc: '', more: false, adding: data.how === 'code' || data.how === 'email' ? { typed: { how: data.how } } : {} }); cc.draw({ focus: true }); return; }
        if (name === 'add-close') { st.adding = null; if (st.tab !== 'codes') st.tab = 'everyone'; cc.draw({ focus: true }); return; }
        if (name === 'add-save') {
          const f = readForm(form); const a = st.adding || (st.adding = {}); a.typed = { name: f.name, job: f.job, how: f.how, email: f.email }; a.error = '';
          const byEmail = f.how === 'email' && h.api.personInviteEmail;
          if (!f.name) a.error = 'Type their name.'; else if (byEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) a.error = 'Type their email address, like ana@example.com.'; else if (f.programs && !f.programs.length) a.error = 'Tick at least one program, or choose “Every program the business has”.';
          else if (f.ext && !/^\d{2,4}$/.test(f.ext)) a.error = 'An extension is 2 to 4 numbers, like 105. Or leave it empty.';
          if (a.error) { cc.draw({ keep: true }); return; }
          a.busy = true; cc.draw({ keep: true });
          try {
            if (byEmail) { const r = await h.api.personInviteEmail(f); st.adding = { done: { email: r.email || f.email, link: r.link, emailed: r.emailed !== false, name: r.display_name || f.name, expires: r.expires_at } }; }
            else { const r = await h.api.personInvite(f); st.adding = { done: { code: r.code, name: r.display_name || f.name, expires: r.expires_at } }; }
            await h.reload().catch(() => null); cc.draw({ focus: true });
          } catch (e) { a.busy = false; a.error = (e && e.message) || 'Couldn’t add them. Try again.'; cc.draw({ keep: true }); }
          return;
        }
        if (name === 'code-cancel') {
          const k = data.kind === 'invitation' ? 'invitation' : 'join code';
          if (!(await h.confirm({ title: `Cancel ${data.name ? `${data.name}’s` : 'this'} ${k}?`, body: 'It stops working straight away, and the user it was holding is free again. You can make a new one any time.', ok: `Cancel the ${k}`, cancel: 'Keep it' }))) return;
          await h.api.personInviteCancel({ id: data.id }); await done(`Cancelled. That ${k} no longer works.`); return;
        }
        if (name === 'inv-resend' || name === 'inv-link') {
          const send = name === 'inv-resend';
          if (!send && !(await h.confirm({ title: `Make a new link for ${data.name || 'them'}?`, body: 'The link in the email you sent stops working. Send them the new one by text or chat.', ok: 'Make a new link', cancel: 'Keep the old one' }))) return;
          const r = await h.api.personInviteResend({ id: data.id, send }); const inv = ((h.model() || {}).invites || []).find((x) => x.id === data.id) || {};
          Object.assign(st, { sec: 'people', person: '', adding: { done: { email: inv.email || '', link: r.link, emailed: send, name: inv.name || data.name || 'them', expires: r.expires_at } } });
          await h.reload().catch(() => null); cc.draw({ focus: true }); if (send) h.toast('Sent again. The earlier link no longer works.'); return;
        }
        if (name === 'code-print') { printCode(data); return; }
        if (name === 'access-save') {
          const f = readForm(form); if (f.programs && !f.programs.length) { h.toast('Tick at least one program, or choose “Every program the business has”.'); return; }
          await h.api.setPersonAccess(f); await done('Saved. Linked programs use it the next time they check, within a few minutes.'); return;
        }
        // ---- Shops and People → Access (each change is checked again by Riyeser online)
        if (name === 'shop-ack') { await h.api.shopsAck({ key: data.key }); await done('Marked as seen. Nothing at the shop changed.'); return; }
        if (name === 'shop-csv' || name === 'stock-csv') {
          const m = h.model() || {}; const sh = shopsAs(m.shops || {}, m.accessControl, st.viewAs); const tw = taxWord((m.business || {}).country);
          const today = sh.today || isoDay(Date.now());
          let csv; let file;
          if (name === 'shop-csv') { const by = reportBy(sh, st.rby); const from = st.rfrom || addDays(today, -6); const to = st.rto || today;
            csv = reportCsv(shopReport(sh.events, by, { site: st.rsite || '', from, to }, Object.fromEntries((sh.sites || []).map((s) => [s.id, s.name]))), by, { costs: !!sh.costs, tax: tw }); file = `Shops by ${by} ${from} to ${to}.csv`; }
          else { const { sites, items } = stockMatrix(sh); csv = `\ufeff${[['Product', 'Code', ...sites.map((s) => s.name), 'All'], ...items.map((it) => [it.name, it.sku || '', ...sites.map((s) => (it.at[s.id] ? it.at[s.id].qty : '')), sites.reduce((n, s) => n + Number((it.at[s.id] || {}).qty || 0), 0)])].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`; file = `Stock at every shop ${today}.csv`; }
          if (h.download) await h.download(file, csv); else download(file, csv);
          h.toast(`Saved ${file}.`); return;
        }
        // ---- shop linking by code
        if (name === 'link-qr') { st.linkDlg = { kind: 'qr', id: data.id }; cc.draw({ keep: true }); const b = typeof document !== 'undefined' && document.querySelector('.cc-modal [data-cc-act="link-close"]'); if (b) b.focus(); return; }
        if (name === 'link-close') { st.linkDlg = null; cc.draw({ keep: true }); return; }
        if (name === 'link-print') { const m = h.model() || {}; const s = (((m.shops || {}).sites) || []).find((x) => x.id === data.id) || {}; const code = (((m.link || {}).codes || []).find((c) => c.site_id === data.id) || {}).code || '';
          printLinkCode({ code, name: s.name || '', business: (m.business || {}).name || '', svg: qrSvg(code) }); return; }
        if (name === 'link-new') {
          if (!(await h.confirm({ title: `Make a new code for ${data.name || 'this shop'}?`, body: 'The old code stops working at once. PCs already linked stay linked. Give the new code to anyone who still needs it.', ok: 'Make a new code', cancel: 'Keep this code' }))) return;
          const c = await h.api.linkCodeNew({ site: data.id, why: 'Made a new link code in the Control centre' }); await done(`${data.name || 'The shop'}’s new code is ${typeof c === 'string' ? c : ''}. The old one no longer works.`); return; }
        if (name === 'linkrules-undo') { st.linkRules = null; cc.draw({ keep: true }); return; }
        if (name === 'linkrules-save') { const f = readForm(form); const L = (h.model() || {}).link || {}; const was = !!(L.settings || {}).link_password;
          const r = st.linkRules = { ...(st.linkRules || {}), on: f.passwordOn, dirty: true, error: '' };
          if (f.passwordOn && !was && f.password.length < 8) r.error = 'Type the link password: at least 8 characters.';
          else if (f.password && (f.password.length < 8 || f.password.length > 72)) r.error = 'A link password is 8 to 72 characters.';
          else if (f.why.length < 3) r.error = 'Say why, in a few words. It goes in the history.';
          if (r.error) { cc.draw({ keep: true }); return; }
          try { await h.api.linkSettingsSave(f); } catch (e) { r.error = (e && e.message) || 'Couldn’t save it. Try again.'; cc.draw({ keep: true }); return; }
          st.linkRules = null; await done(f.passwordOn ? 'Saved. A PC now types the link password when it asks. Give it out by phone.' : 'Saved. PCs ask with the matching number only.'); return; }
        if (name === 'link-accept') { st.linkDlg = { kind: 'accept', id: data.id }; cc.draw({ keep: true }); const b = typeof document !== 'undefined' && document.querySelector('.cc-modal [data-cc-act="link-accept-ok"], .cc-modal input[name=matching]'); if (b) b.focus(); return; }
        if (name === 'link-accept-ok') { const d = st.linkDlg || {}; const r = (((h.model() || {}).link || {}).requests || []).find((x) => x.id === data.id) || {};
          d.busy = true; cc.draw({ keep: true });
          try { await h.api.linkDecide({ id: data.id, accept: true, matching: data.matching }); } catch (e) { d.busy = false; d.error = (e && e.message) || 'Couldn’t accept it. Try again.'; cc.draw({ keep: true }); return; }
          st.linkDlg = null; await done(`${r.device_name || 'The PC'} is accepted. It collects its key and runs its test by itself.`); return; }
        if (name === 'link-invite') { const d = st.linkDlg = { kind: 'invite', id: data.id, name: data.name, res: null, error: '' }; cc.draw({ keep: true });
          try { d.res = await h.api.linkInviteNew({ site: data.id }); } catch (e) { d.error = (e && e.message) || 'Couldn’t make a code. Try again.'; cc.draw({ keep: true }); return; }
          await h.reload(); cc.draw({ keep: true }); return; }
        if (name === 'linkinvitemail-save') { const f = readForm(form); const d = st.linkDlg; if (!d || !d.res) return; d.email = f.email; d.error = ''; d.sent = '';
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) { d.error = 'Type the email address to send it to.'; cc.draw({ keep: true }); return; }
          d.busy = true; cc.draw({ keep: true });
          try { await h.api.linkInviteEmail({ id: d.res.id, code: d.res.code, email: f.email }); d.sent = f.email; } catch (e) { d.error = (e && e.message) || 'Couldn’t send it. Try again.'; }
          d.busy = false; await h.reload(); cc.draw({ keep: true }); return; }
        if (name === 'link-invite-cancel') {
          if (!(await h.confirm({ title: 'Cancel this invite code?', body: 'It stops working at once. A PC that already used it isn’t changed.', ok: 'Cancel the code', cancel: 'Keep it' }))) return;
          await h.api.linkInviteCancel({ id: data.id }); await done('Cancelled. That code no longer works.'); return; }
        if (name === 'linkpair-save') { const f = readForm(form); const d = st.linkDlg || {}; const r = (((h.model() || {}).link || {}).requests || []).find((x) => x.id === f.id) || {};
          if (f.matching.length !== 4) { d.error = 'Type the 4 numbers the PC shows.'; cc.draw({ keep: true }); return; }
          d.busy = true; d.error = ''; cc.draw({ keep: true });
          try { await h.api.linkDecide({ id: f.id, accept: true, matching: f.matching }); } catch (e) { d.busy = false; d.error = (e && e.message) || 'Couldn’t accept it. Try again.'; cc.draw({ keep: true }); return; }
          st.linkDlg = null; await done(`${r.device_name || 'The PC'} is paired and accepted. It collects its key and runs its test by itself.`); return; }
        if (name === 'link-decline') { st.linkDlg = { kind: 'decline', id: data.id, why: 'unknown' }; cc.draw({ keep: true }); const s = typeof document !== 'undefined' && document.querySelector('.cc-modal select'); if (s) s.focus(); return; }
        if (name === 'linkdecline-save') { const f = readForm(form); const d = st.linkDlg = { ...(st.linkDlg || { kind: 'decline', id: f.id }), why: f.why, other: f.other, error: '' };
          if (f.reason.length < 3) { d.error = 'Say why, in a few words. The PC is told.'; cc.draw({ keep: true }); return; }
          const r = (((h.model() || {}).link || {}).requests || []).find((x) => x.id === f.id) || {};
          try { await h.api.linkDecide({ id: f.id, accept: false, reason: f.reason }); } catch (e) { d.error = (e && e.message) || 'Couldn’t decline it. Try again.'; cc.draw({ keep: true }); return; }
          st.linkDlg = null; await done(`Declined. ${r.device_name || 'The PC'} is told: “${f.reason}”.`); return; }
        // ---- this PC's own link (Riyeser Central)
        if (name === 'pclink-call-save' || name === 'pclink-send-save') {
          const f = readForm(form); st.pcLink = await h.api[name === 'pclink-call-save' ? 'pcLinkCall' : 'pcLinkSend'](f); cc.draw({ keep: true });
          if (st.pcLink && st.pcLink.req && st.pcLink.req.status === 'pending') {
            clearInterval(st.pcLinkTimer);
            st.pcLinkTimer = setInterval(async () => { try { st.pcLink = await h.api.pcLinkCheck({}); } catch { return; }
              const s2 = (st.pcLink.req || {}).status; if (s2 !== 'pending' && !(s2 === 'accepted' && !st.pcLink.req.linked)) clearInterval(st.pcLinkTimer);
              if (st.sec === 'settings' && st.tab === 'thispc') cc.draw({ keep: true }); }, 5000);
          }
          return; }
        if (name === 'pclink-cancel') { clearInterval(st.pcLinkTimer); st.pcLink = await h.api.pcLinkCancel({}); cc.draw({ keep: true }); return; }
        // stock and products from online (11 Dec 2026): the owner or an admin; the server checks again and keeps the record
        if (name === 'stock-form') { Object.assign(st, { stockForm: { kind: data.kind, rows: [{}] }, productEdit: null, changeSaid: '' }); cc.draw({ focus: true }); return; }
        if (name === 'product-edit') { Object.assign(st, { productEdit: { sku: data.sku || '' }, stockForm: null, changeSaid: '' }); cc.draw({ focus: true }); return; }
        if (name === 'stock-close') { Object.assign(st, { stockForm: null, productEdit: null }); cc.draw({ focus: true }); return; }
        if (name === 'stock-row-add' || name === 'stock-row-del') { const f = el && el.closest('form'); if (!f || !st.stockForm) return; keepStock(st, f);
          if (name === 'stock-row-add') st.stockForm.rows.push({}); else st.stockForm.rows.splice(Number(data.i) || 0, 1);
          cc.draw({ keep: true }); return; }
        if (name === 'stock-save' || name === 'product-save') {
          const sh = (h.model() || {}).shops || {}; const fd = new FormData(form); const isP = name === 'product-save';
          if (!isP) keepStock(st, form);
          const box = isP ? st.productEdit : st.stockForm;
          if (isP) box.values = { name: fd.get('name'), price: cents(fd.get('price')), category: fd.get('category'), reorder: fd.get('reorder') === '' ? null : fd.get('reorder'), off: !!fd.get('off'), why: fd.get('why'), sku: fd.get('sku') };
          const c = stockChangeOf({ get: (k) => fd.get(k), kind: isP ? 'product' : box.kind, sku: form.dataset.sku || '', rows: isP ? [] : box.rows, site: isP ? null : box.site }, sh);
          if (c.error) { box.error = c.error; cc.draw({ keep: true }); return; }
          try { await h.api.shopChange(c); } catch (e) { box.error = (e && e.message) || 'Couldn’t send it. Try again.'; cc.draw({ keep: true }); return; }
          const shop = ((sh.sites || []).find((x) => x.id === c.site) || {}).name;
          Object.assign(st, { stockForm: null, productEdit: null, tab: 'changes', changeSaid: isP ? 'Sent to every shop. Each PC takes it the next time it’s online.' : `Sent to ${shop || 'the shop'}. Its PC does it the next time it’s online.` });
          await done(); return; }
        if (name === 'staff-edit') { Object.assign(st, { staffForm: { site: data.site || '', key: data.key || '' }, changeSaid: '' }); cc.draw({ focus: true }); return; }
        if (name === 'staff-close') { st.staffForm = null; cc.draw({ focus: true }); return; }
        if (name === 'staff-save') { const fd = new FormData(form); const ts = (h.model() || {}).tillStaff || {}; const box = st.staffForm;
          box.values = { name: fd.get('name'), job: fd.get('job'), active: !fd.get('off'), why: fd.get('why') }; if (!box.key) box.site = String(fd.get('site') || box.site || '');
          const c = staffChangeOf((k) => fd.get(k), box, ts);
          if (c.error) { box.error = c.error; cc.draw({ keep: true }); return; }
          try { await h.api.shopChange(c); } catch (e) { box.error = (e && e.message) || 'Couldn’t send it. Try again.'; cc.draw({ keep: true }); return; }
          const shop = ((((h.model() || {}).shops || {}).sites || []).find((x) => x.id === c.site) || {}).name;
          Object.assign(st, { staffForm: null, tab: 'changes', changeSaid: `Sent to ${shop || 'the shop'}. Its PC does it the next time it’s online${c.payload.new ? '; then a manager sets their till PIN there' : ''}.` });
          await done(); return; }
        if (name === 'change-cancel') { st.cancelChange = data.id || ''; cc.draw({ keep: true }); return; }
        if (name === 'cancelchange-save') { const why = String(new FormData(form).get('why') || '').trim(); if (why.length < 3) { h.toast('Say why, in a few words. It goes in the record.'); return; }
          try { await h.api.shopChangeCancel({ id: Number(form.dataset.id), why }); } catch (e) { say(e); return; }
          Object.assign(st, { cancelChange: '', changeSaid: 'Cancelled. The shop’s PC won’t do it.' }); await done(); return; }
        if (name === 'site-edit') { st.siteEdit = data.id || 'new'; st.siteForm = null; cc.draw({ focus: true }); return; }
        if (name === 'site-close') { st.siteEdit = ''; st.siteForm = null; cc.draw({ focus: true }); return; }
        if (name === 'site-save') { const f = readForm(form); const codeEl = form.querySelector('[name="code"]');
          st.siteForm = { tried: true, error: '', values: { name: f.name, code: f.code, kind: f.kind, timezone: f.timezone, day_end: f.dayEnd, company_name: f.companyName, why: f.why, codeTyped: !!(codeEl && !codeEl.dataset.auto) } };
          const errs = siteErrors(f);
          if (Object.keys(errs).length) { cc.draw({ keep: true }); const first = document.querySelector(`[data-cc-form="site"] [name="${Object.keys(errs)[0]}"]`); if (first) first.focus(); return; }
          try { await h.api.siteSave(f); } catch (e) { st.siteForm.error = (e && e.message) || 'Couldn’t save it. Try again.'; cc.draw({ keep: true }); return; }
          st.siteEdit = ''; st.siteForm = null; await done(f.id ? 'Saved. Each PC at the shop picks it up the next time it sends.' : `${f.name} is added. Now join its PCs to it.`); return; }
        if (name === 'group-save') { const f = readForm(form); if (f.why.length < 3) { h.toast('Say why, in a few words. It goes in the history.'); return; }
          await h.api.groupSave(f); await done('Saved.'); return; }
        if (name === 'pcjoin-save') { const f = readForm(form); if (!f.site) { h.toast('Choose the shop first.'); return; }
          const r = await h.api.pcJoin(f); await done(r && r.handedOver ? `${f.name} is joined, and it starts sending its sales.` : `${f.name} is joined. Riyeser Central on it collects its shop and key by itself the next time it’s online.`); return; }
        if (name === 'pc-leave') {
          if (!(await h.confirm({ title: `Take ${data.name || 'this PC'} out of its shop?`, body: 'Riyeser online stops taking its sales at once. Anything it hasn’t sent stays safe on the PC until it joins a shop again.', ok: 'Take it out' }))) return;
          await h.api.pcLeave({ id: data.id, why: `Took ${data.name || 'a PC'} out of its shop` }); await done(`${data.name || 'The PC'} is out of its shop.`); return; }
        if (name === 'roles-save') { const f = readForm(form); if (f.why.length < 3) { h.toast('Say why, in a few words. It goes in the history.'); return; }
          const cur = ((h.model() || {}).accessControl || {}).roles || ROLE_DEFAULTS; let n = 0;
          for (const [r, perms] of Object.entries(f.roles)) if (PERMS.some(([k]) => !!(cur[r] || {})[k] !== perms[k])) { await h.api.accessRoleSave({ role: r, perms, why: f.why }); n++; }
          await done(n ? 'Saved. It applies straight away, on every device.' : 'Nothing changed.'); return; }
        if (name === 'access-person') { st.accessPerson = data.id || ''; st.accessForm = null; cc.draw({ focus: true }); return; }
        if (name === 'accessperson-save') { const f = readForm(form); st.accessForm = { why: f.why, error: '' };
          if (f.why.length < 3) st.accessForm.error = 'Say why, in a few words. It goes in the history.';
          else if (!f.allShops && !f.sites.length && f.role !== 'owner') st.accessForm.error = 'Tick at least one shop, or choose Every shop.';
          else if (f.programs && !f.programs.length) st.accessForm.error = 'Tick at least one program, or choose “Every program the business has”.';
          if (st.accessForm.error) { cc.draw({ keep: true }); return; }
          try { await h.api.accessPersonSave(f); } catch (e) { st.accessForm.error = (e && e.message) || 'Couldn’t save it. Try again.'; cc.draw({ keep: true }); return; }
          st.accessPerson = ''; st.accessForm = null; await done('Saved. It applies straight away, on every device, and it’s in the history.'); return; }
        if (name === 'person-save') { const f = readForm(form);
          if (f.name !== null && !f.name) { h.toast('Type their name.'); return; }
          if (f.name && h.api.setMemberName) await h.api.setMemberName({ id: f.id, name: f.name });
          const owner = ((h.model() || {}).people || []).some((x) => x.id === f.id && x.role === 'owner');
          if (!owner || form.querySelector('[name="br"]')) await h.api.setAccess(f);
          await done('Saved. It applies straight away, on every device.'); return; }
        if (name === 'inv-edit') { Object.assign(st, { sec: 'people', tab: 'codes', invEdit: data.id, invForm: null }); cc.draw({ focus: true }); return; }
        if (name === 'inv-edit-close') { Object.assign(st, { invEdit: '', invForm: null }); cc.draw({ focus: true }); return; }
        if (name === 'invedit-save') {
          const f = readForm(form); const v = st.invForm = { ...f, error: '' };
          if (!f.name) v.error = 'Type their name.'; else if (f.email !== null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) v.error = 'Type their email address, like ana@example.com.';
          else if (f.programs && !f.programs.length) v.error = 'Tick at least one program, or choose “Every program the business has”.';
          if (v.error || !h.api.personInviteEdit) { if (!v.error) v.error = 'Editing needs Riyeser’s next server update. Cancel it and add them again for now.'; cc.draw({ keep: true }); return; }
          v.busy = true; cc.draw({ keep: true });
          try { const r = await h.api.personInviteEdit(f); Object.assign(st, { invEdit: '', invForm: null });
            await done(r && r.replaced ? `The old invitation is cancelled and a new one was emailed to ${r.email || f.email}.` : 'Saved. The invitation or code now has these details.');
          } catch (e) { v.busy = false; v.error = (e && e.message) || 'Couldn’t save that. Try again.'; cc.draw({ keep: true }); }
          return;
        }
        if (name === 'person-remove') {
          if (!(await h.confirm({ title: `Remove ${data.name || 'this person'} from the business?`, body: 'They lose access on all their devices straight away. Their old messages and records stay.', ok: 'Remove' }))) return;
          await h.api.removePerson({ id: data.id }); st.person = ''; await done(`${data.name || 'They'} no longer has access.`); return;
        }
        if (name === 'join-save') { const f = readForm(form); await h.api.decideJoin({ ...f, approve: true }); await done('Approved. They’re in.'); return; }
        if (name === 'join-decline') {
          if (!(await h.confirm({ title: `Decline ${data.name || 'this request'}?`, body: 'They aren’t added to the business. They can ask again.', ok: 'Decline' }))) return;
          await h.api.decideJoin({ id: data.id, approve: false, job: null, admin: false, branches: [] }); await done('Declined.'); return;
        }
        if (name === 'pc-remove') {
          if (!(await h.confirm({ title: `Remove ${data.name || 'this PC'} from the business?`, body: 'It stops getting the business’s plan and information until someone links it again. Nothing on the PC is deleted.', ok: 'Remove this PC' }))) return;
          await h.api.removePc({ id: data.id }); st.pc = ''; await done(`${data.name || 'The PC'} is unlinked.`); return;
        }
        if (name === 'bill-add') {
          // "Add people": the programs this business already pays for are ticked (not free trials), so only the numbers need changing
          const mode = (el && el.dataset && el.dataset.mode) || data.mode || 'programs';
          const have = mode === 'people' ? Object.entries((((h.model() || {}).billing || {}).modules) || {})
            .filter(([k, v]) => v && (v.status === 'active' || (v.status === 'cancelled' && v.active)) && MODS.some((m) => m[0] === k)).map(([k]) => k) : [];
          st.billForm = { mode, mods: have.includes('plus') ? have.filter((m) => m !== 'basic') : have, users: {}, typed: {}, tills: 1, people: 1, period: 'monthly', start: 'later' };
          cc.draw(); const f = typeof document !== 'undefined' ? document.getElementById('cc-billform') : null;
          if (f) { const i = f.querySelector(mode === 'people' && have.length ? 'input[type=number]' : 'input'); if (i) i.focus(); if (have.length) { Object.assign(st.billForm, readForm(f), { mode }); await quote(); } }
          return;
        }
        if (name === 'bill-close') { st.billForm = null; seq++; cc.draw(); return; }
        if (name === 'bill-change') { const f = readForm(form); Object.assign(st.billForm, { mods: f.mods, users: f.users, typed: f.typed, tills: f.tills, people: f.people, period: f.period, start: f.start }); await quote(); return; }
        if (name === 'billing-save') {
          const f = st.billForm; if (!f || !f.mods.length || !f.quote || f.busy) return;
          const r0 = readForm(form); const buyNow = !!(f.quote.charge_from && f.quote.charged_today === false && f.start === 'now' && f.nowQuote);
          f.busy = true; cc.draw({ keep: true });
          try { const r = await h.api.paypalSubscribe({ mods: r0.mods, people: r0.people, period: r0.period, users: r0.users, tills: r0.tills, buyNow });
            st.billForm = null; st.billWait = { ref: (r && r.ref) || '' }; cc.draw(); watch(st.billWait.ref); }
          catch (e) { f.busy = false; f.error = (e && e.message) || 'PayPal isn’t answering right now. Try again in a minute.'; cc.draw({ keep: true }); }
          return;
        }
        if (name === 'bill-check') { await h.reload(); const b = (h.model() || {}).billing || {}; const s = b.subscription;
          if (s && s.status === 'active' && (!st.billWait.ref || s.ref === st.billWait.ref)) { st.billWait = null; clearInterval(poll); h.toast('Payment confirmed. Your plan is up to date.'); } else h.toast('PayPal hasn’t confirmed it yet.');
          cc.draw({ keep: true }); return; }
        if (name === 'bill-manage') { await h.api.openManage(); return; }
        if (name === 'bill-cancel') {
          const s = ((h.model() || {}).billing || {}).subscription || {}; const until = s.works_until || s.paid_through;
          if (!(await h.confirm({ title: 'Cancel your PayPal subscription?', body: `PayPal won’t charge you again. Your programs keep working until ${until ? day(until) : 'the end of what you’ve paid'}, then stop. Nothing is deleted, and you can pay again any time.`, ok: 'Cancel plan', cancel: 'Keep it' }))) return;
          await h.api.paypalCancel(); await done('Cancelled. Everything keeps working until the end of what you’ve paid.'); return;
        }
      } catch (e) { say(e); }
    };
  }

  // ---------------------------------------------------------------- shaping what the server sends
  /** company_licence() -> the plan rows the pages show. */
  function planFrom(lic, now = Date.now()) {
    if (!lic || !lic.modules) return null;
    const seats = lic.seats || {}; const users = seats.users || {};
    const rows = MODS.filter(([k]) => lic.modules[k] && (k !== 'estimate' || lic.modules[k].status)).map(([k, name]) => { const v = lic.modules[k] || {};
      const text = v.status === 'active' ? `Paid${v.paid_until ? ` until ${day(v.paid_until)}` : ''}` : v.status === 'trial' && v.starts_on_first_use && !v.trial_ends ? 'Free for 30 days from first use'
        : v.status === 'trial' ? `Free trial · ${plural(v.days_left || 0, 'day')} left` : v.status === 'cancelled' ? (v.active ? `Cancelled · works until ${day(v.paid_until)}` : 'Cancelled') : 'Trial ended';
      return { id: k, name, text, active: !!v.active, used: v.status !== 'trial' || !v.starts_on_first_use, tone: v.status === 'active' ? 'ok' : v.active ? ((v.days_left || 99) <= 14 ? 'warn' : '') : 'bad',
        seats: k === 'pos' ? plural(Math.max(2, seats.tills || 2), 'register') : `${users[k] || users[['basic', 'estimate', 'as_built'].includes(k) ? 'pro' : 'business'] || seats.included || 5} ${k === 'calls' ? 'people' : 'users'}` }; });
    return { rows, people: `${plural(seats.used || 0, 'person', 'people')} in the business · ${seats.included || 5} included in each plan`, billing: lic.billing === 'yearly' ? 'yearly' : 'monthly',
      checked: lic.checked_at ? ago(lic.checked_at, now).toLowerCase() : '' };
  }

  // ---------------------------------------------------------------- demo mode: Sample Trading Co (made-up people only)
  /** Users per plan for sample data, counted the way Riyeser's server counts them (5 per plan; the owner counts; one Bookkeeper free). */
  const PROG_PLAN = { 'accounting-basics': 'pro', estimate: 'pro', asbuilt: 'pro', accounting: 'business', pos: 'business', bookings: 'business', payroll: 'business', link: 'business' };
  function sampleSeats(d = {}, now = Date.now()) {
    const acc = d.access || {};
    const holders = (d.people || []).map((p) => ({ kind: 'member', id: p.id, role: p.role, job: p.job, programs: p.role === 'owner' ? null : (acc[p.id] || {}).programs || null }))
      .concat((d.invites || []).filter((c) => c.open && (!c.expires || new Date(c.expires).getTime() > now)).map((c) => ({ kind: 'invite', id: c.id, role: c.admin ? 'admin' : 'member', job: c.job, programs: c.programs || null })));
    const fa = holders.find((h) => h.job === 'bookkeeper' && h.role !== 'owner');
    const needs = (h, pl) => h !== fa && (h.role === 'owner' || !h.programs || h.programs.some((x) => PROG_PLAN[x] === pl));
    return { plans: [['business', 'Business Suite'], ['pro', 'Pro Tools']].map(([pl, name]) => ({ plan: pl, name, on: true, paid: pl === 'business', included: 5, seats: pl === 'business' ? 7 : 5,
        assigned: holders.filter((h) => h.kind === 'member' && needs(h, pl)).length, reserved: holders.filter((h) => h.kind === 'invite' && needs(h, pl)).length })),
      free_accountant: fa ? { kind: fa.kind, id: fa.id } : null,
      people: holders.filter((h) => h.kind === 'member').map((h) => ({ id: h.id, free: h === fa, plans: ['business', 'pro'].filter((pl) => needs(h, pl)) })),
      tills: { included: 2, total: 2 }, devices: (d.pcs || []).length, extra_user_price: 5, billing: 'monthly' };
  }
  function sample(now = Date.now(), { full = true } = {}) {
    const t = (min) => new Date(now - min * 60000).toISOString(); const d = (n) => new Date(now + n * 864e5).toISOString().slice(0, 10);
    const people = [['u-sam', 'Sam Carter', 'owner', 'manager', '101'], ['u-alex', 'Alex Morgan', 'admin', 'manager', '102'], ['u-priya', 'Priya Nair', 'member', 'bookkeeper', '103'],
      ['u-jordan', 'Jordan Lee', 'member', 'payroll', '104'], ['u-noor', 'Noor Rahman', 'member', 'manager', '201'], ['u-mele', 'Mele Tupou', 'member', 'staff', '202'], ['u-ines', 'Ines Duarte', 'member', 'sales', '301']]
      .slice(0, full ? 7 : 4).map(([id, name, role, job, ext]) => ({ id, name, role, job, ext, email: `${name.split(' ')[0].toLowerCase()}@sampletrading.example` }));
    const branches = (full ? [['b-hs', 'Harbour Street', '100', ['u-sam', 'u-alex', 'u-priya', 'u-jordan']], ['b-ng', 'Northgate', '200', ['u-noor', 'u-mele']], ['b-rv', 'Riverside', '300', ['u-ines']]]
      : [['b-hs', 'Harbour Street', '100', people.map((p) => p.id)]]).map(([id, name, ext, ppl]) => ({ id, name, ext, people: ppl }));
    const progs = (ids, v = {}) => ids.map((id) => ({ id, version: v[id] || { accounting: '3.4.1', payroll: '2.8.1', pos: '1.6.0', bookings: '1.4.2', team: '1.3.1', linkoffice: '1.3.1', invoices: '1.2.0', desk: '0.26.0', pdf: '0.26.0', estimate: '1.1.0' }[id] }));
    const pcs = [['d1', 'HQ-FRONT-01', 'u-sam', '1.9.4', 2, ['accounting', 'payroll', 'team', 'desk', 'pdf'], true], ['d2', 'HQ-FIN-01', 'u-priya', '1.9.4', 25, ['accounting', 'payroll', 'invoices', 'pdf']],
      ['d3', 'HQ-SERVER', 'u-alex', '1.9.4', 4, ['linkoffice', 'team']], ['d4', 'NG-OFFICE-01', 'u-noor', '1.9.4', 60, ['pos', 'bookings', 'team']], ['d5', 'NG-TILL-01', 'u-mele', '1.9.4', 90, ['pos']],
      ['d6', 'RV-OFFICE-01', 'u-ines', '1.9.3', 60 * 26, ['pos', 'bookings', 'estimate']], ['d7', 'RV-TILL-01', 'u-ines', '1.9.3', 60 * 27, ['pos']]]
      .slice(0, full ? 7 : 3).map(([id, name, userId, version, seen, ids, thisPc]) => ({ id, name, userId, version, platform: 'Windows', lastSeen: t(seen), linkedAt: t(60 * 24 * 90), programs: progs(ids), programsAt: t(seen + 5), thisPc: !!thisPc }));
    const lic = { modules: { plus: { status: 'active', active: true, paid_until: d(16), days_left: 16 }, payroll: { status: 'active', active: true, paid_until: d(16), days_left: 16 }, bookings: { status: 'active', active: true, paid_until: d(16), days_left: 16 },
      pos: { status: 'active', active: true, paid_until: d(16), days_left: 16 }, calls: { status: 'active', active: true, paid_until: d(16), days_left: 16 }, estimate: { status: 'trial', active: true, trial_ends: d(41), days_left: 41 } },
      seats: { included: 3, used: people.length, users: { plus: 6, payroll: 4, bookings: 9, calls: people.length }, tills: full ? 3 : 1 }, billing: 'monthly', checked_at: t(3) };
    const ms = sampleShops(now, people);
    return {
      ...ms,
      business: { name: 'Sample Trading Co', code: 'RIY-7K3M-Q2', legal_name: 'Sample Trading Co Pty Ltd', tax_number: '12 345 678 901', address: '4 Harbour Street', phone: '(02) 5550 0142', email: 'office@sampletrading.example', country: 'Australia', require_approval: true },
      me: { id: 'u-sam', name: 'Sam Carter', email: 'sam@sampletrading.example', role: 'owner' },
      people, branches, pcs,
      // easier two-step: the business's log-in rules and one emailed-code log-in to check (made up)
      twoStep: { policy: { admins_required: true, code_window_hours: 8, email_codes: true, email_ready: true, updated_at: t(60 * 24 * 3), updated_by: 'Sam Carter', can_change: true, can_change_now: true, without: [] },
        alerts: full ? [{ id: 9001, at: t(95), user_id: 'u-priya', name: 'Priya Nair', kind: 'email_used' }] : [] },
      access: Object.fromEntries(people.map((p) => [p.id, p.role === 'owner' ? { programs: null, levels: null }
        : { programs: { 'u-priya': ['accounting', 'payroll', 'invoices'], 'u-mele': ['pos'], 'u-ines': ['pos', 'bookings', 'estimate', 'invoices'] }[p.id] || null,
          levels: (PRESETS.find((x) => x[0] === (JOB_PRESET[p.job] || 'cashier')) || PRESETS[4])[2], joinedWith: { 'u-mele': 'JOIN-M3LE-7TQ2', 'u-ines': 'JOIN-R1VS-4KD8' }[p.id] || '' }])),
      invites: [{ id: 'i1', code: 'JOIN-T8VA-2QHK', name: 'Ana Kioa', job: 'staff', admin: false, programs: ['pos'], at: t(30), expires: new Date(now + 6.9 * 864e5).toISOString(), open: true },
        { id: 'i2', code: 'JOIN-M3LE-7TQ2', name: 'Mele Tupou', job: 'staff', admin: false, programs: ['pos'], at: t(60 * 21), expires: t(-60 * 24 * 6), usedAt: t(60 * 20), usedBy: 'u-mele', open: false }],
      requests: [{ id: 'r1', name: 'Tevita Fifita', email: 'tevita@sampletrading.example', branchId: full ? 'b-ng' : 'b-hs', note: 'New on the sales desk', at: t(90) }],
      plan: planFrom(lic, now),
      comms: null,
      audit: [{ id: 6, at: t(12), actor: 'u-sam', action: 'members.update', details: { user_id: 'u-priya', job_role: { was: 'staff', now: 'bookkeeper' } } }, { id: 5, at: t(95), actor: 'u-alex', action: 'link.assign_phone', details: { extension: '202' } },
        { id: 4, at: t(60 * 20), actor: 'u-sam', action: 'join_request.approved', details: { display_name: 'Mele Tupou' } }, { id: 3, at: t(60 * 50), actor: 'u-alex', action: 'devices.insert', details: { device_name: 'RV-TILL-01' } },
        { id: 2, at: t(60 * 75), actor: 'u-sam', action: 'branches.insert', details: { name: 'Riverside' } }, { id: 1, at: t(60 * 100), actor: 'u-sam', action: 'workspaces.update', details: { phone: { was: '', now: '(02) 5550 0142' } } }],
      tickets: [{ ref: 'T-1042', subject: 'Payroll export stops at 90%', status: 'investigating', updated: t(200) }, { ref: 'T-1018', subject: 'Desk phone at Northgate won’t register', status: 'done', updated: t(60 * 24 * 6) }],
      billing: { subscription: { ref: 'RI-2026-0412', status: 'active', amount: 517, billing: 'monthly', next_charge_at: d(16), modules: ['plus', 'payroll', 'bookings', 'pos', 'calls'], people: people.length },
        payments: [0, 30, 61, 91].map((n, i) => ({ at: t(60 * 24 * (n + 14)), ref: `R-2026-0${412 - i * 41}`, amount: 517 - (i > 1 ? 14 : 0), status: 'completed', method: 'paypal', module_names: ['Business bundle'] })),
        orders: [], modules: lic.modules, paypalReady: true, manageUrl: 'https://www.paypal.com/myaccount/autopay/' },
    };
  }

  return { SECTIONS, OLD_ADMIN_MAP, PLANNED, JOBS, MODS, FREE, PERSON_PROGS, AREAS, PRESETS, JOB_PRESET, presetOf, AUDIT, esc, resolve, viewMode, sections, tabsOf, needConnection, needsYou, badges, perProgram, auditLine,
    navHtml, barHtml, render, create, actions, readForm, planFrom, sample, sampleSeats, progName, jobName, firstTab, ago, day, money,
    PERMS, ROLES, ROLE_DEFAULTS, REPORT_BY, DEMO_SHOP_ACTS, stockChangeOf, changeLine, CHANGE_WORDS, staffChangeOf, TILL_JOBS, demoShopsAct, LINK_DECLINE, linkKind, qrSvg, whenLine, suggestCode, siteErrors, taxWord, shopReport, reportCsv, shopNeeds, shopsAs, dayFigures, stockMatrix, moveIdeas, sampleShops,
  };
});
