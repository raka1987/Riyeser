// Takes the website's Payroll screenshots that show money (website/assets/shots/payroll-run and payroll-roster, same
// sizes as before) from Payroll's demo business (Adelaide, AUD from 2.8.0). Run by .github/workflows/payroll-video.yml
// on a video/*shots* branch: node ops/video/shoot-payroll.js <out-dir>   (writes <out-dir>/<name>.png)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const URL = process.env.PAYROLL_URL || 'http://127.0.0.1:3000';
const OUT = path.resolve(process.argv[2] || 'shots-out');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-AU', timezoneId: 'Australia/Adelaide' });
  const pg = await ctx.newPage(); pg.setDefaultTimeout(10000); pg.on('dialog', (d) => d.accept());
  const clean = () => pg.addStyleTag({ content: '.demo-banner{display:none!important}' });
  await pg.goto(URL); await pg.waitForSelector('#login-form', { state: 'visible' });
  await pg.fill('#login-form [name=username]', 'demo'); await pg.fill('#login-form [name=password]', 'demo');
  await pg.click('#login-form button'); await pg.waitForSelector('#view-title'); await clean();
  const go = async (hash) => { await pg.evaluate((h) => { location.hash = h; }, hash); await pg.waitForLoadState('networkidle').catch(() => {}); await wait(900); await clean(); };

  // payroll-roster: 1280 x 1143, the week's roster with estimated wages
  await pg.setViewportSize({ width: 1280, height: 1143 }); await go('#/roster');
  await pg.mouse.move(5, 5); await wait(400);
  await pg.screenshot({ path: path.join(OUT, 'payroll-roster.png'), clip: { x: 0, y: 0, width: 1280, height: 1143 } });

  // payroll-run: 1440 x 630, a finished pay run with payslip buttons
  await pg.setViewportSize({ width: 1440, height: 900 }); await go('#/payroll');
  await pg.locator('tr.click', { hasText: /finalised/i }).first().click(); await pg.waitForSelector('#print-all'); await wait(800);
  await pg.mouse.move(5, 5); await wait(300);
  await pg.screenshot({ path: path.join(OUT, 'payroll-run.png'), clip: { x: 0, y: 0, width: 1440, height: 630 } });

  await b.close(); console.log('shots:', fs.readdirSync(OUT).join(', '));
})().catch((e) => { console.error(e); process.exit(1); });
