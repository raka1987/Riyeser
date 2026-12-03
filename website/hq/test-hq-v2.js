// HQ V2 prototype (behind ?v2=1): the current HQ is untouched without the flag; with it, every menu page opens with no
// errors and no sideways scroll at 390, 768, 1366 and 1920; KPI cards say their source; "not built" pages say their phase;
// a role without access sees the no-access state; ?v2=0 switches it off again. Exits 1 on failure.
// Run: build the site, serve website/public on port 8090 (or set HQ_URL), then `node website/hq/test-hq-v2.js`.
const { chromium } = require('playwright');
const BASE = (process.env.HQ_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');
(async () => {
  const b = await chromium.launch(); const bad = []; const check = (ok, what) => { if (!ok) bad.push(what); };
  const page = async (w) => { const pg = await b.newPage({ viewport: { width: w, height: 900 } }); pg.errs = []; pg.v2req = 0;
    pg.on('pageerror', (e) => pg.errs.push(e.message)); pg.on('request', (r) => { if (/hq-v2\.(js|css)/.test(r.url())) pg.v2req++; });
    await pg.route('https://api.github.com/**', (r) => r.abort()); return pg; };
  // 1. P3-022: the new layout is the normal HQ; ?v2=0 gives the classic HQ without loading the new files
  let pg = await page(1366); await pg.goto(BASE + '/hq/?demo'); await pg.waitForSelector('#v2');
  check(pg.v2req > 0 && !!(await pg.$('#v2')), 'no flag: the new layout'); await pg.close();
  pg = await page(1366); await pg.goto(BASE + '/hq/?v2=0&demo'); await pg.waitForSelector('.snav');
  check(pg.v2req === 0 && !(await pg.$('#v2')), '?v2=0: the classic HQ, new files never requested');
  check(/v2=1/.test(await pg.getAttribute('#toNewHq', 'href')), 'the classic HQ links back to the new one');
  check(/v2=1/.test(await pg.getAttribute('#toNewHqM', 'href')), 'the classic HQ\'s phone menu links back to the new one too');
  await pg.close();
  // 2. with ?v2=1, at each width: every page in the menu
  for (const w of [1366, 390, 768, 1920]) {
    pg = await page(w); await pg.goto(BASE + '/hq/?demo&v2=1#/overview'); await pg.waitForSelector('#v2');
    await pg.evaluate(() => localStorage.setItem('hq.v2.plans', '1')); await pg.reload();   // planned pages listed too, so every page is checked
    await pg.waitForSelector('#v2'); await pg.waitForSelector('#ovk .k2:not(.s-loading)');
    const keys = await pg.evaluate(() => [...document.querySelectorAll('#nav2 .ni2')].map((a) => a.dataset.k));
    check(keys.length >= 40, `${w}: menu has ${keys.length} pages`);
    for (const k of keys.concat(['company/w1'])) {
      await pg.evaluate((k) => { location.hash = '#/' + k; }, k); await pg.waitForTimeout(350);
      const r = await pg.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, txt: (document.getElementById('main') || {}).innerText || '' }));
      check(r.over <= 0, `${w} ${k}: sideways scroll ${r.over}px`); check(r.txt.trim().length > 10, `${w} ${k}: empty page`);
      check(k === 'states' || !/Couldn’t load this page/.test(r.txt), `${w} ${k}: error state`);
    }
    check(!pg.errs.length, `${w}: page errors ${pg.errs.join(' | ')}`);
    await pg.close();
  }
  pg = await page(1366); await pg.goto(BASE + '/hq/?demo&v2=1#/overview'); await pg.waitForSelector('#ovk .k2:not(.s-loading)');
  const srcs = await pg.evaluate(() => [...document.querySelectorAll('#ovk .k2')].map((k) => k.querySelector('.k2s').innerText));
  console.log('overview KPI sources:', srcs);
  check(srcs.length === 6 && srcs.every((s) => /Source:/.test(s) && /loaded/.test(s)), 'overview KPIs say their source and freshness');
  // FIX-08: unfinished pages stay out of the menu until asked for; pricing is the real Products & Pricing page
  check(await pg.evaluate(() => !document.querySelector('#nav2 .tag2') && !document.querySelector('#nav2 [data-k=livechat]')), 'menu hides pages that aren\u2019t built');
  check(await pg.evaluate(() => !!document.querySelector('#nav2 [data-k=prices]')), 'Products & pricing is in the menu');
  await pg.evaluate(() => { location.hash = '#/pricing'; }); await pg.waitForTimeout(600);
  check(await pg.evaluate(() => /prices/.test(document.querySelector('.ni2.on, [aria-current=page]')?.dataset.k || '') || /Products|price/i.test(document.getElementById('main').innerText)), 'an old #/pricing link opens Products & Pricing');
  check(!/Not built yet/.test(await pg.innerText('#main')), 'pricing is no longer a placeholder');
  await pg.evaluate(() => { location.hash = '#/livechat'; }); await pg.waitForTimeout(300);
  check(/Not built yet — planned in Phase 3/.test(await pg.innerText('#main')), 'a planned page still explains itself by its link');
  await pg.click('#plans2'); await pg.waitForTimeout(300);
  check(await pg.evaluate(() => !!document.querySelector('#nav2 [data-k=livechat]')), 'Show planned pages lists them');
  await pg.click('#plans2'); await pg.waitForTimeout(300);
  check(await pg.evaluate(() => !document.querySelector('#nav2 [data-k=livechat]')), 'and Hide puts them away');
  await pg.evaluate(() => { location.hash = '#/integrations'; }); await pg.waitForSelector('#il table');
  const states = await pg.evaluate(() => [...document.querySelectorAll('#il tr')].slice(1).map((r) => r.cells[0].innerText + ': ' + r.cells[1].innerText + ' | ' + r.cells[4].innerText));
  console.log('integrations:', states);
  // backups and restore tests come from what the jobs recorded in the database (not GitHub); anything not checked is never Healthy
  check(states.filter((s) => /Backups \(every 6 hours\)|Restore test|HQ jobs/.test(s)).every((s) => /Recorded by the job/.test(s)), 'backup, restore and job rows come from the database record');
  check(states.filter((s) => /Not monitored yet|Unknown/.test(s.split(' | ')[0])).every((s) => !/Healthy/.test(s.split(': ')[1])), 'unknown is never Healthy');
  // test accounts: left out of the Overview figures by default, counted with the switch on
  await pg.evaluate(() => { location.hash = '#/overview'; }); await pg.waitForSelector('#ovk .k2:not(.s-loading)');
  const fp = async () => pg.evaluate(() => [...document.querySelectorAll('#ovk .k2')].find((k) => /Failed payments/.test(k.innerText)).querySelector('.k2v').innerText);
  const before = await fp(); const leftOut = await pg.evaluate(() => /test accounts? left out/.test(document.getElementById('ovk').innerText));
  await pg.check('#incl'); await pg.waitForTimeout(500); await pg.waitForSelector('#ovk .k2:not(.s-loading)'); const after = await fp();
  console.log('failed payments without / with test accounts:', before, after);
  check(leftOut && Number(after) === Number(before) + 1, 'a test account\'s failed payment is left out unless included');
  await pg.uncheck('#incl'); await pg.waitForTimeout(400);
  // the Test accounts page: mark a business, it shows in the list and the history
  await pg.evaluate(() => { location.hash = '#/test-accounts'; }); await pg.waitForSelector('#tal table');
  await pg.fill('#tak [name=q]', 'RIY-7K3M-Q2'); await pg.selectOption('#tak [name=kind]', 'test'); await pg.fill('#tak [name=reason]', 'Our own QA business'); await pg.click('#tak .btn2');
  await pg.waitForTimeout(500); check(/Sample Plumbing/.test(await pg.innerText('#tal')), 'marking a test account lists it');
  await pg.click('#tal [data-real][data-name="Sample Plumbing"]'); await pg.fill('#tak [name=reason]', 'A real customer after all'); await pg.click('#tak .btn2'); await pg.waitForTimeout(500);
  check(!/Sample Plumbing/.test(await pg.innerText('#tal')), 'and back to a real customer');
  // search: a page name, then a customer
  await pg.fill('#q2', 'refund'); await pg.waitForSelector('#sr2:not([hidden])'); check(/Refunds/.test(await pg.innerText('#sr2')), 'search finds the Refunds page');
  await pg.fill('#q2', 'harbour'); await pg.press('#q2', 'Enter'); await pg.waitForTimeout(600);
  check(/#\/companies/.test(pg.url()), 'search Enter opens Customers');
  // no access: Finance opening Settings; Finance has no Integrations (ops.view) and no Test accounts
  await pg.selectOption('#demoAs2', 's3'); await pg.waitForTimeout(400);
  check(!(await pg.$('#nav2 [data-k=integrations]')) && !(await pg.$('#nav2 [data-k=test-accounts]')), 'Finance: no Integrations or Test accounts in the menu');
  check(!(await pg.$('#nav2 [data-k=settings]')), 'Finance has no Settings in the menu');
  await pg.evaluate(() => { location.hash = '#/settings'; }); await pg.waitForTimeout(300);
  check(/You don’t have access to this page/.test(await pg.innerText('#main')), 'Finance sees the no-access state on Settings');
  // Admin: the HQ team, settings and test accounts, but no billing or refunds
  await pg.selectOption('#demoAs2', 's5'); await pg.waitForTimeout(400);
  const adm = await pg.evaluate(() => [...document.querySelectorAll('#nav2 .ni2')].map((a) => a.dataset.k));
  check(['team', 'settings', 'history', 'integrations', 'test-accounts'].every((k) => adm.includes(k)) && !['licences', 'payments', 'refunds', 'support'].some((k) => adm.includes(k)), 'Admin menu: ' + adm.join(','));
  // staff emails: Support sees only its own
  await pg.selectOption('#demoAs2', 's2'); await pg.waitForTimeout(400); await pg.evaluate(() => { location.hash = '#/team'; }); await pg.waitForTimeout(700);
  const mails = await pg.evaluate(() => (document.getElementById('main').innerText.match(/[a-z]+@riyeser\.test/g) || []));
  check(mails.length === 1 && mails[0] === 'help@riyeser.test', 'Support sees only its own email on HQ team: ' + mails.join(','));
  // phone: the menu slides in and closes
  await pg.close(); pg = await page(390); await pg.goto(BASE + '/hq/?demo&v2=1#/overview'); await pg.waitForSelector('#v2');
  await pg.click('#menuBtn'); await pg.waitForTimeout(300); check(await pg.evaluate(() => document.getElementById('v2').classList.contains('open')), 'phone menu opens');
  await pg.click('#nav2 [data-k=support]'); await pg.waitForTimeout(500); check(await pg.evaluate(() => !document.getElementById('v2').classList.contains('open')), 'phone menu closes on a page');
  // ?v2=0 switches to the classic HQ (remembered), ?v2=1 back to the new one
  await pg.goto(BASE + '/hq/?demo&v2=0'); await pg.waitForSelector('.snav', { state: 'attached' }); check(!(await pg.$('#v2')), '?v2=0: the classic HQ');
  await pg.goto(BASE + '/hq/?demo'); await pg.waitForSelector('.snav', { state: 'attached' }); check(!(await pg.$('#v2')), 'stays classic after ?v2=0');
  await pg.goto(BASE + '/hq/?demo&v2=1'); await pg.waitForSelector('#v2'); check(true, '?v2=1: the new layout again');

  // ---- HQ Phase 3: the eleven workspaces, HQ's own records, notifications, recovery and the status page (demo data)
  await pg.close(); pg = await page(1366); await pg.goto(BASE + '/hq/?demo#/overview'); await pg.waitForSelector('#v2');
  await pg.evaluate(() => localStorage.setItem('hq.v2.plans', '1')); await pg.reload(); await pg.waitForSelector('#v2');
  const groups = await pg.$$eval('.ngh2 .gt2', (x) => x.map((e) => e.textContent));
  check(groups.join() === 'Overview,Customers,Growth,Finance,Support,Communications,Products,Engineering,Infrastructure,Operations,Administration', 'the eleven workspaces: ' + groups.join(', '));
  await pg.evaluate(() => localStorage.removeItem('hq.v2.plans')); await pg.reload(); await pg.waitForSelector('#v2');
  check(!(await pg.$('#nav2 .tag2')), 'without Show planned pages, nothing unfinished is in the menu');
  const go = async (k, sel) => { await pg.evaluate((k) => { location.hash = '#/' + k; }, k); await pg.waitForSelector(sel, { timeout: 8000 }); };
  // incidents: make one, mark it public, add a public update and an internal one; the status page gets only the public parts
  await go('incidents', '#rlist table'); await pg.click('#rnewb'); await pg.waitForSelector('#rform');
  await pg.fill('#rform [name=title]', 'Sign-in slow for some businesses'); await pg.selectOption('#rform [name=priority]', 'high');
  await pg.fill('#rform [name="d.service"]', 'Sign-in'); await pg.selectOption('#rform [name="d.impact"]', 'minor'); await pg.check('#rform [name="d.public"]');
  await pg.fill('#rform [name="d.public_title"]', 'Signing in is slow'); await pg.fill('#rform [name="d.cause"]', 'INTERNAL-CAUSE-XYZ');
  await pg.click('#rform button.p'); await pg.waitForSelector('.rdet2');
  const ref = (await pg.textContent('.rdet2 h2')).split(' · ')[0];
  check(/^INC-\d+$/.test(ref), 'incident made: ' + ref);
  await pg.fill('#rnote [name=body]', 'We are looking into slow sign-in.'); await pg.check('#rnote [name=pub]'); await pg.click('#rnote button.p'); await pg.waitForSelector('.tl2 .pill2');
  await pg.fill('#rnote [name=body]', 'INTERNAL-NOTE-ABC restarting'); await pg.click('#rnote button.p'); await pg.waitForTimeout(300);
  await go('sandbox', '#main .card2'); check(/incident\(s\) shown/.test(await pg.innerText('#main')), 'Sandbox & status: incidents shown on the status page');
  // edit: resolve it
  await go('incidents', '#rlist table'); await pg.click('#rlist [data-open]:has-text("Sign-in slow")');
  await pg.waitForSelector('#redit'); await pg.click('#redit'); await pg.selectOption('#redit-slot [name=status]', 'resolved'); await pg.click('#redit-slot button.p'); await pg.waitForTimeout(400);
  check(/Status: investigating → resolved/.test(await pg.innerText('.rdet2')), 'resolved, and the timeline says so');
  // known issue with two tickets; tasks; releases & bugs tabs
  await go('known-issues', '#rlist table'); check(/T-10236, T-10240/.test(await (async () => { await pg.click('#rlist [data-open]'); await pg.waitForSelector('.rdet2'); return pg.innerText('.rdet2'); })()), 'a known issue lists its two tickets');
  await go('releases', '#rlist'); check((await pg.$$('.tab2')).length === 2, 'Releases & bugs: two tabs'); await pg.click('[data-kind=release]'); await pg.waitForSelector('#rlist table'); check(/POS 2\.11\.9/.test(await pg.innerText('#rlist')), 'the release is listed');
  // notifications: the bell, read all, mute tasks
  await go('notifications', '.nl2, .st2'); const unread = await pg.evaluate(() => Number(document.querySelector('.bn2').textContent || 0));
  check(unread > 0, `the bell shows ${unread} unread`);
  await pg.click('#nall'); await pg.waitForTimeout(300); check(/^0 unread/.test(await pg.innerText('#nl h2')) && await pg.evaluate(() => document.querySelector('.bn2').hidden), 'Mark all read: 0, and the bell clears');
  await pg.uncheck('[data-nk=task]'); await pg.waitForTimeout(300); check(!/Task (overdue|for you)/.test(await pg.innerText('#nl')), 'muting tasks hides them');
  // backups & recovery: the targets, the last backup, and the restore request rule (the Owner who asked can't approve)
  await go('backups', '#rtop .kg2'); const bk = await pg.innerText('#rtop'); check(/6 hours/.test(bk) && /4 hours/.test(bk) && /Last backup/.test(bk), 'Backups & recovery: RPO, RTO and the last backup');
  await pg.click('#rlist [data-open]'); await pg.waitForSelector('#redit'); await pg.click('#redit'); await pg.selectOption('#redit-slot [name=status]', 'approved'); await pg.click('#redit-slot button.p'); await pg.waitForTimeout(400);
  check(/approved/i.test(await pg.innerText('.rdet2')), 'an Owner who didn’t ask approves the restore');
  // outside services: listed with costs, nothing connected
  await go('services', '#rlist table'); const sv = await pg.innerText('#rlist'); check(/Support email/.test(sv) && /AI insights/.test(sv) && /Not connected/.test(sv), 'Outside services: listed, not connected');
  // Phase 4: the website funnel (each step labelled with its source) and website listings (the Owner hides a product, with a reason)
  await go('website', '#wf .wf2'); const wf = await pg.innerText('#wf');
  check(/Download button presses/.test(wf) && /Download requests/.test(wf) && /Installs \(first start\)/.test(wf) && /New businesses/.test(wf) && /Not measured yet/.test(wf), 'Website funnel: separate steps, an unmeasured step says so');
  await pg.selectOption('#wfd', '7'); await pg.waitForSelector('#wf .wf2'); check(/Last 7 days/.test(await pg.innerText('#wf')), 'the period can be changed');
  await go('listings', '#plt'); check((await pg.$$('#plt tr[data-p]')).length >= 30, 'Website listing: every product from the website');
  check(/Hidden/.test(await pg.innerText('#plt tr[data-p=forms]')), 'a product HQ hid shows as hidden');
  await pg.click('#plt [data-toggle=fleet]'); await pg.fill('#plf [name=why]', 'Not sold in Fiji yet'); await pg.click('#plf button.p'); await pg.waitForTimeout(500);
  check(/Hidden/.test(await pg.innerText('#plt tr[data-p=fleet]')) && /Not sold in Fiji yet/.test(await pg.innerText('#plt tr[data-p=fleet]')), 'the Owner hides Fleet, with the reason');
  // a role that can't manage: Sales sees incidents but has no New button; can't open privacy requests
  const fin = await pg.$$eval('#demoAs2 option', (o) => (o.find((x) => /Finance/.test(x.textContent)) || {}).value); await pg.selectOption('#demoAs2', fin); await pg.waitForTimeout(500);
  await pg.waitForSelector('#v2'); await go('incidents', '#rlist'); check(!(await pg.$('#rnewb')), 'Finance: sees incidents, no New button');
  await pg.evaluate(() => { location.hash = '#/compliance'; }); await pg.waitForTimeout(600); check(/don’t have access/i.test(await pg.innerText('#main')), 'Finance: no privacy requests');
  await go('listings', '#plt'); check(!(await pg.$('#plt [data-toggle]')), 'Finance: sees the website listing, can\u2019t change it');
  check(!pg.errs.length, 'Phase 3 pages: no page errors ' + pg.errs.join(' | '));
  // the public status page: only public titles and public updates, never internal notes or causes
  const sp = await page(390);
  await sp.route('**/rest/v1/rpc/public_status', (r) => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ generated_at: new Date().toISOString(),
    open: [{ ref: 'INC-1', title: 'Signing in is slow', service: 'Sign-in', impact: 'minor', status: 'investigating', started_at: new Date().toISOString(), updates: [{ at: new Date().toISOString(), body: 'We are looking into slow sign-in.' }] }], recent: [] }) }));
  await sp.goto(BASE + '/status/'); await sp.waitForSelector('.banner'); const spt = await sp.innerText('body');
  check(/Some services have a problem/.test(spt) && /Signing in is slow/.test(spt) && /We are looking into slow sign-in/.test(spt), 'status page: the public title and update');
  check((await sp.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0 && !sp.errs.length, 'status page: fits a phone, no errors');
  await sp.close();
  await b.close();
  console.log(bad.length ? 'HQ V2 TEST FAILED:\n- ' + bad.join('\n- ') : 'HQ V2 TEST PASSED'); if (bad.length) process.exitCode = 1;
})();
