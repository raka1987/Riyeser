// Riyeser Invoices online (riyeser.com/invoices, built from riyeser-invoices/ on invoices-home-dashboard) against a
// pretend Riyeser online (Supabase log-in and the inv_* functions). Logging in and out the way people do it:
//  1. Enter (or Go on a phone's keyboard) in the password box signs in: a wrong password says so, the right one asks
//     which business.
//  2. Inside the app, Log out is in the menu (and in More on a phone). It goes back to the log-in screen, forgets the
//     log-in in this browser, and a reload stays logged out.
//  3. A change that hasn't reached Riyeser online yet (no internet) isn't thrown away without asking.
// Run: node website/build-combined.mjs, then `node website/team/test/invoices-online-signin-test.js` (it serves
// website/public itself on 18733). Exits 1 on failure.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const PUB = path.join(__dirname, '..', '..', 'public');
const SITE = 'http://127.0.0.1:18733';
const U = '11111111-1111-1111-1111-111111111111'; const WS = 'aaaaaaaa-0000-0000-0000-000000000001';

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const site = http.createServer((req, res) => {
  const u = new URL(req.url, SITE); let f = path.join(PUB, decodeURIComponent(u.pathname));
  if (!f.startsWith(PUB)) { res.writeHead(400); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});

// ---- the pretend Riyeser online
const st = { signins: 0, down: false };
const ANSWERS = {
  inv_my_businesses: () => [{ id: WS, name: 'Harbour Plumbing', role: 'owner', pending: false }],
  inv_reserve_numbers: () => ({ from: 1, to: 20 }),
  inv_push: () => ({ applied: 0, conflicts: [], refused: [], rev: 1 }),
  inv_pull: () => ({ records: [], settings: [], rev: 0, more: false }),
  inv_team: () => ({ me: { id: U, role: 'owner' }, users: [{ id: U, name: 'Olivia', email: 'owner@harbour.test', role: 'owner' }], invites: [], plan: { plan: 'team', extra_users: 0, limit: 5, used: 1 } }),
};
async function online(route) {
  const r = route.request(); const u = new URL(r.url());
  const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Content-Type': 'application/json' };
  if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
  if (st.down) return route.abort('internetdisconnected');
  const send = (status, body) => route.fulfill({ status, headers: h, body: JSON.stringify(body) });
  if (u.pathname === '/auth/v1/token') {
    const j = JSON.parse(r.postData() || '{}');
    if (u.searchParams.get('grant_type') === 'password') { st.signins++; if (j.password !== 'right-password') return send(400, { error_description: 'Invalid login credentials' }); }
    return send(200, { access_token: 'tok', refresh_token: 'ref', expires_in: 3600, user: { id: U, email: 'owner@harbour.test', factors: [] } });
  }
  const m = /^\/rest\/v1\/rpc\/(\w+)$/.exec(u.pathname);
  if (m) return send(200, ANSWERS[m[1]] ? ANSWERS[m[1]]() : {});
  return send(404, {});
}

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const text = (pg) => pg.innerText('body');

async function signIn(pg, password) {
  await pg.fill('input[type=email]', 'owner@harbour.test'); await pg.fill('input[type=password]', password);
  await pg.press('input[type=password]', 'Enter');
}
async function openBusiness(pg) {
  await pg.waitForSelector('text=Which business?', { timeout: 8000 });
  await pg.click('button:has-text("Harbour Plumbing")');
  await pg.waitForSelector('.layout, .phone', { timeout: 15000 });   // the app itself (the PC's menu or the phone's tabs)
}
const signedOut = (pg) => pg.waitForSelector('text=Log in with your Riyeser account', { timeout: 8000 }).then(() => true, () => false);

(async () => {
  await new Promise((ok) => site.listen(18733, '127.0.0.1', ok));
  const browser = await chromium.launch();
  try {
    // ---- 1 and 2: a PC
    let ctx = await browser.newContext({ viewport: { width: 1300, height: 850 }, serviceWorkers: 'block' });
    await ctx.route('https://goaugynxeatzqzifpoes.supabase.co/**', online);
    let pg = await ctx.newPage(); const errors = []; pg.on('pageerror', (e) => errors.push(e.message));
    await pg.goto(SITE + '/invoices/'); await pg.waitForSelector('input[type=password]');
    await signIn(pg, 'wrong-password');
    await pg.waitForSelector('text=Invalid login credentials', { timeout: 5000 }).catch(() => {});
    check(st.signins === 1 && /Invalid login credentials/.test(await text(pg)), 'Enter in the password box signs in: a wrong password says so');
    await signIn(pg, 'right-password');
    check(await pg.waitForSelector('text=Which business?', { timeout: 5000 }).then(() => true, () => false), 'the right password + Enter: "Which business?"');
    await openBusiness(pg);
    const out = pg.locator('aside button:has-text("Log out")');
    check(await out.count() === 1 && await out.isVisible(), 'inside the app, Log out is in the menu');
    await out.click();
    check(await signedOut(pg), 'Log out goes back to the log-in screen');
    const kept = await pg.evaluate(() => localStorage.getItem('riyeser.team.session') || sessionStorage.getItem('riyeser.team.session'));
    check(!kept, 'and this browser no longer keeps the log-in');
    await pg.reload(); check(await signedOut(pg), 'a reload stays logged out');

    // ---- 3: a change that hasn't been sent isn't lost without asking
    await signIn(pg, 'right-password'); await openBusiness(pg);
    st.down = true;
    await pg.evaluate(() => globalThis.riyeserBackend.request('customers', { method: 'POST', body: { name: 'Unsent Client' } }));
    let asked = '';
    pg.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
    await pg.click('aside button:has-text("Log out")'); await pg.waitForTimeout(1500);
    check(/1 change hasn.t reached Riyeser online/.test(asked) && !(await signedOut(pg)), `no internet: it asks first, and Cancel stays logged in ("${asked.slice(0, 60)}")`);
    st.down = false;
    await pg.click('aside button:has-text("Log out")');
    check(await signedOut(pg), 'back online: the change is sent, then it signs out without asking');
    check(!errors.length, `no page errors ${errors.join(' | ')}`);
    await ctx.close();

    // ---- one log-in (owner, 9 Dec 2026): logged in on riyeser.com/account, My Apps → Open Invoices goes straight in
    ctx = await browser.newContext({ viewport: { width: 1300, height: 850 }, serviceWorkers: 'block' });
    await ctx.route('https://goaugynxeatzqzifpoes.supabase.co/**', online);
    pg = await ctx.newPage(); const before = st.signins;
    await pg.goto(SITE + '/404.html');   // the account page keeps its session here (supabase-js), for this tab
    await pg.evaluate(() => sessionStorage.setItem('riyeser.team.session', JSON.stringify({ access_token: 'tok', refresh_token: 'ref', token_type: 'bearer',
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: '11111111-1111-1111-1111-111111111111', email: 'owner@harbour.test' } })));
    await pg.goto(SITE + '/invoices/?ws=' + WS);
    check(await pg.waitForSelector('.layout, .phone', { timeout: 15000 }).then(() => true, () => false) && st.signins === before,
      'logged in on the account page: Open Invoices goes straight into the business, no second log-in');
    check(!(await pg.url()).includes('ws='), 'the business in the address is used once, then tidied away');
    await pg.click('aside button:has-text("Log out")'); await signedOut(pg);
    check(!(await pg.evaluate(() => sessionStorage.getItem('riyeser.team.session'))), 'logging out of Invoices logs the account page out too');
    await ctx.close();
    ctx = await browser.newContext({ viewport: { width: 1300, height: 850 }, serviceWorkers: 'block' });
    await ctx.route('https://goaugynxeatzqzifpoes.supabase.co/**', online);
    pg = await ctx.newPage(); await pg.goto(SITE + '/invoices/');
    check(await signedOut(pg), 'a new browser (closed and opened again): asks to log in');
    await ctx.close();

    // ---- phone width: Log out under More
    ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await ctx.route('https://goaugynxeatzqzifpoes.supabase.co/**', online);
    pg = await ctx.newPage();
    await pg.goto(SITE + '/invoices/'); await pg.waitForSelector('input[type=password]');
    await signIn(pg, 'right-password'); await openBusiness(pg);
    await pg.click('.ph-tabs button:has-text("More")');
    const pout = pg.locator('.sheet-item:has-text("Log out")');
    check(await pout.count() === 1 && await pout.isVisible(), 'phone: Log out is under More');
    await pout.click(); check(await signedOut(pg), 'phone: Log out goes back to the log-in screen');
    await ctx.close();
  } catch (e) { console.log('FAIL', e.message); failed++; }
  await browser.close(); site.close();
  console.log(failed ? `${failed} INVOICES ONLINE SIGN-IN CHECK(S) FAILED` : 'ALL INVOICES ONLINE SIGN-IN CHECKS PASSED');
  process.exit(failed ? 1 : 0);
})();
