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
import { today } from '../shared/dates.mjs';
import { Online, OnlineError } from './sync.mjs';
import { recordRequest, RecordError } from '../shared/records.mjs';
import { canSettings, ROLES } from '../shared/roles.mjs';
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';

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

// ---- Who's using this PC -----------------------------------------------------------------
// With online on and more than one user in the business, each person picks themselves and enters their PIN (kept on
// this PC only, as a scrypt hash in pc-pins.json). Their role then applies here as it does online.
let pcUser = null;   // { id, name, role }
const pinFile = () => join(DATA, 'pc-pins.json');
const pins = () => { try { return JSON.parse(readFileSync(pinFile(), 'utf8')); } catch { return {}; } };
const hashPin = (pin, salt) => scryptSync(String(pin), salt, 32).toString('hex');
function team(co) { const cfg = co.getSettings().online || {}; return cfg.on ? co.syncGet('team', null) : null; }
function people(co) { return team(co)?.users || []; }
// No team (online off), or one person: no picking; the signed-in account's role (owner when offline).
function currentRole(co) {
  const t = team(co);
  if (!t) return undefined;
  if (people(co).length <= 1) return t.me?.role;
  return pcUser?.role || null;   // null: nobody picked yet
}
function whoStatus(co) {
  const list = people(co); const p = pins();
  return { users: list.map((u) => ({ id: u.id, name: u.name || u.email, role: u.role, hasPin: !!p[u.id] })), pick: list.length > 1,
    me: list.length > 1 ? pcUser : (team(co)?.me ? { ...team(co).me, name: list[0]?.name || '' } : null), team: team(co) };
}

function onlineStatus(co) {
  const cfg = co.getSettings().online || {};
  return { ...whoStatus(co), signedIn: online.signedIn(), email: online.auth?.email || '', needCode: !!online.pendingMfa, on: !!cfg.on,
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
  if (target.endsWith('index.html')) out = out.toString('utf8').replace(/"\/?(app\.js|styles\.css)"/g, `"$1?v=${VERSION}"`);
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
      if (!canSettings(currentRole(co))) return fail(res, 403, `As ${ROLES[currentRole(co)]?.label || 'someone not signed in'} you can't change settings. Ask the owner.`);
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
        // pcLink travels: the web and phone app then knows this business is used with a PC.
        co.setSettings({ online: { on: true, workspaceId: String(b.workspaceId), workspaceName: String(b.workspaceName || '') }, pcLink: true });
        const r = await syncNow(); return send(res, 200, { ...onlineStatus(co), result: r });
      }
      if (id === 'sync') { const r = await syncNow(); return send(res, 200, { ...onlineStatus(co), result: r }); }
      if (id === 'off') { co.setSettings({ online: { ...(co.getSettings().online || {}), on: false } }); return send(res, 200, onlineStatus(co)); }
      if (id === 'signout') { pcUser = null; online.signOut(); co.setSettings({ online: { ...(co.getSettings().online || {}), on: false } }); return send(res, 200, onlineStatus(co)); }
      if (id === 'team') {
        const ws = co.getSettings().online?.workspaceId;
        if (!ws) return fail(res, 400, 'Turn on Online access first.');
        const out = await online.team(ws, String(b.call || 'inv_team'), b.args || {});
        if (b.call !== 'inv_accept_invite') co.syncSet('team', b.call === 'inv_team' || !b.call ? out : await online.team(ws));
        return send(res, 200, onlineStatus(co));
      }
      if (id === 'use') {   // pick who's using this PC: { userId, pin }
        const u = people(co).find((x) => x.id === b.userId);
        const pin = String(b.pin || '');
        if (!u) return fail(res, 404, 'That person is no longer a user of this business.');
        if (!/^\d{4,8}$/.test(pin)) return fail(res, 400, 'A PIN is 4 to 8 numbers.');
        const all = pins(); const have = all[u.id];
        if (!have) { const salt = randomBytes(16).toString('hex'); all[u.id] = { salt, hash: hashPin(pin, salt) }; writeFileSync(pinFile(), JSON.stringify(all), { mode: 0o600 }); }
        else if (!timingSafeEqual(Buffer.from(hashPin(pin, have.salt), 'hex'), Buffer.from(have.hash, 'hex'))) return fail(res, 403, "That PIN isn't right.");
        pcUser = { id: u.id, name: u.name || u.email, role: u.role };
        return send(res, 200, onlineStatus(co));
      }
      if (id === 'lock') { pcUser = null; return send(res, 200, onlineStatus(co)); }
      if (id === 'clear-pin') {   // the owner resets someone's PIN on this PC
        if (currentRole(co) !== 'owner') return fail(res, 403, 'Only the owner can reset a PIN.');
        const all = pins(); delete all[b.userId]; writeFileSync(pinFile(), JSON.stringify(all), { mode: 0o600 });
        return send(res, 200, onlineStatus(co));
      }
      if (id === 'clear-notices') { co.syncSet('notices', []); return send(res, 200, onlineStatus(co)); }
    } catch (e) { return fail(res, e instanceof OnlineError ? 400 : 500, e.message); }
  }

  if (head === 'backups') {
    if (method === 'GET') return send(res, 200, folder.backups());
    if (method === 'POST' && !id) { folder.dailyBackup(today()); return send(res, 200, folder.backups()); }
    if (method === 'POST' && id === 'restore') { const b = await body(req); folder.restoreBackup(b.name); return send(res, 200, { ok: true }); }
  }

  // Records: /api/<kind>[/<id>[/restore]] (shared/records.mjs)
  if (KINDS.includes(head)) {
    const q = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    const b = method === 'POST' || method === 'PUT' ? await body(req) : undefined;
    // Synced with Riyeser online: numbers come from this PC's reserved block, so phones and other PCs never clash.
    const takeNumber = co.getSettings().online?.on ? (series) => online.takeNumber(co, series) : undefined;
    const role = currentRole(co);
    if (role === null && method !== 'GET') return fail(res, 401, "Choose who's using Riyeser Invoices first.");
    // Who changed it, when the person is known.
    const who = pcUser?.name || (role ? whoStatus(co).me?.name : '');
    const withWho = b && who ? { ...b, changedBy: who } : b;
    try { return send(res, 200, recordRequest(co, { method, head, id, action, query: q, body: withWho }, { takeNumber, changed: soon, role: role || undefined })); }
    catch (e) { if (e instanceof RecordError) return fail(res, e.status, e.message); throw e; }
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
