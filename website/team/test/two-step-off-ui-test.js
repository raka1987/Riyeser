// Two-step sign-in off for customers (owner, 7 Dec 2026; team-chat.sql two_step_required() = false), on riyeser.com/link
// (Playwright, the demo with the switch off): Management opens without a code, there's no "turn on two-step" nag, and
// the switch on (the demo's normal state) still asks for the code. 1366x768 and 390 wide: no sideways scroll.
// Build the site (node website/build-combined.mjs), serve website/public on port 8090, then: node two-step-off-ui-test.js
const { chromium } = require('playwright');
const BASE = process.env.LINK_BASE || 'http://127.0.0.1:8090';
let fails = 0; const ok = (cond, what) => { if (!cond) { fails++; console.log('  FAIL', what); } else console.log('  ok', what); };

(async () => {
  const b = await chromium.launch(); const errs = [];
  const demo = async (w, h, off) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h } }); const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errs.push(`${w}: ${e.message}`)); pg.on('dialog', (d) => d.accept());
    if (off) await ctx.addInitScript(() => { window.__RIYESER_TWO_STEP_OFF = true; });
    await pg.goto(BASE + '/link/?demo'); await pg.waitForSelector('#lkshell'); return pg;
  };
  const nav = (pg, k) => pg.evaluate((x) => window.RiyeserTeam.setNav(x), k);
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    console.log(`-- switch off, ${w} wide`);
    let pg = await demo(w, h, true);
    ok(!(await pg.isVisible('#hmfa')) && !(await pg.isVisible('#mfanag')), 'no "turn on two-step" nag');
    await nav(pg, 'manage'); await pg.waitForTimeout(600);
    ok(!(await pg.isVisible('#mgcode')) && !(await pg.isVisible('#mglocked')), 'Management opens without asking for a code');
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
    await pg.context().close();
    console.log(`-- switch on (as before), ${w} wide`);
    pg = await demo(w, h, false);
    await nav(pg, 'manage'); await pg.waitForSelector('#mgcode', { timeout: 5000 }).catch(() => {});
    ok(await pg.isVisible('#mgcode'), 'Management still asks for a code when two-step is on');
    await pg.context().close();
  }
  ok(!errs.length, `no page errors ${JSON.stringify(errs)}`);
  await b.close();
  if (fails) { console.log(`${fails} FAILED`); process.exit(1); }
  console.log('ALL TWO-STEP OFF UI CHECKS PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
