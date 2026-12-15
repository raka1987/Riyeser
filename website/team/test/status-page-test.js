// riyeser.com/status/ (website/status/status.js), with a pretend public_status() answer: it says whether everything
// works, lists open problems and the past 14 days, and points to support. It must not promise programs that were
// deleted (owner, 9 Dec 2026: only Invoices and POS): no Riyeser Link Office or desk phones.
// Plain Node, no browser: node website/team/test/status-page-test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'status', 'status.js'), 'utf8')
  .replace('__RIYESER_REST__', 'https://example.test/rest/v1').replace('__RIYESER_ANON__', 'anon');

async function show(answer) {
  const el = { innerHTML: '' };
  const ctx = { document: { getElementById: () => el }, setInterval: () => 0, Date, String, Promise,
    fetch: async (url) => { assert.ok(url.endsWith('/rpc/public_status')); return { ok: true, json: async () => answer }; } };
  vm.runInNewContext(src, ctx);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  return el.innerHTML;
}

(async () => {
  const now = new Date().toISOString();
  const ok = await show({ generated_at: now, open: [], recent: [] });
  assert.match(ok, /All services are working/);
  assert.match(ok, /No problems in the past 14 days/);
  assert.match(ok, /href="\/account\/\?contact"/, 'points to support');
  const bad = await show({ generated_at: now, recent: [],
    open: [{ title: 'Invoices online is slow', service: 'Riyeser Invoices', impact: 'minor', status: 'identified', started_at: now, updates: [{ at: now, body: 'Fixing it' }] }] });
  assert.match(bad, /Some services have a problem/);
  assert.match(bad, /Invoices online is slow/);
  for (const html of [ok, bad]) assert.doesNotMatch(html, /Link Office|desk phone/i, 'no deleted programs on the status page');
  console.log('status-page-test: ok');
})().catch((e) => { console.error(e); process.exit(1); });
