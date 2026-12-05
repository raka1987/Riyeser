// "Updates" inside every Riyeser program (Help → Updates), installed by Riyeser Central.
//
// The programs don't install anything themselves: they ask Central, which keeps one updater for the whole PC (the
// automatic updates, the Update now? box, Admin → Updates). The hand-off is a small folder next to company.json and
// licence.json, the same way the programs already read what Central keeps for them:
//
//   %APPDATA%\Riyeser\updates\central.json        written by Central (only Central): who it is and what it knows
//     { v: 1, central: { version, at }, mode, inWork, workEnd, canApprove, demo, checkedAt,
//       programs: { <id>: { installed, latest, notes, waiting, scheduled } } }
//     `at` is refreshed every minute while Central runs: a file older than STALE_MS means Central isn't running.
//   %APPDATA%\Riyeser\updates\request-<id>.json   written by a program: "please update me" (one at a time)
//     { v: 1, id, action: 'now' | 'at' | 'after-close', at, version, admin, by, busy, nonce, ts }
//   %APPDATA%\Riyeser\updates\reply-<id>.json     Central's answer: { v: 1, id, nonce, ok, state, message, at }
//     state: 'closing' (Update now: Central closes the program, installs, opens it again), 'scheduled', 'refused',
//     'busy' (a till shift is still open), 'up-to-date', 'done', 'failed'.
//
// What a request can do is deliberately small: ask Central to install, sooner, the official update of THAT program that
// Central already found (checked and verified exactly as Update all does). It can't name a file, a version, an address
// or another program, and Central applies its own rules again (below) whatever the program says. Requests are read
// only from this Windows user's own folder; anything malformed, too big, old or for an unknown program is deleted.
//
// The rules (the same as Central's own Update now? box and Admin → Updates → "When to install updates"):
//   - Demo mode never installs updates.
//   - "Only when I approve": only an owner or admin may update (the program says its signed-in person is an admin,
//     or an owner or admin is signed in to Central on this PC). Others see "Your administrator will update this".
//   - "Outside work hours" (the default): during work hours, Update now (and a time inside work hours) needs an owner
//     or admin; anyone may choose a time after work.
//   - "As soon as possible": anyone may update now (it would install as soon as the program closed anyway).
//   - Update now waits while a till shift is open in POS: "Update after closing the till" schedules it instead; and
//     while the program says work is still open (request's busy: a Payroll pay run not finalised, unsaved changes,
//     As Built photos still being sent): "Update after I close …" schedules it instead.
const fs = require('fs');
const path = require('path');

const V = 1;
const STALE_MS = 3 * 60 * 1000;          // central.json older than this: Central isn't running
const HEARTBEAT_MS = 60 * 1000;
const POLL_MS = 2000;
const REQUEST_MAX_AGE_MS = 10 * 60 * 1000;
const REQUEST_MAX_BYTES = 4096;
const GAP_MS = 10 * 1000;                 // one request per program every 10 seconds
const ACTIONS = ['now', 'at', 'after-close'];
const BUSY = ['payrun', 'unsaved', 'uploading'];
// Update now refused while the program says work is still open: what to do instead
const BUSY_MESSAGE = {
  payrun: 'Finish or save the pay run first, or choose Update after I close Payroll.',
  unsaved: 'Save your changes first, or choose to update when you close the program.',
  uploading: 'Photos are still being sent. Wait for them to finish, or choose to update when you close the program.',
};
const MAX_AHEAD_MS = 8 * 24 * 3600 * 1000;

const dirFor = (appData) => path.join(appData, 'Riyeser', 'updates');
const writeJson = (fsx, file, data) => { const tmp = `${file}.${process.pid}.tmp`; fsx.writeFileSync(tmp, JSON.stringify(data, null, 2)); fsx.renameSync(tmp, file); };
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);

/**
 * A request file's contents, checked: { ok: true, req } or { ok: false, why }. fileId: the <id> in request-<id>.json;
 * known: the program ids Central updates (never Central itself: it has its own Update now).
 */
function validateRequest(raw, { fileId, known, now }) {
  let r;
  try { r = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return { ok: false, why: 'not JSON' }; }
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, why: 'not an object' };
  if (r.v !== V) return { ok: false, why: 'unknown version' };
  if (typeof r.id !== 'string' || r.id !== fileId || !known.includes(r.id)) return { ok: false, why: 'unknown program' };
  if (!ACTIONS.includes(r.action)) return { ok: false, why: 'unknown action' };
  if (typeof r.nonce !== 'string' || !/^[A-Za-z0-9_-]{6,64}$/.test(r.nonce)) return { ok: false, why: 'bad nonce' };
  const ts = Number(r.ts);
  if (!Number.isFinite(ts) || ts > now + 60000 || now - ts > REQUEST_MAX_AGE_MS) return { ok: false, why: 'too old' };
  let at = 0;
  if (r.action === 'at') {
    at = Number(r.at) || 0;   // 0: tonight (after work hours)
    if (at && (at < now - 60000 || at > now + MAX_AHEAD_MS)) return { ok: false, why: 'bad time' };
  }
  // busy: work the program says is still open (a pay run not finalised, unsaved changes, photos still uploading)
  const busy = BUSY.includes(r.busy) ? r.busy : '';
  return { ok: true, req: { id: r.id, action: r.action, at, version: clip(r.version, 20), admin: r.admin === true, by: clip(r.by, 60), busy, nonce: r.nonce, ts } };
}

/**
 * May this request go ahead? null when it may, else { state, message } (the plain answer the program shows).
 * when: { mode, inWorkNow, inWorkAt }; admin: the program's person is an owner or admin, or Central has one signed in.
 */
function gate(req, { mode = 'outside', inWorkNow = false, inWorkAt = false, admin = false, demo = false } = {}) {
  if (demo) return { state: 'refused', message: 'Demo mode never installs updates. Leave demo mode in Riyeser Central first.' };
  if (mode === 'approve' && !admin) return { state: 'refused', message: 'Your administrator will update this.' };
  if (admin || mode === 'asap') return null;
  if (req.action !== 'at' && inWorkNow) return { state: 'refused', message: 'It’s work hours, so an owner or admin approves updates. Choose a time after work instead.' };
  if (req.action === 'at' && req.at && inWorkAt) return { state: 'refused', message: 'That time is inside work hours, so an owner or admin approves it. Choose a time after work.' };
  return null;
}

/**
 * Add this program to the times already chosen ("Set a time…" in Central, or another program) without moving
 * anything earlier than someone agreed to: the later of the two times. A Tonight with no time stays "not before the
 * end of work today". -> { items, after }
 */
function mergeSchedule(cur, { id, to, after, tonightAt }) {
  if (!cur || !cur.items || !Object.keys(cur.items).length) return { items: { [id]: to }, after };
  const items = { ...cur.items, [id]: to };
  const floor = cur.after ? Number(cur.after) : tonightAt;
  return { items, after: Math.max(after, floor || 0) };
}

/** The line a program shows from Central's "why it's waiting" (auto-update WAITING), or ''. */
const waitingLine = (why) => (why ? String(why) : '');

/**
 * What Central publishes for the programs (central.json). installed: { id: version } (Central's own view of this PC);
 * latest: updates.latestFromRelease(...) or null; summary: autoUpdater.summary(); canApprove: an owner or admin can
 * approve on this PC right now (signed in, or the unlocked Admin panel, or a person on their own).
 */
function statusFor({ version, now, mode, inWork, workEnd, canApprove = false, demo = false, installed = {}, latest = null, summary = {}, checkedAt = 0, known = [] }) {
  const programs = {};
  const tonight = (summary && summary.tonight) || null;
  for (const id of known) {
    if (!(id in installed) && !(latest && latest.products && latest.products[id])) continue;
    const l = latest && latest.products && latest.products[id];
    const scheduled = tonight && tonight.items && l && tonight.items[id] === l.version ? (tonight.after || -1) : null;   // -1: tonight, after work
    programs[id] = { installed: installed[id] || null, latest: l ? l.version : null, notes: l && l.notes ? clip(l.notes, 160) : '',
      waiting: waitingLine(summary && summary.waiting && summary.waiting[id]), scheduled };
  }
  return { v: V, central: { version, at: now }, mode, inWork: !!inWork, workEnd: workEnd || '18:00', canApprove: !!canApprove, demo: !!demo,
    checkedAt: checkedAt || 0, programs };
}

/**
 * The bridge. deps:
 *   appData; fsx (fs); now(); version (Central's); known (program ids it updates)
 *   info() -> { mode, hours, inWorkAt(ms), afterWork(ms), demo, installed, latest, summary, checkedAt } (what Central knows now)
 *   canApprove() -> Promise<string|null> (who approves on this PC, or null)
 *   busy() -> Promise<{ id: reason }> (auto-update.busyFrom: 'till-open', 'unsent')
 *   updateNow(id) -> Promise<{ done, failed }> (Central's own Update: closes the program, installs, opens it again)
 *   schedule({ items, after, by }) (autoUpdater.tonight); checkSoon() (download what's needed now)
 *   reopen(id) (open the program again when it closed itself for the update)
 *   log(entry) (Central's install log); later(fn, ms) (setTimeout, for the tests)
 */
function createBridge(deps) {
  const d = { fsx: fs, now: Date.now, log: () => {}, checkSoon: () => {}, reopen: () => {}, known: [], later: (fn, ms) => setTimeout(fn, ms), ...deps };
  const dir = dirFor(d.appData);
  const last = {};   // id -> when its last request was handled
  let timer = null; let beat = null; let working = false; let lastStatus = null;

  const ensureDir = () => { try { d.fsx.mkdirSync(dir, { recursive: true }); return true; } catch { return false; } };
  const reply = (id, nonce, body) => { try { writeJson(d.fsx, path.join(dir, `reply-${id}.json`), { v: V, id, nonce, at: d.now(), ...body }); } catch { /* the program says Central didn't answer */ } };

  async function publish() {
    if (!ensureDir()) return null;
    let canApprove = false; try { canApprove = !!(await d.canApprove()); } catch { canApprove = false; }
    const i = (await Promise.resolve(d.info()).catch(() => null)) || {};
    const now = d.now();
    lastStatus = statusFor({ version: d.version, now, mode: i.mode, inWork: i.inWorkAt ? i.inWorkAt(now) : false, workEnd: (i.hours && i.hours.end) || '18:00',
      canApprove, demo: !!i.demo, installed: i.installed || {}, latest: i.latest || null, summary: i.summary || {}, checkedAt: i.checkedAt || 0, known: d.known });
    try { writeJson(d.fsx, path.join(dir, 'central.json'), lastStatus); } catch { return null; }
    return lastStatus;
  }

  async function handle(req) {
    const i = (await Promise.resolve(d.info()).catch(() => null)) || {};
    const now = d.now();
    const l = i.latest && i.latest.products && i.latest.products[req.id];
    const installed = (i.installed || {})[req.id] || req.version;
    if (!l || !l.version || !(i.newer ? i.newer(l.version, installed) : l.version !== installed)) return { ok: true, state: 'up-to-date', message: 'It’s up to date.' };
    let approver = null; try { approver = await d.canApprove(); } catch { approver = null; }
    const admin = req.admin || !!approver;
    const at = req.action === 'at' ? (req.at || (i.afterWork ? i.afterWork(now) : now)) : now;
    const g = gate(req, { mode: i.mode, inWorkNow: i.inWorkAt ? i.inWorkAt(now) : false, inWorkAt: i.inWorkAt ? i.inWorkAt(at) : false, admin, demo: !!i.demo });
    if (g) return { ok: false, ...g };
    const by = req.by ? `${req.by} (in the program)` : (approver || 'this PC');
    if (req.action === 'now') {
      let busy = {}; try { busy = (await d.busy()) || {}; } catch { busy = {}; }
      if (busy[req.id] === 'till-open') return { ok: false, state: 'busy', message: 'The till is still open. Close the till first, or choose Update after closing the till.' };
      if (req.busy) return { ok: false, state: 'busy', busy: req.busy, message: BUSY_MESSAGE[req.busy] };
      d.log({ id: req.id, version: l.version, stage: 'asked', how: 'from the program', detail: `update now, by ${by}` });
      // answered first, so the program can say "closing to update"; then Central's own Update (close, install, reopen)
      d.later(async () => {
        let r = null;
        try { r = await d.updateNow(req.id); } catch (e) { r = { done: [], failed: [{ id: req.id, message: e.message }] }; }
        const failed = ((r && r.failed) || []).find((f) => f.id === req.id);
        if (r && (r.done || []).includes(req.id)) { try { await d.reopen(req.id); } catch { /* opens next time */ } }
        reply(req.id, req.nonce, failed ? { ok: false, state: 'failed', message: `${failed.message || 'It didn’t install.'} ${failed.fix || ''}`.trim() } : { ok: true, state: 'done', message: `Updated to ${l.version}.` });
        publish().catch(() => null);
      }, 1500);
      return { ok: true, state: 'closing', message: `Closing to update to ${l.version}. It opens again by itself in about a minute.` };
    }
    const cur = (i.summary && i.summary.tonight) || null;
    const tonightAt = i.afterWork ? i.afterWork(now) : now;
    const s = mergeSchedule(cur, { id: req.id, to: l.version, after: at, tonightAt });
    await d.schedule({ items: s.items, after: s.after, by });
    d.log({ id: req.id, version: l.version, stage: 'asked', how: 'from the program', detail: `${req.action === 'after-close' ? 'after closing' : 'at a time'}, by ${by}` });
    try { d.checkSoon(); } catch { /* the next check downloads it */ }
    return { ok: true, state: 'scheduled', after: s.after, closeFirst: req.action === 'after-close',
      message: req.action === 'after-close' ? `Updates to ${l.version} once the program is closed${req.id === 'pos' ? ' and the till is closed' : ''}.` : 'Scheduled.' };
  }

  /** Read the requests waiting in the folder, answer each, and delete it. Never throws. */
  async function poll() {
    if (working) return 0;
    working = true; let n = 0;
    try {
      let names = [];
      try { names = d.fsx.readdirSync(dir); } catch { return 0; }
      for (const name of names) {
        const m = /^request-([a-z-]{2,24})\.json$/.exec(name);
        if (!m) continue;
        const file = path.join(dir, name);
        let raw = '';
        try { const st = d.fsx.statSync(file); if (st.size > REQUEST_MAX_BYTES) throw new Error('too big'); raw = d.fsx.readFileSync(file, 'utf8'); } catch { raw = null; }
        try { d.fsx.rmSync(file, { force: true }); } catch { /* read once anyway */ }
        if (raw == null) continue;
        const v = validateRequest(raw, { fileId: m[1], known: d.known, now: d.now() });
        if (!v.ok) { d.log({ id: m[1], stage: 'ignored', how: 'from the program', detail: v.why }); continue; }
        const req = v.req;
        if (last[req.id] && d.now() - last[req.id] < GAP_MS) { reply(req.id, req.nonce, { ok: false, state: 'refused', message: 'Just a moment, then try again.' }); continue; }
        last[req.id] = d.now(); n++;
        let r; try { r = await handle(req); } catch (e) { r = { ok: false, state: 'refused', message: e.message || 'Riyeser Central couldn’t do that.' }; }
        reply(req.id, req.nonce, r);
        if (r.state !== 'closing') publish().catch(() => null);
      }
    } finally { working = false; }
    return n;
  }

  function start(timers = { setInterval, clearInterval }) {
    publish().catch(() => null);
    const unref = (h) => { if (h && typeof h.unref === 'function') h.unref(); return h; };
    beat = unref(timers.setInterval(() => publish().catch(() => null), HEARTBEAT_MS));
    timer = unref(timers.setInterval(() => poll().catch(() => null), POLL_MS));
  }
  /** Central is closing: say so at once (the programs show "Riyeser Central isn't running" straight away). */
  function stop(timers = { clearInterval }) {
    if (beat) timers.clearInterval(beat); if (timer) timers.clearInterval(timer); beat = null; timer = null;
    try { const f = path.join(dir, 'central.json'); const s = JSON.parse(d.fsx.readFileSync(f, 'utf8')); writeJson(d.fsx, f, { ...s, central: { ...(s.central || {}), at: 0 } }); } catch { /* never written */ }
  }
  return { publish, poll, handle, start, stop, dir, status: () => lastStatus };
}

module.exports = { BUSY, BUSY_MESSAGE, V, STALE_MS, HEARTBEAT_MS, POLL_MS, REQUEST_MAX_AGE_MS, REQUEST_MAX_BYTES, ACTIONS, dirFor, validateRequest, gate, mergeSchedule, statusFor, createBridge };
