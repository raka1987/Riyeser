// Riyeser staging: turn a built site (website/public) into the staging copy, so nobody mistakes it for riyeser.com and
// search engines never list it. Run after the build, before website/check-release.mjs:
//   node ops/staging/mark-staging.mjs website/public staging.riyeser.com
// Every page: <meta name="robots" content="noindex, nofollow"> and a yellow bar "STAGING: a test copy of Riyeser".
// robots.txt: disallow everything; an empty sitemap; CNAME: the staging address. Refuses if config.js points at the live
// Supabase project (the live project ref is public: it's in riyeser.com/link/config.js).
import fs from 'node:fs';
import path from 'node:path';

const LIVE_REF = 'goaugynxeatzqzifpoes';
const [root, host] = process.argv.slice(2);
if (!root || !host || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) { console.error('usage: node mark-staging.mjs <built site folder> <staging host>'); process.exit(2); }
if (host === 'riyeser.com' || host === 'www.riyeser.com') { console.error('The staging copy can never use riyeser.com itself.'); process.exit(2); }

for (const f of ['link/config.js', 'team/config.js']) {
  const p = path.join(root, f);
  if (fs.existsSync(p) && fs.readFileSync(p, 'utf8').includes(LIVE_REF)) { console.error(`${f} points at the live Supabase project. Staging must use its own project.`); process.exit(1); }
}

const BAR = '<div role="note" style="position:sticky;top:0;z-index:2147483647;background:#ffd60a;color:#111;font:600 14px/1.4 system-ui,sans-serif;text-align:center;padding:6px 12px;border-bottom:1px solid #b8860b">STAGING: a test copy of Riyeser with made-up data. Nothing here is real, and no real money is taken.</div>';
let pages = 0;
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f); const st = fs.statSync(p);
    if (st.isDirectory()) { walk(p); continue; }
    if (!f.endsWith('.html')) continue;
    let h = fs.readFileSync(p, 'utf8');
    if (h.includes('<!--riyeser-staging-->')) continue;   // already marked
    h = h.replace(/<meta name="robots"[^>]*>/gi, '');
    h = /<head[^>]*>/i.test(h) ? h.replace(/<head([^>]*)>/i, '<head$1><meta name="robots" content="noindex, nofollow">') : '<meta name="robots" content="noindex, nofollow">' + h;
    h = /<body[^>]*>/i.test(h) ? h.replace(/<body([^>]*)>/i, `<body$1>${BAR}`) : /<\/head>/i.test(h) ? h.replace(/<\/head>/i, `</head>${BAR}`) : BAR + h;
    h = h.replace(/^(\s*<!doctype html>)?/i, (m) => (m || '') + '<!--riyeser-staging-->');   // after the doctype
    h = h.replace(/<title>/i, '<title>[STAGING] ');
    fs.writeFileSync(p, h); pages++;
  }
})(root);
fs.writeFileSync(path.join(root, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
fs.writeFileSync(path.join(root, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n');   // nothing to list
fs.writeFileSync(path.join(root, 'CNAME'), host + '\n');
console.log(`Staging: ${pages} pages marked (noindex, the STAGING bar), robots.txt disallows all, CNAME ${host}.`);
