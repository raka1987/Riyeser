// Riyeser Central: the Control centre's lock (it was the 🔒 Admin panel), what it reads about the
// business, and the changes an owner or admin can make from it.
//
// On a PC linked to an online business the Control centre opens only for the business's owner or an admin: their
// Riyeser account's email and password, then a fresh 6-digit code from their authenticator app (two-step sign-in is
// required). The unlocked session is held in memory only (never saved, never the PC's own sign-in) and it locks again
// after 15 minutes without anything done in it, the same as Riyeser Link's Management and Link Office's Advanced
// checks (link/relaychecks.js). A PC that isn't linked to an online business has no one to ask, so it opens straight
// away (it only has this PC's things in it).
//
// No internet: Riyeser can't check a password or a code, so nothing about the business can be read or changed. The
// Control centre still opens for the owner or admin whose Riyeser account is signed in on this PC (the role Riyeser
// last told this PC), at the "this PC only" level: it shows this PC's programs, updates and backups and says which
// sections need a connection. Everything that require() guards (fresh start, restore, uninstall, update settings,
// demo mode, online connections, removing the licence) stays locked until a full sign-in. Staff never get in.
//
// Every read and every change goes to Riyeser's server with the unlocked person's own session; the server checks the
// business, the role and two-step sign-in again each time (team-chat.sql: is_admin, is_owner). Nothing here decides.
// Demo mode: any email and the code 123456, and made-up people and PCs for Sample Trading Co.
//
// Easier two-step sign-in (owner, 5 Dec 2026; team-chat.sql "Easier two-step"): after the password, a PC ticked "Trust
// this PC for 30 days" opens without a code while it's inside the window the business chose (the server checks; only a
// SHA-256 of this PC's key is kept there, the key itself is in this PC's store, encrypted with Windows' own protection
// when it can be); or a backup code; or "Email me a code" once Riyeser sends them. A business whose owner made two-step
// optional for admins lets an admin without it in with the password. Demo: backup code demo2-codes, emailed code 246810.
const crypto = require('crypto');
const CC = require('../renderer/control-centre');

const IDLE_LOCK = 15 * 60 * 1000;
const DEMO_CODE = '123456';
const DEMO_BACKUP = 'demo2codes'; const DEMO_EMAIL_CODE = '246810';
const OFFLINE_NEEDS = 'This needs an internet connection, so Riyeser can check it’s you. Connect, then unlock the Control centre with your two-step code.';
const uuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
const need = (v, what) => { if (!uuid(v)) throw new Error(`That ${what} doesn’t look right. Close the Control centre and open it again.`); return String(v); };
const JOB_IDS = CC.JOBS.map((j) => j[0]);
const MOD_IDS = CC.MODS.map((m) => m[0]);
const PROG_IDS = CC.PERSON_PROGS.map((p) => p[0]); const AREA_IDS = CC.AREAS.map((a) => a[0]);
/** A person's programs (null: every program the business has) and levels, only ids Riyeser knows. */
const progsArg = (x) => (Array.isArray(x) ? [...new Set(x.filter((p) => PROG_IDS.includes(p)))] : null);
const levelsArg = (x) => { if (!x || typeof x !== 'object') return null; const o = {}; for (const a of AREA_IDS) if (a in x) o[a] = Math.max(0, Math.min(3, parseInt(x[a], 10) || 0)); return o; };
const PAYPAL_URL = /^https:\/\/(www\.)?(sandbox\.)?paypal\.com\//i;

class AdminLock {
  /**
   * opts: { makeOnline: () => Online (fresh, unsaved), readCompany: () => company.json | null, isDemo: () => bool,
   *   savedRole: () => { ws, email, role } | null (what Riyeser last said about the account signed in on this PC),
   *   deviceId: () => this PC's id, openExternal: (url) => void, now,
   *   shopTest: () => Promise: the program runs the shop link's test message and first sync (/online/api/shop/test),
   *   shopJoin: (handover) => Promise: hands this PC's shop and sync key to the program with the company file (multi-shop),
   *   trust: { get(email) -> { token, id } | null, set(email, { token, id }), del(email) }: this PC's trusted-device keys,
   *   pcName: () => this PC's name (shown in the person's trusted devices) }
   */
  constructor(opts = {}) {
    Object.assign(this, opts);
    this.now = opts.now || Date.now;
    this.admin = null;        // { online, email, ws, role, userId, until } | { offline: true, … } | { demo: true, … }
    this.pending = null;      // after the password, before the code
    this.demoData = null;
  }
  /** Does this PC need the lock? Only when it's linked to an online business (and not in demo mode). */
  needed() {
    if (this.isDemo && this.isDemo()) return true;
    const c = this.readCompany ? this.readCompany() : null;
    return !!(c && c.mode === 'online' && c.workspace_id);
  }
  state() {
    if (this.admin && this.now() > this.admin.until) this.admin = null;
    const needed = this.needed();
    if (this.admin && !this.isDemoNow() && this.admin.demo) this.admin = null;   // demo unlock ends with demo mode
    const a = this.admin;
    const pi = this.pending || {};
    return { needed, open: !needed || !!a, email: a ? a.email : null, until: a ? a.until : null, idle: IDLE_LOCK, demo: this.isDemoNow(), pendingCode: !!this.pending,
      // what the code step offers (easier two-step): trust this PC (unless the business wants a code every time), email codes
      code: this.pending ? { windowHours: pi.windowHours == null ? 8 : pi.windowHours, email: !!pi.emailCodes, backup: pi.backup !== false } : null,
      via: a && a.via ? a.via : null,
      // 'full': signed in with two-step; 'offline': this PC only; 'none': locked; 'local': a PC with no online business
      // 'viewer': not the owner or an admin, but People → Access lets them see the shops (or manage people): Shops only
      level: !needed ? 'local' : !a ? 'none' : a.offline ? 'offline' : a.viewer ? 'viewer' : 'full', role: a ? a.role || null : null,
      perms: a && a.viewer ? { ...a.perms } : null, accessRole: a && a.viewer ? a.accessRole : null };
  }
  isDemoNow() { return !!(this.isDemo && this.isDemo()); }
  /** Something was done in the Control centre: the 15 minutes start again. */
  touch() { if (this.admin && this.now() <= this.admin.until) this.admin.until = this.now() + IDLE_LOCK; return this.state(); }
  lock() { this.admin = null; this.pending = null; this.demoData = null; return this.state(); }
  /** For the things only the Control centre does (fresh start, restore, online mode…): throws while it's locked. */
  require() {
    const s = this.state();
    if (!s.open) throw new Error('Unlock the Control centre first: an owner or admin signs in with two-step sign-in.');
    if (s.level === 'offline') throw new Error(OFFLINE_NEEDS);
    if (s.level === 'viewer') throw new Error('That’s for the business’s owner or an admin.');
    this.touch();
    return this.admin;
  }

  /** Step 1: the Riyeser account's email and password. Two-step sign-in has to be on for it. */
  async unlock(email, password) {
    email = String(email || '').trim();
    if (this.isDemoNow()) {
      this.pending = { demo: true, email: email || 'sam@sampletrading.example', windowHours: 8, emailCodes: true, backup: true };
      if (this.demoTrusted) { this.demoOpen(this.pending, 'device'); return { opened: true, trusted: true, demo: true }; }   // demo: remembered in memory only
      return { needsCode: true, demo: true };
    }
    if (!email || !password) throw new Error('Type the email and password of the business\'s owner or an admin.');
    const o = this.makeOnline();
    let r;
    try { r = await o.signIn(email, String(password || '')); }
    catch (e) { if (e && e.status === 0) return this.unlockOffline(email); throw e; }
    if (!r || !r.needsCode) {
      // the owner made two-step optional for admins (and this person hasn't turned it on): in with the password
      const c = this.readCompany ? this.readCompany() : null;
      const pol = c && c.workspace_id && o.rpc ? await o.rpc('two_step_policy_get', { ws: c.workspace_id }).catch(() => null) : null;
      // two-step sign-in is off for customers (owner, 7 Dec 2026): in with the password
      const off = o.rpc ? (await o.rpc('two_step_required', {}).catch(() => null)) === false : false;
      if (off || (pol && pol.admins_required === false)) { this.pending = { online: o, email: r ? r.email : email }; await this.finish(this.pending, 'password'); return { opened: true }; }
      o.signOut(); this.pending = null; throw new Error('The Control centre needs two-step sign-in on that Riyeser account. Turn it on in Riyeser Link (your name → Two-step sign-in), then try again.');
    }
    this.pending = { online: o, email: r.email };
    // a trusted PC inside its window: no code (the server checks the window and that the key is this person's)
    const st = o.rpcPending ? await o.rpcPending('two_step_status', {}).catch(() => null) : null;
    if (st && typeof st === 'object' && st.rules) Object.assign(this.pending, { windowHours: Number(st.rules.window_hours), emailCodes: !!st.email_available, backup: true });
    else this.pending.backup = !!st;   // an older database: just the app's code
    const t = this.trust && this.trust.get(r.email);
    if (t && t.token && o.rpcPending) {
      const u = await o.rpcPending('two_step_use_device', { token: t.token }).catch(() => null);
      if (u && u.ok) { o.acceptPending(); await this.finish(this.pending, 'device'); return { opened: true, trusted: true }; }
      if (u && u.why === 'not_trusted') this.trust.del(r.email);
    }
    return { needsCode: true };
  }
  /** No internet: "this PC only", and only for the owner or admin whose Riyeser account is signed in on this PC. */
  unlockOffline(email) {
    const c = this.readCompany ? this.readCompany() : null; const saved = this.savedRole ? this.savedRole() : null;
    const ok = c && saved && saved.ws === c.workspace_id && ['owner', 'admin'].includes(saved.role) && String(saved.email || '').toLowerCase() === String(email || '').toLowerCase();
    this.pending = null;
    if (!ok) throw new Error('Can’t reach Riyeser, so it can’t check who you are. Without internet the Control centre only opens for the owner or admin whose Riyeser account is signed in on this PC. Check the internet and try again.');
    this.admin = { offline: true, email: saved.email, ws: c.workspace_id, role: saved.role, until: this.now() + IDLE_LOCK };
    return { offline: true };
  }
  /** Step 2: the 6-digit code (trust: "Trust this PC for 30 days" was ticked). Then: owner or admin of this PC's business? */
  async unlockCode(code, opts = {}) {
    const p = this.pending; if (!p) throw new Error('Sign in again.');
    if (p.demo) {
      if (String(code || '').replace(/\s+/g, '') !== DEMO_CODE) throw new Error('That code isn\'t right. In demo mode the code is 123456.');
      if (opts.trust) this.demoTrusted = true;
      return this.demoOpen(p, 'app');
    }
    await p.online.verifyCode(code);
    // trusted: this PC's key goes to Riyeser (only its SHA-256 is kept); a PC already trusted starts its window again
    const had = this.trust && this.trust.get(p.email);
    if (this.trust && (opts.trust || had) && p.online.rpc) {
      const token = (had && had.token) || crypto.randomBytes(32).toString('hex');
      try { const r = await p.online.rpc('two_step_trust_device', { token, label: `Riyeser Central on ${(this.pcName && this.pcName()) || 'this PC'}` }); this.trust.set(p.email, { token, id: (r && r.id) || null }); }
      catch { if (had) this.trust.del(p.email); }
    }
    return this.finish(p, 'app');
  }
  /** "Use a backup code" (after the password). Says how many are left. */
  async unlockBackup(code) {
    const p = this.pending; if (!p) throw new Error('Sign in again.');
    if (p.demo) {
      if (String(code || '').toLowerCase().replace(/[^a-z0-9]/g, '') !== DEMO_BACKUP) throw new Error('That backup code isn’t right. In demo mode it’s demo2-codes.');
      const st = this.demoOpen(p, 'backup'); return { ...st, left: 6 };
    }
    const r = await p.online.rpcPending('two_step_use_backup', { code: String(code || '') });
    if (!r || !r.ok) throw new Error((r && r.error) || 'That backup code isn’t right.');
    p.online.acceptPending(); const st = await this.finish(p, 'backup'); return { ...st, left: r.left };
  }
  /** "Can't use your app? Email me a code": sent straight away (the server decides whether this person may). */
  async emailSend() {
    const p = this.pending; if (!p) throw new Error('Sign in again.');
    if (p.demo) return { ok: true, to: 's•••@sampletrading.example' };
    return p.online.emailCode();
  }
  async unlockEmail(code) {
    const p = this.pending; if (!p) throw new Error('Sign in again.');
    if (p.demo) { if (String(code || '').replace(/\D/g, '') !== DEMO_EMAIL_CODE) throw new Error('That code isn’t right. In demo mode the emailed code is 246810.'); return this.demoOpen(p, 'email'); }
    const r = await p.online.rpcPending('two_step_email_verify', { code: String(code || '') });
    if (!r || !r.ok) throw new Error((r && r.error) || 'That code isn’t right.');
    p.online.acceptPending(); return this.finish(p, 'email');
  }
  demoOpen(p, via) {
    this.pending = null; this.demoData = CC.sample(this.now());
    this.admin = { email: this.demoData.me.email, name: this.demoData.me.name, role: 'owner', demo: true, via, until: this.now() + IDLE_LOCK };
    return this.state();
  }
  /** Signed in (and unlocked, one way or another): is this person the owner or an admin of this PC's business? */
  async finish(p, via) {
    const c = this.readCompany ? this.readCompany() : null;
    if (!c || !c.workspace_id) { this.pending = null; throw new Error('This PC isn\'t linked to a business.'); }
    const rows = await p.online.memberships().catch(() => []);
    const me = rows.find((r) => r.workspaces && r.workspaces.id === c.workspace_id);
    const user = (p.online.session && p.online.session.user) || {};
    if (me && !['owner', 'admin'].includes(me.role)) {
      // multi-shop: someone People → Access lets see takings and reports (or manage people) gets Shops, and nothing else
      const acc = await (p.online.rpc ? p.online.rpc('access_overview', { ws: c.workspace_id }) : Promise.resolve(null)).catch(() => null);
      const perms = (acc && acc.me && acc.me.perms) || {};
      if (perms.reports || perms.people) {
        this.pending = null;
        this.admin = { online: p.online, email: p.email, name: me.display_name || '', userId: user.id || null, ws: c.workspace_id, role: me.role, viewer: true, via,
          perms: Object.fromEntries(CC.PERMS.map(([k]) => [k, !!perms[k]])), accessRole: acc.me.role || 'cashier', until: this.now() + IDLE_LOCK };
        return this.state();
      }
    }
    if (!me || !['owner', 'admin'].includes(me.role)) { this.pending = null; p.online.signOut(); throw new Error(`Only ${c.name || 'the business'}'s owner, an admin, or someone People → Access lets see the shops can open the Control centre.`); }
    this.pending = null;
    this.admin = { online: p.online, email: p.email, name: me.display_name || '', userId: user.id || null, ws: c.workspace_id, role: me.role, via, until: this.now() + IDLE_LOCK };
    return this.state();
  }

  /**
   * What the Control centre shows about the business (control-centre.js draws it). Read with the unlocked person's
   * own session. Each part is null when it can't be read (offline, an older database); `online` says whether Riyeser
   * answered at all. Billing is read for the owner only (the server refuses anyone else).
   */
  async business() {
    const s = this.state();
    if (!s.open) throw new Error('Unlock the Control centre first: an owner or admin signs in with two-step sign-in.');
    this.touch();
    const a = this.admin;
    if (this.isDemoNow() || (a && a.demo)) { if (!this.demoData) this.demoData = CC.sample(this.now());
      if (this.demoData.twoStep) this.demoData.twoStep.policy.can_change_now = !(a && a.via && a.via !== 'app');   // the rules need the app's code
      const dd = JSON.parse(JSON.stringify(this.demoData)); return { online: true, demo: true, ...dd, seats: CC.sampleSeats(dd, this.now()) }; }
    if (!a) return null;                                    // a PC with no online business: only this PC's things
    if (a.offline) return { online: false, me: { email: a.email, role: a.role } };
    if (a.viewer) return this.viewerBusiness(a);
    const ws = encodeURIComponent(a.ws); const o = a.online;
    const get = (p) => o.call(p).catch(() => null); const rpc = (fn, args) => o.rpc(fn, args || { ws: a.ws }).catch(() => null);
    const owner = a.role === 'owner';
    const today = isoDay(this.now()); const from = isoDay(this.now() - 34 * 864e5);
    const [biz, pcs, people, requests, branches, relay, status, groups, lic, audit, tickets, bill, pp, access, invites, seats, shops, shopEvents, shopStock, accessCtl] = await Promise.all([
      get(`/rest/v1/workspaces?select=name,company_code,legal_name,tax_number,address,phone,email,country,require_approval&id=eq.${ws}`),
      get(`/rest/v1/devices?select=id,user_id,device_name,platform,app_version,linked_at,last_seen,programs,programs_at,retired_at&workspace_id=eq.${ws}&order=last_seen.desc`),
      get(`/rest/v1/members?select=user_id,display_name,role,job_role,extension,joined_at&workspace_id=eq.${ws}&order=display_name`),
      get(`/rest/v1/join_requests?select=id,display_name,email,branch_id,note,created_at&workspace_id=eq.${ws}&status=eq.pending&order=created_at`),
      get(`/rest/v1/branches?select=id,name,extension,code,branch_members(user_id)&workspace_id=eq.${ws}&order=name`),
      rpc('link_relay_status'), rpc('link_status'), rpc('ring_groups_list'), rpc('company_licence'),
      get(`/rest/v1/audit_log?select=id,at,actor,action,details&workspace_id=eq.${ws}&order=at.desc&limit=200`),
      rpc('my_tickets', {}),
      owner ? rpc('my_billing') : null,
      owner ? o.call('/functions/v1/paypal/status').catch(() => null) : null,
      // people's programs and access, and their join codes: null until Riyeser's server has them (the pages say so)
      get(`/rest/v1/members?select=user_id,programs,levels,joined_with&workspace_id=eq.${ws}`),
      get(`/rest/v1/person_invites?select=id,code,display_name,job_role,make_admin,programs,created_at,expires_at,used_by,used_at,cancelled_at,email,sent_count&workspace_id=eq.${ws}&order=created_at.desc&limit=100`),
      rpc('users_licences', { ws }),
      // multi-shop: what this person may see of the shops (the server gives only their shops, and costs only if allowed)
      rpc('shops_overview', { ws: a.ws, day_from: from, day_to: today }), rpc('shops_events', { ws: a.ws, day_from: from, day_to: today }), rpc('shops_stock', { ws: a.ws }),
      rpc('access_overview', { ws: a.ws }),
    ]);
    // easier two-step: the business's sign-in rules, and emailed-code sign-ins to check (null on an older database)
    // shop linking by code: each site's link code, the PCs asking to link and the rules (null on an older database)
    const [tsPolicy, tsAlerts, link] = await Promise.all([rpc('two_step_policy_get', { ws: a.ws }), rpc('two_step_alerts', { ws: a.ws }), rpc('link_overview', { ws: a.ws })]);
    return shapeBusiness({ biz, pcs, people, requests, branches, relay, status, groups, lic, audit, tickets, bill, pp, owner, access, invites, seats, shops, shopEvents, shopStock, accessCtl, today, from, tsPolicy, tsAlerts, link },
      { me: { id: a.userId, name: a.name, email: a.email, role: a.role }, ws: a.ws, deviceId: this.deviceId ? this.deviceId() : null, now: this.now() });
  }

  /** Shops only (and People → Access when they may manage people): nothing about people, PCs, plans or billing is read. */
  async viewerBusiness(a) {
    const o = a.online; const rpc = (fn, args) => o.rpc(fn, args).catch(() => null);
    const today = isoDay(this.now()); const from = isoDay(this.now() - 34 * 864e5);
    const [biz, shops, shopEvents, shopStock, accessCtl, link] = await Promise.all([
      o.call(`/rest/v1/workspaces?select=name,country&id=eq.${encodeURIComponent(a.ws)}`).catch(() => null),
      rpc('shops_overview', { ws: a.ws, day_from: from, day_to: today }), rpc('shops_events', { ws: a.ws, day_from: from, day_to: today }), rpc('shops_stock', { ws: a.ws }),
      a.perms.people ? rpc('access_overview', { ws: a.ws }) : null, a.perms.people ? rpc('link_overview', { ws: a.ws }) : null]);
    const w = Array.isArray(biz) && biz[0];
    return { online: !!(w || shops), viewer: true, business: w ? { name: w.name || '', country: w.country || '' } : null,
      me: { id: a.userId, name: a.name, email: a.email, role: a.role }, people: null, pcs: null,
      shops: shapeShops({ shops, shopEvents, shopStock, today, from }), shopsOff: !(shops && Array.isArray(shops.sites)),
      accessControl: accessCtl && Array.isArray(accessCtl.people) ? accessCtl : null, accessOff: !!a.perms.people && !(accessCtl && Array.isArray(accessCtl.people)), link: shapeLink(link) };
  }

  /**
   * A change from the Control centre. Only these, each with plain checked arguments; the server decides whether this
   * person may (owner or admin with two-step sign-in; billing and making admins: the owner only).
   */
  async act(name, args = {}) {
    const a = this.state().level === 'viewer' ? (this.touch(), this.admin) : this.require();   // a viewer: only what's checked below
    if (!a) throw new Error('This PC isn’t linked to an online business.');
    if (a.demo) return this.actDemo(name, args);
    if (a.viewer && !((name === 'shopsAck' && a.perms.reports) || (['accessPersonSave', 'linkDecide', 'linkInviteNew', 'linkInviteEmail', 'linkInviteCancel'].includes(name) && a.perms.people))) throw new Error('That’s for the business’s owner or an admin.');
    const o = a.online; const ws = a.ws; const q = encodeURIComponent;
    const job = (j) => (JOB_IDS.includes(j) ? j : 'staff'); const brs = (b) => (Array.isArray(b) ? b.filter(uuid) : []);
    const plan = (x = {}) => {
      const mods = (Array.isArray(x.mods) ? x.mods : []).filter((m) => MOD_IDS.includes(m)); if (!mods.length) throw new Error('Tick at least one program.');
      const users = {}; for (const [k, v] of Object.entries(x.users || {})) if (MOD_IDS.includes(k)) users[k] = Math.max(1, Math.min(500, parseInt(v, 10) || 1));
      return { mods, users, people: Math.max(1, Math.min(500, parseInt(x.people, 10) || 1)), period: x.period === 'yearly' ? 'yearly' : 'monthly', tills: Math.max(1, Math.min(100, parseInt(x.tills, 10) || 1)), buyNow: !!x.buyNow };
    };
    switch (name) {
      case 'setAccess': await o.rpc('set_access', { ws, person: need(args.id, 'person'), job_role: job(args.job), make_admin: !!args.admin, branch_ids: brs(args.branches) }); return true;
      case 'removePerson': await o.call(`/rest/v1/members?workspace_id=eq.${q(ws)}&user_id=eq.${q(need(args.id, 'person'))}`, { method: 'DELETE' }); return true;
      case 'decideJoin': await o.rpc('decide_join', { request: need(args.id, 'request'), approve: !!args.approve, job_role: args.approve ? job(args.job) : null, make_admin: !!(args.approve && args.admin), branch_ids: args.approve ? brs(args.branches) : [] }); return true;
      case 'personInvite': {
        const name = String(args.name || '').trim().slice(0, 60); if (!name) throw new Error('Type their name.');
        const ext = args.ext === '' || args.ext == null ? null : parseInt(args.ext, 10);
        if (ext != null && !(ext >= 10 && ext <= 9999)) throw new Error('An extension is 2 to 4 numbers, like 105. Or leave it empty.');
        return o.rpc('person_invite_create', { ws, display_name: name, job_role: job(args.job), make_admin: !!args.admin, branch_ids: brs(args.branches),
          programs: progsArg(args.programs), levels: levelsArg(args.levels), extension: ext }); }
      case 'personInviteCancel': await o.rpc('person_invite_cancel', { invite: need(args.id, 'code') }); return true;
      case 'personInviteEmail': {
        const name = String(args.name || '').trim().slice(0, 60); if (!name) throw new Error('Type their name.');
        const email = String(args.email || '').trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Type their email address, like ana@example.com.');
        const ext = args.ext === '' || args.ext == null ? null : parseInt(args.ext, 10);
        if (ext != null && !(ext >= 10 && ext <= 9999)) throw new Error('An extension is 2 to 4 numbers, like 105. Or leave it empty.');
        return o.rpc('person_invite_email', { ws, email, display_name: name, job_role: job(args.job), make_admin: !!args.admin, branch_ids: brs(args.branches),
          programs: progsArg(args.programs), levels: levelsArg(args.levels), extension: ext, send: true }); }
      case 'personInviteResend': return o.rpc('person_invite_resend', { invite: need(args.id, 'invitation'), send: args.send !== false });
      // edit a waiting invitation or join code, and a person's name (owner, 7 Dec 2026)
      case 'personInviteEdit': {
        const name = String(args.name || '').trim().slice(0, 60); if (!name) throw new Error('Type their name.');
        const email = args.email == null ? null : String(args.email).trim().toLowerCase();
        if (email != null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Type their email address, like ana@example.com.');
        return o.rpc('person_invite_edit', { invite: need(args.id, 'invitation'), display_name: name, email, job_role: job(args.job), make_admin: !!args.admin, programs: progsArg(args.programs) }); }
      case 'setMemberName': {
        const name = String(args.name || '').trim().slice(0, 60); if (!name) throw new Error('Type their name.');
        await o.rpc('member_set_name', { ws, person: need(args.id, 'person'), display_name: name }); return true; }
      case 'setPersonAccess': await o.rpc('set_person_access', { ws, person: need(args.id, 'person'), programs: progsArg(args.programs), levels: levelsArg(args.levels) }); return true;
      // multi-shop and People → Access: each checked again by the server (who may, which shops, the safety rules)
      case 'shopsAck': await o.rpc('shops_ack', { ws, key: String(args.key || '').slice(0, 120) }); return true;
      case 'siteSave': return o.rpc('site_save', { ws, site: uuid(args.id) ? args.id : null, code: String(args.code || '').trim().toUpperCase().slice(0, 8), name: String(args.name || '').trim().slice(0, 60),
        kind: ['shop', 'warehouse', 'head_office'].includes(args.kind) ? args.kind : 'shop', timezone: args.timezone ? String(args.timezone).slice(0, 60) : null,
        day_end: args.dayEnd === 'till_close' ? 'till_close' : 'midnight', company_name: args.companyName ? String(args.companyName).slice(0, 120) : null, why: String(args.why || '').slice(0, 300) });
      case 'groupSave': return o.rpc('shop_group_save', { ws, structure: args.structure === 'separate_companies' ? 'separate_companies' : 'one_company',
        pricing: ['addon_per_shop', 'higher_plan'].includes(args.pricing) ? args.pricing : 'undecided', why: String(args.why || '').slice(0, 300) });
      case 'pcJoin': {
        // this PC: its key comes back once, for its own program. Another PC: it collects its own key (shop-pickup.js)
        const thisPc = !!(this.deviceId && args.id === this.deviceId());
        const r = await o.rpc('site_device_join', { ws, device: need(args.id, 'PC'), site: need(args.site, 'shop'), role: ['till', 'shop_office', 'head_office'].includes(args.role) ? args.role : 'till', this_pc: thisPc });
        // this PC: its program gets the shop and its own sync key straight away (other PCs: Central on that PC, later)
        let handedOver = false;
        if (r && r.token && thisPc && this.shopJoin) { try { await this.shopJoin(r); handedOver = true; } catch { handedOver = false; } }
        return { handedOver, collects: !thisPc, site: r && r.site }; }
      // shop linking by code: a new code for a site, accept (after the matching number) or decline a PC, the link password
      case 'linkCodeNew': return o.rpc('site_link_code_new', { ws, site: need(args.site, 'shop'), why: String(args.why || 'Made a new link code').slice(0, 300) });
      case 'linkDecide': return o.rpc('link_request_decide', { ws, request: need(args.id, 'request'), accept: !!args.accept, matching: args.accept ? String(args.matching || '').slice(0, 4) : null,
        reason: args.accept ? null : String(args.reason || '').trim().slice(0, 300) });
      // invite codes (7 Dec 2026): a one-time code for one branch, emailed with the code itself, or cancelled
      case 'linkInviteNew': return o.rpc('link_invite_new', { ws, site: need(args.site, 'shop'), email: args.email ? String(args.email).trim().slice(0, 200) : null });
      case 'linkInviteEmail': return o.rpc('link_invite_email', { ws, invite: need(args.id, 'invite'), code: String(args.code || '').slice(0, 20), email: String(args.email || '').trim().slice(0, 200) });
      case 'linkInviteCancel': return o.rpc('link_invite_cancel', { ws, invite: need(args.id, 'invite') });
      case 'linkSettingsSave': return o.rpc('link_settings_save', { ws, password_on: !!args.passwordOn, password: args.password ? String(args.password).slice(0, 72) : null, why: String(args.why || '').slice(0, 300) });
      // shop linking by code, for THIS PC (Settings → This PC → Link this PC to a shop): the same phone call as the programs'
      case 'pcLinkCall': { const code = String(args.code || '').trim().slice(0, 40); const r = await o.rpc('link_code_lookup', { code });
        this.pcLink = r && r.status === 'ok' ? { call: { ...r, code } } : { ...(this.pcLink || {}), call: null, req: null };
        return { ...this.pcLinkState(), answer: r && r.status !== 'ok' ? { status: r.status, message: r.message || '', tries_left: r.tries_left } : null }; }
      case 'pcLinkSend': return this.pcLinkSend(o, args);
      case 'pcLinkCheck': return this.pcLinkCheck(o);
      case 'pcLinkCancel': { const q = (this.pcLink || {}).req; if (q && q.status === 'pending') await o.rpc('link_request_cancel', { request: q.id, secret: q.secret }).catch(() => null);
        this.pcLink = null; return this.pcLinkState(); }
      case 'pcLinkState': return this.pcLinkState();
      case 'pcLeave': await o.rpc('site_device_remove', { ws, device: need(args.id, 'PC'), why: String(args.why || 'Taken out of its shop').slice(0, 300) }); return true;
      case 'accessRoleSave': { const perms = {}; for (const k of CC.PERMS.map((x) => x[0])) if (args.perms && k in args.perms) perms[k] = !!args.perms[k];
        return o.rpc('access_role_save', { ws, role: String(args.role || ''), perms, why: String(args.why || '').slice(0, 300) }); }
      case 'accessPersonSave': { const ex = {}; for (const k of CC.PERMS.map((x) => x[0])) if (args.exceptions && k in args.exceptions) ex[k] = !!args.exceptions[k];
        return o.rpc('access_person_save', { ws, person: need(args.id, 'person'), role: String(args.role || 'cashier'), exceptions: ex, all_shops: !!args.allShops,
          site_ids: (Array.isArray(args.sites) ? args.sites : []).filter(uuid), programs: progsArg(args.programs), why: String(args.why || '').slice(0, 300) }); }
      case 'removePc': await o.call(`/rest/v1/devices?workspace_id=eq.${q(ws)}&id=eq.${q(need(args.id, 'PC'))}`, { method: 'DELETE' }); return true;
      case 'billingQuote': { const p = plan(args); return o.rpc('billing_quote', { ws, mods: p.mods, people: p.people, billing_period: p.period, users: p.users, tills: p.tills, ...(p.buyNow ? { buy_now: true } : {}) }); }
      case 'paypalSubscribe': { const p = plan(args);
        const r = await o.call('/functions/v1/paypal/subscribe', { method: 'POST', body: { ws, modules: p.mods, people: p.people, billing: p.period, users: p.users, tills: p.tills, ...(p.buyNow ? { buy_now: true } : {}) } });
        // the only thing that leaves Central: PayPal's own approval page, in the browser
        if (!r || !PAYPAL_URL.test(String(r.approve_url || ''))) throw new Error('PayPal didn’t answer the way Riyeser expected, so nothing was started. Try again in a minute.');
        await this.openExternal(r.approve_url);
        return { opened: true, ref: r.ref || r.order_ref || '' }; }
      case 'paypalCancel': return o.call('/functions/v1/paypal/cancel', { method: 'POST', body: { ws } });
      // Communications: ring groups, the relay between sites, phones at home and branches (the same as riyeser.com/link)
      case 'ringGroupSave': {
        const i = args.info || {}; const secs = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isInteger(n) && n >= lo && n <= hi ? n : d; };
        const info = { name: String(i.name || '').trim().slice(0, 60), extension: String(i.extension || '').replace(/\D/g, '').slice(0, 4), strategy: ['all', 'order', 'rotate'].includes(i.strategy) ? i.strategy : 'all',
          ring_seconds: secs(i.ring_seconds, 5, 120, 20), timeout_seconds: secs(i.timeout_seconds, 5, 300, 30), fallback: ['missed', 'group', 'person'].includes(i.fallback) ? i.fallback : 'missed',
          fallback_group: i.fallback === 'group' && uuid(i.fallback_group) ? i.fallback_group : null, fallback_user: i.fallback === 'person' && uuid(i.fallback_user) ? i.fallback_user : null };
        const people = (Array.isArray(args.people) ? args.people : []).slice(0, 50).map((m) => (m && uuid(m.user_id) ? { user_id: m.user_id }
          : m && /^\d{2,4}$/.test(String(m.phone_ext || '')) ? { phone_ext: String(m.phone_ext), phone_name: String(m.phone_name || '').slice(0, 60) } : null)).filter(Boolean);
        return o.rpc('ring_group_save', { ws, grp: uuid(args.id) ? args.id : null, info, people }); }
      case 'ringGroupDelete': await o.rpc('ring_group_delete', { ws, grp: need(args.id, 'ring group') }); return true;
      case 'ringGroupsConfirm': return o.rpc('ring_groups_confirm', { ws });
      case 'relaySet': return o.rpc('link_relay_set', { ws, enabled: !!args.on });
      case 'relayRevoke': return o.rpc('link_relay_revoke', { ws, office_id: String(args.office || '').slice(0, 80), allow: !!args.allow });
      case 'relayDeviceAdd': {
        const ext = String(args.ext || '').replace(/\D/g, ''); if (!/^\d{2,4}$/.test(ext)) throw new Error('Choose whose extension the phone at home rings.');
        return o.rpc('link_relay_device_add', { ws, extension: ext, label: String(args.label || '').trim().slice(0, 40) }); }
      case 'relayDeviceRemove': await o.rpc('link_relay_device_remove', { ws, device: need(args.id, 'phone') }); return true;
      case 'relayEnrollCode': return o.rpc('link_relay_enroll_code', { ws, region: String(args.region || '').trim().slice(0, 60), replaces: args.replaces ? String(args.replaces).slice(0, 80) : null, host: null });
      case 'branchCreate': { const n = String(args.name || '').trim().slice(0, 60); if (!n) throw new Error('Type the branch’s name, e.g. Nadi.'); return o.rpc('create_branch', { ws, branch_name: n }); }
      // easier two-step: the owner's sign-in rules (a real app code and a reason; the server checks both), and "Seen"
      case 'twoStepPolicySave': {
        const win = parseInt(args.window, 10); if (![0, 8, 24, 168].includes(win)) throw new Error('Choose how often a trusted PC asks for a code.');
        return o.rpc('two_step_policy_set', { ws, admins_required: args.required !== false, code_window_hours: win, email_codes: !!args.email, why: String(args.why || '').trim().slice(0, 300) }); }
      case 'twoStepSeen': await o.rpc('two_step_alert_seen', { ws, alert: parseInt(args.id, 10) || 0 }); return true;
      case 'openManage': await this.openExternal(args.sandbox === true ? 'https://www.sandbox.paypal.com/myaccount/autopay/' : 'https://www.paypal.com/myaccount/autopay/'); return true;
      default: throw new Error('The Control centre can’t do that from here.');
    }
  }
  /** What the Control centre shows of this PC's own request to link (never the request's secret or the key). */
  pcLinkState() {
    const l = this.pcLink || {}; const q = l.req || null;
    return { call: l.call || null, req: q && { id: q.id, status: q.status, matching: q.matching, sent_at: q.sent_at, business: q.business, asked_name: q.asked_name, site: q.site,
      pc_kind: q.pc_kind, decided_name: q.decided_name || null, reason: q.reason || null, linked: !!q.linked, handedOver: !!q.handedOver, test: q.test || null } };
  }
  async pcLinkSend(o, args = {}) {
    const c = (this.pcLink || {}).call; if (!c) throw new Error('Call head office first.');
    const kind = ['shop', 'warehouse', 'head_office'].includes(args.kind) ? args.kind : 'shop';
    const site = kind === 'head_office' && !uuid(args.site) ? ((c.sites || []).find((s) => s.kind === 'head_office') || {}).id : args.site;
    const crypto = require('crypto'); const secret = crypto.randomBytes(32).toString('hex');
    const r = await o.rpc('link_request_send', { code: c.code, site: need(site, 'branch'), pc_kind: kind, device: need(this.deviceId && this.deviceId(), 'PC'),
      device_name: String(require('os').hostname() || 'This PC').toUpperCase().slice(0, 60), program: 'central', password: args.password ? String(args.password).slice(0, 72) : null,
      secret_hash: crypto.createHash('sha256').update(secret).digest('hex') });
    if (!r || r.status !== 'pending') return { ...this.pcLinkState(), answer: { status: (r && r.status) || 'refused', message: (r && r.message) || '' } };
    this.pcLink = { ...this.pcLink, req: { ...r, pc_kind: kind, secret } };
    return this.pcLinkState();
  }
  /** The quiet check: accepted -> collect the key once, hand it to the program, and the program runs the test. */
  async pcLinkCheck(o) {
    const q = (this.pcLink || {}).req; if (!q) return this.pcLinkState();
    if (q.status === 'pending' || (q.status === 'accepted' && !q.linked)) {
      const a = await o.rpc('link_request_poll', { request: q.id, secret: q.secret });
      if (!a) q.status = 'gone'; else Object.assign(q, { status: a.status, decided_name: a.decided_name, reason: a.reason });
      if (q.status === 'accepted' && !q.held && a && !a.picked_up) { const d = await o.rpc('link_request_pickup', { request: q.id, secret: q.secret }); if (d && d.token) q.held = d; }
      if (q.held && !q.linked) {
        try { await this.shopJoin(q.held); q.handedOver = true; q.linked = true; q.held = null; }   // the key is kept in memory only until the program has it
        catch { q.handedOver = false; }
        if (q.linked && this.shopTest) { try { q.test = await this.shopTest(); } catch (e) { q.test = { ok: false, result: { ping: { ok: false, why: String((e && e.message) || e).slice(0, 200) } } }; } }
      }
    }
    return this.pcLinkState();
  }
  /** Demo mode: the same changes, on the made-up business in memory only. */
  actDemo(name, args = {}) {
    const d = this.demoData || (this.demoData = CC.sample(this.now()));
    const log = (action, details) => d.audit.unshift({ id: Date.now(), at: new Date(this.now()).toISOString(), actor: d.me.id, action, details });
    if (name === 'twoStepPolicySave') {
      const p = d.twoStep.policy; const win = parseInt(args.window, 10); const why = String(args.why || '').trim();
      if (!p.can_change_now) throw new Error('To change the sign-in rules, type a code from your authenticator app first.');
      if (![0, 8, 24, 168].includes(win)) throw new Error('Choose how often a trusted PC asks for a code.'); if (why.length < 3) throw new Error('Say why you’re changing it (a few words). It goes in the history.');
      const was = { ...p }; Object.assign(p, { admins_required: args.required !== false, code_window_hours: win, email_codes: !!args.email, updated_at: new Date(this.now()).toISOString(), updated_by: d.me.name });
      log('two_step.policy', { admins_required: { was: was.admins_required, now: p.admins_required }, code_window_hours: { was: was.code_window_hours, now: p.code_window_hours }, email_codes: { was: was.email_codes, now: p.email_codes }, why });
      return { ...p }; }
    if (name === 'twoStepSeen') { d.twoStep.alerts = d.twoStep.alerts.filter((x) => String(x.id) !== String(args.id)); return true; }
    if (name === 'setAccess') { const p = d.people.find((x) => x.id === args.id); if (!p) throw new Error('That person isn’t in the demo.');
      if (p.role !== 'owner') { p.job = JOB_IDS.includes(args.job) ? args.job : 'staff'; p.role = args.admin ? 'admin' : 'member'; }
      for (const b of d.branches) { b.people = b.people.filter((id) => id !== p.id); if ((args.branches || []).includes(b.id)) b.people.push(p.id); }
      log('members.update', { user_id: p.id }); return true; }
    if (name === 'removePerson') { const p = d.people.find((x) => x.id === args.id); if (!p || p.role === 'owner') throw new Error('The owner can’t be removed.');
      d.people = d.people.filter((x) => x.id !== p.id); d.branches.forEach((b) => { b.people = b.people.filter((id) => id !== p.id); }); log('members.delete', { display_name: p.name }); return true; }
    if (name === 'decideJoin') { const r = d.requests.find((x) => x.id === args.id); if (!r) return true; d.requests = d.requests.filter((x) => x !== r);
      if (args.approve) { const id = `u-${r.name.split(' ')[0].toLowerCase()}`; d.people.push({ id, name: r.name, role: args.admin ? 'admin' : 'member', job: JOB_IDS.includes(args.job) ? args.job : 'staff', ext: '', email: r.email });
        d.branches.forEach((b) => { if ((args.branches || []).includes(b.id)) b.people.push(id); }); }
      log(args.approve ? 'join_request.approved' : 'join_request.declined', { display_name: r.name }); return true; }
    if (name === 'personInvite') { const name2 = String(args.name || '').trim(); if (!name2) throw new Error('Type their name.');
      const code = `JOIN-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const at = new Date(this.now()); const expires = new Date(this.now() + 7 * 864e5).toISOString();
      (d.invites || (d.invites = [])).unshift({ id: `i-${Date.now()}`, code, name: name2, job: JOB_IDS.includes(args.job) ? args.job : 'staff', admin: !!args.admin, programs: progsArg(args.programs), at: at.toISOString(), expires, open: true });
      log('person_invite.create', { display_name: name2 }); return { id: d.invites[0].id, code, expires_at: expires, display_name: name2 }; }
    if (name === 'personInviteEmail') { const name2 = String(args.name || '').trim(); if (!name2) throw new Error('Type their name.');
      const email = String(args.email || '').trim().toLowerCase(); const expires = new Date(this.now() + 7 * 864e5).toISOString();
      (d.invites || (d.invites = [])).unshift({ id: `i-${Date.now()}`, code: '', email, sent: 1, name: name2, job: JOB_IDS.includes(args.job) ? args.job : 'staff', admin: !!args.admin, programs: progsArg(args.programs), at: new Date(this.now()).toISOString(), expires, open: true });
      log('person_invite.email', { display_name: name2 }); return { id: d.invites[0].id, email, link: 'https://riyeser.com/link/?invite=demo-link-not-real', emailed: true, expires_at: expires, display_name: name2 }; }
    if (name === 'personInviteResend') { const c = (d.invites || []).find((x) => x.id === args.id); if (c && args.send !== false) c.sent = (c.sent || 0) + 1;
      return { id: args.id, link: 'https://riyeser.com/link/?invite=demo-link-not-real', emailed: args.send !== false, expires_at: new Date(this.now() + 7 * 864e5).toISOString() }; }
    if (name === 'personInviteEdit') { const c = (d.invites || []).find((x) => x.id === args.id && x.open); if (!c) throw new Error('That invitation isn’t waiting any more.');
      const nm = String(args.name || '').trim().slice(0, 60); if (!nm) throw new Error('Type their name.');
      const em = args.email == null ? null : String(args.email).trim().toLowerCase();
      if (em && c.email && em !== c.email) { c.open = false; c.cancelled = true;
        d.invites.unshift({ ...c, id: `i-${Date.now()}`, email: em, sent: 1, name: nm, job: JOB_IDS.includes(args.job) ? args.job : 'staff', admin: !!args.admin, programs: progsArg(args.programs), at: new Date(this.now()).toISOString(), open: true, cancelled: false });
        log('person_invite.edit', { display_name: nm, new_email: true }); return { replaced: true, id: d.invites[0].id, email: em }; }
      Object.assign(c, { name: nm, job: JOB_IDS.includes(args.job) ? args.job : 'staff', admin: !!args.admin, programs: progsArg(args.programs) }); log('person_invite.edit', { display_name: nm }); return { id: c.id, edited: true }; }
    if (name === 'setMemberName') { const p = d.people.find((x) => x.id === args.id); if (!p) throw new Error('That person isn’t in the demo.');
      const nm = String(args.name || '').trim().slice(0, 60); if (!nm) throw new Error('Type their name.'); p.name = nm; log('member.rename', { display_name: nm }); return true; }
    if (name === 'personInviteCancel') { const c = (d.invites || []).find((x) => x.id === args.id); if (c) { c.open = false; c.cancelled = true; log('person_invite.cancel', { display_name: c.name }); } return true; }
    if (name === 'setPersonAccess') { const p = d.people.find((x) => x.id === args.id); if (!p || p.role === 'owner') throw new Error('The owner can always use everything.');
      d.access = d.access || {}; d.access[p.id] = { ...(d.access[p.id] || {}), programs: progsArg(args.programs), levels: levelsArg(args.levels) }; log('members.update', { user_id: p.id }); return true; }
    // multi-shop and People → Access in demo mode: the same rules, on the made-up business in memory only
    if (CC.DEMO_SHOP_ACTS.includes(name)) return CC.demoShopsAct(d, name, args, { me: d.me.id, now: this.now() });
    if (name === 'pcLinkState') return { call: null, req: null };
    if (/^pcLink/.test(name)) throw new Error('Demo mode doesn’t link this PC to a shop. Leave demo mode to link it.');
    if (name === 'removePc') { const p = d.pcs.find((x) => x.id === args.id); d.pcs = d.pcs.filter((x) => x.id !== args.id); if (p) log('devices.delete', { device_name: p.name }); return true; }
    if (name === 'billingQuote') { const n = (args.mods || []).length; const amount = n * 25 * (args.period === 'yearly' ? 10 : 1);
      return { amount, first_amount: amount, early_bird: false, due_now: amount, charged_today: true, charge_from: new Date(this.now()).toISOString().slice(0, 10), buy_now: !!args.buyNow, demo: true }; }
    if (['ringGroupSave', 'ringGroupDelete', 'ringGroupsConfirm', 'relaySet', 'relayEnrollCode', 'relayRevoke', 'relayDeviceAdd', 'relayDeviceRemove', 'branchCreate'].includes(name)) throw new Error('Demo mode doesn’t change the phones. Leave demo mode to set up your own.');
    if (name === 'paypalSubscribe' || name === 'paypalCancel' || name === 'openManage') throw new Error('Demo mode never takes a payment. Leave demo mode to pay for your own plan.');
    throw new Error('The Control centre can’t do that from here.');
  }
}

/** Only what the Control centre shows, in plain shapes (and never more than it needs). Each part null when unread. */
/** The multi-shop part of the model: null when Riyeser's server doesn't have the shops yet (the pages say so). */
function shapeShops({ shops, shopEvents, shopStock, today, from } = {}) {
  if (!shops || typeof shops !== 'object' || !Array.isArray(shops.sites)) return null;
  const arr = (x) => (Array.isArray(x) ? x : []);
  return { today, eventsFrom: from, sites: shops.sites, devices: arr(shops.devices), days: arr(shops.days), events: arr(shopEvents), stock: arr(shopStock), acks: arr(shops.acks),
    costs: !!shops.costs, group: shops.group || { structure: 'one_company', pricing: 'undecided' }, me: shops.me || {} };
}
const isoDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** link_overview() -> the Control centre's shop linking (codes, requests waiting, rules, how each PC was linked); null when unread. */
function shapeLink(l) {
  if (!l || typeof l !== 'object' || !Array.isArray(l.codes)) return null;
  const arr = (x) => (Array.isArray(x) ? x : []);
  return { codes: arr(l.codes), requests: arr(l.requests), invites: arr(l.invites), pcs: arr(l.pcs), recent: arr(l.recent), online: !!l.online,
    settings: { matching_number: true, link_password: !!(l.settings && l.settings.link_password) } };
}
function shapeBusiness({ biz, pcs, people, requests, branches, relay, status, groups, lic, audit, tickets, bill, pp, owner, access, invites, seats, shops, shopEvents, shopStock, accessCtl, today, from, tsPolicy, tsAlerts, link } = {}, { me = null, deviceId = null, now = Date.now() } = {}) {
  const arr = (x) => (Array.isArray(x) ? x : null);
  const w = arr(biz) && biz[0];
  const P = arr(people); const D = arr(pcs); const B = arr(branches);
  const online = [w, P, D, B, arr(requests), arr(audit), lic, status].some((x) => x != null && x !== false);
  const billing = bill && typeof bill === 'object' ? {
    subscription: bill.subscription || null, orders: arr(bill.orders) || [], payments: arr(bill.payments) || [], modules: ((bill.licence || lic || {}).modules) || {},
    paypalReady: !!(pp && pp.ready) && !bill.subscription, manageUrl: /sandbox/i.test(String(bill.paypal_manage_url || '')) ? 'sandbox' : 'live',
  } : null;
  return {
    online,
    twoStep: { policy: tsPolicy && typeof tsPolicy === 'object' && !Array.isArray(tsPolicy) ? tsPolicy : null, alerts: arr(tsAlerts) || [], off: online && !(tsPolicy && typeof tsPolicy === 'object' && !Array.isArray(tsPolicy)) },
    business: w ? { name: w.name || '', code: w.company_code || '', legal_name: w.legal_name || '', tax_number: w.tax_number || '', address: w.address || '', phone: w.phone || '', email: w.email || '', country: w.country || '', require_approval: w.require_approval !== false } : null,
    me,
    people: P && P.map((m) => ({ id: m.user_id, name: m.display_name || 'Someone', role: m.role || 'member', job: m.job_role || 'staff', ext: m.extension == null ? '' : String(m.extension), joined: m.joined_at || null })),
    requests: arr(requests) && requests.map((r) => ({ id: r.id, name: r.display_name || '', email: r.email || '', branchId: r.branch_id || null, note: r.note || '', at: r.created_at || null })),
    branches: B && B.map((b) => ({ id: b.id, name: b.name || '', code: b.code || '', ext: b.extension == null ? '' : String(b.extension), people: (b.branch_members || []).map((x) => x.user_id) })),
    // a PC that was replaced by a newer link of the same computer (retired_at) counts once
    pcs: D && D.filter((d) => !d.retired_at).map((d) => ({ id: d.id, name: d.device_name || 'A PC', userId: d.user_id || null, platform: d.platform || '', version: d.app_version || '', linkedAt: d.linked_at || null, lastSeen: d.last_seen || null,
      programs: (arr(d.programs) || []).filter((p) => p && p.id).map((p) => ({ id: String(p.id), version: p.version || '' })), programsAt: d.programs_at || null, thisPc: !!deviceId && d.id === deviceId })),
    plan: CC.planFrom(lic, now),
    comms: P || status || groups || relay ? CC.commsFrom({ status, groups, relay }, now) : null,
    audit: arr(audit),
    tickets: arr(tickets) && tickets.map((t) => ({ ref: t.ref || (t.number ? `T-${t.number}` : ''), subject: t.subject || '', status: t.status || 'open', updated: t.updated_at || t.last_at || t.created_at || null })),
    billing, billingOff: !!owner && online && !billing,
    access: arr(access) && Object.fromEntries(access.map((m) => [m.user_id, { programs: arr(m.programs), levels: m.levels && typeof m.levels === 'object' ? m.levels : null, joinedWith: m.joined_with || '' }])),
    invites: arr(invites) && invites.map((c) => { const used = !!c.used_at; const cancelled = !!c.cancelled_at; const expired = !c.expires_at || new Date(c.expires_at).getTime() <= now;
      return { id: c.id, code: c.code || '', email: c.email || '', sent: c.sent_count || 0, name: c.display_name || '', job: c.job_role || 'staff', admin: !!c.make_admin, programs: arr(c.programs), at: c.created_at || null, expires: c.expires_at || null,
        usedAt: c.used_at || null, usedBy: c.used_by || null, cancelled, open: !used && !cancelled && !expired }; }),
    seats: seats && Array.isArray(seats.plans) ? seats : null,
    shops: shapeShops({ shops, shopEvents, shopStock, today: today || isoDay(now), from }), shopsOff: online && !(shops && Array.isArray(shops.sites)),
    accessControl: accessCtl && Array.isArray(accessCtl.people) ? accessCtl : null, accessOff: online && !(accessCtl && Array.isArray(accessCtl.people)),
    link: shapeLink(link),
  };
}

module.exports = { AdminLock, IDLE_LOCK, DEMO_CODE, OFFLINE_NEEDS, shapeBusiness, shapeLink, sampleBusiness: (now) => CC.sample(now) };
