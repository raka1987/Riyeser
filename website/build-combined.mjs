// Builds ONE site for riyeser.com:
//   /        the Riyeser software website (website/build.mjs) - what people see when they open riyeser.com
//   /account/   the Riyeser account: log in and the customer portal (website/team); /link/ and /team/ forward to it
//   /hq/     Riyeser HQ, the staff back office;  /invoices/  Riyeser Invoices online
//   /team/   the same app again at its old address, so older desktop apps, invite links and sign-up emails keep working
//   node website/build-combined.mjs        -> website/public
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { minifyDir } from './minify.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT = join(ROOT, 'public');
const SITE = (process.env.SITE_URL || 'https://riyeser.com').replace(/\/$/, '');

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// 1. The software website at the top of the domain.
execFileSync(process.execPath, [join(ROOT, 'build.mjs')], {
  stdio: 'inherit',
  env: { ...process.env, OUT_DIR: OUT, SITE_BASE: '/', SITE_URL: SITE },
});
const websiteFiles = [];
(function walk(dir) { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else websiteFiles.push(relative(OUT, p)); } })(OUT);

// Riyeser HQ (staff back office) at /hq/: not linked from the site, not indexed, staff sign-in only.
cpSync(join(ROOT, 'hq'), join(OUT, 'hq'), { recursive: true, filter: (src) => !basename(src).startsWith('test-') });
// Riyeser Invoices online (web and phone app) at /invoices/: built in riyeser-invoices/ (npm run build -- --cloud).
cpSync(join(ROOT, 'invoices'), join(OUT, 'invoices'), { recursive: true, filter: (src) => !src.endsWith('README.md') });
// 3. The Riyeser account (log in and the customer portal) at /account/ (owner, 9 Dec 2026: "change to /account"). Full
// copies stay at its old addresses /link/ and /team/ (invite links, emails and bookmarks point there; Riyeser online's
// email links come back to /link/), and each forwards straight to /account/ with its query and #part, so the log-in
// tokens in an email link arrive. Its database setup (team-chat.sql) stays in the repository only.
for (const dir of ['account', 'link', 'team']) {
  cpSync(join(ROOT, 'team'), join(OUT, dir), { recursive: true, filter: (src) => !src.endsWith('.sql') && !/[\/]team[\/]test([\/]|$)/.test(src) });
}
for (const dir of ['link', 'team']) {
  const f = join(OUT, dir, 'index.html');
  writeFileSync(f, readFileSync(f, 'utf8').replace(/<head>/i, `<head>\n<script>location.replace('/account/'+location.search+location.hash)</script>`)
    .replace('</title>', `</title>\n<link rel="canonical" href="${SITE}/account/">`));
}
// A log-in and an app, not a page for search results: keep every copy out of search engines.
for (const dir of ['account', 'link', 'team']) {
  const f = join(OUT, dir, 'index.html');
  const html = readFileSync(f, 'utf8');
  if (!/name="robots"/.test(html)) writeFileSync(f, html.replace('</title>', '</title>\n<meta name="robots" content="noindex">'));
}
// Cloudflare keeps files for hours, so give the Link and HQ scripts and styles a version stamp that changes with them.
{
  const { createHash } = await import('node:crypto');
  const stamp = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8);
  for (const page of ['account/index.html', 'link/index.html', 'team/index.html', 'hq/index.html']) {
    const f = join(OUT, page); const dir = dirname(f);
    writeFileSync(f, readFileSync(f, 'utf8').replace(/(src|href)="([^":?#]+\.(?:js|css))"/g, (m, attr, url) => `${attr}="${url}?v=${stamp(url.startsWith('/') ? join(OUT, url) : join(dir, url))}"`));
  }
}

// An old offline copy of the As Built web app (removed) is cleared on the next visit, so riyeser.com shows the website.
writeFileSync(join(OUT, 'sw.js'), "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())await caches.delete(k);await self.registration.unregister();for(const c of await self.clients.matchAll({type:'window'}))c.navigate(c.url)})()));\n");

// 3. Links to the old /software/ address go to the same page at the top.
for (const f of websiteFiles.filter((f) => f.endsWith('.html') && f !== '404.html')) {
  const to = '/' + f.replace(/(^|\/)index\.html$/, '$1');
  mkdirSync(dirname(join(OUT, 'software', f)), { recursive: true });
  writeFileSync(join(OUT, 'software', f), `<!doctype html><meta charset="utf-8"><title>Moved — Riyeser</title><meta http-equiv="refresh" content="0; url=${to}"><link rel="canonical" href="${SITE}${to}"><script>location.replace(${JSON.stringify(to)}+location.search+location.hash)</script><p>Moved to <a href="${to}">${to}</a>.</p>`);
}

// Minify the parts added here (Riyeser HQ, Riyeser Link at /link/ and /team/): strip comments, minify the served scripts and styles. The software website (build.mjs above) was
// already minified with its CSP applied, so skip those files - re-minifying could change a byte and break a hash.
await minifyDir(OUT, new Set(websiteFiles.map((f) => join(OUT, f))));

// 4. User manuals as PDFs: print each manuals/<id>.html with a Chrome or Edge browser (GitHub's publish runner has
// Chrome). With no browser here, the manuals stay as printable pages (they have a Print button) and no PDF link is shown.
{
  const { existsSync } = await import('node:fs');
  const { pathToFileURL } = await import('node:url');
  const browsers = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  const browser = browsers.find((b) => existsSync(b));
  const dir = join(OUT, 'manuals');
  const pages = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.html') && readFileSync(join(dir, f), 'utf8').includes('id="pdfslot"')) : [];   // only real manuals (old addresses are forwarding pages)
  let made = 0;
  for (const f of pages) {
    const id = f.replace(/\.html$/, ''); const pdf = join(dir, `riyeser-${id}-manual.pdf`);
    if (browser) {
      try {
        execFileSync(browser, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-pdf-header-footer', '--virtual-time-budget=4000',
          `--print-to-pdf=${pdf}`, pathToFileURL(join(dir, f)).href], { stdio: 'ignore', timeout: 120000 });
      } catch (e) { console.warn(`Manual PDF for ${id} not made: ${e.message.split('\n')[0]}`); }
    }
    if (existsSync(pdf) && statSync(pdf).size > 2000) {
      const html = readFileSync(join(dir, f), 'utf8');
      writeFileSync(join(dir, f), html.replace('<span id="pdfslot"></span>', `<a href="riyeser-${id}-manual.pdf" download>Download PDF</a>`));
      made++;
    }
  }
  console.log(browser ? `User manuals: ${made} of ${pages.length} PDFs made` : `User manuals: ${pages.length} printable pages (no Chrome or Edge here, so no PDFs)`);
}

console.log('Combined site ready in', OUT);
