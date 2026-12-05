// Staff portal
let ME = null, CAN = new Set(), S = {}, ON_SHIFT = null, LABELS = {}, AREAS = {}, LEVELS = [], PRESETS = {};
let BR = null;   // Business details & branding (/api/staff/brand): logo, name, tax number, contacts for payslips
// 2.6.0 the payroll country's names (funds.js labels, sent with the brand): FNPF / Super / KiwiSaver, PAYE / PAYG withholding
const PL = () => (BR && BR.payroll) || { country: 'FJ', country_name: 'Fiji', fund: 'FNPF', fund_long: 'FNPF', tax: 'PAYE', tax_long: 'PAYE tax', tax_no: 'FRCS TIN', tax_no_short: 'TIN', fund_no: 'FNPF number',
  authority: 'FRCS and FNPF', tax_authority: 'FRCS', employee_choice: false, employee_rates: [], bank_ph: 'e.g. BSP, ANZ, BRED' };
const showEe = amt => PL().country === 'FJ' || +amt !== 0;
// 2.7.0 Australian and New Zealand payroll are in beta: how to check a pay, and where to tell us about a problem
const CALC = { AU: ['the ATO\'s Tax withheld calculator', 'https://www.ato.gov.au/calculators-and-tools/tax-withheld-calculator'], NZ: ['Inland Revenue\'s PAYE calculator', 'https://www.ird.govt.nz/employing-staff/deductions-from-income/deductions-from-salary-and-wages/work-out-paye-deductions-from-salary-or-wages'] };
const betaNote = (c = PL().country) => !CALC[c] ? '' : `<div class="note small" id="pr-beta"><span class="chip">Beta</span> <b>Check your first pay runs.</b> Compare a few people's tax with <a href="${CALC[c][1]}" target="_blank" rel="noopener">${CALC[c][0]}</a> before you pay them. Something different, or a question? Tell us at <a href="mailto:info@riyeser.com?subject=${encodeURIComponent('Riyeser Payroll: ' + (c === 'AU' ? 'Australian' : 'New Zealand') + ' payroll')}">info@riyeser.com</a> or <a href="https://riyeser.com/link/?contact" target="_blank" rel="noopener">contact support</a>, with the pay date and the amounts (not payslips or bank details), and we'll fix it.</div>`;   // Australian super is employer-only: no "employee contribution 0.00" lines
let VIEW = 'dashboard';
const rank = r => ({ staff: 1, manager: 2, admin: 3 })[r] || 0;
// access by area: 0 Hidden · 1 View · 2 Add & edit · 3 Full (the server checks every request; this only tidies the screens)
const L = a => (ME && ME.perms && ME.perms[a]) || 0;
const isAdmin = () => ME.role === 'admin';             // Administrator: Full everywhere, and the only one who changes access
const wide = () => !ME.team_only;                      // sees everyone (not only their own team)
const roleName = r => ({ staff: 'Everyone', manager: 'Managers', admin: 'Administrators' })[r] || r;
const accessName = e => e.role === 'admin' ? 'Administrator' : (PRESETS[e.preset] || {}).label || (e.access && Object.values(e.access).every(v => !v) ? 'Employee self-service' : 'Custom');
const accessChip = e => `<span class="chip ${e.role === 'admin' ? 'coral' : e.access && Object.values(e.access).some(v => v) ? '' : 'gray'}">${esc(accessName(e))}</span>`;
const tsUnlocked = () => !!(window.__tsUnlock && window.__tsUnlock.until > Date.now());
const canTS = () => L('timesheets') >= 2 || tsUnlocked(); // can enter/edit other people's timesheets (their team's, for a supervisor; or unlocked by PIN)
const cur = () => S.currency || 'FJD';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: S.timezone || 'Pacific/Fiji' }).format(new Date());
const view = () => $('#view');
// 2.5.0 public holidays (Payroll → Pay rules): the holiday on a date, and those between two dates
const holidaysList = () => { try { return JSON.parse(S.public_holidays || '[]') || []; } catch { return []; } };
const holidayOn = d => holidaysList().find(h => h.date === d);
const holidaysIn = (a, b) => holidaysList().filter(h => h.date >= a && h.date <= b);
const payRulesOn = () => { try { const r = JSON.parse(S.pay_rules || '{}'); return r.enabled !== false && !!r.confirmed; } catch { return false; } };

// ------------------------------------------------------------------ views registry
const VIEWS = {
  dashboard: { title: 'Dashboard', icon: 'home', sub: 'Today at a glance: who\'s on, hours this week and what needs doing', group: 'Today', render: renderDashboard },
  timeclock: { title: 'Time clock', icon: 'clock', sub: 'Staff clock in and out with their PIN', group: 'Today', render: renderTimeclock, show: () => CAN.has('timeclock.use') },
  timesheets: { title: 'Enter timesheets', icon: 'sheet', sub: 'Hours worked for the pay period: enter, fix and approve them, then finalise payroll', group: 'People', render: renderTimesheets },
  roster: { title: 'Roster', icon: 'cal', sub: 'Plan shifts and publish them to staff', group: 'People', render: () => renderRoster() },   // OWNER-ROSTER (roster.js)
  employees: { title: 'Staff', icon: 'users', sub: 'Staff details, pay rates and access', group: 'People', render: renderEmployees, show: () => L('employees') >= 1 },
  payroll: { title: 'Payroll', icon: 'pay', sub: 'Pay runs, overtime & public holidays, and payroll rules', group: 'Pay', render: renderPayroll, show: () => L('payroll') >= 1 },
  history: { title: 'Pay history', icon: 'history', sub: 'Finalised pay runs and payslips', group: 'Pay', render: renderHistory, show: () => L('payroll') >= 1 },
  import: { title: 'Import wage reports', icon: 'upload', sub: 'Bring in wage reports from Excel', group: 'Pay', render: renderImport, show: () => L('payroll') >= 2 && L('employees') >= 2 && L('pay_rates') >= 2 },
  bank: { title: 'Bank statements', icon: 'bank', sub: 'Check wages against the bank statement', group: 'Pay', render: renderBank, show: () => L('payroll') >= 1 },
  mypay: { title: 'My payslips', icon: 'doc', sub: 'Your payslips', group: 'Pay', render: renderMyPayslips },
  logins: { title: 'Login history', icon: 'key', sub: 'Who logged in, and when', group: 'Admin', render: renderLogins, show: () => isAdmin() },
  audit: { title: 'Audit trail', icon: 'shield', sub: 'Every change, by whom and when', group: 'Admin', render: renderAudit, show: () => isAdmin() },
  settings: { title: 'Settings & access', icon: 'gear', sub: 'Business details, email, backups and access', group: 'Admin', render: renderSettings, show: () => L('setup') >= 1 },
  account: { title: 'My account', icon: 'user', sub: 'Your login and password', group: 'Admin', render: renderAccount },
};

// 2.5.0: menu icons, the same line style as Riyeser Bookings
const IC = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sheet: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M16 4a4 4 0 0 1 0 8M22 21c0-3-2-5-4-5.5"/>', pay: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9v.01M18 15v.01"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/>', upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>', bank: '<path d="M3 10 12 4l9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  doc: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6"/>', key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14 9l2 2"/>', shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>' };
const ic = (k, sz = 18) => `<svg class="ic" viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k] || ''}</svg>`;
function renderMenu() {
  let html = '', g = '';
  for (const [k, v] of Object.entries(VIEWS)) {
    if (v.show && !v.show()) continue;
    if (v.group !== g) { g = v.group; html += `<div class="grp">${g}</div>`; }
    html += `<a href="#/${k}" class="${k === VIEW ? 'on' : ''}">${ic(v.icon)}<span>${v.title}</span></a>`;
  }

  $('#menu').innerHTML = html;

}
// Phone toolbars are a two-column grid: if the last row has a single item, stretch it across so nothing sits alone
function evenToolbars(root = document) {
  if (window.innerWidth > 600) return;
  root.querySelectorAll('.bar-tools, .lv-bar').forEach(bar => {
    let col = 0, last = null;
    for (const el of bar.children) {
      el.classList.remove('bt-span');
      const cs = getComputedStyle(el); if (cs.display === 'none') continue;
      if (cs.gridColumnEnd === '-1') { if (col === 1 && last) last.classList.add('bt-span'); col = 0; last = null; continue; }
      col ^= 1; last = el;
    }
    if (col === 1 && last) last.classList.add('bt-span');
  });
}
new MutationObserver(() => { clearTimeout(window.__evT); window.__evT = setTimeout(evenToolbars, 30); }).observe(document.documentElement, { childList: true, subtree: true });
async function go() {
  if (!ME) return;
  const k = location.hash.replace(/^#\/?/, '') || 'dashboard';
  VIEW = VIEWS[k] && (!VIEWS[k].show || VIEWS[k].show()) ? k : 'dashboard';
  $('#view-title').textContent = VIEWS[VIEW].title; $('#crumb-page').textContent = VIEWS[VIEW].title; $('#view-sub').textContent = VIEWS[VIEW].sub || '';
  document.title = `${VIEWS[VIEW].title} · Riyeser Payroll`;
  if (window.closeSideMenu) window.closeSideMenu(); else $('#side').classList.remove('open');
  $$('.modal-bg .x').forEach(x => x.click()); // close any open dialog when changing page
  window.scrollTo(0, 0);
  renderMenu();
  await drawLicence();
  try { await VIEWS[VIEW].render(); } catch (e) { view().innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', go);

// ------------------------------------------------------------------ licence (the server decides; this only shows it)
// Without Payroll's licence: everything can still be seen and printed and the time clock works; new pay runs and
// pay-rate changes are locked, with what to do and a button to the Riyeser home page.
let LIC = { licensed: true };
async function drawLicence() {
  try { LIC = await api('/api/staff/licence'); } catch { LIC = { licensed: true }; }
  const b = $('#lic-banner'); if (!b) return;
  // OWNER-BANNER: on the Dashboard and Payroll pages only; a notice (Payroll still works) can be hidden for the day
  const hideKey = () => `${today()}|${LIC.message || ''}`;
  let hiddenToday = false; try { hiddenToday = localStorage.getItem('lic-banner-hidden') === hideKey(); } catch { }
  const show = ['dashboard', 'payroll'].includes(VIEW) && (!LIC.licensed || (!!LIC.message && !hiddenToday));
  b.hidden = !show;
  b.className = `lic-banner${LIC.licensed ? ' soon' : ''}`;
  b.innerHTML = show ? `<span>${LIC.licensed ? 'ℹ️' : '🔒'}</span><div class="grow">${esc(LIC.message || '')}${LIC.licensed && LIC.grace_until ? '<div class="small">Pay runs carry on as normal until then.</div>' : ''}</div>${LIC.licensed ? '<button type="button" class="btn sm ghost" id="lic-hide">Hide for today</button>' : `<a class="btn sm" href="${esc(LIC.home_url)}" target="_blank" rel="noopener">Open Riyeser home</a>`}` : '';
  if ($('#lic-hide')) $('#lic-hide').onclick = () => { try { localStorage.setItem('lic-banner-hidden', hideKey()); } catch { } b.hidden = true; };
}

// ------------------------------------------------------------------ generic form helpers
// def: { n: name, l: label, t: type, o: options, req, step, ph, full, dis }
function fieldsHTML(defs, v = {}) {
  return `<div class="grid2">${defs.map(d => {
    const val = v[d.n] ?? d.def ?? '';
    const attrs = `name="${d.n}" ${d.req ? 'required' : ''} ${d.dis ? 'disabled' : ''} ${d.step ? `step="${d.step}"` : ''} ${d.min != null ? `min="${d.min}"` : ''} ${d.max != null ? `max="${d.max}"` : ''} placeholder="${esc(d.ph || '')}"`;
    let input;
    if (d.t === 'select') input = `<select ${attrs}>${d.o.map(o => { const [ov, ol] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(ov)}" ${String(ov) === String(val) ? 'selected' : ''}>${esc(ol)}</option>`; }).join('')}</select>`;
    else if (d.t === 'textarea') input = `<textarea ${attrs} rows="${d.rows || 4}">${esc(val)}</textarea>`;
    else if (d.t === 'checkbox') return `<div class="field" style="${d.full ? 'grid-column:1/-1' : ''}"><label class="check"><input type="checkbox" name="${d.n}" ${val ? 'checked' : ''} ${d.dis ? 'disabled' : ''}> ${esc(d.l)}</label></div>`;
    else input = `<input type="${d.t || 'text'}" value="${esc(val)}" ${attrs}>`;
    return `<div class="field" style="${d.full ? 'grid-column:1/-1' : ''}"><label>${esc(d.l)}</label>${input}${d.help ? `<div class="small muted">${d.help}</div>` : ''}</div>`;
  }).join('')}</div>`;
}
function editModal(title, defs, values, onSave, { onDelete, extra = '', wide = false, readOnly = false } = {}) {
  const m = openModal(`<h2 style="font-size:1.5rem">${esc(title)}</h2><form><div class="err"></div>${fieldsHTML(readOnly ? defs.map(d => ({ ...d, dis: true })) : defs, values)}${extra}
    <div class="actions">${readOnly ? '' : '<button class="btn">Save</button>'}${onDelete ? '<button type="button" class="btn danger del">Delete</button>' : ''}</div></form>`, { wide });
  const f = $('form', m.el);
  f.onsubmit = async e => {
    e.preventDefault();
    if (f.dataset.busy) return; // a double press saves once (no duplicates)
    f.dataset.busy = '1'; const sb = $('.actions > .btn:not(.danger):not([type=button])', f); if (sb) sb.disabled = true;
    try { await onSave(formData(f), m); m.close(); } catch (err) { $('.err', f).innerHTML = `<div class="error">${esc(err.message)}</div>`; }
    finally { delete f.dataset.busy; if (sb) sb.disabled = false; }
  };
  if (onDelete) $('.del', f).onclick = async () => { if (!confirm('Delete this permanently?')) return; try { await onDelete(); m.close(); } catch (err) { $('.err', f).innerHTML = `<div class="error">${esc(err.message)}</div>`; } };
  return m;
}
// a column with s: 'field' sorts that list (lv: its LV.list) when the heading is clicked.
// Payroll 2.3.3: cells stay on one line; c.long cuts long text with … (the whole text in a tooltip), c.wrap lets a cell wrap,
// c.hide: 'md' | 'lg' tucks a less important column away on narrower windows, c.act is the row's ⋯ menu column.
// An empty value shows a quiet "—".
const NONE = '<span class="none" aria-label="none">—</span>';
const plain = html => String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const colCls = c => [c.r ? 'r' : '', c.wrap ? 'wrap' : '', c.hide ? `hide-${c.hide}` : '', c.act ? 'act' : '', c.cls || ''].filter(Boolean).join(' ');
const cellHTML = (c, r) => {
  let v = c.f ? c.f(r) : esc(r[c.k]);
  if (v == null || String(v).trim() === '') return c.act ? '' : NONE;
  if (c.long) { const t = plain(v); v = `<span class="ell" title="${esc(t)}">${v}</span>`; }
  return v;
};
const table = (cols, rows, { onRow, empty = 'Nothing here yet.', lv = null } = {}) => rows.length ? `<div class="scroll"><table class="t"><thead><tr>${cols.map(c => lv && c.s ? lv.th(c.h, c.s, { r: c.r, cls: colCls(c) }) : `<th class="${colCls(c)}">${c.act && !c.h ? '<span class="sr-only">Actions</span>' : c.h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r, i) => `<tr class="${onRow ? 'click' : ''}" data-i="${i}">${cols.map(c => `<td class="${colCls(c)}" data-l="${esc(String(c.h || '').replace(/<[^>]*>/g, ''))}">${cellHTML(c, r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  : `<div class="empty">${empty}</div>`;
// A row's ⋯ menu (Payroll 2.3.3): secondary actions tucked away so rows stay one line. items: [{ label, attrs, danger }].
// The buttons keep their data-* attributes, so each screen's own handlers work unchanged. Keyboard: Enter / Space / ↓ opens,
// ↑ ↓ Home End move, Esc closes and returns focus to ⋯.
const rowMenu = (label, items) => {
  items = items.filter(Boolean); if (!items.length) return '';
  return `<div class="rm"><button type="button" class="rm-btn" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(label)}" title="${esc(label)}"><span aria-hidden="true">⋯</span></button>`
    + `<div class="rm-list" role="menu" aria-label="${esc(label)}" hidden>${items.map(it => `<button type="button" role="menuitem" tabindex="-1" class="rm-item${it.danger ? ' danger' : ''}" ${it.attrs || ''}>${it.label}</button>`).join('')}</div></div>`;
};
(function rowMenus() {
  let open = null;
  const close = (focusBtn = false) => { if (!open) return; const { btn, list } = open; list.hidden = true; btn.setAttribute('aria-expanded', 'false'); list.style.cssText = ''; open = null; if (focusBtn) btn.focus(); };
  const place = (btn, list) => {
    const r = btn.getBoundingClientRect(); list.hidden = false; list.style.position = 'fixed'; list.style.visibility = 'hidden';
    const w = list.offsetWidth, hh = list.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
    list.style.left = `${Math.max(8, Math.min(r.right - w, vw - w - 8))}px`;
    list.style.top = `${r.bottom + 4 + hh > vh - 8 ? Math.max(8, r.top - hh - 4) : r.bottom + 4}px`;
    list.style.visibility = '';
  };
  const items = list => [...list.querySelectorAll('[role=menuitem]:not([disabled])')];
  const openMenu = (btn, first = true) => {
    close(); const list = btn.parentElement.querySelector('.rm-list'); if (!list) return;
    place(btn, list); btn.setAttribute('aria-expanded', 'true'); open = { btn, list };
    const it = items(list); if (it.length) (first ? it[0] : it[it.length - 1]).focus();
  };
  document.addEventListener('click', e => {
    const btn = e.target.closest('.rm-btn');
    if (btn) { e.stopPropagation(); if (open && open.btn === btn) close(); else openMenu(btn); return; }
    if (open && e.target.closest('.rm-item')) { setTimeout(() => close(), 0); return; }   // the screen's own handler runs first
    if (open && !e.target.closest('.rm-list')) close();
  }, true);
  document.addEventListener('keydown', e => {
    const btn = e.target.closest && e.target.closest('.rm-btn');
    if (btn && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); openMenu(btn, e.key === 'ArrowDown'); return; }
    if (!open || !open.list.contains(e.target)) return;
    const it = items(open.list), i = it.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); close(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); it[(i + 1) % it.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); it[(i - 1 + it.length) % it.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); it[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); it[it.length - 1].focus(); }
    else if (e.key === 'Tab') close();
  });
  window.addEventListener('resize', () => close());
  document.addEventListener('scroll', e => { if (open && !open.list.contains(e.target)) close(); }, true);
  // a table that is scrolled sideways shows a soft edge beside its pinned first column
  document.addEventListener('scroll', e => { const t = e.target; if (t && t.classList && t.classList.contains('scroll')) t.classList.toggle('scrolled-x', t.scrollLeft > 2); }, true);
})();
// ------------------------------------------------------------------ OWNER-LISTS: sorting and filtering (listview.js)
// The Year / Period choices (financial year from Settings) and the sort fields this person may use: from the server.
let LISTMETA = null, LISTMETA_AT = 0;
async function listMeta(fresh = false) {
  if (fresh || !LISTMETA || Date.now() - LISTMETA_AT > 5 * 60000 || (LISTMETA.today && LISTMETA.today !== today())) { const m = await LV.meta(api); if (m) { LISTMETA = m; LISTMETA_AT = Date.now(); } }
  return LISTMETA;
}
// one list's sort and filters, remembered for the person signed in
const listOf = (id, spec, defaults, onChange) => LV.list({ id, uid: ME && ME.id, spec, defaults, meta: LISTMETA, onChange });
// 2.4.0: current staff: active, and their last day (if any) hasn't passed. Everyone else is former staff.
const isCurrentStaff = e => !!e.active && !(e.end_date && e.end_date < today());
const NAME_FIELDS = (get = r => r.name) => ({ name: { label: 'First name', type: 'text', get, then: 'last_name' }, last_name: { label: 'Last name', type: 'text', get: r => LV.nameKey(get(r), 'last'), then: 'name' } });
const lvEmpty = (lv, all, what) => all.length && LV.isFiltered(lv.state, lv.spec, lv.defaults) ? `No ${what} match these filters. <button type="button" class="btn sm ghost" data-lv-clear2>Clear filters</button>` : null;
const bindClear2 = (root, lv) => $$('[data-lv-clear2]', root).forEach(b => b.onclick = () => lv.clear());
function bindRows(container, rows, fn) { $$('tr.click', container).forEach(tr => tr.onclick = e => { if (e.target.closest('button,input,select,a')) return; fn(rows[tr.dataset.i]); }); }
const initials = n => n.split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
const colorFor = id => `hsl(${(id * 67) % 360} 45% 38%)`;

// ------------------------------------------------------------------ phone menu: open / close
(() => {
  const side = $('#side'), bd = $('#side-backdrop');
  const set = open => { side.classList.toggle('open', open); bd.classList.toggle('on', open); document.body.classList.toggle('menu-open', open); };
  $('#menu-btn').onclick = () => set(!side.classList.contains('open'));
  $('#side-close').onclick = () => set(false);
  bd.onclick = () => set(false);
  // tapping any menu link closes it, even the page you're already on
  $('#menu').addEventListener('click', e => { if (e.target.closest('a')) set(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') set(false); });
  // swipe left on the menu to close it
  let x0 = null;
  side.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  side.addEventListener('touchend', e => { if (x0 != null && x0 - e.changedTouches[0].clientX > 60) set(false); x0 = null; }, { passive: true });
  window.closeSideMenu = () => set(false);
})();

// ------------------------------------------------------------------ timesheets
// Bulk Entry (like a schedule grid): a row per shift — date, staff member, start, finish, paid hours, note.
// Opening it (or changing the date at the top) loads the shifts already saved for that day, so a mistake can be fixed
// here: change a row and Save changes. ✕ on a saved shift deletes it (Full access). Shifts in a finalised pay run are locked.
function multiShiftModal(emps, day, after) {
  let br = []; try { br = JSON.parse(S.payroll_breaks || '[]'); } catch { }
  const canDel = L('timesheets') >= 3;
  // paid hours for a start and finish, and why there are none. A finish earlier than the start is the next morning (overnight).
  const calc = (a, b) => {
    if (!a || !b) return { h: null, why: !a && !b ? '' : 'Enter the start and finish' };
    const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number);
    if (h1 * 60 + m1 === h2 * 60 + m2) return { h: null, why: 'Finish is the same as start' };
    const over = h2 * 60 + m2 < h1 * 60 + m1, h = (h2 * 60 + m2 - h1 * 60 - m1 + (over ? 1440 : 0)) / 60;
    const r = br.filter(x => h > +x.after_hours).sort((x, y) => y.minutes - x.minutes)[0], paid = h - (r ? Math.min(h, r.minutes / 60) : 0);
    const why = over ? `Overnight: finishes ${fmtTime(b)} the next day${h > 12 ? ` (${h.toFixed(1)} h). If it should be ${h2 === 0 ? '12 noon' : fmtTime(b).replace('am', 'pm')}, change AM to PM` : ''}`
      : h > 12 ? `Over 12 hours: check the finish time` : '';
    return { h: paid, why, warn: over || h > 12 };
  };
  const empSel = (id, off) => `<select data-c="user" ${off ? 'disabled' : ''}><option value="">Staff member…</option>${emps.map(e => `<option value="${e.id}" ${e.id == id ? 'selected' : ''}>${esc(e.name)}${e.employee_no ? ' · ' + esc(e.employee_no) : ''}</option>`).join('')}</select>`;
  // r.id: a saved shift (r.orig = how it was saved, to see what changed); r.locked: in a finalised pay run
  const row = (r = {}) => { const off = r.locked ? 'disabled' : '', c = calc(r.in, r.out);
    return `<tr class="ms-row${r.id ? ' saved' : ''}${r.locked ? ' locked' : ''}" ${r.id ? `data-id="${r.id}" data-orig="${esc(JSON.stringify(r.orig || {}))}"` : ''}>
    <td data-l="Date"><input type="date" data-c="date" value="${r.date || day}" ${off}></td><td data-l="Staff">${empSel(r.user, r.locked || r.id)}</td>
    <td data-l="Start"><input type="time" data-c="in" value="${r.in || ''}" ${off}></td><td data-l="Finish"><input type="time" data-c="out" value="${r.out || ''}" ${off}></td>
    <td class="r" data-l="Paid hrs"><b data-c="paid">${c.h == null ? '' : c.h.toFixed(2)}</b></td><td data-l="Note"><input data-c="note" placeholder="Note" value="${esc(r.note || '')}" ${off}></td>
    <td class="ms-btns" data-l="">${r.locked ? '<span class="chip gray" title="In a finalised pay run, so it can\'t be changed">🔒 Paid</span>'
      : `<button type="button" class="btn sm ghost" data-copy title="Copy this row">⧉</button> <button type="button" class="btn sm ghost" data-rm title="${r.id ? (canDel ? 'Delete this saved shift' : 'Deleting a saved shift needs Full access') : 'Remove'}" ${r.id && !canDel ? 'disabled' : ''}>✕</button>`}</td></tr>
    <tr class="ms-err"><td colspan="7" class="small" data-l=""><span class="ms-why${c.warn ? ' warn' : ''}">${r.id ? (r.locked ? 'Saved · in a finalised pay run' : 'Saved') : 'New · not saved yet'}${c.why ? ' · ' + esc(c.why) : ''}</span></td></tr>`; };
  const m = openModal(`<h2 style="font-size:1.4rem">🗓 Bulk Entry</h2>
    <p class="small muted">Pick the date, times and staff (or All staff) at the top and press <b>Add</b>. Shifts already saved for that date show below, so you can change them too. Paid hours take off the unpaid break. A finish earlier than the start counts as the next morning.</p>
    <div class="bar-tools" style="margin:6px 0"><label class="small">Date <input type="date" id="ms-day" value="${day}"></label>
      <label class="small">Start <input type="time" id="ms-in" value="${S.normal_start || '09:00'}"></label><label class="small">Finish <input type="time" id="ms-out" value="${S.normal_finish || '17:00'}"></label>
      <label class="small">Staff <select id="ms-who"><option value="all">All staff</option>${emps.map(e => `<option value="${e.id}">${esc(e.name)}${e.employee_no ? ' · ' + esc(e.employee_no) : ''}</option>`).join('')}</select></label>
      <button type="button" class="btn sm primary" id="ms-all">Add</button><button type="button" class="btn sm ghost" id="ms-add">+ Blank row</button></div>
    <div id="ms-hol"></div>
    <div class="scroll"><table class="t ms-table"><thead><tr><th>Date</th><th>Staff</th><th>Start</th><th>Finish</th><th class="r">Paid hrs</th><th>Note</th><th></th></tr></thead><tbody id="ms-body"><tr><td colspan="7" class="muted small">Loading saved shifts…</td></tr></tbody></table></div>
    <div class="actions"><button type="button" class="btn primary" id="ms-save">Save changes</button><span class="small muted" id="ms-count" style="align-self:center"></span></div>`, { wide: true });
  m.el.style.maxWidth = '1100px';
  const body = $('#ms-body', m.el), removed = [];
  const val = r => ({ date: $('[data-c=date]', r).value, user: $('[data-c=user]', r).value, in: $('[data-c=in]', r).value, out: $('[data-c=out]', r).value, note: $('[data-c=note]', r).value });
  const changed = r => { if (!r.dataset.id) return true; const o = JSON.parse(r.dataset.orig || '{}'), v = val(r); return ['date', 'in', 'out', 'note'].some(k => (o[k] || '') !== (v[k] || '')); };
  const dirty = () => removed.length > 0 || $$('.ms-row', m.el).some(r => !r.classList.contains('locked') && (r.dataset.id ? changed(r) : !!val(r).user));
  const count = () => {
    const rs = $$('.ms-row', m.el), tot = rs.reduce((a, r) => a + (+$('[data-c=paid]', r).textContent || 0), 0);
    const nNew = rs.filter(r => !r.dataset.id && val(r).user).length, nEd = rs.filter(r => r.dataset.id && !r.classList.contains('locked') && changed(r)).length;
    const todo = [nNew && `${nNew} new`, nEd && `${nEd} changed`, removed.length && `${removed.length} to delete`].filter(Boolean).join(', ');
    $('#ms-count', m.el).textContent = `${rs.length} shift${rs.length === 1 ? '' : 's'} · ${tot.toFixed(2)} paid hours${todo ? ` · not saved yet: ${todo}` : ''}`;
  };
  const bind = () => {
    if ($('.ms-row', m.el)) $$('.ms-empty', m.el).forEach(x => x.remove());
    $$('.ms-row', m.el).forEach(r => {
      const upd = () => { const v = val(r), c = calc(v.in, v.out), w = $('.ms-why', r.nextElementSibling);
        $('[data-c=paid]', r).textContent = c.h == null ? '' : c.h.toFixed(2);
        w.textContent = [r.dataset.id ? (changed(r) ? 'Saved · changed, not saved yet' : 'Saved') : 'New · not saved yet', c.why].filter(Boolean).join(' · ');
        w.classList.toggle('warn', !!c.warn); r.classList.toggle('edited', !!r.dataset.id && changed(r)); count(); };
      ['in', 'out', 'date', 'note'].forEach(k => { const x = $(`[data-c=${k}]`, r); x.oninput = x.onchange = upd; });
      if ($('[data-rm]', r)) $('[data-rm]', r).onclick = () => {
        if (r.dataset.id) { if (!confirm('Delete this saved shift when you press Save changes?')) return; removed.push(+r.dataset.id); }
        r.nextElementSibling.remove(); r.remove(); count(); };
      if ($('[data-copy]', r)) $('[data-copy]', r).onclick = () => { const v = val(r); r.nextElementSibling.insertAdjacentHTML('afterend', row({ date: v.date, in: v.in, out: v.out, note: v.note })); bind(); };
    });
    count();
  };
  // the shifts already saved for a date
  const showHol = d => { const h = holidayOn(d); $('#ms-hol', m.el).innerHTML = h ? `<div class="note hol-note">🎉 <b>${esc(fmtDate(d, { weekday: 'long', day: 'numeric', month: 'short' }))} is a public holiday: ${esc(h.name)}.</b> ${payRulesOn() ? 'Hours worked today are paid at the public holiday rate (Payroll → Overtime & public holidays).' : 'The overtime & public holiday rules aren\'t checked yet, so holiday rates are not being paid. Check them in Payroll → Overtime & public holidays.'}</div>` : ''; };
  const load = async d => {
    showHol(d);
    body.innerHTML = '<tr><td colspan="7" class="muted small">Loading saved shifts…</td></tr>'; removed.length = 0;
    let list = []; try { list = await api(`/api/staff/timesheets?${new URLSearchParams({ from: d, to: d })}`); } catch (e) { toast(e.message, 6000); }
    list.sort((x, y) => x.name.localeCompare(y.name) || x.clock_in.localeCompare(y.clock_in));
    body.innerHTML = list.map(t => { const v = { date: t.clock_in.slice(0, 10), user: t.user_id, in: t.clock_in.slice(11, 16), out: t.clock_out ? t.clock_out.slice(11, 16) : '', note: t.notes || '' };
      return row({ ...v, id: t.id, orig: v, locked: !!t.paid_run_id }); }).join('')
      || `<tr class="ms-empty"><td colspan="7" class="muted small">No shifts saved for ${esc(fmtDate(d, { weekday: 'long', day: 'numeric', month: 'short' }))} yet. Choose the times and staff above and press <b>Add</b>.</td></tr>`;
    bind();
  };
  const defaults = () => ({ date: $('#ms-day', m.el).value, in: $('#ms-in', m.el).value, out: $('#ms-out', m.el).value });
  let shown = day;
  $('#ms-day', m.el).onchange = () => { const d = $('#ms-day', m.el).value; if (!d || d === shown) return;
    if (dirty() && !confirm('You have changes that aren\'t saved. Show the other date anyway (they will be lost)?')) { $('#ms-day', m.el).value = shown; return; }
    shown = d; load(d); };
  $('#ms-add', m.el).onclick = () => { body.insertAdjacentHTML('beforeend', row(defaults())); bind(); };
  $('#ms-all', m.el).onclick = () => {
    // drop empty rows, then a row for each person picked who has no shift (saved or new) on that date
    $$('.ms-row', m.el).forEach(r => { if (!r.dataset.id && !val(r).user) { r.nextElementSibling.remove(); r.remove(); } });
    const d = defaults(), who = $('#ms-who', m.el).value, have = $$('.ms-row', m.el).filter(r => val(r).date === d.date).map(r => val(r).user);
    let pick = who === 'all' ? emps.filter(e => !have.includes(String(e.id))) : emps.filter(e => String(e.id) === who);
    if (!pick.length) return toast(who === 'all' ? 'Everyone already has a shift on that date: change their rows below' : 'Choose a staff member', 5000);
    if (who !== 'all' && have.includes(who) && !confirm(`${pick[0].name} already has a shift on that date. Add a second shift (e.g. a split shift)? To fix the first one, change its row instead.`)) return;
    body.insertAdjacentHTML('beforeend', pick.map(e => row({ ...d, user: e.id })).join('')); bind();
  };
  const stamps = v => ({ clock_in: v.date && v.in ? `${v.date}T${v.in}` : '', clock_out: v.date && v.out ? `${v.out < v.in ? addDays(v.date, 1) : v.date}T${v.out}` : '' });
  const setWhy = (r, msg) => { const w = $('.ms-why', r.nextElementSibling); w.textContent = '⚠ ' + msg; w.classList.add('bad'); };
  $('#ms-save', m.el).onclick = async () => {
    const rs = $$('.ms-row', m.el).filter(r => !r.classList.contains('locked'));
    const fresh = rs.filter(r => !r.dataset.id && val(r).user), edits = rs.filter(r => r.dataset.id && changed(r));
    $$('.ms-row', m.el).filter(r => !r.dataset.id && !val(r).user).forEach(r => setWhy(r, 'Choose the staff member (or remove the row)'));
    if (!fresh.length && !edits.length && !removed.length) return toast('Nothing to save: add a shift or change a row first');
    const btn = $('#ms-save', m.el); btn.disabled = true; btn.textContent = 'Saving…';
    let saved = 0, failed = 0;
    try {
      if (fresh.length) {
        const r = await api('/api/staff/timesheets/bulk', { body: { entries: fresh.map(x => { const v = val(x); return { user_id: v.user, ...stamps(v), notes: v.note }; }) } });
        r.results.forEach(x => { if (x.ok) saved++; else { failed++; setWhy(fresh[x.i], x.error); } });
      }
      for (const x of edits) {
        const v = val(x);
        try { await api(`/api/staff/timesheets/${x.dataset.id}`, { method: 'PUT', body: { ...stamps(v), notes: v.note } }); saved++; } catch (e) { failed++; setWhy(x, e.message); }
      }
      for (const id of removed.splice(0)) { try { await api(`/api/staff/timesheets/${id}`, { method: 'DELETE' }); saved++; } catch (e) { failed++; toast(`A shift couldn't be deleted: ${e.message}`, 6000); } }
    } catch (e) { toast(e.message, 6000); }
    btn.disabled = false; btn.textContent = 'Save changes';
    toast(`✅ ${saved} change${saved === 1 ? '' : 's'} saved${failed ? ` · ${failed} need fixing` : ''}`, 5000);
    if (!failed) { window.__tsSaved = true; m.close(); after(); return; }
    // keep the rows with a problem; the rest show as saved
    const bad = new Set($$('.ms-why.bad', m.el).map(w => w.closest('tr').previousElementSibling));
    const keep = $$('.ms-row', m.el).filter(r => bad.has(r) && !r.dataset.id).map(r => ({ ...val(r), why: $('.ms-why', r.nextElementSibling).textContent }));
    const keepEd = new Map($$('.ms-row', m.el).filter(r => bad.has(r) && r.dataset.id).map(r => [r.dataset.id, { v: val(r), why: $('.ms-why', r.nextElementSibling).textContent }]));
    await load(shown); after();
    $$('.ms-row', m.el).forEach(r => { const k = keepEd.get(r.dataset.id); if (!k) return;
      ['date', 'in', 'out', 'note'].forEach(f => { $(`[data-c=${f}]`, r).value = k.v[f]; }); $('[data-c=in]', r).dispatchEvent(new Event('input')); setWhy(r, k.why.replace(/^⚠ /, '')); });
    keep.forEach(k => { body.insertAdjacentHTML('beforeend', row(k)); bind(); setWhy($$('.ms-row', m.el).pop(), k.why.replace(/^⚠ /, '')); });
  };
  load(day);
}
// Timesheets by person: a card each — days worked, paid hours, each shift on one line (tap to edit), warnings, quick add
function tsPersonCards(rows, emps, f, { order = null, addEmpty = true, empty = '' } = {}) {
  const by = {}; rows.forEach(r => (by[r.user_id] = by[r.user_id] || { name: r.name, no: r.employee_no, list: [] }).list.push(r));
  // people with timesheet access see everyone on the clock (so a shift can be added for someone with none yet)
  if (canTS() && !f.user_id && addEmpty) emps.forEach(e => { if (!by[e.id]) by[e.id] = { name: e.name, no: e.employee_no, list: [] }; });
  // OWNER-LISTS: the cards follow the list's sort (first / last name, employee no., paid hours)
  const paidOf = id => by[id].list.reduce((a, r) => a + (r.clock_out ? (r.paid_hours ?? r.hours) : 0), 0);
  const ids = order ? order(Object.keys(by).map(id => ({ id, name: by[id].name, employee_no: by[id].no || '', hours: paidOf(id), paid_hours: paidOf(id) }))).map(x => x.id)
    : Object.keys(by).sort((a, b) => by[a].name.localeCompare(by[b].name));
  if (!ids.length) return `<div class="empty">${empty || 'No shifts in this period. Use "Clock in" in the sidebar to start a shift.'}</div>`;
  const day = f.to && f.to <= today() ? f.to : today();
  return `<div class="ts-cards">${ids.map(id => {
    const P = by[id], list = P.list.slice().sort((a, b) => a.clock_in.localeCompare(b.clock_in));
    const paid = list.reduce((a, r) => a + (r.clock_out ? (r.paid_hours ?? r.hours) : 0), 0), days = new Set(list.map(r => r.clock_in.slice(0, 10))).size;
    const flag = r => !r.clock_out ? '<span class="ts-flag">still clocked in</span>' : r.hours > 12 ? '<span class="ts-flag">over 12 h — forgot to clock out?</span>' : r.hours < 0.25 ? '<span class="ts-flag">under 15 min</span>' : '';
    const warn = list.filter(r => flag(r)).length;
    const span = f.from && f.to ? Math.round((Date.parse(f.to) - Date.parse(f.from)) / 864e5) + 1 : 99;
    // the Add row picks a day of these dates (the first weekday with no hours), or any date when the dates are long
    const have = new Set(list.map(r => r.clock_in.slice(0, 10))), dl = span <= 31 ? QE.days(f.from, f.to) : [];
    const pick = dl.find(d => !have.has(d) && ![0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay()) && d <= today()) || (dl.includes(day) ? day : dl[dl.length - 1]);
    const dateBox = dl.length ? `<select name="d" aria-label="Day">${dl.map(d => `<option value="${d}" ${d === pick ? 'selected' : ''}>${QE.dayShort(d)}</option>`).join('')}</select>` : `<input type="date" name="d" value="${day}" aria-label="Date">`;
    return `<div class="panel ts-card" data-card="${id}"><div class="ts-head"><div><b>${esc(P.name)}</b>${P.no ? ` <span class="small muted">${esc(P.no)}</span>` : ''}</div>
        <div class="ts-sum"><span><b>${days}</b> day${days === 1 ? '' : 's'}</span><span><b>${paid.toFixed(2)}</b> paid h</span>${warn ? `<span class="ts-flag">⚠ ${warn}</span>` : ''}</div></div>
      ${list.length ? `<div class="ts-lines">${list.map(r => QE.lineHTML(r)).join('')}</div>` : '<p class="small muted" style="margin:6px 0">No shifts in these dates.</p>'}
      ${canTS() && !(list.length && list.every(r => r.paid_run_id)) ? `<div class="ts-cardfoot">${span <= 31 ? `<button type="button" class="btn sm ghost ts-wk" data-wk="${id}" title="All the days in these dates, each one editable">${span <= 7 ? 'Edit week' : 'Edit days'}</button>` : ''}
        <form class="ts-add" data-qu="${id}" aria-label="Add a shift for ${esc(P.name)}">${dateBox}<input type="time" name="a" value="${S.normal_start || '09:00'}" aria-label="Start"><span class="muted">–</span><input type="time" name="b" value="${S.normal_finish || '17:00'}" aria-label="Finish"><button class="btn sm">+ Add</button></form></div>` : ''}</div>`;
  }).join('')}</div>`;
}
// Accruals: annual / sick leave balances this year. Admin and Super admin: Edit → change allowances and days left → Save;
// add or edit leave taken. Removing a record: Super admin. Staff have no access.
async function leaveModal(emps, year, editing = false) {
  const L = await api(`/api/staff/leave${year ? '?year=' + year : ''}`), y = L.year, st = L.settings;
  // OWNER-LISTS: balances sort by name or days (not while editing them); leave taken sorts, searches and filters by type and pay status
  const blv = listOf('balances', { fields: { ...NAME_FIELDS(), annual_taken: { label: 'Annual taken', type: 'num', first: 'desc' }, annual_left: { label: 'Annual left', type: 'num' }, sick_taken: { label: 'Sick taken', type: 'num', first: 'desc' }, sick_left: { label: 'Sick left', type: 'num' } } },
    { sort: 'name', dir: 'asc' }, () => again(y, false));
  const people = editing ? L.people : blv.apply(L.people), bth = (label, key) => (editing ? `<th class="r">${label}</th>` : blv.th(label, key, { r: true }));
  const leaveStatus = r => (!r.paid ? 'unpaid' : r.paid_in_run ? 'run' : 'waiting');
  const llv = listOf('leave', { fields: { date_from: { label: 'Date', type: 'date', first: 'desc' }, ...NAME_FIELDS(), kind: { label: 'Type', type: 'text', get: r => L.kinds[r.kind] || r.kind, then: 'date_from' }, days: { label: 'Days', type: 'num', first: 'desc' } },
    search: r => [r.name, r.notes, L.kinds[r.kind]], placeholder: 'Name, note…',
    selects: [{ key: 'kind', label: 'Type', options: Object.entries(L.kinds), test: (r, v) => r.kind === v },
      { key: 'status', label: 'Status', options: [['run', 'Paid in a pay run'], ['waiting', 'Paid leave, not in a pay run yet'], ['unpaid', 'Unpaid leave']], test: (r, v) => leaveStatus(r) === v }] },
  { sort: 'date_from', dir: 'desc' }, () => drawLeave());
  const num = (n, v, w = 70) => `<input type="number" step="0.5" name="${n}" value="${v}" style="width:${w}px;text-align:right;padding:6px">`;
  const m = openModal(`<h2 style="font-size:1.4rem">🌴 Accruals — ${y}</h2>
    <form id="ac">
    <p class="small muted">${editing
      ? `Each year: ${num('leave_annual_days', st.leave_annual_days)} days annual leave · ${num('leave_sick_days', st.leave_sick_days)} days sick leave · ${num('leave_day_hours', st.leave_day_hours)} hours paid per leave day (hourly staff). Change anyone's <b>days left</b> below (e.g. days carried over), then Save.`
      : `Each year: <b>${esc(st.leave_annual_days)}</b> days annual leave, <b>${esc(st.leave_sick_days)}</b> days sick leave. Paid leave is added to the pay (hourly staff: days × ${esc(st.leave_day_hours)} h × rate) and shows on payslips with the year to date.`}</p>
    <div class="scroll"><table class="t"><thead><tr>${editing ? '<th>Staff</th>' : blv.th('Staff', 'name')}${bth('Annual taken', 'annual_taken')}${bth('Annual left', 'annual_left')}${bth('Sick taken', 'sick_taken')}${bth('Sick left', 'sick_left')}<th class="r">Other / unpaid</th></tr></thead><tbody>
      ${people.map(p => `<tr data-pid="${p.id}"><td><b>${esc(p.name)}</b>${!editing && (p.annual_adj || p.sick_adj) ? `<div class="small muted">adjusted${p.annual_adj ? ` annual ${p.annual_adj > 0 ? '+' : ''}${p.annual_adj}` : ''}${p.sick_adj ? ` sick ${p.sick_adj > 0 ? '+' : ''}${p.sick_adj}` : ''}</div>` : ''}</td>
        <td class="r">${p.annual_taken}</td><td class="r">${editing ? num('annual_left', p.annual_left) : `<b>${p.annual_left}</b>`}</td>
        <td class="r">${p.sick_taken}</td><td class="r">${editing ? num('sick_left', p.sick_left) : `<b>${p.sick_left}</b>`}</td><td class="r">${p.other_taken} / ${p.unpaid_taken}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No staff on the time clock.</td></tr>'}</tbody></table></div>
    <div class="rp-btns" style="margin-top:10px">${editing ? '<button type="button" class="btn ghost" id="ac-cancel">Cancel</button><button class="btn coral">💾 Save</button>' : '<button type="button" class="btn coral" id="ac-edit" style="grid-column:1/-1">✏️ Edit</button>'}</div>
    </form>
    ${editing ? '' : `<h3 style="font-size:1.05rem;margin-top:16px">Add leave taken</h3>
    <form id="lv" class="rp">
      <label class="small"><b>Staff</b><select name="user_id">${(emps.length ? emps : L.people).map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>
      <label class="small"><b>Type</b><select name="kind">${Object.entries(L.kinds).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
      <div class="rp-dates"><label class="ts-date"><span>From</span><input type="date" name="date_from" value="${today()}"></label><label class="ts-date"><span>To</span><input type="date" name="date_to" value="${today()}"></label></div>
      <label class="small"><b>Days</b> <span class="muted">(working days off — e.g. 1, 0.5, 3)</span><input type="number" name="days" step="0.5" min="0.5" value="1"></label><p class="small" id="lv-hol" style="margin:-4px 0 0;color:var(--p-ink)"></p>
      <label class="small"><b>Note</b><input name="notes" placeholder="e.g. medical certificate seen"></label>
      <button class="btn coral">Save leave</button>
    </form>
    <h3 style="font-size:1.05rem;margin-top:16px">Leave taken in ${y}</h3>
    <div id="lv-list"></div>
    <div class="actions" style="justify-content:space-between"><button class="btn sm ghost" id="lv-prev">← ${+y - 1}</button><button class="btn sm ghost" id="lv-next">${+y + 1} →</button></div>`}`, { wide: true });
  const again = (yy = y, ed = false) => { m.close(); leaveModal(emps, yy, ed); };
  const A = $('#ac', m.el);
  if (!editing) blv.bind(A);
  if ($('#ac-edit', m.el)) $('#ac-edit', m.el).onclick = () => again(y, true);
  if ($('#ac-cancel', m.el)) $('#ac-cancel', m.el).onclick = () => again(y, false);
  A.onsubmit = async e => {
    e.preventDefault(); if (!editing) return;
    const body = { year: y, leave_annual_days: A.leave_annual_days.value, leave_sick_days: A.leave_sick_days.value, leave_day_hours: A.leave_day_hours.value,
      people: $$('tr[data-pid]', A).map(tr => ({ id: tr.dataset.pid, annual_left: $('[name=annual_left]', tr).value, sick_left: $('[name=sick_left]', tr).value })) };
    try { await api('/api/staff/leave/balances', { method: 'PUT', body }); toast('Accruals saved'); again(y, false); } catch (err) { toast(err.message, 6000); }
  };
  if (editing) return;
  const F = $('#lv', m.el);
  // working days off: weekdays, not counting public holidays (they're paid as public holidays, not taken from leave)
  const days = () => { const a = F.date_from.value, b = F.date_to.value; if (!a || !b || b < a) return; let n = 0; const skip = [];
    for (let d = a; d <= b; d = addDays(d, 1)) { const w = new Date(d + 'T00:00:00Z').getUTCDay(); if (w === 0 || w === 6) continue; const h = holidayOn(d); if (h) { skip.push(h); continue; } n++; }
    F.days.value = n || (skip.length ? 0 : 1);
    const note = $('#lv-hol', m.el); if (note) note.innerHTML = skip.length ? `🎉 Not counted: ${skip.map(h => `<b>${esc(h.name)}</b> (${esc(fmtDate(h.date, { weekday: 'short', day: 'numeric', month: 'short' }))})`).join(', ')}, a public holiday${skip.length === 1 ? '' : 's'}. It's paid as a public holiday, not taken from leave.` : ''; };
  F.date_from.onchange = () => { if (F.date_to.value < F.date_from.value) F.date_to.value = F.date_from.value; days(); }; F.date_to.onchange = days;
  // S56: more than the balance asks first (the server refuses it otherwise)
  const overOk = (fn, body) => fn(body).catch(err => { if (err.data && err.data.over_balance && confirm(err.message)) return fn({ ...body, allow_over: true }); throw err; });
  F.onsubmit = async e => { e.preventDefault(); try { await overOk(b => api('/api/staff/leave', { body: b }), Object.fromEntries(new FormData(F))); toast('Leave saved'); again(); } catch (err) { toast(err.message, 6000); } };
  const drawLeave = () => {
    const host = $('#lv-list', m.el); if (!host) return;
    const shown = llv.apply(L.rows);
    host.innerHTML = L.rows.length ? `${L.rows.length > 1 ? llv.bar({ shown: shown.length, total: L.rows.length }) : ''}${shown.length ? `<div class="scroll"><table class="t"><thead><tr>${llv.th('Dates', 'date_from')}${llv.th('Staff', 'name')}${llv.th('Days', 'days', { r: true })}<th></th></tr></thead><tbody>${shown.map(r => `<tr><td data-l="Dates">${fmtDate(r.date_from, { day: 'numeric', month: 'short' })}${r.date_to !== r.date_from ? '–' + fmtDate(r.date_to, { day: 'numeric', month: 'short' }) : ''}</td><td data-l="Staff"><b>${esc(r.name)}</b><div class="small muted">${esc(L.kinds[r.kind] || r.kind)}${r.notes ? ' · ' + esc(r.notes) : ''}${leaveStatus(r) === 'waiting' ? ' · not in a pay run yet' : ''}</div></td><td class="r" data-l="Days">${r.days} d</td><td data-l="" style="white-space:nowrap"><button class="btn sm ghost" data-lvedit="${r.id}">Edit</button>${isAdmin() ? ` <button class="btn sm ghost" data-lvdel="${r.id}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${lvEmpty(llv, L.rows, 'leave records')}</div>`}` : '<p class="small muted">None yet.</p>';
    llv.bind(host); bindClear2(host, llv);
    bindLeave(host);
  };
  const bindLeave = host => {
  $$('[data-lvedit]', host).forEach(b => b.onclick = () => {
    const r = L.rows.find(x => x.id == b.dataset.lvedit);
    editModal(`Edit leave — ${r.name}`, [{ n: 'kind', l: 'Type', t: 'select', o: Object.entries(L.kinds) }, { n: 'days', l: 'Days', t: 'number', step: '0.5' }, { n: 'date_from', l: 'From', t: 'date' }, { n: 'date_to', l: 'To', t: 'date' }, { n: 'notes', l: 'Note', full: 1 }],
      r, v => overOk(b => api(`/api/staff/leave/${r.id}`, { method: 'PUT', body: b }), v).then(() => again()));
  });
  $$('[data-lvdel]', host).forEach(b => b.onclick = async () => { if (!confirm('Remove this leave?')) return; await api(`/api/staff/leave/${b.dataset.lvdel}`, { method: 'DELETE' }); again(); });
  };
  drawLeave();
  $('#lv-prev', m.el).onclick = () => again(+y - 1); $('#lv-next', m.el).onclick = () => again(+y + 1);
}
// Reports: timesheet or payslip, for everyone / each person on their own page / one person, for any dates
async function quickRange(v) {
  const t = today(), mon = addDays(t, -((new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7)), first = t.slice(0, 8) + '01', lmEnd = addDays(first, -1);
  if (v === 'pp' || v === 'lp') { const pp = await api('/api/staff/payroll/period'); return v === 'pp' ? pp.current : pp.previous; }
  if (v === 'fy' || v === 'lfy') { const m = await listMeta(), p = m && m.periods[v === 'fy' ? 'this_fy' : 'last_fy']; if (p) return [p.from, p.to]; }
  return { tw: [mon, addDays(mon, 6)], lw: [addDays(mon, -7), addDays(mon, -1)], tm: [first, t], lm: [lmEnd.slice(0, 8) + '01', lmEnd] }[v];
}
function reportsModal(emps, cur) {
  const adm = L('reports') >= 1 && wide(), people = emps.length ? emps : [{ id: ME.id, name: ME.name }];
  const m = openModal(`<h2 style="font-size:1.4rem">Reports</h2>
    <form id="rp" class="rp">
      <label class="small"><b>Report</b><select name="kind"><option value="ts">Timesheet</option>${adm ? '<option value="ps">Payslip</option>' : ''}</select></label>
      <label class="small"><b>Who</b><select name="who">${adm ? `<option value="all">All staff on one sheet</option><option value="each">Each person on their own page</option>` : ''}${people.map(e => `<option value="${e.id}" ${String(cur.user_id) === String(e.id) ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
      <label class="small"><b>Dates</b><select name="q"><option value="">Dates on screen</option><option value="pp">This pay period</option><option value="lp">Last pay period</option><option value="tw">This week (Mon–Sun)</option><option value="lw">Last week</option><option value="tm">This month</option><option value="lm">Last month</option><option value="fy">This financial year</option><option value="lfy">Last financial year</option></select></label>
      <div class="rp-dates"><label class="ts-date"><span>From</span><input type="date" name="from" value="${cur.from}"></label><label class="ts-date"><span>To</span><input type="date" name="to" value="${cur.to}"></label></div>
      <p class="small muted" id="rp-note" style="margin:0"></p>
      <div class="rp-btns"><button type="button" class="btn coral" id="rp-print">🖨 Print</button>${window.riyser ? '<button type="button" class="btn" id="rp-pdf">Save PDF</button>' : ''}<button type="button" class="btn ghost" id="rp-email">📧 Email</button></div>
    </form>`);
  m.el.style.maxWidth = '480px';
  const F = $('#rp', m.el);
  const note = () => {
    const k = F.kind.value, w = F.who.value;
    $('#rp-note', m.el).textContent = k === 'ps'
      ? `Payslips per pay period. A finalised pay run's payslip is used if there is one; otherwise a DRAFT is worked out from the timesheets. Email sends each person their own payslip (to the email on their Staff record).`
      : w === 'each' ? 'Each person on their own page (prints one after another). Email sends one sheet with everyone.' : 'Email goes to the people set up for timesheets, with a copy to you.';
  };
  F.kind.onchange = F.who.onchange = note; note();
  F.q.onchange = async () => { if (!F.q.value) return; const [a, b] = await quickRange(F.q.value); F.from.value = a; F.to.value = b; };
  const q = () => { const w = F.who.value; if (!F.from.value || !F.to.value) throw new Error('Choose the dates'); return { from: F.from.value, to: F.to.value, ...(w !== 'all' && w !== 'each' ? { user_id: w } : {}), ...(w === 'each' ? { each: '1' } : {}) }; };
  const open = (title, html) => printHTML(html, title);
  // the payslips or timesheet for the choices, as HTML (printed, or saved as a PDF in the desktop program)
  const build = async () => {
    const p = q(), who = p.user_id ? ' ' + ((people.find(e => String(e.id) === String(p.user_id)) || {}).name || '') : '';
    if (F.kind.value === 'ps') {
      const { payslips } = await api(`/api/staff/payslips/build?${new URLSearchParams({ from: p.from, to: p.to, ...(p.user_id ? { user_id: p.user_id } : {}) })}`);
      if (!payslips.length) throw new Error('No payslips for these dates (no paid hours, or no pay rate under Staff)');
      return { title: `Payslips${who} ${p.from} to ${p.to}`, html: payslips.map(x => payslipHTML(x, x)).join('') };
    }
    const r = await api(`/api/staff/timesheets/sheet?${new URLSearchParams(p)}`);
    return { title: `Timesheet${who} ${p.from} to ${p.to}`, html: r.html };
  };
  $('#rp-print', m.el).onclick = async () => { try { const d = await build(); open(d.title, d.html); } catch (e) { toast(e.message, 6000); } };
  if ($('#rp-pdf', m.el)) $('#rp-pdf', m.el).onclick = async () => { try { const d = await build(); await savePdf(d.title, d.html); } catch (e) { toast(e.message, 6000); } };
  $('#rp-email', m.el).onclick = async () => {
    const b = $('#rp-email', m.el); b.disabled = true;
    try {
      const p = q();
      if (F.kind.value === 'ps') {
        if (!confirm(p.user_id ? 'Email this person their payslip(s) for these dates?' : 'Email every staff member their own payslip(s) for these dates?')) { b.disabled = false; return; }
        const r = await emailPayslips({ from: p.from, to: p.to, ...(p.user_id ? { user_id: p.user_id } : {}) });
        toast(emailResult(r), 12000);
      } else {
        const r = await api('/api/staff/timesheets/email', { body: { from: p.from, to: p.to, ...(p.user_id ? { user_id: p.user_id } : {}) } });
        toast(`✅ Timesheet sent to ${r.sent_to.join(', ')}`, 7000);
      }
    } catch (e) { toast(e.message, 8000); }
    b.disabled = false;
  };
}
// OWNER-QUICKEDIT (2.2.5): Timesheets opens on the pay period the pay run is on (the day after the last finalised pay
// run), the same dates as Payroll, so the hours on the cards match the pay run. Payroll's "Timesheets for these dates"
// opens it on that pay run's dates.
async function tsDefaultRange() {
  if (window.__tsRange) { const r = window.__tsRange; window.__tsRange = null; return r; }
  try {
    const pp = await api('/api/staff/payroll/period'), o = pp.open;
    return o && o[1] >= addDays(today(), -35) && o[0] <= addDays(today(), 31) ? o : pp.current;   // a long-unpaid period: this one instead
  } catch { return [addDays(today(), -13), today()]; }
}
// "Done entering? Finalise payroll": on a pay period's timesheets, what still needs a look and a button to that pay run
function finaliseBar(all, f, isPeriod) {
  if (!isPeriod || L('payroll') < 1 || !all.length) return '';
  const done = all.filter(r => r.clock_out), people = new Set(all.map(r => r.user_id)).size, hrs = done.reduce((a, r) => a + (r.paid_hours ?? r.hours), 0);
  if (all.every(r => r.paid_run_id)) return `<div class="ts-final paid" id="ts-final"><div class="grow"><b>✓ This pay period is paid</b><div class="small muted">${people} staff · ${hrs.toFixed(2)} paid hours</div></div><a class="btn sm ghost" href="#/history">Pay history →</a></div>`;
  const open = all.filter(r => !r.clock_out).length, unap = done.filter(r => !r.approved_by && !r.paid_run_id).length, long = done.filter(r => r.hours > 12).length;
  const hols = holidaysIn(f.from, f.to);
  const todo = [open && `${open} still clocked in`, long && `${long} over 12 hours`, unap && `${unap} not approved`].filter(Boolean);
  const holTxt = hols.length ? `<div class="small hol-line">🎉 Public holiday${hols.length === 1 ? '' : 's'} in this pay period: ${hols.map(h => `<b>${esc(h.name)}</b> ${esc(fmtDate(h.date, { weekday: 'short', day: 'numeric', month: 'short' }))} (${all.filter(r => r.clock_in.slice(0, 10) === h.date).length ? `worked by ${new Set(all.filter(r => r.clock_in.slice(0, 10) === h.date).map(r => r.user_id)).size}` : 'nobody worked'})`).join(' · ')}. ${payRulesOn() ? 'Holiday rates are worked out in the pay run.' : '<b>The overtime & public holiday rules aren\'t checked yet, so holiday rates won\'t be paid.</b>'}</div>` : '';
  return `<div class="ts-final${todo.length ? ' todo' : ''}" id="ts-final"><div class="grow"><b>${todo.length ? 'Before you finalise' : 'Timesheets look ready'}</b>
      <div class="small muted">${people} staff · ${hrs.toFixed(2)} paid hours${todo.length ? ` · <span class="ts-flag">⚠ ${esc(todo.join(' · '))}</span>` : ''}</div>${holTxt}</div>
    <button type="button" class="btn primary" id="t-final" title="Open the pay run for ${esc(QE.period(f.from, f.to, false))}">Finalise payroll →</button></div>`;
}
async function renderTimesheets(f) {
  await listMeta();
  // OWNER-LISTS: a Year or Period chosen before (e.g. "Last financial year") opens again; otherwise the pay run's pay period
  if (!f || !f.from) {
    const saved = LV.load('timesheets', ME.id).pick, r = !window.__tsRange && saved && LV.rangeOf(saved, LISTMETA);
    const [a, b] = r ? [r.from, r.to] : await tsDefaultRange(); f = { ...(f || {}), from: a, to: b };
  }
  let PP = null; try { PP = await api(`/api/staff/payroll/period?date=${f.from}`); } catch { }
  const isPeriod = PP && PP.current[0] === f.from && PP.current[1] === f.to, isOpen = isPeriod && PP.open && PP.open[0] === f.from && PP.open[1] === f.to;
  const qs = new URLSearchParams(f).toString();
  const qsNoSort = new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'sort'))).toString();
  const all = await api(`/api/staff/timesheets?${qsNoSort}`);
  // OWNER-LISTS: sort (headings or "Sort by"), Search, Status; Year / Period change the dates (and fetch them)
  const tsStatus = r => (!r.clock_out ? 'on shift' : r.paid_run_id ? 'paid' : r.approved_by ? 'approved' : 'not approved');
  const lv = listOf('timesheets', {
    fields: { date: { label: 'Date', type: 'date', get: r => r.clock_in, first: 'desc' }, ...NAME_FIELDS(), employee_no: { label: 'Employee no.', type: 'text', then: 'date' },
      hours: { label: 'Hours', type: 'num', first: 'desc' }, paid_hours: { label: 'Paid hours', type: 'num', get: r => r.paid_hours ?? r.hours, first: 'desc' }, status: { label: 'Status', type: 'text', get: tsStatus, then: 'date' } },
    search: r => [r.name, r.employee_no, r.notes], placeholder: 'Name, emp. no., note…',
    date: r => r.clock_in, dateLabel: 'Shift date', datesRequired: true, serverDates: true,
    selects: [{ key: 'status', label: 'Status', options: [['approved', 'Approved'], ['unapproved', 'Not approved'], ['on', 'Still clocked in'], ['paid', 'In a pay run']],
      test: (r, v) => (v === 'approved' ? !!r.approved_by : v === 'unapproved' ? !!r.clock_out && !r.approved_by : v === 'on' ? !r.clock_out : !!r.paid_run_id) }],
  }, { sort: 'date', dir: 'desc' }, (c, { dates, cleared }) => {
    if (dates) {
      if (cleared) { c.state.pick = null; c.save(); return renderTimesheets({ view: f.view }); }   // back to the pay run's pay period
      const r = c.range(); if (!r) return drawList();                                               // custom: the From / To boxes
      c.state.pick = { year: c.state.year, period: c.state.period }; c.save(); return renderTimesheets({ ...f, from: r.from, to: r.to });
    }
    drawList();
  });
  Object.assign(lv.state, LV.pickFor(f.from, f.to, LISTMETA));
  let rows = lv.apply(all);
  if (window.__tsUnlock && !tsUnlocked()) window.__tsUnlock = null; // 15 minutes are up
  // 2.4.0: current staff to choose from; former staff only when they have shifts in these dates (looking back)
  const dir = canTS() ? await api('/api/staff/directory?former=1') : [];
  const emps = dir.filter(e => !e.former && e.on_timeclock), formerEmps = dir.filter(e => e.former && (all.some(r => r.user_id === e.id) || String(f.user_id) === String(e.id)));
  const empOpt = e => `<option value="${e.id}" ${f.user_id == e.id ? 'selected' : ''}>${esc(e.name)}</option>`;
  view().innerHTML = `<div class="ts-filters">
      ${canTS() ? `<select id="t-emp"><option value="">All staff</option>${emps.map(empOpt).join('')}${formerEmps.length ? `<optgroup label="Former staff">${formerEmps.map(empOpt).join('')}</optgroup>` : ''}</select>` : ''}
      <label class="ts-date"><span>From</span><input type="date" id="t-from" value="${f.from}"></label><label class="ts-date"><span>To</span><input type="date" id="t-to" value="${f.to}"></label>
      </div>
    ${PP ? (isPeriod ? `<div class="ts-period"><button type="button" class="btn sm ghost" id="t-pprev" title="Previous pay period" aria-label="Previous pay period">‹</button>
        <div class="ts-period-mid"><span class="ts-period-k">Pay period</span><b>${esc(QE.period(f.from, f.to))}</b>${isOpen ? '<span class="chip">the pay run you\'re working on</span>' : ''}</div>
        <button type="button" class="btn sm ghost" id="t-pnext" title="Next pay period" aria-label="Next pay period">›</button></div>`
      : `<div class="ts-period off"><div class="ts-period-mid"><span class="ts-period-k">Dates</span><b>${esc(QE.period(f.from, f.to))}</b><span class="small muted">not one pay period, so these totals can differ from the pay run</span></div>
        <button type="button" class="btn sm" id="t-pp">Show the pay period (${esc(QE.period(PP.open[0], PP.open[1], false))})</button></div>`) : ''}
    <div class="ts-actions">
      ${tsUnlocked() ? `<span class="chip">🔓 ${esc(window.__tsUnlock.name)} · until ${new Date(window.__tsUnlock.until).toLocaleTimeString('en-FJ', { hour: 'numeric', minute: '2-digit' })}</span><button class="btn sm ghost" id="t-lock">Lock</button>`
        : ''}
      <button class="btn sm ghost" id="t-print">🧾 Reports</button>
      <button class="btn sm ghost" id="t-email" title="Send this timesheet to the people set up for timesheets, and a copy to you">📧 Email timesheet</button>
      ${L('reports') >= 1 && wide() ? `<button class="btn sm ghost" id="t-admin" title="Every staff member's hours and pay for these dates, to the admin">📧 All hours to admin</button>` : ''}
      ${canTS() ? '<button class="btn sm primary" id="t-multi" title="Enter or fix start and finish times for many staff on a day">🗓 Bulk Entry</button>' : ''}${L('leave') >= 1 ? '<button class="btn sm ghost" id="t-leave">🌴 Accruals</button>' : ''}<button class="btn sm ghost" id="t-add">+ ${canTS() ? 'One shift' : 'Enter my shift'}</button></div>
    <p class="small muted no-print" style="margin:-6px 0 10px">${L('timesheets') >= 3 ? 'Full access: view, enter, change and delete shifts' : L('timesheets') >= 2 ? 'Add & edit: view, enter and change shifts (deleting needs Full access)' : L('timesheets') >= 1 ? 'View: see shifts; enter your own' : 'Your own shifts: view and enter them. To change one, ask your supervisor'}${ME.team_only && L('timesheets') ? ' · your team only' : ''}.</p>
    ${(() => { let br = []; try { br = JSON.parse(S.payroll_breaks || '[]'); } catch { } return `<p class="small muted" style="margin:0 0 8px">${br.length ? `Payroll rule: ${br.map(b => `shifts over ${b.after_hours}h have a ${b.minutes}-minute unpaid break`).join('; ')}. Paid hours = hours − unpaid break.` : 'No unpaid break rule set (Payroll → Payroll rules).'}</p>`; })()}
    ${finaliseBar(all, f, isPeriod)}
    <div id="ts-list"></div>`;
  if ($('#t-final')) $('#t-final').onclick = () => { window.__prPeriod = [f.from, f.to]; location.hash = '#/payroll'; };
  if (window.__tsSaved) { window.__tsSaved = false; const b = $('#ts-final'); if (b) { b.classList.add('flash'); b.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }
  const listHTML = () => `${lv.bar({ shown: rows.length, total: all.length })}
    <div class="tiles">${Object.entries(rows.reduce((o, r) => { o[r.name] = (o[r.name] || 0) + (r.paid_hours ?? r.hours); return o; }, {})).map(([n, h]) => `<div class="tile"><div class="k">${esc(n)}</div><div class="v">${h.toFixed(2)}</div><div class="s">paid hours</div></div>`).join('') || ''}</div>
    ${(() => { // week by week (from the pay day): each person's paid hours per day, days worked, week total, running total
      const sd = /^\d{4}-\d{2}-\d{2}$/.test(S.pay_cycle_start || '') && ['26', '52'].includes(String(S.pay_periods_per_year || '26')) ? new Date(S.pay_cycle_start + 'T00:00:00Z').getUTCDay() : 1;
      const wk = d => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() - sd + 7) % 7)), W = {};
      rows.filter(r => r.clock_out).forEach(r => { const d = r.clock_in.slice(0, 10), w = wk(d); const p = ((W[w] = W[w] || {})[r.name] = W[w][r.name] || {}); p[d] = (p[d] || 0) + (r.paid_hours ?? r.hours); });
      const ks = Object.keys(W).sort(); if (!ks.length) return '';
      let run = 0;
      return `<div class="panel" style="padding:0"><h3 style="padding:14px 16px 0;font-size:1rem">Days and hours worked <span class="small muted">(paid hours per day)</span></h3>` + ks.map(w => {
        const days = Array.from({ length: 7 }, (_, i) => addDays(w, i)), people = Object.keys(W[w]).sort();
        const wt = people.reduce((a, n) => a + Object.values(W[w][n]).reduce((x, y) => x + y, 0), 0); run += wt;
        return `<div class="scroll"><table class="t days-t"><thead><tr><th>Week of ${fmtDate(w)}</th>${days.map(d => { const h = holidayOn(d); return `<th class="r${h ? ' hol-th' : ''}"${h ? ` title="Public holiday: ${esc(h.name)}"` : ''}>${h ? '🎉 ' : ''}${fmtDate(d, { weekday: 'short' })}<div class="small muted">${+d.slice(8)}</div></th>`; }).join('')}<th class="r">Days</th><th class="r">Hours</th></tr></thead><tbody>
          ${people.map(n => { const p = W[w][n], tot = Object.values(p).reduce((x, y) => x + y, 0); return `<tr><td><b>${esc(n)}</b></td>${days.map(d => `<td class="r">${p[d] ? p[d].toFixed(2) : NONE}</td>`).join('')}<td class="r">${Object.keys(p).length}</td><td class="r"><b>${tot.toFixed(2)}</b></td></tr>`; }).join('')}
          <tr class="cu-sum"><td colspan="8">Week total <span class="muted">· running total</span></td><td></td><td class="r"><b>${wt.toFixed(2)}</b> <span class="muted">·</span> <b>${run.toFixed(2)}</b></td></tr></tbody></table></div>`;
      }).join('') + '</div>'; })()}
    <div class="chips no-print" style="margin:4px 0 10px"><button class="chip ${(f.view || 'person') === 'person' ? '' : 'gray'}" data-tv="person">By person</button><button class="chip ${f.view === 'list' ? '' : 'gray'}" data-tv="list">All shifts</button></div>
    ${(f.view || 'person') === 'list' ? `<div class="panel" style="padding:0">${table([{ h: 'Staff', s: 'name', f: r => `${esc(r.name)}${r.employee_no ? ` <span class="small muted">${esc(r.employee_no)}</span>` : ''}` }, { h: 'Date', s: 'date', f: r => fmtDate(r.clock_in.slice(0, 10)) }, { h: 'In', f: r => fmtTime(r.clock_in.slice(11)) },
      { h: 'Out', f: r => r.clock_out ? fmtTime(r.clock_out.slice(11)) : '<span class="status open">on shift</span>' }, { h: 'Hours', s: 'hours', f: r => r.hours.toFixed(2), r: 1 }, { h: 'Unpaid break', f: r => r.break_hours ? `−${(r.break_hours * 60).toFixed(0)} min` : NONE, r: 1 }, { h: 'Paid hours', s: 'paid_hours', f: r => `<b>${(r.paid_hours ?? r.hours).toFixed(2)}</b>`, r: 1 },
      { h: 'Status', s: 'status', f: r => `<span class="status ${{ 'on shift': 'open', paid: 'confirmed', approved: 'confirmed', 'not approved': '' }[tsStatus(r)]}">${esc(tsStatus(r))}</span>` }, { h: 'Roster', f: r => QE.rosterText(r) || NONE }, { h: 'Notes', k: 'notes' }],
      rows, { onRow: canTS(), lv, empty: lvEmpty(lv, all, 'shifts') || 'No shifts in this period. Use "Clock in" in the sidebar to start a shift.' })}</div>`
      : tsPersonCards(rows, LV.isFiltered(lv.state, lv.spec, lv.defaults) ? emps.filter(e => LV.matches([e.name, e.employee_no], lv.state.q)) : emps, f, { order: cardOrder, addEmpty: !lv.state.sel.status, empty: lvEmpty(lv, all, 'shifts') })}`;
  if ($('#t-lock')) $('#t-lock').onclick = () => { window.__tsUnlock = null; toast('Timesheets locked'); renderTimesheets(f); };
  if ($('#t-pin')) $('#t-pin').onclick = () => {
    const m = openModal(`<h2 style="font-size:1.3rem">🔐 Enter timesheets for all staff</h2>
      <p class="small muted">Type the 4-digit time-clock PIN of someone with timesheet access (or an Admin). It stays unlocked for 15 minutes on this screen, and entries are recorded as done by them.</p>
      <form id="tp"><input name="pin" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="PIN" style="font-size:1.4rem;letter-spacing:.4em;text-align:center;max-width:160px" required>
      <div class="err"></div><div class="actions"><button class="btn coral">Unlock</button></div></form>`);
    m.el.style.maxWidth = '420px';
    $('#tp', m.el).onsubmit = async e => {
      e.preventDefault();
      try { const r = await api('/api/staff/timesheets/unlock', { body: { pin: e.target.pin.value } }); window.__tsUnlock = r; m.close(); toast(`Unlocked for ${r.name} (15 minutes)`); renderTimesheets(f);
        setTimeout(() => { if (VIEW === 'timesheets' && window.__tsUnlock && window.__tsUnlock.token === r.token) { window.__tsUnlock = null; toast('Timesheets locked again'); renderTimesheets(f); } }, r.until - Date.now() + 500); }
      catch (err) { $('.err', e.target).innerHTML = `<div class="error">${esc(err.message)}</div>`; e.target.pin.value = ''; }
    };
  };
  const tsQuery = () => ({ from: $('#t-from').value, to: $('#t-to').value, ...($('#t-emp') && $('#t-emp').value ? { user_id: $('#t-emp').value } : {}) });
  if ($('#t-leave')) $('#t-leave').onclick = () => leaveModal(emps);
  $('#t-print').onclick = () => reportsModal([...emps, ...formerEmps], {   // reports look back: former staff with shifts in these dates too
     from: $('#t-from').value, to: $('#t-to').value, user_id: $('#t-emp') ? $('#t-emp').value : '' });
  if ($('#t-admin')) $('#t-admin').onclick = async () => {
    if (!confirm('Email every staff member\'s hours and pay for these dates to the admin?')) return;
    const b = $('#t-admin'); b.disabled = true;
    try { const r = await api('/api/staff/timesheets/email', { body: { from: $('#t-from').value, to: $('#t-to').value, to_admin: true } }); toast(`✅ All staff hours sent to ${r.sent_to.join(', ')}`, 7000); }
    catch (e) { toast(e.message, 8000); }
    b.disabled = false;
  };
  $('#t-email').onclick = async () => {
    const b = $('#t-email'); b.disabled = true; b.textContent = 'Sending…';
    try {
      const r = await api('/api/staff/timesheets/email', { body: { from: $('#t-from').value, to: $('#t-to').value, ...($('#t-emp') && $('#t-emp').value ? { user_id: $('#t-emp').value } : {}) } });
      toast(`✅ Timesheet sent to ${r.sent_to.join(', ')}${r.copy_to_me ? ' (including a copy to you)' : ' — add your email under Staff to get a copy'}`, 7000);
    } catch (e) { toast(e.message, 8000); }
    b.disabled = false; b.textContent = '📧 Email timesheet';
  };
  const refilter = () => { lv.state.pick = null; lv.save(); renderTimesheets({ from: $('#t-from').value, to: $('#t-to').value, view: f.view, ...($('#t-emp') && $('#t-emp').value && { user_id: $('#t-emp').value }) }); };
  ['#t-from', '#t-to', '#t-emp'].forEach(s => $(s) && ($(s).onchange = refilter));
  const defs = [{ n: 'clock_in', l: 'Start', t: 'datetime-local', req: 1 }, { n: 'clock_out', l: 'Finish', t: 'datetime-local' }, { n: 'notes', l: 'Notes', full: 1 }];
  if (window.__openBulk && $('#t-multi')) { window.__openBulk = false; setTimeout(() => $('#t-multi').click(), 50); }
  if ($('#t-multi')) $('#t-multi').onclick = () => multiShiftModal(emps, $('#t-to').value > today() ? today() : $('#t-to').value, () => renderTimesheets(f));
  // One shift: Date across, then Start | Finish, then notes (same boxes as the quick add on each card).
  // A finish earlier than the start is the next morning (night shift). Finish blank = still clocked in.
  const shiftModal = ({ title, r = null, staffPick = false, mine = false }) => {
    const d0 = r ? r.clock_in.slice(0, 10) : (f.to && f.to < today() ? f.to : today());
    const a0 = r ? r.clock_in.slice(11, 16) : (S.normal_start || '09:00'), b0 = r ? (r.clock_out ? r.clock_out.slice(11, 16) : '') : (S.normal_finish || '17:00');
    const m = openModal(`<h2 style="font-size:1.35rem">${esc(title)}</h2>
      <form id="sh" class="sh-form">
        ${staffPick ? `<label class="small sh-full"><b>Staff member</b><select name="user_id">${emps.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>` : ''}
        <label class="ts-box sh-full"><span>Date</span><input type="date" name="d" value="${d0}" required></label>
        <label class="ts-box"><span>Start</span><input type="time" name="a" value="${a0}" required></label>
        <label class="ts-box"><span>Finish</span><input type="time" name="b" value="${b0}"></label>
        <p class="small muted sh-full" id="sh-hours" style="margin:0"></p>
        <label class="small sh-full"><b>Notes</b><input name="notes" value="${esc(r ? r.notes || '' : '')}" placeholder="Optional"></label>
        <div class="sh-full sh-btns"><button class="btn coral">Save</button>${r && r.clock_out && L('timesheets') >= 2 && r.user_id !== ME.id ? `<button type="button" class="btn ghost" id="sh-ok">${r.approved_by ? 'Undo approval' : '✓ Approve'}</button>` : ''}${r && L('timesheets') >= 3 ? '<button type="button" class="btn danger" id="sh-del">Delete</button>' : ''}${r && r.approved_by ? `<div class="small muted" style="width:100%">Approved by ${esc(r.approved_by_name || '')}. Changing the shift clears the approval.</div>` : ''}</div>
      </form>`);
    m.el.style.maxWidth = '440px';
    const F = $('#sh', m.el);
    const hrs = () => { const a = F.a.value, b = F.b.value; if (!a || !b) { $('#sh-hours', m.el).textContent = b ? '' : 'No finish: still clocked in.'; return; }
      let mins = (+b.slice(0, 2) * 60 + +b.slice(3)) - (+a.slice(0, 2) * 60 + +a.slice(3)); if (mins <= 0) mins += 1440;
      $('#sh-hours', m.el).textContent = `${(mins / 60).toFixed(2)} hours worked${b <= a ? ' (finishes the next day)' : ''} · unpaid break taken off when paid`; };
    F.a.oninput = F.b.oninput = hrs; hrs();
    F.onsubmit = async e => {
      e.preventDefault();
      const d = F.d.value, a = F.a.value, b = F.b.value;
      const body = { clock_in: `${d}T${a}`, clock_out: b ? `${b <= a ? addDays(d, 1) : d}T${b}` : '', notes: F.notes.value };
      try {
        if (r) await api(`/api/staff/timesheets/${r.id}`, { method: 'PUT', body });
        else await api('/api/staff/timesheets', { body: { ...body, user_id: staffPick ? F.user_id.value : ME.id } });
        m.close(); toast('Shift saved'); renderTimesheets(f);
      } catch (err) { toast(err.message, 6000); }
    };
    if ($('#sh-ok', m.el)) $('#sh-ok', m.el).onclick = async () => { try { await api(`/api/staff/timesheets/${r.id}/approve`, { body: { approved: !r.approved_by } }); m.close(); toast(r.approved_by ? 'Approval removed' : 'Shift approved'); renderTimesheets(f); } catch (e) { toast(e.message); } };
    if ($('#sh-del', m.el)) $('#sh-del', m.el).onclick = async () => { if (!confirm('Delete this shift?')) return; await api(`/api/staff/timesheets/${r.id}`, { method: 'DELETE' }); m.close(); renderTimesheets(f); };
  };
  if ($('#t-add')) $('#t-add').onclick = () => canTS() ? shiftModal({ title: 'Add a shift', staffPick: true }) : shiftModal({ title: 'Enter my shift', mine: true });
  // the list part: drawn now, and again on each sort / filter change (same rows, no fetching)
  const cardOrder = ppl => { const k = ['name', 'last_name', 'employee_no', 'hours', 'paid_hours'].includes(lv.state.sort) ? lv.state.sort : 'name'; return LV.sortRows(ppl, lv.spec.fields, k, k === lv.state.sort ? lv.state.dir : 'asc'); };
  const drawList = () => {
    const host = $('#ts-list'); if (!host) return;
    rows = lv.apply(all);
    host.innerHTML = listHTML(); lv.bind(host); bindClear2(host, lv);
    bindList(host);
  };
  const bindList = host => {
  $$('[data-tv]', host).forEach(b => b.onclick = () => renderTimesheets({ ...f, view: b.dataset.tv }));
  // quick add on a person's card
  $$('[data-qu]', host).forEach(fm => fm.onsubmit = async e => {
    e.preventDefault(); const d = fm.d.value, a = fm.a.value, b = fm.b.value;
    if (!d || !a || !b) return toast('Enter the date, start and finish');
    const btn = $('button', fm); btn.disabled = true;
    try { await api('/api/staff/timesheets', { body: { user_id: fm.dataset.qu, clock_in: `${d}T${a}`, clock_out: `${b < a ? addDays(d, 1) : d}T${b}` } }); toast('Shift added'); renderTimesheets(f); }
    catch (err) { toast(err.message, 6000); btn.disabled = false; }
  });
  // change a shift: Admin and up; delete: Super admin only
  if (canTS() && f.view === 'list') bindRows(host, rows, editShift);
  // OWNER-QUICKEDIT: click a line to change it in place; the bin deletes; Edit week opens the person's days side by side
  $$('.ts-lines', host).forEach(box => QE.bind(box, rows, { onChanged: redraw, more: editShift }));
  $$('[data-wk]', host).forEach(b => b.onclick = () => { const e = emps.find(x => x.id == b.dataset.wk) || {}, r0 = rows.find(r => r.user_id == b.dataset.wk) || {};
    QE.personPanel({ user_id: +b.dataset.wk, name: e.name || r0.name || '', sub: e.position || '', start: f.from, end: f.to, onChanged: async () => { await redraw(); return null; }, more: editShift }); });
  };
  const editShift = r => shiftModal({ title: `Shift — ${r.name}`, r });
  const redraw = () => renderTimesheets(f);
  drawList();
  if ($('#t-pprev')) $('#t-pprev').onclick = () => renderTimesheets({ ...f, from: PP.previous[0], to: PP.previous[1] });
  if ($('#t-pnext')) $('#t-pnext').onclick = () => renderTimesheets({ ...f, from: PP.next[0], to: PP.next[1] });
  if ($('#t-pp')) $('#t-pp').onclick = () => renderTimesheets({ ...f, from: PP.open[0], to: PP.open[1] });
}

// ------------------------------------------------------------------ shared time clock (office PC)
let CLOCK_TIMER = null;
async function renderTimeclock() {
  const d = await api('/api/staff/timeclock');
  const toMin = s => { const [h, m] = s.slice(11, 16).split(':').map(Number); return h * 60 + m; };
  const dur = since => { const m = Math.max(0, toMin(d.now) - toMin(since) + (since.slice(0, 10) < d.now.slice(0, 10) ? 1440 : 0)); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
  const on = d.staff.filter(s => s.on_shift).length;
  // OWNER-LISTS: find your name quicker: search, first or last name order, on shift first
  const lv = listOf('timeclock', { fields: { ...NAME_FIELDS(), position: { label: 'Position', type: 'text', then: 'name' }, on_shift: { label: 'On shift first', type: 'num', get: s => (s.on_shift ? 0 : 1), then: 'name' } },
    search: s => [s.name, s.position], placeholder: 'Your name…',
    selects: [{ key: 'on', label: 'Show', all: 'Everyone', options: [['on', 'On shift'], ['off', 'Off']], test: (s, v) => (v === 'on' ? !!s.on_shift : !s.on_shift) }] }, { sort: 'name', dir: 'asc' }, () => drawTiles());
  view().innerHTML = `
    <div class="clock-head"><div><div class="clock-now">${fmtTime(d.now.slice(11, 16))}</div><div class="muted">${fmtDate(d.now.slice(0, 10), { weekday: 'long', day: 'numeric', month: 'long' })} · ${on} on shift</div></div>
      <p class="small muted" style="max-width:420px;margin:0">Tap your name and enter your 4-digit PIN to <b>clock in</b> or <b>clock out</b>. Hours go straight into Timesheets and Payroll.</p></div>
    <div id="tc-list"></div>`;
  const drawTiles = () => {
    const host = $('#tc-list'); if (!host) return;
    const shown = lv.apply(d.staff);
    host.innerHTML = `${d.staff.length > 1 ? lv.bar({ shown: shown.length, total: d.staff.length }) : ''}<div class="clock-grid">${shown.map(s => `<button class="clock-tile ${s.on_shift ? 'on' : ''}" data-u="${s.id}">
      <span class="av" style="background:${colorFor(s.id)}">${esc(initials(s.name))}</span>
      <b>${esc(s.name)}</b><span class="small muted">${esc(s.position || '')}</span>
      <span class="clock-status">${s.on_shift ? `● On shift since ${fmtTime(s.since.slice(11, 16))} · ${dur(s.since)}` : `Off${s.today_hours ? ` · ${s.today_hours}h today` : ''}`}</span>
    </button>`).join('')}</div>${shown.length ? '' : `<div class="empty">${lvEmpty(lv, d.staff, 'names') || 'Nobody on the time clock yet.'}</div>`}`;
    lv.bind(host); bindClear2(host, lv);
    $$('.clock-tile', host).forEach(b => b.onclick = () => pinPad(d.staff.find(s => s.id == b.dataset.u)));
  };
  drawTiles();
  clearInterval(CLOCK_TIMER);
  CLOCK_TIMER = setInterval(() => { if (VIEW === 'timeclock' && !document.querySelector('.pinpad') && !(document.activeElement && document.activeElement.matches('.lv-bar input, .lv-bar select'))) renderTimeclock(); else if (VIEW !== 'timeclock') clearInterval(CLOCK_TIMER); }, 60000);
}
function pinPad(s) {
  let pin = '';
  const m = openModal(`<div class="pinpad">
    <div style="text-align:center"><div class="eyebrow">${s.on_shift ? 'Clock out' : 'Clock in'}</div><h2 style="font-size:1.6rem;margin:4px 0">${esc(s.name)}</h2>
      <div class="muted small">${s.on_shift ? `On shift since ${fmtTime(s.since.slice(11, 16))}` : 'Enter your 4-digit PIN'}</div></div>
    <div class="pin-dots">${'<i></i>'.repeat(4)}</div><div class="pin-err"></div>
    <div class="pin-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, '⌫'].map(k => `<button type="button" data-k="${k}">${k}</button>`).join('')}</div>
    <div class="ro-clock" id="ro-clock" aria-live="polite"></div>
    ${canTS() ? `<button type="button" class="btn ghost sm" id="no-pin" style="width:100%;margin-top:14px">${s.on_shift ? 'Clock out' : 'Clock in'} without their PIN (${esc(ME.name.split(' ')[0])} enters their own PIN)</button>` : ''}
  </div>`);
  m.el.style.maxWidth = '380px';
  rosterOnClock($('#ro-clock', m.el), s.id);   // OWNER-ROSTER: their published shifts
  const dots = () => $$('.pin-dots i', m.el).forEach((d, i) => d.classList.toggle('f', i < pin.length));
  let byManager = false; // S32: "without their PIN" = the signed-in manager types their own PIN on the same pad
  const submit = async () => {
    const body = byManager ? { user_id: s.id, override: true, manager_pin: pin } : { user_id: s.id, pin };
    try {
      const r = await api('/api/staff/timeclock/punch', { body }).catch(e => {
        if (e.data && e.data.long_shift && confirm(e.message)) return api('/api/staff/timeclock/punch', { body: { ...body, confirm_long: true } });
        throw e;
      });
      m.close();
      toast(r.cancelled ? `${r.name}: clock-in cancelled (tapped twice). Not on shift.` : r.on_shift ? `✓ ${r.name} clocked IN at ${fmtTime(r.at.slice(11, 16))}${rosterPunchText(r)}` : `✓ ${r.name} clocked OUT at ${fmtTime(r.at.slice(11, 16))} (${r.shift_hours}h shift)${rosterPunchText(r)}`, r.roster ? 6000 : 4500);
      renderTimeclock();
    } catch (e) { pin = ''; dots(); $('.pin-err', m.el).textContent = e.message; $('.pin-dots', m.el).classList.add('shake'); setTimeout(() => $('.pin-dots', m.el) && $('.pin-dots', m.el).classList.remove('shake'), 500); }
  };
  const press = k => {
    if (k === 'C') pin = ''; else if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 4) pin += k;
    $('.pin-err', m.el).textContent = ''; dots();
    if (pin.length === 4) submit();
  };
  $$('.pin-keys button', m.el).forEach(b => b.onclick = () => press(b.dataset.k));
  if ($('#no-pin', m.el)) $('#no-pin', m.el).onclick = () => { byManager = true; pin = ''; dots(); $('.pinpad .muted.small', m.el).textContent = `${ME.name}: enter YOUR PIN to do this for ${s.name}`; $('#no-pin', m.el).remove(); };
  const keyh = e => { if (!document.body.contains(m.el)) return document.removeEventListener('keydown', keyh); if (/^\d$/.test(e.key)) press(e.key); if (e.key === 'Backspace') press('⌫'); };
  document.addEventListener('keydown', keyh);
}

// ------------------------------------------------------------------ employees
// Login history report (admin only)
let LG = {};
async function renderLogins(f = LG) {
  LG = f;
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const d = await api(`/api/staff/admin/logins${qs ? '?' + qs : ''}`);
  const EV = { login: ['Logged in', 'confirmed'], failed: ['Failed login', 'cancelled'], logout: ['Logged out', ''] };
  const when = s => s ? `${fmtDate(s.slice(0, 10))} ${fmtTime(s.slice(11, 16))}` : NONE;
  const ago = iso => { if (!iso) return NONE; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const failedTotal = d.users.reduce((a, u) => a + u.failed, 0) + d.unknown_failed;
  view().innerHTML = `
    <div class="bar-tools no-print">
      <select id="lg-user"><option value="">All staff</option>${d.users.map(u => `<option value="${u.id}" ${f.user_id == u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
      <select id="lg-ev"><option value="">All events</option>${Object.entries(EV).map(([k, v]) => `<option value="${k}" ${f.event === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
      <input type="date" id="lg-from" value="${d.from}"><span class="muted">to</span><input type="date" id="lg-to" value="${d.to}">
      <span class="grow"></span><a class="btn sm ghost" href="/api/staff/export/logins.csv?${qs}">⬇ CSV</a><button class="btn sm ghost" onclick="print()">🖨 Print</button></div>
    <div class="print-only"><h3>${esc(S.company_name)}: login history ${fmtDate(d.from)} – ${fmtDate(d.to)}</h3></div>
    <div class="tiles">
      <div class="tile"><div class="k">Logins</div><div class="v">${d.users.reduce((a, u) => a + u.logins, 0)}</div><div class="s">${fmtDate(d.from)} – ${fmtDate(d.to)}</div></div>
      <div class="tile"><div class="k">Signed in now</div><div class="v" style="color:var(--green-700)">${d.users.filter(u => u.active_now).length}</div><div class="s">active in the last 15 min</div></div>
      <div class="tile"><div class="k">Failed logins</div><div class="v" style="color:${failedTotal ? 'var(--red)' : 'inherit'}">${failedTotal}</div><div class="s">${d.unknown_failed ? `${d.unknown_failed} with an unknown username` : 'wrong password'}</div></div></div>
    <div class="panel" style="padding:0"><h3 style="padding:14px 16px 0">Staff</h3>${table([
      { h: 'Name', f: u => `<b>${esc(u.name)}</b><div class="small muted">@${esc(u.username)}${u.active ? '' : ' · inactive'}</div>` },
      { h: 'Access', f: u => `<span class="chip ${u.role === 'staff' ? 'gray' : u.role === 'admin' ? 'coral' : ''}">${u.role === 'admin' ? 'Administrator' : 'Staff'}</span>` },
      { h: 'Last login', f: u => `${when(u.last_login)}${u.last_device ? `<div class="small muted">${esc(u.last_device)}</div>` : ''}` },
      { h: 'Last active', f: u => u.active_now ? '<span class="status confirmed">signed in now</span>' : ago(u.last_active) },
      { h: 'Logins', f: u => u.logins || NONE, r: 1 }, { h: 'Failed', f: u => u.failed ? `<b style="color:var(--red)">${u.failed}</b>` : NONE, r: 1 }], d.users.filter(u => !f.user_id || u.id == f.user_id))}</div>
    <div class="panel" style="padding:0"><h3 style="padding:14px 16px 0">Every login (${d.events.length})</h3><div id="lg-list" style="padding:8px 16px 0"></div></div>`;
  // OWNER-LISTS: the logins sort by when / who / event / device / IP and can be searched (the dates are the boxes above)
  const lv = listOf('logins', { fields: { at: { label: 'When', type: 'date', first: 'desc' }, name: { label: 'Who', type: 'text', get: e => e.name || e.username, then: 'at' }, event: { label: 'Event', type: 'text', then: 'at' }, device: { label: 'Device', type: 'text', then: 'at' }, ip: { label: 'IP address', type: 'text', then: 'at' } },
    search: e => [e.name, e.username, e.device, e.ip], placeholder: 'Name, device, IP…' }, { sort: 'at', dir: 'desc' }, () => drawEv());
  const drawEv = () => {
    const host = $('#lg-list'); if (!host) return;
    const shown = lv.apply(d.events);
    host.innerHTML = `${d.events.length ? lv.bar({ shown: shown.length, total: d.events.length }) : ''}${table([
      { h: 'When', s: 'at', f: e => when(e.at) }, { h: 'Who', s: 'name', f: e => e.name ? `<b>${esc(e.name)}</b>` : `<span class="muted">${esc(e.username || '?')} (no such user)</span>` },
      { h: 'Event', s: 'event', f: e => `<span class="status ${EV[e.event] ? EV[e.event][1] : ''}">${EV[e.event] ? EV[e.event][0] : esc(e.event)}</span>` },
      { h: 'Device', s: 'device', k: 'device' }, { h: 'IP address', s: 'ip', k: 'ip' }], shown, { lv, empty: lvEmpty(lv, d.events, 'logins') || 'No logins in this period. (Login history starts from when this report was added.)' })}`;
    lv.bind(host); bindClear2(host, lv);
  };
  drawEv();
  const go2 = () => renderLogins({ user_id: $('#lg-user').value, event: $('#lg-ev').value, from: $('#lg-from').value, to: $('#lg-to').value });
  ['#lg-user', '#lg-ev', '#lg-from', '#lg-to'].forEach(id => $(id).onchange = go2);
}
async function renderEmployees() {
  const rows = await api('/api/staff/employees');
  const PAYF = ['pay_type', 'pay_rate', 'ot_after_day', 'ot_exempt', 'fund_ee_rate', 'esct_rate', 'tax_tft', 'tax_tfn_applied', 'tax_resident', 'tax_medicare', 'tax_stsl', 'tax_code', 'tax_sl', 'tin', 'fnpf_no', 'bank_name', 'bank_account', 'bank_account_name'], canEdit = L('employees') >= 2;
  const defs = isNew => [{ n: 'name', l: 'Full name', req: 1 }, { n: 'username', l: 'Login username', req: 1 }, { n: 'position', l: 'Position', ph: 'e.g. Technician, Office, Manager' },
    { n: 'phone', l: 'Phone' }, { n: 'email', l: 'Email', t: 'email' },
    { n: 'pay_type', l: 'Pay type', t: 'select', o: [['hourly', 'Hourly wage'], ['salary', 'Annual salary']] }, { n: 'pay_rate', l: `Rate (${cur()}/hour or /year)`, t: 'number', step: '0.01' },
    { n: 'ot_after_day', l: 'Daily overtime starts after (hours)', t: 'number', step: '0.1', min: 0, ph: 'Blank = Payroll rules', help: 'Only if this person is different, e.g. 7.6 or 9. Leave blank to use Payroll → Overtime & public holidays.' },
    { n: 'ot_exempt', l: 'No overtime or penalty rates (e.g. a manager on a set wage)', t: 'checkbox' },
    { n: 'employee_no', l: 'Employee no.', ph: 'e.g. E001' }, { n: 'tin', l: PL().tax_no }, { n: 'fnpf_no', l: PL().fund_no }, ...(PL().employee_choice ? [{ n: 'fund_ee_rate', l: `${PL().fund} rate`, t: 'select', o: [['', `The company's (Payroll rules)`], ...PL().employee_rates.map(r => [String(r), `${r}%`]), ['-1', `Not in ${PL().fund}`]] }] : []),
    // 2.7.0 tax details: Australia from the TFN declaration, New Zealand from the IR330
    ...(PL().country === 'AU' ? [{ n: 'tax_tft', l: 'Claims the tax-free threshold (TFN declaration)', t: 'checkbox', def: 1 }, { n: 'tax_tfn_applied', l: 'Applied for a TFN (not received yet: up to 28 days)', t: 'checkbox' },
      { n: 'tax_resident', l: 'Residency for tax', t: 'select', def: 'resident', o: [['resident', 'Australian resident'], ['foreign', 'Foreign resident']] },
      { n: 'tax_medicare', l: 'Medicare levy exemption', t: 'select', def: 'none', o: [['none', 'None'], ['half', 'Half exemption'], ['full', 'Full exemption']] },
      { n: 'tax_stsl', l: 'Has a study or training loan (HELP, VSL, SSL, AASL)', t: 'checkbox' }] : []),
    ...(PL().country === 'NZ' ? [{ n: 'esct_rate', l: 'ESCT rate (on the employer\'s KiwiSaver)', t: 'select', o: [['', 'Worked out by Payroll'], ['10.5', '10.5%'], ['17.5', '17.5%'], ['30', '30%'], ['33', '33%'], ['39', '39%']] }, { n: 'tax_code', l: 'Tax code (from their IR330)', t: 'select', o: [['', 'Not given yet (ND is used)'], ['M', 'M (main job)'], ['ME', 'ME (main job, independent earner credit)'], ['SB', 'SB (secondary)'], ['S', 'S (secondary)'], ['SH', 'SH (secondary)'], ['ST', 'ST (secondary)'], ['SA', 'SA (secondary)'], ['ND', 'ND (non-declaration)']] },
      { n: 'tax_sl', l: 'Has a student loan', t: 'checkbox' }] : []),
    { n: 'bank_name', l: 'Bank', ph: PL().bank_ph }, { n: 'bank_account', l: 'Bank account number' }, { n: 'bank_account_name', l: 'Bank account name' }, { n: 'start_date', l: 'Start date', t: 'date' }, { n: 'aliases', l: 'Other names (wage sheets, bank statement)', ph: 'e.g. Ben, Sam', help: 'Comma separated. Used to match imported wage reports to this person.' },
    { n: 'clock_pin', l: 'Time-clock PIN (4 digits)', ph: isNew ? 'Leave blank to create one' : '', help: 'Used to clock in/out on the shared office PC.' },
    { n: 'password', l: isNew ? 'Initial password (min 8)' : 'Reset password (leave blank to keep)', t: 'password', req: isNew }, { n: 'active', l: 'Active (can log in, included in payroll)', t: 'checkbox' },
    { n: 'on_timeclock', l: 'Shows on the time clock and timesheets. Untick for office logins that don\'t clock in.', t: 'checkbox', full: 1 }]
    .filter(d => L('pay_rates') >= 1 || !PAYF.includes(d.n)).filter(d => d.n !== 'active' || isNew || L('employees') >= 3)
    .map(d => (PAYF.includes(d.n) && L('pay_rates') < 2) || !canEdit ? { ...d, dis: true } : d);
  await listMeta();
  const seePay = L('pay_rates') >= 1, positions = [...new Set(rows.map(e => e.position).filter(Boolean))].sort(LV.compare), accesses = [...new Set(rows.map(accessName))].sort(LV.compare);
  // 2.4.0 (owner): people who have left are hidden by default ("Current staff"); "Show former staff" brings them back.
  // A choice remembered from before 2.4.0 ("All", "Active", "Left / inactive") moves to the new choices once.
  const lv = LV.list({ id: 'employees', uid: ME && ME.id, meta: LISTMETA, onChange: () => draw(), spec: {
    fields: { ...NAME_FIELDS(), employee_no: { label: 'Employee no.', type: 'text', then: 'name' }, position: { label: 'Position', type: 'text', then: 'name' }, start_date: { label: 'Start date', type: 'date', first: 'desc', then: 'name' },
      pay_rate: { label: 'Pay rate', type: 'num', first: 'desc', hidden: !seePay, guard: 1, then: 'name' }, status: { label: 'Status (current first)', type: 'num', get: e => (isCurrentStaff(e) ? 0 : 1), then: 'name' } },
    search: e => [e.name, e.username, e.position, e.employee_no, e.phone, e.email], placeholder: 'Name, emp. no., position…',
    date: e => e.start_date, dateLabel: 'Start date',
    selects: [{ key: 'status', label: 'Status', all: 'All staff', options: [['current', 'Current staff'], ['former', 'Former staff']], test: (e, v) => (v === 'current' ? isCurrentStaff(e) : !isCurrentStaff(e)) },
      ...(positions.length > 1 ? [{ key: 'position', label: 'Position', options: positions.map(p => [p, p]), test: (e, v) => e.position === v }] : []),
      ...(accesses.length > 1 ? [{ key: 'access', label: 'Access', options: accesses.map(a => [a, a]), test: (e, v) => accessName(e) === v }] : [])] },
    defaults: { sort: 'status', dir: 'asc', sel: { status: 'current' }, v: 2 },
    migrate: old => ({ ...old, sel: { ...old.sel, status: { left: 'former' }[old.sel.status] || 'current' } }) });
  view().innerHTML = `<div class="bar-tools"><p class="small muted grow" style="margin:0">${isAdmin() ? 'Press <b>⋯</b> on a row, then <b>Access…</b>, to choose what each person can see and change.' : ME.team_only ? 'Your team (people with you as their supervisor).' : 'Only an administrator can change what people can see and do.'}</p>${isAdmin() ? '<a class="btn sm ghost" href="#/audit">🧾 Audit trail</a><a class="btn sm ghost" href="#/logins">🔐 Login history</a>' : ''}${canEdit ? '<button class="btn sm coral" id="e-new">+ Staff member</button>' : ''}</div>
    <div id="e-list"></div>`;
  if ($('#e-new')) $('#e-new').onclick = () => editModal('New staff member', defs(true), { pay_type: 'hourly', active: 1, on_timeclock: 1 }, v => api('/api/staff/employees', { body: v }).then(e => { renderEmployees(); if (isAdmin()) accessModal(e, rows); }), { wide: true });
  const draw = () => {
    const host = $('#e-list'); if (!host) return;
    const shown = lv.apply(rows), st = lv.state.sel.status || '', former = rows.filter(e => !isCurrentStaff(e)).length;
    // "+3 former staff hidden · Show former staff" (or "Hide former staff" when they're shown)
    const formerBtn = !former ? '' : st === 'current' ? `<span class="lv-more small muted">+${former} former staff hidden</span><button type="button" class="btn sm ghost" data-former="">Show former staff</button>`
      : `<button type="button" class="btn sm ghost" data-former="current">Hide former staff</button>`;
    host.innerHTML = `${lv.bar({ shown: shown.length, total: rows.length, extra: formerBtn })}
    <div class="panel" style="padding:0">${table([{ h: 'Name', s: 'name', long: 1, f: e => `<b>${esc(e.name)}</b> <span class="small muted hide-md-inline">@${esc(e.username)}</span>` }, { h: 'Emp. no.', s: 'employee_no', hide: 'md', k: 'employee_no' }, { h: 'Position', s: 'position', k: 'position', long: 1, hide: 'md' },
      { h: 'Access', long: 1, f: e => `${accessChip(e)}${e.team_only && e.role !== 'admin' ? ' <span class="small muted">own team</span>' : ''}${e.supervisor_id ? ` <span class="small muted">· Supervisor: ${esc((rows.find(x => x.id === e.supervisor_id) || {}).name || '—')}</span>` : ''}` },
      ...(seePay ? [{ h: 'Pay', s: 'pay_rate', f: e => e.pay_rate ? `${money(e.pay_rate, cur())}${e.pay_type === 'hourly' ? '/hr' : '/yr'}` : '', r: 1 }] : []), { h: 'Started', s: 'start_date', hide: 'lg', f: e => e.start_date ? esc(fmtDate(e.start_date, { day: 'numeric', month: 'short', year: 'numeric' })) : '' }, { h: 'Phone', k: 'phone', hide: 'lg' },
      { h: 'Status', s: 'status', f: e => (isCurrentStaff(e) ? '<span class="status open">active</span>' : `<span class="status cancelled">${e.end_date ? `finished ${esc(fmtDate(e.end_date))}` : 'inactive'}</span>`) },
      { h: '', act: 1, f: e => rowMenu(`Actions for ${e.name}`, [
        { label: canEdit ? 'Edit details…' : 'View details…', attrs: `data-edit="${e.id}"` },
        isAdmin() && { label: 'Access…', attrs: `data-acc="${e.id}"` },
        e.active && e.pay_rate && L('employees') >= 3 && L('payroll') >= 2 && { label: 'Finish employment…', attrs: `data-fin="${e.id}" title="Final pay with unused annual leave paid out"`, danger: 1 }]) }], shown, { onRow: 1, lv, empty: lvEmpty(lv, rows, 'staff') || 'No staff yet.' })}</div>`;
    lv.bind(host); bindClear2(host, lv);
    $$('[data-former]', host).forEach(b => b.onclick = () => lv.set({ sel: { ...lv.state.sel, status: b.dataset.former } }));
    $$('[data-acc]', host).forEach(b => b.onclick = () => accessModal(rows.find(e => e.id == b.dataset.acc), rows));
    $$('[data-fin]', host).forEach(b => b.onclick = ev => { ev.stopPropagation(); finishModal(rows.find(e => e.id == b.dataset.fin)); });
    const edit = e => editModal(e.name, defs(false), { ...e, password: '', ot_after_day: +e.ot_after_day ? e.ot_after_day : '' }, v => { if (!v.password) delete v.password; if (!v.clock_pin) delete v.clock_pin; return api(`/api/staff/employees/${e.id}`, { method: 'PUT', body: v }).then(renderEmployees); }, { wide: true, readOnly: !canEdit });
    bindRows(host, shown, edit);
    $$('[data-edit]', host).forEach(b => b.onclick = ev => { ev.stopPropagation(); edit(rows.find(e => e.id == b.dataset.edit)); });
  };
  draw();
}
// S57: Finish employment: their last day, the final pay (from the day after their last pay run) with unused annual leave paid out
function finishModal(e) {
  const m = openModal(`<h2 style="font-size:1.4rem">Finish employment: ${esc(e.name)}</h2>
    <form id="fin" class="bar-tools" style="margin:0"><label class="small">Last day <input type="date" name="end_date" value="${today()}" required></label>
      <label class="small">Pay date <input type="date" name="pay_date" value="${today()}" required></label><button class="btn sm">Work out final pay</button></form>
    <div id="fin-out"></div>
    <p class="small muted">The final pay is saved as a pay run (labelled "Final pay"). ${esc(e.name)} is then marked as finished: they can't log in and aren't in later pay runs. ${esc(PL().authority)} returns aren't made here.</p>`, { wide: true });
  const F = $('#fin', m.el);
  F.onsubmit = async ev => {
    ev.preventDefault();
    const body = Object.fromEntries(new FormData(F));
    try {
      const p = await api(`/api/staff/employees/${e.id}/finish/preview`, { body }), l = p.line || {};
      const lv = (l.leave_lines || []).find(x => x.kind === 'payout');
      $('#fin-out', m.el).innerHTML = `<table class="t" style="margin-top:10px"><tbody>
        <tr><td>Final period</td><td class="r">${fmtDate(p.period_start)} – ${fmtDate(p.period_end)}</td></tr>
        <tr><td>Pay for the period</td><td class="r">${money(l.base_pay || 0, cur())}</td></tr>
        <tr><td>Unused annual leave paid out</td><td class="r">${p.unused_annual_days} days${lv ? ` · ${money(lv.amount, cur())}` : ''}</td></tr>
        <tr><td><b>Gross</b></td><td class="r"><b>${money(l.gross || 0, cur())}</b></td></tr><tr><td>${PL().fund} (employee) / ${PL().tax}</td><td class="r">−${money(l.fnpf_employee || 0, cur())} / −${money(l.paye || 0, cur())}</td></tr>
        <tr><td><b>Net</b></td><td class="r"><b>${money(l.net || 0, cur())}</b></td></tr></tbody></table>
        ${p.warnings.length ? `<div class="note"><b>⚠ Check these shifts:</b> ${p.warnings.map(w => esc(w.text)).join(' ')}</div>` : ''}
        ${p.already_paid ? `<div class="note"><b>${esc(p.already_paid.message)}</b></div>` : `<div class="actions"><button class="btn coral" id="fin-go">Finalise final pay and finish employment</button></div>`}`;
      if ($('#fin-go', m.el)) $('#fin-go', m.el).onclick = async () => {
        if (!confirm(`Finish ${e.name}'s employment on ${body.end_date} and save the final pay of ${money(l.net || 0, cur())}?${p.warnings.length ? '\n\nThe shift warnings above will be paid as they are.' : ''}`)) return;
        try { const r = await api(`/api/staff/employees/${e.id}/finish`, { body: { ...body, confirm_warnings: p.warnings.length > 0 } }); m.close(); toast(`${e.name}: final pay saved and employment finished`); renderEmployees(); location.hash = '#/payroll'; setTimeout(() => runModal(r.id), 300); }
        catch (err) { toast(err.message, 8000); }
      };
    } catch (err) { toast(err.message, 8000); }
  };
}
// Administrator: what this person can see and change, area by area (or a preset), and their supervisor
function accessModal(e, everyone) {
  const lv = e.access || {}, others = everyone.filter(x => x.id !== e.id && x.active);
  const m = openModal(`<h2 style="font-size:1.4rem">Access: ${esc(e.name)}</h2><form id="acc"><div class="err"></div>
    <label class="small"><b>Start from</b> <select name="preset"><option value="">Custom</option>${Object.entries(PRESETS).map(([k, p]) => `<option value="${k}" ${(e.role === 'admin' ? 'owner' : e.preset) === k ? 'selected' : ''}>${esc(p.label)}${p.admin ? ' (Administrator)' : ''}</option>`).join('')}</select></label>
    <label class="check" style="margin:10px 0"><input type="checkbox" name="admin" ${e.role === 'admin' ? 'checked' : ''}> <b>Administrator</b>: Full access everywhere, and can change other people's access</label>
    <div class="scroll"><table class="t acc-grid"><thead><tr><th>Area</th>${LEVELS.map(l => `<th>${esc(l)}</th>`).join('')}</tr></thead><tbody>
    ${Object.entries(AREAS).map(([a, label]) => `<tr><td data-l="Area">${esc(label)}</td>${LEVELS.map((l, n) => `<td data-l="${esc(l)}"><input type="radio" name="a_${a}" value="${n}" ${(lv[a] || 0) === n ? 'checked' : ''} aria-label="${esc(label)}: ${esc(l)}"></td>`).join('')}</tr>`).join('')}
    </tbody></table></div>
    <p class="small muted">View: see only. Add & edit: add and change, but not delete. Full: everything, including deleting. Hidden areas are left out of menus, the dashboard and reports.</p>
    <label class="check"><input type="checkbox" name="team_only" ${e.team_only ? 'checked' : ''}> Only their own team (people who have them as their supervisor) and themselves</label>
    <label class="small" style="display:block;margin-top:10px"><b>Supervisor</b> (approves this person's timesheets) <select name="supervisor_id"><option value="">None</option>${others.map(x => `<option value="${x.id}" ${e.supervisor_id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <div class="actions"><button class="btn">Save access</button></div></form>`, { wide: true });
  const f = $('#acc', m.el), sync = () => { const ad = f.admin.checked; $$('.acc-grid input', f).forEach(i => { i.disabled = ad; if (ad) i.checked = i.value === '3'; }); f.team_only.disabled = ad; };
  f.preset.onchange = () => { const p = PRESETS[f.preset.value]; if (!p) return; f.admin.checked = !!p.admin; for (const a of Object.keys(AREAS)) $$(`[name=a_${a}]`, f).forEach(i => i.checked = +i.value === (p.perms[a] || 0)); f.team_only.checked = !!p.team; sync(); };
  $$('.acc-grid input', f).forEach(i => i.onchange = () => { f.preset.value = ''; });
  f.admin.onchange = () => { if (!f.admin.checked && f.preset.value === 'owner') f.preset.value = ''; sync(); }; sync();
  f.onsubmit = async ev => {
    ev.preventDefault();
    const perms = Object.fromEntries(Object.keys(AREAS).map(a => [a, +((f.querySelector(`[name=a_${a}]:checked`) || {}).value || 0)]));
    const body = { role: f.admin.checked ? 'admin' : (e.role === 'admin' ? 'staff' : e.role), perms, preset: f.admin.checked ? 'owner' : f.preset.value, team_only: f.team_only.checked && !f.admin.checked, supervisor_id: f.supervisor_id.value || null };
    try { await api(`/api/staff/employees/${e.id}`, { method: 'PUT', body }); m.close(); toast('Access saved'); if (e.id === ME.id) await refreshMe(); renderEmployees(); }
    catch (err) { $('.err', f).innerHTML = `<div class="error">${esc(err.message)}</div>`; }
  };
}
// Administrator: who changed access, pay or bank details, and what was deleted
async function renderAudit() {
  await listMeta();
  // OWNER-LISTS: the Year / Period are looked up on the server (it keeps the newest 500 for those dates); the rest here
  const r0 = LV.rangeOf(LV.load('audit', ME.id), LISTMETA);
  const rows = await api(`/api/staff/audit${r0 ? `?from=${r0.from}&to=${r0.to}` : ''}`);
  const uniq = k => [...new Set(rows.map(r => r[k]).filter(Boolean))].sort(LV.compare).map(v => [v, v]);
  const lv = listOf('audit', { fields: { at: { label: 'When', type: 'date', first: 'desc' }, user_name: { label: 'Who', type: 'text', then: 'at' }, action: { label: 'What', type: 'text', then: 'at' } },
    search: r => [r.user_name, r.action, r.details], placeholder: 'Who, what, details…', date: r => r.at, dateLabel: 'Date', serverDates: true,
    selects: [{ key: 'action', label: 'What', options: uniq('action'), test: (r, v) => r.action === v }, { key: 'who', label: 'Who', options: uniq('user_name'), test: (r, v) => r.user_name === v }] },
  { sort: 'at', dir: 'desc' }, (c, { dates }) => (dates ? renderAudit() : draw()));
  view().innerHTML = `<p class="small muted">Access changes (before → after), pay and bank detail changes (which details, not the values) and deletions.</p><div id="au-list"></div>`;
  const draw = () => {
    const host = $('#au-list'); if (!host) return;
    const shown = lv.apply(rows);
    host.innerHTML = `${lv.bar({ shown: shown.length, total: rows.length })}<div class="panel" style="padding:0">${table([{ h: 'When', s: 'at', f: r => `${fmtDate(r.at.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })} <span class="small muted">${new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>` },
      { h: 'Who', s: 'user_name', f: r => `<b>${esc(r.user_name || '—')}</b>` }, { h: 'What', s: 'action', f: r => esc(r.action) }, { h: 'Details', long: 1, cls: 'grow', f: r => `<span class="small">${esc(r.details)}</span>` }], shown, { lv, empty: lvEmpty(lv, rows, 'changes') || (r0 ? 'No changes in these dates.' : 'Nothing yet. Changes to access, pay rates and bank details, and deletions, will show here.') })}</div>`;
    lv.bind(host); bindClear2(host, lv);
  };
  draw();
}

// ------------------------------------------------------------------ payroll
// OWNER-NEXTRUN (2.2.5): the Payroll page starts with the pay period in big letters. When the last pay run is finalised
// and the next period hasn't been started, a big "Start next pay run (Thu 26 Nov – Wed 2 Dec)" button does it in one
// click: it opens the next period and copies last week's hours (or starts empty: the owner's choice, or Payroll rules'
// "When starting a new pay run"), then shows the pay run table for it. Finalising shows the same button straight away.
// state: { period: [from, to], flash: 'message', finalised: { id, start, end, pay_date, people, net } }
async function renderPayroll(state = {}) {
  if (!state.period && window.__prPeriod) { state = { ...state, period: window.__prPeriod }; window.__prPeriod = null; }   // from "Finalise payroll →" on Enter timesheets
  const runs = await api('/api/staff/payroll/runs');
  let voided = []; try { voided = await api('/api/staff/payroll/runs/voided'); } catch { }
  await listMeta();
  let N = null; if (L('payroll') >= 2) { try { N = await api('/api/staff/payroll/next-period'); } catch { } }
  let start, end;
  if (state.period) [start, end] = state.period;
  else if (N) [start, end] = [N.start, N.end];   // the period straight after the last pay run (the one to pay next)
  else { end = addDays(today(), -1); start = addDays(end, -13); try { const pp = await api('/api/staff/payroll/period'); [start, end] = pp.previous; } catch { } }
  const word = N && N.frequency === 'weekly' ? 'week' : 'pay period';
  const canCopy = L('timesheets') >= 2 && L('payroll') >= 2;
  const waiting = !!(N && !N.started && N.last_run && !state.period);   // last run finalised, next one not started yet
  view().innerHTML = `
    <div class="note">${PL().country === 'FJ' ? `${PL().tax} and ${PL().fund} are calculated from the rates in <a href="#/payroll">Payroll rules</a> and the tax brackets in <a href="#/settings">Settings</a>.` : `${PL().fund} is calculated from the rates in <a href="#/payroll">Payroll rules</a>.`} <b>Check these with ${esc(PL().authority)} before paying staff.</b>${PL().country !== 'FJ' ? ` ${esc(PL().tax_long)} follows ${esc(PL().tax_authority)}'s ${PL().country === 'AU' ? 'Schedule 1 and 8 (payments from 1 July 2026)' : '2026–27 rules'}, from each person's Staff record. ${PL().country === 'AU' ? 'Single Touch Payroll' : 'Payday filing'} isn't made here.` : ''}</div>${betaNote()}
    <div id="pr-hero"></div>
    <div class="panel"><h3>Pay run</h3>
      <form id="pr-form" class="bar-tools" style="margin:0">
        <label class="small">Period from <input type="date" name="period_start" value="${start}" required></label>
        <label class="small">to <input type="date" name="period_end" value="${end}" required></label>
        <label class="small">Pay date <input type="date" name="pay_date" value="${today()}" required></label>
        <button class="btn sm">${waiting ? 'Preview' : 'Show pay run'}</button>
        <label class="small" title="Only for a deliberate extra payment (e.g. a bonus) on dates already paid"><input type="checkbox" name="extra_run" id="pr-extra"> Extra pay run (bonus) on dates already paid</label>
        <label class="small" id="pr-extra-why" hidden>What for <input name="extra_reason" maxlength="200" placeholder="e.g. Christmas bonus"></label>
      </form>
      <p class="small muted" id="pr-extra-note" hidden style="margin:6px 0 0"><b>Extra pay run:</b> no wages, leave or regular deductions are paid again. Enter the bonus in Allowances for each person (${PL().tax} and ${PL().fund} are worked out on it). It's labelled "Extra" in Past pay runs.</p>
      <div id="pr-next"></div><div id="pr-preview"></div></div>
    <div class="panel" id="pr-export"></div>
    <div class="panel"><h3>Past pay runs <a class="btn sm ghost" href="/api/staff/export/payslips.csv">Export all payslips CSV</a></h3>
      <div id="pr-past"></div></div>
    <div class="panel" id="pr-rules"></div>
    <div class="panel" id="pr-ot"></div>`;
  // OWNER-LISTS: Past pay runs sort by any column; Year (financial / calendar, by pay date), Period, Status (finalised / voided), Kind
  const kindOf = r => (r.extra_reason ? 'extra' : /^Final pay/i.test(r.note || '') ? 'final' : 'normal');
  const pastAll = [...runs.map(r => ({ ...r, status: 'finalised' })), ...voided];
  const plv = listOf('payruns', {
    fields: { pay_date: { label: 'Pay date', type: 'date', first: 'desc' }, period_start: { label: 'Period', type: 'date', first: 'desc' }, employees: { label: 'Staff', type: 'num', first: 'desc', then: 'pay_date' },
      total_gross: { label: 'Gross', type: 'num', first: 'desc' }, total_net: { label: 'Net', type: 'num', first: 'desc' }, total_fnpf_employer: { label: `Employer ${PL().fund}`, type: 'num', first: 'desc' }, status: { label: 'Status', type: 'text', then: 'pay_date' } },
    search: r => [r.created_by_name, r.note, r.extra_reason, r.voided_by_name], placeholder: 'Bonus, final pay, who…',
    date: r => r.pay_date, dateLabel: 'Pay date',
    selects: [{ key: 'status', label: 'Status', options: [['finalised', 'Finalised'], ['voided', 'Voided']], test: (r, v) => r.status === v },
      { key: 'kind', label: 'Kind', options: [['normal', 'Normal pay run'], ['extra', 'Extra (bonus)'], ['final', 'Final pay']], test: (r, v) => kindOf(r) === v }],
  }, { sort: 'pay_date', dir: 'desc' }, () => drawPast());
  const drawPast = () => {
    const host = $('#pr-past'); if (!host) return;
    const shown = plv.apply(pastAll);
    host.innerHTML = `${pastAll.length ? plv.bar({ shown: shown.length, total: pastAll.length }) : ''}${table([{ h: 'Pay date', s: 'pay_date', f: r => fmtDate(r.pay_date, { day: 'numeric', month: 'short', year: 'numeric' }) + (r.extra_reason ? ` <span class="chip" title="${esc(r.extra_reason)}">Extra: ${esc(r.extra_reason)}</span>` : '') + (r.note ? ` <span class="chip gray" title="${esc(r.note)}">${esc(r.note.split(' (')[0])}</span>` : '') },
      { h: 'Period', s: 'period_start', f: r => `${fmtDate(r.period_start)} – ${fmtDate(r.period_end)}` },
      { h: 'Staff', s: 'employees', k: 'employees', r: 1 }, { h: 'Gross', s: 'total_gross', f: r => money(r.total_gross, cur()), r: 1 }, { h: 'Net', s: 'total_net', f: r => money(r.total_net, cur()), r: 1 }, { h: `Employer ${PL().fund}`, s: 'total_fnpf_employer', hide: 'md', f: r => money(r.total_fnpf_employer, cur()), r: 1 },
      { h: 'Status', s: 'status', f: r => r.status === 'voided' ? `<span class="status cancelled">voided</span><div class="small muted">${esc(fmtDate((r.voided_at || '').slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }))}${r.voided_by_name ? ' · ' + esc(r.voided_by_name) : ''}</div>` : '<span class="status confirmed">finalised</span>' },
      { h: 'By', k: 'created_by_name', hide: 'lg', long: 1 }], shown, { onRow: 1, lv: plv, empty: lvEmpty(plv, pastAll, 'pay runs') || 'No pay runs yet.' })}`;
    plv.bind(host); bindClear2(host, plv);
    bindRows(host, shown, r => r.status === 'voided' ? toast(`This pay run was voided${r.voided_by_name ? ' by ' + r.voided_by_name : ''}: its payslips were deleted, so it can't be opened.`, 6000) : runModal(r.id));
  };
  drawPast();
  if (!LIC.licensed) {   // new pay runs are locked (the server refuses them too); past pay runs stay open to see and print
    $$('#pr-form input, #pr-form button').forEach(x => { x.disabled = true; });
    $('#pr-preview').innerHTML = `<p class="small" style="margin:8px 0 0"><b>🔒 ${esc(LIC.message)}</b></p>`;
  }
  drawPayRules();
  drawOtRules();
  drawExport(runs);
  const adj = {};
  let LINES = [];
  const period = () => [$('#pr-form').period_start.value, $('#pr-form').period_end.value];
  $('#pr-extra').onchange = () => { const on = $('#pr-extra').checked; $('#pr-extra-why').hidden = $('#pr-extra-note').hidden = !on; $('#pr-preview').innerHTML = ''; };

  // ---- the top of the page: what to do next
  const startBtn = (n, id = 'pr-start') => `<button type="button" class="btn coral pr-big" id="${id}">▶ Start next pay run (${esc(QE.period(n.start, n.end, false))})</button>`;
  const drawHero = async () => {
    const host = $('#pr-hero'); if (!host) return;
    if (state.finalised) {   // straight after "Finalise pay run"
      const F = state.finalised;
      host.innerHTML = `<div class="panel pr-done"><div class="pr-done-tick" aria-hidden="true">✓</div><div class="grow">
          <div class="pr-k">Pay run finalised</div><h2>${esc(QE.period(F.start, F.end))}</h2>
          <p class="muted">${F.people} payslip${F.people === 1 ? '' : 's'} saved · net pay ${money(F.net, cur())} · pay date ${esc(fmtDate(F.pay_date, { day: 'numeric', month: 'short', year: 'numeric' }))}</p>
          <div class="pr-hero-btns">${N && !N.started ? startBtn(N) : ''}<button type="button" class="btn ghost" id="pr-slips">Print or email payslips</button></div>
          ${N && !N.started ? `<p class="small muted" style="margin:8px 0 0">Next: the ${esc(N.frequency || '')} pay period straight after this one. You choose whether to copy this ${word}'s hours.</p>` : ''}</div></div>`;
      $('#pr-slips').onclick = () => runModal(F.id);
      if ($('#pr-start')) $('#pr-start').onclick = () => startNext(N);
      return;
    }
    const [a, b] = period(), onNext = N && a === N.start && b === N.end;
    let ap = null; if (L('timesheets') >= 2 && a && b && !waiting) { try { ap = await api('/api/staff/timesheets/approve-all', { body: { from: a, to: b, dry_run: true } }); } catch { } }
    const paidRun = runs.find(r => !r.extra_reason && !r.note && r.period_start <= b && r.period_end >= a);
    host.innerHTML = `${waiting ? `<div class="panel pr-hero pr-wait"><div class="grow"><div class="pr-k">Last pay run</div>
          <h2><span class="pr-ok">✓</span> ${esc(QE.period(N.last_run.period_start, N.last_run.period_end))} is finalised</h2>
          <p class="muted" style="margin:2px 0 14px">Paid ${esc(fmtDate(N.last_run.pay_date, { day: 'numeric', month: 'short', year: 'numeric' }))}. The next ${esc(N.frequency || '')} pay period is ${esc(QE.period(N.start, N.end))}${N.entries ? ` (${N.entries} timesheet entr${N.entries === 1 ? 'y' : 'ies'} in it already)` : ''}.</p>
          ${startBtn(N)}<p class="small muted" style="margin:10px 0 0">${N.new_payrun_hours === 'copy' ? `Copies last ${word}'s hours (you can edit them).` : N.new_payrun_hours === 'roster' ? "Fills hours from the roster for people who don't clock in (you can edit them)." : N.new_payrun_hours === 'empty' ? "Starts with no hours (you enter them)." : `You choose: copy last ${word}'s hours, fill them from the roster, or start empty.`} <a href="#/payroll" id="pr-to-rules">Change this in Payroll rules</a>.</p></div></div>`
      : `<div class="panel pr-hero"><div class="pr-hero-top"><div class="grow"><div class="pr-k">Pay period</div><h2>${esc(QE.period(a, b))}</h2>
          <div class="small muted">${paidRun ? `<b>paid</b> in pay run #${paidRun.id}` : `${N && N.frequency ? esc(N.frequency) + ' · ' : ''}not paid yet`}${onNext && N.last_run ? ` · straight after pay run #${N.last_run.id}` : ''}</div></div>
          <div class="pr-hero-btns">${canCopy && !paidRun ? `<button type="button" class="btn sm ghost" id="pr-copy-go">⧉ Copy last ${word}'s hours</button><button type="button" class="btn sm ghost" id="pr-roster-go" title="Hours from the published roster, for people who don't clock in">📅 Fill from roster</button>` : ''}
            ${ap && ap.shifts ? `<button type="button" class="btn sm ghost" id="pr-approve">✓ Approve all (${ap.shifts})</button>` : ''}
            <button type="button" class="btn sm ghost" id="pr-ts">Enter timesheets for these dates →</button></div></div>
        ${onNext && N.copied_unapproved ? `<div class="note pr-copied">${state.flash ? `<b>✓ ${esc(state.flash)}</b><br>The ${N.copied_unapproved} copied shift${N.copied_unapproved === 1 ? " isn't" : "s aren't"} approved yet.` : `<b>${N.copied_unapproved} shift${N.copied_unapproved === 1 ? ' was' : 's were'} copied from last ${word} and ${N.copied_unapproved === 1 ? "isn't" : "aren't"} approved yet.</b>`} Click a name below to see and change that person's days.${ap && ap.shifts ? ' When they look right, <b>Approve all</b>.' : ''}</div>`
          : state.flash ? `<div class="note pr-flash">✓ ${esc(state.flash)}</div>` : ''}
        <div id="pr-approve-box"></div></div>`}`;
    if ($('#pr-start')) $('#pr-start').onclick = () => startNext(N);
    if ($('#pr-to-rules')) $('#pr-to-rules').onclick = e => { e.preventDefault(); const r = $('#pr-newrun') || $('#pr-rules'); if (r) { r.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (r.focus) setTimeout(() => r.focus(), 400); } };
    if ($('#pr-ts')) $('#pr-ts').onclick = () => { window.__tsRange = period(); location.hash = '#/timesheets'; };
    if ($('#pr-copy-go')) $('#pr-copy-go').onclick = async () => {
      const [x, y] = period();
      try { copyModal(await api('/api/staff/payroll/copy-hours/preview', { body: { period_start: x, period_end: y } })); } catch (e) { toast(e.message, 6000); }
    };
    if ($('#pr-roster-go')) $('#pr-roster-go').onclick = async () => {
      const [x, y] = period();
      try { rosterFillModal(await api('/api/staff/payroll/roster-hours/preview', { body: { period_start: x, period_end: y } })); } catch (e) { toast(e.message, 6000); }
    };
    if ($('#pr-approve')) $('#pr-approve').onclick = () => {
      const box = $('#pr-approve-box');
      box.innerHTML = `<div class="pr-confirm"><span>Approve <b>${ap.shifts} shift${ap.shifts === 1 ? '' : 's'}</b> for <b>${ap.people} ${ap.people === 1 ? 'person' : 'people'}</b> (${ap.hours.toFixed(2)} hours) in ${esc(QE.period(a, b, false))}?<span class="small muted"> ${esc(ap.names.join(', '))}.</span></span>
        <button type="button" class="btn sm" id="pr-ap-yes">Approve all</button><button type="button" class="btn sm ghost" id="pr-ap-no">Cancel</button></div>`;
      $('#pr-ap-no').onclick = () => { box.innerHTML = ''; };
      $('#pr-ap-yes').onclick = async () => {
        $('#pr-ap-yes').disabled = true;
        try { const r = await api('/api/staff/timesheets/approve-all', { body: { from: a, to: b } }); toast(`✓ ${r.approved} shift${r.approved === 1 ? '' : 's'} approved`); state.flash = '';
          try { N = await api('/api/staff/payroll/next-period'); } catch { } drawHero(); }
        catch (e) { toast(e.message, 6000); $('#pr-ap-yes').disabled = false; }
      };
    };
  };
  // "Start next pay run": copy last week's hours, or start empty (asked, unless Payroll rules say which)
  const chooseMode = n => new Promise(resolve => {
    let done = false;
    const m = openModal(`<h2 style="font-size:1.4rem;margin-bottom:2px">Start next pay run</h2><p class="muted" style="margin:0 0 16px">${esc(QE.period(n.start, n.end))}</p>
      <div class="pr-choices">
        <button type="button" class="pr-choice" data-m="copy" ${canCopy ? '' : 'disabled'}><b>Copy last ${word}'s hours</b><span>(you can edit them)</span>
          <small>${canCopy ? `The same days and times as ${esc(QE.period(n.last_run ? n.last_run.period_start : '', n.last_run ? n.last_run.period_end : '', false))}, saved as unapproved timesheet entries. People on leave, finished staff and anyone with hours already are skipped.` : 'Needs Add & edit access to Timesheets.'}</small></button>
        <button type="button" class="pr-choice" data-m="roster" ${canCopy ? '' : 'disabled'}><b>Fill from the roster</b><span>(for people who don't clock in)</span>
          <small>${canCopy ? "Hourly staff with no clock times in these dates get the hours of their published roster shifts, saved as unapproved timesheet entries. Anyone who clocked in keeps their own hours." : 'Needs Add & edit access to Timesheets.'}</small></button>
        <button type="button" class="pr-choice" data-m="empty"><b>Start empty</b><span>(I'll enter hours myself)</span><small>No hours are added. Enter them in Timesheets, or click a name in the pay run. You can still copy last ${word}'s hours later.</small></button>
      </div>
      <p class="small muted" style="margin:14px 0 0">To stop being asked, choose in <b>Payroll rules → When starting a new pay run</b>.</p>`, { onClose: () => { if (!done) resolve(null); } });
    m.el.style.maxWidth = '780px';
    $$('[data-m]', m.el).forEach(b => b.onclick = () => { done = true; m.close(); resolve(b.dataset.m); });
  });
  const startNext = async n => {
    let pref = n.new_payrun_hours; try { pref = (await api('/api/staff/payroll/rules')).new_payrun_hours || pref; } catch { }   // as saved just now in Payroll rules
    const mode = pref === 'ask' || !pref ? await chooseMode({ ...n, new_payrun_hours: pref }) : pref;
    if (!mode) return;
    $$('.pr-big').forEach(b => { b.disabled = true; b.textContent = mode === 'copy' ? 'Copying hours…' : mode === 'roster' ? 'Filling hours from the roster…' : 'Starting…'; });
    try { const r = await api('/api/staff/payroll/next-run', { body: { mode } }); await renderPayroll({ period: [r.start, r.end], flash: r.message }); window.scrollTo(0, 0); }
    catch (e) { toast(e.message, 7000); renderPayroll(state); }
  };

  const preview = async () => {
    const body = { ...formData($('#pr-form')), adjustments: adj };
    const { lines, already_paid: paid, warnings = [], pay_notes: notes = [], roster: RV = null } = await api('/api/staff/payroll/preview', { body });
    const rvOf = id => RV && RV.rows.find(x => x.user_id === id);
    LINES = lines;
    const ord = (window.__prSort = $('#pr-sort') ? $('#pr-sort').value : (window.__prSort || 'name'));
    lines.sort({ empno: (a, b) => String(a.employee_no || '').localeCompare(String(b.employee_no || ''), undefined, { numeric: true }) || a.employee_name.localeCompare(b.employee_name),
      hours: (a, b) => b.hours - a.hours, net: (a, b) => b.net - a.net }[ord] || ((a, b) => a.employee_name.localeCompare(b.employee_name)));
    const sum = k => lines.reduce((a, l) => a + l[k], 0);
    const hrsCell = l => isAdmin() && l.pay_type === 'hourly'
      ? `<input class="inline" type="number" step="0.25" min="0" data-h="${l.user_id}" value="${l.hours.toFixed(2)}" title="Admin: change the hours paid (a reason is asked)"><button type="button" class="pr-days" data-pp="${l.user_id}" title="See and change ${esc(l.employee_name)}'s days">days ›</button>`
      : `<button type="button" class="pr-hrs" data-pp="${l.user_id}" title="See and change ${esc(l.employee_name)}'s days">${l.hours.toFixed(2)}</button>`;
    $('#pr-preview').innerHTML = lines.length ? `<div class="bar-tools" style="margin:12px 0 0"><select id="pr-sort">${[['name', 'Person A–Z'], ['empno', 'Employee no.'], ['hours', 'Most hours'], ['net', 'Highest pay']].map(([k, l]) => `<option value="${k}" ${ord === k ? 'selected' : ''}>Order: ${l}</option>`).join('')}</select><span class="small muted" style="align-self:center">Click a name to see and change that person's days.</span></div><div class="scroll" style="margin-top:8px"><table class="t pr-table"><thead><tr><th>Employee</th><th class="r">Hours</th><th class="r">Base</th><th class="r">Allowances</th><th class="r">Gross</th><th class="r">${esc(PL().fund)} (ee)</th><th class="r">${esc(PL().tax)}</th><th class="r">Other ded.</th><th class="r">Net</th><th class="r">${esc(PL().fund)} (er)</th></tr></thead><tbody>
      ${lines.map(l => `<tr data-row="${l.user_id}"><td><button type="button" class="pr-name" data-pp="${l.user_id}">${esc(l.employee_name)}</button>${l.employee_no ? ` <span class="small muted">${esc(l.employee_no)}</span>` : ''}<div class="small muted">${l.pay_type === 'hourly' ? `${money(l.pay_rate, cur())}/hr` : 'Salary'}</div></td><td class="r">${hrsCell(l)}
          ${l.hours_adjusted ? `<div class="small" style="color:var(--gold)">adjusted from ${l.timesheet_hours.toFixed(2)}: ${esc(l.hours_note)}</div>` : l.break_hours ? `<div class="small muted">${l.worked_hours.toFixed(2)} − ${l.break_hours.toFixed(2)} break</div>` : ''}${payLinesNote(l)}${rvOf(l.user_id) ? `<div class="small muted pr-rv">${rosterVsText(rvOf(l.user_id), true, true)}</div>` : ''}</td><td class="r">${money(l.base_pay, cur())}</td>
        <td class="r"><input class="inline" type="number" step="0.01" data-a="${l.user_id}" value="${l.allowances || ''}"></td><td class="r">${money(l.gross, cur())}</td><td class="r">${money(l.fnpf_employee, cur())}</td><td class="r">${money(l.paye, cur())}</td>
        <td class="r">${l.regular_deductions ? `<div class="small muted" title="${esc(l.deduction_lines.map(d => d.name + ' ' + d.amount).join(', '))}">${money(l.regular_deductions, cur())} regular</div>` : ''}<input class="inline" type="number" step="0.01" data-o="${l.user_id}" value="${(adj[l.user_id] && adj[l.user_id].other_deductions) || ''}" placeholder="+ this pay"></td><td class="r"><b>${money(l.net, cur())}</b></td><td class="r">${money(l.fnpf_employer, cur())}</td></tr>`).join('')}
      <tr><td><b>Totals</b></td><td class="r">${sum('hours').toFixed(2)}</td><td></td><td></td><td class="r"><b>${money(sum('gross'), cur())}</b></td><td class="r">${money(sum('fnpf_employee'), cur())}</td><td class="r">${money(sum('paye'), cur())}</td><td></td><td class="r"><b>${money(sum('net'), cur())}</b></td><td class="r">${money(sum('fnpf_employer'), cur())}</td></tr>
      </tbody></table></div>${RV ? `<p class="small pr-rv-total" style="margin:8px 0 0"><b>Rostered / Paid / Difference</b> (hourly staff, published roster): ${rosterVsText(RV.total)}${RV.total.from_roster ? ` · ${RV.total.from_roster} ${RV.total.from_roster === 1 ? "person's" : "people's"} hours from the roster` : ''}</p>` : ''}${warnings.length ? `<div class="note" style="margin-top:10px;border-color:var(--gold)"><b>⚠ Check these shifts before paying</b> (click the name to fix them, or change the hours here):<ul style="margin:4px 0 0">${warnings.map(w => `<li><b>${esc(w.name)}</b>: ${esc(w.text)}</li>`).join('')}</ul></div>` : ''}${notes.length ? `<details class="note pr-notes" style="margin-top:10px" ${notes.some(n => /aren't checked/.test(n.text)) ? 'open' : ''}><summary><b>Overtime &amp; public holidays in this pay run</b> (${notes.length} note${notes.length === 1 ? '' : 's'})</summary><ul style="margin:4px 0 0">${notes.map(w => `<li><b>${esc(w.name)}</b>: ${esc(w.text)}</li>`).join('')}</ul></details>` : ''}${paid ? `<div class="note" style="margin-top:10px"><b>${esc(paid.message)}</b> To pay a bonus on these dates instead, tick <b>Extra pay run (bonus)</b> above.</div>` : ''}<div class="actions">${paid ? '' : `<button class="btn coral" id="pr-final">${body.extra_run ? 'Finalise extra pay run' : 'Finalise pay run'}</button>`}<span class="small muted" style="align-self:center">Edit allowances/deductions and the totals recalculate.</span></div>`
      : `<div class="empty" style="margin-top:14px">No active staff with a pay rate. Set rates under <a href="#/employees">Staff</a>.</div>`;
    if ($('#pr-sort')) $('#pr-sort').onchange = () => preview();
    $$('[data-h]', $('#pr-preview')).forEach(i => i.onchange = () => {
      const id = i.dataset.h, l = lines.find(x => x.user_id == id); adj[id] = adj[id] || {};
      if (i.value === '' || Math.abs(+i.value - l.timesheet_hours) < 0.001) { delete adj[id].hours; delete adj[id].hours_note; return preview(); }
      const why = prompt(`Change ${l.employee_name}'s hours from ${l.timesheet_hours.toFixed(2)} (timesheets) to ${(+i.value).toFixed(2)} for this pay run.\n\nReason (required):`, adj[id].hours_note || '');
      if (!why || why.trim().length < 3) { i.value = (+l.hours).toFixed(2); return toast('Hours not changed: a reason is needed'); }
      adj[id].hours = i.value; adj[id].hours_note = why.trim(); preview();
    });
    $$('[data-a],[data-o]', $('#pr-preview')).forEach(i => i.onchange = () => { const id = i.dataset.a || i.dataset.o; adj[id] = adj[id] || {}; adj[id][i.dataset.a ? 'allowances' : 'other_deductions'] = i.value; preview(); });
    // OWNER-QUICKEDIT: a person's days in this pay period, editable in a side panel; the pay run behind it re-works after each change
    $$('[data-pp]', $('#pr-preview')).forEach(b => b.onclick = () => {
      const l = lines.find(x => x.user_id == b.dataset.pp); if (!l) return;
      const [x, y] = period();
      $$('tr.pr-on').forEach(t => t.classList.remove('pr-on')); const tr = $(`tr[data-row="${l.user_id}"]`); if (tr) tr.classList.add('pr-on');
      QE.personPanel({ user_id: l.user_id, name: l.employee_name, sub: l.pay_type === 'hourly' ? `${money(l.pay_rate, cur())}/hr` : 'Salary', start: x, end: y, line: l,
        onChanged: async () => { await preview(); drawHero(); const t2 = $(`tr[data-row="${l.user_id}"]`); if (t2) t2.classList.add('pr-on'); return LINES.find(z => z.user_id === l.user_id) || null; },
        onClose: () => $$('tr.pr-on').forEach(t => t.classList.remove('pr-on')) });
    });
    if ($('#pr-final')) $('#pr-final').onclick = async () => {
      if (warnings.length && !confirm(`These shifts look wrong:\n\n${warnings.map(w => `• ${w.name}: ${w.text}`).join('\n')}\n\nPay them as they are?`)) return;
      if (warnings.length) body.confirm_warnings = true;
      if (!confirm(body.extra_run ? `Finalise an EXTRA pay run (${body.extra_reason || 'no reason given'}) for dates that may already be paid? Only the allowances entered are paid.` : 'Finalise this pay run? Payslips will be saved (print or email them from the pay run).')) return;
      $('#pr-final').disabled = true;
      try {
        const r = await api('/api/staff/payroll/runs', { body });
        toast('Pay run saved');
        await renderPayroll({ finalised: { id: r.id, start: body.period_start, end: body.period_end, pay_date: body.pay_date, people: lines.length, net: Math.round(sum('net') * 100) / 100 } });
        window.scrollTo(0, 0);
      } catch (e) { toast(e.message); $('#pr-final').disabled = false; }
    };
  };
  $('#pr-form').onsubmit = e => { e.preventDefault(); drawHero(); preview().catch(err => toast(err.message)); };
  // other recent pay periods (paid or not), to pick a different one
  const setPeriod = (a, b) => { const f = $('#pr-form'); f.period_start.value = a; f.period_end.value = b; };
  const drawOther = () => {
    if (!N) return;
    $('#pr-next').innerHTML = `<details class="pr-other"><summary class="small">Other pay periods</summary>
      <ul class="small" style="margin:6px 0 4px;padding-left:18px">${N.periods.map(p => `<li>${esc(p.label)}: ${p.paid ? `<b>paid</b> (run #${p.run_id})` : `<b>not paid yet</b>${p.current ? ' (this period)' : ''}`} · ${p.entries} timesheet entr${p.entries === 1 ? 'y' : 'ies'}${p.paid ? '' : ` · <a href="#" data-per="${p.start}|${p.end}">choose</a>`}</li>`).join('')}</ul></details>`;
    $$('[data-per]', $('#pr-next')).forEach(a => a.onclick = e => { e.preventDefault(); const [s, t] = a.dataset.per.split('|'); renderPayroll({ period: [s, t] }); });
  };
  const stampPlus = (ci, h) => new Date(Date.parse(ci + 'Z') + Math.round(h * 60) * 60000).toISOString().slice(0, 16);
  const copyModal = p => {
    const m = openModal(`<h3>Copy hours into ${esc(p.label)}</h3>
      <p class="small muted">From ${esc(p.from_label)}: the same days, start and finish times. Untick anyone or any shift you don't want, and change the hours if they're different this time. They're saved as normal, unapproved timesheet entries marked "copied from ${esc(p.from_label)}", so you can still edit or approve them in Timesheets.</p>
      ${p.salaried.length ? `<p class="small"><b>Salaried staff don't need hours</b> (their salary is paid as usual): ${p.salaried.map(s => esc(s.name)).join(', ')}.</p>` : ''}
      <div class="scroll"><table class="t"><thead><tr><th></th><th>Person / day</th><th>Start – finish</th><th class="r">Hours</th></tr></thead><tbody>
      ${p.people.map(x => `<tr class="cp-person" data-u="${x.user_id}"><td><input type="checkbox" data-pu="${x.user_id}" ${x.rows.some(r => !r.skip) ? 'checked' : 'disabled'}></td><td colspan="2"><b>${esc(x.name)}</b></td><td class="r"><b data-tot="${x.user_id}">${x.total.toFixed(2)}</b></td></tr>
        ${x.rows.map((r, i) => r.skip ? `<tr class="muted"><td></td><td>${esc(fmtDate(r.date))}</td><td colspan="2" class="small">Skipped: ${esc(r.skip)}</td></tr>`
          : `<tr><td><input type="checkbox" data-row="${x.user_id}:${i}" checked></td><td>${esc(fmtDate(r.date))}</td><td>${fmtTime(r.clock_in.slice(11))} – <span data-end="${x.user_id}:${i}">${fmtTime(r.clock_out.slice(11))}</span></td>
            <td class="r"><input class="inline" type="number" step="0.25" min="0.25" max="16" data-hr="${x.user_id}:${i}" value="${r.hours.toFixed(2)}"></td></tr>`).join('')}`).join('') || '<tr><td colspan="4" class="muted">Nobody worked hours in the period before.</td></tr>'}
      </tbody></table></div><div class="err"></div>
      <div class="actions"><button class="btn coral" id="cp-save">Save as timesheet entries</button><button class="btn ghost" id="cp-cancel">Cancel</button><span class="small muted" id="cp-count" style="align-self:center"></span></div>`, { wide: true });
    const el = m.el, row = k => { const [u, i] = k.split(':'); return p.people.find(x => x.user_id == u).rows[+i]; };
    const chosen = () => $$('[data-row]', el).filter(c => c.checked && !c.disabled).map(c => ({ k: c.dataset.row, r: row(c.dataset.row), h: +$(`[data-hr="${c.dataset.row}"]`, el).value }));
    const redraw = () => {
      for (const x of p.people) { const t = $(`[data-tot="${x.user_id}"]`, el); if (t) t.textContent = chosen().filter(c => c.k.startsWith(x.user_id + ':')).reduce((a, c) => a + (c.h || 0), 0).toFixed(2); }
      const n = chosen().length; $('#cp-count', el).textContent = `${n} shift${n === 1 ? '' : 's'}, ${chosen().reduce((a, c) => a + (c.h || 0), 0).toFixed(2)} hours`; $('#cp-save', el).disabled = !n;
    };
    $$('[data-pu]', el).forEach(c => c.onchange = () => { $$(`[data-row^="${c.dataset.pu}:"]`, el).forEach(r => { r.checked = c.checked; }); redraw(); });
    $$('[data-row]', el).forEach(c => c.onchange = redraw);
    $$('[data-hr]', el).forEach(i => i.oninput = () => { const r = row(i.dataset.hr); if (+i.value > 0) $(`[data-end="${i.dataset.hr}"]`, el).textContent = fmtTime(stampPlus(r.clock_in, +i.value).slice(11)); redraw(); });
    $('#cp-cancel', el).onclick = m.close;
    $('#cp-save', el).onclick = async () => {
      const list = chosen();
      if (list.some(c => !(c.h > 0 && c.h <= 16))) { $('.err', el).innerHTML = '<div class="error">Hours must be between 0.25 and 16.</div>'; return; }
      $('#cp-save', el).disabled = true;
      try {
        const r = await api('/api/staff/payroll/copy-hours', { body: { period_start: p.start, period_end: p.end, entries: list.map(c => ({ user_id: +c.k.split(':')[0], clock_in: c.r.clock_in, clock_out: stampPlus(c.r.clock_in, c.h) })) } });
        if (r.failed) { $('.err', el).innerHTML = `<div class="error">${r.saved} saved. Not saved: ${r.results.filter(x => !x.ok).map(x => esc(x.error)).join(' ')}</div>`; $('#cp-save', el).disabled = false; return; }
        m.close(); toast(`${r.saved} shift${r.saved === 1 ? '' : 's'} copied`);
        const people = new Set(r.results.filter(x => x.ok).map(x => x.user_id)).size;
        renderPayroll({ period: [p.start, p.end], flash: `Copied ${people} ${people === 1 ? "person's" : "people's"} hours from ${p.from_label}. Check and change anything that's different.` });
      } catch (e) { $('.err', el).innerHTML = `<div class="error">${esc(e.message)}</div>`; $('#cp-save', el).disabled = false; }
    };
    if (!p.people.some(x => x.rows.some(r => !r.skip))) $('.err', el).innerHTML = `<div class="note" style="margin-top:10px">Nothing to copy: ${p.people.length ? 'everyone already has hours on those days (or is on leave)' : `nobody has hours in ${esc(p.from_label)}`}.</div>`;
    redraw();
  };
  // OWNER-ROSTER: hours from the published roster for hourly staff with no clock times in these dates
  const rosterFillModal = p => {
    const can = p.people.filter(x => x.rows.some(r => !r.skip));
    const m = openModal(`<h3>Fill hours from the roster</h3><p class="small muted">${esc(QE.period(p.start, p.end))}. For hourly staff with no clock times in these dates: the start and finish of each published roster shift, saved as unapproved timesheet entries noted "from the roster". Payroll's unpaid break rules apply as usual. Change them in Timesheets or by clicking a name in the pay run.</p>
      ${p.clocked.length ? `<p class="small"><b>Keep their own clock times:</b> ${p.clocked.map(c => esc(c.name)).join(', ')}.</p>` : ''}
      <div class="scroll"><table class="t"><thead><tr><th></th><th>Person / day</th><th>Start – finish</th><th class="r">Hours</th></tr></thead><tbody>
      ${p.people.map(x => `<tr><td><input type="checkbox" data-fu="${x.user_id}" ${x.rows.some(r => !r.skip) ? 'checked' : 'disabled'}></td><td colspan="2"><b>${esc(x.name)}</b></td><td class="r"><b>${x.total.toFixed(2)}</b></td></tr>
        ${x.rows.map(r => `<tr class="${r.skip ? 'muted' : ''}"><td></td><td>${esc(fmtDate(r.date))}${r.role ? ` <span class="small muted">${esc(r.role)}</span>` : ''}</td><td>${r.skip ? `<span class="small">Skipped: ${esc(r.skip)}</span>` : `${fmtTime(r.clock_in.slice(11))} – ${fmtTime(r.clock_out.slice(11))}`}</td><td class="r">${r.skip ? '' : r.hours.toFixed(2)}</td></tr>`).join('')}`).join('')
        || `<tr><td colspan="4" class="muted">${p.published_weeks ? 'Nobody to fill: everyone on the roster has clock times, or is salaried.' : 'There is no published roster for these dates. Plan and publish it on the Roster page first.'}</td></tr>`}
      </tbody></table></div><div class="err"></div>
      <div class="actions"><button class="btn coral" id="rf-save" ${can.length ? '' : 'disabled'}>Fill hours</button><button class="btn ghost" id="rf-cancel">Cancel</button></div>`, { wide: true });
    const el = m.el;
    $('#rf-cancel', el).onclick = m.close;
    $('#rf-save', el).onclick = async () => {
      const ids = $$('[data-fu]', el).filter(c => c.checked && !c.disabled).map(c => +c.dataset.fu);
      if (!ids.length) return toast('Tick at least one person');
      $('#rf-save', el).disabled = true;
      try {
        const r = await api('/api/staff/payroll/roster-hours', { body: { period_start: p.start, period_end: p.end, user_ids: ids } });
        m.close();
        renderPayroll({ period: [p.start, p.end], flash: `Filled ${r.people} ${r.people === 1 ? "person's" : "people's"} hours from the roster (${r.saved} shift${r.saved === 1 ? '' : 's'}).${r.failed.length ? ` Not filled: ${r.failed.join(' ')}` : ''} Check and change anything that's different.` });
      } catch (e) { $('.err', el).innerHTML = `<div class="error">${esc(e.message)}</div>`; $('#rf-save', el).disabled = false; }
    };
  };
  drawOther();
  await drawHero();
  // the pay run table for the period, ready to edit (not while waiting for "Start next pay run", or straight after finalising)
  if (LIC.licensed && !waiting && !state.finalised && L('payroll') >= 2) await preview().catch(err => { $('#pr-preview').innerHTML = `<div class="error" style="margin-top:12px">${esc(err.message)}</div>`; });
}
// Payroll rules: payroll country, unpaid breaks, fund (FNPF / super / KiwiSaver) %, regular deductions per person (admin edits, managers see)
async function drawPayRules() {
  const host = $('#pr-rules'); if (!host) return;
  const R = await api('/api/staff/payroll/rules');
  const ro = L('setup') < 2;
  // 2.6.0 payroll country: Fiji (FNPF), Australia (super) or New Zealand (KiwiSaver)
  const CL = id => R.countries.find(c => c.country === id) || R.countries[0];
  const C0 = CL(R.payroll_country), CN = { ...C0, id: C0.country, ee_rate_hidden: C0.country === 'AU' && !+R.fnpf_employee_rate };
  const countryHint = c => c.country === 'AU' ? 'Super is paid by the business on top of wages, on qualifying earnings: ordinary hours, leave taken, allowances and bonuses, not overtime or unused leave paid out on finishing. It stops at the ATO\'s maximum contributions base for the year. Since 1 July 2026 (Payday Super) pay it to each person\'s fund with every pay. Leave the employee % at 0 unless staff add their own.'
    : c.country === 'NZ' ? `Each person's own KiwiSaver rate (or <i>Not in KiwiSaver</i>) is on their Staff record; the employee % here is for everyone else. ESCT is taken off the employer's contribution: Payroll works out each person's rate from last tax year's pay (or an estimate) and fixes it for the tax year, or set it on their Staff record.`
    : 'FNPF employee and employer % of gross pay. From 1 August 2026 to 31 July 2027 FNPF\'s compulsory employer rate is 8% (it was 10%). Paying more is allowed as a voluntary top-up, which FNPF asks you to show separately on the contribution schedule.';
  const step1 = c => c.country === 'FJ' ? '' : betaNote(c.country) + `<div class="note ot-warn small" id="pr-step1"><b>⚠ ${esc(c.country_name)} payroll is new.</b> ${c.country === 'AU'
    ? 'PAYG withholding follows the ATO\'s Schedule 1 and Schedule 8 (payments from 1 July 2026), from each person\'s TFN declaration on their Staff record. Bonuses (Schedule 5), unused leave on finishing (Schedule 7) and tax offsets aren\'t worked out the ATO\'s way yet. Single Touch Payroll isn\'t made here: keep reporting the way you do now.'
    : 'PAYE follows Inland Revenue\'s 2026–27 rules (with the ACC levy and student loans), from each person\'s tax code on their Staff record. Extra pays (bonuses), special tax codes and ESCT aren\'t worked out yet. Payday filing isn\'t made here: keep filing the way you do now.'}</div>`;
  // 2.7.0 the country brings its currency, time zone, financial year and starting leave
  const tzOpts = (c, now) => c.timezones.map(([z, l]) => `<option value="${z}" ${z === now ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const fyName = mmdd => { const [m, d] = String(mmdd || '01-01').split('-').map(Number); return new Date(Date.UTC(2026, m - 1, d)).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', timeZone: 'UTC' }); };
  const ccText = (c, now) => now ? `Currency ${esc(now.currency || c.currency)} · financial year from ${esc(fyName(now.financial_year_start))} · leave ${now.leave_annual_days} days annual, ${now.leave_sick_days} days sick a year (change them in <a href="#/settings">Settings</a>)`
    : `Saving sets: currency ${esc(c.currency)} · financial year from ${esc(fyName(c.fy_start))} (unless you've set your own) · starting leave ${c.leave.annual} days annual, ${c.leave.sick} days sick a year (unless you've changed them). Check them against your awards or agreements.`;
  const checkedTxt = R.fund_rates_checked ? `Checked by ${esc(R.fund_rates_checked.by)} on ${esc(fmtDate(String(R.fund_rates_checked.at).slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }))}.` : '';
  const brRow = (r = {}) => `<div class="br-row"><label class="ts-box"><span>Shift longer than (hours)</span><input type="number" step="0.25" min="0" data-bh value="${r.after_hours ?? ''}" placeholder="e.g. 4" ${ro ? 'disabled' : ''}></label><label class="ts-box"><span>Unpaid break (minutes)</span><input type="number" step="5" min="0" data-bm value="${r.minutes ?? ''}" placeholder="e.g. 45" ${ro ? 'disabled' : ''}></label>${ro ? '' : '<button type="button" class="btn sm ghost" data-brx aria-label="Remove rule">✕</button>'}</div>`;
  const dedText = list => list.map(d => `${d.name}: ${d.amount}`).join('\n');
  const breakTxt = R.breaks.length ? R.breaks.map(b => `shifts over ${b.after_hours}h: ${b.minutes} min unpaid break`).join('; ') : 'no unpaid breaks';
  const dedTxt = R.deductions.filter(u => u.deductions.length).map(u => `${u.name}: ${u.deductions.map(d => `${d.name} ${money(d.amount, cur())}`).join(', ')}`);
  host.innerHTML = `<h3>Payroll rules ${ro ? '<span class="chip gray">View only</span>' : ''}</h3>
    <div class="note in-effect"><b>✓ In effect now:</b> ${esc(breakTxt)} · pay period ${fmtDate(R.period_now[0])} – ${fmtDate(R.period_now[1])} · ${esc(CN.fund)} ${CN.ee_rate_hidden ? '' : R.fnpf_employee_rate + '% employee / '}${R.fnpf_employer_rate}% employer${CN.id !== 'FJ' && !R.fund_rates_checked ? ' <span class="chip gray">not checked</span>' : ''} · ${({ 52: 'weekly', 26: 'fortnightly', 24: 'twice a month', 12: 'monthly' })[R.pay_periods_per_year] || R.pay_periods_per_year + ' pays a year'}${dedTxt.length ? `<br>Regular deductions: ${dedTxt.map(esc).join(' · ')}` : ''}
      <div class="small muted" style="margin-top:4px">You'll see them on <a href="#/timesheets">Enter timesheets</a> (Unpaid break, Paid hours) and in the pay run <b>Preview</b> below (hours shown as worked − break, deductions under Other ded.), then on the payslips.</div></div>
    <div class="grid2">
      <div><b class="small">Unpaid breaks</b><p class="small muted" style="margin:2px 0 6px">Taken off each shift's hours before pay (the biggest rule that applies).</p>
        <div id="br-list">${(R.breaks.length ? R.breaks : [{}]).map(brRow).join('')}</div>${ro ? '' : '<button type="button" class="btn sm ghost" id="br-add">+ Add a break rule</button>'}</div>
      <div><b class="small" id="pr-fund-h">Country, ${esc(CN.fund)} and pay periods</b>
        <div class="field" style="margin-top:6px"><label>Payroll country</label><select id="pr-country" ${ro ? 'disabled' : ''}>${R.countries.map(c => `<option value="${c.country}" ${c.country === CN.id ? 'selected' : ''}>${esc(c.country_name)} (${esc(c.fund)}, ${esc(c.tax)})</option>`).join('')}</select>
          ${R.central_country && R.central_country !== CN.id && R.countries.some(c => c.country === R.central_country) ? `<div class="small muted">Riyeser Central says your business is in ${esc(CL(R.central_country).country_name)}.</div>` : ''}</div>
        <div class="field"><label>Time zone</label><select id="pr-tz" ${ro ? 'disabled' : ''}>${tzOpts(C0, R.timezone)}</select></div>
        <p class="small muted" id="pr-cc" style="margin:2px 0 8px">${ccText(C0, R)}</p>
        <div id="pr-step1-host">${step1(C0)}</div>
        ${CN.id === 'FJ' && +R.fnpf_employer_rate > 8 ? `<div class="note ot-warn small"><b>FNPF employer rate:</b> from 1 August 2026 to 31 July 2027 the compulsory employer rate is <b>8%</b> (it was 10%). You have ${R.fnpf_employer_rate}%: that's allowed, but the part above 8% is a voluntary contribution that FNPF asks you to show separately on the contribution schedule. Change it to 8% unless you mean to pay the extra.</div>` : ''}
        <div class="grid2" style="margin-top:6px"><div class="field"><label id="pr-ee-l">${esc(CN.fund)} employee %</label><input type="number" step="0.1" id="pr-ee" value="${R.fnpf_employee_rate}" ${ro ? 'disabled' : ''}></div>
          <div class="field"><label id="pr-er-l">${esc(CN.fund)} employer %</label><input type="number" step="0.1" id="pr-er" value="${R.fnpf_employer_rate}" ${ro ? 'disabled' : ''}></div>
          <div class="field"><label>Pay period starts on <span class="muted">(any date a period began)</span></label><input type="date" id="pr-cycle" value="${esc(R.pay_cycle_start || '')}" ${ro ? 'disabled' : ''}></div>
          <div class="field"><label>How often (pay periods a year)</label><select id="pr-pp" ${ro ? 'disabled' : ''}>${[[52, 'Weekly (52)'], [26, 'Fortnightly (26)'], [24, 'Twice a month (24)'], [12, 'Monthly (12)']].map(([v, l]) => `<option value="${v}" ${R.pay_periods_per_year === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
        <p class="small" style="margin:4px 0">📅 This pay period: <b>${fmtDate(R.period_now[0])} – ${fmtDate(R.period_now[1])}</b> · last: ${fmtDate(R.period_last[0])} – ${fmtDate(R.period_last[1])} · next: ${fmtDate(R.period_next[0])} – ${fmtDate(R.period_next[1])}</p>
        <div class="field" style="margin-top:8px"><label>When starting a new pay run</label><select id="pr-newrun" ${ro ? 'disabled' : ''}>${[['ask', 'Ask me each time'], ['copy', "Always copy last week's hours"], ['roster', "Always fill from the roster (people who don't clock in)"], ['empty', 'Always start empty']].map(([v, l]) => `<option value="${v}" ${(R.new_payrun_hours || 'ask') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <div class="small muted">"Start next pay run" on this page. Copied or filled hours are unapproved timesheet entries you can change. With "start empty", you can still copy them later.</div></div>
        <p class="small muted" id="pr-fund-hint">${countryHint(C0)}</p>
        <div id="pr-chk-host" ${CN.id === 'FJ' ? 'hidden' : ''}><label class="ot-cb"><input type="checkbox" id="pr-chk" ${R.fund_rates_checked ? 'checked' : ''} ${ro ? 'disabled' : ''}> <span id="pr-chk-l">I've checked these rates with ${esc(CN.authority)}</span></label> <span class="small muted">${checkedTxt}</span></div>
        <p class="small muted"><span id="pr-tax-brk">${CN.id === 'FJ' ? `<span id="pr-tax-l">${esc(CN.tax_long)}</span> brackets are in <a href="#/settings">Settings → Payroll</a>.` : `Each person's tax details are on their <a href="#/employees">Staff</a> record.`}</span></p></div></div>
    <b class="small">Regular deductions each pay</b><p class="small muted" style="margin:2px 0 6px">One per line, e.g. <code>Staff loan: 20</code>. Taken automatically every pay run and shown on the payslip.</p>
    <div class="ded-grid">${R.deductions.map(u => `<div class="field"><label>${esc(u.name)}</label><textarea rows="2" data-ded="${u.id}" placeholder="None" ${ro ? 'disabled' : ''}>${esc(dedText(u.deductions))}</textarea></div>`).join('') || '<p class="small muted">Staff with a pay rate show here.</p>'}</div>
    ${ro ? '' : '<div class="actions"><button type="button" class="btn sm coral" id="pr-save">Save payroll rules</button></div>'}`;
  if (ro) return;
  const bindX = () => $$('[data-brx]', host).forEach(b => b.onclick = () => b.closest('.br-row').remove()); bindX();
  $('#br-add', host).onclick = () => { $('#br-list', host).insertAdjacentHTML('beforeend', brRow()); bindX(); };
  // changing the country fills in its starting rates (only starting values: they need checking) and its names
  $('#pr-country', host).onchange = e => { const c = CL(e.target.value);
    if (c.country !== CN.id) { $('#pr-ee', host).value = c.start_ee; $('#pr-er', host).value = c.start_er; $('#pr-chk', host).checked = false; }
    $('#pr-ee-l', host).textContent = `${c.fund} employee %`; $('#pr-er-l', host).textContent = `${c.fund} employer %`; $('#pr-fund-h', host).textContent = `Country, ${c.fund} and pay periods`;
    $('#pr-fund-hint', host).innerHTML = countryHint(c); $('#pr-step1-host', host).innerHTML = step1(c); $('#pr-tax-brk', host).innerHTML = c.country === 'FJ' ? `${esc(c.tax_long)} brackets are in <a href="#/settings">Settings → Payroll</a>.` : `Each person's tax details are on their <a href="#/employees">Staff</a> record.`;
    $('#pr-tz', host).innerHTML = tzOpts(c, c.country === CN.id ? R.timezone : (c.timezones.find(z => z[0] === R.timezone) || c.timezones[0])[0]); $('#pr-cc', host).innerHTML = ccText(c, c.country === CN.id ? R : null);
    $('#pr-chk-host', host).hidden = c.country === 'FJ'; $('#pr-chk-l', host).textContent = `I've checked these rates with ${c.authority}`; };
  $('#pr-save', host).onclick = async () => {
    const breaks = $$('.br-row', host).map(r => ({ after_hours: $('[data-bh]', r).value, minutes: $('[data-bm]', r).value })).filter(r => r.after_hours && r.minutes);
    const deductions = $$('[data-ded]', host).map(t => ({ id: +t.dataset.ded, deductions: t.value.split('\n').map(l => { const m = l.match(/^(.+?)[:=\-–]\s*\$?\s*([\d.]+)\s*$/); return m ? { name: m[1].trim(), amount: +m[2] } : null; }).filter(Boolean) }));
    const bad = $$('[data-ded]', host).some(t => t.value.split('\n').some(l => l.trim() && !/^(.+?)[:=\-–]\s*\$?\s*([\d.]+)\s*$/.test(l)));
    if (bad) return toast('Write each deduction as "Name: amount", e.g. Staff loan: 20');
    try { await api('/api/staff/payroll/rules', { method: 'PUT', body: { breaks, deductions, payroll_country: $('#pr-country', host).value, timezone: $('#pr-tz', host).value, fund_rates_checked: $('#pr-country', host).value === 'FJ' ? undefined : $('#pr-chk', host).checked, fnpf_employee_rate: $('#pr-ee', host).value, fnpf_employer_rate: $('#pr-er', host).value, pay_periods_per_year: $('#pr-pp', host).value, pay_cycle_start: $('#pr-cycle', host).value, new_payrun_hours: $('#pr-newrun', host).value } }); toast('Payroll rules saved: now in effect'); BR = await api('/api/staff/brand').catch(() => BR); await drawPayRules(); try { await refreshMe(); } catch { } if ($('#pr-preview') && $('#pr-preview').innerHTML.trim()) $('#pr-form button').click(); }
    catch (e) { toast(e.message); }
  };
}
// 2.5.0 Pay rules: overtime, weekend / night rates and public holidays, for any country. Payroll fills in generic
// starting values; the business sets them to its own award, agreement, wage order or contracts, then ticks
// "I've checked these rules". Until then they are worked out and shown in the pay run, but not paid.
async function drawOtRules(yearShown) {
  const host = $('#pr-ot'); if (!host) return;
  const R = await api('/api/staff/payroll/rules'), P = R.pay_rules, ro = L('setup') < 2, dis = ro ? 'disabled' : '';
  let HOL = R.public_holidays.slice();
  const y0 = +today().slice(0, 4), years = [...new Set([y0, y0 + 1, ...HOL.map(h => +h.date.slice(0, 4))])].sort();
  let Y = yearShown || y0;
  const n = (id, v, step = '0.25', w = 80) => `<input type="number" step="${step}" min="0" id="${id}" value="${v ?? ''}" style="width:${w}px" ${dis}>`;
  const cb = (id, on, label) => `<label class="ot-cb"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} ${dis}> ${label}</label>`;
  const stepRow = (st, last) => `<div class="ot-step">${last ? '<span>then the rest of the day at</span>' : `<span>next</span><input type="number" step="0.25" min="0.25" data-sh value="${st.hours ?? ''}" style="width:70px" ${dis}><span>h at</span>`}<span>×</span><input type="number" step="0.05" min="1" data-sr value="${st.rate}" style="width:70px" ${dis}>${!last && !ro ? '<button type="button" class="btn sm ghost" data-sx title="Remove this step">✕</button>' : ''}</div>`;
  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], dayIdx = [1, 2, 3, 4, 5, 6, 0];
  const nextYearMissing = +today().slice(5, 7) >= 10 && !HOL.some(h => +h.date.slice(0, 4) === y0 + 1);
  host.innerHTML = `<h3>Overtime &amp; public holidays <span class="small muted" style="font-weight:400">(overtime, weekend, night and holiday rates)</span> ${ro ? '<span class="chip gray">View only</span>' : ''}</h3>
    ${P.confirmed ? `<div class="note in-effect"><b>✓ In pay:</b> checked by ${esc(P.confirmed_by || 'an admin')}${P.confirmed_at ? ' on ' + esc(fmtDate(P.confirmed_at.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })) : ''}. Overtime and public holiday lines are added to pay runs and payslips.</div>`
      : `<div class="note ot-warn"><b>⚠ Not in pay yet.</b> These are <b>generic starting values</b>, not the law of any country. Set them to your award, enterprise agreement, wage order or employment contracts (and check with your accountant or the labour department), then tick <b>I've checked these rules</b> and save. Until then pay runs show what they would add, but don't pay it.</div>`}
    ${nextYearMissing ? `<div class="note ot-warn"><b>📅 ${y0 + 1} public holidays aren't entered yet.</b> Add them below from your government's official list before the new year.</div>` : ''}
    <div class="ot-grid">
      <section><b>${cb('ot-on', P.enabled, 'Use these rules')}</b><p class="small muted">Off: everyone is paid hours × their rate, as before. Salaried staff, and anyone ticked <i>No overtime or penalty rates</i> on their Staff record, are never affected.</p>
        <p class="small muted">Each hour is paid at the <b>highest</b> rate that applies to it (rates don't add up): public holiday › overtime › night › the day's rate.</p></section>
      <section><b>${cb('ot-d-on', P.daily.on, 'Daily overtime')}</b>
        <div class="ot-step"><span>after</span>${n('ot-d-after', P.daily.after_hours)}<span>hours in a day</span></div>
        <div id="ot-steps">${P.daily.steps.map((st, i) => stepRow(st, i === P.daily.steps.length - 1)).join('')}</div>
        ${ro ? '' : '<button type="button" class="btn sm ghost" id="ot-step-add">+ Add a step</button>'}
        <p class="small muted">All shifts starting on the same day count together, so a double (split) shift is one day. A person's own start (e.g. 7.6 h) can be set on their Staff record.</p></section>
      <section><b>${cb('ot-w-on', P.weekly.on, 'Weekly overtime')}</b>
        <div class="ot-step"><span>after</span>${n('ot-w-after', P.weekly.after_hours)}<span>ordinary hours in a week at ×</span>${n('ot-w-rate', P.weekly.rate, '0.05', 70)}</div>
        <p class="small muted">Hours already paid as daily overtime don't count twice.</p>
        <div class="ot-step"><span>Minimum overtime</span>${n('ot-min', P.min_overtime_hours, '0.25', 70)}<span>hours on a day with any overtime (0 = off)</span></div></section>
      <section><b>${cb('ot-days-on', P.days.on, 'Day rates')}</b> <span class="small muted">(e.g. Saturday or Sunday rates; 1 = normal)</span>
        <div class="ot-days">${dayIdx.map((d, i) => `<label><span>${dayNames[i]}</span><input type="number" step="0.05" min="0" data-day="${d}" value="${P.days.rates[d]}" ${dis}></label>`).join('')}</div></section>
      <section><b>${cb('ot-n-on', P.night.on, 'Night hours')}</b>
        <div class="ot-step"><span>from</span><input type="time" id="ot-n-from" value="${P.night.from}" ${dis}><span>to</span><input type="time" id="ot-n-to" value="${P.night.to}" ${dis}><span>at ×</span>${n('ot-n-rate', P.night.rate, '0.05', 70)}</div></section>
      <section><b>${cb('ot-hw-on', P.holiday_worked.on, 'Working on a public holiday')}</b>
        <div class="ot-step"><span>every hour at ×</span>${n('ot-hw-rate', P.holiday_worked.rate, '0.05', 70)}</div>
        ${cb('ot-hw-plus', P.holiday_worked.plus_normal_day, 'plus their normal day\'s pay on top')}</section>
      <section><b>${cb('ot-ho-on', P.holiday_off.on, 'Public holiday not worked: pay their normal day')}</b>
        ${cb('ot-ho-usual', P.holiday_off.usual_day_only, 'only if it\'s a day they usually work (2 of the last 4 weeks)')}
        ${cb('ot-ho-ba', P.holiday_off.need_day_before_after, 'only if they worked their working day before and after')}
        <p class="small muted">Normal day = their average hours on that weekday over the last 4 weeks (or ${esc(S.leave_day_hours || 8)} h).</p></section>
    </div>
    ${ro ? '' : `<label class="ot-confirm"><input type="checkbox" id="ot-ok" ${P.confirmed ? 'checked' : ''}> <b>I've checked these rules</b> against our award, agreement, wage order or contracts, and they can be paid.</label>
    <div class="actions"><button type="button" class="btn sm primary" id="ot-save">Save pay rules</button><button type="button" class="btn sm ghost" id="ot-reset">Reset to starting values</button></div>`}
    <h4 style="margin:18px 0 4px">Public holidays</h4>
    <p class="small muted" style="margin:0 0 8px">Enter them from your government's official list each year (they move, and new ones are announced). Holidays show on Enter timesheets and Bulk Entry, and in pay runs.</p>
    <div class="bar-tools" style="margin:0 0 8px"><label class="small">Year <select id="hol-y">${years.map(y => `<option ${y === Y ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
      ${ro ? '' : '<button type="button" class="btn sm ghost" id="hol-add">+ Add a holiday</button><button type="button" class="btn sm ghost" id="hol-paste">Paste a list</button>'}</div>
    <div id="hol-list"></div>
    ${ro ? '' : '<div class="actions"><button type="button" class="btn sm primary" id="hol-save">Save public holidays</button></div>'}`;
  const drawHol = () => {
    const list = HOL.map((h, i) => ({ ...h, i })).filter(h => +h.date.slice(0, 4) === +Y);
    $('#hol-list', host).innerHTML = list.length ? `<table class="t hol-t"><tbody>${list.map(h => `<tr><td><input type="date" data-hd="${h.i}" value="${h.date}" ${dis}></td><td><input data-hn="${h.i}" value="${esc(h.name)}" placeholder="Name" ${dis}></td><td class="small muted">${fmtDate(h.date, { weekday: 'long' })}</td><td>${ro ? '' : `<button type="button" class="btn sm ghost" data-hx="${h.i}" title="Remove">✕</button>`}</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">No public holidays entered for ${Y}.</div>`;
    $$('[data-hd]', host).forEach(x => x.onchange = () => { HOL[x.dataset.hd].date = x.value; });
    $$('[data-hn]', host).forEach(x => x.oninput = () => { HOL[x.dataset.hn].name = x.value; });
    $$('[data-hx]', host).forEach(x => x.onclick = () => { HOL.splice(+x.dataset.hx, 1); drawHol(); });
  };
  drawHol();
  $('#hol-y', host).onchange = () => { Y = +$('#hol-y', host).value; drawHol(); };
  if (ro) return;
  const bindSteps = () => $$('[data-sx]', host).forEach(b => b.onclick = () => b.closest('.ot-step').remove()); bindSteps();
  $('#ot-step-add', host).onclick = () => { const all = $$('#ot-steps .ot-step', host); all[all.length - 1].insertAdjacentHTML('beforebegin', stepRow({ hours: 2, rate: 1.5 }, false)); bindSteps(); };
  const v = id => $('#' + id, host), on = id => v(id).checked;
  const rules = () => ({ enabled: on('ot-on'), confirmed: on('ot-ok'),
    daily: { on: on('ot-d-on'), after_hours: v('ot-d-after').value, steps: $$('#ot-steps .ot-step', host).map(r => ({ hours: $('[data-sh]', r) ? $('[data-sh]', r).value : null, rate: $('[data-sr]', r).value })) },
    weekly: { on: on('ot-w-on'), after_hours: v('ot-w-after').value, rate: v('ot-w-rate').value }, min_overtime_hours: v('ot-min').value,
    days: { on: on('ot-days-on'), rates: Object.fromEntries($$('[data-day]', host).map(x => [x.dataset.day, x.value])) },
    night: { on: on('ot-n-on'), from: v('ot-n-from').value, to: v('ot-n-to').value, rate: v('ot-n-rate').value },
    holiday_worked: { on: on('ot-hw-on'), rate: v('ot-hw-rate').value, plus_normal_day: on('ot-hw-plus') },
    holiday_off: { on: on('ot-ho-on'), usual_day_only: on('ot-ho-usual'), need_day_before_after: on('ot-ho-ba') } });
  $('#ot-save', host).onclick = async () => {
    const r = rules();
    if (r.confirmed && r.enabled && !confirm('Pay these rules from the next pay run? Make sure the rates match your award, agreement, wage order or contracts.')) return;
    try { await api('/api/staff/payroll/rules', { method: 'PUT', body: { pay_rules: r } }); toast(r.confirmed ? 'Overtime & public holiday rules saved and checked: they will be paid' : 'Rules saved (not paid until checked)', 5000); drawOtRules(Y); }
    catch (e) { toast(e.message, 6000); }
  };
  $('#ot-reset', host).onclick = async () => {
    if (!confirm('Put back the generic starting values? They will need checking again before they are paid.')) return;
    try { await api('/api/staff/payroll/rules', { method: 'PUT', body: { pay_rules: { ...R.pay_rules_defaults, confirmed: false } } }); toast('Starting values put back'); drawOtRules(Y); } catch (e) { toast(e.message, 6000); }
  };
  $('#hol-add', host).onclick = () => { HOL.push({ date: `${Y}-01-01`, name: '' }); drawHol(); const ins = $$('[data-hn]', host); if (ins.length) ins[ins.length - 1].focus(); };
  $('#hol-paste', host).onclick = () => {
    const m = openModal(`<h2 style="font-size:1.3rem">Paste public holidays</h2><p class="small muted">One per line: a date (YYYY-MM-DD or DD/MM/YYYY) then the name, e.g. <code>2027-01-01 New Year's Day</code>. Copy them from your government's official list.</p>
      <textarea id="hp" rows="10" style="width:100%"></textarea><div class="actions"><button type="button" class="btn primary" id="hp-ok">Add these</button></div>`);
    $('#hp-ok', m.el).onclick = () => {
      let added = 0, skipped = 0;
      for (const line of $('#hp', m.el).value.split('\n')) {
        const t = line.trim(); if (!t) continue;
        let mm = t.match(/^(\d{4}-\d{2}-\d{2})[\s,;\t:-]+(.*)$/), date = mm && mm[1], name = mm && mm[2];
        if (!mm) { mm = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[\s,;\t:-]+(.*)$/); if (mm) { date = `${mm[3]}-${mm[2].padStart(2, '0')}-${mm[1].padStart(2, '0')}`; name = mm[4]; } }
        if (!date || isNaN(Date.parse(date))) { skipped++; continue; }
        HOL = HOL.filter(h => h.date !== date); HOL.push({ date, name: (name || '').trim() || 'Public holiday' }); added++;
      }
      HOL.sort((a, b) => a.date.localeCompare(b.date)); m.close(); toast(`${added} added${skipped ? ` · ${skipped} line${skipped === 1 ? '' : 's'} not understood` : ''}. Press Save public holidays.`, 6000);
      if (added) { Y = +HOL.find(h => h).date.slice(0, 4); } drawHol();
    };
  };
  $('#hol-save', host).onclick = async () => {
    if (HOL.some(h => !/^\d{4}-\d{2}-\d{2}$/.test(h.date))) return toast('Each holiday needs a date');
    try { await api('/api/staff/payroll/rules', { method: 'PUT', body: { public_holidays: HOL } }); S.public_holidays = JSON.stringify(HOL); toast('Public holidays saved'); drawOtRules(Y); } catch (e) { toast(e.message, 6000); }
  };
}
// the business's letterhead on a payslip: logo (never stretched), name, legal name, tax number, address, contacts
const LH_CSS = '<style>.lh{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;border-bottom:2px solid #102344;padding-bottom:10px;margin-bottom:12px}.lh-b{min-width:0;flex:1;overflow-wrap:anywhere}.lh img{display:block;max-width:200px;max-height:64px;width:auto;height:auto;object-fit:contain;margin-bottom:8px}.lh-n{font-weight:700;font-size:1.05rem}.lh-s{font-size:.8rem;color:#666;line-height:1.45}.lh h3{margin:0;color:#102344;font-size:1.4rem;white-space:nowrap}</style>';
function letterheadHTML(title) {
  const b = BR || { name: S.company_name, address_lines: S.address ? [S.address] : [], contact_lines: [] };
  const small = [b.legal_name, b.tax_line, ...(b.address_lines || []), (b.contact_lines || []).join(' · ')].filter(Boolean);
  return `<div class="lh"><div class="lh-b">${b.logo ? `<img src="${b.logo.uri}" alt="${esc(b.name)}">` : ''}<div class="lh-n">${esc(b.name)}</div><div class="lh-s">${small.map(esc).join('<br>')}</div></div><h3>${esc(title)}</h3></div>`;
}
// 2.5.0 Pay rules: the overtime / weekend / night / public holiday lines of a payslip or pay run line
const payLinesOf = p => { try { return typeof p.pay_lines === 'string' ? JSON.parse(p.pay_lines || '[]') : (p.pay_lines || []); } catch { return []; } };
const payLinesNote = l => { const pl = payLinesOf(l); return pl.length ? `<div class="small pr-paylines" title="${esc(pl.map(x => `${x.label}: ${x.hours} h = ${x.amount}`).join('\n'))}">${pl.map(x => `${esc(x.label.replace(/ \(\d{4}-\d{2}-\d{2}\)/, ''))} <b>${x.hours.toFixed(2)} h</b>`).join(' · ')} <span class="muted">(+${money(l.extra_pay, cur())})</span></div>` : ''; };
function payslipHTML(p, run) {
  // 2.8.0 one clean payslip design (public/payslip.js), the same on screen, printed, as a PDF and by email
  const b = BR || { name: S.company_name, address_lines: S.address ? [S.address] : [], contact_lines: [] };
  return RPayslip.html(p, { brand: b, labels: PL(), money: n => money(n, cur()), run, accent: getComputedStyle(document.documentElement).getPropertyValue('--p').trim() || '#1e3a8a' });
}
// M7: email payslips (any dates, or a pay run's); asks before sending a pay period again
const emailPayslips = body => api('/api/staff/payslips/email', { body }).catch(e => {
  if (e.data && e.data.already_sent && confirm(`${e.message}\n\n${e.data.already_sent.map(x => `• ${x.name}: sent ${new Date(x.at).toLocaleString()}`).join('\n')}`)) return api('/api/staff/payslips/email', { body: { ...body, resend: true } });
  throw e;
});
const emailResult = r => { const why = l => [...new Set(l.map(x => x.reason))].join(' ');
  return [r.sent.length ? `✅ Sent to ${r.sent.join(', ')}.` : 'No payslips sent yet.', (r.waiting || []).length ? `⏳ Will send again automatically: ${r.waiting.map(x => x.name).join(', ')}. ${why(r.waiting)}` : '',
    (r.failed || []).length ? `❌ Not sent: ${r.failed.map(x => `${x.name} (${x.reason})`).join('; ')}` : '', r.missing.length ? `No email on record for ${r.missing.join(', ')} (Staff → Email).` : ''].filter(Boolean).join(' · '); };
// 2.8.0 printing: a plain white page; payslips and reports carry their own styles (public/payslip.js, report.css)
const PRINT_CSS = '<style>@page{size:A4;margin:12mm}body{margin:0;padding:24px;background:#fff;font-family:"Segoe UI",Inter,Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}@media print{body{padding:0}.payslip{border:0!important;border-radius:0!important;padding:0!important;margin:0 auto!important}.no-print,button{display:none!important}}</style>';
function printHTML(html, title = 'Payslip') { const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print'); w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><link rel="stylesheet" href="/report.css">${PRINT_CSS}</head><body>${html}<script>setTimeout(()=>print(),400)<\/script></body></html>`); w.document.close(); }
// 2.3.1: rostered hours (published roster) vs paid hours: "Rostered 38 h · paid 40.5 h · +2.5 h" (over in amber)
const HOURS_FROM = { clock: 'time clock', roster: 'from the roster', typed: 'typed', copied: 'copied', mixed: 'mixed', none: 'no timesheets' };
function rosterVsText(x, src = false, short = false) {   // short: in the Hours cell (paid hours are shown above it)
  const h = n => `${+(+n).toFixed(2)} h`, d = +x.hours_difference;
  const diff = d > 0 ? `<b style="color:var(--gold)">+${h(d)}</b>` : d < 0 ? `<b>−${h(-d)}</b>` : '±0 h';
  return `Rostered ${h(x.rostered_hours)} · ${short ? '' : `paid ${h(x.paid_hours)} · `}${diff}${src && x.hours_source ? ` <span class="muted">(${esc(HOURS_FROM[x.hours_source] || x.hours_source)})</span>` : ''}`;
}
// 2.9.0 New Zealand payday filing (Inland Revenue's Employment Information file for one pay date, uploaded in myIR)
async function paydayFiling(payDate) {
  let r; try { r = await api(`/api/staff/payroll/payday-filing?pay_date=${encodeURIComponent(payDate)}`); } catch (e) { return toast(e.message, 8000); }
  const d$ = c => money(c / 100, cur()), T = r.totals, nice = fmtDate(payDate, { day: 'numeric', month: 'long', year: 'numeric' });
  const due = (() => { let d = new Date(payDate + 'T00:00:00Z'), n = 0; while (n < 2) { d.setUTCDate(d.getUTCDate() + 1); if (![0, 6].includes(d.getUTCDay())) n++; } return d.toISOString().slice(0, 10); })();
  const list = (xs, cls) => xs.length ? `<ul class="small ${cls}">${xs.map(x => `<li><b>${esc(x.who)}</b> ${esc(x.what)}${x.fix ? ` <span class="muted">${esc(x.fix)}</span>` : ''}</li>`).join('')}</ul>` : '';
  const m = openModal(`<h2>Payday filing: ${esc(nice)}</h2>
    <p class="small">Inland Revenue's <b>Employment information</b> file for everyone paid on ${esc(nice)} (${r.lines} ${r.lines === 1 ? 'line' : 'lines'}). Upload it in <b>myIR → Employment information → File upload</b> by <b>${esc(fmtDate(due, { day: 'numeric', month: 'long' }))}</b> (2 working days after payday; public holidays give you longer).</p>
    ${r.problems.length ? `<div class="note ot-warn small"><b>Fix these before the file can be made:</b>${list(r.problems, '')}</div>` : ''}
    ${r.warnings.length ? `<div class="note small"><b>Check:</b>${list(r.warnings, '')}</div>` : ''}
    <table class="small"><tr><td>Gross earnings</td><td class="r">${d$(T.gross)}</td></tr><tr><td>PAYE (incl. ACC levy)</td><td class="r">${d$(T.paye)}</td></tr>
      <tr><td>Student loan</td><td class="r">${d$(T.student_loan)}</td></tr><tr><td>KiwiSaver (employees)</td><td class="r">${d$(T.kiwisaver)}</td></tr>
      <tr><td>KiwiSaver (employer, after ESCT)</td><td class="r">${d$(T.employer_net)}</td></tr><tr><td>ESCT</td><td class="r">${d$(T.esct)}</td></tr>
      <tr><td><b>Total to pay Inland Revenue</b></td><td class="r"><b>${d$(T.deducted)}</b></td></tr></table>
    <p class="small muted">New or departing staff: add their details in myIR too (start dates and finish dates are in this file). To correct a pay already filed, amend it in myIR. Child support, payroll giving and schedular payments aren't included.${r.extra ? ' This pay date includes an extra pay run (a bonus), taxed as an ordinary pay.' : ''} Payday filing is new in Riyeser Payroll: tell us at info@riyeser.com if myIR doesn't accept a file.</p>
    <div class="actions"><button class="btn ghost" data-close>Close</button>${r.problems.length ? '' : `<a class="btn p" id="ei-dl" href="/api/staff/payroll/payday-filing?pay_date=${encodeURIComponent(payDate)}&download=1" download>Download the file</a>`}</div>`);
  $('[data-close]', m.el).onclick = m.close;
  if ($('#ei-dl', m.el)) $('#ei-dl', m.el).onclick = () => toast('Saved. Now upload it in myIR → Employment information → File upload.', 9000);
}
async function runModal(id) {
  const { run, payslips, roster: RV = null } = await api(`/api/staff/payroll/runs/${id}`);
  await listMeta();
  const rvOf = p => RV && RV.rows.find(x => x.user_id === p.user_id);
  const m = openModal(`<h2 style="font-size:1.5rem">Pay run — ${fmtDate(run.pay_date, { day: 'numeric', month: 'long', year: 'numeric' })}</h2>
    <p class="muted">${run.extra_reason ? `<span class="chip">Extra pay run: ${esc(run.extra_reason)}</span> ` : ''}${run.note ? `<span class="chip gray">${esc(run.note)}</span> ` : ''}${run.period_start} to ${run.period_end} · Gross ${money(run.total_gross, cur())} · Net ${money(run.total_net, cur())} · Employer ${PL().fund} ${money(run.total_fnpf_employer, cur())}</p>
    ${RV ? `<p class="small pr-rv-total"><b>Rostered / Paid / Difference</b> (hourly staff, published roster): ${rosterVsText(RV.total)}${RV.total.from_roster ? ` · ${RV.total.from_roster} ${RV.total.from_roster === 1 ? "person's" : "people's"} hours from the roster` : ''}</p>` : ''}
    <div id="rm-list"></div>
    <div class="actions">${PL().country === 'NZ' && run.pay_date ? '<button class="btn sm" id="ei-file">Payday filing file (myIR)</button>' : ''}<button class="btn sm" id="print-all">Print all payslips</button>${window.riyser ? '<button class="btn sm ghost" id="pdf-all">Save all as PDF</button>' : ''}<button class="btn sm ghost" id="mail-run">Email payslips</button>${L('payroll') >= 3 ? '<button class="btn sm danger" id="del-run">Void (delete) run</button>' : ''}</div>`, { wide: true });
  // 2.9.0 New Zealand payday filing: check, then download the Employment Information file to upload in myIR
  if ($('#ei-file', m.el)) $('#ei-file', m.el).onclick = () => paydayFiling(run.pay_date);
  $('#mail-run', m.el).onclick = async () => { if (!confirm('Email each person in this pay run their payslip (with a PDF)?')) return; try { toast(emailResult(await emailPayslips({ run_id: id })), 12000); } catch (e) { toast(e.message, 8000); } };
  // OWNER-LISTS: the payslips in the run sort by name (first or last), hours, gross, PAYE or net, and can be searched
  const lv = listOf('runslips', { fields: { ...NAME_FIELDS(p => p.employee_name), hours: { label: 'Hours', type: 'num', first: 'desc' }, gross: { label: 'Gross', type: 'num', first: 'desc' }, paye: { label: PL().tax, type: 'num', first: 'desc' }, net: { label: 'Net', type: 'num', first: 'desc' } },
    search: p => [p.employee_name, p.position], placeholder: 'Name…' }, { sort: 'name', dir: 'asc' }, () => drawSlips());
  const drawSlips = () => {
    const host = $('#rm-list', m.el); if (!host) return;
    const shown = lv.apply(payslips);
    host.innerHTML = `${payslips.length > 1 ? lv.bar({ shown: shown.length, total: payslips.length }) : ''}${table([{ h: 'Employee', s: 'name', k: 'employee_name' }, { h: 'Hours', s: 'hours', k: 'hours', r: 1 }, ...(RV ? [{ h: 'Rostered / Paid / Difference', f: p => rvOf(p) ? rosterVsText(rvOf(p), true) : NONE, r: 1 }] : []), { h: 'Gross', s: 'gross', f: p => money(p.gross, cur()), r: 1 }, { h: PL().country === 'AU' ? `${PL().fund} (employer)` : PL().fund, f: p => money(PL().country === 'AU' ? p.fnpf_employer : p.fnpf_employee, cur()), r: 1 }, { h: PL().tax, s: 'paye', f: p => money(p.paye, cur()), r: 1 }, { h: 'Net', s: 'net', f: p => `<b>${money(p.net, cur())}</b>`, r: 1 }, { h: '', f: p => `<button class="btn sm ghost" data-ps="${p.id}">Payslip</button>` }], shown, { lv, empty: lvEmpty(lv, payslips, 'payslips') || 'No payslips.' })}`;
    lv.bind(host); bindClear2(host, lv);
    $$('[data-ps]', host).forEach(b => b.onclick = () => printHTML(payslipHTML(payslips.find(p => p.id == b.dataset.ps), run)));
  };
  drawSlips();
  $('#print-all', m.el).onclick = () => printHTML(payslips.map(p => payslipHTML(p, run)).join(''));
  if ($('#pdf-all', m.el)) $('#pdf-all', m.el).onclick = () => savePdf(`Payslips paid ${run.pay_date} (${run.period_start} to ${run.period_end})`, payslips.map(p => payslipHTML(p, run)).join(''));
  if ($('#del-run', m.el)) $('#del-run', m.el).onclick = async () => { if (confirm(/^Final pay:/.test(run.note || '') ? 'Void this final pay? It and its payslip are deleted, the person is active again and the annual leave paid out goes back on their balance, so you can do the final pay again.' : 'Void this pay run? It and its payslips are deleted, so these dates can be paid again.')) { await api(`/api/staff/payroll/runs/${id}`, { method: 'DELETE' }); m.close(); renderPayroll(); } };
}
async function renderMyPayslips() {
  const rows = await api('/api/staff/payslips/mine');
  await listMeta();
  // OWNER-LISTS: sort by pay date, period, hours, gross or net; Year (financial / calendar) and Period by pay date
  const lv = listOf('payslips', { fields: { pay_date: { label: 'Pay date', type: 'date', first: 'desc' }, period_start: { label: 'Period', type: 'date', first: 'desc' }, hours: { label: 'Hours', type: 'num', first: 'desc' }, gross: { label: 'Gross', type: 'num', first: 'desc' }, net: { label: 'Net', type: 'num', first: 'desc' } },
    date: p => p.pay_date, dateLabel: 'Pay date' }, { sort: 'pay_date', dir: 'desc' }, () => draw());
  view().innerHTML = '<div id="ps-list"></div>';
  const draw = () => {
    const host = $('#ps-list'); if (!host) return;
    const shown = lv.apply(rows), tot = k => shown.reduce((a, p) => a + (+p[k] || 0), 0);
    host.innerHTML = `${rows.length ? lv.bar({ shown: shown.length, total: rows.length }) : ''}${shown.length && LV.isFiltered(lv.state, lv.spec, lv.defaults) ? `<div class="tiles"><div class="tile"><div class="k">Gross</div><div class="v">${money(tot('gross'), cur())}</div><div class="s">${shown.length} payslip${shown.length === 1 ? '' : 's'}</div></div><div class="tile"><div class="k">Net</div><div class="v">${money(tot('net'), cur())}</div><div class="s">${tot('hours').toFixed(2)} hours</div></div></div>` : ''}
    <div class="panel" style="padding:0">${table([{ h: 'Pay date', s: 'pay_date', f: p => fmtDate(p.pay_date, { day: 'numeric', month: 'short', year: 'numeric' }) }, { h: 'Period', s: 'period_start', f: p => `${fmtDate(p.period_start)} – ${fmtDate(p.period_end)}` },
      { h: 'Hours', s: 'hours', k: 'hours', r: 1 }, { h: 'Gross', s: 'gross', f: p => money(p.gross, cur()), r: 1 }, { h: 'Net', s: 'net', f: p => `<b>${money(p.net, cur())}</b>`, r: 1 }], shown, { onRow: 1, lv, empty: lvEmpty(lv, rows, 'payslips') || 'No payslips yet.' })}</div>`;
    lv.bind(host); bindClear2(host, lv);
    bindRows(host, shown, p => { const m = openModal(payslipHTML(p, p) + `<div class="actions"><button class="btn sm">Print</button></div>`); $('.actions .btn', m.el).onclick = () => printHTML(payslipHTML(p, p)); });
  };
  draw();
}

// ------------------------------------------------------------------ settings & privileges
// Settings → Email (Super admin): the company's mailbox, what to send, who gets copies
async function drawEmailSettings() {
  const host = $('#s-email'); if (!host) return;
  const E = await api('/api/staff/email');
  const on = k => E[k] === '1';
  const staffIds = String(E.email_staff_ids || '').split(',').filter(Boolean);
  const subs = E.subs || {};
  const SUBS = [['timesheets_daily', 'Daily timesheets', 'End of each day: every shift in / out, hours, unpaid break, paid hours, and who is still clocked in'],
    ['timesheets', 'Weekly timesheets', 'Monday morning: last week\'s shifts, hours, breaks and paid hours']];
  host.innerHTML = `<h3>📧 Emails <span class="chip ${on('email_enabled') ? '' : 'gray'}">${on('email_enabled') ? 'On' : 'Off'}</span></h3>
    <p class="small muted" style="margin-top:-4px">Timesheets and payslips are sent from the company's own mailbox. Use the SMTP details from your email provider (look for "SMTP settings" in its help): usually port <code>465</code> (SSL) or <code>587</code> (STARTTLS), username = the full email address, password = that mailbox's password (or an "app password" for Gmail and Microsoft 365).</p>
    <form id="em-form">
      <div class="grid2">
        <div class="field"><label>Send from (email address)</label><input name="email_from" value="${esc(E.email_from)}" placeholder="payroll@yourcompany.com"></div>
        <div class="field"><label>Name shown</label><input name="email_from_name" value="${esc(E.email_from_name)}" placeholder="${esc(S.company_name)}"></div>
        <div class="field"><label>Email host (SMTP)</label><input name="smtp_host" value="${esc(E.smtp_host || '')}" placeholder="e.g. mail.privateemail.com, smtp.gmail.com"></div>
        <div class="field"><label>Port &amp; security</label><div style="display:flex;gap:6px"><input name="smtp_port" value="${esc(E.smtp_port || '465')}" style="width:90px">
          <select name="smtp_secure">${[['ssl', 'SSL (465)'], ['starttls', 'STARTTLS (587)'], ['none', 'None']].map(([v, l]) => `<option value="${v}" ${(E.smtp_secure || 'ssl') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
        <div class="field"><label>Username</label><input name="smtp_user" value="${esc(E.smtp_user)}" placeholder="payroll@yourcompany.com" autocomplete="off"></div>
        <div class="field"><label>Password</label><input name="smtp_pass" type="password" autocomplete="new-password" placeholder="${E.has_password ? '•••••••• saved (type to change)' : 'Mailbox password'}"></div>
      </div>
      <div class="field"><label>Send a copy to (email addresses)</label><input name="email_club_copy" value="${esc(E.email_club_copy)}" placeholder="office@yourcompany.com" style="max-width:420px"></div>
      <div class="field"><b class="small">Who gets what</b> <span class="small muted">— tick the emails each person gets</span>
        <div class="scroll"><table class="t subs-table"><thead><tr><th>Who</th>${SUBS.map(([k, l, d]) => `<th class="c" title="${esc(d)}">${l}</th>`).join('')}</tr></thead><tbody>
          <tr><td><b>Send a copy to</b><div class="small muted">${esc(E.email_club_copy || 'not set')}</div></td>${SUBS.map(([k]) => `<td class="c"><input type="checkbox" data-sub="club:${k}" ${(subs.club || []).includes(k) ? 'checked' : ''}></td>`).join('')}</tr>
          ${E.staff.filter(u => u.email).map(u => `<tr><td><b>${esc(u.name)}</b> <span class="chip ${u.role === 'admin' ? 'coral' : u.role === 'manager' ? '' : 'gray'}" style="font-size:.7rem">${u.role === 'admin' ? 'Administrator' : 'Staff'}</span><div class="small muted">${esc(u.email)}</div></td>${SUBS.map(([k]) => `<td class="c"><input type="checkbox" data-sub="${u.id}:${k}" ${(subs[u.id] || []).includes(k) ? 'checked' : ''}></td>`).join('')}</tr>`).join('')}
        </tbody></table></div>
        <div class="bar-tools" style="margin-top:8px"><label class="small">Daily timesheets at <input name="report_time_daily" type="time" value="${esc(E.report_time_daily || '18:30')}"></label>
          <label class="small">Weekly reports (Mondays) at <input name="report_time_weekly" type="time" value="${esc(E.report_time_weekly || '07:30')}"></label>
          <span class="grow"></span>${SUBS.map(([k, l]) => `<button type="button" class="btn sm ghost" data-rep="${k}">Send ${l.toLowerCase()} now</button>`).join('')}</div></div>
      <label class="check" style="font-weight:600;margin:8px 0"><input type="checkbox" name="email_enabled" ${on('email_enabled') ? 'checked' : ''}> Turn emails on</label>
      <div class="actions"><button class="btn sm coral">Save</button>
        </div>
      <div class="field" style="margin-top:12px"><label>Send a test email to <span class="muted">(tick one or more)</span></label>
        <div class="em-staff">${E.staff.filter(u => u.email).map(u => `<label class="check" style="font-weight:500"><input type="checkbox" data-tto="${esc(u.email)}"> ${esc(u.name)} <span class="chip ${u.role === 'admin' ? 'coral' : u.role === 'manager' ? '' : 'gray'}" style="font-size:.7rem">${u.role === 'admin' ? 'Administrator' : 'Staff'}</span> <span class="small muted">${esc(u.email)}</span></label>`).join('') || '<span class="small muted">No staff or admins with an email yet.</span>'}</div>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><input id="em-to" placeholder="Other emails, separated by commas" style="flex:1;min-width:220px"><button type="button" class="btn sm ghost" id="em-test">Send test email</button></div></div>
      ${E.staff.some(u => !u.email) ? `<p class="small muted">Staff without an email (${E.staff.filter(u => !u.email).map(u => esc(u.name)).join(', ')}) can be added under <a href="#/employees">Staff</a>, then they show here.</p>` : ''}
    </form>
    ${E.waiting ? `<div class="note" style="margin-top:10px">⏳ <b>${E.waiting} email${E.waiting > 1 ? 's are' : ' is'} waiting</b> to send again (your email provider's hourly limit was reached). ${E.waiting > 1 ? 'They go' : 'It goes'} out automatically; nothing to do.</div>` : ''}
    ${E.log.length ? `<details style="margin-top:10px"><summary class="small"><b>Recent emails</b> (${E.log.filter(l => l.status === 'failed').length} failed)</summary>${table([
      { h: 'When', f: l => new Date(l.at).toLocaleString('en-FJ', { timeZone: S.timezone || 'Pacific/Fiji', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) },
      { h: 'To', k: 'to_addr' }, { h: 'Email', k: 'subject' }, { h: 'Status', f: l => l.status === 'sent' ? `<span class="status confirmed">sent</span>${l.error ? `<div class="small muted">${esc(l.error)}</div>` : ''}` : l.status === 'waiting' ? `<span class="status maintenance">waiting</span><div class="small">${esc(l.error)}</div>` : `<span class="status cancelled">failed</span><div class="small">${esc(l.error)}</div>` }], E.log)}</details>` : ''}`;
  const f = $('#em-form', host);
  const body = () => { const v = formData(f); v.email_enabled = f.email_enabled.checked ? '1' : '0';
    const o = {}; $$('[data-sub]', host).filter(x => x.checked).forEach(x => { const [w, k] = x.dataset.sub.split(':'); (o[w] = o[w] || []).push(k); });
    v.email_subs = JSON.stringify(o);  if (!v.smtp_pass) delete v.smtp_pass; return v; };
  $$('[data-rep]', host).forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await api('/api/staff/email', { method: 'PUT', body: body() }); const r = await api('/api/staff/email/report', { body: { kind: b.dataset.rep } }); toast(`✅ Sent to ${r.sent_to.join(', ')}`, 6000); drawEmailSettings(); }
    catch (err) { toast(err.message, 8000); b.disabled = false; }
  });
  f.onsubmit = async e => { e.preventDefault(); try { await api('/api/staff/email', { method: 'PUT', body: body() }); toast('Email settings saved'); drawEmailSettings(); } catch (err) { toast(err.message); } };
  $('#em-test', host).onclick = async () => {
    const to = [...$$('[data-tto]', host).filter(x => x.checked).map(x => x.dataset.tto), ...$('#em-to', host).value.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean)];
    if (!to.length) return toast('Tick who to send the test to (or type an email)');
    const b = $('#em-test', host); b.disabled = true; b.textContent = 'Sending…';
    try { await api('/api/staff/email', { method: 'PUT', body: body() }); const r = await api('/api/staff/email/test', { body: { to } }); toast(`✅ Test email sent to ${r.sent_to.length} ${r.sent_to.length === 1 ? 'person' : 'people'}: ${r.sent_to.join(', ')}`, 6000); drawEmailSettings(); }
    catch (err) { toast(err.message, 8000); b.disabled = false; b.textContent = 'Send test email'; }
  };
}
// ------------------------------------------------------------------ dashboard
const weekHours = () => +S.normal_week_hours || 40;
const monthName = m => new Date(m + '-01T00:00:00').toLocaleDateString('en-FJ', { month: 'long', year: 'numeric' });
const monthShort = m => new Date(m + '-01T00:00:00').toLocaleDateString('en-FJ', { month: 'short', year: 'numeric' });
async function renderDashboard() {
  let pp = null; try { pp = await api('/api/staff/payroll/period'); } catch { }
  const [ps, pe] = pp ? pp.current : [addDays(today(), -6), today()];
  const [clock, shifts] = await Promise.all([CAN.has('timeclock.use') ? api('/api/staff/timeclock').catch(() => null) : null, api(`/api/staff/timesheets?from=${ps}&to=${pe}`)]);
  const per = {}; for (const r of shifts) { const p = per[r.user_id] || (per[r.user_id] = { name: r.name, h: 0, days: new Set() }); p.h += r.clock_out ? r.paid_hours : 0; p.days.add(r.clock_in.slice(0, 10)); }
  const people = Object.values(per).sort((a, b) => a.name.localeCompare(b.name));
  const on = clock ? clock.staff.filter(s => s.on_shift) : [];
  const wk = weekHours(), periodLen = Math.round((Date.parse(pe) - Date.parse(ps)) / 864e5) + 1, target = Math.round(wk * periodLen / 7 * 100) / 100;
  view().innerHTML = `
    <div class="tiles">
      ${clock ? `<div class="tile"><div class="k">On shift now</div><div class="v" style="color:var(--green-700)">${on.length}</div><div class="s">${on.length ? on.map(s => esc(s.name.split(' ')[0])).join(', ') : 'nobody clocked in'}</div></div>` : ''}
      <div class="tile"><div class="k">${canTS() ? 'Paid hours this pay period' : 'My paid hours this pay period'}</div><div class="v">${people.reduce((a, p) => a + p.h, 0).toFixed(2)}</div><div class="s">${fmtDate(ps)} – ${fmtDate(pe)}</div></div>
      ${clock ? `<div class="tile"><div class="k">Staff</div><div class="v">${clock.staff.length}</div><div class="s">on the time clock</div></div>` : ''}
      <div class="tile"><div class="k">Normal week</div><div class="v">${wk}h</div><div class="s">${fmtTime(S.normal_start || '09:00')} – ${fmtTime(S.normal_finish || '17:00')}, ${Math.round(wk / 8)} days</div></div>
    </div>
    <div class="bar-tools">${CAN.has('timeclock.use') ? '<a class="btn sm" href="#/timeclock">⏱ Time clock</a>' : ''}<a class="btn sm ghost" href="#/timesheets">🗓 Enter timesheets</a>${L('payroll') >= 1 ? '<a class="btn sm ghost" href="#/payroll">💵 Payroll</a><a class="btn sm ghost" href="#/import">⬆ Import wage reports</a>' : ''}</div>
    <div class="panel"><h3>Hours this pay period</h3><p class="small muted" style="margin-top:-4px">${fmtDate(ps)} – ${fmtDate(pe)} · ${target}h is a normal ${periodLen === 7 ? 'week' : 'pay period'}</p>
      ${people.length ? `<div class="hours-list">${people.map(p => { const pct = Math.min(100, p.h / target * 100), over = p.h > target + 0.01;
        return `<div class="hours-row"><div class="hr-name"><b>${esc(p.name)}</b><span class="small muted">${p.days.size} day${p.days.size === 1 ? '' : 's'}</span></div>
          <div class="hr-bar"><i style="width:${pct}%;${over ? 'background:var(--gold)' : ''}"></i></div><div class="hr-num"><b>${p.h.toFixed(2)}</b> / ${target}h${over ? `<div class="small" style="color:var(--gold)">+${(p.h - target).toFixed(2)} extra</div>` : ''}</div></div>`; }).join('')}</div>`
        : '<div class="empty">No shifts yet this pay period.</div>'}</div>`;
}

// ------------------------------------------------------------------ pay history (imported wage reports)
let PH = {};
async function renderHistory(f = PH) {
  PH = f;
  const d = await api(`/api/staff/pay-history?year=${f.year || ''}`);
  const emps = [...new Map(d.rows.map(r => [r.user_id, r.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const rows = d.rows.filter(r => !f.user_id || r.user_id == f.user_id);
  const K = ['hours', 'gross', 'fnpf_employee', 'fnpf_employer', 'paye', 'other_deductions', 'net'];
  const sumOf = list => Object.fromEntries(K.map(k => [k, list.reduce((a, r) => a + (+r[k] || 0), 0)]));
  const byPerson = {}; for (const r of rows) ((byPerson[r.user_id] = byPerson[r.user_id] || { name: r.name, months: {} }).months[r.month] = byPerson[r.user_id].months[r.month] || []).push(r);
  const tot = sumOf(rows), m2 = v => money(v, cur());
  view().innerHTML = `
    <div class="bar-tools no-print">
      <select id="ph-year">${(d.years.length ? d.years : [d.year]).map(y => `<option ${y === d.year ? 'selected' : ''}>${y}</option>`).join('')}</select>
      <select id="ph-user"><option value="">All staff</option>${emps.map(([id, n]) => `<option value="${id}" ${f.user_id == id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <a class="btn sm ghost" href="/api/staff/export/pay-history.csv">⬇ CSV</a><button class="btn sm ghost" onclick="print()">🖨 Print</button></div>
    <div class="print-only"><h3>${esc(S.company_name)}: pay history ${esc(d.year)}</h3></div>
    ${rows.length ? `<div class="tiles">
      <div class="tile"><div class="k">Gross pay</div><div class="v">${m2(tot.gross)}</div><div class="s">${new Set(rows.map(r => r.month)).size} months · ${rows.length} weekly pays</div></div>
      <div class="tile"><div class="k">Net paid</div><div class="v">${m2(tot.net)}</div><div class="s">after FNPF, PAYE and deductions</div></div>
      <div class="tile"><div class="k">${esc(PL().fund)}</div><div class="v">${m2(tot.fnpf_employee + tot.fnpf_employer)}</div><div class="s">${m2(tot.fnpf_employee)} staff · ${m2(tot.fnpf_employer)} company</div></div>
      <div class="tile"><div class="k">Hours</div><div class="v">${tot.hours.toLocaleString('en-US', { maximumFractionDigits: 2 })}</div><div class="s">paid hours</div></div></div>
    <p class="small muted">Tap a person to see their months. From the monthly wage reports. The company FNPF (${esc(S.fnpf_employer_rate || 10)}%) wasn't on the sheets, so it's worked out here. These count in each person's year-to-date totals on payslips.</p>
    ${Object.entries(byPerson).map(([uid, p]) => { const all = Object.values(p.months).flat(), t = sumOf(all);
      return `<details class="panel ph-person" ${f.user_id || Object.keys(byPerson).length === 1 ? 'open' : ''}><summary><b>${esc(p.name)}</b><span class="small muted">${m2(t.gross)} gross · ${m2(t.net)} net · ${t.hours.toFixed(2)} hrs</span></summary>${table([
        { h: 'Month', f: x => `<b>${monthShort(x.month)}</b><div class="small muted">${x.weeks.length} week${x.weeks.length === 1 ? '' : 's'}${x.rates.length ? ' · ' + x.rates.map(r => money(r, cur()) + '/hr').join(', ') : ''}</div>` },
        { h: 'Hours', f: x => x.s.hours.toFixed(2), r: 1 }, { h: 'Gross', f: x => m2(x.s.gross), r: 1 }, { h: 'FNPF staff', f: x => m2(x.s.fnpf_employee), r: 1 }, { h: 'FNPF company', f: x => m2(x.s.fnpf_employer), r: 1 },
        { h: PL().tax, f: x => m2(x.s.paye), r: 1 }, { h: 'Deductions', f: x => m2(x.s.other_deductions), r: 1 }, { h: 'Net', f: x => `<b>${m2(x.s.net)}</b>`, r: 1 },
        ...(d.bank && d.bank.length ? [{ h: 'Paid from bank', f: x => { const bk = d.bank.find(z => z.user_id == uid && z.month === x.month); if (!bk) return '<span class="muted">—</span>'; const diff = Math.round((bk.paid - x.s.net) * 100) / 100;
          return `${m2(bk.paid)}${Math.abs(diff) >= 0.01 ? `<div class="small" style="color:var(--red)">${diff > 0 ? '+' : '−'}${m2(Math.abs(diff))} vs net</div>` : '<div class="small" style="color:var(--green-700)">✓ matches</div>'}`; }, r: 1 }] : []),
        { h: '', f: x => `<button class="btn sm ghost" data-wk="${uid}|${x.month}">Weeks</button>${L('payroll') >= 3 ? ` <button class="btn sm ghost" data-rm="${uid}|${x.month}" title="Remove this month">✕</button>` : ''}` }],
        Object.entries(p.months).sort().map(([month, weeks]) => ({ month, weeks, s: sumOf(weeks), rates: [...new Set(weeks.map(w => w.rate).filter(Boolean))] })))}</details>`; }).join('')}`
      : `<div class="empty">No pay history for ${esc(d.year)} yet. ${VIEWS.import.show() ? 'Bring in the monthly wage reports on <a href="#/import">Import wage reports</a>.' : ''}</div>`}`;
  $('#ph-year').onchange = () => renderHistory({ ...PH, year: $('#ph-year').value });
  $('#ph-user').onchange = () => renderHistory({ ...PH, user_id: $('#ph-user').value });
  $$('[data-wk]').forEach(b => b.onclick = () => { const [uid, month] = b.dataset.wk.split('|'); const list = byPerson[uid].months[month];
    openModal(`<h2 style="font-size:1.4rem">${esc(byPerson[uid].name)} — ${monthName(month)}</h2>${table([{ h: 'Week', f: w => `Week ${w.week}${w.comment ? `<div class="small muted">${esc(w.comment)}</div>` : ''}` }, { h: 'Hours', k: 'hours', r: 1 }, { h: 'Rate', f: w => money(w.rate, cur()), r: 1 },
      { h: 'Bonus', f: w => w.bonus ? m2(w.bonus) : NONE, r: 1 }, { h: 'Gross', f: w => m2(w.gross), r: 1 }, { h: PL().fund, f: w => m2(w.fnpf_employee), r: 1 }, { h: PL().tax, f: w => m2(w.paye), r: 1 }, { h: 'Deductions', f: w => w.other_deductions ? m2(w.other_deductions) : '—', r: 1 }, { h: 'Net', f: w => `<b>${m2(w.net)}</b>`, r: 1 }], list)}
      <p class="small muted">From ${esc(list[0].source || 'the wage report')}.</p>`, { wide: true }); });
  $$('[data-rm]').forEach(b => b.onclick = async () => { const [uid, month] = b.dataset.rm.split('|');
    if (!confirm(`Remove ${byPerson[uid].name}'s pay history for ${monthName(month)}? (You can import the file again.)`)) return;
    try { await api(`/api/staff/pay-history?user_id=${uid}&month=${month}`, { method: 'DELETE' }); toast('Removed'); renderHistory(); } catch (e) { toast(e.message); } });
}

// ------------------------------------------------------------------ import the monthly Excel wage reports
const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const guessMonth = name => { const n = name.toLowerCase(), i = MONTH_KEYS.findIndex(k => new RegExp(`(^|[^a-z])${k}`).test(n)); if (i < 0) return ''; return `${(n.match(/20\d\d/) || [today().slice(0, 4)])[0]}-${String(i + 1).padStart(2, '0')}`; };
const fileB64 = file => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error(`Couldn't read ${file.name}`)); r.readAsDataURL(file); });
let IMP = { files: [], preview: null };
async function renderImport() {
  view().innerHTML = `
    <div class="panel"><h3>1. Choose the monthly wage reports</h3>
      <p class="small muted" style="margin-top:-4px">The Excel files with one sheet per person and a row per week (hours, rate, bonus, gross, FNPF, PAYE, other deductions, net). Choose several months at once. Nothing is saved until you press <b>Import</b>.</p>
      <label class="btn sm file-btn">📂 Choose Excel files<input type="file" id="im-files" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" multiple hidden></label>
      <div id="im-list"></div></div>
    <div id="im-preview"></div>`;
  const drawList = () => {
    $('#im-list').innerHTML = IMP.files.length ? `<div class="im-files">${IMP.files.map((f, i) => `<div class="im-file"><span class="im-name">📄 ${esc(f.name)}</span>
      <label class="small">Month<input type="month" data-mo="${i}" value="${esc(f.month)}"></label><button type="button" class="btn sm ghost" data-rmf="${i}" aria-label="Remove">✕</button></div>`).join('')}</div>
      <div class="actions"><button class="btn" id="im-check">Check files</button></div>` : '';
    $$('[data-mo]').forEach(i => i.onchange = () => { IMP.files[i.dataset.mo].month = i.value; });
    $$('[data-rmf]').forEach(b => b.onclick = () => { IMP.files.splice(+b.dataset.rmf, 1); IMP.preview = null; $('#im-preview').innerHTML = ''; drawList(); });
    if ($('#im-check')) $('#im-check').onclick = check;
  };
  $('#im-files').onchange = async e => {
    for (const file of e.target.files) { if (file.size > 3e6) { toast(`${file.name} is too big (over 3 MB)`); continue; } IMP.files.push({ name: file.name, month: guessMonth(file.name), data: await fileB64(file) }); }
    IMP.files.sort((a, b) => (a.month || 'z').localeCompare(b.month || 'z')); e.target.value = ''; IMP.preview = null; $('#im-preview').innerHTML = ''; drawList();
  };
  const check = async () => {
    const b = $('#im-check'); b.disabled = true; b.textContent = 'Checking…';
    try { IMP.preview = await api('/api/staff/import/wages/preview', { body: { files: IMP.files } }); drawPreview(); }
    catch (e) { toast(e.message, 7000); } finally { b.disabled = false; b.textContent = 'Check files'; }
  };
  const drawPreview = () => {
    const P = IMP.preview, m2 = v => money(v, cur());
    const tot = P.people.reduce((a, p) => ({ weeks: a.weeks + p.totals.weeks, gross: a.gross + p.totals.gross, net: a.net + p.totals.net }), { weeks: 0, gross: 0, net: 0 });
    const issues = P.people.reduce((a, p) => a + p.issues.length, 0) + P.problems.filter(x => x.level === 'warn').length;
    $('#im-preview').innerHTML = `
      <div class="tiles">
        <div class="tile"><div class="k">Months</div><div class="v">${P.months.length}</div><div class="s">${P.months.map(m => monthShort(m.month)).join(', ')}</div></div>
        <div class="tile"><div class="k">People</div><div class="v">${P.people.length}</div><div class="s">${tot.weeks} weekly pays</div></div>
        <div class="tile"><div class="k">Gross · net</div><div class="v">${m2(tot.gross)}</div><div class="s">${m2(tot.net)} net paid</div></div>
        <div class="tile"><div class="k">To check</div><div class="v" style="color:${issues ? 'var(--red)' : 'var(--green-700)'}">${issues}</div><div class="s">${issues ? 'things that look wrong on the sheets' : 'all looks right'}</div></div></div>
      ${P.problems.length ? `<div class="panel"><h3>Across the files</h3><ul class="im-issues">${P.problems.map(x => `<li class="${x.level}">${esc(x.text)}</li>`).join('')}</ul></div>` : ''}
      <div class="panel"><h3>2. Check each person</h3><p class="small muted" style="margin-top:-4px">Each sheet name is one person. Choose who it is: a new staff member, someone already on Staff, or the same person as another sheet (e.g. a misspelt name). Figures are taken as they are on the sheets; the sheets' own YTD totals aren't used.</p>
        <div class="im-people">${P.people.map((p, i) => `<div class="im-person" data-key="${esc(p.key)}">
          <div class="im-head"><div><b>${esc(p.sheet)}</b> <span class="small muted">sheet</span><div class="small">${esc(p.name)}${p.rate ? ` · ${money(p.rate, cur())}/hr now` : ''}</div></div>
            <div class="im-sum small"><b>${m2(p.totals.gross)}</b> gross<br>${p.totals.weeks} weeks · ${p.totals.hours.toFixed(2)} hrs</div></div>
          <div class="im-choose">
            <label class="small">This is<select data-act>
              <option value="new" ${p.user_id ? '' : 'selected'}>A new staff member</option>
              ${P.staff.length ? `<option value="existing" ${p.user_id ? 'selected' : ''}>Someone on Staff</option>` : ''}
              ${P.people.length > 1 ? '<option value="same">Same person as another sheet</option>' : ''}
              <option value="skip">Don't import</option></select></label>
            <label class="small" data-for="new">Name<input data-name value="${esc(p.name)}"></label>
            <label class="small hidden" data-for="existing">Staff member<select data-user>${P.staff.map(u => `<option value="${u.id}" ${u.id === p.user_id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
            <label class="small hidden" data-for="same">Same as<select data-same>${P.people.filter(o => o.key !== p.key).map(o => `<option value="${esc(o.key)}">${esc(o.sheet)} (${esc(o.name)})</option>`).join('')}</select></label>
          </div>
          <div class="small muted im-details">FNPF ${esc(p.details.fnpf_no || '—')} · ${esc(p.details.bank_name || 'Bank —')} ${esc(p.details.bank_account || '')}${p.details.bank_account_name ? ` (${esc(p.details.bank_account_name)})` : ''}</div>
          ${p.already.length ? `<div class="small" style="color:var(--gold)">Already imported for ${p.already.map(monthShort).join(', ')}: importing again replaces those weeks.</div>` : ''}
          ${p.issues.length ? `<details class="im-iss"><summary class="small"><b style="color:var(--red)">${p.issues.length} thing${p.issues.length === 1 ? '' : 's'} to check</b></summary><ul class="im-issues">${p.issues.map(t => `<li class="warn">${esc(t)}</li>`).join('')}</ul></details>` : ''}
          <details class="im-iss"><summary class="small">Months</summary>${table([{ h: 'Month', f: m => monthShort(m.month) }, { h: 'Weeks', k: 'weeks', r: 1 }, { h: 'Hours', f: m => m.hours.toFixed(2), r: 1 }, { h: 'Gross', f: m => m2(m.gross), r: 1 }, { h: 'Net', f: m => m2(m.net), r: 1 },
            { h: 'Sheet YTD', f: m => m.sheet_ytd == null ? NONE : Math.abs(m.sheet_ytd - m.gross) > 0.01 ? `<span style="color:var(--red)">${m2(m.sheet_ytd)}</span>` : m2(m.sheet_ytd), r: 1 }], p.months)}</details>
        </div>`).join('')}</div>
        <div class="actions"><button class="btn coral" id="im-go">Import</button><span class="small muted" style="align-self:center">New staff get a login username and a time-clock PIN. Set their password under Staff before they log in.</span></div></div>`;
    $$('.im-person').forEach(el => { const sel = $('[data-act]', el), sync = () => $$('[data-for]', el).forEach(x => x.classList.toggle('hidden', x.dataset.for !== sel.value)); sel.onchange = sync; sync(); });
    $('#im-go').onclick = async () => {
      const people = {};
      for (const el of $$('.im-person')) { const a = $('[data-act]', el).value; people[el.dataset.key] = { action: a, name: $('[data-name]', el).value, user_id: $('[data-user]', el) && $('[data-user]', el).value, same_as: $('[data-same]', el) && $('[data-same]', el).value }; }
      const same = Object.entries(people).filter(([, c]) => c.action === 'same');
      if (same.some(([k, c]) => !people[c.same_as] || ['same', 'skip'].includes(people[c.same_as].action))) return toast('"Same as" must point at a sheet that is being imported as a person (new or on Staff).', 6000);
      if (!confirm(`Import ${P.months.length} month${P.months.length === 1 ? '' : 's'} of wages for ${Object.values(people).filter(c => !['skip', 'same'].includes(c.action)).length} people?`)) return;
      const b = $('#im-go'); b.disabled = true; b.textContent = 'Importing…';
      try { const r = await api('/api/staff/import/wages', { body: { files: IMP.files, people } }); toast(`✓ Imported ${r.rows} weekly pays${r.replaced ? ` (${r.replaced} replaced)` : ''}${r.created ? ` · ${r.created} new staff` : ''}`, 6000); IMP = { files: [], preview: null }; location.hash = '#/history'; }
      catch (e) { toast(e.message, 7000); b.disabled = false; b.textContent = 'Import'; }
    };
  };
  drawList(); if (IMP.preview) drawPreview();
}

// ------------------------------------------------------------------ settings & privileges
async function renderSettings() {
  S = await api('/api/staff/settings');
  const me = await api('/api/auth/me'); LABELS = me.permission_labels;
  const perms = JSON.parse(S.booking_permissions || '{}');
  const ro = L('setup') < 2;
  const sect = (id, title, desc, body) => `<form class="panel" id="${id}"><h3>${title}</h3>${desc ? `<p class="small muted" style="margin-top:-4px">${desc}</p>` : ''}${body}${ro ? '' : '<div class="actions"><button class="btn sm">Save</button></div>'}</form>`;
  const dis = defs => ro ? defs.map(d => ({ ...d, dis: true })) : defs;
  view().innerHTML = `${ro ? '<div class="note">You can view these settings. Changing them needs Add & edit access to Setup.</div>' : ''}
    ${sect('s-co', 'Business details &amp; branding', `Your logo and details on payslips, timesheets and emails.${BR && BR.from_central ? ' <b>Riyeser Central</b> has your business details: they are used where Central has them (change them in Central), and these fill any gaps.' : ''}`,
      `<div class="lh-logo" id="s-logo"></div>` + fieldsHTML(dis([{ n: 'company_name', l: 'Business name (trading name)' }, { n: 'company_legal_name', l: 'Legal name (optional)' }, { n: 'company_tax_number', l: `${(BR && BR.tax_label) || 'Tax number'}` }, { n: 'company_tax_label', l: 'Tax number label', ph: (BR && BR.tax_label) || 'Tax number', help: 'e.g. TIN, ABN, IRD number, VAT no. Leave empty for your country\'s usual label.' }, { n: 'phone', l: 'Phone' }, { n: 'company_website', l: 'Website' }, { n: 'address', l: 'Address', full: 1 }, { n: 'email', l: 'Email (replies to payslip emails go here)', full: 1 }]), S))}
    ${sect('s-week', 'Normal working week', 'Everyone works a normal week of these hours. Hours over it are shown as extra on the Dashboard; Bulk Entry starts with the normal day\'s times.',
      fieldsHTML(dis([{ n: 'normal_week_hours', l: 'Normal week (hours)', t: 'number', step: '0.5', min: 1 }, { n: 'normal_start', l: 'Normal day starts', t: 'time' }, { n: 'normal_finish', l: 'Normal day finishes', t: 'time' }]), S))}
    ${(() => { const [fm, fd] = (S.financial_year_start || '01-01').split('-').map(Number), MO = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      return sect('s-fy', 'Financial year', "The day the company's financial year starts. The lists' <b>Year</b> filter offers financial years (e.g. FY 2025–26) and calendar years. " + ({ FJ: "Fiji's tax year (PAYE, FNPF) is the calendar year: leave this at 1 January unless your accounts use another year.", AU: "Australia's tax year starts on 1 July.", NZ: "New Zealand's tax year starts on 1 April." })[PL().country],
        `<div class="grid2"><div class="field"><label>Starts on (day)</label><select name="fy_day" ${ro ? 'disabled' : ''}>${Array.from({ length: 31 }, (_, i) => `<option ${i + 1 === fd ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></div>
          <div class="field"><label>Month</label><select name="fy_month" ${ro ? 'disabled' : ''}>${MO.map((m, i) => `<option value="${i + 1}" ${i + 1 === fm ? 'selected' : ''}>${m}</option>`).join('')}</select></div></div>`); })()}
    ${sect('s-pay', esc(PL().tax_long), `Annual brackets (from, to, rate %). <b>Check against ${esc(PL().tax_authority)}'s current tables.</b>${PL().country !== 'FJ' ? ` <b>Not used while the payroll country is ${esc(PL().country_name)}:</b> ${esc(PL().tax_long)} follows ${esc(PL().tax_authority)}'s official formulas and each person's tax details on their Staff record.` : ''} The payroll country, ${esc(PL().fund)} %, unpaid breaks and pay periods are under <a href="#/payroll">Payroll → Payroll rules</a>.`,
      fieldsHTML(dis([{ n: 'paye_brackets', l: `${PL().tax_long} annual brackets`, t: 'textarea', full: 1, rows: 6 }]), { paye_brackets: JSON.stringify(JSON.parse(S.paye_brackets || '[]'), null, 1) }))}
    <div class="panel"><h3>Access by area</h3><p class="small muted" style="margin-top:-4px">Each person has a level for each area: <b>Hidden</b>, <b>View</b>, <b>Add & edit</b> (no deleting) or <b>Full</b>. Administrators always have Full. ${isAdmin() ? 'Set it under <a href="#/employees">Staff</a> → ⋯ → Access….' : 'Only an administrator can change it.'} The server checks every request.</p>
      <div class="scroll"><table class="t"><thead><tr><th>Preset</th>${Object.values(AREAS).map(a => `<th>${esc(a)}</th>`).join('')}</tr></thead><tbody>
      ${Object.values(PRESETS).map(p => `<tr><td data-l="Preset"><b>${esc(p.label)}</b>${p.team ? '<div class="small muted">own team only</div>' : ''}</td>${Object.keys(AREAS).map(a => `<td data-l="${esc(AREAS[a])}">${esc(LEVELS[p.perms[a] || 0])}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div><p class="small muted">Your access: <b>${esc(accessName({ ...ME, access: ME.perms }))}</b>${ME.team_only ? ' (your team only)' : ''}.</p></div>
    ${sect('s-perms', 'Time clock', 'Who can open the shared office time clock.',
      `<div class="scroll"><table class="t perm-table"><thead><tr><th>Action</th><th>Everyone</th><th>Managers</th><th>Administrators only</th></tr></thead><tbody>
      ${Object.entries(LABELS).map(([a, l]) => `<tr><td data-l="Action">${esc(l)}</td>${['staff', 'manager', 'admin'].map(r => `<td data-l="${roleName(r)}"><input type="radio" name="${a}" value="${r}" ${(perms[a] || 'admin') === r ? 'checked' : ''} ${ro ? 'disabled' : ''} aria-label="${roleName(r)}"></td>`).join('')}</tr>`).join('')}
      </tbody></table></div>`)}
    ${L('setup') >= 2 ? '<div class="panel" id="s-backup"></div><div class="panel" id="s-email"></div>' : ''}
    ${isAdmin() ? '<div class="panel" id="s-archives"></div><div class="panel danger-zone" id="s-again"></div>' : ''}`;
  if (L('setup') >= 2) drawBackups();
  if (isAdmin()) drawStartAgain();
  drawLogo(ro);
  if (ro) return;
  const save = async body => { try { S = await api('/api/staff/settings', { method: 'PUT', body }); toast('Settings saved'); await refreshMe(); } catch (e) { toast(e.message); } };
  $('#s-perms').onsubmit = e => { e.preventDefault(); save({ booking_permissions: JSON.stringify(Object.fromEntries(Object.keys(LABELS).map(a => [a, (formData(e.target)[a]) || 'admin']))) }); };
  ['#s-co', '#s-week', '#s-pay'].forEach(id => $(id).onsubmit = e => { e.preventDefault(); save(formData(e.target)); });
  $('#s-fy').onsubmit = e => { e.preventDefault(); const v = formData(e.target); save({ financial_year_start: `${String(v.fy_month).padStart(2, '0')}-${String(v.fy_day).padStart(2, '0')}` }); };
  drawEmailSettings();
}

// Settings: the logo (PNG or JPG, up to 2 MB; empty margins trimmed; kept in Payroll's database, so it's in backups)
async function drawLogo(ro) {
  const host = $('#s-logo'); if (!host) return;
  BR = await api('/api/staff/brand').catch(() => BR);
  const lg = BR && BR.logo;
  host.innerHTML = `<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-bottom:12px"><div style="width:220px;height:90px;border:1px dashed #cbd5e1;border-radius:8px;display:flex;align-items:center;justify-content:center;padding:8px;background:#fff">${lg ? `<img src="${lg.uri}" alt="Your logo" style="max-width:100%;max-height:100%;object-fit:contain">` : '<span class="small muted">No logo yet</span>'}</div>
    <div style="min-width:0;flex:1 1 240px">${BR && BR.logo_from_central ? '<p class="small" style="margin:0 0 6px">This is the logo from <b>Riyeser Central</b>. Change it in Central.</p>' : ro ? '' : `<label class="small"><b>${lg ? 'Replace the logo' : 'Add your logo'}</b><br><input type="file" id="s-logo-file" accept=".png,.jpg,.jpeg,image/png,image/jpeg"></label>
    <p class="small muted" style="margin:4px 0 0">A PNG or JPG, up to 2 MB. Empty margins are trimmed and it's never stretched.</p>${BR.own_logo ? '<button type="button" class="btn sm ghost danger" id="s-logo-rm" style="margin-top:6px">Remove logo</button>' : ''}`}</div></div>`;
  const f = $('#s-logo-file', host);
  if (f) f.onchange = () => { const file = f.files[0]; if (!file) return; if (file.size > 2 * 1024 * 1024) return toast('That picture is over 2 MB. Choose a smaller one.', 6000);
    const rd = new FileReader(); rd.onload = async () => { try { await api('/api/staff/brand/logo', { method: 'PUT', body: { data: rd.result } }); toast('Logo saved'); drawLogo(ro); } catch (e) { toast(e.message, 7000); } }; rd.readAsDataURL(file); };
  const rm = $('#s-logo-rm', host);
  if (rm) rm.onclick = async () => { if (!confirm('Remove the logo from payslips and emails?')) return; await api('/api/staff/brand/logo', { method: 'DELETE' }); toast('Logo removed'); drawLogo(ro); };
}

async function renderAccount() {
  view().innerHTML = `<form class="panel" style="max-width:480px" id="pw"><h3>Change password</h3><div class="err"></div>
    ${fieldsHTML([{ n: 'current', l: 'Current password', t: 'password', req: 1, full: 1 }, { n: 'password', l: 'New password (min 8)', t: 'password', req: 1, full: 1 }])}
    <button class="btn">Update password</button></form>
    <div class="panel" style="max-width:480px"><h3>My time-clock PIN</h3><p>Use this on the office PC's <b>Time clock</b> to clock in and out: <code style="font-size:1.3rem;letter-spacing:.2em">${esc(ME.clock_pin || '—')}</code></p><p class="small muted">Keep it to yourself. An Admin can change it under Staff.</p></div>
    <div class="panel" style="max-width:480px"><h3>My access</h3><p><b>${esc(accessName({ ...ME, access: ME.perms }))}</b>${ME.team_only ? ' (your team only)' : ''}</p><ul class="small">${Object.entries(AREAS).map(([a, l]) => `<li>${esc(l)}: <b>${esc(LEVELS[L(a)])}</b></li>`).join('')}${[...CAN].map(a => `<li>${esc(LABELS[a] || a)}</li>`).join('')}</ul></div>`;
  $('#pw').onsubmit = async e => { e.preventDefault(); try { await api('/api/auth/password', { body: formData(e.target) }); e.target.reset(); toast('Password updated'); } catch (err) { $('.err', e.target).innerHTML = `<div class="error">${esc(err.message)}</div>`; } };
}

// ------------------------------------------------------------------ boot / auth / live
async function refreshMe() {
  const me = await api('/api/auth/me');
  ME = me.user; S = me.settings;
  if (ME) BR = await api('/api/staff/brand').catch(() => null); ON_SHIFT = me.on_shift; CAN = new Set(me.can); LABELS = me.permission_labels; AREAS = me.areas || {}; LEVELS = me.levels || []; PRESETS = me.presets || {}; window.__loggedIn = !!ME;
  $('#me').innerHTML = `Signed in as <b>${esc(ME.name)}</b><br>${esc([ME.position, accessName({ ...ME, access: ME.perms })].filter(Boolean).join(' · '))}`;
  $('#crumb-biz').textContent = (BR && BR.name) || S.company_name || 'Riyeser';
  $('#avatar').textContent = initials(ME.name || '?');
  // the big button: enter hours (Bulk Entry for people who enter everyone's hours; otherwise their own shift)
  $('#new-btn').onclick = e => { e.preventDefault(); window.__openBulk = canTS(); if (location.hash === '#/timesheets') go(); else location.hash = '#/timesheets'; };
  $('#clock-btn').textContent = ON_SHIFT ? `Clock out (since ${fmtTime(ON_SHIFT.clock_in.slice(11))})` : 'Clock in';
  renderMenu();
}
async function boot() {
  try { await refreshMe(); } catch {
    let su = {}; try { su = await api('/api/public/setup'); } catch { }
    if (su.setup_needed && su.country && $('#setup-country')) $('#setup-country').value = su.country;
    $(su.setup_needed ? '#setup' : '#login').classList.remove('hidden'); $('#app').classList.add('hidden'); return;
  }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  connectLive(onLive, ok => $('#live').classList.toggle('off', !ok));
  if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(l => l.forEach(r => r.unregister())).catch(() => {});
  go();
  watchForUpdates();
}
// After an update goes live, reload so staff always have the newest screens: straight away if nothing is
// half-done (no window open, no sale in progress), otherwise show a 'tap to refresh' bar.
async function watchForUpdates() {
  let mine = null;
  try { mine = (await api('/api/version')).v; } catch { return; }
  const check = async () => {
    let v; try { v = (await api('/api/version')).v; } catch { return; }
    if (!v || v === mine) return;
    const busy = document.querySelector('.modal-bg') || document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (!busy) return location.reload();
    if (!document.getElementById('update-bar')) document.body.insertAdjacentHTML('beforeend', '<button id="update-bar" class="update-bar" onclick="location.reload()">⟳ New update: tap to refresh</button>');
  };
  setInterval(check, 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}
function onLive(msg) {
  if (msg.type === 'shift' && VIEW === 'dashboard') renderDashboard();
  if (msg.type === 'shift' && VIEW === 'timeclock' && !document.querySelector('.pinpad')) renderTimeclock();
  if (msg.type === 'roster' && VIEW === 'roster' && !document.querySelector('.modal-bg')) renderRoster();
}
// Signing in with a Riyeser account can need one more step: the two-step code, or which business (account.js on the server)
async function accountSteps(r, showErr) {
  const signedIn = () => { location.hash = '#/dashboard'; location.reload(); };
  if (!r || r.ok) return signedIn();
  const m = openModal('<div id="acct"></div>'), box = $('#acct', m.el);
  const submit = async (url, body, f) => {
    for (const b of $$('button', f)) b.disabled = true;
    try { const x = await api(url, { body }); m.close(); return accountSteps(x, showErr); }
    catch (x) { $('.err', f).innerHTML = `<div class="error">${esc(x.message)}</div>`; for (const b of $$('button', f)) b.disabled = false; }
  };
  if (r.needs_code) {
    box.innerHTML = `<h3>Two-step sign-in</h3><p class="small muted">Type the 6-digit code from your authenticator app.</p><form id="acct-f"><div class="err"></div>
      <div class="field"><label>Code</label><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></div>
      <div class="actions"><button class="btn">Continue</button></div></form>`;
    $('#acct-f', box).onsubmit = ev => { ev.preventDefault(); submit('/api/auth/account/code', { ticket: r.ticket, code: ev.target.code.value }, ev.target); };
  } else if (r.choose) {
    box.innerHTML = `<h3>Which business?</h3><p class="small muted">Your Riyeser account is in more than one business. Choose the one this PC's Payroll is for.</p><form id="acct-f"><div class="err"></div>
      <div class="field"><select name="workspace_id" required>${r.choose.map(w => `<option value="${esc(w.workspace_id)}">${esc(w.name)}${w.role === 'owner' ? ' (owner)' : ''}</option>`).join('')}</select></div>
      <div class="actions"><button class="btn">Continue</button></div></form>`;
    $('#acct-f', box).onsubmit = ev => { ev.preventDefault(); submit('/api/auth/account/choose', { ticket: r.ticket, workspace_id: ev.target.workspace_id.value }, ev.target); };
  }
}
$('#login-form').onsubmit = async e => {
  e.preventDefault();
  try { await accountSteps(await api('/api/auth/login', { body: formData(e.target) })); }
  catch (err) { $('#login-err').innerHTML = `<div class="error">${esc(err.message)}</div>`; }
};
// "Forgot password?" (forgot.js on the server): an emailed code, or the business owner's Riyeser account. In-page only.
$('#forgot-link').onclick = async e => {
  e.preventDefault();
  let o = { email: false, owner_linked: false };
  try { o = await api('/api/auth/forgot'); } catch { }
  const m = openModal('<div id="fp"></div>'), box = $('#fp', m.el);
  const err = (form, x) => { $('.err', form).innerHTML = `<div class="error">${esc(x.message)}</div>`; };
  const busy = (form, on) => { for (const b of $$('button', form)) b.disabled = on; };
  const pwFields = `<div class="field"><label>New password (at least 8 characters)</label><input name="password" type="password" autocomplete="new-password" required minlength="8"></div>
    <div class="field"><label>New password again</label><input name="password2" type="password" autocomplete="new-password" required minlength="8"></div>`;
  const done = (msg, username) => {
    box.innerHTML = `<h3>Password changed</h3><div class="success">${esc(msg)}</div><div class="actions" style="margin-top:14px"><button class="btn" id="fp-ok">Back to sign in</button></div>`;
    $('#fp-ok', box).onclick = () => { m.close(); const f = $('#login-form'); f.username.value = username || ''; f.password.value = ''; $('#login-err').innerHTML = ''; f.password.focus(); };
  };
  const start = () => {
    box.innerHTML = `<h3>Forgot your password?</h3>
      ${o.email ? `<p class="small muted">Staff with an email address in Payroll can get a reset code by email.</p><button class="btn" id="fp-email" style="width:100%">Email me a reset code</button>` : '<p class="small muted">Email isn\'t set up in Payroll, so reset codes can\'t be emailed.</p>'}
      <button class="btn ghost" id="fp-owner" style="width:100%;margin-top:10px">I'm the business owner: reset with my Riyeser account</button>
      <p class="small muted" style="margin-top:14px">Not the owner? Ask your Super admin to set a new password for you (Staff → your name → Reset password).</p>`;
    if ($('#fp-email', box)) $('#fp-email', box).onclick = emailStep;
    $('#fp-owner', box).onclick = ownerStep;
  };
  // ---- 1. an emailed code
  const emailStep = () => {
    box.innerHTML = `<h3>Email me a reset code</h3><form id="fp-f"><div class="err"></div>
      <div class="field"><label>Your username or email address</label><input name="who" autocomplete="username" autocapitalize="none" required value="${esc($('#login-form').username.value)}"></div>
      <div class="actions"><button class="btn">Send the code</button><button type="button" class="btn ghost" id="fp-back">Back</button></div></form>`;
    $('#fp-back', box).onclick = start;
    $('#fp-f', box).onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target, who = f.who.value.trim(); busy(f, true);
      try { const r = await api('/api/auth/forgot/email', { body: { who } }); codeStep(who, r.message); } catch (x) { err(f, x); busy(f, false); }
    };
  };
  const codeStep = (who, msg) => {
    box.innerHTML = `<h3>Type the code and a new password</h3><div class="success" style="margin-bottom:12px">${esc(msg)}</div><form id="fp-f"><div class="err"></div>
      <div class="field"><label>6-digit code from the email</label><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></div>${pwFields}
      <div class="actions"><button class="btn">Change my password</button><button type="button" class="btn ghost" id="fp-again">Send a new code</button></div></form>`;
    $('#fp-again', box).onclick = emailStep;
    $('#fp-f', box).onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target; busy(f, true);
      try { const r = await api('/api/auth/forgot/email/reset', { body: { who, ...formData(f) } }); done(r.message, r.username); } catch (x) { err(f, x); busy(f, false); }
    };
  };
  // ---- 2. the business owner's Riyeser account
  const ownerStep = () => {
    if (!o.owner_linked) {
      box.innerHTML = `<h3>Reset with your Riyeser account</h3><div class="error">${esc(o.not_linked || 'Sign in to Riyeser Central on this PC first, then try again.')}</div>
        <p class="small muted">Riyeser Central links this PC to your business. Open Riyeser Central, sign in with your Riyeser account, then come back here and choose "Forgot password?" again.</p>
        <div class="actions"><button class="btn ghost" id="fp-back">Back</button></div>`;
      $('#fp-back', box).onclick = start; return;
    }
    box.innerHTML = `<h3>Reset with your Riyeser account</h3>
      <p class="small muted">Sign in with the Riyeser account you use for Riyeser Central. Payroll checks with Riyeser that you're the owner of <b>${esc(o.business || 'this business')}</b>. Your Riyeser password is only sent to Riyeser, and isn't kept.</p>
      <form id="fp-f"><div class="err"></div>
      <div class="field"><label>Riyeser account email</label><input name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label>Riyeser account password</label><input name="password" type="password" autocomplete="current-password" required></div>
      <div class="actions"><button class="btn">Continue</button><button type="button" class="btn ghost" id="fp-back">Back</button></div></form>`;
    $('#fp-back', box).onclick = start;
    $('#fp-f', box).onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target; busy(f, true);
      try { const r = await api('/api/auth/forgot/owner/start', { body: formData(f) }); if (r.needs_code) mfaStep(r.ticket); else pickStep(r); } catch (x) { err(f, x); busy(f, false); }
    };
  };
  const mfaStep = ticket => {
    box.innerHTML = `<h3>Two-step sign-in</h3><p class="small muted">Type the 6-digit code from your authenticator app.</p><form id="fp-f"><div class="err"></div>
      <div class="field"><label>Code</label><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></div>
      <div class="actions"><button class="btn">Continue</button><button type="button" class="btn ghost" id="fp-back">Start again</button></div></form>`;
    $('#fp-back', box).onclick = ownerStep;
    $('#fp-f', box).onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target; busy(f, true);
      try { pickStep(await api('/api/auth/forgot/owner/code', { body: { ticket, code: f.code.value } })); } catch (x) { err(f, x); busy(f, false); }
    };
  };
  const pickStep = r => {
    box.innerHTML = `<h3>Set a new Super admin password</h3><div class="success" style="margin-bottom:12px">You're confirmed as the owner of ${esc(r.business || 'this business')}.</div>
      <form id="fp-f"><div class="err"></div>
      <div class="field"><label>Which login?</label><select name="user_id" required>${r.admins.map(a => `<option value="${a.id}">${esc(a.name)} (${esc(a.username)})${a.main ? ', the main login' : ''}</option>`).join('')}</select></div>${pwFields}
      <p class="small muted">Anyone signed in with this login on another screen is signed out. The audit trail records the change.</p>
      <div class="actions"><button class="btn">Set the new password</button></div></form>`;
    $('#fp-f', box).onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target; busy(f, true);
      try { const x = await api('/api/auth/forgot/owner/reset', { body: { ticket: r.ticket, ...formData(f) } }); done(x.message, x.username); } catch (x) { err(f, x); busy(f, false); }
    };
  };
  start();
};
// OWNER-RESTORE: a new PC or a reinstall starts with no records: bring them back from a backup instead of starting fresh
if (window.riyser && window.riyser.restore && $('#setup-restore')) { $('#setup-restore').hidden = false; $('#setup-restore button').onclick = () => window.riyser.restore(); }
$('#setup-form').onsubmit = async e => {
  e.preventDefault();
  const v = formData(e.target);
  try { const r = await api('/api/public/setup', { body: v }); await api('/api/auth/login', { body: { username: r.username, password: v.password, remember: true } }); location.hash = '#/dashboard'; location.reload(); }
  catch (err) { $('#setup-err').innerHTML = `<div class="error">${esc(err.message)}</div>`; }
};
// first run: sign in with a Riyeser account instead of making a login (the country chosen above still counts)
$('#setup-acct').onclick = async () => {
  const f = $('#setup-form'), errBox = $('#setup-acct-err');
  const body = { email: $('#setup-acct-email').value.trim(), password: $('#setup-acct-pw').value, country: f.country.value, remember: true };
  try { await accountSteps(await api('/api/auth/account', { body })); }
  catch (err) { errBox.innerHTML = `<div class="error">${esc(err.message)}</div>`; }
};
$('#logout').onclick = async e => { e.preventDefault(); await api('/api/auth/logout', { body: {} }); location.reload(); };
$('#clock-btn').onclick = async () => { let r; try { r = await api('/api/staff/clock', { body: {} }).catch(e => { if (e.data && e.data.long_shift && confirm(e.message)) return api('/api/staff/clock', { body: { confirm_long: true } }); throw e; }); } catch (e) { return toast(e.message, 5000); } toast(r.cancelled ? 'Clock-in cancelled (tapped twice). You are not on shift.' : r.on_shift ? 'Clocked in — have a good shift!' : 'Clocked out. Vinaka!'); await refreshMe(); if (VIEW === 'dashboard' || VIEW === 'timesheets') go(); };
boot();

// ------------------------------------------------------------------ bank statements: wage payments that left the bank
let BK = { files: [], texts: [], text: '', year: '', found: null };
async function renderBank() {
  const d = await api(`/api/staff/bank/payments?year=${BK.view_year || ''}`);
  const m2 = v => money(v, cur());
  const byMonth = {}; for (const r of d.rows) ((byMonth[r.date.slice(0, 7)] = byMonth[r.date.slice(0, 7)] || []).push(r));
  view().innerHTML = `
    <div class="panel"><h3>1. Add a bank statement</h3>
      <p class="small muted" style="margin-top:-4px">Finds the wage payments, e.g. <b>Tomasi Pay 230.00</b> or <b>(company name) pay Seru</b>, and matches each to the staff member. Choose the statement's <b>PDF</b> (even a scanned or printed one), or the <b>CSV or Excel download</b> from internet banking, or paste the lines below. PDFs are read on this computer.</p>
      <div class="bk-grid">
        <label class="btn sm file-btn">📂 Choose statement (PDF, CSV, Excel)<input type="file" id="bk-files" accept=".pdf,.csv,.xlsx,.txt,application/pdf,text/csv" multiple hidden></label>
        <label class="ts-box" title="Used only if the statement doesn't show its own dates"><span>Year, if not on the statement</span><input type="number" id="bk-year" min="2015" max="2100" value="${esc(BK.year || today().slice(0, 4))}"></label>
      </div>
      <div id="bk-list" class="small"></div>
      <div class="field"><label>Or paste statement lines</label><textarea id="bk-text" rows="5" placeholder="07 Nov  Tomasi Pay  230.00  33,583.33&#10;07 Nov  Seru Pay  260.00  33,323.33">${esc(BK.text)}</textarea></div>
      <div class="actions"><button class="btn" id="bk-find">Find wage payments</button></div></div>
    <div id="bk-found"></div>
    <div class="panel" style="padding:0"><div class="bar-tools" style="padding:14px 16px 0"><h3 style="margin:0" class="grow">Saved wage payments</h3><select id="bk-vy">${(d.years.length ? d.years : [d.year]).map(y => `<option ${y === d.year ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
      ${Object.keys(byMonth).length ? Object.entries(byMonth).sort().reverse().map(([mo, rows]) => `<details class="ph-person bk-month"><summary><b>${monthName(mo)}</b><span class="small muted">${rows.length} payments · ${m2(rows.reduce((a, r) => a + r.amount, 0))}</span></summary>
        ${table([{ h: 'Date', f: r => fmtDate(r.date) }, { h: 'Staff', f: r => `<b>${esc(r.name)}</b>` }, { h: 'On the statement', k: 'description' }, { h: 'Amount', f: r => m2(r.amount), r: 1 },
          ...(L('payroll') >= 3 ? [{ h: '', f: r => `<button class="btn sm ghost" data-bdel="${r.id}" aria-label="Remove">✕</button>` }] : [])], rows)}</details>`).join('')
        : '<div class="empty" style="margin:16px">No bank payments saved for this year yet.</div>'}</div>`;
  $('#bk-vy').onchange = () => { BK.view_year = $('#bk-vy').value; renderBank(); };
  $$('[data-bdel]').forEach(b => b.onclick = async () => { if (!confirm('Remove this payment?')) return; await api(`/api/staff/bank/payments/${b.dataset.bdel}`, { method: 'DELETE' }); renderBank(); });
  const drawList = (busy = '') => { $('#bk-list').innerHTML = [...BK.texts.map(t => `📄 ${esc(t.source)} <span class="muted">· read${t.ocr ? ' (picture PDF, read with text recognition)' : ''}</span>`), ...BK.files.map(f => `📄 ${esc(f.name)}`), busy ? `<b>${esc(busy)}</b>` : ''].filter(Boolean).join('<br>'); };
  drawList();
  $('#bk-files').onchange = async e => {
    const list = [...e.target.files]; e.target.value = '';
    const fb = $('#bk-find'); fb.disabled = true;
    try {
      for (const file of list) {
        if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
          const r = await readPdfStatement(file, msg => drawList(`${file.name}: ${msg}`));
          BK.texts.push({ source: file.name, text: r.text, ocr: r.ocr });
        } else BK.files.push({ name: file.name, data: await fileB64(file) });
        drawList();
      }
    } catch (err) { drawList(); toast(`Couldn't read that file: ${err.message}`, 8000); }
    fb.disabled = false;
  };
  $('#bk-find').onclick = async () => {
    BK.text = $('#bk-text').value; BK.year = $('#bk-year').value;
    const b = $('#bk-find'); b.disabled = true; b.textContent = 'Looking…';
    try { BK.found = await api('/api/staff/bank/preview', { body: { files: BK.files, texts: BK.texts.map(t => ({ source: t.source, text: t.text })), text: BK.text, year: BK.year } }); drawFound(); }
    catch (e) { toast(e.message, 8000); } finally { b.disabled = false; b.textContent = 'Find wage payments'; }
  };
  const drawFound = () => {
    const F = BK.found, L = F.lines;
    const opts = id => `<option value="">Not wages</option>${F.staff.map(u => `<option value="${u.id}" ${u.id === id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}`;
    $('#bk-found').innerHTML = `<div class="panel"><h3>2. Check the wage payments</h3>
      ${F.check ? (F.check.ok === F.check.checked ? `<div class="note in-effect">✓ All ${F.check.checked} lines agree with the statement's running balance, so the amounts were read correctly.</div>`
        : `<div class="note" style="border-color:var(--red)">⚠ ${F.check.checked - F.check.ok} of ${F.check.checked} lines don't agree with the running balance. Check these against the statement: ${F.check.wrong.slice(0, 6).map(esc).join(' · ')}</div>`) : ''}
      <p class="small muted" style="margin-top:-4px">${F.scanned} lines read, ${L.length} look like wages. Choose who each one is for, or "Not wages". A different spelling you choose for someone (e.g. a misspelt first name) is remembered for next time.</p>
      ${L.length ? `<div class="bk-lines">${L.map((l, i) => `<div class="bk-line ${l.already ? 'done' : ''}">
        <div class="bk-what"><b>${esc(l.description)}</b><span class="small muted">${fmtDate(l.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}${l.already ? ' · already saved' : ''}${l.near ? ' · <span style="color:var(--gold)">near spelling</span>' : ''}</span></div>
        <div class="bk-amt"><b>${money(l.amount, cur())}</b></div>
        <label class="bk-who"><span class="small">Staff</span><select data-bi="${i}">${opts(l.user_id)}</select></label></div>`).join('')}</div>
        <p class="small"><b id="bk-total"></b></p>
        <div class="actions"><button class="btn coral" id="bk-save">Save wage payments</button></div>` : '<div class="empty">No wage payments found. Lines need a staff name or the word "pay".</div>'}</div>`;
    const total = () => { const sel = $$('[data-bi]').filter(s => s.value); $('#bk-total').textContent = `${sel.length} payment${sel.length === 1 ? '' : 's'} to save · ${money(sel.reduce((a, s) => a + L[s.dataset.bi].amount, 0), cur())}`; };
    $$('[data-bi]').forEach(s => s.onchange = total); if (L.length) total();
    if ($('#bk-save')) $('#bk-save').onclick = async () => {
      const lines = $$('[data-bi]').map(s => { const l = L[s.dataset.bi]; return { ...l, user_id: s.value ? +s.value : null, remember: !!s.value && (+s.value !== l.user_id || l.near) }; }).filter(l => l.user_id);
      if (!lines.length) return toast('Choose the staff member for at least one payment');
      try { const r = await api('/api/staff/bank/save', { body: { lines } }); toast(`✓ Saved ${r.saved} wage payment${r.saved === 1 ? '' : 's'}${r.learned ? ` · learned ${r.learned} new spelling${r.learned === 1 ? '' : 's'}` : ''}`, 6000); BK = { files: [], texts: [], text: '', year: BK.year, found: null }; renderBank(); }
      catch (e) { toast(e.message, 7000); }
    };
  };
  if (BK.found) drawFound();
}

// ------------------------------------------------------------------ backups (desktop program)
async function drawBackups() {
  const host = $('#s-backup'); if (!host) return;
  const B = await api('/api/staff/backups');
  if (!B.desktop) { host.remove(); return; }
  const canRestore = !!(window.riyser && window.riyser.restore);
  host.innerHTML = `<h3>💾 Backups</h3>
    <p class="small muted" style="margin-top:-4px">Your records are kept on this computer. A backup copy is made automatically once a day (the last ${B.keep} are kept). Copy the backups folder to a USB stick or cloud drive now and then, in case this computer is lost or breaks.</p>
    <p class="small">Backups folder: <code style="overflow-wrap:anywhere">${esc(B.folder)}</code><br>Last backup: <b>${B.last ? new Date(B.last).toLocaleString('en-FJ', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'not yet'}</b></p>
    <div class="actions"><button class="btn sm" id="bk-now">Back up now</button>${canRestore ? '<button class="btn sm ghost" id="bk-restore">Restore from a backup…</button>' : ''}</div>
    ${B.backups.length ? `<details><summary class="small">${B.backups.length} backup${B.backups.length === 1 ? '' : 's'}</summary>${table([{ h: 'File', k: 'file' }, { h: 'Made', f: b => new Date(b.at).toLocaleString('en-FJ', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) }, { h: 'Size', f: b => (b.size / 1024).toFixed(0) + ' KB', r: 1 },
      ...(canRestore ? [{ h: '', f: b => `<button class="btn sm ghost" data-restore="${esc(b.file)}">Restore</button>` }] : [])], B.backups)}</details>` : ''}
    <p class="small muted">To bring back a backup: <b>Restore from a backup…</b> here, or the menu <b>Payroll → Restore from a backup…</b>. A copy of the records as they are now is saved first, then Payroll restarts.</p>`;
  if ($('#bk-restore', host)) $('#bk-restore', host).onclick = () => window.riyser.restore();
  $$('[data-restore]', host).forEach(b => b.onclick = () => window.riyser.restore(b.dataset.restore));
  $('#bk-now', host).onclick = async () => { try { const r = await api('/api/staff/backups', { body: {} }); toast(`✓ Backed up: ${r.file}`); drawBackups(); } catch (e) { toast(e.message); } };
}

// ------------------------------------------------------------------ start again (Super admin): archive a locked copy, then a blank start
const fmtWhen = iso => iso ? new Date(iso).toLocaleString('en-FJ', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
async function drawStartAgain() {
  const host = $('#s-again'), list = $('#s-archives'); if (!host || !list) return;
  const A = await api('/api/staff/archives');
  list.innerHTML = `<h3>🗄️ Archived copies</h3>
    <p class="small muted" style="margin-top:-4px">Each time Payroll is started again, the old records are saved here as a locked copy. They are never deleted. Each copy has a fingerprint, so you can check no-one has changed it.</p>
    ${table([{ h: 'Saved', f: e => esc(fmtWhen(e.at)) }, { h: 'File', f: e => `<code style="overflow-wrap:anywhere">${esc(e.file)}</code>` }, { h: 'By', f: e => esc(e.by) }, { h: 'Reason', f: e => esc(e.reason) }, { h: 'Check', f: e => `<span class="arc-st" data-n="${e.n}"></span>` }], A.entries, { empty: 'No archived copies yet.' })}
    ${A.entries.length ? '<div class="actions"><button class="btn sm ghost" id="arc-check">Check they haven\'t been changed</button></div><div id="arc-sum"></div>' : ''}
    <p class="small muted">Folder: <code style="overflow-wrap:anywhere">${esc(A.folder)}</code></p>`;
  const chk = $('#arc-check', list);
  if (chk) chk.onclick = async () => {
    chk.disabled = true;
    try {
      const C = await api('/api/staff/archives/check');
      for (const e of C.entries) { const el = $(`.arc-st[data-n="${e.n}"]`, list); if (el) { el.className = `arc-st ${e.ok ? 'ok' : 'bad'}`; el.textContent = (e.ok ? '✓ ' : '⚠ ') + e.status; } }
      $('#arc-sum', list).innerHTML = C.all_ok ? '<div class="note arc-ok">✓ All archived copies are unchanged and the log is intact.</div>'
        : `<div class="error">⚠ Something has changed. ${C.chain_intact ? '' : 'The log of archived copies has been altered. '}Don't start again or delete anything. Keep this computer and its files as they are, and get advice.</div>`;
    } catch (err) { toast(err.message); } finally { chk.disabled = false; }
  };
  host.innerHTML = `<h3>⚠️ Start again</h3>
    <p>This clears Payroll back to a blank start: all staff, timesheets, pay runs, payslips, leave, pay history, bank payments and settings. Only your own login stays, with the same username and password.</p>
    <p><b>Your current records are saved as a locked archive copy first. Nothing is deleted.</b> The copy is listed under Archived copies above.</p>
    <form id="again-f"><div class="err"></div>
    ${fieldsHTML([{ n: 'password', l: 'Your password', t: 'password', req: 1 }, { n: 'confirm', l: `Type ${A.confirm_word} to confirm`, req: 1, ph: A.confirm_word }, { n: 'reason', l: 'Reason (optional)', full: 1, ph: 'e.g. finished testing, starting for real' }])}
    <div class="actions"><button class="btn danger">Start again</button></div></form>`;
  const f = $('#again-f', host);
  f.querySelector('[name=confirm]').setAttribute('autocomplete', 'off');
  f.onsubmit = async e => {
    e.preventDefault();
    const b = formData(f); $('.err', f).innerHTML = '';
    if (!confirm('Start again? Your current records will be saved as a locked archive copy, then Payroll will be blank.')) return;
    const btn = $('.btn.danger', f); btn.disabled = true;
    try {
      const r = await api('/api/staff/start-again', { body: b });
      toast(`✓ Started again. Old records saved as ${r.file}`, 6000);
      await refreshMe(); renderSettings();
    } catch (err) { $('.err', f).innerHTML = `<div class="error">${esc(err.message)}</div>`; btn.disabled = false; }
  };
}

// ------------------------------------------------------------------ desktop program: save payslips / timesheets as a PDF
async function savePdf(title, html) {
  try {
    const { file } = await window.riyser.pdf(html, title);
    $$('.modal-bg .x').forEach(x => x.click()); // close the reports window first
    const name = file.split(/[\\/]/).pop();
    const m = openModal(`<h2 style="font-size:1.35rem">PDF saved</h2><p><b>${esc(name)}</b><br><span class="small muted">in Documents › Riyeser › Payroll › Payslips</span></p>
      <div class="actions"><button class="btn" id="pdf-open">Open</button><button class="btn ghost" id="pdf-show">Show in folder</button></div>`);
    m.el.style.maxWidth = '480px';
    $('#pdf-open', m.el).onclick = () => { window.riyser.openFile(file); m.close(); };
    $('#pdf-show', m.el).onclick = () => { window.riyser.show(file); m.close(); };
  } catch (e) { toast(e.message, 6000); }
}

// ------------------------------------------------------------------ read a PDF bank statement on this computer
// Text PDFs: the text is read straight from the file. Picture PDFs (scanned, or "Print to PDF"): each page is drawn
// and read with text recognition (OCR). Nothing leaves the computer except the lines of text, sent to Payroll.
async function readPdfStatement(file, progress = () => {}) {
  const pdfjs = await import('/vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = Math.min(doc.numPages, 30);
  // 1) text in the file: put the words of each line back together (same height on the page), left to right
  let text = '';
  for (let i = 1; i <= pages; i++) {
    progress(`Reading page ${i} of ${pages}…`);
    const items = (await (await doc.getPage(i)).getTextContent()).items.filter(t => t.str && t.str.trim());
    const rows = [];
    for (const t of items) {
      const y = t.transform[5], x = t.transform[4];
      let r = rows.find(r => Math.abs(r.y - y) < 3); if (!r) rows.push(r = { y, parts: [] });
      r.parts.push({ x, s: t.str });
    }
    rows.sort((a, b) => b.y - a.y);
    text += rows.map(r => r.parts.sort((a, b) => a.x - b.x).map(p => p.s.trim()).join('  ')).join('\n') + '\n';
  }
  if (text.replace(/\s/g, '').length > 200) return { text, ocr: false, pages };
  // 2) a picture of the statement: OCR each page (stops after the page with the ending balance)
  if (!window.Tesseract) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/vendor/tesseract/tesseract.min.js'; s.onload = ok; s.onerror = () => no(new Error("Couldn't load the text reader.")); document.head.appendChild(s); });
  const worker = await Tesseract.createWorker('eng', 1, { workerPath: '/vendor/tesseract/worker.min.js', corePath: '/vendor/tesseract-core', langPath: '/vendor/tessdata', gzip: true });
  await worker.setParameters({ preserve_interword_spaces: '1' });
  text = '';
  try {
    for (let i = 1; i <= pages; i++) {
      progress(`Reading page ${i} of ${pages} (this one is a picture, so it takes a few seconds)…`);
      const page = await doc.getPage(i), vp = page.getViewport({ scale: 2.8 });
      const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      text += (await worker.recognize(c)).data.text + '\n';
      if (/^\s*\d{1,2}[\s\/.-]+[A-Za-z0-9]{2,4}\b.*\b(ENDING|CLOSING) BALANCE\b/im.test(text)) break; // the last line of the transactions (not the summary at the top)
    }
  } finally { await worker.terminate(); }
  return { text, ocr: true, pages };
}

// ------------------------------------------------------------------ export payslips (desktop program)
// A pay run, or any dates (finalised payslips where there's a pay run, drafts from timesheets otherwise), for everyone or
// one person; one PDF per payslip, or all in one PDF; saved in a folder the person chooses.
async function drawExport(runs) {
  const host = $('#pr-export'); if (!host) return;
  if (!window.riyser) { host.remove(); return; }
  let folder = await window.riyser.payslipsFolder();
  const emps = (await api('/api/staff/employees')).filter(e => e.active);
  const pp = await api('/api/staff/payroll/period').catch(() => null);
  const [d1, d2] = pp ? pp.previous : [addDays(today(), -6), today()];
  host.innerHTML = `<h3>Export payslips</h3>
    <p class="small muted" style="margin-top:-4px">Save payslips as PDF files: one for each payslip, or all in one. Dates without a finalised pay run give DRAFT payslips worked out from the timesheets.</p>
    <form id="ex-form" class="ex-grid">
      <label class="ts-box"><span>From</span><select name="src"><option value="run">A pay run</option><option value="dates">Dates</option></select></label>
      <label class="ts-box" data-ex="run"><span>Pay run</span><select name="run">${runs.length ? runs.map(r => `<option value="${r.id}">Paid ${esc(r.pay_date)} · ${esc(r.period_start)} to ${esc(r.period_end)}</option>`).join('') : '<option value="">No pay runs yet</option>'}</select></label>
      <label class="ts-box hidden" data-ex="dates"><span>First day</span><input type="date" name="from" value="${d1}"></label>
      <label class="ts-box hidden" data-ex="dates"><span>Last day</span><input type="date" name="to" value="${d2}"></label>
      <label class="ts-box"><span>Who</span><select name="who"><option value="">Everyone</option>${emps.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>
      <label class="ts-box"><span>Files</span><select name="mode"><option value="each">One PDF for each payslip</option><option value="one">All in one PDF</option></select></label>
      <div class="ex-folder"><span class="small muted">Save in</span><b id="ex-path">${esc(folder)}</b><button type="button" class="btn sm ghost" id="ex-pick">Choose folder…</button></div>
      <div class="ex-go"><button class="btn coral" id="ex-go">Export payslips</button><span class="small muted" id="ex-status"></span></div>
    </form>`;
  const F = $('#ex-form', host);
  const sync = () => $$('[data-ex]', host).forEach(x => x.classList.toggle('hidden', x.dataset.ex !== F.src.value));
  F.src.onchange = sync; if (!runs.length) F.src.value = 'dates'; sync();
  $('#ex-pick', host).onclick = async () => { const f = await window.riyser.pickFolder(); if (f) { folder = f; $('#ex-path', host).textContent = f; } };
  F.onsubmit = async e => {
    e.preventDefault();
    const st = $('#ex-status', host), go = $('#ex-go', host); go.disabled = true;
    try {
      let list = [], label = '';
      if (F.src.value === 'run') {
        if (!F.run.value) throw new Error('There are no pay runs yet. Choose "Dates" instead.');
        const { run, payslips } = await api(`/api/staff/payroll/runs/${F.run.value}`);
        list = payslips.map(p => ({ ...p, period_start: run.period_start, period_end: run.period_end, pay_date: run.pay_date, status: 'final' }));
        label = `paid ${run.pay_date} (${run.period_start} to ${run.period_end})`;
      } else {
        if (!F.from.value || !F.to.value) throw new Error('Choose the dates.');
        list = (await api(`/api/staff/payslips/build?${new URLSearchParams({ from: F.from.value, to: F.to.value, ...(F.who.value ? { user_id: F.who.value } : {}) })}`)).payslips;
        label = `${F.from.value} to ${F.to.value}`;
      }
      if (F.who.value) list = list.filter(p => String(p.user_id) === F.who.value);
      if (!list.length) throw new Error('No payslips for that choice (no paid hours, or no pay rate set under Staff).');
      const one = p => payslipHTML(p, p);
      let saved = 0;
      if (F.mode.value === 'one') {
        st.textContent = `Saving ${list.length} payslips…`;
        const who = F.who.value ? ' ' + list[0].employee_name : '';
        await window.riyser.pdf(list.map(one).join(''), `Payslips${who} ${label}`, folder); saved = 1;
      } else {
        for (const p of list) {
          st.textContent = `Saving ${saved + 1} of ${list.length}…`;
          await window.riyser.pdf(one(p), `Payslip ${p.employee_name} ${p.period_start} to ${p.period_end}${p.status === 'draft' ? ' DRAFT' : ''}`, folder); saved++;
        }
      }
      st.textContent = '';
      const m = openModal(`<h2 style="font-size:1.35rem">Payslips exported</h2><p>${F.mode.value === 'one' ? `${list.length} payslips in one PDF` : `${saved} PDF${saved === 1 ? '' : 's'}, one for each payslip`}, saved in<br><b style="overflow-wrap:anywhere">${esc(folder)}</b></p>
        <div class="actions"><button class="btn" id="ex-open">Open the folder</button></div>`);
      m.el.style.maxWidth = '480px';
      $('#ex-open', m.el).onclick = () => { window.riyser.openFolder(folder); m.close(); };
    } catch (err) { st.textContent = ''; toast(err.message, 7000); }
    go.disabled = false;
  };
}

// Help → Updates (the Windows program): a pay run shown but not finalised yet is work in progress (nothing is saved
// until "Finalise pay run"), so Riyeser Central's Update now waits and offers "Update after I close Payroll"
window.__riyeserPayRunOpen = () => !!document.getElementById('pr-final');
