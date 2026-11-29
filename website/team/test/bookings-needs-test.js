const { chromium } = require('playwright');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (sub) => `${b64({ alg: 'none' })}.${b64({ sub, role: 'authenticated', exp: 4102444800 })}.x`;
(async () => {
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1400, height: 1300 }, timezoneId: 'Australia/Adelaide' }); const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto('http://127.0.0.1:8098/bookings/'); await pg.evaluate((s) => localStorage.setItem('riyeser.team.session', s), JSON.stringify({ access_token: tok('11111111-1111-1111-1111-111111111111'), refresh_token: 'r', token_type: 'bearer', expires_in: 3600000, expires_at: 4102444800, user: { id: '11111111-1111-1111-1111-111111111111', email: 'a@b.c' } }));
  await pg.reload(); await pg.waitForSelector('.head h1');
  await pg.goto('http://127.0.0.1:8098/bookings/#services'); await pg.waitForSelector('input[name=name]'); await pg.fill('input[name=name]', 'Call Out Fee'); await pg.check('input[name=visit][value="1"]'); await pg.click('details.more summary'); await pg.fill('input[name=after]', '60'); await pg.fill('input[name=price]', '40');
  await pg.selectOption('select[name=needs]', process.argv[2] || 'staff,vehicle'); await pg.click('button:has-text("Add service")'); await pg.waitForTimeout(800);
  await pg.selectOption('select[name=user]', { label: 'Alex Owner' }); await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(700);
  if (process.argv[3] === 'edit') { await pg.goto('http://127.0.0.1:8098/bookings/#services'); await pg.waitForTimeout(500); await pg.click('a:has-text("Edit")'); await pg.waitForSelector('select[name=needs]');
    console.log('   service list before:', (await pg.innerText('table')).split('\n')[1]); await pg.selectOption('select[name=needs]', 'staff'); await pg.click('form button.pri:has-text("Save")'); await pg.waitForTimeout(800);
    console.log('   service list after:', (await pg.innerText('table')).split('\n')[1]); }
  else if (process.argv[3]) { await pg.goto('http://127.0.0.1:8098/bookings/#services?t=rooms'); await pg.waitForSelector('select[name=kind]'); await pg.fill('form input[name=name]', 'Van 1'); await pg.selectOption('select[name=kind]', 'vehicle'); await pg.click('form button.pri'); await pg.waitForTimeout(700); }
  const wed = await pg.evaluate(() => { const d = new Date(); do { d.setDate(d.getDate() + 1); } while (d.getDay() !== 3); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
  const sid = await pg.evaluate(() => (document.querySelector('a[href*="edit="]') || {}).href || '');
  await pg.goto(`http://127.0.0.1:8098/bookings/#new?d=${wed}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(900);
  console.log('needs', process.argv[2], '| free list:', (await pg.textContent('.times')).trim().slice(0, 140));
  await pg.fill('#bkat', '10:56'); await pg.fill('#bkname', 'James Wilson'); await pg.click('text=Confirm booking'); await pg.waitForTimeout(1500);
  console.log('   result:', (await pg.$('.errbox')) ? (await pg.innerText('.errbox')).replace(/\s+/g, ' ') : 'BOOKED ' + await pg.textContent('.head h1'));
  console.log('   errors:', errs); await br.close();
})();
