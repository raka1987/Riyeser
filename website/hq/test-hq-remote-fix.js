// Riyeser HQ in demo mode: Remote fix (owner, 7 Dec 2026: "fix buttons only"). On a business's PCs & programs tab, Fix… next
// to a PC sends ONE action from the fixed list (with a reason), the list shows it waiting, then what the customer answered;
// a waiting request can be cancelled; the program to repair is asked only for Repair; staff without the permission see no
// Fix… button; phone width has no sideways scrolling.
// Run: build the site, serve website/public on port 8090, then `node website/hq/test-hq-remote-fix.js <screenshot folder>`.
// (HQ_URL=http://127.0.0.1:8091 uses another port.)
const { chromium } = require('playwright');
const BASE = (process.env.HQ_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');
(async () => {
  const b = await chromium.launch(); const errs = []; const bad = []; const out = process.argv[2] || '.';
  const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
  const pg = await b.newPage({ viewport: { width: 1366, height: 900 } });
  pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => { errs.push('a browser pop-up: ' + d.message()); d.dismiss(); });
  const lastFlash = () => pg.evaluate(() => { const f = [...document.querySelectorAll('.flash')].pop(); return f ? f.textContent : ''; });
  const rowsText = () => pg.$$eval('#rfixTbl tr[data-rfrow]', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ')));
  const as = async (name) => { await pg.selectOption('#demoAs', { label: name }); await pg.waitForSelector('#main > *'); };
  const openPcs = async () => { await pg.goto(`${BASE}/hq/?v2=0&demo#/company/w1/pcs`); await pg.waitForSelector('#cpBody[data-tab=pcs]'); };

  // --- the Owner has it: a Fix… button on each linked PC, and the (empty) list
  await pg.goto(`${BASE}/hq/?v2=0&demo`); await pg.waitForSelector('#main > *');
  await openPcs();
  const btns = await pg.$$eval('#pcsTbl [data-rfix]', (x) => x.map((y) => y.dataset.rfix));
  check(btns.length >= 2 && btns.every((x) => x.startsWith('w1-d')), `Fix… on each linked PC (${btns.length}), not on older PCs`);
  await pg.waitForFunction(() => !/Loading/.test(document.querySelector('#rfixList').textContent));
  check((await pg.textContent('#rfixList')).includes('None yet'), 'the list starts empty');

  // --- the form: the fixed list only; the program is asked only for Repair; a reason is required
  await pg.click('#pcsTbl [data-rfix="w1-d0"]'); await pg.waitForSelector('#fx');
  const opts = await pg.$$eval('#rfAct option', (o) => o.map((x) => x.value));
  check(JSON.stringify(opts) === JSON.stringify(['recheck_licence', 'check_updates', 'repair_program', 'send_diagnostics', 'restart_sync']), 'the five fixes, nothing typed in');
  check(await pg.isHidden('#rfProgL'), 'no program picker until Repair is chosen');
  await pg.selectOption('#rfAct', 'repair_program');
  check(await pg.isVisible('#rfProgL'), 'Repair asks which program');
  const progs = await pg.$$eval('#rfProg option', (o) => o.map((x) => x.value));
  check(progs.length >= 1 && !progs.includes('central'), `programs from that PC (${progs.join(', ')}), never Central itself`);
  const intro = (await pg.textContent('.dlg, dialog, .modal')).replace(/\s+/g, ' ');
  check(/Allow/.test(intro) && /never see their screen/.test(intro) && /30 minutes/.test(intro), 'the form says the customer allows it, no screen, 30 minutes');
  await pg.click('#fx .btn.p');
  check(!!(await pg.$('#fx')), 'no reason: not sent');
  await pg.selectOption('#rfProg', progs[0]);
  await pg.fill('#fx [name=reason]', 'POS won\'t open after the update');
  await pg.screenshot({ path: out + '/remote-fix-form.png' });
  await pg.click('#fx .btn.p'); await pg.waitForSelector('#fx', { state: 'detached' });
  check(/Sent to Head office PC: Repair .+ It waits for the customer to allow it\./.test(await lastFlash()), 'sent: ' + await lastFlash());
  await pg.waitForSelector('#rfixTbl');
  let r = await rowsText(); console.log('list:', r);
  check(r.length === 1 && r[0].includes('Head office PC') && r[0].includes('Repair') && r[0].includes('Waiting for the customer') && r[0].includes('POS won\'t open'), 'it waits for the customer');

  // --- a second one, cancelled while waiting
  await pg.click('#pcsTbl [data-rfix="w1-d1"]'); await pg.waitForSelector('#fx');
  await pg.selectOption('#rfAct', 'restart_sync'); await pg.fill('#fx [name=reason]', 'Website orders stopped arriving');
  await pg.click('#fx .btn.p'); await pg.waitForSelector('#fx', { state: 'detached' }); await pg.waitForTimeout(300);
  await pg.click('#rfixTbl [data-rfcancel]'); await pg.waitForTimeout(400);
  r = await rowsText();
  check(r.some((x) => x.includes('Front counter') && x.includes('Cancelled')), 'cancelled while waiting');

  // --- the customer's answer shows up (the demo PC allows it after a few seconds)
  await pg.waitForTimeout(4200); await pg.click('#rfixRefresh'); await pg.waitForTimeout(300);
  r = await rowsText(); console.log('after:', r);
  check(r.some((x) => x.includes('Head office PC') && x.includes('Done') && x.includes('allowed by') && x.includes('reinstalled')), 'done, who allowed it, and the result');
  await pg.screenshot({ path: out + '/remote-fix-list.png' });

  // --- the HQ history has it
  await pg.goto(`${BASE}/hq/?v2=0&demo#/history`); await pg.waitForTimeout(600);
  check((await pg.textContent('#main')).includes('remote_fix') || (await pg.textContent('#main')).toLowerCase().includes('fix'), 'in the HQ history');

  // --- staff without the permission: no Fix… button and no list
  await pg.goto(`${BASE}/hq/?v2=0&demo`); await pg.waitForSelector('#main > *');
  await as('Help Desk (Support)'); await pg.evaluate(() => { location.hash = '#/company/w1/pcs'; }); await pg.waitForSelector('#cpBody[data-tab=pcs]');
  check(!(await pg.$('[data-rfix]')) && !(await pg.$('#rfixCard')), 'Support without the tick: no Fix… and no list');

  // --- phone width: no sideways scrolling
  await pg.goto(`${BASE}/hq/?v2=0&demo`); await pg.waitForSelector('#main > *'); await pg.setViewportSize({ width: 375, height: 800 });
  await openPcs(); await pg.waitForFunction(() => !/Loading/.test(document.querySelector('#rfixList').textContent));
  const over = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(over <= 1, `phone: no sideways scroll (${over})`);

  check(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  await b.close();
  if (bad.length) { console.log(`\n${bad.length} FAILED`); process.exit(1); }
  console.log('\nALL HQ REMOTE FIX TESTS PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
