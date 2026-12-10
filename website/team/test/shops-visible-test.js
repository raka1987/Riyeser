// Shops is visible once the business has a shop online (owner, 11 Dec 2026: "make them visible if online"), even while
// the apps switch (__RIYESER_APPS_ON) is off on the live site: a POS business that turned on online reports sees its
// takings. A business with no shop online still sees no Shops, and Applications and Billing stay hidden.
// Plain Node, no browser: node website/team/test/shops-visible-test.js
const assert = require('assert');
delete globalThis.__RIYESER_APPS_ON;   // as on the live site
const cc = require('../control-centre.js');

const ids = (ctx) => cc.sections(ctx).map((s) => s.id);
const owner = { admin: true, owner: true, biz: true, online: true, host: 'web' };
assert.ok(!ids(owner).includes('shops'), 'no shop online: no Shops');
assert.ok(ids({ ...owner, shops: true }).includes('shops'), 'a shop online: Shops');
for (const hidden of ['applications', 'billing']) assert.ok(!ids({ ...owner, shops: true }).includes(hidden), `${hidden} stays hidden`);
// someone People → Access lets see reports (a shop manager): Shops, once there is a shop
assert.deepStrictEqual(ids({ viewer: true, biz: true, perms: { reports: true }, shops: true }), ['shops']);
assert.deepStrictEqual(ids({ viewer: true, biz: true, perms: { reports: true } }), []);
// and it draws
const m = cc.sample(Date.now());
assert.ok(cc.render(m, { ...owner, shops: true }, { sec: 'shops', tab: 'today' }).includes('All shops'));
console.log('shops-visible-test: ok');
