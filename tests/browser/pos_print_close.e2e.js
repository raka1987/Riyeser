// Riyeser POS 2.11.2 in a real browser, the owner's report "closing the receipt print screen closes the whole
// application". The app window (riyeser/desktop.py) is stood in for by a fake window.pywebview.api that records what
// the page tells it; window.print() is faked: it fires beforeprint, stays "open" until the test presses Cancel, then
// fires afterprint (a real print box is never shown).
//   1. receipt after a sale: the app window hears "print box open" then "closed"; after Cancel the till still works
//   2. kitchen docket / X-read / Print it again: the same
//   3. the print pages' own Close button never closes the window (back / in-app viewer instead)
//   4. the app window's X on the till: "Close Riyeser POS? The current sale is kept." [Close] [Keep working] only with
//      a sale on the till or the till open; Close keeps the sale and it is back on the till next time
//   python tests/browser/serve_pos_gaps.py 8341 retail &
//   python tests/browser/serve_pos_gaps.py 8342 restaurant &       (kitchen dockets)
//   node tests/browser/pos_print_close.e2e.js        (BASE=http://127.0.0.1:8341 RESTAURANT=http://127.0.0.1:8342)
const { chromium } = require('playwright');
const B = process.env.BASE || 'http://127.0.0.1:8341', Q = process.env.RESTAURANT || 'http://127.0.0.1:8342';
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };
const ours = u => /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u);

async function login(b, base = B) {
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.route(u => !ours(u.toString()) && /^https?:/.test(u.toString()), r => r.abort());
  await ctx.addInitScript(() => {
    const T = window.top;
    if (window === T) {
      window.__calls = [];
      window.pywebview = { api: {
        printing: on => { T.__calls.push('printing:' + on); return Promise.resolve(true); },
        close_app: () => { T.__calls.push('close_app'); return Promise.resolve(true); },
        keep_working: () => { T.__calls.push('keep_working'); return Promise.resolve(true); } } };
      window.__cancelPrint = () => { const w = T.__printOpen; T.__printOpen = null; if (w) w.dispatchEvent(new Event('afterprint')); return !!w; };
    }
    const me = window;
    window.print = function () { me.dispatchEvent(new Event('beforeprint')); T.__printed = (T.__printed || 0) + 1; T.__printOpen = me; };
    window.close = function () { T.__windowClose = (T.__windowClose || 0) + 1; };   // must never be called
  });
  const pg = await ctx.newPage(); pg.errs = [];
  pg.on('pageerror', e => pg.errs.push(e.message)); pg.on('dialog', d => d.accept());
  await pg.goto(base + '/login?admin=1'); await pg.fill('input[name=username]', 'admin'); await pg.fill('input[name=password]', 'admin');
  await Promise.all([pg.waitForNavigation(), pg.press('input[name=password]', 'Enter')]);
  return pg;
}
const calls = pg => pg.evaluate(() => window.__calls.slice());
const reset = pg => pg.evaluate(() => { window.__calls.length = 0; window.__printed = 0; window.__windowClose = 0; });
const waitPrint = pg => pg.waitForFunction(() => !!window.__printOpen, null, { timeout: 5000 }).then(() => true, () => false);
async function tillWorks(pg, what) {
  const n0 = await pg.$$eval('#lines .cl', e => e.length);
  await pg.click('#grid .pt >> text=Board Wax'); await pg.waitForTimeout(150);
  const n1 = await pg.$$eval('#lines .cl', e => e.length);
  check(!pg.isClosed() && pg.url().startsWith(B + '/pos/') && n1 >= 1 && n1 >= n0 && !(await pg.isDisabled('#pay')) && !pg.errs.length,
    what + ': the till is still there and takes the next sale ' + pg.errs.join(' | '));
}

(async () => {
  const b = await chromium.launch();
  const pg = await login(b);

  // ================= 1. receipt after a sale, print box cancelled
  await pg.goto(B + '/pos/'); await pg.evaluate(() => sessionStorage.clear()); await pg.reload(); await pg.waitForTimeout(300);
  await reset(pg);
  await pg.click('#grid .pt >> text=Surf Cap'); await pg.click('#pay'); await pg.click('#methods [data-m="cash"]');
  await pg.click('#quick [data-cash]'); await pg.click('#complete'); await pg.waitForTimeout(600);
  check(await pg.isVisible('#pDone.show'), 'a cash sale completes');
  await pg.click('#printRc');
  check(await waitPrint(pg), 'Print receipt opens the print box (from a hidden frame in the till window)');
  check((await calls(pg)).includes('printing:true'), 'the app window is told the print box is showing (its X then closes the print box only)');
  check(await pg.evaluate(() => window.__cancelPrint()), 'Cancel in the print box');
  await pg.waitForTimeout(150);
  check((await calls(pg)).join() === 'printing:true,printing:false', 'the app window is told the print box has gone: ' + (await calls(pg)).join());
  check(await pg.evaluate(() => !window.__windowClose), 'nothing tried to close the window');
  await tillWorks(pg, 'after cancelling the receipt print');

  // ================= 2. other prints from the till and the back office
  await reset(pg);
  await pg.goto(B + '/pos/receipt/1/view'); await pg.waitForTimeout(300); await reset(pg);
  await pg.click('#rvPrint');
  check(await waitPrint(pg) && (await calls(pg)).includes('printing:true'), 'Print it again: the app window hears the print box is showing');
  await pg.evaluate(() => window.__cancelPrint()); await pg.waitForTimeout(150);
  check((await calls(pg)).slice(-1)[0] === 'printing:false' && pg.url().includes('/pos/receipt/1/view') && !(await pg.evaluate(() => window.__windowClose)),
    'Print it again, Cancel: still on the receipt screen, nothing closed');
  await pg.goto(B + '/pos/close'); await pg.waitForTimeout(300); await reset(pg);
  const xr = pg.locator('a[data-print]').first();
  if (await xr.count()) {
    await xr.click();
    check(await waitPrint(pg) && (await calls(pg)).includes('printing:true'), 'Close till > X-read: the app window hears the print box is showing');
    await pg.evaluate(() => window.__cancelPrint()); await pg.waitForTimeout(150);
    check(pg.url().includes('/pos/close') && (await calls(pg)).slice(-1)[0] === 'printing:false', 'X-read, Cancel: still on Close till');
  } else check(false, 'Close till has an X-read print link');
  // the in-app viewer's Print
  await reset(pg);
  await pg.evaluate(() => RiyeserInApp.view('/pos/receipt/1', 'Receipt')); await pg.waitForTimeout(600);
  await pg.evaluate(() => { window.__calls.length = 0; window.__printOpen = null; });
  await pg.click('#inappViewer [data-iv=print]');
  check(await waitPrint(pg) && (await calls(pg)).includes('printing:true'), 'the in-app viewer\'s Print: the app window hears the print box is showing');
  await pg.evaluate(() => window.__cancelPrint());

  // ================= 3. the print pages' Close button
  // inside the in-app viewer: closes the viewer
  check(await pg.isVisible('#inappViewer'), 'the receipt is in the in-app viewer');
  await pg.frameLocator('#inappViewer iframe').locator('button:has-text("Close")').click(); await pg.waitForTimeout(200);
  check(!(await pg.isVisible('#inappViewer')) && !(await pg.evaluate(() => window.__windowClose)) && !pg.isClosed(), 'the receipt\'s Close in the viewer closes the viewer, not the window');
  // on its own in the window: goes back, never window.close()
  await pg.goto(B + '/pos/sales'); await Promise.all([pg.waitForNavigation(), pg.evaluate(() => { location.href = '/pos/receipt/1'; })]); await pg.waitForTimeout(500);   // as a link would
  await pg.evaluate(() => window.__cancelPrint());
  await Promise.all([pg.waitForNavigation({ timeout: 5000 }).catch(() => null), pg.click('button:has-text("Close")')]);
  check(!pg.isClosed() && pg.url().includes('/pos/sales') && !(await pg.evaluate(() => window.__windowClose)), 'a receipt shown on its own: Close goes back to where it came from: ' + pg.url().replace(B, ''));
  // the first page in the window (no history): goes to the till
  const p2 = await pg.context().newPage(); p2.errs = []; p2.on('pageerror', e => p2.errs.push(e.message));
  await p2.goto(B + '/pos/receipt/1'); await p2.waitForTimeout(500); await p2.evaluate(() => window.__cancelPrint());
  await Promise.all([p2.waitForNavigation({ timeout: 5000 }).catch(() => null), p2.click('button:has-text("Close")')]);
  check(!p2.isClosed() && new URL(p2.url()).pathname === '/pos/' && !(await p2.evaluate(() => window.__windowClose)), 'a receipt that is the window\'s first page: Close goes to the till, the window stays');
  await p2.close();

  // kitchen docket (a restaurant, no docket printer): Send to kitchen prints it from the till window
  const q = await login(b, Q);
  await q.goto(Q + '/pos/'); await q.evaluate(() => sessionStorage.clear()); await q.reload(); await q.waitForTimeout(300);
  await q.click('#otype [data-t="takeaway"]'); await q.click('#grid .pt >> text=Flat White'); await reset(q);
  await q.click('#kitchen');
  check(await waitPrint(q) && (await calls(q)).includes('printing:true'), 'Send to kitchen: the docket\'s print box, and the app window hears it');
  await q.evaluate(() => window.__cancelPrint()); await q.waitForTimeout(200);
  check((await calls(q)).slice(-1)[0] === 'printing:false' && !(await q.evaluate(() => window.__windowClose)) && q.url().startsWith(Q + '/pos/') && !q.errs.length,
    'kitchen docket, Cancel: still on the till, nothing closed ' + q.errs.join(' | '));
  await q.context().close();

  // ================= 4. the app window's X on the till
  await pg.goto(B + '/pos/'); await pg.evaluate(() => sessionStorage.clear()); await pg.reload(); await pg.waitForTimeout(300); await reset(pg);
  // the till is open (the seed opened it) but nothing on it: it asks, plainly
  let a = await pg.evaluate(() => RiyeserInApp.askClose());
  check(a === 'asked' && (await pg.textContent('#askClose .ac-t')) === 'Close Riyeser POS? The till stays open.', 'the till open, no sale: it asks once ("The till stays open.")');
  await pg.click('#askClose [data-ac=keep]');
  check(!(await pg.isVisible('#askClose')) && (await calls(pg)).join() === 'keep_working', 'Keep working: the question goes, the program stays');
  await pg.click('#grid .pt >> text=Surf Hoodie'); await pg.click('#grid .pt >> text=Board Wax'); await pg.waitForTimeout(200);
  a = await pg.evaluate(() => RiyeserInApp.askClose());
  check(a === 'asked' && (await pg.textContent('#askClose .ac-t')) === 'Close Riyeser POS? The current sale is kept.', 'a sale on the till: "Close Riyeser POS? The current sale is kept."');
  check(await pg.locator('#askClose button').allTextContents().then(t => t.join('|')) === 'Keep working|Close', 'two buttons: Keep working and Close');
  check(await pg.evaluate(() => RiyeserInApp.askClose()) === 'close', 'the X again while it asks: close (no second question)');
  await pg.click('#askClose [data-ac=close]'); await pg.waitForTimeout(400);
  check((await calls(pg)).includes('close_app'), 'Close: the program is told to close');
  // the next time the program starts (a new session: nothing in this window's storage), the sale is back
  await pg.evaluate(() => sessionStorage.clear()); await pg.goto(B + '/pos/'); await pg.waitForTimeout(400);
  const back = await pg.textContent('#lines');
  check(back.includes('Surf Hoodie') && back.includes('Board Wax'), 'the sale kept when Riyeser POS closed is back on the till');
  await pg.evaluate(() => sessionStorage.clear()); await pg.goto(B + '/pos/'); await pg.waitForTimeout(300);
  check(!(await pg.textContent('#lines')).includes('Surf Hoodie'), 'it comes back once');
  // not on the till screen: no question
  await pg.goto(B + '/pos/sales'); await pg.waitForTimeout(200);
  check(await pg.evaluate(() => RiyeserInApp.askClose()) === 'close' && !(await pg.isVisible('#askClose')), 'away from the till: the X closes without a question');
  check(!pg.errs.length, 'no script errors ' + pg.errs.join(' | '));

  await b.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
