// FIX-09: "Getting set up" on the Riyeser Link home page, for owners and admins: business details, two-step sign-in,
// people, a linked PC and the plan, each ticked from real data only, each with a button that opens what finishes it.
// Hidden when all done, or after "Hide this"; never shown to staff. Desktop and phone (390 px), against a pretend Supabase.
// Run: build the site, serve website/public on 8090 (or LINK_BASE), then `node website/team/test/setup-test.js`.
const { chromium } = require('playwright');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const user = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@sample.test', aud: 'authenticated', role: 'authenticated', factors: [] };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

async function open(b, o = {}) {
  const pg = await b.newPage({ viewport: { width: o.width || 1366, height: 900 } }); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  const aal = o.aal || 'aal1';
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, aal, amr: [{ method: 'password', timestamp: 1 }], exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })}.sig`;
  const ws = { id: 'w1', name: 'Sample Plumbing', invite_code: 'AB12CD34', company_code: 'RIY-7K3M-Q2', kind: 'business', country: 'Fiji', ...(o.details ? { tax_number: '50-12345-0-1', address: '4 Harbour Rd, Suva', phone: '+679 330 0000', email: 'office@sample.test' } : {}) };
  await pg.route('**/link/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.RIYESER_TEAM={supabaseUrl:"https://fake.supabase.test",supabaseKey:"sb_publishable_test"};' }));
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
    if (fn === 'billing_quote') return json({ amount: 29, first_amount: 15, founding: true, early_bird: true, due_now: 15, charge_from: day(80), charged_today: false });
    return json([]);
  });
  await pg.goto(`${BASE}/link/`); await pg.waitForSelector('#gf');
  await pg.fill('#gf input[name=email]', user.email); await pg.fill('#gf input[name=password]', 'pw-12345678'); await pg.click('#gf button[type=submit]');
  await pg.waitForSelector('.hmain', { timeout: 10000 }); await pg.waitForFunction(() => !document.getElementById('hloading'), null, { timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(300);
  return { pg, errs };
}
const steps = (pg) => pg.$$eval('#hsetup li', (ls) => ls.map((l) => [l.dataset.hstep, l.classList.contains('on')]));

(async () => {
  const b = await chromium.launch();
  // a new owner: nothing done yet
  { const { pg, errs } = await open(b);
    const s = await steps(pg);
    check(s.map((x) => x[0]).join() === 'details,mfa,people,pc,plan' && s.every((x) => !x[1]), `new owner: five steps, none done (${JSON.stringify(s)})`);
    check(/0 of 5 done/.test(await pg.textContent('#hsetup h2')), 'says 0 of 5 done');
    check(/80 days left/.test(await pg.textContent('[data-hstep=plan]')), 'the plan step says how long the free trial has left');
    await pg.click('[data-setup=details]'); await pg.waitForSelector('.mcard'); check(/business|details/i.test(await pg.textContent('.mcard')), 'Add details opens the business details'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
    if (await pg.$('.mcard #cl')) await pg.click('.mcard #cl');
    await pg.click('[data-setup=plan]'); await pg.waitForSelector('#apf'); check(true, 'See plans opens Add to my plan'); await pg.click('#apf #cl');
    await pg.click('#hsetupx'); check(!(await pg.$('#hsetup')), 'Hide this hides it');
    await pg.reload(); await pg.waitForSelector('.hmain'); await pg.waitForTimeout(800); check(!(await pg.$('#hsetup')), 'and it stays hidden for this business');
    check(!errs.length, `no page errors ${errs.join(' | ')}`); await pg.close(); }
  // part way: details, two-step sign-in and a PC done
  { const { pg } = await open(b, { details: true, aal: 'aal2', pc: true });
    const s = Object.fromEntries(await steps(pg));
    check(s.details && s.mfa && s.pc && !s.people && !s.plan, `part way: details, two-step and PC ticked from the data (${JSON.stringify(s)})`);
    check(/3 of 5 done/.test(await pg.textContent('#hsetup h2')) && (await pg.getAttribute('.hsetup-bar', 'aria-valuenow')) === '3', '3 of 5 done, and the progress bar says so');
    await pg.close(); }
  // everything done: no card
  { const { pg } = await open(b, { details: true, aal: 'aal2', pc: true, people: true, plan: true });
    check(!(await pg.$('#hsetup')), 'all done: the card is gone'); await pg.close(); }
  // staff never see it
  { const { pg } = await open(b, { role: 'member', people: true });
    check(!(await pg.$('#hsetup')), 'staff: no setup card'); await pg.close(); }
  // phone
  { const { pg, errs } = await open(b, { width: 390 });
    check(!!(await pg.$('#hsetup')) && (await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, 'phone: the card fits, no sideways scroll');
    const small = await pg.$$eval('#hsetup button', (bs) => bs.filter((x) => x.getBoundingClientRect().height < 32).length);
    check(small === 0, 'phone: buttons are big enough to tap');
    check(!errs.length, `phone: no page errors ${errs.join(' | ')}`); await pg.close(); }
  await b.close();
  console.log(failed ? `${failed} SETUP CHECK(S) FAILED` : 'ALL SETUP CHECKS PASSED');
  process.exit(failed ? 1 : 0);
})();
