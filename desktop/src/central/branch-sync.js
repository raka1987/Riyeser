// POS branches, step 1: Riyeser Central passes head office's products to the branches (owner, 3-5 Dec 2026: tills in
// several shops linked back to one set of books, without a server of the business's own).
//
// Every 5 minutes, on every PC that's linked to the business and signed in, if the POS (or Accounting) on this PC is
// open and is set up for branches (its Setup → Branches; riyeser/branches.py):
//   head office  its products (GET /online/api/branch) are published when they changed, and anyway every 6 hours
//                (pos_publish_branch_products: only an owner's or admin's PC, and only the head office PC);
//   a branch     what changed since it last looked (pos_branch_products_since, 500 at a time) is handed to the
//                program (POST /online/api/branch/apply), which saves where it got to with the products, so nothing
//                is skipped or applied twice even if the PC stops halfway.
// Offline: nothing happens and nothing is lost; it's tried again next time. The program isn't started for this:
// branches update while the POS is open (it is, while the shop trades). The books are only ever changed by the
// program, never by Central. What happened last is kept in Central's store ('branch-sync') and shown by the program.
const crypto = require('crypto');

const EVERY = 5 * 60e3;
const REPUBLISH = 6 * 3600e3;
const PAGE = 500;
const MAX_PAGES = 20;
const hash = (v) => crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex');
const offline = (e) => !e || e.code === 'OFFLINE' || (!e.status && !e.code && !/sign in/i.test(String(e.message || '')));
const missingRpc = (e) => e && (e.status === 404 || /PGRST202|Could not find the function|schema cache/i.test(String(e.message || '')));

function createBranchSync({ online, local, store, appData, readCompany, isDemo = () => false, now = () => Date.now(),
  timers = { setTimeout, clearTimeout }, intervalMs = EVERY }) {
  const S = () => ({ ...(store.get('branch-sync', {}) || {}) });
  const save = (patch) => { const s = { ...S(), ...patch }; store.set('branch-sync', s); return s; };
  let timer = null; let running = null; let stopped = true;

  async function run() {
    const c = readCompany(appData);
    if (!c || c.mode !== 'online' || !c.workspace_id || !online.session || isDemo()) return save({ state: 'idle', at: now() });
    if (!local.info()) return save({ state: 'program_closed', at: now() });
    let b;
    try { b = await local.request('branch', { timeoutMs: 20000 }); } catch (e) {
      if (e.code === 'not_found' || e.status === 404) return save({ state: 'old_program', at: now(), message: 'Update the POS on this PC to use branches.' });
      if (e.code === 'NOT_RUNNING') return save({ state: 'program_closed', at: now() });
      throw e;
    }
    const ws = c.workspace_id; const device = online.deviceId();
    if (!b || !b.role) return save({ state: 'not_used', role: '', at: now() });

    if (b.role === 'head') {
      const items = b.products || [];
      const h = hash(items); const s = S();
      if (s.hash === h && s.publishedAt && now() - s.publishedAt < REPUBLISH) return save({ state: 'ok', role: 'head', at: now() });
      const r = await online.rpc('pos_publish_branch_products', { ws, device, items });
      await local.request('branch/published', { method: 'POST', body: r || {} }).catch(() => null);
      return save({ state: 'ok', role: 'head', at: now(), hash: h, publishedAt: now(), last: r || null, message: '' });
    }

    // a branch: page through what changed, oldest first
    let cur = b.cursor && b.cursor.since ? b.cursor : null; let total = { added: 0, updated: 0, stopped: 0 }; let head = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await online.rpc('pos_branch_products_since', { ws, device, since: cur ? cur.since : null, after_key: cur ? cur.key : null, lim: PAGE });
      head = (r && r.head) || head;
      const items = (r && r.items) || [];
      if (!items.length) break;
      const last = items[items.length - 1];
      const next = { since: last.updated_at, key: last.key };
      const n = await local.request('branch/apply', { method: 'POST', body: { items, cursor: next }, timeoutMs: 5 * 60000 });
      for (const k of Object.keys(total)) total[k] += (n && n[k]) || 0;
      cur = next;
      if (!r.more) break;
    }
    return save({ state: 'ok', role: 'branch', at: now(), head: head ? head.name || '' : '', last: total, message: '' });
  }

  async function tick() {
    if (running) return running;
    running = (async () => {
      try { return await run(); } catch (e) {
        if (offline(e)) return save({ state: 'offline', at: now(), message: 'Offline: tried again in a few minutes.' });
        if (missingRpc(e)) return save({ state: 'not_ready', at: now(), message: 'Riyeser Online is still being switched on for branches. Nothing is lost.' });
        return save({ state: 'error', at: now(), message: String((e && e.message) || e).slice(0, 300) });
      } finally {
        running = null;
        if (!stopped) { if (timer) timers.clearTimeout(timer); timer = timers.setTimeout(() => { timer = null; tick(); }, intervalMs); if (timer && timer.unref) timer.unref(); }
      }
    })();
    return running;
  }

  return {
    start(delayMs = 60000) { stopped = false; if (timer) timers.clearTimeout(timer); timer = timers.setTimeout(() => { timer = null; tick(); }, delayMs); if (timer && timer.unref) timer.unref(); },
    stop() { stopped = true; if (timer) timers.clearTimeout(timer); timer = null; },
    tick,
    status: () => S(),
  };
}

module.exports = { createBranchSync, PAGE };
