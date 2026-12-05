// Multi-shop: a PC joined to a shop from ANOTHER PC collects its own shop and sync key, by itself, the next time it
// is online. Riyeser online made no key when it was joined; site_device_pickup makes one now, for this PC only
// (the person signed in to Riyeser Central here must be the one who linked this PC), hands it over once and keeps
// only its hash. Central hands it straight to the program that holds the company file (/online/api/shop/join).
// No pop-ups: the program's Multi-shop page says "collected by itself", and the Control centre's Sync page shows it.
//
// Order matters, so a key is never lost: the program must be answering before the key is collected; if handing it
// over still fails, the key is kept in memory (never on disk) and handed over on the next try.
function createShopPickup({ online, local, deviceId, readCompany, isDemo = () => false, now = () => Date.now(), log = () => {} }) {
  let held = null; let last = { at: 0, state: 'idle' };
  async function tick() {
    try {
      if (isDemo()) return (last = { at: now(), state: 'demo' });
      const c = readCompany ? readCompany() : null;
      if (!c || c.mode !== 'online' || !c.workspace_id || !online.session) return (last = { at: now(), state: 'idle' });
      const dev = deviceId(); if (!dev) return (last = { at: now(), state: 'idle' });
      if (!held) {
        if (!(await local.peek())) return (last = { at: now(), state: 'no-program' });   // not now: try again later
        const r = await online.rpc('site_device_pickup', { device: dev });
        if (!r || !r.token) return (last = { at: now(), state: 'nothing' });
        held = r;
      }
      await local.request('shop/join', { method: 'POST', body: { ...held, picked_up: true } });
      log(`Collected the shop ${(held.site || {}).name || ''} and handed it to the program`);
      held = null; return (last = { at: now(), state: 'joined' });
    } catch (e) {
      return (last = { at: now(), state: held ? 'holding' : 'offline', error: String((e && e.message) || e).slice(0, 200) });
    }
  }
  return { tick, status: () => ({ ...last, holding: !!held }) };
}
module.exports = { createShopPickup };
