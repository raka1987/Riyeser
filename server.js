// Riyeser Payroll: time clock, timesheets, payroll, payslips, leave and reports.
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { WebSocketServer } = require('ws');
const { db, DATA_DIR, DEMO, NEW_DB, DEFAULT_SETTINGS, hashPassword, verifyPassword, getSettings, setSetting, todayIn, addDays } = require('./db');

const PORT = process.env.PORT || 3000;
const app = express();
app.disable('x-powered-by');
// Behind a hosting proxy (Render sets RENDER=true), use the visitor's real IP so the login limits apply per person.
if (process.env.RENDER || process.env.TRUST_PROXY) app.set('trust proxy', 1);
const smallJson = express.json({ limit: '200kb' }), bigJson = express.json({ limit: '12mb' });
app.use((req, res, next) => (['/api/staff/import/wages', '/api/staff/import/wages/preview', '/api/staff/bank/preview', '/api/staff/bank/save', '/api/staff/brand/logo'].includes(req.path) ? bigJson : smallJson)(req, res, next));
app.get('/', (req, res) => res.redirect('/staff'));
// reading PDF bank statements in the browser: pdf.js, and Tesseract text recognition (OCR) for statements that are pictures
{
  const dir = m => path.dirname(require.resolve(m)), long = { maxAge: '30d', immutable: true };
  app.use('/vendor/pdfjs', express.static(path.join(dir('pdfjs-dist/package.json'), 'build'), long));
  app.use('/vendor/tesseract', express.static(path.join(dir('tesseract.js/package.json'), 'dist'), long));
  app.use('/vendor/tesseract-core', express.static(dir('tesseract.js-core/package.json'), long));
  app.use('/vendor/tessdata', express.static(path.join(dir('@tesseract.js-data/eng/package.json'), '4.0.0_best_int'), long));
}
// demo mode: the yellow banner on every screen, and the demo sign-in on the login screen
if (DEMO) {
  // Riyeser Central left demo mode while Payroll was open: nothing more is done with the practice records
  const ENDED = 'Demo mode has ended. Close this program and open it again.';
  let checked = 0, ended = false;
  app.use((req, res, next) => {
    if (Date.now() - checked > 3000) { checked = Date.now(); ended = !require('./demo').isOn(); }
    if (!ended) return next();
    if (req.path.startsWith('/api/')) return res.status(503).json({ error: ENDED });
    if (req.method === 'GET' && /^\/(staff(\.html)?)?$/.test(req.path)) return res.status(503).type('html').send(`<!doctype html><meta charset="utf-8"><title>Riyeser Payroll</title><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0"><p style="font-size:18px">${ENDED}</p></body>`);
    next();
  });
  const demoPage = require('./demo').page(require('fs').readFileSync(path.join(__dirname, 'public', 'staff.html'), 'utf8'));
  app.get(['/staff', '/staff.html'], (req, res) => { res.set('Cache-Control', 'no-store'); res.type('html').send(demoPage); });
}
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// ---------------------------------------------------------------- helpers
const toMin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
const fromMin = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const isTime = s => /^\d{2}:\d{2}$/.test(String(s || ''));
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } } // extra: more fields in the JSON answer
const bad = msg => { throw new HttpError(400, msg); };

// ---------------------------------------------------------------- licence (licence.js)
// The Windows program follows the company's Riyeser plan: after the free trial (or with an edited, copied or expired
// licence) new pay runs and pay-rate changes are locked here on the server. Viewing, printing and the time clock
// always work, and nothing is deleted. The hosted site and demo mode (practice records) aren't checked.
// app.locals.payrollLicence can be swapped in tests.
const payLicence = require('./licence');
const PR = require('./payrules');   // 2.5.0 overtime, weekend / night rates, public holidays
const TAX = require('./taxcalc'); // 2.7.0 Australian PAYG withholding and New Zealand PAYE from the official formulas
const FUNDS = require('./funds');
const PAYDAY = require('./payday');   // 2.9.0 New Zealand payday filing file (myIR upload)   // 2.6.0 payroll country: FNPF, superannuation or KiwiSaver, and their labels
app.locals.payrollLicence = payLicence.checker({ enforce: process.env.DESKTOP === '1' && !DEMO, ownDir: process.env.DATA_DIR || DATA_DIR });
const licenceNow = () => app.locals.payrollLicence();
// the free trial's stamp in the records file (trial-guard.js): once at start, then daily; never in demo mode
if (process.env.DESKTOP === '1' && !DEMO) {
  const stampTrial = () => payLicence.syncCompanyStamp(db, { ownDir: process.env.DATA_DIR || DATA_DIR });
  stampTrial(); setInterval(stampTrial, 24 * 3600 * 1000).unref();
}
class LockedError extends HttpError { constructor(l) { super(402, l.message || payLicence.ENDED); this.locked = { home_url: l.homeUrl, price: l.price }; } }
const needLicence = () => { const l = licenceNow(); if (!l.licensed) throw new LockedError(l); };
const requireLicence = (req, res, next) => { try { needLicence(); next(); } catch (e) { next(e); } };
const wrap = fn => (req, res, next) => { try { const r = fn(req, res, next); if (r && r.then) r.catch(next); } catch (e) { next(e); } };

function localNowISO(tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}

// Simple in-memory rate limit for public POSTs
const hits = new Map();
function rateLimit(max, windowMs) {
  return (req, res, next) => {
    const key = req.ip + req.path, now = Date.now();
    const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
    if (arr.length >= max) return res.status(429).json({ error: 'Too many requests — please try again shortly.' });
    arr.push(now); hits.set(key, arr); next();
  };
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
function broadcast(msg, staffOnly = false) {
  const data = JSON.stringify(msg);
  for (const c of wss.clients) if (c.readyState === 1 && (!staffOnly || c.user)) c.send(data);
}
function onlineStaff() {
  const m = new Map();
  for (const c of wss.clients) if (c.user) m.set(c.user.id, { id: c.user.id, name: c.user.name, position: c.user.position });
  return [...m.values()];
}
wss.on('connection', (ws, req) => {
  ws.user = userFromCookie(req.headers.cookie);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('close', () => { if (ws.user) broadcast({ type: 'presence', online: onlineStaff() }, true); });
  if (ws.user) broadcast({ type: 'presence', online: onlineStaff() }, true);
});
setInterval(() => { for (const c of wss.clients) { if (!c.isAlive) c.terminate(); else { c.isAlive = false; c.ping(); } } }, 30000).unref();

// ---------------------------------------------------------------- auth
function parseCookies(h) {
  const out = {};
  for (const part of String(h || '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}
function userFromCookie(cookieHeader) {
  const token = parseCookies(cookieHeader).sid;
  if (!token) return null;
  const row = db.prepare(`SELECT u.id, u.name, u.username, u.role, u.position, u.active, s.expires_at, s.last_seen FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(token);
  if (!row || row.expires_at < Date.now() || !row.active) return null;
  // last active (for the login report), at most once a minute
  if (!row.last_seen || Date.now() - row.last_seen > 60000) db.prepare('UPDATE sessions SET last_seen = ? WHERE token = ?').run(Date.now(), token);
  delete row.last_seen;
  return row;
}
// Login history: device in plain words, from the browser's user-agent
const deviceOf = ua => {
  ua = String(ua || '');
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return br ? `${os} · ${br}` : os;
};
const clientIp = req => String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().replace(/^::ffff:/, '');
function logLogin(req, event, u, username) {
  try { db.prepare('INSERT INTO login_log(user_id, username, event, at, ip, device) VALUES(?,?,?,?,?,?)')
    .run(u ? u.id : null, u ? u.username : str(username, 60), event, localNowISO(getSettings().timezone), clientIp(req), deviceOf(req.headers['user-agent'])); } catch { }
}
function requireStaff(req, res, next) {
  const u = userFromCookie(req.headers.cookie);
  if (!u) return res.status(401).json({ error: 'Please log in.' });
  req.user = u; next();
}
const ROLE_RANK = { staff: 1, manager: 2, admin: 3 };
// what each level is called: Staff (view + enter timesheets), Admin (view, enter, edit, reports), Super admin (all, incl. delete)
const ROLE_NAME = { staff: 'Staff', manager: 'Admin', admin: 'Super admin' };
const requireRole = role => (req, res, next) => requireStaff(req, res, () => {
  if ((ROLE_RANK[req.user.role] || 0) < ROLE_RANK[role]) return res.status(403).json({ error: `Requires ${ROLE_NAME[role]} access.` });
  next();
});

// Access by area (perms.js): Hidden / View / Add & edit / Full for each part of Payroll; Administrators have Full.
const P = require('./perms')({ db, requireStaff, HttpError });
const { requireArea, must, inScope, scopeSql, audit } = P;
const canArea = (req, area, need = 1) => P.levelOf(req.user, area) >= need;
// OWNER-LISTS (lists.js): Year / Period filters (financial year from Settings) and the sort fields each person may use
const LISTS = require('./lists');
const listRange = req => { const st = getSettings(); return LISTS.rangeFromQuery(req.query || {}, todayIn(st.timezone), st.financial_year_start, d => payPeriodOf(d, st)); };
// can add and edit timesheets for other people (their team only, for a supervisor)
function canTimesheets(user) { return !!user && P.levelOf(user, 'timesheets') >= 2; }
// Timesheet PIN: on the shared office PC, someone with timesheet access types their time-clock PIN to enter /
// edit everyone's timesheets for 15 minutes (recorded as done by them), without changing who is logged in.
const tsUnlocks = new Map(); // token -> { user_id, name, until }
const tsUnlockOf = req => {
  const t = String(req.headers['x-ts-unlock'] || ''); if (!t) return null;
  const u = tsUnlocks.get(t); if (!u || u.until < Date.now()) { tsUnlocks.delete(t); return null; }
  return u;
};
const canTimesheetsReq = req => canTimesheets(req.user) || !!tsUnlockOf(req);
// whose timesheets this request may add or change: someone in the person's scope (or anyone, for a timesheet PIN unlock)
const tsScope = (req, uid) => +uid === +req.user.id || (canTimesheets(req.user) && inScope(req.user, 'timesheets', uid, 2)) || (!!tsUnlockOf(req) && inScope({ id: tsUnlockOf(req).user_id }, 'timesheets', uid, 2));
const requireTimesheets = (req, res, next) => requireStaff(req, res, () => {
  if (!canTimesheetsReq(req)) return res.status(403).json({ error: 'You need timesheet access to do that. Ask a manager, or unlock with a timesheet PIN.' });
  next();
});


// ---- privileges (Settings & privileges): lowest level for each action
const PERMISSION_LABELS = {
  'timeclock.use': 'Use the shared time clock (anyone clocks in/out with their own PIN)',
};
const NEW_PERMISSION_DEFAULTS = { 'timeclock.use': 'staff' };
function perms() { try { return { ...NEW_PERMISSION_DEFAULTS, ...JSON.parse(getSettings().booking_permissions) }; } catch { return { ...NEW_PERMISSION_DEFAULTS }; } }
function can(user, action) {
  if (!user) return false;
  const need = perms()[action] || 'admin';
  return (ROLE_RANK[user.role] || 0) >= (ROLE_RANK[need] || 3);
}
const requirePerm = action => (req, res, next) => requireStaff(req, res, () => {
  if (!can(req.user, action)) return res.status(403).json({ error: `You don't have permission to ${(PERMISSION_LABELS[action] || action).toLowerCase()}. Ask a manager.` });
  next();
});

// A signed-in session. "Remember me" (owner, 4 Dec 2026): 30 days on this device; otherwise until the program (or
// browser) is closed, and at most 12 hours.
function startSession(req, res, u, remember) {
  const token = crypto.randomBytes(32).toString('hex');
  const days = remember ? 30 : 0.5;
  db.prepare('INSERT INTO sessions(token, user_id, expires_at, last_seen, device) VALUES(?,?,?,?,?)').run(token, u.id, Date.now() + days * 864e5, Date.now(), deviceOf(req.headers['user-agent']));
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/${remember ? `; Max-Age=${Math.round(days * 86400)}` : ''}${secure}`);
}
app.post('/api/auth/login', rateLimit(10, 10 * 60 * 1000), wrap(async (req, res) => {
  const who = str(req.body.username, 200);
  const u = db.prepare('SELECT * FROM users WHERE lower(username) = lower(?) AND active = 1').get(who.slice(0, 60));
  // an email address that isn't a Payroll username: sign in with the Riyeser account (account.js)
  if (!u && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(who) && app.locals.accountSignIn) return app.locals.accountSignIn(req, res);
  if (!u || !verifyPassword(String(req.body.password || ''), u.password_hash)) {
    logLogin(req, 'failed', u || db.prepare('SELECT id, username FROM users WHERE lower(username) = lower(?)').get(who.slice(0, 60)), who);
    throw new HttpError(401, 'Incorrect username or password.');
  }
  startSession(req, res, u, req.body.remember === true || req.body.remember === 'on' || req.body.remember === '1');
  logLogin(req, 'login', u);
  res.json({ ok: true });
}));
app.post('/api/auth/logout', (req, res) => {
  const token = parseCookies(req.headers.cookie).sid;
  if (token) { const s = db.prepare('SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(token); if (s) logLogin(req, 'logout', s); db.prepare('DELETE FROM sessions WHERE token = ?').run(token); }
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/auth/me', requireStaff, (req, res) => {
  const onShift = db.prepare('SELECT * FROM timesheets WHERE user_id = ? AND clock_out IS NULL ORDER BY id DESC LIMIT 1').get(req.user.id);
  const p = perms();
  const mine = db.prepare('SELECT clock_pin FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: { ...req.user, clock_pin: mine ? mine.clock_pin : '', timesheets: canTimesheets(req.user), perms: P.levelsFor(req.user), team_only: P.teamOnly(req.user), administrator: req.user.role === 'admin' },
    areas: P.AREAS, levels: P.LEVELS, presets: P.PRESETS, on_shift: onShift || null, settings: getSettings(),
    can: Object.keys(PERMISSION_LABELS).filter(a => can(req.user, a)), permission_labels: PERMISSION_LABELS, permissions: p });
});
app.post('/api/auth/password', requireStaff, wrap((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(String(req.body.current || ''), u.password_hash)) bad('Current password is incorrect.');
  const pw = String(req.body.password || '');
  if (pw.length < 8) bad('New password must be at least 8 characters.');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(pw), u.id);
  res.json({ ok: true });
}));

const BUILD = process.env.RENDER_GIT_COMMIT || String(Date.now());
app.get('/api/staff/licence', requireStaff, (req, res) => {
  const l = licenceNow();
  res.json({ licensed: l.licensed, mode: l.mode, days_left: l.daysLeft ?? null, source: l.source, message: l.message || null, grace_until: l.graceUntil || null, home_url: l.homeUrl, price: l.price });
});
app.get('/api/version', (req, res) => { res.set('Cache-Control', 'no-store'); res.json({ v: BUILD }); });
app.get('/api/public/info', (req, res) => { const s = getSettings(); res.json({ company_name: s.company_name, today: todayIn(s.timezone), demo: DEMO }); });

// ---------------------------------------------------------------- staff: employees
// on_timeclock left empty counts as "on the time clock": send it as 1 so the Staff form shows the box ticked
// (an empty value showed unticked, and saving the form then took the person off the timesheets)
const EMP_FIELDS = "id, name, username, role, position, phone, email, pay_type, pay_rate, COALESCE(ot_after_day, 0) AS ot_after_day, COALESCE(ot_exempt, 0) AS ot_exempt, fund_ee_rate, esct_rate, tax_tft, tax_resident, tax_medicare, tax_stsl, tax_tfn_applied, tax_code, tax_sl, tin, fnpf_no, bank_name, bank_account_name, bank_account, aliases, start_date, COALESCE(end_date, '') AS end_date, active, created_at, clock_pin, COALESCE(timesheet_admin, 0) AS timesheet_admin, COALESCE(on_timeclock, 1) AS on_timeclock, employee_no, perms, COALESCE(preset, '') AS preset, supervisor_id, COALESCE(team_only, 0) AS team_only";
// pay rates and bank details: only for people with access to them
const SENSITIVE = ['ot_after_day', 'ot_exempt', 'fund_ee_rate', 'esct_rate', 'tax_tft', 'tax_resident', 'tax_medicare', 'tax_stsl', 'tax_tfn_applied', 'tax_code', 'tax_sl', 'pay_type', 'pay_rate', 'tin', 'fnpf_no', 'bank_name', 'bank_account_name', 'bank_account', 'deductions'];
const shapeEmp = (req, e) => { if (!e) return e; const o = { ...e, access: P.permsOf(e) }; delete o.perms; if (!canArea(req, 'pay_rates')) for (const k of SENSITIVE) delete o[k]; return o; };
// names for pickers: the people in this person's scope (contact details only with Employees access).
// 2.4.0: current staff only (not people who have left, or whose last day has passed); ?former=1 adds former staff,
// marked former: 1, for looking back (e.g. the Timesheets person filter on past dates).
app.get('/api/staff/directory', requireStaff, (req, res) => {
  const wide = canArea(req, 'employees') || canArea(req, 'timesheets');
  const [w, p] = wide ? scopeSql(req.user, 'id') : ['id = ?', [req.user.id]];
  const today = todayIn(getSettings().timezone), current = "(active = 1 AND (COALESCE(end_date, '') = '' OR end_date >= ?))";
  res.json(db.prepare(`SELECT id, name, position, phone, email, role, COALESCE(on_timeclock, 1) AS on_timeclock, COALESCE(employee_no, '') AS employee_no, COALESCE(end_date, '') AS end_date,
      CASE WHEN ${current} THEN 0 ELSE 1 END AS former FROM users WHERE ${req.query.former === '1' ? '1 = 1' : current} AND ${w} ORDER BY former, name`).all(today, ...(req.query.former === '1' ? [] : [today]), ...p)
    .map(u => canArea(req, 'employees') ? u : { ...u, phone: '', email: '' }));
});
app.get('/api/staff/employees', requireArea('employees'), (req, res) => {
  const [w, p] = scopeSql(req.user, 'id');
  const rows = db.prepare(`SELECT ${EMP_FIELDS} FROM users WHERE ${w} ORDER BY active DESC, name`).all(...p);
  // ?sort=name|last_name|employee_no|start_date|pay_rate|status&dir=asc|desc (pay rate only with pay-rate access, else by name)
  const sorted = req.query.sort ? LISTS.sortFor('employees', rows, String(req.query.sort), req.query.dir, a => P.levelOf(req.user, a)) : rows;
  res.json(sorted.map(e => shapeEmp(req, e)));
});
function saveEmployee(req, id) {
  const b = req.body, o = {};
  must(req, 'employees', 2);
  if (id && !inScope(req.user, 'employees', id, 2)) throw new HttpError(403, "That person isn't in your team.");
  if (SENSITIVE.some(k => b[k] !== undefined) && !canArea(req, 'pay_rates', 2)) throw new HttpError(403, "You don't have access to change pay rates or bank details. Ask an administrator.");
  const isAdministrator = req.user.role === 'admin', before = id ? db.prepare(`SELECT ${EMP_FIELDS} FROM users WHERE id = ?`).get(id) : null;
  for (const k of ['name', 'username', 'position', 'phone', 'email', 'tin', 'fnpf_no', 'bank_name', 'bank_account_name', 'bank_account', 'aliases', 'start_date', 'employee_no']) if (b[k] !== undefined) o[k] = str(b[k], 120);
  if (b.role !== undefined) { if (!ROLE_RANK[b.role]) bad('Bad role'); if (b.role === 'admin' && req.user.role !== 'admin') throw new HttpError(403, 'Only an admin can create admins.'); if (!before || b.role !== before.role) { if (!isAdministrator) throw new HttpError(403, "Only an administrator can change someone's access."); } o.role = b.role; }
  // access by area, a preset name, team only, and supervisor: administrators only
  if (b.perms !== undefined || b.preset !== undefined || b.team_only !== undefined || b.supervisor_id !== undefined) {
    const changed = (b.perms !== undefined && JSON.stringify(P.clean(typeof b.perms === 'string' ? JSON.parse(b.perms || '{}') : b.perms)) !== JSON.stringify(before ? P.permsOf(before) : null))
      || (b.preset !== undefined && String(b.preset || '') !== String(before ? before.preset : '')) || (b.team_only !== undefined && (b.team_only ? 1 : 0) !== (before ? before.team_only : 0))
      || (b.supervisor_id !== undefined && String(+b.supervisor_id || '') !== String(before && before.supervisor_id || ''));
    if (changed && !isAdministrator) throw new HttpError(403, "Only an administrator can change someone's access.");
    if (b.perms !== undefined) o.perms = JSON.stringify(P.clean(typeof b.perms === 'string' ? JSON.parse(b.perms || '{}') : b.perms));
    if (b.preset !== undefined) o.preset = P.PRESETS[b.preset] || !b.preset ? String(b.preset || '') : bad('Unknown preset.');
    if (b.team_only !== undefined) o.team_only = b.team_only ? 1 : 0;
    if (b.supervisor_id !== undefined) { const s = +b.supervisor_id || null; if (s && (s === id || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(s))) bad('Choose a different supervisor.'); o.supervisor_id = s; }
  }
  if (b.pay_type !== undefined) o.pay_type = b.pay_type === 'salary' ? 'salary' : 'hourly';
  if (b.pay_rate !== undefined) o.pay_rate = Number(b.pay_rate) || 0;
  if (b.ot_after_day !== undefined) { const v = +b.ot_after_day || 0; if (!(v >= 0 && v <= 24)) bad('Overtime starts after: 0 to 24 hours a day (0 = the Payroll rules).'); o.ot_after_day = round2(v); }
  if (b.ot_exempt !== undefined) o.ot_exempt = b.ot_exempt ? 1 : 0;
  // 2.6.0 KiwiSaver: the person's own rate ('' = the company's, -1 = not in KiwiSaver)
  if (b.fund_ee_rate !== undefined) { const v = b.fund_ee_rate === '' || b.fund_ee_rate === null ? null : +b.fund_ee_rate;
    if (v !== null && !(v === -1 || (v >= 0 && v <= 50))) bad('KiwiSaver rate: the company\'s, a % from 0 to 50, or not in KiwiSaver.'); o.fund_ee_rate = v; }
  // 2.8.1 New Zealand ESCT: the person's own rate ('' = worked out by Payroll)
  if (b.esct_rate !== undefined) { const v = b.esct_rate === '' || b.esct_rate === null ? null : +b.esct_rate; if (v !== null && !FUNDS.ESCT_RATES.includes(v)) bad(`ESCT rate: ${FUNDS.ESCT_RATES.join('%, ')}% or worked out by Payroll.`); o.esct_rate = v; }
  // 2.7.0 tax details (Australia: TFN declaration; New Zealand: IR330)
  for (const k of ['tax_tft', 'tax_stsl', 'tax_tfn_applied', 'tax_sl']) if (b[k] !== undefined) o[k] = b[k] === true || b[k] === 1 || b[k] === '1' || b[k] === 'true' || b[k] === 'on' ? 1 : 0;
  if (b.tax_resident !== undefined) o.tax_resident = ['resident', 'foreign'].includes(b.tax_resident) ? b.tax_resident : bad('Tax residency: Australian resident or foreign resident.');
  if (b.tax_medicare !== undefined) o.tax_medicare = ['none', 'half', 'full'].includes(b.tax_medicare) ? b.tax_medicare : bad('Medicare levy exemption: none, half or full.');
  if (b.tax_code !== undefined) o.tax_code = b.tax_code === '' || b.tax_code === null ? null : TAX.NZ_CODES.includes(String(b.tax_code).toUpperCase()) ? String(b.tax_code).toUpperCase() : bad(`Tax code: one of ${TAX.NZ_CODES.join(', ')}.`);
  // a new or changed pay rate needs Payroll's licence (the rest of the staff record can still be kept up to date)
  if ((o.pay_type !== undefined && o.pay_type !== (before ? before.pay_type : 'hourly')) || (o.pay_rate !== undefined && o.pay_rate !== (before ? Number(before.pay_rate) || 0 : 0))) needLicence();
  if (b.clock_pin !== undefined) {
    const pin = String(b.clock_pin).trim();
    if (pin && !/^\d{4}$/.test(pin)) bad('Time-clock PIN must be 4 digits.');
    if (pin && db.prepare('SELECT 1 FROM users WHERE clock_pin = ? AND id != ? AND active = 1').get(pin, id || 0)) bad('That time-clock PIN is already used by someone else. Choose another.');
    o.clock_pin = pin;
  }
  if (!id && !o.clock_pin) o.clock_pin = newClockPin();
  if (b.active !== undefined) { o.active = b.active ? 1 : 0; if (before && before.active && !o.active) must(req, 'employees', 3); }
  if (b.timesheet_admin !== undefined) { o.timesheet_admin = b.timesheet_admin ? 1 : 0; if ((!before || o.timesheet_admin !== before.timesheet_admin) && o.timesheet_admin && !isAdministrator) throw new HttpError(403, "Only an administrator can change someone's access."); }
  if (b.on_timeclock !== undefined) o.on_timeclock = b.on_timeclock ? 1 : 0;
  else if (!id) o.on_timeclock = (o.role || 'staff') === 'staff' ? 1 : 0;
  if (b.password) { if (String(b.password).length < 8) bad('Password must be at least 8 characters.'); o.password_hash = hashPassword(String(b.password)); }
  if (!id) { if (!o.name || !o.username) bad('Name and username are required.'); if (!o.password_hash) bad('Set an initial password.'); }
  if (o.username && db.prepare('SELECT 1 FROM users WHERE lower(username)=lower(?) AND id != ?').get(o.username, id || 0)) bad('That username is taken.');
  if (id) {
    const target = db.prepare('SELECT role FROM users WHERE id=?').get(id);
    if (target && target.role === 'admin' && req.user.role !== 'admin') throw new HttpError(403, 'Only an admin can edit an admin.');
  }
  // the last active administrator can't be removed (made a non-administrator or switched off)
  if (before && before.role === 'admin' && before.active && ((o.role && o.role !== 'admin') || o.active === 0)
    && !db.prepare("SELECT 1 FROM users WHERE role = 'admin' AND active = 1 AND id != ?").get(id)) bad('This is the last active administrator. Make someone else an administrator first.');
  const keys = Object.keys(o);
  if (id) { if (keys.length) db.prepare(`UPDATE users SET ${keys.map(k => k + '=?').join(',')} WHERE id=?`).run(...keys.map(k => o[k]), id); if (o.active === 0) db.prepare('DELETE FROM sessions WHERE user_id=?').run(id); }
  else id = db.prepare(`INSERT INTO users(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).run(...keys.map(k => o[k])).lastInsertRowid;
  const after = db.prepare(`SELECT ${EMP_FIELDS} FROM users WHERE id=?`).get(id);
  // audit trail: access changes (before → after) and which pay / bank details changed (not the values)
  const lv = e => e ? (e.role === 'admin' ? 'Administrator' : Object.entries(P.permsOf(e)).map(([k, v]) => `${k} ${P.LEVELS[v]}`).join(', ') + (e.team_only ? ' (own team only)' : '')) : '';
  if (!before) audit(req, 'Added staff member', `${after.name}: ${lv(after)}`);
  else {
    if (lv(before) !== lv(after) || before.supervisor_id !== after.supervisor_id) audit(req, 'Changed access', `${after.name}: ${lv(before)} → ${lv(after)}${before.supervisor_id !== after.supervisor_id ? `; supervisor ${(db.prepare('SELECT name FROM users WHERE id = ?').get(after.supervisor_id) || {}).name || 'none'}` : ''}`);
    const pay = SENSITIVE.filter(k => k !== 'deductions' && String(before[k] ?? '') !== String(after[k] ?? ''));
    if (pay.length) audit(req, 'Changed pay or bank details', `${after.name}: ${pay.join(', ')}`);
    if (before.active !== after.active) audit(req, after.active ? 'Switched staff member on' : 'Switched staff member off', after.name);
    // a password reset by an administrator: that person is signed out everywhere else and their wrong-PIN counters start again
    if (o.password_hash && id !== req.user.id) { db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id); for (const k of ['u', 'm', 'r']) clockFails.delete(k + id); audit(req, 'Reset a password', after.name); }
  }
  return shapeEmp(req, after);
}
// Login history report (admin only): per person summary + every login / failed attempt / log out
function loginReport(q) {
  const tz = getSettings().timezone, today = localNowISO(tz).slice(0, 10);
  const from = isDate(q.from) ? q.from : addDays(today, -30), to = isDate(q.to) ? q.to : today;
  const w = ['substr(l.at,1,10) BETWEEN ? AND ?'], p = [from, to];
  if (q.user_id) { w.push('l.user_id = ?'); p.push(+q.user_id); }
  if (['login', 'failed', 'logout'].includes(q.event)) { w.push('l.event = ?'); p.push(q.event); }
  const events = db.prepare(`SELECT l.*, u.name, u.role FROM login_log l LEFT JOIN users u ON u.id = l.user_id WHERE ${w.join(' AND ')} ORDER BY l.at DESC, l.id DESC LIMIT 2000`).all(...p);
  const nowMs = Date.now();
  const users = db.prepare('SELECT id, name, username, role, active FROM users ORDER BY active DESC, name').all().map(u => {
    const mine = db.prepare(`SELECT event, COUNT(*) AS n FROM login_log WHERE user_id = ? AND substr(at,1,10) BETWEEN ? AND ? GROUP BY event`).all(u.id, from, to);
    const n = e => (mine.find(x => x.event === e) || {}).n || 0;
    const last = db.prepare("SELECT at, device FROM login_log WHERE user_id = ? AND event = 'login' ORDER BY id DESC LIMIT 1").get(u.id);
    const sess = db.prepare('SELECT MAX(last_seen) AS seen, COUNT(*) AS n FROM sessions WHERE user_id = ? AND expires_at > ?').get(u.id, nowMs);
    return { ...u, logins: n('login'), failed: n('failed'), logouts: n('logout'), last_login: last ? last.at : null, last_device: last ? last.device : '',
      last_active: sess.seen ? new Date(sess.seen).toISOString() : null, active_now: !!(sess.seen && nowMs - sess.seen < 15 * 60000), sessions: sess.n };
  });
  const unknown = db.prepare("SELECT COUNT(*) AS n FROM login_log WHERE user_id IS NULL AND event = 'failed' AND substr(at,1,10) BETWEEN ? AND ?").get(from, to).n;
  return { from, to, users, events, unknown_failed: unknown };
}
app.get('/api/staff/admin/logins', requireRole('admin'), wrap((req, res) => res.json(loginReport(req.query))));
app.get('/api/staff/export/logins.csv', requireRole('admin'), wrap((req, res) => {
  const r = loginReport(req.query), label = { login: 'Logged in', failed: 'Failed login', logout: 'Logged out' };
  csv(res, `login-history_${r.from}_to_${r.to}.csv`, r.events.map(e => ({ 'Date': e.at.slice(0, 10), 'Time': e.at.slice(11, 16), 'Name': e.name || '', 'Username': e.username || '', 'Access': e.role || '', 'Event': label[e.event] || e.event, 'Device': e.device, 'IP address': e.ip })));
}));
app.post('/api/staff/employees', requireArea('employees', 2), wrap((req, res) => res.json(saveEmployee(req, null))));
app.put('/api/staff/employees/:id', requireArea('employees', 2), wrap((req, res) => res.json(saveEmployee(req, +req.params.id))));
// audit trail (administrators): access changes, pay / bank detail changes, deletions
// ?year=fy:2025 | ?period=last_fy | ?from=&to= : only those dates (the newest 500 in them)
app.get('/api/staff/audit', requireRole('admin'), wrap((req, res) => {
  const r = listRange(req), tz = getSettings().timezone;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz }), local = a => { try { return day.format(new Date(a)); } catch { return String(a).slice(0, 10); } };   // the day in the company's time zone (at is UTC)
  if (!r) return res.json(db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 500').all());
  // a day's margin either side in SQL, then exactly by the local date
  res.json(db.prepare('SELECT * FROM audit_log WHERE substr(at, 1, 10) BETWEEN ? AND ? ORDER BY id DESC LIMIT 2000').all(addDays(r.from, -1), addDays(r.to, 1))
    .filter(a => { const d = local(a.at); return d >= r.from && d <= r.to; }).slice(0, 500));
}));

// ---------------------------------------------------------------- staff: timesheets / clock
const hoursOf = t => t.clock_out ? Math.max(0, (Date.parse(t.clock_out + 'Z') - Date.parse(t.clock_in + 'Z')) / 36e5) : 0;
// Unpaid break for a shift (payroll rules): the biggest rule whose 'after_hours' the shift is longer than
const breakRules = () => { try { return (JSON.parse(getSettings().payroll_breaks || '[]') || []).filter(r => +r.after_hours > 0 && +r.minutes > 0); } catch { return []; } };
const breakOf = (t, rules = breakRules()) => { const h = hoursOf(t); const r = rules.filter(x => h > +x.after_hours).sort((a, b) => b.minutes - a.minutes)[0]; return r ? Math.min(h, r.minutes / 60) : 0; };
const deductionsOf = e => { try { return (JSON.parse(e.deductions || '[]') || []).filter(d => d && d.name && +d.amount > 0).map(d => ({ name: String(d.name).slice(0, 60), amount: round2(d.amount) })); } catch { return []; } };
// Clock in / out rules (time clock PIN screen and the staff 'Clock in' button):
//  - several shifts a day are fine (split shifts, S32), as long as they don't overlap
//  - no clocking in during a shift that's already recorded (e.g. 8:00am–5:00pm entered by a manager)
//  - clocking out within 2 minutes of clocking in is a double tap: that clock-in is cancelled, not saved as 0 hours
const fmt12h = s => { const [h, m] = s.slice(11, 16).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`; };
const LONG_SHIFT_HOURS = 12; // S31: a shift longer than this is probably a forgotten clock-out
function punch(userId, now, notes, confirmLong = false) {
  const open = db.prepare('SELECT * FROM timesheets WHERE user_id = ? AND clock_out IS NULL ORDER BY id DESC LIMIT 1').get(userId);
  if (open) {
    const h = round2(hoursOf({ clock_in: open.clock_in, clock_out: now }));
    if (h > LONG_SHIFT_HOURS && !confirmLong) throw new HttpError(409, `This shift would be ${h} hours (clocked in ${open.clock_in.slice(0, 10)} at ${fmt12h(open.clock_in)}). Was a clock-out forgotten? Clock out anyway, or ask a manager to fix the timesheet.`, { long_shift: { hours: h, since: open.clock_in } });
    if (Date.parse(now + 'Z') - Date.parse(open.clock_in + 'Z') < 2 * 60 * 1000) {
      db.prepare('DELETE FROM timesheets WHERE id = ?').run(open.id);
      return { on_shift: false, cancelled: true, open };
    }
    const o = db.prepare('SELECT * FROM timesheets WHERE user_id = ? AND id != ? AND clock_in > ? AND clock_in < ? LIMIT 1').get(userId, open.id, open.clock_in, now);
    if (o) bad(`A shift is already recorded from ${o.clock_in.slice(0, 10)} ${fmt12h(o.clock_in)}, inside this one. Ask a manager to fix the timesheet.`);
    db.prepare('UPDATE timesheets SET clock_out = ? WHERE id = ?').run(now, open.id);
    return { on_shift: false, open };
  }
  const covering = db.prepare('SELECT * FROM timesheets WHERE user_id = ? AND clock_in <= ? AND clock_out > ? LIMIT 1').get(userId, now, now);
  if (covering) bad(`A shift is already recorded ${fmt12h(covering.clock_in)}–${fmt12h(covering.clock_out)} today. Ask a manager to adjust the timesheet.`);
  db.prepare("INSERT INTO timesheets(user_id, clock_in, notes, source) VALUES(?,?,?,'clock')").run(userId, now, notes);
  return { on_shift: true };
}
// a manager's entry can't overlap another shift for the same person
function assertNoOverlap(userId, clockIn, clockOut, exceptId = 0) {
  // a shift still open counts to the end of its day
  const o = db.prepare(`SELECT * FROM timesheets WHERE user_id = ? AND id != ? AND clock_in < ? AND COALESCE(clock_out, substr(clock_in,1,10) || 'T23:59') > ? LIMIT 1`)
    .get(userId, exceptId, clockOut || clockIn.slice(0, 10) + 'T23:59', clockIn);
  if (o) bad(`That overlaps another shift (${o.clock_in.slice(0, 10)} ${fmt12h(o.clock_in)}–${o.clock_out ? fmt12h(o.clock_out) : 'still on shift'}). Edit that one instead.`);
}
// OWNER-QUICKEDIT (2.2.5): a shift on a day already paid (a finalised normal pay run with a payslip for that person)
// can't be changed, deleted or added to: the payslip would no longer match. Void that pay run first.
const PAID_RUN_SQL = `(SELECT r.id FROM payroll_runs r JOIN payslips p ON p.run_id = r.id WHERE p.user_id = t.user_id AND COALESCE(r.extra_reason, '') = ''
    AND r.period_start <= substr(t.clock_in, 1, 10) AND r.period_end >= substr(t.clock_in, 1, 10) ORDER BY r.id LIMIT 1) AS paid_run_id`;
const paidRunStmt = () => db.prepare(`SELECT r.id, r.pay_date FROM payroll_runs r JOIN payslips p ON p.run_id = r.id WHERE p.user_id = ? AND COALESCE(r.extra_reason, '') = ''
  AND r.period_start <= ? AND r.period_end >= ? ORDER BY r.id LIMIT 1`);
function assertNotPaid(userId, ...stamps) {
  const q = paidRunStmt();
  for (const st of stamps.filter(Boolean)) {
    const d = String(st).slice(0, 10), r = q.get(userId, d, d);
    if (r) throw new HttpError(409, `${d} is already paid (pay run #${r.id}, paid ${r.pay_date}). Paid days can't be changed. To change it, delete that pay run first (Payroll → Past pay runs).`, { paid: { run_id: r.id, pay_date: r.pay_date, date: d } });
  }
}
const shiftText = t => `${t.clock_in.slice(0, 10)} ${fmt12h(t.clock_in)}–${t.clock_out ? fmt12h(t.clock_out) : 'open'}`;
app.post('/api/staff/clock', requireStaff, wrap((req, res) => {
  const now = localNowISO(getSettings().timezone);
  const r = punch(req.user.id, now, str(req.body.notes, 200), req.body.confirm_long === true);
  broadcast({ type: 'shift' }, true);
  res.json({ on_shift: r.on_shift, at: now, cancelled: !!r.cancelled });
}));
// Shared time clock (one office PC): any staff member clocks in/out with their own 4-digit PIN.
function newClockPin() {
  for (let i = 0; i < 200; i++) { const p = String(crypto.randomInt(1000, 10000)); if (!db.prepare('SELECT 1 FROM users WHERE clock_pin = ?').get(p)) return p; }
  return String(crypto.randomInt(1000, 10000));
}
for (const u of db.prepare("SELECT id FROM users WHERE clock_pin IS NULL OR clock_pin = ''").all()) db.prepare('UPDATE users SET clock_pin = ? WHERE id = ?').run(newClockPin(), u.id);
const clockFails = new Map();
app.get('/api/staff/timeclock', requirePerm('timeclock.use'), wrap((req, res) => {
  const tz = getSettings().timezone, now = localNowISO(tz), today = now.slice(0, 10);
  const rows = db.prepare(`SELECT id, name, position FROM users WHERE active = 1 AND (COALESCE(on_timeclock, 1) = 1
      OR id IN (SELECT user_id FROM timesheets WHERE clock_out IS NULL)) ORDER BY name`).all().map(u => {
    const open = db.prepare('SELECT clock_in FROM timesheets WHERE user_id = ? AND clock_out IS NULL ORDER BY id DESC LIMIT 1').get(u.id);
    const done = db.prepare('SELECT * FROM timesheets WHERE user_id = ? AND clock_out IS NOT NULL AND substr(clock_in,1,10) = ?').all(u.id, today);
    const todayHours = done.reduce((a, t) => a + hoursOf(t), 0) + (open ? hoursOf({ clock_in: open.clock_in, clock_out: now }) : 0);
    return { ...u, on_shift: !!open, since: open ? open.clock_in : null, today_hours: round2(todayHours) };
  });
  res.json({ now, staff: rows });
}));
// S32: wrong PINs are counted per staff member (one person's mistakes don't lock the office PC for everyone), and
// clocking someone in without their PIN needs the signed-in manager's own PIN
const failsOf = key => { const nowMs = Date.now(), f = (clockFails.get(key) || []).filter(x => nowMs - x < 10 * 60 * 1000); clockFails.set(key, f); return f; };
app.post('/api/staff/timeclock/punch', requirePerm('timeclock.use'), wrap((req, res) => {
  const u = db.prepare('SELECT id, name, clock_pin FROM users WHERE id = ? AND active = 1').get(+req.body.user_id);
  if (!u) throw new HttpError(404, 'Choose your name.');
  const override = req.body.override === true;
  if (override) {
    if (!(canTimesheets(req.user) && inScope(req.user, 'timesheets', u.id, 2))) throw new HttpError(403, 'Clocking someone in without their PIN needs timesheet access.');
    const mf = failsOf('m' + req.user.id), mine = db.prepare('SELECT clock_pin FROM users WHERE id = ?').get(req.user.id) || {};
    if (mf.length >= 10) throw new HttpError(429, `Too many wrong PINs for ${req.user.name}. Please wait 10 minutes.`);
    if (!mine.clock_pin || String(req.body.manager_pin || '').trim() !== mine.clock_pin) { mf.push(Date.now()); throw new HttpError(403, `Enter your own PIN, ${req.user.name}, to clock ${u.name} in or out without theirs.`); }
  } else {
    const fails = failsOf('u' + u.id);
    if (fails.length >= 10) throw new HttpError(429, `Too many wrong PINs for ${u.name}. Please wait 10 minutes or ask a manager.`);
    if (!u.clock_pin || String(req.body.pin || '').trim() !== u.clock_pin) { fails.push(Date.now()); throw new HttpError(403, 'Wrong PIN. Try again, or ask a manager to check your time-clock PIN.'); }
  }
  const now = localNowISO(getSettings().timezone);
  const r = punch(u.id, now, override ? `time clock (by ${req.user.name})` : 'time clock', req.body.confirm_long === true);
  const open = r.open;
  if (open && override && !r.cancelled) db.prepare("UPDATE timesheets SET notes = trim(coalesce(notes,'') || ' · out by ' || ?) WHERE id = ?").run(req.user.name, open.id);
  broadcast({ type: 'shift' }, true);
  const shift = open && !r.cancelled ? round2(hoursOf({ clock_in: open.clock_in, clock_out: now })) : null;
  // OWNER-ROSTER: the rostered start (clocking in) or finish (clocking out), to say early or late
  const rostered = r.cancelled || !app.locals.rosterPunch ? null : app.locals.rosterPunch(u.id, now, r.on_shift, open);
  res.json({ name: u.name, on_shift: r.on_shift, at: now, shift_hours: shift, cancelled: !!r.cancelled, roster: rostered });
}));

app.post('/api/staff/timesheets/email', requireStaff, wrap(async (req, res) => {
  const from = isDate(req.body.from) ? req.body.from : bad('Choose the dates.'), to = isDate(req.body.to) ? req.body.to : from;
  if (to < from) bad('The end date is before the start date.');
  const mgr = canArea(req, 'timesheets') || canTimesheetsReq(req), userId = mgr ? (req.body.user_id ? +req.body.user_id : null) : req.user.id; // staff: only their own
  const isAdm = canArea(req, 'reports') && !P.teamOnly(req.user);
  if (!isAdm && (userId === null || req.body.to_admin)) throw new HttpError(403, 'All-staff timesheet reports need Reports access. Choose one person.');
  if (userId !== null && !inScope(req.user, 'timesheets', userId)) throw new HttpError(403, "That person isn't in your team.");
  const me = db.prepare('SELECT name, email FROM users WHERE id = ?').get(req.user.id);
  // pay (rates, deductions, amount to pay): managers / admins, or someone's own timesheet
  const withPay = (canArea(req, 'payroll') && canArea(req, 'pay_rates')) || userId === req.user.id;
  try { res.json(await mail().emailTimesheet({ from, to, userId, sender: me, withPay, toAdmin: !!req.body.to_admin })); }
  catch (e) { if (e instanceof HttpError) throw e; bad(`The timesheet didn't send yet: ${e.message}`); }
}));
// printable timesheet (same as the email)
app.get('/api/staff/timesheets/sheet', requireStaff, wrap((req, res) => {
  const from = isDate(req.query.from) ? req.query.from : bad('Choose the dates.'), to = isDate(req.query.to) ? req.query.to : from;
  const mgr = canArea(req, 'timesheets') || canTimesheetsReq(req), userId = mgr ? (req.query.user_id ? +req.query.user_id : null) : req.user.id;
  if (userId === null && !(canArea(req, 'reports') && !P.teamOnly(req.user))) throw new HttpError(403, 'All-staff timesheet reports need Reports access. Choose one person.');
  if (userId !== null && !inScope(req.user, 'timesheets', userId)) throw new HttpError(403, "That person isn't in your team.");
  const withPay = (canArea(req, 'payroll') && canArea(req, 'pay_rates')) || userId === req.user.id;
  if (req.query.each === '1' && userId === null) { // each person on their own page
    const ids = db.prepare(`SELECT DISTINCT t.user_id AS id, u.name FROM timesheets t JOIN users u ON u.id = t.user_id WHERE substr(t.clock_in,1,10) BETWEEN ? AND ? AND COALESCE(u.on_timeclock, 1) = 1 ORDER BY u.name`).all(from, to);
    if (!ids.length) return res.json({ html: '<p>No shifts in these dates.</p>', with_pay: withPay, people: 0 });
    return res.json({ html: ids.map((u, i) => `<div style="${i ? 'page-break-before:always;break-before:page;' : ''}padding-top:${i ? 24 : 0}px">${mail().timesheetHtml(from, to, u.id, { withPay }).html}</div>`).join(''), with_pay: withPay, people: ids.length });
  }
  res.json({ html: mail().timesheetHtml(from, to, userId, { withPay }).html, with_pay: withPay });
}));
const tsPinFails = new Map();
app.post('/api/staff/timesheets/unlock', requireStaff, wrap((req, res) => {
  const key = req.ip, nowMs = Date.now();
  const fails = (tsPinFails.get(key) || []).filter(x => nowMs - x < 10 * 60 * 1000);
  if (fails.length >= 8) throw new HttpError(429, 'Too many wrong PINs. Please wait 10 minutes.');
  const pin = String(req.body.pin || '').trim();
  const u = /^\d{4}$/.test(pin) ? db.prepare('SELECT id, name, role, timesheet_admin, perms FROM users WHERE active = 1 AND clock_pin = ?').get(pin) : null;
  if (!u || P.levelOf(u, 'timesheets') < 2) { fails.push(nowMs); tsPinFails.set(key, fails); throw new HttpError(403, "That PIN doesn't have timesheet access."); }
  const token = crypto.randomBytes(18).toString('hex'), until = nowMs + 15 * 60 * 1000;
  tsUnlocks.set(token, { user_id: u.id, name: u.name, until });
  res.json({ token, name: u.name, until });
}));
app.get('/api/staff/timesheets', requireStaff, wrap((req, res) => {
  // with Timesheets access: everyone's (or their team's); otherwise only their own
  const mgr = canArea(req, 'timesheets') || canTimesheetsReq(req), by = tsUnlockOf(req) && !canArea(req, 'timesheets') ? { id: tsUnlockOf(req).user_id } : req.user;
  const w = [], p = [];
  if (!mgr) { w.push('t.user_id = ?'); p.push(req.user.id); } else if (req.query.user_id) { if (!inScope(by, 'timesheets', +req.query.user_id) && !inScope(req.user, 'timesheets', +req.query.user_id)) throw new HttpError(403, "That person isn't in your team."); w.push('t.user_id = ?'); p.push(+req.query.user_id); }
  else { w.push('COALESCE(u.on_timeclock, 1) = 1'); const [sw, sp] = scopeSql(by, 't.user_id'); w.push(sw); p.push(...sp); } // all staff = those on the time clock
  const yr = !isDate(req.query.from) && !isDate(req.query.to) ? listRange(req) : null;   // ?year= / ?period= (lists.js)
  const from = yr ? yr.from : req.query.from, to = yr ? yr.to : req.query.to;
  if (isDate(from)) { w.push('substr(t.clock_in,1,10) >= ?'); p.push(from); }
  if (isDate(to)) { w.push('substr(t.clock_in,1,10) <= ?'); p.push(to); }
  const rows = db.prepare(`SELECT t.*, u.name, COALESCE(u.employee_no, '') AS employee_no, (SELECT name FROM users a WHERE a.id = t.approved_by) AS approved_by_name, ${PAID_RUN_SQL} FROM timesheets t JOIN users u ON u.id=t.user_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY t.clock_in DESC LIMIT 1000`).all(...p);
  const rules = breakRules();
  const out = rows.map(r => { const b = breakOf(r, rules); return { ...r, hours: round2(hoursOf(r)), break_hours: round2(b), paid_hours: round2(hoursOf(r) - b) }; });
  res.json(app.locals.rosterCompare ? app.locals.rosterCompare(out) : out);   // OWNER-ROSTER: early / late against the published roster
}));
const isStamp = s => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(s || ''));
const ownOnly = (req, uid) => { if (!tsScope(req, uid)) throw new HttpError(403, 'You can enter your own shifts. Entering for other staff needs the timesheet tick (or Admin).'); };
app.post('/api/staff/timesheets', requireStaff, wrap((req, res) => {
  const { user_id, clock_in, clock_out, notes } = req.body;
  ownOnly(req, user_id);
  if (!isStamp(clock_in) || (clock_out && !isStamp(clock_out))) bad('Use valid start/finish times.');
  if (clock_out && clock_out <= clock_in) bad('Finish must be after start.');
  assertNotPaid(+user_id, clock_in);
  assertNoOverlap(+user_id, clock_in, clock_out);
  const by = tsUnlockOf(req), note = str(notes, 200) + (by ? `${notes ? ' · ' : ''}entered by ${by.name} (PIN)` : '');
  db.prepare('INSERT INTO timesheets(user_id, clock_in, clock_out, notes) VALUES(?,?,?,?)').run(+user_id, clock_in, clock_out || null, note.slice(0, 250));
  res.json({ ok: true });
}));
// Bulk Entry: many shifts at once (each row: staff member, start, finish, note). Rows that are fine are saved;
// rows with a problem (overlap, bad times) come back with the reason.
app.post('/api/staff/timesheets/bulk', requireStaff, wrap((req, res) => {
  const list = Array.isArray(req.body.entries) ? req.body.entries.slice(0, 300) : [];
  if (!list.length) bad('Add at least one shift.');
  if (list.some(x => !tsScope(req, x.user_id))) throw new HttpError(403, 'Bulk Entry for other staff needs the timesheet tick (or Admin).');
  const by = tsUnlockOf(req), results = [];
  list.forEach((x, i) => {
    try {
      const u = db.prepare('SELECT id, name FROM users WHERE id = ? AND active = 1').get(+x.user_id); if (!u) bad('Choose the staff member.');
      ownOnly(req, u.id);
      if (!isStamp(x.clock_in) || !isStamp(x.clock_out)) bad('Enter the date, start and finish times.');
      if (x.clock_out <= x.clock_in) bad('Finish must be after start.');
      assertNotPaid(u.id, x.clock_in);
      assertNoOverlap(u.id, x.clock_in, x.clock_out);
      const note = (str(x.notes, 200) + (by ? `${x.notes ? ' · ' : ''}entered by ${by.name} (PIN)` : '')).slice(0, 250);
      db.prepare('INSERT INTO timesheets(user_id, clock_in, clock_out, notes) VALUES(?,?,?,?)').run(u.id, x.clock_in, x.clock_out, note);
      results.push({ i, ok: true });
    } catch (e) { results.push({ i, ok: false, error: e.message }); }
  });
  broadcast({ type: 'shift' }, true);
  res.json({ saved: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results });
}));
app.put('/api/staff/timesheets/:id', requireStaff, wrap((req, res) => {
  const owner = db.prepare('SELECT t.*, u.name FROM timesheets t JOIN users u ON u.id = t.user_id WHERE t.id = ?').get(+req.params.id);
  if (!owner) throw new HttpError(404, 'Not found');
  if (!(canTimesheets(req.user) && inScope(req.user, 'timesheets', owner.user_id, 2)) && !(tsUnlockOf(req) && inScope({ id: tsUnlockOf(req).user_id }, 'timesheets', owner.user_id, 2))) throw new HttpError(403, "You don't have add & edit access to these timesheets. Ask an administrator.");
  const { clock_in, clock_out, notes } = req.body;
  if (!isStamp(clock_in) || (clock_out && !isStamp(clock_out))) bad('Use valid start/finish times.');
  if (clock_out && clock_out <= clock_in) bad('Finish must be after start.');
  assertNotPaid(owner.user_id, owner.clock_in, clock_in);   // neither the day it was on nor the day it moves to
  assertNoOverlap(owner.user_id, clock_in, clock_out, +req.params.id);
  const by = tsUnlockOf(req); if (by && !String(notes || '').includes(`by ${by.name} (PIN)`)) req.body.notes = `${notes ? notes + ' · ' : ''}edited by ${by.name} (PIN)`;
  db.prepare('UPDATE timesheets SET clock_in=?, clock_out=?, notes=?, approved_by = NULL, approved_at = NULL WHERE id=?').run(clock_in, clock_out || null, str(req.body.notes, 250), +req.params.id);
  const after = { clock_in, clock_out: clock_out || null };
  if (owner.source === 'clock' && (owner.clock_in !== after.clock_in || (owner.clock_out || null) !== after.clock_out)) db.prepare("UPDATE timesheets SET source = '' WHERE id = ?").run(+req.params.id); // times changed by hand: typed
  if (owner.clock_in !== after.clock_in || (owner.clock_out || null) !== after.clock_out) audit(req, 'Changed a shift', `${owner.name}: ${shiftText(owner)} → ${shiftText(after)}`);
  broadcast({ type: 'shift' }, true);
  res.json({ ok: true });
}));
app.delete('/api/staff/timesheets/:id', requireArea('timesheets', 3), wrap((req, res) => {
  const t = db.prepare('SELECT t.*, u.name FROM timesheets t JOIN users u ON u.id = t.user_id WHERE t.id = ?').get(+req.params.id); if (!t) throw new HttpError(404, 'Not found');
  if (!inScope(req.user, 'timesheets', t.user_id, 3)) throw new HttpError(403, "That person isn't in your team.");
  assertNotPaid(t.user_id, t.clock_in);
  db.prepare('DELETE FROM timesheets WHERE id=?').run(t.id); broadcast({ type: 'shift' }, true); audit(req, 'Deleted a shift', `${t.name}: ${t.clock_in} – ${t.clock_out || 'open'}`); res.json({ ok: true });
}));
// a supervisor (or anyone with add & edit access) approves shifts; approval is shown on the timesheets and cleared if the shift changes
app.post('/api/staff/timesheets/:id/approve', requireArea('timesheets', 2), wrap((req, res) => {
  const t = db.prepare('SELECT * FROM timesheets WHERE id = ?').get(+req.params.id); if (!t) throw new HttpError(404, 'Not found');
  if (!inScope(req.user, 'timesheets', t.user_id, 2)) throw new HttpError(403, "That person isn't in your team.");
  if (!t.clock_out) bad("This shift hasn't finished yet.");
  const on = req.body.approved !== false;
  db.prepare('UPDATE timesheets SET approved_by = ?, approved_at = ? WHERE id = ?').run(on ? req.user.id : null, on ? new Date().toISOString() : null, t.id);
  res.json({ ok: true, approved: on });
}));
// OWNER-QUICKEDIT (2.2.5): "Approve all" on the pay run: every finished, unapproved shift in these dates for the people in
// the approver's scope (not their own shifts, as on Timesheets). dry_run: only say how many.
app.post('/api/staff/timesheets/approve-all', requireArea('timesheets', 2), wrap((req, res) => {
  const b = req.body || {};
  if (!isDate(b.from) || !isDate(b.to) || b.to < b.from) bad('Choose the dates.');
  const rows = db.prepare(`SELECT t.*, u.name FROM timesheets t JOIN users u ON u.id = t.user_id WHERE t.clock_out IS NOT NULL AND t.approved_by IS NULL
    AND substr(t.clock_in, 1, 10) BETWEEN ? AND ? AND t.user_id != ? AND u.active = 1 ORDER BY u.name, t.clock_in`).all(b.from, b.to, req.user.id)
    .filter(t => inScope(req.user, 'timesheets', t.user_id, 2) && (!b.user_id || t.user_id === +b.user_id));
  const people = [...new Set(rows.map(t => t.name))], hours = round2(rows.reduce((a, t) => a + hoursOf(t), 0));
  if (b.dry_run !== true && rows.length) {
    const up = db.prepare('UPDATE timesheets SET approved_by = ?, approved_at = ? WHERE id = ?'), at = new Date().toISOString();
    db.exec('BEGIN'); try { for (const t of rows) up.run(req.user.id, at, t.id); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    audit(req, 'Approved shifts', `${rows.length} shift${rows.length === 1 ? '' : 's'} for ${people.length} ${people.length === 1 ? 'person' : 'people'}, ${b.from} to ${b.to}`);
    broadcast({ type: 'shift' }, true);
  }
  res.json({ shifts: rows.length, people: people.length, names: people, hours, approved: b.dry_run === true ? 0 : rows.length });
}));

// ---------------------------------------------------------------- staff: payroll
function annualTax(income, brackets) {
  let tax = 0;
  for (const b of brackets) {
    const top = b.to == null ? Infinity : b.to;
    if (income > b.from) tax += (Math.min(income, top) - b.from) * (b.rate / 100);
  }
  return tax;
}
// Pay periods: from the pay cycle (a date a period started on + how often). Weekly / fortnightly count on from that
// date; twice a month = 1st–15th and 16th–end; monthly = calendar month (a pay cycle date's day-of-month sets the start).
function payPeriodOf(date, s = getSettings()) {
  const periods = +s.pay_periods_per_year || 26, dd = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  if (periods === 24) { const day = +date.slice(8); if (day <= 15) return [date.slice(0, 8) + '01', date.slice(0, 8) + '15'];
    const last = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7), 0)).toISOString().slice(0, 10); return [date.slice(0, 8) + '16', last]; }
  if (periods === 12) { const sd = isDate(s.pay_cycle_start) ? Math.min(28, +s.pay_cycle_start.slice(8)) : 1;
    let st = date.slice(0, 8) + String(sd).padStart(2, '0'); if (st > date) { const x = new Date(st + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() - 1); st = x.toISOString().slice(0, 10); }
    const e = new Date(st + 'T00:00:00Z'); e.setUTCMonth(e.getUTCMonth() + 1); e.setUTCDate(e.getUTCDate() - 1); return [st, e.toISOString().slice(0, 10)]; }
  const len = periods === 52 ? 7 : 14;
  const anchor = isDate(s.pay_cycle_start) ? s.pay_cycle_start : '2024-01-01'; // 1 Jan 2024 was a Monday
  const n = Math.floor((Date.parse(date) - Date.parse(anchor)) / 864e5 / len);
  const st = dd(anchor, n * len); return [st, dd(st, len - 1)];
}
app.get('/api/staff/payroll/period', requireStaff, wrap((req, res) => {
  const d = isDate(req.query.date) ? req.query.date : todayIn(getSettings().timezone);
  const cur = payPeriodOf(d), prev = payPeriodOf(addDays(cur[0], -1)), next = payPeriodOf(addDays(cur[1], 1));
  // OWNER-QUICKEDIT (2.2.5): the period the pay run is on (the day after the last finalised normal pay run), so
  // Timesheets opens on the same dates as Payroll and the hours match
  const n = app.locals.nextPayPeriod ? app.locals.nextPayPeriod() : null;
  res.json({ current: cur, previous: prev, next, open: n ? [n.start, n.end] : prev });
}));
// Pay for any dates (timesheet print / email): split into pay periods from the start date (a weekly / fortnightly / …
// length), work each out (a part period in proportion), and add them up per person
function payForRange(from, to) {
  const periods = +getSettings().pay_periods_per_year || 26, len = { 52: 7, 26: 14, 24: 15, 12: 30 }[periods] || Math.round(365 / periods);
  const sum = {};
  for (let cs = from; cs <= to; ) {
    const [ps, pe] = payPeriodOf(cs), plen = Math.round((Date.parse(pe) - Date.parse(ps)) / 864e5) + 1; // the pay period this falls in
    const ce = pe < to ? pe : to;
    const days = Math.round((Date.parse(ce) - Date.parse(cs)) / 864e5) + 1;
    for (const l of computePayroll(cs, ce, {}, Math.min(1, days / plen))) {
      const t = sum[l.user_id] || (sum[l.user_id] = { ...l, pay_lines: [], extra_pay: 0, hours: 0, worked_hours: 0, break_hours: 0, base_pay: 0, allowances: 0, gross: 0, fnpf_employee: 0, fnpf_employer: 0, paye: 0, other_deductions: 0, net: 0, deduction_lines: [], periods: 0 });
      for (const p of l.pay_lines || []) { const e = (t.pay_lines = t.pay_lines || []).find(y => y.key === p.key); if (e) { e.hours = round2(e.hours + p.hours); e.amount = round2(e.amount + p.amount); } else t.pay_lines.push({ ...p }); }
      for (const k of ['extra_pay', 'hours', 'worked_hours', 'break_hours', 'base_pay', 'allowances', 'gross', 'fnpf_employee', 'fnpf_employer', 'paye', 'other_deductions', 'net']) t[k] = round2(t[k] + (+l[k] || 0));
      for (const d of l.deduction_lines || []) { const e = t.deduction_lines.find(y => y.name === d.name); if (e) e.amount = round2(e.amount + d.amount); else t.deduction_lines.push({ ...d }); }
      t.periods++;
    }
    const n = new Date(ce + 'T00:00:00Z'); n.setUTCDate(n.getUTCDate() + 1); cs = n.toISOString().slice(0, 10);
  }
  return Object.values(sum).filter(l => l.hours > 0 || l.extra_pay > 0 || l.pay_type === 'salary');
}
app.locals.computePayroll = (from, to) => payForRange(from, to);
app.locals.payPeriodOf = d => payPeriodOf(d); // timesheet emails / print show pay to those allowed
function computePayroll(start, end, adjustments = {}, fraction = 1, extra = false, onlyUser = 0) { // fraction: share of a pay period (part periods)
  // extra (F11): an extra pay run (bonus) on dates already paid: only the allowances / deductions entered for it, no wages, leave or regular deductions again
  if (!isDate(start) || !isDate(end) || end < start) bad('Choose a valid pay period.');
  const s = getSettings();
  const periods = +s.pay_periods_per_year || 26, eeRate = +s.fnpf_employee_rate || 0, erRate = +s.fnpf_employer_rate || 0;
  const COUNTRY = FUNDS.countryOf(s.payroll_country).id, fundNotes = FUNDS.payNotes(COUNTRY, !!s.fund_rates_checked);
  let brackets; try { brackets = JSON.parse(s.paye_brackets); } catch { brackets = []; }
  const emps = db.prepare(`SELECT * FROM users WHERE active = 1 AND pay_rate > 0 ORDER BY name`).all().filter(e => !onlyUser || e.id === onlyUser);
  const tsStmt = db.prepare(`SELECT * FROM timesheets WHERE user_id=? AND clock_out IS NOT NULL AND substr(clock_in,1,10) BETWEEN ? AND ?`);
  const leaveStmt = db.prepare(`SELECT l.id, l.kind, l.days, l.date_from, l.date_to FROM staff_leave l WHERE l.user_id = ? AND l.paid = 1
    AND (l.paid_in_run IS NULL OR l.paid_in_run NOT IN (SELECT id FROM payroll_runs))
    AND (l.date_from BETWEEN ? AND ? OR (l.date_from < ? AND EXISTS (SELECT 1 FROM payroll_runs r JOIN payslips p ON p.run_id = r.id WHERE p.user_id = l.user_id
      AND COALESCE(r.extra_reason, '') = '' AND r.period_start <= l.date_from AND r.period_end >= l.date_from AND r.created_at <= replace(substr(l.created_at, 1, 19), 'T', ' '))))`);
  const openStmt = db.prepare(`SELECT * FROM timesheets WHERE user_id=? AND clock_out IS NULL AND substr(clock_in,1,10) BETWEEN ? AND ?`);
  const rules = breakRules();
  // 2.8.1 New Zealand ESCT: the rate fixed for this tax year, and last tax year's salary or wages plus employer contributions
  const esctFixedStmt = db.prepare('SELECT rate, basis FROM esct_rates WHERE user_id = ? AND tax_year = ?');
  const esctPrevStmt = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(p.gross + p.fnpf_employer), 0) AS t FROM payslips p JOIN payroll_runs r ON r.id = p.run_id
    WHERE p.user_id = ? AND r.period_end >= ? AND r.period_end < ?`);
  const ytdBaseStmt = db.prepare(`SELECT COALESCE(SUM(COALESCE(p.fund_base, p.gross)), 0) AS b FROM payslips p JOIN payroll_runs r ON r.id = p.run_id
    WHERE p.user_id = ? AND r.period_end >= ? AND r.period_end < ?`);
  // 2.5.0 Pay rules (payrules.js): worked out for hourly staff; only paid once an admin has ticked "I've checked these rules"
  const PRULES = PR.normalize(s.pay_rules), HOLS = PR.holidaysOf(s.public_holidays);
  const weekStart = isDate(s.pay_cycle_start) && ['26', '52'].includes(String(s.pay_periods_per_year)) ? new Date(s.pay_cycle_start + 'T00:00:00Z').getUTCDay() : 1;
  const histStmt = db.prepare(`SELECT * FROM timesheets WHERE user_id=? AND clock_out IS NOT NULL AND (substr(clock_in,1,10) BETWEEN ? AND ? OR substr(clock_in,1,10) BETWEEN ? AND ?)`);
  const paidOf = t => round2(hoursOf(t) - breakOf(t, rules));
  return emps.map(e => {
    const shifts = tsStmt.all(e.id, start, end);
    const worked = round2(shifts.reduce((a, t) => a + hoursOf(t), 0)), breaks = round2(shifts.reduce((a, t) => a + breakOf(t, rules), 0));
    const adj = adjustments[e.id] || {};
    // paid hours: unpaid breaks taken off; an admin can adjust them for this pay run (reconciling), with a reason
    const fromSheets = round2(worked - breaks), adjusted = adj.hours !== undefined && adj.hours !== '' && adj.hours !== null && e.pay_type !== 'salary';
    if (adjusted && !(+adj.hours >= 0 && +adj.hours <= 400)) bad(`Check the hours for ${e.name}.`);
    if (adjusted && str(adj.hours_note, 200).trim().length < 3) bad(`Add a reason for changing ${e.name}'s hours.`);
    const hours = adjusted ? round2(+adj.hours) : fromSheets;
    // S31: shifts to check before paying (not when an admin has set the hours, or in an extra run that pays no hours)
    const warnings = extra || adjusted ? [] : [
      ...shifts.filter(t => hoursOf(t) > LONG_SHIFT_HOURS).map(t => `${t.clock_in.slice(0, 10)}: a ${round2(hoursOf(t))} h shift (${fmt12h(t.clock_in)} to ${t.clock_out.slice(0, 10)} ${fmt12h(t.clock_out)}). Forgotten clock-out?`),
      ...openStmt.all(e.id, start, end).map(t => `Still clocked in since ${t.clock_in.slice(0, 10)} ${fmt12h(t.clock_in)}: that shift isn't paid in this run.`),
      // QA (APP-PAY-11): salary is paid per pay period, so dates that aren't one whole pay period are checked first
      ...(e.pay_type === 'salary' && fraction === 1 && !onlyUser && (() => { const [a, b] = payPeriodOf(start, s); return a !== start || b !== end; })()
        ? [`Salary is paid for one whole pay period (${payPeriodOf(start, s).join(' to ')}), but these dates are ${Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1} days. Choose one pay period, or check the salary before finalising.`] : [])];
    let base = extra ? 0 : round2(e.pay_type === 'salary' ? e.pay_rate / periods * fraction : hours * e.pay_rate);
    // overtime, weekend / night rates, public holidays: hours at 1× go in base pay, the rest are pay lines (hours × rate × pay rate)
    let pay_lines = [], extra_pay = 0, ordinary_hours = null; const pay_notes = [];   // pay_notes: how the rules were applied (information; they don't stop a pay run)
    if (!extra && e.pay_type !== 'salary' && !e.ot_exempt && PRULES.enabled) {
      if (adjusted) pay_notes.push('Hours set by hand for this pay run, so overtime and public holiday rates were not worked out: include them in the hours or allowances.');
      else {
        const hist = histStmt.all(e.id, addDays(start, -35), addDays(start, -1), addDays(end, 1), addDays(end, 7)).map(t => ({ date: t.clock_in.slice(0, 10), paid_hours: paidOf(t) }));
        const r = PR.compute(shifts.map(t => ({ clock_in: t.clock_in, clock_out: t.clock_out, paid_hours: paidOf(t) })),
          { rules: PRULES, holidays: HOLS, from: start, to: end, week_start: weekStart, day_hours: +s.leave_day_hours || 8, ot_after_day: +e.ot_after_day || 0, history: hist });
        const lines2 = r.lines.map(l => ({ ...l, amount: round2(l.hours * l.rate * e.pay_rate) })), add = round2(lines2.reduce((a, l) => a + l.amount, 0) + r.ordinary_hours * e.pay_rate - base);
        if (PRULES.confirmed) { pay_lines = lines2; extra_pay = round2(lines2.reduce((a, l) => a + l.amount, 0)); ordinary_hours = r.ordinary_hours; base = round2(r.ordinary_hours * e.pay_rate); pay_notes.push(...r.warnings); }
        else if (Math.abs(add) >= 0.01 || r.holidays_in_period.length) pay_notes.push(`Overtime & public holiday rules aren't checked yet, so their rates are NOT in this pay (they would ${add >= 0 ? 'add' : 'take off'} ${Math.abs(add).toFixed(2)}). Check them under Overtime & public holidays on this page.`);
      }
    }
    // paid leave in these dates (annual, sick, other paid): hourly staff are paid leave days × hours a day; salary carries on as normal
    // S56: also leave on earlier dates that was entered after those dates were paid (it was never paid), once
    const leaveRows = extra ? [] : leaveStmt.all(e.id, start, end, start);
    // a public holiday inside paid leave is paid as a public holiday, not as a leave day: say so, so it isn't counted twice
    for (const l of leaveRows) for (const h of HOLS) if (h.date >= l.date_from && h.date <= (l.date_to || l.date_from) && ![0, 6].includes(new Date(h.date + 'T00:00:00Z').getUTCDay()))
      pay_notes.push(`${LEAVE_KINDS[l.kind] || 'Leave'} ${l.date_from}${l.date_to && l.date_to !== l.date_from ? ' to ' + l.date_to : ''} includes ${h.name} (${h.date}), a public holiday: check the leave days (${l.days}) don't count it.`);
    const leave_lines = Object.values(leaveRows.reduce((a, l) => { const late = l.date_from < start, k = l.kind + (late ? ':late' : '');
      const x = a[k] = a[k] || { kind: l.kind, days: 0, hours: 0, amount: 0, ...(late && { late: true, dates: [] }) }; x.days = round2(x.days + l.days); if (late) x.dates.push(l.date_from); return a; }, {}))
      .map(l => ({ ...l, hours: round2(l.days * (+s.leave_day_hours || 8)), amount: e.pay_type === 'salary' ? 0 : round2(l.days * (+s.leave_day_hours || 8) * e.pay_rate) }));
    // S57: Finish employment pays out the unused annual leave (hourly: days × hours a day × rate; salary: days × salary ÷ 260 working days)
    const payoutDays = round2(adj.leave_payout_days);
    if (payoutDays > 0) leave_lines.push({ kind: 'payout', days: payoutDays, hours: round2(payoutDays * (+s.leave_day_hours || 8)),
      amount: round2(e.pay_type === 'salary' ? payoutDays * e.pay_rate / 260 : payoutDays * (+s.leave_day_hours || 8) * e.pay_rate) });
    const leave_hours = round2(leave_lines.reduce((a, l) => a + l.hours, 0)), leave_pay = round2(leave_lines.reduce((a, l) => a + l.amount, 0));
    // regular deductions set on the staff member (loan, union …) + anything added for this pay run
    const lines = (extra ? [] : deductionsOf(e)).map(d => ({ ...d, amount: round2(d.amount * fraction) })).filter(d => d.amount > 0);
    if (round2(adj.other_deductions)) lines.push({ name: str(adj.deduction_note, 60) || 'Other (this pay)', amount: round2(adj.other_deductions) });
    const allowances = round2(adj.allowances); let other = round2(lines.reduce((a, d) => a + d.amount, 0));
    const gross = round2(base + extra_pay + allowances + leave_pay);
    // 2.6.0 the fund (FNPF, super or KiwiSaver) from the payroll country: Fiji and New Zealand on gross pay, Australian super on
    // qualifying earnings (no overtime or final leave payout). The columns keep the names fnpf_employee / fnpf_employer.
    // Australia: super stops at the maximum contributions base for the financial year (qualifying earnings already paid
    // since 1 July, from finalised payslips; ones from before 2.7.1 count their gross)
    const ytd = COUNTRY === 'AU' ? { date: end, base: (ytdBaseStmt.get(e.id, FUNDS.auYearStart(end), start) || {}).b || 0 } : null;
    const fund = FUNDS.contributions(COUNTRY, { gross, pay_lines, leave_lines }, { ee: eeRate, er: erRate }, e, ytd);
    if (fund.capped) pay_notes.push(`Super reached the maximum contributions base for this financial year ($${FUNDS.maxBaseFor('AU', end).toLocaleString('en-AU')} of qualifying earnings): no super guarantee on the rest.`);
    const fnpf_employee = fund.employee, fnpf_employer = fund.employer;
    // New Zealand: ESCT comes off the employer's KiwiSaver contribution (the person's own rate, else the rate fixed for this
    // tax year, else worked out: last tax year's wages + employer contributions if they worked all of it, otherwise an
    // estimate for this year from this pay). It doesn't change their pay.
    let esct = 0, esct_rate = null, esct_basis = '', esct_threshold = null;
    if (COUNTRY === 'NZ' && fnpf_employer > 0) {
      const ty = FUNDS.nzYearStart(end), prevTy = `${+ty.slice(0, 4) - 1}-04-01`;
      const fixed = esctFixedStmt.get(e.id, ty);
      if (e.esct_rate != null && FUNDS.ESCT_RATES.includes(+e.esct_rate)) { esct_rate = +e.esct_rate; esct_basis = 'own'; }
      else if (fixed) { esct_rate = fixed.rate; esct_basis = 'fixed'; }
      else {
        const prev = esctPrevStmt.get(e.id, prevTy, ty);
        if (e.start_date && e.start_date <= prevTy && prev.n > 0) { esct_threshold = round2(prev.t); esct_basis = 'last tax year'; }
        else { esct_threshold = round2((gross + fnpf_employer) / fraction * periods); esct_basis = 'estimate'; }
        esct_rate = FUNDS.esctRateFor(esct_threshold);
        if (!extra) pay_notes.push(`ESCT ${esct_rate}% from ${esct_basis === 'estimate' ? `an estimate of this year's pay ($${Math.round(esct_threshold).toLocaleString('en-NZ')} with KiwiSaver)` : `last tax year's pay ($${Math.round(esct_threshold).toLocaleString('en-NZ')} with KiwiSaver)`}. It is fixed for the tax year when this pay run is finalised; set their own rate on their Staff record if you know better.`);
      }
      esct = FUNDS.esctOf(fnpf_employer, esct_rate);
    }
    if (!extra) pay_notes.push(...fundNotes);
    // income tax: Fiji from the annual brackets in Settings; Australia and New Zealand from the official formulas
    // (taxcalc.js) on the whole pay period's pay. A part period is taxed in proportion, as before.
    let paye, studyLoan = 0;
    const T = COUNTRY === 'FJ' ? null : TAX.incomeTax(COUNTRY, gross / fraction, periods, e, end);
    if (!T) paye = round2(annualTax(gross * periods / fraction, brackets) / periods * fraction);
    else {
      paye = round2(T.tax * fraction); studyLoan = round2(T.study_loan_deduction * fraction);
      for (const n of T.notes) if (!pay_notes.includes(n)) pay_notes.push(n);
      if (extra) pay_notes.push(COUNTRY === 'AU' ? 'Extra pay (a bonus) is taxed here as an ordinary pay. The ATO works bonuses out with Schedule 5, which usually withholds more: check it before paying.'
        : 'Extra pay (a bonus) is taxed here as an ordinary pay. Inland Revenue taxes extra pays at the extra pay rate, which is usually higher: check it before paying.');
      if (leave_lines.some(l => l.kind === 'payout')) pay_notes.push(COUNTRY === 'AU' ? 'Unused leave paid out on finishing is taxed here as ordinary pay, not with the ATO\'s Schedule 7: check it.'
        : 'Unused leave paid out on finishing is taxed here as ordinary pay, not as an Inland Revenue extra pay: check it.');
      if (studyLoan > 0) { lines.push({ name: 'Student loan', amount: studyLoan }); other = round2(other + studyLoan); }
    }
    return { user_id: e.id, employee_name: e.name, employee_no: e.employee_no || '', position: e.position, pay_type: e.pay_type, pay_rate: e.pay_rate, tin: e.tin, fnpf_no: e.fnpf_no,
      bank_account: e.bank_account, hours, worked_hours: worked, break_hours: breaks, base_pay: base, pay_lines, extra_pay, ordinary_hours, pay_notes, allowances, gross, fnpf_employee, fnpf_employer, paye, other_deductions: other,
      deduction_lines: lines, leave_lines, leave_ids: leaveRows.map(l => l.id), leave_hours, leave_pay, regular_deductions: round2(other - round2(adj.other_deductions) - studyLoan), tax_detail: T ? T.detail : null, fund_base: fund.base, esct, esct_rate, esct_basis, esct_threshold,
      timesheet_hours: fromSheets, hours_adjusted: adjusted, warnings, hours_note: adjusted ? str(adj.hours_note, 200).trim() : '',
      net: round2(gross - fnpf_employee - paye - other),
      notes: [adjusted ? `Hours adjusted ${fromSheets} → ${round2(+adj.hours)}: ${str(adj.hours_note, 200).trim()}` : '', str(adj.notes, 200)].filter(Boolean).join(' · ') };
  });
}
app.get('/api/staff/payroll/rules', requireArea('payroll'), (req, res) => {
  const s = getSettings();
  const t = todayIn(s.timezone), cur = payPeriodOf(t, s);
  let checked = null; try { checked = s.fund_rates_checked ? JSON.parse(s.fund_rates_checked) : null; } catch { checked = null; }
  res.json({ breaks: breakRules(), fnpf_employee_rate: +s.fnpf_employee_rate || 0, fnpf_employer_rate: +s.fnpf_employer_rate || 0, pay_periods_per_year: +s.pay_periods_per_year || 26,
    payroll_country: FUNDS.countryOf(s.payroll_country).id, countries: FUNDS.IDS.map(id => FUNDS.labels(id)), timezone: s.timezone, currency: s.currency, financial_year_start: s.financial_year_start,
    leave_annual_days: +s.leave_annual_days || 0, leave_sick_days: +s.leave_sick_days || 0, fund_rates_checked: checked, central_country: (BRAND.readCentral() || {}).country || '',
    pay_rules: PR.normalize(s.pay_rules), public_holidays: PR.holidaysOf(s.public_holidays), pay_rules_defaults: PR.normalize(PR.DEFAULT_RULES),
    pay_cycle_start: s.pay_cycle_start || '', new_payrun_hours: NEW_PAYRUN_HOURS.includes(s.new_payrun_hours) ? s.new_payrun_hours : 'ask', period_now: cur, period_last: payPeriodOf(addDays(cur[0], -1), s), period_next: payPeriodOf(addDays(cur[1], 1), s),
    deductions: canArea(req, 'pay_rates') ? db.prepare('SELECT id, name, deductions FROM users WHERE active = 1 AND pay_rate > 0 ORDER BY name').all().map(u => ({ id: u.id, name: u.name, deductions: deductionsOf(u) })) : [] });
});
const NEW_PAYRUN_HOURS = ['ask', 'copy', 'empty', 'roster'];   // OWNER-QUICKEDIT: when starting a new pay run (Payroll rules)
const leaveAdj = (uid, y, k) => round2((db.prepare('SELECT days FROM leave_adjust WHERE user_id = ? AND year = ? AND kind = ?').get(uid, String(y), k) || {}).days || 0);
// S56: unused annual leave carries into the next year. It starts from the person's start date (or their first leave
// record) so nobody gets years of leave they never had. A balance an admin saved before carry-over existed (note '')
// already included what they carried, so nothing is added on top of it; balances saved now are stored with note 'v2'.
const leaveTaken = (uid, y, k) => round2(db.prepare("SELECT COALESCE(SUM(days), 0) AS d FROM staff_leave WHERE user_id = ? AND kind = ? AND substr(date_from, 1, 4) = ?").get(uid, k, String(y)).d);
function leaveFirstYear(uid) {
  const u = db.prepare('SELECT start_date FROM users WHERE id = ?').get(uid) || {};
  const ys = [isDate(u.start_date) ? +u.start_date.slice(0, 4) : null, +(db.prepare('SELECT MIN(substr(date_from, 1, 4)) AS y FROM staff_leave WHERE user_id = ?').get(uid).y || 0) || null,
    +(db.prepare("SELECT MIN(year) AS y FROM leave_adjust WHERE user_id = ? AND kind = 'annual'").get(uid).y || 0) || null].filter(Boolean);
  return ys.length ? Math.min(...ys) : null;
}
function annualCarry(uid, y, s = getSettings(), first = leaveFirstYear(uid), depth = 0, saving = false) {
  y = +y; if (!first || y - 1 < first || depth > 40) return 0;
  const row = db.prepare("SELECT note FROM leave_adjust WHERE user_id = ? AND year = ? AND kind = 'annual'").get(uid, String(y));
  if (row && row.note !== 'v2' && !saving) return 0;
  const prevLeft = (+s.leave_annual_days || 0) + leaveAdj(uid, y - 1, 'annual') + annualCarry(uid, y - 1, s, first, depth + 1) - leaveTaken(uid, y - 1, 'annual');
  return round2(Math.max(0, prevLeft));
}
// days left of a kind of leave in a year (annual includes what was carried over)
const leaveLeft = (uid, y, k, s = getSettings()) => round2((k === 'annual' ? +s.leave_annual_days || 0 : +s.leave_sick_days || 0) + leaveAdj(uid, y, k) + (k === 'annual' ? annualCarry(uid, y, s) : 0) - leaveTaken(uid, y, k));
// S56: check a leave record: the days fit the dates, it doesn't overlap other leave, and (unless confirmed) it fits the balance
function checkLeave(uid, kind, from, to, days, exceptId, allowOver) {
  if (days > dayCount(from, to)) bad(`${days} days doesn't fit ${from === to ? `one day (${from})` : `${from} to ${to} (${dayCount(from, to)} days)`}. Check the dates or the number of days.`);
  const o = db.prepare('SELECT * FROM staff_leave WHERE user_id = ? AND id != ? AND date_from <= ? AND date_to >= ? LIMIT 1').get(uid, exceptId || 0, to, from);
  if (o) bad(`That overlaps leave already recorded (${LEAVE_KINDS[o.kind] || o.kind}, ${o.date_from}${o.date_to !== o.date_from ? ' to ' + o.date_to : ''}). Edit that one instead.`);
  if ((kind === 'annual' || kind === 'sick') && !allowOver) {
    const y = from.slice(0, 4), left = round2(leaveLeft(uid, y, kind) + (exceptId ? (db.prepare('SELECT kind, days, date_from FROM staff_leave WHERE id = ?').all(exceptId).filter(r => r.kind === kind && r.date_from.slice(0, 4) === y)[0] || { days: 0 }).days : 0));
    if (days > left) throw new HttpError(409, `That's more ${LEAVE_KINDS[kind].toLowerCase()} than ${(db.prepare('SELECT name FROM users WHERE id = ?').get(uid) || {}).name || 'they'} has left in ${y}: ${days} days asked, ${left} left (it would leave ${round2(left - days)}). Save anyway?`, { over_balance: { kind, left, days, after: round2(left - days) } });
  }
}
// Accruals (leave): Admin and Super admin enter, edit and save balances; Super admin removes a record. Staff: no access. Balances = yearly entitlement − taken this calendar year.
const LEAVE_KINDS = { annual: 'Annual leave', sick: 'Sick leave', other: 'Other paid leave', unpaid: 'Unpaid leave' };
app.get('/api/staff/leave', requireArea('leave'), wrap((req, res) => {
  const y = /^\d{4}$/.test(req.query.year || '') ? req.query.year : todayIn(getSettings().timezone).slice(0, 4), s = getSettings();
  const rows = db.prepare(`SELECT l.*, u.name FROM staff_leave l JOIN users u ON u.id = l.user_id WHERE substr(l.date_from, 1, 4) = ? ORDER BY l.date_from DESC, l.id DESC`).all(y);
  const people = db.prepare("SELECT id, name FROM users WHERE active = 1 AND COALESCE(on_timeclock, 1) = 1 ORDER BY name").all().map(u => {
    const t = k => round2(rows.filter(r => r.user_id === u.id && r.kind === k).reduce((a, r) => a + r.days, 0));
    const aa = leaveAdj(u.id, y, 'annual'), sa = leaveAdj(u.id, y, 'sick'), carry = annualCarry(u.id, y, s);
    return { ...u, annual_adj: aa, sick_adj: sa, annual_carried: carry, annual_taken: t('annual'), annual_left: round2((+s.leave_annual_days || 0) + carry + aa - t('annual')), sick_taken: t('sick'), sick_left: round2((+s.leave_sick_days || 0) + sa - t('sick')), other_taken: t('other'), unpaid_taken: t('unpaid') };
  });
  res.json({ year: y, rows, people, kinds: LEAVE_KINDS, settings: { leave_annual_days: s.leave_annual_days, leave_sick_days: s.leave_sick_days, leave_day_hours: s.leave_day_hours } });
}));
app.post('/api/staff/leave', requireArea('leave', 2), wrap((req, res) => {
  const b = req.body || {};
  if (!LEAVE_KINDS[b.kind]) bad('Choose the type of leave.');
  if (!isDate(b.date_from)) bad('Choose the first day of leave.');
  const to = isDate(b.date_to) ? b.date_to : b.date_from; if (to < b.date_from) bad('The last day is before the first day.');
  const days = round2(b.days); if (!(days > 0 && days <= 60)) bad('Enter the number of days (e.g. 1, 0.5, 3).');
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(+b.user_id)) bad('Choose the staff member.');
  checkLeave(+b.user_id, b.kind, b.date_from, to, days, 0, b.allow_over === true || b.allow_over === 'true');
  db.prepare('INSERT INTO staff_leave(user_id, kind, date_from, date_to, days, paid, notes, created_by, created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(+b.user_id, b.kind, b.date_from, to, days, b.kind === 'unpaid' ? 0 : 1, str(b.notes, 200), req.user.id, new Date().toISOString());
  res.json({ ok: true });
}));
// save edited balances: the "left" each person should have this year (stored as an adjustment on the yearly allowance)
app.put('/api/staff/leave/balances', requireArea('leave', 2), wrap((req, res) => {
  const b = req.body || {}, y = /^\d{4}$/.test(String(b.year || '')) ? String(b.year) : bad('Choose the year.'), s = getSettings();
  for (const k of ['leave_annual_days', 'leave_sick_days', 'leave_day_hours']) if (b[k] !== undefined && b[k] !== '') { const v = +b[k]; if (!(v >= 0 && v <= 60)) bad('Check the leave numbers.'); setSetting(k, String(v)); }
  const s2 = getSettings();
  const up = db.prepare("INSERT INTO leave_adjust(user_id, year, kind, days, note) VALUES(?,?,?,?,'v2') ON CONFLICT(user_id, year, kind) DO UPDATE SET days = excluded.days, note = 'v2'");
  for (const p of Array.isArray(b.people) ? b.people : []) for (const [k, ent] of [['annual', +s2.leave_annual_days || 0], ['sick', +s2.leave_sick_days || 0]]) {
    const want = p[k + '_left']; if (want === undefined || want === '' || want === null) continue;
    if (!(+want >= -60 && +want <= 200)) bad('Check the days left.');
    const taken = round2(db.prepare("SELECT COALESCE(SUM(days), 0) AS d FROM staff_leave WHERE user_id = ? AND kind = ? AND substr(date_from, 1, 4) = ?").get(+p.id, k, y).d);
    up.run(+p.id, y, k, round2(+want - ent - (k === 'annual' ? annualCarry(+p.id, y, s2, leaveFirstYear(+p.id), 0, true) : 0) + taken)); // the saved "left" includes what was carried over
  }
  res.json({ ok: true });
}));
app.put('/api/staff/leave/:id', requireArea('leave', 2), wrap((req, res) => {
  const b = req.body || {}, cur = db.prepare('SELECT * FROM staff_leave WHERE id = ?').get(+req.params.id); if (!cur) throw new HttpError(404, 'Not found');
  const kind = b.kind !== undefined ? b.kind : cur.kind; if (!LEAVE_KINDS[kind]) bad('Choose the type of leave.');
  const from = b.date_from !== undefined ? b.date_from : cur.date_from, to = b.date_to !== undefined ? b.date_to : cur.date_to;
  if (!isDate(from) || !isDate(to) || to < from) bad('Check the dates.');
  const days = b.days !== undefined ? round2(b.days) : cur.days; if (!(days > 0 && days <= 60)) bad('Enter the number of days (e.g. 1, 0.5, 3).');
  checkLeave(cur.user_id, kind, from, to, days, cur.id, b.allow_over === true || b.allow_over === 'true');
  db.prepare('UPDATE staff_leave SET kind = ?, date_from = ?, date_to = ?, days = ?, paid = ?, notes = ? WHERE id = ?').run(kind, from, to, days, kind === 'unpaid' ? 0 : 1, str(b.notes !== undefined ? b.notes : cur.notes, 200), cur.id);
  res.json({ ok: true });
}));
app.delete('/api/staff/leave/:id', requireArea('leave', 3), (req, res) => { const l = db.prepare('SELECT l.*, u.name FROM staff_leave l JOIN users u ON u.id = l.user_id WHERE l.id = ?').get(+req.params.id); db.prepare('DELETE FROM staff_leave WHERE id = ?').run(+req.params.id); if (l) audit(req, 'Deleted leave', `${l.name}: ${l.kind} ${l.date_from} (${l.days} days)`); res.json({ ok: true }); });
// (allowances are saved with the balances: PUT /api/staff/leave/balances)
app.put('/api/staff/payroll/rules', requireArea('setup', 2), wrap((req, res) => {
  const b = req.body || {};
  if (Array.isArray(b.deductions) && b.deductions.length) must(req, 'pay_rates', 2);
  if (b.breaks !== undefined) {
    const list = (Array.isArray(b.breaks) ? b.breaks : []).map(r => ({ after_hours: round2(r.after_hours), minutes: Math.round(+r.minutes || 0) })).filter(r => r.after_hours > 0 && r.minutes > 0);
    if (list.some(r => r.minutes > 180 || r.after_hours > 24)) bad('Check the break rules (minutes up to 180, hours up to 24).');
    setSetting('payroll_breaks', JSON.stringify(list));
  }
  // 2.6.0 payroll country: changing it sets that country's starting fund rates (unless rates are sent too) and the
  // rates need checking again. Saving the rates with "I've checked these rates" ticked records who and when.
  const s0 = getSettings(), fundName = FUNDS.countryOf(b.payroll_country !== undefined ? b.payroll_country : s0.payroll_country).fund;
  let fundChanged = false;
  if (b.payroll_country !== undefined) {
    const c = FUNDS.COUNTRIES[String(b.payroll_country).toUpperCase()] || bad('Choose Fiji, Australia or New Zealand.');
    if (c.id !== FUNDS.countryOf(s0.payroll_country).id) {
      // 2.7.0 the country brings its currency, time zone, financial year and starting leave (funds.presetFor)
      const pre = FUNDS.presetFor(c.id, s0, s0.payroll_country, b.timezone);
      if (b.fnpf_employee_rate !== undefined) delete pre.fnpf_employee_rate;
      if (b.fnpf_employer_rate !== undefined) delete pre.fnpf_employer_rate;
      for (const [k, v] of Object.entries(pre)) setSetting(k, v);
      fundChanged = true;
      audit(req, 'Changed payroll country', `${FUNDS.countryOf(s0.payroll_country).name} → ${c.name}: ${Object.entries(pre).filter(([k]) => !k.startsWith('fnpf') && k !== 'payroll_country').map(([k, v]) => `${k} ${v}`).join(', ')}`);
    }
  }
  // the time zone, from the country's list (e.g. an Australian state)
  if (b.timezone !== undefined && b.timezone !== getSettings().timezone) {
    const c = FUNDS.countryOf(getSettings().payroll_country);
    if (!c.timezones.some(z => z[0] === b.timezone)) bad(`Choose a time zone in ${c.name}.`);
    setSetting('timezone', b.timezone); audit(req, 'Changed time zone', b.timezone);
  }
  for (const k of ['fnpf_employee_rate', 'fnpf_employer_rate']) if (b[k] !== undefined) { const v = +b[k]; if (!(v >= 0 && v <= 50)) bad(`${fundName} % must be between 0 and 50.`); if (String(v) !== String(s0[k])) fundChanged = true; setSetting(k, String(v)); }
  if (b.fund_rates_checked === true) { if (fundChanged || !s0.fund_rates_checked) { setSetting('fund_rates_checked', JSON.stringify({ by: req.user.name, at: new Date().toISOString() })); audit(req, 'Checked fund rates', `${fundName} ${+getSettings().fnpf_employee_rate}% employee / ${+getSettings().fnpf_employer_rate}% employer`); } }
  else if (b.fund_rates_checked === false || fundChanged) setSetting('fund_rates_checked', '');
  if (b.pay_periods_per_year !== undefined) { const v = +b.pay_periods_per_year; if (![12, 24, 26, 52].includes(v)) bad('Pay periods per year: 12, 24, 26 or 52.'); setSetting('pay_periods_per_year', String(v)); }
  if (b.new_payrun_hours !== undefined) { if (!NEW_PAYRUN_HOURS.includes(b.new_payrun_hours)) bad('Choose: ask me each time, always copy last week, always fill from the roster, or always start empty.'); setSetting('new_payrun_hours', b.new_payrun_hours); }
  if (b.pay_cycle_start !== undefined) { if (b.pay_cycle_start && !isDate(b.pay_cycle_start)) bad('Pay period start must be a date.'); setSetting('pay_cycle_start', b.pay_cycle_start || ''); }
  // 2.5.0 Pay rules: saving them with "I've checked these rules" ticked records who checked them and when
  if (b.pay_rules !== undefined) {
    const before = PR.normalize(getSettings().pay_rules), r = PR.normalize(b.pay_rules);
    if (r.confirmed) { const same = before.confirmed && JSON.stringify({ ...before, confirmed_by: '', confirmed_at: '' }) === JSON.stringify({ ...r, confirmed_by: '', confirmed_at: '' });
      r.confirmed_by = same ? before.confirmed_by : req.user.name; r.confirmed_at = same ? before.confirmed_at : new Date().toISOString(); }
    else { r.confirmed_by = ''; r.confirmed_at = ''; }
    setSetting('pay_rules', JSON.stringify(r));
    if (JSON.stringify(before) !== JSON.stringify(r)) audit(req, 'Changed the pay rules', `${r.enabled ? 'on' : 'off'}, ${r.confirmed ? 'checked' : 'NOT checked (not paid)'}; daily after ${r.daily.on ? r.daily.after_hours + ' h' : 'off'}, weekly after ${r.weekly.on ? r.weekly.after_hours + ' h' : 'off'}, public holiday worked ${r.holiday_worked.on ? '×' + r.holiday_worked.rate : 'off'}`);
  }
  if (b.public_holidays !== undefined) {
    if (!Array.isArray(b.public_holidays) || b.public_holidays.length > 200) bad('Public holidays: up to 200 dates.');
    if (b.public_holidays.some(h => !isDate(h && h.date))) bad('Each public holiday needs a date.');
    setSetting('public_holidays', JSON.stringify(PR.holidaysOf(b.public_holidays)));
  }
  if (Array.isArray(b.deductions)) for (const d of b.deductions) {
    const list = (Array.isArray(d.deductions) ? d.deductions : []).map(x => ({ name: str(x.name, 60).trim(), amount: round2(x.amount) })).filter(x => x.name && x.amount > 0);
    db.prepare('UPDATE users SET deductions = ? WHERE id = ?').run(JSON.stringify(list), +d.id);
  }
  res.json({ ok: true });
}));
const adminOnlyHours = (req, adjustments = {}) => {
  if (canArea(req, 'payroll', 3)) return adjustments;
  for (const a of Object.values(adjustments || {})) if (a && a.hours !== undefined && a.hours !== '') throw new HttpError(403, 'Changing hours in a pay run needs full Pay runs access.');
  return adjustments;
};
// S28: each finalised pay run is written for Riyeser Accounting as Documents\Riyeser\Inbox\Payroll\<pay date> <payrun_id>.json
// (format riyeser.payrun.v1, INTEGRATION.md on main). The desktop program sets RIYESER_DOCS; the web version and demo mode write none.
const payrunInbox = () => (process.env.RIYESER_DOCS && !DEMO ? path.join(process.env.RIYESER_DOCS, 'Inbox', 'Payroll') : null);
const payrunId = r => `${r.pay_date}-R${r.id}-${String(r.created_at || '').replace(/\D/g, '').slice(0, 14)}${r.extra_reason ? '-X' : ''}`; // unique even after "start again" restarts the numbers
const payrunFileName = r => `${r.pay_date} ${payrunId(r)}.json`;
function payrunDoc(runId) {
  const r = db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(runId), s = getSettings();
  const slips = db.prepare('SELECT * FROM payslips WHERE run_id = ? ORDER BY employee_name').all(runId);
  const out = { r, doc: { format: 'riyeser.payrun.v1', source: 'Riyeser Payroll', payrun_id: payrunId(r), pay_date: r.pay_date, period_start: r.period_start, period_end: r.period_end,
    currency: s.currency || 'FJD', ...(r.extra_reason && { note: `Extra pay run: ${r.extra_reason}` }),
    employees: slips.map(p => ({ name: p.employee_name, gross: round2(p.gross), tax_withheld: round2(p.paye), employer_contribution: round2(p.fnpf_employer),
      other_deductions: round2(p.fnpf_employee + p.other_deductions), net: round2(p.net) })) } };
  // 2.3.1: rostered hours vs paid hours, only when the period has a published roster (older Accounting ignores these fields)
  const rv = rosterVsPaid(r.period_start, r.period_end, slipPeople(slips), !!r.extra_reason);
  if (rv) {
    slips.forEach((p, i) => { const x = rv.rows.find(y => y.user_id === p.user_id); if (x) { const { user_id, name, ...f } = x; Object.assign(out.doc.employees[i], f); } });
    out.doc.roster_summary = rv.total;
  }
  return out;
}
// 2.3.1 (owner approved): "rostered 38 h, paid 40.5 h, +2.5 h". Rostered: the PUBLISHED roster only, each shift's start to
// finish less the roster's break. Paid: the hours paid (worked less Payroll's unpaid breaks, or the hours an admin set).
// Hourly staff only (salary isn't paid by the hour). How the hours were sourced, from the timesheet entries in the period:
// clock (time clock / Clock in), roster (Fill from the roster), copied (Copy last week's hours), typed (entered or
// changed by hand, or hours set in the pay run); 'mixed' (with hours_sources) when more than one, 'none' with no entries.
const shiftSource = t => t.source === 'clock' ? 'clock' : /^from the roster/i.test(t.notes || '') ? 'roster' : /^copied from/i.test(t.notes || '') ? 'copied' : /^time clock/i.test(t.notes || '') ? 'clock' : 'typed';
const slipPeople = slips => slips.map(p => ({ user_id: p.user_id, name: p.employee_name, pay_type: p.pay_type, hours: p.hours, adjusted: /^Hours adjusted /.test(p.notes || '') }));
function rosterVsPaid(start, end, people, extra = false) {
  if (extra || !app.locals.rosterHours) return null;
  const rostered = app.locals.rosterHours(start, end); if (!rostered) return null;   // no published roster in these dates
  const ts = db.prepare('SELECT clock_in, clock_out, notes, source FROM timesheets WHERE user_id = ? AND clock_out IS NOT NULL AND substr(clock_in, 1, 10) BETWEEN ? AND ?');
  const rows = people.filter(p => p.pay_type !== 'salary' && (rostered.has(p.user_id) || +p.hours > 0)).map(p => {
    const by = {}; for (const t of ts.all(p.user_id, start, end)) { const k = shiftSource(t); by[k] = round2((by[k] || 0) + hoursOf(t)); }
    const kinds = Object.keys(by), ros = round2(rostered.get(p.user_id) || 0), paid = round2(p.hours);
    return { user_id: p.user_id, name: p.name, rostered_hours: ros, paid_hours: paid, hours_difference: round2(paid - ros),
      hours_source: p.adjusted ? 'typed' : kinds.length === 1 ? kinds[0] : kinds.length ? 'mixed' : 'none', ...(!p.adjusted && kinds.length > 1 && { hours_sources: by }) };
  });
  if (!rows.length) return null;
  const sum = k => round2(rows.reduce((a, x) => a + x[k], 0));
  return { rows, total: { rostered_hours: sum('rostered_hours'), paid_hours: sum('paid_hours'), hours_difference: sum('hours_difference'), employees: rows.length, from_roster: rows.filter(x => x.hours_source === 'roster').length } };
}
function writePayrunFile(runId) {
  const dir = payrunInbox(); if (!dir) return null;
  try {
    const { r, doc } = payrunDoc(runId), fs = require('fs'), file = path.join(dir, payrunFileName(r));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(doc, null, 2), 'utf8'); fs.renameSync(file + '.tmp', file); // Accounting never sees half a file
    return file;
  } catch (e) { console.error('Pay run file not written:', e.message); return null; }
}
// a voided run's file is taken back if Accounting hasn't imported it yet (an imported one is reversed in Accounting)
function removePayrunFile(r) {
  const dir = payrunInbox(); if (!dir || !r) return;
  try { require('fs').rmSync(path.join(dir, payrunFileName(r)), { force: true }); } catch { }
}
// F11: the same dates can't be paid twice. An existing pay run (a normal one, not an extra run) whose dates overlap these, for anyone
// in this run, blocks it until that run is voided (Delete run). A deliberate extra run (bonus) is a separate, labelled option.
const extraRun = b => b.extra_run === true || b.extra_run === 1 || b.extra_run === '1' || b.extra_run === 'true';
function alreadyPaid(start, end, userIds) {
  if (!userIds.length) return null;
  const r = db.prepare(`SELECT DISTINCT r.id, r.pay_date FROM payroll_runs r JOIN payslips p ON p.run_id = r.id
    WHERE COALESCE(r.extra_reason, '') = '' AND r.period_start <= ? AND r.period_end >= ? AND p.user_id IN (${userIds.map(() => '?').join(',')}) ORDER BY r.id LIMIT 1`).get(end, start, ...userIds);
  return r ? { run_id: r.id, pay_date: r.pay_date, message: `These dates were already paid on ${r.pay_date} (pay run #${r.id}). Void that run first.` } : null;
}
const payNotes = lines => lines.flatMap(l => (l.pay_notes || []).map(text => ({ user_id: l.user_id, name: l.employee_name, text })));
const payWarnings = lines => lines.flatMap(l => (l.warnings || []).map(text => ({ user_id: l.user_id, name: l.employee_name, text })));
function extraReason(b) {
  if (!extraRun(b)) return '';
  const why = str(b.extra_reason, 200).trim();
  if (why.length < 3) bad('Say what the extra pay run is for (e.g. Christmas bonus).');
  return why;
}
app.post('/api/staff/payroll/preview', requireArea('payroll', 2), requireLicence, wrap((req, res) => {
  const b = req.body || {}, extra = extraRun(b), lines = computePayroll(b.period_start, b.period_end, adminOnlyHours(req, b.adjustments), 1, extra);
  const roster = rosterVsPaid(b.period_start, b.period_end, lines.map(l => ({ user_id: l.user_id, name: l.employee_name, pay_type: l.pay_type, hours: l.hours, adjusted: l.hours_adjusted })), extra);
  res.json({ lines, settings: getSettings(), extra_run: extra, already_paid: extra ? null : alreadyPaid(b.period_start, b.period_end, lines.map(l => l.user_id)), warnings: payWarnings(lines), pay_notes: payNotes(lines), roster });
}));
app.post('/api/staff/payroll/runs', requireArea('payroll', 2), requireLicence, wrap((req, res) => {
  const { period_start, period_end, pay_date } = req.body, adjustments = adminOnlyHours(req, req.body.adjustments);
  if (!isDate(pay_date)) bad('Choose a pay date.');
  const extra = extraReason(req.body);
  const lines = computePayroll(period_start, period_end, adjustments, 1, !!extra);
  if (!lines.length) bad('No paid employees to include. Set pay rates under Staff first.');
  if (extra && !lines.some(l => l.gross > 0)) bad('Enter the extra pay (allowances) for at least one person.');
  const warn = payWarnings(lines);
  if (warn.length && req.body.confirm_warnings !== true) throw new HttpError(409, `Check these shifts before finalising: ${warn.map(w => `${w.name}: ${w.text}`).join(' ')}`, { warnings: warn });
  const runId = saveRun(req, { period_start, period_end, pay_date, lines, extra });
  if (extra) audit(req, 'Extra pay run', `Paid ${pay_date} (${period_start} to ${period_end}): ${extra}`);
  const file = writePayrunFile(runId);
  res.json({ id: runId, extra_run: !!extra, ...(file && { accounting_file: path.basename(file) }) });
}));
// save a pay run and its payslips in one transaction (normal, extra, or a final pay); after() runs inside it
function saveRun(req, { period_start, period_end, pay_date, lines, extra = '', note = '', after = null }) {
  const sum = k => round2(lines.reduce((a, l) => a + l[k], 0));
  db.exec('BEGIN');
  try {
    const clash = extra ? null : alreadyPaid(period_start, period_end, lines.map(l => l.user_id)); // inside the transaction: two finalises at once can't both pass
    if (clash) throw new HttpError(409, clash.message, { already_paid: clash });
    const runId = db.prepare(`INSERT INTO payroll_runs(period_start, period_end, pay_date, created_by, total_gross, total_net, total_fnpf_employer, extra_reason, note) VALUES(?,?,?,?,?,?,?,?,?)`)
      .run(period_start, period_end, pay_date, req.user.id, sum('gross'), sum('net'), sum('fnpf_employer'), extra, note).lastInsertRowid;
    const ins = db.prepare(`INSERT INTO payslips(run_id, user_id, employee_name, position, pay_type, pay_rate, hours, base_pay, allowances, gross, fnpf_employee, fnpf_employer, paye, other_deductions, net, notes, worked_hours, break_hours, deduction_lines, leave_hours, leave_pay, leave_lines, pay_lines, extra_pay, ordinary_hours, fund_base, esct)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const l of lines) ins.run(runId, l.user_id, l.employee_name, l.position, l.pay_type, l.pay_rate, l.hours, l.base_pay, l.allowances, l.gross, l.fnpf_employee, l.fnpf_employer, l.paye, l.other_deductions, l.net, l.notes, l.worked_hours, l.break_hours, JSON.stringify(l.deduction_lines), l.leave_hours || 0, l.leave_pay || 0, JSON.stringify(l.leave_lines || []), JSON.stringify(l.pay_lines || []), l.extra_pay || 0, l.ordinary_hours ?? null, l.fund_base ?? null, l.esct || 0);
    // 2.8.1 New Zealand ESCT: the rate worked out for a person is fixed for the rest of the tax year
    const fixEsct = db.prepare('INSERT OR IGNORE INTO esct_rates(user_id, tax_year, rate, threshold, basis) VALUES(?,?,?,?,?)');
    for (const l of lines) if (l.esct_rate != null && l.esct_basis !== 'own' && l.esct_basis !== 'fixed') fixEsct.run(l.user_id, FUNDS.nzYearStart(period_end), l.esct_rate, l.esct_threshold, l.esct_basis);
    const paidLeave = db.prepare('UPDATE staff_leave SET paid_in_run = ? WHERE id = ?');
    for (const l of lines) for (const id of l.leave_ids || []) paidLeave.run(runId, id); // S56: paid once
    if (after) after(runId);
    db.exec('COMMIT');
    return runId;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
// S57: Finish employment: the final pay (from the day after their last pay run to their last day, with the unused annual
// leave paid out), then the person is marked as finished (not active). The FNPF / FRCS returns are not made here.
function finalPay(uid, b) {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(uid); if (!u) throw new HttpError(404, 'Not found');
  if (!u.active) bad(`${u.name} has already finished.`);
  if (u.role === 'admin' && !db.prepare("SELECT 1 FROM users WHERE role = 'admin' AND active = 1 AND id != ?").get(uid)) bad('This is the last active administrator. Make someone else an administrator first.');
  if (!(u.pay_rate > 0)) bad(`${u.name} has no pay rate, so there's no final pay to work out. Untick Active on their Staff record instead.`);
  const end = isDate(b.end_date) ? b.end_date : bad('Choose their last day.');
  const last = db.prepare(`SELECT MAX(r.period_end) AS d FROM payroll_runs r JOIN payslips p ON p.run_id = r.id WHERE p.user_id = ? AND COALESCE(r.extra_reason, '') = ''`).get(uid).d;
  const start = isDate(b.period_start) ? b.period_start : last && last < end ? dayAdd(last, 1) : payPeriodOf(end)[0];
  if (start > end) bad(`Their pay is already done up to ${last}. Choose a last day after that, or void that pay run first.`);
  // QA (APP-PAY-10): the share of a pay period these dates are. Not capped at 1: a last day more than one pay period after
  // the last pay run is paid for every day (salary, regular deductions and PAYE in proportion), not just one period.
  const [ps, pe] = payPeriodOf(start), fraction = dayCount(start, end) / dayCount(ps, pe);
  const s = getSettings(), unused = Math.max(0, leaveLeft(uid, end.slice(0, 4), 'annual', s));
  const adj = { ...((b.adjustments || {})[uid] || {}), leave_payout_days: unused };
  const lines = computePayroll(start, end, { [uid]: adj }, fraction, false, uid);
  return { u, start, end, unused, lines, warnings: payWarnings(lines), already_paid: alreadyPaid(start, end, [uid]) };
}
app.post('/api/staff/employees/:id/finish/preview', requireArea('payroll', 2), requireLicence, wrap((req, res) => {
  const f = finalPay(+req.params.id, req.body || {});
  res.json({ period_start: f.start, period_end: f.end, unused_annual_days: f.unused, line: f.lines[0], warnings: f.warnings, already_paid: f.already_paid });
}));
app.post('/api/staff/employees/:id/finish', requireArea('payroll', 2), requireArea('employees', 3), requireLicence, wrap((req, res) => {
  const b = req.body || {}, f = finalPay(+req.params.id, b);
  if (!isDate(b.pay_date)) bad('Choose a pay date.');
  if (f.warnings.length && b.confirm_warnings !== true) throw new HttpError(409, `Check these shifts before finalising: ${f.warnings.map(w => w.text).join(' ')}`, { warnings: f.warnings });
  const note = `Final pay: ${f.u.name} (last day ${f.end}${f.unused ? `, ${f.unused} days' annual leave paid out` : ''})`;
  const runId = saveRun(req, { period_start: f.start, period_end: f.end, pay_date: b.pay_date, lines: f.lines, note, after: id => {
    // the leave paid out is recorded as taken, so the balance is 0; it isn't paid again
    if (f.unused) db.prepare("INSERT INTO staff_leave(user_id, kind, date_from, date_to, days, paid, notes, created_by, created_at, paid_in_run) VALUES(?, 'annual', ?, ?, ?, 0, 'Paid out on finishing', ?, ?, ?)")
      .run(f.u.id, f.end, f.end, f.unused, req.user.id, new Date().toISOString(), id);
    db.prepare('UPDATE users SET active = 0, end_date = ? WHERE id = ?').run(f.end, f.u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(f.u.id);
  } });
  audit(req, 'Finished employment', `${note}. Paid ${b.pay_date}.`);
  const file = writePayrunFile(runId);
  res.json({ id: runId, unused_annual_days: f.unused, ...(file && { accounting_file: path.basename(file) }) });
}));
// ?year= / ?period= / ?from=&to= : pay runs paid in those dates (lists.js)
app.get('/api/staff/payroll/runs', requireArea('payroll'), wrap((req, res) => {
  const r = listRange(req);
  res.json(db.prepare(`SELECT r.*, u.name AS created_by_name, (SELECT COUNT(*) FROM payslips p WHERE p.run_id=r.id) AS employees FROM payroll_runs r LEFT JOIN users u ON u.id=r.created_by ${r ? 'WHERE r.pay_date BETWEEN ? AND ?' : ''} ORDER BY r.pay_date DESC, r.id DESC`).all(...(r ? [r.from, r.to] : [])));
}));
// OWNER-LISTS: voided pay runs (kept as a record when a run is voided, for the Status filter on Past pay runs)
db.exec(`CREATE TABLE IF NOT EXISTS payroll_runs_voided (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER, period_start TEXT, period_end TEXT, pay_date TEXT,
  total_gross REAL, total_net REAL, total_fnpf_employer REAL, employees INTEGER, extra_reason TEXT DEFAULT '', note TEXT DEFAULT '', created_by INTEGER, voided_by INTEGER, voided_by_name TEXT, voided_at TEXT)`);
app.get('/api/staff/payroll/runs/voided', requireArea('payroll'), wrap((req, res) => {
  const r = listRange(req);
  res.json(db.prepare(`SELECT v.*, u.name AS created_by_name FROM payroll_runs_voided v LEFT JOIN users u ON u.id = v.created_by ${r ? 'WHERE v.pay_date BETWEEN ? AND ?' : ''} ORDER BY v.pay_date DESC, v.id DESC`).all(...(r ? [r.from, r.to] : []))
    .map(v => ({ ...v, status: 'voided' })));
}));
app.get('/api/staff/payroll/runs/:id', requireArea('payroll'), wrap((req, res) => {
  const run = db.prepare('SELECT * FROM payroll_runs WHERE id=?').get(+req.params.id);
  if (!run) throw new HttpError(404, 'Not found');
  const payslips = db.prepare(`SELECT p.*, u.tin, u.fnpf_no, u.bank_account FROM payslips p LEFT JOIN users u ON u.id=p.user_id WHERE run_id=? ORDER BY employee_name`).all(run.id)
    .map(p => ({ ...p, ytd: ytdOf(p.user_id, run.period_end, null, run.id) }));
  res.json({ run, payslips, roster: rosterVsPaid(run.period_start, run.period_end, slipPeople(payslips), !!run.extra_reason) });
}));
// Voiding a final pay (Finish employment) undoes the finishing too: the person is active again and the annual leave that
// was paid out is back on their balance, so the final pay can be redone without losing that leave (QA: APP-PAY-08)
app.delete('/api/staff/payroll/runs/:id', requireArea('payroll', 3), wrap((req, res) => {
  const r = db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(+req.params.id);
  if (!r) return res.json({ ok: true });
  const finals = /^Final pay:/.test(r.note || '') ? db.prepare('SELECT DISTINCT user_id FROM payslips WHERE run_id = ?').all(r.id).map(x => x.user_id) : [];
  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO payroll_runs_voided(run_id, period_start, period_end, pay_date, total_gross, total_net, total_fnpf_employer, employees, extra_reason, note, created_by, voided_by, voided_by_name, voided_at) VALUES(?,?,?,?,?,?,?,(SELECT COUNT(*) FROM payslips WHERE run_id = ?),?,?,?,?,?,?)')
      .run(r.id, r.period_start, r.period_end, r.pay_date, r.total_gross, r.total_net, r.total_fnpf_employer, r.id, r.extra_reason || '', r.note || '', r.created_by, req.user.id, req.user.name, new Date().toISOString());
    for (const uid of finals) {
      db.prepare("DELETE FROM staff_leave WHERE user_id = ? AND paid_in_run = ? AND paid = 0 AND notes = 'Paid out on finishing'").run(uid, r.id);
      db.prepare("UPDATE users SET active = 1, end_date = '' WHERE id = ? AND active = 0 AND end_date = ?").run(uid, r.period_end);
    }
    db.prepare('DELETE FROM payroll_runs WHERE id=?').run(r.id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  removePayrunFile(r);
  audit(req, 'Deleted a pay run', `Paid ${r.pay_date} (${r.period_start} to ${r.period_end})${finals.length ? ` · ${r.note} (voided: active again, leave paid out put back)` : ''}`);
  res.json({ ok: true, ...(finals.length && { reinstated: finals.length }) });
}));
// Year to date (calendar / tax year of the period end): finalised payslips in that year up to this one (+ this draft),
// and leave taken this year against the yearly entitlement
function ytdOf(userId, periodEnd, draft = null, runId = null) {
  const y = String(periodEnd).slice(0, 4), s = getSettings();
  // 2.8.0 year to date follows the country's tax year: Australia from 1 July, New Zealand from 1 April, Fiji the calendar
  // year (leave balances below keep their own leave year)
  const ty = FUNDS.countryOf(s.payroll_country).tax_year || '01-01', tyFrom = `${String(periodEnd).slice(5) >= ty ? y : +y - 1}-${ty}`;
  const tyLabel = ty === '01-01' ? y : `${tyFrom.slice(0, 4)}–${String(+tyFrom.slice(0, 4) + 1).slice(2)}`;
  const rows = db.prepare(`SELECT p.* FROM payslips p JOIN payroll_runs r ON r.id = p.run_id WHERE p.user_id = ? AND r.period_end >= ? AND (r.period_end < ? OR r.id = ?)`).all(userId, tyFrom, periodEnd, runId || 0);
  // pay made before this system (imported wage reports) in that year, up to the month of this pay
  const hist = db.prepare(`SELECT hours, gross, paye, fnpf_employee, fnpf_employer, other_deductions, net FROM pay_history WHERE user_id = ? AND month >= ? AND month <= ?`).all(userId, tyFrom.slice(0, 7), String(periodEnd).slice(0, 7));
  const all = [...hist, ...rows, ...(draft ? [draft] : [])], sum = k => round2(all.reduce((a, p) => a + (+p[k] || 0), 0));
  const lv = db.prepare(`SELECT kind, SUM(days) AS days FROM staff_leave WHERE user_id = ? AND substr(date_from, 1, 4) = ? AND date_from <= ? GROUP BY kind`).all(userId, y, periodEnd);
  const taken = k => round2((lv.find(l => l.kind === k) || {}).days || 0), adj = k => leaveAdj(userId, y, k);
  return { year: tyLabel, tax_year_from: tyFrom, leave_year: y, pays: rows.length + (draft ? 1 : 0), history_weeks: hist.length, hours: sum('hours'), gross: sum('gross'), paye: sum('paye'), fnpf_employee: sum('fnpf_employee'), fnpf_employer: sum('fnpf_employer'),
    fnpf_total: round2(sum('fnpf_employee') + sum('fnpf_employer')), deductions: sum('other_deductions'), net: sum('net'), leave_pay: sum('leave_pay'),
    annual_taken: taken('annual'), annual_left: round2((+s.leave_annual_days || 0) + annualCarry(userId, y, s) + adj('annual') - taken('annual')), sick_taken: taken('sick'), sick_left: round2((+s.leave_sick_days || 0) + adj('sick') - taken('sick')),
    other_taken: taken('other'), unpaid_taken: taken('unpaid') };
}
// Payslips for any dates and any person: per pay period, the finalised payslip from a pay run if there is one,
// otherwise a draft worked out now from the timesheets (marked DRAFT; a part pay period is in proportion).
const dayAdd = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dayCount = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
function payslipsFor(from, to, userId, drafts = true) {
  if (!isDate(from) || !isDate(to) || to < from) bad('Choose the dates.');
  if (dayCount(from, to) > 400) bad('Choose a shorter range (up to about a year).');
  const out = [], seen = new Set();
  for (let cs = from; cs <= to; ) {
    const [ps, pe] = payPeriodOf(cs), a = ps > from ? ps : from, b = pe < to ? pe : to;
    const finals = db.prepare(`SELECT p.*, r.period_start, r.period_end, r.pay_date, r.extra_reason, u.tin, u.fnpf_no, u.bank_account FROM payslips p JOIN payroll_runs r ON r.id = p.run_id
      LEFT JOIN users u ON u.id = p.user_id WHERE r.period_start <= ? AND r.period_end >= ? ${userId ? 'AND p.user_id = ?' : ''} ORDER BY (COALESCE(r.extra_reason, '') <> '') , r.id DESC`).all(b, a, ...(userId ? [userId] : []));
    const have = new Set();
    for (const p of finals) { if (have.has(p.user_id)) continue; have.add(p.user_id); if (!seen.has('f' + p.id)) { seen.add('f' + p.id); out.push({ ...p, status: 'final', ytd: ytdOf(p.user_id, p.period_end, null, p.run_id) }); } }
    for (const l of drafts ? computePayroll(a, b, {}, Math.min(1, dayCount(a, b) / dayCount(ps, pe))) : []) {
      if ((userId && l.user_id !== userId) || have.has(l.user_id) || !(l.hours > 0 || l.extra_pay > 0 || l.pay_type === 'salary')) continue;
      const u = db.prepare('SELECT tin, fnpf_no, bank_account FROM users WHERE id = ?').get(l.user_id) || {};
      const d = { ...l, ...u, period_start: a, period_end: b, pay_date: '', status: 'draft', part: a !== ps || b !== pe, full_period: [ps, pe] };
      out.push({ ...d, ytd: ytdOf(l.user_id, b, d) });
    }
    cs = dayAdd(pe, 1);
  }
  return out.sort((x, y) => String(x.employee_name).localeCompare(String(y.employee_name)) || String(x.period_start).localeCompare(String(y.period_start)));
}
app.get('/api/staff/payslips/build', requireArea('payroll'), wrap((req, res) =>
  // without Payroll's licence: the payslips from finished pay runs (to see and print), but no new draft ones
  res.json({ payslips: payslipsFor(req.query.from, req.query.to, req.query.user_id ? +req.query.user_id : null, licenceNow().licensed) })));
// email each person their own payslip(s) for the dates (to the email on their Staff record)
app.post('/api/staff/payslips/email', requireArea('payroll', 2), wrap(async (req, res) => {
  // a pay run's payslips (M7: "Email payslips" on the pay run), or any dates
  let list;
  if (req.body.run_id) {
    const run = db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(+req.body.run_id); if (!run) throw new HttpError(404, 'Not found');
    list = db.prepare(`SELECT p.*, r.period_start, r.period_end, r.pay_date, r.extra_reason, u.tin, u.fnpf_no, u.bank_account FROM payslips p JOIN payroll_runs r ON r.id = p.run_id LEFT JOIN users u ON u.id = p.user_id WHERE p.run_id = ? ORDER BY p.employee_name`)
      .all(run.id).map(p => ({ ...p, status: 'final', ytd: ytdOf(p.user_id, p.period_end, null, run.id) }));
  } else list = payslipsFor(req.body.from, req.body.to, req.body.user_id ? +req.body.user_id : null, licenceNow().licensed);
  if (!list.length) bad('No payslips for these dates (no paid hours, or no pay rate set under Staff).');
  // M7: sending a pay period again asks first
  const again = mail().alreadySent(list);
  if (again.length && req.body.resend !== true) throw new HttpError(409, `Payslips for these dates were already emailed to ${[...new Set(again.map(x => x.name))].join(', ')}. Send them again?`, { already_sent: again });
  const by = {}; list.forEach(p => (by[p.user_id] = by[p.user_id] || []).push(p));
  // S33: carry on through everyone and say per person what happened (sent, waiting to send again, not sent, no email)
  const sent = [], missing = [], waiting = [], failed = [];
  for (const [uid, ps] of Object.entries(by)) {
    const u = db.prepare('SELECT name, email FROM users WHERE id = ?').get(+uid) || {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email || '')) { missing.push(u.name || ps[0].employee_name); continue; }
    try { await mail().emailPayslips(u, ps); sent.push(u.name); }
    catch (e) { if (e instanceof HttpError) throw e; (e.queued ? waiting : failed).push({ name: u.name, reason: e.message }); }
  }
  res.json({ sent, missing, waiting, failed });
}));
// everyone sees their own finalised payslips (employee self-service)
app.get('/api/staff/payslips/mine', requireStaff, wrap((req, res) => {
  const r = listRange(req);   // ?year= / ?period= / ?from=&to= (pay date)
  res.json(db.prepare(`SELECT p.*, r.period_start, r.period_end, r.pay_date FROM payslips p JOIN payroll_runs r ON r.id=p.run_id WHERE p.user_id=? ${r ? 'AND r.pay_date BETWEEN ? AND ?' : ''} ORDER BY r.pay_date DESC`).all(req.user.id, ...(r ? [r.from, r.to] : [])));
}));

// ---------------------------------------------------------------- staff: business details & branding (brand.js)
const BRAND = require('./brand');
const brandNow = () => BRAND.brand(getSettings(), BRAND.ownLogo(db));
// 2.7.0 a new Payroll (or one started again) begins in the country Riyeser Central knows, if it is Australia or New
// Zealand: currency, time zone, financial year, fund rates and starting leave (funds.presetFor). Payroll that is already
// in use keeps its country (Fiji, as before 2.6.0) until someone changes it under Payroll rules.
function startInCentralCountry() {
  if (DEMO) return;
  const code = (BRAND.readCentral() || {}).country;
  if (!['AU', 'NZ', 'FJ'].includes(code)) return;   // otherwise the first-run screen suggests Australia (desktop.js)
  setSetting('country_from_central', '1');
  if (FUNDS.countryOf(getSettings().payroll_country).id === code) return;
  for (const [k, v] of Object.entries(FUNDS.presetFor(code, getSettings(), 'FJ'))) setSetting(k, v);
}
if (NEW_DB) startInCentralCountry();
app.locals.brandNow = brandNow;
app.get('/api/staff/brand', requireStaff, (req, res) => res.json({ ...BRAND.forBrowser(brandNow()), own_logo: !!BRAND.ownLogo(db), payroll: FUNDS.labels(getSettings().payroll_country) }));
app.put('/api/staff/brand/logo', requireArea('setup', 2), wrap((req, res) => {
  const m = /^(?:data:[^;,]*;base64,)?([A-Za-z0-9+/=\s]+)$/.exec(String((req.body || {}).data || ''));
  if (!m) bad('Choose a picture of your logo first.');
  let logo; try { logo = BRAND.processLogo(Buffer.from(m[1], 'base64')); } catch (e) { if (e instanceof BRAND.LogoError) bad(e.message); throw e; }
  BRAND.saveLogo(db, logo);
  res.json(BRAND.forBrowser(brandNow()));
}));
app.delete('/api/staff/brand/logo', requireArea('setup', 2), wrap((req, res) => { BRAND.removeLogo(db); res.json(BRAND.forBrowser(brandNow())); }));

// ---------------------------------------------------------------- staff: settings & exports
app.get('/api/staff/settings', requireStaff, (req, res) => res.json(getSettings()));
app.put('/api/staff/settings', requireArea('setup', 2), wrap((req, res) => {
  const allowed = Object.keys(getSettings());
  for (const [k, v] of Object.entries(req.body || {})) {
    if (!allowed.includes(k)) continue;
    if (k === 'paye_brackets') { try { const b = JSON.parse(v); if (!Array.isArray(b)) throw 0; } catch { bad('PAYE brackets must be a JSON list.'); } }
    if (['normal_start', 'normal_finish'].includes(k) && !isTime(v)) bad('Times must be like 09:00.');
    if (k === 'normal_week_hours' && !(+v > 0 && +v <= 100)) bad('Normal week hours must be between 1 and 100.');
    if (k === 'financial_year_start' && !LISTS.validFyStart(v)) bad('Choose the day and month the financial year starts (e.g. 1 August).');
    if (k === 'new_payrun_hours' && !NEW_PAYRUN_HOURS.includes(v)) bad('Choose: ask me each time, always copy last week, always fill from the roster, or always start empty.');
    if (k === 'payroll_open_period') continue;   // set by "Start next pay run" only
    if (k === 'booking_permissions') {
      let p; try { p = typeof v === 'string' ? JSON.parse(v) : v; } catch { bad('Permissions must be JSON.'); }
      for (const [a, r] of Object.entries(p || {})) if (!PERMISSION_LABELS[a] || !ROLE_RANK[r]) bad(`Bad permission ${a}=${r}`);
      setSetting(k, JSON.stringify(p)); continue;
    }
    setSetting(k, str(v, 5000));
  }
  res.json(getSettings());
}));
// 2.9.0 New Zealand payday filing: the Employment Information file for one paydate (payday.js), for the business to
// upload in myIR. GET ?pay_date=YYYY-MM-DD gives the checks and totals; &download=1 gives the file (only without problems).
app.get('/api/staff/payroll/payday-filing', requireArea('payroll'), wrap((req, res) => {
  const s = getSettings();
  if (FUNDS.countryOf(s.payroll_country).id !== 'NZ') bad('Payday filing files are for New Zealand payroll: the payroll country is set under Payroll rules.');
  const payDate = String(req.query.pay_date || '');
  if (!isDate(payDate)) bad('Choose the pay date.');
  const rows = db.prepare(`SELECT p.*, r.period_start, r.period_end, r.pay_date, r.extra_reason, u.tin, u.tax_code, COALESCE(u.tax_sl, 0) AS tax_sl, u.start_date, COALESCE(u.end_date, '') AS end_date
    FROM payslips p JOIN payroll_runs r ON r.id = p.run_id LEFT JOIN users u ON u.id = p.user_id WHERE r.pay_date = ? ORDER BY p.employee_name, r.id`).all(payDate)
    .filter(p => +p.gross || +p.paye || +p.fnpf_employee || +p.fnpf_employer || +p.other_deductions);   // only people paid something (a pay run lists everyone hourly, even on $0)
  const J = v => { try { return JSON.parse(v || '[]'); } catch { return []; } };
  const c = BRAND.readCentral() || {}, b = brandNow() || {};
  const out = PAYDAY.build({
    payDate, periods: +s.pay_periods_per_year || 26, packageId: `Riyeser_Payroll_v${require('./package.json').version}`,
    employer: { ird: b.tax_number || s.company_tax_number, contact_name: req.user.name, phone: c.phone || s.phone, email: c.email || s.email },
    slips: rows.map(p => ({ name: p.employee_name, ird: p.tin, tax_code: p.tax_code, student_loan_flag: !!p.tax_sl, start_date: p.start_date, end_date: p.end_date,
      period_start: p.period_start, period_end: p.period_end, hours: p.hours, gross: p.gross, paye: p.paye,
      student_loan: J(p.deduction_lines).filter(d => d.name === 'Student loan').reduce((a, d) => a + (+d.amount || 0), 0),
      ks_employee: p.fnpf_employee, ks_employer: p.fnpf_employer, esct: p.esct })),
  });
  if (req.query.download === '1') {
    if (out.problems.length) bad(`Fix these first: ${out.problems.map(x => `${x.who} ${x.what}`).join('; ')}.`);
    audit(req, 'Made a payday filing file', `${payDate}: ${out.lines} ${out.lines === 1 ? 'line' : 'lines'}`);
    res.setHeader('Content-Type', 'text/csv; charset=us-ascii');
    res.setHeader('Content-Disposition', `attachment; filename="EI-${payDate.replace(/-/g, '')}.csv"`);
    return res.send(out.csv);
  }
  res.json({ pay_date: payDate, problems: out.problems, warnings: out.warnings, totals: out.totals, lines: out.lines, extra: rows.some(r => r.extra_reason) });
}));
function csv(res, filename, rows) {
  const cols = rows.length ? Object.keys(rows[0]) : [];
  const esc = v => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send([cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\r\n'));
}
require('./mailer')(app, { db, requireRole: () => requireArea('setup', 2), wrap, bad, str, getSettings, setSetting });
const mail = () => app.locals.mail || {};
// OWNER-PAYWEEK (payweek.js): "Start next pay week" and "Copy last week's hours" on the Pay runs screen
require('./payweek')(app, { db, requireArea, wrap, bad, HttpError, isDate, isStamp, addDays, round2, getSettings, setSetting, todayIn, payPeriodOf, alreadyPaid, assertNoOverlap, inScope, audit, broadcast, levelOf: (u, a) => P.levelOf(u, a) });
// "Forgot password?" (forgot.js). After a reset: the person's wrong-PIN counters and this device's login limit start again.
// OWNER-ROSTER (roster.js): the week's roster, publishing it, and comparing clock times with it
require('./roster')(app, { db, requireStaff, requireArea, requirePerm, wrap, bad, HttpError, isDate, isTime, str, round2, addDays, getSettings, setSetting, todayIn, localNowISO,
  inScope, scopeSql, levelOf: (u, a) => P.levelOf(u, a), audit, broadcast, alreadyPaid, assertNoOverlap });
LISTS.register(app, { db, requireStaff, wrap, getSettings, todayIn, payPeriodOf: d => payPeriodOf(d), levelOf: (u, a) => P.levelOf(u, a) });
require('./forgot')(app, { db, hashPassword, audit, rateLimit, wrap, bad, HttpError, str, getSettings, failsOf: k => failsOf(k),
  clearLockouts: (uid, req) => { for (const k of ['u', 'm', 'r']) clockFails.delete(k + uid); hits.delete(req.ip + '/api/auth/login'); } });
const DESK = require('./desktop')(app, { db, requireRole, requireArea, wrap, bad, str, getSettings, setSetting, hashPassword });
// Sign in with a Riyeser account, online and offline (account.js)
require('./account')(app, { db, hashPassword, verifyPassword, HttpError, bad, wrap, rateLimit, str, failsOf: k => failsOf(k), audit: (r, a, d) => audit(r, a, d), getSettings, setSetting,
  startSession, logLogin, setupNeeded: DESK.setupNeeded, finishSetup: DESK.finishSetup });
require('./bank')(app, { db, requireRole, requireArea, audit, wrap, bad, str, isDate });
require('./archive')(app, { startInCentralCountry, db, DATA_DIR, DEFAULT_SETTINGS, requireRole, rateLimit, audit, wrap, bad, str, verifyPassword, getSettings, setSetting });
require('./wages')(app, { db, requireRole, requireArea, must, audit, wrap, bad, HttpError, str, round2, isDate, getSettings, ROLE_RANK, newClockPin, hashPassword, requireLicence });
// demo mode: the first time, fill the demo records with the made-up business (Sample Trading Co)
if (DEMO) require('./demo').seed({ db, hashPassword, getSettings, setSetting, computePayroll, payPeriodOf, todayIn, addDays });

app.get('/api/staff/export/:what.csv', requireStaff, wrap((req, res) => {
  const from = isDate(req.query.from) ? req.query.from : '0000-01-01', to = isDate(req.query.to) ? req.query.to : '9999-12-31';
  const mgr = canArea(req, 'payroll') && canArea(req, 'reports');
  switch (req.params.what) {
    case 'payslips': if (!mgr) throw new HttpError(403, 'Needs Pay runs and Reports access.');
      return csv(res, 'payslips.csv', db.prepare('SELECT r.pay_date, r.period_start, r.period_end, p.* FROM payslips p JOIN payroll_runs r ON r.id=p.run_id WHERE r.pay_date BETWEEN ? AND ? ORDER BY r.pay_date, p.employee_name').all(from, to));
    case 'pay-history': if (!mgr) throw new HttpError(403, 'Needs Pay runs and Reports access.');
      return csv(res, 'pay-history.csv', db.prepare('SELECT h.month, h.week, u.name, h.hours, h.rate, h.bonus, h.gross, h.fnpf_employee, h.fnpf_employer, h.paye, h.other_deductions, h.net, h.comment, h.source FROM pay_history h JOIN users u ON u.id = h.user_id ORDER BY h.month, u.name, h.week').all());
    default: throw new HttpError(404, 'Unknown export');
  }
}));

// ---------------------------------------------------------------- errors
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  if (err instanceof LockedError) return res.status(402).json({ error: err.message, locked: true, ...err.locked });
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

if (require.main === module) server.listen(PORT, process.env.HOST || undefined, () => console.log(`Riyeser Payroll running on http://localhost:${PORT}`));
module.exports = { app, server };
