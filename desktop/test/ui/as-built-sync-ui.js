#!/usr/bin/env node
// As Built for Windows: a desktop app whose sync is turned on and off (owner, 7 Dec 2026). The real As Built page
// (website/services, built in with ASBUILT_WEB=1) runs in Chromium with the online account answered by a pretend
// server, and the scripts the Windows app runs (desktop/src/services-main.js: SYNC_STATE, COPY_TO_PC, FETCH_FILES) and
// its start page (desktop/src/renderer/services-start.html) are run exactly as written. It checks that:
//   a new PC opens the app on this PC, with no "how do you want to work?" choice; an old "online" choice with nobody
//   signed in comes back to this PC instead of a sign-in page;
//   turning sync on sends the PC's projects and photos up, and the account's come down;
//   turning sync off keeps everything from the account on this PC (records and photos), newer copies winning;
//   turning sync on again sends only what changed on this PC while it was off, and nothing is lost either way.
// Not part of `npm test` (it needs Playwright's Chromium and a build): run it by hand:
//   ASBUILT_WEB=1 node website/build-combined.mjs && node desktop/test/ui/as-built-sync-ui.js
const path = require('path'); const fs = require('fs'); const http = require('http');
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const ROOT = path.join(__dirname, '..', '..', '..');
const PUB = path.join(ROOT, 'website', 'public');
const MAIN = fs.readFileSync(path.join(ROOT, 'desktop', 'src', 'services-main.js'), 'utf8');
const START = fs.readFileSync(path.join(ROOT, 'desktop', 'src', 'renderer', 'services-start.html'), 'utf8');
const script = (name) => { const m = MAIN.match(new RegExp(`const ${name} = \`([\\s\\S]*?)\`;`)); if (!m) throw new Error(`${name} not found in services-main.js`); return m[1]; };
const SYNC_STATE = script('SYNC_STATE'), COPY_TO_PC = script('COPY_TO_PC'), FETCH_FILES = script('FETCH_FILES');
if (!fs.existsSync(path.join(PUB, 'app', 'index.html'))) { console.log('Build first: ASBUILT_WEB=1 node website/build-combined.mjs'); process.exit(2); }

let failed = 0; const check = (ok, what) => { console.log(ok ? '  ok  ' : '  FAIL', what); if (!ok) failed++; };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/app/start.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(START); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(PUB, p);
  if (!f.startsWith(PUB) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

// The pretend As Built account (Supabase): records, photos and one profile.
const account = { records: new Map(), files: new Map(), posts: [] };
const ME = { id: '11111111-1111-4111-8111-111111111111', email: 'sam@example.com', full_name: 'Sam', role: 'admin', active: true };
async function fakeSupabase(route) {
  const req = route.request(); const u = new URL(req.url()); const m = req.method();
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (u.pathname.startsWith('/rest/v1/profiles')) return json([ME]);
  if (u.pathname === '/rest/v1/records' && m === 'POST') {
    const rows = JSON.parse(req.postData() || '[]'); account.posts.push(...rows);
    for (const r of rows) account.records.set(r.id, { ...r, updated_at: new Date().toISOString(), updated_by: ME.id });
    return route.fulfill({ status: 201, body: '' });
  }
  if (u.pathname === '/rest/v1/records') {
    const idIn = u.searchParams.get('id'); const since = u.searchParams.get('updated_at');
    if (idIn) { const ids = idIn.replace(/^in\.\(|\)$/g, '').split(','); return json(ids.map((i) => account.records.get(i)).filter(Boolean)); }
    if (since) { const t = since.replace(/^gt\./, ''); return json([...account.records.values()].filter((r) => r.updated_at > t).sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1))); }
    return json([]);
  }
  if (u.pathname.startsWith('/storage/v1/object/authenticated/files/')) {
    const key = u.pathname.slice('/storage/v1/object/authenticated/files/'.length); const b = account.files.get(key);
    return b ? route.fulfill({ status: 200, contentType: 'image/png', body: b }) : route.fulfill({ status: 404, body: '' });
  }
  if (u.pathname.startsWith('/storage/v1/object/files/') && m === 'POST') { account.files.set(u.pathname.slice('/storage/v1/object/files/'.length), req.postDataBuffer() || Buffer.alloc(0)); return json({ Key: 'ok' }); }
  return json({});
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/supabase\.co\//, fakeSupabase);
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: '' }));
  const ready = () => page.waitForFunction(() => window.Data && Data.state && document.readyState === 'complete', null, { timeout: 20000 }).then(() => page.waitForTimeout(400));
  const projects = () => page.evaluate(() => Data.list('project').map((r) => r.data.name).sort());
  const mode = () => page.evaluate(() => localStorage.getItem('riyeser.mode'));

  // 1. A new PC: straight into the app on this PC.
  await page.goto(`${BASE}/app/start.html`); await ready();
  check((await mode()) === 'local' && (await page.evaluate(() => Data.local)), 'a new PC opens As Built on this PC (no choice screen)');
  check(new URL(page.url()).pathname === '/app/', 'the start page goes straight to the app');
  check(!/How do you want to work/.test(START), 'the start page has no "How do you want to work?" choice');

  // Work on this PC: a project, an item and a photo.
  const ids = await page.evaluate(async () => {
    const pid = Data.uuid(), iid = Data.uuid(); const photo = Data.pathFor(pid, 'png');
    await Data.addFile(photo, new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], { type: 'image/png' }));
    await Data.put('project', pid, pid, { name: 'PC job' });
    await Data.put('item', pid, iid, { name: 'Data outlet', photos: [{ path: photo }] });
    return { pid, iid, photo };
  });
  check(JSON.stringify(await projects()) === '["PC job"]', 'a project made on this PC is there');
  let st = await page.evaluate(SYNC_STATE);
  check(st && st.mode === 'local' && !st.signedIn, 'the Sync menu reads "sync is off"');

  // 2. Turn on sync (as the Sync menu does), then sign in (the sign-in page stores the session).
  await page.evaluate(() => { localStorage.setItem('riyeser.mode', 'online'); localStorage.setItem('riyeser.importLocal', '1');
    localStorage.setItem('riyeser.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4e9, user: { id: '11111111-1111-4111-8111-111111111111', email: 'sam@example.com' } })); });
  // the account already has a project from a phone
  account.records.set('22222222-2222-4222-8222-222222222222', { id: '22222222-2222-4222-8222-222222222222', project_id: '22222222-2222-4222-8222-222222222222', kind: 'project', data: { name: 'Phone job' }, deleted: false, client_ts: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:01.000Z', updated_by: ME.id });
  await page.goto(`${BASE}/app/`); await ready();
  await page.evaluate(() => Data.sync(true)); await page.waitForTimeout(300);
  check(account.records.has(ids.pid) && account.records.get(ids.pid).data.name === 'PC job', 'sync on: the PC\'s project went up to the account');
  check(account.records.has(ids.iid), 'sync on: the PC\'s item went up too');
  check(account.files.has(ids.photo), 'sync on: the PC\'s photo was uploaded');
  check(JSON.stringify(await projects()) === '["PC job","Phone job"]', 'sync on: the account\'s project came down to the PC');
  check(!(await page.evaluate(() => localStorage.getItem('riyeser.importLocal'))), 'the one-time import is done');
  st = await page.evaluate(SYNC_STATE);
  check(st.mode === 'online' && st.signedIn && st.waiting === 0, 'the Sync menu reads "sync is on, up to date"');

  // Work with sync on: rename the PC job; the phone adds a photo to its project.
  await page.evaluate((pid) => Data.put('project', pid, pid, { name: 'PC job (synced edit)' }), ids.pid);
  account.files.set('22222222-2222-4222-8222-222222222222/phone.png', Buffer.from([137, 80, 78, 71, 9, 9]));
  account.records.set('33333333-3333-4333-8333-333333333333', { id: '33333333-3333-4333-8333-333333333333', project_id: '22222222-2222-4222-8222-222222222222', kind: 'item', data: { name: 'Fire panel', photos: [{ path: '22222222-2222-4222-8222-222222222222/phone.png' }] }, deleted: false, client_ts: '2026-12-02T00:00:00.000Z', updated_at: new Date(Date.now() + 1000).toISOString(), updated_by: ME.id });
  await page.evaluate(() => Data.sync(true)); await page.waitForTimeout(300);

  // 3. Turn off sync (as the Sync menu does): bring the photos down, copy to this PC, switch, reload.
  const fetched = await page.evaluate(FETCH_FILES);
  check(fetched && !fetched.skipped && fetched.missing === 0, `sync off: every photo and drawing was brought down first (${fetched && fetched.files} files)`);
  const copied = await page.evaluate(COPY_TO_PC);
  check(copied && copied.records >= 4, `sync off: the account's projects were copied to this PC (${copied && copied.records} records, ${copied && copied.files} files)`);
  await page.evaluate(() => { localStorage.setItem('riyeser.mode', 'local'); localStorage.removeItem('riyeser.importLocal'); });
  await page.goto(`${BASE}/app/`); await ready();
  check(await page.evaluate(() => Data.local), 'sync off: the app works on this PC');
  check(JSON.stringify(await projects()) === '["PC job (synced edit)","Phone job"]', 'sync off: nothing disappeared, and the newer name won');
  const phonePhoto = await page.evaluate(() => Data.fileUrl('22222222-2222-4222-8222-222222222222/phone.png'));
  check(!!phonePhoto, 'sync off: the phone\'s photo is on this PC (no internet needed)');
  const posts = account.posts.length;

  // Work with sync off: rename again, add a project.
  const newPid = await page.evaluate(async (pid) => { await Data.put('project', pid, pid, { name: 'PC job (offline edit)' }); const n = Data.uuid(); await Data.put('project', n, n, { name: 'New PC job' }); return n; }, ids.pid);

  // 4. Turn sync on again (already signed in): only what changed on this PC goes up.
  await page.evaluate(() => { localStorage.setItem('riyeser.mode', 'online'); localStorage.setItem('riyeser.importLocal', '1'); });
  await page.goto(`${BASE}/app/`); await ready();
  await page.evaluate(() => Data.sync(true)); await page.waitForTimeout(300);
  const sent = account.posts.slice(posts).map((r) => r.id);
  check(sent.includes(ids.pid) && sent.includes(newPid), 'sync on again: the edits made while sync was off went up');
  check(!sent.includes('22222222-2222-4222-8222-222222222222') && !sent.includes('33333333-3333-4333-8333-333333333333'), 'sync on again: unchanged projects weren\'t sent back');
  check(account.records.get(ids.pid).data.name === 'PC job (offline edit)', 'sync on again: the account has the PC\'s newer name');
  check(JSON.stringify(await projects()) === '["New PC job","PC job (offline edit)","Phone job"]', 'sync on again: every project is there');

  // 5. "Online" chosen but nobody signed in (e.g. sync turned on, then the window closed at the sign-in page).
  await page.evaluate(() => { localStorage.setItem('riyeser.mode', 'online'); localStorage.removeItem('riyeser.session'); });
  await page.goto(`${BASE}/app/start.html`); await ready();
  check((await mode()) === 'local', 'not signed in: As Built opens on this PC, not on a sign-in page');
  check(JSON.stringify(await projects()) === '["New PC job","PC job (offline edit)","Phone job"]', 'not signed in: the PC\'s projects are all there');

  // The menu itself: Print with Ctrl+P, a visible menu bar, no "online version" items.
  check(/label: 'Print…', accelerator: 'CmdOrCtrl\+P'/.test(MAIN), 'menu: Print… with Ctrl+P');
  check(!/autoHideMenuBar:\s*true/.test(MAIN), 'menu: the menu bar is always visible');
  check(!/Use my online account|How I work/.test(MAIN), 'menu: no "Use my online account" or "How I work…"');
  check(/label: 'Sync', submenu/.test(MAIN) && /Turn on sync…/.test(MAIN) && /Turn off sync…/.test(MAIN), 'menu: Sync ▸ Turn on sync / Turn off sync');
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);

  await browser.close(); server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nALL AS BUILT SYNC CHECKS PASSED');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
