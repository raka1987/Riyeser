// The website's prices (riyeser.com, built by website/build.mjs), pricing v4: two plans, no bundles.
// Every expected number comes from website/price-manifest.json (what HQ published), so a price change in HQ needs no
// change here; the test proves the page and its calculator agree with the published list.
//  1. Pricing page: US dollars; three cards (Free Tools, Pro Tools, Business Suite) with the founding price, the
//     after price and the yearly price; users and registers included; no bundles, no "for life", no 3-user wording.
//  2. Calculator: worked examples (extra users, extra registers, extra companies, yearly = months charged x monthly,
//     founding then list price), and Buy carries the plan, users, registers and period.
//  3. Link Office never has a price of its own; no FJD, AUD or NZD prices on any website page.
//  4. Whole numbers only (1 to 500 users), "More than 500? Contact us".
//  5. Phone (390 px): no sideways scroll; the calculator still works.
// Run: build the site, serve website/public on 8090 (or LINK_BASE), then `node website/team/test/pricing-test.js`.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
const M = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'price-manifest.json'), 'utf8'));
const usd = (n) => 'US$' + n.toLocaleString('en-US');
const PRO = M.plans.pro, BIZ = M.plans.business;
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch(); const errs = [];
  const pg = await b.newPage({ viewport: { width: 1300, height: 900 } }); pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(`${BASE}/pricing.html`);
  const body = (await pg.textContent('body')).replace(/\s+/g, ' ');

  // 1. the page
  check(body.includes('US$') && body.includes('All prices in US dollars'), 'pricing page: US dollars');
  const cards = await pg.$$eval('.rplan', (ps) => ps.map((p) => p.innerText.replace(/\s+/g, ' ')));
  check(cards.length === 3 && /^Free Tools/.test(cards[0]) && /^Pro Tools/.test(cards[1]) && /^Business Suite/.test(cards[2]), `three plan cards in order (${cards.map((c) => c.split(' US$')[0]).join(', ')})`);
  check(cards[1].includes(usd(PRO.founding)) && cards[1].includes(`Then ${usd(PRO.list)} a month`) && cards[1].includes(`${usd(PRO.list * M.yearly_months_charged)} a year`), `Pro Tools card: ${usd(PRO.founding)}, then ${usd(PRO.list)}, yearly ${usd(PRO.list * M.yearly_months_charged)}`);
  check(cards[2].includes(usd(BIZ.founding)) && cards[2].includes(`Then ${usd(BIZ.list)} a month`) && cards[2].includes(`${usd(BIZ.list * M.yearly_months_charged)} a year`), `Business Suite card: ${usd(BIZ.founding)}, then ${usd(BIZ.list)}`);
  check(cards[2].includes(`${M.users_included} users included`) && cards[2].includes(`+${usd(M.extra_user)} per extra user`) && cards[2].includes(`${M.tills_included} registers`), `Business Suite: ${M.users_included} users, +${usd(M.extra_user)} each, ${M.tills_included} registers`);
  check(cards[0].includes('US$0') && /No account or card/.test(cards[0]), 'Free Tools: US$0, no account or card');
  check(await pg.$$eval('.rplan .rstar', (s) => s.length === 2 && s.every((a) => a.getAttribute('href') === '#founding')), 'both paid cards have the * to "How the founding price works"');
  const founding = (await pg.textContent('#founding')).replace(/\s+/g, ' ');
  check(founding.includes(String(M.founding.places)) && founding.includes(`${M.founding.months} months`), `founding explained: first ${M.founding.places} businesses, ${M.founding.months} months`);
  check(!/for life|lifetime|forever (?:at|on) (?:the )?founding/i.test(body), 'no "for life" anywhere on the page');
  check(!/\bbundles?\b/i.test(body) && !/Shop bundle|Office bundle/.test(body), 'no bundles');
  check(!/3 users included|US\$7 (?:a month )?(?:for )?each extra/.test(body), 'no old 3-user or US$7-per-user wording');
  check(body.includes(`${M.trial_days} days`), `free for ${M.trial_days} days`);
  check(body.includes(`${usd(M.extra_company)}`) && /extra compan/i.test(body), `extra companies ${usd(M.extra_company)}`);

  // 2. the calculator
  const set = async (sel, v) => { await pg.fill(sel, String(v)); await pg.dispatchEvent(sel, 'input'); await pg.dispatchEvent(sel, 'change'); };
  const plans = async (pro, biz) => { for (const [m, on] of [['pro', pro], ['business', biz]]) { if (on !== await pg.isChecked(`[data-m=${m}]`)) await pg.click(`[data-m=${m}]`); } };
  const year = async (on) => { if (on !== await pg.isChecked('#yearly')) await pg.click('#yearly'); };
  const read = () => pg.evaluate(() => ({ t: document.getElementById('total').textContent.trim(), eb: document.getElementById('eb').innerText.replace(/\s+/g, ' '), pay: document.getElementById('calcpay').getAttribute('href') }));
  let r = await read();
  check(r.t === `${usd(PRO.founding)} per business/month` && r.eb.includes(`${usd(PRO.list)} a month`), `default: Pro Tools ${usd(PRO.founding)}, then ${usd(PRO.list)} (${r.t})`);
  await plans(true, true); r = await read();
  check(r.t === `${usd(PRO.founding + BIZ.founding)} per business/month` && r.eb.includes(`${usd(PRO.list + BIZ.list)} a month`), `both plans: ${usd(PRO.founding + BIZ.founding)}, then ${usd(PRO.list + BIZ.list)} (${r.t}; ${r.eb})`);
  await set('[data-u=business]', 8); await set('[data-u=tills]', 4);
  const extras = 3 * M.extra_user + (4 - M.tills_included) * M.extra_till;
  r = await read();
  check(r.t === `${usd(PRO.founding + BIZ.founding + extras)} per business/month` && r.eb.includes(`${usd(PRO.list + BIZ.list + extras)} a month`), `8 users and 4 registers: + 3 × ${usd(M.extra_user)} + 2 × ${usd(M.extra_till)} (${r.t}; ${r.eb})`);
  check(r.pay.includes('u=business:8') && r.pay.includes('tills=4') && /add=[^&]*plus[^&]*pos/.test(r.pay), `Buy carries users and registers (${r.pay.slice(0, 80)}…)`);
  await set('#cos', 2); r = await read();
  const month = PRO.founding + BIZ.founding + extras + M.extra_company; const after = PRO.list + BIZ.list + extras + M.extra_company;
  check(r.t === `${usd(month)} per business/month` && r.eb.includes(`${usd(after)} a month`), `a second company: + ${usd(M.extra_company)} (${r.t})`);
  await year(true); r = await read();
  check(r.t === `${usd(month * M.yearly_months_charged)} a year` && r.eb.includes(`${usd(after * M.yearly_months_charged)} a year`) && r.pay.includes('period=yearly'), `yearly = ${M.yearly_months_charged} months (${r.t}; ${r.eb})`);
  await year(false); await set('#cos', 1); await set('[data-u=business]', M.users_included); await set('[data-u=tills]', M.tills_included);
  await plans(false, true); r = await read();
  check(r.t === `${usd(BIZ.founding)} per business/month` && !/pro_assets|estimate/.test(r.pay) && /plus/.test(r.pay), `Business Suite alone: ${usd(BIZ.founding)}, Buy adds only its programs (${r.t})`);
  await plans(false, false); r = await read();
  check(r.t === 'US$0 a month', `free tools only: US$0 (${r.t})`);

  // 3. Link Office has no price of its own; no other currencies anywhere
  const lo = (await pg.textContent('#link-office')).replace(/\s+/g, ' ');
  check(/With Riyeser Link|Comes with Riyeser Link|with every Business Suite/i.test(lo) && !/US\$\d+ a month for Link Office/.test(lo), 'Link Office: comes with Riyeser Link, no separate price');
  const pub = path.join(__dirname, '..', '..', 'public'); const bad = [];
  (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); const st = fs.statSync(p);
    if (st.isDirectory()) { if (!['link', 'team', 'hq', 'app', 'vendor', 'assets'].includes(f)) walk(p); }
    else if (f.endsWith('.html') && /\b(FJD|AUD|NZD) ?\$?\d|Australian dollars/.test(fs.readFileSync(p, 'utf8'))) bad.push(path.relative(pub, p)); } })(pub);
  check(!bad.length, `no FJD, AUD or NZD prices on the website ${bad.join(', ')}`);

  // 4. whole numbers 1 to 500
  await plans(false, true);
  const typed = async (v) => { await set('[data-u=business]', v); return pg.inputValue('[data-u=business]'); };
  check(await typed('100000') === '500' && await pg.isVisible('#usersmax'), 'over 500 users: 500, and "Contact us"');
  check(await typed('0') === '1', '0 users becomes 1');
  check(await typed('-4') === '1', '-4 becomes 1');
  check(await typed('2.5') === '3', '2.5 becomes 3');
  await set('[data-u=business]', '500'); await pg.click('[data-for=business] [data-step="1"]');
  check(await pg.inputValue('[data-u=business]') === '500', '+ stops at 500');
  await set('#cos', '7.2'); check(await pg.inputValue('#cos') === '7', 'companies: whole numbers');

  // 5. phone
  const ph = await b.newPage({ viewport: { width: 390, height: 844 } }); ph.on('pageerror', (e) => errs.push(e.message));
  await ph.goto(`${BASE}/pricing.html`);
  check((await ph.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'phone: no sideways scrolling on Pricing');
  if (await ph.$('#calc summary') && await ph.isVisible('#calc summary')) await ph.click('#calc summary');
  await ph.click('[data-m=business]');
  check((await ph.textContent('#total')).trim() === `${usd(PRO.founding + BIZ.founding)} per business/month`, 'phone: the calculator works');
  check(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
  console.log(failed ? `${failed} PRICING CHECK(S) FAILED` : 'ALL PRICING CHECKS PASSED');
  process.exit(failed ? 1 : 0);
})();
