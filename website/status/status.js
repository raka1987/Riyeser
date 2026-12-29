/* riyeser.com/status/: the public status page. It reads public_status() from the Riyeser database with the public key:
   only incidents Riyeser HQ marked public, their public title and public updates. Nothing else is shown or kept. */
(() => {
  'use strict';
  const REST = '__RIYESER_REST__'; const KEY = '__RIYESER_ANON__';
  const el = document.getElementById('app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = (t) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const IMPACT = { none: 'No impact', minor: 'Minor', major: 'Major', outage: 'Outage' };
  const STATUS = { investigating: 'Investigating', identified: 'Cause found, fixing', monitoring: 'Fixed, watching it', resolved: 'Resolved' };
  function draw(s) {
    const open = s.open || []; const recent = s.recent || [];
    el.innerHTML = `<header class="sh"><a href="/" class="sl"><picture><source srcset="/assets/logo-wordmark-light.svg" media="(prefers-color-scheme: dark)"><img src="/assets/logo-wordmark.svg" alt="Riyeser" width="90" height="28"></picture></a><h1>Service status</h1></header>
      <section class="banner ${open.length ? 'bad' : 'ok'}" role="status"><b>${open.length ? 'Some services have a problem' : 'All services are working'}</b>
        <span>Checked ${esc(when(s.generated_at || Date.now()))}</span></section>
      ${open.map((o) => `<article class="inc"><h2>${esc(o.title)}</h2><p class="meta">${esc(o.service || 'Riyeser')} · ${esc(IMPACT[o.impact] || 'Minor')} · ${esc(STATUS[o.status] || o.status)} · since ${esc(when(o.started_at))}</p>
        ${(o.updates || []).length ? `<ol>${o.updates.map((u) => `<li><time>${esc(when(u.at))}</time> ${esc(u.body)}</li>`).join('')}</ol>` : ''}</article>`).join('')}
      <h2 class="rh">Past 14 days</h2>${recent.length ? `<ul class="past">${recent.map((r) => `<li><b>${esc(r.title)}</b> · ${esc(r.service || 'Riyeser')} · ${esc(when(r.started_at))} to ${esc(when(r.resolved_at))}</li>`).join('')}</ul>` : '<p class="muted">No problems in the past 14 days.</p>'}
      <p class="muted foot">Need help? <a href="/account/?contact">Contact Riyeser support</a>. Riyeser Link Office desk phones keep working on the office network during an internet problem.</p>`;
  }
  async function load() {
    if (REST.startsWith('__')) { el.innerHTML = '<p class="muted">Status isn’t available here.</p>'; return; }
    try {
      const r = await fetch(`${REST}/rpc/public_status`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body: '{}' });
      if (!r.ok) throw new Error(String(r.status));
      draw(await r.json());
    } catch { el.innerHTML = `<header class="sh"><a href="/" class="sl"><picture><source srcset="/assets/logo-wordmark-light.svg" media="(prefers-color-scheme: dark)"><img src="/assets/logo-wordmark.svg" alt="Riyeser" width="90" height="28"></picture></a><h1>Service status</h1></header><section class="banner unk" role="status"><b>Status unknown</b><span>We couldn’t check right now. Try again in a minute.</span></section>`; }
  }
  load(); setInterval(load, 60000);
})();
