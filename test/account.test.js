// Sign in with a Riyeser account (account.js): first run, the two-step code, choosing a business, Remember me, and
// signing in offline with the password saved at the last online sign-in. A pretend Riyeser Online. Run with: npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const PORT = 3989, B = `http://localhost:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'payroll-account-'));
const APPDATA = path.join(DATA_DIR, 'appdata'), RDIR = path.join(APPDATA, 'Riyeser');
const WS = '11111111-2222-3333-4444-555555555555', WS2 = '99999999-2222-3333-4444-555555555555';
const BIZ = { [WS]: { id: WS, name: 'Harbour Cafe', company_code: 'RYS-HARB', country: 'New Zealand' }, [WS2]: { id: WS2, name: 'Second Shop', company_code: 'RYS-SEC' } };
let server, online, onlineCalls = [];

async function call(method, url, body, cookie, ip = '10.0.0.1') {
  const res = await fetch(B + url, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...(cookie && { Cookie: cookie }) }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch { }
  const sc = res.headers.get('set-cookie') || '';
  return { status: res.status, data, cookie: sc.split(';')[0], setCookie: sc };
}
const readJson = f => JSON.parse(fs.readFileSync(path.join(RDIR, f), 'utf8'));

const jwt = o => `h.${Buffer.from(JSON.stringify(o)).toString('base64url')}.s`;
const ACCOUNTS = {
  'multi@biz.test': { pw: 'multipass1', id: 'u-multi', name: 'Mere Owner', members: [{ ws: WS, role: 'owner' }, { ws: WS2, role: 'admin' }] },
  'staff@biz.test': { pw: 'staffpass1', id: 'u-staff', name: 'Sam Staff', members: [{ ws: WS, role: 'member' }] },
  'mfa@biz.test': { pw: 'mfapass123', id: 'u-mfa', name: 'Mo Admin', factor: 'f-1', members: [{ ws: WS, role: 'admin' }] },
  'other@biz.test': { pw: 'otherpass1', id: 'u-other', name: 'Olly', members: [{ ws: WS2, role: 'owner' }] },
  'nobiz@biz.test': { pw: 'nobizpass1', id: 'u-nobiz', name: 'Nobody', members: [] },
};
const byId = id => Object.values(ACCOUNTS).find(a => a.id === id);
function fakeOnline(req, res) {
  let body = ''; req.on('data', c => { body += c; });
  req.on('end', () => {
    const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = new URL(req.url, 'http://x'), b = body ? JSON.parse(body) : {};
    onlineCalls.push(u.pathname);
    if (req.headers.apikey !== 'test-key') return send(401, { message: 'No API key found in request' });
    const tok = String(req.headers.authorization || '').replace(/^Bearer /, ''); let who = null; try { who = JSON.parse(Buffer.from(tok.split('.')[1], 'base64url')); } catch { }
    if (u.pathname === '/auth/v1/token') {
      const a = ACCOUNTS[b.email];
      if (!a || a.pw !== b.password) return send(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
      return send(200, { access_token: jwt({ sub: a.id, aal: 'aal1' }), user: { id: a.id, email: b.email, factors: a.factor ? [{ id: a.factor, factor_type: 'totp', status: 'verified' }] : [] } });
    }
    const f = /^\/auth\/v1\/factors\/([^/]+)\/(challenge|verify)$/.exec(u.pathname);
    if (f && who) {
      if (f[2] === 'challenge') return send(200, { id: 'ch-1' });
      if (b.code !== '246810') return send(422, { msg: 'Invalid TOTP code entered' });
      return send(200, { access_token: jwt({ sub: who.sub, aal: 'aal2' }) });
    }
    if (u.pathname === '/rest/v1/members' && who) {
      const uid = (u.searchParams.get('user_id') || '').replace(/^eq\./, ''), ws = (u.searchParams.get('workspace_id') || '').replace(/^eq\./, '');
      if (uid) { const a = byId(uid); return send(200, uid !== who.sub || !a ? [] : a.members.map(m => ({ role: m.role, display_name: a.name, job_role: '', workspaces: BIZ[m.ws] }))); }
      return send(200, Object.values(ACCOUNTS).flatMap(a => a.members.filter(m => m.ws === ws).map(m => ({ user_id: a.id, display_name: a.name, role: m.role, job_role: '', joined_at: '2026-12-01' }))));
    }
    if (u.pathname === '/rest/v1/rpc/link_device' && who) return send(200, null);
    if (u.pathname === '/rest/v1/rpc/company_licence' && who) return send(200, { modules: ['payroll', 'pos'], plan: 'business', status: 'active' });
    send(404, { message: 'not found' });
  });
}

before(async () => {
  online = http.createServer(fakeOnline); await new Promise(r => online.listen(0, '127.0.0.1', r));
  server = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT, DATA_DIR, APPDATA, ADMIN_PASSWORD: '', TRUST_PROXY: '1', RIYESER_DEMO_FILE: path.join(DATA_DIR, 'no-demo.json'), RIYESER_DEMO: '',
      RIYESER_DOCS: path.join(DATA_DIR, 'docs'), DESKTOP: '', PAYROLL_FIRST_RUN: '1', RIYESER_ONLINE_URL: `http://127.0.0.1:${online.address().port}`, RIYESER_ONLINE_KEY: 'test-key' }, stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/api/public/info'); return; } catch { await new Promise(r => setTimeout(r, 100)); } }
  throw new Error('Server did not start');
});
after(async () => {
  try { online.close(); } catch { }
  if (server.exitCode === null) await new Promise((r) => { server.once('exit', r); server.kill(); setTimeout(r, 5000); });
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { }
});

test('first run: an employee can\'t set Payroll up, and an account with no business is told what to do', async () => {
  assert.equal((await call('GET', '/api/public/setup')).data.setup_needed, true);
  const s = await call('POST', '/api/auth/account', { email: 'staff@biz.test', password: 'staffpass1' });
  assert.equal(s.status, 403, JSON.stringify(s.data)); assert.match(s.data.error, /hasn't been set up yet/);
  const n = await call('POST', '/api/auth/account', { email: 'nobiz@biz.test', password: 'nobizpass1' });
  assert.equal(n.status, 403); assert.match(n.data.error, /isn't in a business yet/);
  const w = await call('POST', '/api/auth/account', { email: 'multi@biz.test', password: 'wrong-one' });
  assert.equal(w.status, 401); assert.match(w.data.error, /email or password isn't right/);
  assert.equal((await call('GET', '/api/public/setup')).data.setup_needed, true);
  assert.ok(!fs.existsSync(path.join(RDIR, 'company.json')), 'nothing was linked');
});

test('first run: the owner signs in with their Riyeser account, chooses the business, and Payroll is set up and linked', async () => {
  const r = await call('POST', '/api/auth/account', { email: 'multi@biz.test', password: 'multipass1', country: 'NZ', remember: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.choose.map(w => w.name).sort(), ['Harbour Cafe', 'Second Shop']);
  const c = await call('POST', '/api/auth/account/choose', { ticket: r.data.ticket, workspace_id: WS });
  assert.equal(c.status, 200, JSON.stringify(c.data)); assert.equal(c.data.business, 'Harbour Cafe');
  assert.match(c.setCookie, /Max-Age=2592000/, 'Remember me: 30 days');
  const me = (await call('GET', '/api/auth/me', null, c.cookie)).data;
  assert.equal(me.user.role, 'admin'); assert.equal(me.user.name, 'Mere Owner'); assert.equal(me.user.username, 'multi');
  assert.equal(me.settings.company_name, 'Harbour Cafe'); assert.equal(me.settings.setup_done, '1');
  assert.equal((await call('GET', '/api/public/setup')).data.setup_needed, false);
  // the PC is linked as Riyeser Central links it
  const co = readJson('company.json'); assert.equal(co.mode, 'online'); assert.equal(co.workspace_id, WS); assert.equal(co.name, 'Harbour Cafe');
  assert.ok(readJson('device.json').id);
  assert.deepEqual(readJson('licence.json').online.modules, ['payroll', 'pos']);
  assert.ok(readJson('people.json').people.some(p => p.id === 'u-staff'));
  assert.ok(onlineCalls.includes('/rest/v1/rpc/link_device'));
  // the starting Super admin login was taken over (no second one)
  const staff = (await call('GET', '/api/staff/users', null, c.cookie)).data;
  if (Array.isArray(staff)) assert.equal(staff.filter(u => u.role === 'admin').length, 1);
});

test('the sign-in screen: an email signs in with the Riyeser account; an employee gets a self-service login', async () => {
  const r = await call('POST', '/api/auth/login', { username: 'staff@biz.test', password: 'staffpass1' });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.account, true);
  assert.doesNotMatch(r.setCookie, /Max-Age/, 'no Remember me: only until the program is closed');
  const me = (await call('GET', '/api/auth/me', null, r.cookie)).data;
  assert.equal(me.user.role, 'staff'); assert.equal(me.user.name, 'Sam Staff');
  assert.ok(Object.values(me.user.perms).every(v => v === 0), 'self-service: nobody else\'s records');
  // an account in another business can't sign in to this PC's Payroll
  const o = await call('POST', '/api/auth/login', { username: 'other@biz.test', password: 'otherpass1' });
  assert.equal(o.status, 403); assert.match(o.data.error, /isn't in Harbour Cafe/);
});

test('two-step sign-in: the code from the authenticator app', async () => {
  const r = await call('POST', '/api/auth/login', { username: 'mfa@biz.test', password: 'mfapass123', remember: true });
  assert.equal(r.status, 200); assert.equal(r.data.needs_code, true);
  assert.equal((await call('POST', '/api/auth/account/code', { ticket: r.data.ticket, code: '111111' })).status, 401);
  const ok = await call('POST', '/api/auth/account/code', { ticket: r.data.ticket, code: '246810' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await call('GET', '/api/auth/me', null, ok.cookie)).data.user.role, 'admin');
});

test('Remember me with a Payroll username: 30 days when ticked, until closed when not', async () => {
  const a = await call('POST', '/api/auth/login', { username: 'multi', password: 'multipass1', remember: true });
  assert.equal(a.status, 200); assert.match(a.setCookie, /Max-Age=2592000/);
  const b = await call('POST', '/api/auth/login', { username: 'multi', password: 'multipass1' });
  assert.equal(b.status, 200); assert.doesNotMatch(b.setCookie, /Max-Age/);
});

test('offline: the same email and password still work; a wrong one or a never-signed-in account doesn\'t', async () => {
  online.closeAllConnections(); await new Promise(r => online.close(r));   // Riyeser can't be reached now
  const ok = await call('POST', '/api/auth/login', { username: 'multi@biz.test', password: 'multipass1' }, null, '10.0.0.2');
  assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.offline, true);
  assert.equal((await call('GET', '/api/auth/me', null, ok.cookie)).data.user.name, 'Mere Owner');
  const wrong = await call('POST', '/api/auth/login', { username: 'multi@biz.test', password: 'nope-nope' }, null, '10.0.0.2');
  assert.equal(wrong.status, 503); assert.match(wrong.data.error, /Can't reach Riyeser/);
  const never = await call('POST', '/api/auth/login', { username: 'other@biz.test', password: 'otherpass1' }, null, '10.0.0.2');
  assert.equal(never.status, 503);
});
