// Riyeser Bookings, kept simple (owner, 30 Nov 2026): staff only, In-house or Call-out. No spaces or vehicles in Set up.
// Also: a service saved earlier as needing a vehicle shows a plain fix, and pressing Save on it makes it staff only so it books.
// Fresh database first: /tmp/fakesb/reset.sh (see bookings-live-test.js), then: node test/bookings-needs-test.js
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (sub) => `${b64({ alg: 'none' })}.${b64({ sub, role: 'authenticated', exp: 4102444800 })}.x`;
const sql = (q) => execSync(`psql -qtA -d t_live -c "${q}"`).toString().trim();
const fail = []; const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fail.push(what); };
(async () => {
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1400, height: 1300 }, timezoneId: 'Australia/Adelaide' }); const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => d.accept());
  await pg.goto('http://127.0.0.1:8098/bookings/'); await pg.evaluate((s) => localStorage.setItem('riyeser.team.session', s), JSON.stringify({ access_token: tok('11111111-1111-1111-1111-111111111111'), refresh_token: 'r', token_type: 'bearer', expires_in: 3600000, expires_at: 4102444800, user: { id: '11111111-1111-1111-1111-111111111111', email: 'a@b.c' } }));
  await pg.reload(); await pg.waitForSelector('.head h1');
  await pg.goto('http://127.0.0.1:8098/bookings/#services'); await pg.waitForSelector('input[name=name]');
  const tabs = await pg.$$eval('.tabs a', (a) => a.map((x) => x.textContent));
  check(tabs.join('|') === 'Services|Staff and hours', 'Set up has only Services and Staff and hours: ' + tabs.join(', '));
  const page = await pg.innerText('main, body');
  check(!/vehicle|space/i.test(page), 'no mention of vehicles or spaces on Set up');
  await pg.click('details.more summary');
  check(!(await pg.$('select[name=needs]')), 'no "Who or what it takes" choice');
  await pg.fill('input[name=name]', 'Call Out Fee'); await pg.check('input[name=visit][value="1"]'); await pg.fill('input[name=price]', '40'); await pg.click('button:has-text("Add service")'); await pg.waitForTimeout(800);
  await pg.selectOption('select[name=user]', { label: 'Alex Owner' }); await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(700);
  check(sql("select string_agg(kind,',') from bk_service_needs") === 'staff', 'new service is saved as staff only');
  await pg.goto('http://127.0.0.1:8098/bookings/#services?t=rooms'); await pg.waitForTimeout(500);
  check(!(await pg.$('select[name=kind]')) && (await pg.$('input[name=name]')) !== null, 'the old Spaces and vehicles link just opens Services');

  // an older service set to need a vehicle (as the owner's was), with no vehicle
  sql("insert into bk_service_needs (service_id, kind, qty) select id, 'vehicle', 1 from bk_services");
  const wed = await pg.evaluate(() => { const d = new Date(); do { d.setDate(d.getDate() + 1); } while (d.getDay() !== 3); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
  await pg.goto('http://127.0.0.1:8098/bookings/'); await pg.reload(); await pg.waitForSelector('.head h1');
  await pg.goto(`http://127.0.0.1:8098/bookings/#new?d=${wed}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(900);
  const msg = await pg.innerText('body');
  check(/press Save/.test(msg), 'old vehicle service: says how to fix it (' + ((msg.match(/[^\n]*press Save[^\n]*/) || [''])[0].trim()) + ')');
  await pg.goto('http://127.0.0.1:8098/bookings/#services'); await pg.waitForTimeout(500); await pg.click('a:has-text("Edit")'); await pg.waitForTimeout(300);
  await pg.click('form button.pri:has-text("Save")'); await pg.waitForTimeout(900);
  check(sql("select string_agg(kind,',') from bk_service_needs") === 'staff', 'pressing Save makes it staff only');

  await pg.goto(`http://127.0.0.1:8098/bookings/#new?d=${wed}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(900);
  await pg.fill('#bkat', '10:00'); await pg.fill('#bkname', 'James Wilson'); await pg.click('text=Confirm booking'); await pg.waitForTimeout(1500);
  const err = (await pg.$('.errbox')) ? (await pg.innerText('.errbox')).replace(/\s+/g, ' ') : '';
  check(!err, 'books after the fix' + (err ? ': ' + err : ''));
  check(!errs.length, 'no page errors ' + JSON.stringify(errs));
  await pg.setViewportSize({ width: 390, height: 844 }); await pg.goto('http://127.0.0.1:8098/bookings/#services'); await pg.waitForTimeout(600);
  await pg.screenshot({ path: '/tmp/bk2/phone-setup-simple.png' });
  await br.close(); console.log(fail.length ? `${fail.length} FAILED` : 'ALL PASSED'); process.exit(fail.length ? 1 : 0);
})();
