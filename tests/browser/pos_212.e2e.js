// Riyeser POS 2.12 in a real browser: the extras built in the shared retail layer.
//   1. gift cards and store credit: sell one, pay with it (part, with cash), check a balance, refund to store credit
//   2. loyalty: find the customer by phone or loyalty card, earn points, pay with points, adjust, the report
//   3. priced options: chosen at the till (a size that must be chosen, extras), on the receipt and the kitchen docket
//   4. laybys (deposit, a payment, complete, cancel) and charging a sale to an account customer
//   5. exchanges: items back and new ones in one sale; pay the difference, get it back, or a plain return
//   6. labels: choose products and quantities, each label size, barcodes made for products with none, printed in the app
//   7. buy X get Y and bundles: made on the Promotions screen, applied at the till by the server's price
// Each part checks its screens at 1366x768, 1024x768 and 390 wide: no sideways scroll, no script errors, nothing
// hanging out of its box, and nothing of ours in a new window.
//   python tests/browser/serve_pos_212.py 8341 retail &
//   python tests/browser/serve_pos_212.py 8342 restaurant &
//   node tests/browser/pos_212.e2e.js             (SHOTS=<folder> also saves the evidence screenshots; ONLY=gift,...)
const { chromium } = require('playwright');
const R = process.env.RETAIL || 'http://127.0.0.1:8341', Q = process.env.RESTAURANT || 'http://127.0.0.1:8342';
const SHOTS = process.env.SHOTS || '', ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };
const shot = async (pg, name) => { if (SHOTS) await pg.screenshot({ path: `${SHOTS}/${name}.png` }); };
const ours = u => /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u);
const side = pg => pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const SIZES = [[1366, 768], [1024, 768], [390, 844]];
const want = k => !ONLY.length || ONLY.includes(k);

async function login(b, base, w = 1366, h = 768) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.route(u => !ours(u.toString()) && /^https?:/.test(u.toString()), r => r.abort());
  await ctx.addInitScript(() => { window.print = () => { try { top.__printed = (top.__printed || 0) + 1; } catch (e) { /* frame */ } }; });
  const pg = await ctx.newPage(); pg.errs = []; pg.popups = [];
  pg.on('pageerror', e => pg.errs.push(e.message)); pg.on('dialog', d => d.accept());
  ctx.on('page', p => { if (p !== pg) pg.popups.push(p.url() || 'popup'); });
  await pg.goto(base + '/login'); await pg.fill('input[name=username]', 'admin'); await pg.fill('input[name=password]', 'admin');
  await Promise.all([pg.waitForNavigation(), pg.press('input[name=password]', 'Enter')]);
  return pg;
}
// things that hang out of the box they sit in (a button wider than its card, text over the edge of a pop-up)
const overflows = (pg, sel) => pg.evaluate(sel => [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length).map(box => {
  const b = box.getBoundingClientRect(); const bad = [...box.querySelectorAll('button, .btn, input, select, b, span, small, td, th, label')].filter(e => {
    if (!e.getClientRects().length || e.closest('.tbl, .tscroll, .catrow, [hidden]')) return false; const r = e.getBoundingClientRect();
    return r.width > 0 && (r.left < b.left - 1.5 || r.right > b.right + 1.5); });
  return bad.length ? (bad[0].textContent || bad[0].tagName).trim().slice(0, 30) + ' hangs out of ' + (box.id || box.className) : null; }).filter(Boolean), sel);
const api = (pg, url, body) => pg.evaluate(async ([u, b]) => (await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json(), [url, body]);
const get = (pg, url) => pg.evaluate(async u => (await fetch(u)).json(), url);
const addItem = (pg, name) => pg.click(`#grid .pt:has-text("${name}")`);
async function openTill(pg, base) { await pg.goto(base + '/pos/'); if (await pg.isVisible('#pOpen.show')) { await pg.click('#fq [data-flt="20000"]'); await pg.click('#openGo'); await pg.waitForSelector('#pOpen:not(.show)', { state: 'attached' }); } }
const approve = async pg => { await pg.waitForSelector('#mApprove.show'); await pg.click('#apReasons button'); await pg.click('#apGo'); };
async function more(pg, key) { await pg.click('#moreBtn'); await pg.click(`#moreList [data-more="${key}"]`); }
async function layout(b, base, urls, label, prep) {
  for (const [w, h] of SIZES) {
    const p2 = await login(b, base, w, h);
    for (const u of urls) {
      const r = await p2.goto(base + u); await p2.waitForLoadState('load'); if (prep) await prep(p2, u);
      const s = await side(p2), o = await overflows(p2, '.card, .modal.show .box, .rt-kpi');
      check(r.status() < 400 && s <= 0 && !p2.errs.length && !o.length && !p2.popups.length,
        `${w}x${h} ${label} ${u}: fits (sideways ${s}) ${o.join('; ')} ${p2.errs.join(' | ')}`);
    }
    await p2.context().close();
  }
}

(async () => {
  const b = await chromium.launch();

  // ================================================================ 1. gift cards and store credit
  if (want('gift')) {
    const pg = await login(b, R); await openTill(pg, R);
    check(await pg.isVisible('#moreBtn'), 'the till has a More button for gift cards');
    // sell a gift card: amount, a typed code, added to the sale as a line with no tax
    await more(pg, 'giftsell'); await pg.click('#gsQuick [data-gs="5000"]'); await pg.fill('#gsCode', 'GIFT-2001');
    await shot(pg, '01-gift-card-sell');
    await pg.click('#gsAdd'); await pg.waitForSelector('#mGift:not(.show)', { state: 'attached' });
    check((await pg.textContent('#lines')).includes('Gift card') && (await pg.textContent('#total')).includes('50.00') && /0\.00/.test(await pg.textContent('#gst')), 'a gift card is a line on the sale, with no tax');
    await pg.click('#pay'); await pg.click('#methods [data-m="cash"]'); await pg.click('#quick [data-cash]'); await pg.click('#complete');
    await pg.waitForSelector('#pDone.show');
    check((await pg.textContent('#doneCard')).includes('GIFT 2001'), 'the sale-complete screen shows the card code to hand over');
    const rc = await pg.evaluate(async u => (await fetch(u.replace('/view', '') + '?view=1')).text(), (await pg.getAttribute('#viewRc', 'href')).split('?')[0]);
    check(rc.includes('GIFT 2001') && rc.includes('50.00'), 'the receipt prints the code and the balance');
    await pg.click('#newSale');
    // check the balance
    await more(pg, 'giftbal'); await pg.fill('#blCode', 'gift 2001'); await pg.click('#blGo'); await pg.waitForSelector('#blInfo:not([hidden])');
    check((await pg.textContent('#blInfo')).includes('50.00') && (await pg.textContent('#blInfo')).includes('Ready to use'), 'Check a balance shows what is on the card');
    await shot(pg, '01-gift-card-balance');
    await pg.click('#mBal [data-close]');
    // pay with it: part from the card, the rest in cash
    await addItem(pg, 'Leg Rope'); await addItem(pg, 'Surf Cap'); await addItem(pg, 'Board Wax'); await pg.click('#pay'); await pg.click('#methods [data-m="gift"]');
    await pg.fill('#gcCode', 'GIFT-2001'); await pg.click('#gcCheck'); await pg.waitForSelector('#gcAmtBox:not([hidden])');
    check((await pg.inputValue('#gcAmt')) === '50.00' && (await pg.textContent('#gcUse')).includes('50.00'), 'the card offers what it has (50.00 of a 66.00 sale)');
    await shot(pg, '01-gift-card-pay');
    await pg.click('#gcUse'); await pg.waitForSelector('#leftBox:not([hidden])');
    check((await pg.textContent('#leftAmt')).includes('16.00') && (await pg.textContent('#paidList')).includes('Gift card'), 'the rest (16.00) is left to pay another way');
    await pg.click('#methods [data-m="cash"]'); await pg.click('#quick [data-cash]'); await pg.click('#complete'); await pg.waitForSelector('#pDone.show');
    check((await pg.textContent('#doneCard')).includes('balance left'), 'the sale-complete screen says what is left on the card');
    check((await get(pg, R + '/retail/gift-cards/lookup?code=GIFT2001')).card.balance === 0, 'the card is used up');
    await pg.click('#noRc');
    // refund to store credit on the Sales screen: a code to hand to the customer
    await pg.goto(R + '/pos/sales'); await pg.click('[data-refund]:first-of-type'); await pg.waitForSelector('#mRefund.show');
    await pg.click('#rfLines [data-inc="0"]');
    await pg.click('#rfMethod [data-m="credit"]'); await pg.click('#rfGo'); await approve(pg);
    const ok = await pg.waitForSelector('#mCredit.show', { timeout: 6000 }).then(() => true, () => false);
    check(ok && /\d{4} \d{4} \d{4}/.test(await pg.textContent('#scCode')), 'a refund to store credit shows the code to give the customer');
    if (ok) await shot(pg, '01-store-credit-refund');
    // the shared screen: what is owed, matching the books
    await pg.goto(R + '/retail/gift-cards?show=all'); await pg.waitForLoadState('load');
    check((await pg.textContent('.rt-kpis')).includes('Matches the cards') && (await pg.textContent('.tbl')).includes('GIFT 2001'), 'Gift cards & store credit lists the cards and matches the books');
    await shot(pg, '01-gift-cards-list');
    check(!pg.errs.length && !pg.popups.length, `gift cards: no script errors, nothing in a new window ${pg.errs.join(' | ')}`);
    await pg.context().close();
    await layout(b, R, ['/retail/gift-cards', '/retail/gift-cards?show=all', '/retail/gift-cards/1', '/pos/setup'], 'gift cards');
    for (const [w, h] of SIZES) {   // the till's own pop-ups and the payment screen at each size
      const p2 = await login(b, R, w, h); await openTill(p2, R);
      await more(p2, 'giftsell'); let o = await overflows(p2, '.modal.show .box');
      check(await side(p2) <= 0 && !o.length, `${w}x${h} Sell a gift card fits ${o.join('; ')}`); await p2.click('#mGift [data-close]');
      await addItem(p2, 'Surf Cap'); await p2.click('#pay'); await p2.click('#methods [data-m="gift"]');
      o = await overflows(p2, '#pPay .card'); const ms = await p2.$$eval('#methods button', bs => bs.filter(x => x.getClientRects().length).map(x => Math.round(x.getBoundingClientRect().height)));
      check(await side(p2) <= 0 && !o.length && new Set(ms).size === 1 && !p2.errs.length, `${w}x${h} the payment screen with Gift card fits, its buttons the same height ${o.join('; ')} ${ms}`);
      await p2.context().close();
    }
  }

  // ================================================================ 2. loyalty points
  if (want('loyalty')) {
    const pg = await login(b, R); await openTill(pg, R);
    // find the customer by phone number; their points show on the sale
    await pg.click('#custBtn'); await pg.fill('#cq', '000 001');
    check((await pg.$$('#clist [data-cust]')).length === 2 && (await pg.textContent('#clist')).includes('450 points'), 'the customer is found by phone number, with their points');
    await shot(pg, '02-loyalty-find-customer');
    await pg.click('#clist [data-cust]:has-text("Sample Customer")');
    check((await pg.textContent('#custPts')).includes('450 points'), 'the sale shows the customer and their 450 points');
    await addItem(pg, 'Surf Cap'); await pg.click('#pay');
    check(await pg.isVisible('#mPoints'), 'Points is a way to pay once the customer has enough');
    await pg.click('#mPoints');
    check((await pg.inputValue('#lpPts')) === '450' && (await pg.textContent('#lpUse')).includes('4.50'), '450 points are worth 4.50 off this sale');
    await shot(pg, '02-loyalty-pay-with-points');
    await pg.click('#lpUse'); await pg.waitForSelector('#leftBox:not([hidden])');
    check((await pg.textContent('#leftAmt')).includes('17.50'), '17.50 is left to pay after the points');
    await pg.click('#methods [data-m="cash"]'); await pg.click('#quick [data-cash]'); await pg.click('#complete'); await pg.waitForSelector('#pDone.show');
    const done = await pg.textContent('#doneCard');
    check(done.includes('Points used: 450') && done.includes('Points earned: 17') && done.includes('Points balance: 17'), 'the sale-complete screen shows points used, earned and the balance');
    await pg.click('#noRc');
    // walk-in: no Points button; scanning the loyalty card chooses the customer
    await addItem(pg, 'Board Wax'); await pg.click('#pay');
    check(!(await pg.isVisible('#mPoints')), 'no Points button for a walk-in customer'); await pg.click('[data-back]');
    await pg.evaluate(() => { for (const ch of 'LOYAL-0001') document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true })); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await pg.waitForTimeout(250);
    check((await pg.textContent('#custLbl')).includes('Sample Customer'), 'scanning the loyalty card chooses the customer');
    // add a new customer at the till
    await pg.click('#custBtn'); await pg.click('#cNew summary'); await pg.fill('#cnName', 'New Shopper'); await pg.fill('#cnPhone', '0400 000 077'); await pg.click('#cnAdd');
    await pg.waitForSelector('#mCust:not(.show)', { state: 'attached' });
    check((await pg.textContent('#custLbl')).includes('New Shopper') && (await pg.textContent('#custPts')).includes('0 points'), 'a new customer is added and chosen at the till');
    await pg.click('#clear');
    // the shared screens: the report, a member, adjusting points
    await pg.goto(R + '/retail/loyalty'); await pg.waitForLoadState('load');
    check((await pg.textContent('.rt-kpis')).includes('Points customers hold') && (await pg.textContent('.tbl')).includes('Sample Customer'), 'Loyalty points lists the members and what the points are worth');
    await shot(pg, '02-loyalty-report');
    await pg.click('.tbl a:has-text("Sample Customer")'); await pg.waitForLoadState('load');
    await pg.fill('#lpts', '100'); await Promise.all([pg.waitForNavigation(), pg.click('form[action$="/adjust"] button')]);
    check((await pg.textContent('.rt-kpis')).includes('117') && (await pg.textContent('.tbl')).includes('Changed by hand'), 'a manager adds 100 points with a reason, and it is in the history');
    check(!pg.errs.length && !pg.popups.length, `loyalty: no script errors, nothing in a new window ${pg.errs.join(' | ')}`);
    await pg.context().close();
    await layout(b, R, ['/retail/loyalty', '/retail/loyalty?q=sample', '/retail/loyalty/2', '/pos/setup'], 'loyalty');
    for (const [w, h] of SIZES) {
      const p2 = await login(b, R, w, h); await openTill(p2, R);
      await p2.click('#custBtn'); await p2.click('#cNew summary'); let o = await overflows(p2, '.modal.show .box');
      check(await side(p2) <= 0 && !o.length, `${w}x${h} Choose a customer (with Add a new customer) fits ${o.join('; ')}`);
      await p2.click('#clist [data-cust]:has-text("Sample Customer")'); await addItem(p2, 'Surf Cap'); await p2.click('#pay'); await p2.click('#mPoints');
      o = await overflows(p2, '#pPay .card'); const ms = await p2.$$eval('#methods button', bs => bs.filter(x => x.getClientRects().length).map(x => Math.round(x.getBoundingClientRect().height)));
      check(await side(p2) <= 0 && !o.length && new Set(ms).size === 1 && !p2.errs.length, `${w}x${h} the payment screen with Points fits ${o.join('; ')} ${ms}`);
      await p2.context().close();
    }
  }

  // ================================================================ 3. priced options
  if (want('options')) {
    const pg = await login(b, R); await openTill(pg, R);
    await addItem(pg, 'Surf Hoodie'); await pg.waitForSelector('#mOpt.show');
    check((await pg.textContent('#opAdd')).includes('Choose Size') && await pg.isDisabled('#opAdd'), 'tapping a product with options asks; a size must be chosen first');
    await pg.click('#opGroups [data-oc]:has-text("Large")'); await pg.click('#opGroups [data-oc]:has-text("Gift wrap")'); await pg.click('#opGroups [data-oc]:has-text("Extra shot")');
    check((await pg.textContent('#opAdd')).includes('67.50'), 'the price with the options (66.00 + 1.00 + 0.50) shows before adding');
    await shot(pg, '03-options-at-the-till');
    await pg.click('#opAdd'); await pg.waitForSelector('#mOpt:not(.show)', { state: 'attached' });
    check((await pg.textContent('#lines')).includes('Large, Extra shot, Gift wrap') && (await pg.textContent('#total')).includes('67.50'), 'the sale shows the item with what was chosen, at 67.50');
    await addItem(pg, 'Surf Hoodie'); await pg.click('#opGroups [data-oc]:has-text("Small")'); await pg.click('#opAdd');
    check((await pg.$$('#lines .cl')).length === 2 && (await pg.textContent('#total')).includes('133.50'), 'different choices are different lines (133.50 in all)');
    await pg.click('#hold'); await pg.waitForTimeout(400); await pg.click('#tnav [data-open="held"]'); await pg.click('#olist [data-open]');
    check((await pg.textContent('#lines')).includes('Large, Extra shot, Gift wrap') && (await pg.textContent('#total')).includes('133.50'), 'a held sale comes back with its options and prices');
    await pg.click('#pay'); await pg.click('#methods [data-m="cash"]'); await pg.click('#quick [data-cash]'); await pg.click('#complete'); await pg.waitForSelector('#pDone.show');
    const rc = await pg.evaluate(async u => (await fetch(u + '?view=1')).text(), (await pg.getAttribute('#viewRc', 'href')).split('?')[0].replace('/view', ''));
    check(rc.includes('Surf Hoodie (Large, Extra shot, Gift wrap)') && rc.includes('133.50'), 'the receipt names the options');
    await pg.click('#noRc');
    // the back office: groups, one group, and what sold
    await pg.goto(R + '/retail/options'); await pg.waitForLoadState('load');
    check((await pg.textContent('.og')).includes('Must choose') && (await pg.textContent('body')).includes('What sold') && (await pg.textContent('.tbl')).includes('Extra shot'), 'Product options lists the groups and what sold');
    await shot(pg, '03-options-setup');
    check(!pg.errs.length && !pg.popups.length, `options: no script errors, nothing in a new window ${pg.errs.join(' | ')}`);
    await pg.context().close();
    // a restaurant: the options print on the kitchen docket and show on a table's order
    const rq = await login(b, Q); await openTill(rq, Q);
    await rq.click('#otype [data-t="takeaway"]'); await addItem(rq, 'Flat White'); await rq.click('#opGroups [data-oc]:has-text("Regular")'); await rq.click('#opGroups [data-oc]:has-text("Oat milk")'); await rq.click('#opAdd');
    await rq.click('#kitchen'); await rq.waitForTimeout(600);
    const orders = await get(rq, Q + '/pos/orders'); const o = orders[orders.length - 1];
    const dk = await rq.evaluate(async u => (await fetch(u)).text(), Q + '/pos/docket/' + o.id + '?send=1');
    check(o.lines[0].opts === 'Regular, Oat milk' && dk.includes('Regular, Oat milk'), 'the kitchen docket shows the options');
    check(!rq.errs.length, `options (restaurant): no script errors ${rq.errs.join(' | ')}`);
    await rq.context().close();
    await layout(b, R, ['/retail/options', '/retail/options?item=1', '/retail/options/group', '/retail/options/group/1'], 'options');
    for (const [w, h] of SIZES) {
      const p2 = await login(b, R, w, h); await openTill(p2, R); await addItem(p2, 'Surf Hoodie'); await p2.waitForSelector('#mOpt.show');
      const o2 = await overflows(p2, '.modal.show .box'); const tall = await p2.$$eval('#opGroups [data-oc]', bs => Math.min(...bs.map(x => x.getBoundingClientRect().height)));
      check(await side(p2) <= 0 && !o2.length && tall >= 44 && !p2.errs.length, `${w}x${h} the options pop-up fits, with touch-sized choices (${tall}px) ${o2.join('; ')}`);
      await p2.context().close();
    }
  }

  // ================================================================ 4. laybys and charging to account
  if (want('layby')) {
    const pg = await login(b, R); await openTill(pg, R);
    const pick = async name => { await pg.click('#custBtn'); await pg.fill('#cq', name); await pg.click(`#clist [data-cust]:has-text("${name}")`); };
    await addItem(pg, 'Leg Rope'); await addItem(pg, 'Leg Rope');
    await more(pg, 'layby'); await pg.waitForTimeout(200);
    check(await pg.isVisible('#mCust.show') && !(await pg.isVisible('#mLayby.show')), 'a layby needs the customer: the till asks for them first');
    await pg.click('#clist [data-cust]:has-text("Sample Customer")');
    await more(pg, 'layby'); await pg.waitForSelector('#mLayby.show');
    check((await pg.textContent('#lbInfo')).includes('77.00') && (await pg.textContent('#lbGo')).includes('15.40'), 'the layby pop-up shows the total (77.00) and the smallest deposit (20% = 15.40)');
    await pg.fill('#lbDep', '20'); await shot(pg, '04-layby-at-the-till');
    await pg.click('#lbGo'); await pg.waitForSelector('#mLaybyDone.show');
    check((await pg.textContent('#ldInfo')).includes('LB00001') && (await pg.textContent('#ldInfo')).includes('57.00 left') && (await pg.$$('#lines .cl')).length === 0, 'the layby is saved (57.00 left) and the till is ready for the next sale');
    await pg.click('#mLaybyDone button[data-close]');
    // the Laybys screen: a payment, then pay the rest and hand over
    await more(pg, 'laybys'); await pg.waitForLoadState('load');
    check((await pg.textContent('.tbl')).includes('LB00001') && (await pg.textContent('.rt-kpis')).includes('20.00'), 'Laybys lists it, with 20.00 of deposits held');
    await pg.click('.tbl a:has-text("LB00001")'); await pg.waitForLoadState('load');
    await pg.fill('#pa', '17'); await Promise.all([pg.waitForNavigation(), pg.click('form[action$="/pay"] button')]);
    check((await pg.textContent('.rt-kpis')).includes('40.00') && (await pg.textContent('.rt-kpis')).includes('37.00'), 'a payment of 17.00 leaves 40.00 to pay');
    await shot(pg, '04-layby-detail');
    await pg.fill('#ct', '50'); await Promise.all([pg.waitForNavigation(), pg.click('form[action$="/complete"] button')]);
    check((await pg.textContent('.flash, .content')).includes('handed over') && (await pg.textContent('h1')).includes('Completed'), 'paying the rest completes the layby and makes the sale');
    // a second layby, cancelled with the money back
    await openTill(pg, R); await addItem(pg, 'Board Wax'); await addItem(pg, 'Board Wax'); await pick('Sample Customer'); await more(pg, 'layby'); await pg.waitForSelector('#mLayby.show');
    await pg.click('#lbGo'); await pg.waitForSelector('#mLaybyDone.show'); await pg.click('#mLaybyDone button[data-close]');
    await pg.goto(R + '/retail/laybys'); await pg.click('.tbl a:has-text("LB00002")'); await pg.waitForLoadState('load');
    await Promise.all([pg.waitForNavigation(), pg.click('form[action$="/cancel"] button')]);
    check((await pg.textContent('h1')).includes('Cancelled') && (await pg.textContent('.content')).includes('Pay back'), 'cancelling pays the deposit back');
    // charge to account: only for an account customer
    await openTill(pg, R); await addItem(pg, 'Leg Rope'); await pg.click('#pay');
    check(!(await pg.isVisible('#mAccount')), 'no On account button for a walk-in customer'); await pg.click('[data-back]');
    await pick('Example Builders'); await pg.click('#pay');
    check(await pg.isVisible('#mAccount'), 'On account shows for an account customer'); await pg.click('#mAccount');
    check((await pg.textContent('#acUse')).includes('38.50') && (await pg.textContent('#acInfo')).includes('30 days'), 'the till shows what they owe, their terms and the amount to charge');
    await shot(pg, '04-charge-to-account');
    await pg.click('#acUse'); await pg.waitForSelector('#pDone.show');
    check((await pg.textContent('#give')).includes('Paid by on account') || (await pg.textContent('#give')).includes('account'), 'the sale completes with nothing paid now');
    await pg.click('#noRc');
    await pg.goto(R + '/retail/accounts'); await pg.waitForLoadState('load');
    check((await pg.textContent('.tbl')).includes('Example Builders') && (await pg.textContent('.rt-kpis')).includes('38.50'), 'Account customers shows what they owe (38.50)');
    await shot(pg, '04-account-customers');
    await pg.click('[data-paytoggle]'); await pg.fill('tr:not([hidden]) input[name=amount]', '20');
    await Promise.all([pg.waitForNavigation(), pg.click('form[action$="/pay"] button')]);
    check((await pg.textContent('.content')).includes('Payment taken') && (await pg.textContent('.rt-kpis')).includes('18.50'), 'the customer pays 20.00 off their account at the till (18.50 still owed)');
    check(!pg.errs.length && !pg.popups.length, `laybys: no script errors, nothing in a new window ${pg.errs.join(' | ')}`);
    await pg.context().close();
    await layout(b, R, ['/retail/laybys', '/retail/laybys?show=completed', '/retail/laybys/1', '/retail/laybys/2', '/retail/accounts', '/retail/accounts?q=sample'], 'laybys');
    for (const [w, h] of SIZES) {
      const p2 = await login(b, R, w, h); await openTill(p2, R); await addItem(p2, 'Leg Rope');
      await p2.click('#custBtn'); await p2.click('#clist [data-cust]:has-text("Example Builders")'); await more(p2, 'layby'); await p2.waitForSelector('#mLayby.show');
      let o = await overflows(p2, '.modal.show .box'); check(await side(p2) <= 0 && !o.length, `${w}x${h} Put on layby fits ${o.join('; ')}`);
      await p2.click('#mLayby .x'); await p2.click('#pay'); await p2.click('#mAccount'); o = await overflows(p2, '#pPay .card');
      check(await side(p2) <= 0 && !o.length && !p2.errs.length, `${w}x${h} the payment screen with On account fits ${o.join('; ')}`);
      await p2.context().close();
    }
  }

  // ================================================================ 5. exchanges in one step
  if (want('exchange')) {
    const pg = await login(b, R); await openTill(pg, R);
    const cash = async () => { await pg.click('#pay'); await pg.click('#methods [data-m="cash"]'); await pg.click('#quick [data-cash]'); await pg.click('#complete'); await pg.waitForSelector('#pDone.show'); };
    const confirmReturn = async () => { await pg.waitForSelector('#mApprove.show'); await pg.click('#apReasons button'); await pg.click('#apGo'); };
    await addItem(pg, 'Leg Rope'); await addItem(pg, 'Surf Cap'); await cash(); await pg.click('#noRc');      // 38.50 + 22.00
    const stockOf = async name => (await pg.textContent(`#grid .pt:has-text("${name}") .bd`)).trim();
    const capBefore = await stockOf('Surf Cap');
    // bring the cap back, take two waxes instead (11.00): 11.00 comes back to the customer
    await more(pg, 'exchange'); await pg.waitForSelector('#exSales [data-exsale]');
    await shot(pg, '05-exchange-find-receipt');
    await pg.click('#exSales [data-exsale]'); await pg.waitForSelector('#exPick:not([hidden])');
    await pg.click('#exLines .mvl:has-text("Surf Cap") [data-exq$="|1"]');
    check((await pg.textContent('#exAdd')).includes('22.00'), 'the exchange pop-up lists the receipt\'s items and what is coming back (22.00)');
    await pg.click('#exAdd'); await pg.waitForSelector('#mExch:not(.show)', { state: 'attached' });
    check((await pg.textContent('#lines')).includes('Return: Surf Cap') && (await pg.textContent('#pay')).includes('Refund') && (await pg.textContent('#total')).includes('22.00'), 'the returned item is on the sale with a minus; so far it is a refund of 22.00');
    await addItem(pg, 'Board Wax'); await addItem(pg, 'Board Wax');
    check((await pg.textContent('#pay')).includes('Refund') && (await pg.textContent('#pay')).includes('11.00'), 'with two waxes (11.00) the customer gets 11.00 back');
    await shot(pg, '05-exchange-on-the-sale');
    await pg.click('#pay'); await pg.waitForSelector('#mExBack.show');
    check((await pg.textContent('#xbInfo')).includes('11.00') && await pg.isVisible('#xbMethod'), 'the till asks how the 11.00 goes back');
    await pg.click('#xbGo'); await confirmReturn(); await pg.waitForSelector('#pDone.show');
    check((await pg.textContent('#giveCo')).includes('Give back in cash') && (await pg.textContent('#giveCo')).includes('11.00') && (await pg.textContent('#doneCard')).includes('Returned'), 'Sale complete says to give 11.00 back in cash, and what was returned');
    await pg.click('#noRc');
    check((await stockOf('Surf Cap')) !== capBefore, `the cap is back in stock (${capBefore} -> ${await stockOf('Surf Cap')})`);
    // bring the leg rope back and take a hoodie (66.00): the customer pays the 27.50 difference
    await more(pg, 'exchange'); await pg.fill('#exQ', 'INV'); await pg.click('#exGo'); await pg.waitForTimeout(300);
    await pg.click('#exSales [data-exsale]:last-of-type').catch(() => {}); await pg.waitForSelector('#exPick:not([hidden])');
    const hasRope = await pg.$('#exLines .mvl:has-text("Leg Rope")');
    if (!hasRope) { await pg.click('#exBack'); const all = await pg.$$('#exSales [data-exsale]'); for (const s of all) { await s.click(); await pg.waitForTimeout(200); if (await pg.$('#exLines .mvl:has-text("Leg Rope")')) break; await pg.click('#exBack'); } }
    await pg.click('#exLines .mvl:has-text("Leg Rope") [data-exq$="|1"]'); await pg.click('#exAdd');
    await addItem(pg, 'Surf Hoodie'); await pg.click('#opGroups [data-oc]:has-text("Small")'); await pg.click('#opAdd');
    check((await pg.textContent('#pay')).includes('Pay') && (await pg.textContent('#pay')).includes('27.50'), 'a dearer item: the customer pays the 27.50 difference');
    await pg.click('#pay'); await pg.click('#methods [data-m="cash"]'); await pg.click('#quick [data-cash]'); await pg.click('#complete'); await confirmReturn(); await pg.waitForSelector('#pDone.show');
    check((await pg.textContent('#give')).includes('Exchange done') && (await pg.textContent('#doneCard')).includes('Returned items'), 'the exchange completes as one sale');
    const rc = await pg.evaluate(async u => (await fetch(u + '?view=1')).text(), (await pg.getAttribute('#viewRc', 'href')).split('?')[0].replace('/view', ''));
    check(rc.includes('Returned (') && rc.includes('Leg Rope') && rc.includes('Surf Hoodie'), 'the receipt shows what came back and what was bought');
    await pg.click('#noRc');
    check(!pg.errs.length && !pg.popups.length, `exchanges: no script errors, nothing in a new window ${pg.errs.join(' | ')}`);
    await pg.context().close();
    for (const [w, h] of SIZES) {
      const p2 = await login(b, R, w, h); await openTill(p2, R); await more(p2, 'exchange'); await p2.waitForSelector('#exSales [data-exsale]');
      let o = await overflows(p2, '.modal.show .box'); check(await side(p2) <= 0 && !o.length, `${w}x${h} Exchange or return (find the receipt) fits ${o.join('; ')}`);
      await p2.click('#exSales [data-exsale]'); await p2.waitForSelector('#exPick:not([hidden])'); o = await overflows(p2, '.modal.show .box');
      check(await side(p2) <= 0 && !o.length && !p2.errs.length, `${w}x${h} Exchange or return (choose the items) fits ${o.join('; ')}`);
      await p2.context().close();
    }
  }

  // ================================================================ 6. barcode and shelf labels
  if (want('labels')) {
    const pg = await login(b, R); await pg.goto(R + '/retail/labels'); await pg.waitForLoadState('load');
    check((await pg.textContent('.content')).includes('have no barcode') && await pg.isDisabled('#lprint'), 'Print labels says which products have no barcode; nothing to print yet');
    await Promise.all([pg.waitForNavigation(), pg.click('form[action$="/barcodes"] button')]);
    check((await pg.textContent('.content')).includes('now have a barcode') && !(await pg.textContent('.content')).includes('have no barcode'), 'Make barcodes gives every product a barcode');
    const codes = await pg.$$eval('.tbl td.rt-code', tds => tds.map(t => t.textContent.trim()));
    check(codes.length >= 4 && codes.every(c => /^20\d{11}$/.test(c)), `the new barcodes are 13-number in-store codes (${codes[0]})`);
    await pg.click('[data-lfill="1"]'); await pg.fill('.lbq >> nth=0', '6');
    check((await pg.textContent('#lcount')).includes('9 labels for 4 products'), 'the count of labels follows what is typed');
    await pg.click('#lprev'); await pg.waitForSelector('#lprevCard:not([hidden])');
    const fr = pg.frameLocator('#lframe'); await fr.locator('.lb').first().waitFor();
    const n = await fr.locator('.lb').count(), svgs = await fr.locator('.lb svg').count();
    check(n === 9 && svgs === 9, `the preview shows 9 labels, each with a barcode (${n}, ${svgs})`);
    // every label keeps its content inside its own box, and the sheet's columns are the label paper's width
    const fits = await pg.frames().find(f => f.url().includes('/labels/sheet')).evaluate(() => [...document.querySelectorAll('.lb')].every(l => { const b = l.getBoundingClientRect(); return l.scrollHeight <= l.clientHeight + 1 && [...l.children].every(c => { const r = c.getBoundingClientRect(); return r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.bottom <= b.bottom + 0.5; }); }));
    check(fits, 'name, price and barcode fit inside each label (A4, 24 to a sheet)');
    await shot(pg, '06-labels-choose'); await pg.locator('#lprevCard').scrollIntoViewIfNeeded(); await pg.waitForTimeout(300); await shot(pg, '06-labels-preview');
    for (const size of ['a4-65', 'a4-21', 'a4-14', 'letter-30', 'letter-10', 'roll-58', 'roll-80']) {
      await pg.selectOption('#lsize', size); await pg.click('#lprev'); await pg.waitForTimeout(350);
      const f = pg.frames().find(x => x.url().includes('size=' + size)); await f.waitForSelector('.lb');
      const ok = await f.evaluate(() => [...document.querySelectorAll('.lb')].every(l => l.scrollHeight <= l.clientHeight + 1 && l.scrollWidth <= l.clientWidth + 1 && [...l.querySelectorAll('svg')].every(s => s.getBoundingClientRect().width > 60)));
      check(ok, `${size}: every label's content fits its label`);
    }
    await pg.selectOption('#lsize', 'a4-24');
    await pg.evaluate(() => { window.__printed = 0; }); await pg.click('#lprint'); await pg.waitForTimeout(1200);
    check(await pg.evaluate(() => window.__printed) >= 1 && !pg.popups.length, 'Print the labels prints inside the app (no new window)');
    // the till scans a made barcode
    await openTill(pg, R); await pg.evaluate(c => { for (const ch of c) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true })); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }, codes[1]);
    await pg.waitForTimeout(300);
    check((await pg.$$('#lines .cl')).length === 1, 'scanning a made barcode at the till adds the product');
    check(!pg.errs.length && !pg.popups.length, `labels: no script errors, nothing in a new window ${pg.errs.join(' | ')}`);
    await pg.context().close();
    await layout(b, R, ['/retail/labels', '/retail/labels?q=zzzz', '/retail/labels?cat=Accessories'], 'labels');
  }

  // ================================================================ 7. buy X get Y and bundles
  if (want('deals')) {
    const pg = await login(b, R);
    await pg.goto(R + '/pos/promotions?new=1'); await pg.waitForLoadState('load');
    await pg.fill('#pname', 'Wax 3 for 2'); await pg.check('input[name=kind][value=bxgy]');
    check(await pg.isVisible('input[name=buy_qty]') && !(await pg.isVisible('#pvalue')) && !(await pg.isVisible('#pbprice')), 'choosing Buy X get Y shows its own boxes (and hides the others)');
    await pg.check('input[name=scope][value=item]'); await pg.selectOption('#pitem', { label: 'Board Wax (WAX)' });
    await shot(pg, '07-buy-x-get-y-form');
    await Promise.all([pg.waitForNavigation(), pg.click('#form button.pri')]);
    check((await pg.textContent('.pm-list')).includes('Buy 2 get 1 free'), 'the promotion is listed as “Buy 2 get 1 free”');
    await pg.goto(R + '/pos/promotions?new=1'); await pg.fill('#pname', 'Surf starter'); await pg.check('input[name=kind][value=bundle]');
    await pg.selectOption('select[name=bundle_item] >> nth=0', { label: 'Surf Cap (CAP)' }); await pg.selectOption('select[name=bundle_item] >> nth=1', { label: 'Leg Rope (LEASH)' });
    await pg.fill('#pbprice', '50'); await Promise.all([pg.waitForNavigation(), pg.click('#form button.pri')]);
    check((await pg.textContent('.pm-list')).includes('Bundle for $50.00') && (await pg.textContent('.pm-list')).includes('Surf Cap'), 'the bundle is listed with its price and products');
    await shot(pg, '07-deals-list');
    // at the till: 3 waxes = pay for 2; cap + leg rope = 50.00
    await openTill(pg, R);
    for (let i = 0; i < 3; i++) await addItem(pg, 'Board Wax');
    await pg.waitForFunction(() => document.querySelector('#total').textContent.includes('11.00'), null, { timeout: 5000 }).catch(() => {});
    check((await pg.textContent('#total')).includes('11.00') && (await pg.textContent('#lines')).includes('Wax 3 for 2'), 'three waxes come to 11.00: the third is free, and the sale says why');
    await addItem(pg, 'Surf Cap'); await addItem(pg, 'Leg Rope');
    await pg.waitForFunction(() => document.querySelector('#total').textContent.includes('61.00'), null, { timeout: 5000 }).catch(() => {});
    check((await pg.textContent('#total')).includes('61.00') && (await pg.textContent('#savedAmt')).includes('16.00'), 'with the cap and leg rope bundle (50.00) the sale is 61.00; you save 16.00');
    await shot(pg, '07-deals-at-the-till');
    await pg.click('#pay'); await pg.waitForSelector('#pPay.show');
    check((await pg.textContent('#due')).includes('61.00'), 'the payment screen asks for 61.00');
    await pg.click('#methods [data-m="cash"]'); await pg.click('#quick [data-cash]'); await pg.click('#complete'); await pg.waitForSelector('#pDone.show');
    const rc = await pg.evaluate(async u => (await fetch(u + '?view=1')).text(), (await pg.getAttribute('#viewRc', 'href')).split('?')[0].replace('/view', ''));
    check(rc.includes('Wax 3 for 2') && rc.includes('Surf starter') && rc.includes('61.00'), 'the receipt shows both deals and the 61.00 total');
    await pg.click('#noRc');
    check(!pg.errs.length && !pg.popups.length, `deals: no script errors, nothing in a new window ${pg.errs.join(' | ')}`);
    await pg.context().close();
    await layout(b, R, ['/pos/promotions', '/pos/promotions?new=1', '/pos/promotions?edit=1', '/pos/promotions?edit=2'], 'deals');
  }

  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
})();
