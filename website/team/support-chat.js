/* Riyeser Link Chat: live chat on a help request (owner chose built in, 7 Dec 2026).
   An open help request becomes a chat: Riyeser Support's replies appear straight away, with "Riyeser Support is here"
   and "typing…", and Enter sends. It asks the database every few seconds (support_chat), and sooner when realtime says
   something changed (support_live holds no message text). Customers never get internal notes, logged calls or staff
   names (support_chat leaves them out). On a database without support_chat, the request works as before.
   team.js calls RiyeserSupportChat.start(dialog, { api, id, last, status, ago, reopen }) when it shows a request. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EVERY = 3000;          // ms between checks while the request is open
  const TYPING_EVERY = 3000;   // say "typing" at most this often

  function start(d, o) {
    const conv = d.querySelector('.tconv'); const form = d.querySelector('#trf');
    if (!conv || !o || !o.api || typeof o.api.supportChat !== 'function') return null;
    let last = Number(o.last) || 0; let status = o.status; let typing = null; let typedAt = 0;
    let stopped = false; let busy = false; let live = false; let sending = false; let timer = null; let unsub = null;
    const ago = o.ago || (() => 'just now');
    const bar = document.createElement('p'); bar.className = 'tlive small'; bar.setAttribute('aria-live', 'polite');
    const show = (r) => {
      bar.classList.toggle('on', !!r.support_here);
      bar.innerHTML = r.support_typing ? '<span class="ldot" aria-hidden="true"></span> Riyeser Support is typing…'
        : r.support_here ? '<span class="ldot" aria-hidden="true"></span> <b>Riyeser Support is here.</b> Replies show up straight away.'
          : 'Live chat: when Riyeser Support opens your request, their replies show up here straight away.';
    };
    const add = (m) => {
      const div = document.createElement('div'); div.className = 'tmsg' + (m.staff ? ' staff' : ' me'); div.dataset.mid = String(m.id);
      div.innerHTML = `<small>${esc(m.staff ? 'Riyeser Support' : m.from || 'You')} · ${esc(ago(m.at))}</small><div>${esc(m.body).replace(/\n/g, '<br>')}</div>`;
      conv.appendChild(div);
    };
    const stop = () => { stopped = true; clearInterval(timer); if (unsub) { try { unsub(); } catch { /* gone already */ } } };
    const ta = form ? form.querySelector('[name=message]') : null;
    // Once the chat is working: Reply sends without closing the request, and Enter sends (Shift+Enter: a new line).
    const takeOver = () => {
      const send = form && form.querySelector('#treply'); if (!send) return;
      const err = form.querySelector('#trerr');
      form.onsubmit = async (e) => {
        e.preventDefault(); if (sending) return;   // Enter again while one is on its way: it stays in the box
        const text = String(ta.value || '').trim();
        if (!text) { if (err) err.innerHTML = '<div class="err">Write your message first.</div>'; return; }
        sending = true; send.disabled = true; ta.value = '';   // emptied now, so what's typed while it sends is kept
        try { await o.api.replyTicket(o.id, text); if (err) err.innerHTML = ''; typing = false; await tick(true); }
        catch (x) { ta.value = ta.value ? text + '\n' + ta.value : text; if (err) err.innerHTML = `<div class="err">${esc(x && x.message ? x.message : 'That didn\'t send. Try again.')}</div>`; }
        finally { sending = false; send.disabled = false; ta.focus(); }
      };
      send.textContent = 'Send';
      ta.setAttribute('placeholder', 'Type a message… (Enter sends, Shift+Enter for a new line)');
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (form.requestSubmit) form.requestSubmit(send); else send.click(); } });
    };
    async function tick(force) {
      if (stopped) return;
      if (!d.isConnected) { stop(); return; }
      if (busy && !force) return; busy = true;
      try {
        const t = typing; typing = null;
        const r = await o.api.supportChat(o.id, last, t);
        if (!r || !Array.isArray(r.messages)) { if (!live) { stop(); bar.remove(); } return; }   // an older database: as before
        if (!live) { live = true; conv.after(bar); takeOver(); }
        const atEnd = conv.scrollHeight - conv.scrollTop - conv.clientHeight < 60;
        let added = 0;
        r.messages.forEach((m) => { if (Number(m.id) > last && !conv.querySelector(`[data-mid="${Number(m.id)}"]`)) { add(m); added++; } last = Math.max(last, Number(m.id) || 0); });
        if (added && (atEnd || force)) conv.scrollTop = conv.scrollHeight;
        show(r);
        if (r.status === 'done' && status !== 'done' && typeof o.reopen === 'function') {   // marked resolved: show Confirm fixed / the rating,
          if (!sending && !String(ta && ta.value || '').trim()) { stop(); o.reopen(); }   // once nothing is being written (until then,
          return;                                                                         // each check asks again)
        }
        status = r.status || status;
      } catch { if (!live) { stop(); bar.remove(); } } finally { busy = false; }
    }
    if (ta) ta.addEventListener('input', () => { if (!live) return; const now = Date.now(); if (now - typedAt > TYPING_EVERY) { typedAt = now; typing = true; tick(); } });
    timer = setInterval(tick, EVERY);
    if (typeof o.api.supportLive === 'function') { try { unsub = o.api.supportLive(o.id, () => tick()); } catch { /* realtime is a bonus: the checks still run */ } }
    tick();
    return { stop, tick: () => tick(true) };
  }

  window.RiyeserSupportChat = { start };
})();
