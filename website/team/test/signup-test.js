// Start your free trial (customer experience brief, 2 Dec 2026), against a pretend server:
//   A01: the page asks only for plan(s), full name, email, password, country and the terms; nothing about a business, tax,
//        phone, address, card or computer. riyeser.com's buttons pick the plan (?plan=pro, ?plan=both, ?add=pos).
//   "Due today US$0.00" with the price after the trial, per business/month; the eye and strength meter; plain messages
//   for each missing field; an email that already has an account goes to Sign in; "Confirm your email" with Resend.
//   After confirming and signing in: provision_signup (the server sets up one business, once) -> the account home.
//   A06: works at 320 px with no sideways scroll; every field has a label.
// Run: build the site, serve website/public on port 8090, then `node website/team/test/signup-test.js`.
const { chromium } = require('playwright');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
(async () => {
  const b = await chromium.launch(); const errs = []; const fails = [];
  const check = (ok, what) => { if (!ok) fails.push(what); console.log(ok ? 'ok  ' : 'FAIL', what); };
  const user = { id: 'aaaaaaaa-0000-4000-8000-000000000021', email: 'new.owner@sample.test', aud: 'authenticated', role: 'authenticated', user_metadata: {}, identities: [{ id: 'i1' }] };
  const fake = async (pg, opts = {}) => {
    const seen = { signup: null, provision: 0, resend: 0 };
    await pg.route('**/link/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.RIYESER_TEAM={supabaseUrl:"https://fake.supabase.test",supabaseKey:"sb_publishable_test"};' }));
    await pg.route('https://fake.supabase.test/**', async (r) => {
      const u = new URL(r.request().url()); const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: h, body: JSON.stringify(body) });
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: h });
      if (u.pathname === '/auth/v1/signup') { seen.signup = JSON.parse(r.request().postData() || '{}'); user.user_metadata = seen.signup.data || {};
        return json(opts.taken ? { ...user, identities: [] } : { ...user, confirmation_sent_at: new Date().toISOString() }); }
      if (u.pathname === '/auth/v1/resend') { seen.resend++; return json({}); }
      if (u.pathname === '/auth/v1/token') return json({ access_token: 'x.y.z', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user });
      if (u.pathname === '/auth/v1/user') return json(user);
      if (u.pathname === '/rest/v1/rpc/published_prices') return json({ version: 7, plans: { pro: { list: 29, founding: 15 }, business: { list: 49, founding: 25 } }, founding: { places: 500, months: 12 } });
      if (u.pathname === '/rest/v1/rpc/provision_signup') { seen.provision++; seen.made = true; return json({ status: 'ready', workspace_id: 'w1', plans: ['pro'], trial_ends: '2027-03-02' }); }
      if (u.pathname === '/rest/v1/rpc/my_subscription') return json({ plans: [{ plan: 'business', name: 'Business Suite', status: 'available' }, { plan: 'pro', name: 'Pro Tools', status: 'trial', trial_ends: '2027-03-02', days_left: 90 }] });
      if (u.pathname === '/rest/v1/members' && u.search.includes('workspaces')) {
        return json(seen.made ? [{ role: 'owner', job_role: 'owner', display_name: 'Sione Example', workspaces: { id: 'w1', name: 'Sione Example\'s business', invite_code: 'AB12CD34', company_code: 'RIY-NEW1-AB', kind: 'business', country: 'Samoa', status: 'active' } }] : []);
      }
      if (u.pathname === '/rest/v1/members') return json(seen.made ? [{ user_id: user.id, display_name: 'Sione Example', role: 'owner' }] : []);
      if (u.pathname === '/rest/v1/channels') return json([{ id: 'c1', kind: 'channel', name: 'general', topic: 'Everyone' }]);
      return json([]);
    });
    return seen;
  };

  // ---- the page, chosen plan from riyeser.com's button, and what it asks
  let pg = await b.newPage({ viewport: { width: 1200, height: 900 } }); pg.on('pageerror', (e) => errs.push(e.message));
  let seen = await fake(pg);
  await pg.goto(BASE + '/link/?signup&plan=pro'); await pg.waitForSelector('#gf');
  const labels = await pg.$$eval('#gf label > span, #gf legend', (x) => x.map((s) => s.textContent.trim()));
  console.log('asks for:', labels.join(' | '));
  check(!(await pg.$('#gf [name=phone], #gf [name=tax_number], #gf [name=address], #gf [name=team], #gf [name=password2], #gf [name=legal_name]'))
    && !labels.some((l) => /mobile|phone|tax|abn|business name|card number|confirm/i.test(l)), 'A01: no phone, tax, address, business name, card or second password');
  check(['Full name', 'Email address', 'Password', 'Country'].every((l) => labels.includes(l)), 'A01: name, email, password, country');
  check(await pg.isChecked('[name=plan][value=pro]') && !(await pg.isChecked('[name=plan][value=business]')), '?plan=pro picks Pro Tools');
  await pg.waitForFunction(() => /US\$0\.00/.test(document.querySelector('#gsum').textContent));
  const sum = await pg.textContent('#gsum');
  check(/US\$0\.00/.test(sum) && /US\$15 per business\/month/.test(sum) && /then US\$29 per business\/month/.test(sum) && /No card/.test(sum), 'Due today US$0.00, the founding and standard price per business/month');
  await pg.check('[name=plan][value=business]'); check(/Business Suite/.test(await pg.textContent('#gsum')), 'both plans: both prices shown');
  await pg.uncheck('[name=plan][value=business]');
  // missing fields: one plain message each, the field focused
  await pg.click('button[type=submit]'); await pg.waitForSelector('#gerr .err');
  check(/full name/.test(await pg.textContent('#gerr')), 'a missing name says so');
  await pg.fill('[name=you]', 'Sione Example'); await pg.fill('[name=email]', 'not-an-email'); await pg.click('button[type=submit]');
  check(/email address/.test(await pg.textContent('#gerr')), 'a wrong email says so');
  await pg.fill('[name=email]', user.email); await pg.fill('[name=password]', 'short'); await pg.click('button[type=submit]');
  check(/8 characters/.test(await pg.textContent('#gerr')), 'a short password says so');
  check((await pg.textContent('#pwmeter span')) === 'Too short', 'the strength meter');
  await pg.fill('[name=password]', 'A-much-better-pass-2026'); check(['Good', 'Strong'].includes(await pg.textContent('#pwmeter span')), 'a strong password shows Strong/Good');
  const eye = '.pwwrap:has([name=password]) .pweye'; await pg.click(eye);
  check((await pg.getAttribute('[name=password]', 'type')) === 'text', 'show/hide password'); await pg.click(eye);
  check((await pg.getAttribute('[name=email]', 'autocomplete')) === 'username' && (await pg.getAttribute('[name=password]', 'autocomplete')) === 'new-password', 'password managers');
  await pg.selectOption('[name=country]', 'Samoa');
  await pg.click('button[type=submit]'); check(/terms/.test(await pg.textContent('#gerr')), 'the terms must be ticked');
  check(!seen.signup, "nothing sent until it's all right");
  await pg.check('[name=terms]'); await pg.click('button[type=submit]');
  await pg.waitForSelector('#checkmail');
  const sent = seen.signup && seen.signup.data && seen.signup.data.riyeser_signup;
  console.log('kept with the account:', JSON.stringify(sent));
  check(sent && sent.plans.join() === 'pro' && sent.country === 'Samoa' && sent.you === 'Sione Example' && sent.terms === '2026-12' && sent.price_version === 7, 'plans, country, name, terms and the price version shown are kept');
  check(!('phone' in sent) && !('tax_number' in sent), 'nothing else');
  check(/new\.owner@sample\.test/.test(await pg.textContent('#checkmail')) && /trial starts then/.test(await pg.textContent('#checkmail')), 'Confirm your email: says where, and that the trial starts then');
  await pg.click('#cmresend'); await pg.waitForSelector('#checkmail .ok'); check(seen.resend === 1, 'Send the email again');
  await pg.click('#cmresend'); await pg.waitForSelector('#checkmail .warn'); check(seen.resend === 1, 'not twice in a minute');
  // ---- after confirming: sign in -> the server sets up one business -> the account home
  await pg.click('#cmin'); await pg.fill('[name=password]', 'A-much-better-pass-2026'); await pg.click('button[type=submit]');
  await pg.waitForSelector('#cxhome', { timeout: 10000 });
  check(seen.provision === 1, 'provision_signup set it up (once)');
  await pg.waitForSelector('#cxhome .cxplan', { timeout: 10000 }); const home = await pg.textContent('#cxhome');
  check(!(await pg.$('#hsetup')), 'no set-up checklist');
  if (process.argv[2]) await pg.screenshot({ path: `${process.argv[2]}/home-desktop.png`, fullPage: false });
  console.log('home text:', home.replace(/\s+/g, ' ').slice(0, 400)); check(/Pro Tools/.test(home) && /Free trial/.test(home), 'home: the plan and its trial');
  await pg.close();

  // ---- the home on a phone (390 px): one column, the menu at the bottom, Email me the link (not Windows)
  pg = await b.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
  pg.on('pageerror', (e) => errs.push(e.message)); const s2 = await fake(pg); s2.made = true;
  user.user_metadata = { riyeser_signup: { you: 'Sione Example', plans: ['pro'], country: 'Samoa' } };
  await pg.goto(BASE + '/link/'); await pg.waitForSelector('#gf'); await pg.fill('[name=email]', user.email); await pg.fill('[name=password]', 'A-much-better-pass-2026');
  await pg.click('button[type=submit]'); await pg.waitForSelector('#cxhome .cxplan', { timeout: 10000 });
  check(!(await pg.$('#cxdl')) && !!(await pg.$('#cxmail')) && !!(await pg.$('#cxcopy')), 'A07: on a phone, Email me the link and Copy link (no Windows download)');
  check(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'A06: home fits a 390 px phone');
  check(await pg.$eval('.cxnav', (n) => getComputedStyle(n).position === 'fixed'), 'phone: the menu sits at the bottom');
  if (process.argv[2]) await pg.screenshot({ path: `${process.argv[2]}/home-phone.png`, fullPage: false });
  await pg.close();

  // ---- an email that already has an account
  pg = await b.newPage({ viewport: { width: 1200, height: 900 } }); pg.on('pageerror', (e) => errs.push(e.message));
  seen = await fake(pg, { taken: true });
  await pg.goto(BASE + '/link/?signup&plan=both'); await pg.waitForSelector('#gf');
  check(await pg.isChecked('[name=plan][value=pro]') && await pg.isChecked('[name=plan][value=business]'), '?plan=both picks both');
  await pg.fill('[name=you]', 'Ana'); await pg.fill('[name=email]', 'taken@sample.test'); await pg.fill('[name=password]', 'A-much-better-pass-2026');
  await pg.selectOption('[name=country]', 'Fiji'); await pg.check('[name=terms]'); await pg.click('button[type=submit]');
  await pg.waitForSelector('.warn'); check(/already has a Riyeser account/.test(await pg.textContent('.warn')) && (await pg.inputValue('[name=email]')) === 'taken@sample.test', 'a taken email: sign in, or reset the password');
  await pg.close();

  // ---- 320 px phone: fits, every control labelled, and ?add=pos (a product button) picks Business Suite
  pg = await b.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }); pg.on('pageerror', (e) => errs.push(e.message));
  await fake(pg);
  await pg.goto(BASE + '/link/?signup&add=pos'); await pg.waitForSelector('#gf');
  check(await pg.isChecked('[name=plan][value=business]') && !(await pg.isChecked('[name=plan][value=pro]')), '?add=pos picks Business Suite');
  check(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'A06: no sideways scroll at 320 px');
  check(await pg.evaluate(() => [...document.querySelectorAll('#gf input:not([type=hidden]), #gf select')].every((i) => i.closest('label') || i.getAttribute('aria-label'))), 'A06: every field has a label');
  if (process.argv[2]) await pg.screenshot({ path: `${process.argv[2]}/signup-320.png`, fullPage: true });
  await pg.close();

  await b.close();
  if (errs.length) { console.log('page errors:', errs); fails.push('page errors'); }
  console.log(fails.length ? `SIGN-UP TEST FAILED: ${fails.length}` : 'ALL SIGN-UP TESTS PASSED'); process.exit(fails.length ? 1 : 0);
})();
