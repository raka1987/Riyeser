// Riyeser Central 1.13.0: every setting for the office phones, inside the Control centre (Communications), so nothing
// opens another window or the website. It draws Central's own tabs and does what their buttons say:
//   Extensions, Desk phones, Calls and Phone settings: the phone system on this PC (link:* in link/host.js);
//   Add phone and Connection check: the same, with a banner and "Run the office phones here" on other PCs;
//   Ring groups and Sites & relay: Riyeser online through Central's unlocked admin session (admin:act), plus this PC.
// control-centre.js calls render(tab, model, ctx, state) for Communications in Central; null means "draw the usual".
// act(name, data, el) does a button's work and returns true when it was one of these.
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./control-centre') : root.RiyeserCC, node ? require('./link-bulk') : root.LinkBulk);
  if (node) module.exports = api; else root.CCPhones = api;
})(typeof self !== 'undefined' ? self : this, function (CC, Bulk) {
  'use strict';
  const U = CC.ui;
  const { esc, plural, pill, btn, empty, panel, note, ago, kvRow, checkLine } = U;

  // What these screens remember while Central is open (nothing here is saved)
  const S = { editPhone: '', editGroup: null, manual: null, bulk: { text: '', rows: [], prev: null, mode: 'wait', start: '101' }, homeOut: null };
  let H = null;   // the host: { call, admin, draw, toast, confirm, reloadPhones, reloadBiz, loadRelay, running }
  function init(host) { H = host; }

  const sysOf = (ctx) => (ctx.phones && ctx.phones.running && ctx.phoneSys ? ctx.phoneSys : null);
  const go = (label, tab, cls = 's') => btn(label, `data-cc-go="communications:${tab}"`, cls);
  const opt = (list, sel = '') => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const sel = (name, list, cur = '', label = '') => `<select name="${name}"${label ? ` aria-label="${esc(label)}"` : ''}>${opt(list, cur)}</select>`;
  const inp = (name, value = '', attrs = '') => `<input name="${name}" value="${esc(value)}" ${attrs}>`;
  const fld = (label, inner) => `<label class="cc-f">${esc(label)}${inner}</label>`;
  const box = (id, inner) => `<div class="cc-form" data-ccp-form="${id}">${inner}</div>`;
  const VENDORS = [['yealink', 'Yealink'], ['grandstream', 'Grandstream'], ['snom', 'Snom'], ['polycom', 'Polycom']];
  const STRAT = { all: 'Rings everyone at once', order: 'Rings one after another', rotate: 'Takes turns' };
  /** Whose extension a phone can ring: this PC's people when it runs the phones, else the business's. */
  const extList = (model, ctx) => { const sys = sysOf(ctx);
    return (sys ? sys.people || [] : (model.people || []).map((p) => ({ ext: p.ext, name: p.name }))).filter((p) => p.ext).map((p) => [String(p.ext), `${p.ext} · ${p.name || 'No name'}`]); };
  const statePill = (s) => (s === 'ready' ? pill('Ready', 'ok') : /call|ringing/.test(s || '') ? pill(s === 'ringing' ? 'Ringing' : 'On a call', 'acc') : /waiting/.test(s || '') ? pill('Waiting for Riyeser Link', 'warn') : pill('Not connected'));

  /** Shown on a PC that doesn't run the phones: where they ran last, and the one button that changes that. */
  function banner(model, ctx, why) {
    if (sysOf(ctx)) return '';
    const o = ((model.comms || {}).offices || [])[0];
    const where = o ? ` They last ran on ${o.pc_name || 'another PC'}${o.fresh ? '' : `, ${ago(o.last_seen, ctx.now).toLowerCase()}`}.` : '';
    return `<div class="cc-banner is-warn" role="status"><i class="cc-dot"></i><span>The office phones aren’t running on this PC.${esc(where)} ${esc(why)}</span>${btn('Run the office phones here', 'data-cc-act="phones-on"', 'sm')}</div>`;
  }
  /** A phone's settings for setting it up by hand (the password is copied, never drawn). */
  function manualBox() {
    const m = S.manual; if (!m) return '';
    return `<div class="cc-soft">${kvRow('For', `${m.username}${m.name ? ` · ${m.name}` : ''}`)}${kvRow('Server', m.server || m.address)}${kvRow('Port', m.port)}${kvRow('User name', m.username)}${kvRow('Password', 'Hidden')}
      <div class="cc-frow">${btn('Copy password', 'data-cc-act="phone-copy"', 'sm s')}${btn('Close', 'data-cc-act="manual-close"', 'sm s')}</div></div>`;
  }
  const emergency = () => note('Office phones call extensions, ring groups and other sites only. They can’t call outside numbers or emergency services: keep a normal or mobile line for those.');

  // ---------------------------------------------------------------- Extensions (this PC)
  function extensions(model, ctx) {
    const sys = sysOf(ctx); const ppl = sys.people || [];
    const rows = ppl.map((p) => `<tr><td><b>${esc(p.ext)}</b></td><td>${esc(p.name || '—')}${p.shared ? ' <small class="cc-sub">Shared phone</small>' : p.source === 'team' ? ' <small class="cc-sub">From Riyeser Link</small>' : ''}</td>
      <td class="cc-hide-s">${esc(p.device || 'None yet')}</td><td>${statePill(p.state)}</td>
      <td><label class="cc-inl"><input type="checkbox" data-cc-act="ext-dnd" data-ext="${esc(p.ext)}"${p.dnd ? ' checked' : ''}> Do not disturb</label></td>
      <td class="cc-r">${btn('Phone settings', `data-cc-act="phone-manual" data-ext="${esc(p.ext)}"`, 'sm s')} ${btn('New password', `data-cc-act="ext-newpw" data-ext="${esc(p.ext)}" data-name="${esc(p.name || '')}"`, 'sm s')}${p.source === 'team' ? '' : ` ${btn('Remove', `data-cc-act="ext-remove" data-id="${esc(p.id)}" data-name="${esc(p.name || '')}"`, 'sm s')}`}</td></tr>`).join('');
    return `${manualBox()}<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Extension</th><th>Name</th><th class="cc-hide-s">Phones</th><th>Status</th><th>Calls</th><th><span class="cc-sr">Actions</span></th></tr></thead>
      <tbody>${rows || `<tr><td colspan="6">${empty('No extensions yet', 'Add a person or a shared phone below.')}</td></tr>`}</tbody></table></div>
      ${panel('Add an extension', box('ext-add', `<div class="cc-fgrid">${fld('Name', inp('name', '', 'maxlength="40" placeholder="e.g. Front counter"'))}${fld('Extension (empty: the next free one)', inp('ext', '', 'inputmode="numeric" maxlength="4" placeholder="e.g. 105"'))}
        ${fld('For', sel('kind', [['person', 'A person'], ['shared', 'A shared phone (front counter, workshop…)']]))}</div><div class="cc-frow">${btn('Add extension', 'data-cc-act="ext-add"')}</div>`))}
      ${note('People who use Riyeser Link come in by themselves from your business’s people. Phone settings shows what to type into a phone or app (Linphone, Zoiper) set up by hand.')}`;
  }

  // ---------------------------------------------------------------- Desk phones (this PC)
  function deskEmpty() {
    return `<div class="cc-panel cc-center"><b>No desk phones yet</b><p class="cc-p">Plug a Yealink, Grandstream, Snom or Polycom phone into the office network. Central finds it below, and you choose whose extension it rings.</p></div>`;
  }
  function phoneEdit(x, model, ctx) {
    const c = x.caps || Bulk.caps(x.vendor); const s = x.settings || {};
    const own = [c.displayName ? fld('Name on the screen', inp('displayName', s.displayName || '', 'maxlength="40"')) : '', c.label ? fld('Line label', inp('label', s.label || '', 'maxlength="20"')) : '',
      c.timeFormat ? fld('Clock', sel('timeFormat', [['', 'Leave as it is'], ['12', '12-hour'], ['24', '24-hour']], s.timeFormat || '')) : '',
      c.language ? fld('Language', sel('language', [['', 'Leave as it is'], ...Bulk.LANGS], s.language || '')) : '',
      c.timezone ? fld('Time zone (e.g. +12 or +9:30)', inp('timezone', s.timezone || '', 'maxlength="6"')) : '',
      c.ringtone ? fld('Ringtone', sel('ringtone', [['', 'Leave as it is'], ...Array.from({ length: c.ringtone }, (_, i) => [String(i + 1), `Ringtone ${i + 1}`])], s.ringtone || '')) : '',
      c.ringVolume ? fld('Ring volume (1–15)', inp('ringVolume', s.ringVolume || '', 'inputmode="numeric" maxlength="2"')) : '',
      c.dnd ? fld('Do not disturb button', sel('dnd', [['', 'Leave as it is'], ['person', 'Follows the person'], ['off', 'Off']], s.dnd || '')) : ''].filter(Boolean).join('');
    return `<tr class="cc-sub-row"><td colspan="6"><div class="cc-g2">
      ${panel('This phone', box('phone-save', `<div class="cc-fgrid">${fld('Name', inp('name', x.label || '', 'maxlength="40"'))}${fld('Where it is', inp('location', x.location || '', 'maxlength="60"'))}
        ${fld('Rings extension', sel('ext', extList(model, ctx), x.ext))}${fld('Note', inp('note', x.note || '', 'maxlength="200"'))}</div>
        <div class="cc-frow">${btn('Save', `data-cc-act="phone-save" data-mac="${esc(x.mac)}" data-was="${esc(x.ext || '')}"`)}${btn('Take it back', `data-cc-act="phone-unassign" data-mac="${esc(x.mac)}"`, 's')}</div>`))}
      ${panel('Replace it with a new phone', box('phone-replace', `<p class="cc-p">The new phone gets this one’s extension, name and place.</p><div class="cc-frow">${fld('New phone’s MAC address', inp('newmac', '', 'placeholder="80:5E:C0:__:__:__"'))}${btn('Replace', `data-cc-act="phone-replace" data-mac="${esc(x.mac)}"`, 's')}</div>`))}
      </div>${own ? panel(`${x.vendorName || 'The phone'}’s own settings`, box('phone-settings', `<div class="cc-fgrid">${own}</div><div class="cc-frow">${btn('Save to the phone', `data-cc-act="phone-settings" data-mac="${esc(x.mac)}"`)}</div>
        <p class="cc-p cc-meta">The phone takes them when it next fetches its settings: Restart it to do it now.</p>`)) : ''}</td></tr>`;
  }
  /** Desk phones: new phones found first, then your phones, then adding by hand or several at once. */
  function deskTab(model, ctx) {
    const sys = sysOf(ctx); const a = addParts(model, ctx);
    if (!sys) {
      const ph = ((model.comms || {}).phones || []).filter((p) => p.assigned);
      return `${banner(model, ctx, 'Run them here to find, add and change desk phones.')}${ph.length ? panel('Your desk phones', ph.map((p) => checkLine(`${p.name || U.phoneLabel(p)} · ${p.extension || '—'}`, p.registered ? 'ok' : 'warn', U.phoneLabel(p), '', p.registered ? 'Online' : 'Offline')).join('')) : ''}${a.addPanels}`;
    }
    const list = sys.phones || [];
    return `${a.found ? a.foundPanel : ''}${list.length ? phones(model, ctx) : deskEmpty()}
      <h2 class="cc-sect">Add desk phones</h2>${a.found ? '' : a.foundPanel}${a.addPanels}${emergency()}`;
  }
  function phones(model, ctx) {
    const sys = sysOf(ctx); const list = sys.phones || [];
    return `<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Desk phone</th><th>Extension</th><th class="cc-hide-s">Where</th><th>Status</th><th class="cc-hide-s">Address</th><th><span class="cc-sr">Actions</span></th></tr></thead><tbody>
      ${list.map((x) => `<tr${S.editPhone === x.mac ? ' class="cur"' : ''}><td><b>${esc(x.label || x.name || U.phoneLabel(x))}</b><small class="cc-sub">${esc(U.phoneLabel(x))} · ${esc(x.macText || x.mac)}</small></td>
        <td>${esc(x.ext || '—')}${x.name ? `<small class="cc-sub">${esc(x.name)}</small>` : ''}</td><td class="cc-hide-s">${esc(x.location || '—')}</td>
        <td>${x.registered ? pill('Connected', 'ok') : pill(x.lastRegistered ? `Offline since ${ago(x.lastRegistered, ctx.now).toLowerCase()}` : 'Waiting for the phone', 'warn')}</td><td class="cc-hide-s">${esc(x.ip || '—')}</td>
        <td class="cc-r">${btn(S.editPhone === x.mac ? 'Close' : 'Edit', `data-cc-act="phone-edit" data-mac="${esc(x.mac)}" aria-expanded="${S.editPhone === x.mac}"`, 'sm s')}${x.registered ? ` ${btn('Ring it', `data-cc-act="phone-find" data-mac="${esc(x.mac)}"`, 'sm s')}` : ''} ${btn('Restart', `data-cc-act="phone-restart" data-mac="${esc(x.mac)}" data-name="${esc(x.label || x.name || '')}"`, 'sm s')}</td></tr>
        ${S.editPhone === x.mac ? phoneEdit(x, model, ctx) : ''}`).join('')}</tbody></table></div>`;
  }

  // ---------------------------------------------------------------- Add phone
  function addParts(model, ctx) {
    const sys = sysOf(ctx); const exts = extList(model, ctx); const found = sys ? sys.found || [] : [];
    const foundHtml = !sys ? empty('Phones are found by the PC that runs the office phones', 'Run the office phones on this PC, then plug the phone in: it shows here within a minute.')
      : found.length ? found.map((f) => `<div class="cc-card"><div class="cc-grow"><b>${esc(U.phoneLabel(f))}</b><small class="cc-sub">${esc(f.ip || 'Address not known yet')} · ${esc(f.macText || f.mac)}</small></div>
          ${exts.length ? fld('Rings extension', `<select data-cc-ext>${opt(exts)}</select>`) : '<span class="cc-meta">Add an extension first</span>'}
          ${exts.length ? btn('Add', `data-cc-act="phone-assign" data-mac="${esc(f.mac)}" data-vendor="${esc(f.vendor || '')}"`) : ''}${btn('Not ours', `data-cc-act="phone-ignore" data-mac="${esc(f.mac)}"`, 's')}</div>`).join('')
        : empty('No new phones right now', 'Plug a Yealink, Grandstream, Snom or Polycom phone into the office network and turn it on. It shows here within a minute.');
    const b = S.bulk; const pv = b.prev;
    const prevHtml = pv ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>MAC address</th><th>Phone</th><th>Extension</th><th>Check</th></tr></thead><tbody>
      ${pv.rows.map((r) => `<tr><td>${esc(r.macText || '')}</td><td>${esc([r.vendorName, r.name].filter(Boolean).join(' · ') || '—')}</td><td>${esc(r.ext || '—')}${r.person ? ` (${esc(r.person.name)})` : r.newExt ? ` (new: ${esc(r.extName)})` : ''}</td>
        <td>${r.state === 'ok' ? pill('Ready', 'ok') : r.state === 'warn' ? pill('Check', 'warn') : r.state === 'skip' ? pill('Skipped') : pill('Fix this', 'bad')}${(r.notes || []).length ? `<small class="cc-sub">${esc(r.notes.join(' · '))}</small>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <p class="cc-p cc-meta">${plural(pv.counts.add, 'phone')} to add${pv.counts.skip ? ` · ${pv.counts.skip} skipped` : ''}${pv.counts.error ? ` · ${pv.counts.error} to fix` : ''}.</p>` : '';
    const foundPanel = panel(found.length ? `New phones found (${found.length})` : 'New phones found', foundHtml, { right: sys ? btn('Look again', 'data-cc-act="phones-recheck"', 'sm s') : '' });
    return { foundPanel, found: found.length, addPanels: `<div class="cc-g2">
        ${panel('Add a phone by hand', box('byhand', `<div class="cc-fgrid">${fld('Brand', sel('brand', VENDORS))}${fld('MAC address (on the sticker)', inp('mac', '', 'placeholder="80:5E:C0:__:__:__" autocomplete="off"'))}
          ${fld('Rings extension', exts.length ? sel('ext', exts) : '<span class="cc-meta">Add an extension first</span>')}${fld('Where is it?', inp('location', '', 'maxlength="60" placeholder="e.g. Front counter"'))}</div>
          <div class="cc-frow">${btn('Add phone', 'data-cc-act="phone-byhand"')}${btn('Show the settings to type in', 'data-cc-act="phone-manual"', 's')}</div>
          <p class="cc-p cc-meta">Most phones set themselves up once they’re added. If one doesn’t: press OK on the phone to see its address, type that address into a browser on any office PC, and under Account paste the settings shown here.</p>`) + manualBox())}
        ${panel('Add several phones', box('bulk', `<p class="cc-p">Paste MAC addresses, one per line, or import a CSV with MAC address, model, extension, person, name and location.</p>
          <textarea name="text" rows="4" spellcheck="false" placeholder="00:15:65:12:34:56&#10;000B82123457" aria-label="MAC addresses or CSV">${esc(b.text)}</textarea>
          <div class="cc-frow">${btn('Import a CSV…', 'data-cc-act="bulk-file"', 'sm s')}${btn('Download the CSV template', 'data-cc-act="bulk-template"', 'sm s')}</div>
          <fieldset class="cc-fs"><legend class="cc-f">Phones with no person or extension</legend>
            <label class="cc-inl"><input type="radio" name="mode" value="wait"${b.mode !== 'auto' ? ' checked' : ''}> wait here to be given out</label>
            <label class="cc-inl"><input type="radio" name="mode" value="auto"${b.mode === 'auto' ? ' checked' : ''}> each gets a new extension from</label> ${inp('start', b.start, 'inputmode="numeric" maxlength="4" class="cc-n4" aria-label="First new extension"')}</fieldset>
          <div class="cc-frow">${btn('Check the list', 'data-cc-act="bulk-check"', 's')}${pv && pv.counts.add ? btn(`Add ${plural(pv.counts.add, 'phone')}`, 'data-cc-act="bulk-add"') : ''}</div>${prevHtml}`))}
      </div>` };
  }

  // ---------------------------------------------------------------- Connection check
  function check(model, ctx) {
    const sys = sysOf(ctx);
    if (!sys) {
      const c = model.comms; const o = c && (c.offices || [])[0]; const ph = c ? (c.phones || []).filter((p) => p.assigned) : [];
      return `${banner(model, ctx, 'The full check runs on the PC that runs the phones.')}${o ? panel('From Riyeser online', `${checkLine(`Phone system on ${o.pc_name || 'the office PC'}`, o.fresh ? 'ok' : 'warn', o.fresh ? 'Seen in the last few minutes.' : `Not seen since ${ago(o.last_seen, ctx.now).toLowerCase()}. Check that PC is on and running the phones.`)}
        ${ph.map((p) => checkLine(p.name || U.phoneLabel(p), p.registered ? 'ok' : 'warn', `Extension ${p.extension || '—'} · ${p.registered ? 'connected' : 'not connected'}`)).join('')}`) : ''}`;
    }
    const rows = U.phoneChecks(sys).map((r) => ({ ...r, act: /address/.test(r.title) && r.tone !== 'ok' ? go('Fix it', 'system', 'sm s') : r.act }));
    const list = sys.phones || []; const on = list.filter((x) => x.registered);
    return `${panel('Phone service', rows.map((r) => checkLine(r.title, r.tone, r.text, r.act || '')).join(''), { right: btn('Check again', 'data-cc-act="phones-recheck"', 'sm s') })}
      <div class="cc-g2">
        ${panel('Desk phones', list.length ? list.map((x) => checkLine(`${x.label || x.name || U.phoneLabel(x)} · ${x.ext || '—'}`, x.registered ? 'ok' : 'warn',
          x.registered ? `Connected at ${x.ip || 'the office network'}${x.firmware ? ` · ${x.firmware}` : ''}` : x.lastRegistered ? `Offline since ${ago(x.lastRegistered, ctx.now).toLowerCase()}. Check its cable and power, then Restart.` : 'Waiting for the phone to ask for its settings. Check it’s plugged in and turned on.',
          `${x.registered ? btn('Ring it', `data-cc-act="phone-find" data-mac="${esc(x.mac)}"`, 'sm s') : ''} ${btn('Restart', `data-cc-act="phone-restart" data-mac="${esc(x.mac)}" data-name="${esc(x.label || x.name || '')}"`, 'sm s')}`, x.registered ? 'Connected' : 'Offline')).join('')
          : `${empty('No desk phones yet', 'Add one, then check it here.')}<div class="cc-frow">${go('Add a desk phone', 'phones', 'sm')}</div>`)}
        ${panel('Test call', on.length ? box('test', `<p class="cc-p">Ring a desk phone for 5 seconds to check it rings and you can hear it.</p><div class="cc-frow">${fld('Phone', sel('mac', on.map((x) => [x.mac, `${x.ext || '—'} · ${x.label || x.name || U.phoneLabel(x)}`])))}${btn('Ring it', 'data-cc-act="phone-find"', 's')}</div>`)
          : empty('No connected phones to ring', 'Once a desk phone is connected, ring it from here.'))}
      </div>
      ${panel('Change history', (sys.history || []).slice(0, 15).map((h) => `<div class="cc-li"><div class="cc-t"><b>${esc(h.what)}</b><small>${esc(h.by || '')} · ${esc(ago(h.at, ctx.now))}</small></div></div>`).join('') || empty('No changes yet'),
        { right: btn('Open the logs folder', 'data-cc-act="ph-logs"', 'sm s') })}
      ${note('Calls between sites have their own checklist under Sites & relay.')}`;
  }

  // ---------------------------------------------------------------- Ring groups (Riyeser online)
  function groupForm(g, model, c) {
    const people = (model.people || []); const mem = (g && g.members) || [];
    const order = [...mem.filter((m) => m.user_id).map((m) => people.find((p) => p.id === m.user_id)).filter(Boolean), ...people.filter((p) => !mem.some((m) => m.user_id === p.id))];
    const branch = !!(g && g.branch_id);
    return `<div class="cc-panel">${box('grp', `<h2 class="cc-pt"><span>${g ? `Change ${esc(g.name)}` : 'New ring group'}</span></h2>
      <div class="cc-fgrid">${fld('Name', inp('name', g ? g.name : '', `maxlength="60" placeholder="e.g. Sales"${branch ? ' disabled' : ''}`))}${fld('Number to dial', inp('extension', g ? g.extension || '' : '', `inputmode="numeric" maxlength="4" placeholder="e.g. 200"${branch ? ' disabled' : ''}`))}
        ${fld('How it rings', sel('strategy', Object.entries(STRAT), g ? g.strategy : 'all'))}${fld('Ring each person for (seconds)', inp('ring_seconds', g ? g.ring_seconds || 20 : 20, 'inputmode="numeric" maxlength="3"'))}
        ${fld('If nobody answers after (seconds)', inp('timeout_seconds', g ? g.timeout_seconds || 30 : 30, 'inputmode="numeric" maxlength="3"'))}
        ${fld('Then', sel('fallback', [['missed', 'It’s a missed call'], ['group', 'Try another group'], ['person', 'Ring one person']], g ? g.fallback : 'missed'))}
        ${fld('Group to try', sel('fallback_group', [['', '—'], ...(c.groups || []).filter((x) => !g || x.id !== g.id).map((x) => [x.id, `${x.extension || ''} ${x.name}`.trim()])], g ? g.fallback_group || '' : ''))}
        ${fld('Person to ring', sel('fallback_user', [['', '—'], ...people.map((p) => [p.id, `${p.ext ? `${p.ext} · ` : ''}${p.name}`])], g ? g.fallback_user || '' : ''))}</div>
      <fieldset class="cc-fs"><legend class="cc-f">Who answers, in this order</legend><div class="cc-checks">${order.map((p) => `<label class="cc-inl"><input type="checkbox" name="m[]" value="${esc(p.id)}"${mem.some((m) => m.user_id === p.id) ? ' checked' : ''}> ${esc(p.name)}${p.ext ? ` · ${esc(p.ext)}` : ''}</label>`).join('') || '<span class="cc-meta">No people yet.</span>'}</div>
        ${mem.filter((m) => m.phone_ext).length ? `<p class="cc-p cc-meta">Also rings the desk phones ${esc(mem.filter((m) => m.phone_ext).map((m) => `${m.phone_ext} ${m.name || ''}`.trim()).join(', '))}.</p>` : ''}</fieldset>
      <div class="cc-frow">${btn('Save', `data-cc-act="grp-save" data-id="${esc(g ? g.id : '')}"`)}${btn('Cancel', 'data-cc-act="grp-cancel"', 's')}</div>`)}</div>`;
  }
  function groups(model, ctx) {
    const c = model.comms; if (!c) return null;
    const gs = c.groups || []; const people = model.people || [];
    const name = (id) => ((people.find((p) => p.id === id) || {}).name || 'someone');
    const then = (g) => (g.fallback === 'group' ? `try ${((gs.find((x) => x.id === g.fallback_group) || {}).name) || 'another group'}` : g.fallback === 'person' ? `ring ${name(g.fallback_user)}` : 'it’s a missed call');
    const cards = gs.map((g) => (S.editGroup === g.id ? groupForm(g, model, c) : `<div class="cc-panel"><h2 class="cc-pt"><span>${esc(g.extension ? `${g.extension} · ` : '')}${esc(g.name)}</span><span class="cc-ptr">${g.needs_review ? pill('Check who answers', 'warn') : ''} ${pill(STRAT[g.strategy] || 'Rings everyone at once')}</span></h2>
      <p class="cc-p">Rings ${esc((g.members || []).map((m) => m.name).filter(Boolean).join(', ') || 'nobody yet, so calls go to missed')}.</p>
      <p class="cc-p cc-meta">Each for ${esc(g.ring_seconds || 20)} seconds · if nobody answers after ${esc(g.timeout_seconds || 30)} seconds, ${esc(then(g))}.${g.branch_id ? ' This is a branch’s own number.' : ''}</p>
      <div class="cc-frow">${btn('Edit', `data-cc-act="grp-edit" data-id="${esc(g.id)}"`, 'sm s')}${g.branch_id ? '' : btn('Delete', `data-cc-act="grp-del" data-id="${esc(g.id)}" data-name="${esc(g.name)}"`, 'sm s')}</div></div>`)).join('');
    return `${gs.some((g) => g.needs_review) ? `<div class="cc-banner is-warn" role="status"><i class="cc-dot"></i><span>People joined or left, so some groups may ring the wrong people. Check them, then keep them as they are.</span>${btn('Keep them', 'data-cc-act="grp-confirm"', 'sm')}</div>` : ''}
      <div class="cc-frow"><span class="cc-grow cc-meta">One number that rings several people.</span>${btn('+ New ring group', 'data-cc-act="grp-new"')}</div>
      ${S.editGroup === 'new' ? groupForm(null, model, c) : ''}${cards || (S.editGroup === 'new' ? '' : `<div class="cc-panel">${empty('No ring groups yet', 'Make one so one number rings several people.')}</div>`)}
      ${note('Changes reach the office phones within a minute.')}`;
  }

  // ---------------------------------------------------------------- Sites & relay
  function sites(model, ctx) {
    const c = model.comms; const relay = c && c.relay; const sys = sysOf(ctx); const rc = sys ? ctx.relayChecks : null;
    const offices = (relay && relay.offices) || []; const devices = (relay && relay.devices) || []; const branches = model.branches || []; const exts = extList(model, ctx);
    const relayPanel = panel('Calls between sites (Riyeser relay)', c ? `${checkLine('The relay', relay && relay.enabled ? 'ok' : '', relay && relay.enabled ? `On · ${plural(relay.sites || 0, 'site')} joined. Desk phones at each site can call extensions at the others.` : 'Off: calls stay inside each office.', '', relay && relay.enabled ? 'On' : 'Off')}
      ${sys && sys.relay ? checkLine('This site', sys.relay.connected ? 'ok' : relay && relay.enabled ? 'warn' : '', sys.relay.connected ? `Connected${sys.siteName ? ` as ${sys.siteName}` : ''}` : sys.relay.detail || 'Not connected', '', sys.relay.connected ? 'Connected' : 'Not connected') : ''}
      <div class="cc-frow">${relay && relay.enabled ? btn('Turn calls between sites off', 'data-cc-act="relay-set" data-on=""', 's') : btn('Turn on calls between sites', 'data-cc-act="relay-set" data-on="1"')}</div>` : U.empty('Needs an internet connection'));
    const siteName = sys ? panel('This site', box('site', `<div class="cc-frow">${fld('Name other sites see', inp('name', sys.siteName || '', 'maxlength="40" placeholder="e.g. Suva office"'))}${btn('Save', 'data-cc-act="site-name"', 's')}</div>`)) : '';
    const siteTbl = panel('Sites', offices.length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Site PC</th><th>Version</th><th>Last seen</th><th>Relay</th><th><span class="cc-sr">Actions</span></th></tr></thead><tbody>
      ${offices.map((o) => `<tr><td><b>${esc(o.pc_name || '—')}</b></td><td>${esc(o.version || '—')}</td><td>${esc(ago(o.last_seen, ctx.now))}</td><td>${o.revoked ? pill('Disconnected', 'warn') : o.relay_seen ? pill('Connected', 'ok') : pill('Not yet')}</td>
        <td class="cc-r">${o.revoked ? btn('Allow again', `data-cc-act="relay-revoke" data-office="${esc(o.office_id)}" data-allow="1"`, 'sm s') : btn('Disconnect', `data-cc-act="relay-revoke" data-office="${esc(o.office_id)}" data-allow=""`, 'sm s')}</td></tr>`).join('')}</tbody></table></div>`
      : empty('No sites yet', 'Each PC that runs office phones is a site. They show here once the relay is on.'));
    const code = (model.business || {}).code || '';
    const branchPanel = panel('Connect a branch', `${branches.length ? `<div class="cc-tblwrap"><table class="cc-tbl"><thead><tr><th>Branch</th><th>Number</th><th>Branch code</th></tr></thead><tbody>${branches.map((b) => `<tr><td><b>${esc(b.name)}</b></td><td>${esc(b.ext || '—')}</td><td>${b.code ? `<span class="cc-mono">${esc(b.code)}</span> ${btn('Copy', `data-cc-act="copy" data-text="${esc(b.code)}"`, 'sm s')}` : '—'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${box('branch', `<div class="cc-frow">${fld('New branch', inp('name', '', 'maxlength="60" placeholder="e.g. Nadi"'))}${btn('Add branch', 'data-cc-act="branch-create"', 's')}</div>`)}
      <ol class="cc-steps"><li>On the branch’s always-on PC, install Riyeser Central from riyeser.com.</li><li>Sign in and join the business with its branch code${code ? ` (or the Company ID <span class="cc-mono">${esc(code)}</span>)` : ''}.</li>
        <li>In Control centre › Communications, press <b>Run the office phones on this PC</b>.</li><li>With calls between sites on, it connects by itself within 5 minutes and shows under Sites.</li></ol>`);
    const homePanel = panel('Phones at home', `${S.homeOut ? `<div class="cc-soft"><b>Type these into the phone at home (shown once):</b>${kvRow('Server', S.homeOut.server || S.homeOut.domain)}${kvRow('User name', S.homeOut.username)}${kvRow('Password', 'Hidden')}${S.homeOut.port ? kvRow('Port', S.homeOut.port) : ''}
        <div class="cc-frow">${btn('Copy password', 'data-cc-act="home-copy"', 'sm s')}${btn('Done', 'data-cc-act="home-close"', 'sm s')}</div></div>` : ''}
      ${devices.length ? devices.map((d) => checkLine(`${d.extension} · ${d.label || 'Phone at home'}`, d.online ? 'ok' : '', d.online ? 'Connected now' : d.last_seen ? `Last seen ${ago(d.last_seen, ctx.now).toLowerCase()}` : 'Not connected yet', btn('Remove', `data-cc-act="relay-device-remove" data-id="${esc(d.id)}" data-name="${esc(d.label || '')}"`, 'sm s'), d.online ? 'Connected' : 'Offline')).join('') : '<p class="cc-p cc-meta">A desk phone at someone’s home rings their extension through the relay.</p>'}
      ${c ? box('home', `<div class="cc-frow">${fld('Rings extension', exts.length ? sel('ext', exts) : '<span class="cc-meta">No extensions</span>')}${fld('Name', inp('label', '', 'maxlength="40" placeholder="e.g. Sam at home"'))}${btn('Add a phone at home', 'data-cc-act="relay-device-add"', 's')}</div>`) : ''}`);
    const hb = sys && sys.relayHost;
    const hostPanel = sys ? panel('The relay PC', `${hb && hb.installed ? checkLine('This PC is the relay', hb.running ? 'ok' : 'warn', hb.running ? `Running${hb.region ? ` · ${hb.region}` : ''}` : 'Installed but not answering. Restart this PC.', btn('Stop being the relay', 'data-cc-act="relay-stop"', 'sm s'), hb.running ? 'Running' : 'Check')
        : `<p class="cc-p">Most businesses use Riyeser’s relay and need nothing here. To run your own on this always-on PC, Windows asks for permission once.</p>${box('relayhost', `<div class="cc-frow">${fld('Name for it', inp('region', sys.siteName || '', 'maxlength="60" placeholder="e.g. Suva head office"'))}${btn('Make this PC the relay', 'data-cc-act="relay-host"', 's')}</div>`)}`}`) : '';
    let list = '';
    if (sys) {
      if (!rc) list = '<p class="cc-p cc-meta" role="status">Checking…</p>';
      else if (rc.unused) list = empty('Not used yet', 'Turn on calls between sites above to join other sites and phones at home.');
      else list = (rc.steps || []).filter((x) => !x.muted).map((x) => {
        const fix = x.fix && x.s !== 'ok' ? (U.FIXES.includes(x.fix.act) ? btn(esc(x.fix.label), `data-cc-act="relay-fix" data-fix="${esc(x.fix.act)}"`, 'sm') : x.fix.act === 'reserve' ? go('Fix it', 'system', 'sm s') : '') : '';
        return checkLine(x.title || x.k, U.TONE[x.s] != null ? U.TONE[x.s] : '', x.t || '', fix) + (x.how && x.s !== 'ok' ? `<ol class="cc-steps">${x.how.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>` : '');
      }).join('');
    }
    return `${banner(model, ctx, 'This site’s name, the checklist and the relay PC need the phones running here.')}
      <div class="cc-g2">${relayPanel}${siteName || panel('Sites', '')}</div>${siteTbl}
      <div class="cc-g2">${branchPanel}${homePanel}</div>
      ${sys ? panel('Connection checklist', list, { right: btn('Check again', 'data-cc-act="relay-recheck"', 'sm s') }) : ''}${hostPanel}`;
  }

  // ---------------------------------------------------------------- Call history (this PC)
  function calls(model, ctx) {
    const list = (sysOf(ctx).recent || []).slice(0, 100);
    const res = (x) => (x.result === 'answered' || x.answeredAt ? pill(x.duration ? `${Math.max(1, Math.round(x.duration / 60))} min` : 'Answered', 'ok') : x.result === 'busy' ? pill('Busy', 'warn') : pill('Missed', 'warn'));
    return list.length ? `<div class="cc-panel cc-tblwrap"><table class="cc-tbl"><thead><tr><th>When</th><th>From</th><th>To</th><th>Result</th></tr></thead><tbody>
      ${list.map((x) => `<tr><td>${esc(ago(x.start, ctx.now))}</td><td>${esc([x.from, x.fromName].filter(Boolean).join(' · ') || '—')}</td><td>${esc([x.to, x.toName].filter(Boolean).join(' · ') || '—')}</td><td>${res(x)}</td></tr>`).join('')}</tbody></table></div>
      <p class="cc-p cc-meta">Kept on this PC for 90 days.</p>` : `<div class="cc-panel">${empty('No calls yet', 'Calls between the office phones show here, kept on this PC for 90 days.')}</div>`;
  }

  // ---------------------------------------------------------------- Phone settings (this PC)
  // ---------------------------------------------------------------- Phone system (this PC): the first thing to set up
  function system(model, ctx) {
    const sys = sysOf(ctx); const o = ((model.comms || {}).offices || [])[0];
    const run = panel('1. Run the phones on this PC', sys
      ? `${checkLine(`Running on ${(ctx.phones && ctx.phones.pc) || 'this PC'}`, sys.state === 'running' ? 'ok' : 'warn', sys.state === 'running' ? `Phones reach it at ${sys.host || 'this PC'}. Keep this PC on: the desk phones only work while it runs.` : sys.state === 'waiting-licence' ? 'Waiting for Riyeser Link: start or renew it under Billing.' : sys.error || 'Starting…', '', sys.state === 'running' ? 'Running' : 'Check')}
        <label class="cc-inl"><input type="checkbox" data-cc-act="set-sww"${sys.startWithWindows ? ' checked' : ''}> Start with Windows, so the phones come back after a restart</label>
        <div class="cc-frow">${btn('Stop running the phones here', 'data-cc-act="phones-off"', 's')}</div>`
      : `<p class="cc-p">One always-on PC in the office runs the desk phones. Choose this one if it stays on and is plugged into the office network.${o ? ` They last ran on <b>${esc(o.pc_name || 'another PC')}</b>${o.fresh ? '' : `, ${esc(ago(o.last_seen, ctx.now).toLowerCase())}`}.` : ''}</p>
        <div class="cc-frow">${btn('Run the office phones on this PC', 'data-cc-act="phones-on"')}</div>`);
    if (!sys) return `${run}${note('The address, firewall, account and backup settings show here once the phones run on this PC.')}`;
    const a = (sys.adapters && sys.adapters.current) || {}; const list = (sys.adapters && sys.adapters.list) || []; const n = sys.names || {}; const fx = sys.fixedAddress;
    const win = U.phoneChecks(sys).filter((r) => /Firewall|Sleep|Internet/.test(r.title));
    return `${run}
      ${panel('2. Keep its address steady', `${kvRow('Address', a.address)}${kvRow('Network', [a.description || a.name, a.dhcp === false ? 'fixed' : a.dhcp ? 'given by the router' : ''].filter(Boolean).join(' · '))}${kvRow('Router', a.gateway)}${kvRow('Phones are given', n.server)}
        ${fx ? `<div class="cc-frow"><span class="cc-grow">Fixed at <b>${esc(fx.address || fx)}</b>.</span>${btn('Undo', 'data-cc-act="fixed-undo"', 'sm s')}</div>`
          : box('fixed', `<div class="cc-frow">${fld('Keep this PC at the address', inp('address', a.address || '', 'maxlength="15"'))}${btn('Keep it', 'data-cc-act="fixed-set"', 's')}${a.gateway ? btn('Open the router’s page', `data-cc-act="open-router" data-ip="${esc(a.gateway)}"`, 's') : ''}</div>
            <p class="cc-p cc-meta">Windows asks for permission. Reserving the address in the router does the same job.</p>`)}
        <details class="cc-more-box"><summary>More address settings</summary>
          ${list.length > 1 ? box('adapter', `<div class="cc-frow">${fld('Network to use', sel('name', [['', 'Choose for me'], ...list.map((x) => [x.name, `${x.name} · ${x.address}${x.virtual ? ' (virtual)' : ''}`])], a.chosen ? a.name : ''))}${btn('Use it', 'data-cc-act="set-adapter"', 's')}</div>`) : ''}
          <fieldset class="cc-fs"><legend class="cc-f">Give the phones</legend><label class="cc-inl"><input type="radio" name="pmode" value="address" data-cc-act="set-pmode"${n.mode !== 'name' ? ' checked' : ''}> this PC’s address (${esc(a.address || '—')})</label>
            <label class="cc-inl"><input type="radio" name="pmode" value="name" data-cc-act="set-pmode"${n.mode === 'name' ? ' checked' : ''}> its name on the network${n.router || n.mdns ? ` (${esc(n.router || n.mdns)})` : ''}, which follows it if the address changes</label></fieldset>
          <label class="cc-inl"><input type="checkbox" data-cc-act="set-pub"${sys.allowPublic ? ' checked' : ''}> Let phones outside the office network connect (only if you know you need it)</label>
          ${(sys.addressChanges || []).length ? `<p class="cc-p cc-meta">Recent changes: ${esc(sys.addressChanges.map((x) => `${ago(x.at, ctx.now)}: ${x.from} → ${x.to}`).join(' · '))}</p>` : ''}</details>`)}
      ${panel('3. Windows and the internet', win.map((r) => checkLine(r.title, r.tone, r.text, r.act || '')).join(''))}
      <div class="cc-g2">
        ${panel('Riyeser account', sys.signedIn ? `${checkLine('Signed in', 'ok', `${sys.business ? `${sys.business} · ` : ''}people and ring groups come from Riyeser Link${sys.teamSyncedAt ? `, last brought in ${ago(sys.teamSyncedAt, ctx.now).toLowerCase()}` : ''}.`, '', 'On')}
            <div class="cc-frow">${btn('Bring in people now', 'data-cc-act="link-sync"', 's')}${btn('Sign out', 'data-cc-act="link-signout"', 's')}</div>`
          : box('signin', `<p class="cc-p">Sign in with your Riyeser account so people and ring groups come in by themselves.</p><div class="cc-fgrid">${fld('Email', inp('email', '', 'type="email" autocomplete="username"'))}${fld('Password', '<input name="password" type="password" autocomplete="current-password">')}</div>
            <div class="cc-frow">${btn('Sign in', 'data-cc-act="link-signin"')}</div>`))}
        ${panel('Backup', `<p class="cc-p">The phones’ people, extensions, ring groups and phones, in one file. It holds the phones’ passwords: keep it safe.</p>
          <div class="cc-frow">${btn('Save to a file', 'data-cc-act="ph-export"', 's')}${btn('Bring back from a file', 'data-cc-act="ph-import"', 's')}</div>`)}
      </div>`;
  }

  // ---------------------------------------------------------------- Overview: status, setting up, what needs you
  function overview(model, ctx) {
    const sys = sysOf(ctx); const c = model.comms || null; const o = c && (c.offices || [])[0];
    const exts = sys ? (sys.people || []).length : c ? (c.extensions || []).filter((e) => e.type !== 'group').length : 0;
    const phs = sys ? sys.phones || [] : c ? (c.phones || []).filter((p) => p.assigned) : [];
    const online = phs.filter((p) => p.registered).length; const found = sys ? (sys.found || []).length : 0;
    const groups = c ? c.groups || [] : []; const relay = c && c.relay;
    const runningSomewhere = !!sys || !!(o && o.fresh);
    // status
    const where = sys ? `Running on ${(ctx.phones && ctx.phones.pc) || 'this PC'}` : o ? `Running on ${o.pc_name || 'another PC'}${o.fresh ? '' : ` · last seen ${ago(o.last_seen, ctx.now).toLowerCase()}`}` : 'Not running yet';
    const status = `<div class="cc-panel cc-status"><i class="cc-dot ${U.tn(runningSomewhere ? 'ok' : 'warn')}"></i><div class="cc-t"><b>Office phones: ${esc(where)}</b>
      <small>${esc([`${online} of ${plural(phs.length, 'desk phone')} online`, plural(exts, 'extension'), plural(groups.length, 'ring group'), `calls between sites ${relay && relay.enabled ? 'on' : 'off'}`].join(' · '))}</small></div>
      ${runningSomewhere ? pill(sys ? 'This PC' : 'Running', 'ok') : btn('Run the office phones on this PC', 'data-cc-act="phones-on"', 'sm')}</div>`;
    // setting up
    const steps = [
      ['Run the phones on an always-on PC', runningSomewhere, runningSomewhere ? where : 'One PC in the office runs the desk phones.', 'system'],
      ['Give everyone an extension', exts > 0, exts ? `${plural(exts, 'extension')}` : 'People from Riyeser Link get one by themselves; add shared phones too.', 'extensions'],
      ['Add your desk phones', phs.length > 0 && !found, found ? `${plural(found, 'new phone is', 'new phones are')} waiting to be given to someone.` : phs.length ? plural(phs.length, 'desk phone') : 'Plug them in: Central finds them.', 'phones'],
      ['Make ring groups', groups.length > 0 && !groups.some((g) => g.needs_review), groups.some((g) => g.needs_review) ? 'Some groups need a look.' : groups.length ? plural(groups.length, 'ring group') : 'One number that rings several people.', 'groups'],
      ['Other sites and phones at home', !!(relay && relay.enabled), relay && relay.enabled ? 'Calls between sites are on.' : 'Only if you have a branch or someone at home.', 'sites', true],
    ];
    const done = steps.filter((x) => x[1]).length;
    const setup = steps.every((x) => x[1] || x[4]) ? '' : panel('Setting up', steps.map(([t, ok, txt, tab, opt], i) => checkLine(`${i + 1}. ${t}${opt && !ok ? ' (optional)' : ''}`, ok ? 'ok' : '', txt,
      ok ? '' : tab === 'system' && !sys ? btn('Run here', 'data-cc-act="phones-on"', 'sm') : go(opt ? 'Set up' : 'Go', tab, 'sm s'), ok ? 'Done' : false)).join(''), { right: `<span class="cc-meta">${done} of ${steps.length} done</span>` });
    // what needs you
    const need = [];
    if (o && !o.fresh && !sys) need.push(['The phone system hasn’t been seen', `${o.pc_name || 'The office PC'} was last seen ${ago(o.last_seen, ctx.now).toLowerCase()}. Turn it on, or run the phones on this PC.`, btn('Run here', 'data-cc-act="phones-on"', 'sm')]);
    if (found) need.push([`${plural(found, 'new desk phone')} waiting`, 'Give each one an extension.', go('Give them out', 'phones', 'sm s')]);
    for (const p of phs.filter((x) => !x.registered).slice(0, 3)) need.push([`${p.label || p.name || U.phoneLabel(p)} is offline`, 'Check its cable and power, or restart it.', sys ? go('Troubleshoot', 'check', 'sm s') : '']);
    if (groups.some((g) => g.needs_review)) need.push(['A ring group needs a look', 'People joined or left: check who answers.', go('Ring groups', 'groups', 'sm s')]);
    if (sys) for (const r of U.phoneChecks(sys).filter((x) => x.tone !== 'ok' && !/Phone system/.test(x.title))) need.push([r.title, r.text, go('Fix it', 'system', 'sm s')]);
    const attention = panel('Needs attention', need.length ? need.map(([t, x, b]) => checkLine(t, 'warn', x, b, false)).join('') : checkLine('Nothing needs you', 'ok', 'Everything is working.', '', 'All good'));
    return `${status}${setup}${attention}${emergency()}`;
  }

  function render(tab, model, ctx) {
    switch (tab) {
      case 'overview': return overview(model, ctx);
      case 'system': case 'phonesettings': return system(model, ctx);
      case 'extensions': return sysOf(ctx) ? extensions(model, ctx) : null;
      case 'phones': case 'add': return deskTab(model, ctx);
      case 'check': return check(model, ctx);
      case 'groups': return groups(model, ctx);
      case 'sites': return sites(model, ctx);
      case 'calls': return sysOf(ctx) ? calls(model, ctx) : null;
      default: return null;
    }
  }

  // ---------------------------------------------------------------- the buttons
  /** The inputs of the form a button is in: { name: value }; checkboxes named x[] -> a list of the ticked values. */
  function vals(el) {
    const f = el && el.closest ? el.closest('[data-ccp-form]') : null; const out = {}; if (!f) return out;
    f.querySelectorAll('[name]').forEach((i) => {
      if (/\[\]$/.test(i.name)) { const k = i.name.slice(0, -2); out[k] = out[k] || []; if (i.checked) out[k].push(i.value); return; }
      if (i.type === 'radio') { if (i.checked) out[i.name] = i.value; return; }
      out[i.name] = i.type === 'checkbox' ? i.checked : i.value;
    });
    return out;
  }
  const ACTS = new Set(['ext-dnd', 'ext-newpw', 'ext-remove', 'ext-add', 'phone-edit', 'phone-save', 'phone-unassign', 'phone-replace', 'phone-settings', 'phone-find', 'phone-restart', 'phone-assign',
    'phone-ignore', 'phone-manual', 'phone-copy', 'manual-close', 'phone-byhand', 'bulk-file', 'bulk-template', 'bulk-check', 'bulk-add', 'phones-recheck', 'phones-firewall', 'grp-new', 'grp-edit',
    'grp-cancel', 'grp-save', 'grp-del', 'grp-confirm', 'relay-set', 'relay-revoke', 'branch-create', 'relay-device-add', 'relay-device-remove', 'home-copy', 'home-close', 'site-name', 'relay-host',
    'relay-stop', 'relay-recheck', 'relay-fix', 'set-sww', 'set-pub', 'set-adapter', 'set-pmode', 'fixed-set', 'fixed-undo', 'open-router', 'link-sync', 'link-signin', 'link-signout', 'ph-export',
    'ph-import', 'ph-logs']);
  // these change the phone system on this PC, so they need it running here
  const LOCAL = new Set(['ext-dnd', 'ext-newpw', 'ext-remove', 'ext-add', 'phone-save', 'phone-unassign', 'phone-replace', 'phone-settings', 'phone-find', 'phone-restart', 'phone-assign', 'phone-ignore',
    'phone-manual', 'phone-byhand', 'bulk-file', 'bulk-template', 'bulk-check', 'bulk-add', 'phones-recheck', 'phones-firewall', 'site-name', 'relay-host', 'relay-stop', 'relay-recheck', 'relay-fix',
    'set-sww', 'set-pub', 'set-adapter', 'set-pmode', 'fixed-set', 'fixed-undo', 'open-router', 'link-sync', 'link-signin', 'link-signout', 'ph-export', 'ph-import', 'ph-logs']);

  async function act(name, data = {}, el = null) {
    if (!ACTS.has(name) || !H) return false;
    if (LOCAL.has(name) && !H.running()) { H.toast('Run the office phones on this PC first: press Run the office phones here.'); return true; }
    const { call, admin, toast, confirm } = H; const v = vals(el);
    const local = async (msg) => { await H.reloadPhones(); if (msg) toast(msg); };
    const online = async (msg) => { await H.reloadBiz(); if (H.running()) call('link:sync').catch(() => null); if (msg) toast(msg); };
    switch (name) {
      // extensions
      case 'ext-dnd': await call('link:dnd', data.ext, !!(el && el.checked)); await local(el && el.checked ? `Extension ${data.ext} doesn’t ring now.` : `Extension ${data.ext} rings again.`); return true;
      case 'ext-newpw':
        if (!(await confirm({ title: `New phone password for ${data.name || data.ext}?`, body: 'Desk phones given to this extension get it when they restart. Phones or apps set up by hand need the new password typed in.', ok: 'Make a new password' }))) return true;
        S.manual = await call('link:resetPassword', data.ext); await local('New password made. Copy it below.'); return true;
      case 'ext-remove':
        if (!(await confirm({ title: `Take ${data.name || 'this person'} off the phones?`, body: 'Their extension stops ringing. Their call history stays.', ok: 'Take them off' }))) return true;
        await call('link:removePerson', data.id); await local('Taken off the phones.'); return true;
      case 'ext-add': {
        const nm = String(v.name || '').trim(); if (!nm) { toast('Type a name first.'); return true; }
        const r = v.kind === 'shared' ? await call('link:addShared', nm, v.ext || null) : await call('link:addPerson', nm, v.ext || null);
        await local(`${nm} is extension ${(r && (r.ext || r.extension)) || v.ext || ''}.`.replace(/ \.$/, '.')); return true; }
      // desk phones
      case 'phone-edit': S.editPhone = S.editPhone === data.mac ? '' : data.mac; H.draw(); return true;
      case 'phone-save':
        await call('link:label', data.mac, { name: v.name || '', location: v.location || '', note: v.note || '' });
        if (v.ext && v.ext !== data.was) await call('link:movePhone', data.mac, { ext: v.ext });
        S.editPhone = ''; await local(v.ext && v.ext !== data.was ? `Saved. The phone rings ${v.ext} once it restarts.` : 'Saved.'); return true;
      case 'phone-unassign':
        if (!(await confirm({ title: 'Take this phone back?', body: 'It stops ringing its extension and waits under Add phone to be given to someone else.', ok: 'Take it back' }))) return true;
        await call('link:unassign', data.mac); S.editPhone = ''; await local('Taken back. It’s under Add phone.'); return true;
      case 'phone-replace':
        if (!Bulk.normaliseMac(v.newmac)) { toast('Type the new phone’s MAC address (on its sticker).'); return true; }
        await call('link:replace', data.mac, v.newmac); S.editPhone = ''; await local('Replaced. Plug in the new phone: it sets itself up in a minute.'); return true;
      case 'phone-settings': {
        const s = {}; for (const k of ['displayName', 'label', 'timeFormat', 'language', 'timezone', 'ringtone', 'ringVolume', 'dnd']) if (v[k] != null && v[k] !== '') s[k] = v[k];
        await call('link:phoneSettings', data.mac, s); await local('Saved. Restart the phone to use them now.'); return true; }
      case 'phone-find': { const mac = data.mac || v.mac; if (!mac) return true; await call('link:findPhone', mac); toast('Ringing for 5 seconds.'); return true; }
      case 'phone-restart':
        if (!(await confirm({ title: `Restart ${data.name || 'this phone'}?`, body: 'A call on it now is cut off. It takes about a minute to come back.', ok: 'Restart' }))) return true;
        await call('link:restartPhone', data.mac, true); toast('Restarting. It’s back in about a minute.'); setTimeout(() => H.reloadPhones(), 60000); return true;
      case 'phone-assign': {
        const row = el && el.closest('.cc-card, tr'); const s = row && row.querySelector('select[data-cc-ext]'); const ext = s && s.value;
        if (!ext) { toast('Choose an extension first.'); return true; }
        await call('link:assign', data.mac, ext, data.vendor || undefined); await local(`Added. It rings extension ${ext} and sets itself up within a minute.`); return true; }
      case 'phone-ignore':
        if (!(await confirm({ title: 'Not one of your phones?', body: 'It’s hidden from the new phones and doesn’t get any settings.', ok: 'Hide it' }))) return true;
        await call('link:ignore', data.mac); await local('Hidden.'); return true;
      case 'phone-manual': { const ext = data.ext || v.ext; if (!ext) { toast('Choose an extension first.'); return true; } S.manual = await call('link:manual', ext); H.draw(); return true; }
      case 'phone-copy': if (S.manual && S.manual.password) { await call('link:copy', S.manual.password); toast('Password copied. Paste it into the phone’s page.'); } return true;
      case 'manual-close': S.manual = null; H.draw(); return true;
      case 'phone-byhand': {
        if (!Bulk.normaliseMac(v.mac)) { toast('Type the phone’s MAC address. It’s on the sticker under the phone.'); return true; }
        const brand = (VENDORS.find((x) => x[0] === v.brand) || ['', ''])[1];
        const r = await call('link:bulkAdd', [{ line: 1, macText: v.mac, model: brand, ext: v.ext || '', person: '', name: '', location: v.location || '' }], {});
        await local((r && r.summary) || Bulk.summary(r || {})); return true; }
      case 'bulk-file': { const f = await call('link:openFile', ['csv', 'txt']); if (f) { S.bulk.text = f.text; S.bulk.prev = null; H.draw(); toast(`Read ${f.name}. Press Check the list.`); } return true; }
      case 'bulk-template': { const p = await call('link:saveTemplate'); if (p) toast(`Template saved: ${String(p).split(/[\\/]/).pop()}`); return true; }
      case 'bulk-check': case 'bulk-add': {
        Object.assign(S.bulk, { text: v.text != null ? v.text : S.bulk.text, mode: v.mode || S.bulk.mode, start: String(v.start || S.bulk.start).replace(/\D/g, '') || '101' });
        S.bulk.rows = Bulk.parseInput(S.bulk.text).rows; const opts = { start: S.bulk.start, auto: S.bulk.mode === 'auto', shared: S.bulk.mode === 'auto' };
        if (!S.bulk.rows.length) { toast('Paste MAC addresses or import a CSV first.'); return true; }
        if (name === 'bulk-check') { S.bulk.prev = await call('link:bulkPreview', S.bulk.rows, opts); H.draw(); return true; }
        const r = await call('link:bulkAdd', S.bulk.rows, opts); S.bulk = { text: '', rows: [], prev: null, mode: S.bulk.mode, start: S.bulk.start }; await local(r && r.summary); return true; }
      case 'phones-recheck': toast('Checking…'); await call('link:recheckAddress').catch(() => null); await local('Checked.'); return true;
      case 'phones-firewall': toast('Windows asks for permission…'); await call('link:firewall'); await local(); return true;
      // ring groups
      case 'grp-new': S.editGroup = 'new'; H.draw(); return true;
      case 'grp-edit': S.editGroup = data.id; H.draw(); return true;
      case 'grp-cancel': S.editGroup = null; H.draw(); return true;
      case 'grp-save': {
        const g = data.id ? ((H.model().comms || {}).groups || []).find((x) => x.id === data.id) : null;
        const info = { name: g && g.branch_id ? g.name : v.name, extension: g && g.branch_id ? g.extension : v.extension, strategy: v.strategy, ring_seconds: v.ring_seconds, timeout_seconds: v.timeout_seconds,
          fallback: v.fallback, fallback_group: v.fallback_group, fallback_user: v.fallback_user };
        if (!g && !String(info.name || '').trim()) { toast('Give the group a name, e.g. Sales.'); return true; }
        const people = [...(v.m || []).map((id) => ({ user_id: id })), ...((g && g.members) || []).filter((m) => m.phone_ext).map((m) => ({ phone_ext: m.phone_ext, phone_name: m.name }))];
        await admin('ringGroupSave', { id: data.id || null, info, people }); S.editGroup = null; await online('Saved. The office phones pick it up within a minute.'); return true; }
      case 'grp-del':
        if (!(await confirm({ title: `Delete ${data.name || 'this ring group'}?`, body: 'Its number stops working. The people in it keep their own extensions.', ok: 'Delete' }))) return true;
        await admin('ringGroupDelete', { id: data.id }); await online('Deleted.'); return true;
      case 'grp-confirm': await admin('ringGroupsConfirm', {}); await online('Kept as they are.'); return true;
      // sites, relay, branches, phones at home
      case 'relay-set': {
        const on = !!data.on;
        if (!on && !(await confirm({ title: 'Turn calls between sites off?', body: 'Each office keeps calling inside itself. Phones at home stop working until it’s on again.', ok: 'Turn off' }))) return true;
        await admin('relaySet', { on }); await online(on ? 'On. Each site connects within 5 minutes.' : 'Off.'); if (H.running()) H.loadRelay(true); return true; }
      case 'relay-revoke': await admin('relayRevoke', { office: data.office, allow: !!data.allow }); await online(data.allow ? 'Allowed again. It reconnects within 5 minutes.' : 'Disconnected from the relay.'); return true;
      case 'branch-create': { const nm = String(v.name || '').trim(); if (!nm) { toast('Type the branch’s name.'); return true; } await admin('branchCreate', { name: nm }); await online(`${nm} added. Its branch code is in the list.`); return true; }
      case 'relay-device-add': S.homeOut = await admin('relayDeviceAdd', { ext: v.ext, label: v.label }); await online('Added. Type the settings into the phone at home.'); return true;
      case 'relay-device-remove':
        if (!(await confirm({ title: `Remove ${data.name || 'this phone at home'}?`, body: 'It stops working straight away.', ok: 'Remove' }))) return true;
        await admin('relayDeviceRemove', { id: data.id }); await online('Removed.'); return true;
      case 'home-copy': if (S.homeOut && S.homeOut.password) { await call('link:copy', S.homeOut.password); toast('Password copied.'); } return true;
      case 'home-close': S.homeOut = null; H.draw(); return true;
      case 'site-name': await call('link:site-name', v.name || ''); await local('Saved.'); return true;
      case 'relay-host': {
        if (!(await confirm({ title: 'Make this PC the relay?', body: 'Your sites and phones at home connect through it. Windows asks for permission, and this PC must stay on.', ok: 'Make it the relay' }))) return true;
        const code = await admin('relayEnrollCode', { region: v.region || '' }); toast('Windows asks for permission…');
        const r = await call('link:relay-host', { code: code && code.code });
        await local(r && r.ok ? 'This PC is now the relay. Your sites connect to it by themselves.' : `The relay wasn’t set up: ${(r && r.out) || 'cancelled'}`); H.loadRelay(true); return true; }
      case 'relay-stop':
        if (!(await confirm({ title: 'Stop this PC being the relay?', body: 'Sites and phones at home move to another relay if there is one; if not, they can’t call each other.', ok: 'Stop' }))) return true;
        toast('Windows asks for permission…'); await call('link:relay-stop', {}); await local('Stopped.'); H.loadRelay(true); return true;
      case 'relay-recheck': H.loadRelay(true); return true;
      case 'relay-fix': { if (data.fix === 'keepawake') toast('Windows asks for permission…'); const r = await call('link:relay-fix', data.fix);
        toast(r && r.ok === false ? r.error || 'That didn’t work.' : 'Done.'); H.loadRelay(true); return true; }
      // phone settings
      case 'set-sww': await call('link:startWithWindows', !!(el && el.checked)); await local('Saved.'); return true;
      case 'set-pub': await call('link:allowPublic', !!(el && el.checked)); await local('Saved.'); return true;
      case 'set-adapter': await call('link:adapter', v.name || ''); await local('Saved. The phones follow within a minute.'); return true;
      case 'set-pmode': { const r = await call('link:phoneAddress', el ? el.value : 'address'); await local(r ? `Desk phones now get ${r.server}. They pick it up as they restart.` : ''); return true; }
      case 'fixed-set': toast('Windows asks for permission…'); await call('link:fixedAddress', String(v.address || '').trim()); await local('This PC keeps its address now.'); return true;
      case 'fixed-undo': toast('Windows asks for permission…'); await call('link:undoFixed'); await local('The router gives this PC its address again.'); return true;
      case 'open-router': await call('link:openRouter', data.ip); return true;
      case 'link-sync': { const r = await call('link:sync'); await local(r && r.status === 'synced' ? `Brought in ${plural(r.people || 0, 'person', 'people')}.` : (r && (r.error || r.why)) || 'Done.'); return true; }
      case 'link-signin': await call('link:signIn', v.email || '', v.password || ''); await local('Signed in.'); return true;
      case 'link-signout':
        if (!(await confirm({ title: 'Sign the phones out of Riyeser?', body: 'The phones keep working with the people they have. New people stop coming in.', ok: 'Sign out' }))) return true;
        await call('link:signOut'); await local('Signed out.'); return true;
      case 'ph-export': { const f = await call('link:export'); if (f) toast('Saved. Keep the file safe: it holds the phones’ passwords.'); return true; }
      case 'ph-import': {
        if (!(await confirm({ title: 'Bring back the phones from a file?', body: 'People, extensions, ring groups and phones are replaced by the ones in the file.', ok: 'Choose the file' }))) return true;
        const r = await call('link:import'); await local(r ? `Brought back ${plural(r.people || 0, 'person', 'people')}, ${plural(r.groups || 0, 'group')} and ${plural(r.phones || 0, 'phone')}.` : ''); return true; }
      case 'ph-logs': await call('link:openLogs'); return true;
      default: return false;
    }
  }

  return { init, render, act, vals, ACTS, LOCAL, S };
});
