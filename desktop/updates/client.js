// A copy of desktop/src/core/program-updates-client.js on module/desk-assistant (Riyeser Central's side is there too:
// desktop/src/central/program-updates.js). Keep the two the same.
// Help → Updates inside a Riyeser program (Documents, PDF Plus, As Built, Link Chat, Link Office). The program never
// installs anything itself: it reads what Riyeser Central knows (central.json) and asks Central to update it
// (request-<id>.json), as described in central/program-updates.js. Without Central (not installed, or not running)
// it shows this program's version and where to download the newest one from riyeser.com.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const V = 1;
const STALE_MS = 3 * 60 * 1000;
const SITE = 'https://riyeser.com';
// Each program's page on riyeser.com's download hand-off (counts the download, then the newest installer)
// (website/build.mjs's program ids). Link Office is off the website while it's redesigned: the downloads page.
const DOWNLOAD_PAGE = { desk: 'documents', pdf: 'pdf', services: 'services', team: 'link', payroll: 'payroll',
  pos: 'pos', invoices: 'invoices', bookings: 'bookings', estimate: 'estimate', accounting: 'accounting', 'accounting-basics': 'accounting-basics', central: 'central' };
const downloadUrl = (id) => (DOWNLOAD_PAGE[id] ? `${SITE}/download/${DOWNLOAD_PAGE[id]}.html` : `${SITE}/downloads.html`);

// What a program can say is still open (request-<id>.json's busy), the same list as Central's
const BUSY = ['payrun', 'unsaved', 'uploading'];
const dirFor = (appData) => path.join(appData, 'Riyeser', 'updates');

/** "1.10.0" > "1.9.2" */
function newer(a, b) {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

function readJson(file, fsx = fs) { try { const t = fsx.readFileSync(file, 'utf8'); return t.length > 256 * 1024 ? null : JSON.parse(t); } catch { return null; } }
function readStatus(appData, fsx = fs) { const s = readJson(path.join(dirFor(appData), 'central.json'), fsx); return s && s.v === V && typeof s === 'object' ? s : null; }

/** "6:00 pm" from "18:00" */
function clock(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '')); if (!m) return '';
  const h = Number(m[1]); return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
}
/** "Tomorrow, 7:30 pm" / "Today, 6:00 pm" / "Fri 12 Dec, 9:00 am", in the PC's own time. */
function when(ms, now = Date.now()) {
  const d = new Date(ms); const t = clock(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`);
  const day = (x) => new Date(x).toDateString();
  if (day(ms) === day(now)) return `Today, ${t}`;
  if (day(ms) === day(now + 86400000)) return `Tomorrow, ${t}`;
  return `${d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}, ${t}`;
}

/**
 * What Help → Updates shows. info: { id, name, version, admin (this program's person is an owner or admin),
 * centralInstalled, local (the request comes from this PC) }; status: central.json or null.
 * -> { id, name, version, title, state, line, notes, latest, now, schedule, adminOnly, message, tone, scheduled,
 *      central: 'running' | 'closed' | 'missing', download, dot, tonight }
 */
function viewFor(info, status, now = Date.now()) {
  const { id, name, version } = info;
  const base = { id, name, version, title: `${name} ${version}`, notes: '', latest: null, now: false, schedule: false, adminOnly: false,
    message: '', tone: 'info', scheduled: null, download: { url: downloadUrl(id), central: downloadUrl('central') }, dot: false, tonight: '' };
  const fresh = status && status.central && Number(status.central.at) && now - Number(status.central.at) < STALE_MS;
  const known = status && status.programs && status.programs[id];
  if (!fresh) {
    // without Central: the version, and the newest one Central saw last (if any), with riyeser.com's download page
    const latest = known && known.latest && newer(known.latest, version) ? known.latest : null;
    return { ...base, state: info.centralInstalled ? 'central-closed' : 'no-central', central: info.centralInstalled ? 'closed' : 'missing', latest,
      line: latest ? `${latest} is out` : `Version ${version}`, notes: latest ? known.notes || '' : '',
      message: info.centralInstalled ? 'Riyeser Central installs updates. Open it to check for updates and install them.'
        : 'Riyeser Central installs updates for every Riyeser program. Without it, download the newest version from riyeser.com.' };
  }
  const tonight = `Tonight, after ${clock(status.workEnd || '18:00') || '6:00 pm'}`;
  if (!known || !known.latest || !newer(known.latest, version)) {
    return { ...base, state: status.checkedAt ? 'up-to-date' : 'checking', central: 'running', tonight,
      line: status.checkedAt ? 'Up to date' : 'Not checked yet', message: status.checkedAt ? '' : 'Riyeser Central checks for updates a minute after it starts.' };
  }
  const v = { ...base, state: 'ready', central: 'running', latest: known.latest, line: `${known.latest} is ready`, notes: known.notes || '', dot: true, tonight };
  if (known.scheduled) {
    v.scheduled = known.scheduled;
    v.message = known.scheduled === -1 ? `Scheduled: ${tonight.toLowerCase()}.` : `Scheduled: ${when(known.scheduled, now).replace(/^T/, 't')}.`;
  }
  if (status.demo) return { ...v, message: 'Demo mode never installs updates.', dot: false };
  if (info.local === false) return { ...v, message: 'Updates install on the PC this program runs on. Open Help → Updates there.' };
  const admin = !!info.admin || !!status.canApprove;
  if (status.mode === 'approve' && !admin) return { ...v, adminOnly: true, message: 'Your administrator will update this.', tone: 'info' };
  v.schedule = true;
  v.now = admin || status.mode === 'asap' || !status.inWork;
  if (!v.now && !v.scheduled) v.message = 'It’s work hours, so an owner or admin approves updates now. Choose a time after work instead.';
  return v;
}

/** Ask Central (request-<id>.json) and wait for its answer (reply-<id>.json). -> { ok, state, message, ... } */
async function ask(appData, req, { fsx = fs, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)), timeoutMs = 15000, pollMs = 300 } = {}) {
  const dir = dirFor(appData);
  const nonce = crypto.randomBytes(9).toString('base64url');
  // busy: work still open in the program ('payrun', 'unsaved', 'uploading'), so Central refuses Update now as well
  const body = { v: V, id: req.id, action: req.action, at: Number(req.at) || 0, version: String(req.version || ''), admin: !!req.admin, by: String(req.by || '').slice(0, 60),
    busy: BUSY.includes(req.busy) ? req.busy : '', nonce, ts: now() };
  fsx.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `request-${req.id}.json`); const tmp = `${file}.tmp`;
  fsx.writeFileSync(tmp, JSON.stringify(body)); fsx.renameSync(tmp, file);
  const replyFile = path.join(dir, `reply-${req.id}.json`);
  for (let t = 0; t < timeoutMs; t += pollMs) {
    await wait(pollMs);
    const r = readJson(replyFile, fsx);
    if (r && r.nonce === nonce) return { ...r, message: String(r.message || '') };
  }
  try { fsx.rmSync(file, { force: true }); } catch { /* Central reads it later, or never */ }
  return { ok: false, state: 'no-answer', message: 'Riyeser Central didn’t answer. Open Riyeser Central and try again.' };
}

/** Riyeser Central on this PC: its program file, or null. */
function centralExe({ env = process.env, exists = fs.existsSync } = {}) {
  const local = env.LOCALAPPDATA; if (!local) return null;
  for (const dir of ['riyeser-central', 'Riyeser Central']) { const f = path.join(local, 'Programs', dir, 'Riyeser Central.exe'); if (exists(f)) return f; }
  return null;
}

/**
 * Unsaved work in this program's windows (each page may answer window.__riyeserUnsaved() with a list of names, e.g.
 * the PDF editor's tabs with changes): a plain sentence, or null.
 */
async function unsavedIn(windows, appName) {
  const names = [];
  for (const w of windows || []) {
    if (!w || (w.isDestroyed && w.isDestroyed())) continue;
    try { const r = await w.webContents.executeJavaScript('typeof window.__riyeserUnsaved === "function" ? window.__riyeserUnsaved() : []', true); if (Array.isArray(r)) names.push(...r.map(String)); } catch { /* a page that can't say */ }
  }
  if (!names.length) return null;
  const list = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
  return `You have unsaved changes in ${list}. Save them first, or update when you close ${appName}.`;
}

/**
 * Help → Updates for an Electron program. handle(name, fn): the program's IPC helper ({ ok, data } answers).
 * opts: { id, name, version, appData, admin: () => bool | Promise<bool>, by: () => name | Promise<name>, onClosing: () => {} (quit for the update),
 *   windows: () => BrowserWindows (for unsaved work), unsaved: () => { busy, message } | message | null (the program's own
 *   check of work still open, instead of windows), later: the label of "update when I close it", shell, spawn }
 */
function register(handle, opts) {
  const o = { admin: () => false, by: () => '', onClosing: () => {}, ...opts };
  const isAdmin = async () => { try { return !!(await o.admin()); } catch { return false; } };
  const info = async () => ({ id: o.id, name: o.name, version: o.version, admin: await isAdmin(), centralInstalled: !!centralExe(), local: true });
  const later = o.later || `Update when I close ${o.name}`;
  // work still open: the program's own check (o.unsaved -> { busy, message } | message | null), else its pages' unsaved tabs
  const openWork = async () => {
    let w = null;
    try { w = o.unsaved ? await o.unsaved() : (o.windows ? await unsavedIn(o.windows(), o.name) : null); } catch { w = null; }
    if (!w) return null;
    return typeof w === 'string' ? { busy: 'unsaved', message: w } : { busy: BUSY.includes(w.busy) ? w.busy : 'unsaved', message: String(w.message || '') };
  };
  handle('updates:status', async () => ({ ...viewFor(await info(), readStatus(o.appData)), later }));
  handle('updates:ask', async (action, at) => {
    if (!['now', 'at', 'after-close'].includes(action)) throw new Error('Unknown choice.');
    let by = ''; try { by = String((await o.by()) || ''); } catch { by = ''; }
    const work = action === 'now' ? await openWork() : null;
    const r = await ask(o.appData, { id: o.id, action, at, version: o.version, admin: await isAdmin(), by, busy: work ? work.busy : '' });
    if (r.state === 'busy' && work && work.message) r.message = work.message;
    // Update now: close properly (Central installs, then opens the program again)
    if (r.state === 'closing') setTimeout(() => { try { o.onClosing(); } catch { /* Central closes it */ } }, 1200);
    return { ...r, later, view: { ...viewFor(await info(), readStatus(o.appData)), later } };
  });
  handle('updates:openCentral', () => {
    const exe = centralExe();
    if (!exe) return o.shell.openExternal(downloadUrl('central')).then(() => 'download');
    const child = (o.spawn || require('child_process').spawn)(exe, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) });
    if (child && child.unref) child.unref();
    return 'opened';
  });
  handle('updates:download', () => o.shell.openExternal(downloadUrl(o.id)).then(() => true));
  handle('updates:unsaved', async () => { const w = await openWork(); return w ? w.message : null; });
}

/**
 * The Updates window, for programs whose own pages come from riyeser.com (As Built, Link Chat) or that keep their
 * menu by the clock (Link Office): renderer/updates.html with the same box. One at a time; it closes with Close.
 */
let updatesWin = null;
function openWindow({ BrowserWindow, parent = null, icon, title, accent = '1d4ed8', preload = path.join(__dirname, '..', 'preload.js'), page = path.join(__dirname, '..', 'renderer', 'updates.html') }) {
  if (updatesWin && !updatesWin.isDestroyed()) { updatesWin.show(); updatesWin.focus(); return updatesWin; }
  const w = new BrowserWindow({ width: 520, height: 420, useContentSize: true, resizable: false, minimizable: false, maximizable: false, parent: parent && !parent.isDestroyed() ? parent : undefined,
    title: `Updates · ${title}`, icon, show: false, autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true } });
  w.removeMenu();
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.loadFile(page, { query: { accent: String(accent).replace(/[^0-9a-f]/gi, '').slice(0, 6) } });
  w.once('ready-to-show', () => w.show());
  w.on('closed', () => { updatesWin = null; });
  updatesWin = w;
  return w;
}

/** The label of a native menu's Updates item: "Updates…", or "Updates… (2.15.0 is ready)" (native menus can't show a dot). */
function menuLabel(view) { return view && view.dot && view.latest ? `Updates… (${view.latest} is ready)` : 'Updates…'; }
/** This program's Updates view now (for a native menu's label). */
function statusNow({ id, name, version, appData, admin = false }) { return viewFor({ id, name, version, admin, centralInstalled: !!centralExe(), local: true }, readStatus(appData)); }

module.exports = { BUSY, openWindow, menuLabel, statusNow, V, STALE_MS, DOWNLOAD_PAGE, downloadUrl, dirFor, newer, readStatus, clock, when, viewFor, ask, centralExe, unsavedIn, register };
