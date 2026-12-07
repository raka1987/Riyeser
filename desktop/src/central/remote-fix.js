// Remote fix (owner, 7 Dec 2026: "fix buttons only"): Riyeser Support can ask this PC to do ONE thing from a fixed list,
// and the person signed in here allows it or not, every time. Nothing else can be asked: no commands, no file paths, no
// screen. Riyeser online (remote_fix_* in team-chat.sql) only hands this PC's own requests to the person who linked it.
//
// Each tick (every 2 minutes, only when linked, signed in and not in demo mode): the waiting requests, one at a time,
// a question box (Allow / Don't allow), then only the matching built-in step from `actions`, and a one-line result.
// An action this PC doesn't know, or a program not on the list, is declined without asking.
'use strict';

/** The fixed list, with what the person at the PC is told. */
const ACTIONS = {
  recheck_licence: () => 'Check your Riyeser licence again now',
  check_updates: () => 'Check for program updates (installing still follows your update settings)',
  repair_program: (name) => `Repair ${name} (reinstall the latest version over it; your data is kept)`,
  send_diagnostics: () => 'Send Riyeser Support a fresh diagnostic report (technical details only, no passwords or business data)',
  restart_sync: () => 'Restart the online sync',
};

/** The question box's words for one request (only from this PC's own list; the reason is Support's, shown as theirs). */
function question(req, programName = (id) => id) {
  const label = ACTIONS[req.action](programName(req.program));
  const by = String(req.by || 'Riyeser Support').slice(0, 40);
  const reason = String(req.reason || '').slice(0, 300);
  return {
    title: 'Riyeser Support',
    message: `Riyeser Support (${by}) wants to:\n${label}`,
    detail: `Reason: ${reason}${req.ticket ? `\nHelp request: ${req.ticket}` : ''}\n\nOnly allow this if you asked Riyeser Support for help. Nothing else on this PC is changed, and Riyeser Support can't see your screen.`,
  };
}

function createRemoteFix({ online, deviceId, readCompany, isDemo = () => false, ask, actions, programs = [], programName = (id) => id, log = () => {} }) {
  let busy = false; let last = { at: 0, state: 'idle' };
  const known = (r) => r && Object.prototype.hasOwnProperty.call(ACTIONS, r.action) && typeof actions[r.action] === 'function'
    && (r.action !== 'repair_program' || programs.includes(r.program));
  async function one(dev, r) {
    if (!known(r)) {   // never asked: declined, and Support sees why
      await online.rpc('remote_fix_answer', { req: r.id, device: dev, allow: false }).catch(() => null);
      log(`Declined an unknown fix (${String(r && r.action).slice(0, 40)})`);
      return 'refused';
    }
    const allow = !!(await ask(question(r, programName), r));
    const st = await online.rpc('remote_fix_answer', { req: r.id, device: dev, allow });
    if (!allow || st !== 'allowed') return allow ? 'gone' : 'declined';
    let ok = true; let msg = '';
    try { msg = String((await actions[r.action](r)) || 'Done'); } catch (e) { ok = false; msg = String((e && e.message) || e || 'It didn’t work'); }
    await online.rpc('remote_fix_done', { req: r.id, device: dev, ok, outcome: msg.slice(0, 300) }).catch(() => null);
    log(`${r.action}${r.program ? ` ${r.program}` : ''}: ${ok ? 'done' : 'failed'} (${msg.slice(0, 120)})`);
    return ok ? 'done' : 'failed';
  }
  async function tick() {
    if (busy) return last;
    busy = true;
    try {
      if (isDemo()) return (last = { at: Date.now(), state: 'demo' });
      const c = readCompany ? readCompany() : null;
      if (!c || c.mode !== 'online' || !c.workspace_id || !online.session) return (last = { at: Date.now(), state: 'idle' });
      const dev = deviceId(); if (!dev) return (last = { at: Date.now(), state: 'idle' });
      const list = await online.rpc('remote_fix_waiting', { device: dev });
      const done = [];
      for (const r of Array.isArray(list) ? list.slice(0, 3) : []) done.push(await one(dev, r));
      return (last = { at: Date.now(), state: done.length ? 'answered' : 'nothing', results: done });
    } catch (e) {
      return (last = { at: Date.now(), state: 'offline', error: String((e && e.message) || e).slice(0, 200) });
    } finally { busy = false; }
  }
  return { tick, status: () => ({ ...last }) };
}

module.exports = { ACTIONS, question, createRemoteFix };
