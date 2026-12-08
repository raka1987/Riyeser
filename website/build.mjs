// Builds the Riyeser website into website/public (plain HTML, no server needed - GitHub Pages or any host).
//   node website/build.mjs
//
// A BLANK SHELL (owner, 9 Dec 2026): "remove all programs from the site so we can rebuild it". Every program page,
// products, pricing, downloads, the Help Centre and manuals, the Free Tools, industries, guides and developer pages
// are gone; their old addresses (old-addresses.json) forward to the home page so bookmarks and search results land
// somewhere. The previous full build is in git history (website/build.mjs before this change).
//
// Kept, because customers and the apps use them behind the scenes:
//   /book/ and 404.html   businesses' online booking pages (riyeser.com/book/<address>)
//   /widget/book.js       the booking widget other websites load
//   /status/              the public service status page
//   /sign/                the signing page for documents sent from PDF Plus
//   versions.json         program versions in the newest release
//   assets/catalogue.json the product list HQ reads (empty for now)
//   /link/, /team/, /hq/  added by build-combined.mjs, unchanged
import { mkdirSync, writeFileSync, cpSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { minifyDir, minifyHtml } from './minify.mjs';
import { CHECKED, FACTS } from './content/features.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.OUT_DIR || join(ROOT, 'public');
const SITE = process.env.SITE_URL || 'https://riyeser.com';
const BASE = process.env.SITE_BASE || '/';
const EMAIL = 'info@riyeser.com';
const SUBFOLDER = BASE !== '/';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
mkdirSync(OUT, { recursive: true });

const iconLinks = (up) => `<link rel="icon" href="${up}assets/favicon.ico" sizes="16x16 32x32 48x48"><link rel="icon" href="${up}assets/favicon.svg" type="image/svg+xml">`
  + [48, 96, 144, 192].map((n) => `<link rel="icon" href="${up}assets/favicon-${n}.png" type="image/png" sizes="${n}x${n}">`).join('')
  + `<link rel="apple-touch-icon" href="${up}assets/apple-touch-icon.png">`;

const TRAFFIC = (() => { const c = readFileSync(join(ROOT, 'team', 'config.js'), 'utf8'); const v = (k) => (new RegExp(k + ':\\s*"([^"]+)"').exec(c) || [])[1];
  const url = v('supabaseUrl'); const key = v('supabaseKey'); if (!url || !key) return '';
  return String.raw`<script>(function(){try{var n=navigator,L=location,h=L.hostname,u=n.userAgent;if(!/(^|\.)riyeser\.com$/.test(h)||(n.doNotTrack||self.doNotTrack)=='1'||n.globalPrivacyControl||n.webdriver||/bot|crawl|spider|slurp|headless|lighthouse|preview|facebook/i.test(u))return;
var s,S,R=function(){return Math.random().toString(36).slice(2,12)};try{S=sessionStorage;s=S.getItem('rv');if(!s){s=R()+R();S.setItem('rv',s)}}catch(e){s=R()+R()}
var q=new URLSearchParams(L.search),G=function(k){return q.get('utm_'+k)},r='',w=screen.width,z='',Z={Fiji:'Fiji',Auckland:'New Zealand',Apia:'Samoa',Tongatapu:'Tonga',Efate:'Vanuatu',Guadalcanal:'Solomon Islands',Port_Moresby:'Papua New Guinea'};
try{r=new URL(document.referrer).hostname}catch(e){}try{z=Intl.DateTimeFormat().resolvedOptions().timeZone||''}catch(e){}var a=z.split('/');
fetch('${url}/rest/v1/rpc/track_visit',{method:'POST',keepalive:true,headers:{apikey:'${key}','Content-Type':'application/json'},body:JSON.stringify({s:s,p:L.pathname,r:r==h?'':r,us:G('source'),um:G('medium'),uc:G('campaign'),d:w<640?'phone':w<1025?'tablet':'desktop',
b:/Edg\//.test(u)?'Edge':/SamsungBrowser/.test(u)?'Samsung':/Firefox|FxiOS/.test(u)?'Firefox':/Chrome|CriOS/.test(u)?'Chrome':/Safari/.test(u)?'Safari':'Other',l:n.language,
g:a[0]=='Australia'?a[0]:a[0]=='Pacific'?Z[a[1]]||'Pacific':/^(Asia|Europe|Africa)$/.test(a[0])?a[0]:a[0]=='America'?'Americas':'Other'})}).catch(function(){});
var E=function(k,pr){fetch('${url}/rest/v1/rpc/track_event',{method:'POST',keepalive:true,headers:{apikey:'${key}','Content-Type':'application/json'},body:JSON.stringify({s:s,k:k,pr:pr||null,p:L.pathname})}).catch(function(){})};
document.addEventListener('click',function(ev){try{var t=ev.target.closest&&ev.target.closest('a[href]');if(!t)return;var x=new URL(t.href,L.href),m,ad=x.searchParams.get('add');
if(m=/\/download\/([a-z0-9-]+)\.html$/.exec(x.pathname)||/\/functions\/v1\/download\/([a-z0-9-]+)/.exec(x.pathname))E('download_click',m[1]);
else if(/\/link\/$/.test(x.pathname)&&x.searchParams.has('buy'))E('buy_click',(ad||'').split(',')[0]);
else if(/\/link\/$/.test(x.pathname)&&x.searchParams.has('signup'))E('trial_click',(ad||'').split(',')[0]);
else if(/\/link\/$/.test(x.pathname)&&x.searchParams.has('contact')||x.protocol=='mailto:')E('contact_click')}catch(e){}},true)}catch(e){}})()</script>`; })();

// GitHub's API (the download buttons find the newest installer). Nothing else may load or run. (frame-ancestors and
// the other headers can't be set from a <meta>: they belong in Cloudflare, see F16.)
// Website traffic (track_visit) goes to Riyeser's own Supabase project: its address comes from team/config.js.
const SUPABASE_ORIGIN = (() => { try { const m = /supabaseUrl:\s*"([^"]+)"/.exec(readFileSync(join(ROOT, 'team', 'config.js'), 'utf8')); return m ? new URL(m[1]).origin : ''; } catch { return ''; } })();
function withCsp(html) {
  const hashes = [...new Set([...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`))];
  const csp = ["default-src 'self'", `script-src 'self' https://static.cloudflareinsights.com ${hashes.join(' ')}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self' data:",
    `connect-src 'self' https://api.github.com https://cloudflareinsights.com${SUPABASE_ORIGIN ? ' ' + SUPABASE_ORIGIN : ''}`, "frame-src 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join('; ');
  return html.replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">`);
}

const API_BASE = `${SUPABASE_ORIGIN || 'https://goaugynxeatzqzifpoes.supabase.co'}/functions/v1/api`;
// The booking widget (riyeser.com/widget/book.js): websites load it from here; it calls the API above.
mkdirSync(join(OUT, 'widget'), { recursive: true });
writeFileSync(join(OUT, 'widget', 'book.js'), readFileSync(join(ROOT, 'widget', 'book.js'), 'utf8').replace("'__RIYESER_API__'", JSON.stringify(API_BASE)));

// ---------- the hosted booking page: riyeser.com/book/<address> (website/book) ----------
// riyeser.com is static (GitHub Pages behind Cloudflare), so there's no page per business: /book/index.html reads
// the address from the URL. A clean riyeser.com/book/harbour-hair isn't a file, so the host answers it with 404.html,
// which is the same page (it shows "That page isn't here" for any other missing address). /book/?b=harbour-hair works
// on any host too. The page talks only to the API (connect-src) and shows only the business's logo (img-src data:).
mkdirSync(join(OUT, 'book'), { recursive: true });
// …and Riyeser Bookings' own engine: the REST API with the public (publishable) key from team/config.js
const PUB_KEY = (() => { try { return (/supabaseKey:\s*"([^"]+)"/.exec(readFileSync(join(ROOT, 'team', 'config.js'), 'utf8')) || [])[1] || ''; } catch { return ''; } })();
const bookJs = readFileSync(join(ROOT, 'book', 'book.js'), 'utf8').replace("'__RIYESER_API__'", JSON.stringify(API_BASE))
  .replace("'__RIYESER_REST__'", JSON.stringify(SUPABASE_ORIGIN ? `${SUPABASE_ORIGIN}/rest/v1` : '__RIYESER_REST__')).replace("'__RIYESER_ANON__'", JSON.stringify(PUB_KEY || '__RIYESER_ANON__'));
const bookCss = readFileSync(join(ROOT, 'book', 'book.css'), 'utf8');
writeFileSync(join(OUT, 'book', 'book.js'), bookJs);
writeFileSync(join(OUT, 'book', 'book.css'), bookCss);
const stamp8 = (t) => createHash('sha256').update(t).digest('hex').slice(0, 8);
const bookShell = (title) => withCsp(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>${title}</title>
<meta name="description" content="Book online with a Riyeser business: choose a service and an available appointment time.">
<meta property="og:title" content="Book online">
<meta property="og:description" content="Choose a service and an available appointment time. No account needed.">
${iconLinks(BASE)}
<link rel="stylesheet" href="${BASE}assets/tokens.css"><link rel="stylesheet" href="${BASE}book/book.css?v=${stamp8(bookCss)}">
</head>
<body data-base="${BASE}">
<div class="wrap" id="app"><p class="foot">Loading…</p></div>
<div id="live" class="sr" aria-live="polite"></div>
<script src="${BASE}book/book.js?v=${stamp8(bookJs)}" defer></script>
</body>
</html>
`);
writeFileSync(join(OUT, 'book', 'index.html'), bookShell('Book online · Riyeser'));

// ---------- the public status page: riyeser.com/status/ (website/status; P3-011) ----------
// Reads public_status() with the public key: only incidents Riyeser HQ marked public, their public title and updates.
mkdirSync(join(OUT, 'status'), { recursive: true });
const statusJs = readFileSync(join(ROOT, 'status', 'status.js'), 'utf8')
  .replace("'__RIYESER_REST__'", JSON.stringify(SUPABASE_ORIGIN ? `${SUPABASE_ORIGIN}/rest/v1` : '__RIYESER_REST__')).replace("'__RIYESER_ANON__'", JSON.stringify(PUB_KEY || '__RIYESER_ANON__'));
const statusCss = readFileSync(join(ROOT, 'status', 'status.css'), 'utf8');
writeFileSync(join(OUT, 'status', 'status.js'), statusJs);
writeFileSync(join(OUT, 'status', 'status.css'), statusCss);
writeFileSync(join(OUT, 'status', 'index.html'), withCsp(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<title>Service status · Riyeser</title>
<meta name="description" content="Whether Riyeser's online services are working, and updates when something goes wrong.">
${iconLinks(BASE)}
<link rel="stylesheet" href="${BASE}status/status.css?v=${stamp8(statusCss)}">
</head>
<body>
<main class="wrap" id="app"><p class="muted">Checking…</p></main>
<script src="${BASE}status/status.js?v=${stamp8(statusJs)}" defer></script>
</body>
</html>
`));

// ---------- the signing page: riyeser.com/sign/?t=<link> (website/sign) ----------
// For people asked to sign a PDF from Riyeser PDF Plus ("Ask someone to sign"). Their emailed link is the key; the page talks
// only to Riyeser's "sign" Edge Function (connect-src), draws the PDF with pdf.js (the same copy As Built uses) and
// keeps nothing in the browser. Not for search engines: noindex here and Disallow: /sign/ in robots.txt.
mkdirSync(join(OUT, 'sign', 'vendor'), { recursive: true });
const SIGN_API = `${SUPABASE_ORIGIN || 'https://goaugynxeatzqzifpoes.supabase.co'}/functions/v1/sign`;
const signJs = readFileSync(join(ROOT, 'sign', 'sign.js'), 'utf8').replace("'__RIYESER_SIGN__'", JSON.stringify(SIGN_API));
const signCss = readFileSync(join(ROOT, 'sign', 'sign.css'), 'utf8');
writeFileSync(join(OUT, 'sign', 'sign.js'), signJs);
writeFileSync(join(OUT, 'sign', 'sign.css'), signCss);
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) cpSync(join(ROOT, 'services', 'vendor', f), join(OUT, 'sign', 'vendor', f));
writeFileSync(join(OUT, 'sign', 'index.html'), withCsp(`<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex, nofollow">
<title>Sign a document · Riyeser</title>
<meta name="description" content="Read and sign a document someone sent you with Riyeser PDF Plus: an electronic signature with an audit trail.">
${iconLinks(BASE)}
<link rel="stylesheet" href="${BASE}assets/tokens.css"><link rel="stylesheet" href="${BASE}sign/sign.css?v=${stamp8(signCss)}">
</head>
<body>
<a class="skip" href="#main">Skip to the document</a>
<header class="top"><a class="brand" href="${BASE}"><picture><source srcset="${BASE}assets/logo-wordmark-light.svg" media="(prefers-color-scheme: dark)"><img src="${BASE}assets/logo-wordmark.svg" alt="Riyeser" width="96" height="30"></picture></a><span class="tagline">Electronic signature with an audit trail</span></header>
<div class="wrap" id="app"><main id="main" class="loading" tabindex="-1">Loading…</main></div>
<footer class="foot">Powered by <a href="${BASE}">Riyeser</a> · sent with Riyeser PDF Plus<span id="live" class="sr" aria-live="polite"></span></footer>
<script type="module" src="${BASE}sign/sign.js?v=${stamp8(signJs)}"></script>
</body>
</html>
`));

// Search engine ownership tags, on the home page only.
const VERIFY = { google: process.env.GOOGLE_SITE_VERIFICATION || '', bing: process.env.BING_SITE_VERIFICATION || '' };
const verifyTags = () => (VERIFY.google ? `<meta name="google-site-verification" content="${esc(VERIFY.google)}">` : '')
  + (VERIFY.bing ? `<meta name="msvalidate.01" content="${esc(VERIFY.bing)}">` : '');

// ---------- the shell's pages ----------
const STYLE = `<style>
*{box-sizing:border-box}html{color-scheme:light dark}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.6;color:#0b1b3a;background:#fff;display:flex;flex-direction:column;min-height:100vh}
a{color:#0846d8}header,footer,main{width:100%;max-width:880px;margin:0 auto;padding:20px 24px}
header{display:flex;align-items:center;justify-content:space-between;gap:16px}
header img{display:block;height:34px;width:auto}nav a{margin-left:18px;text-decoration:none;font-weight:600}
main{flex:1}h1{font-size:clamp(2rem,5vw,3rem);line-height:1.15;margin:48px 0 16px}.lead{font-size:1.2rem;color:#3c4a66;max-width:40em}
.btns{display:flex;flex-wrap:wrap;gap:12px;margin:28px 0}.btn{display:inline-block;padding:12px 20px;border-radius:10px;font-weight:600;text-decoration:none;border:2px solid #0846d8}
.btn.p{background:#0846d8;color:#fff}footer{color:#5b6884;font-size:.9rem;border-top:1px solid #e3e8f2}footer a{color:inherit;margin-right:14px}
.terms h1{margin-top:24px}
@media (prefers-color-scheme:dark){body{background:#0b1220;color:#e8eefc}.lead{color:#b5c2dc}a{color:#7fb0ff}.btn{border-color:#7fb0ff}.btn.p{background:#2f7bff;border-color:#2f7bff;color:#fff}footer{color:#93a1bd;border-color:#24304a}header .lt{display:block}header .dk{display:none}}
header .lt{display:none}
</style>`;
const logo = (up) => `<a href="${up}" aria-label="Riyeser home"><img class="dk" src="${up}assets/logo-wordmark.svg" alt="Riyeser" width="110" height="34"><img class="lt" src="${up}assets/logo-wordmark-light.svg" alt="Riyeser" width="110" height="34"></a>`;
const shell = ({ path, title, description, body, home = false }) => {
  const up = SUBFOLDER ? BASE : '../'.repeat(path.split('/').length - 1) || './';
  const root = SUBFOLDER ? BASE : up === './' ? '' : up;
  return `<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}/${path.replace(/(^|\/)index\.html$/, '$1')}">
${home ? verifyTags() : ''}${iconLinks(root)}
${STYLE}
</head>
<body>
<header>${logo(root)}<nav><a href="${root}link/">Sign in</a><a href="mailto:${EMAIL}">Contact</a></nav></header>
<main>${body}</main>
<footer><a href="${root}terms.html">Terms</a><a href="${root}status/">Service status</a><a href="mailto:${EMAIL}">${EMAIL}</a><span>© ${new Date().getFullYear()} Riyeser</span></footer>
${TRAFFIC}
</body>
</html>
`;
};
const PAGES = [];
const page = (p) => { const f = join(OUT, p.path); mkdirSync(dirname(f), { recursive: true }); PAGES.push([f, shell(p)]); };

page({ path: 'index.html', home: true, title: 'Riyeser', description: 'Riyeser is rebuilding its website. Existing customers can still sign in.',
  body: `<h1>A new Riyeser website is on its way.</h1>
<p class="lead">We're rebuilding riyeser.com from the ground up. If you already use Riyeser, everything keeps working: sign in as usual, and your booking pages stay online.</p>
<div class="btns"><a class="btn p" href="link/">Sign in</a><a class="btn" href="mailto:${EMAIL}">Email us</a></div>` });
page({ path: 'terms.html', title: 'Terms of use — Riyeser', description: 'The terms of use for Riyeser.',
  body: `<div class="terms">${readFileSync(join(ROOT, 'content', 'terms.html'), 'utf8')}</div>` });

// Old addresses (program pages, pricing, downloads, help, Free Tools...) forward to the home page.
const OLD = JSON.parse(readFileSync(join(ROOT, 'old-addresses.json'), 'utf8'));
for (const path of OLD) {
  const f = join(OUT, path); mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, `<!doctype html><meta charset="utf-8"><title>Riyeser</title><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0; url=${BASE}"><link rel="canonical" href="${SITE}/"><p>This page has moved. <a href="${BASE}">Go to riyeser.com</a>.</p>`);
}


// ---------- extras ----------
cpSync(join(ROOT, 'assets'), join(OUT, 'assets'), { recursive: true });
if (!SUBFOLDER) cpSync(join(ROOT, 'assets', 'favicon.ico'), join(OUT, 'favicon.ico'));
if (!SUBFOLDER) writeFileSync(join(OUT, 'CNAME'), 'riyeser.com\n');
if (!SUBFOLDER) writeFileSync(join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /hq/\nDisallow: /team/\nDisallow: /sign/\nSitemap: ${SITE}/sitemap.xml\n`);
const urls = ['', 'terms.html', 'status/'];
const LASTMOD = new Date().toISOString().slice(0, 10);
writeFileSync(join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE}/${u}</loc><lastmod>${LASTMOD}</lastmod></url>`).join('\n')}\n</urlset>\n`);
// Missing pages: the booking page's shell (shows a business's booking page for /book/<address>, "That page isn't here" otherwise).
writeFileSync(join(OUT, '404.html'), bookShell('Riyeser'));
// versions.json: program versions in the newest release (kept for anything that reads it).
writeFileSync(join(OUT, 'versions.json'), JSON.stringify({ release: CHECKED.release, checked: CHECKED.date,
  programs: Object.fromEntries(Object.entries(FACTS).filter(([, f]) => f && f.version).map(([id, f]) => [id, f.version])) }, null, 2) + '\n');
// The product list HQ reads (Products → Website listing): none while the site is rebuilt.
writeFileSync(join(OUT, 'assets', 'catalogue.json'), JSON.stringify({ schema: 1, built_at: new Date().toISOString(), products: [] }));

// Finalize: write each page minified with its CSP, then minify the served scripts and styles.
const PAGE_PATHS = new Set();
for (const [file, html] of PAGES) { writeFileSync(file, withCsp(await minifyHtml(html))); PAGE_PATHS.add(file); }
await minifyDir(OUT, PAGE_PATHS);
console.log('Built the blank-shell website into', OUT, `(${PAGES.length} pages, ${OLD.length} old addresses forwarded home)`);
