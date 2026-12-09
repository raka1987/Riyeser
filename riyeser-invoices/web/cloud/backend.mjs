// Riyeser Invoices online - answers the same requests as the PC's local server (server/main.mjs), but from the
// browser's copy of the business, kept in step with Riyeser online. The screens don't know the difference.
import { OnlineCore, OnlineError, SERIES, LOCAL_ONLY } from '../../shared/online.mjs';
import { recordRequest, RecordError, seriesOf } from '../../shared/records.mjs';
import { BrowserCompany } from './company.mjs';
import { canSettings, ROLES } from '../../shared/roles.mjs';

export const VERSION = typeof __VERSION__ === 'undefined' ? 'dev' : __VERSION__;   // set by the build

// ---- Where things are kept in the browser ---------------------------------------------------
// The sign-in (owner, 9 Dec 2026: "when I press Open Invoices online it just loads into my account... has all my details
// there"): kept only until the browser is closed (sessionStorage), unless the person ticks "Keep me signed in on this
// device" when signing in; then it's kept for REMEMBER_DAYS at most. Everything else stays in localStorage.
export const REMEMBER_DAYS = 30;
export function localStore(prefix = 'riyeser-invoices.', { local = globalThis.localStorage, session = globalThis.sessionStorage, clock = () => Date.now() } = {}) {
  const get = (st, n) => { try { return JSON.parse(st?.getItem(prefix + n) || 'null'); } catch { return null; } };
  const set = (st, n, v) => { try { if (v === null || v === undefined) st?.removeItem(prefix + n); else st?.setItem(prefix + n, JSON.stringify(v)); } catch { /* private mode */ } };
  const remembered = () => { const r = get(local, 'remember'); return !!(r && Number(r.until) > clock()); };
  return {
    read: (n) => {
      if (n !== 'signin') return get(local, n);
      if (remembered()) { const kept = get(local, 'signin'); if (kept) return kept; }
      else { set(local, 'signin', null); set(local, 'remember', null); }   // older copies kept it for good: forget it
      return get(session, 'signin');
    },
    write: (n, v) => {
      if (n !== 'signin') return set(local, n, v);
      if (v?.refresh && remembered()) { set(local, 'signin', v); set(session, 'signin', null); }
      else { set(session, 'signin', v?.refresh ? v : null); set(local, 'signin', null); }
    },
    remember: (on) => set(local, 'remember', on ? { until: clock() + REMEMBER_DAYS * 864e5 } : null),
  };
}
export function idbSnapshots(dbName = 'riyeser-invoices') {
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open(dbName, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('businesses');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const run = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const tx = db.transaction('businesses', mode); const q = fn(tx.objectStore('businesses')); tx.oncomplete = () => { res(q?.result); db.close(); }; tx.onerror = () => rej(tx.error); }); };
  return {
    load: (ws) => run('readonly', (s) => s.get(ws)).catch(() => null),
    save: (ws, snap) => run('readwrite', (s) => s.put(snap, ws)).catch(() => {}),
    clear: () => run('readwrite', (s) => s.clear()).catch(() => {}),
  };
}

const httpError = (status, message) => Object.assign(new Error(message), { status });

export class CloudBackend {
  constructor({ storage = localStore(), snapshots = idbSnapshots(), fetchImpl, online, newId = () => crypto.randomUUID() } = {}) {
    this.storage = storage; this.snapshots = snapshots; this.newId = newId;
    this.online = new OnlineCore({ storage, fetchImpl, online, devicePrefix: 'web', newId });
    this.co = null; this.ws = storage.read('business');   // { id, name }
    this.changeCount = 0; this.syncing = null; this.soonTimer = null; this.listeners = new Set();
  }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(); }

  // ---- Business ----------------------------------------------------------------------------
  async openBusiness(ws) {
    this.ws = { id: String(ws.id), name: String(ws.name || '') };
    this.storage.write('business', this.ws);
    const snap = await this.snapshots.load(this.ws.id);
    const id = this.ws.id;
    this.co = new BrowserCompany(snap || {}, { save: (s) => this.snapshots.save(id, s), newId: this.newId });
    // This device's link to the business never travels (LOCAL_ONLY).
    this.co.setSettings({ online: { on: true, workspaceId: this.ws.id, workspaceName: this.ws.name }, setupDone: true });
    return this.co;
  }
  async leaveBusiness() { await this.co?.flush(); this.co = null; this.ws = null; this.storage.write('business', null); }
  async signOut() { await this.leaveBusiness(); this.storage.remember?.(false); this.online.signOut(); await this.snapshots.clear(); }
  // Opened again after the sign-in was forgotten (the browser was closed): the business's copy in this browser goes too,
  // unless it holds changes that haven't reached Riyeser online yet (they go up after the next sign-in).
  async forgetIfSignedOut() {
    if (this.online.signedIn() || !this.ws) return false;
    const snap = await this.snapshots.load(this.ws.id);
    const co = snap ? new BrowserCompany(snap, { save: () => {}, newId: this.newId }) : null;
    if (co && (co.dirtyRecords(1).length || co.dirtySettings(LOCAL_ONLY).length)) return false;
    this.ws = null; this.storage.write('business', null); await this.snapshots.clear();
    return true;
  }

  // ---- Keeping in step ---------------------------------------------------------------------
  sync() {
    if (this.syncing) return this.syncing;
    if (!this.co || !this.online.signedIn()) return Promise.resolve({ skipped: true });
    const co = this.co; this.online.state.running = true;
    this.syncing = this.online.syncCompany(co, { onApplied: () => { this.changeCount += 1; this.emit(); } })
      .then((r) => { this.online.state.lastSync = new Date().toISOString(); this.online.state.lastError = ''; return r; })
      .catch((e) => { this.online.state.lastError = e.message; return { error: e.message, code: e.code }; })
      .finally(() => { this.online.state.running = false; this.syncing = null; co.flush(); });
    return this.syncing;
  }
  soon() { clearTimeout(this.soonTimer); this.soonTimer = setTimeout(() => this.sync(), 1500); }
  startTimers() {
    if (this.timers) return; this.timers = true;
    setInterval(() => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') this.sync(); }, 30000);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.sync());
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.sync(); else this.co?.flush(); });
      window.addEventListener('pagehide', () => this.co?.flush());
    }
  }
  status() {
    const co = this.co; const cfg = co?.getSettings().online || {};
    return { cloud: true, signedIn: this.online.signedIn(), email: this.online.auth?.email || '', needCode: !!this.online.pendingMfa,
      on: !!cfg.on, workspaceId: this.ws?.id || '', workspaceName: this.ws?.name || '', central: null,
      lastSync: this.online.state.lastSync, running: this.online.state.running, lastError: this.online.state.lastError,
      notices: co ? co.syncGet('notices', []) : [],
      // Used with a PC (Settings → Online access; off unless a PC has linked): until anything has come, say so.
      pcLink: !!co?.getSettings().pcLink,
      noPcYet: !!co && !!co.getSettings().pcLink && !co.records.size && !this.online.state.lastError,
      team: co ? co.syncGet('team', null) : null, me: this.me(), pick: false,
      waiting: co ? co.dirtyRecords(1000).length : 0, changeCount: this.changeCount };
  }

  // The signed-in person in this business: { id, name, role } (from the last sync).
  me() {
    const t = this.co?.syncGet('team', null); if (!t?.me) return null;
    const u = (t.users || []).find((x) => x.id === t.me.id);
    return { id: t.me.id, role: t.me.role, name: u?.name || u?.email || this.online.auth?.email || '' };
  }
  role() { return this.me()?.role; }

  // A number for a new invoice, quote, receipt...: from this device's reserved block; with the internet a new block
  // is fetched when it runs out. Without one, nothing can be numbered (two devices would clash).
  async readyNumber(series) {
    const blocks = this.co.syncGet('blocks', {});
    const b = blocks[series];
    const left = b ? (b.to - b.next + 1) + (b.queued ? b.queued.to - b.queued.from + 1 : 0) : 0;
    if (left > 0) return;
    try { await this.online.topUpBlocks(this.co, this.ws.id, [series]); }
    catch (e) { throw httpError(503, e.code === 'offline' ? 'A new number needs the internet for a moment. Try again when you\'re back online.' : e.message); }
  }

  // ---- The same requests as the PC's server ------------------------------------------------------
  async request(path, { method = 'GET', body } = {}) {
    const url = new URL(path, 'http://x/');
    const [head, id, action] = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const query = Object.fromEntries(url.searchParams);
    const b = body === undefined ? undefined : JSON.parse(JSON.stringify(body));
    if (head === 'about') return { version: VERSION, data: 'riyeser.com/invoices (online)', cloud: true };
    // Price for online access is still to be decided: free while it's being tried out.
    if (head === 'trial') return { limit: 90, daysLeft: 90, licensed: true };
    if (head === 'online') return this.onlineRequest(method, id, b);
    if (!this.co) throw httpError(401, 'Pick a business first.');
    const co = this.co;
    if (head === 'settings') {
      if (method === 'GET') return co.getSettings();
      if (method === 'PUT') {
        // pcLink is this device's view of the business, not a setting a role guards.
        const only = Object.keys(b || {}).every((k) => k === 'pcLink');
        if (!only && !canSettings(this.role())) throw httpError(403, `As ${ROLES[this.role()]?.label || this.role()} you can't change settings. Ask the owner.`);
        const out = co.setSettings(b);
        if (b.business?.name && this.ws) { this.ws.name = b.business.name; this.storage.write('business', this.ws); }
        this.soon(); return out;
      }
    }
    if (head === 'businesses' && method === 'GET') return { current: this.ws.id, list: [{ id: this.ws.id, name: this.ws.name }] };
    if (head === 'history') return co.history();
    if (head === 'backups') return [];
    if (method === 'POST' && !id) { const s = seriesOf(head, b || {}); if (s && SERIES.includes(s) && !b.number) await this.readyNumber(s); }
    try {
      const who = this.me()?.name;
      const out = recordRequest(co, { method, head, id, action, query, body: b && who ? { ...b, changedBy: who } : b }, { takeNumber: (s) => this.online.takeNumber(co, s), changed: () => this.soon(), role: this.role() });
      if (out === undefined) throw httpError(404, 'Unknown request');
      return out;
    } catch (e) { if (e instanceof RecordError) throw httpError(e.status, e.message); throw e; }
  }

  async onlineRequest(method, id, b) {
    if (method === 'GET' && !id) return this.status();
    try {
      if (id === 'signin') { this.storage.remember?.(!!b?.remember); const r = await this.online.signIn(String(b?.email || '').trim(), String(b?.password || '')); return { ...r, ...this.status() }; }
      if (id === 'code') { await this.online.verifyCode(b?.code); return this.status(); }
      if (id === 'businesses') return await this.online.businesses();
      if (id === 'create') return await this.online.createBusiness(String(b?.name || ''), String(b?.yourName || ''));
      if (id === 'signup') return await this.online.signUp(String(b?.email || '').trim(), String(b?.password || ''));
      if (id === 'accept') { await this.online.team(String(b.ws), 'inv_accept_invite'); return { ok: true }; }
      if (id === 'team') {
        if (!this.ws) throw new OnlineError('Pick a business first.');
        await this.online.team(this.ws.id, String(b?.call || 'inv_team'), b?.args || {});
        this.co.syncSet('team', await this.online.team(this.ws.id)); this.emit();
        return this.status();
      }
      if (id === 'sync') { const r = await this.sync(); this.emit(); return { ...this.status(), result: r }; }
      if (id === 'clear-notices') { this.co?.syncSet('notices', []); return this.status(); }
      if (id === 'signout') { await this.signOut(); this.emit(); return this.status(); }
      if (id === 'leave') { await this.leaveBusiness(); this.emit(); return this.status(); }
    } catch (e) { if (e instanceof OnlineError) throw httpError(400, e.message); throw e; }
    throw httpError(404, 'Unknown request');
  }
}
