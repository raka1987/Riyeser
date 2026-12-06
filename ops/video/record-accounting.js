// Records the Accounting demo video for the website (website/assets/videos/accounting.mp4 and its .webp poster), shown on
// both the Accounting Basics and Accounting Plus pages: the Plus-only screens say "In Accounting Plus" in their caption.
//   node ops/video/record-accounting.js <out-dir>   (Accounting Plus from main, in demo mode, on ACCOUNTING_URL; default http://127.0.0.1:5001)
// Run the program with RIYESER_APP_EDITION=plus and TZ=Australia/Sydney. See demo-lib.js for how to run it and encode the video.
const { recorder } = require('./demo-lib');

const URL = (process.env.ACCOUNTING_URL || 'http://127.0.0.1:5001').replace(/\/$/, '');

(async () => {
  const r = await recorder(process.argv[2]);
  const { pg, cap, click, point, go, scene, wait } = r;
  await go(URL + '/'); await pg.waitForSelector('text=Today'); await wait(600);
  r.startHere();

  await scene('today', async () => {
    await cap('Riyeser Accounting: your day at a glance.'); await wait(2200);
    await point(pg.locator('text=/Customers owe you/i').first()); await wait(1600);
    await cap('Who owes you, bills due and follow-ups, all on the Today screen.');
    await point(pg.locator('text=/Unpaid invoices/i').first()); await wait(2200);
  });
  await scene('invoice', async () => {
    await cap('Make an invoice: pick the customer and the items. GST is worked out for you.');
    await click(pg.locator('a, button', { hasText: /^\+ Invoice$/ }).first()); await pg.waitForSelector('#contact_id'); await wait(900);
    await point(pg.locator('#contact_id')); await pg.selectOption('#contact_id', { label: 'Bayside Cafe Group' }); await wait(900);
    const item = pg.locator('select[name=line_item]').first();
    await point(item);
    const opt = await item.locator('option').evaluateAll((os) => (os.find((o) => /TAP/.test(o.textContent)) || os[1]).value);
    await item.selectOption(opt); await item.dispatchEvent('change'); await wait(900);
    const qty = pg.locator('input[name=line_qty]').first(); await click(qty); await qty.fill(''); await qty.type('2', { delay: 120 }); await qty.dispatchEvent('input'); await qty.dispatchEvent('change'); await wait(1200);
    await point(pg.locator('text=/^Total$/').first()); await wait(2200);
    await click(pg.locator('#doc-form button:visible', { hasText: /^Save$/ }).first()); await pg.waitForLoadState('networkidle').catch(() => {}); await wait(1200);
    await cap('Saved and posted to your books. Print it, save a PDF or email it.'); await wait(3000);
  });
  await scene('reports', async () => {
    await cap('Profit & Loss, GST and who owes you: reports in a click.');
    await go(URL + '/reports/pnl'); await wait(2600);
    await pg.mouse.wheel(0, 400); await wait(2000);
  });
  await scene('reconcile', async () => {
    await cap('In Accounting Plus: import your bank statement and reconcile your accounts.');
    await go(URL + '/banking/reconcile'); await wait(3600);
  });
  await scene('bas', async () => {
    await cap('In Accounting Plus: the BAS / GST summary, and lock a period once it\'s lodged.');
    await go(URL + '/reports/gst'); await wait(3600);
  });
  await scene('end', async () => {
    await cap('On your Windows PC, working offline. Free for 90 days, no card.');
    await go(URL + '/'); await wait(3000);
  });
  await r.done();
})().catch((e) => { console.error('FAILED ' + e.stack); process.exit(1); });
