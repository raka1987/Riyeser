// Records the Payroll demo video for the website (website/assets/videos/payroll.mp4 and its .webp poster).
// Run by .github/workflows/payroll-video.yml against Payroll's demo business (Sample Trading Co, Adelaide, AUD from 2.8.0):
//   node ops/video/record-payroll.js <out-dir>       (Payroll running in demo mode on PAYROLL_URL, default http://127.0.0.1:3000)
// It writes <out-dir>/raw/*.webm (the recording), <out-dir>/scenes/*.png (one still per scene, for checking) and
// <out-dir>/log.txt. A scene that can't be shown is logged and skipped, so one changed screen doesn't stop the video.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const URL = process.env.PAYROLL_URL || 'http://127.0.0.1:3000';
const OUT = path.resolve(process.argv[2] || 'video-out');
const W = 1280, H = 800;
fs.mkdirSync(path.join(OUT, 'scenes'), { recursive: true });
const log = (s) => { console.log(s); fs.appendFileSync(path.join(OUT, 'log.txt'), s + '\n'); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The caption box and the click ring, drawn on top of the program (not part of Payroll)
const OVERLAY = () => {
  if (document.getElementById('__cap')) return;
  const st = document.createElement('style');
  st.textContent = `#__cap{position:fixed;left:50%;bottom:34px;transform:translateX(-50%);max-width:640px;padding:14px 26px;border-radius:12px;
    background:rgba(17,24,39,.92);color:#fff;font:600 20px/1.35 Inter,"Segoe UI",Arial,sans-serif;text-align:center;z-index:2147483647;
    box-shadow:0 10px 30px rgba(0,0,0,.25);transition:opacity .35s;opacity:0;pointer-events:none}
    #__ring{position:fixed;width:26px;height:26px;margin:-13px 0 0 -13px;border:3px solid #e11d48;border-radius:50%;z-index:2147483647;
    pointer-events:none;transition:transform .15s;left:-50px;top:-50px}
    .demo-banner{display:none!important}
    #__slip{position:fixed;left:140px;top:30px;width:1000px;height:740px;background:#fff;border-radius:10px;box-shadow:0 20px 60px rgba(0,0,0,.35);z-index:2147483646;border:0}`;
  document.head.appendChild(st);
  const c = document.createElement('div'); c.id = '__cap'; document.body.appendChild(c);
  const r = document.createElement('div'); r.id = '__ring'; document.body.appendChild(r);
  document.addEventListener('mousemove', (e) => { r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; }, true);
  document.addEventListener('mousedown', () => { r.style.transform = 'scale(.7)'; }, true);
  document.addEventListener('mouseup', () => { r.style.transform = ''; }, true);
  // A payslip opens in a new window to print; in the video it is shown on the page instead, without printing
  window.open = () => { let html = ''; return { document: { write: (s) => { html += s; }, close: () => {
    document.getElementById('__slip')?.remove(); const f = document.createElement('iframe'); f.id = '__slip';
    f.srcdoc = html.replace(/<script>setTimeout\(\(\)=>print\(\),\d+\)<\/script>/, ''); document.body.appendChild(f); } } }; };
};

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: path.join(OUT, 'raw'), size: { width: W, height: H } }, locale: 'en-AU', timezoneId: 'Australia/Adelaide' });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => log('page error: ' + e.message)); pg.on('dialog', (d) => d.accept()); pg.setDefaultTimeout(8000);
  const overlay = () => pg.evaluate(OVERLAY);
  const cap = async (t) => { await overlay(); await pg.evaluate((t) => { const c = document.getElementById('__cap'); c.textContent = t; c.style.opacity = t ? 1 : 0; }, t); };
  const point = async (loc) => { const bx = await loc.boundingBox(); if (!bx) throw new Error('not on screen'); await pg.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2, { steps: 18 }); await wait(250); };
  const click = async (loc) => { await loc.scrollIntoViewIfNeeded(); await point(loc); await loc.click(); };
  const go = async (hash) => { await pg.evaluate((h) => { location.hash = h; }, hash); await pg.waitForLoadState('networkidle').catch(() => {}); await wait(700); await overlay(); };
  let n = 0;
  const scene = async (name, fn) => {
    try { await fn(); log('ok   ' + name); } catch (e) { log('SKIP ' + name + ': ' + e.message.split('\n')[0]); }
    await pg.screenshot({ path: path.join(OUT, 'scenes', `${String(++n).padStart(2, '0')}-${name}.png`) }).catch(() => {});
  };

  // Log in (not filmed: the recording is cut to start at the roster)
  const t0 = Date.now();
  await pg.goto(URL); await pg.waitForSelector('#login-form', { state: 'visible' });
  await pg.fill('#login-form [name=username]', 'demo'); await pg.fill('#login-form [name=password]', 'demo');
  await pg.click('#login-form button'); await pg.waitForSelector('#view-title'); await wait(800);
  await go('#/roster');
  const start = (Date.now() - t0) / 1000; fs.writeFileSync(path.join(OUT, 'start.txt'), String(Math.max(0, start - 0.3)));

  await scene('roster', async () => {
    await cap('Riyeser Payroll: rosters, timesheets and pay in one place.'); await wait(3500);
    await point(pg.locator('text=/Estimated wages/i').first()); await wait(2500);
  });
  await scene('timeclock', async () => {
    await cap('Staff clock in and out with their PIN.');
    await click(pg.locator('#side a[href="#/timeclock"], a[href="#/timeclock"]').first()); await wait(800); await overlay(); await cap('Staff clock in and out with their PIN.'); await wait(3500);
  });
  await scene('bulk-entry', async () => {
    await go('#/timesheets'); await cap('Bulk Entry: a whole day of shifts for everyone, at once.'); await wait(1200);
    await click(pg.locator('#t-multi')); await wait(1200);
    const add = pg.locator('.modal-bg button', { hasText: /^Add$/ }).first();
    if (await add.count()) { await click(add); await wait(1500); }
    await wait(3000);
  });
  await scene('overnight', async () => {
    const fin = pg.locator('.modal-bg input[type=time]').nth(3);
    if (!(await fin.count())) throw new Error('no finish time in Bulk Entry');
    await cap('A finish of 12:00 AM? Payroll says it is the next morning, so mistakes are easy to spot.');
    await fin.scrollIntoViewIfNeeded(); await point(fin); await fin.fill('00:00'); await fin.dispatchEvent('change'); await wait(4500);
    await fin.fill('17:00'); await fin.dispatchEvent('change'); await wait(500);   // put it back, then save the day's shifts
    await cap(''); await click(pg.locator('#ms-save')); await wait(1200);
    const x = pg.locator('.modal-bg .x').first(); if (await x.isVisible().catch(() => false)) await x.click({ timeout: 2000 }).catch(() => {});
  });
  await scene('finalise', async () => {
    await go('#/timesheets'); await cap('Finalise payroll shows what still needs a look, then opens the pay run.');
    const f = pg.locator('#t-final'); await f.scrollIntoViewIfNeeded(); await point(f); await wait(4000);
  });
  await scene('payroll-rules', async () => {
    await go('#/payroll'); await cap('Pay runs with PAYG tax and super worked out for you, plus overtime and public holiday rules.'); await wait(2500);
    await pg.mouse.wheel(0, 700); await wait(1800); await pg.mouse.wheel(0, 700); await wait(2200);
  });
  await scene('pay-run', async () => {
    const row = pg.locator('tr.click', { hasText: /finalised/i }).first();
    await cap('Pay runs with payslips for everyone: print, email or save as PDFs.');
    await click(row); await pg.waitForSelector('#print-all'); await wait(3500);
  });
  await scene('payslip', async () => {
    await cap('Clear payslips in Australian dollars, with super and year to date.');
    await click(pg.locator('[data-ps]').first()); await pg.waitForSelector('#__slip'); await wait(5000);
    await cap(''); await wait(800);
  });

  await pg.close(); await ctx.close(); await b.close();
})().catch((e) => { log('FAILED ' + e.stack); process.exit(1); });
