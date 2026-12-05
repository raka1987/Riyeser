// Records the POS demo video for the website (website/assets/videos/pos.mp4 and its .webp poster).
//   node ops/video/record-pos.js <out-dir>     (Riyeser POS from main, in demo mode, on POS_URL; default http://127.0.0.1:5002)
// Start from a fresh demo folder so the till is closed, with TZ=Australia/Sydney so the times match the business. See demo-lib.js for how to run the program and encode the video.
const { recorder } = require('./demo-lib');

const URL = (process.env.POS_URL || 'http://127.0.0.1:5002').replace(/\/$/, '');

(async () => {
  const r = await recorder(process.argv[2]);
  const { pg, cap, click, point, go, scene, wait } = r;
  await go(URL + '/pos/'); await pg.waitForSelector('#openGo'); await wait(600);
  r.startHere();

  await scene('open-till', async () => {
    await cap('Riyeser POS: open the till with your float, and start selling.'); await wait(2200);
    await click(pg.locator('button', { hasText: /^\$200$/ }).first()); await wait(900);
    await click(pg.locator('#openGo')); await pg.waitForSelector('#pay'); await wait(1200);
  });
  await scene('sell', async () => {
    await cap('Tap to add items. Categories keep the screen tidy.'); await wait(600);
    await click(pg.locator('.cat', { hasText: /^Coffee$/ })); await wait(700);
    await click(pg.locator('.pt', { hasText: 'Flat White' })); await wait(500);
    await click(pg.locator('.pt', { hasText: 'Flat White' })); await wait(500);
    await click(pg.locator('.pt', { hasText: 'Latte' })); await wait(700);
    await click(pg.locator('.cat', { hasText: /^Food$/ })); await wait(700);
    await click(pg.locator('.pt', { hasText: 'Smashed Avo' })); await wait(700);
    await click(pg.locator('.cat', { hasText: /^Desserts$/ })); await wait(700);
    await click(pg.locator('.pt', { hasText: 'Carrot Cake' })); await wait(800);
    await cap('The total includes GST, worked out for you.'); await point(pg.locator('#pay')); await wait(2600);
  });
  await scene('pay-cash', async () => {
    await cap('Take cash, card on your own EFTPOS machine, or store credit.');
    await click(pg.locator('#pay')); await wait(1400);
    await click(pg.locator('button', { hasText: /^Cash$/ }).first()); await wait(1000);
    await click(pg.locator('button', { hasText: /^\$50$/ }).first()); await wait(1800);
    await cap('Riyeser shows the change to give.'); await wait(2200);
    await click(pg.locator('#complete')); await wait(3500);
  });
  await scene('sales', async () => {
    await cap('See today\'s sales, GST collected and best sellers at a glance.');
    await click(pg.locator('a', { hasText: /^Sales$/ }).first()); await pg.waitForLoadState('networkidle').catch(() => {}); await wait(3800);
  });
  await scene('close-till', async () => {
    await cap('At the end of the day, count the drawer and close the till.');
    await click(pg.locator('#closeLink')); await pg.waitForLoadState('networkidle').catch(() => {}); await wait(1500);
    // $237.50 in the drawer: the $200 float and the $37.50 cash sale (cents: 2 × $100, $20, $10, $5, $2, 50c)
    for (const [d, times] of [[10000, 2], [2000, 1], [1000, 1], [500, 1], [200, 1], [50, 1]]) {
      const plus = pg.locator(`input[data-v="${d}"]`).locator('xpath=following-sibling::button[1]');
      for (let i = 0; i < times; i++) { await click(plus); await wait(250); }
    }
    await cap('Riyeser checks it against the float and the day\'s cash sales.'); await wait(3000);
  });
  await scene('end', async () => {
    await cap('Till sales land in Riyeser Accounting as paid invoices, and stock is updated.'); await wait(3200);
  });
  await r.done();
})().catch((e) => { console.error('FAILED ' + e.stack); process.exit(1); });
