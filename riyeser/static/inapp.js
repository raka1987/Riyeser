/* Print and view inside the app window (POS 2.11.1; the app window's X, POS 2.11.2).
   The Riyeser programs run in an app window (pywebview). A link that opens a new window (target="_blank", or
   window.open) is handed to the computer's default web browser, which isn't signed in: a receipt opened the browser at
   the sign-in page. So links to Riyeser's own pages never leave the app:
     * a[data-print] and RiyeserInApp.print(url): load the page in a hidden frame; the page prints itself (receipts,
       dockets, X/Z reports) or is printed from here.
     * a[data-inapp], and any other internal link with a target (PDFs, payslips, job sheets, photos): an in-app viewer
       with Print, Save a copy and Close.
   Links to other websites (riyeser.com, maps) still open in the web browser, as they should. */
(function () {
  if (window.RiyeserInApp) return;
  const internal = href => { try { const u = new URL(href, location.href); return u.origin === location.origin; } catch (e) { return false; } };
  // The app window (riyeser/desktop.py) is told when a print box is showing, so that its X closes the print box and
  // not the program (POS 2.11.2). Works from this window and from frames in it.
  const api = () => { try { const p = (window.top || window).pywebview; return p && p.api; } catch (e) { return null; } };
  function tell(on) { try { const a = api(); if (a && a.printing) a.printing(!!on); } catch (e) { /* not the app */ } }
  function watchPrint(w) {
    try { if (!w || w.__riyeserPrintWatch) return; w.__riyeserPrintWatch = true;
      w.addEventListener('beforeprint', () => tell(true)); w.addEventListener('afterprint', () => tell(false)); } catch (e) { /* not ours */ }
  }
  watchPrint(window);
  let frame = null;
  function print(url) {
    if (frame) frame.remove();
    frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1; frame.title = 'Printing';
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    frame.dataset.inappPrint = url;
    frame.addEventListener('load', () => {
      let w = null; try { w = frame.contentWindow; } catch (e) { /* not ours */ }
      if (!w) return;
      watchPrint(w);
      // our print pages print themselves when they load (body onload); others are printed from here
      let auto = false; try { auto = /print\(\)/.test(w.document.body.getAttribute('onload') || ''); } catch (e) { /* PDF */ }
      if (!auto) setTimeout(() => { try { w.focus(); w.print(); } catch (e) { view(url); } }, 300);
    });
    frame.src = url;
    document.body.appendChild(frame);
    return frame;
  }
  let box = null;
  function view(url, title, opts) {
    if (!box) {
      box = document.createElement('div');
      box.id = 'inappViewer'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      box.innerHTML = '<div class="iv-bar"><b class="iv-t"></b><span class="iv-sp"></span>' +
        '<button type="button" class="iv-b" data-iv="print">Print</button><a class="iv-b" data-iv="save" download>Save a copy</a>' +
        '<button type="button" class="iv-b iv-x" data-iv="close" aria-label="Close">Close</button></div><iframe class="iv-f" title="Document"></iframe>';
      const st = document.createElement('style');
      st.textContent = '#inappViewer{position:fixed;inset:0;z-index:200;background:rgba(15,23,42,.55);display:flex;flex-direction:column;padding:16px}' +
        '#inappViewer[hidden]{display:none}' +
        '#inappViewer .iv-bar{display:flex;align-items:center;gap:8px;background:#fff;border-radius:14px 14px 0 0;padding:10px 12px;border-bottom:1px solid #e2e8f0;flex-wrap:wrap}' +
        '#inappViewer .iv-t{font:700 15px system-ui,sans-serif;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;max-width:60%}' +
        '#inappViewer .iv-sp{flex:1}#inappViewer .iv-b{font:600 14px system-ui,sans-serif;border:1.5px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:10px;padding:8px 14px;min-height:40px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}' +
        '#inappViewer .iv-x{background:#0f172a;color:#fff;border-color:#0f172a}#inappViewer .iv-f{flex:1;border:0;background:#fff;border-radius:0 0 14px 14px;width:100%}' +
        '@media (max-width:600px){#inappViewer{padding:0}#inappViewer .iv-bar,#inappViewer .iv-f{border-radius:0}}';
      document.head.appendChild(st);
      document.body.appendChild(box);
      box.querySelector('iframe').addEventListener('load', e => { try { watchPrint(e.target.contentWindow); watchKeys(e.target.contentWindow); } catch (err) { /* not ours */ } });
      box.addEventListener('click', e => {
        const b = e.target.closest('[data-iv]'); if (!b) return;
        if (b.dataset.iv === 'close') closeViewer();
        if (b.dataset.iv === 'print') { try { const w = box.querySelector('iframe').contentWindow; w.focus(); w.print(); } catch (err) { window.print(); } }
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && box && !box.hidden) box.querySelector('[data-iv=close]').click(); });
    }
    box.querySelector('.iv-t').textContent = title || 'Document';
    // a form in the panel (+ New product) has no Print or Save a copy
    box.querySelector('[data-iv=print]').style.display = box.querySelector('[data-iv=save]').style.display = opts && opts.form ? 'none' : '';
    box.querySelector('[data-iv=save]').href = url;
    box.querySelector('iframe').src = url;
    box.hidden = false;
    return box;
  }
  function closeViewer() {
    if (!box || box.hidden) return false;
    box.hidden = true; box.querySelector('iframe').src = 'about:blank'; return true;
  }
  // The app window's X on Riyeser POS (riyeser/desktop.py asks here): with a sale on the till or the till open, ask
  // once "Close Riyeser POS?" and answer 'asked'; otherwise (or asked already) 'close'. No other pop-up.
  let ask = null;
  function askClose() {
    const T = window.RiyeserTill;
    let st = null; try { st = T && T.closeState ? T.closeState() : null; } catch (e) { st = null; }
    if (!st || (!st.sale && !st.shift)) return 'close';
    if (ask && !ask.hidden) return 'close';         // the X again while asking: close
    if (!ask) {
      ask = document.createElement('div');
      ask.id = 'askClose'; ask.setAttribute('role', 'alertdialog'); ask.setAttribute('aria-modal', 'true');
      ask.setAttribute('aria-labelledby', 'askCloseT');
      ask.innerHTML = '<div class="ac-b"><p id="askCloseT" class="ac-t"></p><div class="ac-a">' +
        '<button type="button" class="ac-k" data-ac="keep">Keep working</button>' +
        '<button type="button" class="ac-c" data-ac="close">Close</button></div></div>';
      const st2 = document.createElement('style');
      st2.textContent = '#askClose{position:fixed;inset:0;z-index:300;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px}' +
        '#askClose[hidden]{display:none}#askClose .ac-b{background:#fff;border-radius:14px;padding:20px;max-width:420px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.25)}' +
        '#askClose .ac-t{font:600 17px/1.4 system-ui,sans-serif;color:#0f172a;margin:0 0 16px}#askClose .ac-a{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}' +
        '#askClose button{font:600 15px system-ui,sans-serif;border-radius:10px;padding:10px 18px;min-height:44px;cursor:pointer;border:1.5px solid #cbd5e1;background:#fff;color:#0f172a}' +
        '#askClose .ac-c{background:#0f172a;color:#fff;border-color:#0f172a}';
      document.head.appendChild(st2);
      document.body.appendChild(ask);
      ask.addEventListener('click', async e => {
        const b = e.target.closest('[data-ac]'); if (!b) return;
        const a = api();
        if (b.dataset.ac === 'keep') { ask.hidden = true; try { if (a && a.keep_working) a.keep_working(); } catch (err) { /* */ } return; }
        b.disabled = true;
        try { const T2 = window.RiyeserTill; if (T2 && T2.keep) await T2.keep(); } catch (err) { /* close all the same */ }
        try { if (a && a.close_app) a.close_app(); } catch (err) { /* */ }
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && ask && !ask.hidden) ask.querySelector('[data-ac=keep]').click(); });
    }
    ask.querySelector('.ac-t').textContent = st.sale ? 'Close Riyeser POS? The current sale is kept.' : 'Close Riyeser POS? The till stays open.';
    ask.querySelector('[data-ac=close]').disabled = false;
    ask.hidden = false;
    ask.querySelector('[data-ac=keep]').focus();
    return 'asked';
  }
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || e.defaultPrevented || a.hasAttribute('download')) return;
    const href = a.getAttribute('href');
    if (!href || href.startsWith('#') || href.startsWith('javascript:') || !internal(href)) return;
    if (a.hasAttribute('data-print')) { e.preventDefault(); print(a.href); return; }
    if (a.hasAttribute('data-inapp')) { e.preventDefault(); view(a.href, (a.textContent || '').trim()); return; }
    const tg = (a.getAttribute('target') || '').toLowerCase();
    if (!tg || tg === '_self' || tg === '_top' || tg === '_parent') return;
    e.preventDefault();
    view(a.href, (a.textContent || '').trim());
  }, true);
  // A form that would open its answer in a new window (target="_blank") stays in this window when it goes to one of
  // Riyeser's own pages.
  document.addEventListener('submit', e => {
    const f = e.target; if (!f || !f.getAttribute) return;
    const tg = (f.getAttribute('target') || '').toLowerCase();
    if (!tg || tg === '_self' || tg === '_top' || tg === '_parent') return;
    if (internal(f.getAttribute('action') || location.href)) f.removeAttribute('target');
  }, true);
  // window.open() for one of Riyeser's own pages shows it in the in-app viewer instead of a new (browser) window.
  const open0 = window.open;
  window.open = function (url, name, features) {
    if (url && internal(String(url))) { view(new URL(String(url), location.href).href); return null; }
    return open0 ? open0.call(window, url, name, features) : null;
  };
  // "+ New product" beside an item list (a[data-new-item="<the list's id>"]): the same product form in the panel, so
  // nothing typed on this page is lost; once saved (inventory/picked.html) the product is added to every item list
  // on the page (select[data-items]) and chosen in the one it came from.
  let pickFor = null;
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[data-new-item]'); if (!a) return;
    e.preventDefault(); e.stopPropagation();
    pickFor = a.getAttribute('data-new-item') || null;
    const u = new URL(a.href, location.href); u.searchParams.set('picker', '1');
    view(u.href, (a.textContent || 'New product').replace(/^\+\s*/, '').trim(), { form: true });
  }, true);
  function itemAdded(it) {
    if (it.sold === false || it.sold === 0) { pickFor = null; closeViewer(); return; }   // not sold: not for these sales lists
    const label = it.sku && it.sku !== it.name ? it.name + ' (' + it.sku + ')' : it.name;
    document.querySelectorAll('select[data-items]').forEach(sel => {
      let o = Array.from(sel.options).find(x => x.value === String(it.id));
      if (!o) {
        const mode = sel.dataset.items;   // how that list names its items: 'sku', 'sku name' or (default) the name
        o = new Option(mode === 'sku' ? it.sku : mode === 'sku name' ? it.sku + ' ' + it.name : label, String(it.id));
        o.dataset.price = it.price; o.dataset.tax = it.tax == null ? '' : it.tax; sel.add(o);
      }
      if (pickFor && (sel.id === pickFor || sel.closest('[data-new-item-for="' + pickFor + '"]'))) {
        sel.value = String(it.id); sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    // invoice lines fill in the description, price, account and tax from this list (static/app.js)
    if (window.RIYESER_ITEMS && !window.RIYESER_ITEMS[it.id])
      window.RIYESER_ITEMS[it.id] = { name: it.name, price: (it.price || 0) / 100, account: it.account, tax: it.tax };
    pickFor = null;
    closeViewer();
  }
  // Ctrl+P (2.15.2). pywebview turns off WebView2's browser shortcut keys unless it runs in debug mode
  // (AreBrowserAcceleratorKeysEnabled = debug; riyeser/desktop.py never starts it in debug), so in the app window
  // Ctrl+P did nothing. It now does what the screen's Print does:
  //   * the in-app viewer is open: print what's in it (its Print);
  //   * the screen has its own Print (a list's Print, templates/_print.html: [data-print-page]; an invoice's Print,
  //     which opens the printable copy; a report's or a payslip's Print): that, as if it had been clicked;
  //   * otherwise the screen itself (the print stylesheet leaves out the menus).
  // Inside the viewer's frame the same keys work too (keys there don't reach this page).
  const shown = el => !!(el && el.getClientRects().length && !el.disabled && !el.closest('[hidden],[aria-hidden="true"]'));
  const PRINT_LABEL = /^print(\s*\/\s*save pdf)?$/i;   // "Print", "Print / Save PDF"; never "Print labels"
  function printButton(doc) {
    const own = Array.from(doc.querySelectorAll('[data-print-page]')).find(shown);
    if (own) return own;
    return Array.from(doc.querySelectorAll('button, a.btn, a[data-print], a[data-inapp]'))
      .find(el => shown(el) && !el.closest('#inappViewer, table, li') && PRINT_LABEL.test((el.textContent || '').trim())) || null;
  }
  function printPage() {
    if (box && !box.hidden) { box.querySelector('[data-iv=print]').click(); return 'viewer'; }
    const b = printButton(document);
    if (b) { b.click(); return 'button'; }
    window.print();
    return 'page';
  }
  const isCtrlP = e => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'p' || e.key === 'P' || e.code === 'KeyP');
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || !isCtrlP(e)) return;
    e.preventDefault(); e.stopPropagation();
    printPage();
  }, true);
  function watchKeys(w) {   // a page in the viewer's frame without this script of its own (printable invoices, PDFs' pages)
    try {
      if (!w || w.__riyeserKeys) return; w.__riyeserKeys = true;
      w.document.addEventListener('keydown', e => {
        if (e.defaultPrevented || !isCtrlP(e)) return;   // the page's own copy of this script handled it
        e.preventDefault(); printPage();
      }, true);
    } catch (err) { /* not ours (a PDF, another website) */ }
  }
  window.RiyeserInApp = { print, view, internal, closeViewer, askClose, printing: tell, itemAdded, printPage };
})();
