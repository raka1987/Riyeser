// "Add to my plan" with pricing v4: the 10 Pro Tools Windows programs (Assets, Desk, Sign, Inspect, Vault, Reports, Fleet,
// Compliance, Automate, Draw) come with the Pro Tools plan (US$15 founding, 5 users, US$5 each extra) and buying Pro
// Tools switches them on; Business Suite US$25, 2 registers; and the US$1 payment test, for Riyeser's HQ owner only. Against a pretend Supabase, at desktop and phone widths.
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
    const lic = { modules: { basic: { status: 'trial', active: true, trial_ends: day(60), days_left: 60 }, plus: { status: 'trial', active: true, trial_ends: day(60), days_left: 60 } },
      seats: { included: 3, extra: 0, used: 1 }, billing: 'monthly', early_bird: false };
    if (fn === 'company_licence') return json(lic);
    if (fn === 'billing_test_ok') return json(!!st.testOk);
    if (fn === 'billing_quote') { st.quotes.push(body); const a = st.amount(body); return json({ modules: body.mods, people: body.people, billing: body.billing_period, amount: a, list_amount: a, founding: true, early_bird: true, charge_from: day(60), charged_today: false }); }
    if (fn === 'my_billing') return json({ licence: lic, subscription: null, orders: [], payments: [], seller: { name: 'Riyeser' }, grace_days: 7, bank_ready: true });
    if (u.pathname === '/functions/v1/paypal/status') return json({ ready: true, env: 'sandbox', credentials: true, webhooks: true });
    if (fn === 'billing_test_ok') return json(!!st.testOk);
    return json([]);
  });
}
const signIn = async (pg) => { await pg.waitForSelector('#gf'); if (await pg.$('[data-go=in].on') === null) await pg.click('.gtabs [data-go=in]');
  await pg.fill('input[name=email]', user.email); await pg.fill('input[name=password]', 'a-good-password'); await pg.click('button[type=submit]'); };
const PRO = ['pro_assets', 'pro_desk', 'pro_sign', 'pro_inspect', 'pro_vault', 'pro_reports', 'pro_fleet', 'pro_compliance', 'pro_automate', 'pro_draw'];

(async () => {
  const b = await chromium.launch(); const errs = [];
  for (const [w, name] of [[1300, 'desktop'], [390, 'phone']]) {
    const pg = await b.newPage({ viewport: { width: w, height: 900 }, deviceScaleFactor: 2 }); pg.on('pageerror', (e) => errs.push(e.message));
    // the database's sums (riyeser_plan, founding price): Pro Tools 15, Business Suite 25, US$5 a user over 5, US$15 a register over 2
    const st = { quotes: [], testOk: name === 'desktop' };
    st.amount = (q) => { const u = q.users || {}; let a = 0;
      if (q.mods.some((m) => PRO.includes(m) || m === 'basic')) a += 15 + 5 * Math.max(0, (u.pro || 5) - 5);
      if (q.mods.includes('pos')) a += 25 + 5 * Math.max(0, (u.business || 5) - 5) + 15 * Math.max(0, (q.tills || 2) - 2);
      if (q.mods.includes('payment_test')) a += 1;
      return a * (q.billing_period === 'yearly' ? 10 : 1); };
    await fakeServer(pg, st);
    await pg.goto(`${BASE}/link/?add=basic&buy=1`); await signIn(pg); await pg.waitForSelector('#apf');
    const row = await pg.textContent('.apm[data-row=pro]');
    check(/Pro Tools/.test(row) && /US\$15 a month/.test(row) && /Assets, Inspect, Sign, Vault/.test(row), `${name}: Pro Tools says it includes the Windows programs (${row.trim().slice(0, 160)})`);
    await pg.waitForTimeout(400);
    let last = st.quotes[st.quotes.length - 1];
    check(last && PRO.every((m) => last.mods.includes(m)), `${name}: buying Pro Tools switches on all 10 Windows programs`);
    await pg.fill('input[data-u=pro]', '7'); await pg.dispatchEvent('input[data-u=pro]', 'input'); await pg.waitForTimeout(400);
    check(/US\$25\.00/.test(await pg.textContent('#aptotal')), `${name}: Pro Tools, 7 users = 15 + 2 x 5 (${(await pg.textContent('#aptotal')).trim()})`);
    if (st.testOk) {
      check(/Only you see this/.test(await pg.textContent('.apm[data-row=payment_test]')), `${name}: the HQ owner gets the US$1 payment test`);
      for (const m of await pg.$$eval('input[name=m]:checked', (xs) => xs.map((x) => x.value))) await pg.click(`input[name=m][value=${m}]`);
      await pg.click('input[name=m][value=payment_test]'); await pg.waitForTimeout(400);
      check(/Payment test \(US\$1\)/.test(await pg.textContent('#apbrk')) && /US\$1\.00/.test(await pg.textContent('#aptotal')), `${name}: US$1 on its own (${(await pg.textContent('#aptotal')).trim()})`);
      last = st.quotes[st.quotes.length - 1];
      check(last && last.mods.length === 1 && last.mods[0] === 'payment_test', `${name}: the database is asked for the payment test only`);
    } else check(!(await pg.$('.apm[data-row=payment_test]')), `${name}: customers never see the payment test`);
    const wide = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(wide <= 0, `${name}: fits (${wide})`);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await (await pg.$('.mcard')).screenshot({ path: path.join(SHOTS, `add-to-plan-v4-${name}.png`) }); }
    await pg.close();
  }
  check(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
  console.log(failed ? `${failed} FAILED` : 'ALL PRO TOOLS PAY TESTS PASSED'); process.exit(failed ? 1 : 0);
})();
