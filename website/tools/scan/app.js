import { mountShell, toolHeader, $, $$, download, busy, toast, confirmDialog, fmtDate, slugName, fmtBytes, localPaper, printDoc, onPrintKey } from '../assets/js/shell.js';
import { imagesToPdf } from '../assets/js/lib/pdf.js';
import { zip } from '../assets/js/lib/zip.js';
import { createStore, uid } from '../assets/js/lib/store.js';
import { engine as ocrEngine, recognize } from '../assets/js/lib/ocr.js';
import { warp, rotate, filter, outputSize, validQuad } from '../assets/js/lib/scanops.js';
import { esc } from '../assets/js/lib/sanitize.js';

mountShell({ tool: 'scan' });
$('#head').innerHTML = toolHeader('scan', [
  { i: 'bolt', b: 'Free to use', s: 'No account required' },
  { i: 'device', b: 'No upload', s: 'Processed on your device' },
  { i: 'file', b: 'PDF / JPG', s: 'No watermark' },
]);

const FULL = [[0, 0], [1, 0], [1, 1], [0, 1]];
const drafts = createStore('scan_drafts', 1);
const S = { pages: [], cur: null, stream: null };
// page: { id, original:Blob, corners, rot, mode, bri, con, jpeg:Blob|null, url, origUrl, text, confidence, w, h }

// ---------- Processing (worker with main-thread fallback) ----------
const workerOk = typeof OffscreenCanvas !== 'undefined' && typeof Worker !== 'undefined';
let worker = null; let seq = 0; const pending = new Map();
function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('../assets/js/scan-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => { const p = pending.get(e.data.id); pending.delete(e.data.id); e.data.ok ? p?.res(e.data) : p?.rej(new Error(e.data.error)); };
  worker.onerror = () => { for (const p of pending.values()) p.rej(new Error('Image processing failed — the photo may be too large.')); pending.clear(); worker = null; };
  return worker;
}
async function processPage(p) {
  const msg = { blob: p.original, corners: p.corners, rot: p.rot, mode: p.mode, brightness: p.bri, contrast: p.con };
  if (workerOk) return new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); getWorker().postMessage({ id, ...msg }); });
  // Fallback for browsers without OffscreenCanvas.
  const bmp = await createImageBitmap(p.original);
  const k = Math.min(1, 3000 / Math.max(bmp.width, bmp.height)); const W = Math.round(bmp.width * k), H = Math.round(bmp.height * k);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, W, H);
  let data = g.getImageData(0, 0, W, H).data; let w = W, h = H;
  const q = p.corners.map(([x, y]) => [x * W, y * H]);
  if (JSON.stringify(p.corners) !== JSON.stringify(FULL)) { if (!validQuad(q)) throw new Error('The crop corners cross over.'); [w, h] = outputSize(q, 2600); data = warp(data, W, H, q, w, h); }
  const r = rotate(data, w, h, p.rot); filter(r.data, r.width, r.height, p.mode, { brightness: p.bri, contrast: p.con });
  const o = document.createElement('canvas'); o.width = r.width; o.height = r.height; o.getContext('2d').putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
  const jpeg = await new Promise((res) => o.toBlob(res, 'image/jpeg', 0.88));
  return { jpeg, width: r.width, height: r.height };
}

// ---------- Capture ----------
async function addOriginal(blob, name = 'page') {
  if (S.pages.length >= 50) return toast('A scan can have up to 50 pages.', { type: 'error' });
  let oriented;
  try { // normalise orientation once so corners match what the user sees
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    const c = document.createElement('canvas'); const k = Math.min(1, 4000 / Math.max(bmp.width, bmp.height));
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    oriented = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
  } catch { return toast(`${name}: this image could not be opened.`, { type: 'error' }); }
  const p = { id: uid('p'), original: oriented, corners: structuredClone(FULL), rot: 0, mode: 'enhance', bri: 0, con: 0, jpeg: null, text: '', confidence: null };
  p.origUrl = URL.createObjectURL(oriented);
  S.pages.push(p);
  await apply(p);
  select(p.id);
}
$('#file-btn').addEventListener('click', () => $(matchMedia('(pointer: coarse)').matches ? '#file' : '#file-any').click());
for (const id of ['#file', '#file-any']) $(id).addEventListener('change', async (e) => { const fs = [...e.target.files]; e.target.value = ''; for (const f of fs) await addOriginal(f, f.name); });

$('#cam-btn').addEventListener('click', async () => {
  $('#cam-msg').innerHTML = '';
  if (!navigator.mediaDevices?.getUserMedia) return camFallback('This browser cannot open the camera here.');
  try {
    S.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false });
    $('#video').srcObject = S.stream; $('#camera').hidden = false; $('#ed-empty').hidden = true; $('#editor').hidden = true;
    $('#snap').focus();
  } catch (err) {
    camFallback(err.name === 'NotAllowedError' ? 'Camera permission was denied.' : err.name === 'NotFoundError' ? 'No camera was found.' : 'The camera could not be started.');
  }
});
function camFallback(reason) {
  $('#cam-msg').innerHTML = `<div class="alert warn small">${esc(reason)} You can still <button class="btn sm" type="button" id="fb-up">upload photos</button> taken with your camera app.</div>`;
  $('#fb-up').onclick = () => $('#file').click();
}
function stopCamera() { S.stream?.getTracks().forEach((t) => t.stop()); S.stream = null; $('#camera').hidden = true; render(); }
$('#cam-close').addEventListener('click', stopCamera);
$('#snap').addEventListener('click', (e) => busy(e.currentTarget, async () => {
  const v = $('#video'); const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
  await addOriginal(blob, 'camera');
  $('#camera').hidden = false; $('#editor').hidden = true;
  toast(`Page ${S.pages.length} captured`);
}, { label: 'Capturing…' }));

// ---------- Pages ----------
const cur = () => S.pages.find((p) => p.id === S.cur);
function select(id) { S.cur = id; render(); loadEditor(); }
function render() {
  $('#pcount').textContent = S.pages.length;
  $('#thumbs').innerHTML = S.pages.map((p, i) => `<button type="button" class="thumb" role="listitem" data-id="${p.id}" ${p.id === S.cur ? 'aria-current="true"' : ''} aria-label="Page ${i + 1}">
    <img src="${p.url || p.origUrl}" alt=""><span class="n">${i + 1}</span></button>`).join('');
  const has = S.pages.length > 0;
  $('#page-actions').hidden = !has;
  $('#export').disabled = $('#print').disabled = $('#save-draft').disabled = $('#new-scan').disabled = !has;
  if (!S.stream) { $('#ed-empty').hidden = has; $('#editor').hidden = !has; }
  const p = cur();
  $('#processed').hidden = !p?.url; $('#pv-empty').hidden = !!p?.url;
  if (p?.url) $('#processed').src = p.url;
  $('#text').value = p?.text || '';
}
$('#thumbs').addEventListener('click', (e) => { const t = e.target.closest('[data-id]'); if (t) { if (S.stream) stopCamera(); select(t.dataset.id); } });
function move(d) {
  const i = S.pages.findIndex((p) => p.id === S.cur); const j = i + d;
  if (i < 0 || j < 0 || j >= S.pages.length) return;
  [S.pages[i], S.pages[j]] = [S.pages[j], S.pages[i]]; render();
  $(`[data-id="${S.cur}"]`)?.focus();
  toast(`Moved to page ${j + 1}`);
}
$('#mv-up').addEventListener('click', () => move(-1));
$('#mv-dn').addEventListener('click', () => move(1));
$('#pg-del').addEventListener('click', async () => {
  if (!(await confirmDialog({ title: 'Delete this page?', confirm: 'Delete', danger: true }))) return;
  const i = S.pages.findIndex((p) => p.id === S.cur); const [p] = S.pages.splice(i, 1);
  release(p); S.cur = S.pages[Math.min(i, S.pages.length - 1)]?.id || null; render(); loadEditor();
});
function release(p) { if (p.url) URL.revokeObjectURL(p.url); if (p.origUrl) URL.revokeObjectURL(p.origUrl); }

// ---------- Editor: corners, rotate, filters ----------
const cropper = $('#cropper'); const img = $('#orig');
function loadEditor() {
  const p = cur(); if (!p) return;
  img.src = p.origUrl;
  $$('#filters button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.f === p.mode));
  $('#bri').value = p.bri; $('#con').value = p.con;
  img.onload = drawCorners;
  if (img.complete) drawCorners();
}
function drawCorners() {
  const p = cur(); if (!p) return;
  $$('.corner', cropper).forEach((c) => c.remove());
  const names = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
  p.corners.forEach(([x, y], i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'corner'; b.dataset.i = i;
    b.setAttribute('aria-label', `${names[i]} corner, ${Math.round(x * 100)}% across, ${Math.round(y * 100)}% down`);
    b.style.left = x * 100 + '%'; b.style.top = y * 100 + '%';
    cropper.append(b);
  });
  $('#poly').setAttribute('points', p.corners.map(([x, y]) => `${x * img.clientWidth},${y * img.clientHeight}`).join(' '));
}
let drag = null;
cropper.addEventListener('pointerdown', (e) => { const c = e.target.closest('.corner'); if (!c) return; e.preventDefault(); c.setPointerCapture(e.pointerId); drag = { i: +c.dataset.i, el: c }; });
cropper.addEventListener('pointermove', (e) => {
  if (!drag) return; const r = img.getBoundingClientRect(); const p = cur();
  p.corners[drag.i] = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  drag.el.style.left = p.corners[drag.i][0] * 100 + '%'; drag.el.style.top = p.corners[drag.i][1] * 100 + '%';
  $('#poly').setAttribute('points', p.corners.map(([x, y]) => `${x * img.clientWidth},${y * img.clientHeight}`).join(' '));
});
cropper.addEventListener('pointerup', () => { if (drag) { const i = drag.i; drag = null; drawCorners(); $(`.corner[data-i="${i}"]`)?.focus(); $('#apply-state').textContent = 'Changes not applied yet'; } });
cropper.addEventListener('keydown', (e) => {
  const c = e.target.closest('.corner'); if (!c) return;
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
  e.preventDefault(); const step = e.shiftKey ? 0.05 : 0.01; const p = cur(); const i = +c.dataset.i;
  p.corners[i] = [Math.min(1, Math.max(0, p.corners[i][0] + d[0] * step)), Math.min(1, Math.max(0, p.corners[i][1] + d[1] * step))];
  drawCorners(); $(`.corner[data-i="${i}"]`).focus(); $('#apply-state').textContent = 'Changes not applied yet';
});
window.addEventListener('resize', drawCorners);
$('#c-reset').addEventListener('click', () => { cur().corners = structuredClone(FULL); drawCorners(); $('#apply').click(); });
$('#r-l').addEventListener('click', () => { const p = cur(); p.rot = (p.rot + 270) % 360; $('#apply').click(); });
$('#r-r').addEventListener('click', () => { const p = cur(); p.rot = (p.rot + 90) % 360; $('#apply').click(); });
$('#filters').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (!b) return; cur().mode = b.dataset.f; $$('#filters button').forEach((x) => x.setAttribute('aria-pressed', x === b)); $('#apply').click(); });
$('#bri').addEventListener('change', (e) => { cur().bri = +e.target.value; $('#apply').click(); });
$('#con').addEventListener('change', (e) => { cur().con = +e.target.value; $('#apply').click(); });
async function apply(p) {
  const r = await processPage(p);
  if (p.url) URL.revokeObjectURL(p.url);
  p.jpeg = r.jpeg; p.w = r.width; p.h = r.height; p.url = URL.createObjectURL(r.jpeg);
}
$('#apply').addEventListener('click', (e) => busy(e.currentTarget, async () => {
  const p = cur(); await apply(p); render(); $('#apply-state').textContent = `Applied · ${p.w}×${p.h} · ${fmtBytes(p.jpeg.size)}`;
}, { label: 'Processing…' }));

// ---------- OCR ----------
const eng = await ocrEngine();
if (eng.name) $('#lang').innerHTML = eng.languages.map((l) => `<option value="${esc(l.code)}">${esc(l.label)}</option>`).join('');
else { $('#lang').innerHTML = '<option>Not available</option>'; $('#lang').disabled = true; $('#ocr').disabled = true;
  $('#ocr-msg').innerHTML = '<div class="alert info small">Automatic text recognition is not available in this browser. You can type or paste the page text below and export it as TXT.</div>'; }
$('#text').addEventListener('input', (e) => { const p = cur(); if (p) p.text = e.target.value; });
$('#ocr').addEventListener('click', (e) => busy(e.currentTarget, async () => {
  const p = cur(); if (!p?.jpeg) return;
  const r = await recognize(p.jpeg, $('#lang').value);
  p.text = r.text; p.confidence = r.confidence; $('#text').value = r.text;
  const low = r.confidence != null && r.confidence < 70;
  $('#ocr-msg').innerHTML = !r.text.trim() ? '<div class="alert warn small">No text was found. Try the Black &amp; white filter, better light, or straighten the page.</div>'
    : low ? `<div class="alert warn small">Low confidence (${Math.round(r.confidence)}%). Check the text carefully — retake the photo in better light if needed.</div>`
    : `<div class="alert ok small">Text read${r.confidence != null ? ` (${Math.round(r.confidence)}% confidence)` : ''}. Check it before relying on it.</div>`;
}, { label: 'Reading…' }));

// ---------- Export ----------
const baseName = () => slugName($('#pname').value, 'scan');
$('#export').addEventListener('click', (e) => busy(e.currentTarget, async () => {
  if (S.pages.some((p) => !p.jpeg)) throw new Error('Some pages are still processing. Try again in a moment.');
  const fmt = $('#fmt').value;
  if (fmt === 'pdf') {
    const pdf = imagesToPdf(await Promise.all(S.pages.map(async (p) => ({ jpeg: new Uint8Array(await p.jpeg.arrayBuffer()) }))), { title: baseName(), page: localPaper() });
    download(new Blob([pdf], { type: 'application/pdf' }), baseName() + '.pdf');
  } else if (fmt === 'jpg') {
    if (S.pages.length === 1) download(S.pages[0].jpeg, baseName() + '.jpg');
    else download(new Blob([await zip(await Promise.all(S.pages.map(async (p, i) => ({ name: `${baseName()}-page-${String(i + 1).padStart(2, '0')}.jpg`, data: new Uint8Array(await p.jpeg.arrayBuffer()), compress: false }))))], { type: 'application/zip' }), baseName() + '-jpg.zip');
  } else {
    const txt = S.pages.map((p, i) => `--- Page ${i + 1} ---\n${p.text || ''}`).join('\n\n');
    if (!S.pages.some((p) => p.text?.trim())) throw new Error('There is no text yet. Use “Read text” or type the text for each page.');
    download(new Blob([txt], { type: 'text/plain;charset=utf-8' }), baseName() + '.txt');
  }
  toast('Scan exported', { action: { label: 'Start new scan', onClick: () => clearScan(true) } });
}, { label: 'Exporting…' }));
// Print: every page on its own sheet, as large as fits, in the order shown.
const PRINT_CSS = `@page { margin: 8mm; }
  #print-area .sp { height: 100vh; display: flex; align-items: center; justify-content: center; break-after: page; break-inside: avoid; overflow: hidden; }
  #print-area .sp:last-child { break-after: auto; }
  #print-area .sp img { display: block; max-width: 100%; max-height: 100%; object-fit: contain; }`;
async function printScan() {
  if (!S.pages.length) return;
  if (S.pages.some((p) => !p.url)) return toast('Some pages are still processing. Try again in a moment.', { type: 'error' });
  await printDoc({ title: baseName(), css: PRINT_CSS, html: S.pages.map((p, i) => `<div class="sp"><img src="${p.url}" alt="Page ${i + 1}"></div>`).join('') });
}
$('#print').addEventListener('click', printScan);
onPrintKey(printScan, () => S.pages.length > 0);
async function clearScan(skipConfirm = false) {
  if (!skipConfirm && !(await confirmDialog({ title: 'Start a new scan?', body: 'Pages that are not exported or saved as a draft will be discarded.', confirm: 'Start new scan', danger: true }))) return;
  S.pages.forEach(release); S.pages = []; S.cur = null; $('#text').value = ''; render();
}
$('#new-scan').addEventListener('click', () => clearScan());

// ---------- Drafts (explicit, local only) ----------
async function renderDrafts() {
  let list = [];
  try { list = (await drafts.all()).sort((a, b) => b.updated_at.localeCompare(a.updated_at)); } catch { /* storage unavailable */ }
  $('#drafts').innerHTML = list.length ? list.map((d) => `<li class="list-item" data-d="${d.id}"><div class="grow"><div class="truncate small"><b>${esc(d.payload.name)}</b></div><div class="small muted">${d.payload.pages.length} page(s) · ${fmtDate(d.updated_at, { dateStyle: 'short', timeStyle: 'short' })}</div></div>
    <button class="btn sm" data-open>Open</button><button class="icon-btn" data-del aria-label="Delete draft ${esc(d.payload.name)}">✕</button></li>`).join('') : '<li class="small muted">No saved drafts.</li>';
}
$('#save-draft').addEventListener('click', (e) => busy(e.currentTarget, async () => {
  const id = S.draftId || uid('d');
  await drafts.put(id, { name: $('#pname').value || 'Scan', pages: S.pages.map(({ original, corners, rot, mode, bri, con, text }) => ({ original, corners, rot, mode, bri, con, text })) });
  S.draftId = id; renderDrafts(); toast('Draft saved in this browser');
}, { label: 'Saving…' }));
$('#drafts').addEventListener('click', async (e) => {
  const li = e.target.closest('[data-d]'); if (!li) return;
  if (e.target.closest('[data-del]')) { if (await confirmDialog({ title: 'Delete this draft?', confirm: 'Delete', danger: true })) { await drafts.delete(li.dataset.d); renderDrafts(); } return; }
  if (e.target.closest('[data-open]')) {
    if (S.pages.length && !(await confirmDialog({ title: 'Open draft?', body: 'The current pages will be replaced.', confirm: 'Open' }))) return;
    const d = await drafts.get(li.dataset.d);
    S.pages.forEach(release); S.pages = [];
    for (const p of d.payload.pages) { const pg = { id: uid('p'), ...p, jpeg: null, origUrl: URL.createObjectURL(p.original) }; S.pages.push(pg); await apply(pg); }
    S.draftId = d.id; $('#pname').value = d.payload.name; select(S.pages[0]?.id);
  }
});
window.addEventListener('pagehide', () => { S.stream?.getTracks().forEach((t) => t.stop()); });
renderDrafts();
render();
