// Printing in Riyeser's web apps (Playwright), in the demos, as the Windows apps see them: window.open gives nothing
// (Riyeser Link Chat and Central refuse blank windows), so every print must come from a hidden frame on the page.
//  1. Link Chat: ⋯ → Print conversation, and Ctrl + P with a chat open: the business, the chat, the dates, each message
//     with who and when, files by name; no app around it (no buttons, menus or scripts); a print stylesheet.
//     Ctrl + P under a dialog does nothing; nothing ever opens a window.
//  2. Two-step backup codes: Print gives the 10 codes on a page of their own (it used to need a pop-up).
//  3. The booking page's QR: Print gives the QR page (it used to need a pop-up).
//  4. Riyeser Bookings (web): Print on Calendar → Day and Agenda, and on Bookings; Ctrl + P there; none on Week.
// The Control centre's Billing receipts are checked in Riyeser Central's window: desktop/test/ui/control-centre-ui.js.
// Run: build the site, serve website/public on 8090 (or LINK_BASE), then `node website/team/test/print-test.js`. Exits 1 on failure.
const { chromium } = require('playwright');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
let fails = 0; const ok = (cond, what) => { if (!cond) { fails++; console.log('  FAIL', what); } else console.log('  ok', what); };

(async () => {
  const b = await chromium.launch(); const errs = [];
  const open = async (path, w = 1366, h = 800) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h } }); const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errs.push(`${path}: ${e.message}`)); pg.on('dialog', (d) => { errs.push(`${path}: a browser pop-up: ${d.message()}`); d.dismiss(); });
    await ctx.addInitScript(() => {
      window.__printed = []; window.__opens = 0;
      window.__RIYESER_PRINT = (w) => window.__printed.push({ title: w.document.title, text: w.document.body.innerText, html: w.document.documentElement.outerHTML,
        css: [...w.document.querySelectorAll('style')].map((s) => s.textContent).join('\n') });
      window.open = () => { window.__opens++; return null; };   // as in the Windows apps: no new windows
    });
    await pg.goto(BASE + path); return pg;
  };
  const printed = (pg) => pg.evaluate(() => window.__printed);
  const waitPrints = (pg, n) => pg.waitForFunction((k) => window.__printed.length >= k, n, { timeout: 5000 });
  try {
    // ---- 1. Link Chat: Print conversation
    console.log('-- Link Chat: Print conversation');
    { const pg = await open('/link/?demo'); await pg.waitForSelector('#lkshell .item');
      await pg.click('[data-ch="c-jobs"]'); await pg.waitForSelector('#msgs .msg');
      const biz = await pg.evaluate(() => window.RiyeserTeam.state.team.name);
      await pg.click('#morebtn'); await pg.waitForSelector('.chmenu #mprint');
      ok(/Print conversation/.test(await pg.textContent('#mprint')), 'the chat\'s ⋯ menu has Print conversation');
      await pg.click('#mprint'); await waitPrints(pg, 1);
      const p = (await printed(pg))[0];
      ok(p.title === `#jobs · ${biz}`, `the page is named after the chat and business (${p.title})`);
      ok(p.html.includes(`<div class="biz">${biz}</div><h1>#jobs</h1>`) && /Channel · /.test(p.text) && /\d+ messages?/.test(p.text), 'on top: the business, the chat, the dates and how many messages');
      ok(/Jordan/.test(p.text) && /Job_12_sheet\.pdf \(184 KB\)/.test(p.text) && /<ul class="f"><li>Job_12_sheet\.pdf/.test(p.html), 'each message with who sent it; files listed by name');
      ok(/Job sheet for Booking 12, signed by the customer\./.test(p.text), 'the message text');
      ok(/<time datetime="[^"]+">/.test(p.html) && /<h2>[A-Z][a-z]+day, /.test(p.html), 'each message has its time, under its day');
      ok(!/<button|<script|<nav|<input|<textarea|lkshell|class="msg/.test(p.html), 'nothing of the app: no buttons, menus, boxes or scripts');
      ok(/@page/.test(p.css) && /break-inside:avoid/.test(p.css), 'a print stylesheet (page margins, messages kept whole)');
      ok(/Printed .* by .* from Riyeser Link Chat\./.test(p.text), 'a footer: when and by whom');
      // Ctrl + P with a chat open prints the conversation
      await pg.click('[data-ch="c-general"]'); await pg.waitForSelector('#mhead h2:has-text("general")');
      await pg.keyboard.press('Control+p'); await waitPrints(pg, 2);
      ok((await printed(pg))[1].title === `#general · ${biz}`, 'Ctrl + P prints the open conversation');
      // a direct message: named after the person
      const dm = await pg.$('#side [data-ch^="dm-"], #side .item[data-dm]');
      if (dm) { await dm.click(); await pg.waitForTimeout(300); await pg.keyboard.press('Control+p'); await waitPrints(pg, 3);
        ok(/^Direct messages with /.test((await printed(pg))[2].title), 'a direct message prints as "Direct messages with …"'); }
      // Ctrl + P under a dialog: nothing
      const n = (await printed(pg)).length;
      await pg.click('#morebtn'); await pg.keyboard.press('Escape');
      await pg.evaluate(() => window.RiyeserTeam.appearance()); await pg.waitForSelector('.modal');
      await pg.keyboard.press('Control+p'); await pg.waitForTimeout(300);
      ok((await printed(pg)).length === n, 'Ctrl + P under a dialog prints nothing');
      ok(await pg.evaluate(() => window.__opens) === 0, 'nothing opened a window');
      await pg.context().close(); }

    // ---- 2. backup codes
    console.log('-- Link Chat: backup codes');
    { const pg = await open('/link/?demo'); await pg.waitForSelector('#lkshell');
      await pg.evaluate(() => window.RiyeserTeam.setNav('manage')); await pg.waitForSelector('#mgcode'); await pg.fill('#mgcode', '123456'); await pg.click('#mgunlock'); await pg.waitForSelector('#mgopen');
      await pg.evaluate(() => window.RiyeserTeam.setNav('signin')); await pg.waitForSelector('#ts-bk'); await pg.click('#ts-bk'); await pg.waitForSelector('#tsprint');
      await pg.click('#tsprint'); await waitPrints(pg, 1);
      const p = (await printed(pg))[0]; const codes = await pg.$$eval('#tscodes code', (x) => x.map((c) => c.textContent));
      ok(p.title === 'Riyeser backup codes' && codes.length === 10 && codes.every((c) => p.text.includes(c)), 'Print gives the 10 codes on a page of their own');
      ok(await pg.evaluate(() => window.__opens) === 0 && !(await pg.$('#phmsg:has-text("pop-ups")')), 'no pop-up needed (it used to say "Allow pop-ups to print")');
      await pg.context().close(); }

    // ---- 3. the booking page's QR
    console.log('-- Link Chat: the booking page\'s QR');
    { const pg = await open('/link/?demo&connections'); await pg.waitForSelector('#lkshell');
      await pg.waitForSelector('#mgucode'); await pg.fill('#mgucode', '123456'); await pg.click('#mgugo'); await pg.waitForSelector('#connPage');
      await pg.click('#cnt-page'); await pg.waitForSelector('#bpcard');
      if (!(await pg.$('#bpqrprint'))) { await pg.fill('#bpslug', 'sample-print-test'); await pg.waitForSelector('#bpslugmsg.ok'); await pg.check('#bpon'); }
      await pg.waitForSelector('#bpqr svg'); await pg.click('#bpqrprint'); await waitPrints(pg, 1);
      const p = (await printed(pg))[0];
      ok(/^Book online: /.test(p.title) && /<svg/.test(p.html) && /riyeser\.com\/book\//.test(p.text), 'Print gives the QR page: the business, the QR and the address');
      ok(await pg.evaluate(() => window.__opens) === 0, 'no new window');
      await pg.context().close(); }

    // ---- 4. Riyeser Bookings (web)
    console.log('-- Bookings: Print');
    { const pg = await open('/link/bookings/?demo#calendar?v=day'); await pg.waitForSelector('.calgrid');
      ok(await pg.isVisible('#bkprint'), 'Calendar → Day has Print');
      await pg.click('#bkprint'); await waitPrints(pg, 1);
      let p = (await printed(pg))[0];
      ok(/^Schedule · /.test(p.title) && /Team schedule/.test(p.text) && /John Tui/.test(p.text) && /Asha Raj/.test(p.text) && /\d+ bookings?/.test(p.text), 'the day: everyone\'s bookings, person by person');
      ok(/<table>/.test(p.html) && /\d\d:\d\d–\d\d:\d\d/.test(p.text) && /BK-00\d+/.test(p.text), 'each booking with its time, customer, service, status and reference');
      ok(!/<button|<a |<script|class="side"/.test(p.html) && /@page/.test(p.css), 'a page of its own with a print stylesheet; nothing of the app');
      await pg.keyboard.press('Control+p'); await waitPrints(pg, 2); ok(true, 'Ctrl + P on the day prints it');
      await pg.evaluate(() => { location.hash = 'calendar?v=agenda'; }); await pg.waitForSelector('#bkprint'); await pg.click('#bkprint'); await waitPrints(pg, 3);
      p = (await printed(pg))[2]; ok(/^Agenda from /.test(p.title) && /<th>Day and time<\/th>/.test(p.html), 'Agenda prints the list with the days');
      await pg.evaluate(() => { location.hash = 'calendar?v=week'; }); await pg.waitForSelector('.week');
      ok(!(await pg.$('#bkprint')), 'Week has no Print');
      await pg.evaluate(() => { location.hash = 'bookings?f=upcoming'; }); await pg.waitForSelector('#bkprint'); await pg.click('#bkprint'); await waitPrints(pg, 4);
      p = (await printed(pg))[3]; ok(/Bookings: Upcoming/.test(p.text) && /BK-00\d+/.test(p.text), 'Bookings → Upcoming prints its list');
      await pg.emulateMedia({ media: 'print' });
      ok(await pg.evaluate(() => getComputedStyle(document.querySelector('.side')).display === 'none' && getComputedStyle(document.querySelector('.top')).display === 'none'), 'the browser\'s own Print leaves out the menu and top bar');
      ok(await pg.evaluate(() => window.__opens) === 0, 'no new window');
      await pg.context().close(); }
  } catch (e) { fails++; console.log('FAIL', e.stack || e.message); }
  ok(!errs.length, `no script errors or browser pop-ups ${errs.join(' | ')}`);
  await b.close();
  console.log(fails ? `PRINT TEST: ${fails} FAILED` : 'PRINT TEST: ALL PASSED'); process.exit(fails ? 1 : 0);
})();
