import { mountShell, toolHeader, $, $$, download, busy, toast, dropzone, fmtBytes, slugName, confirmDialog } from '../assets/js/shell.js';
import { runJob, cancelAll } from '../assets/js/lib/imagejob.js';
import { plan, extFor, LIMITS } from '../assets/js/lib/imageops.js';
import { zip } from '../assets/js/lib/zip.js';
import { esc } from '../assets/js/lib/sanitize.js';

mountShell({ tool: 'image' });
$('#head').innerHTML = toolHeader('image', [
  { i: 'bolt', b: 'Free to use', s: 'No account required' },
  { i: 'device', b: 'No upload', s: 'Processed on your device' },
  { i: 'download', b: 'Batch ZIP', s: 'Resize many at once' },
]);

const ACCEPT = /^image\/(jpeg|png|webp|gif|bmp|avif|heic|heif)$/;
const S = {
  files: [], // {file, width, height, url}
  by: 'px', width: '', height: '', lock: true, pct: 50,
  crop: null, aspect: 'free', rotate: 0, flipH: false,
  fmt: 'same', quality: 0.85, targetKB: '',
  result: null, // {blob,width,height}
};

// ---------- Upload ----------
dropzone($('#drop'), $('#file'), loadFiles);
async function loadFiles(list) {
  const imgs = list.filter((f) => ACCEPT.test(f.type) || /\.(heic|heif)$/i.test(f.name));
  if (imgs.length < list.length) toast(`${list.length - imgs.length} file(s) skipped — not a supported image.`, { type: 'error' });
  if (!imgs.length) return;
  if (imgs.length > 200) return toast('Batch is limited to 200 images at a time.', { type: 'error' });
  const total = imgs.reduce((a, f) => a + f.size, 0);
  if (total > 1.5 * 1024 ** 3) return toast('These files total more than 1.5 GB — process them in smaller batches.', { type: 'error' });
  clearAll(false);
  $('#drop').setAttribute('aria-busy', 'true');
  for (const file of imgs) {
    try {
      const { width, height } = await runJob('probe', file);
      S.files.push({ file, width, height, url: URL.createObjectURL(file), status: 'ready' });
    } catch (e) { toast(`${file.name}: ${e.message}`, { type: 'error' }); }
  }
  $('#drop').removeAttribute('aria-busy');
  if (!S.files.length) return;
  $('#editor').hidden = false;
  $('[data-mode=resize]').click();
  const f = S.files[0];
  S.width = String(f.width); S.height = String(f.height);
  $('#w').value = S.width; $('#h').value = S.height;
  const batch = S.files.length > 1;
  $('#count').textContent = batch ? `${S.files.length} images` : `${f.width} × ${f.height}`;
  $('[data-mode=crop]').disabled = batch;
  $('[data-mode=crop]').title = batch ? 'Cropping is available for single images' : '';
  $('#single').hidden = batch; $('#batch').hidden = !batch;
  $('#src-img').src = f.url;
  $('#src-img').onload = () => resetCrop();
  renderPresets(); renderBatch(); schedule();
  $('#dl').textContent = batch ? `Download ${S.files.length} images (ZIP)` : 'Download';
  $('#editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function clearAll(resetUi = true) {
  cancelAll();
  S.files.forEach((f) => URL.revokeObjectURL(f.url));
  S.files = []; S.crop = null; S.rotate = 0; S.flipH = false; S.result = null;
  if (S.afterUrl) { URL.revokeObjectURL(S.afterUrl); S.afterUrl = null; }
  if (resetUi) { $('#editor').hidden = true; $('#msg').innerHTML = ''; $('#drop').focus(); }
}
$('#clear').addEventListener('click', async () => { if (await confirmDialog({ title: 'Start over?', body: 'Your settings will be cleared. Original files are not affected.', confirm: 'Start over' })) clearAll(); });

// ---------- Mode tabs ----------
$('#modes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]'); if (!b || b.disabled) return;
  $$('#modes [role=tab]').forEach((t) => t.setAttribute('aria-selected', t === b));
  $$('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.mode; });
  if (b.dataset.mode === 'crop') requestAnimationFrame(drawBox);
});
$('#modes').addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const tabs = $$('#modes [role=tab]').filter((t) => !t.disabled); const i = tabs.indexOf(document.activeElement);
  const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]; n.focus(); n.click();
});

// ---------- Resize ----------
$$('[data-by]').forEach((b) => b.addEventListener('click', () => {
  S.by = b.dataset.by; $$('[data-by]').forEach((x) => x.setAttribute('aria-pressed', x === b));
  $('#by-px').hidden = S.by !== 'px'; $('#by-pct').hidden = S.by !== 'pct'; schedule();
}));
const baseDims = () => {
  const f = S.files[0]; if (!f) return [1, 1];
  const c = S.crop || { w: f.width, h: f.height };
  return S.rotate % 180 ? [c.h, c.w] : [c.w, c.h];
};
$('#w').addEventListener('input', () => {
  S.width = $('#w').value;
  if (S.lock && +S.width > 0) { const [bw, bh] = baseDims(); S.height = String(Math.max(1, Math.round(bh * S.width / bw))); $('#h').value = S.height; }
  schedule();
});
$('#h').addEventListener('input', () => {
  S.height = $('#h').value;
  if (S.lock && +S.height > 0) { const [bw, bh] = baseDims(); S.width = String(Math.max(1, Math.round(bw * S.height / bh))); $('#w').value = S.width; }
  schedule();
});
$('#lock').addEventListener('change', (e) => { S.lock = e.target.checked; });
$('#pct').addEventListener('input', (e) => { S.pct = e.target.value; schedule(); });
function renderPresets() {
  const p = [['Web 1920', 1920], ['Web 1200', 1200], ['Product 1000²', 1000, 1000], ['Thumbnail 400', 400]];
  $('#presets').innerHTML = p.map(([l, w, h]) => `<button type="button" class="btn sm" data-pw="${w}" data-ph="${h || ''}">${l}</button>`).join('');
}
$('#presets').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pw]'); if (!b) return;
  S.by = 'px'; $('[data-by=px]').click();
  const [bw, bh] = baseDims();
  if (b.dataset.ph) { S.width = b.dataset.pw; S.height = b.dataset.ph; S.lock = false; $('#lock').checked = false; }
  else { S.width = b.dataset.pw; S.height = String(Math.round(bh * b.dataset.pw / bw)); }
  $('#w').value = S.width; $('#h').value = S.height; schedule();
});

// ---------- Crop ----------
const box = $('#box'), img = $('#src-img');
function resetCrop() { S.crop = null; S.aspect = 'free'; $$('#aspects button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.ar === 'free')); drawBox(); }
function cropOrFull() { const f = S.files[0]; return S.crop || { x: 0, y: 0, w: f.width, h: f.height }; }
function drawBox() {
  const f = S.files[0]; if (!f || !img.clientWidth) return;
  const k = img.clientWidth / f.width; const c = cropOrFull();
  Object.assign(box.style, { left: c.x * k + 'px', top: c.y * k + 'px', width: c.w * k + 'px', height: c.h * k + 'px' });
  box.setAttribute('aria-valuetext', `Crop ${Math.round(c.w)} by ${Math.round(c.h)} pixels at ${Math.round(c.x)}, ${Math.round(c.y)}`);
}
function setCrop(c) {
  const f = S.files[0];
  c.w = Math.max(16, Math.min(c.w, f.width)); c.h = Math.max(16, Math.min(c.h, f.height));
  c.x = Math.max(0, Math.min(c.x, f.width - c.w)); c.y = Math.max(0, Math.min(c.y, f.height - c.h));
  S.crop = { x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.w), h: Math.round(c.h) };
  drawBox(); syncDimsFromCrop(); schedule();
}
function syncDimsFromCrop() { const [bw, bh] = baseDims(); S.width = String(bw); S.height = String(bh); $('#w').value = bw; $('#h').value = bh; S.lock = true; $('#lock').checked = true; }
$('#aspects').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ar]'); if (!b) return;
  S.aspect = b.dataset.ar; $$('#aspects button').forEach((x) => x.setAttribute('aria-pressed', x === b));
  if (S.aspect === 'free') return;
  const f = S.files[0]; const ar = +S.aspect;
  let w = f.width, h = Math.round(w / ar);
  if (h > f.height) { h = f.height; w = Math.round(h * ar); }
  setCrop({ x: (f.width - w) / 2, y: (f.height - h) / 2, w, h });
});
let drag = null;
box.addEventListener('pointerdown', (e) => {
  e.preventDefault(); box.setPointerCapture(e.pointerId);
  drag = { h: e.target.dataset.h || 'move', x0: e.clientX, y0: e.clientY, c: { ...cropOrFull() }, k: S.files[0].width / img.clientWidth };
});
box.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = (e.clientX - drag.x0) * drag.k, dy = (e.clientY - drag.y0) * drag.k; const c = { ...drag.c };
  if (drag.h === 'move') { c.x += dx; c.y += dy; }
  else {
    if (drag.h.includes('w')) { c.x += dx; c.w -= dx; } if (drag.h.includes('e')) c.w += dx;
    if (drag.h.includes('n')) { c.y += dy; c.h -= dy; } if (drag.h.includes('s')) c.h += dy;
    if (S.aspect !== 'free') { const ar = +S.aspect; const nh = c.w / ar; if (drag.h.includes('n')) c.y += c.h - nh; c.h = nh; }
  }
  setCrop(c);
});
box.addEventListener('pointerup', () => { drag = null; });
box.addEventListener('keydown', (e) => {
  const step = e.altKey ? 1 : 10; const c = { ...cropOrFull() };
  const map = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (!map[e.key]) return; e.preventDefault();
  const [dx, dy] = map[e.key];
  if (e.shiftKey) { c.w += dx; c.h = S.aspect !== 'free' ? c.w / +S.aspect : c.h + dy; } else { c.x += dx; c.y += dy; }
  setCrop(c);
});
window.addEventListener('resize', drawBox);
$('#crop-reset').addEventListener('click', () => { resetCrop(); syncDimsFromCrop(); schedule(); });
$('#rot-l').addEventListener('click', () => { S.rotate = (S.rotate + 270) % 360; syncDimsFromCrop(); schedule(); });
$('#rot-r').addEventListener('click', () => { S.rotate = (S.rotate + 90) % 360; syncDimsFromCrop(); schedule(); });
$('#flip').addEventListener('click', () => { S.flipH = !S.flipH; schedule(); });

// ---------- Format ----------
$('#fmt').addEventListener('change', (e) => { S.fmt = e.target.value; $('#q-wrap').hidden = S.fmt === 'image/png'; schedule(); });
$('#q').addEventListener('input', (e) => { S.quality = e.target.value / 100; $('#q-v').textContent = e.target.value; schedule(); });
$('#target').addEventListener('input', (e) => { S.targetKB = e.target.value; schedule(); });

// ---------- Processing ----------
function outType(file) {
  if (S.fmt !== 'same') return S.fmt;
  return ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? file.type : 'image/png';
}
function optsFor(f, single) {
  const o = { type: outType(f.file), quality: S.quality, rotate: S.rotate, flipH: S.flipH, lock: S.lock };
  if (single && S.crop) o.crop = S.crop;
  if (S.by === 'pct') {
    const p = Math.max(1, Math.min(400, +S.pct || 100)) / 100;
    const c = o.crop || { w: f.width, h: f.height }; const [bw, bh] = S.rotate % 180 ? [c.h, c.w] : [c.w, c.h];
    o.width = Math.max(1, Math.round(bw * p)); o.height = Math.max(1, Math.round(bh * p));
  } else if (single) { o.width = +S.width || undefined; o.height = +S.height || undefined; }
  else { // batch: fit within the requested box keeping each image's own ratio
    const W = +S.width || 0, H = +S.height || 0; const [bw, bh] = S.rotate % 180 ? [f.height, f.width] : [f.width, f.height];
    if (W || H) { const k = Math.min(W ? W / bw : Infinity, H ? H / bh : Infinity); o.width = Math.round(bw * k); o.height = Math.round(bh * k); }
  }
  return o;
}
async function processOne(f, single) {
  const o = optsFor(f, single);
  plan(f.width, f.height, o);
  let r = await runJob('process', f.file, o);
  const target = +S.targetKB * 1024;
  if (target && o.type !== 'image/png' && r.blob.size > target) {
    let lo = 0.3, hi = o.quality, best = null;
    for (let i = 0; i < 6; i++) {
      const q = (lo + hi) / 2; const t = await runJob('process', f.file, { ...o, quality: q });
      if (t.blob.size <= target) { best = t; lo = q; } else hi = q;
    }
    r = best || await runJob('process', f.file, { ...o, quality: 0.3 });
    r.targetMissed = r.blob.size > target;
  }
  return r;
}

let timer = null; let gen = 0;
function schedule() { clearTimeout(timer); timer = setTimeout(preview, 300); }
async function preview() {
  if (!S.files.length || S.files.length > 1) { if (S.files.length > 1) batchSummary(); return; }
  const my = ++gen; const f = S.files[0];
  $('#st-orig').textContent = `${f.width} × ${f.height} · ${fmtBytes(f.file.size)}`;
  try {
    const o = optsFor(f, true); const p = plan(f.width, f.height, o);
    $('#st-dim').textContent = `${p.w} × ${p.h}`;
    $('#st-size').textContent = 'Calculating…';
    const r = await processOne(f, true);
    if (my !== gen) return;
    S.result = r;
    if (S.afterUrl) URL.revokeObjectURL(S.afterUrl);
    S.afterUrl = URL.createObjectURL(r.blob); $('#after').src = S.afterUrl;
    const delta = r.blob.size - f.file.size;
    $('#st-size').innerHTML = `${fmtBytes(r.blob.size)} <span class="muted">(${delta <= 0 ? '−' : '+'}${Math.abs(Math.round(delta / f.file.size * 100))}%)</span>`;
    const notes = [];
    if (r.alphaFlattened) notes.push('JPG has no transparency — transparent areas were filled with white. Choose PNG or WebP to keep them.');
    if (r.targetMissed) notes.push('Could not reach the target size at minimum quality. Reduce the dimensions too.');
    $('#msg').innerHTML = notes.map((n) => `<div class="alert warn">${esc(n)}</div>`).join('');
  } catch (e) {
    if (my !== gen) return;
    S.result = null; $('#st-size').textContent = '—';
    $('#msg').innerHTML = `<div class="alert error" role="alert">${esc(e.message)}</div>`;
  }
}
function batchSummary() {
  try { S.files.forEach((f) => plan(f.width, f.height, optsFor(f, false))); $('#msg').innerHTML = ''; }
  catch (e) { $('#msg').innerHTML = `<div class="alert error" role="alert">${esc(e.message)}</div>`; }
}
function renderBatch() {
  $('#batch').innerHTML = S.files.map((f, i) => `<li class="list-item" data-i="${i}"><img src="${f.url}" alt="" width="40" height="40" style="object-fit:cover;border-radius:6px">
    <div class="grow"><div class="truncate small"><b>${esc(f.file.name)}</b></div><div class="small muted">${f.width}×${f.height} · ${fmtBytes(f.file.size)}</div></div>
    <span class="badge ${f.status === 'done' ? 'ok' : f.status === 'error' ? 'danger' : ''}" title="${esc(f.error || '')}">${f.status === 'done' ? fmtBytes(f.out?.size) : f.status}</span></li>`).join('');
}

const outName = (f, type) => `${slugName(f.file.name.replace(/\.[^.]+$/, ''), 'image')}-riyeser.${extFor(type)}`;
let controller = null;
$('#dl').addEventListener('click', (e) => busy(e.currentTarget, async () => {
  if (S.files.length === 1) {
    const r = S.result || await processOne(S.files[0], true);
    download(r.blob, outName(S.files[0], r.blob.type));
    toast(`Saved ${fmtBytes(r.blob.size)} image.`);
    return;
  }
  controller = new AbortController(); $('#cancel').hidden = false; $('#prog').hidden = false;
  const outputs = []; let done = 0, failed = 0;
  try {
    for (const f of S.files) {
      if (controller.signal.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
      try { const r = await processOne(f, false); f.out = r.blob; f.status = 'done'; outputs.push({ name: outName(f, r.blob.type), data: new Uint8Array(await r.blob.arrayBuffer()), compress: false }); }
      catch (err) { if (err.name === 'AbortError') throw err; f.status = 'error'; f.error = err.message; failed++; }
      done++; $('#prog span').style.width = `${(done / S.files.length) * 100}%`; renderBatch();
    }
    if (!outputs.length) throw new Error('No images could be processed.');
    const zipped = await zip(outputs, { compress: false });
    download(new Blob([zipped], { type: 'application/zip' }), `riyeser-images-${new Date().toISOString().slice(0, 10)}.zip`);
    toast(`ZIP ready: ${outputs.length} image(s)${failed ? `, ${failed} failed (see list)` : ''}.`);
  } finally { $('#cancel').hidden = true; controller = null; S.files.forEach((f) => { if (f.status !== 'done' && f.status !== 'error') f.status = 'ready'; }); renderBatch(); }
}, { label: 'Processing…' }));
$('#cancel').addEventListener('click', () => { controller?.abort(); cancelAll(); });

$('#count').textContent = '';
$('#after').addEventListener('error', () => {});
void LIMITS;
