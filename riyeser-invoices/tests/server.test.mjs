import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'riyeser-inv-'));
process.env.RIYESER_INVOICES_DATA = dir;
const { server } = await import('../server/main.mjs');
let base;
before(() => new Promise((ok) => server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}/api`; ok(); })));
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
const call = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json() };
};

test('a first business is made, with settings', async () => {
  const b = await call('GET', '/businesses');
  assert.equal(b.json.list.length, 1);
  const s = await call('PUT', '/settings', { country: 'AU', business: { name: 'Coral Coast Plumbing' } });
  assert.equal(s.json.country, 'AU');
  assert.equal((await call('GET', '/businesses')).json.list[0].name, 'Coral Coast Plumbing');
});
test('invoices and quotes get their own numbers', async () => {
  const a = await call('POST', '/documents', { type: 'invoice', date: '2026-12-01' });
  const b = await call('POST', '/documents', { type: 'invoice', date: '2026-12-02' });
  const q = await call('POST', '/documents', { type: 'quote', date: '2026-12-02' });
  assert.deepEqual([a.json.number, b.json.number, q.json.number], ['INV-0001', 'INV-0002', 'QU-0001']);
  const edited = await call('PUT', `/documents/${a.json.id}`, { type: 'invoice', date: '2026-12-03' });
  assert.equal(edited.json.number, 'INV-0001');
});
test('trash and restore', async () => {
  const c = await call('POST', '/customers', { name: 'Harbourside Cafe' });
  await call('DELETE', `/customers/${c.json.id}`);
  assert.equal((await call('GET', '/customers')).json.length, 0);
  assert.equal((await call('GET', '/customers?trash=1')).json.length, 1);
  await call('POST', `/customers/${c.json.id}/restore`);
  assert.equal((await call('GET', '/customers')).json.length, 1);
});
test('closed periods cannot change', async () => {
  await call('PUT', '/settings', { lockDate: '2026-06-30' });
  const r = await call('POST', '/documents', { type: 'invoice', date: '2026-06-15' });
  assert.equal(r.status, 409);
  await call('PUT', '/settings', { lockDate: null });
});
test('other websites cannot call the API', async () => {
  const r = await fetch(`${base}/customers`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
});
test('trial and backups', async () => {
  assert.equal((await call('GET', '/trial')).json.daysLeft, 90);
  assert.ok((await call('POST', '/backups')).json.length >= 1);
});
test('the page always names this version\'s screens (no old ones after an update)', async () => {
  const r = await fetch(base.replace('/api', '/'));
  const html = await r.text();
  if (html.includes('app.js')) assert.match(html, /app\.js\?v=\d/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});
