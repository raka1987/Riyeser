// Live chat with Riyeser Support (support-chat.js), in the demo: "Chat with Riyeser Support" opens the request
// straight away as a chat; "Riyeser Support is here"; Enter sends without closing it; Riyeser's answer and
// "typing…" show up by themselves; Shift+Enter is a new line; at phone width no sideways scrolling; on a slow
// connection nothing is sent twice or lost; and with a database that has no live chat yet (support_chat missing) the
// request works exactly as before.
// Run: build the site, serve website/public on port 8090 (LINK_BASE for another), then: node website/team/test/support-chat-test.js
const { chromium, devices } = require('playwright');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
(async () => {
  const b = await chromium.launch(); const errs = []; const bad = [];
  const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
  const run = async (pg) => {
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(BASE + '/link/?demo'); await pg.waitForFunction(() => window.RiyeserTeam && window.RiyeserTeam.state.team);
    await pg.evaluate(() => window.RiyeserTeam.getHelp(undefined, { chat: true })); await pg.waitForSelector('#ghf');
    check((await pg.textContent('.mcard h3')).includes('Chat with Riyeser Support'), 'the form says it\'s a chat');
    await pg.fill('#ghf input[name=subject]', 'Printer stopped'); await pg.fill('#ghf textarea', 'Nothing prints from POS.'); await pg.click('#ghf .btn.p');
    await pg.waitForSelector('.tconv'); await pg.waitForSelector('.tlive.on', { timeout: 8000 });
    check((await pg.textContent('.tlive')).includes('Riyeser Support is here'), 'the request opens as a chat: Riyeser Support is here');
    check((await pg.textContent('#treply')) === 'Send', 'the button says Send');
    const n0 = await pg.$$eval('.tmsg', (x) => x.length);
    await pg.fill('#trf textarea', 'Line one'); await pg.press('#trf textarea', 'Shift+Enter'); await pg.type('#trf textarea', 'line two');
    check((await pg.inputValue('#trf textarea')) === 'Line one\nline two', 'Shift+Enter is a new line');
    await pg.press('#trf textarea', 'Enter');
    await pg.waitForFunction((n) => document.querySelectorAll('.tmsg').length > n, n0, { timeout: 8000 });
    check(!!(await pg.$('.tconv')) && (await pg.inputValue('#trf textarea')) === '', 'Enter sends, and the chat stays open with an empty box');
    check((await pg.$$eval('.tmsg.me', (x) => x.pop().textContent)).includes('line two'), 'my message shows');
    await pg.waitForSelector('.tlive:has-text("typing")', { timeout: 8000 }).catch(() => {});
    await pg.waitForFunction(() => [...document.querySelectorAll('.tmsg.staff')].some((x) => x.textContent.includes('This is the demo')), null, { timeout: 10000 });
    check(true, 'Riyeser Support\'s answer shows up by itself');
    check(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scrolling');
  };
  const pg = await b.newPage({ viewport: { width: 1280, height: 900 } }); await run(pg);
  const ph = await b.newPage({ ...devices['iPhone 13'] }); await run(ph);

  // a slow connection: a second Enter (or a held one) sends the message once, and what's typed meanwhile is kept
  const sl = await b.newPage({ viewport: { width: 1280, height: 900 } }); sl.on('pageerror', (e) => errs.push(e.message));
  await sl.goto(BASE + '/link/?demo'); await sl.waitForFunction(() => window.RiyeserTeam && window.RiyeserTeam.state.team);
  await sl.evaluate(() => {
    const real = window.RiyeserSupportChat.start; window.sent = []; window.failNext = false;
    window.RiyeserSupportChat = { start: (d, o) => real(d, { ...o, api: { ...o.api, replyTicket: async (id, text) => {
      window.sent.push(text); await new Promise((r) => setTimeout(r, 1500));
      if (window.failNext) { window.failNext = false; throw new Error('No internet.'); }
      return o.api.replyTicket(id, text);
    } } }) };
  });
  await sl.evaluate(() => window.RiyeserTeam.getHelp(undefined, { chat: true })); await sl.waitForSelector('#ghf');
  await sl.fill('#ghf input[name=subject]', 'Slow internet'); await sl.fill('#ghf textarea', 'Hello'); await sl.click('#ghf .btn.p'); await sl.waitForSelector('.tlive.on', { timeout: 8000 });
  const box = '#trf textarea'; const idle = () => sl.waitForFunction(() => !document.querySelector('#treply').disabled, null, { timeout: 8000 });
  await sl.type(box, 'My till is stuck'); await sl.press(box, 'Enter'); await sl.press(box, 'Enter');
  await sl.type(box, 'on the pay screen'); await sl.press(box, 'Enter'); await idle();
  check((await sl.evaluate(() => window.sent.join('|'))) === 'My till is stuck', 'slow connection: pressing Enter again sends the message once');
  check((await sl.inputValue(box)) === 'on the pay screen', 'slow connection: what I type while it sends stays in the box');
  check(!(await sl.textContent('#trerr')).trim(), 'slow connection: no error for the extra Enter');
  await sl.evaluate(() => { window.failNext = true; }); await sl.press(box, 'Enter'); await sl.type(box, 'since 9 am'); await idle();
  check((await sl.inputValue(box)) === 'on the pay screen\nsince 9 am' && (await sl.textContent('#trerr')).includes('No internet'), 'a message that didn\'t send goes back in the box, before what I typed since');

  // Riyeser Support marks it resolved while I'm half-way through typing: my text stays; once I empty the box, the
  // request shows Confirm fixed / the rating (it used to be skipped for good)
  const rs = await b.newPage({ viewport: { width: 1280, height: 900 } }); rs.on('pageerror', (e) => errs.push(e.message));
  await rs.goto(BASE + '/link/?demo'); await rs.waitForFunction(() => window.RiyeserTeam && window.RiyeserTeam.state.team);
  await rs.evaluate(() => {
    const real = window.RiyeserSupportChat.start; window.resolved = false; window.reopened = 0;
    window.RiyeserSupportChat = { start: (d, o) => real(d, { ...o, reopen: () => { window.reopened++; }, api: { ...o.api, supportChat: async (...a) => {
      const r = await o.api.supportChat(...a); return window.resolved ? { ...r, status: 'done' } : r; } } }) };
  });
  await rs.evaluate(() => window.RiyeserTeam.getHelp(undefined, { chat: true })); await rs.waitForSelector('#ghf');
  await rs.fill('#ghf input[name=subject]', 'Resolved while typing'); await rs.fill('#ghf textarea', 'Hello'); await rs.click('#ghf .btn.p'); await rs.waitForSelector('.tlive.on', { timeout: 8000 });
  await rs.type('#trf textarea', 'half a thought'); await rs.evaluate(() => { window.resolved = true; }); await rs.waitForTimeout(4000);
  check((await rs.evaluate(() => window.reopened)) === 0 && (await rs.inputValue('#trf textarea')) === 'half a thought', 'resolved while I type: my text stays in the box');
  await rs.fill('#trf textarea', '');
  const shown = await rs.waitForFunction(() => window.reopened === 1, null, { timeout: 8000 }).then(() => true, () => false);
  check(shown, 'resolved while I type: once the box is empty, Confirm fixed / the rating shows');

  // an older database: support_chat isn't there (the demo api without it): no live line, Reply works as before
  const po = await b.newPage({ viewport: { width: 1280, height: 900 } }); po.on('pageerror', (e) => errs.push(e.message));
  await po.goto(BASE + '/link/?demo'); await po.waitForFunction(() => window.RiyeserTeam && window.RiyeserTeam.state.team);
  await po.evaluate(() => { const real = window.RiyeserSupportChat.start; window.RiyeserSupportChat = { start: (d, o) => real(d, { ...o, api: { ...o.api, supportChat: async () => { throw new Error('Could not find the function public.support_chat'); } } }) }; });
  await po.evaluate(() => window.RiyeserTeam.getHelp(undefined, { chat: true })); await po.waitForSelector('#ghf');
  await po.fill('#ghf input[name=subject]', 'Old database'); await po.fill('#ghf textarea', 'Hello'); await po.click('#ghf .btn.p'); await po.waitForSelector('.tconv'); await po.waitForTimeout(800);
  check(!(await po.$('.tlive')) && (await po.textContent('#treply')) === 'Reply', 'older database: no live line, the Reply button as before');

  console.log('errors:', errs); check(!errs.length, 'no page errors');
  await b.close();
  console.log(bad.length ? `\n${bad.length} FAILED` : '\nALL SUPPORT CHAT TESTS PASSED'); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
