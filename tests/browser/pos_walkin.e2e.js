// Riyeser POS restaurant till (the owner's 2.12.0 report): a walk-in customer pays at the counter without being asked
// for a table, and after a table's order is in, Save & new sale keeps it on its table and clears the till.
//   python tests/browser/serve_pos_complete.py 8302 restaurant &
//   RESTAURANT=http://127.0.0.1:8302 node tests/browser/pos_walkin.e2e.js
const { chromium } = require('playwright');
const Q = process.env.RESTAURANT || 'http://127.0.0.1:8302';
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const pg = await (await b.newContext({ viewport: { width: 1366, height: 768 } })).newPage(); pg.errs = [];
  pg.on('pageerror', e => pg.errs.push(e.message)); pg.on('dialog', d => d.accept());
  await pg.goto(Q + '/login?admin=1'); await pg.fill('input[name=username]', 'admin'); await pg.fill('input[name=password]', 'admin');
  await Promise.all([pg.waitForNavigation(), pg.press('input[name=password]', 'Enter')]);
  await pg.goto(Q + '/pos/'); await pg.waitForTimeout(300);
  if (await pg.isVisible('#pOpen.show')) { await pg.click('#openGo'); await pg.waitForTimeout(500); }
  // ---- 1. a walk-in pays straight away: no table needed
  check(await pg.isVisible('#otype [data-t="dine_in"].on'), 'the till starts on Dine-in');
  await pg.click('#grid .pt >> nth=0'); await pg.click('#pay');
  await pg.waitForTimeout(300);
  check(await pg.isVisible('#pPay.show') && !(await pg.isVisible('#mTables.show')), 'Pay goes straight to payment: no table asked for');
  await pg.click('#methods [data-m="cash"]'); await pg.click('#quick button >> nth=0'); await pg.click('#complete');
  await pg.waitForSelector('#pDone.show');
  check(true, 'the walk-in sale is done');
  await pg.click('#newSale');
  // ---- 2. a table's order: Save & new sale keeps it on the table and clears the till
  await pg.click('#tableBtn'); await pg.waitForSelector('#mTables.show'); await pg.click('#tables [data-table="7"]');
  await pg.click('#grid .pt >> nth=1'); await pg.click('#grid .pt >> nth=1');
  check((await pg.textContent('#hold')).includes('Save & new sale') && await pg.isEnabled('#hold'), 'the button says Save & new sale');
  await pg.click('#hold'); await pg.waitForTimeout(600);
  check(await pg.$$eval('#lines .cl', e => e.length) === 0 && (await pg.textContent('#tableLbl')) === 'Choose a table', 'the till is clear for the next customer');
  const orders = await pg.evaluate(async () => (await fetch('/pos/orders')).json());
  const t7 = orders.find(o => o.order_type === 'dine_in' && o.table_no === '7');
  check(t7 && t7.lines.length >= 1, 'table 7 keeps its order');
  // ---- 3. back to table 7: Clear says Cancel order, and Save & new sale leaves it open again
  await pg.click('#tableBtn'); await pg.waitForSelector('#mTables.show'); await pg.click('#tables [data-table="7"]'); await pg.waitForTimeout(400);
  check((await pg.textContent('#clear')).trim() === 'Cancel order', 'on an open order, Clear says Cancel order');
  await pg.click('#grid .pt >> nth=0'); await pg.click('#hold'); await pg.waitForTimeout(600);
  const again = (await pg.evaluate(async () => (await fetch('/pos/orders')).json())).find(o => o.id === t7.id);
  check(again && again.lines.length === t7.lines.length + 1 && (await pg.textContent('#clear')).trim() === 'Clear', 'adding to table 7 and Save & new sale keeps it, with the new item');
  // ---- 4. hold / kitchen without a table still asks for one, and says how to do a walk-in instead
  await pg.click('#grid .pt >> nth=0'); await pg.click('#kitchen'); await pg.waitForTimeout(300);
  check(await pg.isVisible('#mTables.show') && /Takeaway for a walk-in/.test(await pg.textContent('#toast')), 'sending a dine-in order to the kitchen still needs a table, and says to use Takeaway for a walk-in');
  check(!pg.errs.length, 'no script errors ' + pg.errs.join(' | '));
  await b.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
