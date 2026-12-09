// One log-in for riyeser.com (owner, 9 Dec 2026): Invoices online uses the same Riyeser session as riyeser.com/account
// (riyeser.team.session, as supabase-js keeps it), forgotten when the browser closes unless "Keep me logged in" was ticked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { localStore, REMEMBER_DAYS, SESSION_KEY, REMEMBER_KEY } from '../web/cloud/backend.mjs';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const sbSession = { access_token: 'a1', refresh_token: 'r1', expires_at: 2000, expires_in: 3600, token_type: 'bearer', user: { id: 'u', email: 'x@y.z' } };

test('logged in on riyeser.com/account: Invoices online is logged in too', () => {
  const session = mem(); session.setItem(SESSION_KEY, JSON.stringify(sbSession));
  const s = localStore('p.', { local: mem(), session });
  assert.deepEqual(s.read('signin'), { access: 'a1', refresh: 'r1', expires: 2000 * 1000, email: 'x@y.z' });
});

test('a refresh in Invoices online is written back for the account page, in its own format', () => {
  const session = mem(); session.setItem(SESSION_KEY, JSON.stringify(sbSession));
  const s = localStore('p.', { local: mem(), session, clock: () => 1000 });
  s.write('signin', { access: 'a2', refresh: 'r2', expires: 5000 * 1000, email: 'x@y.z' });
  const t = JSON.parse(session.getItem(SESSION_KEY));
  assert.equal(t.access_token, 'a2'); assert.equal(t.refresh_token, 'r2'); assert.equal(t.expires_at, 5000); assert.equal(t.user.id, 'u');
});

test('not ticked: nothing kept after the browser closes', () => {
  const local = mem(); const s = localStore('p.', { local, session: mem() });
  s.remember(false); s.write('signin', { access: 'a', refresh: 'r', expires: 9e12, email: 'x@y.z' });
  assert.equal(local.getItem(SESSION_KEY), null);
  assert.equal(localStore('p.', { local, session: mem() }).read('signin'), null);
});

test('ticked: kept for 30 days, then forgotten', () => {
  let now = 1000; const local = mem(); const s = localStore('p.', { local, session: mem(), clock: () => now });
  s.remember(true); s.write('signin', { access: 'a', refresh: 'r', expires: 9e12, email: 'x@y.z' });
  assert.equal(localStore('p.', { local, session: mem(), clock: () => now }).read('signin').refresh, 'r');
  now += REMEMBER_DAYS * 864e5 + 1;
  assert.equal(localStore('p.', { local, session: mem(), clock: () => now }).read('signin'), null);
  assert.equal(local.getItem(SESSION_KEY), null); assert.equal(local.getItem(REMEMBER_KEY), null);
});

test('a session kept for good (older versions) is forgotten', () => {
  const local = mem(); local.setItem(SESSION_KEY, JSON.stringify(sbSession)); local.setItem('p.signin', JSON.stringify({ refresh: 'old' }));
  assert.equal(localStore('p.', { local, session: mem() }).read('signin'), null);
  assert.equal(local.getItem(SESSION_KEY), null); assert.equal(local.getItem('p.signin'), null);
});

test('logging out of either logs out of both', () => {
  const local = mem(); const session = mem(); session.setItem(SESSION_KEY, JSON.stringify(sbSession));
  localStore('p.', { local, session }).write('signin', {});
  assert.equal(session.getItem(SESSION_KEY), null);
});

test('other things stay in localStorage', () => {
  const local = mem(); const s = localStore('p.', { local, session: mem() });
  s.write('device', { id: 'web-1' }); assert.deepEqual(s.read('device'), { id: 'web-1' });
});
