// Owner's list, 30 Nov (desktop Riyeser Bookings): delete or clear a customer, export customers and bookings,
// a clear "Save change" when moving or reassigning, no "Bookings changed on another screen" bar when nothing changed,
// the currency is the business's own (from its country), and the country review says when every tax code is already there.
// Start the test server first: python3 /tmp/bkpc/serve.py (a fresh company file: admin / demo-pass1).
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fail = []; const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fail.push(what); };
const U = 'http://127.0.0.1:8099';
const sql = (q) => execSync(`python3 /tmp/bkpc/sq.py "${q.replace(/"/g, '\\"')}"`).toString().trim();
const SHOTS = process.env.SHOTS || '/tmp/bkpc';
(async () => {
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true }); const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); let dialogs = 0; pg.on('dialog', (d) => { dialogs++; d.accept(); });
  sql("UPDATE company SET currency='FJD' WHERE id=1");
  await pg.goto(U + '/login'); await pg.fill('input[name=username]', 'admin'); await pg.fill('input[name=password]', 'demo-pass1'); await pg.click('button[type=submit], form button');
  await pg.waitForTimeout(800);
  // set up: a service and two staff
  await pg.goto(U + '/bk2/#services'); await pg.waitForSelector('input[name=name]');
  await pg.fill('input[name=name]', 'Hair Style'); await pg.fill('input[name=price]', '80'); await pg.click('button:has-text("Add service")'); await pg.waitForTimeout(900);
  await pg.goto(U + '/bk2/#services?t=services'); await pg.waitForTimeout(700);
  check(/FJD \$80/.test(await pg.innerText('#root')), 'prices show the business\'s currency (FJD, from its country)');
  for (const who of ['Ricky Mcculloch', 'Henry Tuivanuavou']) { await pg.goto(U + '/bk2/#services?t=staff'); await pg.waitForSelector('select[name=user]'); await pg.selectOption('select[name=user]', { label: who });
    for (const d of ['0', '6']) { const x = await pg.$(`input[name=day][value="${d}"]`); if (x) await x.check(); } await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(900); }
  const d3 = await pg.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 3); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
  await pg.goto(`${U}/bk2/#new?d=${d3}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(600);
  await pg.fill('#bkat', '10:15'); await pg.fill('#bkname', 'Christina Barlow'); await pg.fill('#bkphone', '8888888'); await pg.click('text=Confirm booking'); await pg.waitForTimeout(1500);
  const b1 = pg.url().split('booking/')[1]; check(!!b1, 'booked');
  // the booking page: Bill this booking fills its boxes; wait past two 20-second checks: no bar
  await pg.waitForSelector('#bkbill input'); await pg.waitForTimeout(43000);
  check(!(await pg.$('#bkbar')), 'nothing changed: no "Bookings changed on another screen" bar after 43 seconds on a booking');
  check(/Amount \(FJD/.test(await pg.innerText('#bkbill')), 'Bill this booking asks for the amount in FJD');
  // Save change: clear button; reassign to Ricky
  const btn = await pg.$('#mvgo'); check(!!btn && (await btn.innerText()) === 'Save change' && await btn.isVisible(), 'Move or reassign has a "Save change" button');
  const ricky = sql("select id from bk2_resources where name like 'Ricky%'");
  await pg.selectOption('#mvs', ricky); await pg.screenshot({ path: `${SHOTS}/save-change.png` });
  await pg.click('#mvgo'); await pg.waitForTimeout(1200);
  check(sql(`select r.name from bk2_allocations a join bk2_resources r on r.id=a.resource_id where a.booking_id='${b1}'`) === 'Ricky Mcculloch', 'Save change reassigned it to Ricky');
  check(/Assigned to\s*Ricky/.test(await pg.innerText('#root')), 'the booking shows Ricky');
  // Anyone free with Henry booked elsewhere that day: Ricky keeps it (fewest jobs), and the message says why
  sql(`INSERT INTO bk2_bookings (id, ref, service_id, contact_id, starts, ends, status, source) SELECT 'x1','BK-XTRA01', service_id, contact_id, '${d3} 14:00', '${d3} 15:00', 'booked', 'desk' FROM bk2_bookings WHERE id='${b1}';
       INSERT INTO bk2_allocations (booking_id, resource_id, hold_from, hold_to, qty) SELECT 'x1', id, '${d3} 14:00', '${d3} 15:00', 1 FROM bk2_resources WHERE name LIKE 'Henry%'`);
  await pg.reload(); await pg.waitForSelector('#mvs'); await pg.selectOption('#mvs', ''); await pg.click('#mvgo'); await pg.waitForTimeout(900);
  const t = await pg.innerText('.toast').catch(() => '');
  check(/with Ricky Mcculloch\. Anyone free: Ricky Mcculloch had the fewest jobs that day/.test(t), 'Anyone free picks the person with fewest jobs, and says so: ' + t);
  sql("DELETE FROM bk2_allocations WHERE booking_id='x1'; DELETE FROM bk2_bookings WHERE id='x1'");
  // a real change from another screen while typing: the bar comes (and only then)
  await pg.goto(U + '/bk2/#customers?edit=new'); await pg.waitForSelector('input[name=name]'); await pg.fill('input[name=name]', 'Half typed');
  sql(`UPDATE bk2_bookings SET notes='changed elsewhere', version=version+1 WHERE id='${b1}'`);
  await pg.waitForTimeout(22000);
  check(/changed on another screen/.test(await pg.innerText('body')), 'a real change while typing: the bar offers Show changes');
  check(await pg.inputValue('input[name=name]') === 'Half typed', 'what was typed is kept');
  await pg.click('a:has-text("Cancel")'); await pg.waitForTimeout(600);
  // edit a customer from the list (owner's photo: it opened "Add a customer" with "Customer" in the name)
  await pg.goto(U + '/bk2/#customers'); await pg.waitForTimeout(700); await pg.click('tr.click:has-text("Christina Barlow") >> text=Edit'); await pg.waitForTimeout(700);
  check(/Change Christina Barlow/.test(await pg.innerText('form')) && await pg.inputValue('input[name=name]') === 'Christina Barlow', 'Edit opens that customer, not a blank "Add a customer"');
  await pg.fill('input[name=email]', 'christina@example.com'); await pg.click('form button.pri'); await pg.waitForTimeout(900);
  check(sql("select count(*) || '|' || ifnull(max(email),'') from contacts where name like 'Christina%' or name='Customer'") === '1|christina@example.com', 'saved to the same customer (no new one made)');
  // export
  await pg.goto(U + '/bk2/#customers'); await pg.waitForTimeout(700);
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('text=Export to Excel (CSV)')]);
  const csv = require('fs').readFileSync(await dl.path(), 'utf8');
  check(/customers-.*\.csv/.test(dl.suggestedFilename()) && /Christina Barlow,,8888888/.test(csv), 'customers export downloads a CSV: ' + dl.suggestedFilename());
  await pg.goto(U + '/bk2/#bookings?f=upcoming'); await pg.waitForTimeout(700);
  const [dl2] = await Promise.all([pg.waitForEvent('download'), pg.click('text=Export to Excel (CSV)')]);
  const csv2 = require('fs').readFileSync(await dl2.path(), 'utf8');
  check(/Christina Barlow/.test(csv2) && /Ricky Mcculloch/.test(csv2), 'bookings export downloads a CSV: ' + dl2.suggestedFilename());
  // delete: someone with nothing, then someone with a booking
  await pg.goto(U + '/bk2/#customers?edit=new'); await pg.waitForSelector('input[name=name]'); await pg.fill('input[name=name]', 'test'); await pg.click('form button.pri'); await pg.waitForTimeout(900);
  const tid = sql("select id from contacts where name='test'");
  await pg.goto(`${U}/bk2/#customers?edit=${tid}`); await pg.waitForTimeout(600); await pg.click('text=Delete customer'); await pg.waitForTimeout(600);
  await pg.screenshot({ path: `${SHOTS}/delete-customer.png` });
  check(/removed for good/.test(await pg.innerText('#delpanel')), 'nothing uses them: "removed for good"');
  await pg.click('text=Delete for good'); await pg.waitForTimeout(1000);
  check(sql(`select count(*) from contacts where id=${tid}`) === '0' && !/\btest\b/.test(await pg.innerText('table')), 'deleted, and gone from the list');
  const cid = sql("select id from contacts where name='Christina Barlow'");
  await pg.goto(`${U}/bk2/#customers?edit=${cid}`); await pg.waitForTimeout(600); await pg.click('text=Delete customer'); await pg.waitForTimeout(600);
  await pg.screenshot({ path: `${SHOTS}/clear-customer.png` });
  check(/1 booking/.test(await pg.innerText('#delpanel')) && /Clear and hide/.test(await pg.innerText('#delpanel')), 'used on a booking: offers Clear and hide, saying why');
  await pg.click('text=Clear and hide'); await pg.waitForTimeout(1000);
  check(sql(`select name || '|' || ifnull(phone,'') || '|' || active from contacts where id=${cid}`) === 'Christina Barlow||0', 'phone cleared, hidden, the name kept for the booking');
  await pg.goto(`${U}/bk2/#booking/${b1}`); await pg.waitForTimeout(800);
  check(/Christina Barlow/.test(await pg.innerText('h1')), 'the booking still shows the name');
  // settings: currency comes from the business
  await pg.goto(U + '/bk2/#reports'); await pg.waitForTimeout(900);
  check(/Currency\s*FJD/.test(await pg.innerText('#root')) && !(await pg.$('select[aria-label=Currency]')), 'Settings shows FJD from the business, no separate Bookings currency');
  await pg.screenshot({ path: `${SHOTS}/currency.png` });
  // country review: every code already there
  await pg.goto(U + '/setup/country/review?country=AU'); await pg.waitForTimeout(900);
  check(/All of these tax codes are already in your company file/.test(await pg.innerText('body')) && (await pg.$$('table input[type=checkbox][name^=add_]')).length === 0, 'country review: says every tax code is already there (no greyed-out boxes)');
  const tc = await pg.$('.cr-allthere'); if (tc) { await tc.scrollIntoViewIfNeeded(); await pg.screenshot({ path: `${SHOTS}/tax-codes.png` }); }
  check(!errs.length, 'no page errors: ' + errs.join(' | ')); check(!dialogs, 'no pop-up dialogs');
  await br.close(); console.log(fail.length ? `\n${fail.length} FAILED` : '\nALL PASSED'); process.exit(fail.length ? 1 : 0);
})();
