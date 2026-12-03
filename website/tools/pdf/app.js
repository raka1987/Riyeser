// Riyeser PDF: the free PDF viewer. Opens a PDF on this device (nothing is uploaded) with pdf.js, the same copy the
// Convert tool uses: pages drawn as you scroll, zoom, rotate, find text, select and copy words, print and save a copy.
// Signing, filling in and editing are Riyeser PDF Plus for Windows (a Pro Tools program).
import { mountShell, toolHeader, $, download, toast, promptDialog, fmtBytes, fmtDate, slugName } from '../assets/js/shell.js';

mountShell({ tool: 'pdf' });
$('#head').innerHTML = toolHeader('pdf', [
  { i: 'bolt', b: 'Free to use', s: 'No account required' },
  { i: 'device', b: 'No upload', s: 'Opens on your device' },
  { i: 'search', b: 'Find & copy', s: 'Search the words' },
]);

let lib = null;
async function pdfjs() {
  if (lib) return lib;
  lib = await import(new URL('../assets/vendor/pdfjs/pdf.min.mjs', import.meta.url).href);
  lib.GlobalWorkerOptions.workerSrc = new URL('../assets/vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  return lib;
}

const MAX_SIZE = 500 * 1024 * 1024;
const S = { doc: null, task: null, bytes: null, name: '', size: 0, zoom: 'width', scale: 1, rotation: 0, pages: [], cur: 1,
  texts: [], find: { q: '', hits: [], i: -1 }, gen: 0 };
const stage = $('#stage'), pagesEl = $('#pages');
const controls = ['#prev', '#next', '#page', '#zoom', '#zoom-in', '#zoom-out', '#rotate', '#find', '#find-prev', '#find-next', '#print', '#save-copy', '#close-doc'];
const enable = (on) => controls.forEach((s) => { $(s).disabled = !on; });

// ---------- Opening ----------
$('#open-btn').addEventListener('click', () => $('#file').click());
$('#drop').addEventListener('click', () => $('#file').click());
$('#drop').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file').click(); } });
$('#file').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) openFile(f); });
for (const el of [stage, $('#drop')]) {
  el.addEventListener('dragover', (e) => { e.preventDefault(); $('#drop').classList.add('over'); });
  el.addEventListener('dragleave', () => $('#drop').classList.remove('over'));
  el.addEventListener('drop', (e) => { e.preventDefault(); $('#drop').classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) openFile(f); });
}
// Installed app: "Open with Riyeser PDF" from the computer's files (manifest file_handlers).
if ('launchQueue' in window) window.launchQueue.setConsumer(async (p) => { const h = p.files?.[0]; if (h) openFile(await h.getFile()); });

async function openFile(file) {
  if (file.size > MAX_SIZE) return toast(`That file is ${fmtBytes(file.size)}. The viewer opens PDFs up to ${fmtBytes(MAX_SIZE)}.`, { type: 'error' });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.subarray(0, 1024)).indexOf('%PDF-') < 0) return toast(`${file.name} isn't a PDF. Choose a .pdf file — to turn other files into PDFs, use Riyeser Convert.`, { type: 'error', timeout: 8000 });
  await openBytes(bytes, file.name, file.size, file.lastModified);
}

async function openBytes(bytes, name, size, modified, password) {
  const L = await pdfjs();
  await closeDoc(false);
  const gen = ++S.gen;
  stage.setAttribute('aria-busy', 'true');
  try {
    const task = L.getDocument({ data: bytes.slice(), password, isEvalSupported: false, enableXfa: false,
      cMapUrl: new URL('../assets/vendor/pdfjs/cmaps/', import.meta.url).href, cMapPacked: true,
      standardFontDataUrl: new URL('../assets/vendor/pdfjs/standard_fonts/', import.meta.url).href });
    S.task = task;
    const doc = await task.promise;
    if (gen !== S.gen) { doc.destroy(); return; }
    Object.assign(S, { doc, bytes, name, size, rotation: 0, cur: 1, texts: [], find: { q: '', hits: [], i: -1 } });
    document.title = `${name} — Riyeser PDF`;
    $('#empty').hidden = true; pagesEl.hidden = false;
    $('#page-count').textContent = doc.numPages; $('#page').max = doc.numPages;
    enable(true);
    await layout();
    showInfo(modified);
    stage.focus({ preventScroll: true });
  } catch (e) {
    if (e?.name === 'PasswordException') {
      const pw = await promptDialog({ title: e.code === 2 ? 'Wrong password — try again' : 'This PDF has a password', label: `Password for ${name}`, type: 'password', confirm: 'Open' });
      if (pw) return openBytes(bytes, name, size, modified, pw);
      return toast('The PDF was not opened.');
    }
    console.error(e);
    toast(`${name} could not be opened. It may be damaged, or not really a PDF.`, { type: 'error', timeout: 8000 });
    await closeDoc(true);
  } finally { stage.removeAttribute('aria-busy'); }
}

async function closeDoc(reset = true) {
  S.gen++;
  observer.disconnect();
  for (const p of S.pages) p.task?.cancel?.();
  S.pages = []; pagesEl.innerHTML = '';
  if (S.doc) { try { await S.doc.destroy(); } catch { /* already closed */ } }
  S.doc = null; S.task = null;
  if (reset) {
    S.bytes = null; enable(false); $('#empty').hidden = false; pagesEl.hidden = true;
    $('#page-count').textContent = '0'; $('#page').value = 1; $('#find').value = ''; $('#find-status').textContent = '';
    $('#doc-info').hidden = true; $('#doc-none').hidden = false; document.title = 'Riyeser PDF';
  }
}
$('#close-doc').addEventListener('click', () => closeDoc(true));

// ---------- Layout: a placeholder per page, drawn when it scrolls into view ----------
const observer = new IntersectionObserver((entries) => {
  for (const en of entries) if (en.isIntersecting) draw(S.pages[+en.target.dataset.n - 1]);
}, { root: stage, rootMargin: '600px 0px' });
const pageObs = new IntersectionObserver((entries) => {
  // Current page = the one filling most of the view.
  let best = null; for (const en of entries) if (en.isIntersecting && (!best || en.intersectionRatio > best.intersectionRatio)) best = en;
  if (best) setCur(+best.target.dataset.n, false);
}, { root: stage, threshold: [0.25, 0.5, 0.75] });

async function scaleFor(page) {
  const vp = page.getViewport({ scale: 1, rotation: S.rotation });
  const avail = stage.clientWidth - 36;
  if (S.zoom === 'width') return Math.max(0.25, Math.min(4, avail / vp.width));
  if (S.zoom === 'page') return Math.max(0.25, Math.min(4, avail / vp.width, (stage.clientHeight - 48) / vp.height));
  return +S.zoom;
}

async function layout() {
  const doc = S.doc; if (!doc) return;
  const gen = S.gen; const keep = S.cur;
  observer.disconnect(); pageObs.disconnect();
  for (const p of S.pages) p.task?.cancel?.();
  pagesEl.innerHTML = ''; S.pages = [];
  const first = await doc.getPage(1); if (gen !== S.gen) return;
  S.scale = await scaleFor(first);
  syncZoomLabel();
  for (let n = 1; n <= doc.numPages; n++) {
    const el = document.createElement('div'); el.className = 'pdf-page'; el.dataset.n = n;
    el.setAttribute('role', 'region'); el.setAttribute('aria-label', `Page ${n} of ${doc.numPages}`);
    // Size from page 1 until each page is measured (most PDFs have one page size).
    const vp = first.getViewport({ scale: S.scale, rotation: S.rotation });
    el.style.width = `${Math.floor(vp.width)}px`; el.style.height = `${Math.floor(vp.height)}px`;
    el.innerHTML = `<span class="pno" aria-hidden="true">${n}</span>`;
    pagesEl.append(el);
    S.pages.push({ n, el, drawn: false, task: null });
    observer.observe(el); pageObs.observe(el);
  }
  goTo(keep, false);
}

async function draw(p) {
  if (!p || p.drawn || !S.doc) return;
  p.drawn = true; const gen = S.gen;
  try {
    const page = await S.doc.getPage(p.n); if (gen !== S.gen) return;
    const vp = page.getViewport({ scale: S.scale, rotation: S.rotation });
    p.el.style.width = `${Math.floor(vp.width)}px`; p.el.style.height = `${Math.floor(vp.height)}px`;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width * ratio); canvas.height = Math.floor(vp.height * ratio);
    canvas.setAttribute('aria-hidden', 'true');
    p.task = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null });
    await p.task.promise; if (gen !== S.gen) return;
    p.el.prepend(canvas);
    // Words over the page, so they can be selected, copied and found.
    const tl = document.createElement('div'); tl.className = 'textLayer';
    tl.style.setProperty('--total-scale-factor', S.scale); tl.style.setProperty('--scale-factor', S.scale);
    p.el.append(tl);
    const L = await pdfjs();
    const layer = new L.TextLayer({ textContentSource: page.streamTextContent(), container: tl, viewport: vp });
    await layer.render(); if (gen !== S.gen) return;
    p.spans = [...tl.querySelectorAll('span')];
    markHits(p);
  } catch (e) {
    if (e?.name !== 'RenderingCancelledException') { console.error(e); p.el.insertAdjacentHTML('afterbegin', '<p class="small muted" style="padding:16px">This page could not be shown.</p>'); }
  }
}

// ---------- Paging and zoom ----------
function setCur(n, scroll = true) {
  if (!S.doc) return;
  S.cur = Math.min(Math.max(1, n), S.doc.numPages);
  $('#page').value = S.cur;
  $('#prev').disabled = S.cur <= 1; $('#next').disabled = S.cur >= S.doc.numPages;
  if (scroll) goTo(S.cur);
}
function goTo(n, smooth = true) {
  const p = S.pages[n - 1]; if (!p) return;
  stage.scrollTo({ top: p.el.offsetTop - pagesEl.offsetTop, behavior: smooth ? 'smooth' : 'auto' });
  S.cur = n; $('#page').value = n; $('#prev').disabled = n <= 1; $('#next').disabled = n >= S.doc.numPages;
}
$('#prev').addEventListener('click', () => setCur(S.cur - 1));
$('#next').addEventListener('click', () => setCur(S.cur + 1));
$('#page').addEventListener('change', (e) => setCur(+e.target.value || 1));
stage.addEventListener('keydown', (e) => {
  if (!S.doc || e.target !== stage) return;
  if (e.key === 'PageDown' || e.key === 'ArrowRight') { e.preventDefault(); setCur(S.cur + 1); }
  if (e.key === 'PageUp' || e.key === 'ArrowLeft') { e.preventDefault(); setCur(S.cur - 1); }
  if (e.key === 'Home') { e.preventDefault(); setCur(1); }
  if (e.key === 'End') { e.preventDefault(); setCur(S.doc.numPages); }
});
const STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
function syncZoomLabel() {
  const z = $('#zoom'); const pct = Math.round(S.scale * 100);
  let o = [...z.options].find((x) => x.value === String(S.zoom));
  if (!o) { o = z.querySelector('[data-custom]') || z.appendChild(Object.assign(document.createElement('option'), { hidden: true })); o.dataset.custom = '1'; o.value = String(S.zoom); }
  if (o.dataset.custom) o.textContent = `${pct}%`;
  z.value = o.value;
}
const setZoom = (z) => { S.zoom = z; layout(); };
$('#zoom').addEventListener('change', (e) => setZoom(e.target.value));
$('#zoom-in').addEventListener('click', () => setZoom(String(STEPS.find((s) => s > S.scale + 0.01) || 4)));
$('#zoom-out').addEventListener('click', () => setZoom(String([...STEPS].reverse().find((s) => s < S.scale - 0.01) || 0.25)));
$('#rotate').addEventListener('click', () => { S.rotation = (S.rotation + 90) % 360; layout(); });
let rz; window.addEventListener('resize', () => { if (!S.doc || !['width', 'page'].includes(S.zoom)) return; clearTimeout(rz); rz = setTimeout(layout, 200); });
stage.addEventListener('wheel', (e) => { if (!S.doc || !(e.ctrlKey || e.metaKey)) return; e.preventDefault(); $(e.deltaY < 0 ? '#zoom-in' : '#zoom-out').click(); }, { passive: false });

// ---------- Find ----------
async function pageText(n) {
  if (S.texts[n - 1] != null) return S.texts[n - 1];
  const page = await S.doc.getPage(n);
  const tc = await page.getTextContent();
  return (S.texts[n - 1] = tc.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').toLowerCase());
}
async function runFind(dir) {
  const q = $('#find').value.trim().toLowerCase();
  if (!S.doc || !q) { $('#find-status').textContent = ''; clearHits(); return; }
  if (q !== S.find.q) {
    S.find = { q, hits: [], i: -1 };
    $('#find-status').textContent = 'Searching…';
    const gen = S.gen;
    for (let n = 1; n <= S.doc.numPages; n++) {
      const t = await pageText(n); if (gen !== S.gen || q !== S.find.q) return;
      let at = t.indexOf(q); while (at >= 0) { S.find.hits.push(n); at = t.indexOf(q, at + q.length); }
    }
    S.pages.forEach(markHits);
  }
  const k = S.find.hits.length;
  if (!k) { $('#find-status').textContent = 'Not found'; return; }
  S.find.i = (S.find.i + (dir < 0 ? -1 : 1) + k) % k;
  const n = S.find.hits[S.find.i];
  $('#find-status').textContent = `${S.find.i + 1} of ${k}`;
  goTo(n);
  await draw(S.pages[n - 1]);
  S.pages.forEach(markHits);
}
function clearHits() { S.pages.forEach((p) => p.spans?.forEach((s) => s.classList.remove('hit', 'cur'))); }
function markHits(p) {
  if (!p?.spans) return;
  const q = S.find.q;
  const curPage = S.find.hits[S.find.i];
  let first = true;
  for (const s of p.spans) {
    const on = !!q && s.textContent.toLowerCase().includes(q);
    s.classList.toggle('hit', on);
    s.classList.toggle('cur', on && p.n === curPage && first);
    if (on && p.n === curPage) first = false;
  }
}
$('#find-form').addEventListener('submit', (e) => { e.preventDefault(); runFind(1); });
$('#find-prev').addEventListener('click', () => runFind(-1));
$('#find').addEventListener('input', () => { if (!$('#find').value.trim()) { S.find = { q: '', hits: [], i: -1 }; clearHits(); $('#find-status').textContent = ''; } });
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && S.doc) { e.preventDefault(); $('#find').focus(); $('#find').select(); } });

// ---------- Details, print, save ----------
async function showInfo(modified) {
  const m = await S.doc.getMetadata().catch(() => ({}));
  const i = m.info || {};
  const L = await pdfjs();
  const when = (d) => { try { const x = L.PDFDateString.toDateObject(d); return x ? fmtDate(x.toISOString()) : ''; } catch { return ''; } };
  const rows = [['File', S.name], ['Size', fmtBytes(S.size)], ['Pages', S.doc.numPages], ['Title', i.Title], ['Author', i.Author],
    ['Created', when(i.CreationDate)], ['Changed', when(i.ModDate) || (modified ? fmtDate(new Date(modified).toISOString()) : '')], ['Made with', i.Producer || i.Creator], ['PDF version', i.PDFFormatVersion]];
  const dl = $('#doc-info'); dl.innerHTML = '';
  for (const [k, v] of rows) if (v != null && v !== '') { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = String(v); dl.append(dt, dd); }
  dl.hidden = false; $('#doc-none').hidden = true;
}
$('#save-copy').addEventListener('click', () => { if (S.bytes) download(new Blob([S.bytes], { type: 'application/pdf' }), slugName(S.name, 'document.pdf').replace(/(\.pdf)?$/i, '.pdf')); });
$('#print').addEventListener('click', async (e) => {
  if (!S.doc) return;
  const btn = e.currentTarget; const label = btn.textContent; btn.disabled = true;
  const out = $('#print-pages'); out.innerHTML = '';
  try {
    for (let n = 1; n <= S.doc.numPages; n++) {
      btn.textContent = `Preparing page ${n} of ${S.doc.numPages}…`;
      const page = await S.doc.getPage(n);
      const vp = page.getViewport({ scale: 2, rotation: S.rotation }); // about 150 dpi
      const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp }).promise;
      const img = new Image(); img.src = c.toDataURL('image/jpeg', 0.92); img.alt = '';
      out.append(img);
    }
    await Promise.all([...out.images || out.querySelectorAll('img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; }))));
    window.print();
  } catch (err) { console.error(err); toast('The PDF could not be printed.', { type: 'error' }); }
  finally { btn.textContent = label; btn.disabled = false; setTimeout(() => { out.innerHTML = ''; }, 1000); }
});
window.addEventListener('beforeunload', () => { S.doc?.destroy(); });
