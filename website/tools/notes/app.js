import { mountShell, toolHeader, $, $$, download, toast, confirmDialog, promptDialog, fmtDate, slugName, fmtBytes } from '../assets/js/shell.js';
import { createStore, uid, StoreError, requestPersistence, usage, isPersistent } from '../assets/js/lib/store.js';
import { sanitizeHtml, htmlToMarkdown, htmlToText, esc, safeHref } from '../assets/js/lib/sanitize.js';
import { validateNotesBackup, BackupError } from '../assets/js/lib/backup.js';

mountShell({ tool: 'notes' });
$('#head').innerHTML = toolHeader('notes', [
  { i: 'bolt', b: 'Free to use', s: 'No account required' },
  { i: 'lock', b: 'Private', s: 'Stored in your browser' },
  { i: 'download', b: 'Backup', s: 'TXT, Markdown, JSON' },
]);

const notesDb = createStore('notes', 1);
const booksDb = createStore('notebooks', 1);
const TRASH_DAYS = 30;
const S = { notes: [], books: [], filter: 'all', book: null, q: '', sort: 'updated', currentId: null, dirty: false, saving: false };
const chan = 'BroadcastChannel' in window ? new BroadcastChannel('riyeser-notes') : null;

// ---------- Load ----------
async function load() {
  try {
    const [n, b] = await Promise.all([notesDb.all(), booksDb.all()]);
    S.notes = n.map((r) => ({ id: r.id, ...r.payload, updatedAt: r.payload.updatedAt || r.updated_at, text: r.payload.text ?? htmlToText(r.payload.html || '').slice(0, 2000) }));
    S.books = b.map((r) => ({ id: r.id, ...r.payload })).sort((a, c) => a.name.localeCompare(c.name));
    // Purge notes in trash longer than TRASH_DAYS.
    const cutoff = Date.now() - TRASH_DAYS * 864e5;
    for (const x of S.notes.filter((n) => n.deletedAt && Date.parse(n.deletedAt) < cutoff)) await notesDb.delete(x.id);
    S.notes = S.notes.filter((n) => !(n.deletedAt && Date.parse(n.deletedAt) < cutoff));
    if (!isPersistent()) showStoreError('Browser storage is unavailable (private browsing?). Notes will be lost when you close this tab — export them before leaving.');
  } catch (e) { showStoreError(e.message); }
  renderAll();
  const est = await usage();
  if (est?.quota) $('#usage').textContent = `Browser storage used: ${fmtBytes(est.usage)} of ${fmtBytes(est.quota)}.`;
}
function showStoreError(msg) { const e = $('#store-err'); e.hidden = !msg; e.textContent = msg || ''; }

// ---------- Rendering ----------
const visible = () => {
  let list = S.notes.filter((n) => (S.filter === 'trash' ? n.deletedAt : !n.deletedAt));
  if (S.filter === 'fav') list = list.filter((n) => n.favourite);
  if (S.filter === 'book') list = list.filter((n) => n.notebookId === S.book);
  if (S.q) {
    const terms = S.q.toLowerCase().split(/\s+/).filter(Boolean);
    list = list.filter((n) => { const hay = (n.title + ' ' + (n.text || '')).toLowerCase(); return terms.every((t) => hay.includes(t)); });
  }
  const cmp = { updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt), created: (a, b) => b.createdAt.localeCompare(a.createdAt), title: (a, b) => (a.title || 'Untitled').localeCompare(b.title || 'Untitled') }[S.sort];
  return list.sort(cmp);
};
function renderAll() { renderNav(); renderList(); renderEditor(); }
function renderNav() {
  const live = S.notes.filter((n) => !n.deletedAt);
  $('#c-all').textContent = live.length;
  $('#c-fav').textContent = live.filter((n) => n.favourite).length;
  $('#c-trash').textContent = S.notes.length - live.length;
  $('#books').innerHTML = S.books.map((b) => `<button class="nav-btn" data-book="${b.id}" ${S.filter === 'book' && S.book === b.id ? 'aria-current="true"' : ''}>
    <span class="truncate">${esc(b.name)}</span><span class="badge">${live.filter((n) => n.notebookId === b.id).length}</span></button>`).join('');
  $$('[data-filter]').forEach((x) => x.setAttribute('aria-current', S.filter === x.dataset.filter));
  $('#trash-actions').hidden = S.filter !== 'trash' || !S.notes.some((n) => n.deletedAt);
  $('#new-note').disabled = S.filter === 'trash';
  $('#note-book').innerHTML = '<option value="">No notebook</option>' + S.books.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
}
function renderList() {
  const list = visible();
  $('#list').innerHTML = list.length ? list.map((n) => `<button class="note-item" role="listitem" data-id="${n.id}" ${n.id === S.currentId ? 'aria-current="true"' : ''}>
      <div class="t truncate">${n.favourite ? '★ ' : ''}${esc(n.title || 'Untitled')}</div>
      <div class="s">${esc((n.text || '').slice(0, 140)) || '<i>Empty note</i>'}</div>
      <div class="small muted">${fmtDate(n.updatedAt, { dateStyle: 'medium' })}</div></button>`).join('')
    : `<div class="empty"><p>${S.q ? 'No notes match your search.' : S.filter === 'trash' ? 'Trash is empty.' : 'No notes yet.'}</p>${!S.q && S.filter !== 'trash' ? '<button class="btn primary" data-act="new">Create your first note</button>' : ''}</div>`;
}
const current = () => S.notes.find((n) => n.id === S.currentId);
function renderEditor() {
  const n = current();
  $('#ed-empty').hidden = !!n; $('#ed-wrap').hidden = !n; $('#det-actions').hidden = !n || !!n.deletedAt;
  if (!n) { $('#det').innerHTML = '<p class="muted">Select a note to see its details.</p>'; return; }
  const ed = $('#editor');
  if (ed.dataset.id !== n.id) { ed.innerHTML = sanitizeHtml(n.html); ed.dataset.id = n.id; $('#title').value = n.title; }
  const trashed = !!n.deletedAt;
  ed.contentEditable = String(!trashed); $('#title').readOnly = trashed;
  $('#trash-note-actions').hidden = !trashed;
  $('.toolbar').hidden = trashed;
  $('#note-book').value = n.notebookId || '';
  $('#fav').checked = !!n.favourite;
  renderDetails();
}
function renderDetails() {
  const n = current(); if (!n) return;
  const text = htmlToText($('#editor').innerHTML);
  const words = (text.match(/\S+/g) || []).length;
  const checks = $$('#editor li[data-checked]'); const done = checks.filter((li) => li.dataset.checked === 'true').length;
  $('#det').innerHTML = `<dl style="margin:0">
    <dt class="muted">Last edited</dt><dd style="margin:0 0 8px">${fmtDate(n.updatedAt)}</dd>
    <dt class="muted">Created</dt><dd style="margin:0 0 8px">${fmtDate(n.createdAt)}</dd>
    <dt class="muted">Word count</dt><dd style="margin:0 0 8px" data-testid="words">${words}</dd>
    ${checks.length ? `<dt class="muted">Checklist</dt><dd style="margin:0 0 8px">${done} of ${checks.length} done</dd>` : ''}
    ${n.deletedAt ? `<dt class="muted">In trash</dt><dd style="margin:0">Deleted permanently after ${TRASH_DAYS} days</dd>` : ''}</dl>`;
}

// ---------- Saving (debounced autosave) ----------
let saveTimer = null;
function setSaveState(t) { $('#save-state').textContent = t; }
function markDirty() { S.dirty = true; setSaveState('Editing…'); clearTimeout(saveTimer); saveTimer = setTimeout(save, 700); renderDetails(); }
async function save() {
  const n = current(); if (!n || !S.dirty || n.deletedAt) return;
  if (S.saving) { saveTimer = setTimeout(save, 300); return; }
  S.saving = true; S.dirty = false;
  const html = sanitizeHtml($('#editor').innerHTML);
  Object.assign(n, { title: $('#title').value.trim(), html, text: htmlToText(html).slice(0, 2000), updatedAt: new Date().toISOString() });
  setSaveState('Saving…');
  try { await persist(n); setSaveState(`Saved ${fmtDate(n.updatedAt, { timeStyle: 'short' })}`); showStoreError(null); renderList(); }
  catch (e) {
    S.dirty = true; // keep the content in the editor; retry on next change or button
    setSaveState('Not saved');
    showStoreError(e instanceof StoreError && e.code === 'quota' ? e.message : `Could not save: ${e.message}. Your text is still in the editor — export it as a precaution.`);
  } finally { S.saving = false; }
}
async function persist(n) {
  const { id, ...payload } = n;
  await notesDb.put(id, payload);
  chan?.postMessage({ type: 'changed', id });
}
window.addEventListener('beforeunload', (e) => { if (S.dirty) { save(); e.preventDefault(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

// ---------- Actions ----------
async function newNote() {
  await save();
  const now = new Date().toISOString();
  const n = { id: uid('n_'), title: '', html: '', text: '', notebookId: S.filter === 'book' ? S.book : null, favourite: S.filter === 'fav', createdAt: now, updatedAt: now, deletedAt: null };
  try { await persist(n); } catch (e) { return showStoreError(e.message); }
  S.notes.push(n); S.currentId = n.id;
  if (S.filter === 'trash') S.filter = 'all';
  S.q = ''; $('#search').value = '';
  renderAll(); $('#notes').dataset.view = 'editor'; $('#title').focus();
}
async function open(id) {
  await save();
  S.currentId = id; $('#editor').dataset.id = ''; renderAll();
  $('#notes').dataset.view = 'editor';
  setSaveState(current()?.deletedAt ? 'In trash (read-only)' : 'Saved');
}
$('#new-note').addEventListener('click', newNote);
$('#list').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) open(b.dataset.id); if (e.target.closest('[data-act=new]')) newNote(); });
$('#back').addEventListener('click', async () => { await save(); $('#notes').dataset.view = 'list'; });
$('.nav').addEventListener('click', (e) => {
  const f = e.target.closest('[data-filter]'); const bk = e.target.closest('[data-book]');
  if (f) { S.filter = f.dataset.filter; S.book = null; }
  else if (bk) { S.filter = 'book'; S.book = bk.dataset.book; }
  else return;
  renderNav(); renderList();
});
$('#search').addEventListener('input', (e) => { S.q = e.target.value; renderList(); });
$('#sort').addEventListener('change', (e) => { S.sort = e.target.value; renderList(); });
$('#title').addEventListener('input', markDirty);
$('#new-book').addEventListener('click', async () => {
  const name = await promptDialog({ title: 'New notebook', label: 'Notebook name', confirm: 'Create' }); if (!name) return;
  const b = { id: uid('b_'), name: name.slice(0, 100) };
  try { await booksDb.put(b.id, { name: b.name }); S.books.push(b); S.books.sort((a, c) => a.name.localeCompare(c.name)); S.filter = 'book'; S.book = b.id; renderNav(); renderList(); }
  catch (e) { showStoreError(e.message); }
});
$('#note-book').addEventListener('change', async (e) => { const n = current(); n.notebookId = e.target.value || null; n.updatedAt = new Date().toISOString(); await persist(n).catch((x) => showStoreError(x.message)); renderNav(); });
$('#fav').addEventListener('change', async (e) => { const n = current(); n.favourite = e.target.checked; await persist(n).catch((x) => showStoreError(x.message)); renderAll(); });
$('#del').addEventListener('click', async () => {
  await save(); const n = current(); n.deletedAt = new Date().toISOString();
  await persist(n).catch((x) => showStoreError(x.message));
  S.currentId = null; renderAll(); $('#notes').dataset.view = 'list';
  toast('Moved to trash', { action: { label: 'Undo', onClick: async () => { n.deletedAt = null; await persist(n); S.currentId = n.id; renderAll(); } } });
});
$('#restore').addEventListener('click', async () => { const n = current(); n.deletedAt = null; await persist(n).catch((x) => showStoreError(x.message)); S.filter = 'all'; renderAll(); toast('Note restored'); });
$('#purge').addEventListener('click', async () => {
  const n = current();
  if (!(await confirmDialog({ title: 'Delete this note forever?', body: 'This cannot be undone.', confirm: 'Delete forever', danger: true }))) return;
  await notesDb.delete(n.id).catch((x) => showStoreError(x.message));
  S.notes = S.notes.filter((x) => x.id !== n.id); S.currentId = null; renderAll(); chan?.postMessage({ type: 'changed' });
});
$('#empty-trash').addEventListener('click', async () => {
  const t = S.notes.filter((n) => n.deletedAt);
  if (!(await confirmDialog({ title: `Delete ${t.length} note(s) forever?`, body: 'Everything in the trash will be permanently deleted.', confirm: 'Empty trash', danger: true }))) return;
  for (const n of t) await notesDb.delete(n.id);
  S.notes = S.notes.filter((n) => !n.deletedAt); S.currentId = null; renderAll(); chan?.postMessage({ type: 'changed' });
});

// ---------- Editor ----------
const ed = $('#editor');
ed.addEventListener('input', markDirty);
ed.addEventListener('paste', (e) => {
  e.preventDefault();
  const html = e.clipboardData.getData('text/html');
  const text = e.clipboardData.getData('text/plain');
  if (html) document.execCommand('insertHTML', false, sanitizeHtml(html));
  else document.execCommand('insertText', false, text);
});
ed.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); toast('Images and files cannot be added to notes in this version.', { type: 'error' }); } });
ed.addEventListener('click', (e) => {
  const li = e.target.closest('li[data-checked]');
  if (li && e.offsetX < 0) { toggleCheck(li); }
});
// Clicks on the ::before checkbox land at negative offsetX in most browsers; fall back to a geometric test.
ed.addEventListener('mousedown', (e) => {
  const li = e.target.closest('li[data-checked]'); if (!li) return;
  const r = li.getBoundingClientRect();
  if (e.clientX < r.left + 2) { e.preventDefault(); toggleCheck(li); }
});
function toggleCheck(li) { li.dataset.checked = li.dataset.checked === 'true' ? 'false' : 'true'; markDirty(); }
ed.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    const li = window.getSelection()?.anchorNode?.parentElement?.closest('li[data-checked]') || window.getSelection()?.anchorNode?.closest?.('li[data-checked]');
    if (li) { e.preventDefault(); toggleCheck(li); }
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    // New checklist items start unchecked.
    setTimeout(() => { const li = window.getSelection()?.anchorNode?.parentElement?.closest?.('li') || window.getSelection()?.anchorNode?.closest?.('li'); if (li && li.dataset.checked === 'true' && !li.textContent.trim()) li.dataset.checked = 'false'; }, 0);
  }
});
$('.toolbar').addEventListener('mousedown', (e) => e.preventDefault()); // keep selection in editor
$('.toolbar').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-cmd]'); if (!b) return;
  ed.focus();
  switch (b.dataset.cmd) {
    case 'bold': case 'italic': case 'underline': document.execCommand(b.dataset.cmd); break;
    case 'h2': document.execCommand('formatBlock', false, document.queryCommandValue('formatBlock') === 'h2' ? 'p' : 'h2'); break;
    case 'ul': document.execCommand('insertUnorderedList'); break;
    case 'ol': document.execCommand('insertOrderedList'); break;
    case 'check': {
      const sel = window.getSelection();
      let li = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement).closest('li');
      if (!li || li.closest('ol')) { document.execCommand('insertUnorderedList'); li = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement).closest('li'); }
      const ul = li?.closest('ul');
      if (ul) { const on = !ul.querySelector('li[data-checked]'); ul.querySelectorAll(':scope > li').forEach((x) => (on ? (x.dataset.checked ||= 'false') : x.removeAttribute('data-checked'))); }
      break;
    }
    case 'link': {
      const url = await promptDialog({ title: 'Insert link', label: 'Web address (https://…)', type: 'url', confirm: 'Insert' });
      ed.focus();
      if (url) { const safe = safeHref(url.includes(':') ? url : 'https://' + url); if (safe) document.execCommand('createLink', false, safe); else toast('Only http, https, mailto and tel links are allowed.', { type: 'error' }); }
      break;
    }
    case 'clear': document.execCommand('removeFormat'); document.execCommand('formatBlock', false, 'p'); break;
  }
  markDirty();
});

// ---------- Export / backup ----------
const noteName = (n) => slugName(n.title || 'note', 'note');
$('#ex-txt').addEventListener('click', async () => { await save(); const n = current(); download(new Blob([(n.title ? n.title + '\n\n' : '') + htmlToText(n.html)], { type: 'text/plain;charset=utf-8' }), noteName(n) + '.txt'); });
$('#ex-md').addEventListener('click', async () => { await save(); const n = current(); download(new Blob([(n.title ? `# ${n.title}\n\n` : '') + htmlToMarkdown(n.html)], { type: 'text/markdown;charset=utf-8' }), noteName(n) + '.md'); });
$('#ex-print').addEventListener('click', async () => {
  await save(); const n = current();
  const w = window.open('', '_blank', 'noopener=no'); if (!w) return toast('Allow pop-ups to print.', { type: 'error' });
  // Printed like the programs' documents: title and date over a rule, the note, a muted footer line.
  const book = S.books.find((b) => b.id === n.notebookId)?.name || '';
  w.document.write(`<!doctype html><title>${esc(n.title || 'Note')}</title><style>
    body{font:14px/1.55 "Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;margin:40px;color:#0f1d3d}
    .brand-head{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;padding-bottom:14px;margin-bottom:22px;border-bottom:2px solid #102344}
    .bh-name{font-size:16px;font-weight:700}.bh-lines,.bh-meta span{color:#5b6780;font-size:12.5px}.bh-doc{text-align:right}
    .bh-doc h1{font-size:26px;color:#102344;margin:0 0 4px;line-height:1.15}.bh-meta{font-size:12.5px}
    .brand-foot{margin-top:28px;padding-top:8px;border-top:1px solid #e2e6ec;color:#5b6780;font-size:11px}
    li[data-checked]{list-style:none}li[data-checked=true]::before{content:"☑ "}li[data-checked=false]::before{content:"☐ "}
    @page{margin:16mm}@media print{body{margin:0}}</style>
    <div class="brand-head"><div><div class="bh-name">Notes</div>${book ? `<div class="bh-lines">${esc(book)}</div>` : ''}</div>
    <div class="bh-doc"><h1>${esc(n.title || 'Untitled note')}</h1><div class="bh-meta"><span>Last edited</span> ${esc(fmtDate(n.updatedAt))}</div></div></div>
    ${sanitizeHtml(n.html)}<div class="brand-foot">Made with Riyeser Notes (free) · riyeser.com</div>`);
  w.document.close(); w.focus(); w.print();
});
async function backup() {
  await save();
  const data = { app: 'riyeser-notes', schema_version: 1, exported_at: new Date().toISOString(), notebooks: S.books, notes: S.notes.map(({ text, ...n }) => n) };
  download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `riyeser-notes-backup-${new Date().toISOString().slice(0, 10)}.json`);
  try { localStorage.setItem('rft.notes.lastBackup', new Date().toISOString()); } catch { /* ignore */ }
}
$('#backup').addEventListener('click', backup);
$('#backup-link').addEventListener('click', (e) => { e.preventDefault(); backup(); });
$('#import').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const { notebooks, notes, skipped } = validateNotesBackup(await f.text());
    if (!(await confirmDialog({ title: `Import ${notes.length} note(s)?`, body: 'Notes with the same ID are replaced only if the backup copy is newer. Nothing else is deleted.', confirm: 'Import' }))) return;
    let added = 0, updated = 0;
    for (const b of notebooks) if (!S.books.some((x) => x.id === b.id)) { await booksDb.put(b.id, { name: b.name }); S.books.push(b); }
    for (const n of notes) {
      n.html = sanitizeHtml(n.html); n.text = htmlToText(n.html).slice(0, 2000);
      const existing = S.notes.find((x) => x.id === n.id);
      if (existing && existing.updatedAt >= n.updatedAt) continue;
      await persist(n);
      if (existing) { Object.assign(existing, n); updated++; } else { S.notes.push(n); added++; }
    }
    renderAll();
    toast(`Imported: ${added} new, ${updated} updated${skipped ? `, ${skipped} invalid skipped` : ''}.`);
  } catch (err) { toast(err instanceof BackupError || err instanceof StoreError ? err.message : 'Import failed: ' + err.message, { type: 'error' }); }
});

chan?.addEventListener('message', async () => { if (!S.dirty) { const id = S.currentId; await load(); S.currentId = id; $('#editor').dataset.id = ''; renderAll(); } });
requestPersistence();
load();
