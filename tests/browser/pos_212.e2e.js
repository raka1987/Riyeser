// Riyeser POS 2.12 in a real browser: the extras built in the shared retail layer.
//   1. gift cards and store credit: sell one, pay with it (part, with cash), check a balance, refund to store credit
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
    await addItem(pg, 'Surf Hoodie'); await pg.click('#pay'); await pg.click('#methods [data-m="gift"]');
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
      o = await overflows(p2, '#pPay .card'); const ms = await p2.$$eval('#methods button', bs => bs.map(x => Math.round(x.getBoundingClientRect().height)));
      check(await side(p2) <= 0 && !o.length && new Set(ms).size === 1 && !p2.errs.length, `${w}x${h} the payment screen with Gift card fits, its buttons the same height ${o.join('; ')} ${ms}`);
      await p2.context().close();
    }
  }

  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
})();
