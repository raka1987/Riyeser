// Riyeser Bookings on the live calendar, end to end in a browser, against a local test database:
//   createdb t_live; psql -d t_live -f test/supabase-stub.sql -f team-chat.sql -f /path/to/setup (create_team 'Test Plumbing' as
//   11111111-…, join_team as Sam 22222222-…); python3 test/fake-supabase.py t_live website/team 8098; node test/bookings-live-test.js
const { chromium } = require('playwright');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (sub) => `${b64({ alg: 'none' })}.${b64({ sub, role: 'authenticated', exp: 4102444800 })}.x`;
const sess = (sub, email) => JSON.stringify({ access_token: tok(sub), refresh_token: 'r', token_type: 'bearer', expires_in: 3600000, expires_at: 4102444800, user: { id: sub, email, aud: 'authenticated', role: 'authenticated' } });
(async () => {
  const br = await chromium.launch(); const errs = [];
  const open = async (sub, email) => { const ctx = await br.newContext({ viewport: { width: 1400, height: 1300 } }); const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => d.accept());
    await pg.goto('http://127.0.0.1:8098/bookings/'); await pg.evaluate((s) => localStorage.setItem('riyeser.team.session', s), sess(sub, email)); await pg.reload(); return pg; };
  const say = async (pg, l) => console.log(l, (await pg.$('.errbox')) ? 'REFUSED: ' + await pg.textContent('.errbox') : 'OK');
  const alex = await open('11111111-1111-1111-1111-111111111111', 'alex@test.example');
  await alex.waitForSelector('.head h1', { timeout: 15000 }); console.log('opened:', await alex.textContent('.head h1'), '|', (await alex.textContent('.note')).slice(0, 80));
  // set up: a service at the customer's address, and Sam's hours Mon-Sun 08:00-17:00 (so any test day works)
  await alex.goto('http://127.0.0.1:8098/bookings/#services'); await alex.waitForSelector('form'); 
  await alex.fill('input[name=name]', 'Plumbing call-out'); await alex.check('input[name=visit][value="1"]'); await alex.click('details.more summary'); await alex.fill('input[name=travel]', '30'); await alex.fill('input[name=after]', '15'); await alex.fill('input[name=price]', '85');
  await alex.click('button:has-text("Add service")'); await alex.waitForTimeout(800); await say(alex, 'add service:');
  await alex.goto('http://127.0.0.1:8098/bookings/#services?t=staff'); await alex.waitForSelector('select[name=user]');
  await alex.selectOption('select[name=user]', { label: 'Sam Tech' }); for (const d of ['0', '6']) await alex.check(`input[name=day][value="${d}"]`);
  await alex.click('button:has-text("Add staff")'); await alex.waitForTimeout(800); await say(alex, 'add staff:'); console.log('  staff list:', (await alex.innerText('table')).replace(/\s+/g, ' ').slice(0, 120));
  // book at 14:07 tomorrow with Sam, then again at 14:30 (refused: travel), then move, then status, then cancel with fee
  const day = await alex.evaluate(() => { const d = new Date(Date.now() + 864e5); return d.toISOString().slice(0, 10); });
  await alex.goto(`http://127.0.0.1:8098/bookings/#new?d=${day}`); await alex.waitForSelector('#bkat'); await alex.waitForTimeout(800);
  console.log('  free times shown:', (await alex.$$('.times a.time')).length);
  await alex.fill('#bkat', '14:07'); await alex.fill('#bkname', 'Mere Waqa'); await alex.fill('#bkcompany', 'Waqa Supplies'); await alex.fill('#bkphone', '+679 999 1234'); await alex.fill('#bkemail', 'mere@waqa.example');
  await alex.click('text=Confirm booking'); await alex.waitForSelector('.head h1:has-text("BK-")', { timeout: 10000 }); console.log('booked:', await alex.textContent('.head h1'), '|', (await alex.textContent('.head h1 + p')).trim());
  const url = alex.url();
  await alex.goto(`http://127.0.0.1:8098/bookings/#new?d=${day}`); await alex.waitForSelector('#bkat'); await alex.fill('#bkat', '14:30'); await alex.fill('#bkname', 'Clash'); await alex.click('text=Confirm booking'); await alex.waitForSelector('.errbox', { timeout: 8000 }); await say(alex, 'same time again:');
  // Sam, on another computer, sees it straight away (after load)
  const sam = await open('22222222-2222-2222-2222-222222222222', 'sam@test.example'); await sam.goto(`http://127.0.0.1:8098/bookings/#calendar?d=${day}`); await sam.waitForSelector('.calgrid', { timeout: 15000 });
  console.log('Sam sees:', (await sam.$$eval('.ev[data-id]', (x) => x.map((e) => e.innerText.replace(/\s+/g, ' ')))).join(' | '));
  await alex.goto(url); await alex.waitForSelector('#mvt'); await alex.fill('#mvt', '09:00'); await alex.click('button:has-text("Move")'); await alex.waitForTimeout(800); await say(alex, 'move to 9:00:');
  console.log('  now:', (await alex.textContent('.head h1 + p')).trim());
  await alex.click('button.pri:has-text("Acknowledged")'); await alex.waitForTimeout(600); await alex.click('button.pri:has-text("On my way")'); await alex.waitForTimeout(600);
  console.log('  status:', await alex.textContent('.head .row'));
  await alex.screenshot({ path: '/tmp/bk2/live-booking.png', fullPage: true });
  // edit the customer
  await alex.click('a:has-text("Edit details")'); await alex.waitForSelector('form input[name=company]'); await alex.fill('input[name=email]', 'accounts@waqa.example'); await alex.click('form button.pri'); await alex.waitForTimeout(800);
  console.log('customers:', (await alex.innerText('table')).replace(/\s+/g, ' ').slice(0, 160));
  await alex.goto(url); await alex.waitForSelector('button:has-text("Cancel booking")'); await alex.click('button:has-text("Cancel booking")'); await alex.check('#cxfee'); await alex.click('#cxgo'); await alex.waitForTimeout(900);
  console.log('after cancel with fee:', await alex.textContent('.head .row'));
  await alex.goto(`http://127.0.0.1:8098/bookings/#calendar?d=${day}`); await alex.waitForTimeout(800); await alex.screenshot({ path: '/tmp/bk2/live-calendar.png' });
  console.log('errors:', errs); await br.close();
})().catch((e) => { console.log('FAILED', e.message); process.exit(1); });
