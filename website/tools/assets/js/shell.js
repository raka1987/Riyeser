// Shared page shell: header, sidebar, footer, toasts, dialogs, downloads and busy-state helpers.
import { TOOLS, iconSvg, toolBySlug, HOSTED_TOOLS, appIcon, HOW_TO } from './tools-registry.js';
import { esc } from './lib/sanitize.js';

/** Base URL of the /tools app, derived from this file's location so the app can be mounted anywhere. */
export const BASE = new URL('../../', import.meta.url).pathname; // e.g. "/tools/"
export const asset = (p) => BASE + 'assets/' + p;
export const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  infinity: '<path d="M7 8a4 4 0 1 0 0 8c3 0 7-8 10-8a4 4 0 1 1 0 8c-3 0-7-8-10-8z"/>',
  download: '<path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3"/>',
  print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  device: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  upload: '<path d="M12 21V9m0 0-4 4m4-4 4 4M4 7V4h16v3"/>',
  file: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  rotate: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
};
export const icon = (name, size = 20) => iconSvg(ICONS[name] || '', size);

// ---------- Recent tools (stored locally) ----------
const RECENT_KEY = 'rft.recent';
export function recentTools() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((s) => toolBySlug(s)); } catch { return []; }
}
function recordRecent(slug) {
  try {
    const list = [slug, ...recentTools().filter((s) => s !== slug)].slice(0, 5);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch { /* storage may be blocked */ }
}

// ---------- Shell ----------
export function mountShell({ tool = null, title = '' } = {}) {
  const main = document.querySelector('main');
  if (!main) throw new Error('Page needs a <main> element');
  main.id = main.id || 'main';
  main.classList.add('main');
  main.tabIndex = -1;
  if (tool) recordRecent(tool);
  let t = tool && toolBySlug(tool);
  // Privacy and Terms opened from an installed tool's menu (?for=<tool>) stay in that tool's program window.
  const forTool = !t && appFrame() && toolBySlug(new URLSearchParams(location.search).get('for') || '');
  if (forTool && !forTool.hosted) t = forTool;
  setupApp(t && !t.hosted ? t : null);
  if (t && !document.title) document.title = `${t.name} — ${t.sub} | Riyeser Free Tools`;
  else if (title && !document.title) document.title = `${title} | Riyeser Free Tools`;

  const skip = el('a', { class: 'skip-link', href: '#' + main.id }, 'Skip to content');
  const header = el('header', { class: 'site-header' });
  // Each browser tool stands on its own, online or installed: no list of the other tools, no shared tools search.
  const single = !!(t && !t.hosted);
  // Downloaded (installed) tool: the same program window as Bookings, POS, Invoices and the Pro Tools.
  if (single && appFrame()) return mountAppFrame(t, main, skip);
  if (single) {
    document.documentElement.classList.add('single-tool');
    if (document.title.endsWith('| Riyeser Free Tools')) document.title = document.title.replace('| Riyeser Free Tools', '| Riyeser');
    header.classList.add('popup-head');
    header.innerHTML = `
    <span class="tool-badge">${appIcon(t.slug, BASE, 32)}<b>${esc(t.name)}</b><span class="tb-sub">${esc(t.sub)}</span></span>
    <div class="header-right">
      <a class="btn sm ghost" href="${BASE}${t.slug}/help/">Help</a>
      <button type="button" class="btn sm primary" id="install-app">${icon('download', 16)} Download app</button>
      <button type="button" class="close-x" id="close-tool" aria-label="Close ${esc(t.name)}" title="Close">${icon('close', 22)}</button>
    </div>`;
    main.classList.add('single');
    const footer = el('footer', { class: 'site-footer powered' });
    footer.innerHTML = `<a class="powered-by" href="https://riyeser.com/" target="${isInstalled() ? '_blank' : '_self'}" rel="noopener">
        <span class="pb-label">Powered by</span><img src="${asset('img/logo.svg')}" alt="Riyeser" width="112" height="35"><span class="pb-tag">Your Business. Your Software.</span></a>
      <p class="pb-text">${esc(t.name)} is free from Riyeser — small-business software for invoicing, accounting, payroll, bookings and point of sale. <a href="/programs.html" target="${isInstalled() ? '_blank' : '_self'}" rel="noopener">See all Riyeser programs</a></p>
      <nav aria-label="Footer"><a href="${BASE}${t.slug}/help/">Help</a><a href="${BASE}privacy/">Privacy</a><a href="${BASE}terms/">Terms</a><a href="${BASE}accessibility/">Accessibility</a><span>© ${new Date().getFullYear()} Riyeser</span></nav>`;
    main.after(footer);
    // "You can download this too": a clear panel under the tool's heading (hidden once installed).
    queueMicrotask(() => {
      const head = document.querySelector('.tool-head'); if (!head) return;
      const how = HOW_TO[t.slug];
      if (how) {
        const box = el('details', { class: 'how-to', open: '' });
        box.innerHTML = `<summary><b>What ${esc(t.name)} does and how to use it</b></summary>
          <p class="how-what">${esc(how.what)}</p>
          <ol class="how-steps">${how.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
          <p class="how-more"><a href="${BASE}${t.slug}/help/">More help and tips</a></p>`;
        head.after(box);
      }
      if (isInstalled()) return;
      const panel = el('section', { class: 'download-panel', 'aria-labelledby': 'dl-h' });
      panel.innerHTML = `${appIcon(t.slug, BASE, 52)}
        <div class="dp-text"><h2 id="dl-h">Download ${esc(t.name)} — free</h2>
          <p>Use it here online, or download it as an app for your computer or phone. It opens with its own icon, just like a program, and works without internet. No account, nothing to pay.</p></div>
        <button type="button" class="btn primary" id="dl-app">${icon('download', 18)} Download free app</button>`;
      (document.querySelector('.how-to') || head).after(panel);
      panel.querySelector('#dl-app').addEventListener('click', () => (canPromptInstall() ? installApp() : installHelp(t)));
    });
    document.body.prepend(skip, header);
    document.body.append(el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
    header.querySelector('#install-app').addEventListener('click', () => (canPromptInstall() ? installApp() : installHelp(t)));
    wireClose(header.querySelector('#close-tool'));
    onInstallChange(() => { header.querySelector('#install-app').hidden = isInstalled(); document.querySelector('.download-panel')?.toggleAttribute('hidden', isInstalled()); });
    return { main, tool: t };
  }
  if (!HOSTED_TOOLS) {
    document.documentElement.classList.add('single-tool');
    header.classList.add('popup-head');
    header.innerHTML = `
    <a class="logo" href="/" aria-label="Riyeser home"><img src="${asset('img/logo.svg')}" alt="Riyeser" width="96" height="30"></a>
    <div class="header-right"><button type="button" class="close-x" id="close-tool" aria-label="Close" title="Close">${icon('close', 22)}</button></div>`;
    main.classList.add('single');
    const footer = el('footer', { class: 'site-footer powered' });
    footer.innerHTML = `<a class="powered-by" href="/"><span class="pb-label">Powered by</span><img src="${asset('img/logo.svg')}" alt="Riyeser" width="112" height="35"><span class="pb-tag">Your Business. Your Software.</span></a>
      <nav aria-label="Footer"><a href="/programs.html">Riyeser programs</a><a href="${BASE}privacy/">Privacy</a><a href="${BASE}terms/">Terms</a><a href="${BASE}accessibility/">Accessibility</a><span>© ${new Date().getFullYear()} Riyeser</span></nav>`;
    main.after(footer);
    document.body.prepend(skip, header);
    document.body.append(el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
    wireClose(header.querySelector('#close-tool'));
    return { main, tool: t };
  }
  header.innerHTML = `
    <button class="icon-btn menu-toggle" type="button" aria-label="Open tools menu" aria-expanded="false" aria-controls="tools-sidebar">${icon('menu', 22)}</button>
    <a class="logo" href="/" aria-label="Riyeser home"><img src="${asset('img/logo.svg')}" alt="Riyeser" width="96" height="30"></a>
    <nav class="site-nav" aria-label="Primary">
      <a href="/programs.html">Programs</a>
      <a href="/pricing.html">Pricing</a>
      <a href="${BASE}" ${!tool ? 'aria-current="page"' : 'class="active"'}>Free Tools</a>
      <a href="${BASE}help/">Help</a>
    </nav>
    <div class="header-right">
      <form class="header-search" role="search" action="${BASE}" method="get">
        <label class="sr-only" for="hdr-q">Search tools</label>
        ${icon('search', 18)}
        <input id="hdr-q" name="q" type="search" placeholder="Search tools" autocomplete="off">
      </form>
      <button type="button" class="btn sm" id="install-app" hidden>${icon('download', 16)} Install ${t && !t.hosted ? esc(t.name) : 'app'}</button>
      ${HOSTED_TOOLS ? `<a class="icon-btn" href="${BASE}account/" aria-label="Free account">${icon('user', 20)}</a>` : ''}
    </div>`;
  const sidebar = el('aside', { class: 'sidebar', id: 'tools-sidebar', 'aria-label': 'Free tools' });
  sidebar.innerHTML = `<h2>Free Tools</h2><nav aria-label="Tools">` + TOOLS.map((x) => `
      <a class="side-link" href="${BASE}${x.slug}/" ${x.slug === tool ? 'aria-current="page"' : ''}>
        <span class="ico">${iconSvg(x.icon, 22)}</span>
        <span><b>${esc(x.name)}</b><span>${esc(x.sub)}</span></span>
      </a>`).join('') + `</nav><div class="side-sep"></div>
      <a class="side-link" href="${BASE}help/"><span class="ico">${icon('help', 22)}</span><span><b>Help &amp; guides</b></span></a>
      <a class="side-link" href="${BASE}privacy/"><span class="ico">${icon('shield', 22)}</span><span><b>Privacy</b></span></a>`;
  const layout = el('div', { class: 'layout' });
  main.replaceWith(layout);
  layout.append(sidebar, main);
  const footer = el('footer', { class: 'site-footer' });
  footer.innerHTML = `<span>© ${new Date().getFullYear()} Riyeser. Free tools — no watermarks, no subscription.</span>
    <nav aria-label="Footer"><a href="/">Riyeser software</a><a href="${BASE}privacy/">Privacy</a><a href="${BASE}terms/">Terms</a><a href="${BASE}accessibility/">Accessibility</a><a href="${BASE}help/">Support</a></nav>`;
  layout.after(footer);
  document.body.prepend(skip, header);
  document.body.append(el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));

  // Mobile menu
  const toggle = header.querySelector('.menu-toggle');
  let scrim = null;
  const setOpen = (open) => {
    sidebar.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close tools menu' : 'Open tools menu');
    toggle.innerHTML = icon(open ? 'close' : 'menu', 22);
    if (open) { scrim = el('div', { class: 'scrim' }); scrim.onclick = () => setOpen(false); document.body.append(scrim); sidebar.querySelector('a')?.focus(); }
    else { scrim?.remove(); scrim = null; }
  };
  toggle.addEventListener('click', () => setOpen(!sidebar.classList.contains('open')));
  const ib = header.querySelector('#install-app');
  ib.addEventListener('click', () => installApp());
  onInstallChange(() => { ib.hidden = !canPromptInstall(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sidebar.classList.contains('open')) { setOpen(false); toggle.focus(); } });
  return { main, tool: t };
}

/** Program window (installed app, or ?app to preview it in a browser tab). */
export const appFrame = () => isInstalled() || /[?&]app(=|&|$)/.test(location.search);

/**
 * The installed tool's window, laid out like every Riyeser program (house design: rpro/static/app.css + pro.css in
 * riyeser-pro-tools, the same as Bookings, POS and Invoices): a white menu on the left with the Riyeser wordmark, the
 * program's icon and name over "Riyeser Free Tools", a coloured edge at the top, and a top bar with the status pill and Help.
 */
function mountAppFrame(t, main, skip) {
  const root = document.documentElement;
  root.classList.add('single-tool', 'app-frame');
  root.style.setProperty('--edge', t.color || '#0b5cff');
  if (document.title.includes('| Riyeser')) document.title = `Riyeser ${t.name.replace(/^Riyeser /, '')}`;
  const page = (location.pathname.match(/\/(help|privacy|terms|accessibility)\//) || [])[1] || 'home';
  const short = t.name.replace(/^Riyeser /, '');
  const preview = !isInstalled(); // ?app in a browser tab: keep the program window as you click around
  const q = (own) => { const p = [preview ? 'app' : '', own ? '' : `for=${t.slug}`].filter(Boolean).join('&'); return p ? '?' + p : ''; };
  const keep = q(true);
  const link = (href, label, ic, on, ext, own = true) => `<a class="home${on ? ' on' : ''}" href="${href}${ext ? '' : q(own)}"${on ? ' aria-current="page"' : ''}${ext ? ' target="_blank" rel="noopener"' : ''}>${ic}<span>${esc(label)}</span></a>`;
  const side = el('aside', { class: 'side', id: 'side', 'aria-label': 'Main menu' });
  side.innerHTML = `
    <a class="wm" href="${BASE}${t.slug}/${keep}" aria-label="${esc(t.name)} home"><img src="${asset('img/logo.svg')}" width="110" height="34" alt="Riyeser"></a>
    <a class="brand" href="${BASE}${t.slug}/${keep}">${appIcon(t.slug, BASE, 34)}<div>${esc(short)}<small><span class="ed-pill">Free</span>Riyeser Free Tools</small></div></a>
    <nav aria-label="${esc(short)}">
      ${link(`${BASE}${t.slug}/`, short, iconSvg(t.icon, 18), page === 'home')}
      ${link(`${BASE}${t.slug}/help/`, 'Help', icon('help', 18), page === 'help')}
      <div class="side-sep"></div>
      ${link(`${BASE}privacy/`, 'Privacy', icon('shield', 18), page === 'privacy', false, false)}
      ${link(`${BASE}terms/`, 'Terms', icon('file', 18), page === 'terms', false, false)}
      ${link('https://riyeser.com/programs.html', 'Riyeser programs', icon('grid', 18), false, true)}
    </nav>
    <div class="side-foot"><b>Free forever</b> · no account, nothing uploaded.<br>Works without internet.</div>`;
  const top = el('header', { class: 'top' });
  top.innerHTML = `<button class="menu-btn" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="side">${icon('menu', 20)}</button>
    <div class="co">Free ${esc(t.sub)}</div>
    <span class="lic-pill ok">Free forever</span>
    <a class="tlink" href="${BASE}${t.slug}/help/${keep}">Help</a>
    <button type="button" class="btn sm" id="install-app" hidden>${icon('download', 16)} Install</button>`;
  const appMain = el('div', { class: 'app-main' });
  const content = el('div', { class: 'content' });
  const layout = el('div', { class: 'app-layout' });
  main.replaceWith(layout);
  main.classList.add('single');
  content.append(main);
  appMain.append(top, content);
  const scrim = el('div', { class: 'scrim' });
  layout.append(side, appMain, scrim);
  document.body.prepend(skip);
  document.body.append(el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
  // Menu on small windows and phones
  const btn = top.querySelector('.menu-btn');
  const setOpen = (open) => { root.classList.toggle('side-open', open); btn.setAttribute('aria-expanded', String(open)); btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); if (open) side.querySelector('a')?.focus(); };
  btn.addEventListener('click', () => setOpen(!root.classList.contains('side-open')));
  scrim.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root.classList.contains('side-open')) { setOpen(false); btn.focus(); } });
  // Previewed in a browser tab (?app): it can still be installed from here.
  const ib = top.querySelector('#install-app');
  ib.addEventListener('click', () => installApp());
  onInstallChange(() => { ib.hidden = isInstalled() || !canPromptInstall(); });
  // The tool's own heading becomes a program page heading: eyebrow, title and one line, no website extras.
  queueMicrotask(() => {
    const head = document.querySelector('.tool-head');
    if (head && !head.querySelector('.eyebrow')) {
      head.querySelector('.tool-title')?.insertAdjacentHTML('afterbegin', '<p class="eyebrow">Riyeser Free Tools</p>');
      const h1 = head.querySelector('h1'); if (h1) h1.textContent = short;
    }
    const how = HOW_TO[t.slug];
    if (head && how && !document.querySelector('.how-to')) {
      const box = el('details', { class: 'how-to' });
      box.innerHTML = `<summary><b>How to use ${esc(short)}</b></summary><p class="how-what">${esc(how.what)}</p>
        <ol class="how-steps">${how.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`;
      head.after(box);
    }
  });
  return { main, tool: t };
}

/** The X in a tool's window: closes the tab the website opened it in, or goes back to the website. */
function wireClose(btn) {
  if (!btn) return;
  if (isInstalled()) { btn.hidden = true; return; } // the installed app has its own window close button
  btn.addEventListener('click', () => {
    try { window.close(); } catch {}
    // Still open (not a tab the website opened): go back to the page they came from on riyeser.com, or the programs page.
    setTimeout(() => {
      let back = '/tools/';
      try { const r = new URL(document.referrer); if (r.origin === location.origin && !r.pathname.startsWith(BASE)) back = r.href; } catch {}
      location.href = back;
    }, 150);
  });
}

/** Standard tool heading with icon and benefit pills. */
export function toolHeader(slug, pills = []) {
  const t = toolBySlug(slug);
  const defaults = [
    { i: 'bolt', b: 'Free to use', s: 'No paid account' },
    { i: 'device', b: 'Private', s: 'Runs on your device' },
  ];
  const ps = pills.length ? pills : defaults;
  return `<div class="tool-head">
    ${t.hosted ? `<div class="tool-icon">${iconSvg(t.icon, 30)}</div>` : `<div style="flex:none">${appIcon(slug, BASE, 56)}</div>`}
    <div class="tool-title"><h1>${esc(t.name)}</h1><p class="sub">Free ${esc(t.sub)}</p><p class="desc">${esc(t.desc)}</p></div>
    <div class="pills">${ps.map((p) => `<div class="pill">${icon(p.i, 20)}<b>${esc(p.b)}</b><span>${esc(p.s)}</span></div>`).join('')}
      <a class="pill" href="${BASE}${slug}/help/" style="text-decoration:none;color:inherit">${icon('help', 20)}<b>Help</b><span>Guide &amp; tips</span></a></div>
  </div>`;
}

// ---------- Installable app + offline use (manifest.webmanifest + sw.js) ----------
let deferredPrompt = null; const installListeners = new Set();
const notify = () => installListeners.forEach((f) => f());
export const onInstallChange = (f) => { installListeners.add(f); f(); };
export const canPromptInstall = () => !!deferredPrompt;
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const platform = () => (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : /android/i.test(navigator.userAgent) ? 'android' : 'desktop');
/** Each tool is its own installable app: own manifest, icon and offline copy (built by scripts/build-sw.mjs). */
function setupApp(tool) {
  if (tool && !document.querySelector('link[rel=manifest]')) {
    document.head.append(el('link', { rel: 'manifest', href: `${BASE}${tool.slug}/manifest.webmanifest` }), el('meta', { name: 'theme-color', content: '#0a1a4f' }),
      el('link', { rel: 'apple-touch-icon', href: asset(`img/apps/tool-${tool.slug}-192.png`) }), el('meta', { name: 'apple-mobile-web-app-title', content: tool.name.replace('Riyeser ', 'Riyeser ') }),
      el('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' }));
  }
  // Installed tool: show only that tool (no menu of the other tools), so each app stands on its own.
  if (tool && isInstalled()) document.documentElement.classList.add('app-standalone');
  if (tool && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register(BASE + 'sw.js', { scope: BASE, updateViaCache: 'none' })
      .then((reg) => { reg.update().catch(() => {}); return reg; })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => reg.active?.postMessage({ type: 'cache-tool', slug: tool.slug })) // keep an offline copy of this tool only
      .catch((e) => console.warn('[offline] not available', e));
  }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; notify(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; notify(); toast(`${tool ? tool.name : 'The app'} is installed. Open it from your apps — it works without internet.`); });
}
/** Install instructions for one tool on browsers without an install prompt (iPhone/iPad, Safari, Firefox). */
export function installHelp(t) {
  const how = {
    ios: `In Safari, tap the <b>Share</b> button, then <b>Add to Home Screen</b>, then <b>Add</b>.`,
    android: `In Chrome, open the <b>⋮</b> menu and choose <b>Install app</b> (or <b>Add to Home screen</b>).`,
    desktop: `In <b>Chrome</b> or <b>Edge</b>, click the install icon at the right of the address bar. In <b>Safari on Mac</b>, choose File › Add to Dock. Firefox can't install apps — the tool still works here online.`,
  }[platform()];
  const d = el('dialog', { 'aria-labelledby': 'ih' });
  d.innerHTML = `<div class="dlg-body"><div class="row" style="margin-bottom:8px">${appIcon(t.slug, BASE, 44)}<h2 id="ih" style="margin:0">Download ${esc(t.name)}</h2></div>
    <p>${how}</p><p class="small muted">Only ${esc(t.name)} is added — it opens on its own with its own icon and works without internet. Free, no account.</p></div>
    <div class="dlg-actions"><button class="btn primary" type="button">OK</button></div>`;
  document.body.append(d);
  d.querySelector('button').onclick = () => { d.close(); d.remove(); };
  d.addEventListener('cancel', () => d.remove());
  d.showModal();
}
export async function installApp() {
  if (!deferredPrompt) { location.href = BASE + 'help/#install'; return; }
  deferredPrompt.prompt();
  await deferredPrompt.userChoice.catch(() => null);
  deferredPrompt = null; notify();
}

// ---------- DOM helpers ----------
export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function toast(message, { type = 'info', action = null, timeout = 4500 } = {}) {
  const host = $('.toasts') || document.body;
  const t = el('div', { class: `toast ${type === 'error' ? 'error' : ''}`, role: type === 'error' ? 'alert' : 'status' }, message);
  if (action) {
    const b = el('button', { type: 'button' }, action.label);
    b.onclick = () => { action.onClick(); t.remove(); };
    t.append(b);
  }
  host.append(t);
  setTimeout(() => t.remove(), action ? Math.max(timeout, 7000) : timeout);
  return t;
}

/** Accessible confirm dialog. Resolves true/false. */
export function confirmDialog({ title, body = '', confirm = 'Confirm', cancel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const d = el('dialog', { 'aria-labelledby': 'dlg-t' });
    d.innerHTML = `<div class="dlg-body"><h2 id="dlg-t">${esc(title)}</h2><p class="muted">${esc(body)}</p></div>
      <div class="dlg-actions"><button class="btn" value="cancel" type="button">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" value="ok" type="button">${esc(confirm)}</button></div>`;
    document.body.append(d);
    const done = (v) => { d.close(); d.remove(); resolve(v); };
    d.querySelector('[value=cancel]').onclick = () => done(false);
    d.querySelector('[value=ok]').onclick = () => done(true);
    d.addEventListener('cancel', (e) => { e.preventDefault(); done(false); });
    d.showModal();
    d.querySelector('[value=cancel]').focus();
  });
}

/** Prompt dialog with a text input. Resolves string or null. */
export function promptDialog({ title, label, value = '', confirm = 'Save', type = 'text' }) {
  return new Promise((resolve) => {
    const d = el('dialog', { 'aria-labelledby': 'dlg-t' });
    d.innerHTML = `<form method="dialog"><div class="dlg-body"><h2 id="dlg-t">${esc(title)}</h2>
      <label for="dlg-in">${esc(label)}</label><input id="dlg-in" type="${type}" value="${esc(value)}" required maxlength="200"></div>
      <div class="dlg-actions"><button class="btn" type="button" data-x>Cancel</button><button class="btn primary" type="submit">${esc(confirm)}</button></div></form>`;
    document.body.append(d);
    const inp = d.querySelector('input');
    const done = (v) => { d.close(); d.remove(); resolve(v); };
    d.querySelector('[data-x]').onclick = () => done(null);
    d.querySelector('form').onsubmit = (e) => { e.preventDefault(); const v = inp.value.trim(); if (v) done(v); };
    d.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
    d.showModal(); inp.select();
  });
}

/** Trigger a download; revokes the object URL afterwards. */
export function download(data, filename, mime = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * The programs' printed-document look (header, tables, footer) for printDoc: the business top left, the title in the
 * accent colour top right with the date, a rule under both, grey-capital table headings, and a ruled footer with
 * "Page X of Y" in the page margin (repeated on every sheet).
 */
export function docPrintCss(footer = 'Made with Riyeser Free Tools · riyeser.com') {
  const f = String(footer).replace(/["\\]/g, '').replace(/[\r\n]+/g, ' ');
  return `
  @page { size: auto; margin: 16mm 16mm 20mm;
    @bottom-left { content: "${f}"; font: 8pt "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif; color: #5b6780; border-top: 0.6pt solid #e2e6ec; vertical-align: top; padding-top: 2mm; }
    @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif; color: #5b6780; border-top: 0.6pt solid #e2e6ec; vertical-align: top; padding-top: 2mm; } }
  #print-area .pdoc { font: 10.5pt/1.5 "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif; color: #0f1d3d; }
  #print-area .brand-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; padding-bottom: 12px; margin-bottom: 18px; border-bottom: 2px solid #102344; }
  #print-area .bh-biz { flex: 1 1 55%; min-width: 0; overflow-wrap: anywhere; } #print-area .bh-name { font-size: 13pt; font-weight: 700; }
  #print-area .bh-lines, #print-area .bh-meta span { color: #5b6780; } #print-area .bh-lines { font-size: 9.5pt; }
  #print-area .bh-doc { flex: 0 1 45%; text-align: right; overflow-wrap: anywhere; }
  #print-area .bh-doc h1 { font-size: 19pt; color: #102344; margin: 0 0 4px; line-height: 1.15; } #print-area .bh-meta { font-size: 9.5pt; }
  #print-area table { border-collapse: collapse; width: 100%; margin: 6px 0 12px; }
  #print-area th, #print-area td { border: 0; border-bottom: 1px solid #e2e6ec; padding: 5px 7px; text-align: left; vertical-align: top; }
  #print-area tr:first-child > * { border-top: 1px solid #e2e6ec; }
  #print-area th { background: #f7f8fa; color: #5b6780; font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
  #print-area thead { display: table-header-group; } #print-area tr { break-inside: avoid; }`;
}

/**
 * Print without a pop-up window (they can be blocked): the document goes into a print-only area of this page, and
 * while it prints everything else, the website or program window around the tool included, is hidden
 * (tools.css html.rft-printing). Works the same in a browser tab and in the installed app.
 * @param {{html:string, css?:string, title?:string}} doc  html is trusted markup built by the tool (escape user text).
 */
export async function printDoc({ html, css = '', title = '' }) {
  let area = document.getElementById('print-area');
  if (!area) { area = el('div', { id: 'print-area', 'aria-hidden': 'true' }); document.body.append(area); }
  area.innerHTML = `<style>${css}</style>${html}`;
  const imgs = [...area.querySelectorAll('img')];
  await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
  await Promise.all(imgs.map((i) => i.decode?.().catch(() => {})));
  const root = document.documentElement; const was = document.title;
  if (title) document.title = title; // browsers suggest it as the name when saving as PDF
  root.classList.add('rft-printing');
  let cleaned = false;
  const done = () => { if (cleaned) return; cleaned = true; root.classList.remove('rft-printing'); document.title = was; area.innerHTML = ''; };
  window.addEventListener('afterprint', done, { once: true });
  window.print();
}

/** Ctrl+P (Cmd+P on a Mac) prints the tool's own document while `when()` is true; otherwise the browser prints as usual. */
export function onPrintKey(fn, when = () => true) {
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'p' || e.repeat || !when()) return;
    e.preventDefault(); fn();
  }, true);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); return true; }
  catch {
    const ta = el('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text; document.body.append(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove();
    toast(ok ? 'Copied to clipboard' : 'Copy failed — select and copy manually', { type: ok ? 'info' : 'error' });
    return ok;
  }
}

/**
 * Run an async action with the button disabled (prevents duplicate submissions) and a spinner.
 * Errors are shown as a toast with a Retry action; input is left untouched.
 */
export async function busy(button, fn, { label = 'Working…', retry = true } = {}) {
  if (button?.dataset.busy === '1') return undefined;
  const original = button?.innerHTML;
  if (button) { button.dataset.busy = '1'; button.disabled = true; button.setAttribute('aria-busy', 'true'); button.innerHTML = `<span class="spinner" aria-hidden="true"></span>${esc(label)}`; }
  try { return await fn(); }
  catch (e) {
    if (e?.name === 'AbortError') { toast('Cancelled'); return undefined; }
    console.error(e);
    toast(e?.message || 'Something went wrong.', { type: 'error', action: retry ? { label: 'Retry', onClick: () => busy(button, fn, { label, retry }) } : null });
    return undefined;
  } finally {
    if (button) { button.dataset.busy = '0'; button.disabled = false; button.removeAttribute('aria-busy'); button.innerHTML = original; }
  }
}

export function fieldError(input, message) {
  const wrap = input.closest('.field') || input.parentElement;
  let err = wrap.querySelector('.err');
  if (!message) { input.removeAttribute('aria-invalid'); err?.remove(); return; }
  if (!err) { err = el('div', { class: 'err', id: (input.id || 'f') + '-err' }); wrap.append(err); }
  err.textContent = message;
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', err.id);
}

/** Paper size for the visitor's region: Letter in North America and a few others, A4 elsewhere. */
export function localPaper() {
  const region = (new Intl.Locale(navigator.language || 'en').maximize().region || '').toUpperCase();
  return ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'GT', 'PR'].includes(region) ? 'Letter' : 'A4';
}
export const userLocale = () => navigator.language || 'en';

export function fmtBytes(n) {
  if (n == null) return '';
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i && n < 10 ? 1 : 0)} ${u[i]}`;
}
export function fmtDate(iso, opts = { dateStyle: 'medium', timeStyle: 'short' }) {
  try { return new Intl.DateTimeFormat(undefined, opts).format(new Date(iso)); } catch { return iso; }
}
/** Safe-ish filename from user text. */
export const slugName = (s, fallback = 'file') => (String(s || '').replace(/[^\w\- .()]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || fallback);

/** Wire a drop zone + hidden file input. */
export function dropzone(zone, input, onFiles) {
  // NOTE: keep `input` outside `zone` so the synthetic click does not bubble back into the zone.
  zone.addEventListener('click', () => input.click());
  zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]); });
  input.addEventListener('change', () => { if (input.files.length) onFiles([...input.files]); input.value = ''; });
}
