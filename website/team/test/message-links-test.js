// Riyeser Link Chat: a link in a message stays one working link, even when it holds an invoice or quote number
// (https://…/pay?inv=INV-1047). Before the fix the INV-1047 chip was put inside the link's address, so the link went
// to a broken address and the message showed stray HTML. References and @names outside links are still marked.
// Run: build the site, serve website/public on 8090 (or LINK_BASE), then `node website/team/test/message-links-test.js`.
const { chromium } = require('playwright');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch(); const errs = [];
  const pg = await b.newPage({ viewport: { width: 1280, height: 860 } }); pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(`${BASE}/link/?demo`); await pg.waitForSelector('#lkshell');
  const url = 'https://pay.example.com/invoice?ref=INV-1047&q=Q-0042';
  await pg.fill('#txt', `Pay here ${url} for INV-1047, @Sam`); await pg.press('#txt', 'Enter'); await pg.waitForTimeout(300);
  const m = await pg.$eval('#msgs .msg:last-child', (el) => {
    const a = el.querySelector('a[href^="https://pay.example.com"]');
    return { href: a && a.getAttribute('href'), text: a && a.textContent, chipsInLink: a ? a.querySelectorAll('.chip').length : -1,
      chips: [...el.querySelectorAll('.chip.inv')].map((c) => c.textContent), at: [...el.querySelectorAll('.at')].map((c) => c.textContent),
      stray: /chip inv|<span/.test(el.textContent) };
  });
  check(m.href === url, `the link goes to the address as typed: ${m.href}`);
  check(m.text === url && m.chipsInLink === 0, `the link shows the address, no chip inside it: ${m.text}`);
  check(!m.stray, 'no stray HTML in the message');
  check(m.chips.length === 1 && m.chips[0] === 'INV-1047', `INV-1047 outside the link is still a chip: ${m.chips.join(', ')}`);
  check(m.at.length === 1 && m.at[0] === '@Sam', `@Sam is still marked: ${m.at.join(', ')}`);
  check(!errs.length, 'no page errors ' + errs.join('; '));
  await b.close();
  console.log(failed ? `\n${failed} failed` : '\nall passed'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
