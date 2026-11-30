import { mountShell, toolHeader, $, download, busy, toast, dropzone, fmtBytes, slugName, icon, localPaper } from '../assets/js/shell.js';
import { detect, MATRIX, OUT_LABEL, IMAGE_KINDS, DOC_KINDS } from '../assets/js/lib/detect.js';
import { convertDocument, jpegsToPdf } from '../assets/js/lib/docconvert.js';
import { runJob, cancelAll as cancelImages } from '../assets/js/lib/imagejob.js';
import { zip } from '../assets/js/lib/zip.js';
import { esc } from '../assets/js/lib/sanitize.js';

mountShell({ tool: 'convert' });
$('#head').innerHTML = toolHeader('convert', [
  { i: 'bolt', b: 'Free to use', s: 'No account required' },
  { i: 'device', b: 'No upload', s: 'Converted on your device' },
  { i: 'shield', b: 'Originals safe', s: 'Never modified' },
]);

const MAX_FILES = 50, MAX_SIZE = 200 * 1024 * 1024;
const items = []; // {id, file, kind, label, error, to, sheet, sheets, status, out, outName, warnings}

// ---- Step 1: Convert from / to ----
const FROM = {
  image: { label: 'photo or image', kinds: [...IMAGE_KINDS], accept: 'image/*,.heic,.heif', to: ['jpeg', 'png', 'webp', 'pdf'], noun: 'photos' },
  pdf: { label: 'PDF', kinds: ['pdf'], accept: '.pdf,application/pdf', noun: 'PDF files' },
  docx: { label: 'Word (.docx)', kinds: ['docx'], accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', noun: 'Word documents (.docx)' },
  text: { label: 'text file', kinds: ['text'], accept: '.txt,.md,text/plain', noun: 'text files (.txt)' },
  heic: { label: 'HEIC photo', kinds: ['heic'], accept: '.heic,.heif,image/heic,image/heif', noun: 'HEIC photos' },
  jpeg: { label: 'JPG', kinds: ['jpeg'], accept: '.jpg,.jpeg,image/jpeg', noun: 'JPG images' },
  png: { label: 'PNG', kinds: ['png'], accept: '.png,image/png', noun: 'PNG images' },
  webp: { label: 'WebP', kinds: ['webp'], accept: '.webp,image/webp', noun: 'WebP images' },
  gif: { label: 'GIF', kinds: ['gif'], accept: '.gif,image/gif', noun: 'GIF images' },
  bmp: { label: 'BMP', kinds: ['bmp'], accept: '.bmp,image/bmp', noun: 'BMP images' },
  avif: { label: 'AVIF', kinds: ['avif'], accept: '.avif,image/avif', noun: 'AVIF images' },
  xlsx: { label: 'Excel (.xlsx)', kinds: ['xlsx'], accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', noun: 'Excel files (.xlsx)' },
  csv: { label: 'CSV', kinds: ['csv'], accept: '.csv,text/csv', noun: 'CSV files' },
  tsv: { label: 'TSV', kinds: ['tsv'], accept: '.tsv,.tab,text/tab-separated-values', noun: 'TSV files' },
  json: { label: 'JSON', kinds: ['json'], accept: '.json,application/json', noun: 'JSON files' },
};
const toOptions = (from) => (FROM[from].to || MATRIX[from]).filter((k) => k !== from);
const pair = { from: 'image', to: 'jpeg' };
try { const p = JSON.parse(localStorage.getItem('rft.convert.pair') || 'null'); if (p && FROM[p.from] && toOptions(p.from).includes(p.to)) Object.assign(pair, p); } catch { /* ignore */ }
function setPair(from, to) {
  pair.from = from; const opts = toOptions(from); pair.to = opts.includes(to) ? to : opts[0];
  $('#from').value = pair.from;
  $('#to').innerHTML = opts.map((k) => `<option value="${k}" ${k === pair.to ? 'selected' : ''}>${OUT_LABEL[k]}</option>`).join('');
  $('#file').accept = FROM[from].accept;
  $('#drop-title').textContent = `Choose ${FROM[from].noun} to convert to ${OUT_LABEL[pair.to].replace(' (UTF-8)', '')}`;
  const NOTES = {
    'pdf:docx': 'Copies the words, headings and lists into an editable Word document. Pictures, columns and exact layout are not kept. Scanned PDFs (photos of pages) have no words to copy — use PDF → JPG.',
    'pdf:txt': 'Copies the words only. Scanned PDFs (photos of pages) have no words to copy.',
    'pdf:jpeg': 'Each page becomes a picture. Several pages download together in one ZIP file.', 'pdf:png': 'Each page becomes a picture. Several pages download together in one ZIP file.',
    'docx:pdf': 'Keeps text, headings, lists and tables in a simple, clean layout. Pictures, fonts, headers and footers are not kept.',
    'docx:csv': 'Each table in the Word document becomes a CSV file (several tables download together in one ZIP file).',
    'docx:txt': 'Keeps the words, with tables as tab-separated lines.',
  };
  $('#pair-note').textContent = NOTES[`${from}:${pair.to}`] || (from === 'heic' ? 'HEIC opens only in browsers that support it (Safari on iPhone, iPad and Mac).' : from === 'gif' ? 'Only the first frame of an animated GIF is converted.' : '');
  $('#combine-wrap').hidden = !(pair.to === 'pdf' && FROM[from].kinds.every((k) => IMAGE_KINDS.has(k)));
  try { localStorage.setItem('rft.convert.pair', JSON.stringify(pair)); } catch { /* ignore */ }
  document.querySelectorAll('[data-pair]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pair === `${pair.from}:${pair.to}`)));
  for (const it of items) recheck(it); render();
}
/** Does a file match the chosen "Convert from"? Mismatches are explained instead of silently converted. */
function recheck(it) {
  if (!it.kind || it.status === 'checking' || it.status === 'working' || it.status === 'done') return; // finished files stay downloadable
  if (it.baseError) { it.status = 'unsupported'; it.error = it.baseError; return; }
  if (!FROM[pair.from].kinds.includes(it.kind)) {
    it.status = 'unsupported'; it.mismatch = true;
    it.error = `This is ${/^[aeiou]/i.test(it.label) ? 'an' : 'a'} ${it.label}, not ${FROM[pair.from].label}. Change “Convert from”, or remove this file.`;
    return;
  }
  it.error = null; it.mismatch = false;
  if (it.status === 'unsupported') it.status = 'ready';
  if (it.status !== 'done') it.to = MATRIX[it.kind].includes(pair.to) && pair.to !== it.kind ? pair.to : MATRIX[it.kind].find((k) => k !== it.kind);
}
$('#from').addEventListener('change', (e) => setPair(e.target.value, pair.to));
$('#to').addEventListener('change', (e) => setPair(pair.from, e.target.value));
document.querySelectorAll('[data-pair]').forEach((b) => b.addEventListener('click', () => { const [f, t] = b.dataset.pair.split(':'); setPair(f, t); $('#drop').focus(); }));
let seq = 0;

// ---- Worker for data conversions ----
let worker = null; let wseq = 0; const pending = new Map();
function w() {
  if (worker) return worker;
  worker = new Worker(new URL('../assets/js/convert-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); e.data.ok ? p.res(e.data) : p.rej(new Error(e.data.error)); };
  worker.onerror = () => { for (const p of pending.values()) p.rej(new Error('Converter crashed — the file may be too large.')); pending.clear(); worker = null; };
  return worker;
}
const call = (msg) => new Promise((res, rej) => { const id = ++wseq; pending.set(id, { res, rej }); w().postMessage({ id, ...msg }); });
function cancelData() { if (worker) { worker.terminate(); worker = null; } for (const p of pending.values()) p.rej(Object.assign(new Error('Cancelled'), { name: 'AbortError' })); pending.clear(); }

// ---- Adding files ----
dropzone($('#drop'), $('#file'), async (files) => {
  if (items.length + files.length > MAX_FILES) { toast(`You can queue up to ${MAX_FILES} files.`, { type: 'error' }); files = files.slice(0, MAX_FILES - items.length); }
  for (const file of files) {
    const it = { id: ++seq, file, status: 'checking', to: null, sheet: 0 };
    items.push(it); render();
    if (file.size === 0) { Object.assign(it, { kind: 'empty', label: 'Empty file', error: 'This file is empty.', status: 'unsupported' }); render(); continue; }
    if (file.size > MAX_SIZE) { Object.assign(it, { kind: 'big', label: fmtBytes(file.size), error: `Files over ${fmtBytes(MAX_SIZE)} are too large to convert in the browser.`, status: 'unsupported' }); render(); continue; }
    const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    const d = await detect(head, file);
    Object.assign(it, d);
    if (d.error || !MATRIX[d.kind]) { it.status = 'unsupported'; it.error ||= 'This file type is not supported.'; it.baseError = it.error; }
    else {
      it.status = 'ready'; recheck(it);
      if (d.kind === 'xlsx') {
        try { const r = await call({ op: 'sheets', bytes: new Uint8Array(await file.arrayBuffer()) }); it.sheets = r.sheets; it.sheet = Math.max(0, r.sheets.findIndex((s) => !s.hidden)); }
        catch (e) { it.status = 'unsupported'; it.error = e.message; it.baseError = e.message; }
      }
    }
    render();
  }
});

// ---- Rendering ----
const statusBadge = (it) => ({
  checking: '<span class="badge">Checking…</span>', ready: '<span class="badge blue">Ready</span>', working: '<span class="badge blue">Converting…</span>',
  done: '<span class="badge ok">Done</span>', failed: '<span class="badge danger">Failed</span>', unsupported: `<span class="badge warn">${it.mismatch ? 'Different file type' : 'Not supported'}</span>`,
}[it.status]);
function render() {
  $('#q-empty').hidden = items.length > 0;
  $('#q-count').textContent = `${items.length} file${items.length === 1 ? '' : 's'}`;
  $('#queue').innerHTML = items.map((it) => `<li class="list-item" style="flex-wrap:wrap" data-id="${it.id}">
    <div class="grow" style="min-width:180px"><div class="truncate"><b>${esc(it.file.name)}</b></div>
      <div class="small muted">${esc(it.label || '')} · ${fmtBytes(it.file.size)}</div>
      ${it.error ? `<div class="small" style="color:var(--danger)">${esc(it.error)}</div>` : ''}
      ${(it.warnings || []).map((w) => `<div class="small muted">⚠ ${esc(w)}</div>`).join('')}</div>
    ${MATRIX[it.kind] && it.status !== 'unsupported' ? `
      ${it.sheets?.length > 1 ? `<label class="sr-only" for="sh-${it.id}">Sheet</label><select id="sh-${it.id}" data-sheet style="width:auto">${it.sheets.map((s, i) => `<option value="${i}" ${i === it.sheet ? 'selected' : ''}>${esc(s.name)}${s.hidden ? ' (hidden)' : ''}</option>`).join('')}</select>` : ''}
      <label class="sr-only" for="to-${it.id}">Convert ${esc(it.file.name)} to</label>
      <select id="to-${it.id}" data-to style="width:auto" ${it.status === 'working' ? 'disabled' : ''}>${MATRIX[it.kind].map((k) => `<option value="${k}" ${k === it.to ? 'selected' : ''}>→ ${OUT_LABEL[k]}</option>`).join('')}</select>` : ''}
    ${statusBadge(it)}
    ${it.status === 'done' && it.out ? `<button class="btn sm" data-dl>${icon('download', 16)} Download</button>` : ''}
    ${it.status === 'failed' ? '<button class="btn sm" data-retry>Retry</button>' : ''}
    <button class="icon-btn" data-rm aria-label="Remove ${esc(it.file.name)}">${icon('close', 18)}</button></li>`).join('');
  const ready = items.some((i) => i.status === 'ready' || i.status === 'failed');
  $('#go').disabled = !ready;
  $('#zip').disabled = !items.some((i) => i.status === 'done');
  $('#clear').disabled = !items.length;
}
$('#queue').addEventListener('change', (e) => {
  const it = items.find((x) => x.id === +e.target.closest('[data-id]').dataset.id);
  if (e.target.matches('[data-to]')) it.to = e.target.value;
  if (e.target.matches('[data-sheet]')) it.sheet = +e.target.value;
  if (it.status === 'done') { it.status = 'ready'; it.out = null; }
  render();
});
$('#queue').addEventListener('click', (e) => {
  const li = e.target.closest('[data-id]'); if (!li) return;
  const idx = items.findIndex((x) => x.id === +li.dataset.id); const it = items[idx];
  if (e.target.closest('[data-rm]')) { items.splice(idx, 1); render(); }
  if (e.target.closest('[data-dl]')) download(it.out, it.outName);
  if (e.target.closest('[data-retry]')) busy(e.target.closest('button'), () => convertOne(it).then(render));
});
$('#q').addEventListener('input', (e) => { $('#q-v').textContent = e.target.value; });
$('#clear').addEventListener('click', () => { items.length = 0; render(); });

// ---- Converting ----
const EXT = { jpeg: 'jpg', png: 'png', webp: 'webp', csv: 'csv', xlsx: 'xlsx', json: 'json', pdf: 'pdf', docx: 'docx', txt: 'txt' };
async function convertOne(it) {
  it.status = 'working'; it.error = null; it.warnings = []; render();
  try {
    const base = slugName(it.file.name.replace(/\.[^.]+$/, ''), 'converted');
    let ext = EXT[it.to];
    if (DOC_KINDS.has(it.kind)) {
      const r = await convertDocument(it.kind, it.to, new Uint8Array(await it.file.arrayBuffer()), it.file.name, { page: localPaper() });
      it.out = r.blob; ext = r.ext; it.warnings = r.warnings;
    } else if (IMAGE_KINDS.has(it.kind) && it.to === 'pdf') {
      const r = await runJob('process', it.file, { type: 'image/jpeg', quality: $('#q').value / 100 });
      it.jpeg = new Uint8Array(await r.blob.arrayBuffer());
      it.out = jpegsToPdf([it.jpeg], base);
    } else if (IMAGE_KINDS.has(it.kind)) {
      const r = await runJob('process', it.file, { type: `image/${it.to}`, quality: $('#q').value / 100 });
      it.out = r.blob;
      if (r.alphaFlattened) it.warnings.push('Transparent areas were filled with white (JPG has no transparency).');
      if (it.kind === 'gif') it.warnings.push('Only the first frame of animated GIFs is converted.');
    } else {
      const bytes = new Uint8Array(await it.file.arrayBuffer()); // copy; original File is untouched
      const r = await call({ op: 'convert', kind: it.kind, to: it.to, bytes, sheet: it.sheet, protect: $('#protect').checked });
      it.out = new Blob([r.out], { type: r.mime }); it.warnings = r.warnings;
    }
    const sheetSuffix = it.sheets?.length > 1 ? '-' + slugName(it.sheets[it.sheet].name, 'sheet') : '';
    it.outName = `${base}${sheetSuffix}.${ext}`;
    it.status = 'done';
  } catch (e) {
    if (e.name === 'AbortError') { it.status = 'ready'; throw e; }
    it.status = 'failed'; it.error = e.message;
  }
}
let cancelled = false;
$('#go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
  cancelled = false; $('#cancel').hidden = false; $('#prog').hidden = false;
  const todo = items.filter((i) => i.status === 'ready' || i.status === 'failed');
  let n = 0;
  try {
    for (const it of todo) {
      if (cancelled) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
      await convertOne(it); n++;
      $('#prog span').style.width = `${(n / todo.length) * 100}%`; render();
    }
    // Several images → one PDF: combine the converted pages in queue order.
    const pdfImgs = todo.filter((i) => i.status === 'done' && IMAGE_KINDS.has(i.kind) && i.to === 'pdf' && i.jpeg);
    if ($('#combine').checked && !$('#combine-wrap').hidden && pdfImgs.length > 1) {
      const name = `${slugName(pdfImgs[0].file.name.replace(/\.[^.]+$/, ''), 'images')}-and-${pdfImgs.length - 1}-more.pdf`;
      const blob = jpegsToPdf(pdfImgs.map((i) => i.jpeg), 'Images');
      pdfImgs.forEach((i, k) => { i.out = k ? null : blob; i.outName = name; i.warnings = [k ? `Page ${k + 1} of ${name}` : `${pdfImgs.length} images combined into ${name}`]; });
      download(blob, name);
    }
    const failed = todo.filter((i) => i.status === 'failed').length;
    toast(failed ? `${todo.length - failed} converted, ${failed} failed — see the queue.` : `${todo.length} file(s) converted.`, { type: failed ? 'error' : 'info' });
    if (todo.length === 1 && todo[0].status === 'done' && todo[0].out) download(todo[0].out, todo[0].outName);
  } finally { $('#cancel').hidden = true; render(); }
}, { label: 'Converting…', retry: false }));
$('#cancel').addEventListener('click', () => { cancelled = true; cancelImages(); cancelData(); });
$('#zip').addEventListener('click', (e) => busy(e.currentTarget, async () => {
  const done = items.filter((i) => i.status === 'done' && i.out);
  const files = await Promise.all(done.map(async (i) => ({ name: i.outName, data: new Uint8Array(await i.out.arrayBuffer()), compress: !IMAGE_KINDS.has(i.kind) })));
  download(new Blob([await zip(files)], { type: 'application/zip' }), `riyeser-converted-${new Date().toISOString().slice(0, 10)}.zip`);
}));
setPair(pair.from, pair.to);
render();
