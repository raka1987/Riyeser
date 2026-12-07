// Riyeser HQ in demo mode: live chat on a help request. The demo customer has "Timesheet approval error" open in the
// chat: the ticket says Live; the reply box says they'll see it straight away (no email); after sending, the
// customer's answer appears in the conversation by itself (no reload or click), and the draft of an internal note
// survives that refresh. A ticket the customer isn't in says nothing about live chat and still says email.
// Run: build the site, serve website/public on port 8090, then `node website/hq/test-hq-live-chat.js`.
const { chromium } = require('playwright');
const BASE = (process.env.HQ_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');
(async () => {
  const b = await chromium.launch(); const errs = []; const bad = [];
  const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
  const pg = await b.newPage({ viewport: { width: 1920, height: 1000 } });
  pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => { errs.push('a browser pop-up: ' + d.message()); d.dismiss(); });
  const text = async (sel) => (await pg.textContent(sel)).replace(/\s+/g, ' ').trim();
  const openT = async (title) => { await pg.click(`#tl .tk:has-text("${title}")`); await pg.waitForFunction((t) => (document.querySelector('.tview h2') || {}).textContent === t, title); };
  await pg.goto(`${BASE}/hq/?v2=0&demo#support`); await pg.waitForSelector('#tl .tk');

  await openT('Payroll export fails after update'); await pg.waitForTimeout(3500);
  check(await pg.isHidden('#tlive'), 'a ticket the customer isn\'t in: no live line');
  check((await text('#aud')).includes('get an email'), 'and a reply is still emailed');

  await openT('Timesheet approval error'); await pg.waitForSelector('#tlive.on', { timeout: 8000 });
  check((await text('#tlive')).includes('Live: the customer is in the chat'), 'Live: the customer is in the chat');
  check((await text('#aud')).includes('in the chat') && (await text('#aud')).includes('no email'), 'the reply box says they see it straight away, no email');
  const n0 = await pg.$$eval('#thread .msg', (x) => x.length);
  await pg.fill('#rf textarea[name=reply]', 'Please update to 2.10.1 and try again.'); await pg.click('#send');
  await pg.waitForFunction(() => [...document.querySelectorAll('.flash')].some((f) => f.textContent.includes('in the chat')), null, { timeout: 5000 }).catch(() => {});
  check((await pg.evaluate(() => [...document.querySelectorAll('.flash')].map((f) => f.textContent).join(' '))).includes('in the chat'), 'sent: they see it now (no email)');
  // start an internal note while waiting: it must survive the refresh
  await pg.click('[data-ctab=note]'); await pg.fill('#rf textarea[name=note]', 'Checked the logs');
  await pg.waitForFunction((n) => document.querySelectorAll('#thread .msg').length >= n + 2, n0, { timeout: 12000 }).catch(() => {});
  const last = await pg.$$eval('#thread .msg', (x) => x.pop().textContent);
  check(last.includes('Thanks, trying that now.'), 'the customer\'s answer appears by itself');
  check((await pg.inputValue('#rf textarea[name=note]')) === 'Checked the logs', 'the note draft survives the refresh');
  // the live line sits under the title, so the title is as wide as on a ticket without it (it once squeezed it to nothing)
  const h2w = () => pg.evaluate(() => Math.round(document.querySelector('.tview h2').getBoundingClientRect().width));
  await pg.setViewportSize({ width: 1280, height: 900 }); await openT('Payroll export fails after update'); await pg.waitForTimeout(3500); const plain = await h2w();
  await openT('Timesheet approval error'); await pg.waitForSelector('#tlive.on', { timeout: 8000 }); const live = await h2w();
  check(live > 100 && live === plain, `1280 px: the live line doesn't squeeze the title (${live} px, ${plain} px without it)`);
  await pg.click('#tback').catch(() => {}); await pg.waitForTimeout(3500);
  console.log('errors:', errs); check(!errs.length, 'no page errors and no browser pop-ups');
  await b.close();
  console.log(bad.length ? `\n${bad.length} FAILED` : '\nALL HQ LIVE CHAT TESTS PASSED'); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
