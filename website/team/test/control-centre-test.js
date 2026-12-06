// The Control centre on riyeser.com/link (Management, laid out like Riyeser Central's): in the demo.
//   locked until the code; staff never get it; the left menu on a wide screen and Home · People · Link · More along
//   the bottom on a phone; every section at 1366x768, 1280x720 and 390 wide (no sideways scroll, nothing cut off);
//   the old Management tools are all still there (the same ids) and open; People → Manage saves through set_access;
//   approve a join request; Communications is read-only; no programs, PCs or billing (Riyeser home has them);
//   Simple and Full; the keyboard; light and dark.
// Build the site (node website/build-combined.mjs), serve website/public on port 8090, then: node control-centre-test.js [folder]
const { chromium } = require('playwright');
const assert = require('assert');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
const out = process.argv[2] || '';
// Riyeser Link Chat's Management is only about the chat (owner, 3 Dec 2026): plans, billing, programs and PCs are in
// Riyeser home and Riyeser Central, so Applications, Devices, Monitoring, Billing and Online connections
// aren't here.
const PAGES = [['overview', ''], ['shops', 'today'], ['shops', 'reports'], ['shops', 'stock'], ['shops', 'pcs'], ['shops', 'sync'], ['shops', 'requests'], ['people', 'access'], ['people', 'everyone'], ['people', 'licences'], ['people', 'codes'], ['people', 'requests'], ['communications', 'overview'], ['communications', 'extensions'], ['communications', 'phones'], ['communications', 'groups'], ['communications', 'calls'],
  ['security', 'overview'], ['security', 'signin'], ['security', 'audit'], ['settings', 'organisation'], ['settings', 'branches'], ['settings', 'view']];
const layout = () => {
  const bad = []; const root = document.querySelector('#mgopen'); const main = root.querySelector('.cc-main');
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('the window scrolls sideways');
  if (main.scrollWidth > main.clientWidth + 1) bad.push('the page scrolls sideways');
  for (const el of root.querySelectorAll('b, small, span, td, th, h1, h2, p, button, label, select')) {
    if (!el.offsetParent || el.classList.contains('cc-sr')) continue; const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (!el.closest('.cc-tblwrap, .cc-tabs') && r.width && (r.right > innerWidth + 1 || r.left < -1)) bad.push(`off the side: ${el.textContent.trim().slice(0, 40)}`);
    if (el.children.length === 0 && el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && cs.display !== 'inline') bad.push(`cut off: ${el.textContent.trim().slice(0, 40)}`);
  }
  return bad.slice(0, 6);
};
(async () => {
  const b = await chromium.launch(); const errs = [];
  const start = async (w, h, { as = '', theme = 'light' } = {}) => {
    const pg = await b.newPage({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500 });
    await pg.addInitScript(() => { window.__RIYESER_CALLS_ON = true; });   // Communications is hidden for customers (3 Dec 2026); tested here as before
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.addInitScript((t) => { try { localStorage.setItem('riyeser.link.look', JSON.stringify({ theme: t, accent: 'blue' })); } catch { /* private window */ } }, theme);
    await pg.goto(`${BASE}/link/?demo${as ? `&as=${as}` : ''}`); await pg.waitForSelector('#lkshell');
    return pg;
  };
  const unlock = async (pg) => { await pg.evaluate(() => window.RiyeserTeam.setNav('manage')); await pg.waitForSelector('#mgcode'); await pg.fill('#mgcode', '123456'); await pg.click('#mgunlock'); await pg.waitForSelector('#mgopen .cc-ph h1'); await pg.waitForTimeout(500); };
  const go = (pg, s, t) => pg.evaluate(([s, t]) => { const r = document.querySelector('#mgopen'); let n = r.querySelector(`[data-cc-nav="${s}"]`); if (!n) { r.querySelector('[data-cc-more]').click(); n = r.querySelector(`[data-cc-nav="${s}"]`); } n.click(); if (t) { const x = r.querySelector(`[data-cc-tab="${t}"]`); if (x) x.click(); } }, [s, t]);
  const h1 = (pg) => pg.textContent('#mgopen .cc-ph h1');

  // 1. locked first; then every section at each size
  for (const [w, h] of [[1366, 768], [1280, 720], [390, 844]]) {
    const pg = await start(w, h);
    await pg.evaluate(() => window.RiyeserTeam.setNav('manage')); await pg.waitForSelector('#mgcode');
    assert.ok(!(await pg.$('#mgopen')) && !(await pg.$('.cc-root')), `${w}: nothing of the Control centre before the code`);
    await pg.fill('#mgcode', '123456'); await pg.click('#mgunlock'); await pg.waitForSelector('#mgopen .cc-ph h1'); await pg.waitForTimeout(500);
    for (const [s, t] of PAGES) {
      await go(pg, s, t); await pg.waitForTimeout(150);
      assert.strictEqual(await pg.evaluate(() => document.querySelector('#mgopen').dataset.sec), s, `${w}: ${s} opens`);
      assert.deepStrictEqual(await pg.evaluate(layout), [], `${w}: ${s} ${t}`);
      if (out) await pg.screenshot({ path: `${out}/cc-web-${s}${t ? '-' + t : ''}-${w}.png` });
    }
    if (w === 390) {
      assert.ok(await pg.isHidden('#mgopen .cc-nav') && await pg.isVisible('#mgopen .cc-bar') && await pg.isHidden('#lknav'), '390: the Control centre\'s own bottom bar, not Riyeser Link\'s');
      assert.deepStrictEqual(await pg.$$eval('#mgopen .cc-bar button span', (x) => x.map((e) => e.textContent)), ['Home', 'Shops', 'People', 'Communications', 'Security', 'Settings', 'Chats'], 'Shops: the demo business has shops');
      await pg.click('#mgopen .cc-bar [data-cc-nav="people"]'); assert.strictEqual(await h1(pg), 'People');
      await pg.click('#mgopen .cc-bar [data-cc-nav="security"]'); assert.strictEqual(await h1(pg), 'Security');
      if (false) assert.deepStrictEqual(await pg.$$eval('#mgopen .cc-more [data-cc-nav]', (x) => x.map((e) => e.dataset.ccNav)), ['applications', 'communications', 'devices', 'security', 'monitoring', 'billing', 'settings']);
      await pg.click('#mgopen .cc-bar [data-cc-nav="overview"]'); assert.strictEqual(await h1(pg), 'Overview');
      await pg.click('#mgopen .cc-bar [data-cc-act="link"]'); await pg.waitForSelector('#lknav button'); assert.ok(!(await pg.$('#mgopen')) && await pg.isVisible('#lknav'), '390: Chats goes back to Riyeser Link Chat, with its own bar');
    } else {
      assert.deepStrictEqual(await pg.$$eval('#mgopen .cc-menu button span', (x) => x.map((e) => e.textContent)), ['Overview', 'Shops', 'People', 'Communications', 'Security', 'Settings'], 'Shops: the demo business has shops');
      assert.ok(await pg.isHidden('#side'), `${w}: the chat list makes way for the Control centre's menu`);
      await pg.click('#mgopen .cc-backlink'); await pg.waitForSelector('#msgs'); assert.ok(await pg.isVisible('#side'), `${w}: "Riyeser Link" goes back to the chat`);
    }
    await pg.close();
  }
  console.log('every section at 1366, 1280 and 390: ok');

  // 2. the old Management tools are all still there, and open
  { const pg = await start(1366, 768); await unlock(pg);
    assert.deepStrictEqual(await pg.$$eval('#mgopen .lk-tile', (x) => x.map((y) => y.id)), ['coppl', 'coreq', 'coinfo', 'mgbr', 'mgrg', 'cophones', 'cosec', 'cohist']);
    // nothing about programs, PCs or paying: those are one button away, in Riyeser home
    for (const sec of ['applications', 'devices', 'monitoring', 'billing']) assert.ok(!(await pg.$(`#mgopen [data-cc-nav="${sec}"]`)), `no ${sec} in the chat's Management`);
    assert.match(await pg.textContent('#mgopen'), /Plans, billing and programs[\s\S]*Open Riyeser home/);
    assert.match(await pg.textContent('#mgopen'), /emailed from Riyeser \(info@riyeser\.com\)/);
    // the obvious ways in: Email an invitation (email ticked) and Make a join code (code ticked)
    for (const how of ['email', 'code']) {
      await go(pg, 'people', 'everyone'); await pg.click(`#mgopen .cc-ph [data-cc-act="person-add"][data-how="${how}"]`); await pg.waitForSelector('[data-cc-form="add"]');
      assert.ok(await pg.isChecked(`[data-cc-form="add"] [name=how][value=${how}]`), `${how}: ticked`);
      assert.strictEqual(await pg.evaluate(() => getComputedStyle(document.querySelector('[data-cc-form="add"] [name=name]')).height), '36px', 'the name box looks like the dropdowns');
      await pg.click('#mgopen [data-cc-act="add-close"]'); }
    await go(pg, 'overview', '');
    for (const [id, re] of [['coppl', /People & access/], ['coreq', /Join requests/], ['coinfo', /Company ID/], ['mgbr', /Branches/], ['cohist', /Change history/]]) {
      await pg.click(`#${id}`); await pg.waitForSelector('.modal .mcard'); assert.match(await pg.textContent('.modal .mcard'), re, id); await pg.click('.modal #cl, .modal .mfoot .btn'); await pg.waitForTimeout(100);
      await pg.evaluate(() => document.querySelectorAll('.modal').forEach((m) => m.remove())); }
    // Security (easier two-step): your own Settings → Sign-in and security page, then back to Management
    await pg.click('#cosec'); await pg.waitForSelector('#mview[data-view=signin] .ts-page'); assert.match(await pg.textContent('#mview'), /Two-step sign-in/, 'cosec');
    await pg.evaluate(() => window.RiyeserTeam.setNav('manage')); await pg.waitForSelector('#mgopen .cc-ph h1');
    for (const [sec, tab, tool, sel] of [['communications', 'overview', 'phones', '#phback']]) {
      await go(pg, sec, tab); await pg.click(`#mgopen [data-cc-act="tool"][data-tool="${tool}"]`); await pg.waitForSelector(sel);
      await pg.evaluate(() => window.RiyeserTeam.setNav('manage')); await pg.waitForSelector('#mgopen .cc-ph h1'); }
    await go(pg, 'communications', 'groups'); await pg.click('#mgopen [data-cc-act="tool"][data-tool="rings"]'); await pg.waitForSelector('#mview[data-view=rings]');
    await pg.evaluate(() => window.RiyeserTeam.setNav('manage')); await pg.waitForSelector('#mgopen .cc-ph h1');
    console.log('the Management tools are all still there: ok');

    // 3. People: Manage one person, with the honest note about roles; saving goes through set_access
    await go(pg, 'people', 'everyone'); await pg.click('#mgopen [data-cc-person="u-jordan"]'); await pg.waitForSelector('[data-cc-form="person"]');
    assert.match((await pg.textContent('#mgopen')).replace(/\s+/g, ' '), /Programs and what they can do/);
    assert.deepStrictEqual(await pg.$$eval('[data-cc-form="person"] input[type=checkbox]', (x) => [...new Set(x.map((e) => e.name))]), ['admin', 'br'], 'the job form: Admin and the branches');
    // programs and access, in the same place: only POS, "Start from" fills the grid, a change makes it Custom, and it saves
    const AF = '[data-cc-form="access"]';
    assert.ok(!(await pg.isVisible(`${AF} [data-cc-progs]`)), 'every program: no list to tick');
    await pg.check(`${AF} [name=progmode][value=some]`); assert.ok(await pg.isVisible(`${AF} [data-cc-progs]`));
    await pg.check(`${AF} [name=prog][value=pos]`);
    await pg.selectOption(`${AF} [name=preset]`, 'supervisor'); assert.strictEqual(await pg.inputValue(`${AF} [name=lv_sales]`), '3');
    await pg.selectOption(`${AF} [name=lv_payroll]`, '3'); assert.strictEqual(await pg.inputValue(`${AF} [name=preset]`), '', 'changed by hand: Custom');
    await pg.click(`${AF} button.cc-btn`); await pg.waitForTimeout(600);
    assert.ok(await pg.isChecked(`${AF} [name=prog][value=pos]`) && !(await pg.isChecked(`${AF} [name=prog][value=payroll]`)), 'saved: POS only');
    assert.strictEqual(await pg.inputValue(`${AF} [name=lv_payroll]`), '3'); assert.ok(!/Not set here yet/.test(await pg.textContent(AF)));
    console.log('a person\'s programs and access: ok');
    await pg.selectOption('[data-cc-form="person"] [name=job]', 'bookkeeper'); await pg.check('[data-cc-form="person"] [name=br][value="b-head"]'); await pg.click('[data-cc-form="person"] button.cc-btn:not(.danger)'); await pg.waitForTimeout(500);
    const j = await pg.evaluate(() => { const S = window.RiyeserTeam.state; const p = S.people.find((x) => x.user_id === 'u-jordan'); return [p.job_role, S.branches.filter((x) => x.people.includes('u-jordan')).map((x) => x.id).sort().join()]; });
    assert.deepStrictEqual(j, ['bookkeeper', 'b-head,b-lau']);
    // Add a person: the job picks the starting point, Riyeser makes a one-time code, and Join codes lists it
    await pg.click('#mgopen .cc-crumb'); await pg.click('#mgopen [data-cc-act="person-add"]'); await pg.waitForSelector('[data-cc-form="add"]');
    await pg.click('[data-cc-form="add"] button.cc-btn:not(.s)'); await pg.waitForSelector('[data-cc-form="add"] .cc-err');
    assert.match(await pg.textContent('[data-cc-form="add"] .cc-err'), /Type their name/);
    await pg.fill('[data-cc-form="add"] [name=name]', 'Ana Test'); await pg.selectOption('[data-cc-form="add"] [name=job]', 'sales');
    assert.strictEqual(await pg.inputValue('[data-cc-form="add"] [name=preset]'), 'sales'); assert.strictEqual(await pg.inputValue('[data-cc-form="add"] [name=lv_bookings]'), '2');
    await pg.check('[data-cc-form="add"] [name=progmode][value=some]'); await pg.check('[data-cc-form="add"] [name=prog][value=bookings]');
    await pg.check('[data-cc-form="add"] [name=how][value=code]');   // Phase 5: email is the default; a code is still there
    await pg.click('[data-cc-form="add"] button.cc-btn:not(.s)'); await pg.waitForSelector('.cc-joincode');
    const code = (await pg.textContent('.cc-joincode')).trim(); assert.match(code, /^JOIN-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    if (out) await pg.screenshot({ path: `${out}/cc-web-people-code-1366.png` });
    await pg.click('#mgopen [data-cc-act="add-close"]'); await pg.click('#mgopen [data-cc-tab="codes"]');
    assert.match(await pg.textContent('#mgopen'), new RegExp(`Ana Test[\\s\\S]*${code}`));
    console.log('Add a person and Join codes: ok');
    await pg.click('#mgopen [data-cc-tab="everyone"]'); await pg.click('#mgopen [data-cc-person="u-jordan"]'); await pg.waitForSelector('[data-cc-form="person"]');
    // 4. approve a join request
    await pg.click('#mgopen .cc-crumb'); await pg.click('#mgopen [data-cc-tab="requests"]'); await pg.waitForSelector('[data-cc-form="join"]');
    await pg.selectOption('[data-cc-form="join"] [name=job]', 'sales'); await pg.click('[data-cc-form="join"] button.cc-btn:not(.s)'); await pg.waitForTimeout(600);
    assert.ok(await pg.evaluate(() => window.RiyeserTeam.state.people.some((p) => p.display_name === 'Mere Vula' && p.job_role === 'sales')) && !(await pg.$('[data-cc-form="join"]')), 'approved, and no longer waiting');
    // 5. (PCs are in Riyeser Central's Devices, not in the chat: desktop/test/ui/control-centre-ui.js)
    // 6. Communications is read-only: nothing in its tables can be pressed
    for (const t of ['extensions', 'phones', 'groups']) { await go(pg, 'communications', t); assert.strictEqual(await pg.$$eval('#mgopen .cc-tbl button, #mgopen .cc-tbl input, #mgopen .cc-tbl select', (x) => x.length), 0, `${t}: read-only`); }
    assert.match(await pg.textContent('#mgopen'), /Changes are still made in Riyeser Link Office/);
    // 7. Planned things can't be pressed
    await go(pg, 'people', 'everyone'); assert.strictEqual(await pg.$$eval('#mgopen .cc-tab.planned', (x) => x.filter((e) => e.tagName === 'BUTTON' || e.querySelector('button')).length), 0);
    // 8. keyboard: the menu with the arrows, tabs with left and right, a visible focus
    await pg.focus('#mgopen .cc-menu button.on'); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(150); assert.strictEqual(await h1(pg), 'Communications');   // from People, the next one down
    await go(pg, 'security', 'overview'); await pg.focus('#mgopen .cc-tab.on'); await pg.keyboard.press('ArrowRight'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(150);
    assert.strictEqual(await pg.evaluate(() => document.querySelector('#mgopen').dataset.tab), 'signin');   // the next tab: Sign-in rules (easier two-step)
    // 9. Lock now empties it
    await pg.click('#mgopen .cc-foot [data-cc-act="lock"]'); await pg.waitForSelector('#mglocked'); assert.ok(!(await pg.$('.cc-root')), 'Lock now: nothing left on the page');
    console.log('people, join requests, read-only phones, keyboard, lock: ok'); await pg.close(); }

  // 10. billing is the owner's: an admin has no Billing and sees no amounts; staff have no Control centre at all
  { const pg = await start(1366, 768, { as: 'u-sam' }); await unlock(pg);
    assert.ok(!(await pg.$('#mgopen [data-cc-nav="billing"]')) && !(await pg.$('#coplan')), 'admin: no Billing in the menu, no Billing & plan tile');
    // (Shops shows takings to whoever People → Access lets see reports, an admin included: the server decides, multishop-test.sql)
    for (const [s, t] of PAGES.filter((p) => p[0] !== 'billing' && p[0] !== 'shops')) { await go(pg, s, t); assert.ok(!/US\$\s?\d/.test(await pg.textContent('#mgopen')), `admin: no amounts in ${s} ${t}`); }
    await pg.close();
    const st = await start(1366, 768, { as: 'u-jordan' });
    await st.evaluate(() => window.RiyeserTeam.setNav('manage')); await st.waitForTimeout(300);
    assert.ok(!(await st.$('#mgopen')) && !(await st.$('#mglocked')) && !(await st.$('.cc-root')), 'staff: no Control centre, not even its lock');
    await st.close(); console.log('billing for the owner only; staff see none of it: ok'); }

  // 10b. multi-shop: Alex Nguyen, an area manager who isn't an admin, opens Management at Shops, and only his shops
  for (const [w, h] of [[1366, 768], [390, 844]]) { const pg = await start(w, h, { as: 'u-alex' }); await unlock(pg);
    assert.strictEqual(await h1(pg), 'Shops', `${w} area manager: opens at Shops`);
    const nav = w < 500 ? await pg.$$eval('#mgopen .cc-bar button span', (x) => x.map((e) => e.textContent)) : await pg.$$eval('#mgopen .cc-menu button span', (x) => x.map((e) => e.textContent));
    assert.deepStrictEqual(nav, w < 500 ? ['Shops', 'Chats'] : ['Shops'], `${w} area manager: Shops only`);
    const t = await pg.textContent('#mgopen');
    assert.ok(/Suva Central/.test(t) && /Beach Kiosk/.test(t) && !/Nadi Airport/.test(t), `${w} area manager: his shops only`);
    assert.ok(/VAT/.test(t), 'Fiji: VAT');
    assert.ok(!(await pg.$('#mgopen [data-cc-nav="security"]')) && !(await pg.$('#mgopen [data-cc-nav="people"]')), 'no Security, no People');
    if (out) await pg.screenshot({ path: `${out}/area-manager-web-shops-today-${w}.png` });
    await pg.evaluate(() => { const r = document.querySelector('#mgopen'); r.querySelector('[data-cc-tab="pcs"]').click(); });
    await pg.waitForTimeout(150); assert.ok(!(await pg.$('#mgopen [data-cc-form="pcjoin"]')), 'no shop or PC changes');
    await pg.close(); }
  console.log('an area manager (not an admin): Shops only, his shops only: ok');
  // 11. Simple or Full by itself (the demo has 2 branches: Full), and the owner's own choice
  { const pg = await start(1366, 768); await unlock(pg);
    assert.strictEqual(await pg.evaluate(() => document.querySelector('#mgopen').dataset.mode), 'full');
    await go(pg, 'people', 'everyone'); assert.ok(await pg.$('#mgopen [data-cc-filter="branch"]'), 'Full: the branch filter');
    await go(pg, 'settings', 'view'); await pg.check('#mgopen [data-cc-view="simple"]'); await go(pg, 'people', 'everyone');
    assert.ok(!(await pg.$('#mgopen [data-cc-filter="branch"]')) && !/Groups|Access requests/.test(await pg.textContent('#mgopen')), 'Simple: no branch filter, no Groups');
    await pg.close(); }
  // 12. dark: the same pages, nothing cut off
  { const pg = await start(1366, 768, { theme: 'dark' }); await unlock(pg);
    for (const [s, t] of [['overview', ''], ['people', 'everyone'], ['security', 'overview']]) { await go(pg, s, t); assert.deepStrictEqual(await pg.evaluate(layout), [], `dark ${s}`); }
    assert.strictEqual(await pg.evaluate(() => getComputedStyle(document.querySelector('#mgopen')).getPropertyValue('--cc-bg').trim()), '#0b1220', 'the shared dark colours (tokens.json)');
    if (out) await pg.screenshot({ path: `${out}/cc-web-overview-dark-1366.png` }); await pg.close(); }
  console.log('Simple and Full, light and dark: ok');
  assert.deepStrictEqual(errs, [], 'no script errors');
  await b.close(); console.log('ALL CONTROL CENTRE (WEB) TESTS PASSED');
})().catch((e) => { console.error('FAILED:', e.message, (e.stack || '').split('\n')[1] || ''); process.exit(1); });
