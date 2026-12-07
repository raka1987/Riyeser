// Riyeser HQ in demo mode: helping a customer link a PC to a shop (owner, 7 Dec 2026). On a business's PCs tab, staff with
// "Help link a customer's PC to a shop" (the Owner role at first) see the branches with "Invite code…", the PCs waiting and
// the recent invite codes. An invite code needs a reason, is shown once (PC-XXXX-XXXX), and only its last 4 characters stay
// in the list; accepting a PC means typing the 4 numbers it shows (the wrong ones are refused); both go in the HQ history.
// Support without the tick sees none of it.
// Run: build the site, serve website/public on port 8090 (or set HQ_URL), then `node website/hq/test-hq-shop-link.js <screenshot folder>`.
const { chromium } = require('playwright');
const BASE = (process.env.HQ_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');
(async () => {
  const b = await chromium.launch(); const errs = []; const bad = []; const out = process.argv[2] || '.';
  const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
  const pg = await b.newPage({ viewport: { width: 1366, height: 900 } });
  pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => { errs.push('a browser pop-up: ' + d.message()); d.dismiss(); });
  const text = async (sel) => (await pg.innerText(sel)).replace(/\s+/g, ' ').trim();
  const as = async (name) => { await pg.selectOption('#demoAs', { label: name }); await pg.waitForSelector('#main > *'); };
  const lastFlash = () => pg.evaluate(() => { const f = [...document.querySelectorAll('.flash')].pop(); return f ? f.textContent : ''; });
  const openPcs = async () => { await pg.goto(`${BASE}/hq/?v2=0&demo#/company/w1/pcs`); await pg.waitForSelector('#cpBody[data-tab=pcs]');
    await pg.waitForFunction(() => document.querySelector('#lnkBox') && !/Loading/.test(document.querySelector('#lnkBox').textContent)); };

  await pg.goto(`${BASE}/hq/?v2=0&demo`); await pg.waitForSelector('#main > *');
  await openPcs();
  const box = await text('#lnkCard');
  check(box.includes('Link a PC to a shop') && box.includes('Head office') && box.includes('Invite code…'), 'the card: ' + box.slice(0, 160));
  check(box.includes('FRONT-COUNTER-2') && box.includes('with an invite code') && !box.includes('4827'), 'the PC waiting, by invite, without its number');
  check(box.includes('PC-…7Q4M') && box.includes('Used'), 'the recent invite code (last 4 characters only)');

  // an invite code: a reason first, then shown once
  await pg.click('[data-lninv]'); await pg.waitForSelector('#fx');
  await pg.fill('#fx [name=email]', 'manager@sampleplumbing.example'); await pg.click('#fx .btn.p'); await pg.waitForTimeout(200);
  check(await pg.evaluate(() => document.querySelector('#fx [name=reason]').validity.valueMissing), 'a reason is needed');
  await pg.fill('#fx [name=reason]', 'Customer rang: new till at the shop'); await pg.click('#fx .btn.p'); await pg.waitForSelector('#lnkCode');
  const code = (await text('#lnkCode'));
  check(/^PC-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/.test(code), 'the code, once: ' + code);
  check((await text('.modal')).includes('Emailed to manager@sampleplumbing.example') && (await text('.modal')).includes('only its last 4 characters are kept'), 'emailed; not shown again');
  await pg.screenshot({ path: out + '/hq-shop-link-code.png' });
  await pg.click('.modal [data-close]'); await pg.waitForTimeout(300);
  const after = await text('#lnkBox');
  check(after.includes(`PC-…${code.slice(-4)}`) && after.includes('Waiting to be used') && !after.includes(code), 'listed by its last 4 characters only');

  // accept: the PC's number is typed; a wrong one is refused
  await pg.click('[data-lnok]'); await pg.waitForSelector('#fx');
  await pg.fill('#fx [name=matching]', '1111'); await pg.fill('#fx [name=reason]', 'Customer read the number out'); await pg.click('#fx .btn.p'); await pg.waitForTimeout(300);
  check((await text('#fxerr')).includes('don\'t match'), 'the wrong number is refused');
  await pg.fill('#fx [name=matching]', '4827'); await pg.click('#fx .btn.p'); await pg.waitForSelector('#fx', { state: 'detached' });
  check((await lastFlash()).includes('FRONT-COUNTER-2 is accepted'), 'accepted: ' + await lastFlash());
  await pg.waitForTimeout(300);
  check((await text('#lnkBox')).includes('None waiting'), 'nobody waiting now');
  await pg.screenshot({ path: out + '/hq-shop-link.png' });

  // the HQ history
  await pg.goto(`${BASE}/hq/?v2=0&demo#/history`); await pg.waitForTimeout(600);
  const h = (await pg.textContent('#main')).toLowerCase();
  check(h.includes('invite code') && h.includes('accepted a customer'), 'both in the HQ history');

  // Support without the tick: nothing
  await pg.goto(`${BASE}/hq/?v2=0&demo`); await pg.waitForSelector('#main > *');
  await as('Help Desk (Support)'); await pg.evaluate(() => { location.hash = '#/company/w1/pcs'; }); await pg.waitForSelector('#cpBody[data-tab=pcs]');
  check(!(await pg.$('#lnkCard')) && !(await pg.$('[data-lninv]')), 'Support without the tick: no card');

  // phone width: no sideways scrolling
  await pg.goto(`${BASE}/hq/?v2=0&demo`); await pg.waitForSelector('#main > *'); await pg.setViewportSize({ width: 375, height: 800 });
  await openPcs();
  const over = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(over <= 1, `phone: no sideways scroll (${over})`);

  check(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  await b.close();
  if (bad.length) { console.log(`\n${bad.length} FAILED`); process.exit(1); }
  console.log('\nALL HQ SHOP LINK TESTS PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
