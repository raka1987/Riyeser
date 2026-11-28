/* Riyeser's own print pages (receipts, kitchen dockets, X/Z reports, the alignment test, stock transfer dockets),
   POS 2.11.2. They usually print from a hidden frame in the app window (inapp.js); this covers them when shown on
   their own.
     * riyeserClose(): their Close button. It never closes the app window (closing the Riyeser POS window
       would close the program): in a frame it closes the in-app viewer, on its own it goes back (or to data-home).
     * the app window (riyeser/desktop.py) is told while the print box is showing, so its X closes the print box. */
(function () {
  if (window.riyeserClose) return;
  const api = () => { try { const p = (window.top || window).pywebview; return p && p.api; } catch (e) { return null; } };
  const tell = on => { try { const a = api(); if (a && a.printing) a.printing(!!on); } catch (e) { /* not the app */ } };
  if (window === window.top) {
    window.addEventListener('beforeprint', () => tell(true));
    window.addEventListener('afterprint', () => tell(false));
  }
  window.riyeserClose = function () {
    try {
      if (window !== window.top) {
        const P = window.parent.RiyeserInApp;
        if (P && P.closeViewer) P.closeViewer();
        return;
      }
    } catch (e) { return; }
    if (window.opener && !window.pywebview) { window.close(); return; }   // a browser tab this page was opened in
    let fromUs = false; try { fromUs = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (e) { /* */ }
    if (fromUs && history.length > 1) { history.back(); return; }   // back to the screen it was opened from
    location.href = (document.body && document.body.dataset.home) || '/';
  };
})();
