// "Where do you join with a code?" (owner, 7 Dec 2026), against a pretend server:
//   - Log in and Start your free trial both offer "Have a join code from a business?"; typing it puts ?join=CODE in the
//     address, so it survives the confirmation email (and Resend keeps it).
//   - Signing up with the code keeps it with the account (joining, no business of their own): provision_signup is never
//     called; after logging in, the join form opens with the code filled in and asks to join; the business approves.
//   - Logged in already: "Join another business" under Account (and in Link Chat's account menu and Settings) opens the
//     same form, with Back.
// Run: build the site, serve website/public on port 8090, then `node website/team/test/join-code-entry-test.js`.
const { chromium } = require('playwright');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
const CODE = 'JOIN-T8VA-2QHK';
(async () => {
  const b = await chromium.launch(); const errs = []; const fails = [];
  const check = (ok, what) => { if (!ok) fails.push(what); console.log(ok ? 'ok  ' : 'FAIL', what); };
  const user = { id: 'aaaaaaaa-0000-4000-8000-000000000031', email: 'jo.newbie@sample.test', aud: 'authenticated', role: 'authenticated', user_metadata: {}, identities: [{ id: 'i1' }] };
  const fake = async (pg, { member = false } = {}) => {
    const seen = { signup: null, provision: 0, join: null, resendTo: null };
    await pg.route('**/{link,account}/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.RIYESER_TEAM={supabaseUrl:"https://fake.supabase.test",supabaseKey:"sb_publishable_test"};' }));
    await pg.route('https://fake.supabase.test/**', async (r) => {
      const u = new URL(r.request().url()); const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: h, body: JSON.stringify(body) });
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: h });
      if (u.pathname === '/auth/v1/signup') { seen.signup = JSON.parse(r.request().postData() || '{}'); seen.signupRedirect = u.searchParams.get('redirect_to'); user.user_metadata = seen.signup.data || {};
        return json({ ...user, confirmation_sent_at: new Date().toISOString() }); }
      if (u.pathname === '/auth/v1/resend') { seen.resendTo = u.searchParams.get('redirect_to'); return json({}); }
      if (u.pathname === '/auth/v1/token') return json({ access_token: 'x.y.z', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user });
      if (u.pathname === '/auth/v1/user') return json(user);
      if (u.pathname === '/rest/v1/rpc/provision_signup') { seen.provision++; return json({ status: 'ready', workspace_id: 'w1' }); }
      if (u.pathname === '/rest/v1/rpc/invite_info') return json({ name: 'Sample Trading Co' });
      if (u.pathname === '/rest/v1/rpc/join_with_person_code' || u.pathname === '/rest/v1/rpc/request_join' || u.pathname === '/rest/v1/rpc/request_join_any') {
        seen.join = { rpc: u.pathname.split('/').pop(), ...JSON.parse(r.request().postData() || '{}') }; return json({ status: 'pending', company_name: 'Sample Trading Co' }); }
      if (u.pathname === '/rest/v1/members' && u.search.includes('workspaces')) {
        return json(member ? [{ role: 'owner', job_role: 'owner', display_name: 'Jo Newbie', workspaces: { id: 'w9', name: 'Jo’s Cafe', invite_code: 'AB12CD34', company_code: 'RIY-JOCA-FE', kind: 'business', country: 'Australia', status: 'active' } }] : []);
      }
      if (u.pathname === '/rest/v1/members') return json(member ? [{ user_id: user.id, display_name: 'Jo Newbie', role: 'owner' }] : []);
      if (u.pathname === '/rest/v1/channels') return json([{ id: 'c1', kind: 'channel', name: 'general', topic: 'Everyone' }]);
      return json([]);
    });
    return seen;
  };

  // ---- Log in screen: "Have a join code?" -> the code goes in the address -> Create account keeps it
  let pg = await b.newPage({ viewport: { width: 1200, height: 900 } }); pg.on('pageerror', (e) => errs.push(e.message));
  let seen = await fake(pg);
  await pg.goto(BASE + '/link/'); await pg.waitForSelector('#gf');
  check(await pg.isVisible('#gjoinbtn'), 'Log in offers "Have a join code from a business?"');
  await pg.click('#gjoinbtn'); await pg.waitForSelector('#gjoincode');
  await pg.fill('#gjoincode', CODE.toLowerCase()); await pg.click('#gjoingo'); await pg.waitForSelector('#gf');
  check(new URL(pg.url()).searchParams.get('join') === CODE, 'the code is in the address (it survives the email)');
  await pg.waitForSelector('#ginv:not([hidden])'); check(/Join Sample Trading Co on Riyeser/.test(await pg.textContent('#ginv')), 'says which business');
  check(!(await pg.$('#gjoinbtn')), 'no second code box once there is a code');
  await pg.click('.gtabs [data-go="up"]'); await pg.waitForSelector('[name=you]');
  check(/Create your Riyeser account/.test(await pg.textContent('#gf h1')) && !(await pg.$('#gsum')), 'Create account (not a free trial of their own)');
  await pg.fill('[name=you]', 'Jo Newbie'); await pg.fill('[name=email]', user.email); await pg.fill('[name=password]', 'A-much-better-pass-2026');
  await pg.selectOption('[name=country]', 'Australia'); await pg.check('[name=terms]'); await pg.click('button[type=submit]');
  await pg.waitForSelector('#checkmail');
  const kept = seen.signup && seen.signup.data && seen.signup.data.riyeser_signup;
  check(kept && kept.joining === true && kept.join === CODE && !('v' in kept), 'the account keeps "joining" and the code, and no business is asked for');
  check(/[?&]join=JOIN-T8VA-2QHK/.test(seen.signupRedirect || ''), 'the confirmation link comes back with the code');
  await pg.click('#cmresend'); await pg.waitForTimeout(300); check(/[?&]join=JOIN-T8VA-2QHK/.test(seen.resendTo || ''), 'Send the email again keeps the code too');
  // after confirming (the link may land without ?join=): log in -> the join form with the code -> ask -> waiting
  await pg.goto(BASE + '/link/'); await pg.waitForSelector('#gf');
  await pg.fill('[name=email]', user.email); await pg.fill('[name=password]', 'A-much-better-pass-2026'); await pg.click('button[type=submit]');
  await pg.waitForSelector('#jf', { timeout: 10000 });
  check((await pg.inputValue('#jf [name=code]')) === CODE, 'logged in: the join form opens with their code (kept with the account)');
  check(seen.provision === 0, 'no business of their own is made');
  await pg.click('#jf button.p'); await pg.waitForTimeout(800);
  check(seen.join && /JOIN-T8VA-2QHK/i.test(JSON.stringify(seen.join)), `it asks to join with the code (${seen.join && seen.join.rpc})`);
  check(/Sample Trading Co/.test(await pg.textContent('body')), 'then waits for Sample Trading Co to approve');
  check((await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)), 'no sideways scroll');
  await pg.close();

  // ---- Start your free trial also offers it
  pg = await b.newPage({ viewport: { width: 390, height: 844 } }); pg.on('pageerror', (e) => errs.push(e.message)); user.user_metadata = {};
  await fake(pg); await pg.goto(BASE + '/link/?signup'); await pg.waitForSelector('#gf');
  check(await pg.isVisible('#gjoinbtn'), 'Start your free trial offers "Have a join code from a business?" (phone width)');
  await pg.close();

  // ---- logged in already: "Join another business" in the account menu, with Back
  pg = await b.newPage({ viewport: { width: 1200, height: 900 } }); pg.on('pageerror', (e) => errs.push(e.message));
  user.user_metadata = { riyeser_signup: { you: 'Jo Newbie' } }; seen = await fake(pg, { member: true });
  await pg.goto(BASE + '/link/'); await pg.waitForSelector('#gf');
  await pg.fill('[name=email]', user.email); await pg.fill('[name=password]', 'A-much-better-pass-2026'); await pg.click('button[type=submit]');
  await pg.waitForFunction(() => !document.querySelector('#gf'), null, { timeout: 10000 }); await pg.waitForTimeout(500);
  await pg.waitForSelector('#hmjoin', { timeout: 10000 }).catch(() => null);
  const opened = !!(await pg.$('#hmjoin')); if (opened) await pg.click('#hmjoin');
  check(opened, 'logged in: "Join another business" is there');
  if (opened) { await pg.waitForSelector('#jf'); check(await pg.isVisible('#sjback') && !(await pg.$('#so')), 'with Back, not "Cancel and log out"');
    await pg.click('#sjback'); await pg.waitForFunction(() => !document.querySelector('#jf'), null, { timeout: 10000 }); check(true, 'Back returns to the business'); }
  await pg.close();

  check(!errs.length, `no page errors: ${errs.join(' | ')}`);
  await b.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL JOIN CODE ENTRY TESTS PASSED');
  process.exit(fails.length ? 1 : 0);
})();
