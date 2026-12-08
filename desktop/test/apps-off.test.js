// No programs while Riyeser is rebuilt (owner, 9 Dec 2026). The Control centre (the same file in Central and on
// riyeser.com/link) hides Applications, Billing and Shops, and its Overview says nothing about programs or plans.
// The other control-centre tests switch the apps back on (globalThis.__RIYESER_APPS_ON) to keep testing those screens.
const { test } = require('node:test');
const assert = require('node:assert');
const CC = require('../src/renderer/control-centre');

test('apps off: no Applications, Billing or Shops in the Control centre menu, for the owner or a viewer', () => {
  const ids = (ctx) => CC.sections(ctx).map((s) => s.id);
  for (const ctx of [{ admin: true, owner: true, biz: true }, { admin: true, owner: true, biz: true, shops: true }, { admin: true, biz: true }]) {
    const got = ids(ctx);
    for (const off of ['applications', 'billing', 'shops']) assert.ok(!got.includes(off), `${off} in ${got}`);
    for (const on of ['overview', 'people', 'security', 'settings']) assert.ok(got.includes(on), `${on} missing from ${got}`);
  }
  // someone allowed to see takings: no Shops while the till is off, People → Access still
  assert.deepEqual(ids({ viewer: true, biz: true, perms: { reports: true, people: true } }), ['people']);
});
