// POS branches, step 1: Central passes head office's products to a branch (src/central/branch-sync.js), with a
// pretend Riyeser Online (the three RPCs, paging by time) and pretend programs (their local API answers).
const test = require('node:test');
const assert = require('node:assert');
const { createBranchSync } = require('../src/central/branch-sync');

function memStore() { const m = {}; return { get: (k, d) => (k in m ? m[k] : d), set: (k, v) => { m[k] = v; } }; }
const company = () => ({ mode: 'online', workspace_id: 'ws-1' });

function fakeCloud() {
  const rows = new Map(); let t = 1000; const calls = []; let down = false;
  const ts = () => new Date(t++ * 1000).toISOString();
  return {
    calls, rows, setDown: (v) => { down = v; },
    session: { access_token: 'x' }, deviceId: () => 'pc-1',
    async rpc(name, args) {
      calls.push(name);
      if (down) throw new Error('fetch failed');
      if (name === 'pos_publish_branch_products') {
        let changed = 0; const seen = new Set();
        for (const it of args.items) { seen.add(it.key); const old = rows.get(it.key); const nu = { ...it, active: it.active !== false };
          if (!old || JSON.stringify({ ...old, updated_at: undefined }) !== JSON.stringify({ ...nu, updated_at: undefined })) { rows.set(it.key, { ...nu, updated_at: ts() }); changed++; } }
        for (const [k, r] of rows) if (!seen.has(k) && r.active) rows.set(k, { ...r, active: false, updated_at: ts() });
        return { products: args.items.length, changed, stopped: 0, skipped: [] };
      }
      if (name === 'pos_branch_products_since') {
        const all = [...rows.values()].sort((a, b) => (a.updated_at === b.updated_at ? (a.key < b.key ? -1 : 1) : a.updated_at < b.updated_at ? -1 : 1))
          .filter((r) => !args.since || r.updated_at > args.since || (r.updated_at === args.since && r.key > (args.after_key || '')));
        const items = all.slice(0, args.lim);
        return { items, more: all.length > args.lim, head: { name: 'Head office' } };
      }
      throw new Error('unknown ' + name);
    },
  };
}
function fakeProgram(role, products = []) {
  const p = { role, products, applied: [], cursor: null, published: null, running: true,
    info: () => (p.running ? { port: 1, token: 't' } : null),
    async request(pathname, { body } = {}) {
      if (pathname === 'branch') return { role: p.role, cursor: p.cursor, ...(p.role === 'head' ? { products: p.products } : {}) };
      if (pathname === 'branch/apply') { p.applied.push(...body.items); p.cursor = body.cursor; return { added: body.items.length, updated: 0, stopped: 0 }; }
      if (pathname === 'branch/published') { p.published = body; return { ok: true }; }
      throw Object.assign(new Error('nope'), { status: 404, code: 'not_found' });
    } };
  return p;
}
const mk = (cloud, prog, store = memStore()) => createBranchSync({ online: cloud, local: prog, store, appData: '', readCompany: company, timers: { setTimeout: () => null, clearTimeout: () => {} } });

test('head office publishes when its products change (not again when they haven\'t), and a branch gets them all, in pages', async () => {
  const cloud = fakeCloud();
  const products = Array.from({ length: 1203 }, (_, i) => ({ key: `i${i + 1}`, sku: `S${i + 1}`, name: `Product ${i + 1}`, price: i }));
  const head = fakeProgram('head', products); const hs = mk(cloud, head);
  let st = await hs.tick();
  assert.equal(st.state, 'ok'); assert.equal(head.published.products, 1203);
  assert.equal(cloud.calls.filter((c) => c === 'pos_publish_branch_products').length, 1);
  await hs.tick();
  assert.equal(cloud.calls.filter((c) => c === 'pos_publish_branch_products').length, 1, 'nothing changed: not sent again');

  const br = fakeProgram('branch'); const bs = mk(cloud, br);
  st = await bs.tick();
  assert.equal(st.state, 'ok'); assert.equal(st.head, 'Head office');
  assert.equal(br.applied.length, 1203, 'every product, over three pages'); assert.equal(st.last.added, 1203);
  // nothing new: nothing applied
  br.applied = []; await bs.tick(); assert.equal(br.applied.length, 0);
  // a price changes at head office: only that one comes through
  head.products = products.map((p) => (p.key === 'i7' ? { ...p, price: 99 } : p));
  await hs.tick(); await bs.tick();
  assert.deepEqual(br.applied.map((p) => p.key), ['i7']); assert.equal(br.applied[0].price, 99);
});

test('offline, a closed POS, an older POS and not using branches: nothing happens and nothing is lost', async () => {
  const cloud = fakeCloud(); cloud.setDown(true);
  const br = fakeProgram('branch');
  assert.equal((await mk(cloud, br).tick()).state, 'offline');
  br.running = false; assert.equal((await mk(cloud, br).tick()).state, 'program_closed');
  br.running = true; br.request = async () => { throw Object.assign(new Error('x'), { status: 404, code: 'not_found' }); };
  assert.equal((await mk(cloud, br).tick()).state, 'old_program');
  cloud.setDown(false); cloud.calls.length = 0;
  const none = fakeProgram(''); assert.equal((await mk(cloud, none).tick()).state, 'not_used');
  assert.equal(cloud.calls.length, 0, 'Riyeser Online isn\'t asked when there\'s nothing to do');
});

test('a database without the branch functions yet: a calm message', async () => {
  const cloud = fakeCloud(); cloud.rpc = async () => { throw Object.assign(new Error('Could not find the function public.pos_branch_products_since'), { status: 404 }); };
  const st = await mk(cloud, fakeProgram('branch')).tick();
  assert.equal(st.state, 'not_ready'); assert.match(st.message, /still being switched on/);
});
