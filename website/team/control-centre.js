// Riyeser Control centre (phase 1): one layout for the business's owner and admins, in Riyeser Central and on
// riyeser.com/link. This file is the same in both places (desktop/src/renderer and website/team; a test checks it).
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

  // ---------------------------------------------------------------- the menu
  // tabs: [id, label, planned?, fullOnly?]. need: 'online' = read from Riyeser online; 'pc' = this PC (Central only).
  const COMMS_ON = globalThis.__RIYESER_CALLS_ON === true;   // tests only (team/test)
  const SECTIONS = [
    { id: 'overview', label: 'Overview', icon: 'home', tabs: [] },
    { id: 'people', label: 'People', icon: 'users', need: 'online', biz: true,
      tabs: [['everyone', 'Everyone'], ['licences', 'Users & licences'], ['codes', 'Invitations & codes'], ['requests', 'Join requests'], ['groups', 'Groups', true, true], ['access', 'Access requests', true, true]] },
    { id: 'applications', label: 'Applications', icon: 'grid', tabs: [['plan', 'Your plan'], ['thispc', 'On this PC', false, false, 'pc']] },
    { id: 'communications', label: 'Communications', icon: 'phone', need: 'online', biz: true,
      // Add phone, Connection check and Sites & relay are Central's own (they talk to the phone system on this PC)
      // 1.13.1, in the order you set the phones up (the PC first), then look after them; Add phone is part of Desk phones
      tabs: [['overview', 'Overview'], ['system', 'Phone system', false, false, 'pc'], ['extensions', 'Extensions'], ['phones', 'Desk phones'], ['groups', 'Ring groups'],
        ['sites', 'Sites & relay', false, false, 'pc'], ['check', 'Troubleshoot', false, false, 'pc'], ['calls', 'Call history'],
        ['queues', 'Queues', true, true], ['numbers', 'Numbers', true, true], ['voicemail', 'Voicemail', true, true]] },
    { id: 'devices', label: 'Devices', icon: 'pc', tabs: [['pcs', 'PCs', false, false, 'biz'], ['updates', 'Updates'], ['backups', 'Backups'], ['rules', 'Organisation rules', true, true]] },
    { id: 'security', label: 'Security', icon: 'shield', biz: true, tabs: [['overview', 'Overview'], ['audit', 'Audit log'], ['policies', 'Policies', true, true]] },
    { id: 'monitoring', label: 'Monitoring', icon: 'pulse', tabs: [] },
    { id: 'billing', label: 'Billing', icon: 'card', need: 'online', biz: true, ownerOnly: true, tabs: [] },
    { id: 'settings', label: 'Settings', icon: 'sliders',
      tabs: [['organisation', 'Organisation', false, false, 'biz'], ['branches', 'Branches & relay', false, false, 'biz'], ['online', 'Online connections', false, false, 'biz'],
        ['thispc', 'This PC', false, false, 'pc'], ['view', 'View']] },
  ];
  const sectionOf = (id) => SECTIONS.find((s) => s.id === id) || SECTIONS[0];

  // Everything the old 🔒 Admin pop-up did, and where it is now. `has` is text the new place must show (a test checks).
  const OLD_ADMIN_MAP = [
    { old: 'overview', label: 'Overview', to: ['overview', ''], what: 'Needs attention, this PC, business, signed in, updates, last backup' },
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
    { id: 'two-step-per-person', where: 'Security', label: 'Who has two-step sign-in on, person by person', phase: 2 },
    { id: 'policies', where: 'Security', label: 'Sign-in policies for the whole business', phase: 2 },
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
   * pref 'simple' | 'full' is the owner's own choice in Settings -> View; anything else means automatic.
   */
  function viewMode({ branches = 0, pcs = 0, pref = '' } = {}) {
    if (pref === 'simple' || pref === 'full') return pref;
    return Number(branches) <= 1 && Number(pcs) <= 5 ? 'simple' : 'full';
  }
  const modeOf = (model, ctx) => viewMode({ branches: (model.branches || []).length, pcs: (model.pcs || []).length, pref: ctx.viewPref });

  // Riyeser Link Chat's Management (ctx.chat, owner 3 Dec 2026) is only about the chat: people, joining, branches,
  // security and the business's details. Plans, billing, programs and PCs are in Riyeser home and Riyeser Central.
  const CHAT_SECTIONS = ['overview', 'people', 'communications', 'security', 'settings'];
  const CHAT_HIDDEN_TABS = ['settings:online'];
  // Riyeser Link Chat while the phones are off: team chat only, so no extensions, branch numbers or calls between sites
  const chatOnly = (ctx) => !!ctx.chat && !COMMS_ON;   // Users & licences stays: who may use what, and the users each plan has
  /** The menu for this person: staff get nothing; only the owner gets Billing; a PC on its own has no business sections. */
  function sections(ctx = {}) {
    if (!ctx.admin) return [];
    // Communications (the office phones) is hidden while Riyeser Link Office is redesigned (owner, 3 Dec 2026).
    return SECTIONS.filter((s) => (!s.ownerOnly || ctx.owner) && (!s.biz || ctx.biz) && (COMMS_ON || s.id !== 'communications') && (!ctx.chat || CHAT_SECTIONS.includes(s.id)));
  }
  function tabsOf(sec, ctx = {}, mode = 'full') {
    return sectionOf(sec).tabs.map(([id, label, isPlanned, fullOnly, need]) => ({ id, label, planned: !!isPlanned, fullOnly: !!fullOnly, need: need || '' }))
      .filter((t) => (!t.fullOnly || mode === 'full') && (t.need !== 'pc' || ctx.host === 'central') && (t.need !== 'biz' || ctx.biz) && !(ctx.chat && CHAT_HIDDEN_TABS.includes(`${sec}:${t.id}`)))
      .filter((t) => !(ctx.chat && t.planned))   // nothing "Planned" in the chat: only what works today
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
    ext: '<path d="M14 5h5v5M19 5l-8 8M11 7H6a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-5"/>',
  };
  const ic = (n, cls = '') => `<svg class="cc-ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${IC[n] || IC.info}</svg>`;
  const tn = (t) => (t ? `is-${t}` : '');
  const pill = (text, tone = '') => `<span class="cc-pl ${tn(tone)}">${tone ? '<i class="cc-dot"></i>' : ''}${esc(text)}</span>`;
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
  // Option 1 icons (Phase 5): each program's own icon when the host says where they are (setIcons); letters otherwise.
  const ICON_KEY = { central: 'central', 'accounting-basics': 'accounting-basics', accounting: 'accounting', bookings: 'bookings', team: 'link', linkoffice: 'link-office',
    payroll: 'payroll', pos: 'pos', services: 'as-built', estimate: 'estimate', invoices: 'invoices', desk: 'documents', pdf: 'pdf' };
  let iconUrl = null;
  function setIcons(fn) { iconUrl = typeof fn === 'function' ? fn : null; }
  const chip = (id) => { const k = ICON_KEY[id]; if (iconUrl && k) return `<img class="cc-logo cc-logo-i" src="${esc(iconUrl(k))}" alt="" title="${esc(progName(id))}" aria-hidden="true">`;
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
  const progLabel = (id) => (PERSON_PROGS.find((p) => p[0] === id) || [id, id])[1];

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
  };
  /** One history row -> { who, what, about } in plain words. names: user id -> display name. */
  function auditLine(h, names = {}) {
    const d = h.details || {}; const v = (k) => (d[k] && typeof d[k] === 'object' && 'now' in d[k] ? d[k].now : d[k]);
    const who = h.actor ? names[h.actor] || 'Someone who left' : 'Riyeser';
    const about = [v('display_name'), v('device_name'), v('name'), d.user_id ? names[v('user_id')] : null, d.extension ? `extension ${d.extension}` : null].filter((x) => x && typeof x !== 'object')[0] || '';
    const changed = String(h.action || '').endsWith('.update') ? Object.keys(d).filter((k) => d[k] && typeof d[k] === 'object' && 'was' in d[k]).map((k) => k.replace(/_/g, ' ')).join(', ') : '';
    return { who, what: AUDIT[h.action] || String(h.action || '').replace(/[._]/g, ' '), about: String(about), changed };
  }

  // ---------------------------------------------------------------- what needs the owner
  /** Real things only: people waiting to join, this PC's own problems, updates ready, a late backup, a plan that needs a look. */
  function needsYou(model = {}, ctx = {}) {
    const out = [];
    const reqs = model.requests || [];
    if (reqs.length) out.push({ id: 'requests', icon: 'user', tone: 'acc', title: `${plural(reqs.length, 'person is', 'people are')} waiting to join`, detail: reqs.slice(0, 3).map((r) => r.name).filter(Boolean).join(', '), go: 'people:requests', label: 'Review' });
    const pc = model.thisPc;
    if (pc) {
      for (const a of pc.attention || []) out.push({ id: `pc-${a.id}`, icon: 'pc', tone: 'warn', title: a.title, detail: a.detail || '', go: a.go || 'monitoring', label: a.label || 'See' });
      if (pc.updates && pc.updates.ready && !(pc.attention || []).some((a) => /update/i.test(a.id))) out.push({ id: 'updates', icon: 'refresh', tone: 'acc', title: `${plural(pc.updates.ready, 'update is', 'updates are')} ready on this PC`, detail: pc.updates.line || '', go: 'devices:updates', label: 'See updates' });
    }
    const plan = model.plan;
    const on = new Set((model.pcs || []).flatMap((d) => (d.programs || []).map((p) => p.id)).concat(pc ? pc.programs.map((p) => p.id) : []));
    if (plan) for (const r of plan.rows || []) if (r.tone === 'bad' && on.has((MODS.find((m) => m[0] === r.id) || [])[2])) out.push({ id: `plan-${r.id}`, icon: 'card', tone: 'warn', title: `${r.name}: ${r.text}`, detail: ctx.owner ? '' : 'The owner can pay for it under Billing.', go: ctx.owner ? 'billing' : 'applications:plan', label: ctx.owner ? 'Billing' : 'See plan' });
    return out;
  }
  const badges = (model, ctx) => { const n = needsYou(model, ctx); const by = (p) => n.filter((x) => String(x.go).startsWith(p)).length;
    return { overview: n.length, people: by('people'), devices: by('devices'), monitoring: by('monitoring'), billing: by('billing') }; };

  // ---------------------------------------------------------------- the frame: left menu, page head, tabs, phone bar
  function navHtml(model, ctx, state) {
    const secs = sections(ctx); const b = badges(model, ctx); const mode = modeOf(model, ctx);
    const biz = model.business || {}; const br = (model.branches || []).length; const ppl = (model.people || []).length;
    const sub = !ctx.biz ? 'This PC' : [mode === 'full' && br ? plural(br, 'branch', 'branches') : '', ppl ? plural(ppl, 'person', 'people') : ''].filter(Boolean).join(' · ') || 'Your business';
    const me = model.me || {};
    return `${ctx.host === 'web' ? `<button type="button" class="cc-backlink" data-cc-act="link">${ic('back')}<span>Riyeser Link Chat</span></button>` : ''}<div class="cc-hd"><b>${esc(biz.name || (ctx.biz ? 'Your business' : 'This PC'))}</b><span>${esc(sub)}</span></div>
      <ul class="cc-menu" role="list">${secs.map((s) => `<li><button type="button" data-cc-nav="${s.id}"${state.sec === s.id ? ' class="on" aria-current="page"' : ''}>${ic(s.icon)}<span>${esc(s.label)}</span>${s.need === 'online' && !ctx.online && !ctx.loading ? `<i class="cc-noff" title="Needs a connection">${ic('cloudoff')}</i>` : b[s.id] ? `<i class="cc-nb">${b[s.id]}</i>` : ''}</button></li>`).join('')}</ul>
      <div class="cc-foot"><div class="cc-who"><b title="${esc(me.email || '')}">${ctx.locked === false ? 'Not locked' : esc(me.name || me.email || 'Unlocked')}</b><small>${ctx.locked === false ? 'This PC isn’t linked to an online business' : `${esc(ctx.owner ? 'Owner' : 'Admin')} · ${ctx.offlineLevel ? 'this PC only until you’re online' : 'unlocked · locks after 15 min'}`}</small></div>
        ${ctx.locked === false ? '' : `<button type="button" class="cc-iconbtn" data-cc-act="lock" aria-label="Lock the Control centre now" title="Lock now">${ic('lock')}</button>`}</div>`;
  }
  /** The bar along the bottom on a phone: Home, People, Link, More. */
  function barHtml(model, ctx, state) {
    const b = badges(model, ctx); const cur = state.more ? 'more' : state.sec === 'overview' ? 'home' : state.sec === 'people' ? 'people' : 'more';
    const item = (k, icon, label, attrs, n = 0) => `<button type="button" ${attrs}${cur === k ? ' class="on" aria-current="page"' : ''}>${ic(icon)}<span>${label}</span>${n ? `<i class="cc-nb">${n}</i>` : ''}</button>`;
    // Riyeser Link Chat: its few sections along the bottom, and Chats to go back (no "More" page)
    if (ctx.chat) {
      const on = (k) => (state.sec === k && !state.more ? ' class="on" aria-current="page"' : '');
      return sections(ctx).map((s) => `<button type="button" data-cc-nav="${s.id}"${on(s.id)}>${ic(s.icon)}<span>${esc(s.id === 'overview' ? 'Home' : s.label)}</span>${b[s.id] ? `<i class="cc-nb">${b[s.id]}</i>` : ''}</button>`).join('')
        + `<button type="button" data-cc-act="link">${ic('chat')}<span>Chats</span></button>`;
    }
    return item('home', 'home', 'Home', 'data-cc-nav="overview"') + (ctx.biz ? item('people', 'users', 'People', 'data-cc-nav="people"', b.people) : '')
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
      stat('grid', plan ? paid + FREE.length : pc ? pc.programs.length : '—', 'Applications', plan ? `${paid} paid, ${FREE.length} free` : pc ? 'on this PC' : '', '', 'applications'),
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
    const acts = (model.audit || []).slice(0, 5).map((h) => { const l = auditLine(h, names); return `<div class="cc-actrow"><time>${esc(ago(h.at, ctx.now))}</time><span><b>${esc(l.who)}</b> ${esc(l.what)}${l.about ? ` · ${esc(l.about)}` : ''}</span></div>`; }).join('');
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
        ${panel(pc ? 'Applications on this PC' : 'Applications on your PCs', apps || empty(pcs ? 'No programs reported yet' : 'Needs a connection', pcs ? 'Each PC reports its programs when Riyeser Central checks in.' : ''), { right: go('See all', 'applications') })}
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
    const acts = (model.audit || []).slice(0, 5).map((h) => { const l = auditLine(h, names); return `<div class="cc-actrow"><time>${esc(ago(h.at, ctx.now))}</time><span><b>${esc(l.who)}</b> ${esc(l.what)}${l.about ? ` · ${esc(l.about)}` : ''}</span></div>`; }).join('');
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
      ${panel('Plans, billing and programs', `<p class="cc-p">Your plan, paying, your Riyeser programs and your PCs are in Riyeser home, not in the chat.</p>${btn('Open Riyeser home', 'data-cc-act="home"', 's')}`)}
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
    if (!model.people) return headHtml('People', 'Everyone in the business and what they can open') + offlineCard('People', ctx);
    if (state.adding) return addPerson(model, ctx, state.adding);
    if (state.person) { const p = model.people.find((x) => x.id === state.person); if (p) return person(p, model, ctx, mode); }
    const tab = ['requests', 'codes', 'licences'].includes(state.tab) ? state.tab : 'everyone'; const reqs = model.requests || [];
    const open = (model.invites || []).filter((c) => c.open);
    const head = headHtml('People', mode === 'full' ? 'Everyone in every branch, what they can open and what they can do' : 'Everyone in the business, what they can open and what they can do',
      (model.invites ? btn(`${ic('send')} Email an invitation`, 'data-cc-act="person-add" data-how="email"') + btn('Make a join code', 'data-cc-act="person-add" data-how="code"', 's') : '') + ((model.business || {}).code ? btn(model.invites ? 'Copy Company ID' : `${ic('plus')} Invite staff`, 'data-cc-act="invite"', model.invites ? 's' : '') : ''));
    const tabs = tabsHtml('people', tab, ctx, mode, { everyone: model.people.length, codes: open.length || null, requests: reqs.length, 'requests:warn': reqs.length > 0 });
    if (tab === 'requests') return `${head}${tabs}${requests(model, ctx)}`;
    if (tab === 'codes') return `${head}${tabs}${codes(model, ctx)}`;
    if (tab === 'licences') return `${head}${tabs}${licences(model, ctx)}`;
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
      ${acc ? note(model.invites ? '<b>Email an invitation</b> or <b>Make a join code</b> sets up their programs and access first: they open the link or type the code, and they’re in. <b>Manage</b> changes anything later, in one place.' : '<b>Add a person</b> makes a one-time join code with their programs and access already set. They type it in Riyeser Central or at riyeser.com/link and they’re in, with nothing to approve. <b>Manage</b> changes anything later, in one place.')
        : note('Job roles are <b>labels for now</b>: they say what someone’s job is, and the programs don’t check them yet. What works today is <b>Owner</b>, <b>Admin</b> and <b>Staff</b>, and which branches a person is in. Who has two-step sign-in on, person by person, is ' + planned() + '.')}`;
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
        ${panel(`What ${d.name} does`, `<ol class="cc-steps"><li>Open the link${d.emailed ? ' in the email' : ''}.</li><li><b>Sign in</b> with ${esc(d.email)}, or make a free account with it and confirm the email.</li><li>Choose <b>Accept</b>. They’re in, with the programs and access you chose.</li></ol>
          <p class="cc-p">Then they sign in to <b>Riyeser Central</b> on their PC and see only the programs you chose. Their user is held for them until then, and freed if the invitation runs out or you cancel it.</p>`)}</div>
        <div class="cc-frow">${btn(`${ic('plus')} Add another person`, 'data-cc-act="person-add"', 's')}<span class="cc-grow"></span>${btn('Done', 'data-cc-act="add-close"')}</div>`; }
    if (f.done) { const d = f.done;
      return `${back}${headHtml(`${d.name}’s join code`, `Give this to ${esc(d.name)}. It works once, until ${esc(day(d.expires))}.`)}
        <div class="cc-g2"><section class="cc-panel"><h2 class="cc-pt"><span>Their code</span></h2>
          <p class="cc-joincode" data-cc-code>${esc(d.code)}</p>
          <div class="cc-frow">${btn('Copy', `data-cc-act="copy" data-text="${esc(d.code)}"`)}${btn('Print', `data-cc-act="code-print" data-code="${esc(d.code)}" data-name="${esc(d.name)}" data-expires="${esc(d.expires)}"`, 's')}</div>
          ${note('Give it to them in person, by text or on paper. Riyeser never asks for a password with a code.', 'shield')}</section>
        ${panel(`What ${d.name} does with it`, `<ol class="cc-steps"><li><b>Open Riyeser Central</b> on their PC (free from riyeser.com), or go to <b>riyeser.com/link</b> on a phone.</li>
          <li><b>Sign in</b>, or make a free account with their own email.</li><li>Choose <b>Join</b> (“Join an existing company” in Riyeser Central) and type the code.</li></ol>
          <p class="cc-p">They’re in straight away, with the programs and access you chose. There’s nothing to approve. You’ll see them under <b>Everyone</b>, and the code under <b>Join codes</b> shows who used it.</p>`)}</div>
        <div class="cc-frow">${btn(`${ic('plus')} Add another person`, 'data-cc-act="person-add"', 's')}<span class="cc-grow"></span>${btn('Done', 'data-cc-act="add-close"')}</div>`; }
    const v = f.typed || {};
    return `${back}${headHtml('Add a person', model.seats ? 'Set up what they can open and do. Riyeser emails them an invitation, or makes a one-time join code.' : 'Set up what they can open and do. Riyeser makes a one-time join code for them.')}
      <form class="cc-panel cc-form" data-cc-form="add" novalidate>
        <div class="cc-g2 tight"><label class="cc-f"><span>Their full name <small>(as everyone will see it)</small></span><input name="name" maxlength="60" autocomplete="off" value="${esc(v.name || '')}" placeholder="For example Ana Kioa"></label>
          <label class="cc-f"><span>Job role</span><select name="job">${JOBS.map(([k, l]) => `<option value="${k}"${k === (v.job || 'staff') ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
        ${model.seats ? `<fieldset class="cc-fs"><legend>How they get in</legend>
          <label class="cc-check sm"><input type="radio" name="how" value="email"${v.how === 'code' ? '' : ' checked'}><span><b>Email them an invitation</b><small>They open the link, sign in with that email, and they’re in.</small></span></label>
          <label class="cc-check sm"><input type="radio" name="how" value="code"${v.how === 'code' ? ' checked' : ''}><span><b>Make a join code to give them</b><small>For someone without email: print it or read it out.</small></span></label>
          <label class="cc-f" data-cc-email${v.how === 'code' ? ' style="display:none"' : ''}><span>Their email</span><input name="email" type="email" maxlength="254" autocomplete="off" inputmode="email" value="${esc(v.email || '')}" placeholder="ana@example.com"></label></fieldset>
          ${seatWarn(model, ctx)}` : ''}
        <label class="cc-check"><input type="checkbox" name="admin"${ctx.owner ? '' : ' disabled'}><span><b>Admin</b><small>Can open the Control centre and change people, branches${COMMS_ON ? ', PCs and phones' : ' and PCs'}. Never billing. ${ctx.owner ? 'For your IT person.' : 'Only the owner can make someone an admin.'}</small></span></label>
        ${(model.branches || []).length ? `<fieldset class="cc-fs"><legend>Branches</legend>${model.branches.map((b) => `<label class="cc-check sm"><input type="checkbox" name="br" value="${esc(b.id)}"><span>${esc(b.name)}</span></label>`).join('')}</fieldset>` : ''}
        ${accessFields(null, v.job || 'staff')}
        <label class="cc-f cc-ext"><span>Phone extension <small>(optional: only if they use the office phones)</small></span><input name="ext" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="For example 105"></label>
        ${note('No username or password to make here: when they use the code, they sign in with their own email and choose their own password. Nobody else ever sees it.', 'lock')}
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
        <td class="cc-r">${c.email && !c.usedAt && !c.cancelled ? btn('Resend', `data-cc-act="inv-resend" data-id="${esc(c.id)}" data-name="${esc(c.name)}"`, 's') + btn('New link', `data-cc-act="inv-link" data-id="${esc(c.id)}" data-name="${esc(c.name)}"`, 's') : ''}${c.open ? (c.email ? '' : btn('Copy', `data-cc-act="copy" data-text="${esc(c.code)}"`, 's')) + btn('Cancel', `data-cc-act="code-cancel" data-id="${esc(c.id)}" data-name="${esc(c.name)}" data-kind="${c.email ? 'invitation' : 'code'}"`, 's danger') : ''}</td></tr>`).join('')}
      </tbody></table></div>
      ${note('Each invitation or code works once, for 7 days. An email invitation only works for the email it was sent to, after they confirm it. <b>Resend</b> or <b>New link</b> makes a fresh link and the old one stops working. <b>Cancel</b> stops it straight away and frees its user.')}`;
  }
  function person(p, model, ctx, mode) {
    const owner = p.role === 'owner'; const me = p.id === (model.me || {}).id; const mine = (model.branches || []).filter((b) => (b.people || []).includes(p.id)).map((b) => b.id);
    const canRemove = !owner && !me && (p.role !== 'admin' || ctx.owner); const a = model.access ? model.access[p.id] || { programs: null, levels: null } : null;
    const canAccess = a && !owner && (p.role !== 'admin' || ctx.owner);
    const joined = a && a.joinedWith ? ` · joined with code ${esc(a.joinedWith)}` : p.joined ? ` · joined ${esc(day(p.joined))}` : '';
    return `<button type="button" class="cc-crumb" data-cc-person="">${ic('back')} People</button>
      ${headHtml(p.name, `${esc(owner ? 'Owner' : jobName(p.job))}${p.role === 'admin' ? ' · Admin' : ''}${p.ext ? ` · extension ${esc(p.ext)}` : ''}${joined}`)}
      <div class="cc-g2">
        <form class="cc-panel cc-form" data-cc-form="person" data-id="${esc(p.id)}"><h2 class="cc-pt"><span>Job and access</span></h2>
          ${owner ? '<p class="cc-p">The owner can do everything, and can’t be made an admin or staff here.</p>' : `<label class="cc-f"><span>Job role</span><select name="job">${JOBS.map(([k, l]) => `<option value="${k}"${k === p.job ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="cc-check"><input type="checkbox" name="admin"${p.role === 'admin' ? ' checked' : ''}${ctx.owner ? '' : ' disabled'}><span><b>Admin</b><small>Can open the Control centre and change people, branches${COMMS_ON ? ', PCs and phones' : ' and PCs'}. Never billing. ${ctx.owner ? 'For the owner’s IT person.' : 'Only the owner can change this.'}</small></span></label>`}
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
      <ol class="cc-steps"><li>Someone types your <b>Company ID</b>${code ? ` (<code class="cc-mono">${esc(code)}</code>)` : ''} or a branch code in <b>Riyeser Central → Join an existing company</b>, or at <b>riyeser.com/link</b>.</li>
        <li>Their request shows here, with their name, email and note. Nothing is given to them yet.</li>
        <li>You choose their job and branch, then <b>Approve</b> or <b>Decline</b>. After approving, set their programs and access under <b>Everyone → Manage</b>.</li></ol>
      ${model.invites ? `<p class="cc-p">Quicker: <b>Add a person</b> makes a one-time code with their programs and access already set, so there’s nothing to approve.</p><div class="cc-frow">${btn(`${ic('plus')} Add a person`, 'data-cc-act="person-add"', 's')}${code ? btn('Copy Company ID', 'data-cc-act="invite"', 's') : ''}</div>` : ''}</section>`;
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
      return `${head}${tabs}<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Program</th><th>On this PC</th><th>Newest</th><th>Status</th></tr></thead><tbody>
        ${pc.programs.map((p) => `<tr><td><span class="cc-cell">${chip(p.id)}<b>${esc(p.name)}</b></span></td><td>${esc(p.version || '—')}</td><td>${esc(p.latest || '—')}</td><td>${p.update ? pill('Update ready', 'warn') : p.latest ? pill('Up to date', 'ok') : pill('Installed')}</td></tr>`).join('') || `<tr><td colspan="4">${empty('No programs on this PC yet')}</td></tr>`}</tbody></table></div>
        <div class="cc-frow">${btn('Add a program', 'data-view="apps"', 's')}${go('Updates for this PC', 'devices', 'updates')}</div>
        ${note('To uninstall or repair a program, use its ⋯ menu on the home screen. Installing a program on other PCs from here is ' + planned() + '.')}`; }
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

  // ---------------------------------------------------------------- Communications (read-only in this phase)
  const extStatus = (e) => (e.type === 'group' ? pill(`Ring group · ${plural(e.members || 0, 'person', 'people')}`) : e.dnd ? pill('Do not disturb', 'warn') : e.registered ? pill('Online', 'ok') : pill('Not connected'));
  // The office phones on this PC (Central only; the owner's Phase 2): Central runs the phone engine Link Office had
  const quick = () => [['Add a desk phone', 'phones'], ['Check connections', 'check'], ['Set up another site', 'sites']].map(([l, t]) => btn(l, `data-cc-go="communications:${t}"`, 's')).join('');
  function phonesHere(ctx) {
    const p = ctx.phones; if (ctx.host !== 'central' || !p) return '';
    if (p.running) {
      const tone = p.state === 'running' ? 'ok' : 'warn';
      const st = p.state === 'waiting-licence' ? pill('Waiting for Riyeser Link Chat', 'warn') : p.state === 'running' ? pill('Running', 'ok') : pill(p.state === 'error' ? 'Problem: open phone settings' : 'Starting', 'warn');
      return panel('Office phones on this PC', `<div class="cc-li"><i class="cc-dot is-${tone}"></i><div class="cc-t"><b>Riyeser Central runs the office phones on ${esc(p.pc)}</b>
          <small>${plural(p.phones || 0, 'desk phone')} connected${p.onCalls ? ` · ${p.onCalls} on calls` : ''}${p.found ? ` · ${plural(p.found, 'new phone')} waiting to be given to someone` : ''}</small></div>${st}</div>
        ${p.state === 'waiting-licence' ? '<p class="cc-p">The phones work while Riyeser Link Chat is on, in its free trial or paid. Start or renew it under Billing; nothing is lost meanwhile.</p>' : ''}
        <div class="cc-frow">${btn('Phone settings', 'data-cc-go="communications:phonesettings"')}${quick()}${p.linkOffice ? btn('Uninstall Riyeser Link Office', 'data-cc-act="phones-uninstall-lo"', 's') : ''}<span class="cc-grow"></span>${btn('Stop running the phones here', 'data-cc-act="phones-off"', 's')}</div>
        ${p.linkOffice ? '<p class="cc-p cc-meta">Riyeser Link Office isn’t needed on this PC any more: everything it had is in Riyeser Central.</p>' : ''}`, { id: 'cc-phones' });
    }
    return panel('Office phones on this PC', `<p class="cc-p">One always-on PC in the office runs the desk phones: people, extensions, desk phones and ring groups. Riyeser Central does it${p.linkOffice ? ', taking over from Riyeser Link Office with everything already set up' : ''}.</p>
      <p class="cc-p cc-meta">Works while Riyeser Link Chat is on: in its free trial or paid. Calls stay inside your business.</p>
      <div class="cc-frow">${btn('Run the office phones on this PC', 'data-cc-act="phones-on"')}${quick()}</div>`, { id: 'cc-phones' });
  }
  function communications(model, ctx, state) {
    const mode = modeOf(model, ctx); const c = model.comms;
    const here = ctx.host === 'central' && ctx.phones && ctx.phones.running;
    const head = headHtml('Communications', here ? 'Your phone system in one place: Riyeser Link Chat and the office phones' : 'Your phone system in one place: Riyeser Link Chat and Riyeser Link Office', here ? '' : pill('Read-only for now'));
    // Riyeser Central draws the office phones' own screens itself (cc-phones.js): every setting, on this page
    if (ctx.host === 'central' && ctx.phonesUi) {
      if (state.tab === 'add') state.tab = 'phones';   // Add phone is part of Desk phones now
      if (state.tab === 'phonesettings') state.tab = 'system';
      const t = state.tab || 'overview'; const own = ctx.phonesUi.render(t, model, ctx, state);
      if (own != null) return head + tabsHtml('communications', t, ctx, mode, commsCounts(c, ctx)) + own;
    }
    // Central's own tabs work without the internet: they ask the phone system on this PC
    const local = ctx.host === 'central' && ['add', 'check', 'sites'].includes(state.tab) ? state.tab : '';
    if (local) {
      const tabsL = tabsHtml('communications', local, ctx, mode, commsCounts(c, ctx));
      return head + tabsL + (local === 'add' ? commsAdd(model, ctx) : local === 'check' ? commsCheck(model, ctx) : commsSites(model, ctx));
    }
    if (!c) return head + phonesHere(ctx) + offlineCard('Communications', ctx);
    const tab = ['extensions', 'phones', 'groups', 'calls'].includes(state.tab) ? state.tab : 'overview';
    const exts = c.extensions || []; const phones = (c.phones || []).filter((p) => p.assigned); const online = phones.filter((p) => p.registered).length;
    const tabs = tabsHtml('communications', tab, ctx, mode, commsCounts(c, ctx));
    const where = `${note(here ? 'Make changes on these tabs: Extensions, Desk phones, Add phone, Ring groups, Sites & relay and Phone settings.' : `${ctx.host === 'central' ? 'Ring groups and Sites &amp; relay change here. Phones and extensions change on the PC that runs the office phones, in this same place, or run them on this PC.' : `Changes are still made in <b>Riyeser Link Office</b> on the office PC, or in <b>Riyeser Link Chat → Desk phones</b> and <b>Ring groups</b>. Making them from here is ${planned()}.`}`)}
      <div class="cc-frow">${ctx.host === 'central' ? '' : btn('Desk phones', 'data-cc-act="tool" data-tool="phones"', 's') + btn('Ring groups', 'data-cc-act="tool" data-tool="rings"', 's')}</div>`;
    if (!c.offices || !c.offices.length) {
      return `${head}${tabs}${phonesHere(ctx)}<div class="cc-panel">${empty('Riyeser Link Office isn’t set up yet', 'It runs on one always-on PC in your office and looks after the desk phones. Once it is running, its extensions, phones and ring groups show here.')}</div>
        ${(c.groups || []).length && tab !== 'overview' ? '' : ''}${ringGroups(c)}${where}`;
    }
    const extTable = (list) => `<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Extension</th><th>Number</th><th class="cc-hide-s">Phones</th><th>Status</th></tr></thead><tbody>
      ${list.map((e) => `<tr><td><b>${esc(e.name || '—')}</b></td><td>${esc(e.extension)}</td><td class="cc-hide-s">${e.type === 'group' ? '—' : esc([e.desk_phones ? plural(e.desk_phones, 'desk phone') : '', e.app_users ? 'Riyeser Link Chat app' : ''].filter(Boolean).join(' · ') || 'None yet')}</td><td>${extStatus(e)}</td></tr>`).join('') || `<tr><td colspan="4">${empty('No extensions yet')}</td></tr>`}</tbody></table></div>`;
    if (tab === 'extensions') return `${head}${tabs}${extTable(exts)}${where}`;
    if (tab === 'phones') return `${head}${tabs}<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Desk phone</th><th>Extension</th><th class="cc-hide-s">Where</th><th>Status</th></tr></thead><tbody>
      ${phones.map((p) => `<tr><td><b>${esc(p.name || [p.vendor, p.model].filter(Boolean).join(' ') || 'Desk phone')}</b><small class="cc-sub">${esc([p.vendor, p.model].filter(Boolean).join(' '))}</small></td><td>${esc(p.extension || '—')}</td><td class="cc-hide-s">${esc(p.location || '—')}</td><td>${p.registered ? pill('Online', 'ok') : pill(p.last_registered ? `Offline since ${ago(p.last_registered, ctx.now).toLowerCase()}` : 'Not connected yet', 'warn')}</td></tr>`).join('') || `<tr><td colspan="4">${empty('No desk phones yet')}</td></tr>`}</tbody></table></div>
      ${(c.phones || []).some((p) => !p.assigned && !p.ignored) ? `<p class="cc-p cc-meta">${plural((c.phones || []).filter((p) => !p.assigned && !p.ignored).length, 'new phone is', 'new phones are')} waiting to be given to someone.</p>` : ''}${where}`;
    if (tab === 'groups') return `${head}${tabs}${ringGroups(c, true)}${where}`;
    if (tab === 'calls') return `${head}${tabs}${c.calls && c.calls.length ? `<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>When</th><th>From</th><th>To</th><th>Result</th></tr></thead><tbody>
      ${c.calls.slice(0, 50).map((x) => `<tr><td>${esc(ago(x.at, ctx.now))}</td><td>${esc(x.from || '—')}</td><td>${esc(x.to || '—')}</td><td>${x.missed ? pill('Missed', 'warn') : pill(x.secs ? `${Math.max(1, Math.round(x.secs / 60))} min` : 'Answered', 'ok')}</td></tr>`).join('')}</tbody></table></div><p class="cc-p cc-meta">${esc(c.callsNote || '')}</p>`
      : `<div class="cc-panel">${empty('Call history stays on the office PC', 'Riyeser Link Office keeps the last 90 days of calls on the PC it runs on. Open Riyeser Link Office there and choose Recent calls.')}</div>`}
      ${note(`A business-wide call history and the calls chart are ${planned()}.`)}${where}`;
    const off = c.offices[0]; const relay = c.relay;
    return `${head}${tabs}${phonesHere(ctx)}
      <div class="cc-stats">${stat('phone', exts.length, 'Extensions', plural(exts.filter((e) => e.type === 'group').length, 'ring group'))}${stat('pc', `${online} of ${phones.length}`, 'Desk phones online', phones.length - online ? `${phones.length - online} offline` : 'all on', phones.length - online ? 'warn' : 'ok')}
        ${stat('users', (c.groups || []).length, 'Ring groups', (c.groups || []).some((g) => g.needs_review) ? 'some to check' : 'all set')}${stat('pulse', exts.filter((e) => e.dnd).length, 'Do not disturb', 'now')}</div>
      <div class="cc-g2">
        ${panel('Riyeser phone service', `${c.offices.map((o) => `<div class="cc-li"><i class="cc-dot ${o.fresh ? 'is-ok' : 'is-warn'}"></i><div class="cc-t"><b>Running on ${esc(o.pc_name || 'the office PC')}</b><small>Riyeser Link Office ${esc(o.version || '')} · last seen ${esc(ago(o.last_seen, ctx.now).toLowerCase())}</small></div>${o.fresh ? pill('Healthy', 'ok') : pill('Not seen lately', 'warn')}</div>`).join('')}
          <div class="cc-li"><i class="cc-dot ${relay && relay.enabled ? 'is-ok' : ''}"></i><div class="cc-t"><b>Calls between sites (Riyeser relay)</b><small>${relay ? (relay.enabled ? `On · ${plural(relay.sites || 0, 'site')} joined` : 'Off: calls stay inside each office') : 'Not set up'}</small></div>${relay && relay.enabled ? pill('Connected', 'ok') : pill('Off')}</div>
          <div class="cc-li"><i class="cc-dot"></i><div class="cc-t"><b>Standby phone server</b><small>A second PC that takes over if ${esc(off.pc_name || 'the office PC')} stops.</small></div>${planned()}</div>
          <p class="cc-p cc-meta">One always-on PC on site carries the calls${here ? ': this one, in Riyeser Central' : '. Riyeser Central can run them: see Office phones on this PC'}.</p>`)}
        ${panel(here ? 'Not in the office phones yet' : 'Not in Riyeser Link Office yet', [...(mode === 'full' ? ['Queues with waiting'] : []), 'Phone numbers and outside lines', 'Voicemail', 'Active calls, live'].map((t) => `<div class="cc-li"><div class="cc-t"><b>${t}</b></div>${planned()}</div>`).join('') + (here ? '<p class="cc-p cc-meta">The office phones are for calls inside your business. They can’t call outside numbers or emergency services.</p>' : '<p class="cc-p cc-meta">Riyeser Link Office is for calls inside your business. It can’t call outside numbers or emergency services.</p>'))}
      </div>
      ${extTable(exts.slice(0, 6))}${exts.length > 6 ? `<p class="cc-p cc-meta">${go(`See all ${exts.length} extensions`, 'communications', 'extensions')}</p>` : ''}${where}`;
  }
  const STRATEGY = { all: 'Rings everyone', order: 'Rings in order', rotate: 'Rotates' };
  function ringGroups(c, always = false) {
    const g = c.groups || []; if (!g.length && !always) return '';
    return `<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Ring group</th><th>Number</th><th class="cc-hide-s">How it rings</th><th>Who answers</th></tr></thead><tbody>
      ${g.map((x) => `<tr><td><b>${esc(x.name)}</b>${x.needs_review ? ` ${pill('Check who answers', 'warn')}` : ''}</td><td>${esc(x.extension || '—')}</td><td class="cc-hide-s">${esc(STRATEGY[x.strategy] || x.strategy || '—')}</td><td>${esc((x.members || []).map((m) => m.name).filter(Boolean).join(', ') || 'Nobody chosen')}</td></tr>`).join('') || `<tr><td colspan="4">${empty('No ring groups yet')}</td></tr>`}</tbody></table></div>`;
  }

  // ---------------------------------------------------------------- Communications: Central's own tabs
  // Add phone, Connection check and Sites & relay. They read the phone system Central runs on this PC (ctx.phoneSys is
  // link:status; ctx.relayChecks is link:relay-checks) and act through the same functions as the Office phones window,
  // so what they show and change is real. On a PC that doesn't run the phones they say where to go instead.
  const kvRow = (k, v) => `<div class="cc-kv"><span>${esc(k)}</span><b>${esc(v == null || v === '' ? '—' : v)}</b></div>`;
  const TONE = { ok: 'ok', warn: 'warn', fail: 'bad', bad: 'bad', todo: '' };
  const checkLine = (title, tone, text, act = '', word = '') => `<div class="cc-li"><i class="cc-dot ${tn(tone)}"></i><div class="cc-t"><b>${esc(title)}</b><small>${esc(text)}</small></div>${act}${word === false ? '' : pill(word || (tone === 'ok' ? 'OK' : tone === 'bad' ? 'Fix this' : tone === 'warn' ? 'Check' : 'Not checked'), tone)}</div>`;
  const phoneLabel = (x) => [x.vendorName, x.model].filter(Boolean).join(' ') || 'Desk phone';
  /** The phone system on this PC, step by step: [{ title, tone, text, act }]. */
  function phoneChecks(sys) {
    const out = [];
    const lic = sys.state === 'waiting-licence';
    out.push({ title: 'Phone system on this PC', tone: sys.state === 'running' ? 'ok' : sys.state === 'error' ? 'bad' : 'warn',
      text: sys.state === 'running' ? `Running. Phones reach it at ${sys.host || 'this PC'}.` : lic ? 'Waiting for Riyeser Link Chat: start or renew it under Billing. Nothing is lost meanwhile.'
        : sys.state === 'error' ? (sys.error || 'It stopped with a problem.') + ' Open Office phones for the details.' : 'Starting…' });
    out.push({ title: 'Internet', tone: sys.offline ? 'warn' : 'ok', text: sys.offline ? 'No internet. Phones in this office still call each other; other sites and the phones page on riyeser.com can’t.' : 'Connected.' });
    out.push({ title: 'This PC’s address', tone: sys.addressStable === false ? 'warn' : 'ok',
      text: sys.addressStable === false ? `The router keeps changing this PC’s address (now ${sys.host || 'unknown'}). Reserve it in the router so the phones keep finding this PC.` : `Steady at ${sys.host || 'this PC'}.`,
      act: sys.addressStable === false ? btn('Fix in Office phones', 'data-cc-act="phones-open"', 'sm s') : '' });
    if (sys.firewall != null) out.push({ title: 'Windows Firewall', tone: sys.firewall === true ? 'ok' : 'warn',
      text: sys.firewall === true ? 'The phones are allowed in.' : sys.firewall === 'outdated' ? 'The firewall rule is out of date: phones may not find this PC by themselves.' : 'Windows Firewall may block the phones.',
      act: sys.firewall === true ? '' : btn('Allow the phones', 'data-cc-act="phones-firewall"', 'sm') });
    if (sys.sleepNote) out.push({ title: 'Sleep', tone: 'warn', text: 'Windows may put this PC to sleep, which stops the phones. Set sleep to “Never” when plugged in (Settings › System › Power).' });
    return out;
  }
  /** Tab counts for Communications: the online lists, plus new phones and problems from this PC. */
  function commsCounts(c, ctx) {
    // only what needs you, in amber: new desk phones waiting, things to fix (plain totals were noise)
    const out = {};
    const sys = ctx.host === 'central' && ctx.phones && ctx.phones.running ? ctx.phoneSys : null;
    if (sys) {
      const found = (sys.found || []).length; if (found) Object.assign(out, { phones: `${found} new`, 'phones:warn': true });
      const bad = phoneChecks(sys).filter((x) => x.tone !== 'ok').length + (sys.phones || []).filter((p) => p.ext && !p.registered).length;
      if (bad) Object.assign(out, { check: bad, 'check:warn': true });
    }
    if (c && (c.groups || []).some((g) => g.needs_review)) Object.assign(out, { groups: 'check', 'groups:warn': true });
    return out;
  }
  /** On a PC that doesn't run the office phones: where they do run, and the offer to run them here. */
  function notHere(model, ctx, what) {
    const offices = (model.comms && model.comms.offices) || []; const o = offices[0];
    const where = o ? `The office phones run on <b>${esc(o.pc_name || 'the office PC')}</b>${o.fresh ? '' : ` (last seen ${esc(ago(o.last_seen, ctx.now).toLowerCase())})`}. ${esc(what)} in Riyeser Central on that PC: Control centre › Communications.`
      : `${esc(what)} on the PC that runs the office phones. No PC runs them yet.`;
    return `<div class="cc-panel"><p class="cc-p">${where}</p></div>${phonesHere(ctx)}`;
  }

  function commsAdd(model, ctx) {
    const sys = ctx.phones && ctx.phones.running ? ctx.phoneSys : null;
    if (!sys) return notHere(model, ctx, 'New desk phones are added');
    const people = (sys.people || []).filter((p) => p.ext);
    const opts = (sel = '') => people.map((p) => `<option value="${esc(p.ext)}"${String(p.ext) === String(sel) ? ' selected' : ''}>${esc(p.ext)} · ${esc(p.name || 'No name')}</option>`).join('');
    const found = sys.found || [];
    const list = found.length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>New phone</th><th class="cc-hide-s">Address</th><th>Rings extension</th><th><span class="cc-sr">Actions</span></th></tr></thead><tbody>
      ${found.map((f) => `<tr><td><b>${esc(phoneLabel(f))}</b><small class="cc-sub">${esc(f.macText || f.mac)}</small></td><td class="cc-hide-s">${esc(f.ip || '—')}</td>
        <td>${people.length ? `<select data-cc-ext aria-label="Extension for the phone ${esc(f.macText || f.mac)}">${opts()}</select>` : '<span class="cc-meta">Add a person first</span>'}</td>
        <td class="cc-r">${people.length ? btn('Give', `data-cc-act="phone-assign" data-mac="${esc(f.mac)}" data-vendor="${esc(f.vendor || '')}"`, 'sm') : ''} ${btn('Not ours', `data-cc-act="phone-ignore" data-mac="${esc(f.mac)}"`, 'sm s')}</td></tr>`).join('')}</tbody></table></div>`
      : empty('No new phones right now', 'Plug a Yealink, Grandstream, Snom or Polycom phone into the office network and turn it on. It shows here within a minute.');
    const m = ctx.phoneManual;
    return `${panel('Found on your network', `${list}${found.length ? '<p class="cc-p cc-meta">Choose whose extension each phone rings, then Give. The phone sets itself up within a minute.</p>' : ''}
        ${people.length ? '' : '<p class="cc-p cc-meta">No one has an extension yet. Add people in Office phones, or they come from Riyeser Link Chat.</p>'}`,
        { right: btn('Look again', 'data-cc-act="phones-recheck"', 'sm s') })}
      <div class="cc-g2">
        ${panel('Set up a phone by hand', `<p class="cc-p">If a phone doesn’t set itself up, type these into the phone’s own page (its Account or SIP settings).</p>
          ${people.length ? `<div class="cc-frow"><label class="cc-f">Extension<select data-cc-ext>${opts(m && m.username)}</select></label>${btn('Show the settings', 'data-cc-act="phone-manual"', 's')}</div>` : ''}
          ${m ? `${kvRow('Server', m.server || m.address)}${kvRow('Port', m.port)}${kvRow('User name', m.username)}${kvRow('Password', 'Hidden')}
            <div class="cc-frow">${btn('Copy password', 'data-cc-act="phone-copy"', 'sm s')}</div>` : ''}`)}
        ${panel('Lots of phones?', `<p class="cc-p">Office phones can add several at once from a list (CSV), name them and say where each one is.</p>
          <div class="cc-frow">${btn('Open Office phones', 'data-cc-act="phones-open"', 's')}</div>`)}
      </div>
      ${note('Office phones call extensions, ring groups and other sites only. They can’t call outside numbers or emergency services: keep a normal or mobile line for those.')}`;
  }

  function commsCheck(model, ctx) {
    const sys = ctx.phones && ctx.phones.running ? ctx.phoneSys : null;
    if (!sys) {
      const c = model.comms; const o = c && (c.offices || [])[0]; const ph = c ? (c.phones || []).filter((p) => p.assigned) : [];
      if (!o) return notHere(model, ctx, 'Connections are checked');
      return `${panel('From Riyeser online', `${checkLine(`Phone system on ${o.pc_name || 'the office PC'}`, o.fresh ? 'ok' : 'warn', o.fresh ? 'Seen in the last few minutes.' : `Not seen since ${ago(o.last_seen, ctx.now).toLowerCase()}. Check that PC is on and Riyeser Central (or Link Office) is running.`)}
          ${ph.map((p) => checkLine(p.name || phoneLabel(p), p.registered ? 'ok' : 'warn', p.registered ? `Extension ${p.extension || '—'} · connected` : `Extension ${p.extension || '—'} · not connected`)).join('')}`)}
        ${notHere(model, ctx, 'The full check runs')}`;
    }
    const rows = phoneChecks(sys); const phones = (sys.phones || []);
    return `${panel('Phone system', rows.map((r) => checkLine(r.title, r.tone, r.text, r.act || '')).join(''), { right: btn(`${ic('refresh')} Check again`, 'data-cc-act="phones-recheck"', 'sm s') })}
      <div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Desk phone</th><th>Extension</th><th class="cc-hide-s">Address</th><th>Status</th><th><span class="cc-sr">Actions</span></th></tr></thead><tbody>
        ${phones.map((x) => `<tr><td><b>${esc(x.label || x.name || phoneLabel(x))}</b><small class="cc-sub">${esc(phoneLabel(x))}${x.firmware ? ` · ${esc(x.firmware)}` : ''}</small></td><td>${esc(x.ext || '—')}</td><td class="cc-hide-s">${esc(x.ip || '—')}</td>
          <td>${x.registered ? pill('Connected', 'ok') : pill(x.state === 'waiting for the phone to ask for its settings' ? 'Waiting for the phone' : x.lastRegistered ? `Offline since ${ago(x.lastRegistered, ctx.now).toLowerCase()}` : 'Not connected', 'warn')}</td>
          <td class="cc-r">${x.registered ? btn('Ring it', `data-cc-act="phone-find" data-mac="${esc(x.mac)}"`, 'sm s') : ''} ${btn('Restart', `data-cc-act="phone-restart" data-mac="${esc(x.mac)}" data-name="${esc(x.label || x.name || phoneLabel(x))}"`, 'sm s')}</td></tr>`).join('')
          || `<tr><td colspan="5">${empty('No desk phones yet', 'Add one under Add phone, then check it here.')}</td></tr>`}</tbody></table></div>
      ${note('<b>Ring it</b> rings the phone for 5 seconds, so you can find it and hear it works. A phone that won’t connect: check its cable and power, then Restart.')}`;
  }

  const FIXES = ['testcall', 'retryupnp', 'reregister', 'checkoutside', 'keepawake'];
  function commsSites(model, ctx) {
    const c = model.comms; const relay = c && c.relay; const offices = (c && c.offices) || [];
    const sys = ctx.phones && ctx.phones.running ? ctx.phoneSys : null; const rc = sys ? ctx.relayChecks : null;
    const sitesTbl = offices.length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Site PC</th><th>Version</th><th>Last seen</th></tr></thead><tbody>${offices.map((o) => `<tr><td><b>${esc(o.pc_name || '—')}</b></td><td>${esc(o.version || '—')}</td><td>${esc(ago(o.last_seen, ctx.now))}</td></tr>`).join('')}</tbody></table></div>` : '';
    const state = panel('Calls between sites (Riyeser relay)', `${checkLine('The relay', relay && relay.enabled ? 'ok' : '', relay ? (relay.enabled ? `On · ${plural(relay.sites || 0, 'site')} joined` : 'Off: calls stay inside each office') : c ? 'Not set up for this business' : 'Needs an internet connection to read', '', relay && relay.enabled ? 'On' : relay ? 'Off' : 'Unknown')}
      ${sys && sys.relay ? checkLine('This site', sys.relay.connected ? 'ok' : sys.relay.idle || ['local', 'off'].includes(sys.relay.state) ? '' : 'warn', sys.relay.connected ? `Connected${sys.siteName ? ` as ${sys.siteName}` : ''}` : sys.relay.detail || 'Not connected', '', sys.relay.connected ? 'Connected' : sys.relay.idle || ['local', 'off'].includes(sys.relay.state) ? 'Not used' : 'Not connected') : ''}
      ${sitesTbl}
      <div class="cc-frow">${btn('Branches and join codes', 'data-web="phones"', 's')}${sys ? btn('Open Office phones', 'data-cc-act="phones-open"', 's') : ''}</div>`);
    if (!sys) return `${state}${notHere(model, ctx, 'The relay checklist runs')}`;
    let list;
    if (!rc) list = `<p class="cc-p cc-meta" role="status">Checking…</p>`;
    else if (rc.unused) list = empty('Not used yet', 'Each office keeps its own calls. To join a branch or a phone at home, turn the relay on and make a branch join code in Riyeser Link Chat.');
    else list = (rc.steps || []).filter((x) => !x.muted).map((x) => {
      const fix = x.fix && x.s !== 'ok' ? (FIXES.includes(x.fix.act) ? btn(esc(x.fix.label), `data-cc-act="relay-fix" data-fix="${esc(x.fix.act)}"`, 'sm') : btn('Open Office phones', 'data-cc-act="phones-open"', 'sm s')) : '';
      return checkLine(x.title || x.k, TONE[x.s] != null ? TONE[x.s] : '', x.t || '', fix) + (x.how && x.s !== 'ok' ? `<ol class="cc-p cc-meta">${x.how.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>` : '');
    }).join('');
    const sum = rc && !rc.unused && rc.summary ? pill(rc.summary.text, rc.summary.cls === 'ok' ? 'ok' : ['info', 'off'].includes(rc.summary.cls) ? '' : 'warn') : '';
    return `${state}${panel('Connection checklist', list, { right: `${sum} ${btn(`${ic('refresh')} Check again`, 'data-cc-act="relay-recheck"', 'sm s')}` })}
      ${note(`Branches and branch join codes are made in Riyeser Link Chat. A standby phone server is ${planned()}.`)}`;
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
  function security(model, ctx, state) {
    const mode = modeOf(model, ctx); const tab = state.tab === 'audit' ? 'audit' : 'overview';
    const head = headHtml('Security', 'Who can run the business’s systems, and a record of every change that nobody can alter', ctx.locked === false ? '' : btn(`${ic('lock')} Lock now`, 'data-cc-act="lock"', 's'));
    const tabs = tabsHtml('security', tab, ctx, mode);
    const names = Object.fromEntries((model.people || []).map((p) => [p.id, p.name]));
    const rows = (list) => list.map((h) => { const l = auditLine(h, names); return `<tr><td>${esc(ago(h.at, ctx.now))}</td><td><b>${esc(l.who)}</b><small class="cc-sub">${esc(l.what)}${l.about ? ` · ${esc(l.about)}` : ''}${l.changed ? ` (${esc(l.changed)})` : ''}</small></td><td>${pill('Recorded', 'ok')}</td></tr>`; }).join('');
    const table = (list) => `<table class="cc-tbl cc-audit"><thead><tr><th>When</th><th>Who and what</th><th>Outcome</th></tr></thead><tbody>${rows(list) || `<tr><td colspan="3">${empty('Nothing yet')}</td></tr>`}</tbody></table>`;
    if (tab === 'audit') return `${head}${tabs}${model.audit ? `<div class="cc-panel cc-tblwrap">${table(model.audit)}</div><p class="cc-p cc-meta">The newest ${model.audit.length} changes. The record is written by Riyeser’s database itself: nobody can edit or delete it. Passwords and private content are never recorded. Refused attempts, old and new values for every change, and export are ${planned()}.</p>` : offlineCard('The audit log', ctx)}`;
    const ppl = model.people; const admins = ppl ? ppl.filter((p) => p.role !== 'member') : null;
    return `${head}${tabs}
      <div class="cc-stats">${stat('users', admins ? admins.length : '—', 'Owner and admins', admins ? `1 owner, ${plural(admins.length - 1, 'admin')}` : 'needs a connection')}
        ${stat('shield', ctx.locked === false ? 'Off' : ctx.offlineLevel ? 'Offline' : 'On', 'Your two-step sign-in', ctx.locked === false ? 'this PC isn’t linked' : ctx.offlineLevel ? 'checked when you’re online' : 'checked to open this', ctx.locked === false || ctx.offlineLevel ? 'warn' : 'ok')}
        ${stat('lock', '15 min', 'Idle lock', 'locks by itself')}${stat('clock', model.audit ? model.audit.length : '—', 'Changes recorded', model.audit ? 'cannot be altered' : 'needs a connection', '', 'security:audit')}</div>
      <div class="cc-g2">
        ${panel('Sign-in rules', `<div class="cc-li"><span class="cc-ib is-ok">${ic('check')}</span><div class="cc-t"><b>The owner and admins must use two-step sign-in</b><small>Enforced today: the Control centre and every admin change need a code from an authenticator app, checked by Riyeser’s server.</small></div>${pill('On', 'ok')}</div>
          <div class="cc-li"><span class="cc-ib is-ok">${ic('check')}</span><div class="cc-t"><b>Only the owner can make or unmake an admin</b><small>And the owner can’t be demoted.</small></div>${pill('On', 'ok')}</div>
          <div class="cc-li"><span class="cc-ib">${ic('users')}</span><div class="cc-t"><b>Who has two-step sign-in on, person by person</b><small>Riyeser’s server doesn’t tell a business this yet.</small></div>${planned()}</div>
          <div class="cc-li"><span class="cc-ib">${ic('shield')}</span><div class="cc-t"><b>Everyone must use two-step sign-in</b><small>From a date you choose, with reminders first.</small></div>${planned()}</div>
          <div class="cc-frow">${ctx.host === 'central' ? btn('Two-step sign-in and password', 'data-web="people"', 's') : btn('Two-step sign-in and password', 'data-cc-act="tool" data-tool="security"', 's')}</div>`)}
        ${panel('Audit log', model.audit ? table(model.audit.slice(0, 6)) : empty('Needs a connection'), { sub: 'Cannot be edited or deleted', right: model.audit ? go('See all', 'security', 'audit') : '' })}
      </div>
      ${admins ? panel('Owner and admins', `<div class="cc-chips">${admins.map((p, i) => `<span class="cc-cell">${avatar(p.name, i)}<span><b>${esc(p.name)}</b><small>${esc(accessName(p))}</small></span></span>`).join('')}</div>`) : ''}`;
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
          ${sub ? `<div class="cc-price"><b>${money(sub.amount)}</b><span>a ${sub.billing === 'yearly' ? 'year' : 'month'}</span>${sub.next_charge_at ? `<small>Next payment <b>${esc(day(sub.next_charge_at))}</b> · PayPal</small>` : ''}</div><p class="cc-p cc-meta">${esc(orderWhat(sub))} · ${esc(sub.ref || '')}</p>` : Object.values(b.modules || {}).some((v) => v && v.status === 'active') ? '<p class="cc-p">Programs marked Paid are paid for. The others are free for 90 days from first use.</p>' : '<p class="cc-p">You aren’t paying for anything yet. Paid programs are free for 90 days from first use.</p>'}
          ${plan ? (plan.rows || []).map((r) => `<div class="cc-li"><div class="cc-t"><b>${esc(r.name)}</b>${r.seats ? `<small>${esc(r.seats)}</small>` : ''}</div>${pill(r.text, r.tone === 'ok' ? 'ok' : r.tone === 'bad' ? 'bad' : r.tone === 'warn' ? 'warn' : '')}</div>`).join('') : ''}
          <div class="cc-frow">${form ? '' : btn(`${ic('plus')} Add people`, 'data-cc-act="bill-add" data-mode="people"') + btn(`${ic('plus')} Add programs`, 'data-cc-act="bill-add" data-mode="programs"', 's')}${sub && b.manageUrl ? btn(`Manage in PayPal ${ic('ext')}`, 'data-cc-act="bill-manage"', 's') : ''}<span class="cc-grow"></span>${sub && ['active', 'payment_failed', 'suspended'].includes(sub.status) ? btn('Cancel plan', 'data-cc-act="bill-cancel"', 'danger') : ''}</div>
        </section>
        ${form ? billForm(model, ctx, form) : panel('Receipts', pays.length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Date</th><th>Receipt</th><th class="cc-r">Amount</th><th>Status</th></tr></thead><tbody>
          ${pays.slice(0, 12).map((p) => `<tr><td>${esc(day(p.at))}</td><td>${esc(p.ref || '—')}<small class="cc-sub">${esc((p.module_names || []).join(', '))}</small></td><td class="cc-r">${p.amount != null ? money(p.amount) : ''}</td><td>${p.practice ? pill('Test: not charged') : p.status === 'completed' ? pill('Paid', 'ok') : pill('Didn’t go through', 'bad')}</td></tr>`).join('')}</tbody></table></div>` : empty('No payments yet'))
          + (invoices.length ? panel('Bank transfer invoices', `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Invoice</th><th>For</th><th class="cc-r">Amount</th><th>Status</th></tr></thead><tbody>${invoices.map((o) => `<tr><td><b>${esc(o.ref)}</b></td><td>${esc(orderWhat(o))}</td><td class="cc-r">${money(o.total)}</td><td>${o.status === 'paid' ? pill('Paid', 'ok') : o.status === 'void' ? pill('Cancelled') : pill(`Due ${day(o.due_date)}`, 'warn')}</td></tr>`).join('')}</tbody></table></div>`) : '')}
      </div>
      ${note(`You choose everything here. <b>Only the PayPal approval opens your browser</b>${ctx.host === 'central' ? ', then you come back to Riyeser Central' : ''}. Programs keep working offline between payments. Printing a receipt, bank transfer and refunds are on your Riyeser home page at riyeser.com/link for now. Hints about unused seats are ${planned()}.`, 'lock')}`;
  }
  function billForm(model, ctx, form) {
    const b = model.billing || {}; const q = form.quote; const mods = form.mods || []; const L = (b.modules || {});
    const state = (m) => { const v = L[m] || {}; return v.status === 'active' ? `Paid to ${day(v.paid_until)}` : v.status === 'trial' ? (v.days_left != null ? `Free trial · ${plural(v.days_left, 'day')} left` : 'Free for 90 days from first use') : v.status === 'cancelled' && v.active ? `Works to ${day(v.paid_until)}` : 'Not active'; };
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
    const mode = modeOf(model, ctx); const tabs0 = tabsOf('settings', ctx, mode); const tab = tabs0.some((t) => t.id === state.tab) ? state.tab : tabs0[0].id;
    const head = headHtml('Settings', chatOnly(ctx) ? 'Your organisation and its branches' : ctx.biz ? 'Your organisation, its branches, and this PC' : 'This PC');
    const tabs = tabsHtml('settings', tab, ctx, mode); const biz = model.business || {};
    if (tab === 'organisation') {
      const kv = (k, v) => `<div class="cc-kv"><span>${esc(k)}</span><b>${esc(v || '—')}</b></div>`;
      return `${head}${tabs}<div class="cc-g2">
        ${panel('Organisation profile', `${kv('Business name', biz.name)}${kv('Legal name', biz.legal_name)}${kv('Tax number', biz.tax_number)}${kv('Address', biz.address)}${kv('Phone', biz.phone)}${kv('Email', biz.email)}${kv('Country', biz.country)}
          <div class="cc-frow">${ctx.host === 'central' ? btn('Change in Your account', 'data-view="company"', 's') : btn('Change the details', 'data-cc-act="tool" data-tool="company"', 's')}</div>`)}
        ${panel('Company ID', biz.code ? `<div class="cc-code"><span>${esc(biz.code)}</span>${btn('Copy', `data-cc-act="copy" data-text="${esc(biz.code)}"`, 'sm')}</div><p class="cc-p cc-meta">Staff and other PCs join with this Company ID (or a branch code). ${biz.require_approval === false ? 'They join straight away.' : 'An owner or admin approves each one.'}</p>` : empty('Needs a connection'))}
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
    if (tab === 'thispc') return `${head}${tabs}<div data-cc-slot="thispc"></div>`;
    const pref = ctx.viewPref === 'simple' || ctx.viewPref === 'full' ? ctx.viewPref : 'auto';
    const auto = viewMode({ branches: (model.branches || []).length, pcs: (model.pcs || []).length });
    const opt = (v, title, sub) => `<label class="cc-check"><input type="radio" name="ccview" value="${v}" data-cc-view="${v}"${pref === v ? ' checked' : ''}><span><b>${title}</b><small>${sub}</small></span></label>`;
    return `${head}${tabs}${panel('How much the Control centre shows', `<fieldset class="cc-fs" aria-label="View">
        ${opt('auto', `Choose for me <span class="cc-rec">Recommended</span>`, `Simple for one branch and up to 5 PCs, Full for anything bigger. Right now: <b>${auto === 'simple' ? 'Simple' : 'Full'}</b>.`)}
        ${opt('simple', 'Simple', 'Hides Groups, Departments, Queues and the branch filter.')}${opt('full', 'Full', 'Shows branch filters and the parts planned for bigger organisations.')}</fieldset>
        <p class="cc-p cc-meta">Nothing is ever removed by switching. This choice is kept on this ${ctx.host === 'central' ? 'PC' : 'browser'}.</p>`)}`;
  }

  // ---------------------------------------------------------------- one page
  const VIEWS = { overview, people, applications, communications, devices, security, monitoring, billing, settings };
  /** The main area's HTML for state { sec, tab, q, branch, role, person, pc, billForm, more }. */
  function render(model, ctx, state) {
    if (!ctx.admin) return '';   // staff see none of it
    if (state.more) return moreHtml(model, ctx, state);
    const ok = sections(ctx).some((s) => s.id === state.sec); const sec = ok ? state.sec : 'overview';
    return VIEWS[sec](model || {}, ctx, { ...state, sec });
  }

  // ---------------------------------------------------------------- the page's own behaviour (menu, tabs, filters)
  /**
   * create(root, host) wires one Control centre. root holds [data-cc-navbox], [data-cc-main] and [data-cc-bar].
   * host: { model(): the newest model, ctx(): who is looking, act(name, data, el, form): the host does it,
   *         slot(name, el): the host fills its own part, afterRender(state) }.
   */
  function create(root, host) {
    const state = { sec: 'overview', tab: '', q: '', branch: '', role: '', person: '', pc: '', billForm: null, billWait: null, more: false, adding: null };
    const $ = (s) => root.querySelector(s);
    function draw({ focus = false, keep = false } = {}) {
      if (host.beforeRender) host.beforeRender(state);
      const model = host.model() || {}; const ctx = host.ctx();
      if (!sections(ctx).some((s) => s.id === state.sec)) state.sec = 'overview';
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
      Object.assign(state, { sec, tab: t, q: '', branch: '', role: '', person: '', pc: '', more: false, adding: null }); if (sec !== 'billing') state.billForm = null;
      draw({ focus: true });
    }
    root.addEventListener('click', (e) => {
      const el = (sel) => e.target.closest(sel);
      let x;
      if ((x = el('[data-cc-nav]'))) { open(x.dataset.ccNav); return; }
      if ((x = el('[data-cc-more]'))) { state.more = !state.more; draw({ focus: true }); return; }
      if ((x = el('[data-cc-go]'))) { open(x.dataset.ccGo); return; }
      if ((x = el('[data-cc-tab]'))) { Object.assign(state, { tab: x.dataset.ccTab, q: '', person: '', pc: '', adding: null }); draw(); const again = root.querySelector(`[data-cc-tab="${state.tab}"]`); if (again) again.focus(); return; }
      if ((x = el('[data-cc-person]'))) { state.person = x.dataset.ccPerson; draw({ focus: true }); return; }
      if ((x = el('[data-cc-pc]'))) { state.pc = x.dataset.ccPc; draw({ keep: true }); const again = root.querySelector('[data-cc-pc][aria-expanded="true"]'); if (again) again.focus(); return; }
      if ((x = el('[data-cc-act]'))) { host.act(x.dataset.ccAct, { ...x.dataset }, x, null); }
    });
    root.addEventListener('input', (e) => {
      const f = e.target.closest('[data-cc-filter]');
      if (f && f.tagName === 'INPUT') { state[f.dataset.ccFilter] = f.value; draw({ keep: true }); }
    });
    root.addEventListener('change', (e) => {
      const f = e.target.closest('[data-cc-filter]'); if (f && f.tagName === 'SELECT') { state[f.dataset.ccFilter] = f.value; draw({ keep: true }); return; }
      const v = e.target.closest('[data-cc-view]'); if (v) { host.act('view-mode', { mode: v.dataset.ccView }, v, null); return; }
      const af = e.target.closest('[data-cc-form="add"], [data-cc-form="access"]');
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
    // the menu from the keyboard: up and down move, like a list; tabs: left and right
    root.addEventListener('keydown', (e) => {
      const nav = e.target.closest('.cc-menu'); const tabs = e.target.closest('.cc-tabs');
      if (nav && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { const items = [...nav.querySelectorAll('button')]; const i = items.indexOf(document.activeElement); if (i < 0) return;
        e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
      if (tabs && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { const items = [...tabs.querySelectorAll('button')]; const i = items.indexOf(document.activeElement); if (i < 0) return;
        e.preventDefault(); items[(i + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length].focus(); }
    });
    return { state, draw, open };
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
    if (f.dataset.ccForm === 'add' || f.dataset.ccForm === 'access') {
      const levels = {}; for (const a of AREA_IDS) levels[a] = Math.max(0, Math.min(3, parseInt(d.get(`lv_${a}`), 10) || 0));
      const out = { id: f.dataset.id, programs: d.get('progmode') === 'some' ? all('prog').filter((x) => PERSON_PROGS.some((p) => p[0] === x)) : null, levels };
      if (f.dataset.ccForm === 'add') Object.assign(out, { name: String(d.get('name') || '').trim(), job: String(d.get('job') || 'staff'), admin: !!d.get('admin'), branches: all('br'), ext: String(d.get('ext') || '').trim(),
        how: d.get('how') === 'email' ? 'email' : 'code', email: String(d.get('email') || '').trim().toLowerCase() });
      return out;
    }
    return { id: f.dataset.id, job: String(d.get('job') || 'staff'), admin: !!d.get('admin'), branches: all('br') };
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
      <ol><li>Open <b>Riyeser Central</b> on your PC (free from riyeser.com), or go to <b>riyeser.com/link</b> on your phone.</li><li><b>Sign in</b>, or make a free account with your own email.</li><li>Choose <b>Join</b> (“Join an existing company” in Riyeser Central) and type the code.</li></ol>
      <small>Riyeser never asks for your password with a code. Keep your password to yourself.</small></body></html>`);
    doc.close();
    setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch { /* printing isn't available here */ } setTimeout(() => fr.remove(), 60000); }, 50);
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
        if (name === 'person-save') { const f = readForm(form); await h.api.setAccess(f); await done('Saved. It applies straight away, on every device.'); return; }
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
      const text = v.status === 'active' ? `Paid${v.paid_until ? ` until ${day(v.paid_until)}` : ''}` : v.status === 'trial' && v.starts_on_first_use && !v.trial_ends ? 'Free for 90 days from first use'
        : v.status === 'trial' ? `Free trial · ${plural(v.days_left || 0, 'day')} left` : v.status === 'cancelled' ? (v.active ? `Cancelled · works until ${day(v.paid_until)}` : 'Cancelled') : 'Trial ended';
      return { id: k, name, text, active: !!v.active, used: v.status !== 'trial' || !v.starts_on_first_use, tone: v.status === 'active' ? 'ok' : v.active ? ((v.days_left || 99) <= 14 ? 'warn' : '') : 'bad',
        seats: k === 'pos' ? plural(Math.max(2, seats.tills || 2), 'register') : `${users[k] || users[['basic', 'estimate', 'as_built'].includes(k) ? 'pro' : 'business'] || seats.included || 5} ${k === 'calls' ? 'people' : 'users'}` }; });
    return { rows, people: `${plural(seats.used || 0, 'person', 'people')} in the business · ${seats.included || 5} included in each plan`, billing: lic.billing === 'yearly' ? 'yearly' : 'monthly',
      checked: lic.checked_at ? ago(lic.checked_at, now).toLowerCase() : '' };
  }
  /** link_status(), ring_groups_list() and link_relay_status() -> what Communications shows. */
  function commsFrom({ status, groups, relay } = {}, now = Date.now()) {
    if (!status && !groups && !relay) return null;
    const offices = ((status && status.offices) || []).map((o) => ({ ...o, fresh: !!o.last_seen && now - new Date(o.last_seen).getTime() < 10 * 60000 }));
    const main = offices[0] || {};
    return { offices, extensions: main.extensions || [], phones: main.phones || [], counts: main.counts || {}, groups: Array.isArray(groups) ? groups : [],
      relay: relay && typeof relay === 'object' ? { enabled: !!relay.enabled, sites: (relay.offices || []).filter((o) => !o.revoked).length, offices: Array.isArray(relay.offices) ? relay.offices : [],
        devices: Array.isArray(relay.devices) ? relay.devices : [], admin: !!relay.admin } : null, calls: null };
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
    const exts = [{ extension: '100', name: 'Front desk · Harbour Street', type: 'group', members: 4 }, ...people.map((p, i) => ({ extension: p.ext, name: p.name, type: 'person', registered: i === 5 ? 0 : 1, desk_phones: 1, app_users: i < 2 ? 1 : 0, dnd: i === 3 }))];
    const phones = people.map((p, i) => ({ mac: `00156500000${i}`, vendor: i % 2 ? 'Grandstream' : 'Yealink', model: i % 2 ? 'GRP2602' : 'T33G', extension: p.ext, assigned: true, registered: i !== 5, last_registered: t(i === 5 ? 190 : 1), name: p.name, location: (branches.find((b) => b.people.includes(p.id)) || {}).name }));
    return {
      business: { name: 'Sample Trading Co', code: 'RIY-7K3M-Q2', legal_name: 'Sample Trading Co Pty Ltd', tax_number: '12 345 678 901', address: '4 Harbour Street', phone: '(02) 5550 0142', email: 'office@sampletrading.example', country: 'Australia', require_approval: true },
      me: { id: 'u-sam', name: 'Sam Carter', email: 'sam@sampletrading.example', role: 'owner' },
      people, branches, pcs,
      access: Object.fromEntries(people.map((p) => [p.id, p.role === 'owner' ? { programs: null, levels: null }
        : { programs: { 'u-priya': ['accounting', 'payroll', 'invoices'], 'u-mele': ['pos'], 'u-ines': ['pos', 'bookings', 'estimate', 'invoices'] }[p.id] || null,
          levels: (PRESETS.find((x) => x[0] === (JOB_PRESET[p.job] || 'cashier')) || PRESETS[4])[2], joinedWith: { 'u-mele': 'JOIN-M3LE-7TQ2', 'u-ines': 'JOIN-R1VS-4KD8' }[p.id] || '' }])),
      invites: [{ id: 'i1', code: 'JOIN-T8VA-2QHK', name: 'Ana Kioa', job: 'staff', admin: false, programs: ['pos'], at: t(30), expires: new Date(now + 6.9 * 864e5).toISOString(), open: true },
        { id: 'i2', code: 'JOIN-M3LE-7TQ2', name: 'Mele Tupou', job: 'staff', admin: false, programs: ['pos'], at: t(60 * 21), expires: t(-60 * 24 * 6), usedAt: t(60 * 20), usedBy: 'u-mele', open: false }],
      requests: [{ id: 'r1', name: 'Tevita Fifita', email: 'tevita@sampletrading.example', branchId: full ? 'b-ng' : 'b-hs', note: 'New on the sales desk', at: t(90) }],
      plan: planFrom(lic, now),
      comms: commsFrom({ status: { offices: [{ office_id: 'lo1', pc_name: 'HQ-SERVER', version: '1.3.1', state: 'running', last_seen: t(1), extensions: exts, phones, counts: {} }] },
        groups: branches.map((b) => ({ id: `g-${b.id}`, name: b.name, extension: b.ext, strategy: 'all', needs_review: false, members: b.people.map((id) => ({ name: (people.find((p) => p.id === id) || {}).name })) })),
        relay: { enabled: full, offices: full ? [{ pc_name: 'HQ-SERVER' }, { pc_name: 'NG-OFFICE-01' }, { pc_name: 'RV-OFFICE-01' }] : [] } }, now),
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
    navHtml, barHtml, render, create, actions, readForm, planFrom, commsFrom, sample, sampleSeats, progName, jobName, firstTab, ago, day, money,
    // for Riyeser Central's own screens (cc-phones.js): the same pieces, so they look the same
    ui: { esc, plural, pill, btn, empty, panel, note, ic, tn, planned, ago, stat, kvRow, checkLine, phoneChecks, phonesHere, phoneLabel, commsAdd, commsCheck, commsSites, FIXES, TONE } };
});
