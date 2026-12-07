// As Built for Windows.
// The As Built app ships inside this program, so it opens with no internet at all. It is a desktop app (owner,
// 7 Dec 2026): projects are always saved on this PC, and there's no "online version" to switch into. Sync with an
// As Built account (phones, the website, the team) is an extra you turn on or off from the Sync menu:
//   Turn on sync   - sign in; the PC's projects go up to the account, and the account's come down to the PC
//   Turn off sync  - everything from the account so far is kept on this PC, and work carries on here without it
// Either way the projects keep working with no internet; with sync on, changes catch up when it's back.
//
// How: the window shows https://riyeser.com/app/, but every riyeser.com file the app has a copy of is served from
// inside this program; the internet is only used for the online account (Supabase) and things like web fonts.
const { app, BrowserWindow, shell, session, Menu, dialog, net, ipcMain } = require('electron');
const { fitWindow } = require('./window-fit');   // open centred and fully on screen
const path = require('path');
const fs = require('fs');

const SITE = 'https://riyeser.com';
const START = `${SITE}/app/start.html`;
const APP = `${SITE}/app/`;
// Pages that belong in this window: the app itself and its client share page. Everything else opens in the browser.
const inApp = (url) => {
  try { const u = new URL(url); return u.origin === SITE && (u.pathname.startsWith('/app/') || u.pathname === '/app' || u.pathname === '/share.html'); } catch { return false; }
};

app.setName('As Built');
// Projects stay in the folder from when the app was called Riyeser Services, so nothing is lost after the rename.
app.setPath('userData', path.join(app.getPath('appData'), 'Riyeser Services'));
if (!app.requestSingleInstanceLock()) app.quit();

// ---------- the app's files, inside this program ----------
function webRoot() {
  const candidates = [
    process.env.RIYESER_SERVICES_WEB,
    process.resourcesPath && path.join(process.resourcesPath, 'services-web'),
    path.join(__dirname, '..', 'build', 'services-web'),
    path.join(__dirname, '..', '..', 'website', 'public'),
  ].filter(Boolean);
  return candidates.find((d) => fs.existsSync(path.join(d, 'app', 'index.html'))) || null;
}
const ROOT = webRoot();
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };
// The service worker isn't needed here (the files are already on this PC): replace it with one that removes itself.
const NO_SW = "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.registration.unregister()));";

function localFile(url) {
  if (url.origin !== SITE) return null;
  let p = decodeURIComponent(url.pathname);
  if (p === '/app/start.html') return path.join(__dirname, 'renderer', 'services-start.html');
  if (!ROOT) return null;
  if (p.endsWith('/')) p += 'index.html';
  const f = path.normalize(path.join(ROOT, p));
  if (!f.startsWith(ROOT + path.sep)) return null;
  try { return fs.statSync(f).isFile() ? f : null; } catch { return null; }
}

function serveLocalCopy(ses) {
  ses.protocol.handle('https', async (req) => {
    const url = new URL(req.url);
    if (req.method === 'GET' && url.origin === SITE) {
      if (url.pathname === '/sw.js') return new Response(NO_SW, { headers: { 'content-type': 'text/javascript' } });
      const f = localFile(url);
      if (f) return new Response(fs.readFileSync(f), { headers: { 'content-type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' } });
    }
    return net.fetch(req, { bypassCustomProtocolHandlers: true });
  });
}

// ---------- the window ----------
let win = null;
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return {}; } };
const js = (code) => (win ? win.webContents.executeJavaScript(code, true).catch(() => null) : Promise.resolve(null));
const getMode = () => js("(()=>{try{return localStorage.getItem('riyeser.mode')}catch(e){return null}})()");

function createWindow() {
  const s = readState();
  win = new BrowserWindow({
    ...fitWindow({ width: 1360, height: 880, minWidth: 380, minHeight: 500 }, s),
    title: 'As Built', backgroundColor: '#172326', show: false,   // the menu bar stays visible: Sync and Print live there
    icon: path.join(__dirname, 'renderer', process.platform === 'win32' ? 'icon-services.ico' : 'icon-services.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  if (s.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', () => { try { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(stateFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch { /* not important */ } });

  // Links to anything outside the app (the website, email, maps) open in the normal browser / mail program.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (inApp(url)) return { action: 'allow' };
    if (/^(https?|mailto|tel):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (inApp(url)) return;
    e.preventDefault();
    if (/^(https?|mailto|tel):/i.test(url)) shell.openExternal(url);
  });
  win.webContents.on('page-title-updated', (e) => { e.preventDefault(); win.setTitle('As Built'); });
  win.webContents.on('did-finish-load', () => { refreshMenu(); });
  win.loadURL(START);
}

// ---------- sync: on or off, the projects stay on this PC ----------
// The page keeps two stores on this PC (website/services/data.js): 'riyeser-local' (sync off) and 'riyeser' (sync on:
// the same projects plus an outbox of changes waiting to go up). Turning sync on copies the PC's projects and photos
// into the synced store and uploads them (Data's import keeps whichever copy of a record was changed last); turning it
// off copies everything from the synced store back to this PC first, so nothing disappears either way.
const SYNC_STATE = `(() => { try {
  const D = window.Data && Data.state ? Data.state : {};
  return { mode: localStorage.getItem('riyeser.mode') === 'online' ? 'online' : 'local', signedIn: !!localStorage.getItem('riyeser.session'),
    waiting: D.waiting || 0, photos: D.photos || 0, syncing: !!D.syncing, lastSync: D.lastSync || null, error: D.error || '' };
} catch (e) { return null; } })()`;

// Copy what the synced store has onto this PC's own store: records that are newer there, and photos and drawings this
// PC doesn't have yet. Nothing on this PC is deleted. Runs in the page (IndexedDB belongs to it).
const COPY_TO_PC = `(async () => {
  const open = (name) => new Promise((res, rej) => { const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { const d = r.result; for (const [s, key] of [['records', 'id'], ['outbox', 'id'], ['files', 'path'], ['meta', 'k']]) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: key }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = (db, s) => new Promise((res, rej) => { const q = db.transaction(s, 'readonly').objectStore(s).getAll(); q.onsuccess = () => res(q.result || []); q.onerror = () => rej(q.error); });
  const src = await open('riyeser'), dst = await open('riyeser-local');
  try {
    const have = new Map((await all(dst, 'records')).map((r) => [r.id, r]));
    const haveFile = new Set((await all(dst, 'files')).map((f) => f.path));
    const recs = (await all(src, 'records')).filter((r) => { const h = have.get(r.id); return !h || new Date(r.client_ts || 0) > new Date(h.client_ts || 0); });
    const files = (await all(src, 'files')).filter((f) => f.blob && !haveFile.has(f.path));
    await new Promise((res, rej) => { const t = dst.transaction(['records', 'files'], 'readwrite');
      for (const r of recs) t.objectStore('records').put({ id: r.id, project_id: r.project_id, kind: r.kind, data: r.data, deleted: !!r.deleted, client_ts: r.client_ts });
      for (const f of files) t.objectStore('files').put({ path: f.path, blob: f.blob, type: f.type, pending: false });
      t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
    return { records: recs.length, files: files.length };
  } finally { src.close(); dst.close(); }
})()`;

// Every photo and drawing the synced projects use, so they can be brought down to this PC before sync is turned off
// (with sync on, the PC only fetches a photo when it's first looked at). Any "path" inside a record is a stored file.
const FETCH_FILES = `(async () => {
  if (!window.Data || Data.local || !navigator.onLine) return { skipped: true };
  const paths = new Set(); const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k === 'path' && typeof x === 'string' && x) paths.add(x); else walk(x); } };
  for (const kind of ['project', 'sheet', 'item', 'photo', 'inspection']) for (const r of Data.list(kind)) walk(r.data);
  try { await Promise.race([Data.sync(true), new Promise((r) => setTimeout(r, 20000))]); } catch (e) {}
  const missing = await Data.cacheFiles([...paths]).catch(() => paths.size);
  return { files: paths.size, missing };
})()`;

async function syncState() { return (await js(SYNC_STATE)) || { mode: 'local', signedIn: false }; }
const syncOnNow = (st) => st.mode === 'online' && st.signedIn;
function syncLabel(st) {
  if (!syncOnNow(st)) return st.mode === 'online' ? 'Sync: waiting for you to sign in' : 'Sync is off: projects are on this PC only';
  if (st.error) return `Sync: ${st.error.toLowerCase()} (it tries again by itself)`;
  if (st.syncing) return 'Sync: syncing…';
  const n = (st.waiting || 0) + (st.photos || 0);
  if (n) return `Sync is on: ${n} change${n === 1 ? '' : 's'} waiting to go up`;
  return st.lastSync ? `Sync is on: up to date (${new Date(st.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` : 'Sync is on';
}

async function turnOnSync() {
  const st = await syncState();
  if (syncOnNow(st)) {
    await dialog.showMessageBox(win, { type: 'info', title: 'Sync', message: 'Sync is already on.', detail: 'Your projects are saved on this PC and kept in step with your As Built account whenever there\'s internet.' });
    return;
  }
  const r = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Turn on sync', 'Cancel'], defaultId: 0, cancelId: 1, title: 'Turn on sync',
    message: 'Sync your projects with your As Built account?',
    detail: 'You\'ll sign in to your As Built account (ask info@riyeser.com if you don\'t have one). The projects and photos on this PC go up to it, and the account\'s projects come down to this PC, so phones, the website and your team see the same work.\n\nYour projects stay on this PC and keep working without internet. You can turn sync off again from this menu at any time.',
  });
  if (r.response !== 0) return;
  await js("try{localStorage.setItem('riyeser.mode','online');localStorage.setItem('riyeser.importLocal','1')}catch(e){}");
  win.loadURL(st.signedIn ? APP : `${APP}?signin`);
}

async function turnOffSync() {
  const st = await syncState();
  if (st.mode !== 'online') {
    await dialog.showMessageBox(win, { type: 'info', title: 'Sync', message: 'Sync is already off.', detail: 'Your projects are saved on this PC only. Choose Sync ▸ Turn on sync to share them with phones and your team.' });
    return;
  }
  if (syncOnNow(st)) {
    const r = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Turn off sync', 'Cancel'], defaultId: 0, cancelId: 1, title: 'Turn off sync',
      message: 'Turn off sync on this PC?',
      detail: 'Everything from your As Built account so far, including photos and drawings, is kept on this PC and you carry on working here. Changes you make from now on stay on this PC until you turn sync on again.\n\nYour account and the copies on phones and the website aren\'t changed.',
    });
    if (r.response !== 0) return;
  }
  win.setProgressBar(2);   // indeterminate while photos come down and projects are copied
  let fetched = null; let copied = null;
  try {
    if (syncOnNow(st)) fetched = await js(FETCH_FILES);
    copied = await js(COPY_TO_PC);
  } finally { win.setProgressBar(-1); }
  if (!copied) {
    await dialog.showMessageBox(win, { type: 'error', title: 'Turn off sync', message: 'Sync is still on: the projects couldn\'t be copied to this PC.', detail: 'Nothing was changed. Try again in a moment; if it keeps happening, email info@riyeser.com.' });
    return;
  }
  await js("try{localStorage.setItem('riyeser.mode','local');localStorage.removeItem('riyeser.importLocal')}catch(e){}");
  win.loadURL(APP);
  refreshMenu();
  if (fetched && fetched.missing) {
    await dialog.showMessageBox(win, { type: 'warning', title: 'Sync is off', message: `Sync is off. ${fetched.missing} photo${fetched.missing === 1 ? '' : 's'} or drawing${fetched.missing === 1 ? '' : 's'} couldn't be brought down to this PC.`, detail: 'They are still in your As Built account. Turn sync on again with a good internet connection to get them.' });
  }
}

async function syncNow() {
  const st = await syncState();
  if (!syncOnNow(st)) return turnOnSync();
  await js('window.Data && Data.sync(true)');
  refreshMenu();
}

// Ctrl+P / Print…: press the page's own "Print or save as PDF" (its print pages are laid out for paper). Elsewhere,
// say where to find what can be printed.
async function printNow() {
  const done = await js(`(() => { const b = [...document.querySelectorAll('[data-act="print"], [data-rfiprint]')].find((x) => x.offsetParent !== null && !x.disabled); if (b) { b.click(); return true; } return false; })()`);
  if (done) return;
  await dialog.showMessageBox(win, { type: 'info', title: 'Print', message: 'Open what you want to print first.',
    detail: 'In a project, open its menu and choose the report, schedule, labels or defect you need, then press Print or save as PDF (or Ctrl+P).' });
}

// ---------- menu ----------
let lastState = { mode: 'local', signedIn: false };
async function refreshMenu() { try { lastState = (await syncState()) || lastState; } catch { /* keep the last one */ } buildMenu(); }
function buildMenu() {
  const st = lastState;
  const on = syncOnNow(st);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'As Built', submenu: [
      { label: 'Home', accelerator: 'Alt+Home', click: () => win && win.loadURL(APP) },
      { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: () => printNow() },
      { type: 'separator' },
      ...(backups ? backups.menuItems() : []),
      { type: 'separator' },
      { role: 'reload' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }, { type: 'separator' },
      { label: 'About', click: () => dialog.showMessageBox(win, { title: 'As Built', message: `As Built ${app.getVersion()}`, detail: `Riyeser · riyeser.com\nProjects on this PC are kept in:\n${app.getPath('userData')}` }) },
      { role: 'quit' },
    ] },
    { role: 'editMenu' },
    { label: 'Sync', submenu: [
      { label: syncLabel(st), enabled: false },
      { type: 'separator' },
      ...(on ? [{ label: 'Sync now', click: () => syncNow() }] : []),
      { label: 'Turn on sync…', enabled: !on, click: () => turnOnSync() },
      { label: st.mode === 'online' && !on ? 'Cancel and stay on this PC' : 'Turn off sync…', enabled: st.mode === 'online', click: () => turnOffSync() },
    ] },
    // Help → Updates: Riyeser Central installs them (core/program-updates-client.js); the label says when one is ready
    { label: 'Help', submenu: [
      { label: 'Help with As Built', click: () => shell.openExternal('https://riyeser.com/help/services.html') },
      { label: updates.menuLabel(updates.statusNow(UPDATES)), click: () => updates.openWindow({ BrowserWindow, parent: win, title: 'As Built', icon: path.join(__dirname, 'renderer', process.platform === 'win32' ? 'icon-services.ico' : 'icon-services.png'), accent: 'c2410c' }) },
      { type: 'separator' },
      { label: 'About As Built', click: () => dialog.showMessageBox(win, { title: 'As Built', message: `As Built ${app.getVersion()}`, detail: `Riyeser · riyeser.com\nProjects on this PC are kept in:\n${app.getPath('userData')}` }) },
    ] },
  ]));
}
const updates = require('./core/program-updates-client');
const UPDATES = { id: 'services', name: 'As Built', get version() { return app.getVersion(); }, get appData() { return app.getPath('appData'); } };
// Work still open in As Built: edits and drawings are saved on this PC as you go, but photos waiting to be sent to the
// online account would be cut short (the same thing its page asks about before closing: Data.state.photos)
async function asBuiltWork() {
  if (!win || win.isDestroyed()) return null;
  let n = 0;
  try { n = Number(await win.webContents.executeJavaScript('(() => { try { return (window.Data && Data.state && Data.state.photos) || 0; } catch (e) { return 0; } })()', true)) || 0; } catch { n = 0; }
  return n > 0 ? { busy: 'uploading', message: `${n === 1 ? 'A photo is' : `${n} photos are`} still being sent to your online account. Wait for ${n === 1 ? 'it' : 'them'} to finish, or update when you close As Built.` } : null;
}
function registerUpdates() {
  const handle = (name, fn) => ipcMain.handle(name, async (_e, ...args) => { try { return { ok: true, data: await fn(...args) }; } catch (e) { return { ok: false, error: e.message }; } });
  updates.register(handle, { ...UPDATES, version: app.getVersion(), appData: app.getPath('appData'), shell, unsaved: asBuiltWork, later: 'Update when I close As Built',
    onClosing: () => { for (const w of BrowserWindow.getAllWindows()) w.destroy(); app.quit(); } });
  setInterval(() => refreshMenu(), 30 * 1000).unref();   // the Sync status and the Updates label stay current
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
// OWNER-BACKUP: As Built's projects on this PC, backed up to Documents\Riyeser\As Built\Backups
let backups = null;
app.whenReady().then(async () => {
  const selfTest = process.argv.some((a) => a.startsWith('--self-test='));
  if (!selfTest) {
    backups = require('./core/backup-ui').backupUi({ app, dialog, shell, name: 'As Built', win: () => win,
      spec: require('./core/backup-specs').programSpec('services', { appData: app.getPath('appData') }) });
    await backups.applyPending().catch(() => null);   // before the window opens the projects
  }
  const freshPc = !fs.existsSync(path.join(app.getPath('userData'), 'Local Storage')) && !fs.existsSync(path.join(app.getPath('userData'), 'IndexedDB'));
  serveLocalCopy(session.defaultSession);
  // Camera (site photos), clipboard and full screen for the app; nothing else.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    let ok = false; try { ok = new URL(details.requestingUrl || wc.getURL()).origin === SITE; } catch { ok = false; }
    cb(ok && ['media', 'clipboard-sanitized-write', 'clipboard-read', 'fullscreen', 'notifications'].includes(permission));
  });
  session.defaultSession.on('will-download', (e, item) => {
    item.once('done', (ev, state) => { if (state === 'completed') shell.showItemInFolder(item.getSavePath()); });
  });
  if (process.argv.some((a) => a.startsWith('--self-test='))) {
    // CI: report and quit (no network needed).
    const out = process.argv.find((a) => a.startsWith('--self-test=')).slice(12);
    fs.writeFileSync(out, JSON.stringify({ name: app.getName(), version: app.getVersion(), bundled: !!ROOT, appPage: !!localFile(new URL(APP)), start: !!localFile(new URL(START)) }));
    app.quit(); return;
  }
  registerUpdates();
  buildMenu();
  createWindow();
  backups.startDaily();
  if (backups.pendingResult) setTimeout(() => backups.showPendingResult(), 1500);
  else if (freshPc) setTimeout(() => backups.firstRunOffer().catch(() => {}), 1500);
});
app.on('window-all-closed', () => app.quit());
