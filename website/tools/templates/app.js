import { mountShell, toolHeader, $, $$, download, busy, toast, slugName, fieldError, icon, localPaper, userLocale, printDoc, onPrintKey, docPrintCss } from '../assets/js/shell.js';
import { fill, search, brandHeader } from '../assets/js/lib/template-engine.js';
import { documentToDocx } from '../assets/js/lib/docx.js';
import { documentToPdf } from '../assets/js/lib/pdf.js';
import { esc } from '../assets/js/lib/sanitize.js';

mountShell({ tool: 'templates' });
$('#head').innerHTML = toolHeader('templates', [
  { i: 'bolt', b: 'Free to use', s: 'No account required' },
  { i: 'file', b: 'DOCX & PDF', s: 'Edit in Word' },
  { i: 'check', b: 'No watermark', s: 'Ever' },
]);

let CAT;
try { CAT = await (await fetch('../assets/data/templates.json')).json(); }
catch { $('#list').innerHTML = '<div class="alert error">Templates could not be loaded. Check your connection and reload.</div>'; throw new Error('catalogue'); }
const CATS = ['All', ...new Set(CAT.templates.map((t) => t.category))];
const state = { q: '', cat: 'All', values: {}, current: null };

$('#cats').innerHTML = CATS.map((c) => `<button type="button" data-c="${c}" aria-pressed="${c === 'All'}">${c}</button>`).join('');
$('#cats').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (!b) return; state.cat = b.dataset.c; $$('#cats button').forEach((x) => x.setAttribute('aria-pressed', x === b)); renderList(); });
$('#q').addEventListener('input', (e) => { state.q = e.target.value; renderList(); });

function renderList() {
  const list = search(CAT.templates, state.q, state.cat);
  $('#result-count').textContent = `${list.length} template${list.length === 1 ? '' : 's'}`;
  $('#list').innerHTML = list.length ? list.map((t) => `<a class="card" href="#${t.id}">
      <span class="card-ico">${icon('file', 22)}</span><h3>${esc(t.title)}</h3><p>${esc(t.description)}</p>
      <span class="small muted">${esc(t.category)} · v${esc(t.version)}</span><span class="open">Use template ${icon('arrow', 16)}</span></a>`).join('')
    : `<div class="empty" style="grid-column:1/-1"><h3>No templates found</h3><p>Try another word or category.</p></div>`;
}

const today = () => new Date().toISOString().slice(0, 10);
function openTemplate(t) {
  state.current = t;
  const v = state.values[t.id] ||= Object.fromEntries(t.fields.map((f) => [f.key, f.default ?? (f.type === 'date' && /^(date)$/.test(f.key) ? today() : '')]));
  $('#t-title').textContent = t.title;
  $('#t-desc').textContent = t.description;
  $('#t-meta').innerHTML = `<span class="badge">${esc(t.category)}</span><span class="badge">Version ${esc(t.version)}</span><span class="badge">Updated ${esc(t.updated)}</span>${CAT.legal_review === 'pending' ? '<span class="badge warn">Legal review pending</span>' : ''}`;
  $('#t-jur').innerHTML = `<div><b>Jurisdiction:</b> ${esc(t.jurisdiction)}</div>`;
  $('#notice').textContent = CAT.notice + ' Your entries stay in this browser tab and are not saved or uploaded.';
  $('#fields').innerHTML = t.fields.map((f) => {
    const id = `f-${f.key}`; const val = esc(v[f.key] ?? '');
    const req = f.required ? ' <span aria-hidden="true">*</span>' : '';
    const hint = f.hint ? `<div class="hint" id="${id}-h">${esc(f.hint)}</div>` : '';
    const common = `id="${id}" data-k="${f.key}" ${f.required ? 'aria-required="true"' : ''} ${f.hint ? `aria-describedby="${id}-h"` : ''} maxlength="5000"`;
    const input = ['text', 'lines', 'rows'].includes(f.type) ? `<textarea ${common} rows="${f.type === 'text' ? 4 : 3}">${val}</textarea>`
      : `<input ${common} type="${f.type === 'date' ? 'date' : 'text'}" value="${val}">`;
    return `<div class="field"><label for="${id}">${esc(f.label)}${req}</label>${input}${hint}</div>`;
  }).join('');
  $('#catalogue').hidden = true; $('#detail').hidden = false;
  renderPreview();
  $('#t-title').setAttribute('tabindex', '-1'); $('#t-title').focus();
}
$('#fields').addEventListener('input', (e) => { const k = e.target.dataset.k; if (!k) return; state.values[state.current.id][k] = e.target.value; fieldError(e.target, null); schedule(); });
let timer; const schedule = () => { clearTimeout(timer); timer = setTimeout(renderPreview, 150); };

const hi = (s) => esc(s).replace(/\[([^\]]+)\]/g, '<span class="ph">[$1]</span>');
function blocksToHtml(blocks) {
  let html = ''; let inList = false;
  for (const b of blocks) {
    if (b.type === 'li') { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${hi(b.text) || '&nbsp;'}</li>`; continue; }
    if (inList) { html += '</ul>'; inList = false; }
    if (b.type === 'h1') html += `<h1>${hi(b.text)}</h1>`;
    else if (b.type === 'h2') html += `<h2>${hi(b.text)}</h2>`;
    else if (b.type === 'small') html += `<p class="small">${hi(b.text)}</p>`;
    else if (b.type === 'sig') html += `<div class="sig">${hi(b.text)}</div>`;
    else if (b.type === 'table' && b.kv) html += `<table class="kv">${b.rows.map((r) => `<tr><th scope="row">${hi(r[0])}</th><td>${hi(r[1]) || '&nbsp;'}</td></tr>`).join('')}</table>`;
    else if (b.type === 'table') html += `<table>${b.rows.map((r, i) => `<tr>${r.map((c) => (i === 0 ? `<th>${hi(c)}</th>` : `<td>${hi(c) || '&nbsp;'}</td>`)).join('')}</tr>`).join('')}</table>`;
    else html += `<p>${hi(b.text)}</p>`;
  }
  return html + (inList ? '</ul>' : '');
}
/** A filled template laid out like the programs' documents: the same header in the preview, the PDF and Word. */
function doc(t, blank = false) {
  const opts = { blank, locale: userLocale() };
  const { blocks, missing } = fill(t, blank ? {} : state.values[t.id], opts);
  return { ...brandHeader(t, blank ? {} : state.values[t.id], blocks, opts), missing };
}
const headHtml = (h) => `<div class="brand-head"><div class="bh-biz">${h.business ? `<div class="bh-name">${hi(h.business)}</div>` : ''}${(h.lines || []).map((l) => `<div class="bh-lines">${hi(l)}</div>`).join('')}</div>
  <div class="bh-doc">${h.title ? `<h1>${hi(h.title)}</h1>` : ''}${(h.meta || []).map(([k, v]) => `<div class="bh-meta"><span>${esc(k)}</span> ${hi(v)}</div>`).join('')}</div></div>`;
function renderPreview() {
  const t = state.current; if (!t) return;
  const { head, blocks, missing } = doc(t);
  $('#preview').innerHTML = headHtml(head) + blocksToHtml(blocks) + `<div class="brand-foot">${esc(meta(t).footer)}</div>`;
  $('#missing').innerHTML = missing.length ? `<div class="alert info small">Still to fill in: ${esc(missing.join(', '))}</div>` : '';
}

function validate() {
  const t = state.current; let first = null;
  for (const f of t.fields) {
    const input = $(`#f-${f.key}`);
    const empty = !String(state.values[t.id][f.key] ?? '').trim();
    fieldError(input, f.required && empty ? `${f.label} is required.` : null);
    if (f.required && empty && !first) first = input;
  }
  if (first) { first.focus(); toast('Fill in the required fields, or download the blank template.', { type: 'error' }); return false; }
  return true;
}
const meta = (t, head = null) => ({ title: t.title, footer: `${t.title} · made with Riyeser Templates (free) · riyeser.com`, lang: userLocale(), page: localPaper(), head });
const fname = (t, ext, blank) => `${slugName(t.title, 'template').replace(/\s+/g, '-').toLowerCase()}${blank ? '-blank' : ''}.${ext}`;
$('#dl-docx').addEventListener('click', (e) => { if (!validate()) return; busy(e.currentTarget, async () => {
  const t = state.current; const { head, blocks } = doc(t);
  download(new Blob([await documentToDocx(blocks, meta(t, head))], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), fname(t, 'docx'));
}); });
$('#dl-pdf').addEventListener('click', (e) => { if (!validate()) return; busy(e.currentTarget, async () => {
  const t = state.current; const { head, blocks } = doc(t);
  const { bytes, unsupported } = documentToPdf(blocks, meta(t, head));
  download(new Blob([bytes], { type: 'application/pdf' }), fname(t, 'pdf'));
  if (unsupported.length) toast(`Some characters (${unsupported.slice(0, 5).join(' ')}) cannot be shown in the PDF and were replaced with "?". Use the Word download for full language support.`, { type: 'error', timeout: 9000 });
}); });
$('#dl-blank').addEventListener('click', (e) => busy(e.currentTarget, async () => {
  const t = state.current; const { head, blocks } = doc(t, true);
  download(new Blob([await documentToDocx(blocks, meta(t, head))], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), fname(t, 'docx', true));
}));

// Print: the filled template laid out like its PDF (the programs' document header, the body, a ruled footer with the page).
const PRINT_CSS = `
  #print-area h1 { font-size: 15pt; } #print-area h2 { font-size: 12pt; color: #102344; margin: 14px 0 4px; }
  #print-area p { white-space: pre-line; margin: 0 0 8px; } #print-area ul { margin: 0 0 8px; padding-left: 20px; }
  #print-area table.kv th { width: 30%; background: none; color: #5b6780; font-weight: 400; text-transform: none; font-size: 10pt; letter-spacing: 0; }
  #print-area .ph { background: none; padding: 0; }
  #print-area .sig { margin-top: 28px; border-top: 1px solid #0f1d3d; width: 240px; padding-top: 4px; font-size: 9pt; color: #5b6780; break-inside: avoid; }
  #print-area .small { font-size: 8.5pt; color: #5b6780; }`;
async function printTemplate() {
  const t = state.current; if (!t || !validate()) return;
  const { head, blocks } = doc(t);
  await printDoc({ title: t.title, css: docPrintCss(meta(t).footer) + PRINT_CSS, html: `<div class="pdoc">${headHtml(head)}${blocksToHtml(blocks)}</div>` });
}
$('#print').addEventListener('click', printTemplate);
onPrintKey(printTemplate, () => !!state.current);

function route() {
  const id = decodeURIComponent(location.hash.slice(1));
  const t = CAT.templates.find((x) => x.id === id);
  if (t) openTemplate(t);
  else { state.current = null; $('#detail').hidden = true; $('#catalogue').hidden = false; renderList(); }
}
window.addEventListener('hashchange', route);
route();
