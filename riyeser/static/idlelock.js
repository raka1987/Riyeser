// The inactivity lock (Settings → General settings → Security; riyeser/admin_safety.py). Off unless chosen.
// After N minutes without a click, key, scroll or touch, the page is covered and asks for the person's password.
// The page underneath is left exactly as it was (nothing typed is lost) and the person stays signed in.
(function () {
  const me = document.currentScript, mins = parseInt(me && me.dataset.minutes, 10);
  if (!(mins > 0)) return;
  const url = me.dataset.unlock, who = me.dataset.who || '', limit = mins * 60 * 1000;
  let last = Date.now(), shown = null;
  const KEY = 'riyeser-idle-' + location.host;
  function seen() { if (shown) return; last = Date.now(); try { localStorage.setItem(KEY, String(last)); } catch (e) { /* private window */ } }
  ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'wheel'].forEach(ev =>
    addEventListener(ev, seen, { passive: true, capture: true }));
  addEventListener('storage', e => { if (e.key === KEY && !shown) last = Math.max(last, +e.newValue || 0); });  // another tab in use
  function lock() {
    if (shown) return;
    const was = document.activeElement;
    shown = document.createElement('div');
    shown.className = 'idle-lock'; shown.setAttribute('role', 'dialog'); shown.setAttribute('aria-modal', 'true');
    shown.setAttribute('aria-labelledby', 'idle-lock-h');
    shown.innerHTML = '<form class="idle-card" autocomplete="off"><h2 id="idle-lock-h">Locked</h2>' +
      '<p>Nobody has used this screen for ' + mins + ' minutes. Type ' + (who ? who + '’s' : 'your') +
      ' password to carry on. Everything you were doing is still here.</p>' +
      '<input type="password" name="pw" aria-label="Password" autocomplete="current-password" required>' +
      '<p class="idle-err" role="alert" hidden></p>' +
      '<div class="idle-acts"><button class="btn pri">Unlock</button><a class="btn" href="' + (me.dataset.logout || '/logout') + '">Sign out</a></div></form>';
    document.body.appendChild(shown);
    document.documentElement.classList.add('idle-locked');
    const f = shown.querySelector('form'), pw = f.pw, err = shown.querySelector('.idle-err');
    setTimeout(() => pw.focus(), 30);
    f.addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true;
      let r, d = {};
      try {
        r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw.value }) });
        d = await r.json().catch(() => ({}));
      } catch (x) { d = { error: 'This program isn’t answering. Try again in a moment.' }; }
      if (d.ok) {
        shown.remove(); shown = null; document.documentElement.classList.remove('idle-locked'); seen();
        if (was && was.focus) try { was.focus(); } catch (x) { /* gone */ }
        return;
      }
      if (d.signed_out) { location.href = me.dataset.login || '/login'; return; }
      pw.value = ''; err.textContent = d.error || 'That password isn’t right.'; err.hidden = false; pw.focus();
    });
  }
  setInterval(() => { if (!shown && Date.now() - last >= limit) lock(); }, 5000);
  window.RiyeserIdleLock = { lock, minutes: mins };   // for tests
})();
