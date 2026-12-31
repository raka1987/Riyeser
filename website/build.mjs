// Builds the Riyeser website into website/public (plain HTML, no server needed - GitHub Pages or any host).
//   node website/build.mjs
//
// A BLANK SHELL (owner, 9 Dec 2026): "remove all programs from the site so we can rebuild it". Every program page,
// products, pricing, downloads, the Help Centre and manuals, the Free Tools, industries, guides and developer pages
// are gone; their old addresses (old-addresses.json) forward to the home page so bookmarks and search results land
// somewhere. The previous full build is in git history (website/build.mjs before this change).
//
// Kept, because customers and the apps use them behind the scenes:
//   /status/              the public service status page
//   versions.json         program versions in the newest release
//   assets/catalogue.json the product list HQ reads (empty for now)
//   /account/ (and /link/, /team/ forwarding to it), /hq/  added by build-combined.mjs, unchanged
import { mkdirSync, writeFileSync, cpSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { minifyDir, minifyHtml } from './minify.mjs';
import { CHECKED, VERSIONS } from './content/versions.mjs';
import { PRODUCTS, available, soon } from './content/products.mjs';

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
else if(/\/(link|account)\/$/.test(x.pathname)&&x.searchParams.has('buy'))E('buy_click',(ad||'').split(',')[0]);
else if(/\/(link|account)\/$/.test(x.pathname)&&x.searchParams.has('signup'))E('trial_click',(ad||'').split(',')[0]);
else if(/\/(link|account)\/$/.test(x.pathname)&&x.searchParams.has('contact')||x.protocol=='mailto:')E('contact_click')}catch(e){}},true)}catch(e){}})()</script>`; })();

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

const PUB_KEY = (() => { try { return (/supabaseKey:\s*"([^"]+)"/.exec(readFileSync(join(ROOT, 'team', 'config.js'), 'utf8')) || [])[1] || ''; } catch { return ''; } })();
const stamp8 = (t) => createHash('sha256').update(t).digest('hex').slice(0, 8);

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

// Search engine ownership tags, on the home page only.
const VERIFY = { google: process.env.GOOGLE_SITE_VERIFICATION || '', bing: process.env.BING_SITE_VERIFICATION || '' };
const verifyTags = () => (VERIFY.google ? `<meta name="google-site-verification" content="${esc(VERIFY.google)}">` : '')
  + (VERIFY.bing ? `<meta name="msvalidate.01" content="${esc(VERIFY.bing)}">` : '');

// ---------- the pages: home, a page per product, pricing, terms (products from content/products.mjs) ----------
const RELEASES = 'https://github.com/raka1987/riyeser-downloads/releases/latest/download';
const SIGNUP = 'account/?signup';
const usd = (n) => `US$${Number(n) % 1 ? Number(n).toFixed(2) : Number(n)}`;
// Free trial on the website (owner, 8 Dec 2026: "30 days no questions asked", for Invoices and POS).
const TRIAL = '30 days';
// How a product is charged: per business with users included (Invoices), or per terminal with unlimited cashiers (POS).
const per = (p) => (p.per === 'terminal' ? ' a month per terminal' : ' a month');
const who = (p) => p.who || `${p.users} users`;
const priceSummary = (p) => `${usd(p.price)}${per(p)} · ${who(p)}`;
const IC = {   // small line icons (24x24), drawn with currentColor
  quote: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h4"/>', invoice: '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z"/><path d="M9 8h6M9 11.5h6M9 15h4"/>',
  paid: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5v5M17.5 9.5v5"/>', gst: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  repeat: '<path d="M4 12a8 8 0 0 1 14-5.3L20 9"/><path d="M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15"/><path d="M4 20v-5h5"/>', box: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/>', chart: '<path d="M4 4v16h16"/><path d="m7 14 4-4 3 3 5-6"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>', win: '<path d="M3 5.5l7.5-1v7H3zM12.5 4.2 21 3v8.5h-8.5zM3 13h7.5v7L3 19zM12.5 13H21v8l-8.5-1.2z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  till: '<rect x="3" y="4" width="18" height="11" rx="2"/><path d="M7 19h10M12 15v4M7 8h6"/>', card: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 9.5h19M6 15h4"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><path d="M15.5 5.2a3 3 0 0 1 0 5.6M18 14.8c1.6.7 2.7 2.3 3 4.7"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2.5"/>',
  kitchen: '<path d="M6 13a6 6 0 0 1 12 0zM3 16h18M12 7V5"/><path d="M5 19h14"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  shield: '<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/><path d="M9 12l2 2 4-4"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
};
const ic = (k) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k] || ''}</svg>`;
// The stylesheet's address changes whenever it does, so a browser or Cloudflare never pairs new pages with an old copy
// (9 Dec 2026: phones showed the new home with the old stylesheet, and its icons filled the screen).
const SITE_CSS_V = createHash('sha256').update(readFileSync(join(ROOT, 'assets', 'site-new.css'))).digest('hex').slice(0, 8);
const shell = ({ path, title, description, body, home = false, active = '', image = 'inv/dashboard.webp' }) => {
  const up = SUBFOLDER ? BASE : '../'.repeat(path.split('/').length - 1);
  const ON = available();
  const nav = [...ON.map((p) => [`${up}products/${p.id}.html`, p.name, p.id]), [`${up}pricing.html`, 'Pricing', 'pricing']];
  return `<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}/${path.replace(/(^|\/)index\.html$/, '$1')}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:image" content="${SITE}/assets/${image}">
${home ? verifyTags() : ''}${iconLinks(up)}
<link rel="stylesheet" href="${up}assets/site-new.css?v=${SITE_CSS_V}">
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header class="top"><div class="wrap"><a class="logo" href="${up || './'}" aria-label="Riyeser home"><img src="${up}assets/logo-wordmark.svg" alt="Riyeser" width="103" height="32"></a>
<nav aria-label="Main">${nav.map(([h, l, k]) => { const p = ON.find((x) => x.id === k); return `<a href="${h}"${k === active ? ' aria-current="page"' : ''}>${p ? `<img src="${up}assets/icons/${p.icon}.svg" alt="" width="20" height="20">` : ''}${l}</a>`; }).join('')}</nav>
<div class="acts"><a class="btn sm rnd signin" href="${up}account/">${ic('user')}<span>Log in</span></a><a class="btn p sm rnd" href="${up}${SIGNUP}">Start free</a>
<details class="mnav"><summary aria-label="Menu"><span></span></summary><div class="mpanel">${nav.map(([h, l, k]) => `<a href="${h}"${k === active ? ' aria-current="page"' : ''}>${l}</a>`).join('')}<a href="${up}account/">Log in to your account</a><a class="btn p" href="${up}${SIGNUP}">Start free for ${TRIAL}</a></div></details></div></div></header>
<main id="main">${body(up)}</main>
<footer class="foot"><div class="wrap"><img src="${up}assets/logo-wordmark.svg" alt="Riyeser" width="84" height="26">
<nav aria-label="Footer">${ON.map((p) => `<a href="${up}products/${p.id}.html">${p.name}</a>`).join('')}<a href="${up}pricing.html">Pricing</a><a href="${up}account/">Log in</a><a href="${up}status/">Service status</a><a href="${up}terms.html">Terms</a><a href="mailto:${EMAIL}">${EMAIL}</a></nav>
<span>© ${new Date().getFullYear()} Riyeser</span></div></footer>
${TRAFFIC}
</body>
</html>
`;
};
const PAGES = [];
const BUILT = new Set();
const page = (p) => { const f = join(OUT, p.path); mkdirSync(dirname(f), { recursive: true }); PAGES.push([f, shell(p)]); BUILT.add(p.path); };

const appIcon = (p, up, size = 52) => `<img src="${up}assets/icons/${p.icon}.svg" alt="" width="${size}" height="${size}">`;
const acc = (p) => `--acc:${p.accent || '#0b57f5'}`;
const priceLine = (p) => p.price ? `<span class="price">${usd(p.price)}<small>${per(p)} · ${who(p)}</small></span>` : '';
const win = (src, w, h, alt, up, cls = '', lazy = true) => `<figure class="win ${cls}"><div class="bar"><i></i><i></i><i></i></div><img src="${up}assets/${src}" width="${w}" height="${h}" alt="${esc(alt)}"${lazy ? ' loading="lazy"' : ' fetchpriority="high"'}></figure>`;
const shotWin = (p, i, up, cls = '', lazy = true) => { const [f, w, h, alt] = p.shots[i]; return win(f, w, h, alt, up, cls, lazy); };
const phoneOf = (p, up, cls = '') => p.phone ? `<div class="phone ${cls}"><img src="${up}assets/${p.phone[0]}" width="${p.phone[1]}" height="${p.phone[2]}" alt="${esc(p.phone[3])}" loading="lazy"></div>` : '';
const checks = (items) => `<ul class="checks">${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
const features = (p) => `<div class="grid g3">${p.features.map(([k, t, d]) => `<div class="card feat"><div class="ic">${ic(k)}</div><h3>${esc(t)}</h3><p>${esc(d)}</p></div>`).join('')}</div>`;
const getBtns = (p, up, big = true) => `<a class="btn p${big ? ' big' : ''}" href="${up}${SIGNUP}">Start free</a>${p.app ? `<a class="btn${big ? ' big' : ''}" href="${up}${p.app}/">${ic('phone')} Open ${esc(p.name)} online</a>` : ''}${p.download ? `<a class="btn${big ? ' big' : ''}" href="${RELEASES}/${p.download}">${ic('win')} Download for Windows</a>` : ''}`;
const planCard = (p, up) => `<div class="card plan" id="${p.id}" style="${acc(p)}"><div class="phd">${appIcon(p, up, 44)}<div><h3>${esc(p.name)}</h3><span class="fine">${esc(p.kicker || '')}</span></div></div>
  <div class="amt">${usd(p.price)}<small> / month</small></div><p class="fine">${p.per === 'terminal' ? `per terminal (till) · ${who(p).toLowerCase()}` : `per business · ${p.users} users included`}</p>
  ${checks([`Free for ${TRIAL}, no card needed`, ...(p.per === 'terminal' ? [] : [`${p.users} users included`]), ...p.features.slice(0, 6).map((f) => f[1])])}
  <a class="btn p" href="${up}${SIGNUP}">Start free</a><a class="more" href="${up}products/${p.id}.html">See everything in ${esc(p.name)} ${ic('arrow')}</a></div>`;
const soonCard = (p, up) => `<div class="card plan soon"><div class="phd">${appIcon(p, up, 44)}<div><h3>${esc(p.name)}</h3><span class="pill soon">Coming soon</span></div></div><p>${esc(p.blurb)}</p><p class="fine">Price to be announced.</p></div>`;
const plans = (up, list = available()) => `<div class="plans">${list.map((p) => planCard(p, up)).join('')}${list === available() ? soon().map((p) => soonCard(p, up)).join('') : ''}</div>`;
const FAQ = [
  ['Do I need a card to try it?', `No. Every product is free for ${TRIAL}, no questions asked. You only pay if you decide to keep using it.`],
  ['What does the price include?', 'Invoices: one business and the number of users shown. POS: each terminal (till), with as many cashiers as you like. Updates and support are included. Prices are in US dollars a month, wherever you are.'],
  ['Can I use Invoices and POS together?', 'Yes. Each is priced on its own, so you only pay for what you use, and both log in with the same Riyeser account.'],
  ['Does it work offline?', 'Yes. The Windows programs keep your records on your PC and keep working without the internet. Invoices can also show the same records on your phone and in a browser when you turn on Online access.'],
  ['Which countries does it work in?', 'Anywhere. It’s set up for GST, VAT and sales tax, local currencies, addresses and bank details in Australia, New Zealand, the United Kingdom, Ireland, the United States, Canada, Singapore, South Africa, the United Arab Emirates, Fiji, Papua New Guinea and Samoa, and you can set your own tax rates for any other country.'],
  ['What about the other Riyeser programs?', 'We’re rebuilding Riyeser one product at a time: Invoices and POS are ready, and more will follow. If you already use Riyeser, you can still log in to your account.'],
];
const faqHtml = () => `<div class="faq">${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>`;
const band = (up) => `<section class="band"><div class="wrap"><h2>Start free today</h2><p>${TRIAL} free. No card. Cancel any time.</p><div class="cta"><a class="btn p big" href="${up}${SIGNUP}">Start free</a><a class="btn big ghostw" href="mailto:${EMAIL}">Talk to us</a></div></div></section>`;

// Home (owner, 10 Dec 2026: "a clean modern layout", approved from the design canvas): a centred hero with Start free and
// Log in, a screenshot with a tab per product, a card per product in its colour, three reasons, the prices on a navy
// band, questions and a last call. Every product comes from content/products.mjs.
const SIGNIN = 'account/';
const REASONS = [
  ['globe', 'Made for anywhere', 'GST, VAT or sales tax, in your currency. Prices in US dollars, the same everywhere.'],
  ['win', 'Your records on your PC', 'The Windows apps keep working offline. Your data stays with you.'],
  ['shield', 'One account for everything', 'Log in once. Add your team, choose who uses which app, and see your billing in one place.'],
];
const [P1] = available();
page({ path: 'index.html', home: true, title: `Riyeser: ${available().map((p) => p.name).join(' and ')} for small businesses`,
  description: `Simple software for small businesses around the world: ${available().map((p) => `${p.name} (${priceSummary(p)})`).join(' and ')}. Free for ${TRIAL}, no card.`,
  body: (up) => `<section class="nh"><div class="wrap">
  <span class="nbadge"><b>New</b>${available().map((p) => esc(p.name)).join(' and ')}, rebuilt from the ground up</span>
  <h1>Run your business.<br><span>Not your software.</span></h1>
  <p class="nlead">Simple apps for small businesses anywhere. ${available().map((p) => `<b>${esc(p.name)}</b>: ${esc(p.tagline.charAt(0).toLowerCase() + p.tagline.slice(1))}`).join(' ')} Each has its own fair price.</p>
  <div class="ncta"><a class="btn p big rnd" href="${up}${SIGNUP}">Start free for ${TRIAL} ${ic('arrow')}</a><a class="btn big rnd" href="${up}${SIGNIN}">Log in to your account</a></div>
  <p class="fine">No card needed · Cancel any time · Works offline on Windows</p></div></section>

  <section class="nshow"><style>${available().map((p) => `#show-${p.id}:checked~.nframe [data-show="${p.id}"]{display:block}#show-${p.id}:checked~.ntabs label[for="show-${p.id}"]{background:var(--navy);border-color:var(--navy);color:#fff}#show-${p.id}:focus-visible~.ntabs label[for="show-${p.id}"]{outline:3px solid #93b4ff;outline-offset:2px}`).join('')}</style><div class="wrap">
  ${available().map((p, i) => `<input type="radio" name="show" id="show-${p.id}" class="nr"${i ? '' : ' checked'}>`).join('')}
  <div class="ntabs" role="tablist">${available().map((p) => `<label for="show-${p.id}" style="${acc(p)}">${esc(p.name)}</label>`).join('')}</div>
  <div class="nframe">${available().map((p) => `<div class="npic" data-show="${p.id}">${shotWin(p, 0, up, 'flat', p !== P1)}</div>`).join('')}</div></div></section>

  <section class="nsec" id="apps"><div class="wrap"><div class="nhead"><span class="nkick">Our apps</span><h2>Pick what your business needs</h2></div>
  <div class="ncards">${available().map((p) => `<article class="ncard" style="${acc(p)}">
    <div class="nph"><span class="nic">${appIcon(p, up, 30)}</span><div><h3>${esc(p.name)}</h3><p>${esc(p.kicker || '')}</p></div></div>
    <p class="nbl">${esc(p.blurb)}</p>${checks((p.highlights || []).slice(0, 3))}
    <a class="npic2" href="${up}products/${p.id}.html">${shotWin(p, 1, up, 'flat')}</a>
    <div class="nfoot"><div><b>${usd(p.price)}</b><span> / month${p.per === 'terminal' ? ' per till' : ` · ${p.users} users`}</span></div><a class="btn rnd acc" href="${up}products/${p.id}.html">Explore ${esc(p.name)}</a></div></article>`).join('')}</div>
  ${soon().map((p) => `<div class="card prod soon">${appIcon(p, up, 44)}<div><h3>${esc(p.name)} <span class="pill soon">Coming soon</span></h3><p>${esc(p.blurb)}</p></div></div>`).join('')}</div></section>

  <section class="nsec"><div class="wrap"><div class="nwhy">${REASONS.map(([k, t, d]) => `<div><span class="nwi">${ic(k)}</span><h3>${esc(t)}</h3><p>${esc(d)}</p></div>`).join('')}</div></div></section>

  <section class="nsec" id="pricing"><div class="wrap"><div class="nprice"><div><h2>Simple prices.<br>No bundles.</h2><p>Pay only for the app you use. Every app is free for ${TRIAL}, no card needed.</p><a class="btn big rnd white" href="${up}${SIGNUP}">Start free for ${TRIAL}</a></div>
  <div class="nrows">${available().map((p) => `<a class="nrow" href="${up}products/${p.id}.html"><div><b>${esc(p.name)}</b><small>${esc(p.per === 'terminal' ? who(p) : `${p.users} users included`)}</small></div><div class="r"><b>${usd(p.price)}</b><small>a month${p.per === 'terminal' ? ' per till' : ''}</small></div></a>`).join('')}</div></div></div></section>

  <section class="nsec" id="faq"><div class="wrap narrow"><h2 class="ctr">Questions</h2>${faqHtml()}</div></section>
  <section class="nsec nend"><div class="wrap"><h2>Ready when you are.</h2><p>Create your account in a minute. Already with us? Log in.</p>
  <div class="ncta"><a class="btn p big rnd" href="${up}${SIGNUP}">Start free</a><a class="btn big rnd" href="${up}${SIGNIN}">Log in</a></div></div></section>` });

// A page per available product, in its colour, with a section menu and the other products at the end.
// a shared link to a product shows its own first screenshot, not Invoices' (30 Dec 2026: POS showed the Invoices dashboard)
for (const p of available()) page({ path: `products/${p.id}.html`, active: p.id, image: p.shots[0][0], title: `Riyeser ${p.name}: ${p.tagline.replace(/\.$/, '')}`,
  description: `${p.blurb} ${priceSummary(p)}, free for ${TRIAL}.`,
  body: (up) => `<div style="${acc(p)}"><section class="hero prodhero"><div class="wrap split">
  <div class="htxt"><span class="eyebrow">${appIcon(p, up, 22)} Riyeser ${esc(p.name)} · ${esc(p.kicker || '')}</span>
  <h1>${esc(p.tagline)}</h1><p class="lead">${esc(p.blurb)}</p>
  <div class="cta left">${getBtns(p, up)}</div><p class="fine">${priceSummary(p)} · free for ${TRIAL}, no card</p></div>
  <div class="hvis one">${shotWin(p, 0, up, 'front', false)}${phoneOf(p, up)}</div></div></section>
  <nav class="subnav" aria-label="${esc(p.name)}"><div class="wrap"><b>${appIcon(p, up, 22)} ${esc(p.name)}</b><a href="#tour">Tour</a><a href="#features">Features</a><a href="#pricing">Pricing</a><a href="#faq">Questions</a><a class="btn p sm" href="${up}${SIGNUP}">Start free</a></div></nav>
  <section class="sec" id="tour"><div class="wrap">${p.shots.slice(1).map(([f, w, h, alt, head, text]) => `<div class="shot"><div class="txt"><h2>${esc(head)}</h2><p>${esc(text)}</p></div>
    ${win(f, w, h, alt, up, 'pic')}</div>`).join('')}</div></section>
  <section class="sec soft" id="features"><div class="wrap"><div class="shead"><h2>What’s included</h2><p>Everything below comes with ${esc(p.name)}, for one price.</p></div>${features(p)}</div></section>
  <section class="sec" id="pricing"><div class="wrap"><div class="shead"><h2>Pricing</h2></div>${plans(up, [p])}
  ${available().filter((x) => x !== p).map((x) => `<a class="also" style="${acc(x)}" href="${up}products/${x.id}.html">${appIcon(x, up, 40)}<span><small>Also from Riyeser</small><b>${esc(x.name)}</b> ${esc(x.tagline)}</span><span class="price">${usd(x.price)}<small>${per(x)}</small></span>${ic('arrow')}</a>`).join('')}</div></section>
  <section class="sec soft" id="faq"><div class="wrap"><div class="shead"><h2>Questions</h2></div>${faqHtml()}</div></section>${band(up)}</div>` });

// the price cards' H3s sit under a heading only screen readers see (31 Dec 2026: H1 went straight to H3)
page({ path: 'pricing.html', active: 'pricing', title: 'Pricing — Riyeser', description: `Riyeser pricing: ${available().map((p) => `${p.name} ${priceSummary(p)}`).join(', ')}. Free for ${TRIAL}, no card.`,
  body: (up) => `<section class="hero slim"><div class="wrap"><h1>Simple pricing</h1><p class="lead">One price per product, in US dollars, wherever you are. Every product is free for ${TRIAL}, with no card needed.</p></div></section>
  <section class="sec" style="padding-top:0"><div class="wrap"><h2 class="vh">Products and prices</h2>${plans(up)}
  <p class="fine" style="text-align:center;margin-top:24px">Prices in US dollars a month: Invoices per business, POS per terminal. Use one or both. More products are on the way.</p></div></section>
  <section class="sec soft"><div class="wrap"><div class="shead"><h2>Questions</h2></div>${faqHtml()}</div></section>${band(up)}` });

// Missing pages: a plain "not here" page. Served at any address, so its links start from the site's root (<base>).
page({ path: '404.html', title: 'Page not found — Riyeser', description: 'That page isn\'t here.',
  body: () => `<section class="hero"><div class="wrap"><h1>That page isn't here</h1><p class="lead">It may have moved while Riyeser is rebuilt.</p><p><a class="btn p" href="./">Go to the home page</a></p></div></section>` });
PAGES[PAGES.length - 1][1] = PAGES[PAGES.length - 1][1].replace('<meta charset="utf-8">', `<meta charset="utf-8"><base href="${BASE}">`).replace('<link rel="canonical"', '<meta name="robots" content="noindex"><link rel="canonical"');
page({ path: 'terms.html', title: 'Terms of use — Riyeser', description: 'The terms of use for Riyeser.',
  body: () => `<div class="terms">${readFileSync(join(ROOT, 'content', 'terms.html'), 'utf8')}</div>` });

// Old addresses (old program pages, downloads, help, Free Tools...) forward: a product's old pages to its new page,
// everything else to the home page. Pages built above are never overwritten.
const OLD = JSON.parse(readFileSync(join(ROOT, 'old-addresses.json'), 'utf8')).filter((path) => !BUILT.has(path));
for (const path of OLD) {
  const p = available().find((x) => new RegExp(`(^|/)${x.id}(\\.html|/)`).test(path));
  const to = p ? `${BASE}products/${p.id}.html` : BASE;
  const f = join(OUT, path); mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, `<!doctype html><meta charset="utf-8"><title>Riyeser</title><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0; url=${to}"><link rel="canonical" href="${SITE}${to}"><p>This page has moved. <a href="${to}">Go to riyeser.com</a>.</p>`);
}

// ---------- extras ----------
cpSync(join(ROOT, 'assets'), join(OUT, 'assets'), { recursive: true });
if (!SUBFOLDER) cpSync(join(ROOT, 'assets', 'favicon.ico'), join(OUT, 'favicon.ico'));
if (!SUBFOLDER) writeFileSync(join(OUT, 'CNAME'), 'riyeser.com\n');
if (!SUBFOLDER) writeFileSync(join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /hq/\nDisallow: /team/\nSitemap: ${SITE}/sitemap.xml\n`);
const urls = ['', ...available().map((p) => `products/${p.id}.html`), 'pricing.html', 'terms.html', 'status/'];
const LASTMOD = new Date().toISOString().slice(0, 10);
writeFileSync(join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE}/${u}</loc><lastmod>${LASTMOD}</lastmod></url>`).join('\n')}\n</urlset>\n`);
// versions.json: program versions in the newest release (kept for anything that reads it).
writeFileSync(join(OUT, 'versions.json'), JSON.stringify({ release: CHECKED.release, checked: CHECKED.date,
  programs: VERSIONS }, null, 2) + '\n');
// The product list HQ reads (Products → Website listing): none while the site is rebuilt.
writeFileSync(join(OUT, 'assets', 'catalogue.json'), JSON.stringify({ schema: 1, built_at: new Date().toISOString(), products: [] }));

// Finalize: write each page minified with its CSP, then minify the served scripts and styles.
const PAGE_PATHS = new Set();
for (const [file, html] of PAGES) { writeFileSync(file, withCsp(await minifyHtml(html))); PAGE_PATHS.add(file); }
await minifyDir(OUT, PAGE_PATHS);
console.log('Built the blank-shell website into', OUT, `(${PAGES.length} pages, ${OLD.length} old addresses forwarded home)`);
