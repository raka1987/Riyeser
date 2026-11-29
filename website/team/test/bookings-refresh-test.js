// Riyeser Bookings, refresh and recovery (handover BK-12): another screen changes bookings while someone is typing:
// nothing typed is lost and the cursor stays (a bar offers Show changes); not typing: redrawn where they were (scroll
// kept); offline and a failed refresh say so with Try again. Fresh database first (/tmp/fakesb/reset.sh).
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (sub) => `${b64({ alg: 'none' })}.${b64({ sub, role: 'authenticated', exp: 4102444800 })}.x`;
const sql = (q) => execSync(`psql -qtA -d ${process.env.DB || 't_live'} -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
const fail = []; const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fail.push(what); };
const APP = 'http://127.0.0.1:8098/bookings/'; const ALEX = '11111111-1111-1111-1111-111111111111';
(async () => {
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1200, height: 700 }, timezoneId: 'Pacific/Fiji' }); const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => d.accept());
  await pg.goto(APP); await pg.evaluate((s) => localStorage.setItem('riyeser.team.session', s), JSON.stringify({ access_token: tok(ALEX), refresh_token: 'r', token_type: 'bearer', expires_in: 3600000, expires_at: 4102444800, user: { id: ALEX, email: 'a@b.c' } }));
  await pg.reload(); await pg.waitForSelector('.head h1');
  await pg.goto(APP + '#services'); await pg.waitForSelector('input[name=name]'); await pg.fill('input[name=name]', 'Consult'); await pg.click('button:has-text("Add service")'); await pg.waitForTimeout(800);
  await pg.selectOption('select[name=user]', { label: 'Alex Owner' }); await pg.click('button:has-text("Add staff")'); await pg.waitForTimeout(800);
  const ws = sql("select id from workspaces where name = 'Test Plumbing'"); const svc = sql("select id from bk_services limit 1");
  const another = (h) => sql(`set role authenticated; select set_config('request.jwt.claim.sub', '${ALEX}', false); select public.bk_book('${ws}', format('{"service_id": "%s", "start_at": "%s", "customer": {"name": "Other Screen ${h}"}, "override_hours": true}', '${svc}', now() + interval '${h} hours')::jsonb)`);

  // typing a new customer on New booking; another screen books something
  await pg.goto(APP + '#new'); await pg.waitForSelector('#bkname'); await pg.fill('#bkname', 'Half typed'); await pg.focus('#bkname');
  another(30); await pg.evaluate(() => window.dispatchEvent(new Event('online'))); await pg.waitForTimeout(1500);
  check(/changed on another screen/.test(await pg.innerText('#bkbar').catch(() => '')), 'typing: a bar says bookings changed, the screen isn\'t redrawn');
  const v1 = await pg.inputValue('#bkname'); const f1 = await pg.evaluate(() => document.activeElement && document.activeElement.id);
  check(v1 === 'Half typed' && f1 === 'bkname', `what was typed and the cursor stay (${v1}, ${f1})`);
  await pg.click('#bkbarbtn'); await pg.waitForTimeout(1000);
  check(!(await pg.$('#bkbar')) && await pg.inputValue('#bkname') === 'Half typed', 'Show changes: redrawn, still with what was typed');
  // not typing: redrawn in place (scroll kept)
  for (let i = 0; i < 12; i++) another(40 + i);
  const bid = sql("select id from bk_bookings order by created_at limit 1");
  await pg.setViewportSize({ width: 1200, height: 400 }); await pg.goto(APP + '#booking/' + bid); await pg.waitForTimeout(1200);
  await pg.evaluate(() => window.scrollTo(0, 300)); const y0 = await pg.evaluate(() => window.scrollY);
  another(70); await pg.evaluate(() => window.dispatchEvent(new Event('online'))); await pg.waitForTimeout(1500);
  check(!(await pg.$('#bkbar')) && Math.abs(await pg.evaluate(() => window.scrollY) - y0) < 5 && y0 > 0, `not typing: redrawn where they were (scroll ${y0})`);
  // offline
  await ctx.setOffline(true); await pg.evaluate(() => window.dispatchEvent(new Event('offline'))); await pg.waitForTimeout(300);
  check(/You're offline/.test(await pg.innerText('#bkbar').catch(() => '')), 'offline: says so');
  await ctx.setOffline(false); await pg.evaluate(() => window.dispatchEvent(new Event('online'))); await pg.waitForTimeout(1500);
  check(!(await pg.$('#bkbar')), 'back online: refreshed, bar gone');
  // the server not answering: a failed refresh, then Try again
  await pg.route('**/rest/v1/**', (r) => r.abort()); await pg.evaluate(() => window.dispatchEvent(new Event('online'))); await pg.waitForTimeout(1500);
  check(/Couldn't refresh/.test(await pg.innerText('#bkbar').catch(() => '')) && !!(await pg.$('#bkbarbtn')), 'a failed refresh: says so, with Try again');
  check(/Other Screen/.test(await pg.innerText('#root')), 'the last good bookings stay on screen');
  await pg.unroute('**/rest/v1/**'); await pg.click('#bkbarbtn'); await pg.waitForTimeout(1500);
  check(!(await pg.$('#bkbar')), 'Try again: refreshed');
  check(!errs.length, 'no page errors ' + JSON.stringify(errs));
  await br.close(); console.log(fail.length ? `${fail.length} FAILED` : 'ALL PASSED'); process.exit(fail.length ? 1 : 0);
})();
