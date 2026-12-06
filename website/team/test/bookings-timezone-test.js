// The front desk's PC in another time zone from the business (4 Dec 2026): a time later today, in the business's own time,
// books; it isn't refused as "already passed" because the PC's clock is hours ahead. The calendar's red "now" line is at
// the business's time too, and "today" is the business's day. Fresh DB: bash test/bookings-e2e.sh (or `bookings-e2e.sh reset`, then run this by hand).
const { chromium } = require('playwright');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (sub) => `${b64({ alg: 'none' })}.${b64({ sub, role: 'authenticated', exp: 4102444800 })}.x`;
const fail = []; const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fail.push(what); };
// Etc/GMT-N is UTC+N: the business is where it's 7:xx-9:xx now, the PC five hours ahead on the same day (12:xx-14:xx), so
// an hour and a half later is still later today for the business
const now = new Date(); const wrap = (o) => ((o + 12) % 24 + 24) % 24 - 12 || 0;
const zone = (o) => (o === 0 ? 'Etc/GMT' : `Etc/GMT${o > 0 ? '-' : '+'}${Math.abs(o)}`);
const bizHour = [9, 8, 7].find((h) => wrap(h - now.getUTCHours()) <= 9); const bizOff = wrap(bizHour - now.getUTCHours()); const pcOff = bizOff + 5;
const AT = `${String(bizHour + 1).padStart(2, '0')}:30`;
const BIZ_TZ = zone(bizOff); const PC_TZ = zone(pcOff);
const bizDay = new Intl.DateTimeFormat('en-CA', { timeZone: BIZ_TZ }).format(now);
(async () => {
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1400, height: 1300 }, timezoneId: PC_TZ });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => d.accept());
  await pg.goto('http://127.0.0.1:8098/bookings/'); await pg.evaluate((s) => localStorage.setItem('riyeser.team.session', s), JSON.stringify({ access_token: tok('11111111-1111-1111-1111-111111111111'), refresh_token: 'r', token_type: 'bearer', expires_in: 3600000, expires_at: 4102444800, user: { id: '11111111-1111-1111-1111-111111111111', email: 'a@b.c' } }));
  await pg.reload(); await pg.waitForSelector('.head h1', { timeout: 15000 });
  await pg.evaluate((tz) => window.BK_LIVE.setTimezone(tz), BIZ_TZ); await pg.reload(); await pg.waitForSelector('.head h1');
  console.log(`business ${BIZ_TZ}, PC ${PC_TZ}, business day ${bizDay}, booking at ${AT}`);
  await pg.goto('http://127.0.0.1:8098/bookings/#services'); await pg.waitForSelector('input[name=name]'); await pg.fill('input[name=name]', 'Haircut'); await pg.fill('input[name=price]', '40');
  await pg.click('button:has-text("Add service")'); await pg.waitForTimeout(800);
  await pg.goto('http://127.0.0.1:8098/bookings/#services?t=staff'); await pg.waitForSelector('select[name=user]'); await pg.selectOption('select[name=user]', { label: 'Alex Owner' });
  for (const d of ['0', '6']) await pg.check(`input[name=day][value="${d}"]`); await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(800);
  await pg.goto(`http://127.0.0.1:8098/bookings/#new?d=${bizDay}`); await pg.waitForSelector('#bkat'); await pg.waitForTimeout(1200);
  await pg.fill('#bkat', AT); await pg.fill('#bkname', 'Ana Ward'); await pg.click('text=Confirm booking');
  await pg.waitForFunction(() => /BK-/.test((document.querySelector('.head h1') || {}).textContent || '') || document.querySelector('.errbox'), null, { timeout: 10000 });
  const err = (await pg.$('.errbox')) ? (await pg.innerText('.errbox')).replace(/\s+/g, ' ') : '';
  check(!err, `${AT} later today (business time) books` + (err ? ': ' + err : ''));
  await pg.goto(`http://127.0.0.1:8098/bookings/#calendar?d=${bizDay}`); await pg.waitForSelector('.calgrid'); await pg.waitForTimeout(600);
  const line = await pg.$eval('.nowline', (e) => parseFloat(e.style.top)).catch(() => null);
  const ev = await pg.$eval('.ev[data-id]', (e) => parseFloat(e.style.top)).catch(() => null);
  check(line !== null && ev !== null && line < ev, `the red "now" line (${bizHour}:xx) is above the ${AT} booking: line ${line}, booking ${ev}`);
  check(!errs.length, 'no page errors ' + errs.join(' | '));
  await br.close(); if (fail.length) { console.log(`FAILED ${fail.length}`); process.exit(1); } console.log('ALL OK');
})().catch((e) => { console.log('FAILED', e.message); process.exit(1); });
