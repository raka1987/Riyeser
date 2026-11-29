// Cancelling (owner, 30 Nov 2026): a panel with a reason, not pop-ups that are easy to press by mistake; a cancelled
// booking's billing is locked (a fee only by a deliberate second step); repeat cancellers and customers already booked
// are flagged on New booking, the booking and Customers. Fresh database first (/tmp/fakesb/reset.sh).
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (sub) => `${b64({ alg: 'none' })}.${b64({ sub, role: 'authenticated', exp: 4102444800 })}.x`;
const sql = (q) => execSync(`psql -qtA -d ${process.env.DB || 't_live'} -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
const fail = []; const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fail.push(what); };
const APP = 'http://127.0.0.1:8098/bookings/'; const ALEX = '11111111-1111-1111-1111-111111111111';
(async () => {
  const br = await chromium.launch(); const pg = await (await br.newContext({ viewport: { width: 1300, height: 1000 }, timezoneId: 'Australia/Adelaide' })).newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); let dialogs = 0; pg.on('dialog', (d) => { dialogs++; d.dismiss(); });
  await pg.goto(APP); await pg.evaluate((s) => localStorage.setItem('riyeser.team.session', s), JSON.stringify({ access_token: tok(ALEX), refresh_token: 'r', token_type: 'bearer', expires_in: 3600000, expires_at: 4102444800, user: { id: ALEX, email: 'a@b.c' } }));
  await pg.reload(); await pg.waitForSelector('.head h1');
  await pg.goto(APP + '#services'); await pg.waitForSelector('input[name=name]'); await pg.fill('input[name=name]', 'Call out'); await pg.fill('input[name=price]', '40'); await pg.click('button:has-text("Add service")'); await pg.waitForTimeout(800);
  await pg.selectOption('select[name=user]', { label: 'Alex Owner' }); for (const d of ['0', '6']) { const x = await pg.$(`input[name=day][value="${d}"]`); if (x) await x.check(); }
  await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(800);
  const day = (n) => pg.evaluate((k) => { const d = new Date(); d.setDate(d.getDate() + k); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }, n);
  const book = async (n, at) => { await pg.goto(`${APP}#new?d=${await day(n)}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(900); await pg.fill('#bkat', at); await pg.fill('#bkname', 'Grf'); await pg.dispatchEvent('#bkname', 'input');
    await pg.click('text=Confirm booking'); await pg.waitForTimeout(1500); return pg.url().split('booking/')[1]; };

  // cancel without a fee: a panel, a reason, billing locked
  const b1 = await book(4, '11:00');
  check(!(await pg.isVisible('#cancelpanel')), 'the cancel panel is closed until Cancel booking is pressed');
  await pg.click('button:has-text("Cancel booking")'); await pg.waitForTimeout(300);
  check(dialogs === 0 && await pg.isVisible('#cancelpanel'), 'Cancel opens a panel, no pop-up');
  check(!(await pg.isChecked('#cxfee')), 'the fee is off unless ticked');
  await pg.selectOption('#cxwhy', 'Customer cancelled'); await pg.fill('#cxmore', 'rang at 8am'); await pg.click('#cxgo'); await pg.waitForTimeout(1500);
  check(sql(`select status || '|' || cancel_reason || '|' || late_fee from bk_bookings where id = '${b1}'`) === 'cancelled|Customer cancelled: rang at 8am|false', 'cancelled with the reason kept');
  const bill1 = await pg.innerText('#bkbill');
  check(/Locked/.test(bill1) && !(await pg.$('#cvgo')) && /rang at 8am/.test(bill1), 'billing locked: no Convert to Sale');
  // cancel with a fee: still a deliberate step before anything can be billed
  const b2 = await book(5, '11:00');
  await pg.click('button:has-text("Cancel booking")'); await pg.selectOption('#cxwhy', "Customer didn't turn up"); await pg.check('#cxfee'); await pg.click('#cxgo'); await pg.waitForTimeout(1500);
  check(!(await pg.$('#cvgo')) && /Bill the cancellation fee/.test(await pg.innerText('#bkbill')), 'with a fee: nothing to press by accident, a separate "Bill the cancellation fee"');
  await pg.click('button:has-text("Bill the cancellation fee")'); await pg.waitForTimeout(300);
  check(/Late cancellation fee/.test(await pg.inputValue('#cvdesc')), 'then the fee form');
  // a repeat canceller, flagged
  await pg.goto(`${APP}#new?d=${await day(6)}`); await pg.waitForSelector('#bkname'); await pg.fill('#bkname', 'Grf'); await pg.dispatchEvent('#bkname', 'input'); await pg.waitForTimeout(300);
  const note = await pg.innerText('#bkcustnote'); check(/Repeat canceller/.test(note) && /cancelled 2 times/.test(note), 'New booking: repeat canceller flagged: ' + note.replace(/\s+/g, ' '));
  await pg.fill('#bkat', '10:00'); await pg.click('text=Confirm booking'); await pg.waitForTimeout(1500);
  await pg.goto(`${APP}#new?d=${await day(7)}`); await pg.waitForSelector('#bkname'); await pg.fill('#bkname', 'Grf'); await pg.dispatchEvent('#bkname', 'input'); await pg.waitForTimeout(300);
  check(/Already booked/.test(await pg.innerText('#bkcustnote')), 'New booking: already has a booking coming up');
  // Customers: opens, shows the count, the customer's record shows it too
  await pg.click('nav >> text=Customers'); await pg.waitForTimeout(600);
  check(/#customers/.test(pg.url()) && /Grf/.test(await pg.innerText('table')) && !!(await pg.$('table .pill.bad')), 'Customers opens, with the cancellations');
  await pg.click('table tbody tr.click >> nth=0'); await pg.waitForTimeout(500);
  check(!!(await pg.$('form input[name=name]')) && /Repeat canceller/.test(await pg.innerText('form')), 'opening the customer shows their history');
  check(dialogs === 0 && !errs.length, 'no pop-ups, no page errors ' + JSON.stringify(errs));
  await br.close(); console.log(fail.length ? `${fail.length} FAILED` : 'ALL PASSED'); process.exit(fail.length ? 1 : 0);
})();
