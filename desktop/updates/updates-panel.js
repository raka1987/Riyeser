// A copy of desktop/src/renderer/updates-panel.js on module/desk-assistant. Keep the two the same.
// Help → Updates in a Riyeser program: a small box with this program's version and whether an update is ready, and
// "Update now" / "Choose a time…", which hand the job to Riyeser Central (core/program-updates-client.js). No pop-ups:
// the box only opens when someone picks Updates; a ready update shows as a small dot on the Help (or account) menu.
// A classic script (window.RiyeserUpdates), so every program's page can load it; render() is also used by the tests.
(function (root) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATE = { 'up-to-date': 'ok', ready: 'new', checking: 'muted', 'central-closed': 'muted', 'no-central': 'muted' };

  /** The box's main view, as HTML. v: viewFor(...) from program-updates-client.js. */
  function render(v) {
    const tone = STATE[v.state] || 'muted';
    const btns = [];
    if (v.state === 'ready' && v.schedule) btns.push('<button type="button" class="ru-btn" data-ru="time">Choose a time…</button>');
    if (v.state === 'ready' && v.now) btns.push('<button type="button" class="ru-btn pri" data-ru="now">Update now</button>');
    if (v.central === 'closed') btns.push('<button type="button" class="ru-btn" data-ru="download">Download from riyeser.com</button>', '<button type="button" class="ru-btn pri" data-ru="central">Open Riyeser Central</button>');
    if (v.central === 'missing') btns.push('<button type="button" class="ru-btn" data-ru="getcentral">Get Riyeser Central</button>', '<button type="button" class="ru-btn pri" data-ru="download">Download from riyeser.com</button>');
    return `<div class="ru" data-state="${esc(v.state)}">
      <div class="ru-row"><b class="ru-title">${esc(v.title)}</b><span class="ru-pill ${tone}">${v.state === 'up-to-date' ? '<span aria-hidden="true">✓ </span>' : ''}${esc(v.line)}</span></div>
      ${v.notes ? `<p class="ru-notes"><span>What’s new:</span> ${esc(v.notes)}</p>` : ''}
      ${v.message ? `<p class="ru-msg ${v.adminOnly ? 'admin' : esc(v.tone || 'info')}" role="status">${esc(v.message)}</p>` : ''}
      ${v.central === 'missing' || v.central === 'closed' ? `<p class="ru-foot">You have version ${esc(v.version)}${v.latest ? `; ${esc(v.latest)} is the newest` : ''}. <a href="${esc(v.download.url)}" data-ru="download">riyeser.com</a></p>`
        : '<p class="ru-foot">Riyeser Central installs updates for every Riyeser program on this PC.</p>'}
      ${btns.length ? `<div class="ru-acts">${btns.join('')}</div>` : ''}
    </div>`;
  }
  /** "Choose a time…": tonight (after work hours) or a time picked (at least a few minutes from now). */
  function renderTime(v, now = Date.now()) {
    const d = new Date(now + 60 * 60000); const pad = (n) => String(n).padStart(2, '0');
    const val = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
    return `<div class="ru">
      <div class="ru-row"><b class="ru-title">When should ${esc(v.name)} update?</b></div>
      <label class="ru-opt"><input type="radio" name="ruwhen" value="tonight" checked><span><b>${esc(v.tonight || 'Tonight, after work hours')}</b><small>After work hours, once ${esc(v.name)} is closed.</small></span></label>
      <label class="ru-opt"><input type="radio" name="ruwhen" value="at"><span><b>At a time I choose</b><small><input type="datetime-local" data-ru-at value="${val}" aria-label="Date and time"></small></span></label>
      <div class="ru-acts"><button type="button" class="ru-btn" data-ru="back">Back</button><button type="button" class="ru-btn pri" data-ru="schedule">Schedule</button></div>
    </div>`;
  }
  /** Before Update now: unsaved work (or an open sale) in the program. */
  function renderBusy(v, warning, laterLabel) {
    return `<div class="ru">
      <div class="ru-row"><b class="ru-title">Before ${esc(v.name)} updates</b></div>
      <p class="ru-msg warn" role="alert">${esc(warning)}</p>
      <p class="ru-foot">Updating closes ${esc(v.name)} for about a minute.</p>
      <div class="ru-acts"><button type="button" class="ru-btn" data-ru="back">Cancel</button><button type="button" class="ru-btn pri" data-ru="later">${esc(laterLabel || `Update when I close ${v.name}`)}</button></div>
    </div>`;
  }
  function renderDone(v, r) {
    const ok = r && r.ok;
    return `<div class="ru">
      <div class="ru-row"><b class="ru-title">${esc(v.title)}</b><span class="ru-pill ${ok ? 'new' : 'muted'}">${r && r.state === 'closing' ? 'Updating' : r && r.state === 'scheduled' ? 'Scheduled' : ok ? 'Done' : 'Not now'}</span></div>
      <p class="ru-msg ${ok ? 'info' : 'warn'}" role="status">${esc((r && r.message) || '')}</p>
      <div class="ru-acts"><button type="button" class="ru-btn pri" data-ru="close">${r && r.state === 'closing' ? 'OK' : 'Close'}</button></div>
    </div>`;
  }

  /**
   * Open the Updates box. o: { call(channel, ...args) -> data, unsaved() -> warning text or null, laterLabel,
   * onView(view) (e.g. the menu's dot), openLink(url) }
   */
  async function open(o) {
    // o.host: the box drawn in a page of its own (the Updates window of As Built, Link Chat and Link Office)
    let dlg = o.host || document.getElementById('ru-dlg');
    if (o.host && !dlg.querySelector('.ru-body')) {
      dlg.innerHTML = '<div class="ru-head"><h2 id="ru-h">Updates</h2></div><div class="ru-body"></div>';
    } else if (!dlg) {
      dlg = document.createElement('dialog'); dlg.id = 'ru-dlg'; dlg.className = 'ru-dlg'; dlg.setAttribute('aria-labelledby', 'ru-h');
      dlg.innerHTML = '<div class="ru-head"><h2 id="ru-h">Updates</h2><button type="button" class="ru-x" data-ru="close" aria-label="Close">✕</button></div><div class="ru-body"></div>';
      document.body.appendChild(dlg);
    }
    const body = dlg.querySelector('.ru-body');
    let v = null;
    const show = (html) => { body.innerHTML = html; };
    const load = async () => { v = await o.call('updates:status'); if (o.onView) o.onView(v); show(render(v)); };
    const ask = async (action, at) => {
      show('<div class="ru"><p class="ru-foot">Asking Riyeser Central…</p></div>');
      let r; try { r = await o.call('updates:ask', action, at); } catch (e) { r = { ok: false, message: e.message }; }
      if (r && r.view) { v = r.view; if (o.onView) o.onView(v); }
      if (r && r.state === 'busy') { show(renderBusy(v, r.message, o.laterLabel || v.later)); return; }
      show(renderDone(v, r));
    };
    dlg.onclick = async (e) => {
      const b = e.target.closest('[data-ru]'); if (!b) return;
      e.preventDefault();
      const what = b.dataset.ru;
      if (what === 'close') { if (o.host) window.close(); else dlg.close(); return; }
      if (what === 'back') { show(render(v)); return; }
      if (what === 'time') { show(renderTime(v)); return; }
      if (what === 'now') { const w = o.unsaved ? await o.unsaved() : null; if (w) show(renderBusy(v, w, o.laterLabel || v.later)); else ask('now'); return; }
      if (what === 'later') { ask('after-close'); return; }
      if (what === 'schedule') {
        const pick = body.querySelector('input[name=ruwhen]:checked'); const at = body.querySelector('[data-ru-at]');
        const ms = pick && pick.value === 'at' && at && at.value ? new Date(at.value).getTime() : 0;
        if (pick && pick.value === 'at' && !(ms > Date.now())) { at.focus(); return; }
        ask('at', ms); return;
      }
      if (what === 'download') { await o.call('updates:download'); return; }
      if (what === 'getcentral' || what === 'central') { await o.call('updates:openCentral'); setTimeout(() => load().catch(() => null), 8000); }
    };
    show('<div class="ru"><p class="ru-foot">Checking…</p></div>');
    if (!o.host && !dlg.open) dlg.showModal();
    try { await load(); } catch (e) { show(`<div class="ru"><p class="ru-msg warn">${esc(e.message)}</p></div>`); }
    return dlg;
  }

  /** The small dot on a menu button while an update is ready (looked at now and every 10 minutes). */
  function watchDot(o) {
    const look = async () => { try { const v = await o.call('updates:status'); o.dot(!!(v && v.dot)); return v; } catch { o.dot(false); return null; } };
    look(); const h = setInterval(look, 10 * 60 * 1000);
    return { look, stop: () => clearInterval(h) };
  }

  const api = { render, renderTime, renderBusy, renderDone, open, watchDot, esc };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RiyeserUpdates = api;
}(typeof window !== 'undefined' ? window : globalThis));
