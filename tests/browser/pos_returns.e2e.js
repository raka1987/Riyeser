// Riyeser POS 2.12.0 returns in a real browser (retail):
//   1. the till: Return / exchange -> type (or scan) the receipt number -> choose what's coming back, mark it faulty
//      -> Exchange -> add what they take instead -> the cart shows the credit and only the difference -> Give back
//   2. scanning a receipt's barcode at the till (a fast burst of keys + Enter) opens it for a return
//   3. Refund from a past receipt (receipt view and All sales), with Faulty ticked
// No script errors anywhere.
//   python tests/browser/serve_pos_gaps.py 8341 retail &
//   RETAIL=http://127.0.0.1:8341 node tests/browser/pos_returns.e2e.js
const { chromium } = require('playwright');
const R = process.env.RETAIL || 'http://127.0.0.1:8341';
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };
const money = s => Math.round(parseFloat(String(s).replace(/[^0-9.\-−]/g, '').replace('−', '-')) * 100);

async function login(b) {
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => { window.print = () => {}; });
  const pg = await ctx.newPage(); pg.errs = [];
  pg.on('pageerror', e => pg.errs.push(e.message)); pg.on('dialog', d => d.accept());
  await pg.goto(R + '/login?admin=1'); await pg.fill('input[name=username]', 'admin'); await pg.fill('input[name=password]', 'admin');
  await Promise.all([pg.waitForNavigation(), pg.press('input[name=password]', 'Enter')]);
  return pg;
}
const api = (pg, url, body) => pg.evaluate(async ([u, b]) => (await fetch(u, b ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : {})).json(), [url, body]);
async function approve(pg, reason) {   // the owner approves their own: pick a reason, confirm
  await pg.waitForSelector('#mApprove.show');
  await pg.click(`#apReasons button:has-text("${reason}")`); await pg.click('#apGo');
  await pg.waitForSelector('#mApprove:not(.show)', { state: 'attached' });
}
const visible = (pg, sel) => pg.locator(sel).isVisible();

(async () => {
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const pg = await login(b);
  // two sales to return from: 2 Board Wax (5.50 each) and 1 Surf Cap (22.00)
  const itemsNow = async () => { const h = await pg.evaluate(async () => (await fetch('/pos/')).text());
    return JSON.parse(h.match(/ITEMS=(\[.*?\]), CATS=/s)[1]).map(i => ({ id: i.id, name: i.name, stock: i.stock })); };
  const items = await itemsNow();
  const byName = n => (items.find(i => i.name === n) || {}).id;
  const wax = byName('Board Wax'), cap = byName('Surf Cap'), leash = byName('Leg Rope');
  check(wax && cap && leash, 'the till has Board Wax, Surf Cap and Leg Rope');
  const s1 = await api(pg, '/pos/sale', { tenders: [{ method: 'cash', tendered: 2000 }], till_id: 1, lines: [{ item_id: wax, qty: 2 }] });
  const s2 = await api(pg, '/pos/sale', { tenders: [{ method: 'cash', tendered: 5000 }], till_id: 1, lines: [{ item_id: cap, qty: 1 }] });
  check(s1.ok && s2.ok, 'two sales made');
  const n1 = (await api(pg, `/pos/sale/${s1.sale_id}/lines`)).number, n2 = (await api(pg, `/pos/sale/${s2.sale_id}/lines`)).number;
  const stockBefore = (await itemsNow()).find(i => i.id === cap).stock;

  // ---- 1. exchange at the till: the cap (faulty) for a cheaper wax + ... the customer gets the difference back
  await pg.goto(R + '/pos/'); pg.errs.length = 0;
  check(await visible(pg, '#retBtn'), 'the till has Return / exchange');
  await pg.click('#retBtn'); await pg.waitForSelector('#mFind.show');
  await pg.fill('#fdQ', 'nope123'); await pg.press('#fdQ', 'Enter');
  await pg.waitForFunction(() => document.querySelector('#fdErr').textContent.length > 0);
  check(/No sale has the receipt number NOPE123/.test(await pg.textContent('#fdErr')), 'an unknown receipt number says so');
  await pg.fill('#fdQ', n2.toLowerCase()); await pg.press('#fdQ', 'Enter');
  await pg.waitForSelector('#mRet.show');
  check((await pg.textContent('#rtTitle')).includes(n2), `the receipt ${n2} opens (typed in lower case)`);
  check(await visible(pg, '#rtEx') && await pg.isDisabled('#rtEx'), 'Exchange is offered, and waits for something to come back');
  await pg.click('[data-rtinc="0"]');
  check(await visible(pg, '[data-rtfaulty="0"]'), 'a stock item coming back can be marked faulty');
  await pg.check('[data-rtfaulty="0"]');
  check(money(await pg.textContent('#rtTotal')) === 2200, 'coming back: 22.00');
  await pg.click('#rtEx'); await approve(pg, 'Faulty item');
  await pg.waitForSelector('#exRow:not([hidden])');
  check((await pg.textContent('#exName')).includes(n2) && money(await pg.textContent('#exAmt')) === -2200, 'the cart shows the 22.00 credit from the receipt');
  check(/Add what they/.test(await pg.textContent('#pay')) && await pg.isDisabled('#pay'), 'Pay waits for what they take instead');
  // a Leg Rope (38.50): they pay 16.50 more
  await pg.click(`[data-id="${leash}"]`);
  check(await pg.textContent('#ttlLbl') === 'To pay' && money(await pg.textContent('#total')) === 3850 - 2200, 'To pay: the difference (16.50)');
  // swap it for one Board Wax (5.50): they get 16.50 back
  await pg.click('[data-edit="0"]'); await pg.click('#lnRemove');                      // changes their mind
  check(!(await pg.isHidden('#exRow')), 'taking an item off the sale keeps the exchange');
  await pg.click(`[data-id="${wax}"]`);
  check(await pg.textContent('#ttlLbl') === 'To give back' && money(await pg.textContent('#total')) === -(2200 - 550), 'To give back: 16.50');
  check(/Give back/.test(await pg.textContent('#pay')), 'the button says Give back');
  await pg.click('#pay'); await pg.waitForSelector('#pPay.show');
  check(money(await pg.textContent('#due')) === 0, 'nothing to pay');
  check(/Give back/.test(await pg.textContent('#chg')) && money(await pg.textContent('#chg')) === 1650, 'the pay screen says give back 16.50');
  check(await pg.isEnabled('#complete'), 'Finish is ready without choosing cash or card');
  await pg.click('#complete'); await pg.waitForSelector('#pDone.show');
  check(money(await pg.textContent('#give')) === 1650 && /change/i.test(await pg.textContent('#give')), 'done: give 16.50 change');
  check((await pg.textContent('#doneNote')).includes('Exchange for ' + n2), 'done: says it was an exchange');
  const after = await api(pg, `/pos/sale/${s2.sale_id}/lines`);
  check(after.lines[0].left === 0, 'the cap is returned (nothing left to refund)');
  const stockAfter = (await itemsNow()).find(i => i.id === cap).stock;
  check(stockAfter === stockBefore, 'the faulty cap was not put back in stock');
  check(!pg.errs.length, 'no script errors on the till ' + pg.errs.join(' | '));

  // ---- 2. scanning a receipt's barcode on the till opens it
  await pg.goto(R + '/pos/'); await pg.waitForTimeout(200); pg.errs.length = 0;
  await pg.click('body', { position: { x: 5, y: 300 } });
  for (const ch of n1) await pg.keyboard.press(ch, { delay: 0 });
  await pg.keyboard.press('Enter');
  try { await pg.waitForSelector('#mRet.show', { timeout: 3000 }); } catch (e) { /* checked below */ }
  check(await visible(pg, '#mRet') && (await pg.textContent('#rtTitle')).includes(n1), `scanning ${n1} at the till opens it for a return`);
  await pg.click('[data-rtclose]');

  // ---- 3. refund from a past receipt: receipt view
  await pg.goto(R + `/pos/receipt/${s1.sale_id}/view`); pg.errs.length = 0;
  await pg.click(`[data-return="${s1.sale_id}"]`); await pg.waitForSelector('#mRet.show');
  check(await pg.isHidden('#rtEx'), 'off the till: Refund only (exchanges start on the till)');
  await pg.click('[data-rtinc="0"]'); await pg.click('[data-rtm="cash"]');
  check(/Refund \$5\.50/.test(await pg.textContent('#rtGo')), 'Refund 5.50');
  await pg.click('#rtGo'); await approve(pg, 'Customer changed mind');
  await pg.waitForLoadState('load'); await pg.waitForTimeout(1500);
  const r1 = await api(pg, `/pos/sale/${s1.sale_id}/lines`);
  check(r1.lines[0].left === 1, 'one wax refunded from the receipt view');
  // and from All sales
  await pg.goto(R + '/pos/sales/all');
  await pg.click(`[data-return="${s1.sale_id}"]`); await pg.waitForSelector('#mRet.show');
  check((await pg.textContent('#rtLines')).includes('1 can be returned'), 'All sales: the second wax is still there to return');
  await pg.click('[data-rtclose]');
  check(!pg.errs.length, 'no script errors on the receipt screens ' + pg.errs.join(' | '));
  // ---- 4. the second wax back as store credit: the voucher, printed with its code
  await pg.goto(R + `/pos/receipt/${s1.sale_id}/view`); pg.errs.length = 0;
  await pg.click(`[data-return="${s1.sale_id}"]`); await pg.waitForSelector('#mRet.show');
  await pg.click('[data-rtinc="0"]'); await pg.click('[data-rtm="credit"]'); await pg.click('#rtGo'); await approve(pg, 'Customer changed mind');
  await pg.waitForSelector('#mCredit.show');
  const code = (await pg.textContent('#crCode')).trim();
  check(/^SC-[A-Z0-9]{8}$/.test(code) && money(await pg.textContent('#crAmt')) === 550, `store credit ${code} for 5.50`);
  await Promise.all([pg.waitForNavigation(), pg.click('#crPrint')]);
  check((await pg.textContent('body')).includes('STORE CREDIT') && (await pg.content()).includes('Barcode ' + code), 'the voucher prints with its code and barcode');
  // ---- 5. spend it at the till: 5.50 of credit towards a 22.00 cap, the rest in cash
  await pg.goto(R + '/pos/'); pg.errs.length = 0;
  await pg.click(`[data-id="${cap}"]`); await pg.click('#pay'); await pg.waitForSelector('#pPay.show');
  check(await visible(pg, '#mCreditBtn'), 'the pay screen offers Store credit');
  await pg.click('[data-m="credit"]'); await pg.fill('#scCode', 'sc-nope0000'); await pg.press('#scCode', 'Enter');
  await pg.waitForFunction(() => document.querySelector('#payErr').textContent.length > 0);
  check(/No store credit has the code/.test(await pg.textContent('#payErr')), 'a wrong code says so');
  await pg.click('[data-m="credit"]'); await pg.fill('#scCode', code.toLowerCase()); await pg.press('#scCode', 'Enter');
  await pg.waitForFunction(() => document.querySelector('#paidList').textContent.includes('Store credit'));
  check(money(await pg.textContent('#leftAmt')) === 2200 - 550, 'store credit takes 5.50 off: 16.50 left to pay');
  await pg.click('[data-m="cash"]'); await pg.click('#quick button >> nth=0'); await pg.click('#complete');
  await pg.waitForSelector('#pDone.show');
  const v = await api(pg, '/pos/credit?code=' + code);
  check(!v.ok && /all been used/.test(v.error), 'the store credit is used up');
  check(!pg.errs.length, 'no script errors paying with store credit ' + pg.errs.join(' | '));
  // ---- 6. a return without a receipt: search, lower the price, faulty, as store credit
  await pg.goto(R + '/pos/'); pg.errs.length = 0;
  await pg.click('#retBtn'); await pg.waitForSelector('#mFind.show'); await pg.click('#fdNoRc'); await pg.waitForSelector('#mNoRc.show');
  await pg.waitForLoadState('networkidle'); await pg.waitForTimeout(300);   // the product list loads first
  await pg.fill('#nrQ', 'hood'); await pg.click('#nrHits [data-nradd] >> nth=0');
  check((await pg.textContent('#nrLines')).includes('Surf Hoodie') && money(await pg.textContent('#nrTotal')) === 6600, 'found the hoodie: 66.00');
  await pg.fill('[data-nreach="0"]', '80'); await pg.press('[data-nreach="0"]', 'Tab');
  check(money(await pg.textContent('#nrTotal')) === 6600, 'the price paid back can\u2019t be more than it sells for');
  await pg.fill('[data-nreach="0"]', '40'); await pg.press('[data-nreach="0"]', 'Tab');
  check(money(await pg.textContent('#nrTotal')) === 4000, 'a lower price: 40.00');
  await pg.check('[data-nrfaulty="0"]');
  check(/store credit/i.test(await pg.textContent('#nrGo')), 'store credit is the first choice without a receipt');
  await pg.click('#nrGo'); await approve(pg, 'No receipt');
  await pg.waitForSelector('#mCredit.show');
  check(money(await pg.textContent('#crAmt')) === 4000, 'store credit of 40.00 for the return without a receipt');
  await pg.click('#crDone');
  check(!pg.errs.length, 'no script errors returning without a receipt ' + pg.errs.join(' | '));
  // the owner's report shows the exchange and the faulty item
  await pg.goto(R + '/pos/reports?p=today');
  const rep = await pg.textContent('body');
  check(rep.includes('Exchange for ') && rep.includes('not restocked'), 'Sales reports list the exchange and the faulty return');
  check(rep.includes('No receipt: store credit') && rep.includes('Store credit'), 'Sales reports list the return without a receipt and the store credit');
  await pg.goto(R + '/pos/credits?show=all');
  check((await pg.textContent('body')).includes(code), 'Store credit (back office) lists the voucher');

  await b.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
