// Riyeser Bookings release fixes, end to end in a browser (handover BK-01 … BK-13), against the local test database.
//   Office (signed in as the made-up owner Alex): publish the booking page (link, QR), Convert to Sale, emails, safe
//   names, unfinished screens hidden, phone layout. Public page (no account, riyeser.com/book/<address>): book with a
//   business name and an address, "time just gone", the customer's own link, cancel, Add to calendar.
// Fresh database first (../../reset.sh in the test kit, or /tmp/fakesb/reset.sh), and `node website/build.mjs` once
// (for the booking page shell). Run: node website/team/test/bookings-release-e2e-test.js
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const http = require('http'); const fs = require('fs'); const path = require('path');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (sub) => `${b64({ alg: 'none' })}.${b64({ sub, role: 'authenticated', exp: 4102444800 })}.x`;
const sql = (q) => execSync(`psql -qtA -d ${process.env.DB || 't_live'} -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
const fail = []; const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fail.push(what); };
const SHOTS = process.env.SHOTS || path.join(__dirname, '..', '..', '..', 'screenshots'); fs.mkdirSync(SHOTS, { recursive: true });
const APP = 'http://127.0.0.1:8098/bookings/';
const ALEX = '11111111-1111-1111-1111-111111111111';

// the booking page as riyeser.com serves it, pointed at the local engine (no CSP: the test server is on another port)
const WEB = path.join(__dirname, '..', '..');
const shell = fs.readFileSync(path.join(WEB, 'public', 'book', 'index.html'), 'utf8').replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
const bookJs = fs.readFileSync(path.join(WEB, 'book', 'book.js'), 'utf8').replace("'__RIYESER_REST__'", '"http://127.0.0.1:8098/rest/v1"').replace("'__RIYESER_ANON__'", '"test"')
  .replace("'__RIYESER_API__'", '"http://127.0.0.1:18733/api"');
const site = http.createServer((q, r) => { const u = q.url.split('?')[0];
  if (u.startsWith('/book/book.js')) { r.writeHead(200, { 'Content-Type': 'text/javascript' }); return r.end(bookJs); }
  if (u.startsWith('/book/book.css')) { r.writeHead(200, { 'Content-Type': 'text/css' }); return r.end(fs.readFileSync(path.join(WEB, 'book', 'book.css'))); }
  // the PC program's booking API, for a business that isn't on it: "not found" (as the real one answers)
  if (u.startsWith('/api/')) { r.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); return r.end(JSON.stringify({ error: { code: 'page_not_found', message: 'This business isn\'t taking online bookings here.' } })); }
  if (u.startsWith('/book')) { r.writeHead(200, { 'Content-Type': 'text/html' }); return r.end(shell); }
  r.writeHead(404); r.end(); }).listen(18733);

(async () => {
  const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 1300, height: 1100 }, timezoneId: 'Pacific/Fiji' }); const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); let dialogs = 0; pg.on('dialog', (d) => { if (/alert|xss/i.test(d.message())) dialogs++; d.accept(); });
  await pg.goto(APP); await pg.evaluate((s) => localStorage.setItem('riyeser.team.session', s), JSON.stringify({ access_token: tok(ALEX), refresh_token: 'r', token_type: 'bearer', expires_in: 3600000, expires_at: 4102444800, user: { id: ALEX, email: 'alex@example.test' } }));
  await pg.reload(); await pg.waitForSelector('.head h1');
  sql("update workspaces set status = 'active'");

  // set up: Fiji time, a call-out, Alex works every day 08:00-17:00
  await pg.goto(APP + '#reports'); await pg.waitForTimeout(800); await pg.selectOption('select[aria-label="Time zone"]', 'Pacific/Fiji'); await pg.waitForTimeout(1200);
  await pg.goto(APP + '#services'); await pg.waitForSelector('input[name=name]'); await pg.fill('input[name=name]', 'Plumbing call-out'); await pg.check('input[name=visit][value="1"]'); await pg.fill('input[name=price]', '150'); await pg.click('button:has-text("Add service")'); await pg.waitForTimeout(900);
  await pg.selectOption('select[name=user]', { label: 'Alex Owner' }); for (const d of ['0', '6']) { const b = await pg.$(`input[name=day][value="${d}"]`); if (b) await b.check(); }
  await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(900);

  // BK-10: unfinished screens can't be opened when signed in
  for (const h of ['public', 'integrations', 'team', 'online', 'mobile', 'availability']) { await pg.goto(APP + '#' + h); await pg.waitForTimeout(250);
    const t = await pg.innerText('main, #root'); check(!/Demo Owner|John Tui|Harbour|API key|Webhook/.test(t) && /Overview|Today/i.test(t), `#${h} shows the real overview, not a demo screen`); }
  // BK-11: a crafted link can't put script into the page
  await pg.goto(APP + "#new?d=2026-01-01'%3Balert(1)%2F%2F&at=x\"><img src=x onerror=alert(1)>&mins=1;alert(1)"); await pg.waitForTimeout(600);
  check(!(await pg.$('img[src=x]')), 'a crafted link puts no markup into the page');

  // BK-01 / BK-03 / BK-13: the booking page settings
  await pg.goto(APP + '#reports'); await pg.waitForSelector('#pg_slug');
  check(/Draft|Not published/.test(await pg.innerText('#bkpage')), 'not live until published');
  await pg.fill('#pg_slug', 'Test Plumbing Suva'); await pg.selectOption('#pg_confirm_mode', 'instant'); await pg.selectOption('#pg_currency', 'FJD'); await pg.fill('#pg_notice_minutes', '0');
  await pg.click('button:has-text("Save and publish")'); await pg.waitForTimeout(1500);
  const pageTxt = await pg.innerText('#bkpage');
  check(/Live: taking bookings/.test(pageTxt) && /riyeser\.com\/book\/test-plumbing-suva/.test(pageTxt), 'published: Live, with its address');
  check(!!(await pg.$('#pgqr svg')), 'a real QR code for the address');
  const qrOk = await pg.evaluate(() => { const q = window.qrcode(0, 'M'); q.addData('https://riyeser.com/book/test-plumbing-suva'); q.make(); const t = document.createElement('div'); t.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); return document.querySelector('#pgqr').innerHTML === t.innerHTML; });
  check(qrOk, 'the QR encodes exactly that address');
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']); await pg.click('#pgcopy'); await pg.waitForTimeout(300);
  check(await pg.evaluate(() => navigator.clipboard.readText()) === 'https://riyeser.com/book/test-plumbing-suva', 'Copy link copies the real address');
  await pg.reload(); await pg.waitForSelector('#pg_currency'); check(await pg.inputValue('#pg_currency') === 'FJD' && await pg.inputValue('#pg_confirm_mode') === 'instant', 'settings survive a reload');
  await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(300);
  check(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'settings: no sideways scroll on a phone');
  await pg.screenshot({ path: path.join(SHOTS, 'release-settings-phone.png'), fullPage: true }); await pg.setViewportSize({ width: 1300, height: 1100 });

  // BK-02: the public page (a separate browser: no account, nothing stored)
  const pub = await br.newContext({ ...devices['iPhone 13'], timezoneId: 'Australia/Adelaide' }); const pp = await pub.newPage(); const perr = []; pp.on('pageerror', (e) => perr.push(e.message)); pp.on('dialog', (d) => d.accept());
  await pp.goto('http://127.0.0.1:18733/book/test-plumbing-suva'); await pp.waitForSelector('[data-svc]', { timeout: 15000 });
  const ptxt = await pp.innerText('body');
  check(/Test Plumbing/.test(ptxt) && /Plumbing call-out/.test(ptxt) && /FJD|F\$/.test(ptxt), 'public page: the business, its service and FJD price');
  check(!/Alex Owner|alex@example/.test(ptxt), 'public page: no private staff details (first names only)');
  await pp.click('[data-svc]'); await pp.waitForTimeout(400);
  if (await pp.$('[data-staff=""]')) { await pp.click('[data-staff=""]'); }
  await pp.waitForSelector('[data-day]:not([disabled])', { timeout: 15000 }); await pp.waitForTimeout(1200); const n1 = await pp.locator('[data-day]:not([disabled])').count(); await pp.locator('[data-day]:not([disabled])').nth(Math.min(2, n1 - 1)).click();
  await pp.waitForSelector('[data-slot]'); const slotTxt = await pp.innerText('[data-slot] >> nth=0'); await pp.click('[data-slot] >> nth=0'); await pp.waitForSelector('#f-company');
  check(!!(await pp.$('#f-address')), 'a call-out asks for the address');
  await pp.click('#send'); await pp.waitForTimeout(400);
  check(/name or your business name/.test(await pp.innerText('main')) && /address we should come to/.test(await pp.innerText('main')), 'missing details are explained');
  await pp.fill('#f-company', 'Food Villa'); await pp.fill('#f-phone', '+679 700 0000'); await pp.fill('#f-email', 'orders@foodvilla.example'); await pp.fill('#f-address', '12 Queens Road, Nadi');
  await pp.click('#send'); await pp.waitForSelector('#donehead', { timeout: 15000 });
  const done = await pp.innerText('main');
  check(/Booking confirmed/.test(done) && /BK-/.test(done), 'instant mode: confirmed with a reference');
  const manage = await pp.getAttribute('.done a[href*="?m="]', 'href'); check(!!manage, 'the customer gets their own link');
  const [dl] = await Promise.all([pp.waitForEvent('download'), pp.click('[data-a=ics]')]); const ics = fs.readFileSync(await dl.path(), 'utf8');
  check(/BEGIN:VEVENT/.test(ics) && /DTSTART:\d{8}T\d{6}Z/.test(ics) && /Food|Plumbing call-out/.test(ics), 'Add to calendar gives a calendar file (UTC times)');
  check(sql("select count(*) from bk_bookings where source = 'web' and site_address = '12 Queens Road, Nadi'") === '1', 'the booking is in the business\'s calendar');
  check(sql("select name || '|' || company from bk_customers where company = 'Food Villa'") === 'Food Villa|Food Villa', 'business name alone is enough');
  // the same time for a second customer: gone
  const p2 = await pub.newPage(); await p2.goto('http://127.0.0.1:18733/book/test-plumbing-suva'); await p2.waitForSelector('[data-svc]'); await p2.click('[data-svc]');
  if (await p2.$('[data-staff=""]')) await p2.click('[data-staff=""]');
  await p2.waitForSelector('[data-day]:not([disabled])'); await p2.waitForTimeout(1200); const n2 = await p2.locator('[data-day]:not([disabled])').count(); await p2.locator('[data-day]:not([disabled])').nth(Math.min(2, n2 - 1)).click(); await p2.waitForSelector('[data-slot]');
  check((await p2.innerText('.times')).split('\n')[0] !== slotTxt, 'a booked time is no longer offered');
  // the customer's link: see it, cancel it (before the cut-off)
  await pp.goto(manage); await pp.waitForSelector('#msghead'); const mt = await pp.innerText('main');
  check(/Your booking with Test Plumbing/.test(mt) && /Confirmed/.test(mt) && /12 Queens Road/.test(mt), 'their link shows only their booking');
  await pp.click('[data-a=cancel-booking]'); await pp.waitForTimeout(1500); check(/Cancelled/.test(await pp.innerText('main')), 'cancelled online');
  await pp.goto('http://127.0.0.1:18733/book/test-plumbing-suva?m=' + 'a'.repeat(48)); await pp.waitForTimeout(1200);
  check(/couldn.t find that booking/i.test(await pp.innerText('main')), 'a made-up link finds nothing');
  check(await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'public page: no sideways scroll on a phone');
  check(!perr.length, 'public page: no errors ' + JSON.stringify(perr));
  await pp.goto('http://127.0.0.1:18733/book/test-plumbing-suva'); await pp.waitForSelector('[data-svc]'); await pp.screenshot({ path: path.join(SHOTS, 'release-public-phone.png'), fullPage: true });
  // unpublished: no bookings
  await pg.goto(APP + '#reports'); await pg.waitForSelector('#pg_slug'); await pg.click('button:has-text("Unpublish")'); await pg.waitForTimeout(1200);
  await pp.goto('http://127.0.0.1:18733/book/test-plumbing-suva'); await pp.waitForTimeout(1500);
  check(/isn.t taking online bookings/i.test(await pp.innerText('body')), 'unpublished: the page takes no bookings');

  // BK-11: names with quotes and markup, and long text, show as text
  const wed = await pg.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 4); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
  const evil = `O'Brien "<img src=x onerror=alert('xss')>" ${'Ŵ'.repeat(60)}`;
  await pg.goto(`${APP}#new?d=${wed}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(800);
  await pg.fill('#bkat', '09:00'); await pg.fill('#bkname', evil.slice(0, 110)); await pg.fill('#bkwhere', '"><script>alert(1)</script>'); await pg.click('text=Confirm booking'); await pg.waitForTimeout(1800);
  check(/#booking\//.test(pg.url()), 'booked with a hostile name'); const jobUrl = pg.url(); const jobId = jobUrl.split('booking/')[1];
  check(dialogs === 0 && !(await pg.$('img[src=x]')) && (await pg.innerText('h1')).includes("O'Brien \"<img"), 'the name shows as text: no script ran');
  await pg.goto(APP + '#customers'); await pg.waitForTimeout(600); check(dialogs === 0 && !(await pg.$('img[src=x]')), 'customer list: shown as text');

  // BK-06 / BK-07: Convert to Sale
  await pg.goto(jobUrl); await pg.waitForTimeout(800);
  await pg.waitForSelector('#cvgo'); await pg.fill('#cvamt', ''); await pg.click('#cvgo'); await pg.waitForTimeout(1200);
  let bill = await pg.innerText('#bkbill'); check(/Sent to POS/.test(bill) && /not priced/.test(bill) && /Nothing is billed yet/.test(bill), 'Convert to Sale: sent to POS, unpriced, not billed: ' + bill.replace(/\s+/g, ' '));
  check(sql(`select bill_state from bk_bookings where id = '${jobId}'`) !== 'billed', 'converting isn\'t billing');
  await pg.click('button:has-text("Take it back")'); await pg.waitForTimeout(1000);
  await pg.check('input[name=cvdest][value=invoices]'); await pg.fill('#cvamt', '150'); await pg.click('#cvgo'); await pg.waitForTimeout(1200);
  bill = await pg.innerText('#bkbill'); check(/Sent to Invoices/.test(bill) && /FJD \$150\.00/.test(bill), 'converted to Invoices with FJD 150.00');
  // the PC answers (Riyeser Central relays it): a draft, then the issued invoice's own number
  const cid = sql(`select id from bk_conversions where booking_id = '${jobId}' and state = 'requested'`);
  const asAlex = (q) => sql(`set role authenticated; select set_config('request.jwt.claim.sub', '${ALEX}', false); ${q}`);
  asAlex(`select public.bk_conversion_report('${cid}', 'draft', 'INV-DRAFT-3')`); await pg.reload(); await pg.waitForTimeout(1500);
  check(/Draft linked/.test(await pg.innerText('#bkbill')) && sql(`select bill_state from bk_bookings where id = '${jobId}'`) !== 'billed', 'Draft linked, still not billed');
  asAlex(`select public.bk_conversion_report('${cid}', 'billed', 'INV-0042', 'unpaid')`); await pg.reload(); await pg.waitForTimeout(1500);
  check(/Billed/.test(await pg.innerText('#bkbill')) && /INV-0042/.test(await pg.innerText('#bkbill')) && /Unpaid/.test(await pg.innerText('#bkbill')), 'Billed with the invoice\'s number, unpaid');
  // BK-05: emails shown honestly
  const mail = await pg.innerText('#bkmail'); check(/waiting to send|No email address/.test(mail) && !/: sent/.test(mail), 'emails: shown as waiting, never as sent by itself: ' + mail.replace(/\s+/g, ' '));
  await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(300);
  check(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'booking page: no sideways scroll on a phone');
  await pg.screenshot({ path: path.join(SHOTS, 'release-booking-phone.png'), fullPage: true });
  check(!errs.length, 'office: no page errors ' + JSON.stringify(errs));
  await br.close(); site.close();
  console.log(fail.length ? `${fail.length} FAILED` : 'ALL PASSED'); process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); site.close(); process.exit(1); });
