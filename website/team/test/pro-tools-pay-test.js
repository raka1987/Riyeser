// Paying for the Riyeser Pro Tools (Assets, Desk, Sign, Inspect, Vault, Reports, Fleet, Compliance, Automate, Draw) in
// "Add to my plan": each US$10 a month with 5 users, US$3 for each extra user, monthly or yearly (10 months for 12, in
// the same subscription as the rest), and the launch offer never halves them. Against a pretend Supabase, at desktop and phone widths.
// Run: build the site, serve website/public on 8090, then `node website/team/test/pro-tools-pay-test.js [screenshots folder]`.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
const SHOTS = process.argv[2];
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const user = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@sample.test', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] };
const token = () => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, aal: 'aal2', amr: [{ method: 'totp', timestamp: 1 }], exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })}.sig`;
const WS = 'bbbbbbbb-0000-4000-8000-000000000001';
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

async function fakeServer(page, st) {
  await page.route('**/link/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.RIYESER_TEAM={supabaseUrl:"https://fake.supabase.test",supabaseKey:"sb_publishable_test"};' }));
  await page.route('https://fake.supabase.test/**', async (r) => {
    const u = new URL(r.request().url()); const fn = u.pathname.replace('/rest/v1/rpc/', '');
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const body = JSON.parse(r.request().postData() || '{}');
    if (u.pathname === '/auth/v1/token') return json({ access_token: token(), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user });
    if (u.pathname === '/auth/v1/user') return json(user);
    if (u.pathname.startsWith('/auth/v1/factors')) return json([]);
    if (u.pathname === '/rest/v1/members' && u.search.includes('workspaces')) return json([{ role: 'owner', job_role: 'owner', display_name: 'Alex Sample', workspaces: { id: WS, name: 'Sample Plumbing', invite_code: 'ABCD1234', company_code: 'RIY-7K3M-Q2' } }]);
    if (u.pathname === '/rest/v1/members') return json([{ user_id: user.id, display_name: 'Alex Sample', role: 'owner', job_role: 'owner', extension: 101 }]);
    if (u.pathname === '/rest/v1/channels') return json([{ id: 'c1', kind: 'channel', name: 'general', topic: null }]);
    const lic = { modules: { basic: { status: 'trial', active: true, trial_ends: day(60), days_left: 60 }, pro_assets: { status: 'trial', active: true, trial_ends: day(60), days_left: 60 } },
      seats: { included: 3, extra: 0, used: 1 }, billing: 'monthly', early_bird: false };
    if (fn === 'company_licence') return json(lic);
    if (fn === 'billing_test_ok') return json(!!st.testOk);
    if (fn === 'billing_quote') { st.quotes.push(body); return json({ modules: body.mods, people: body.people, billing: body.billing_period, amount: st.amount(body), early_bird: false, charge_from: day(60), charged_today: false }); }
    if (fn === 'my_billing') return json({ licence: lic, subscription: null, orders: [], payments: [], seller: { name: 'Riyeser' }, grace_days: 7, bank_ready: true });
    if (u.pathname === '/functions/v1/paypal/status') return json({ ready: true, env: 'sandbox', credentials: true, webhooks: true });
    return json([]);
  });
}
const signIn = async (pg) => { await pg.waitForSelector('#gf'); if (await pg.$('[data-go=in].on') === null) await pg.click('.gtabs [data-go=in]');
  await pg.fill('input[name=email]', user.email); await pg.fill('input[name=password]', 'a-good-password'); await pg.click('button[type=submit]'); };

(async () => {
  const b = await chromium.launch(); const errs = [];
  for (const [w, name] of [[1300, 'desktop'], [390, 'phone']]) {
    const pg = await b.newPage({ viewport: { width: w, height: 900 }, deviceScaleFactor: 2 }); pg.on('pageerror', (e) => errs.push(e.message));
    const st = { quotes: [], amount: () => 0, testOk: name === 'desktop' };
    // the database's sums for what this test ticks (riyeser_plan): Assets with 7 users 10 + 2 x 3 (5 included); Basics 10 (halved by the offer elsewhere)
    st.amount = (q) => (q.billing_period === 'yearly' ? 10 : 1) * (q.mods.includes('pro_assets') ? 10 + 3 * Math.max(0, (q.users.pro_assets || 5) - 5) : 0) + (q.mods.includes('basic') ? 10 : 0) + (q.mods.includes('pro_vault') ? 10 : 0) + (q.mods.includes('payment_test') ? 1 : 0);
    await fakeServer(pg, st);
    await pg.goto(`${BASE}/link/?add=pro_assets&buy=1&period=yearly`); await signIn(pg); await pg.waitForSelector('#apf');
    check(await pg.isChecked('input[name=m][value=pro_assets]'), `${name}: ?add=pro_assets ticks Assets`);
    check(await pg.isChecked('input[name=period][value=yearly]') && !(await pg.isDisabled('input[name=period][value=yearly]')), `${name}: yearly can be chosen with Assets`);
    check(/Assets/.test(await pg.textContent('.apm[data-row=pro_assets]')) && /US\$10 a month/.test(await pg.textContent('.apm[data-row=pro_assets]')), `${name}: Assets US$10 a month`);
    check((await pg.$$('.apm[data-row^=pro_]')).length === 10, `${name}: all ten programs listed`);
    await pg.fill('input[data-u=pro_assets]', '7'); await pg.dispatchEvent('input[data-u=pro_assets]', 'input'); await pg.waitForTimeout(400);
    const brk = await pg.textContent('#apbrk');
    check(/Assets \(US\$10 \+ 2 extra users × US\$3\)/.test(brk) && /US\$16/.test(brk), `${name}: 2 extra users at US$3 (${brk.trim()})`);
    check(/US\$160\.00/.test(await pg.textContent('#aptotal')) && /a year/.test(await pg.textContent('#aptotal')), `${name}: yearly US$160.00 (US$16 a month x 10)`);
    await pg.click('input[name=period][value=monthly]'); await pg.waitForTimeout(300);
    check(/US\$16\.00/.test(await pg.textContent('#aptotal')) && /a month/.test(await pg.textContent('#aptotal')), `${name}: monthly US$16.00 a month`);
    await pg.click('input[name=m][value=basic]'); await pg.fill('input[data-u=basic]', '6'); await pg.dispatchEvent('input[data-u=basic]', 'input'); await pg.waitForTimeout(400);
    check(/Accounting Basics \(US\$10 \+ 1 extra user × US\$7\)/.test(await pg.textContent('#apbrk')), `${name}: Basics keeps US$7 extra users`);
    await pg.click('input[name=period][value=yearly]'); await pg.click('input[name=m][value=pro_vault]'); await pg.waitForTimeout(400);
    check(await pg.isChecked('input[name=period][value=yearly]'), `${name}: ticking Vault keeps yearly`);
    const last = st.quotes[st.quotes.length - 1];
    check(last && last.billing_period === 'yearly' && last.mods.includes('pro_vault'), `${name}: the database is asked for yearly`);
    // the US$1 payment test: only for Riyeser's HQ owner (desktop run here), never for anyone else (phone run)
    if (st.testOk) {
      check(/Only you see this/.test(await pg.textContent('.apm[data-row=payment_test]')), `${name}: the HQ owner gets the US$1 payment test`);
      for (const m of await pg.$$eval('input[name=m]:checked', (xs) => xs.map((x) => x.value))) await pg.click(`input[name=m][value=${m}]`); await pg.click('input[name=period][value=monthly]'); await pg.click('input[name=m][value=payment_test]'); await pg.waitForTimeout(400);
      check(/Payment test \(US\$1\)/.test(await pg.textContent('#apbrk')) && /US\$1\.00/.test(await pg.textContent('#aptotal')), `${name}: US$1 on its own`);
    } else check(!(await pg.$('.apm[data-row=payment_test]')), `${name}: customers never see the payment test`);
    const wide = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(wide <= 0, `${name}: fits (${wide})`);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await (await pg.$('.mcard')).screenshot({ path: path.join(SHOTS, `pro-tools-add-to-plan-${name}.png`) }); }
    await pg.close();
  }
  check(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
  console.log(failed ? `${failed} FAILED` : 'ALL PRO TOOLS PAY TESTS PASSED'); process.exit(failed ? 1 : 0);
})();
