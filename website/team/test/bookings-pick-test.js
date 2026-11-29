const { chromium, devices } = require('playwright');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (sub) => `${b64({ alg: 'none' })}.${b64({ sub, role: 'authenticated', exp: 4102444800 })}.x`;
(async () => {
  const br = await chromium.launch(); const pg = await (await br.newContext({ ...devices['iPhone 13'], timezoneId: 'Australia/Adelaide' })).newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  const B = 'http://127.0.0.1:8098/bookings/';
  await pg.goto(B); await pg.evaluate((s) => localStorage.setItem('riyeser.team.session', s), JSON.stringify({ access_token: tok('11111111-1111-1111-1111-111111111111'), refresh_token: 'r', token_type: 'bearer', expires_in: 3600000, expires_at: 4102444800, user: { id: '11111111-1111-1111-1111-111111111111', email: 'a@b.c' } }));
  await pg.reload(); await pg.waitForSelector('.head h1');
  await pg.goto(`${B}#services`); await pg.waitForSelector('input[name=name]'); await pg.fill('input[name=name]', 'Call Out Fee'); await pg.check('input[name=visit][value="1"]'); await pg.fill('input[name=price]', '40'); await pg.click('button:has-text("Add service")'); await pg.waitForTimeout(800);
  await pg.selectOption('select[name=user]', { label: 'Alex Owner' }); await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(700);
  await pg.goto(`${B}#services?t=staff`); await pg.waitForTimeout(400); await pg.selectOption('select[name=user]', { label: 'Sam Tech' }); await pg.check('input[name=day][value="6"]'); await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(700);
  await pg.goto(`${B}#new`); await pg.waitForSelector('.days'); await pg.waitForTimeout(500);
  const days = await pg.$$('.days a.day'); console.log('day buttons:', days.length, '| first:', (await days[0].innerText()).replace(/\s+/g, ' '));
  // tap the next Monday
  const mon = await pg.evaluate(() => { const d = new Date(); do { d.setDate(d.getDate() + 1); } while (d.getDay() !== 1); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
  await pg.click(`.days a.day[href*="d=${mon}"]`); await pg.waitForTimeout(1500);
  console.log('people shown:', (await pg.$$eval('.arow .who b', (x) => x.map((e) => e.textContent))).join(', '), '| times each:', (await pg.$$eval('.arow', (r) => r.map((x) => x.querySelectorAll('a.time').length))).join(', '));
  await pg.screenshot({ path: '/tmp/bk2/phone-new.png', fullPage: false }); await pg.evaluate(() => document.querySelector('.days').scrollIntoView()); await pg.screenshot({ path: '/tmp/bk2/phone-new2.png' });
  // tap Sam's 10:00
  await pg.click('.arow:has-text("Sam Tech") a.time:has-text("10:00")'); await pg.waitForTimeout(600);
  console.log('chosen:', await pg.inputValue('#bkat'), '| who:', await pg.$eval('#bkwho', (s) => s.options[s.selectedIndex].text));
  await pg.fill('#bkname', 'James Wilson'); await pg.click('text=Confirm booking'); await pg.waitForTimeout(1200);
  console.log('result:', (await pg.$('.errbox')) ? await pg.innerText('.errbox') : 'BOOKED ' + await pg.textContent('.head h1'), '|', (await pg.innerText('.kv')).includes('Sam Tech'));
  await pg.goto(`${B}#new?d=${mon}`); await pg.waitForTimeout(1500); console.log("Sam's 10:00 now gone:", !(await pg.$('.arow:has-text("Sam Tech") a.time:has-text("10:00")')));
  console.log('menu badge text:', (await pg.$$eval('.side .nav a', (a) => a.map((x) => x.textContent.trim()))).join(' | '), errs); await br.close();
})();
