// The calendar's month view (5 Dec 2026): "›" and "‹" go to the next and previous month from any day, even the 29th-31st.
// Before, from 31 January "›" went to 3 March (February skipped) and from 31 March "‹" stayed in March.
// Uses the demo (no server): serve website/public on 127.0.0.1:8090 (BASE= to change), then node this file.
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8090';
const fail = []; const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fail.push(what); };
const cases = [
  ['2027-01-31', '›', 'February 2027'], ['2027-03-31', '‹', 'February 2027'], ['2028-03-30', '‹', 'February 2028'],
  ['2026-10-31', '›', 'November 2026'], ['2026-12-31', '›', 'January 2027'], ['2027-01-15', '‹', 'December 2026']];
(async () => {
  const br = await chromium.launch(); const pg = await (await br.newContext({ timezoneId: 'Australia/Adelaide' })).newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  for (const [d, arrow, want] of cases) {
    await pg.goto(`${BASE}/link/bookings/?demo#calendar?v=month&d=${d}`); await pg.waitForSelector('.month');
    await pg.click(`a[aria-label="${arrow === '›' ? 'Later' : 'Earlier'}"]`); await pg.waitForTimeout(150);
    const got = (await pg.innerText('.head p')).trim();
    check(got === want, `month view from ${d}, ${arrow}: ${want} (got ${got})`);
  }
  check(!errs.length, 'no page errors ' + errs.join(' | '));
  await br.close(); if (fail.length) { console.log(`FAILED ${fail.length}`); process.exit(1); } console.log('ALL OK');
})().catch((e) => { console.log('FAILED', e.message); process.exit(1); });
