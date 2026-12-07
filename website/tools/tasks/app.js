import { mountShell, toolHeader, $, $$, download, toast, confirmDialog, fmtDate, fieldError, printDoc, onPrintKey, docPrintCss } from '../assets/js/shell.js';
import { createStore, uid, StoreError, requestPersistence, isPersistent } from '../assets/js/lib/store.js';
import { localTz, todayIn, bucket, dueInstant, isValidDate, isValidTime, validateRule, nextOccurrence, occurrenceId, RecurError, partsInTz, zonedToUtc } from '../assets/js/lib/recur.js';
import { toCsv } from '../assets/js/lib/csv.js';
import { esc } from '../assets/js/lib/sanitize.js';
import { validateTasksBackup, BackupError } from '../assets/js/lib/backup.js';

mountShell({ tool: 'tasks' });
$('#head').innerHTML = toolHeader('tasks', [
  { i: 'bolt', b: 'Free to use', s: 'No account required' },
  { i: 'lock', b: 'Private', s: 'Stored in your browser' },
  { i: 'rotate', b: 'Repeating', s: 'Daily to yearly' },
]);

const db = createStore('tasks', 1);
const TZ = localTz();
const PRIO = { high: 3, medium: 2, low: 1, none: 0 };
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const S = { tasks: [], view: 'today', prio: '', sort: 'due', q: '', sel: null, draft: null };

$('#tz-note').textContent = `Times shown in ${TZ}`;
function showErr(m) { $('#store-err').hidden = !m; $('#store-err').textContent = m || ''; }

async function load() {
  try { S.tasks = (await db.all()).map((r) => ({ id: r.id, ...r.payload, updatedAt: r.updated_at })); }
  catch (e) { showErr(e.message); }
  if (!isPersistent()) showErr('Browser storage is unavailable (private browsing?). Tasks will be lost when this tab closes — export a backup.');
  render();
}
async function persist(t) {
  const { id, updatedAt, ...payload } = t;
  const rec = await db.put(id, payload);
  t.updatedAt = rec.updated_at;
}

// ---------- Views ----------
const isDone = (t) => !!t.completedAt;
function inView(t, view, now = Date.now()) {
  const b = bucket(t.due, now, TZ);
  if (view === 'completed') return isDone(t);
  if (isDone(t)) return false;
  if (view === 'today') return b === 'overdue' || b === 'today';
  if (view === 'upcoming') return b === 'upcoming';
  return true;
}
function sorted(list) {
  const due = (t) => (t.due ? dueInstant(t.due) : Infinity);
  const f = {
    due: (a, b) => due(a) - due(b) || PRIO[b.priority] - PRIO[a.priority],
    priority: (a, b) => PRIO[b.priority] - PRIO[a.priority] || due(a) - due(b),
    created: (a, b) => b.createdAt.localeCompare(a.createdAt),
    title: (a, b) => a.title.localeCompare(b.title),
  }[S.view === 'completed' ? 'completed' : S.sort] || ((a, b) => b.completedAt.localeCompare(a.completedAt));
  return list.sort(f);
}
function dueLabel(t) {
  if (!t.due) return '';
  const viewerDate = t.due.time ? partsInTz(zonedToUtc(t.due.date, t.due.time, t.due.tz), TZ) : null;
  const date = viewerDate ? viewerDate.date : t.due.date;
  const today = todayIn(TZ);
  const [y, m, d] = date.split('-').map(Number);
  const dd = new Date(Date.UTC(y, m - 1, d));
  const rel = date === today ? 'Today' : date === addDay(today, 1) ? 'Tomorrow' : new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(dd);
  return rel + (viewerDate ? ` ${viewerDate.time}` : '') + (t.due.tz !== TZ ? ` (set in ${t.due.tz})` : '');
}
function addDay(date, n) { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }

const VIEW_NAME = { today: 'Today', upcoming: 'Upcoming', all: 'All tasks', completed: 'Completed' };
/** The tasks on screen: the view, then the priority filter and the search, in the chosen order. */
function shown() {
  let list = S.tasks.filter((t) => inView(t, S.view));
  if (S.prio) list = list.filter((t) => t.priority === S.prio);
  if (S.q) { const q = S.q.toLowerCase(); list = list.filter((t) => (t.title + ' ' + (t.notes || '') + ' ' + (t.checklist || []).map((c) => c.text).join(' ')).toLowerCase().includes(q)); }
  return sorted(list);
}
function render() {
  for (const v of ['today', 'upcoming', 'all', 'completed']) $(`#c-${v}`).textContent = S.tasks.filter((t) => inView(t, v)).length;
  $$('[data-view]').forEach((b) => b.setAttribute('aria-current', b.dataset.view === S.view));
  $('#view-h').textContent = VIEW_NAME[S.view];
  $('#quick').hidden = S.view === 'completed';
  const list = shown();
  const item = (t) => {
    const cl = t.checklist || []; const clDone = cl.filter((c) => c.done).length;
    const over = !isDone(t) && bucket(t.due, Date.now(), TZ) === 'overdue';
    return `<div class="task ${isDone(t) ? 'done' : ''} ${t.priority !== 'none' ? 'prio-' + t.priority : ''}" data-id="${t.id}" ${t.id === S.sel ? 'aria-current="true"' : ''}>
      <input type="checkbox" class="cb" ${isDone(t) ? 'checked' : ''} aria-label="${isDone(t) ? 'Mark not done' : 'Complete'}: ${esc(t.title)}">
      <button type="button" class="body"><div class="ttl"><b>${esc(t.title)}</b></div>
        <div class="small ${over ? '' : 'muted'}" style="${over ? 'color:var(--danger)' : ''}">${[dueLabel(t), t.recurrence ? '↻ repeats' : '', cl.length ? `☑ ${clDone}/${cl.length}` : '', t.priority !== 'none' ? `${t.priority} priority` : '', t.remind ? '🔔' : ''].filter(Boolean).map(esc).join(' · ')}</div></button></div>`;
  };
  let html = '';
  if (S.view === 'today') {
    const over = list.filter((t) => bucket(t.due, Date.now(), TZ) === 'overdue');
    const today = list.filter((t) => !over.includes(t));
    if (over.length) html += `<h3 class="group-h overdue">Overdue (${over.length})</h3>` + over.map(item).join('');
    if (today.length) html += `<h3 class="group-h">Due today</h3>` + today.map(item).join('');
  } else if (S.view === 'upcoming') {
    const groups = new Map();
    for (const t of list) { const k = dueLabel(t).split(' ').slice(0, 3).join(' '); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
    for (const [k, ts] of groups) html += `<h3 class="group-h">${esc(k)}</h3>` + ts.map(item).join('');
  } else html = list.map(item).join('');
  $('#list').innerHTML = html || `<div class="empty"><h3>${{ today: 'Nothing due today', upcoming: 'No upcoming tasks', all: 'No tasks yet', completed: 'No completed tasks' }[S.view]}</h3><p>${S.view === 'completed' ? 'Completed tasks appear here.' : 'Add a task above to get started.'}</p></div>`;
  renderDetail();
}

// ---------- Detail ----------
const sel = () => S.tasks.find((t) => t.id === S.sel);
function renderDetail() {
  const t = sel();
  $('#det').hidden = !t; $('#det-empty').hidden = !!t;
  if (!t) return;
  if (S.draft?.id !== t.id) S.draft = structuredClone(t);
  const d = S.draft;
  $('#d-title').value = d.title; $('#d-date').value = d.due?.date || ''; $('#d-time').value = d.due?.time || '';
  $('#d-tz').textContent = d.due ? `Time zone: ${d.due.tz}${d.due.tz !== TZ ? ` (you are in ${TZ})` : ''}` : '';
  $$('#d-prio button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.p === d.priority));
  $('#d-repeat').value = d.recurrence?.freq || '';
  $('#rep-opts').hidden = !d.recurrence; $('#d-int').value = d.recurrence?.interval || 1; $('#d-until').value = d.recurrence?.until || '';
  $('#wd-wrap').hidden = d.recurrence?.freq !== 'weekly';
  $('#d-wd').innerHTML = WD.map((w, i) => `<button type="button" data-wd="${i}" aria-pressed="${!!d.recurrence?.weekdays?.includes(i)}">${w}</button>`).join('');
  $('#d-remind').checked = !!d.remind; $('#d-notes').value = d.notes || '';
  $('#d-complete').textContent = isDone(t) ? 'Mark not done' : 'Complete';
  $('#d-meta').textContent = `Created ${fmtDate(t.createdAt)}${t.completedAt ? ` · Completed ${fmtDate(t.completedAt)}` : ''}`;
  renderChecklist();
}
function renderChecklist() {
  $('#d-cl').innerHTML = (S.draft.checklist || []).map((c, i) => `<div class="cl-item" data-i="${i}">
    <input type="checkbox" ${c.done ? 'checked' : ''} aria-label="Done: ${esc(c.text)}" data-act="tog">
    <label class="sr-only" for="cl-${i}">Checklist item ${i + 1}</label><input type="text" id="cl-${i}" value="${esc(c.text)}" data-act="txt" maxlength="300">
    <button type="button" class="icon-btn" data-act="up" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>↑</button>
    <button type="button" class="icon-btn" data-act="rm" aria-label="Remove item">✕</button></div>`).join('');
}
$('#d-cl').addEventListener('input', (e) => { const i = +e.target.closest('[data-i]').dataset.i; const c = S.draft.checklist[i]; if (e.target.dataset.act === 'tog') c.done = e.target.checked; if (e.target.dataset.act === 'txt') c.text = e.target.value; });
$('#d-cl').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return; const i = +b.closest('[data-i]').dataset.i; const cl = S.draft.checklist;
  if (b.dataset.act === 'rm') cl.splice(i, 1);
  if (b.dataset.act === 'up' && i > 0) [cl[i - 1], cl[i]] = [cl[i], cl[i - 1]];
  renderChecklist();
});
const addItem = () => { const v = $('#cl-new').value.trim(); if (!v) return; (S.draft.checklist ||= []).push({ id: uid('c'), text: v, done: false }); $('#cl-new').value = ''; renderChecklist(); $('#cl-new').focus(); };
$('#cl-add').addEventListener('click', addItem);
$('#cl-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });
$('#d-prio').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (!b) return; S.draft.priority = b.dataset.p; $$('#d-prio button').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
$('#d-repeat').addEventListener('change', (e) => {
  const f = e.target.value;
  S.draft.recurrence = f ? { freq: f, interval: +$('#d-int').value || 1, ...(f === 'weekly' && S.draft.due ? { weekdays: [new Date(S.draft.due.date + 'T00:00:00Z').getUTCDay()] } : {}) } : null;
  syncDraft(); renderDetail();
});
/** Copy unsaved form values into the draft without validating (used before re-rendering). */
function syncDraft() {
  const d = S.draft; d.title = $('#d-title').value; d.notes = $('#d-notes').value;
  const date = $('#d-date').value; d.due = date ? { date, time: $('#d-time').value || null, tz: d.due?.tz || TZ } : d.due;
}
$('#d-wd').addEventListener('click', (e) => {
  const b = e.target.closest('[data-wd]'); if (!b) return; const r = S.draft.recurrence; const n = +b.dataset.wd;
  r.weekdays = r.weekdays?.includes(n) ? r.weekdays.filter((x) => x !== n) : [...(r.weekdays || []), n].sort();
  b.setAttribute('aria-pressed', r.weekdays.includes(n));
});
$('#d-remind').addEventListener('change', async (e) => {
  if (!e.target.checked) { S.draft.remind = false; return; }
  if (!('Notification' in window)) { e.target.checked = false; return toast('This browser does not support notifications.', { type: 'error' }); }
  let p = Notification.permission;
  if (p === 'default') p = await Notification.requestPermission();
  if (p !== 'granted') { e.target.checked = false; S.draft.remind = false; return toast('Notifications are blocked for this site. Allow them in your browser settings to use reminders.', { type: 'error', timeout: 8000 }); }
  S.draft.remind = true;
});

function readDraft() {
  const d = S.draft; let ok = true;
  const title = $('#d-title').value.trim();
  fieldError($('#d-title'), title ? null : 'Enter a title.'); if (!title) ok = false;
  const date = $('#d-date').value, time = $('#d-time').value;
  fieldError($('#d-date'), date && !isValidDate(date) ? 'Enter a valid date.' : null);
  if (date && !isValidDate(date)) ok = false;
  if (time && !date) { fieldError($('#d-time'), 'Add a due date for this time.'); ok = false; } else fieldError($('#d-time'), time && !isValidTime(time) ? 'Enter a valid time.' : null);
  d.title = title; d.notes = $('#d-notes').value;
  d.due = date ? { date, time: time || null, tz: d.due?.tz || TZ } : null;
  if (d.recurrence) {
    d.recurrence.interval = Number($('#d-int').value);
    d.recurrence.until = $('#d-until').value || undefined;
    try {
      if (!d.due) throw new RecurError('Repeating tasks need a due date.');
      d.recurrence = validateRule(d.recurrence);
      fieldError($('#d-repeat'), null);
    } catch (e) { fieldError($('#d-repeat'), e.message); ok = false; }
  }
  d.checklist = (d.checklist || []).filter((c) => c.text.trim());
  return ok;
}
$('#det').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!readDraft()) return $('#det [aria-invalid=true]')?.focus();
  const t = sel(); Object.assign(t, structuredClone(S.draft)); t.notifiedAt = null;
  try { await persist(t); toast('Task saved'); render(); } catch (err) { showErr(err.message); }
});
$('#d-delete').addEventListener('click', async () => {
  const t = sel();
  if (!(await confirmDialog({ title: 'Delete this task?', body: `"${t.title}" will be permanently deleted.`, confirm: 'Delete', danger: true }))) return;
  await db.delete(t.id).catch((e) => showErr(e.message));
  S.tasks = S.tasks.filter((x) => x.id !== t.id); S.sel = null; S.draft = null; render();
});
// Complete keeps what was just typed (due date, repeat, checklist) instead of quietly dropping it: save first.
$('#d-complete').addEventListener('click', async () => {
  const t = sel(); if (!t) return;
  if (!isDone(t)) {
    if (!readDraft()) return $('#det [aria-invalid=true]')?.focus();
    Object.assign(t, structuredClone(S.draft)); t.notifiedAt = null;
  }
  toggleComplete(t);
});

// ---------- Complete / undo (recurring generated once) ----------
async function toggleComplete(t) {
  try {
    if (!isDone(t)) {
      t.completedAt = new Date().toISOString();
      await persist(t);
      let spawned = null;
      if (t.recurrence && t.due) {
        const next = nextOccurrence(t.due.date, t.recurrence);
        if (next) {
          const series = t.seriesId || t.id;
          const id = occurrenceId(series, next);
          const payload = { title: t.title, notes: t.notes, priority: t.priority, remind: t.remind, recurrence: t.recurrence, seriesId: series,
            due: { ...t.due, date: next }, checklist: (t.checklist || []).map((c) => ({ ...c, done: false })), completedAt: null, createdAt: new Date().toISOString(), generatedFrom: t.id };
          if (await db.add(id, payload)) { spawned = { id, ...payload }; S.tasks.push(spawned); }
        }
      }
      render();
      toast(spawned ? `Done. Next one: ${dueLabel(spawned)}.` : 'Task completed', { action: { label: 'Undo', onClick: () => toggleComplete(t) } });
    } else {
      t.completedAt = null;
      await persist(t);
      // Remove the auto-generated next occurrence if it hasn't been touched, so re-completing recreates exactly one.
      const gen = S.tasks.find((x) => x.generatedFrom === t.id && !x.completedAt);
      if (gen && gen.createdAt && Math.abs(Date.parse(gen.updatedAt || gen.createdAt) - Date.parse(gen.createdAt)) < 2000) {
        await db.delete(gen.id); S.tasks = S.tasks.filter((x) => x !== gen);
      }
      render(); toast('Marked as not done');
    }
  } catch (e) { showErr(e instanceof StoreError ? e.message : 'Could not update task: ' + e.message); }
}

// ---------- List interactions ----------
$('#list').addEventListener('change', (e) => { if (e.target.matches('.cb')) toggleComplete(S.tasks.find((t) => t.id === e.target.closest('[data-id]').dataset.id)); });
$('#list').addEventListener('click', (e) => { const b = e.target.closest('.body'); if (!b) return; S.sel = b.closest('[data-id]').dataset.id; S.draft = null; render(); if (matchMedia('(max-width:1100px)').matches) $('#det-h').scrollIntoView({ behavior: 'smooth' }); $('#d-title').focus({ preventScroll: true }); });
$$('[data-view]').forEach((b) => b.addEventListener('click', () => { S.view = b.dataset.view; render(); }));
$('#f-prio').addEventListener('change', (e) => { S.prio = e.target.value; render(); });
$('#f-sort').addEventListener('change', (e) => { S.sort = e.target.value; render(); });
$('#f-q').addEventListener('input', (e) => { S.q = e.target.value; render(); });
let adding = false;
$('#quick').addEventListener('submit', async (e) => {
  e.preventDefault(); if (adding) return;
  const title = $('#quick-title').value.trim(); const date = $('#quick-due').value;
  if (!title) { fieldError($('#quick-title'), null); $('#quick-title').focus(); return; }
  if (date && !isValidDate(date)) return toast('Enter a valid due date.', { type: 'error' });
  adding = true;
  const due = date ? { date, time: null, tz: TZ } : S.view === 'today' ? { date: todayIn(TZ), time: null, tz: TZ } : null;
  const t = { id: uid('t_'), title, notes: '', due, priority: 'none', checklist: [], recurrence: null, seriesId: null, completedAt: null, createdAt: new Date().toISOString(), remind: false };
  try { await persist(t); S.tasks.push(t); $('#quick-title').value = ''; $('#quick-due').value = ''; render(); }
  catch (err) { showErr(err.message); } finally { adding = false; }
});

// ---------- Print: the list on screen as a clean table, in the programs' document layout ----------
const PRINT_CSS = `
  #print-area td.st { width: 18px; font-size: 12pt; line-height: 1.1; } #print-area td.due { white-space: nowrap; }
  #print-area tr.done .tt { text-decoration: line-through; color: #5b6780; } #print-area .over { color: #b3261e; font-weight: 600; }
  #print-area .note { color: #5b6780; font-size: 9pt; white-space: pre-line; margin-top: 2px; }
  #print-area .cl { margin: 3px 0 0; padding: 0; list-style: none; font-size: 9pt; } #print-area .none { color: #5b6780; margin-top: 12px; }`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
async function printTasks() {
  const list = shown(); const now = Date.now();
  const filters = [S.prio && `${cap(S.prio)} priority`, S.q && `Search: “${S.q}”`].filter(Boolean);
  const sortName = S.view === 'completed' ? 'most recently completed' : { due: 'due date', priority: 'priority', created: 'newest', title: 'title' }[S.sort];
  const row = (t) => {
    const over = !isDone(t) && bucket(t.due, now, TZ) === 'overdue';
    const cl = t.checklist || [];
    return `<tr class="${isDone(t) ? 'done' : ''}"><td class="st">${isDone(t) ? '☑' : '☐'}</td>
      <td><div class="tt">${esc(t.title)}</div>${t.notes ? `<div class="note">${esc(t.notes)}</div>` : ''}${cl.length ? `<ul class="cl">${cl.map((c) => `<li>${c.done ? '☑' : '☐'} ${esc(c.text)}</li>`).join('')}</ul>` : ''}</td>
      <td class="due">${t.due ? `<span class="${over ? 'over' : ''}">${esc(dueLabel(t))}${over ? ' · overdue' : ''}</span>` : ''}${t.recurrence ? `<div class="note">Repeats ${esc(t.recurrence.freq)}${t.recurrence.interval > 1 ? ` (every ${t.recurrence.interval})` : ''}</div>` : ''}</td>
      <td>${t.priority && t.priority !== 'none' ? esc(cap(t.priority)) : ''}</td>
      <td class="due">${isDone(t) ? esc(fmtDate(t.completedAt, { dateStyle: 'medium' })) : ''}</td></tr>`;
  };
  const html = `<div class="pdoc"><div class="brand-head"><div class="bh-biz"><div class="bh-name">Tasks</div>
      ${filters.length ? `<div class="bh-lines">${esc(filters.join(' · '))}</div>` : ''}<div class="bh-lines">Sorted by ${esc(sortName)} · times in ${esc(TZ)}</div></div>
    <div class="bh-doc"><h1>${esc(VIEW_NAME[S.view])}</h1><div class="bh-meta"><span>Date</span> ${esc(fmtDate(new Date().toISOString(), { dateStyle: 'medium' }))}</div>
      <div class="bh-meta"><span>Tasks</span> ${list.length}</div></div></div>
    ${list.length ? `<table><thead><tr><th></th><th>Task</th><th>Due</th><th>Priority</th><th>Completed</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table>`
      : '<p class="none">No tasks in this list.</p>'}</div>`;
  await printDoc({ title: `Tasks - ${VIEW_NAME[S.view]} - ${todayIn(TZ)}`, css: docPrintCss('Made with Riyeser Tasks (free) · riyeser.com') + PRINT_CSS, html });
}
$('#print').addEventListener('click', printTasks);
onPrintKey(printTasks);

// ---------- Export / import ----------
$('#ex-csv').addEventListener('click', () => {
  const rows = [['Title', 'Due date', 'Due time', 'Time zone', 'Priority', 'Status', 'Completed at', 'Checklist', 'Repeats', 'Notes']];
  for (const t of sorted([...S.tasks])) rows.push([t.title, t.due?.date || '', t.due?.time || '', t.due?.tz || '', t.priority, isDone(t) ? 'Done' : 'Open', t.completedAt || '', (t.checklist || []).map((c) => `${c.done ? '[x]' : '[ ]'} ${c.text}`).join('; '), t.recurrence ? `${t.recurrence.freq} x${t.recurrence.interval}` : '', t.notes || '']);
  download(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }), `riyeser-tasks-${todayIn(TZ)}.csv`);
});
const backup = () => download(new Blob([JSON.stringify({ app: 'riyeser-tasks', schema_version: 1, exported_at: new Date().toISOString(), tasks: S.tasks.map(({ updatedAt, ...t }) => t) }, null, 2)], { type: 'application/json' }), `riyeser-tasks-backup-${todayIn(TZ)}.json`);
$('#ex-json').addEventListener('click', backup);
$('#backup-link').addEventListener('click', (e) => { e.preventDefault(); backup(); });
$('#import').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const { tasks, skipped } = validateTasksBackup(await f.text());
    let added = 0;
    for (const t of tasks) {
      if (t.recurrence) { try { t.recurrence = validateRule(t.recurrence); } catch { t.recurrence = null; } }
      if (S.tasks.some((x) => x.id === t.id)) continue;
      await persist(t); S.tasks.push(t); added++;
    }
    render(); toast(`Imported ${added} task(s)${skipped ? `, ${skipped} invalid skipped` : ''}. Existing tasks were kept.`);
  } catch (err) { toast(err instanceof BackupError ? err.message : 'Import failed: ' + err.message, { type: 'error' }); }
});

// ---------- Reminders (only while the page is open) ----------
async function checkReminders() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const now = Date.now();
  for (const t of S.tasks) {
    if (!t.remind || isDone(t) || !t.due || t.notifiedAt) continue;
    const at = t.due.time ? zonedToUtc(t.due.date, t.due.time, t.due.tz) : zonedToUtc(t.due.date, '09:00', t.due.tz);
    if (at <= now && now - at < 6 * 3600e3) {
      try { new Notification('Task due: ' + t.title, { body: dueLabel(t), tag: t.id }); } catch { /* some platforms need a service worker */ }
      t.notifiedAt = new Date().toISOString(); await persist(t).catch(() => {});
    }
  }
}
setInterval(() => { checkReminders(); render(); }, 60_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkReminders(); render(); } });
if ('Notification' in window && Notification.permission === 'denied') $('#remind-note').textContent += ' Notifications are currently blocked for this site.';

requestPersistence();
await load();
checkReminders();
