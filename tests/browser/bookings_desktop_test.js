// Riyeser Bookings on the PC (desktop program): the new screens with the bookings in the company file.
// Start the test server first: python3 /tmp/bkpc/serve.py (a fresh company file: admin / demo-pass1, henry / staff-pass1).
// Covers: home goes to the new screens; set up a call-out and two staff with hours; book (business name only, address);
// clash refused; Upcoming; move; cancel with a reason (billing locked); repeat canceller; Convert to Sale -> a held sale
// in POS and a quote in Invoices, billed when finished there; View-only staff see only their jobs; phone size.
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const fail = []; const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fail.push(what); };
const U = 'http://127.0.0.1:8099';
const sql = (q) => execSync(`python3 /tmp/bkpc/sq.py "${q.replace(/"/g, "\\\"")}"`).toString().trim();
(async () => {
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1360, height: 900 } }); const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); let dialogs = 0; pg.on('dialog', (d) => { dialogs++; d.accept(); });
  await pg.goto(U + '/login'); await pg.fill('input[name=username]', 'admin'); await pg.fill('input[name=password]', 'demo-pass1'); await pg.click('button[type=submit], form button');
  await pg.waitForTimeout(800); await pg.goto(U + '/'); await pg.waitForTimeout(1200);
  check(/\/bk2\//.test(pg.url()) && /Overview|Today/.test(await pg.innerText('#root')), 'the program opens on the new Bookings: ' + pg.url());
  check(/Ricky Mcculloch/.test(await pg.innerText('aside')) && /Customers \(all programs\)/.test(await pg.innerText('aside')), 'who is signed in, and the program\'s other screens');
  // set up
  await pg.goto(U + '/bk2/#services'); await pg.waitForSelector('input[name=name]');
  await pg.fill('input[name=name]', 'Call Out Fee'); await pg.check('input[name=visit][value="1"]'); await pg.fill('input[name=price]', '40'); await pg.click('button:has-text("Add service")'); await pg.waitForTimeout(900);
  for (const who of ['Ricky Mcculloch', 'Henry Tuivanuavou']) { await pg.goto(U + '/bk2/#services?t=staff'); await pg.waitForSelector('select[name=user]'); await pg.selectOption('select[name=user]', { label: who });
    for (const d of ['0', '6']) { const x = await pg.$(`input[name=day][value="${d}"]`); if (x) await x.check(); } await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(900); }
  check(sql("select count(*) from bk2_resources") === '2' && sql("select count(*) from bk2_hours") === '14', 'service and two staff with hours saved in the company file');
  const day = (n) => pg.evaluate((k) => { const d = new Date(); d.setDate(d.getDate() + k); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }, n);
  const d4 = await day(4);
  // book: business name only, address
  await pg.goto(`${U}/bk2/#new?d=${d4}`); await pg.waitForSelector('.arow .time'); await pg.waitForTimeout(500);
  const rows = await pg.$$eval('.arow b', (x) => x.map((y) => y.textContent));
  check(rows.join(',') === 'Henry Tuivanuavou,Ricky Mcculloch', 'free times for each person: ' + rows.join(', '));
  await pg.click('.arow:nth-of-type(1) .time >> text=11:00'); await pg.waitForTimeout(700);
  await pg.fill('#bkcompany', 'Food Villa'); await pg.fill('#bkphone', '+679 700 0000'); await pg.fill('#bkwhere', '12 Queens Road, Nadi');
  await pg.click('text=Confirm booking'); await pg.waitForTimeout(1500);
  const b1 = pg.url().split('booking/')[1]; check(!!b1 && /Food Villa/.test(await pg.innerText('h1')), 'booked with a business name and an address');
  check(sql(`select c.name || '|' || b.site_address || '|' || b.starts from bk2_bookings b join contacts c on c.id=b.contact_id where b.id='${b1}'`) === `Food Villa|12 Queens Road, Nadi|${d4} 11:00`, 'saved: customer in the company file\'s customers, local time');
  // the same time, same person: refused
  await pg.goto(`${U}/bk2/#new?d=${d4}&staff=${sql("select id from bk2_resources where name like 'Henry%'")}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(700);
  check(!(await pg.innerText('.avail')).includes('11:00'), 'a booked time is gone from that person\'s free times');
  await pg.fill('#bkat', '11:30'); await pg.fill('#bkname', 'Clash Test'); await pg.click('text=Confirm booking'); await pg.waitForTimeout(1200);
  check(/isn't free/.test(await pg.innerText('#bkerr')), 'an overlapping time (travel and length) is refused: ' + (await pg.innerText('#bkerr')).slice(0, 80));
  // Upcoming
  await pg.goto(U + '/bk2/#bookings?f=upcoming'); await pg.waitForTimeout(500); check((await pg.innerText('table')).includes('Food Villa'), 'Upcoming lists it');
  // Convert to Sale -> POS held sale; finished at the till -> Billed
  await pg.goto(`${U}/bk2/#booking/${b1}`); await pg.waitForSelector('#cvgo'); await pg.click('#cvgo'); await pg.waitForTimeout(1200);
  let bill = await pg.innerText('#bkbill'); check(/Draft linked/.test(bill) && /Held sale/.test(bill) && /Riyeser POS/.test(bill), 'Convert to Sale: a held sale in POS straight away');
  const oid = sql("select pos_order_id from bk2_conversions"); check(sql(`select status || '|' || (customer_id is not null) from pos_orders where id=${oid}`) === 'open|1', 'the held sale has the customer');
  const doc = sql("insert into documents (side, status, number, contact_id, date, total, amount_paid) values ('sale','paid','S-0042',(select id from contacts where name='Food Villa'), date('now'), 4000, 4000); select last_insert_rowid();");
  sql(`insert into pos_sales (document_id, method) values (${doc}, 'cash'); update pos_orders set status='paid', sale_id=(select max(id) from pos_sales) where id=${oid};`);
  await pg.reload(); await pg.waitForTimeout(1500); bill = await pg.innerText('#bkbill');
  check(/Billed/.test(bill) && /S-0042/.test(bill) && /Paid/.test(bill), 'paid at the till: Billed with the sale\'s number');
  // move then cancel with a reason; billing locked
  await pg.goto(`${U}/bk2/#new?d=${d4}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(600); await pg.fill('#bkat', '14:00'); await pg.fill('#bkname', 'Grf'); await pg.fill('#bkcompany', 'Arknet Fiji'); await pg.fill('#bkwhere', '1 Main St'); await pg.click('text=Confirm booking'); await pg.waitForTimeout(1500);
  const b2 = pg.url().split('booking/')[1];
  await pg.fill('#mvt', '15:00'); await pg.click('button:has-text("Move")'); await pg.waitForTimeout(1200);
  check(sql(`select starts from bk2_bookings where id='${b2}'`) === `${d4} 15:00`, 'moved');
  await pg.click('button:has-text("Cancel booking")'); await pg.selectOption('#cxwhy', 'Customer cancelled'); await pg.click('#cxgo'); await pg.waitForTimeout(1200);
  check(/Locked/.test(await pg.innerText('#bkbill')) && !(await pg.$('#cvgo')), 'cancelled: billing locked');
  // repeat canceller
  await pg.goto(`${U}/bk2/#new?d=${await day(5)}`); await pg.waitForSelector('#bkname'); await pg.fill('#bkname', 'Grf'); await pg.dispatchEvent('#bkname', 'input'); await pg.waitForTimeout(300);
  check(/cancelled 1 time/.test(await pg.innerText('#bkcustnote')), 'New booking: the cancellation shows');
  // Invoices: a quote, issued -> Billed
  await pg.goto(`${U}/bk2/#new?d=${await day(6)}&staff=${sql("select id from bk2_resources where name like 'Ricky%'")}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(600); await pg.fill('#bkat', '09:00'); await pg.fill('#bkname', 'James Wilson'); await pg.fill('#bkwhere', '4 Rd'); await pg.click('text=Confirm booking'); await pg.waitForTimeout(1500);
  const b3 = pg.url().split('booking/')[1];
  await pg.check('input[name=cvdest][value=invoices]'); await pg.fill('#cvamt', '150'); await pg.click('#cvgo'); await pg.waitForTimeout(1500);
  check(/Open the quote/.test(await pg.innerText('#bkbill')), 'to Invoices: a quote, with a link to it');
  const q = sql(`select document_id from bk2_conversions where booking_id='${b3}'`);
  check(sql(`select status || '|' || (select unit_price from document_lines where document_id=${q}) from documents where id=${q}`) === 'quote|15000', 'the quote has the line at 150.00');
  // staff with View: only their own jobs
  const p2 = await (await br.newContext({ viewport: { width: 1200, height: 900 } })).newPage(); p2.on('pageerror', (e) => errs.push('henry: ' + e.message));
  await p2.goto(U + '/login'); await p2.fill('input[name=username]', 'henry'); await p2.fill('input[name=password]', 'staff-pass1'); await p2.click('button[type=submit], form button'); await p2.waitForTimeout(800);
  await p2.goto(U + '/bk2/#bookings?f=upcoming'); await p2.waitForTimeout(1500);
  const t2 = await p2.innerText('#root'); check(t2.includes('Food Villa') && t2.includes('12 Queens') === false && !t2.includes('James Wilson'), 'View-only staff see only the jobs they are on, with the customer\'s name');
  const r = await p2.evaluate(async () => (await fetch('/bk2/api/service', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"Hack"}' })).status);
  check(r === 403, 'and can\'t change set-up (403)');
  // phone size
  await pg.setViewportSize({ width: 390, height: 844 }); await pg.goto(`${U}/bk2/#new?d=${d4}`); await pg.waitForTimeout(1000);
  check(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'small window: no sideways scroll');
  await pg.screenshot({ path: '/tmp/bkpc/new-booking.png', fullPage: false });
  await pg.setViewportSize({ width: 1360, height: 900 }); await pg.goto(`${U}/bk2/#calendar?v=week&d=${d4}`); await pg.waitForTimeout(800); await pg.screenshot({ path: '/tmp/bkpc/week.png' });
  await pg.goto(`${U}/bk2/#booking/${b1}`); await pg.waitForTimeout(1200); await pg.screenshot({ path: '/tmp/bkpc/booking.png', fullPage: true });
  check(!errs.length, 'no page errors ' + JSON.stringify(errs));
  await br.close(); console.log(fail.length ? `${fail.length} FAILED` : 'ALL PASSED'); process.exit(fail.length ? 1 : 0);
})();
