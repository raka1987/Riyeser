// Easier two-step sign-in on riyeser.com/link (Playwright), in the demo and against a pretend Supabase:
//   the code prompt with "Trust this browser for 30 days", a trusted browser unlocking Management without a code (and
//   asking again once removed), backup codes (shown once, print/download) and using one, "Email me a code", the owner's
//   Security → Sign-in rules (Optional shows a plain warning, a reason is needed, it goes in the audit log), the emailed-code
//   alert under Needs you, Settings → Sign-in and security with trusted devices; and the sign-in code screen: trust ticked
//   once, the next sign-in on that browser needs no code. 1366x768 and 390 wide: no sideways scroll.
// Build the site (node website/build-combined.mjs), serve website/public on port 8090, then:
//   node two-step-ui-test.js [folder for screenshots]
const { chromium } = require('playwright');
const assert = require('assert');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
const out = process.argv[2] || '';
const shot = async (pg, name, el) => {
  if (!out) return;
  await pg.mouse.move(1, 1); await pg.addStyleTag({ content: '#phmsg { display: none !important; }' });   // no toast or hover in the pictures
  if (el) await (await pg.$(el)).screenshot({ path: `${out}/${name}.png` }); else await pg.screenshot({ path: `${out}/${name}.png` });
  await pg.evaluate(() => { const t = [...document.querySelectorAll('style')].pop(); if (t && t.textContent.includes('#phmsg')) t.remove(); });
};
const noSideways = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
let fails = 0; const ok = (cond, what) => { if (!cond) { fails++; console.log('  FAIL', what); } else console.log('  ok', what); };

(async () => {
  const b = await chromium.launch(); const errs = [];
  const demo = async (w, h, path = '/link/?demo') => {
    const ctx = await b.newContext({ viewport: { width: w, height: h } }); const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errs.push(`${w}: ${e.message}`)); pg.on('dialog', (d) => d.accept());
    await ctx.addInitScript(() => { window.open = () => ({ document: { write() {}, close() {} }, focus() {}, print() {} }); });
    await pg.goto(BASE + path); await pg.waitForSelector('#lkshell'); return pg;
  };
  const nav = (pg, k) => pg.evaluate((x) => window.RiyeserTeam.setNav(x), k);

  for (const [w, h, tag] of [[1366, 768, '1366'], [390, 844, '390']]) {
    console.log(`-- the demo at ${tag}`);
    const pg = await demo(w, h);
    // 1. the code prompt, with Trust this browser
    await nav(pg, 'manage'); await pg.waitForSelector('#mgcode');
    ok(await pg.isVisible('#mgtrust'), 'Management asks for a code, with "Trust this browser for 30 days"');
    ok(await pg.isVisible('[data-ts-mode="backup"]') && await pg.isVisible('[data-ts-mode="email"]'), 'backup code and "Email me a code" offered');
    ok(await noSideways(pg), 'no sideways scroll (code prompt)');
    await shot(pg, `code-prompt-trust-${tag}`);
    // 2. the emailed code
    await pg.click('[data-ts-mode="email"]'); await pg.waitForSelector('#mgemnote:has-text("emailed a code")');
    ok(await pg.isVisible('#mgecode') && !(await pg.isVisible('#mgtrust')), 'email mode: the code box, no "Trust" (an emailed code never trusts a device)');
    await shot(pg, `email-code-fallback-${tag}`);
    await pg.fill('#mgecode', '111111'); await pg.click('#mgunlock'); await pg.waitForSelector('#mgerr:not([hidden])');
    ok(/isn’t right/.test(await pg.textContent('#mgerr')), 'a wrong emailed code is refused');
    await pg.fill('#mgecode', '246810'); await pg.click('#mgunlock'); await pg.waitForSelector('#mgopen');
    ok(true, 'the emailed code unlocks Management');
    await pg.evaluate(() => window.RiyeserTeam.management.lock()); await nav(pg, 'manage'); await pg.waitForSelector('#mgcode');
    // 3. a real code with Trust ticked, then the next unlock needs no code
    await pg.check('#mgtrust'); await pg.fill('#mgcode', '123456'); await pg.click('#mgunlock'); await pg.waitForSelector('#mgopen');
    ok(await pg.evaluate(() => { try { return !!JSON.parse(localStorage.getItem('riyeser.twostep.device'))['u-me'].token; } catch { return false; } }), 'this browser keeps its key');
    await pg.evaluate(() => window.RiyeserTeam.management.lock()); await nav(pg, 'manage');
    await pg.waitForSelector('#mgopen', { timeout: 5000 }); ok(true, 'trusted: Management unlocks again without a code');
    // 4. the owner's sign-in rules, and the emailed-code alert
    await pg.evaluate(() => { const b = document.querySelector('[data-cc-nav="security"]'); if (b) b.click(); });
    if (!(await pg.$('#cc-tsalerts'))) { await pg.evaluate(() => { const b = document.querySelector('[data-cc-nav="security"]'); if (b) b.click(); }); }
    await pg.waitForSelector('#cc-tsalerts'); ok(/Alex Nguyen signed in with an emailed code/.test(await pg.textContent('#cc-tsalerts')), 'Security shows Alex’s emailed-code sign-in');
    await shot(pg, `owner-security-overview-${tag}`);
    await pg.click('[data-cc-tab="signin"]'); await pg.waitForSelector('[data-cc-form="twostep"]');
    ok(await noSideways(pg), 'no sideways scroll (sign-in rules)');
    await shot(pg, `owner-settings-${tag}`, w < 600 ? '.cc-tsform' : null);
    await pg.check('input[name="required"][value="false"]'); await pg.waitForSelector('.cc-tswarn');
    ok(/just their password/.test(await pg.textContent('.cc-tswarn')), 'Optional shows a plain warning');
    await pg.check('input[name="window"][value="24"]');
    await pg.click('[data-cc-form="twostep"] button[type="submit"]'); await pg.waitForSelector('.cc-tsform .cc-err');
    ok(/Say why/.test(await pg.textContent('.cc-tsform .cc-err')), 'a reason is needed');
    await shot(pg, `owner-settings-optional-${tag}`, w < 600 ? '.cc-tsform' : null);
    await pg.fill('[data-cc-form="twostep"] input[name="why"]', 'Tevita has no smartphone');
    await pg.click('[data-cc-form="twostep"] button[type="submit"]'); await pg.waitForSelector('#askyes'); await pg.click('#askyes');
    await pg.waitForFunction(() => /Optional/.test((document.querySelector('[data-cc-form="twostep"] .cc-check.on') || {}).textContent || '') && /Last changed/.test(document.querySelector('.cc-tsform').textContent));
    await pg.click('[data-cc-tab="audit"]'); await pg.waitForSelector('.cc-audit');
    ok(/changed the sign-in rules/.test(await pg.textContent('.cc-audit')) && /Tevita has no smartphone/.test(await pg.textContent('.cc-audit')), 'the audit log has the change and why');
    // 5. Settings → Sign-in and security, trusted devices, backup codes
    await nav(pg, 'signin'); await pg.waitForSelector('#ts-devices .ts-dev');
    ok(/This browser/.test(await pg.textContent('#ts-devices')) && /7 of 10 left/.test(await pg.textContent('#ts-main')), 'my page: methods, this browser trusted, 7 backup codes left');
    ok(await noSideways(pg), 'no sideways scroll (my page)');
    await pg.evaluate(() => { const m = document.getElementById('main'); if (m) m.scrollTop = 0; });
    await shot(pg, `security-page-${tag}`);
    await shot(pg, `trusted-devices-${tag}`, '#ts-devices');
    await pg.click('#ts-bk'); await pg.waitForSelector('#tscodes');
    ok((await pg.$$('#tscodes li')).length === 10 && await pg.isVisible('#tsprint') && await pg.isVisible('#tsdl'), '10 backup codes, Print and Download');
    await shot(pg, `backup-codes-${tag}`);
    const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#tsdl')]);
    ok(/riyeser-backup-codes\.txt/.test(dl.suggestedFilename()), 'Download gives a text file');
    await pg.click('.mcard #cl');
    // 6. remove this browser: the code is asked again; then a backup code
    await pg.waitForSelector('#ts-devices .ts-dev'); await pg.click('.ts-dev:has(.ts-this) [data-ts-rm]');
    await pg.waitForFunction(() => !document.querySelector('.ts-this'));
    ok(await pg.evaluate(() => !(JSON.parse(localStorage.getItem('riyeser.twostep.device') || '{}')['u-me'])), 'removed: the key is gone from this browser');
    await pg.evaluate(() => window.RiyeserTeam.management.lock()); await nav(pg, 'manage'); await pg.waitForSelector('#mgcode');
    await pg.waitForTimeout(400); ok(!(await pg.$('#mgopen')), 'not trusted any more: a code again');
    await pg.click('[data-ts-mode="backup"]'); await pg.fill('#mgbackup', 'DEMO2 CODES'); await pg.click('#mgunlock'); await pg.waitForSelector('#mgopen');
    await pg.waitForSelector('#phmsg:not([hidden])'); ok(/9 backup codes are left/.test(await pg.textContent('#phmsg')), 'a backup code unlocks and says how many are left');
    await pg.close();
  }

  // ---- the sign-in code screen against a pretend Supabase: trust ticked once, the next sign-in needs no code
  console.log('-- the sign-in code screen');
  const user = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'sam@sampletrading.example', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = (aal) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, aal, session_id: 'bbbbbbbb-0000-4000-8000-000000000001', amr: [{ method: 'password', timestamp: 1 }], exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })}.sig`;
  const srv = { level: 'aal1', trusted: null, calls: [] };
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.route('**/link/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.RIYESER_TEAM={supabaseUrl:"https://fake.supabase.test",supabaseKey:"sb_publishable_test"};' }));
  await ctx.route('https://fake.supabase.test/**', async (r) => {
    const u = new URL(r.request().url()); const m = r.request().method(); srv.calls.push(`${m} ${u.pathname}`);
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (m === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const body = () => { try { return JSON.parse(r.request().postData() || '{}'); } catch { return {}; } };
    if (u.pathname === '/auth/v1/token') { srv.level = 'aal1'; return json({ access_token: token('aal1'), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user }); }
    if (u.pathname === '/auth/v1/user') return json(user);
    if (u.pathname === '/auth/v1/logout') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (u.pathname === '/auth/v1/factors/f1/challenge') return json({ id: 'ch1', expires_at: Math.floor(Date.now() / 1000) + 300 });
    if (u.pathname === '/auth/v1/factors/f1/verify') { if (body().code !== '246810') return json({ code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' }, 422);
      srv.level = 'aal2'; return json({ access_token: token('aal2'), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r2', user }); }
    if (u.pathname === '/rest/v1/rpc/two_step_status') return json({ app: true, aal: srv.level, via: null, strict: srv.level === 'aal2', password: true, rules: { window_hours: 8, email_codes: true, required: true }, can_turn_off: false, email_available: true, backup: { left: 8, made_at: null }, devices: [], recent: [] });
    if (u.pathname === '/rest/v1/rpc/two_step_trust_device') { srv.trusted = body().token; return json({ id: 'dddddddd-0000-4000-8000-000000000001', expires_at: new Date(Date.now() + 30 * 864e5).toISOString() }); }
    if (u.pathname === '/rest/v1/rpc/two_step_use_device') return json(body().token && body().token === srv.trusted ? { ok: true, until: new Date(Date.now() + 8 * 3600e3).toISOString(), id: 'dddddddd-0000-4000-8000-000000000001' } : { ok: false, why: 'not_trusted' });
    if (u.pathname === '/rest/v1/rpc/two_step_policy_get') return json({ admins_required: true, code_window_hours: 8, email_codes: true, email_ready: true, can_change: true, can_change_now: false, without: [] });
    if (u.pathname === '/rest/v1/members' && u.search.includes('workspaces')) return json([{ role: 'owner', job_role: 'owner', display_name: 'Sam', workspaces: { id: 'w1', name: 'Sample Trading Co', company_code: 'RIY-7K3M-Q2', invite_code: 'X' } }]);
    if (u.pathname === '/rest/v1/channels') return json([{ id: 'c1', kind: 'channel', name: 'general', topic: null }]);
    if (u.pathname === '/rest/v1/members') return json([{ user_id: user.id, display_name: 'Sam', role: 'owner', job_role: 'owner', extension: 101 }]);
    return json([]);
  });
  const p2 = await ctx.newPage(); p2.on('pageerror', (e) => errs.push('signin: ' + e.message));
  const signIn = async () => { await p2.goto(BASE + '/link/?chat'); await p2.waitForSelector('#gf'); await p2.fill('input[name=email]', user.email); await p2.fill('input[name=password]', 'right-password'); await p2.click('button[type=submit]'); };
  await signIn(); await p2.waitForSelector('#cs');
  ok(await p2.isVisible('#cstrust') && await p2.isVisible('[data-ts-mode="email"]'), 'sign-in code screen: Trust, backup code and Email me a code');
  await shot(p2, 'signin-code-trust-1366');
  await p2.setViewportSize({ width: 390, height: 844 }); ok(await noSideways(p2), 'no sideways scroll (sign-in code, 390)'); await shot(p2, 'signin-code-trust-390'); await p2.setViewportSize({ width: 1366, height: 768 });
  await p2.check('#cstrust'); await p2.fill('#cscode', '246810'); await p2.click('#csgo'); await p2.waitForSelector('#lkshell', { timeout: 8000 });
  ok(!!srv.trusted && /^[0-9a-f]{64}$/.test(srv.trusted), 'a 64-hex key was sent to be trusted (Riyeser keeps only its hash)');
  await p2.evaluate(() => localStorage.removeItem('riyeser.team.session'));   // signed out, the trust stays on this browser
  srv.calls.length = 0; await signIn(); await p2.waitForSelector('#lkshell', { timeout: 8000 });
  ok(!(await p2.$('#cs')) && srv.calls.includes('POST /rest/v1/rpc/two_step_use_device') && !srv.calls.some((c) => c.includes('/verify')), 'the next sign-in on this browser: no code');
  await ctx.close();

  console.log('errors:', errs.length ? errs : 'none');
  await b.close();
  if (fails || errs.length) { console.log(`${fails} check(s) failed`); process.exit(1); }
  console.log('ALL TWO-STEP UI CHECKS PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
