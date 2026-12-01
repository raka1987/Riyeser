// The 2026 redesign: the shared header and footer, catalogue cards, search, the home page and the collection pages.
// Every product, count and link comes from catalogue.mjs; every price from prices.mjs.
import { COLLECTIONS, PRODUCTS, FEATURED, inCollection, productById } from './catalogue.mjs';
import { PRICE, PLANS, FOUNDING, COLLECTION_PRICE, COLLECTION_LIST, usd } from './prices.mjs';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ic = (d, cls = 'ri') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
export const RI = {
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  stack: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 12 10 5 10-5"/><path d="m2 17 10 5 10-5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  play: '<path d="M8 5v14l11-7z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/><path d="M16 4a4 4 0 0 1 0 8M22 21v-1a6 6 0 0 0-4-5.6"/>',
  cloud: '<path d="M7 18a5 5 0 1 1 .9-9.9A7 7 0 0 1 21 11a4 4 0 0 1-3 7z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  grow: '<path d="M3 21h18"/><path d="M6 17v-4M11 17V9M16 17V5M20 8l-4-3-4 3"/>',
  circlecheck: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.5 12h12L22 7H6.2"/>',
  cloche: '<path d="M3 18h18M5 18a7 7 0 0 1 14 0M12 8V6M10 6h4"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  rocket: '<path d="M5 15c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1 0-2.9a2.1 2.1 0 0 0-3 0z"/><path d="M12 15l-3-3a22 22 0 0 1 2-4A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22.4 22.4 0 0 1-4 2z"/><path d="M9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.6 4-2c1.1-1.6 0-5 0-5"/>',
  playc: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19a2 2 0 0 0 2 2h13"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z"/>',
  palm: '<path d="M12 22c0-6 0-10 1-14"/><path d="M13 8C10 4 5 4 3 7c3 0 6 0 10 1z"/><path d="M13 8c2-4 7-5 9-2-3 0-6 1-9 2z"/><path d="M13 8c-1-3 1-6 4-6-1 2-2 4-4 6z"/><path d="M8 22h9"/>',
  hard: '<path d="M2 18h20M4 18v-3a8 8 0 0 1 16 0v3"/><path d="M10 7v5M14 7v5"/>',
  hotel: '<path d="M3 21V7l9-4 9 4v14"/><path d="M9 21v-5h6v5M8 10h.01M12 10h.01M16 10h.01"/>',
  store: '<path d="M3 9l1.5-5h15L21 9M4 9v12h16V9M3 9h18"/><path d="M9 21v-6h6v6"/>',
  cafe: '<path d="M4 8h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M7 3v2M11 3v2"/>',
  brief: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
  chip: '<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 9h6v6H9zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="8" cy="8" r="1.5"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
};
export const rIcon = (k, cls) => ic(RI[k] || RI.stack, cls);

const colById = (id) => COLLECTIONS.find((c) => c.id === id);
/** A collection's mark: the brand guide's icon where there is one (Pro Tools crown, Business briefcase). */
// Option 1 icons (Phase 5): SVG on the web. Product ids map to icon keys (As Built's id is services).
const iconKey = (k) => (k === 'services' ? 'as-built' : k);
const colMark = (c, up, cls = '') => c.mark ? `<img class="rcol-mark${cls}" src="${up}assets/icons/${iconKey(c.mark)}.svg" alt="" width="64" height="64">` : `<span class="rcol-ic${cls}">${rIcon(c.icon)}</span>`;
const link = (p, up) => (p.href.startsWith('/') ? p.href : up + p.href);
const tgt = (p) => (p.newTab ? ' target="_blank" rel="noopener"' : '');
const logo = (p, up, size = 44, cls = 'rlogo') => `<img class="${cls}" src="${up}assets/icons/${iconKey(p.logo)}.svg" alt="" width="${size}" height="${size}" loading="lazy">`;
/** What a product costs, in a few words (from prices.mjs). */
export const priceLabel = (p) => {
  if (p.status === 'dev') return 'In development';
  if (p.pt) return `${usd(COLLECTION_PRICE.pro)}/month`;   // a Pro Tools Windows program: the Pro Tools plan
  if (p.collection === 'free' || p.price === 'free') return 'Free';
  if (p.with) return 'Comes with Link';
  return `${usd(PRICE[p.mod])}/month`;
};
const statusPill = (p) => (p.status === 'dev' ? '<span class="rpill dev">Coming soon</span>' : '');
const colPill = (p) => `<span class="rpill c-${p.collection}">${esc(colById(p.collection).short)}</span>`;

// ---------------- header ----------------
const menuList = (c, up) => {
  const list = inCollection(c.id).filter((p) => !p.hidden);
  return `<div class="rmenu-pop" id="rm-${c.id}" hidden><div class="rmenu-grid">${list.map((p) => `<a href="${link(p, up)}"${tgt(p)}>${logo(p, up, 36)}<span><b>${esc(p.name)}${p.status === 'dev' ? ' <em class="rsoon">In development</em>' : ''}</b><small>${esc(p.summary)}</small></span></a>`).join('')}</div>
    <a class="rmenu-all" href="${up}${c.href}">View all ${esc(c.name)} (${list.length}) ${rIcon('arrow')}</a></div>`;
};
export function header(up, active, { industries, resources }) {
  // Brand guide menu: Programs (Free Tools, Pro Tools and Business Suite), Industries, Pricing, Free Tools, Support.
  // Three lists in price order, like the pricing page: Free Tools, Pro Tools, Business Suite. Each column shows what you
  // can use now (with a line on what it does), then what's coming as small names, then a link to the whole collection.
  const progList = (c) => {
    const all = inCollection(c.id).filter((p) => !p.hidden);
    const live = all.filter((p) => p.status !== 'dev'), soon = all.filter((p) => p.status === 'dev');
    const price = c.id === 'free' ? 'Free, no account' : `${usd(COLLECTION_PRICE[c.id])} a month for all ${c.name} programs*`;
    return `<div class="rmenu-col c-${c.id}"><a class="rmenu-ch" href="${up}${c.href}">${colMark(c, up, ' sm')}<span><b>${esc(c.name)}</b><small>${esc(price)}</small></span></a>
      <div class="rmenu-items">${live.map((p) => `<a href="${link(p, up)}"${tgt(p)}><img src="${up}assets/icons/${iconKey(p.logo)}.svg" alt="" width="30" height="30" loading="lazy"><span><b>${esc(p.name)}</b><small>${esc(p.summary)}</small></span></a>`).join('')}</div>
      ${soon.length ? `<p class="rmenu-soonh">Coming soon</p><div class="rmenu-soon">${soon.map((p) => `<a href="${link(p, up)}"${tgt(p)}><img src="${up}assets/icons/${iconKey(p.logo)}.svg" alt="" width="20" height="20" loading="lazy"><span>${esc(p.name)}</span></a>`).join('')}</div>` : ''}
      <a class="rmenu-colall" href="${up}${c.href}">All ${esc(c.name)} (${all.length}) ${rIcon('arrow')}</a></div>`;
  };
  const menus = `<li class="rdd"><button type="button" class="rnav-btn${['business', 'pro', 'programs'].includes(active) ? ' on' : ''}" aria-expanded="false" aria-controls="rm-prog">Programs ${rIcon('down', 'ri dn')}</button>
    <div class="rmenu-pop wide" id="rm-prog" hidden><div class="rmenu-three">${['free', 'pro', 'business'].map((id) => progList(colById(id))).join('')}</div><p class="rmenu-note">* Founding price for the first ${FOUNDING.places} businesses, for their first ${FOUNDING.months} months. Then ${usd(COLLECTION_LIST.pro)} (Pro Tools) and ${usd(COLLECTION_LIST.business)} (Business Suite) a month. <a href="${up}pricing.html#founding">How the founding price works</a></p><a class="rmenu-all" href="${up}products.html">View all programs ${rIcon('arrow')}</a></div></li>`;
  const ind = `<li class="rdd"><button type="button" class="rnav-btn${active === 'industries' ? ' on' : ''}" aria-expanded="false" aria-controls="rm-ind">Industries ${rIcon('down', 'ri dn')}</button>
    <div class="rmenu-pop narrow" id="rm-ind" hidden><div class="rmenu-list">${industries.map((i) => `<a href="${up}industries/${i.id}.html">${rIcon(i.ricon || 'brief')}<span><b>${esc(i.name)}</b><small>${esc(i.short)}</small></span></a>`).join('')}</div><a class="rmenu-all" href="${up}industries.html">All industries ${rIcon('arrow')}</a></div></li>`;
  const res = `<li class="rdd"><button type="button" class="rnav-btn${active === 'resources' ? ' on' : ''}" aria-expanded="false" aria-controls="rm-res">Support ${rIcon('down', 'ri dn')}</button>
    <div class="rmenu-pop narrow" id="rm-res" hidden><div class="rmenu-list plain">${resources.map(([h, t, s]) => `<a href="${h.startsWith('/') || h.startsWith('mailto') ? h : up + h}"><span><b>${esc(t)}</b><small>${esc(s)}</small></span></a>`).join('')}</div></div></li>`;
  return `<header class="rhead" id="rhead"><div class="rwrap rhead-in">
  <a class="rlogo-link" href="${up}index.html" aria-label="Riyeser home"><img src="${up}assets/logo-wordmark.svg" alt="Riyeser" width="150" height="47"></a>
  <nav class="rnav" id="rnav" aria-label="Main"><ul>${menus}${ind}<li><a class="rnav-link${active === 'pricing' ? ' on' : ''}" href="${up}pricing.html">Pricing</a></li><li><a class="rnav-link${active === 'free' ? ' on' : ''}" href="${up}tools/">Free Tools</a></li>${res}</ul>
    <div class="rnav-mob"><a class="rbtn ghost" href="/link/">Log in</a><a class="rbtn primary" href="${up}downloads.html">Get Started Free</a></div></nav>
  <div class="rhead-right">
    <button type="button" class="ricon-btn" id="rsearch-open" aria-label="Search products" aria-haspopup="dialog">${rIcon('search')}</button>
    <a class="rbtn ghost sm rsignin" href="/link/">Log in</a>
    <a class="rbtn primary sm rstart" href="${up}downloads.html">Get Started Free</a>
    <button type="button" class="ricon-btn rmenu-toggle" id="rmenu-toggle" aria-expanded="false" aria-controls="rnav" aria-label="Open menu">${rIcon('menu')}</button>
  </div></div></header>
<div class="rsearch" id="rsearch" role="dialog" aria-modal="true" aria-label="Search Riyeser products" hidden><div class="rsearch-box">
  <div class="rsearch-row">${rIcon('search')}<label class="sr-only" for="rsearch-q">Search products</label><input id="rsearch-q" type="search" placeholder="Search products and tasks, e.g. payroll, QR, PDF to Word" autocomplete="off"><button type="button" class="ricon-btn" id="rsearch-close" aria-label="Close search">${rIcon('close')}</button></div>
  <ul class="rsearch-res" id="rsearch-res" aria-live="polite"></ul>
  <p class="rsearch-none" id="rsearch-none" hidden>No products match. <a href="${up}products.html">See all products</a></p></div></div>
<script type="application/json" id="rcat">${JSON.stringify(PRODUCTS.filter((p) => !p.hidden).map((p) => ({ n: p.name, s: p.summary, t: p.tasks, c: colById(p.collection).name, d: p.status === 'dev' ? 1 : 0, h: p.href.startsWith('/') ? p.href : up + p.href, l: `${up}assets/icons/${iconKey(p.logo)}.svg`, x: p.newTab ? 1 : 0 }))).replace(/</g, '\\u003c')}</script>`;
}

// ---------------- footer ----------------
export function footer(up, { industries }) {
  const col = (c) => `<div><h2 class="rfh">${esc(c.name)}</h2>${inCollection(c.id).filter((p) => !p.hidden).map((p) => `<a href="${link(p, up)}"${tgt(p)}>${esc(p.name)}${p.status === 'dev' ? ' <small class="rf-soon">Soon</small>' : ''}</a>`).join('')}<a class="rf-all" href="${up}${c.href}">View all</a></div>`;
  return `<footer class="rfoot"><div class="rwrap">
  <div class="rfoot-top"><div class="rfoot-brand"><a href="${up}index.html" aria-label="Riyeser home"><img src="${up}assets/logo-wordmark.svg" alt="Riyeser" width="150" height="47"></a><p>Your work. Your business. Your Riyeser.</p><p class="rf-small">Small-business software for every country.</p></div>
  <div class="rfoot-cols">${COLLECTIONS.map(col).join('')}
    <div><h2 class="rfh">Industries</h2>${industries.map((i) => `<a href="${up}industries/${i.id}.html">${esc(i.name)}</a>`).join('')}</div>
    <div><h2 class="rfh">Help</h2><a href="${up}help.html">Help Centre</a><a href="${up}help/start.html">Getting started</a><a href="${up}downloads.html">Downloads</a><a href="${up}hardware.html">Hardware</a><a href="${up}countries.html">Countries</a><a href="${up}releases.html">Release notes</a><a href="${up}faq.html">FAQ</a><a href="/link/?contact">Contact support</a></div>
    <div><h2 class="rfh">Company</h2><a href="${up}products.html">All products</a><a href="${up}pricing.html">Pricing</a><a href="${up}features.html">What works today</a><a href="${up}trust.html">Trust &amp; security</a><a href="${up}developers/">Developers</a><a href="/link/?signup">Create an account</a><a href="/link/">Sign in</a></div></div></div>
  <div class="rfoot-base"><span>© ${new Date().getFullYear()} Riyeser</span><nav aria-label="Legal"><a href="${up}terms.html">Terms of use</a><a href="${up}trust.html">Privacy &amp; security</a><a href="mailto:info@riyeser.com">info@riyeser.com</a></nav></div>
</div></footer>`;
}

// ---------------- cards ----------------
// Directory card (mobile redesign spec): no photos; icon and name, a one-line description, then the collection, price
// or status and a chevron. Products in development get a compact card with "Coming soon".
export const productCard = (p, up) => `<a class="rcard${p.status === 'dev' ? ' is-dev' : ''}" href="${link(p, up)}"${tgt(p)} data-col="${p.collection}" data-dev="${p.status === 'dev' ? 1 : 0}" data-text="${esc(`${p.name} ${p.summary} ${p.tasks}`.toLowerCase())}" aria-label="${esc(`${p.name}: ${p.summary} ${p.status === 'dev' ? 'Coming soon' : priceLabel(p)}`)}">
  <img class="rlogo" src="${up}assets/icons/${iconKey(p.logo)}.svg" alt="" width="48" height="48" loading="lazy"><span class="rcard-t"><b>${esc(p.name)}</b><span>${esc(p.summary)}</span></span>
  <span class="rcard-foot">${colPill(p)}${statusPill(p)}${p.status === 'dev' || p.collection === 'free' || p.price === 'free' ? '' : `<span class="rprice">${esc(priceLabel(p))}</span>`}${p.status === 'dev' ? '' : rIcon('chev', 'ri chev')}</span></a>`;

const collectionCard = (c, up, photo, pos = 'center') => `<a class="rcol c-${c.id}" href="${up}${c.href}">
  <span class="rcol-t"><span class="rcol-head">${colMark(c, up)}<b>${esc(c.name)}</b></span><span class="rcol-txt">${esc(c.blurb)}</span><em>Explore ${rIcon('arrow')}</em></span>
  <span class="rcol-ph"><img src="${up}assets/photos/${photo}" alt="" width="360" height="300" loading="eager" style="object-position:${pos}"></span></a>`;

const filterBar = (id, withAll = true, counts = true) => `<div class="rtabs" role="group" aria-label="Show products" data-for="${id}">${withAll ? `<button type="button" class="rtab on" data-f="all" aria-pressed="true">All products${counts ? ` (${PRODUCTS.filter((p) => !p.hidden).length})` : ''}</button>` : ''}${COLLECTIONS.map((c) => `<button type="button" class="rtab" data-f="${c.id}" aria-pressed="false">${esc(c.name)}${counts ? ` (${inCollection(c.id).filter((p) => !p.hidden).length})` : ''}</button>`).join('')}</div>`;

// ---------------- home (brand guide, page 8, word for word; real screenshots) ----------------
const HOME_APPS = [['pos', 'POS', 'Point of sale for retail and hospitality', 'Sales & stock'], ['bookings', 'Bookings', 'Manage appointments, jobs and services', 'Jobs & appointments'],
  ['invoices', 'Invoice', 'Create and send professional invoices', 'Quotes & invoices'], ['payroll', 'Payroll', 'Run payroll, leave and employee records', 'Staff & pay runs'],
  ['accounting', 'Accounts', 'Keep your finances in check', 'Financials & reports'], ['link', 'Link', 'Keep your team and customers connected', 'Team calls & chat'],
  ['central', 'Central', 'Your home screen for every program', 'Every program'], ['documents', 'Documents', 'Scan, file and find every document', 'Scan & file'], ['estimate', 'Estimate', 'Measure jobs and turn them into quotes', 'Measure & quote']];
const HOME_IND = [['trades', 'Trades & Services', 'Manage jobs, bookings and invoices', 'team-site-plans.webp', 'wrench'], ['retail', 'Retail', 'Manage sales, stock and customers', 'team-warehouse.webp', 'cart'],
  ['hospitality', 'Hospitality', 'Take orders, manage bookings and your team', 'team-cafe.webp', 'cloche'], ['professional', 'Professional Services', 'Invoices, bookings and accounts', 'team-office.webp', 'brief'],
  ['sole-traders', 'Sole Traders', 'Simple, powerful tools for your business', 'hero-florist-900.webp', 'person']];
const HOME_FREE = [['convert', 'PDF Tools', 'pdf'], ['qr', 'QR Generator', 'tool-qr'], ['calc', 'Calculators', 'tool-calc'], ['scan', 'Document Tools', 'tool-scan']];
const ROCKET = `<svg class="h8-rocket" viewBox="0 0 220 170" aria-hidden="true"><defs><linearGradient id="rk1" x1="0" x2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#CFE0FF"/></linearGradient><linearGradient id="rk2" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#FFE08A"/><stop offset="1" stop-color="#FF8A00" stop-opacity="0"/></linearGradient></defs>
  <g fill="#fff" opacity=".9"><ellipse cx="60" cy="150" rx="60" ry="22"/><ellipse cx="120" cy="158" rx="70" ry="20"/><ellipse cx="185" cy="150" rx="45" ry="20"/></g>
  <g transform="rotate(40 140 70)"><path d="M120 120 C110 150 170 150 160 120 Z" fill="url(#rk2)"/><path d="M140 10 C165 30 170 70 160 118 H120 C110 70 115 30 140 10 Z" fill="url(#rk1)"/><circle cx="140" cy="58" r="13" fill="#0862EF" stroke="#fff" stroke-width="5"/><path d="M120 92 L100 118 L122 116 Z M160 92 L180 118 L158 116 Z" fill="#0B3FB3"/></g></svg>`;
export function homeBody(up) {
  const app = (id) => productById(id);
  return `
<section class="h8-hero">
<div class="h8m" aria-labelledby="h8m-h">
  <div class="h8m-photo"><img src="${up}assets/photos/hero-riyeser-team-960.webp" alt="" width="960" height="427" loading="eager"></div>
  <div class="h8m-t"><p class="h8-eyebrow">Business software, made simple</p>
    <h2 id="h8m-h" class="h8m-h">Run your business from <span class="h8-u">anywhere.</span></h2>
    <ul class="h8m-list"><li>${rIcon('circlecheck')}Book jobs &amp; customers</li><li>${rIcon('circlecheck')}Create invoices &amp; quotes</li><li>${rIcon('circlecheck')}Manage staff &amp; payroll</li><li>${rIcon('circlecheck')}Works on your Windows PC</li></ul></div>
  <div class="h8m-ctas"><a class="rbtn primary lg" href="${up}downloads.html">${rIcon('rocket')}Start Free Trial – 90 Days ${rIcon('arrow')}</a><a class="rbtn ghost lg" href="${up}help/start.html">${rIcon('book')}Quick Start Guide</a></div>
</div>
<div class="rwrap h8-hero-in">
  <div class="h8-hero-t">
    <p class="h8-eyebrow">Business software, made simple</p>
    <h1>Spend less time on admin and more time growing your <span class="h8-u">business.</span></h1>
    <p class="h8-lead">All the essential tools to run, manage and grow your business. Start with one application and add more as you go.</p>
    <div class="rctas"><a class="rbtn primary lg" href="${up}downloads.html">Free Trial – 90 Days ${rIcon('arrow')}</a><a class="rbtn ghost lg" href="${up}products.html">Explore Programs</a></div>
    <ul class="h8-ticks"><li>${rIcon('circlecheck')}No card required</li><li>${rIcon('circlecheck')}One account</li><li>${rIcon('circlecheck')}Easy to use</li></ul>
  </div>
  <div class="h8-visual">
    <img class="h8-photo" src="${up}assets/photos/hero-guide-owner.webp" alt="A smiling business owner in a Riyeser apron" width="174" height="500" fetchpriority="high">
    <div class="h8-laptop"><div class="h8-bar"><i></i><i></i><i></i></div><img src="${up}assets/shots/bookings-week-900.webp" alt="Riyeser Bookings: the team schedule for the week (sample business)" width="900" height="562"></div>
    <div class="h8-phone"><img src="${up}assets/shots/link-phone-900.webp" alt="Riyeser Link on a phone" width="600" height="1298"></div>
  </div></div></section>

<section class="rwrap h8-apps" aria-labelledby="apps-h">
  <h2 id="apps-h">Everything you need to do business.</h2>
  <p class="rsub">A connected suite of business applications that work together.</p>
  <div class="h8-app-grid">${HOME_APPS.map(([id, name, text, short]) => `<a class="h8-app" href="${up}${app(id).href}"><img src="${up}assets/icons/${iconKey(app(id).logo)}.svg" alt="" width="52" height="52"><span><small>Riyeser</small><b>${esc(name)}</b></span><em>${esc(text)}</em><i class="h8-short">${esc(short)}</i></a>`).join('')}</div>
  <a class="h8m-free" href="${up}tools/">${rIcon('gift')}<span><b>Free Business Tools</b><small>Everyday tools to save time.</small></span>${rIcon('arrow')}</a>
</section>

<section class="rwrap h8-ind" aria-labelledby="ind-h">
  <div class="h8-ind-t"><h2 id="ind-h">Built for every type of business.</h2><p>Simple, flexible software for businesses everywhere.</p><a class="rbtn navy" href="${up}industries.html">Find My Setup ${rIcon('arrow')}</a></div>
  <ul class="h8-ind-grid">${HOME_IND.map(([id, name, text, photo, icon]) => `<li><a href="${up}industries/${id}.html"><img src="${up}assets/photos/${photo}" alt="" width="300" height="200" loading="lazy"><span class="h8-ind-ic">${rIcon(icon)}</span><b>${esc(name)}</b><span>${esc(text)}</span></a></li>`).join('')}</ul>
</section>

<section class="rwrap h8-banners">
  <div class="h8-free"><div><span class="h8-badge free">${rIcon('crown')}Free Tools</span><h2>Useful business tools. Completely free.</h2><p>Everyday tools to save time and get things done.</p></div>
    <ul class="h8-tools">${HOME_FREE.map(([id, label, logo]) => `<li><a href="${app(id).href}" target="_blank" rel="noopener"><img src="${up}assets/icons/${iconKey(logo)}.svg" alt="" width="44" height="44" loading="lazy"><span>${esc(label)}</span></a></li>`).join('')}</ul></div>
  <div class="h8-pro"><div><span class="h8-badge pro">${rIcon('crown')}Pro Tools</span><h2>More power for growing businesses.</h2><p>Advanced tools, extra features and greater control.</p><a class="rbtn white" href="${up}pro/">Explore Pro Tools ${rIcon('arrow')}</a></div>${ROCKET}</div>
</section>`;
}

// ---------------- products (catalogue) ----------------
export function productsBody(up) {
  return `<section class="rpage-hero"><div class="rwrap rph-in"><div><h1>Our products</h1><p>A complete range of tools and applications to help you work smarter, run your business and be more productive.</p></div>
  <img class="rph-shot" src="${up}assets/shots/central-home-900.webp" alt="Riyeser Central's home screen, with a tile for each program" width="900" height="422"></div>
  <div class="rwrap rcolsum">${COLLECTIONS.map((c) => { const n = inCollection(c.id).filter((p) => !p.hidden); const live = n.filter((p) => p.status === 'live').length;
    return `<a class="rcs c-${c.id}" href="${up}${c.href}">${colMark(c, up)}<b>${esc(c.name)}</b><small>${n.length} ${c.id === 'free' ? 'tools' : 'applications'}${live < n.length ? ` · ${live} available now` : ''}${c.id === 'free' ? ' · Always free' : ''}</small><span>${esc(c.blurb)}</span><em>Explore ${esc(c.name)} ${rIcon('arrow')}</em></a>`; }).join('')}</div></section>
<section class="rwrap rcat" aria-labelledby="cat-h"><h2 id="cat-h" class="sr-only">All products</h2>
  <div class="rcat-bar"><div class="rfield">${rIcon('search')}<label class="sr-only" for="cat-q">Search products</label><input id="cat-q" type="search" placeholder="Search by name or task" autocomplete="off" data-grid="cat-grid"></div>
  ${filterBar('cat-grid')}<label class="rcheck"><input type="checkbox" id="cat-live" data-grid="cat-grid"> Available now only</label><button type="button" class="rbtn ghost sm" id="cat-clear" data-grid="cat-grid">Clear filters</button></div>
  <p class="rcount" id="cat-grid-count" aria-live="polite"></p>
  <div class="rgrid" id="cat-grid">${PRODUCTS.filter((p) => !p.hidden && p.status === 'live').map((p) => productCard(p, up)).join('')}
    <h2 class="rsec-h full">Coming soon <small>(${PRODUCTS.filter((p) => !p.hidden && p.status === 'dev').length})</small></h2>${PRODUCTS.filter((p) => !p.hidden && p.status === 'dev').map((p) => productCard(p, up)).join('')}</div>
  <p class="rempty" id="cat-grid-empty" hidden>No products match. <button type="button" class="linkbtn" data-clear="cat-grid">Clear filters</button></p></section>`;
}

// ---------------- collection pages ----------------
export function collectionBody(c, up, extra = '') {
  const list = inCollection(c.id).filter((p) => !p.hidden);
  const live = list.filter((p) => p.status === 'live'), dev = list.filter((p) => p.status === 'dev');
  const price = c.id === 'free' ? 'Free forever' : `${usd(COLLECTION_PRICE[c.id])} a month for every ${c.name} program · ${PRICE.users_included} users included · +${usd(PRICE.extra_user)} per extra user`;
  return `<section class="rcoll-hero c-${c.id}"><div class="rwrap rch-in"><div>${colMark(c, up, ' big')}<h1>${esc(c.name)}</h1><p class="rch-tag">${esc(c.tagline)}</p><p>${esc(c.hero)}</p>
    <p class="rch-price">${esc(price)}</p>${c.id !== 'free' ? `<p class="rch-offer">Free for 90 days. Founding price for the first ${FOUNDING.places} businesses, for their first ${FOUNDING.months} months (then ${usd(COLLECTION_LIST[c.id])} a month). <a href="${up}pricing.html">See pricing</a></p>` : ''}</div>
    <div class="rch-logos" aria-hidden="true">${live.slice(0, 6).map((p) => logo(p, up, 64)).join('')}</div></div></section>
<section class="rwrap rcat"><div class="rcat-bar"><div class="rfield">${rIcon('search')}<label class="sr-only" for="q-${c.id}">Search ${esc(c.name)}</label><input id="q-${c.id}" type="search" placeholder="Search ${esc(c.name)}" autocomplete="off" data-grid="g-${c.id}"></div></div>
  <h2 class="rsec-h">${c.id === 'free' ? 'Open a tool' : 'Available now'} <small>(${live.length})</small></h2>
  <div class="rgrid" id="g-${c.id}">${live.map((p) => productCard(p, up)).join('')}
  ${dev.length ? `<h2 class="rsec-h full">Coming soon <small>(${dev.length})</small></h2>${dev.map((p) => productCard(p, up)).join('')}` : ''}</div>
  <p class="rempty" id="g-${c.id}-empty" hidden>Nothing matches. <a href="${up}products.html">See all products</a></p></section>${extra}`;
}

// ---------------- in-development product pages ----------------
export function devBody(p, up) {
  const c = colById(p.collection);
  const others = inCollection(p.collection).filter((x) => x.status === 'live' && !x.hidden).slice(0, 4);
  return `<section class="rdev"><div class="rwrap">
  <nav class="rcrumb" aria-label="Breadcrumb"><a href="${up}products.html">Products</a> › <a href="${up}${c.href}">${esc(c.name)}</a> › <span aria-current="page">${esc(p.name)}</span></nav>
  <div class="rdev-in"><div><div class="rdev-name">${logo(p, up, 72)}<h1>${esc(p.name)}</h1>${colPill(p)}</div>
    <p class="rdev-lead">${esc(p.summary)}</p>
    <div class="rnote"><b>In development.</b> ${esc(p.name)} isn't available yet, so there's no trial or price for it. This page shows what's planned; details may change before it's released.</div>
    <div class="rctas"><a class="rbtn primary" href="/link/?contact">Tell me when it's ready</a><a class="rbtn ghost" href="${up}${c.href}">See ${esc(c.name)} available now</a></div></div>
    ${p.photo ? `<img class="rdev-ph" src="${up}assets/photos/${p.photo}" alt="" width="560" height="380">` : `<div class="rdev-ph tint c-${p.collection}"><img src="${up}assets/icons/${iconKey(p.logo)}.svg" alt="" width="140" height="140"></div>`}</div>
  ${others.length ? `<h2 class="rsec-h">Available now in ${esc(c.name)}</h2><div class="rgrid">${others.map((x) => productCard(x, up)).join('')}</div>` : ''}
</div></section>`;
}

// ---------------- pricing (top of the pricing page) ----------------
export function pricingTop(up) {
  const plan = (cls, title, amount, per, lines, btn, href, note = '') => `<div class="rplan ${cls}"><h3>${title}</h3><div class="rplan-p"${amount != null ? ` data-m="${amount}"` : ''}>${amount == null ? '' : `<b>${usd(amount)}</b>`}<span>${per}</span>${amount ? '<a class="rstar" href="#founding" aria-label="How the founding price works">*</a>' : ''}</div>${note}
    <ul>${lines.map((l) => `<li>${rIcon('check')}${l}</li>`).join('')}</ul><a class="rbtn ${cls === 'c-free' ? 'ghost' : 'primary'}" href="${href}">${btn}</a></div>`;
  return `<section class="rprice-hero"><div class="rwrap"><h1>Simple, flexible pricing<i>.</i></h1><p>Choose the products that work for you. Start free, and upgrade when you need more.</p>
  <div class="rbill" role="group" aria-label="Billing"><button type="button" class="on" data-bill="m" aria-pressed="true">Monthly</button><button type="button" data-bill="y" aria-pressed="false">Yearly (2 months free)</button></div>
  <div class="roffer">${rIcon('tag')}<span><b>Founding price: the first ${FOUNDING.places} businesses get it for their first ${FOUNDING.months} months.</b> After that, Pro Tools is ${usd(COLLECTION_LIST.pro)} and Business Suite ${usd(COLLECTION_LIST.business)} a month.</span></div>
  <h2 class="sr-only">Plans</h2>
  <div class="rplans three">
    ${plan('c-free', 'Free Tools', 0, 'forever', [`All ${inCollection('free').filter((p) => p.status === 'live').length} free tools`, 'No account or card', 'Use them as often as you like'], 'Use Free Tools', `${up}tools/`)}
    ${plan('c-pro', 'Pro Tools', COLLECTION_PRICE.pro, '/month for all Pro Tools programs', ['Invoices, Accounting Basics, PDF, Documents and Estimate, plus 10 Windows programs coming soon: Assets, Inspect, Sign, Vault and more', `Then ${usd(COLLECTION_LIST.pro)} a month (or ${usd(COLLECTION_LIST.pro * 10)} a year) after your first ${FOUNDING.months} months`, `${PRICE.users_included} users included, +${usd(PRICE.extra_user)} per extra user`, 'Free for 90 days, no card'], 'Get Pro Tools', `/link/?signup&add=${PLANS[0].mods.join(',')}`, `<span class="rbadge">Founding price</span>`)}
    ${plan('c-business best', 'Business Suite', COLLECTION_PRICE.business, '/month for all Business Suite programs', ['Accounting Plus, Bookings, Link, Payroll and POS', `Then ${usd(COLLECTION_LIST.business)} a month (or ${usd(COLLECTION_LIST.business * 10)} a year) after your first ${FOUNDING.months} months`, `${PRICE.users_included} users included, +${usd(PRICE.extra_user)} per extra user`, `POS: ${PRICE.tills_included} registers, unlimited cashiers`], 'Get Business Suite', `/link/?signup&add=${PLANS[1].mods.join(',')}`, `<span class="rbadge">Founding price</span>`)}
  </div>
  <p class="rfine">All prices in US dollars, per business (not per person). <a href="#founding">*</a> Founding price for the first ${FOUNDING.places} businesses that pay, for their first ${FOUNDING.months} months, then ${usd(COLLECTION_LIST.pro)} a month (Pro Tools) and ${usd(COLLECTION_LIST.business)} a month (Business Suite). Yearly = pay for 10 months, get 12. POS: ${PRICE.tills_included} registers included, +${usd(PRICE.extra_till)} per extra register; multi-branch coming soon. Extra companies in Accounting: ${usd(PRICE.extra_company)} a month each.</p></div></section>`;
}

// ---------------- shared script ----------------
// Menus (click, hover on desktop, Escape returns focus), the phone menu, search, and catalogue filters.
export const RD_JS = `(function(){
function openHash(){var h=location.hash.slice(1),d=h&&document.getElementById(h);if(d&&d.tagName==='DETAILS'){d.open=true;setTimeout(function(){d.scrollIntoView({block:'center'})},0)}}openHash();addEventListener('hashchange',openHash);
var head=document.getElementById('rhead');if(!head)return;
var btns=[].slice.call(head.querySelectorAll('.rnav-btn'));
function closeAll(except){btns.forEach(function(b){if(b!==except){b.setAttribute('aria-expanded','false');var p=document.getElementById(b.getAttribute('aria-controls'));if(p)p.hidden=true}})}
btns.forEach(function(b){var p=document.getElementById(b.getAttribute('aria-controls'));
  var li=b.parentNode,t,h0=0;
  b.addEventListener('click',function(){if(Date.now()-h0<500)return;var o=b.getAttribute('aria-expanded')==='true';closeAll(b);b.setAttribute('aria-expanded',String(!o));p.hidden=o});
  if(matchMedia('(hover:hover) and (min-width:1101px)').matches){li.addEventListener('mouseenter',function(){clearTimeout(t);if(b.getAttribute('aria-expanded')!=='true')h0=Date.now();closeAll(b);b.setAttribute('aria-expanded','true');p.hidden=false});li.addEventListener('mouseleave',function(){t=setTimeout(function(){b.setAttribute('aria-expanded','false');p.hidden=true},180)})}});
document.addEventListener('keydown',function(e){if(e.key!=='Escape')return;var open=btns.filter(function(b){return b.getAttribute('aria-expanded')==='true'})[0];if(open){closeAll();open.focus()}if(!sd.hidden)closeSearch()});
document.addEventListener('click',function(e){if(!head.contains(e.target))closeAll()});
var mt=document.getElementById('rmenu-toggle');mt.addEventListener('click',function(){var o=head.classList.toggle('open');mt.setAttribute('aria-expanded',String(o));mt.setAttribute('aria-label',o?'Close menu':'Open menu')});
var sd=document.getElementById('rsearch'),sq=document.getElementById('rsearch-q'),sr=document.getElementById('rsearch-res'),sn=document.getElementById('rsearch-none'),so=document.getElementById('rsearch-open'),cat=[];
try{cat=JSON.parse(document.getElementById('rcat').textContent)}catch(e){}
function openSearch(){sd.hidden=false;sq.value='';run();sq.focus()}function closeSearch(){sd.hidden=true;so.focus()}
so.addEventListener('click',openSearch);document.getElementById('rsearch-close').addEventListener('click',closeSearch);sd.addEventListener('click',function(e){if(e.target===sd)closeSearch()});
function run(){var q=sq.value.trim().toLowerCase(),w=q.split(/\\s+/).filter(Boolean);sr.innerHTML='';if(!w.length){sn.hidden=true;return}
  var hits=cat.filter(function(p){var t=(p.n+' '+p.s+' '+p.t+' '+p.c).toLowerCase();return w.every(function(x){return t.indexOf(x)>=0})}).slice(0,8);
  hits.forEach(function(p){var l=document.createElement('li'),a=document.createElement('a');a.href=p.h;if(p.x){a.target='_blank';a.rel='noopener'}var i=document.createElement('img');i.src=p.l;i.alt='';i.width=32;i.height=32;var s=document.createElement('span'),b=document.createElement('b');b.textContent=p.n+(p.d?' (in development)':'');var m=document.createElement('small');m.textContent=p.c+' · '+p.s;s.appendChild(b);s.appendChild(m);a.appendChild(i);a.appendChild(s);l.appendChild(a);sr.appendChild(l)});
  sn.hidden=hits.length>0}
sq.addEventListener('input',run);sq.addEventListener('keydown',function(e){if(e.key==='Enter'){var a=sr.querySelector('a');if(a)a.click()}});
// catalogue grids: tabs, search box, "available now", clear
function grid(id){var g=document.getElementById(id);if(!g)return;var tabs=document.querySelector('.rtabs[data-for="'+id+'"]'),q=document.querySelector('input[type=search][data-grid="'+id+'"]'),live=document.querySelector('input[type=checkbox][data-grid="'+id+'"]'),feat=(g.dataset.featured||'').split(',').filter(Boolean),f='all';
  function draw(){var t=q?q.value.trim().toLowerCase():'',n=0;[].slice.call(g.querySelectorAll('.rcard')).forEach(function(c){var ok=(f==='all'||c.dataset.col===f)&&(!t||c.dataset.text.indexOf(t)>=0)&&(!live||!live.checked||c.dataset.dev==='0');
    if(feat.length&&f==='all'&&!t)ok=c.dataset.feat==='1';
    if(feat.length&&f!=='all'&&ok){n++;if(n>10)ok=false}else if(ok)n++;c.hidden=!ok});
    [].slice.call(g.querySelectorAll('.rsec-h')).forEach(function(h){var x=h.nextElementSibling,any=false;while(x&&!x.classList.contains('rsec-h')){if(!x.hidden)any=true;x=x.nextElementSibling}h.hidden=!any});
    var e=document.getElementById(id+'-empty');if(e)e.hidden=!!g.querySelector('.rcard:not([hidden])');var cnt=document.getElementById(id+'-count');if(cnt)cnt.textContent=g.querySelectorAll('.rcard:not([hidden])').length+' products'}
  if(tabs)[].slice.call(tabs.querySelectorAll('.rtab')).forEach(function(b){b.addEventListener('click',function(){f=b.dataset.f;[].slice.call(tabs.querySelectorAll('.rtab')).forEach(function(x){x.classList.toggle('on',x===b);x.setAttribute('aria-pressed',String(x===b))});draw()})});
  if(q)q.addEventListener('input',draw);if(live)live.addEventListener('change',draw);
  [].slice.call(document.querySelectorAll('[data-grid="'+id+'"]#cat-clear,[data-clear="'+id+'"]')).forEach(function(b){b.addEventListener('click',function(){f='all';if(q)q.value='';if(live)live.checked=false;if(tabs)[].slice.call(tabs.querySelectorAll('.rtab')).forEach(function(x,i){x.classList.toggle('on',!i);x.setAttribute('aria-pressed',String(!i))});draw()})});
  draw()}
[].slice.call(document.querySelectorAll('.rgrid[id]')).forEach(function(g){grid(g.id)});
// pricing: monthly / yearly
var bill=document.querySelector('.rbill');if(bill){[].slice.call(bill.querySelectorAll('button')).forEach(function(b){b.addEventListener('click',function(){var y=b.dataset.bill==='y';[].slice.call(bill.querySelectorAll('button')).forEach(function(x){x.classList.toggle('on',x===b);x.setAttribute('aria-pressed',String(x===b))});
  [].slice.call(document.querySelectorAll('.rplan-p[data-m]')).forEach(function(p){var m=+p.dataset.m,v=y?m*10:m;p.querySelector('b').textContent='US$'+v;var s=p.querySelector('span');if(!s.dataset.o)s.dataset.o=s.textContent;s.textContent=m===0?s.dataset.o:(y?s.dataset.o.replace('/month','/year'):s.dataset.o)})})})}
})();`;
