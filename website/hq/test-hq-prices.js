// Riyeser HQ in demo mode: Products & Pricing. The prices now (version 1), a draft (nothing changes until it's published,
// founding not above list, a changed row marked), Publish only after "I've checked the draft above", the new version for
// new buyers, the versions table and the HQ history; a business's page shows its price version and Change price version
// (with a reason). Support can look but not change. No browser pop-ups. Desktop and phone (390px).
// Run: build the site, serve website/public on port 8090, then `node website/hq/test-hq-prices.js [screenshot folder]`.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = (process.env.HQ_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');
(async () => {
  const b = await chromium.launch(); const errs = []; const pops = []; let failed = 0; const out = process.argv[2];
  const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
  const shot = async (pg, name) => { if (!out) return; fs.mkdirSync(out, { recursive: true }); await pg.screenshot({ path: `${out}/${name}`, fullPage: true }); };
  const pg = await b.newPage({ viewport: { width: 1366, height: 900 } });
  pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => { pops.push(d.message()); d.dismiss(); });
  const text = async (sel) => (await pg.textContent(sel)).replace(/\s+/g, ' ').trim();
  await pg.goto(`${BASE}/hq/?v2=0&demo`); await pg.waitForSelector('.tiles');
  check(!!(await pg.$('.nv[data-tab=prices], [data-tab=prices]')), 'Products & Pricing is in the menu (Billing & Licences)');
  await pg.goto(`${BASE}/hq/?v2=0&demo#/prices`); await pg.waitForSelector('.prtbl');
  let m = await text('#main');
  check(m.includes('Products & Pricing') && /Pro Tools\s*US\$29\s*founding US\$15 · v1/.test(m) && /Business Suite\s*US\$49/.test(m), `the prices now: ${m.slice(0, 160)}`);
  check(m.includes('463 left') || /\d+ left/.test(m), 'founding places left');
  check(!(await pg.$('#prPublish')), 'no Publish without a draft');
  await shot(pg, 'prices-now.png');
  // a founding price above the list price is refused, in the page (no pop-up)
  await pg.fill('#prForm [name=plan_pro_founding]', '40'); await pg.click('#prForm button.p');
  await pg.waitForSelector('#prErr:not([hidden])');
  check((await text('#prErr')).includes("founding price can't be above"), `refused: ${await text('#prErr')}`);
  // a draft: Pro Tools 35, extra user 6
  await pg.fill('#prForm [name=plan_pro_founding]', '15'); await pg.fill('#prForm [name=plan_pro]', '35'); await pg.fill('#prForm [name=extra_user]', '6');
  await pg.fill('#prForm [name=note]', 'New list prices for 2027'); await pg.click('#prForm button.p');
  await pg.waitForSelector('#prPublish');
  m = await text('#main');
  check(m.includes('Draft saved. Nothing has changed for anyone yet.') && /Pro Tools\s*US\$29/.test(m), 'draft saved; the prices now are unchanged');
  check((await pg.$$eval('.prtbl tr.chg', (r) => r.length)) === 2, 'the two changed rows are marked');
  check(await pg.isDisabled('#prPublish'), 'Publish waits for "I\'ve checked the draft above"');
  check(m.includes('Businesses already paying keep their prices'), 'says existing customers keep their prices');
  await shot(pg, 'prices-draft.png');
  await pg.check('#prSure'); await pg.click('#prPublish'); await pg.waitForSelector('.tiles');
  await pg.waitForFunction(() => document.querySelector('#main').textContent.includes('Published v2'));
  m = await text('#main');
  check(/Pro Tools\s*US\$35\s*founding US\$15 · v2/.test(m) && !(await pg.$('#prPublish')), 'published: new buyers pay v2');
  const vers = await pg.$$eval('.card.scroll:last-of-type tr', (r) => r.length);
  check(vers >= 3 && m.includes('New list prices for 2027') && /v2\s*new buyers/.test(m), 'both versions listed, v2 for new buyers');
  check(m.includes('riyeser.com still shows its own copy'), 'warns that the website shows its own copy of the prices');
  await shot(pg, 'prices-published.png');
  // going back (customer experience brief, A09): v1's prices as a draft, then the same check and publish
  await pg.click('[data-prback="1"]'); await pg.waitForFunction(() => document.querySelector('#main').textContent.includes('Draft made from v1'));
  check(!!(await pg.$('#prPublish')) && /Back to v1/.test(await pg.inputValue('#prForm [name=note]')), 'Use these prices again: a draft from v1, published the usual way');
  await pg.click('#prDiscard'); await pg.waitForFunction(() => document.querySelector('#main').textContent.includes('Draft discarded'));
  // the History has it
  await pg.goto(`${BASE}/hq/?v2=0&demo#/history`); await pg.waitForTimeout(600);
  check(/prices\.publish|Prices|price/i.test(await text('#main')), 'in History');
  // a business's page: its price version, and Change price version with a reason
  await pg.goto(`${BASE}/hq/?v2=0&demo#/company/w2`); await pg.waitForSelector('#main .card'); await pg.waitForTimeout(400);
  const tabs = await pg.$$('[data-cptab], .cptabs button'); for (const t of tabs) { if (/Programs/.test(await t.textContent())) { await t.click(); break; } }
  await pg.waitForSelector('#pvRow');
  check((await text('#pvRow')).includes('Prices: version 1'), `business: ${await text('#pvRow')}`);
  await pg.click('#pvMove'); await pg.waitForSelector('#pvf');
  await pg.selectOption('#pvf [name=ver]', '2'); await pg.fill('#pvf [name=why]', 'Agreed with the owner'); await pg.click('#pvf button.p');
  await pg.waitForFunction(() => (document.querySelector('#pvRow') || {}).textContent && document.querySelector('#pvRow').textContent.includes('version 2'));
  check(true, 'moved to version 2');
  // Support (licences.view): can look, can't change
  await pg.goto(`${BASE}/hq/?v2=0&demo#/prices`); await pg.waitForSelector('.prtbl');
  const who = await pg.$$eval('#demoAs option', (o) => o.map((x) => [x.value, x.textContent]));
  const sales = who.find(([, t]) => /\(Support\)/.test(t));
  if (sales) { await pg.selectOption('#demoAs', sales[0]); await pg.waitForTimeout(400); await pg.goto(`${BASE}/hq/?v2=0&demo#/prices`); await pg.waitForSelector('.prtbl');
    check(!(await pg.$('#prForm')) && (await text('#main')).includes('Only someone with "Change prices"'), 'Support: sees the prices, no form'); }
  else check(false, `a Support demo user (${who.map((x) => x[1]).join(', ')})`);
  // phone
  const ph = await b.newPage({ viewport: { width: 390, height: 844 } }); ph.on('pageerror', (e) => errs.push(e.message));
  await ph.goto(`${BASE}/hq/?v2=0&demo#/prices`); await ph.waitForSelector('.prtbl');
  check(await ph.evaluate(() => document.documentElement.scrollWidth <= 392), 'phone: nothing wider than the screen');
  if (out) await ph.screenshot({ path: `${out}/prices-phone.png`, fullPage: true });
  check(!errs.length, `no page errors ${errs.join(' | ')}`); check(!pops.length, `no browser pop-ups ${pops.join(' | ')}`);
  await b.close(); console.log(failed ? `${failed} FAILED` : 'ALL HQ PRICES TESTS PASSED'); process.exit(failed ? 1 : 0);
})();
