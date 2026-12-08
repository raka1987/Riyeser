// Riyeser Invoices - the local server. Serves the screens and a JSON API on
// 127.0.0.1 only (nothing on the network can reach it). No outside packages:
// Node's own http and SQLite.
//
//   node server/main.mjs [--port=3311] [--data=<folder>]
//
// Data folder: --data, else RIYESER_INVOICES_DATA, else
// %LOCALAPPDATA%\Riyeser\Invoices (Windows) or ~/.riyeser-invoices.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import { join, extname, resolve, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DataFolder, KINDS } from './store.mjs';
import { nextNumber, DEFAULT_PREFIX } from '../shared/numbering.mjs';
import { today } from '../shared/dates.mjs';
import { Online, OnlineError } from './sync.mjs';
import { formatNumber } from '../shared/numbering.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const PORT = Number(arg('port') || process.env.PORT || 3311);
const DATA = resolve(arg('data') || process.env.RIYESER_INVOICES_DATA
  || (process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Riyeser', 'Invoices') : join(homedir(), '.riyeser-invoices')));
const WEB = join(ROOT, 'web', 'dist');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const TRIAL_DAYS = 90;

const folder = new DataFolder(DATA);
export const online = new Online(DATA);
try { folder.current(); folder.dailyBackup(today()); } catch (e) { console.error('Backup failed:', e.message); }

// ---- Numbers for new documents ---------------------------------------------------
// documents: type invoice | quote | credit; payments: receipts; purchases.
const SERIES = { invoice: 'invoice', quote: 'quote', credit: 'credit' };
function assignNumber(co, kind, rec) {
  let series = null;
  if (kind === 'documents') series = SERIES[rec.type] || 'invoice';
  else if (kind === 'payments') series = 'receipt';
  else if (kind === 'purchases') series = rec.type === 'order' ? 'order' : 'purchase';
  if (!series || rec.number) return rec;
  const s = co.getSettings();
  const numbering = s.numbering || {};
  const cfg = numbering[series] || {};
  const used = new Set(co.list(kind).concat(co.list(kind, { trash: true })).map((r) => r.number).filter(Boolean));
  const prefix = cfg.prefix ?? DEFAULT_PREFIX[series];
  // Synced with Riyeser online: numbers come from this PC's reserved block, so phones and other PCs never clash.
  if (s.online?.on) {
    for (let n = online.takeNumber(co, series); n !== null; n = online.takeNumber(co, series)) {
      const number = formatNumber(prefix, n, cfg.digits || 4);
      if (used.has(number)) continue;
      co.setSettings({ numbering: { ...numbering, [series]: { ...cfg, counter: Math.max(Number(cfg.counter) || 0, n) } } });
      return { ...rec, number };
    }
  }
  const { number, counter } = nextNumber({ prefix, counter: cfg.counter || 0, digits: cfg.digits || 4, used });
  co.setSettings({ numbering: { ...numbering, [series]: { ...cfg, counter } } });
  return { ...rec, number };
}

// Closed periods: nothing dated on or before the lock date can change.
function lockedBy(co, rec) {
  const lock = co.getSettings().lockDate;
  const day = rec && (rec.date || rec.issueDate);
  return lock && day && String(day).slice(0, 10) <= lock ? lock : null;
}

// ---- Keeping in step with Riyeser online -----------------------------------------------
let syncing = null; let syncSoon = null; let changeCount = 0;
export async function syncNow() {
  if (syncing) return syncing;
  let co; try { co = folder.current(); } catch { return { skipped: true }; }
  if (!co.getSettings().online?.on || !online.signedIn()) return { skipped: true };
  online.state.running = true;
  syncing = online.syncCompany(co, { onApplied: () => { changeCount += 1; } })
    .then((r) => { online.state.lastSync = new Date().toISOString(); online.state.lastError = ''; return r; })
    .catch((e) => { online.state.lastError = e.message; return { error: e.message, code: e.code }; })
    .finally(() => { online.state.running = false; syncing = null; });
  return syncing;
}
let timers = false;   // the every-minute sync runs in the program, not in tests
const soon = () => { if (!timers) return; clearTimeout(syncSoon); syncSoon = setTimeout(() => syncNow().catch(() => {}), 3000); };

function onlineStatus(co) {
  const cfg = co.getSettings().online || {};
  return { signedIn: online.signedIn(), email: online.auth?.email || '', needCode: !!online.pendingMfa, on: !!cfg.on,
    workspaceId: cfg.workspaceId || '', workspaceName: cfg.workspaceName || '', central: Online.centralBusiness(),
    lastSync: online.state.lastSync, running: online.state.running, lastError: online.state.lastError,
    notices: co.syncGet('notices', []), waiting: co.dirtyRecords(1000).length, changeCount };
}

// ---- HTTP --------------------------------------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };

const send = (res, status, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
};
const fail = (res, status, message) => send(res, status, { error: message });

async function body(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 20 * 1024 * 1024) throw new Error('Too large'); chunks.push(c); }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function serveStatic(req, res) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const file = resolve(WEB, `.${p}`);
  if (!file.startsWith(WEB)) return fail(res, 403, 'Forbidden');
  const target = existsSync(file) && statSync(file).isFile() ? file : join(WEB, 'index.html');
  if (!existsSync(target)) return send(res, 200, '<p>Riyeser Invoices: the screens are not built yet (npm run build).</p>', 'text/html');
  // Never keep old screens after an update: the page names this version's files
  // (app.js?v=2.0.2) and the window always checks with the server first.
  let out = readFileSync(target);
  if (target.endsWith('index.html')) out = out.toString('utf8').replace(/\/(app\.js|styles\.css)"/g, `/$1?v=${VERSION}"`);
  res.writeHead(200, { 'Content-Type': TYPES[extname(target)] || 'application/octet-stream', 'Cache-Control': target.endsWith('index.html') ? 'no-store' : 'no-cache' });
  res.end(out);
}

async function api(req, res, parts) {
  const co = folder.current();
  const method = req.method;
  const [head, id, action] = parts;

  if (head === 'about' && method === 'GET') return send(res, 200, { version: VERSION, data: DATA });

  if (head === 'trial' && method === 'GET') {
    const file = join(DATA, 'trial.json');
    let t = null; try { t = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first run */ }
    if (!t?.startedAt) { t = { startedAt: new Date().toISOString() }; writeFileSync(file, JSON.stringify(t)); }
    const used = Math.floor((Date.now() - Date.parse(t.startedAt)) / 86400000);
    return send(res, 200, { limit: TRIAL_DAYS, daysLeft: Math.max(0, TRIAL_DAYS - used), licensed: !!t.licensed });
  }

  if (head === 'settings') {
    if (method === 'GET') return send(res, 200, co.getSettings());
    if (method === 'PUT') {
      const patch = await body(req);
      const out = co.setSettings(patch); soon();
      if (patch.business?.name) folder.renameBusiness(folder.businesses().current, patch.business.name);
      return send(res, 200, out);
    }
  }

  if (head === 'businesses') {
    if (method === 'GET') return send(res, 200, folder.businesses());
    if (method === 'POST') { const b = await body(req); return send(res, 200, folder.addBusiness(b.name)); }
    if (method === 'PUT' && id) return folder.switchTo(id) ? send(res, 200, { ok: true }) : fail(res, 404, 'No such business');
  }

  if (head === 'history' && method === 'GET') return send(res, 200, co.history());

  if (head === 'online') {
    try {
      if (method === 'GET' && !id) return send(res, 200, onlineStatus(co));
      const b = method === 'POST' ? await body(req) : {};
      if (id === 'signin') { const r = await online.signIn(String(b.email || '').trim(), String(b.password || '')); return send(res, 200, { ...r, ...onlineStatus(co) }); }
      if (id === 'code') { await online.verifyCode(b.code); return send(res, 200, onlineStatus(co)); }
      if (id === 'businesses') return send(res, 200, await online.businesses());
      if (id === 'link') {
        co.setSettings({ online: { on: true, workspaceId: String(b.workspaceId), workspaceName: String(b.workspaceName || '') } });
        const r = await syncNow(); return send(res, 200, { ...onlineStatus(co), result: r });
      }
      if (id === 'sync') { const r = await syncNow(); return send(res, 200, { ...onlineStatus(co), result: r }); }
      if (id === 'off') { co.setSettings({ online: { ...(co.getSettings().online || {}), on: false } }); return send(res, 200, onlineStatus(co)); }
      if (id === 'signout') { online.signOut(); co.setSettings({ online: { ...(co.getSettings().online || {}), on: false } }); return send(res, 200, onlineStatus(co)); }
      if (id === 'clear-notices') { co.syncSet('notices', []); return send(res, 200, onlineStatus(co)); }
    } catch (e) { return fail(res, e instanceof OnlineError ? 400 : 500, e.message); }
  }

  if (head === 'backups') {
    if (method === 'GET') return send(res, 200, folder.backups());
    if (method === 'POST' && !id) { folder.dailyBackup(today()); return send(res, 200, folder.backups()); }
    if (method === 'POST' && id === 'restore') { const b = await body(req); folder.restoreBackup(b.name); return send(res, 200, { ok: true }); }
  }

  // Records: /api/<kind>[/<id>[/restore]]
  if (KINDS.includes(head)) {
    if (method === 'GET' && !id) return send(res, 200, co.list(head, { trash: new URL(req.url, 'http://x').searchParams.get('trash') === '1' }));
    if (method === 'GET' && id) { const r = co.get(head, id); return r ? send(res, 200, r) : fail(res, 404, 'Not found'); }
    if (method === 'POST' && !id) {
      const rec = await body(req);
      const lock = lockedBy(co, rec);
      if (lock) return fail(res, 409, `The books are closed up to ${lock}. Pick a later date, or open the period in Settings.`);
      const made = co.transaction(() => co.insert(head, assignNumber(co, head, rec)));
      soon();
      return send(res, 200, made);
    }
    if (method === 'PUT' && id) {
      const rec = await body(req);
      const old = co.get(head, id);
      if (!old) return fail(res, 404, 'Not found');
      const lock = lockedBy(co, old) || lockedBy(co, rec);
      if (lock) return fail(res, 409, `The books are closed up to ${lock}: this can't change. Open the period in Settings first.`);
      const out = co.update(head, id, { ...rec, number: rec.number || old.number });
      soon();
      return send(res, 200, out);
    }
    if (method === 'DELETE' && id) {
      const old = co.get(head, id);
      if (old && lockedBy(co, old)) return fail(res, 409, `The books are closed up to ${lockedBy(co, old)}.`);
      if (new URL(req.url, 'http://x').searchParams.get('forever') === '1') return send(res, 200, { ok: co.purge(head, id) });
      const ok = co.trash(head, id); soon();
      return send(res, 200, { ok });
    }
    if (method === 'POST' && id && action === 'restore') return send(res, 200, { ok: co.restore(head, id) });
  }
  return fail(res, 404, 'Unknown request');
}

export const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) {
      // Only this PC's own pages may call the API (no other website in the browser).
      const origin = req.headers.origin;
      if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return fail(res, 403, 'Forbidden');
      return await api(req, res, url.pathname.slice(5).split('/').filter(Boolean).map(decodeURIComponent));
    }
    return serveStatic(req, res);
  } catch (e) {
    return fail(res, e instanceof SyntaxError ? 400 : 500, e.message || 'Something went wrong');
  }
});

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  timers = true;
  setInterval(() => syncNow().catch(() => {}), 60000).unref();
  setTimeout(() => syncNow().catch(() => {}), 2000).unref();
  server.listen(PORT, '127.0.0.1', () => console.log(`Riyeser Invoices ${VERSION} on http://127.0.0.1:${PORT} (data: ${DATA})`));
}
