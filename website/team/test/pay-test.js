// Paying for Riyeser: riyeser.com's buttons -> sign up or sign in -> Add to my plan -> PayPal or bank transfer -> Billing.
// Against a pretend Supabase (and a pretend paypal function), at desktop and phone (390px) widths.
//  1. Every paid program has "Start free for 90 days" and "Buy now" (pricing rows and checklists, program pages); the
//     calculator's "Buy this plan" carries the programs, people and yearly. All go to /link/?signup&add=…
//  2. Sign-up keeps ?add=… in the confirmation email's link; signing in instead opens "Add to my plan" for that program.
//  3. Add to my plan (pricing v4): the two plans, users per plan (5 included, then US$5), POS registers (2 included, then
//     US$15), monthly or yearly (10 months for 12); the total matches riyeser_plan; the database's founding price shows.
//  4. Pay with PayPal: to PayPal and back (?paid=RI-…): "Thanks, we're confirming your payment", then confirmed.
//  5. Bank transfer: an invoice with the number, US$ amount, due date, reference and bank details; the printable invoice.
//  6. Billing: the subscription, next charge, a failed payment's grace date, invoices, payment history, receipts, Manage in
//     PayPal, Cancel (the in-page question, what happens). PayPal not set up: only bank transfer.
//  7. Admins and staff: no billing, and "only the owner can pay". No browser pop-ups (confirm/prompt) anywhere.
//  8. The price lists agree: website/prices.mjs, team.js, hq.js and riyeser_price() in team-chat.sql.
// Run: build the site, serve website/public on 8090, then `node website/team/test/pay-test.js [screenshots folder]`.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
const SHOTS = process.argv[2];
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const user = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@sample.test', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] };
const token = (aal = 'aal2') => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, aal, amr: [{ method: 'totp', timestamp: 1 }], exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })}.sig`;
const WS = 'bbbbbbbb-0000-4000-8000-000000000001';
// Pricing v4 (the same sums as riyeser_plan): two plans, any program brings its plan; users per plan (5 included, then
// US$5), Business Suite 2 registers included (US$15 after); founding price unless list is asked for.
const PLANS = [{ id: 'pro', mods: ['basic', 'estimate', 'as_built', 'pro_assets', 'pro_desk', 'pro_sign', 'pro_inspect', 'pro_vault', 'pro_reports', 'pro_fleet', 'pro_compliance', 'pro_automate', 'pro_draw'], founding: 15, list: 29 }, { id: 'business', mods: ['plus', 'bookings', 'calls', 'payroll', 'pos'], founding: 25, list: 49 }];
const bill = (mods, people, period, list, users, tills) => { let sum = 0;
  PLANS.forEach((p) => { if (!(mods || []).some((m) => p.mods.includes(m))) return;
    const v = [p.id, ...p.mods.filter((m) => m !== 'pos')].map((k) => Number((users || {})[k])).filter((n) => n > 0); const n = v.length ? Math.max(...v) : (people || 5);
    sum += (list ? p.list : p.founding) + Math.max(0, n - 5) * 5 + (p.id === 'business' ? Math.max(0, (tills || 2) - 2) * 15 : 0); });
  return sum * (period === 'yearly' ? 10 : 1); };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const printShot = async (pg, name) => { if (!SHOTS) return; await pg.emulateMedia({ media: 'print' }); await pg.screenshot({ path: path.join(SHOTS, name), fullPage: true }); await pg.emulateMedia({ media: 'screen' }); };
const shot = async (pg, name, sel) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true });
  if (sel) await (await pg.$(sel)).screenshot({ path: path.join(SHOTS, name) }); else await pg.screenshot({ path: path.join(SHOTS, name), fullPage: true }); };

async function fakeServer(page, opts = {}) {
  const seller = { name: 'Riyeser Pty Ltd', address: '1 George St, Sydney NSW 2000', tax_label: 'ABN', tax_number: '12 345 678 901', email: 'accounts@riyeser.com',
    bank: opts.noBank ? { account_number: '' } : { account_name: 'Riyeser Pty Ltd', bank_name: 'Westpac', bsb: '032-000', account_number: '123456', swift: 'WPACAU2S', note: '' } };
  const st = { orders: [], payments: [], calls: [], signup: null, cancelled: false, subscribeBody: null, polls: 0 };
  await page.route('**/link/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.RIYESER_TEAM={supabaseUrl:"https://fake.supabase.test",supabaseKey:"sb_publishable_test"};' }));
  await page.route('https://fake.supabase.test/**', async (r) => {
    const u = new URL(r.request().url()); const m = r.request().method(); const fn = u.pathname.replace('/rest/v1/rpc/', '');
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (m === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const body = JSON.parse(r.request().postData() || '{}');
    if (u.pathname.startsWith('/rest/v1/rpc/') || u.pathname.startsWith('/functions/')) st.calls.push(fn);
    if (u.pathname === '/auth/v1/signup') { st.signup = { ...body, redirectTo: u.searchParams.get('redirect_to') }; return json({ ...user, user_metadata: body.data }); }
    if (u.pathname === '/auth/v1/token') return json({ access_token: token(opts.aal), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user });
    if (u.pathname === '/auth/v1/user') return json(user);
    if (u.pathname === '/auth/v1/factors' || u.pathname.startsWith('/auth/v1/factors')) return json([]);
    if (u.pathname === '/rest/v1/members' && u.search.includes('workspaces')) return json([{ role: opts.role || 'owner', job_role: 'owner', display_name: 'Alex Sample', workspaces: { id: WS, name: 'Sample Plumbing', invite_code: 'AB12CD34', company_code: 'RIY-7K3M-Q2', kind: 'business', country: 'Fiji', address: '4 Harbour Rd, Suva', tax_number: '50-12345-0-1', email: 'office@sample.test' } }]);
    if (u.pathname === '/rest/v1/members') return json([{ user_id: user.id, display_name: 'Alex Sample', role: opts.role || 'owner', job_role: 'owner', extension: 101 }, { user_id: 'u2', display_name: 'Sam Taylor', role: opts.role === 'owner' || !opts.role ? 'admin' : 'owner', job_role: 'manager', extension: 102 }]);
    if (u.pathname === '/rest/v1/channels') return json([{ id: 'c1', kind: 'channel', name: 'general', topic: null }]);
    const lic = { modules: { basic: { status: 'trial', active: true, trial_ends: day(60), days_left: 60 }, plus: { status: 'trial', active: true, trial_ends: day(60), days_left: 60 },
      payroll: { status: 'trial', active: true, trial_ends: day(60), days_left: 60 }, pos: { status: 'ended', active: false }, bookings: { status: 'trial', active: true, trial_ends: day(60), days_left: 60 },
      as_built: { status: 'trial', active: true, trial_ends: day(60), days_left: 60 }, calls: st.orders.some((o) => o.method === 'paypal' && o.status === 'active') ? { status: 'active', active: true, paid_until: day(90), days_left: 90 } : { status: 'trial', active: true, trial_ends: day(60), days_left: 60 } },
      seats: { included: 5, extra: 0, used: 2 }, billing: 'monthly', early_bird: false };
    if (fn === 'company_licence') return json(lic);
    if (opts.oldDatabase && ['my_billing', 'billing_quote', 'billing_start'].includes(fn)) return json({ code: 'PGRST202', message: `Could not find the function public.${fn} in the schema cache` }, 404);
    const owner = !opts.role || opts.role === 'owner';
    if (['my_billing', 'billing_quote', 'billing_start'].includes(fn) && !owner) return json({ code: 'P0001', message: 'Only the business owner can see prices and pay for Riyeser.' }, 400);
    // pricing v4 as the database answers: amount = the list price, first_amount = the founding price (first 12 months)
    if (fn === 'billing_quote') { const founding = !opts.noEarly; const amount = bill(body.mods, body.people, body.billing_period, true, body.users, body.tills);
      const first = founding ? bill(body.mods, body.people, body.billing_period, false, body.users, body.tills) : null; const today = body.mods.includes('estimate');   // (pretend: Pro Tools' trial is over)
      return json({ modules: body.mods, people: body.people, billing: body.billing_period, amount, founding, early_bird: founding, list_amount: amount, first_amount: first, founding_amount: first, early_cycles: founding ? 12 : 0, due_now: first ?? amount,
        ...(opts.oldQuote ? {} : { charge_from: today ? day(0) : day(60), charged_today: today }) }); }
    if (fn === 'billing_start') { const early = !opts.noEarly; const amount = bill(body.mods, body.people, body.billing_period, true, body.users, body.tills);
      const first = early ? bill(body.mods, body.people, body.billing_period, false, body.users, body.tills) : null;
      const o = { id: 'o' + (st.orders.length + 1), ref: 'RI-' + (10001 + st.orders.length), method: body.pay_method, modules: body.mods, people: body.people, billing: body.billing_period, amount, users: body.users, tills: body.tills,
        first_amount: first, early_bird: early, early_cycles: early ? 12 : 0, total: first ?? amount, status: 'pending', due_date: body.pay_method === 'bank' ? day(14) : null,
        created_at: new Date().toISOString(), seller };
      st.orders.unshift(o); return json(o); }
    if (fn === 'billing_cancel_invoice') { const o = st.orders.find((x) => x.ref === body.invoice_ref); o.status = 'void'; return json(null); }
    if (fn === 'my_billing' && opts.kept) {
      // the database's kept copy of a receipt (billing_documents), as issued: different wording from today's details
      const doc = { kind: 'receipt', ref: 'RR-20001', issued_at: '2026-10-01T02:00:00Z', order_ref: 'RI-20001', seller: { ...seller, name: 'Riyeser (as issued)' },
        buyer: { name: 'Sample Plumbing', legal_name: 'Sample Plumbing Ltd (as issued)', email: 'old@sample.test', company_code: 'RIY-7K3M-Q2', contact: { name: 'Alex Sample' } },
        what: 'Payroll · 1 person · monthly', period_from: '2026-10-01', period_to: '2026-11-01', lines: [{ text: 'Riyeser: Payroll · 1 person · monthly, 1 Oct 2026 – 1 Nov 2026', amount: 25 }],
        total: 25, currency: 'USD', method: 'paypal', method_ref: '…AB12CD' };
      return json({ licence: lic, subscription: null, orders: [], payments: [{ id: 9, ref: 'RR-20001', order_ref: 'RI-20001', method: 'paypal', status: 'completed', amount: 25, currency: 'USD', at: doc.issued_at, period_to: '2026-11-01', modules: ['payroll'], module_names: ['Payroll'], people: 1, billing: 'monthly', seller, doc }],
        seller, grace_days: 7, paypal_manage_url: 'https://www.sandbox.paypal.com/myaccount/autopay/' });
    }
    if (fn === 'my_billing') {
      // back from PayPal: the webhook lands after a couple of looks
      const pp = st.orders.find((o) => o.method === 'paypal' && o.status !== 'void');
      if (pp && pp.status === 'pending' && st.approved && ++st.polls >= 2) { Object.assign(pp, { status: 'active', paid_through: day(90), works_until: day(90), next_charge_at: day(30), next_amount: pp.first_amount || pp.amount });
        st.payments.unshift({ id: 1, ref: 'RR-10001', order_ref: pp.ref, method: 'paypal', status: 'completed', amount: pp.first_amount || pp.amount, currency: 'USD', at: new Date().toISOString(), period_to: day(90), modules: pp.modules, module_names: ['Business Suite'], people: pp.people, billing: pp.billing, seller }); }
      if (pp && opts.failAfterPaid && pp.status === 'active' && !st.failed) { st.failed = true; Object.assign(pp, { status: 'payment_failed', grace_until: day(7), works_until: day(90) });
        st.payments.unshift({ id: 2, ref: null, order_ref: pp.ref, method: 'paypal', status: 'failed', amount: pp.first_amount, currency: 'USD', at: new Date().toISOString(), note: 'PayPal couldn\'t take the payment.', modules: pp.modules, module_names: ['Business Suite'] }); }
      if (pp && st.cancelled) pp.status = 'cancelled';
      return json({ licence: lic, subscription: pp && pp.status !== 'cancelled' ? pp : null, orders: st.orders.filter((o) => o.status !== 'void'), payments: st.payments, seller, grace_days: 7, paypal_manage_url: 'https://www.sandbox.paypal.com/myaccount/autopay/' }); }
    // the paypal function
    if (u.pathname === '/functions/v1/paypal/status') return json(opts.noPayPal ? { ready: false, credentials: false, webhooks: false, env: null, message: 'PayPal isn\'t set up yet.' } : { ready: true, env: 'sandbox', credentials: true, webhooks: true });
    if (u.pathname === '/functions/v1/paypal/subscribe') {
      st.subscribeBody = body; st.subscribeAuth = r.request().headers().authorization;
      const o = { id: 'o' + (st.orders.length + 1), ref: 'RI-' + (10001 + st.orders.length), method: 'paypal', modules: body.modules, people: body.people, billing: body.billing,
        amount: bill(body.modules, body.people, body.billing, true, body.users, body.tills), users: body.users, tills: body.tills, early_bird: true, early_cycles: 12, status: 'pending', created_at: new Date().toISOString(), seller };
      o.first_amount = bill(body.modules, body.people, body.billing, false, body.users, body.tills); o.total = o.first_amount; st.orders.unshift(o);
      // instead of PayPal's page, straight back as if approved
      st.approved = true; return json({ approve_url: `${BASE}/link/?paid=${o.ref}&subscription_id=I-SUB0001&ba_token=BA-1&token=EC-1`, ref: o.ref });
    }
    if (u.pathname === '/functions/v1/paypal/cancel') { st.cancelled = true; return json({ ok: true, works_until: day(90) }); }
    if (fn === 'my_refunds' || fn === 'my_tickets') return json([]);
    return json([]);
  });
  return st;
}
const signIn = async (pg) => { if (await pg.$('#cmin')) await pg.click('#cmin'); await pg.waitForSelector('#gf'); if (await pg.$('[data-go=in].on') === null) await pg.click('.gtabs [data-go=in]');
  await pg.fill('input[name=email]', user.email); await pg.fill('input[name=password]', 'a-good-password'); await pg.click('button[type=submit]'); };
const noScroll = async (pg) => { const r = await pg.evaluate(() => [document.documentElement.scrollWidth - innerWidth,
  [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed').slice(0, 5).map((e) => `${e.tagName}#${e.id}.${String(e.className).slice(0, 30)}[${e.textContent.trim().slice(0, 30)}] in ${e.parentElement.className}:${Math.round(e.getBoundingClientRect().right)}`)]);
  if (r[0] > 0) console.log('   too wide:', r[0], r[1].join(' ')); return r[0]; };

(async () => {
  const b = await chromium.launch(); const errs = []; const pops = [];
  const newPage = async (w, h = 900) => { const pg = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => { pops.push(d.type() + ': ' + d.message()); d.dismiss(); }); return pg; };

  // ---- 1. the website's buttons
  const web = await newPage(1300);
  await web.goto(`${BASE}/pricing.html`);
  const rows = await web.$$eval('tr[data-row]', (rs) => rs.map((r) => [r.dataset.row, [...r.querySelectorAll('.buybtns a')].map((a) => [a.textContent, a.getAttribute('href')])]));
  // pricing v4: every program on sale has Start free + Buy now; Invoices, PDF and Documents stay free until their paid
  // versions are released (no buttons on their rows); Link Office comes with Riyeser Link
  const NOT_SOLD = ['invoices', 'pdf', 'documents', 'link-office'];
  const sold = rows.filter(([m]) => !NOT_SOLD.includes(m));
  check(rows.some(([m, l]) => m === 'estimate' && l.length === 2), 'Estimate: Start free + Buy now');
  check(sold.length >= 6 && sold.every(([m, l]) => l.length === 2 && l[0][0] === 'Start your free trial' && l[0][1] === `/link/?signup&add=${m}` && l[1][0] === 'Buy now' && l[1][1] === `/link/?signup&add=${m}&buy=now`),
    `pricing rows: Start free + Buy now on every program on sale (${sold.map((r) => r[0]).join(', ')})`);
  check(rows.filter(([m]) => ['invoices', 'pdf', 'documents'].includes(m)).every(([, l]) => l.length === 0), 'Invoices, PDF, Documents: no buy buttons (free until their paid versions are released)');
  // the calculator: the two plans (founding prices from price-manifest.json), users per plan, yearly = 10 months
  const PM = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'price-manifest.json'), 'utf8'));
  const proF = PM.plans.pro.founding, bizF = PM.plans.business.founding, xu = PM.extra_user, inc = PM.users_included, yr = PM.yearly_months_charged;
  const usd = (n) => `US$${n % 1 ? n.toFixed(2) : n}`;
  await web.check('[data-m=pro]'); await web.check('[data-m=business]');
  check((await web.textContent('#total')) === `${usd(proF + bizF)} per business/month`, `calculator: both plans = ${usd(proF + bizF)} a month (${await web.textContent('#total')})`);
  await web.fill('[data-u=business]', String(inc + 2)); await web.dispatchEvent('[data-u=business]', 'input');
  check((await web.textContent('#total')) === `${usd(proF + bizF + 2 * xu)} per business/month`, `calculator: 2 extra Business Suite users (${await web.textContent('#total')})`);
  await web.check('#yearly');
  check((await web.textContent('#total')) === `${usd((proF + bizF + 2 * xu) * yr)} a year`, `calculator: yearly = ${yr} months (${await web.textContent('#total')})`);
  const pay = await web.getAttribute('#calcpay', 'href'), free = await web.getAttribute('#calcfree', 'href');
  check(pay.includes('add=basic') && pay.includes(',plus,') && pay.includes(`u=business:${inc + 2}`) && pay.includes('period=yearly') && pay.endsWith('&buy=1') && (await web.textContent('#calcpay')) === 'Buy this plan',
    `calculator: Buy this plan carries the plans, users and yearly (${pay})`);
  check(free === pay.replace(/&buy=1$/, ''), 'calculator: Start free carries it too');
  await web.uncheck('#yearly'); await web.uncheck('[data-m=pro]'); await web.uncheck('[data-m=business]');
  check(await web.isHidden('#calcbuy'), 'calculator: no buy buttons with nothing ticked');
  await web.check('[data-m=business]');
  await (await web.$('#link')).scrollIntoViewIfNeeded();
  if (SHOTS) { const box = await web.evaluate(() => { const t = document.querySelector('.ptable-wrap').getBoundingClientRect(); const g = [...document.querySelectorAll('.ptable tr.grp')].pop().getBoundingClientRect();
    return { x: t.left, y: g.top + scrollY, width: t.width, height: t.bottom - g.top }; });
    await web.screenshot({ path: path.join(SHOTS, 'pricing-buttons.png'), fullPage: true, clip: box }); }
  await shot(web, 'pricing-calculator-buy.png', '#calc');
  for (const [pagePath, m] of [['programs/pos.html', 'pos'], ['programs/accounting.html', 'plus'], ['programs/link.html', 'calls'], ['programs/payroll.html', 'payroll']]) {
    await web.goto(`${BASE}/${pagePath}`);
    const l = await web.$$eval(`.buybtns[data-buy="${m}"] a`, (as) => as.map((a) => a.getAttribute('href')));
    check(l.length >= 2 && l.includes(`/link/?signup&add=${m}&buy=now`) && l.includes(`/link/?signup&add=${m}`), `${pagePath}: price box buttons for ${m}`);
  }
  await web.goto(`${BASE}/programs/pos.html`); await shot(web, 'program-price-box.png', '.hero');

  // ---- 2. sign up keeps the program; sign in opens Add to my plan
  const pg = await newPage(1280); const st = await fakeServer(pg);
  await pg.goto(`${BASE}/pricing.html`); await pg.click('tr[data-row=calls] .buybtns a:has-text("Buy now")');
  await pg.waitForSelector('#gf'); check((await pg.textContent('#gf h1')).includes('Start your free trial') && await pg.isChecked('[name=plan][value=business]'), 'Buy now -> Start your free trial, with its plan chosen');
  await pg.fill('input[name=you]', 'Alex Sample'); await pg.fill('input[name=email]', user.email); await pg.fill('input[name=password]', 'a-good-password'); await pg.selectOption('[name=country]', 'Fiji'); await pg.check('[name=terms]');
  await pg.click('button[type=submit]'); await pg.waitForSelector('#checkmail');
  check(st.signup && st.signup.redirectTo === `${BASE}/link/?signup&add=calls&buy=now`, `the confirmation email comes back with the program (${st.signup && st.signup.redirectTo})`);
  await signIn(pg); await pg.waitForSelector('#apf');
  check(await pg.isChecked('#apf input[value=business]') && !(await pg.isChecked('#apf input[value=pro]')) && await pg.isHidden('#apf [data-row=pro]'), 'after sign-in: Add to my plan, Business Suite (Riyeser Link\'s plan) ticked, Pro Tools one tap away');
  // PAYPAL-LIVE: riyeser.com's Buy now ticks "Buy now: start my paid plan today"; this walk-through then chooses the trial-end start
  await pg.waitForSelector('#apstart:not([hidden])');
  check(await pg.isChecked('#apstart input[value=now]'), 'Buy now from riyeser.com: "Buy now: start my paid plan today" ticked');
  await pg.check('#apstart input[value=later]'); await pg.waitForTimeout(150);
  check(!(await pg.evaluate(() => location.search)).includes('add='), 'the address is tidied');
  // ---- 3. the total (pricing v4, the same sums as riyeser_plan)
  const total = () => pg.textContent('#aptotal');
  const BIZ = PLANS.find((p) => p.id === 'business').mods, PRO = PLANS.find((p) => p.id === 'pro').mods;
  const due = (mods, users, tills, period = 'monthly') => `US$${bill(mods, 5, period, false, users, tills).toFixed(2)}`;
  const users = async (m, n) => { await pg.fill(`#apf input[data-u=${m}]`, String(n)); await pg.dispatchEvent(`#apf input[data-u=${m}]`, 'input'); await pg.waitForTimeout(150); };
  check((await total()).includes(due(BIZ, { business: 5 }, 2)), `Business Suite, 5 users, 2 registers = ${due(BIZ, { business: 5 }, 2)} (${await total()})`);
  await users('business', 8);
  check((await total()).includes(due(BIZ, { business: 8 }, 2)) && (await pg.textContent('#apbrk')).includes('3 extra users × US$5'), `8 users: + 3 × US$5 (${await total()})`);
  await users('tills', 4);
  check((await total()).includes(due(BIZ, { business: 8 }, 4)) && (await pg.textContent('#apbrk')).includes('2 extra registers × US$15'), `4 registers: + 2 × US$15 (${await total()})`);
  await shot(pg, 'add-to-plan-business.png', '.mcard');
  check((await pg.textContent('#apeb')).includes('Founding price') && (await pg.textContent('#apeb')).includes(`Then the list price, US$${bill(BIZ, 5, 'monthly', true, { business: 8 }, 4).toFixed(2)} a month`), `the founding price from the database, then the list price (${await pg.textContent('#apeb')})`);
  check(/Nothing is charged today.*first payment is on .*when your free trial ends/.test(await pg.textContent('#apwhen')), `S10 on a free trial: nothing charged today (${await pg.textContent('#apwhen')})`);
  await pg.click('#apmore'); await pg.check('#apf input[value=pro]'); await pg.waitForTimeout(250);
  check((await total()).includes(due([...BIZ, ...PRO], { business: 8, pro: 5 }, 4)), `both plans (${await total()})`);
  check(/Charged today/.test(await pg.textContent('#apwhen')), `S10 a plan with no trial left: ${await pg.textContent('#apwhen')}`);
  await pg.check('#apf input[value=yearly]'); await pg.waitForTimeout(250);
  check((await total()).includes(due([...BIZ, ...PRO], { business: 8, pro: 5 }, 4, 'yearly')) && (await total()).includes('× 10'), `yearly = 10 months (${await total()})`);
  check(await pg.isVisible('#appaypal') && await pg.isVisible('#apbank'), 'both ways to pay');
  await shot(pg, 'add-to-plan.png', '.mcard');
  await pg.check('#apf input[value=monthly]'); await pg.uncheck('#apf input[value=pro]'); await users('business', 5); await users('tills', 2);
  await shot(pg, 'paypal-choice.png', '.mcard');
  // ---- 4. PayPal: away and back
  await pg.click('#appaypal'); await pg.waitForURL(/\?paid=RI-/); await pg.waitForSelector('#pdmsg');
  check((await pg.textContent('.mcard h3')).includes('Thanks, we\'re confirming your payment'), 'back from PayPal: "Thanks, we\'re confirming your payment"');
  const sb = st.subscribeBody || {};
  check(JSON.stringify(sb.modules) === JSON.stringify(PLANS.find((p) => p.id === 'business').mods) && sb.billing === 'monthly' && JSON.stringify(sb.users) === JSON.stringify({ business: 5 }) && sb.tills === 2 && /^Bearer /.test(st.subscribeAuth || ''),
    `the paypal function gets the plan, users and registers, with the owner's sign-in (${JSON.stringify(sb).slice(0, 160)})`);
  await shot(pg, 'paypal-confirming.png', '.mcard');
  await pg.waitForFunction(() => /Payment confirmed/.test((document.querySelector('.mcard h3') || {}).textContent || ''), null, { timeout: 15000 });
  check((await pg.textContent('#pdmsg')).includes('paid until'), `confirmed: ${(await pg.textContent('#pdmsg')).trim()}`);
  check(!(await pg.evaluate(() => location.search)).includes('paid='), 'the address is tidied after PayPal');
  await pg.click('.mcard #cl');
  // ---- 5. bank transfer for another program
  await pg.click('#haddplan'); await pg.waitForSelector('#apf');
  check(await pg.isHidden('#appaypal') && (await pg.textContent('#apf')).includes('You already pay by PayPal'), 'already on PayPal: only bank transfer for more');
  await pg.check('#apf input[value=pro]'); await pg.waitForTimeout(150); await pg.click('#apbank'); await pg.waitForSelector('#invref');
  const inv = (await pg.textContent('.mcard')).replace(/\s+/g, ' ');
  check(inv.includes('Invoice RI-10002') && inv.includes('US$15.00') && inv.includes('BSB032-000') && inv.includes('ReferenceRI-10002'), `the invoice: number, US$ amount (Pro Tools founding price), bank details, reference`);
  check(inv.includes('Due') && inv.includes('free trial carries on'), 'due date, and the trial carries on until paid');
  await shot(pg, 'bank-transfer-invoice.png', '.mcard');
  await pg.click('#invprint'); await pg.waitForSelector('#printdoc');
  const doc = (await pg.textContent('#printdoc')).replace(/\s+/g, ' ');
  check(doc.includes('Riyeser Pty Ltd') && doc.includes('ABN 12 345 678 901') && doc.includes('Bill to') && doc.includes('Sample Plumbing') && doc.includes('15.00') && doc.includes('Founding price'), 'printable invoice: seller (ABN), buyer, lines, total');
  await printShot(pg, 'invoice-print.png');
  await pg.emulateMedia({ media: 'print' });
  check(await pg.evaluate(() => getComputedStyle(document.getElementById('app')).display === 'none' && getComputedStyle(document.getElementById('printdoc')).display !== 'none'), 'printing shows only the invoice');
  await pg.emulateMedia({ media: 'screen' });
  await pg.click('.modal.printing #cl'); await pg.click('.mcard #cl');
  // ---- 6. Billing
  await pg.waitForSelector('#hbsub');
  const billing = (await pg.textContent('.hbill')).replace(/\s+/g, ' ');
  check(billing.includes('PayPal subscription') && billing.includes('Next charge US$25.00') && billing.includes('RI-10002') && billing.includes('Payment history') && billing.includes('RR-10001'), 'Billing: subscription, next charge, invoices, payment history');
  check(await pg.getAttribute('.hbill a:has-text("Manage in PayPal")', 'href') === 'https://www.sandbox.paypal.com/myaccount/autopay/', 'Manage in PayPal');
  await (await pg.$('#hbill')).scrollIntoViewIfNeeded(); await shot(pg, 'owner-billing.png', '.hbill');
  await pg.click('[data-rcpt="RR-10001"]'); await pg.waitForSelector('#printdoc');
  check((await pg.textContent('#printdoc')).includes('Receipt') && (await pg.textContent('#printdoc')).includes('Paid by PayPal'), 'a receipt');
  await printShot(pg, 'receipt-print.png'); await pg.click('.modal.printing #cl');
  await pg.click('#hbcancel'); await pg.waitForSelector('#askyes');
  const q = (await pg.textContent('.mcard')).replace(/\s+/g, ' ');
  check(q.includes('Cancel your PayPal subscription?') && q.includes('won\'t charge you again') && /keeps? working until/.test(q) && q.includes('Nothing is deleted'), 'Cancel: says what happens, in the page');
  await shot(pg, 'cancel-question.png', '.mcard');
  await pg.click('#askno'); check(!st.cancelled, 'Keep it: nothing cancelled');
  await pg.click('#hbcancel'); await pg.click('#askyes'); await pg.waitForTimeout(500);
  check(st.cancelled && (await pg.textContent('#phmsg')).includes('keeps working until'), 'cancelled, with the date');
  check((await noScroll(pg)) <= 0, 'desktop: no sideways scrolling');

  // ---- a failed payment: the exact grace date
  const fp = await newPage(1280); const fst = await fakeServer(fp, { failAfterPaid: true });
  await fp.goto(`${BASE}/link/?add=calls&buy=1`); await signIn(fp); await fp.waitForSelector('#apf'); await fp.click('#appaypal'); await fp.waitForURL(/\?paid=/);
  await fp.waitForFunction(() => /Payment confirmed|didn't/.test((document.querySelector('.mcard') || {}).textContent || ''), null, { timeout: 15000 });
  await fp.reload(); await fp.waitForSelector('#hbsub');
  const grace = new Date(Date.now() + 90 * 864e5).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  check((await fp.textContent('#hbsub')).includes('Payment didn\'t go through') && (await fp.textContent('#hbsub')).includes(grace), `failed payment: works until the exact date (${grace})`);
  check((await fp.textContent('#hbpay')).includes('Didn\'t go through'), 'the failed payment is in the history');
  void fst;

  // ---- the kept copy of a receipt: a billing email's link (?receipt=RR-…) opens it, exactly as issued ("1 person")
  const kp = await newPage(1280); await fakeServer(kp, { kept: true });
  await kp.goto(`${BASE}/link/?receipt=RR-20001`); await signIn(kp); await kp.waitForSelector('#printdoc', { timeout: 15000 });
  const kd = (await kp.textContent('#printdoc')).replace(/\s+/g, ' ');
  check(kd.includes('RR-20001') && kd.includes('Riyeser (as issued)') && kd.includes('Sample Plumbing Ltd (as issued)') && kd.includes('Payroll · 1 person · monthly') && kd.includes('Reference …AB12CD'),
    'a receipt link opens the copy kept when it was issued');
  check(!/[?&]receipt=/.test(kp.url()), 'the link is tidied from the address bar');
  check((await kp.textContent('#hbpay')).includes('Payroll'), 'Payment history says what was paid for');

  // ---- PayPal not set up: bank transfer only
  const np = await newPage(1280); await fakeServer(np, { noPayPal: true, noEarly: true });
  await np.goto(`${BASE}/link/?add=basic`); await signIn(np); await np.waitForSelector('#apf');
  check(await np.isHidden('#appaypal') && await np.isVisible('#apbank') && (await np.textContent('#apnopp')).includes('isn\'t switched on yet'), 'PayPal not set up: only bank transfer');
  check((await np.textContent('.mcard p')).includes('free trial: nothing to pay today'), 'Start free (no buy=1): the trial words');
  await np.click('#apbank'); await np.waitForSelector('#invref');
  check((await np.textContent('.mcard')).includes('US$29.00'), 'Pro Tools by bank, no founding places left: the list price US$29.00');
  await np.click('.mcard #cl');

  // an unpaid invoice can be cancelled (in-page question)
  await np.waitForSelector('[data-inv]'); await np.click('[data-inv]'); await np.waitForSelector('#invcancel');
  await np.click('#invcancel'); await np.waitForSelector('#askyes'); await np.click('#askyes'); await np.waitForTimeout(400);
  check(!(await np.textContent('.hbill')).includes('Due '), 'an unpaid invoice can be cancelled (in-page question)');

  // ---- no bank details yet and no PayPal (OWNER-PAYOFF): no payment buttons, "opening soon" with the trial's end
  const nb = await newPage(1280); await fakeServer(nb, { noPayPal: true, noBank: true });
  await nb.goto(`${BASE}/link/?add=pos&buy=1`); await signIn(nb); await nb.waitForSelector('#apf'); await nb.waitForTimeout(200);
  check(await nb.isHidden('#appaypal') && await nb.isHidden('#apbank') && /Online payments are opening soon\. Your (free trial runs until|90-day free trial starts today).*nothing to pay yet/.test(await nb.textContent('#apsoon')),
    `OWNER-PAYOFF payments not open: no buttons, ${await nb.textContent('#apsoon')}`);

  // ---- 7. an admin: no prices, no billing
  const ad = await newPage(1280); const ast = await fakeServer(ad, { role: 'admin' });
  await ad.goto(`${BASE}/link/?signup&add=plus&buy=1`); await signIn(ad); await ad.waitForSelector('.mcard');
  check((await ad.textContent('.mcard')).includes('Only the owner of Sample Plumbing (Sam Taylor) can pay'), 'admin: only the owner can pay');
  check(!(await ad.$('#hbill')) && !ast.calls.includes('my_billing') && !ast.calls.includes('billing_quote'), 'admin: no Billing, and never asks for it');
  // an older database: Billing hides, Buy now still explains
  const od = await newPage(1280); await fakeServer(od, { oldDatabase: true });
  await od.goto(`${BASE}/link/?add=plus&buy=1`); await signIn(od); await od.waitForSelector('.mcard');
  check((await od.textContent('.mcard')).includes('still being switched on') && !(await od.$('#hbill')), 'older database: Billing hidden, a plain message');

  // ---- phone (390px)
  const ph = await newPage(390, 844); await fakeServer(ph);
  await ph.goto(`${BASE}/pricing.html`); check((await noScroll(ph)) <= 0, 'phone: pricing page fits');
  await (await ph.$('tr[data-row=plus]')).scrollIntoViewIfNeeded(); await shot(ph, 'pricing-buttons-phone.png', 'tr[data-row=plus]');
  await ph.goto(`${BASE}/programs/payroll.html`); check((await noScroll(ph)) <= 0, 'phone: program page fits');
  await ph.goto(`${BASE}/link/?signup&add=plus,payroll&users=5&buy=1`); await signIn(ph); await ph.waitForSelector('#apf');
  check(await ph.isChecked('#apf input[value=business]') && (await ph.inputValue('#apf input[data-u=business]')) === '5', 'phone: the calculator\'s plan arrives (users=5 from an older link)');
  check((await noScroll(ph)) <= 0, 'phone: Add to my plan fits');
  await shot(ph, 'add-to-plan-phone.png');
  await ph.click('#apbank'); await ph.waitForSelector('#invref'); await shot(ph, 'bank-transfer-invoice-phone.png');
  await ph.click('.mcard #cl'); await ph.waitForSelector('.hbill'); check((await noScroll(ph)) <= 0, 'phone: Billing fits');
  await (await ph.$('#hbill')).scrollIntoViewIfNeeded(); await shot(ph, 'owner-billing-phone.png', '.hbill');
  await ph.click('[data-inv]'); await ph.click('#invprint'); await ph.waitForSelector('#printdoc'); check((await noScroll(ph)) <= 0, 'phone: printable invoice fits');

  // ---- 8. one price list everywhere
  const root = path.join(__dirname, '..', '..');
  const site = await import(path.join(root, 'prices.mjs'));
  const fromJs = (f) => { const m = fs.readFileSync(path.join(root, f), 'utf8').match(/const PRICE = (\{[^}]+\})/); return Function(`return (${m[1]})`)(); };
  // the database's version 1 prices (riyeser_price_defaults, what riyeser_price() reads until HQ publishes another version);
  // website/prices.mjs reads price-manifest.json, HQ's published list (FIX-02)
  const sql = fs.readFileSync(path.join(root, 'team', 'team-chat.sql'), 'utf8').match(/function public\.riyeser_price_defaults\(\)[\s\S]*?\$\$;/)[0];
  const fromSql = Object.fromEntries([...sql.matchAll(/'(\w+)', (\d+(?:\.\d+)?)/g)].map((x) => [x[1], Number(x[2])]));
  // pricing v4: the two plans (list and founding price), founding places, users, registers and companies
  const want = { ...Object.fromEntries(site.PLANS.flatMap((x) => [[`plan_${x.id}`, x.price], [`plan_${x.id}_founding`, x.founding]])), founding_places: site.FOUNDING.places,
    ...Object.fromEntries(['users_included', 'extra_user', 'tills_included', 'extra_till', 'extra_company'].map((k) => [k, site.PRICE[k]])) };
  for (const [name, list] of [['team.js', fromJs('team/team.js')], ['hq.js', fromJs('hq/hq.js')], ['riyeser_price_defaults()', fromSql]]) {
    const diff = Object.keys(want).filter((k) => list[k] !== want[k]);
    check(!diff.length, `${name} has the same prices as prices.mjs${diff.length ? ': differs on ' + diff.join(', ') : ''}`);
  }
  for (const f of ['team/team.js', 'hq/hq.js']) { const src = fs.readFileSync(path.join(root, f), 'utf8');
    check(site.PLANS.every((x) => src.includes(`id: '${x.id}', name: '${x.name}', mods: ${JSON.stringify(x.mods).replace(/"/g, "'").replace(/,/g, ', ')}`)), `${f} has the same plans as prices.mjs`); }

  check(!pops.length, `no browser pop-ups (confirm, prompt, alert) ${pops.join(' | ')}`);
  check(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
  console.log(failed ? `${failed} PAYING CHECK(S) FAILED` : 'ALL PAYING CHECKS PASSED');
  process.exit(failed ? 1 : 0);
})();
