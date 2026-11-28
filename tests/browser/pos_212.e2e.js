// Riyeser POS 2.12 in a real browser: the extras built in the shared retail layer.
//   1. gift cards and store credit: sell one, pay with it (part, with cash), check a balance, refund to store credit
//   2. loyalty: find the customer by phone or loyalty card, earn points, pay with points, adjust, the report
//   3. priced options: chosen at the till (a size that must be chosen, extras), on the receipt and the kitchen docket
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
    await layout(b, R, ['/retail/gift-cards', '/retail/gift-cards?show=all', '/retail/gift-cards/1', '/pos/setup', '/sale/pay?contact=2'], 'gift cards');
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

  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
})();
