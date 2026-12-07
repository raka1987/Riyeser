// Owner, 7 Dec 2026: "You can't even edit user details if you typed the wrong email." In the Control centre on
// riyeser.com/link (the demo): Invitations & codes → Edit (name, email, job role, programs; a new email sends a fresh
// invitation and cancels the old one), Copy link on a join code with "where they type it", a person's name under Manage,
// and Change my email under Account. Phone and desktop widths with no sideways scroll.
// Build the site (node website/build-combined.mjs), serve website/public on port 8090, then: node people-edit-ui-test.js [folder]
const { chromium } = require('playwright');
const assert = require('assert');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
const out = process.argv[2] || '';
(async () => {
  const b = await chromium.launch(); const errs = []; const fails = [];
  const check = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { fails.push(name); console.log('FAIL', name, '\n     ', String(e.message).split('\n')[0]); } };
  const start = async (w, h) => {
    const pg = await b.newPage({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500 });
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`${BASE}/link/?demo`); await pg.waitForSelector('#lkshell');
    await pg.evaluate(() => window.RiyeserTeam.setNav('manage')); await pg.waitForSelector('#mgcode'); await pg.fill('#mgcode', '123456'); await pg.click('#mgunlock');
    await pg.waitForSelector('#mgopen .cc-ph h1'); await pg.waitForTimeout(500);
    return pg;
  };
  const go = (pg, s, t) => pg.evaluate(([s, t]) => { const r = document.querySelector('#mgopen'); let n = r.querySelector(`[data-cc-nav="${s}"]`); if (!n) { r.querySelector('[data-cc-more]').click(); n = r.querySelector(`[data-cc-nav="${s}"]`); } n.click(); if (t) { const x = r.querySelector(`[data-cc-tab="${t}"]`); if (x) x.click(); } }, [s, t]);
  const sideways = (pg) => pg.evaluate(() => { const m = document.querySelector('#mgopen .cc-main'); return document.documentElement.scrollWidth > innerWidth + 1 || (m && m.scrollWidth > m.clientWidth + 1); });
  const shot = (pg, n) => (out ? pg.screenshot({ path: `${out}/${n}.png`, fullPage: true }) : null);
  const main = (pg) => pg.textContent('#mgopen .cc-main');

  for (const [w, h, tag] of [[1366, 900, 'desktop'], [390, 844, 'phone']]) {
    const pg = await start(w, h);
    await check(`${tag}: Invitations & codes has Edit on what's waiting, and Copy link on a join code`, async () => {
      await go(pg, 'people', 'codes'); await pg.waitForSelector('#mgopen [data-cc-act="inv-edit"]');
      assert.ok((await pg.$$('#mgopen [data-cc-act="inv-edit"]')).length >= 1, 'Edit on what is waiting');
      const link = await pg.$('#mgopen [data-what="joinlink"]'); assert.ok(link, 'Copy link');
      assert.ok(/^https:\/\/riyeser\.com\/link\/\?join=JOIN-/.test(await link.getAttribute('data-text')), 'the link carries the code');
      assert.ok(/Where they type a join code/.test(await main(pg)) && /Have a join code\?/.test(await main(pg)), 'says where they type it');
      assert.ok(!(await sideways(pg)), 'no sideways scroll');
    });
    await shot(pg, `invitations-${tag}`);
    await check(`${tag}: a join code's name and job can be changed (the code stays)`, async () => {
      await pg.click('#mgopen tr:has-text("Ana Kioa") [data-cc-act="inv-edit"]'); await pg.waitForSelector('#mgopen [data-cc-form="invedit"]');
      assert.ok(!(await pg.$('#mgopen [data-cc-form="invedit"] [name="email"]')), 'a join code has no email box');
      await pg.fill('#mgopen [data-cc-form="invedit"] [name="name"]', 'Ana Kioa-Tonga'); await pg.click('#mgopen [data-cc-form="invedit"] button.cc-btn:not([data-cc-act])'); await pg.waitForTimeout(500);
      const t = await main(pg); assert.ok(/Ana Kioa-Tonga/.test(t) && /JOIN-T8VA-2QHK/.test(t), 'new name, same code');
    });
    // free a user (the sample plan is full): cancel the code, then email an invitation with the wrong address
    await pg.click('#mgopen tr:has-text("Ana Kioa-Tonga") [data-cc-act="code-cancel"]'); await pg.waitForSelector('#askyes'); await pg.click('#askyes'); await pg.waitForTimeout(500);
    await go(pg, 'people', 'everyone'); await pg.click('#mgopen [data-cc-act="person-add"]'); await pg.waitForSelector('#mgopen [data-cc-form="add"]');
    await pg.fill('#mgopen [data-cc-form="add"] [name="name"]', 'Mere Tuilagi'); await pg.fill('#mgopen [data-cc-form="add"] [name="email"]', 'mere@wrong.example');
    await pg.click('#mgopen [data-cc-form="add"] button.cc-btn:not([data-cc-act])'); await pg.waitForSelector('#mgopen [data-cc-act="add-close"]'); await pg.waitForTimeout(300);
    await pg.click('#mgopen [data-cc-act="add-close"]'); await go(pg, 'people', 'codes'); await pg.waitForTimeout(300);
    await check(`${tag}: Edit the invitation: a wrong email is fixed, a fresh invitation goes to the new one`, async () => {
      const row = await pg.$('#mgopen tr:has-text("Mere Tuilagi") [data-cc-act="inv-edit"]'); assert.ok(row, 'Mere’s row has Edit'); await row.click();
      await pg.waitForSelector('#mgopen [data-cc-form="invedit"]');
      assert.strictEqual(await pg.inputValue('#mgopen [data-cc-form="invedit"] [name="email"]'), 'mere@wrong.example');
      await shot(pg, `invitation-edit-${tag}`);
      await pg.fill('#mgopen [data-cc-form="invedit"] [name="email"]', 'nope'); await pg.click('#mgopen [data-cc-form="invedit"] button.cc-btn:not([data-cc-act])');
      await pg.waitForSelector('#mgopen [data-cc-form="invedit"] .cc-err'); assert.ok(/email address/.test(await pg.textContent('#mgopen .cc-err')), 'a wrong email says so');
      await pg.fill('#mgopen [data-cc-form="invedit"] [name="email"]', 'mere@right.example'); await pg.selectOption('#mgopen [data-cc-form="invedit"] [name="job"]', 'sales');
      await pg.click('#mgopen [data-cc-form="invedit"] button.cc-btn:not([data-cc-act])'); await pg.waitForTimeout(500);
      assert.ok(!(await pg.$('#mgopen [data-cc-form="invedit"]')), 'back to the list');
      const t = await main(pg); assert.ok(/mere@right\.example/.test(t), 'the new email is waiting'); assert.ok(/Cancelled/.test(t), 'the old one is cancelled');
    });
    await check(`${tag}: a person's name can be changed under Manage`, async () => {
      await go(pg, 'people', 'everyone'); await pg.click('#mgopen [data-cc-person="u-jordan"]'); await pg.waitForSelector('#mgopen [data-cc-form="person"] [name="name"]');
      assert.ok(/they change it themselves/.test(await main(pg)), 'their own sign-in email is theirs to change');
      await pg.fill('#mgopen [data-cc-form="person"] [name="name"]', 'Jordan Lee-Smith'); await pg.click('#mgopen [data-cc-form="person"] button.cc-btn:not([data-cc-act])'); await pg.waitForTimeout(500);
      await go(pg, 'people', 'everyone'); await pg.waitForTimeout(200); assert.ok(/Jordan Lee-Smith/.test(await main(pg)), 'the new name shows');
      assert.ok(!(await sideways(pg)), 'no sideways scroll');
    });
    await pg.close();
  }
  await check('Settings → Change my email asks for the new one and says a link is coming; the menu has Join another business', async () => {
    const pg = await b.newPage({ viewport: { width: 1200, height: 900 } }); pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`${BASE}/link/?demo`); await pg.waitForSelector('#lkshell'); await pg.click('#umenu'); await pg.waitForSelector('#um-join'); assert.ok(/Join another business/.test(await pg.textContent('#um-join')), 'the account menu offers Join another business');
    await pg.click('#coset'); await pg.waitForSelector('#set-email'); await pg.click('#set-email'); await pg.waitForSelector('#cef');
    await pg.fill('#cef [name="email"]', 'bad'); await pg.click('#cef .btn.p'); assert.ok(/new email address/.test(await pg.textContent('#ceerr')), 'a wrong email says so');
    await pg.fill('#cef [name="email"]', 'me.new@sample.test'); await pg.click('#cef .btn.p'); await pg.waitForTimeout(300);
    assert.ok(!(await pg.$('#cef')), 'sent'); await pg.close();
  });
  await check('no page errors', async () => { assert.deepStrictEqual(errs, []); });
  await b.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PEOPLE EDIT UI TESTS PASSED');
  process.exit(fails.length ? 1 : 0);
})();
