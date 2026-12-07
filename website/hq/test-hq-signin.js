// Riyeser HQ in demo mode: sign-in help (owner, 7 Dec 2026). On a customer's People tab, Sign-in shows why someone might
// not get in (email confirmed, last sign-in, two-step, a recent reset, the business's status, links sent this hour) with a
// plain-English line; with "Help a customer sign in" (the Owner role at first) staff email a password reset link or the
// confirmation again, with a reason, at most 3 an hour; it's in the HQ history and the Emails list. Support without the tick
// sees the panel but no buttons. Nothing about a password is shown.
// Run: build the site, serve website/public on port 8090 (or set HQ_URL), then `node website/hq/test-hq-signin.js <screenshot folder>`.
const { chromium } = require('playwright');
const BASE = (process.env.HQ_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');
(async () => {
  const b = await chromium.launch(); const errs = []; const bad = []; const out = process.argv[2] || '.';
  const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
  const pg = await b.newPage({ viewport: { width: 1366, height: 900 } });
  pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => { errs.push('a browser pop-up: ' + d.message()); d.dismiss(); });
  const text = async (sel) => (await pg.innerText(sel)).replace(/\s+/g, ' ').trim();
  const as = async (name) => { await pg.selectOption('#demoAs', { label: name }); await pg.waitForSelector('#main > *'); };
  const tab = async (k) => { await pg.click(`[data-tab=${k}]`); await pg.waitForTimeout(250); };
  const open = async (name, id) => { await tab('companies'); await pg.fill('#sf input', name); await pg.click('#sf button'); await pg.waitForSelector(`tr[data-co="${id}"]`);
    await pg.click(`tr[data-co="${id}"]`); await pg.waitForSelector('.cpage'); };
  const cptab = async (k) => { await pg.click(`[data-cptab=${k}]`); await pg.waitForSelector(`#cpBody[data-tab=${k}]`); };
  const lastFlash = () => pg.evaluate(() => { const f = [...document.querySelectorAll('.flash')].pop(); return f ? f.textContent : ''; });
  const panel = async (who) => { await pg.click(`[data-signin="${who}"]`); await pg.waitForSelector('#sinFacts'); };
  const closeD = async () => { await pg.click('.modal [data-close]'); await pg.waitForSelector('.modal', { state: 'detached' }); };
  const send = async (what, reason) => { await pg.click(`[data-sin=${what}]`); await pg.waitForSelector('#fx'); await pg.fill('#fx [name=reason]', reason); await pg.click('#fx .btn.p'); };

  await pg.goto(`${BASE}/hq/?v2=0&demo`); await pg.waitForSelector('.tiles');
  const people = await pg.$$eval('#demoAs option', (o) => o.map((x) => x.textContent));
  const owner = people.find((x) => /\(Owner\)/.test(x)); const support = people.find((x) => /\(Support\)/.test(x));
  await as(owner); await open('northside', 'w3'); await cptab('people');
  check(await pg.$$eval('#ppl [data-signin]', (x) => x.length) === 4, 'a Sign-in button for each person');

  // a confirmed person who signs in: nothing looks wrong; the reset link
  await panel('w3-p2');
  const facts = await text('#sinFacts');
  check(facts.includes('Email confirmed Yes') && facts.includes('Two-step sign-in On') && facts.includes('Links sent this hour 0 of 3'), 'the facts: ' + facts);
  check((await text('#sinWhy')).includes('forgotten password'), 'why: a forgotten password');
  check(!!(await pg.$('[data-sin=password_reset]')) && !(await pg.$('[data-sin=confirm_email]')), 'reset link; no confirmation for a confirmed email');
  check(!(await pg.$('.modal input[type=password]')) && !/hash|••/i.test(await text('.modal')), 'no password box or password shown');
  await pg.screenshot({ path: out + '/hq-signin-panel.png' });
  await pg.click('[data-sin=password_reset]'); await pg.waitForSelector('#fx'); await pg.click('#fx .btn.p'); await pg.waitForTimeout(200);
  check(await pg.evaluate(() => document.querySelector('#fx [name=reason]').validity.valueMissing), 'a reason is needed');
  await pg.fill('#fx [name=reason]', 'Forgot password, called back on file number'); await pg.click('#fx .btn.p'); await pg.waitForSelector('.flash');
  check((await lastFlash()).includes('emailed a link') && (await lastFlash()).includes('sam@sample.test'), 'flash: ' + await lastFlash());
  await panel('w3-p2');
  check((await text('#sinFacts')).includes('In the last 7 days') && (await text('#sinFacts')).includes('1 of 3'), 'the panel shows the reset and 1 link sent');
  check((await text('#sinWhy')).includes('"Email me a code" is off'), 'why: email codes are off after a reset');

  // at most 3 links an hour
  await send('password_reset', 'Still nothing in the inbox'); await pg.waitForTimeout(300);
  await panel('w3-p2'); await send('password_reset', 'Checked spam, still nothing'); await pg.waitForTimeout(300);
  await panel('w3-p2'); await send('password_reset', 'Once more please'); await pg.waitForSelector('#fxerr .err');
  check((await text('#fxerr')).includes('3 links in the last hour'), 'a fourth link in an hour is refused');
  await pg.click('#fx [data-close]');

  // never confirmed: the confirmation again
  await panel('w3-p4');
  check((await text('#sinFacts')).includes('Email confirmed No') && (await text('#sinFacts')).includes('Last sign-in Never'), 'Alex never confirmed');
  check((await text('#sinWhy')).includes('never confirmed their email'), 'why: never confirmed');
  await send('confirm_email', 'No confirmation email arrived'); await pg.waitForSelector('.flash');
  check((await lastFlash()).includes('alex@sample.test'), 'confirmation sent');

  // the HQ history and Emails
  await pg.click('#cpBack'); await open('northside', 'w3'); await cptab('history');
  const hist = await pg.evaluate(() => [...document.querySelectorAll('#coHist tr')].slice(0, 5).map((r) => r.innerText.replace(/\s+/g, ' ')).join(' || '));
  check((hist.match(/emailed a sign-in link/g) || []).length >= 3, 'in the company\'s HQ history: ' + hist.slice(0, 200));
  await pg.click('#cpBack'); await tab('emails'); await pg.waitForTimeout(300);
  check((await text('#main')).includes('Riyeser Support sent you a password reset link'), 'the customer\'s notice is in Emails');

  // Support without the tick: the panel, but no buttons
  await as(support); await open('northside', 'w3'); await cptab('people'); await panel('w3-p3');
  check(!(await pg.$('[data-sin]')) && (await text('.modal')).includes('needs Help a customer sign in'), 'Support sees why, but can\'t send without the tick');
  await closeD();

  // the permission is on HQ's list, so the Owner can tick it for others
  await as(owner); await tab('team'); await pg.click('[data-access=s2]'); await pg.waitForSelector('[data-pa=s2]');
  check(!!(await pg.$('[data-pa=s2] input[value="people.signin_help"]')), 'the permission can be ticked for someone on the HQ team page');

  console.log('errors:', errs); check(!errs.length, 'no page errors');
  await b.close();
  if (bad.length) { console.log(`\n${bad.length} FAILED`); process.exit(1); }
  console.log('\nALL HQ SIGN-IN HELP TESTS PASSED');
})();
