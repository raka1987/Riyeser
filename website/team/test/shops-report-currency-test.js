// Shops → Reports: a shop's takings are in its own currency (the till's), not US dollars. Riyeser's own prices are in
// US$, but the report's note said "All amounts US$" to an Australian shop whose figures are in A$.
// Plain Node, no browser: node website/team/test/shops-report-currency-test.js
const assert = require('assert');
const cc = require('../control-centre.js');

const owner = { admin: true, owner: true, biz: true, online: true, host: 'web', shops: true };
const m = cc.sample(Date.now());
const html = cc.render(m, owner, { sec: 'shops', tab: 'reports' });
assert.ok(html.includes('Download CSV'), 'the Reports page draws');
assert.ok(!/US\$/.test(html), 'a shop’s takings are not called US dollars');
assert.ok(html.includes('each shop’s own currency'), 'the note says the amounts are in each shop’s own currency');
console.log('shops-report-currency-test: ok');
