// Riyeser Invoices - keeping a business in step with Riyeser online (the Riyeser Link Supabase project, see
// online/invoices-online.sql). Shared by the Windows program (server/sync.mjs keeps the sign-in in a file) and the
// web and phone app at riyeser.com/invoices (web/cloud keeps it in the browser).
//
//   * Sign in with the Riyeser account (two-step code if the account has one). Only the sign-in is kept, never the
//     password.
//   * Send what changed here (push), then fetch what changed online (pull). Offline, changes wait and go later. The
//     online side decides which of two changes to the same record is later; the other is kept there, and a notice
//     is shown here.
//   * Invoice and other numbers come from a reserved block (20 at a time) so PCs and phones never clash.

export const ONLINE = {
  url: 'https://goaugynxeatzqzifpoes.supabase.co',
  key: 'sb_publishable_-hYqz3gbSvsH-1rX_HLV4A_eSTp3XXL',
};
// Settings that belong to one device only and never travel.
export const LOCAL_ONLY = ['online', 'setupDone'];
export const SERIES = ['invoice', 'quote', 'credit', 'receipt', 'purchase', 'order'];
const BLOCK = 20;
export const TEAM_CALLS = ['inv_team', 'inv_invite', 'inv_cancel_invite', 'inv_set_user', 'inv_remove_user', 'inv_set_plan', 'inv_accept_invite'];

export class OnlineError extends Error { constructor(message, code) { super(message); this.code = code; } }

// storage: { read(name) -> object|null, write(name, object) }  (names: 'signin', 'device')
export class OnlineCore {
  constructor({ storage, fetchImpl, online = ONLINE, devicePrefix = 'pc', newId }) {
    // Browsers refuse fetch called on another object, so it is called through a wrapper.
    this.storage = storage; this.fetch = fetchImpl || ((...a) => globalThis.fetch(...a)); this.online = online;
    this.auth = storage.read('signin');
    if (!this.auth?.refresh) this.auth = null;
    this.device = storage.read('device')?.id;
    if (!this.device) { this.device = `${devicePrefix}-${newId()}`; storage.write('device', { id: this.device }); }
    this.pendingMfa = null;
    this.state = { running: false, lastSync: null, lastError: '' };
  }

  async http(path, { method = 'POST', body, token } = {}) {
    let r;
    try {
      r = await this.fetch(`${this.online.url}${path}`, {
        method, headers: { apikey: this.online.key, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch { throw new OnlineError("Can't reach Riyeser online. Check the internet connection.", 'offline'); }
    const text = await r.text(); let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (!r.ok) throw new OnlineError(json?.msg || json?.message || json?.error_description || json?.error || `Riyeser online answered ${r.status}`, r.status === 401 ? 'signin' : 'error');
    return json;
  }

  // ---- Signing in ------------------------------------------------------------------------
  async signIn(email, password) {
    const t = await this.http('/auth/v1/token?grant_type=password', { body: { email, password } });
    const factor = (t.user?.factors || []).find((f) => f.status === 'verified' && (f.factor_type || 'totp') === 'totp');
    if (factor) { this.pendingMfa = { token: t.access_token, refresh: t.refresh_token, factor: factor.id, email: t.user.email }; return { needCode: true }; }
    this.saveAuth(t);
    return { needCode: false, email: t.user?.email };
  }
  async verifyCode(code) {
    const p = this.pendingMfa;
    if (!p) throw new OnlineError('Sign in again first.');
    const ch = await this.http(`/auth/v1/factors/${p.factor}/challenge`, { token: p.token, body: {} });
    const t = await this.http(`/auth/v1/factors/${p.factor}/verify`, { token: p.token, body: { challenge_id: ch.id, code: String(code).replace(/\s/g, '') } });
    this.pendingMfa = null;
    this.saveAuth({ ...t, user: { ...(t.user || {}), email: t.user?.email || p.email } });
    return { email: p.email };
  }
  saveAuth(t) {
    this.auth = { access: t.access_token, refresh: t.refresh_token, expires: Date.now() + (Number(t.expires_in) || 3600) * 1000, email: t.user?.email || this.auth?.email || '' };
    this.storage.write('signin', { ...this.auth, session: t.user ? { user: t.user } : undefined });
  }
  // The sign-in may be shared (Invoices online and riyeser.com/link): read it again, in case the other refreshed or logged out.
  reload() { const a = this.storage.read('signin'); this.auth = a?.refresh ? a : null; return this.auth; }
  signOut() { this.auth = null; this.pendingMfa = null; this.storage.write('signin', {}); }
  signedIn() { return !!this.auth?.refresh; }
  async token() {
    if (this.storage.lock) this.reload();
    if (!this.signedIn()) throw new OnlineError('Log in to Riyeser first.', 'signin');
    if (Date.now() < this.auth.expires - 60000) return this.auth.access;
    const refresh = async () => {
      if (this.storage.lock && this.reload() && Date.now() < this.auth.expires - 60000) return;   // the other one just did it
      if (!this.auth) throw new OnlineError('Your Riyeser log-in has ended. Log in again.', 'signin');
      try { this.saveAuth(await this.http('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: this.auth.refresh } })); }
      catch (e) { if (e.code !== 'offline') { this.signOut(); throw new OnlineError('Your Riyeser log-in has ended. Log in again.', 'signin'); } throw e; }
    };
    await (this.storage.lock ? this.storage.lock(refresh) : refresh());
    return this.auth.access;
  }
  async rpc(name, args) { return this.http(`/rest/v1/rpc/${name}`, { token: await this.token(), body: args }); }
  async businesses() { return this.rpc('inv_my_businesses', {}); }
  async createBusiness(name, yourName = '') { return this.rpc('inv_create_business', { name, your_name: yourName }); }
  async signUp(email, password) {
    const t = await this.http('/auth/v1/signup', { body: { email, password } });
    if (t?.access_token) { this.saveAuth(t); return { signedIn: true }; }
    return { confirm: true };   // Supabase sends an email to confirm the address first
  }
  // Settings -> Users: the business's users, invitations and plan, and the owner's changes to them.
  async team(ws, call = 'inv_team', args = {}) {
    if (!TEAM_CALLS.includes(call)) throw new OnlineError('Unknown request');
    const t = await this.rpc(call, { ...args, ws });
    return t;
  }

  // ---- Numbers from a reserved block ----------------------------------------------------------
  // The next number in this series, or null when the block is used up.
  takeNumber(co, series) {
    const blocks = co.syncGet('blocks', {});
    let b = blocks[series];
    if (b && b.next > b.to && b.queued) b = { next: b.queued.from, to: b.queued.to };
    if (!b || b.next > b.to) return null;
    const n = b.next; blocks[series] = { ...b, next: n + 1 }; co.syncSet('blocks', blocks);
    return n;
  }
  async topUpBlocks(co, ws, only = SERIES) {
    const blocks = co.syncGet('blocks', {});
    const numbering = co.getSettings().numbering || {};
    for (const s of only) {
      const b = blocks[s];
      if (b && b.to - b.next + 1 >= 5) continue;
      if (b?.queued) continue;
      const atLeast = Math.max((Number(numbering[s]?.counter) || 0) + 1, b ? b.to + 1 : 1);
      const got = await this.rpc('inv_reserve_numbers', { ws, series: s, how_many: BLOCK, at_least: atLeast });
      blocks[s] = b && b.next <= b.to ? { ...b, queued: got } : { next: got.from, to: got.to };
    }
    co.syncSet('blocks', blocks);
  }

  // ---- One round: send, then fetch ----------------------------------------------------------
  async syncCompany(co, { onApplied } = {}) {
    const cfg = co.getSettings().online;
    if (!cfg?.on || !cfg.workspaceId) return { skipped: true };
    const ws = cfg.workspaceId;
    let sent = 0; let got = 0; const conflicts = [];
    for (let i = 0; i < 50; i++) {
      const recs = co.dirtyRecords(500);
      const sets = i === 0 ? co.dirtySettings(LOCAL_ONLY) : [];
      if (!recs.length && !sets.length) break;
      const r = await this.rpc('inv_push', { ws, device: this.device, records: recs, settings: sets });
      co.markSent(recs); co.markSettingsSent(sets);
      sent += recs.length; conflicts.push(...(r.conflicts || []));
      if (recs.length < 500) break;
    }
    let since = co.syncGet(`rev:${ws}`, 0);
    for (let i = 0; i < 200; i++) {
      const p = await this.rpc('inv_pull', { ws, since, max_items: 1000 });
      co.transaction(() => {
        for (const rec of p.records || []) if (co.applyRemote(rec)) got += 1;
        for (const s of p.settings || []) if (!LOCAL_ONLY.includes(s.key)) co.applyRemoteSetting(s);
      });
      since = p.rev; co.syncSet(`rev:${ws}`, since);
      if (!p.more) break;
    }
    try { co.syncSet('team', await this.rpc('inv_team', { ws })); } catch { /* older database: no users yet */ }
    const role = co.syncGet('team', null)?.me?.role;
    if (role !== 'accountant') await this.topUpBlocks(co, ws);
    if (conflicts.length) {
      const notices = co.syncGet('notices', []);
      notices.unshift(...conflicts.map((c) => ({ ...c, at: new Date().toISOString() })));
      co.syncSet('notices', notices.slice(0, 50));
    }
    if (got && onApplied) onApplied(got);
    return { sent, got, conflicts: conflicts.length };
  }
}
