// Phase 5: People → Users & licences and email invitations, in the Control centre on riyeser.com/link (the demo).
//   seat cards per plan (bought, in use, held, free) and tills/PCs counted separately; Add a person by email
//   (validation, the "sent" page with Copy the link); the invitation then holds a user; Resend / New link / Cancel;
//   a full plan says so and offers Buy more users (owner only); the accept page (signed out: the banner); phone and
//   desktop widths with no sideways scroll; light and dark.
// Build the site (node website/build-combined.mjs), serve website/public on port 8090, then: node users-licences-test.js [folder]
const { chromium } = require('playwright');
const assert = require('assert');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
const out = process.argv[2] || '';
(async () => {
  const b = await chromium.launch(); const errs = []; const fails = [];
  const check = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { fails.push(name); console.log('FAIL', name, '\n     ', String(e.message).split('\n')[0]); } };
  const start = async (w, h, { as = '', theme = 'light' } = {}) => {
    const pg = await b.newPage({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500 });
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.addInitScript((t) => { try { localStorage.setItem('riyeser.link.look', JSON.stringify({ theme: t, accent: 'blue' })); } catch { /* */ } }, theme);
    await pg.goto(`${BASE}/link/?demo${as ? `&as=${as}` : ''}`); await pg.waitForSelector('#lkshell');
    await pg.evaluate(() => window.RiyeserTeam.setNav('manage')); await pg.waitForSelector('#mgcode'); await pg.fill('#mgcode', '123456'); await pg.click('#mgunlock');
    await pg.waitForSelector('#mgopen .cc-ph h1'); await pg.waitForTimeout(500);
    return pg;
  };
  const go = (pg, s, t) => pg.evaluate(([s, t]) => { const r = document.querySelector('#mgopen'); let n = r.querySelector(`[data-cc-nav="${s}"]`); if (!n) { r.querySelector('[data-cc-more]').click(); n = r.querySelector(`[data-cc-nav="${s}"]`); } n.click(); if (t) { const x = r.querySelector(`[data-cc-tab="${t}"]`); if (x) x.click(); } }, [s, t]);
  const sideways = (pg) => pg.evaluate(() => { const m = document.querySelector('#mgopen .cc-main'); return document.documentElement.scrollWidth > innerWidth + 1 || (m && m.scrollWidth > m.clientWidth + 1); });
  const shot = (pg, n) => (out ? pg.screenshot({ path: `${out}/${n}.png`, fullPage: true }) : null);

  for (const [w, h, tag] of [[1366, 900, 'desktop'], [390, 844, 'phone'], [320, 640, 'small']]) {
    const pg = await start(w, h);
    await check(`${tag}: Users & licences shows both plans`, async () => {
      await go(pg, 'people', 'licences'); await pg.waitForSelector('#mgopen .cc-seat');
      const cards = await pg.$$eval('#mgopen .cc-seat h2', (x) => x.map((e) => e.textContent));
      assert.ok(cards[0].includes('Business Suite') && cards[1].includes('Pro Tools'), cards.join(' | '));
      const txt = await pg.textContent('#mgopen .cc-main');
      for (const s of ['Bought', 'In use', 'Held', 'Free', 'POS tills', 'PCs linked', 'One accountant']) assert.ok(txt.includes(s), `shows ${s}`);
      assert.ok(!(await sideways(pg)), 'no sideways scroll');
    });
    await shot(pg, `users-licences-${tag}`);
    await pg.close();
  }

  { const pg = await start(1366, 900);
    await check('Add a person: email is the default, and checked', async () => {
      await go(pg, 'people', 'everyone'); await pg.click('#mgopen [data-cc-act="person-add"]'); await pg.waitForSelector('[data-cc-form="add"]');
      assert.ok(await pg.isChecked('[name="how"][value="email"]'), 'email chosen');
      await pg.fill('[name="name"]', 'Ana Kioa'); await pg.fill('[name="email"]', 'not-an-email');
      await pg.click('[data-cc-form="add"] button.cc-btn:not([type="button"])'); await pg.waitForSelector('.cc-err');
      assert.ok((await pg.textContent('.cc-err')).includes('email address'));
    });
    await check('Add a person: a join code still works (no email)', async () => {
      await pg.check('[name="how"][value="code"]'); assert.ok(!(await pg.isVisible('[data-cc-email]')), 'email box hidden');
      await pg.check('[name="how"][value="email"]'); assert.ok(await pg.isVisible('[data-cc-email]'), 'email box back');
    });
    await check('Invite by email: the sent page, with Copy the link', async () => {
      await pg.check('[name="progmode"][value="some"]'); await pg.check('[name="prog"][value="estimate"]');
      await pg.fill('[name="email"]', 'ana@example.com'); await pg.click('[data-cc-form="add"] button.cc-btn:not([type="button"])');
      await pg.waitForSelector('#mgopen h1:has-text("Invitation sent")');
      assert.ok((await pg.textContent('#mgopen .cc-main')).includes('ana@example.com'));
      assert.ok(await pg.$('[data-cc-act="copy"][data-text^="https://riyeser.com/link/?invite="]'), 'copy link button');
    });
    await shot(pg, 'invite-sent');
    await check('The invitation shows under Invitations & codes and holds a Pro Tools user', async () => {
      await pg.click('[data-cc-act="add-close"]'); await go(pg, 'people', 'codes');
      const t = await pg.textContent('#mgopen .cc-main'); assert.ok(t.includes('Email invitation') && t.includes('ana@example.com'));
      assert.ok(await pg.$('[data-cc-act="inv-resend"]') && await pg.$('[data-cc-act="inv-link"]'), 'Resend and New link');
      await go(pg, 'people', 'licences'); await pg.waitForSelector('.cc-seat');
      const pro = await pg.$$eval('.cc-seat', (x) => x[1].textContent); assert.ok(/Held\s*1/.test(pro), pro);
    });
    await check('Resend: says it went again', async () => {
      await go(pg, 'people', 'codes'); await pg.click('[data-cc-act="inv-resend"]');
      await pg.waitForSelector('#mgopen h1:has-text("Invitation sent")');
    });
    await check('A full plan says so on Add a person, with Buy more users for the owner', async () => {
      await pg.click('[data-cc-act="add-close"]'); await go(pg, 'people', 'everyone'); await pg.click('#mgopen [data-cc-act="person-add"]');
      await pg.waitForSelector('.cc-seatwarn'); assert.ok((await pg.textContent('.cc-seatwarn')).includes('full'));
      assert.ok(await pg.$('.cc-seatwarn [data-cc-act="bill-add"]'), 'buy more users');
    });
    await shot(pg, 'add-person-full');
    await pg.close(); }

  { const pg = await start(1366, 900, { as: 'u-sam' });
    await check('An admin sees no Buy more users (billing is the owner’s)', async () => {
      await go(pg, 'people', 'licences'); await pg.waitForSelector('.cc-seat');
      assert.ok(!(await pg.$('[data-cc-act="bill-add"]')), 'no buy button');
    });
    await pg.close(); }

  { const pg = await start(390, 844, { theme: 'dark' });
    await check('Dark, phone: Users & licences reads and fits', async () => {
      await go(pg, 'people', 'licences'); await pg.waitForSelector('.cc-seat'); assert.ok(!(await sideways(pg)));
      const c = await pg.$eval('.cc-seat', (e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]); assert.notStrictEqual(c[0], c[1]);
    });
    await shot(pg, 'users-licences-dark-phone');
    await pg.close(); }

  // The accept page, signed out: a link that doesn't work says so plainly (no business named, no email)
  { const pg = await b.newPage({ viewport: { width: 390, height: 844 } }); pg.on('pageerror', (e) => errs.push(e.message));
    await check('Signed out with an invitation link: the sign-in page explains it', async () => {
      await pg.route('**/rest/v1/rpc/invite_preview', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', company_name: 'Seat Cafe', display_name: 'Ana', email: 'a•••@example.com' }) }));
      await pg.goto(`${BASE}/link/?invite=abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG`); await pg.waitForSelector('#ginv:not([hidden])', { timeout: 8000 });
      const t = await pg.textContent('#ginv'); assert.ok(t.includes('Seat Cafe') && t.includes('a•••@example.com'), t);
      assert.ok(!(await sideways(pg)));
    });
    await shot(pg, 'invite-signed-out');
    await pg.close(); }

  await b.close();
  if (errs.length) { console.log('page errors:', errs.slice(0, 5)); fails.push('page errors'); }
  console.log(fails.length ? `USERS & LICENCES TEST FAILED: ${fails.length}` : 'ALL USERS & LICENCES TESTS PASSED');
  process.exit(fails.length ? 1 : 0);
})();
