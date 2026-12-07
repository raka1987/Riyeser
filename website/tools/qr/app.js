import { mountShell, toolHeader, $, $$, icon, download, busy, fieldError, toast, dropzone, slugName, printDoc, onPrintKey } from '../assets/js/shell.js';
import { encode, toSvg, validateUrl, wifiPayload, vcardPayload, colourWarnings, LOGO_MAX_FRACTION, QrError } from '../assets/js/lib/qr.js';
import { esc } from '../assets/js/lib/sanitize.js';

mountShell({ tool: 'qr' });
$('#head').innerHTML = toolHeader('qr', [
  { i: 'bolt', b: 'Free to use', s: 'No account required' },
  { i: 'infinity', b: 'No expiry', s: 'Use forever' },
  { i: 'download', b: 'High quality', s: 'PNG, SVG or JPG' },
]);

const TYPES = [
  { id: 'url', label: 'Website', icon: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>' },
  { id: 'menu', label: 'Menu', icon: '<path d="M7 3v8a2 2 0 0 0 2 2v8M7 3v6M10 3v6M17 3c-2 0-3 3-3 6s1 4 3 4v8"/>' },
  { id: 'wifi', label: 'Wi-Fi', icon: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01"/>' },
  { id: 'contact', label: 'Contact', icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>' },
  { id: 'card', label: 'Business card', icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10h4M7 14h7"/>' },
];
const FIELDS = {
  url: [{ k: 'url', label: 'Website URL', type: 'url', ph: 'https://www.example.com', req: true, ic: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>' }],
  menu: [{ k: 'url', label: 'Menu link (web page or PDF)', type: 'url', ph: 'https://www.example.com/menu.pdf', req: true, hint: 'Host the menu at a permanent address so you can update it without reprinting the code.' }],
  wifi: [
    { k: 'ssid', label: 'Network name (SSID)', req: true },
    { k: 'auth', label: 'Security', select: [['WPA', 'WPA/WPA2/WPA3'], ['WEP', 'WEP (legacy)'], ['nopass', 'None (open network)']] },
    { k: 'password', label: 'Password', type: 'password', hint: 'Stays on this device. It is only written into the QR image.' },
    { k: 'hidden', label: 'Hidden network', check: true },
  ],
  contact: [
    { k: 'firstName', label: 'First name' }, { k: 'lastName', label: 'Last name' },
    { k: 'phone', label: 'Mobile', type: 'tel' }, { k: 'email', label: 'Email', type: 'email' },
  ],
  card: [
    { k: 'firstName', label: 'First name' }, { k: 'lastName', label: 'Last name' },
    { k: 'org', label: 'Business name' }, { k: 'title', label: 'Job title' },
    { k: 'phone', label: 'Mobile', type: 'tel' }, { k: 'workPhone', label: 'Work phone', type: 'tel' },
    { k: 'email', label: 'Email', type: 'email' }, { k: 'url', label: 'Website', type: 'url', ph: 'https://' },
    { k: 'address', label: 'Address', wide: true },
  ],
};
const FG = ['#0b5cff', '#0a1a4f', '#000000', '#5B6B7F', '#C62828', '#0B7A3E', '#5B21B6'];
const BG = ['#FFFFFF', '#F3F6FA', '#FFF8E7'];

const state = { type: 'url', values: {}, fg: '#0b5cff', bg: '#FFFFFF', logo: null, logoFraction: 0.2, ecl: 'M', touched: new Set(), qr: null, text: '' };

// ----- Type tabs -----
const types = $('#types');
types.innerHTML = TYPES.map((t, i) => `<button type="button" class="choice" role="radio" aria-checked="${i === 0}" tabindex="${i === 0 ? 0 : -1}" data-type="${t.id}">
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${t.icon}</svg>${t.label}</button>`).join('');
const selectType = (id, focus = false) => {
  state.type = id; state.touched.clear();
  $$('.choice', types).forEach((b) => { const on = b.dataset.type === id; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
  renderFields(); update();
};
types.addEventListener('click', (e) => { const b = e.target.closest('.choice'); if (b) selectType(b.dataset.type); });
types.addEventListener('keydown', (e) => {
  const order = TYPES.map((t) => t.id); const i = order.indexOf(state.type);
  if (['ArrowRight', 'ArrowDown'].includes(e.key)) { e.preventDefault(); selectType(order[(i + 1) % order.length], true); }
  if (['ArrowLeft', 'ArrowUp'].includes(e.key)) { e.preventDefault(); selectType(order[(i - 1 + order.length) % order.length], true); }
});

// ----- Payload fields -----
const form = $('#payload');
function renderFields() {
  const fs = FIELDS[state.type];
  const grid = fs.length > 2;
  form.innerHTML = `<div class="${grid ? 'grid2' : ''}">` + fs.map((f) => {
    const id = 'f-' + f.k; const v = state.values[f.k] ?? '';
    if (f.check) return `<div class="field"><label class="check"><input type="checkbox" id="${id}" data-k="${f.k}" ${v ? 'checked' : ''}> ${f.label}</label></div>`;
    if (f.select) return `<div class="field"><label for="${id}">${f.label}</label><select id="${id}" data-k="${f.k}">${f.select.map(([val, l]) => `<option value="${val}" ${v === val ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
    return `<div class="field" ${f.wide ? 'style="grid-column:1/-1"' : ''}><label for="${id}">${f.label}${f.req ? ' <span aria-hidden="true">*</span>' : ''}</label>
      <input id="${id}" data-k="${f.k}" type="${f.type || 'text'}" ${f.req ? 'required aria-required="true"' : ''} placeholder="${f.ph || ''}" value="${esc(v)}" ${f.type === 'password' ? 'autocomplete="new-password"' : ''} spellcheck="false" maxlength="1000">
      ${f.hint ? `<div class="hint">${f.hint}</div>` : ''}</div>`;
  }).join('') + '</div>';
  if (state.type === 'wifi' && !state.values.auth) state.values.auth = 'WPA';
}
form.addEventListener('input', (e) => {
  const k = e.target.dataset.k; if (!k) return;
  state.values[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  update();
});
form.addEventListener('focusout', (e) => { if (e.target.dataset.k) { state.touched.add(e.target.dataset.k); update(); } });
form.addEventListener('submit', (e) => e.preventDefault());

function buildPayload() {
  const v = state.values;
  switch (state.type) {
    case 'url': case 'menu': return { text: validateUrl(v.url), field: 'url' };
    case 'wifi': return { text: wifiPayload({ ssid: v.ssid || '', password: v.password || '', auth: v.auth || 'WPA', hidden: !!v.hidden }) };
    default: return { text: vcardPayload(v) };
  }
}
function fieldFor(err) {
  const m = err.message;
  if (/SSID/.test(m)) return 'ssid';
  if (/Password/.test(m)) return 'password';
  if (/Email/.test(m)) return 'email';
  if (/address|URL|link|http|domain/i.test(m)) return 'url';
  if (/name or organisation/.test(m)) return 'firstName';
  return null;
}

// ----- Colours -----
function swatches(host, list, key, label) {
  host.innerHTML = list.map((c) => `<button type="button" class="swatch ${key === 'bg' ? 'sq' : ''}" style="background:${c}" aria-label="${label} ${c}" aria-pressed="${state[key] === c}" data-c="${c}"></button>`).join('') +
    `<label class="sr-only" for="${key}-custom">Custom ${label.toLowerCase()}</label><input type="color" id="${key}-custom" value="${state[key].toLowerCase()}" title="Custom colour">`;
  host.addEventListener('click', (e) => { const b = e.target.closest('.swatch'); if (b) setColour(key, b.dataset.c, host); });
  host.querySelector('input').addEventListener('input', (e) => setColour(key, e.target.value.toUpperCase(), host));
}
function setColour(key, c, host) {
  state[key] = c;
  $$('.swatch', host).forEach((b) => b.setAttribute('aria-pressed', b.dataset.c === c));
  host.querySelector('input').value = c.toLowerCase();
  update();
}
swatches($('#fg'), FG, 'fg', 'Code colour');
swatches($('#bg'), BG, 'bg', 'Background colour');

// ----- Logo -----
dropzone($('#logo-drop'), $('#logo-file'), async ([file]) => {
  if (!/^image\/(png|jpeg|svg\+xml)$/.test(file.type)) return toast('Logo must be PNG, JPG or SVG.', { type: 'error' });
  if (file.size > 2 * 1024 * 1024) return toast('Logo is larger than 2 MB.', { type: 'error' });
  const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  try { await loadImage(dataUrl); } catch { return toast('That image could not be read.', { type: 'error' }); }
  state.logo = dataUrl;
  $('#logo-title').textContent = `Logo: ${file.name}`;
  $('#logo-controls').hidden = false;
  if (state.ecl !== 'H') { state.ecl = 'H'; $('#ecl').value = 'H'; }
  update();
});
$('#logo-size').addEventListener('input', (e) => { state.logoFraction = e.target.value / 100; $('#logo-size-v').textContent = e.target.value + '%'; update(); });
$('#logo-remove').addEventListener('click', () => { state.logo = null; $('#logo-title').textContent = 'Upload logo'; $('#logo-controls').hidden = true; update(); $('#logo-drop').focus(); });
$('#ecl').addEventListener('change', (e) => { state.ecl = e.target.value; update(); });

function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}

// ----- Preview -----
let previewUrl = null;
const dlButtons = [$('#download'), $('#download-m')];
function setDlLabel() {
  const f = $('#format').value.toUpperCase();
  dlButtons.forEach((b) => { b.innerHTML = `${icon('download', 18)} Download QR code (${f})`; });
}
function update() {
  const warn = []; let err = null;
  // validation display
  $$('[data-k]', form).forEach((i) => fieldError(i, null));
  try {
    const p = buildPayload();
    state.text = p.text;
    state.qr = encode(p.text, { ecl: state.ecl });
  } catch (e) {
    state.qr = null; err = e;
    if (!(e instanceof QrError)) console.error(e);
    const k = fieldFor(e);
    const input = k && form.querySelector(`[data-k="${k}"]`);
    if (input && state.touched.has(k)) fieldError(input, e.message);
  }
  warn.push(...colourWarnings(state.fg, state.bg));
  if (state.logo) {
    const max = LOGO_MAX_FRACTION[state.ecl];
    const area = state.logoFraction ** 2;
    if (area > max * 0.9) warn.push(`The logo is too large for ${state.ecl === 'H' ? 'high' : 'this'} error correction and may stop the code scanning. Reduce the logo size${state.ecl !== 'H' ? ' or choose High error correction' : ''}.`);
  }
  if (state.qr && state.qr.version > 15) warn.push('This is a dense code. Print it at least 4 cm wide, or shorten the content.');
  $('#warnings').innerHTML = warn.map((w) => `<div class="alert warn" role="status">${esc(w)}</div>`).join('') +
    (err && state.touched.size && !fieldFor(err) ? `<div class="alert error">${esc(err.message)}</div>` : '');

  const ok = !!state.qr;
  dlButtons.forEach((b) => { b.disabled = !ok; }); $('#print').disabled = !ok;
  $('#preview').hidden = !ok; $('#preview-empty').hidden = ok;
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
  if (ok) {
    const svg = toSvg(state.qr, { fg: state.fg, bg: state.bg, logo: state.logo, logoFraction: state.logoFraction });
    previewUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    $('#preview').src = previewUrl;
    $('#preview').alt = `QR code preview for ${TYPES.find((t) => t.id === state.type).label.toLowerCase()}`;
    $('#qr-meta').textContent = `Version ${state.qr.version} · ${state.qr.size}×${state.qr.size} modules · error correction ${state.qr.ecl}`;
  } else $('#qr-meta').textContent = '';
}

// ----- Export -----
async function renderCanvas(px, opaque) {
  const qr = state.qr; const quiet = 4; const n = qr.size + quiet * 2;
  const scale = Math.max(1, Math.floor(px / n));
  const size = scale * n;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = opaque && state.bg === 'transparent' ? '#FFFFFF' : state.bg; g.fillRect(0, 0, size, size);
  g.fillStyle = state.fg;
  for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) if (qr.modules[y][x]) g.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
  if (state.logo) {
    const img = await loadImage(state.logo);
    const s = size * state.logoFraction, o = (size - s) / 2, pad = s * 0.08;
    g.fillStyle = state.bg; g.beginPath(); g.roundRect(o - pad, o - pad, s + pad * 2, s + pad * 2, pad); g.fill();
    const r = Math.min(s / img.width, s / img.height); const w = img.width * r, h = img.height * r;
    g.drawImage(img, o + (s - w) / 2, o + (s - h) / 2, w, h);
  }
  // Exact requested size: scale with nearest-neighbour so edges stay crisp.
  if (size === px) return c;
  const out = document.createElement('canvas'); out.width = out.height = px;
  const og = out.getContext('2d'); og.imageSmoothingEnabled = false;
  og.fillStyle = state.bg; og.fillRect(0, 0, px, px);
  og.drawImage(c, 0, 0, px, px);
  return out;
}
const baseName = () => {
  const v = state.values;
  if (state.type === 'wifi') return `qr-wifi-${slugName(v.ssid, 'network')}`;
  if (state.type === 'url' || state.type === 'menu') { try { return `qr-${new URL(v.url).hostname.replace(/^www\./, '')}`; } catch { /* fallthrough */ } }
  return `qr-${state.type}`;
};
async function doDownload(btn) {
  if (!state.qr) { state.touched = new Set(FIELDS[state.type].map((f) => f.k)); update(); return; }
  await busy(btn, async () => {
    const fmt = $('#format').value; const px = parseInt($('#size').value, 10);
    if (fmt === 'svg') {
      download(new Blob([toSvg(state.qr, { fg: state.fg, bg: state.bg, logo: state.logo, logoFraction: state.logoFraction })], { type: 'image/svg+xml' }), baseName() + '.svg');
    } else {
      const c = await renderCanvas(px, fmt === 'jpg');
      const blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Your browser could not create the image. Try a smaller size.'))), fmt === 'jpg' ? 'image/jpeg' : 'image/png', 0.95));
      download(blob, `${baseName()}.${fmt}`);
      await selfCheck(c);
    }
    toast('QR code downloaded. Test-scan it with your phone before printing.');
  }, { label: 'Preparing…' });
}
/** Where the browser supports BarcodeDetector, decode our own output and confirm it matches. */
async function selfCheck(canvas) {
  if (!('BarcodeDetector' in window)) return;
  try {
    const det = new window.BarcodeDetector({ formats: ['qr_code'] });
    const [r] = await det.detect(canvas);
    if (r && r.rawValue === state.text) toast('Scan check passed: the code decodes to exactly what you entered.');
    else toast('Scan check could not confirm this code. Increase contrast or shrink the logo, then test with a phone.', { type: 'error' });
  } catch { /* detector unavailable on this platform */ }
}
dlButtons.forEach((b) => b.addEventListener('click', () => doDownload(b)));

// ----- Print: the code at an exact size, centred, with the optional label (vector, so it stays sharp) -----
const PRINT_CSS = `@page { margin: 15mm; }
  #print-area .qr-sheet { min-height: 85vh; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; align-content: center; gap: 12mm 16mm; font-family: "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif; color: #0f1d3d; }
  #print-area figure { margin: 0; text-align: center; break-inside: avoid; }
  #print-area figure img { display: block; margin: 0 auto; }
  #print-area figcaption b { display: block; margin-top: 3mm; font-weight: 700; overflow-wrap: anywhere; }
  #print-area figcaption span { display: block; margin-top: 1mm; color: #5b6780; overflow-wrap: anywhere; }`;
function printQr() {
  if (!state.qr) { state.touched = new Set(FIELDS[state.type].map((f) => f.k)); update(); return; }
  const svg = toSvg(state.qr, { fg: state.fg, bg: state.bg, logo: state.logo, logoFraction: state.logoFraction });
  const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const label = $('#p-label').value.trim(); const v = state.values;
  // What the code holds, in words, for people who can't scan it (never a Wi-Fi password).
  const sub = state.type === 'url' || state.type === 'menu' ? v.url : state.type === 'wifi' ? `Wi-Fi: ${v.ssid || ''}` : '';
  const pick = $('#p-size').value;
  const sizes = pick === 'sheet' ? [40, 60, 90] : [Number(pick) || 70];
  const fig = (mm) => `<figure style="width:${Math.max(mm, 40)}mm"><img src="${src}" alt="" style="width:${mm}mm;height:${mm}mm">
    ${label || sub ? `<figcaption>${label ? `<b style="font-size:${Math.max(10, Math.round(mm * 0.2))}pt">${esc(label)}</b>` : ''}${sub ? `<span style="font-size:${Math.max(7, Math.round(mm * 0.1))}pt">${esc(sub)}</span>` : ''}</figcaption>` : ''}</figure>`;
  return printDoc({ title: baseName(), css: PRINT_CSS, html: `<div class="qr-sheet">${sizes.map(fig).join('')}</div>` });
}
$('#print').addEventListener('click', printQr);
onPrintKey(printQr, () => !!state.qr);
$('#format').addEventListener('change', setDlLabel);

// Prefill from ?url= for sharing links to the tool (never logged or sent anywhere).
const pre = new URLSearchParams(location.search).get('url');
if (pre) state.values.url = pre;
setDlLabel();
renderFields();
update();
