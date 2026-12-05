// Sign in to Payroll with a Riyeser account (owner, 4-5 Dec 2026: "even without Riyeser Central, users can register and
// sign in", individually, online and offline, with "Remember me"). The same rules as Riyeser POS and Accounting
// (riyeser/account.py on main), so every Riyeser program on a PC agrees.
//
// Online, with the Riyeser email and password (and the two-step code when the account has one), against Riyeser Online
// (Supabase Auth, by REST, the way forgot.js and Riyeser Central do it):
//   1. The account's businesses (its rows in members). This PC already linked to a business: the account must be in
//      that one. Not linked yet: one business links this PC to it; several: the person chooses; none: they finish
//      setting up on riyeser.com first.
//   2. Linking writes what Riyeser Central writes, in the same places and formats: %APPDATA%\Riyeser\company.json (the
//      business), device.json (this PC's id, only when there isn't one), licence.json "online" (the plan) and
//      people.json (the business's people).
//   3. The person's own login in Payroll: the one matched to their Riyeser person (riyeser_person), else the one with
//      their email, else a new one: the owner and admins get a Super admin login, anyone else an Employee self-service
//      login (they see only their own payslips and leave until a Super admin gives them more). On a new Payroll (the
//      first-run screen), the owner's sign-in also finishes setup: it takes over the starting Super admin login and
//      names the company after the business.
//      A hash of the password they just used is kept on that login, so the same email and password work offline.
//
// Offline (Riyeser can't be reached): the same email and password are checked against that saved hash, only for a
// login matched to a Riyeser person. A wrong password online is never retried offline.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { appDataDir } = require('./licence');
const F = require('./forgot');

const SIGNUP_URL = 'https://riyeser.com/link/?signup';
const NO_BUSINESS = 'Your Riyeser account isn\'t in a business yet. Finish setting it up on riyeser.com (or ask your employer to invite you), then sign in here.';
const OFFLINE_FIRST = 'Can\'t reach Riyeser. Check the internet connection and try again. (Signing in with your Riyeser account without internet works once you\'ve signed in online on this PC.)';
const TICKET_MINUTES = 10, CODE_TRIES = 5;
const isEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
const clean = (v, n = 300) => (v == null ? '' : String(v).trim().slice(0, n));

function files(appData) {
  const dir = path.join(appData, 'Riyeser');
  const read = name => { try { const d = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch { return {}; } };
  const write = (name, data) => { fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, name); fs.writeFileSync(f + '.tmp', JSON.stringify(data, null, 1)); fs.renameSync(f + '.tmp', f); };
  return { read, write };
}

module.exports = function account(app, h) {
  const { db, hashPassword, verifyPassword, HttpError, bad, wrap, rateLimit, str, failsOf, audit, getSettings, setSetting, startSession, logLogin,
    setupNeeded = () => false, finishSetup = () => { }, getAppData = () => appDataDir() } = h;
  for (const col of ['riyeser_person TEXT']) { try { db.exec(`ALTER TABLE users ADD COLUMN ${col}`); } catch { /* already there */ } }

  // ---------------------------------------------------------------- Riyeser Online
  async function call(pathname, { method = 'GET', body, token } = {}) {
    const c = F.online();
    const headers = { apikey: c.key, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
    let r;
    try { r = await fetch(c.url + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) }); }
    catch { throw Object.assign(new HttpError(503, F.plain(0)), { unreachable: true }); }
    const text = await r.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!r.ok) throw Object.assign(new HttpError(r.status === 400 || r.status === 401 || r.status === 422 ? 401 : r.status === 429 ? 429 : 503, F.plain(r.status, data)), { upstream: r.status, unreachable: r.status >= 500 });
    return data;
  }
  async function businesses(x) {
    const q = new URLSearchParams({ select: 'role,job_role,display_name,workspaces(id,name,company_code,legal_name,tax_number,address,phone,email,country)', user_id: 'eq.' + x.uid });
    const rows = await call(`/rest/v1/members?${q}`, { token: x.token });
    return (Array.isArray(rows) ? rows : []).filter(r => r && r.workspaces && r.workspaces.id).map(r => {
      const w = r.workspaces;
      return { workspace_id: String(w.id), name: clean(w.name), company_code: clean(w.company_code, 40), legal_name: clean(w.legal_name), tax_number: clean(w.tax_number, 60),
        address: clean(w.address), phone: clean(w.phone, 60), email: clean(w.email), country: clean(w.country, 60), role: clean(r.role, 20),
        display_name: clean(r.display_name, 60), job_role: clean(r.job_role, 40) };
    });
  }
  function deviceId(fx) {
    const d = fx.read('device.json');
    if (d.id) return String(d.id);
    const id = crypto.randomUUID();
    fx.write('device.json', { id, note: 'This PC in Riyeser online. Written by a Riyeser program (Riyeser Central uses the same one).' });
    return id;
  }
  async function linkPc(x, b) {
    const fx = files(getAppData()), cur = fx.read('company.json');
    if (cur.mode === 'online' && cur.workspace_id && String(cur.workspace_id) !== b.workspace_id)
      throw new HttpError(409, `This PC is linked to ${cur.name || 'another business'}. Sign in with an account in that business (or unlink this PC in Riyeser Central first).`);
    fx.write('company.json', { ...cur, mode: 'online', workspace_id: b.workspace_id, company_code: b.company_code, name: b.name || 'My business', legal_name: b.legal_name,
      tax_number: b.tax_number, address: b.address, phone: b.phone, email: b.email, country: b.country, your_name: b.display_name, email_signed_in: x.email,
      linked_at: cur.linked_at || new Date().toISOString() });
    try {
      await call('/rest/v1/rpc/link_device', { method: 'POST', token: x.token, body: { ws: b.workspace_id, device: deviceId(fx), device_name: 'This PC',
        platform: process.platform, app_version: `Payroll ${require('./package.json').version}` } });
    } catch { /* the plan below still decides; Central (or the next sign-in) links the device again */ }
  }
  // the plan (licence.json "online", signed for this business and PC when Riyeser signs it) and the people (people.json). Never throws.
  async function refresh(x, ws) {
    const fx = files(getAppData()), now = new Date().toISOString();
    try {
      let s = null;
      try { s = await call('/functions/v1/licence', { method: 'POST', token: x.token, body: { ws, device: deviceId(fx) } }); } catch { s = null; }
      const signed = s && typeof s.sig === 'string' && s.licence && typeof s.licence === 'object' && String(s.workspace_id) === ws ? s : null;
      const data = signed ? signed.licence : await call('/rest/v1/rpc/company_licence', { method: 'POST', token: x.token, body: { ws } });
      if (data && typeof data === 'object' && data.modules) {
        const lic = fx.read('licence.json'), prev = lic.online && lic.online.signed;
        const keep = signed || (prev && String(prev.workspace_id) === ws ? prev : null);
        lic.online = { ...data, checkedAt: now, ...(keep ? { signed: keep } : {}) };
        fx.write('licence.json', lic);
      }
    } catch { /* the plan stays as it was */ }
    try {
      const q = cols => call('/rest/v1/members?' + new URLSearchParams({ select: cols, workspace_id: 'eq.' + ws, order: 'display_name' }), { token: x.token });
      let rows; try { rows = await q('user_id,display_name,role,job_role,joined_at,programs,levels,joined_with'); } catch { rows = await q('user_id,display_name,role,job_role,joined_at'); }
      if (Array.isArray(rows)) fx.write('people.json', { ws, at: now, people: rows.slice(0, 500).map(m => ({ id: clean(m.user_id, 40), name: clean(m.display_name, 60),
        role: ['owner', 'admin'].includes(m.role) ? m.role : 'member', job: clean(m.job_role, 40), joined: clean(m.joined_at, 40),
        ...('programs' in m ? { programs: Array.isArray(m.programs) ? m.programs.slice(0, 12).map(v => clean(v, 30)) : null, levels: m.levels && typeof m.levels === 'object' ? m.levels : null, code: clean(m.joined_with, 20) } : {}) })) });
    } catch { /* people stay as they were */ }
  }

  // ---------------------------------------------------------------- the person's own login in Payroll
  function freeUsername(email) {
    const base = email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 24) || 'user';
    let name = base.length >= 3 ? base : base + 'user', n = 2;
    while (db.prepare('SELECT 1 FROM users WHERE lower(username) = ?').get(name)) name = `${base}${n++}`;
    return name;
  }
  function ownUser(x, b, password, firstRun) {
    const email = x.email.trim().toLowerCase(), boss = ['owner', 'admin'].includes(b.role), pw = hashPassword(password);
    let u = db.prepare('SELECT * FROM users WHERE riyeser_person = ?').get(x.uid)
      || db.prepare("SELECT * FROM users WHERE riyeser_person IS NULL AND lower(trim(coalesce(email, ''))) = ?").get(email);
    // a new Payroll: the owner takes over the starting Super admin login (made with a random password nobody knows)
    if (!u && firstRun && boss) u = db.prepare("SELECT * FROM users WHERE role = 'admin' AND riyeser_person IS NULL ORDER BY id LIMIT 1").get();
    if (u) {
      db.prepare(`UPDATE users SET riyeser_person = ?, email = ?, password_hash = ?, active = 1${firstRun && u.username === 'admin' ? ', name = ?, username = ?' : ''} WHERE id = ?`)
        .run(...[x.uid, email, pw], ...(firstRun && u.username === 'admin' ? [b.display_name || u.name, freeUsername(email)] : []), u.id);
    } else {
      const r = db.prepare(`INSERT INTO users(name, username, password_hash, role, position, pay_type, pay_rate, on_timeclock, email, riyeser_person, perms, preset)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(b.display_name || email, freeUsername(email), pw, boss ? 'admin' : 'staff', b.job_role || (b.role === 'owner' ? 'Director' : ''),
        'salary', 0, 0, email, x.uid, boss ? null : JSON.stringify(require('./perms').PRESETS.self_service.perms), boss ? 'owner' : 'self_service');
      u = { id: r.lastInsertRowid };
      audit({ user: { id: null, name: `${b.display_name || email} (Riyeser account)` } }, 'Login added by signing in with a Riyeser account',
        `${email} signed in with their Riyeser account (${b.role || 'member'} of ${b.name}): ${boss ? 'Super admin' : 'Employee self-service'} login added.`);
    }
    return db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
  }

  // ---------------------------------------------------------------- the steps (a ticket between them, 10 minutes)
  const tickets = new Map();
  const newTicket = o => {
    for (const [k, v] of tickets) if (Date.now() - v.at > TICKET_MINUTES * 60e3) tickets.delete(k);
    if (tickets.size > 200) tickets.delete(tickets.keys().next().value);
    const t = crypto.randomBytes(24).toString('hex'); tickets.set(t, { ...o, at: Date.now(), tries: 0 }); return t;
  };
  const ticketOf = t => {
    const x = tickets.get(String(t || ''));
    if (!x || Date.now() - x.at > TICKET_MINUTES * 60e3) { tickets.delete(String(t || '')); throw new HttpError(401, 'That took too long. Sign in again.'); }
    return x;
  };

  async function finish(req, res, x, chosen) {
    const linked = F.linkedBusiness(getAppData());
    const list = x.list || (x.list = await businesses(x));
    let b;
    if (linked) {
      b = list.find(w => w.workspace_id === linked.workspace_id);
      if (!b) throw new HttpError(403, `That Riyeser account isn't in ${linked.name || 'the business this PC is linked to'}. Ask the business owner to invite you, or sign in with your Payroll username.`);
    } else if (!list.length) throw new HttpError(403, NO_BUSINESS);
    else if (chosen) { b = list.find(w => w.workspace_id === String(chosen)); if (!b) bad('Choose one of your businesses.'); }
    else if (list.length === 1) b = list[0];
    else {
      x.stage = 'choose'; x.at = Date.now();
      return res.json({ choose: list.map(w => ({ workspace_id: w.workspace_id, name: w.name, role: w.role })), ticket: x.ticket });
    }
    // a new Payroll is set up by the business's owner or an admin, before anything is linked or saved
    const firstRun = setupNeeded();
    if (firstRun && !['owner', 'admin'].includes(b.role)) throw new HttpError(403, `Payroll on this PC hasn't been set up yet. The owner of ${b.name} (or an admin) signs in first.`);
    if (!linked) await linkPc(x, b);
    await refresh(x, b.workspace_id);
    if (firstRun) finishSetup({ company_name: b.name || b.legal_name, country: x.country, timezone: x.timezone });   // checks the country first
    const u = ownUser(x, b, x.password, firstRun);
    tickets.delete(x.ticket);
    startSession(req, res, u, x.remember);
    logLogin(req, 'login', u);
    res.json({ ok: true, username: u.username, business: b.name, account: true });
  }

  // POST { email, password, remember, country?, timezone? } -> { ok } | { needs_code, ticket } | { choose: [...], ticket }
  async function signIn(req, res) {
    const b = req.body || {}, email = str(b.email || b.username, 200).toLowerCase(), password = String(b.password || '');
    if (!isEmail(email) || !password) bad('Type the email and password of your Riyeser account.');
    const fails = failsOf('acct' + email);
    if (fails.length >= 5) throw new HttpError(429, 'Too many tries for that account. Wait 10 minutes, then try again.');
    let r;
    try { r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }); }
    catch (e) {
      if (e.status === 401) { fails.push(Date.now()); logLogin(req, 'failed', null, email); throw e; }
      if (!e.unreachable) throw e;
      // offline: only a login matched to a Riyeser person, with the password saved at its last online sign-in
      const u = db.prepare("SELECT * FROM users WHERE active = 1 AND riyeser_person IS NOT NULL AND lower(trim(coalesce(email, ''))) = ?").all(email)
        .find(row => verifyPassword(password, row.password_hash));
      if (!u) throw new HttpError(503, OFFLINE_FIRST);
      startSession(req, res, u, !!b.remember);
      logLogin(req, 'login', u);
      return res.json({ ok: true, username: u.username, offline: true, account: true });
    }
    if (!r || !r.access_token || !r.user || !r.user.id) throw new HttpError(503, F.plain(500));
    const factor = F.mfaFactor(r.user);
    const x = { email, uid: r.user.id, token: r.access_token, password, remember: !!b.remember, country: str(b.country, 4), timezone: str(b.timezone, 60), factorId: factor ? factor.id : null };
    const key = newTicket(x), t = tickets.get(key); t.ticket = key;
    if (factor) { t.stage = 'code'; return res.json({ needs_code: true, ticket: key }); }
    t.stage = 'signed-in';
    return finish(req, res, t);
  }
  app.locals.accountSignIn = signIn;
  app.post('/api/auth/account', rateLimit(10, 10 * 60 * 1000), wrap(signIn));

  app.post('/api/auth/account/code', rateLimit(20, 15 * 60 * 1000), wrap(async (req, res) => {
    const x = ticketOf(req.body && req.body.ticket);
    if (x.stage !== 'code') bad('Sign in again.');
    const code = String((req.body && req.body.code) || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) bad('Type the 6-digit code from your authenticator app.');
    if (++x.tries > CODE_TRIES) { tickets.delete(x.ticket); throw new HttpError(429, 'Too many wrong codes. Sign in again in a few minutes.'); }
    const id = encodeURIComponent(x.factorId);
    const ch = await call(`/auth/v1/factors/${id}/challenge`, { method: 'POST', token: x.token, body: {} });
    let v;
    try { v = await call(`/auth/v1/factors/${id}/verify`, { method: 'POST', token: x.token, body: { challenge_id: ch && ch.id, code } }); }
    catch (e) { if (e.status === 401) throw new HttpError(401, 'That code isn\'t right. Type the newest code from your authenticator app.'); throw e; }
    if (!v || !v.access_token || (F.aalOf(v.access_token) && F.aalOf(v.access_token) !== 'aal2')) throw new HttpError(401, 'That code isn\'t right. Type the newest code from your authenticator app.');
    Object.assign(x, { token: v.access_token, stage: 'signed-in' });
    return finish(req, res, x);
  }));

  app.post('/api/auth/account/choose', rateLimit(20, 15 * 60 * 1000), wrap(async (req, res) => {
    const x = ticketOf(req.body && req.body.ticket);
    if (x.stage !== 'choose') bad('Sign in again.');
    return finish(req, res, x, req.body && req.body.workspace_id);
  }));

  return { SIGNUP_URL };
};
module.exports.SIGNUP_URL = SIGNUP_URL;
