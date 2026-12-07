// Riyeser Central 1.9 home screen, "App launcher": less is more, people open their programs anyway.
//   Top bar: the logo, one search box (programs and their jobs, customers, files), 🔒 Admin and the avatar menu
//   (your account, Settings, Help, Sign out). Main: a greeting with the business's name and one "All good" / "N things
//   need attention" pill, a grid of big program icons with one short live line each, "+ Add a program", and one row of
//   small status chips (only when there's something to say). Everything else lives in the Admin panel (PCs and
//   licences, people, updates, online connections, branches, backups, diagnostics, demo mode, fresh start), Settings
//   or Help. Nothing pops up by itself: "Needs attention" is only for things that are really broken and important.
// Shows only what this customer has: a tile for each program installed on this PC; anything else is under
// "Add a program". A program that isn't installed never shows data, even if old files from an earlier install are
// still on the PC. The rules for what goes on the screen are in launcher.js (plain functions, tested on their own).
const $ = (s, el = document) => el.querySelector(s);
const bridge = window.api;
const L9 = window.RiyeserLauncher;
let unread = 0;   // Riyeser Link Chat's unread count, from its window's title: "(3) Riyeser Link Chat" ("(3) Riyeser Team" before the rename)
if (bridge && bridge.on) bridge.on('team:title', (t) => { unread = Number((/^\((\d+)\)\s*Riyeser (?:Link|Team)\b/.exec(t || '') || [])[1]) || 0; if (programs.length) renderHome(); });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fmtDay = (d) => new Date(d).toLocaleDateString([], { weekday: 'short' });
const fmtDate = (s) => (s ? new Date(`${String(s).slice(0, 10)}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' }) : '');
const isToday = (d) => new Date(d).toDateString() === new Date().toDateString();
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); if (m < 1) return 'Just now'; if (m < 60) return `${m} min ago`; const h = Math.round(m / 60); if (h < 24) return `${h} h ago`; const d = Math.round(h / 24); return d === 1 ? 'Yesterday' : d < 7 ? `${d} days ago` : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' }); };
const short = (p) => p.replace(/^(\/home\/[^/]+|\/Users\/[^/]+|[A-Z]:\\Users\\[^\\]+)/, '~');
const isPdf = (n) => /\.pdf$/i.test(n);
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 4200); }
async function safe(fn) { try { return await fn(); } catch (e) { toast(e.message); return null; } }

// ---------- icons (simple line icons, drawn here so they work offline) ----------
const P = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>',
  user: '<circle cx="12" cy="8.5" r="3.6"/><path d="M4.5 20c.9-3.8 3.9-6 7.5-6s6.6 2.2 7.5 6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17h.01"/>',
  out: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
  key: '<circle cx="8" cy="14" r="4"/><path d="M11 11l8-8M16 6l2 2M14 8l2 2"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
  pdf: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M9.5 16.5h5M9.5 13h5"/>',
  img: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-8.5 8.5"/>',
  sheet: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 3v18"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16 14.2c2.4 0 4 1.5 4.5 4.3"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  update: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/><path d="M12 8v5l3 2"/>',
};
const icon = (n, size) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"${size ? ` style="width:${size}px;height:${size}px"` : ''}>${P[n] || P.doc}</svg>`;
const fileIcon = (n) => {
  const [k, c] = isPdf(n) ? ['pdf', '#d6423a'] : /\.(xlsx?|xlsm|csv|ods)$/i.test(n) ? ['sheet', '#16a05a'] : /\.(jpe?g|png|heic|gif|webp)$/i.test(n) ? ['img', '#0f8bb8'] : /\.(docx?|odt|rtf)$/i.test(n) ? ['doc', '#1a5fd6'] : ['doc', 'var(--muted)'];
  return `<span class="fi" style="color:${c}">${icon(k, 18)}</span>`;
};
document.querySelectorAll('[data-ic]').forEach((el) => { el.innerHTML = icon(el.dataset.ic, 18); });

// ---------- light / dark / same as Windows (Settings → Theme; light is the default, like the website) ----------
const darkMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
let theme = 'light';
try { theme = localStorage.getItem('central-theme-2') || 'light'; } catch { /* storage unavailable */ }
function applyTheme(t) {
  theme = ['light', 'dark', 'system'].includes(t) ? t : 'light';
  document.documentElement.dataset.theme = theme === 'system' ? (darkMq && darkMq.matches ? 'dark' : 'light') : theme;
  document.querySelectorAll('input[name="settheme"]').forEach((r) => { r.checked = r.value === theme; });
}
applyTheme(theme);
if (darkMq && darkMq.addEventListener) darkMq.addEventListener('change', () => { if (theme === 'system') applyTheme('system'); });
document.addEventListener('change', (e) => { if (e.target.name === 'settheme') { applyTheme(e.target.value); try { localStorage.setItem('central-theme-2', theme); } catch { /* ignore */ } } });

// ---------- the programs ----------
// One order everywhere (tiles, Add a program, updates), the same as riyeser.com (launcher.js ORDER).
const byOrder = L9.byOrder;
const LUI = window.RiyeserLicenceUi;
const LOOK = {
  team: { nav: 'Link', col: '#a21caf', blurb: 'Chat, calls and desk phones' },   // Riyeser Link Chat (program id still "team")
  linkoffice: { nav: 'Link Office', col: '#0e7490', blurb: 'Your office phone system. Comes with Riyeser Link Chat' },
  invoices: { nav: 'Invoices', col: '#0284c7', blurb: 'Send invoices and get paid' },
  bookings: { nav: 'Bookings', col: '#e11d48', blurb: 'Jobs, appointments and tables' },
  estimate: { nav: 'Estimate', col: '#ea580c', blurb: 'Measure jobs and quote them' },
  'accounting-basics': { nav: 'Accounting Basics', col: '#16a05a', blurb: 'View and manage your accounts' },
  accounting: { nav: 'Accounting Plus', col: '#1a5fd6', blurb: 'View and manage your accounts' },
  pos: { nav: 'POS', col: '#0f8f82', blurb: 'Open the till and ring up sales' },
  payroll: { nav: 'Payroll', col: '#5b54d6', blurb: 'Run payroll and manage staff' },
  desk: { nav: 'Documents', col: '#0e7c86', blurb: 'Scan, file and find documents' },   // Riyeser Documents (was Desk Assistant)
  pdf: { nav: 'PDF Plus', col: '#d6423a', blurb: 'Fill in, sign and combine PDFs' },
  services: { col: '#d98a0b', blurb: 'Keep job records up to date' }, // services: shown by its own name (As Built)
};
const NAMES = () => Object.fromEntries(programs.map((p) => [p.id, (LOOK[p.id] && LOOK[p.id].nav) || p.name]));
// Each program's own logo (the letter-and-dot set used on riyeser.com and the program icons).
const LOGO = { team: 'team', linkoffice: 'link', invoices: 'invoices', bookings: 'bookings', estimate: 'estimate', 'accounting-basics': 'accounting-basics', accounting: 'accounting-plus', pos: 'pos', payroll: 'payroll', desk: 'desk-assistant', pdf: 'pdf', services: 'services' };
const logo = (p, size = 22) => `<img class="logo-i" src="logos/${p.id === 'services' && /as built/i.test(p.name || '') ? 'as-built' : LOGO[p.id]}.png" alt="" style="width:${size}px;height:${size}px">`;
let programs = []; let today = null; let upd = { updates: [] }; let updating = false; let view = 'home';
let sync = null; let backups = null; let updError = ''; let demoMsg = '';
let auto = null;   // the automatic updates (Admin → Updates → "Install updates automatically"): central:autoUpdate
const has = (id) => programs.some((p) => p.id === id && p.status !== 'missing');
const accId = () => (has('accounting') ? 'accounting' : has('accounting-basics') ? 'accounting-basics' : null); // Plus wins when both are there
const hasAcc = () => !!accId();
const coState = () => (window.RiyeserCompany ? window.RiyeserCompany.state() : null) || {};
const who = () => L9.audience({ company: coState().company, kind: coState().kind, role: coState().role, demo: !!demoState.on });

// ---------- the home screen ----------
let tileList = [];
const homeCtx = () => ({ programs, today: today || {}, lic, LUI, upd, cl, inst: instState, installing, unread, sync, names: NAMES(), audience: who() });
function attentionItems() {
  return L9.attention({ sync, lic, LUI, company: coState(), demoNote: demoMsg, inst: instState, programs, updError, backups, names: NAMES(), autoFailed: auto && auto.attention, autoUpd: auto, canApprove: who().who !== 'staff',
    installedIds: programs.filter((p) => p.status !== 'missing').map((p) => p.id) });
}
function renderTop() {
  const a = who(); const s = coState();
  $('#adminbtn').hidden = a.who === 'individual';
  const nm = (s.company && s.company.your_name) || (s.signedIn || '').split('@')[0] || '';
  const ini = (demoState.on ? 'Sam Carter' : nm).trim().split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  if (ini) $('#avtxt').textContent = ini; else $('#avtxt').innerHTML = icon('user', 20);
  $('#avbtn').title = s.signedIn ? `Signed in as ${s.signedIn}` : 'Not signed in';
  const acc = !!(hasAcc() || has('invoices')); const files = has('desk');
  $('#q').placeholder = acc && files ? 'Search programs, customers, files…' : acc ? 'Search programs and customers…' : files ? 'Search programs and files…' : 'Search programs…';
}
function renderHome() {
  if (!today) return;
  const a = who(); const s = coState();
  const name = L9.firstName(demoState.on ? 'Sam' : (s.company && s.company.your_name) || '');
  $('#hello').textContent = L9.greeting(new Date(), name);
  const date = new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  $('#sub').textContent = a.who === 'individual' ? date : `${a.business} · ${date}`;
  const att = attentionItems();
  const pill = $('#pill'); pill.className = `pill ${att.length ? 'wa' : 'ok'}`;
  $('#pilltxt').textContent = att.length ? `${att.length} thing${att.length === 1 ? ' needs' : 's need'} attention` : 'All good';
  pill.setAttribute('aria-label', att.length ? `${$('#pilltxt').textContent}. Show what` : 'All good: nothing needs attention');
  renderTiles(); renderChips();
  renderTop();
  if (popFor) drawPop(popFor, true);
}
function tileHtml(t) {
  const prog = programs.find((p) => p.id === t.id) || { id: t.id, name: t.name };
  const text = updatingIds.has(t.id) ? 'Updating…' : t.line;
  const line = `<small class="tl${t.tone && !updatingIds.has(t.id) ? ` ${t.tone}` : ''}">${text ? esc(text) : '&nbsp;'}</small>`;
  if (t.kind === 'add') return `<div class="tile" role="listitem"><button class="app add" data-view="apps"><span class="ti">${icon('plus', 26)}</span><b>Add a program</b>${line}</button></div>`;
  const dot = t.update ? `<span class="udot" title="Update ready: ${esc(t.update)}"></span>` : '';
  const main = t.kind === 'want'
    ? `<button class="app want" data-install="${esc(t.id)}" title="Install ${esc(t.full)}: it's on your plan"><span class="ti">${logo(prog, 52)}</span><b>${esc(t.name)}</b>${line}</button>`
    : `<button class="app" ${t.kind === 'team' ? 'data-act="team"' : `data-open="${esc(t.id)}"`} data-tile="${esc(t.id)}" title="Open ${esc(t.full)}${t.update ? ` (update ${esc(t.update)} ready)` : ''}"><span class="ti">${logo(prog, 52)}${dot}</span><b>${esc(t.name)}</b>${line}</button>`;
  const more = t.kind === 'want' || t.window ? '' : `<button class="more" data-tmenu="${esc(t.id)}" aria-label="More for ${esc(t.full)}" aria-haspopup="menu">${icon('more', 18)}</button>`;
  return `<div class="tile" role="listitem">${main}${more}</div>`;
}
function renderTiles() {
  tileList = L9.tiles(homeCtx());
  const box = $('#tiles'); const f = document.activeElement && box.contains(document.activeElement) ? document.activeElement : null;
  const keep = f ? (f.dataset.tile || f.dataset.tmenu || f.dataset.install || (f.dataset.view && 'add') || f.dataset.act) : null;
  box.innerHTML = tileList.map(tileHtml).join('');
  if (keep) { const again = box.querySelector(`[data-tile="${keep}"], [data-tmenu="${keep}"], [data-install="${keep}"]`) || (keep === 'add' ? box.querySelector('.app.add') : null); if (again) again.focus(); }
  const none = !programs.some((p) => p.status !== 'missing');
  box.classList.toggle('empty', none);
}
function renderChips() {
  const list = L9.chips({ programs, today: today || {}, sync, cl });
  const box = $('#chips'); box.hidden = !list.length;
  box.innerHTML = list.map((c) => `<button class="chip ${c.tone || 'mu'}" data-chip="${esc(c.id)}" aria-haspopup="${c.pop ? 'dialog' : 'false'}">${esc(c.text)}</button>`).join('');
}

// ---------- the popover: "Needs attention" and what a chip is about (never opens by itself) ----------
/** An attention item's buttons (most have one; "N updates ready" has Install now and Tonight). */
const attActs = (x) => { const list = x.acts || (x.act ? [x.act] : []); return list.length ? `<span class="attacts">${list.map((a, i) => `<button class="btn sm${i ? ' s' : ''}" ${a.attrs}>${esc(a.label)}</button>`).join('')}</span>` : ''; };
let popFor = null; let popAnchor = null;
function popHtml(kind) {
  const m = (today || {}).money;
  if (kind === 'attention') {
    const att = attentionItems(); const a = who();
    if (!att.length) return '<h3>All good</h3><p class="lbl">Nothing needs attention. Riyeser tells you here, quietly, if something stops working.</p>';
    return `<h3>Needs attention</h3><ul class="attl">${att.map((x) => `<li><div class="grow"><b>${esc(x.title)}</b>${x.detail ? `<small>${esc(x.detail)}</small>` : ''}</div>${attActs(x)}</li>`).join('')}</ul>
      ${a.who !== 'individual' && att.some((x) => x.admin) ? `<p class="lbl">${a.who === 'staff' ? 'An owner or admin can see more in ' : 'More in '}<button class="lnk" data-adm-go="overview">Control centre</button>.</p>` : ''}`;
  }
  if (kind === 'overdue' && m && m.found) {
    const rows = m.receivables.filter((r) => r.overdue).slice(0, 6);
    return `<h3>Invoices to chase</h3><table class="tbl"><colgroup><col style="width:17%"><col style="width:21%"><col style="width:36%"><col style="width:26%"></colgroup><tr><th>Due</th><th>Invoice</th><th>Customer</th><th class="r">Owing</th></tr>${rows.map((r) => `<tr data-open="${esc(accId() || 'invoices')}"><td>${esc(fmtDate(r.due || r.date))}</td><td>${esc(r.number)}</td><td>${esc(r.contact)}</td><td class="r num">${money(r.owing)}</td></tr>`).join('')}</table>
      <div class="row end"><button class="btn sm" data-open="${esc(accId() || 'invoices')}">Open ${esc((programs.find((p) => p.id === (accId() || 'invoices')) || {}).name || 'Accounting')}</button></div>`;
  }
  if (kind === 'online') {
    const rec = ((sync && sync.recent) || []).filter((r) => !r.test && isToday(r.at)).slice(0, 6);
    return `<h3>From your website today</h3>${rec.map((r) => `<div class="li"><span class="h">${esc(fmtTime(r.at))}</span><span class="grow">${esc({ booking: 'Booking', order: 'Order', enquiry: 'Enquiry' }[r.kind] || r.kind)}${r.customer ? ` · ${esc(r.customer)}` : ''}</span></div>`).join('') || '<p class="lbl">Nothing yet.</p>'}`;
  }
  if (kind === 'meetings') {
    return `<h3>Today</h3>${(today.meetings || []).filter((x) => isToday(x.start)).slice(0, 6).map((x) => `<div class="li"><span class="h">${x.allDay ? 'All day' : esc(fmtTime(x.start))}</span><span class="grow">${esc(x.title)}${x.location ? ` <span class="lbl">· ${esc(x.location)}</span>` : ''}</span>${x.link ? `<a href="${esc(x.link)}" target="_blank">Join</a>` : ''}</div>`).join('')}`;
  }
  if (kind === 'checklist') return '<div id="checklist" class="cl"></div>';
  return '';
}
function drawPop(kind, again) {
  const pop = $('#pop');
  pop.innerHTML = popHtml(kind); pop.hidden = false; popFor = kind; pop.classList.toggle('wide', kind === 'overdue' || kind === 'checklist');
  pop.setAttribute('aria-label', { attention: 'Needs attention', overdue: 'Invoices to chase', online: 'From your website today', meetings: 'Today', checklist: 'Getting started' }[kind] || '');
  if (kind === 'checklist') renderChecklist();
  placePop();
  if (!again) { const f = pop.querySelector('button, [href]'); if (f) f.focus(); }
}
function placePop() {
  const pop = $('#pop'); if (pop.hidden || !popAnchor) return;
  const r = popAnchor.getBoundingClientRect(); const w = pop.offsetWidth; const h = pop.offsetHeight;
  let x = Math.min(Math.max(16, r.right - w), window.innerWidth - w - 16); if (popAnchor.closest('#chips')) x = Math.min(Math.max(16, r.left), window.innerWidth - w - 16);
  let y = r.bottom + 8; if (y + h > window.innerHeight - 12) y = Math.max(12, r.top - h - 8);
  pop.style.left = `${x}px`; pop.style.top = `${y}px`;
}
function openPop(kind, anchor) {
  if (popFor === kind && popAnchor === anchor) return closePop();
  closeMenus(); popAnchor = anchor; anchor.setAttribute('aria-expanded', 'true'); drawPop(kind);
}
function closePop(focusBack = false) {
  const pop = $('#pop'); if (pop.hidden) return;
  pop.hidden = true; popFor = null;
  if (popAnchor) { popAnchor.setAttribute('aria-expanded', 'false'); if (focusBack && popAnchor.isConnected) popAnchor.focus(); }
  popAnchor = null;
}
window.addEventListener('resize', placePop);

// ---------- a tile's ⋯ / right-click menu: Open, its jobs, Update, Repair, Uninstall, Help ----------
let menuFor = null;
function openTileMenu(id, at) {
  closePop(); const t = tileList.find((x) => x.id === id); if (!t) return;
  const p = programs.find((x) => x.id === id) || {};
  const items = [
    `<button role="menuitem" ${t.kind === 'team' ? 'data-act="team"' : `data-open="${esc(id)}"`}><b>Open ${esc(t.full)}</b></button>`,
    ...t.jobs.map((j) => `<button role="menuitem" ${j.act ? `data-act="${esc(j.act)}"` : `data-open="${esc(id)}" data-page="${esc(j.page)}"`}>${esc(j.t)}</button>`),
    '<hr>',
    t.update ? `<button role="menuitem" data-tact="update" data-id="${esc(id)}">Update to ${esc(t.update)}</button>` : '',
    p.status === 'installed' ? `<button role="menuitem" data-tact="repair" data-id="${esc(id)}">Repair</button>` : '',
    p.status === 'installed' ? `<button role="menuitem" data-tact="uninstall" data-id="${esc(id)}">Uninstall…</button>` : '',
    `<button role="menuitem" data-help="${esc(id)}">How to use ${esc(t.name)}</button>`,
  ].filter(Boolean);
  const m = $('#tmenu'); m.innerHTML = items.join(''); m.hidden = false; menuFor = id;
  m.setAttribute('aria-label', `${t.full}`);
  const w = m.offsetWidth; const h = m.offsetHeight;
  m.style.left = `${Math.min(Math.max(8, at.x), window.innerWidth - w - 8)}px`;
  m.style.top = `${at.y + h > window.innerHeight - 8 ? Math.max(8, at.y - h) : at.y}px`;
  const more = document.querySelector(`[data-tmenu="${id}"]`); if (more) more.setAttribute('aria-expanded', 'true');
  m.querySelector('[role=menuitem]').focus();
}
function closeMenus(focusBack = false) {
  const m = $('#tmenu');
  if (!m.hidden) { m.hidden = true; const more = document.querySelector(`[data-tmenu="${menuFor}"]`); if (more) { more.setAttribute('aria-expanded', 'false'); if (focusBack) more.focus(); } menuFor = null; }
  const a = $('#avmenu'); if (!a.hidden) { a.hidden = true; $('#avbtn').setAttribute('aria-expanded', 'false'); if (focusBack) $('#avbtn').focus(); }
}
// arrow keys inside a menu
function menuKeys(e, m) {
  const items = [...m.querySelectorAll('[role=menuitem]')]; const i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
  if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
  if (e.key === 'Tab') closeMenus();
}
document.addEventListener('contextmenu', (e) => {
  const t = e.target.closest('#tiles [data-tile]'); if (!t) return;
  e.preventDefault(); openTileMenu(t.dataset.tile, { x: e.clientX, y: e.clientY });
});
async function tileAction(a, id) {
  const p = programs.find((x) => x.id === id) || { full: id };
  closeMenus();
  if (a === 'update') {
    const go = await askUpdate([id]); if (go !== 'now') return;
    updatingIds.add(id); renderTiles();
    const r = await runUpdates([id]);
    if (r && !r.restarting && !(r.failed || []).length) toast(`${p.full} is up to date.`);
    if (updFailed) safe(openUpdates);   // the reason, Try again and Get help are there
    updatingIds.delete(id); renderTiles();
  }
  if (a === 'repair') {
    if (!(await askConfirm({ title: `Repair ${p.full}?`, body: `Central downloads ${p.full} again and installs it over the top. Your information is kept. ${p.full} closes for a moment if it's open.`, ok: 'Repair it' }))) return;
    if (await installApp(id, { quiet: true })) toast(`${p.full} is repaired.`);
  }
  if (a === 'uninstall') {
    if (who().who !== 'individual' && !(await adminReady())) { toast('Uninstalling a program is done by an owner or admin: unlock the Control centre first.'); return openAdmin('overview'); }
    if (!(await askConfirm({ title: `Uninstall ${p.full}?`, body: `Windows removes the program from this PC. Your records stay on this PC and in your backups, so installing it again brings everything back.`, ok: 'Uninstall' }))) return;
    const r = await bridge.call('central:uninstall', id);
    toast(r.settings ? 'Choose it in Windows\' Installed apps to uninstall it.' : `Windows is uninstalling ${p.full}. It disappears from here once it's done.`);
    setTimeout(() => safe(refresh), 20000);
  }
}

// ---------- Add a program (not installed yet; "Get more apps" before 1.9) ----------
function renderApps() {
  const others = programs.filter((p) => p.status === 'missing' && !(p.id === 'accounting-basics' && has('accounting')))
    .map((p) => (p.id === 'accounting' && has('accounting-basics') ? { ...p, name: 'Upgrade to Accounting Plus' } : p));
  $('#apps').innerHTML = others.length ? others.map((p) => `<div class="panel appc">${logo(p, 44)}<div><b>${esc(p.name)}</b><p>${esc(p.desc)}</p>${(() => { const st = LUI.programStatus(p.id, lic); return st ? `<p class="lbl${st.alert ? ' bad' : ''}">${esc(st.text)}</p>` : ''; })()}
      <div class="row instrow" data-instrow="${esc(p.id)}">${instRow(p.id, `<button class="btn" data-install="${esc(p.id)}" title="Download and install it now">Install</button>${p.online ? `<button class="btn s" data-open="${esc(p.id)}">Open online</button>` : ''}<button class="link" data-help="${esc(p.id)}">Learn more</button><button class="link" data-get="${esc(p.id)}" title="Its page on riyeser.com">Download page</button><button class="link" data-locate="${esc(p.id)}" title="Already installed somewhere else? Point me to it">Locate…</button>`)}</div></div></div>`).join('')
    : '<div class="lbl">You have every Riyeser program.</div>';
}
function setView(v) {
  if (v === 'company') { openAccount(); return; }   // the Company page lives in Your account now
  view = v === 'apps' ? 'apps' : 'home';
  const searching = !$('#results').hidden;
  $('#home').hidden = view !== 'home' || searching; $('#appsv').hidden = view !== 'apps' || searching;
  if (view === 'apps') { renderApps(); const b = $('#appsv .back'); if (b) b.focus(); }
}
// company.js and first-run.js call this after the business changes
function renderNav() { renderTop(); renderHome(); }
async function refresh() {
  [programs, today, cl] = await Promise.all([bridge.call('central:programs'), bridge.call('central:today'), bridge.call('central:checklist').catch(() => cl)]);
  programs.sort((a, b) => byOrder(a.id, b.id));
  sync = await bridge.call('onlineSync:status').catch(() => sync);
  backups = await bridge.call('backup:status').catch(() => backups);
  renderPlanBar(); renderHome(); renderApps();
  // never under someone typing; and never the lock (owner, 7 Dec 2026: coming back to the window wiped the email and password)
  if (adminOpen() && adm.state && adm.state.open && !$('#ccmain').contains(document.activeElement)) renderAdmin();
}

// ---------- install a program from here (no trip to the website) ----------
let installing = null; const updatingIds = new Set();
// Each install's last step (install-run.js in Central has the states): downloading -> checking -> installing (Windows may
// ask for permission) -> verifying -> installed, or failed with what happened and how to fix it. A failure stays on the
// tile (Try again, Get help, Download page) until it's tried again: never just back to a plain Install button.
const instState = {};
const STAGE_TEXT = {
  downloading: (x) => `Downloading… ${Math.round((x.pct || 0) * 100)}%`,
  checking: () => 'Checking the download…',
  installing: (x) => (x.elevate ? 'Installing… Windows will ask for permission: choose Yes' : 'Installing…'),
  verifying: () => 'Finishing…',
  installed: () => 'Installed ✓',
};
const instText = (x) => (x && STAGE_TEXT[x.stage] ? STAGE_TEXT[x.stage](x) : 'Getting ready…');
const instWidth = (x) => `${Math.round((x && x.stage === 'downloading' ? x.pct || 0 : x && x.stage !== 'idle' ? 1 : 0) * 100)}%`;
const instProgress = (id) => { const x = instState[id];
  return `<div style="flex:1;min-width:140px"><b class="instmsg" style="font-size:13px">${esc(instText(x))}</b><div class="prog"><i class="instbar" style="width:${instWidth(x)}"></i></div>${x && x.stage === 'installing' && x.elevate ? '<div class="lbl">It installs for everyone on this PC, so Windows checks first. The prompt may be behind this window: look on the taskbar.</div>' : ''}</div>`; };
const instFailed = (id) => { const x = instState[id];
  return `<div class="insterr" role="alert"><b>⚠ ${esc(x.message || 'Install failed.')}</b>${x.fix ? `<div class="lbl">${esc(x.fix)}</div>` : ''}
    <div class="row"><button class="btn sm" data-install="${esc(id)}">Try again</button><button class="btn sm s" data-insthelp="${esc(id)}" title="Send Riyeser Support the details">Get help</button><button class="link" data-get="${esc(id)}">Download page</button></div></div>`; };
/** The install area for a program: progress while it installs, the problem and its fix after a failure, else `buttons`. */
const instRow = (id, buttons) => (installing === id ? instProgress(id) : instState[id] && instState[id].stage === 'failed' ? instFailed(id) : buttons);
const drawInstRows = (id) => document.querySelectorAll(`[data-instrow="${id}"]`).forEach((row) => { row.innerHTML = instRow(id, row.innerHTML); });
// Get help after a failed install: Report an issue, filled in, with Central's install log in the details.
const SUPPORT_PRODUCT = { 'accounting-basics': 'accounting', accounting: 'accounting', team: 'link', services: 'other' };
function installHelp(id) {
  const x = instState[id] || {}; const p = programs.find((q) => q.id === id);
  return reportIssue({ product: SUPPORT_PRODUCT[id] || id, what: `Installing ${p ? p.full : id} from Riyeser Central didn't work: ${x.message || ''}`.trim(),
    error: x.code != null ? `code ${x.code}${x.reason ? ` (${x.reason})` : ''}` : x.reason || '' });
}
/** Install one program with its quiet installer. quiet: no toasts (the plan banner says how it went). true when installed. */
async function installApp(id, { quiet = false, then = true } = {}) {
  if (installing) { if (!quiet) toast('One program is installing already. It won\'t be long.'); return false; }
  const p = programs.find((x) => x.id === id); installing = id;
  instState[id] = { stage: 'idle' };
  document.querySelectorAll(`[data-instrow="${id}"]`).forEach((row) => { row.innerHTML = instProgress(id); });
  renderTiles();
  let ok = false;
  try {
    await bridge.call('central:install', id); ok = true; delete instState[id];
    if (!quiet) toast(`${p ? p.full : 'The program'} is installed. It's on your home screen now.`);
  } catch (e) {
    // the failed step normally arrives first (install-progress); this covers anything that didn't send one
    if (!instState[id] || instState[id].stage !== 'failed') instState[id] = { stage: 'failed', message: e.message, reason: 'failed' };
  }
  installing = null;
  if (then) await safe(refresh); else renderHome();
  drawInstRows(id);   // the failure stays on the tile, wherever it's shown
  return ok;
}
bridge.on('install-progress', (x) => {
  if (x.id !== installing) return;
  instState[x.id] = { ...x };
  const text = instText(x); const width = instWidth(x);
  document.querySelectorAll(`[data-instrow="${x.id}"]`).forEach((row) => {
    if (x.stage === 'failed') { row.innerHTML = instFailed(x.id); return; }
    if (x.stage === 'installing' && !row.querySelector('.lbl') && x.elevate) { row.innerHTML = instProgress(x.id); return; }
    const msg = row.querySelector('.instmsg'); const bar = row.querySelector('.instbar');
    if (msg) msg.textContent = text; if (bar) bar.style.width = width;
  });
  const tl = document.querySelector(`#tiles [data-tile="${x.id}"] .tl, #tiles [data-install="${x.id}"] .tl`); if (tl) tl.textContent = x.stage === 'failed' ? 'Didn\'t install' : text;
  if (planRun && planRun.id === x.id) { const bar = $('#planbar .instbar'); if (bar) bar.style.width = width; const m = $('#planbar .lbl'); if (m && x.stage !== 'failed') m.textContent = text; }
});

// ---------- "Your plan includes Payroll and Bookings. [Install them]" (top of Add a program) ----------
let planRun = null;   // { id, n, of } while the plan's programs are installing
const andList = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
function renderPlanBar(failed) {
  const box = $('#planbar'); if (!box) return;
  const list = (cl && cl.planMissing) || [];
  if (planRun) return;   // drawn by installPlan while it runs
  if (failed && failed.length) {
    box.hidden = false;
    box.innerHTML = `<span style="font-size:24px">⚠️</span><div class="grow"><b>Couldn't install ${esc(andList(failed))}.</b><div class="lbl">${esc(failed.map((n) => { const p = programs.find((q) => q.name === n || q.full === n); const x = p && instState[p.id]; return x && x.message ? x.message : ''; }).filter(Boolean).join(' ') || 'Check your internet and try again.')}</div></div><button class="go" data-cl="plan">Try again</button>`;
    return;
  }
  box.hidden = !list.length;
  if (list.length) box.innerHTML = `<span style="font-size:24px">📦</span><div class="grow"><b>Your plan includes ${esc(andList(list.map((p) => p.name)))}.</b><div class="lbl">${list.length === 1 ? 'It isn\'t' : 'They aren\'t'} on this PC yet. One click installs ${list.length === 1 ? 'it' : 'them'}.</div></div><button class="go" data-cl="plan">Install ${list.length === 1 ? 'it' : 'them'}</button>`;
}
async function installPlan() {
  if (planRun || installing) { toast('One program is installing already. It won\'t be long.'); return; }
  const list = ((cl && cl.planMissing) || []).slice(); if (!list.length) return;
  const box = $('#planbar'); const failed = [];
  for (let i = 0; i < list.length; i++) {
    planRun = { id: list[i].id, n: i + 1, of: list.length };
    box.hidden = false;
    box.innerHTML = `<span style="font-size:24px">⬇</span><div class="grow"><b>Installing ${esc(list[i].name)}… ${i + 1} of ${list.length}</b><div class="prog"><i class="instbar"></i></div><div class="lbl">You can keep using Central while it installs.</div></div>`;
    if (!(await installApp(list[i].id, { quiet: true, then: false }))) failed.push(list[i].name);   // each tile keeps its reason
  }
  planRun = null;
  await safe(refresh);
  renderPlanBar(failed);
  toast(failed.length ? `Couldn't install ${andList(failed)}. The reason is on ${failed.length === 1 ? 'its tile' : 'their tiles'}.` : `${andList(list.map((p) => p.name))} ${list.length === 1 ? 'is' : 'are'} installed.`);
}

// ---------- "Getting started with Riyeser": a checklist that ticks itself from your real records ----------
// On the home screen it's one small chip ("Getting started · 2 of 6"); the list opens from it.
let cl = null;
const CL_BTN = { wizard: 'Sign in', company: 'Check details', apps: 'Install them', team: 'Open Riyeser Link Chat' };
function clAction(it) {
  const a = it.action || {}; const p = programs.find((x) => x.id === a.id); const name = p ? p.name : '';
  if (a.kind === 'wizard') return `<button class="btn sm" data-w="link">${CL_BTN.wizard}</button>`;
  if (a.kind === 'view' && a.view === 'apps') return (cl.planMissing || []).length ? `<button class="btn sm" data-cl="plan">${CL_BTN.apps}</button>` : '<button class="btn sm s" data-view="apps">Add a program</button>';
  if (a.kind === 'view') return `<button class="btn sm" data-view="${esc(a.view)}">${CL_BTN.company}</button>`;
  if (a.kind === 'team') return `<button class="btn sm" data-act="team" data-needs="people">${CL_BTN.team}</button>`;   // inviting people needs an account
  if (a.kind === 'open') return `<button class="btn sm" data-open="${esc(a.id)}" data-page="${esc(a.page || '')}">Open ${esc(name)}</button>`;
  if (a.kind === 'install') return `<span class="instrow" data-instrow="${esc(a.id)}">${instRow(a.id, `<button class="btn sm" data-install="${esc(a.id)}">Install ${esc(name || 'it')}</button>`)}</span>`;
  return '';
}
function renderChecklist() {
  const box = $('#checklist'); if (!box) return;
  if (!cl) { box.innerHTML = ''; return; }
  const head = (right) => `<div class="ph"><span class="grow">Getting started with Riyeser</span>${right}</div>`;
  if (cl.demo) {   // demo mode: practice data, so there's nothing real to tick
    box.className = 'cl off';
    box.innerHTML = `${head('<button class="lnk" data-cl="hide">Hide getting started</button>')}<div class="empty">Leave demo mode to start your own checklist.</div>`;
    return;
  }
  if (cl.allDone) {
    box.className = 'cl alldone';
    box.innerHTML = `<div class="cldone"><span style="font-size:26px">🎉</span><div class="grow"><b>You're all set up</b><div class="lbl">Everything on your getting-started list is done. Nice work.</div></div><button class="btn s" data-cl="hide">Hide this</button></div>`;
    return;
  }
  box.className = 'cl';
  const pct = cl.total ? Math.round((cl.done / cl.total) * 100) : 0;
  box.innerHTML = `${head('<button class="lnk" data-cl="hide">Hide getting started</button>')}
    <div class="clbar"><div class="prog"><i style="width:${pct}%"></i></div><span class="lbl">${cl.done} of ${cl.total} done</span></div>
    <div class="clitems">${cl.items.map((it) => `<div class="cli${it.done ? ' done' : ''}${it.skipped ? ' skipped' : ''}">
      <span class="clchk">${it.done ? '✓' : ''}</span>
      <div class="grow"><b>${esc(it.title)}</b><small>${it.skipped ? 'Skipped' : esc(it.hint)}</small></div>
      ${it.done ? '' : it.skipped ? `<button class="link" data-cl="unskip" data-id="${esc(it.id)}">Undo</button>` : `${clAction(it)}<button class="link" data-cl="skip" data-id="${esc(it.id)}" title="Not for me">Skip</button>`}
    </div>`).join('')}</div>`;
}
async function loadChecklist() {
  try { cl = await bridge.call('central:checklist'); } catch { return; }
  renderChecklist(); renderPlanBar();
  if (today) renderHome();
}
async function setChecklistHidden(hidden) {
  const r = await bridge.call('central:checklistHide', hidden);
  if (cl) cl.hidden = r.hidden;
  if (hidden) closePop();
  renderHome();
  const box = $('#sethide'); if (box) box.checked = !r.hidden;
  toast(hidden ? 'Getting started is hidden. You can show it again in Settings.' : 'Getting started is back on your home screen.');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-cl]'); if (!b) return;
  const a = b.dataset.cl;
  if (a === 'hide') safe(() => setChecklistHidden(true));
  if (a === 'skip' || a === 'unskip') safe(async () => { await bridge.call('central:checklistSkip', b.dataset.id, a === 'skip'); await loadChecklist(); });
  if (a === 'plan') { closePop(); $('#qclear').click(); setView('apps'); safe(installPlan); }
});

// ---------- Settings (this person's): theme, start with Windows, notifications, getting started, usage counts, language ----------
async function openSettings() {
  closeMenus(); applyTheme(theme);
  $('#sethide').checked = !(cl && cl.hidden);
  $('#setdlg').showModal();
  safe(async () => { const r = await bridge.call('central:usageGet'); $('#setusage').checked = !!r.on; });
  safe(async () => { const p = await bridge.call('central:prefs'); $('#setstart').checked = !!p.startWithWindows; $('#setstart').disabled = !p.canStart; $('#setnotify').checked = !!p.notify;
    $('#setstartnote').textContent = p.canStart ? 'Opens when you sign in to Windows, so your programs are one click away.' : 'Works in the installed Riyeser Central on Windows.'; });
}
// Settings: "Send anonymous usage counts" (central/usage-counts.js). On unless turned off.
$('#setusage').addEventListener('change', (e) => safe(async () => {
  const r = await bridge.call('central:usageSet', e.target.checked); e.target.checked = !!r.on;
  toast(r.on ? 'Thanks: anonymous usage counts are on.' : 'Anonymous usage counts are off. Nothing more is sent from this PC.');
}));
$('#sethide').addEventListener('change', (e) => safe(() => setChecklistHidden(!e.target.checked)));
$('#setstart').addEventListener('change', (e) => safe(async () => { e.target.checked = await bridge.call('central:startWithWindows', e.target.checked); }));
$('#setnotify').addEventListener('change', (e) => safe(async () => { e.target.checked = await bridge.call('central:notify', e.target.checked); toast(e.target.checked ? 'Notifications are on.' : 'Notifications are off.'); }));

// Admin panel: "Fresh start on this PC". Every Riyeser folder on this PC is renamed away (never deleted), then Central
// restarts at "How would you like to start?". Brought back from "Bring back a fresh start…".
const FRESH_WORDS = 'START FRESH';
const freshDate = (iso) => { try { return new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return iso; } };
function freshBox() {
  const body = $('#adm-fresh'); if (!body || $('#freshbox')) return;
  const box = document.createElement('div'); box.id = 'freshbox';
  box.style.cssText = 'padding:14px 16px;border:1.5px solid var(--bad);border-radius:12px;background:var(--bad-soft)';
  box.innerHTML = `<b class="bad">Fresh start on this PC</b>
    <p style="margin:6px 0 10px;font-size:13px;line-height:1.45">Puts away everything Riyeser has saved on this PC — every program’s records, settings and sign-ins — so Riyeser starts like it’s brand new. <b>Nothing is deleted</b>: it’s all moved to folders named “before fresh start” and today’s date, and can be brought back. Your Riyeser account online isn’t affected.</p>
    <div id="freshstep"><button id="freshgo" style="border:1px solid var(--bad);color:var(--bad);background:var(--panel);border-radius:9px;padding:7px 14px;font-weight:600">Start fresh…</button>
    <button id="freshback" style="border:0;background:none;padding:0 0 0 12px;color:var(--muted);font-size:12.5px;text-decoration:underline">Bring back a fresh start…</button></div>`;
  body.appendChild(box);
}
function freshReset() { const st = $('#freshstep'); if (!st) return; $('#freshbox').remove(); freshBox(); }
// Riyeser Link Chat stays by the clock when its window is closed, so say how to quit it (or Central can close it).
const FRESH_LINK_HINT = '<b>Riyeser Link Chat</b> keeps running by the clock so calls reach you: right-click its icon near the clock and choose Quit, or press <b>Close them for me</b>.';
async function freshStart(note = '') {
  const st = $('#freshstep');
  st.innerHTML = '<span style="font-size:13px">Checking what’s open…</span>';
  const c = await bridge.call('fresh:check');
  if (c.open.length) {
    st.innerHTML = `<p class="bad" style="font-size:13px;margin:0 0 8px"><b>Close these first: ${c.open.map(esc).join(', ')}.</b></p>
      ${c.open.includes('Riyeser Link Chat') ? `<p style="font-size:12.5px;margin:0 0 8px">${FRESH_LINK_HINT}</p>` : ''}
      ${note ? `<p class="bad" style="font-size:12.5px;margin:0 0 8px">${esc(note)}</p>` : ''}
      <button data-fresh="go">Check again</button> <button data-fresh="close">Close them for me</button> <button data-fresh="cancel">Cancel</button>`;
    return;
  }
  st.innerHTML = `<div style="font-size:12.5px;margin-bottom:8px">These will be put away:<ul style="margin:4px 0 0 18px;padding:0">${c.folders.map((f) => `<li>${esc(f.name)} <span style="color:var(--muted)">${esc(short(f.dir))}</span></li>`).join('')}</ul></div>
    <label style="display:block;font-size:13px;margin-bottom:6px">Type <b>${FRESH_WORDS}</b> to go ahead<br><input id="freshtype" autocomplete="off" spellcheck="false" style="margin-top:4px;width:100%;padding:7px 9px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--text)"></label>
    <label class="setrow" style="margin:8px 0 10px"><input type="checkbox" id="freshout" checked><span><b>Also sign out of my Riyeser account on this PC</b><small>Untick to stay signed in to Riyeser Central.</small></span></label>
    <button id="freshdo" disabled style="border:0;border-radius:9px;padding:8px 14px;font-weight:600;background:var(--bad);color:#fff">Put it all away and restart</button> <button data-fresh="cancel">Cancel</button>
    <p id="freshmsg" class="bad" style="font-size:13px;margin:8px 0 0" hidden></p>`;
  const type = $('#freshtype'); type.focus();
  type.addEventListener('input', () => { $('#freshdo').disabled = type.value.trim() !== FRESH_WORDS; });
  $('#freshdo').addEventListener('click', () => safe(async () => {
    $('#freshdo').disabled = true;
    const r = await bridge.call('fresh:start', type.value.trim(), $('#freshout').checked);
    if (!r.ok) { const m = $('#freshmsg'); m.hidden = false; m.textContent = r.message; $('#freshdo').disabled = false; return; }
    st.innerHTML = '<p style="font-size:13px;margin:0"><b>All put away.</b> Riyeser Central is restarting like it’s brand new…</p>';
  }));
}
async function freshBringBack() {
  const st = $('#freshstep');
  const c = await bridge.call('fresh:check');
  if (!c.sets.length) { st.innerHTML = '<p style="font-size:13px;margin:0 0 8px">There’s no earlier fresh start on this PC to bring back.</p><button data-fresh="cancel">OK</button>'; return; }
  st.innerHTML = `<div style="font-size:13px;margin-bottom:8px">Bring back what Riyeser had saved before a fresh start. What’s saved now is put away first (in folders named “before bringing back”), so nothing is lost.</div>
    ${c.open.length ? `<p class="bad" style="font-size:13px;margin:0 0 8px"><b>Close these first: ${c.open.map(esc).join(', ')}.</b></p>` : ''}
    ${c.sets.map((s) => `<div style="display:flex;gap:10px;align-items:center;padding:6px 0;border-top:1px solid var(--line);font-size:13px"><span class="grow" style="flex:1">${esc(freshDate(s.at))} · ${s.items.length} folder${s.items.length === 1 ? '' : 's'}</span><button data-fresh="restore" data-id="${esc(s.id)}">Bring back</button></div>`).join('')}
    <button data-fresh="cancel" style="margin-top:6px">Cancel</button><p id="freshmsg" class="bad" style="font-size:13px;margin:8px 0 0" hidden></p>`;
}
async function freshRestore(id) {
  if (!(await askConfirm({ title: 'Bring this back?', body: 'What Riyeser has saved now is put away first, and Riyeser Central restarts.', ok: 'Bring it back' }))) return;
  const r = await bridge.call('fresh:bringBack', id);
  if (!r.ok) { const m = $('#freshmsg'); if (m) { m.hidden = false; m.textContent = r.message; } return; }
  $('#freshstep').innerHTML = '<p style="font-size:13px;margin:0"><b>Brought back.</b> Riyeser Central is restarting…</p>';
}
// Admin panel: Backups (OWNER-BACKUP). "Back up everything…" makes one file with every Riyeser program's data on this PC;
// "Restore everything from a backup…" puts it all back (before-restore copies first) and restarts Central.
function backupBox() {
  const body = $('#adm-backups'); if (!body || $('#backupbox')) return;
  const box = document.createElement('div'); box.id = 'backupbox';
  box.innerHTML = `<p class="admp">Riyeser backs up every program on this PC once a day (the last 30 are kept) into <b>Documents\\Riyeser</b>, outside the programs, so uninstalling or reinstalling never removes them. Moving to a new PC? Copy that folder (or one backup file) to a USB stick or OneDrive.</p>
    <div class="row bkrow"><button data-bk="all">Back up everything…</button> <button data-bk="restore">Restore everything from a backup…</button> <button data-bk="folder">Open the backups folder</button></div>
    <p id="bkmsg" style="font-size:13px;margin:8px 0 0" hidden></p><div id="bklist"></div>`;
  body.appendChild(box);
}
const bkMsg = (t, bad) => { const m = $('#bkmsg'); if (m && adminOpen()) { m.hidden = false; m.className = bad ? 'bad' : ''; m.textContent = t; } else toast(t); };
async function restoreEverything() {
  const pick = await bridge.call('backup:pick'); if (!pick) return;
  if (!(await askConfirm({ title: 'Restore from this backup?', body: `${pick.summary}\n\nEvery Riyeser program in it goes back to how it was then. A copy of everything as it is now is saved first ("before restore"). Close the other Riyeser programs; Riyeser Central restarts.`, ok: 'Restore and restart' }))) return;
  const r = await bridge.call('backup:restoreAll', pick.file);
  if (!r.ok) { bkMsg(`${r.message} Then try again.`, true); return; }
  bkMsg('Restoring… Riyeser Central is restarting.');
}
window.RiyeserBackup = { restoreEverything: () => safe(restoreEverything) };
document.addEventListener('click', (e) => {
  const k = e.target.closest('[data-bk]'); if (!k) return;
  if (k.dataset.bk === 'all') safe(async () => { k.disabled = true; try { const r = await bridge.call('backup:all'); bkMsg(`Backed up ${r.parts.length} part${r.parts.length === 1 ? '' : 's'} into ${r.file}`); backups = await bridge.call('backup:status').catch(() => backups); renderHome(); renderAdminSection('backups'); } finally { k.disabled = false; } });
  if (k.dataset.bk === 'restore') safe(restoreEverything);
  if (k.dataset.bk === 'folder') safe(() => bridge.call('backup:folder'));
});
// after a restore, say how it went (once)
bridge.call('backup:result').then((r) => { if (r) toast(r.ok ? `Restored from your backup. What was here before is saved in ${r.before}` : `The restore didn't work: ${r.error} Nothing was changed.`); }).catch(() => {});

document.addEventListener('click', (e) => {
  if (e.target.closest('#freshgo')) return safe(freshStart);
  if (e.target.closest('#freshback')) return safe(freshBringBack);
  const b = e.target.closest('[data-fresh]'); if (!b) return;
  const a = b.dataset.fresh;
  if (a === 'go') safe(() => freshStart());
  if (a === 'close') safe(async () => {
    b.disabled = true; b.textContent = 'Closing…';
    try { const r = await bridge.call('fresh:close'); await freshStart(r.message || ''); } finally { if (b.isConnected) { b.disabled = false; b.textContent = 'Close them for me'; } }
  });
  if (a === 'cancel') freshReset();
  if (a === 'restore') safe(() => freshRestore(b.dataset.id));
});

// ---------- updates (Admin panel → Updates; a tile's ⋯ → Update) ----------
let versions = null;
let updFailed = null;   // the last Update all that didn't finish: { ids, failed: [{ name, message, fix }] } (Try again, Get help)
const updBoxes = () => ['#updates', '#updpbanner'].map((q) => $(q)).filter(Boolean);
// 1.14.1 (owner): while Update all runs, each program's row says where it is (update-progress events), and keeps
// "✓ Done (2.14.0)" or "Couldn't update" with Try again afterwards; rows being updated can't be pressed again.
let updRows = {};
const updBusyRow = (id) => !!updRows[id] && !['done', 'failed'].includes(updRows[id].stage);
function updRowCell(id, usual) {
  const p = updRows[id]; if (!p) return usual;
  const [t, tone] = L9.updateRowState(p);
  if (p.stage === 'failed' && p.reason !== 'waiting') return `<span class="bad">${esc(t)}</span> <button class="lnk" data-updone="${esc(id)}"${updating ? ' disabled' : ''}>Try again</button>${p.message ? `<small class="uwhy">${esc(p.message)}${p.fix ? ` ${esc(p.fix)}` : ''}</small>` : ''}`;
  return `<span class="${tone || 'lbl'}">${esc(t)}</span>`;
}
const updAllText = () => L9.updateAllLabel(updRows, updating, (upd.updates || []).map((u) => u.id)) || 'Update all';
function updRowsPaint() {
  for (const [id] of Object.entries(updRows)) {
    document.querySelectorAll(`[data-updst="${id}"]`).forEach((c) => { c.innerHTML = updRowCell(id, c.innerHTML); });
    // a row being updated (or done) has no Update button: it says where it is instead
    document.querySelectorAll(`button[data-updone="${id}"]:not(.lnk)`).forEach((b) => { b.disabled = updating || updBusyRow(id); b.hidden = updBusyRow(id) || updRows[id].stage === 'done'; });
  }
  const label = updAllText();
  document.querySelectorAll('button[data-updall]').forEach((b) => { b.textContent = label; b.disabled = updating || label === 'All up to date'; });
}
function updFailHtml(f) {
  const real = f.failed.filter((x) => x.reason !== 'waiting'); const wait = f.failed.filter((x) => x.reason === 'waiting');
  const title = real.length === 1 ? `${real[0].name} didn't update` : `${real.length} updates didn't finish`;
  return `<div style="font-size:24px">⚠</div><div class="grow"><b>${esc(title)}</b>
    ${real.map((x) => `<div class="lbl updfail">${real.length > 1 ? `<b>${esc(x.name)}:</b> ` : ''}${esc(x.message)}${x.fix ? ` ${esc(x.fix)}` : ''}</div>`).join('')}
    ${f.done && f.done.length ? `<div class="lbl">Updated: ${esc(f.done.join(', '))}.</div>` : ''}${wait.map((x) => `<div class="lbl">${esc(x.message)}</div>`).join('')}</div>
    <button class="go" data-updretry>Try again</button><button class="btn sm s" data-act="gethelp">Get help</button>`;
}
function renderUpdates() {
  const list = upd.updates || [];
  for (const box of updBoxes()) {
    // the Updates panel has its own list and buttons: its banner only shows progress and what didn't update
    if ((!list.length || box.id === 'updpbanner') && !updating && !updFailed) { box.hidden = true; continue; }
    box.hidden = false;
    if (updating) continue; // progress is drawn by the update-progress events
    if (updFailed) { box.innerHTML = updFailHtml(updFailed); continue; }
    box.innerHTML = `<div style="font-size:24px">⬆</div><div class="grow"><b>${list.length === 1 ? 'An update is ready' : `${list.length} updates are ready`}</b>
      <div class="lbl">${list.map((u) => `${esc(u.name)}${u.self ? ' (this app)' : ''} ${esc(u.from)} → ${esc(u.to)}`).join(' · ')}${auto && !auto.demo ? `<br>${auto.mode === 'asap' ? 'These install by themselves as soon as each program is closed.' : auto.mode === 'approve' ? 'These wait for an owner or admin to approve them.' : 'These install by themselves after work hours, while each program is closed.'}` : ''}</div></div>
      <button class="go" data-updall>Update ${list.length === 1 ? '' : 'all'}</button>`;
    if (box.id === 'updates') box.querySelector('[data-updall]').id = 'updall';
  }
}
/**
 * Update all (ids null) or some programs: the banner follows each step; a failure stays in the banner with its plain
 * reason, Try again and Get help (and in Needs attention) until it's fixed. -> the result, or null when it didn't run.
 */
async function runUpdates(ids) {
  if (updating) return null;
  updating = true; updFailed = null; updRows = {};
  for (const box of updBoxes()) {
    box.hidden = false;
    box.innerHTML = '<div style="font-size:24px">⬇</div><div class="grow"><b data-updmsg>Getting ready…</b><div class="prog"><i data-updbar></i></div><div class="lbl">Your information is kept. Programs being updated will close for a moment.</div></div>';
  }
  let r = null;
  try {
    r = await bridge.call('central:installUpdates', ids);
    if (r.restarting) { document.querySelectorAll('[data-updmsg]').forEach((m) => { m.textContent = 'Riyeser Central is restarting to finish updating…'; }); return r; }
    const failed = r.failed || [];
    if (failed.length) {
      const nm = (id) => (programs.find((p) => p.id === id) || {}).full || id;
      updFailed = { ids, failed, done: (r.done || []).map(nm) }; updError = failed.map((x) => `${x.name}: ${x.message}`).join(' ');
    } else { toast(`Updated ${r.done.length} program${r.done.length === 1 ? '' : 's'}.`); updError = ''; }
  } catch (e) {
    updFailed = { ids, failed: [{ name: 'Updates', message: e.message, fix: 'Click Try again. If it happens again, click Get help.' }] }; updError = e.message;
  } finally { updating = false; }
  // drawn now, not only after the next check: a check that fails (offline, GitHub busy) must never leave the banner on
  // its last "Downloading … 100%" (what Central 1.9.0 did)
  renderUpdates(); renderHome(); if ($('#upddlg').open) renderUpdPanel(); renderAdminSection('updates'); updRowsPaint();
  await checkForUpdates(true);
  return r;
}
// ---------- the Updates panel (avatar menu → Updates): no Admin panel needed to see or start updates ----------
const updIds = (v) => [...new Set(['central', ...Object.keys((v && v.installed) || {}), ...programs.filter((p) => p.status === 'installed').map((p) => p.id)])]
  .filter((id) => id === 'central' || programs.some((p) => p.id === id && p.status !== 'missing')).sort(byOrder);
function renderUpdPanel() {
  const v = versions || { installed: {}, latest: {} };
  if (appVersion && !(v.installed || {}).central) v.installed = { ...(v.installed || {}), central: appVersion };
  const rows = L9.updateRows({ versions: v, updates: upd.updates, ids: updIds(v), names: Object.fromEntries(programs.map((p) => [p.id, p.full || p.name])) });
  const n = rows.filter((r) => r.update).length; const line = L9.scheduleLine(auto);
  $('#updpbody').innerHTML = `<div class="tblwrap"><table class="tbl wide updtbl"><tr><th>Program</th><th>On this PC</th><th>Newest</th><th>Status</th><th></th></tr>
    ${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.installed || '—')}</td><td>${esc(r.newest || '—')}</td><td data-updst="${esc(r.id)}">${updRowCell(r.id, r.update ? '<span class="warn">Update available</span>' : r.newest ? '<span class="ok">Up to date</span>' : `<span class="lbl">${esc(r.status)}</span>`)}</td>
      <td>${r.update && !updRows[r.id] ? `<button class="btn sm s" data-updone="${esc(r.id)}"${updating || updBusyRow(r.id) ? ' disabled' : ''}>Update</button>` : ''}</td></tr>`).join('')}</table></div>
    ${line ? `<p class="lbl updsched">${esc(line)} · <button class="lnk" data-updwhen>Change</button></p>` : ''}
    <div class="row"><button class="btn sm s" data-updcheck${updating ? ' disabled' : ''}>Check now</button>${n || Object.keys(updRows).length ? `<button class="btn sm" data-updall${updating || updAllText() === 'All up to date' ? ' disabled' : ''}>${esc(updAllText())}</button>` : ''}</div>
    <p class="lbl">${upd.checkedAt ? `Checked ${esc(whenAgo(upd.checkedAt))}. ` : ''}Your information is kept when a program updates.</p>`;
}
async function openUpdates() {
  closeMenus();
  const d = $('#upddlg'); renderUpdates(); renderUpdPanel(); if (!d.open) d.showModal();
  [versions, auto] = await Promise.all([bridge.call('central:versions', false).catch(() => versions), bridge.call('central:autoUpdate').catch(() => auto)]);
  renderUpdates(); renderUpdPanel();
}
/**
 * "Update now?" each time Update or Update all is pressed: Update now, Set a time… (Tonight, or a time picked) or
 * Cancel. During work hours a person who isn't an owner or admin unlocks 🔒 Admin first (central:updateGate).
 * -> 'now' (go ahead), 'scheduled' or null.
 */
function askUpdate(ids) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog'); d.className = 'licdlg askdlg upconfirm';
    let answer = null; let scheduled = '';
    const ask = () => {
      d.innerHTML = `<div class="askbody"><h2>Update now?</h2><p>The programs being updated will close for about a minute. Save your work first.</p><div class="werr" data-uperr hidden role="alert"></div>
        <div class="wrow"><button class="btn s" data-upconfirm="cancel">Cancel</button><button class="btn s" data-upconfirm="later">Set a time…</button><button class="btn" data-upconfirm="now">Update now</button></div></div>`;
      d.querySelector('[data-upconfirm="now"]').focus();
    };
    const later = () => {
      const t = new Date(Date.now() + 3600000); const hh = String(t.getHours()).padStart(2, '0');
      d.innerHTML = `<div class="askbody"><h2>When should it update?</h2>
        <label class="setrow"><input type="radio" name="upwhen" value="tonight" checked><span><b>Tonight (after hours)</b><small>${esc(L9.scheduleLine({ ...(auto || {}), mode: 'outside', inWork: true, tonight: null }).replace('Automatic updates: tonight, ', 'Tonight, '))}</small></span></label>
        <label class="setrow"><input type="radio" name="upwhen" value="at"><span><b>At a time</b><small><input type="time" data-uptime value="${hh}:00" aria-label="Update at"></small></span></label>
        <div class="werr" data-uperr hidden role="alert"></div>
        <div class="wrow"><button class="btn s" data-upconfirm="back">Back</button><button class="btn" data-upconfirm="schedule">Schedule</button></div></div>`;
      d.querySelector('[data-uptime]').addEventListener('focus', () => { d.querySelector('input[value=at]').checked = true; });
    };
    const err = (m) => { const e = d.querySelector('[data-uperr]'); e.textContent = m; e.hidden = false; };
    d.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-upconfirm]'); if (!b) return;
      const k = b.dataset.upconfirm;
      if (k === 'cancel') { d.close(); return; }
      if (k === 'later') { later(); return; }
      if (k === 'back') { ask(); return; }
      if (k === 'now') {
        const g = await bridge.call('central:updateGate').catch(() => ({}));
        if (g.needsAdmin && !(await adminReady())) {
          err('It’s work hours, so an owner or admin approves updates. Unlock the Control centre and press Update now again, or pick a time after work with Set a time…');
          const row = d.querySelector('.wrow'); if (!row.querySelector('[data-upconfirm="unlock"]')) row.insertAdjacentHTML('afterbegin', '<button class="btn s" data-upconfirm="unlock">Unlock the Control centre</button>');
          return;
        }
        answer = 'now'; d.close(); return;
      }
      if (k === 'unlock') { d.close(); openAdmin('updates'); return; }
      if (k === 'schedule') {
        const at = d.querySelector('input[name=upwhen]:checked').value === 'at' ? (() => {
          const [h, m] = (d.querySelector('[data-uptime]').value || '23:00').split(':').map(Number); const x = new Date(); x.setHours(h, m, 0, 0);
          if (x.getTime() < Date.now() - 60000) x.setDate(x.getDate() + 1);   // earlier than now: tomorrow at that time
          return x.getTime(); })() : 0;
        try { auto = await bridge.call('central:scheduleUpdates', ids, at); } catch (x) { err(x.message); return; }
        scheduled = L9.scheduleLine(auto); answer = 'scheduled'; d.close();
      }
    });
    d.addEventListener('close', () => { d.remove(); if (scheduled) { toast(scheduled); renderHome(); if ($('#upddlg').open) renderUpdPanel(); } resolve(answer); });
    ask(); document.body.appendChild(d); d.showModal(); d.querySelector('[data-upconfirm="now"]').focus();
  });
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-updall]')) { safe(async () => { if (await askUpdate(null) === 'now') await runUpdates(null); }); return; }
  const one = e.target.closest('[data-updone]');
  if (one) { const id = one.dataset.updone; safe(async () => { if (await askUpdate([id]) === 'now') await runUpdates([id]); }); return; }
  if (e.target.closest('[data-updcheck]')) { if (!updating) updRows = {}; safe(async () => { versions = await bridge.call('central:versions', true); await checkForUpdates(true, false); renderUpdPanel(); }); return; }
  if (e.target.closest('[data-updwhen]')) { $('#upddlg').close(); openAdmin('updates'); return; }
  if (e.target.closest('[data-updretry]')) { const ids = updFailed && updFailed.ids; updFailed = null; safe(() => runUpdates(ids || null)); }
});
async function checkForUpdates(force, quiet = true) {
  try { upd = await bridge.call('central:updates', force); } catch (e) { if (!quiet) toast(e.message); return; }
  (upd.updates || []).sort((a, b) => byOrder(a.id, b.id));
  renderUpdates(); renderHome(); if ($('#upddlg') && $('#upddlg').open) renderUpdPanel();
  if (adminOpen()) { versions = await bridge.call('central:versions', false).catch(() => versions); renderAdminSection('updates'); }
  if (!quiet) toast(upd.updates.length ? `${upd.updates.length} update${upd.updates.length === 1 ? '' : 's'} available.` : upd.note || 'Everything is up to date.');
}
bridge.on('update-progress', (p) => {
  if (p && p.id) { updRows[p.id] = { ...(updRows[p.id] || {}), ...p }; updRowsPaint(); }
  // Update now from a program's own Help → Updates (not Update all here): once it has finished, Central's lists catch up
  if (p && p.from === 'program' && !updating && ['done', 'failed'].includes(p.stage) && (p.index || 1) >= (p.total || 1)) {
    safe(async () => { versions = await bridge.call('central:versions', true).catch(() => versions); await checkForUpdates(true); updRowsPaint(); });
  }
  const tl = document.querySelector(`#tiles [data-tile="${p.id}"] .tl`);
  if (tl && updatingIds.has(p.id)) tl.textContent = p.stage === 'downloading' ? `Updating… ${Math.round(p.pct * 100)}%` : p.stage === 'failed' ? 'Didn\'t update' : p.stage === 'done' ? `Updated${p.version ? ` to ${p.version}` : ''}` : p.stage === 'queued' ? 'Waiting…' : 'Updating…';
  if (p.stage === 'queued') return;   // "Getting ready…" until the first one starts
  document.querySelectorAll('[data-updmsg]').forEach((m) => { m.textContent = `${p.total > 1 ? `${updAllText()} ` : ''}${L9.updateStep(p)}`; });
  document.querySelectorAll('[data-updbar]').forEach((b) => { b.style.width = `${Math.round((p.stage === 'downloading' ? p.pct : 1) * 100)}%`; });
});

// ---------- demo mode: practice data for Sample Trading Co (%APPDATA%\Riyeser\demo.json) ----------
let demoState = { on: false };
function renderDemo() {
  const bar = $('#demobar'); const html = window.RiyeserDemo.bannerHtml(demoState);
  bar.hidden = !html; bar.innerHTML = html;
  document.body.classList.toggle('demo', !!demoState.on);
}
async function loadDemo() { try { demoState = await bridge.call('demo:get'); } catch { demoState = { on: false }; } renderDemo(); renderHome(); return demoState; }
function demoNote(msg) { demoMsg = msg || ''; renderHome(); }
// A plain yes/no box with real button words (not the browser's OK/Cancel). Resolves true only for the yes button.
function askConfirm({ title, body, ok, cancel = 'Cancel' }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog'); d.className = 'licdlg askdlg';
    d.innerHTML = `<div class="askbody"><h2>${esc(title)}</h2><p style="white-space:pre-line">${esc(body)}</p>
      <div class="wrow"><button class="btn s" value="no">${esc(cancel)}</button><button class="btn" value="yes">${esc(ok)}</button></div></div>`;
    let answer = false;
    d.addEventListener('click', (e) => { const b = e.target.closest('button[value]'); if (b) { answer = b.value === 'yes'; d.close(); } });
    d.addEventListener('close', () => { d.remove(); resolve(answer); });
    document.body.appendChild(d); d.showModal(); d.querySelector('button[value="no"]').focus();   // Enter on its own never says yes
  });
}
// Demo mode only ever starts here, after "Turn on demo mode?" is answered yes. true when it was turned on.
async function startDemo() {
  const T = window.RiyeserDemo.TEXT;
  if (!(await askConfirm({ title: T.confirmTitle, body: T.confirmBody, ok: T.confirmOk, cancel: T.confirmCancel }))) return false;
  await bridge.call('demo:start', { confirmed: true });
  await loadDemo(); await safe(refresh);
  toast(`Demo mode is on. Open any program to explore ${window.RiyeserDemo.BUSINESS}.`);
  return true;
}
async function leaveDemo(retry) {
  const r = await bridge.call('demo:leave');
  const m = window.RiyeserDemo.leaveMessage(r);
  demoNote(m.ok ? '' : m.text);
  toast(m.ok ? (retry ? 'The practice data is put away.' : m.text) : m.text);
  await bridge.call('admin:lock').catch(() => null);
  await loadDemo(); await safe(refresh);
  // never set up a company: offer the normal set-up now
  if (r.neverSetUp && !retry && window.RiyeserCompany) window.RiyeserCompany.offerSetup();
}
window.RiyeserCentralDemo = { startDemo, loadDemo, askConfirm, state: () => demoState };
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-demo]'); if (!b) return;
  const a = b.dataset.demo; const T = window.RiyeserDemo.TEXT;
  if (a === 'try') safe(async () => { closeAdmin(); await startDemo(); });
  if (a === 'leave') safe(async () => { if (await askConfirm({ title: 'Leave demo mode?', body: T.confirmLeave, ok: 'Leave demo mode' })) { closeAdmin(); await leaveDemo(false); } });
  if (a === 'retry') safe(() => leaveDemo(true));
});

// ---------- Get help → Report an issue: a small in-page dialog (never the browser's pop-ups) ----------
// The person picks the program, says what happened and whether work is blocked, and sees exactly what technical details
// will be sent (the log lines open underneath). Central makes those details once; Send sends them as shown.
async function reportIssue(opts = {}) {
  document.querySelectorAll('dialog.supdlg').forEach((x) => x.remove());
  const d = document.createElement('dialog'); d.className = 'licdlg supdlg'; d.setAttribute('aria-label', 'Report an issue');
  document.body.appendChild(d); d.addEventListener('close', () => d.remove());
  const head = '<h2 class="lichead">Report an issue <button class="x" data-sup="close" aria-label="Close">✕</button></h2>';
  // opened from a problem (e.g. Online connections): the program and the error are filled in, the log goes with it
  let st = await bridge.call('support:prepare', opts.product || null);
  if (!st.signedIn) {
    d.innerHTML = `${head}<div class="supbody"><div class="supstate"><span class="big">🔑</span><div><b>Sign in with your Riyeser account first</b>
      So we know which business it's for and can reply to you. Use the same email and password as riyeser.com.</div></div>
      <div class="wrow"><button class="btn s" data-sup="close">Cancel</button><button class="btn" data-w="link" data-sup="close">Sign in</button></div></div>`;
    d.addEventListener('click', (e) => { if (e.target.closest('[data-sup=close]')) d.close(); });
    d.showModal(); return;
  }
  const form = { product: opts.product || '', what: opts.what || '', blocked: null, error: opts.error || '' };
  const draw = (note = '') => {
    const pv = st.preview || [];
    d.innerHTML = `${head}<form class="supbody" id="supf">${note}
      <p class="lbl">For ${esc(st.business || 'your business')}. We'll reply by email and on riyeser.com.</p>
      <label class="wf"><span>Which program?</span><select name="product" required><option value="">Choose…</option>${st.products.map((p) => `<option value="${esc(p.id)}"${p.id === form.product ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label class="wf"><span>What happened?</span><textarea name="what" rows="3" maxlength="4000" required placeholder="e.g. The payroll export stops at about 90% with “Export timed out”">${esc(form.what)}</textarea></label>
      <fieldset class="supyn"><legend>Is your work blocked?</legend><label><input type="radio" name="blocked" value="yes"${form.blocked === true ? ' checked' : ''}> Yes</label><label><input type="radio" name="blocked" value="no"${form.blocked === false ? ' checked' : ''}> No</label></fieldset>
      <label class="wf"><span>Error message or code <small>(optional)</small></span><input name="error" maxlength="300" value="${esc(form.error)}"></label>
      ${st.diag ? `<div class="suppv" id="suppv"><b>What we'll send with it</b><table>${pv.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(k === 'When' ? new Date(v).toLocaleString() : v)}</td></tr>`).join('')}</table>
        ${st.diag.log_lines ? `<details id="suplog"><summary>Show the log lines (${st.diag.log_lines.split('\n').length})</summary><pre>${esc(st.diag.log_lines)}</pre></details>` : ''}
        <p class="muted">Only technical details. Never your invoices, payroll, customers, files or messages. Emails, long numbers and anything after “password” are hidden.</p></div>`
        : '<p class="muted">Choose the program to see the technical details we\'ll send with it.</p>'}
      <div id="superr"></div><div class="wrow"><button type="button" class="btn s" data-sup="close">Cancel</button><button class="btn" id="supsend"${st.diag ? '' : ' disabled'}>Send report</button></div></form>`;
    const f = d.querySelector('#supf');
    const keep = () => { const x = new FormData(f); form.what = String(x.get('what') || ''); form.error = String(x.get('error') || ''); const b = x.get('blocked'); form.blocked = b ? b === 'yes' : null; };
    f.addEventListener('input', keep);
    f.product.onchange = async () => { keep(); form.product = f.product.value; st = await bridge.call('support:prepare', form.product || null); draw(); };
    f.onsubmit = async (e) => { e.preventDefault(); keep(); const err = d.querySelector('#superr'); const btn = d.querySelector('#supsend');
      if (!form.what.trim()) { err.innerHTML = '<div class="werr">Say what happened.</div>'; return; }
      if (form.blocked === null) { err.innerHTML = '<div class="werr">Choose whether your work is blocked: Yes or No.</div>'; return; }
      btn.disabled = true; btn.textContent = 'Sending…';
      try {
        const r = await bridge.call('support:send', st.token, { what_happened: form.what, blocked: form.blocked, error_text: form.error });
        d.innerHTML = `${head}<div class="supbody"><div class="supstate ok"><span class="big">✅</span><div><b>Thanks — your request number is ${esc(r.ref)}.</b> Reference ${esc(r.diag_ref)}.
          <div>We'll reply by email and on riyeser.com under “Your help requests”.</div></div></div>
          <div class="wrow"><button class="btn s" data-sup="close">Done</button><button class="btn" data-sup="open" data-ref="${esc(r.ref)}">Open it on riyeser.com</button></div></div>`;
      } catch (x) { btn.disabled = false; btn.textContent = 'Send report'; err.innerHTML = `<div class="werr">${esc(x.message)}</div>`; }
    };
  };
  d.addEventListener('click', (e) => { if (e.target.closest('[data-sup=close]')) d.close();
    const o = e.target.closest('[data-sup=open]'); if (o) { safe(() => bridge.call('support:open', o.dataset.ref)); d.close(); } });
  draw(); d.showModal(); (form.product ? d.querySelector('textarea') : d.querySelector('select')).focus();
}
window.RiyeserCentralReport = { reportIssue };

// ---------- licence: one free 90-day trial, then one licence for every Riyeser program ----------
let lic = null;
if (bridge && bridge.on) bridge.on('licence-changed', () => loadLicence());
// a program's "Linked to Riyeser" page asked for Your account (Link this PC / Change)
if (bridge && bridge.on) bridge.on('central:open', (v) => { if (v === 'company') setView('company'); });
async function loadLicence() { try { lic = await bridge.call('central:licence'); } catch { lic = null; } renderLicence(); }
function licLine(s) {
  if (!s) return 'Licence';
  if (s.online) return s.online.stale ? 'Plan needs checking' : 'Your plan';
  if (s.mode === 'trial') return `Free trial · ${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'} left`;
  if (s.mode === 'licensed') return `Licensed${s.plan ? ` · ${s.plan}` : ''}`;
  return 'Licence needed';
}
// the paid programs' tiles say where they stand on the plan; anything that stops work is under "Needs attention"
function renderLicence() { if (today) renderHome(); if (adminOpen() && cc.state.sec === 'applications') renderAdmin(); }
function openPlan(o) {
  const icon = { ok: '✅', trial: '🎁', warn: '⏳', bad: '⛔' };
  $('#licbody').innerHTML = `<div class="state${o.stale ? ' bad' : ''}"><span class="big">${o.stale ? '🔑' : '🏢'}</span><div><b>Your Riyeser plan${o.companyCode ? ` · ${esc(o.companyCode)}` : ''}</b>
      ${o.stale ? esc(o.message) : 'Set by Riyeser for your whole company. Every Riyeser program on this PC follows it.'}</div></div>
    <ul class="planrows">${o.rows.map((r) => `<li class="t-${r.tone}"><span>${icon[r.tone] || ''}</span><b>${esc(r.name)}</b><span class="pt">${esc(r.text)}</span>${r.locked ? `<span class="lk">${esc(r.locked)}</span>` : ''}</li>`).join('')
      || '<li><span></span><b>No paid programs yet</b><span class="pt">Central, Desk Assistant, Invoices and PDF are free.</span></li>'}</ul>
    <p class="planmeta">Users: ${o.seatsIncluded} included in each paid program${o.extraUsers ? ` + ${o.extraUsers} extra` : ''}${o.usersUsed != null ? ` (${o.usersUsed} in use)` : ''} · Companies in Accounting: ${1 + o.extraCompanies} (1 included${o.extraCompanies ? ` + ${o.extraCompanies} extra` : ''})
      · Billed ${o.billing === 'yearly' ? 'yearly' : 'monthly'}${o.earlyBird ? ' · 🐣 early bird' : ''}</p>
    <p class="muted">Last checked ${esc(o.checkedAgo)}. Works offline for 30 days between checks.</p>
    <div class="row"><button class="btn" data-lic="refresh">Check now</button>${o.rows.some((r) => r.locked) ? '<button class="btn" data-lic="home">Open Riyeser home</button>' : ''}<button class="btn s" data-lic="buy">See plans</button></div>
    <p class="muted">Central, Desk Assistant, Invoices and PDF are always free. To add or change a paid program, use Add to my plan on your Riyeser home page.</p>`;
  $('#licdlg').showModal();
}
function openLicence() {
  closePop();
  if (lic && lic.online) return openPlan(lic.online);
  const s = lic || {}; const body = $('#licbody');
  const state = s.mode === 'licensed'
    ? `<div class="state"><span class="big">✅</span><div><b>Licensed${s.plan ? ` — ${esc(s.plan)}` : ''}</b>${s.email ? `${esc(s.email)} · ` : ''}key ${esc(s.key || '')}<div>Companies in Riyeser Accounting: ${1 + (s.extraCompanies || 0)} (1 included${s.extraCompanies ? ` + ${s.extraCompanies} extra` : ''})</div><div class="muted">Checked ${s.checkedAt ? new Date(s.checkedAt).toLocaleDateString() : '—'}. Works offline; it's re-checked now and then when you're online.</div></div></div>`
    : s.mode === 'trial'
      ? `<div class="state"><span class="big">🎁</span><div><b>Free trial — ${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'} left</b>Every paid Riyeser program is free until ${new Date(s.trialEnds).toLocaleDateString()}. No card needed.</div></div>`
      : `<div class="state bad"><span class="big">🔑</span><div><b>Licence needed</b>${esc(s.message || '')}</div></div>`;
  body.innerHTML = `${state}
    ${s.mode === 'licensed' ? `<div class="row"><button class="btn s" data-lic="remove">Remove licence from this PC</button><button class="btn s" data-lic="buy">Manage plan</button></div>
      <p class="muted">Removing frees this computer's place so you can use the licence on another PC.</p>`
    : LUI.signInHtml(s, esc, false)}`;
  $('#licdlg').showModal();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-lic]'); if (!b) return;
  const a = b.dataset.lic;
  if (a === 'open') openLicence();
  if (a === 'buy') safe(() => bridge.call('central:buy'));
  if (a === 'home') safe(() => bridge.call('central:home'));
  if (a === 'refresh') safe(async () => { b.disabled = true; try { lic = await bridge.call('central:licenceRefresh'); renderLicence(); if (lic && lic.online) openPlan(lic.online); toast(lic && lic.online && !lic.online.stale ? 'Plan checked' : 'Couldn\'t reach Riyeser right now. Try again when you\'re online.'); } finally { b.disabled = false; } });
  if (a === 'signin') { $('#licdlg').close(); $('#qclear').click(); setView('company'); }   // Your account's Riyeser account sign-in
  if (a === 'remove') safe(async () => { if (!(await askConfirm({ title: 'Remove the licence from this PC?', body: 'You can type the licence key in again any time.', ok: 'Remove it' }))) return; lic = await bridge.call('central:licenceRemove'); renderLicence(); openLicence(); });
});

// ---------- search: programs and their jobs, customers, files (one box) ----------
const finder = { q: '', type: null, year: null, kind: null };
let searchSeq = 0;
async function runSearch() {
  const active = finder.q.trim() || finder.type || finder.year || finder.kind;
  if (active) closeAdmin();
  $('#results').hidden = !active; $('#home').hidden = !!active || view !== 'home'; $('#appsv').hidden = !!active || view !== 'apps'; $('#qclear').hidden = !active;
  closePop(); closeMenus();
  if (!active) return;
  const seq = ++searchSeq;
  const local = L9.searchLocal(finder.q, tileList);
  const acc = hasAcc() || has('invoices');
  const [people, r] = await Promise.all([
    acc && finder.q.trim().length > 1 && !finder.type && !finder.year && !finder.kind ? bridge.call('central:customers', finder.q).catch(() => []) : [],
    has('desk') ? bridge.call('search:find', { ...finder, limit: 150 }) : null,
  ]);
  if (seq !== searchSeq) return;   // a newer search is on its way
  const chipRow = (label, key, counts, order) => {
    const entries = Object.entries(counts).sort(order);
    if (!entries.length) return '';
    return `<div class="frow"><span class="flabel">${label}</span>${finder[key] ? `<button class="fchip on" data-f="${key}" data-v="">${esc(finder[key])} ✕</button>` : entries.slice(0, 20).map(([v, n]) => `<button class="fchip" data-f="${key}" data-v="${esc(v)}">${esc(v)} <span class="muted">${n}</span></button>`).join('')}</div>`;
  };
  const progRow = (x) => {
    const p = programs.find((q) => q.id === x.id) || { id: x.id, name: x.title };
    const attrs = x.kind === 'add' ? 'data-view="apps"' : x.kind === 'want' ? `data-install="${esc(x.id)}"` : x.act ? `data-act="${esc(x.act)}"` : x.id === 'team' && x.kind === 'program' ? 'data-act="team"' : `data-open="${esc(x.id)}" data-page="${esc(x.page || '')}"`;
    return `<button class="sres" ${attrs}>${x.kind === 'add' ? `<span class="sico">${icon('plus', 18)}</span>` : logo(p, 28)}<span class="grow"><b>${esc(x.title)}</b><small>${esc(x.sub || '')}</small></span><span class="go">Open</span></button>`;
  };
  const sections = [];
  if (local.length) sections.push(`<div class="panel rlist"><h3 class="rh">Programs</h3>${local.map(progRow).join('')}</div>`);
  if (people.length) sections.push(`<div class="panel rlist"><h3 class="rh">Customers</h3>${people.map((c) => `<button class="sres" data-open="${esc(accId() || 'invoices')}"><span class="sico">${icon('user', 18)}</span><span class="grow"><b>${esc(c.name)}</b><small>${esc([c.contact, c.email, c.phone].filter(Boolean).join(' · ') || 'Customer')}</small></span><span class="go">Open ${esc((programs.find((p) => p.id === (accId() || 'invoices')) || {}).name || '')}</span></button>`).join('')}</div>`);
  if (r) {
    sections.push(`<div class="filters">${chipRow('Type', 'type', r.facets.type, (a, b) => b[1] - a[1])}${chipRow('Year', 'year', r.facets.year, (a, b) => b[0].localeCompare(a[0]))}${chipRow('Kind', 'kind', r.facets.kind, (a, b) => b[1] - a[1])}</div>
    <div class="panel rlist"><h3 class="rh">Files <span class="lbl">${r.total.toLocaleString()} match${r.total === 1 ? '' : 'es'}${r.total > r.results.length ? ` — showing the best ${r.results.length}` : ''}</span></h3>
    ${r.results.length ? r.results.map((x) => `<div class="res">${fileIcon(x.name)}<div class="grow"><b>${esc(x.name)}</b>${x.formerNames.length ? ` <span class="lbl">· used to be ${esc(x.formerNames[x.formerNames.length - 1])}</span>` : ''}
        <div style="margin:3px 0"><span class="pill2">${esc(x.type)}</span><span class="pill2">${esc(x.year)}</span><span class="pill2">${esc(x.kind)}</span>${x.company ? `<span class="pill2">${esc(x.company)}</span>` : ''}</div>
        <div class="p">${esc(short(x.dir))}${x.snippet ? ` · …${esc(x.snippet)}…` : ''}</div></div>
        <button data-file="${esc(x.path)}">Open</button><button data-reveal="${esc(x.path)}">Show</button></div>`).join('')
      : `<div class="lbl" style="padding:4px 0 14px">No files match.${today && today.documents ? ' Search covers the documents in Riyeser Documents.' : ' If you just saved it, open Desk Assistant → Find a file → “Re-scan my folders”.'}</div>`}</div>`);
  } else if (!local.length && !people.length) {
    sections.push(`<div class="panel rlist"><p class="lbl" style="padding:14px 0">Nothing matches “${esc(finder.q)}”.${has('desk') ? '' : ' To search your files too, add Riyeser Documents.'}</p></div>`);
  }
  $('#results').innerHTML = `<div class="rtop"><h2>Results for “${esc(finder.q.trim() || 'your filters')}”</h2><button class="lnk" id="rclose">Back to your programs</button></div>${sections.join('')}`;
}

// ---------- the Control centre (owner or admin + two-step code; locks again after 15 minutes without use) ----------
// It was the 🔒 Admin pop-up. Same lock; now a full page with the left menu Overview, People,
// Applications, Communications, Devices (PCs, Updates, Backups), Security (with the Audit log), Monitoring, Billing
// (the owner only) and Settings (Online connections, Branches & relay, and this PC: Demo mode, Fresh start, Advanced).
// control-centre.js draws it (the same file as riyeser.com/link); this is where its facts come from and what its
// buttons do here. Everything about the business is read and changed through admin:business / admin:act, with the
// unlocked person's own Riyeser session: the server checks every one again.
const CCX = window.RiyeserCC;
let adm = { state: null, biz: null, bizAt: 0, step: null, msg: '' };
const adminOpen = () => !$('#ccv').hidden;
let ccPrices = null;
let ccViewPref = ''; try { ccViewPref = localStorage.getItem('cc-view') || ''; } catch { /* storage unavailable */ }
/** Who is looking, for control-centre.js. Staff never get past the lock, so they see none of it. */
// The office phones on this PC (central/phones.js): kept fresh while the Control centre is open
let phonesState = null;
// While this PC runs the phones: the phone system's own status (link:status), the branches checklist (link:relay-checks,
// read when Sites & relay is opened) and the by-hand settings last asked for (Add phone). For Communications' own tabs.
let phoneSys = null; let relayChecks = null; let relayLoading = false;
async function loadPhones(redraw = true) {
  try { phonesState = await bridge.call('phones:state'); } catch { phonesState = null; }
  if (phonesState && phonesState.running) { try { phoneSys = await bridge.call('link:status'); } catch { phoneSys = null; } }
  else { phoneSys = null; relayChecks = null; }
  if (redraw && typeof cc !== 'undefined' && cc && !$('#ccroot').hidden) cc.draw({ keep: true });
}
async function loadRelayChecks(force = false) {
  if (!phonesState || !phonesState.running || relayLoading) return;
  relayLoading = true;
  try { relayChecks = await bridge.call('link:relay-checks', !!force); } catch { relayChecks = { unused: false, steps: [], summary: { cls: 'warn', text: 'Couldn’t check just now' } }; }
  relayLoading = false;
  if (typeof cc !== 'undefined' && cc && !$('#ccroot').hidden) cc.draw({ keep: true });
}
if (bridge && bridge.on) bridge.on('phones:changed', () => loadPhones());
function ccCtx() {
  const a = who(); const s = adm.state || {}; const b = adm.biz || {};
  const biz = a.who !== 'individual' && !!(a.linked || a.demo);
  // a viewer (not the owner or an admin; People → Access lets them see the shops): Shops only, as Riyeser online allows
  return { host: 'central', admin: !!s.open && s.level !== 'viewer', viewer: !!s.open && s.level === 'viewer', perms: s.perms || null, accessRole: s.accessRole || '', owner: biz ? s.role === 'owner' : true, biz, online: biz && !!b.online, locked: !!s.needed, offlineLevel: s.level === 'offline',
    viewPref: ccViewPref, hasLinkOffice: has('linkoffice'), prices: ccPrices || {}, now: Date.now(), demo: !!demoState.on, phones: phonesState,
    phoneSys, relayChecks, phonesUi: window.CCPhones || null, shops: !!(b.shops && (b.shops.sites || []).length) };
}
/** What control-centre.js draws: the business (from Riyeser online, null parts when it couldn't be read) and this PC. */
function ccModel() {
  const a = who(); const co = coState(); const c = co.company || {}; const b = adm.biz || {};
  const v = versions || { installed: {}, latest: {} };
  const mine = programs.filter((p) => p.status !== 'missing');
  // not on this PC yet (Applications → On this PC offers Install for these; owner, 7 Dec 2026)
  const notHere = programs.filter((p) => p.status === 'missing' && !(p.id === 'accounting-basics' && has('accounting')));
  const list = [{ id: 'central', name: 'Riyeser Central', version: appVersion || v.installed.central || '' }, ...mine.map((p) => ({ id: p.id, name: p.full || p.name, version: v.installed[p.id] || '' })),
    ...notHere.map((p) => ({ id: p.id, name: p.full || p.name, version: '', missing: true }))]
    .map((p) => ({ ...p, latest: (v.latest || {})[p.id] || '', update: (upd.updates || []).some((u) => u.id === p.id) }));
  const att = attentionItems();
  const GO = { online: 'settings:online', updates: 'devices:updates', backup: 'devices:backups' };
  const last = backups && backups.backups && backups.backups[0] ? backups.backups[0].when : null;
  const ready = (upd.updates || []).length;
  const checks = [
    { title: 'Updates', detail: ready ? `${ready} ready. ${L9.scheduleLine(auto) || ''}`.trim() : upd.checkedAt ? `Up to date · checked ${whenAgo(upd.checkedAt).toLowerCase()}` : 'Up to date', tone: ready ? 'warn' : 'ok', go: 'devices:updates', label: 'Updates' },
    { title: 'Backups', detail: last ? `Last backup ${whenAgo(last).toLowerCase()}. Every day, the last 30 kept.` : 'The first backup is made a minute or two after Riyeser Central starts.', tone: last && Date.now() - new Date(last).getTime() < 7 * 86400000 ? 'ok' : 'warn', go: 'devices:backups', label: 'Backups' },
    ...(a.who !== 'individual' && (a.linked || a.demo) ? [{ title: 'Online connections', detail: sync && sync.view === 'problem' ? sync.message || 'Needs a look' : sync && sync.syncing ? 'Bringing in what your website sends' : 'Off on this PC, or not set up', tone: sync && sync.view === 'problem' ? 'bad' : 'ok', go: 'settings:online', label: 'Open' }] : []),
    ...att.filter((x) => !['online', 'updates', 'backup'].includes(x.id) && !/^auto-/.test(x.id)).map((x) => ({ title: x.title, detail: x.detail || '', tone: 'warn', state: 'Needs a look' })),
  ];
  const thisPc = { central: appVersion, programs: list, licence: `${licLine(lic)}.`, updates: { ready, line: L9.scheduleLine(auto) || '' }, backups: { last },
    attention: att.map((x) => ({ id: x.id, title: x.title, detail: x.detail || '', go: GO[x.id] || (/^auto-/.test(x.id) ? 'devices:updates' : 'monitoring'), label: 'See' })), checks };
  const local = c.name ? { name: c.name, code: c.company_code || '' } : null;
  const me = b.me || { name: c.your_name || '', email: (adm.state && adm.state.email) || co.signedIn || '', role: (adm.state && adm.state.role) || co.role || '' };
  return { ...b, business: b.business || (a.who === 'individual' ? null : local || (a.business ? { name: a.business } : null)), me, thisPc,
    plan: b.plan || null };
}
if (CCX.setIcons) CCX.setIcons((k) => `icons/${k}.svg`);   // Option 1 icons, shipped with Central (renderer/icons)
const ccApi = Object.fromEntries(['setAccess', 'removePerson', 'decideJoin', 'removePc', 'billingQuote', 'paypalSubscribe', 'paypalCancel', 'personInvite', 'personInviteCancel', 'setPersonAccess', 'personInviteEmail', 'personInviteResend', 'personInviteEdit', 'setMemberName',
  'shopsAck', 'siteSave', 'groupSave', 'pcJoin', 'pcLeave', 'accessRoleSave', 'accessPersonSave', 'twoStepPolicySave', 'twoStepSeen', 'linkCodeNew', 'linkDecide', 'linkSettingsSave', 'linkInviteNew', 'linkInviteEmail', 'linkInviteCancel', 'pcLinkCall', 'pcLinkSend', 'pcLinkCheck', 'pcLinkCancel'].map((n) => [n, (args) => bridge.call('admin:act', n, args || {})]));
ccApi.openManage = () => bridge.call('admin:act', 'openManage', { sandbox: !!(adm.biz && adm.biz.billing && adm.biz.billing.manageUrl === 'sandbox') });
const cc = CCX.create($('#ccroot'), {
  model: ccModel, ctx: ccCtx,
  act: (name, data, el, form) => ccAct(name, data, el, form),
  beforeRender() { document.querySelectorAll('#ccbody [data-slot]').forEach((s) => $('#ccslots').appendChild(s)); },   // this PC's own parts go back before the page is redrawn
  slot(name, el) { const s = $(`#ccslots > [data-slot="${name}"]`); if (s) el.replaceWith(s); },
  afterRender(st) { const sec = { updates: 'updates', backups: 'backups', online: 'online', thispc: 'thispc' }[st.tab]; fillSlots(st.sec, sec);
    if (st.sec === 'communications' && st.tab === 'sites' && !relayChecks) loadRelayChecks(); },
});
// the office phones' own screens: what they need from Central (cc-phones.js)
if (window.CCPhones) window.CCPhones.init({
  call: (ch, ...a) => bridge.call(ch, ...a), admin: (n, a) => bridge.call('admin:act', n, a || {}), model: () => ccModel(),
  draw: () => cc.draw({ keep: true }), toast, confirm: ({ title, body, ok, cancel }) => askConfirm({ title, body, ok, cancel: cancel || 'Cancel' }),
  reloadPhones: () => loadPhones(), reloadBiz: () => admBiz(true), loadRelay: (force) => { relayChecks = null; cc.draw({ keep: true }); return loadRelayChecks(!!force); },
  running: () => !!(phonesState && phonesState.running && phoneSys),
});
const ccAct = CCX.actions(cc, {
  api: ccApi, model: ccModel, toast,
  confirm: ({ title, body, ok, cancel }) => askConfirm({ title, body, ok, cancel: cancel || 'Cancel' }),
  reload: () => admBiz(true),
  async own(name, data, el) {
    if (adm.state && adm.state.needed) bridge.call('admin:touch').then((s) => { adm.state = s; }).catch(() => {});
    if (name === 'lock') { await admLock(); return true; }
    if (name === 'retry' && adm.state && adm.state.level === 'offline') { await admLock('Sign in with your two-step code to see everything again.'); return true; }   // back online: a full sign-in
    if (name === 'copy' || name === 'invite') { const t = name === 'copy' ? data.text : (ccModel().business || {}).code; if (!t) return true;
      await bridge.call('company:copy', t); toast(name === 'invite' ? 'Company ID copied. Give it to your staff: they ask to join, and you approve them here.' : data.what === 'link' ? 'Link code copied. Give it to the new PC by phone or text.' : data.what === 'joinlink' ? 'Join link copied. They open it, sign in or make a free account, and you approve them.' : /^https:/.test(t) ? 'Invitation link copied' : /^JOIN-/.test(t) ? 'Join code copied' : 'Company ID copied'); return true; }
    if (name === 'report') { await reportIssue(); return true; }
    // the office phones on this PC (an owner or admin, in the unlocked Control centre)
    if (name === 'phones-on') {
      if (!(await askConfirm({ title: 'Run the office phones on this PC?', body: `Riyeser Central looks after the desk phones from this PC, starts with Windows and keeps the PC awake, as Riyeser Link Office did.${phonesState && phonesState.linkOffice ? ' Riyeser Link Office stops, and its people, phones and ring groups carry straight over.' : ''} Choose the PC that is always on in the office.`, ok: 'Run the phones here' }))) return true;
      toast('Starting the office phones…'); phonesState = await bridge.call('phones:on'); cc.draw({ keep: true }); toast('The office phones run in Riyeser Central on this PC.'); return true; }
    if (name === 'phones-off') {
      if (!(await askConfirm({ title: 'Stop running the office phones here?', body: 'The desk phones stop working until another PC runs them. People, phones and ring groups are kept on this PC.', ok: 'Stop the phones here' }))) return true;
      phonesState = await bridge.call('phones:off'); cc.draw({ keep: true }); toast('The office phones have stopped on this PC.'); return true; }
    if (name === 'phones-open') { await bridge.call('phones:open'); return true; }
    // Communications: every office-phone setting is drawn and done inside the Control centre (cc-phones.js)
    if (window.CCPhones && (await window.CCPhones.act(name, data, el)) === true) return true;
    // Applications → On this PC: the same Repair, Uninstall and Install as the home screen's ⋯ menu (owner, 7 Dec 2026)
    if (name === 'app-repair' || name === 'app-uninstall') { await tileAction(name.slice(4), data.id); cc.draw({ keep: true }); return true; }
    if (name === 'app-install') { if (await installApp(data.id)) await refresh(); cc.draw({ keep: true }); return true; }
    if (name === 'phones-uninstall-lo') { await tileAction('uninstall', 'linkoffice'); await loadPhones(); return true; }
    if (name === 'gethelp') { await bridge.call('central:getHelp'); return true; }
    if (name === 'ticket-open') { await bridge.call('support:open', data.ref); return true; }
    if (name === 'link') { await bridge.call('central:team'); return true; }
    if (name === 'view-mode') { ccViewPref = data.mode === 'simple' || data.mode === 'full' ? data.mode : ''; try { localStorage.setItem('cc-view', ccViewPref); } catch { /* ignore */ } cc.draw({ keep: true }); return true; }
    return false;
  },
});
async function adminReady() { try { adm.state = await bridge.call('admin:state'); } catch { return false; } return !!adm.state.open && adm.state.level !== 'offline'; }
/** Open the Control centre at a section: a new id ("devices:updates") or one of the old Admin pop-up's (CCX.OLD_ADMIN_MAP). */
async function openAdmin(sec) {
  closePop(); closeMenus();
  try { adm.state = await bridge.call('admin:state'); } catch { adm.state = adm.state || { open: false, needed: true }; }
  await loadPhones(false);   // the office phones on this PC, for Communications
  if (!$('#results').hidden) { $('#q').value = ''; Object.assign(finder, { q: '', type: null, year: null, kind: null }); $('#results').hidden = true; $('#qclear').hidden = true; }
  $('#ccv').hidden = false; $('#main').hidden = true;
  $('#adminbtn').classList.add('on'); $('#adminbtn').setAttribute('aria-expanded', 'true');
  backupBox(); freshBox();
  if (sec) { const [s, t] = CCX.resolve(sec); Object.assign(cc.state, { sec: s, tab: t, person: '', pc: '', more: false }); }
  renderAdmin(true);
  if (!ccPrices) ccPrices = await bridge.call('admin:prices').catch(() => null);
  if (adm.state.open) { await admBiz(); if (adminOpen()) renderAdmin(); }
}
function closeAdmin() {
  if (!adminOpen()) return;
  $('#ccv').hidden = true; $('#main').hidden = false; freshReset();
  $('#adminbtn').classList.remove('on'); $('#adminbtn').setAttribute('aria-expanded', 'false');
}
function renderAdmin(focus) {
  if (!adminOpen()) return;
  const s = adm.state || { open: false, needed: true };
  $('#cclockv').hidden = !!s.open; $('#ccroot').hidden = !s.open;
  if (!s.open) {   // locked: nothing of the business stays in the page behind the lock
    document.querySelectorAll('#ccbody [data-slot]').forEach((x) => $('#ccslots').appendChild(x));
    ['#ccbody', '#ccroot [data-cc-navbox]', '#ccroot [data-cc-bar]'].forEach((q) => { $(q).innerHTML = ''; });
    return renderLockView(adm.msg);
  }
  cc.draw({ focus: !!focus, keep: !focus });
}
/** This PC's own parts, drawn into the page they sit in (they keep their ids from the Admin pop-up). */
function fillSlots(sec, tab) {
  if (sec === 'devices' && tab === 'updates') renderAdminSection('updates');
  if (sec === 'devices' && tab === 'backups') { backupBox(); renderAdminSection('backups'); }
  if (sec === 'settings' && tab === 'online') { renderAdminSection('online'); if (window.RiyeserOnlineSync) window.RiyeserOnlineSync.render(sync); }
  if (sec === 'settings' && tab === 'thispc') { freshBox(); ['demo', 'advanced'].forEach(renderAdminSection); }
}
function renderLockView(err = '') {
  const s = adm.state || {}; const co = coState(); const box = $('#cclockv');
  const email = co.role === 'owner' || co.role === 'admin' ? co.signedIn || '' : '';
  const biz = (co.company && co.company.name) || 'this business';
  if (s.pendingCode || adm.step === 'code') {
    // easier two-step: the app's code (with "Trust this PC for 30 days"), a backup code, or "Email me a code"
    const c = s.code || { windowHours: 8, email: false, backup: true }; const mode = adm.codeMode || 'app';
    const H = { app: ['Type your two-step code', 'Open your authenticator app and type the 6 numbers for Riyeser.'], backup: ['Use a backup code', 'Type one of the backup codes you saved when you turned two-step sign-in on. Each one works once.'],
      email: ['Type the emailed code', adm.emailNote || 'Sending a code to your email…'] }[mode];
    const win = { 8: '8 hours', 24: '1 day', 168: '7 days' }[c.windowHours] || `${c.windowHours} hours`;
    const alt = (m, t) => (m === mode ? '' : `<button type="button" class="linkbtn" data-admmode="${m}">${t}</button>`);
    box.innerHTML = `<div class="lockcard"><div class="lockic" aria-hidden="true">${icon('lock', 24)}</div><h2>${esc(H[0])}</h2><p class="lbl" id="admsay">${esc(H[1])}</p>
      <form id="admcodef">${mode === 'app' ? '<label class="wf"><span>Code</span><input name="code" id="admcode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required></label>'
        : mode === 'backup' ? '<label class="wf"><span>Backup code</span><input name="code" id="admcode" autocomplete="off" spellcheck="false" maxlength="12" placeholder="xxxxx-xxxxx" required></label>'
        : '<label class="wf"><span>Code from the email</span><input name="code" id="admcode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label>'}
      ${mode !== 'email' && c.windowHours > 0 && c.backup ? `<label class="ts-trust"><input type="checkbox" id="admtrust"${adm.trustTick ? ' checked' : ''}><span><b>Trust this PC for 30 days</b><small>No code on this PC for ${esc(win)} after each code. Only on a PC that’s yours.</small></span></label>` : ''}
      ${c.backup ? `<div class="ts-alts">${alt('app', 'Use my authenticator app')}${alt('backup', 'Use a backup code')}${c.email ? alt('email', 'Can’t use your app? Email me a code') : ''}${mode === 'email' ? '<button type="button" class="linkbtn" data-admresend>Send another</button>' : ''}</div>` : ''}
      ${s.demo ? '<p class="lbl">Demo mode: the code is <b>123456</b>, a backup code <b>demo2-codes</b>, the emailed code <b>246810</b>.</p>' : ''}${err ? `<div class="werr" role="alert">${esc(err)}</div>` : ''}
      <div class="wrow"><button type="button" class="btn s" data-admback>Back</button><button class="btn">Unlock</button></div></form></div>`;
    $('#admcode').focus();
    const tr = $('#admtrust'); if (tr) tr.onchange = () => { adm.trustTick = tr.checked; };
    const sendEmail = () => safe(async () => { adm.emailNote = 'Sending a code to your email…'; try { const r = await bridge.call('admin:email-send'); adm.emailNote = `We’ve emailed a code to ${r && r.to ? r.to : 'your email'}. It works for 10 minutes. Not there? Check the junk folder.`; renderLockView(); }
      catch (x) { adm.emailNote = 'The email wasn’t sent.'; renderLockView(x.message); } });
    box.querySelectorAll('[data-admmode]').forEach((x) => { x.onclick = () => { adm.codeMode = x.dataset.admmode; if (adm.codeMode === 'email') { adm.emailNote = ''; renderLockView(); sendEmail(); } else renderLockView(); }; });
    const rs = box.querySelector('[data-admresend]'); if (rs) rs.onclick = sendEmail;
    $('#admcodef').onsubmit = (e) => { e.preventDefault(); const v = $('#admcode').value; const trust = !!($('#admtrust') || {}).checked; safe(async () => {
      try {
        let r;
        if (mode === 'backup') r = await bridge.call('admin:backup', v); else if (mode === 'email') r = await bridge.call('admin:email-code', v); else r = await bridge.call('admin:code', v, { trust });
        adm.state = r; adm.step = null; adm.biz = null; adm.msg = ''; adm.codeMode = null; adm.emailNote = ''; adm.trustTick = false; renderAdmin(true);
        if (mode === 'backup' && r && r.left != null) toast(`Backup code used. ${r.left === 1 ? '1 backup code is' : `${r.left} backup codes are`} left.${r.left <= 3 ? ' Make new ones in Riyeser Link Chat (Settings → Sign-in and security).' : ''}`);
        await admBiz(true); renderAdmin();
      } catch (x) { renderLockView(x.message); } }); };
    return;
  }
  const old = $('#admunf'); const typed = old ? { email: (old.querySelector('input[name=email]') || {}).value, password: (old.querySelector('input[name=password]') || {}).value } : null;
  box.innerHTML = `<div class="lockcard"><div class="lockic" aria-hidden="true">${icon('lock', 24)}</div><h2>The Control centre is locked</h2>
    <p class="lbl">People, programs, PCs, phones, security and settings for ${esc(biz)}, in one place. The owner or an admin signs in with their Riyeser account and two-step code; so can anyone People → Access lets see the shops (they get Shops only). It locks again after 15 minutes without use.</p>
    <form id="admunf">${s.demo ? '<p class="lbl">Demo mode: just press Next, then type <b>123456</b>.</p>' : `<label class="wf"><span>Your Riyeser email</span><input name="email" type="email" autocomplete="username" required value="${esc(email)}" spellcheck="false" autocapitalize="none"></label>
      <label class="wf"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>`}
      ${err ? `<div class="werr" role="alert">${esc(err)}</div>` : ''}
      <div class="wrow"><button type="button" class="btn s" data-close>Cancel</button><button class="btn">Next</button></div></form>
    <p class="lbl locknote">No internet? The owner or admin signed in on this PC can still open this PC’s sections.</p></div>`;
  const f = $('#admunf');
  if (typed) { const em = f.querySelector('input[name=email]'); const pw = f.querySelector('input[name=password]');   // redrawn: keep what was typed
    if (em && typed.email) em.value = typed.email; if (pw && typed.password && !err) pw.value = typed.password; }
  const first = f.querySelector(email ? 'input[name=password]' : 'input'); (first || f.querySelector('.btn:not(.s)')).focus();
  f.onsubmit = (e) => { e.preventDefault(); const x = new FormData(f); safe(async () => {
    try {
      const r = await bridge.call('admin:unlock', String(x.get('email') || ''), String(x.get('password') || ''));
      adm.state = await bridge.call('admin:state'); adm.msg = '';
      if (r && r.offline) { adm.step = null; adm.biz = { online: false }; adm.bizAt = Date.now(); toast('No internet: showing this PC’s sections only.'); renderAdmin(true); return; }
      // easier two-step: a trusted PC inside its window (or two-step made optional for admins) opens without a code
      if (r && r.opened) { adm.step = null; adm.biz = null; renderAdmin(true); if (r.trusted) toast('Unlocked: this PC is trusted, so no code was needed.'); await admBiz(true); renderAdmin(); return; }
      adm.step = 'code'; adm.codeMode = null; renderLockView();
    } catch (z) { renderLockView(z.message); } }); };
}
const kv = (k, v) => `<div class="kv"><span>${esc(k)}</span><b>${v}</b></div>`;
const whenAgo = (t) => (t ? ago(new Date(t).getTime()) : '—');
async function admBiz(force) {
  const s = adm.state || {};
  if (!s.open || !s.needed) { adm.biz = null; return null; }   // a PC with no online business: only this PC's things
  if (!force && adm.biz && Date.now() - adm.bizAt < 60000) return adm.biz;
  try { adm.biz = await bridge.call('admin:business'); adm.bizAt = Date.now(); } catch { adm.biz = { online: false }; }
  return adm.biz;
}
const progName = (id) => (id === 'central' ? 'Riyeser Central' : NAMES()[id] || id);
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const WHEN = [['outside', 'Outside work hours', 'Updates install by themselves only outside the work hours below, while each program is closed.'],
  ['approve', 'Only when I approve', 'Nothing installs by itself. Install now under “Updates ready” when it suits you.'],
  ['asap', 'As soon as possible', 'Each program updates as soon as it’s closed, any time of day.']];
/** Control centre → Devices → Updates: "When to install updates", this PC's work hours, "N updates ready" and the last automatic update. */
function autoHtml(au) {
  const h = au.hours || { days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' }; const dis = au.demo ? ' disabled' : '';
  const line = au.offline ? 'No internet: sign in with your two-step code to change when updates install.' : au.demo ? 'Demo mode is on, so nothing updates by itself.' : au.last ? L9.autoLine(au.last, progName(au.last.id)) : 'Nothing updated by itself yet.';
  const n = (au.ready || []).length; const can = who().who !== 'staff';
  const ready = au.demo || (!n && !au.week) ? '' : `<div class="autoready"><div class="grow"><b>${au.week ? 'Updates have been waiting a week' : `${n} update${n === 1 ? '' : 's'} ready`}</b>
    <small>${au.week ? 'Install now or leave the PC on overnight.' : au.mode === 'approve' ? 'They wait for your approval. Open programs update once they’re closed.' : `They install by themselves after work hours (after ${esc(h.end)}). Install now, or leave them for tonight.`}</small></div>
    ${can ? `<button class="btn sm" data-autoapprove>Install now</button>${au.week ? '' : '<button class="btn sm s" data-autotonight>Tonight</button>'}` : '<small>Updates are waiting for an administrator.</small>'}</div>`;
  return `<div class="autorow"><b class="autoh">When to install updates</b>
    <div class="autowhen" role="radiogroup" aria-label="When to install updates">${WHEN.map(([v, t, d]) => `<label class="setrow"><input type="radio" name="updwhen" value="${v}"${au.mode === v ? ' checked' : ''}${dis}><span><b>${t}${v === 'outside' ? ' <span class="rec">recommended</span>' : ''}</b><small>${d}</small></span></label>`).join('')}</div>
    <div class="workh"${au.mode === 'outside' ? '' : ' hidden'}><span class="lbl">Work hours on this PC</span>
      <span class="days">${DAYS.map(([d, t]) => `<label class="day"><input type="checkbox" data-wday="${d}"${h.days.includes(d) ? ' checked' : ''}${dis}><span>${t}</span></label>`).join('')}</span>
      <span class="hrs"><input type="time" id="whstart" value="${esc(h.start)}" aria-label="Work starts"${dis}> to <input type="time" id="whend" value="${esc(h.end)}" aria-label="Work ends"${dis}></span></div>
    <p class="lbl autonote">${au.mode === 'outside' ? (au.inWork ? 'It’s work time now: updates wait until after work. ' : 'It’s outside work hours now: updates can install. ') : ''}Downloads happen in the background at any time. Nothing pops up.</p></div>
    ${ready}<p class="lbl autolast" id="admautolast">${esc(line)}</p>`;
}
async function renderAdminSection(sec) {
  if (!adminOpen() || !(adm.state && adm.state.open)) return;
  const put = (id, html) => { const el = $(`#adm-${id}`); if (el) el.innerHTML = html; };
  const thisPcOnly = adm.state.level === 'offline';   // no internet: shown, but changing a setting needs a full sign-in
  if (sec === 'updates') {
    if (!versions) versions = await bridge.call('central:versions', false).catch(() => null);
    const v = versions || { installed: {}, latest: {}, channel: 'stable' };
    const ids = [...new Set(['central', ...Object.keys(v.installed), ...programs.filter((p) => p.status === 'installed').map((p) => p.id)])].filter((id) => id === 'central' || programs.some((p) => p.id === id)).sort(byOrder);
    if (!v.installed.central && appVersion) v.installed.central = appVersion;
    const nm = (id) => (id === 'central' ? 'Riyeser Central' : (programs.find((p) => p.id === id) || {}).full || id);
    if (!auto) auto = await bridge.call('central:autoUpdate').catch(() => null);
    const au = { ...(auto || { mode: 'outside', waiting: {} }), ...(thisPcOnly ? { demo: true, offline: true } : {}) };
    const modeWhy = { outside: 'Installs after work hours', approve: 'Waits for an owner or admin to approve it', asap: 'Installs once it’s closed' };
    const waitWhy = (id) => (au.demo ? '' : (au.waiting && au.waiting[id]) || ((au.pending || []).some((p) => p.id === id) ? modeWhy[au.mode] || '' : ''));
    put('updates', `${autoHtml(au)}<div class="tblwrap"><table class="tbl wide"><tr><th>Program</th><th>On this PC</th><th>Latest</th><th></th></tr>${ids.map((id) => { const u = (upd.updates || []).find((x) => x.id === id);
      return `<tr><td>${esc(nm(id))}</td><td>${esc(v.installed[id] || '—')}</td><td>${esc(v.latest[id] || '—')}</td><td data-updst="${esc(id)}"${u && waitWhy(id) ? ` title="${esc(waitWhy(id))}"` : ''}>${updRowCell(id, u ? `<span class="warn">Update ready</span>${waitWhy(id) ? `<small class="uwhy">${esc(waitWhy(id))}</small>` : ''}` : v.latest[id] ? '<span class="ok">Up to date</span>' : '')}</td></tr>`; }).join('') || `<tr><td colspan="4" class="lbl">Versions show here once Central has checked.</td></tr>`}</table></div>
      <div class="row"><button class="btn sm s" id="admcheck">Check now</button><label class="inl">Updates channel <select id="admchan"${thisPcOnly ? ' disabled' : ''}><option value="stable"${v.channel === 'stable' ? ' selected' : ''}>Stable (recommended)</option><option value="early"${v.channel === 'early' ? ' selected' : ''}>Early access</option></select></label></div>
      <p class="lbl">${v.note ? `${esc(v.note)} ` : v.release ? `Release: ${esc(v.release)}. ` : ''}Early access gets new versions a little sooner, before everyone else.</p>`);
    $('#admcheck').onclick = () => safe(async () => { versions = await bridge.call('central:versions', true); await checkForUpdates(false, false); renderAdminSection('updates'); });
    document.querySelectorAll('#adm-updates input[name=updwhen]').forEach((r) => { r.onchange = () => safe(async () => {
      auto = await bridge.call('central:setUpdateWhen', r.value);
      toast({ outside: 'Updates install outside work hours.', approve: 'Updates wait for your approval.', asap: 'Updates install as soon as each program is closed.' }[r.value]);
      renderAdminSection('updates'); renderHome(); }); });
    const saveHours = () => safe(async () => {
      const days = [...document.querySelectorAll('#adm-updates [data-wday]')].filter((c) => c.checked).map((c) => Number(c.dataset.wday));
      auto = await bridge.call('central:setWorkHours', { days, start: $('#whstart').value, end: $('#whend').value }); toast('Work hours saved.'); renderHome();
    });
    document.querySelectorAll('#adm-updates [data-wday], #whstart, #whend').forEach((el) => { el.onchange = saveHours; });
    $('#admchan').onchange = (e) => safe(async () => { await bridge.call('central:setChannel', e.target.value); versions = null; toast(e.target.value === 'early' ? 'Early access is on for this PC.' : 'Back on the stable channel.'); await checkForUpdates(true); renderAdminSection('updates'); });
  }
  if (sec === 'online') put('online', '<p class="lbl">Bookings, orders and payments from your website come in through one PC. <button class="lnk" data-os="guide">Connect your website</button> · <button class="lnk" data-os="trail">Activity</button></p>');
  if (sec === 'backups') {
    const el = $('#bklist'); const list = (backups && backups.backups) || [];
    if (el) el.innerHTML = list.length ? `<h4>Latest backups</h4><div class="tblwrap"><table class="tbl wide"><tr><th>Backup</th><th>When</th></tr>${list.map((b) => `<tr><td>${esc(b.name)}</td><td>${esc(whenAgo(b.when))}</td></tr>`).join('')}</table></div>`
      : '<p class="lbl">The first backup is made a minute or two after Riyeser Central starts.</p>';
  }
  if (sec === 'demo') put('demo', demoState.on ? `<p class="admp"><b>Demo mode is on.</b> Every program shows practice data for ${esc(window.RiyeserDemo.BUSINESS)}. Your own records are safe and separate.</p><div class="row"><button class="btn sm" data-demo="leave">Leave demo mode</button></div>`
    : `<p class="admp">${esc(window.RiyeserDemo.TEXT.demoSub)}</p><div class="row"><button class="btn sm s" data-demo="try">${esc(window.RiyeserDemo.TEXT.tryButton)}</button></div>`);
  if (sec === 'advanced') put('advanced', `<div class="kvs">${kv('Riyeser Central', esc(appVersion))}${kv('Getting started', cl && cl.hidden ? '<button class="lnk" data-advshow>Show it again</button>' : 'Shown on the home screen')}</div>
      <p class="admp">A program installed somewhere unusual? Point Central to it from <button class="lnk" data-view="apps">Add a program</button> → Locate….</p>
      ${adm.state && adm.state.needed ? '<div class="row"><button class="btn sm s" data-admlock>Lock the Control centre now</button></div>' : ''}`);
}
async function admLock(msg = '') {
  await bridge.call('admin:lock').catch(() => null); adm.state = await bridge.call('admin:state').catch(() => adm.state); adm.step = null; adm.biz = null; adm.msg = msg;
  renderAdmin();
}
// re-locks after 15 minutes without use (the main process keeps the time; anything done in the Control centre restarts it)
let admTouchAt = 0;
['pointerdown', 'keydown'].forEach((ev) => $('#ccv').addEventListener(ev, () => { if (adm.state && adm.state.open && adm.state.needed && Date.now() - admTouchAt > 20000) { admTouchAt = Date.now(); bridge.call('admin:touch').then((s) => { adm.state = s; }).catch(() => {}); } }, true));
setInterval(async () => {
  if (!adminOpen() || !adm.state || !adm.state.needed || !adm.state.open) return;
  const s = await bridge.call('admin:state').catch(() => null);
  if (s && !s.open) { adm.state = s; adm.step = null; adm.biz = null; adm.msg = 'Locked again after 15 minutes without use. Sign in to carry on.'; renderAdmin(); }
}, 20000);
$('#ccv').addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) { closeAdmin(); $('#adminbtn').focus(); return; }
  if (e.target.closest('[data-admlock]')) { admLock(); return; }
  if (e.target.closest('[data-admback]')) { adm.step = null; adm.codeMode = null; adm.emailNote = ''; safe(async () => { await bridge.call('admin:lock'); adm.state = await bridge.call('admin:state'); adm.msg = ''; renderAdmin(); }); return; }
  if (e.target.closest('[data-advshow]')) { safe(async () => { await setChecklistHidden(false); renderAdminSection('advanced'); }); }
});

// ---------- the avatar menu: your account, Settings, Help, Sign out ----------
function renderAvMenu() {
  const s = coState(); const a = who();
  const head = `<div class="mhead"><b>${esc((s.company && s.company.your_name) || (demoState.on ? 'Sam Carter (demo)' : s.signedIn ? s.signedIn.split('@')[0] : 'Not signed in'))}</b><small>${esc(s.signedIn || (a.who === 'individual' ? 'On this PC' : a.business))}</small></div>`;
  $('#avmenu').innerHTML = `${head}<button role="menuitem" data-av="account">${icon('user', 16)}Your account</button><button role="menuitem" data-av="settings">${icon('gear', 16)}Settings</button>
    <button role="menuitem" data-av="updates">${icon('update', 16)}Updates${(upd.updates || []).length ? ` <span class="nb">${upd.updates.length}</span>` : ''}</button>
    <button role="menuitem" data-av="help">${icon('help', 16)}Help</button>${a.who === 'individual' ? `<button role="menuitem" data-av="manage">${icon('pc', 16)}Manage this PC</button>` : ''}<hr>
    ${s.signedIn ? `<button role="menuitem" data-w="signout">${icon('out', 16)}Sign out</button>` : `<button role="menuitem" data-w="link">${icon('key', 16)}Sign in</button>`}`;
}
function openAccount() { closeMenus(); if (window.RiyeserCompany) window.RiyeserCompany.renderCompany(); const d = $('#acctdlg'); if (!d.open) d.showModal(); }
function openHelp() {
  closeMenus();
  const mine = programs.filter((p) => p.status !== 'missing');
  $('#helpbody').innerHTML = `<div class="hlist"><button class="hrow" data-help="central"><b>Riyeser Central guide</b><small>Your programs, search, the Control centre</small></button>
      ${mine.map((p) => `<button class="hrow" data-help="${esc(p.id)}">${logo(p, 22)}<span><b>${esc(p.full)}</b><small>How to use it</small></span></button>`).join('')}</div>
    <div class="row"><button class="btn sm" data-act="gethelp">Get help from Riyeser Support</button><button class="btn sm s" data-act="report">Report an issue</button>${cl && !cl.hidden && !cl.demo ? '<button class="btn sm s" data-helpcl>Getting started</button>' : ''}</div>
    <p class="lbl">Riyeser Central ${esc(appVersion)}. Shows information from your other Riyeser programs and never changes it.</p>`;
  $('#helpdlg').showModal();
}
$('#avbtn').addEventListener('click', (e) => {
  e.stopPropagation(); const m = $('#avmenu');
  if (!m.hidden) return closeMenus(true);
  closePop(); closeMenus(); renderAvMenu(); m.hidden = false; $('#avbtn').setAttribute('aria-expanded', 'true'); m.querySelector('[role=menuitem]').focus();
});
$('#avmenu').addEventListener('keydown', (e) => menuKeys(e, $('#avmenu')));
$('#tmenu').addEventListener('keydown', (e) => menuKeys(e, $('#tmenu')));
$('#adminbtn').addEventListener('click', () => (adminOpen() ? closeAdmin() : openAdmin()));
$('#pill').addEventListener('click', (e) => openPop('attention', e.currentTarget));
// the wizard (sign in, set up again) is drawn over the page, so the dialogs it's opened from get out of its way
document.addEventListener('click', (e) => {
  const w = e.target.closest('[data-w="link"], [data-w="restart"], [data-w="local"], [data-w="co-signup"]');
  if (w) { closePop(); closeMenus(); closeAdmin(); ['#acctdlg', '#helpdlg', '#setdlg'].forEach((d) => { if ($(d).open) $(d).close(); }); }
}, true);

// ---------- events ----------
document.addEventListener('click', (e) => {
  if (!e.target.closest('#pop, #pill, [data-chip]') && !$('#pop').hidden) closePop();
  if (!e.target.closest('#tmenu, [data-tmenu]') && !e.target.closest('#avmenu, #avbtn')) closeMenus();
  const av = e.target.closest('[data-av]');
  if (av) { const a = av.dataset.av; closeMenus(); if (a === 'account') openAccount(); if (a === 'settings') openSettings(); if (a === 'help') openHelp(); if (a === 'updates') safe(openUpdates); if (a === 'manage') openAdmin('overview'); return; }
  const tm = e.target.closest('[data-tmenu]');
  if (tm) { e.stopPropagation(); if (menuFor === tm.dataset.tmenu) return closeMenus(true); const r = tm.getBoundingClientRect(); openTileMenu(tm.dataset.tmenu, { x: r.left, y: r.bottom + 4 }); return; }
  const ta = e.target.closest('[data-tact]');
  if (ta) { safe(() => tileAction(ta.dataset.tact, ta.dataset.id)); return; }
  const ch = e.target.closest('[data-chip]');
  if (ch) { const c = L9.chips({ programs, today: today || {}, sync, cl }).find((x) => x.id === ch.dataset.chip); if (c && c.pop) openPop(c.pop, ch); else if (c && c.open) safe(() => bridge.call('central:open', c.open, null)); return; }
  const ap = e.target.closest('[data-autoapprove], [data-autotonight]');
  if (ap) { closePop(); const now = ap.hasAttribute('data-autoapprove'); safe(async () => {
    try { auto = await bridge.call(now ? 'central:autoApprove' : 'central:autoTonight'); }
    catch (x) { if (who().who !== 'staff' && !(await adminReady())) { toast('Unlock the Control centre to approve updates.'); openAdmin('updates'); return; } throw x; }
    toast(now ? 'Installing now. Programs that are open update once they’re closed.' : 'They’ll install tonight, after work hours.');
    renderHome(); renderAdminSection('updates'); }); return; }
  const ar = e.target.closest('[data-autoretry]');
  if (ar) { closePop(); safe(async () => { toast('Trying again in the background…'); auto = await bridge.call('central:autoRetry', ar.dataset.autoretry); renderHome(); }); return; }
  const ag = e.target.closest('[data-adm-go]');
  if (ag) { if (ag.dataset.admGo === 'updates') updError = ''; openAdmin(ag.dataset.admGo); return; }
  const cp = e.target.closest('[data-copy]');
  if (cp) { safe(() => bridge.call('company:copy', cp.dataset.copy)).then(() => toast('Company ID copied')); return; }
  const wb = e.target.closest('[data-web]');
  if (wb) { safe(() => bridge.call('central:openWeb', wb.dataset.web)); return; }
  if (e.target.closest('[data-helpcl]')) { $('#helpdlg').close(); const c = document.querySelector('[data-chip="started"]'); if (c) openPop('checklist', c); return; }
  if (e.target.closest('#rclose')) { $('#qclear').click(); return; }
  const loc = e.target.closest('[data-locate]');
  if (loc) { e.stopPropagation(); safe(async () => { const f = await bridge.call('central:locate', loc.dataset.locate); if (f) { toast('Got it. It\'s on your home screen now.'); refresh(); } }); return; }
  const get = e.target.closest('[data-get]');
  if (get) { e.stopPropagation(); safe(() => bridge.call('central:get', get.dataset.get)); return; }
  const hb = e.target.closest('[data-help]');
  if (hb) { closeMenus(); safe(() => bridge.call('central:help', hb.dataset.help)); return; }
  const ih = e.target.closest('[data-insthelp]');
  if (ih) { safe(() => installHelp(ih.dataset.insthelp)); return; }
  const ib = e.target.closest('[data-install]');
  if (ib) { closePop(); installApp(ib.dataset.install); return; }
  const vw = e.target.closest('[data-view]');
  if (vw) { closeAdmin(); if (!$('#results').hidden) $('#qclear').click(); setView(vw.dataset.view); return; }
  const act = e.target.closest('[data-act]');
  if (act) {
    closeMenus(); closePop();
    if (act.dataset.act === 'find') { $('#qclear').click(); setView('home'); $('#q').focus(); }
    if (act.dataset.act === 'team') safe(() => bridge.call('central:team'));
    if (act.dataset.act === 'gethelp') safe(() => bridge.call('central:getHelp'));
    if (act.dataset.act === 'report') safe(() => reportIssue());
    if (act.dataset.act === 'pickpdf') safe(() => bridge.call('central:openPdf'));
    return;
  }
  const open = e.target.closest('[data-open]');
  if (open) { closeMenus(); closePop(); safe(() => bridge.call('central:open', open.dataset.open, open.dataset.page || null)); return; }
  const file = e.target.closest('[data-file]');
  if (file) { safe(() => bridge.call('file:open', file.dataset.file)); return; }
  const rev = e.target.closest('[data-reveal]');
  if (rev) { safe(() => bridge.call('file:reveal', rev.dataset.reveal)); return; }
  const chip = e.target.closest('[data-f]');
  if (chip) { finder[chip.dataset.f] = chip.dataset.v || null; safe(runSearch); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('#tmenu').hidden || !$('#avmenu').hidden) { e.preventDefault(); closeMenus(true); return; }
    if (!$('#pop').hidden) { e.preventDefault(); closePop(true); return; }
    // the Control centre is a page: Escape goes back to the programs (never while typing, never under a dialog)
    if (adminOpen() && !document.querySelector('dialog[open]') && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) { e.preventDefault(); closeAdmin(); $('#adminbtn').focus(); return; }
  }
  // the tile menu from the keyboard: the Menu key or Shift+F10 on a tile
  const t = document.activeElement && document.activeElement.closest && document.activeElement.closest('#tiles [data-tile]');
  if (t && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) { e.preventDefault(); const r = t.getBoundingClientRect(); openTileMenu(t.dataset.tile, { x: r.left + 12, y: r.bottom - 8 }); }
  // Ctrl+K or / jumps to the search box
  if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || ''))) { if (!document.querySelector('dialog[open]')) { e.preventDefault(); $('#q').focus(); } }
});
let timer;
$('#q').addEventListener('input', (e) => { finder.q = e.target.value; clearTimeout(timer); timer = setTimeout(() => safe(runSearch), 150); });
$('#q').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $('#qclear').click();
  if (e.key === 'Enter') { const first = $('#results .sres, #results [data-file]'); if (first) { e.preventDefault(); first.click(); } }
  if (e.key === 'ArrowDown') { const first = $('#results .sres, #results button'); if (first) { e.preventDefault(); first.focus(); } }
});
$('#qclear').addEventListener('click', () => { $('#q').value = ''; Object.assign(finder, { q: '', type: null, year: null, kind: null }); safe(runSearch); $('#q').focus(); });
if (bridge && bridge.on) bridge.on('online-sync', (s) => { sync = s; renderHome(); });
// the automatic updates: quietly redrawn (an update went in, one is waiting, one needs a look)
if (bridge && bridge.on) bridge.on('auto-update', (a) => { const had = auto && auto.last && auto.last.at; auto = a; renderHome(); renderAdminSection('updates'); if (a && a.last && a.last.at !== had) checkForUpdates(true); });

let appVersion = '';
(async () => {
  appVersion = await bridge.call('app:version').catch(() => '');
  document.title = `Riyeser Central ${appVersion}`;
  $('#setver').textContent = `Riyeser Central ${appVersion}. Shows information from your other Riyeser programs and never changes it.`;
  await loadDemo();
  await safe(refresh);
  auto = await bridge.call('central:autoUpdate').catch(() => null);
  checkForUpdates(false);
  loadLicence();
  setInterval(loadLicence, 6 * 3600 * 1000);
  setInterval(() => { if ($('#results').hidden) safe(refresh); }, 5 * 60 * 1000);
  setInterval(() => checkForUpdates(false), 6 * 3600 * 1000);
  setInterval(() => { if ($('#home').hidden === false) renderHome(); }, 60 * 1000);   // the greeting and the date
  window.addEventListener('focus', () => { if ($('#results').hidden) safe(refresh); });
  setInterval(() => { if (view === 'home' && $('#results').hidden && !document.hidden && !installing) loadChecklist(); }, 60 * 1000);
  bridge.on('licence-changed', () => loadChecklist());
})();
window.RiyeserCentralHome = { renderHome, openAdmin, openControlCentre: openAdmin, closeControlCentre: closeAdmin, controlCentre: cc, openSettings, openHelp, openAccount, tiles: () => tileList, attention: attentionItems };
