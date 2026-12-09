// Invoices online's sign-in is forgotten when the browser closes unless "Keep me signed in" was ticked (owner, 9 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { localStore, REMEMBER_DAYS } from '../web/cloud/backend.mjs';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const auth = { access: 'a', refresh: 'r', expires: 1, email: 'x@y.z' };

test('not ticked: the sign-in lives only in this browser session', () => {
  const local = mem(); const session = mem(); const s = localStore('p.', { local, session });
  s.remember(false); s.write('signin', auth);
  assert.deepEqual(s.read('signin'), auth);
  assert.equal(local.getItem('p.signin'), null, 'nothing kept for good');
  const reopened = localStore('p.', { local, session: mem() });   // the browser was closed
  assert.equal(reopened.read('signin'), null);
});

test('ticked: kept for 30 days, then forgotten', () => {
  let now = 1000; const local = mem(); const s = localStore('p.', { local, session: mem(), clock: () => now });
  s.remember(true); s.write('signin', auth);
  assert.deepEqual(localStore('p.', { local, session: mem(), clock: () => now }).read('signin'), auth);
  now += REMEMBER_DAYS * 864e5 + 1;
  assert.equal(localStore('p.', { local, session: mem(), clock: () => now }).read('signin'), null);
  assert.equal(local.getItem('p.signin'), null, 'removed once it ran out');
});

test('a sign-in kept for good by an older version is forgotten', () => {
  const local = mem(); local.setItem('p.signin', JSON.stringify(auth));
  assert.equal(localStore('p.', { local, session: mem() }).read('signin'), null);
  assert.equal(local.getItem('p.signin'), null);
});

test('signing out clears it everywhere', () => {
  const local = mem(); const session = mem(); const s = localStore('p.', { local, session });
  s.remember(true); s.write('signin', auth); s.remember(false); s.write('signin', {});
  assert.equal(s.read('signin'), null); assert.equal(local.getItem('p.signin'), null); assert.equal(session.getItem('p.signin'), null);
});

test('other things stay in localStorage', () => {
  const local = mem(); const s = localStore('p.', { local, session: mem() });
  s.write('device', { id: 'web-1' }); assert.deepEqual(s.read('device'), { id: 'web-1' });
});
