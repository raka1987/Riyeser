// Riyeser Bookings on a phone (390 px wide): the menu button opens the menu; set up a service that needs a vehicle by
// mistake is no longer possible (no vehicle: no 'and a vehicle' choice), then book. Same set-up as bookings-live-test.js.
const { chromium, devices } = require('playwright');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (sub) => `${b64({ alg: 'none' })}.${b64({ sub, role: 'authenticated', exp: 4102444800 })}.x`;
(async () => {
  const br = await chromium.launch(); const ctx = await br.newContext({ ...devices['iPhone 13'], timezoneId: 'Australia/Adelaide' }); const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  const B = 'http://127.0.0.1:8098/bookings/';
  await pg.goto(B); await pg.evaluate((s) => localStorage.setItem('riyeser.team.session', s), JSON.stringify({ access_token: tok('11111111-1111-1111-1111-111111111111'), refresh_token: 'r', token_type: 'bearer', expires_in: 3600000, expires_at: 4102444800, user: { id: '11111111-1111-1111-1111-111111111111', email: 'a@b.c' } }));
  await pg.reload(); await pg.waitForSelector('.head h1');
  const menu = async (label) => { await pg.click('.menubtn'); await pg.waitForSelector('.side a:has-text("' + label + '")', { state: 'visible' }); await pg.click('.side a:has-text("' + label + '")'); await pg.waitForTimeout(500); };
  console.log('menu hidden at first:', !(await pg.isVisible('.side')), '| avatar:', await pg.textContent('.top .av'));
  await menu('Set up'); console.log('opened:', await pg.textContent('.head h1'), '| menu closed again:', !(await pg.isVisible('.side')));
  await pg.fill('input[name=name]', 'Call Out Fee'); await pg.check('input[name=visit][value="1"]'); await pg.click('details.more summary'); await pg.fill('input[name=after]', '60'); console.log('no "and a vehicle" choice without a vehicle:', !(await pg.$('select[name=needs]'))); await pg.click('button:has-text("Add service")'); await pg.waitForTimeout(800);
  await pg.selectOption('select[name=user]', { label: 'Alex Owner' }); await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(700);
  const mon = await pg.evaluate(() => { const d = new Date(); do { d.setDate(d.getDate() + 1); } while (d.getDay() !== 1); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
  await menu('Set up'); console.log('service list:', (await pg.innerText('table')).split('\n').slice(1, 2).join(' '));
  await pg.click('.side a.newbtn', { force: true }).catch(async () => { await pg.click('.menubtn'); await pg.click('.side a.newbtn'); });
  await pg.goto(`${B}#new?d=${mon}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(900);
  console.log('free times now:', (await pg.$$('.times a.time')).length);
  await pg.fill('#bkat', '10:03'); await pg.fill('#bkname', 'James Wilson'); await pg.click('text=Confirm booking'); await pg.waitForTimeout(1200);
  console.log('result:', (await pg.$('.errbox')) ? await pg.innerText('.errbox') : 'BOOKED ' + await pg.textContent('.head h1'));
  await pg.screenshot({ path: '/tmp/bk2/phone-booked.png' });
  await pg.click('.menubtn'); await pg.waitForTimeout(300); await pg.screenshot({ path: '/tmp/bk2/phone-menu.png' });
  console.log('menu:', (await pg.$$eval('.side .nav a', (a) => a.map((x) => x.textContent.trim()))).join(' | '));
  await pg.click('.side a:has-text("Set up")'); await pg.waitForTimeout(400); await pg.click('tr.click:has-text("Call Out Fee")'); await pg.waitForTimeout(400);
  await pg.evaluate(() => document.querySelector('form h2').scrollIntoView()); await pg.screenshot({ path: '/tmp/bk2/phone-service.png' });
  await pg.click('.menubtn'); await pg.click('.side a:has-text("Settings")'); await pg.waitForTimeout(400); await pg.screenshot({ path: '/tmp/bk2/phone-settings.png' });
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); console.log('scrolls sideways:', wide, '| errors:', errs); await br.close();
})();
