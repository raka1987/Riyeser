// The Bookings list (owner, 30 Nov 2026: "confirmed booking not showing"): a booking for a later day shows under
// Upcoming (and its day on the calendar), not only today's. Fresh database first (/tmp/fakesb/reset.sh).
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (sub) => `${b64({ alg: 'none' })}.${b64({ sub, role: 'authenticated', exp: 4102444800 })}.x`;
const fail = []; const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fail.push(what); };
const APP = 'http://127.0.0.1:8098/bookings/'; const ALEX = '11111111-1111-1111-1111-111111111111';
(async () => {
  const br = await chromium.launch(); const pg = await (await br.newContext({ viewport: { width: 1300, height: 1000 }, timezoneId: 'Australia/Adelaide' })).newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(APP); await pg.evaluate((s) => localStorage.setItem('riyeser.team.session', s), JSON.stringify({ access_token: tok(ALEX), refresh_token: 'r', token_type: 'bearer', expires_in: 3600000, expires_at: 4102444800, user: { id: ALEX, email: 'a@b.c' } }));
  await pg.reload(); await pg.waitForSelector('.head h1');
  await pg.goto(APP + '#services'); await pg.waitForSelector('input[name=name]'); await pg.fill('input[name=name]', 'Call out'); await pg.click('button:has-text("Add service")'); await pg.waitForTimeout(800);
  await pg.selectOption('select[name=user]', { label: 'Alex Owner' }); for (const d of ['0', '6']) { const x = await pg.$(`input[name=day][value="${d}"]`); if (x) await x.check(); }
  await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(800);
  const day = await pg.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 4); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
  await pg.goto(`${APP}#new?d=${day}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(900);
  await pg.fill('#bkat', '11:00'); await pg.fill('#bkname', 'Grf'); await pg.fill('#bkcompany', 'Arknet Fiji'); await pg.click('text=Confirm booking'); await pg.waitForTimeout(1500);
  const ref = (await pg.innerText('h1')).split(' ')[0];
  await pg.goto(APP + '#bookings'); await pg.waitForTimeout(500);
  check(!(await pg.innerText('table')).includes(ref) && /Upcoming shows the days ahead/.test(await pg.innerText('table')), 'Today: not there (it\'s Friday), and says where to look');
  await pg.goto(APP + '#bookings?f=upcoming'); await pg.waitForTimeout(500);
  check((await pg.innerText('table')).includes(ref) && (await pg.innerText('table')).includes('Grf'), `Upcoming: ${ref} is there`);
  await pg.goto(APP + '#bookings?f=unassigned'); await pg.waitForTimeout(300); check(!(await pg.innerText('table')).includes(ref), 'Unassigned: not there (it has someone)');
  await pg.goto(`${APP}#calendar?v=day&d=${day}`); await pg.waitForTimeout(500); check((await pg.innerText('main, #root')).includes('Grf'), 'on its day in the calendar');
  await pg.goto(`${APP}#calendar?v=week&d=${day}`); await pg.waitForTimeout(500); check((await pg.innerText('main, #root')).includes('Grf'), 'in its week');
  check(!errs.length, 'no page errors ' + JSON.stringify(errs));
  await br.close(); console.log(fail.length ? `${fail.length} FAILED` : 'ALL PASSED'); process.exit(fail.length ? 1 : 0);
})();
