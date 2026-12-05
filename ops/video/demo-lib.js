// Shared by record-pos.js and record-accounting.js: a 1280×800 recording with a caption box and a click ring drawn on
// top of the program, and one still per scene (<out-dir>/scenes/*.png) for checking. A scene that can't be shown is
// logged and skipped, so one changed screen doesn't stop the video.
// The programs run from the main branch in demo mode (Sample Trading Co, Sydney, AUD), for example:
//   echo '{"on": true}' > demo.json
//   RIYESER_DEMO_FILE=demo.json RIYESER_DB=data/company.db RIYESER_APP_EDITION=pos python -c "from riyeser import create_app; create_app().run(port=5002)"
// Record in the daytime: run the program and this script with the same TZ (Australia/Sydney during Sydney business
// hours, or any IANA zone where it's daytime now), so the till, the sales by hour and Today read like a working day.
// Run this script with LANG=en_AU.UTF-8 so date boxes show dd/mm/yyyy.
// Encode the recording as the Payroll workflow does (.github/workflows/payroll-video.yml): skip to start.txt, H.264 CRF 26,
// 25 fps, +faststart; the poster is a frame 2.5 s in, as webp.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const W = 1280, H = 800;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const OVERLAY = () => {
  if (document.getElementById('__cap')) return;
  const st = document.createElement('style');
  st.textContent = `#__cap{position:fixed;left:50%;bottom:34px;transform:translateX(-50%);max-width:680px;padding:14px 26px;border-radius:12px;
    background:rgba(17,24,39,.92);color:#fff;font:600 20px/1.35 Inter,"Segoe UI",Arial,sans-serif;text-align:center;z-index:2147483647;
    box-shadow:0 10px 30px rgba(0,0,0,.25);transition:opacity .35s;opacity:0;pointer-events:none}
    #__ring{position:fixed;width:26px;height:26px;margin:-13px 0 0 -13px;border:3px solid #e11d48;border-radius:50%;z-index:2147483647;
    pointer-events:none;transition:transform .15s;left:-50px;top:-50px}
    .flash.demo{display:none!important}`;
  document.head.appendChild(st);
  const c = document.createElement('div'); c.id = '__cap'; document.body.appendChild(c);
  const r = document.createElement('div'); r.id = '__ring'; document.body.appendChild(r);
  document.addEventListener('mousemove', (e) => { r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; }, true);
  document.addEventListener('mousedown', () => { r.style.transform = 'scale(.7)'; }, true);
  document.addEventListener('mouseup', () => { r.style.transform = ''; }, true);
};

async function recorder(outDir) {
  const OUT = path.resolve(outDir || 'video-out');
  fs.mkdirSync(path.join(OUT, 'scenes'), { recursive: true });
  const log = (s) => { console.log(s); fs.appendFileSync(path.join(OUT, 'log.txt'), s + '\n'); };
  const b = await chromium.launch({ args: ['--lang=en-AU'] });
  const ctx = await b.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: path.join(OUT, 'raw'), size: { width: W, height: H } }, locale: 'en-AU', timezoneId: process.env.TZ && process.env.TZ.includes('/') ? process.env.TZ : 'Australia/Sydney' });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => log('page error: ' + e.message)); pg.on('dialog', (d) => d.accept()); pg.setDefaultTimeout(8000);
  let caption = '';
  const overlay = async () => { await pg.evaluate(OVERLAY); };
  const cap = async (t) => { caption = t; await overlay(); await pg.evaluate((t) => { const c = document.getElementById('__cap'); c.textContent = t; c.style.opacity = t ? 1 : 0; }, t); };
  // After a page load the overlay is gone: draw it again with the same caption
  pg.on('load', () => { pg.evaluate(OVERLAY).then(() => caption && pg.evaluate((t) => { const c = document.getElementById('__cap'); c.style.transition = 'none'; c.textContent = t; c.style.opacity = 1; }, caption)).catch(() => {}); });
  const point = async (loc) => { const bx = await loc.boundingBox(); if (!bx) throw new Error('not on screen'); await pg.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2, { steps: 18 }); await wait(250); };
  const click = async (loc) => { await loc.scrollIntoViewIfNeeded(); await point(loc); await loc.click(); };
  const go = async (url) => { await pg.goto(url); await pg.waitForLoadState('networkidle').catch(() => {}); await overlay(); await wait(400); };
  let n = 0;
  const scene = async (name, fn) => {
    try { await fn(); log('ok   ' + name); } catch (e) { log('SKIP ' + name + ': ' + e.message.split('\n')[0]); }
    await pg.screenshot({ path: path.join(OUT, 'scenes', `${String(++n).padStart(2, '0')}-${name}.png`) }).catch(() => {});
  };
  const t0 = Date.now();
  const startHere = () => fs.writeFileSync(path.join(OUT, 'start.txt'), String(Math.max(0, (Date.now() - t0) / 1000 - 0.3)));
  const done = async () => { await cap(''); await wait(600); await pg.close(); await ctx.close(); await b.close(); };
  return { pg, log, cap, point, click, go, scene, wait, startHere, done, overlay };
}

module.exports = { recorder, wait };
