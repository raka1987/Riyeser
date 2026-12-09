// Customer experience brief (2 Dec 2026), the account home after sign-up (it replaced FIX-09's "Getting set up" list):
//   A08: each plan's state and next action: free trial (exact end date, days left, Choose how to pay), not started
//   (Start free trial, which calls start_plan_trial), trial ended (records kept, Activate subscription), paid; staff see
//   the plans but no buttons. No set-up checklist; two-factor authentication is offered under Account.
//   Get Riyeser Central (Windows download; Email me the link / Copy link); the Home / Apps / Billing / Account menu.
// Desktop (1280) and phone (390 px), against a pretend Supabase.
// Run: build the site, serve website/public on 8090 (or LINK_BASE), then `node website/team/test/setup-test.js`.
const { chromium } = require('playwright');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const user = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@sample.test', aud: 'authenticated', role: 'authenticated', factors: [] };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

async function open(b, o = {}) {
  const pg = await b.newPage({ viewport: { width: o.width || 1280, height: 900 }, ...(o.ua ? { userAgent: o.ua } : {}) }); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  const aal = o.aal || 'aal1';
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, aal, amr: [{ method: 'password', timestamp: 1 }], exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })}.sig`;
  const ws = { id: 'w1', name: 'Sample Plumbing', invite_code: 'AB12CD34', company_code: 'RIY-7K3M-Q2', kind: 'business', country: 'Fiji', ...(o.details ? { tax_number: '50-12345-0-1', address: '4 Harbour Rd, Suva', phone: '+679 330 0000', email: 'office@sample.test' } : {}) };
  await pg.route('**/{link,account}/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.RIYESER_TEAM={supabaseUrl:"https://fake.supabase.test",supabaseKey:"sb_publishable_test"};' }));
  await pg.route('https://fake.supabase.test/**', async (r) => {
    const u = new URL(r.request().url()); const p = u.pathname; const fn = p.replace('/rest/v1/rpc/', '');
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/auth/v1/token') return json({ access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user });
    if (p === '/auth/v1/user') return json(user);
    if (p.startsWith('/auth/v1/factors')) return json([]);
    if (p === '/functions/v1/paypal/status') return json({ ready: false });
    if (p === '/rest/v1/members' && u.search.includes('workspaces')) return json([{ role: o.role || 'owner', job_role: 'owner', display_name: 'Alex Sample', workspaces: ws }]);
    if (p === '/rest/v1/members') return json([{ user_id: user.id, display_name: 'Alex Sample', role: o.role || 'owner', job_role: 'owner', extension: 101 },
      ...(o.people ? [{ user_id: 'u2', display_name: 'Sam Taylor', role: o.role === 'staff' ? 'owner' : 'member', job_role: 'staff', extension: 102 }] : [])]);
    if (p === '/rest/v1/devices') return json(o.pc ? [{ id: 'd1', user_id: user.id, device_name: 'OFFICE-PC', platform: 'windows', app_version: '2.11.9', last_seen: new Date().toISOString() }] : []);
    if (p === '/rest/v1/channels') return json([{ id: 'c1', kind: 'channel', name: 'general', topic: null }]);
    const lic = { modules: { basic: { status: 'trial', active: true, trial_ends: day(80), days_left: 80 }, calls: { status: 'trial', active: true, trial_ends: day(80), days_left: 80 } }, seats: { included: 5, extra: 0, used: 1 } };
    if (fn === 'company_licence') return json(lic);
    if (fn === 'my_billing') return json({ licence: lic, subscription: null, orders: o.plan ? [{ id: 'o1', ref: 'RI-10001', method: 'bank', status: 'pending', modules: ['basic'], amount: 29, total: 15, created_at: day(-1), due_date: day(13) }] : [], payments: [], seller: { name: 'Riyeser' }, grace_days: 7, bank_ready: true });
    if (fn === 'my_subscription') return json({ plans: o.sub || [{ plan: 'business', name: 'Business Suite', status: 'trial', trial_ends: day(80), days_left: 80 }, { plan: 'pro', name: 'Pro Tools', status: 'available' }] });
    if (fn === 'start_plan_trial') { o.started = JSON.parse(r.request().postData() || '{}'); o.sub = [{ plan: 'business', name: 'Business Suite', status: 'trial', trial_ends: day(80), days_left: 80 }, { plan: 'pro', name: 'Pro Tools', status: 'trial', trial_ends: day(90), days_left: 90 }]; return json({ plan: 'pro', trial_ends: day(90) }); }
    if (fn === 'email_me_download') { o.mailed = true; return json({ sent_to: user.email }); }
    if (fn === 'billing_quote') return json({ amount: 29, first_amount: 15, founding: true, early_bird: true, due_now: 15, charge_from: day(80), charged_today: false });
    return json([]);
  });
  await pg.goto(`${BASE}/link/`); await pg.waitForSelector('#gf');
  await pg.fill('#gf input[name=email]', user.email); await pg.fill('#gf input[name=password]', 'pw-12345678'); await pg.click('#gf button[type=submit]');
  await pg.waitForSelector('.hmain', { timeout: 10000 }); await pg.waitForFunction(() => !document.getElementById('hloading'), null, { timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(300);
  return { pg, errs, o };
}
const planRow = (pg, id) => pg.textContent(`.cxplan[data-plan=${id}]`);
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

(async () => {
  const b = await chromium.launch();
  // a new owner on Windows: Business Suite on trial, Pro Tools not started
  { const { pg, errs, o } = await open(b, { ua: WIN });
    await pg.waitForSelector('.cxplan');
    check(!(await pg.$('#hsetup')), 'no set-up checklist');
    const bs = await planRow(pg, 'business');
    check(/Free trial/.test(bs) && /Ends /.test(bs) && /80 days left/.test(bs), `trial: the exact end date and days left (${bs.replace(/\s+/g, ' ')})`);
    check(/No payment is required during your free trial/.test(await pg.textContent('#cxsub')), 'says no payment is required during the trial');
    check(/Not started/.test(await planRow(pg, 'pro')), 'Pro Tools: not started');
    check(!!(await pg.$('#cxdl')), 'Windows: Download for Windows');
    check((await pg.$$eval('.cxtile b', (x) => x.map((e) => e.textContent))).includes('POS'), 'your applications: the Business Suite ones');
    check(!(await pg.$$eval('.cxtile b', (x) => x.map((e) => e.textContent))).includes('Estimate'), 'not the Pro Tools ones (not started)');
    check(!!(await pg.$('#cx-account #hmfa')), 'two-factor authentication is offered under Account, not on top');
    await pg.click('[data-cxtrial=pro]'); await pg.waitForFunction(() => /Free trial/.test((document.querySelector('.cxplan[data-plan=pro]') || {}).textContent || ''), null, { timeout: 8000 });
    check(o.started && o.started.pl === 'pro', 'Start free trial calls start_plan_trial for Pro Tools');
    await pg.click('[data-cxbuy=business]'); await pg.waitForSelector('#apf'); check(true, 'Choose how to pay opens Add to my plan'); await pg.click('#apf #cl');
    await pg.click('#cxmail'); await pg.waitForTimeout(300); check(o.mailed, 'Email me the download link');
    await pg.click('[data-cxnav=cx-account]'); await pg.waitForTimeout(600);
    check(await pg.evaluate(() => Math.abs(document.getElementById('cx-account').getBoundingClientRect().top) < 140), 'the menu goes to Account');
    check(!errs.length, `no page errors ${errs.join(' | ')}`); await pg.close(); }
  // just signed up: nothing on yet -> "Choose what to try", both plans with Start free trial
  { const { pg } = await open(b, { sub: [{ plan: 'business', name: 'Business Suite', status: 'available' }, { plan: 'pro', name: 'Pro Tools', status: 'available' }] });
    await pg.waitForSelector('.cxplan');
    check(/Choose what to try/.test(await pg.textContent('#cxsubh')) && (await pg.$$('[data-cxtrial]')).length === 2, 'new account: Choose what to try, Start free trial on both plans');
    check(/press Start free trial/.test(await pg.textContent('.cxapps')), 'your applications: says how to get them');
    await pg.close(); }
  // trial ended: records kept, Activate subscription
  { const { pg } = await open(b, { sub: [{ plan: 'business', name: 'Business Suite', status: 'ended' }, { plan: 'pro', name: 'Pro Tools', status: 'active', paid_until: day(200), days_left: 200 }] });
    await pg.waitForSelector('.cxplan');
    const bs = await planRow(pg, 'business');
    check(/Trial ended/.test(bs) && /records are kept/.test(bs) && !!(await pg.$('[data-cxbuy=business]')), 'trial ended: records kept, Activate subscription');
    check(/Paid/.test(await planRow(pg, 'pro')) && !(await pg.$('[data-cxbuy=pro]')), 'paid: Paid, no button');
    await pg.close(); }
  // staff: the plans, no buttons, no Billing
  { const { pg } = await open(b, { role: 'member', people: true });
    await pg.waitForSelector('.cxplan');
    check(!(await pg.$('[data-cxtrial], [data-cxbuy]')), 'staff: no trial or pay buttons');
    check(!(await pg.$('[data-cxnav=cx-billing]')), 'staff: no Billing in the menu');
    await pg.close(); }
  // phone (not Windows): one column, the menu at the bottom, Email me the link
  { const { pg, errs } = await open(b, { width: 390 });
    await pg.waitForSelector('.cxplan');
    check((await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, 'phone: no sideways scroll');
    check(!(await pg.$('#cxdl')) && !!(await pg.$('#cxmail')), 'phone: Email me the link instead of a Windows download');
    const small = await pg.$$eval('#cxhome button, .cxnav a', (bs) => bs.filter((x) => { const r = x.getBoundingClientRect(); return r.width && r.height < 40; }).map((x) => x.textContent.trim()).slice(0, 5));
    check(small.length === 0, `phone: buttons are big enough to tap ${small.join(', ')}`);
    check(!errs.length, `phone: no page errors ${errs.join(' | ')}`); await pg.close(); }
  await b.close();
  console.log(failed ? `${failed} HOME CHECK(S) FAILED` : 'ALL HOME CHECKS PASSED');
  process.exit(failed ? 1 : 0);
})();
