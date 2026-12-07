// Another business's books on this PC (owner, 7 Dec 2026). Every Riyeser program keeps its books on the PC
// (%USERPROFILE%\.riyeser for Accounting, Invoices, POS, Bookings and Estimate; %APPDATA% folders for the others), and no
// installer or uninstaller touches them. So a PC that was used by business A and is now signed in for business B would
// open A's books in B's programs: A's name, its people and what A's programs remembered. Central's first run asks first.
//
//   check(): what to ask, or null. 'other' when this PC was linked to a different online business before; 'unknown' when
//   there are books from before but Central can't tell whose (set up without an account, or no record): it asks rather
//   than guesses.
//   putAway(): the programs' data folders only are renamed "(before fresh start …)" with a fresh-start-log.json, exactly
//   like Settings → Fresh start, so "Bring back a fresh start…" brings them back. Central's own folder, the sign-in and
//   the new business's company.json stay. Nothing is ever deleted.
//   keep(): leave them, and don't ask again for this business.
const fs = require('fs');
const os = require('os');
const freshstart = require('./freshstart');
const { previousFile } = require('../core/online');

/** The program data folders a "start fresh for this business" puts away (not Central's own, not the shared files). */
const PROGRAM_FOLDERS = ['accounting', 'payroll', 'payroll-old', 'desk', 'pdf', 'team', 'linkoffice', 'services'];

const readJson = (f) => { try { const v = JSON.parse(fs.readFileSync(f, 'utf8')); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const writeJson = (f, v) => { const tmp = `${f}.tmp`; fs.writeFileSync(tmp, JSON.stringify(v, null, 2)); fs.renameSync(tmp, f); };

/** The programs' data folders on this PC now: [{ id, name, dir }]. */
function booksHere({ appData, env = process.env, home = os.homedir() }) {
  return freshstart.plan({ appData, env, home }).filter((f) => PROGRAM_FOLDERS.includes(f.id)).map(({ id, name, dir }) => ({ id, name, dir }));
}

/**
 * What to ask, or null. company: company.json now (the business just signed in).
 * -> { kind: 'other' | 'unknown', before: name of the earlier business ('' when unknown), now: this business's name, folders }
 */
function check({ appData, company, env = process.env, home = os.homedir() }) {
  if (!company || company.mode !== 'online' || !company.workspace_id) return null;
  const prev = readJson(previousFile(appData));
  if (!prev || prev.for_workspace !== company.workspace_id || prev.resolved) return null;
  if (prev.mode === 'online' && prev.workspace_id === company.workspace_id) return null;
  const folders = booksHere({ appData, env, home });
  if (!folders.length) return null;
  return { kind: prev.mode === 'online' && prev.workspace_id ? 'other' : 'unknown', before: String(prev.name || ''), now: String(company.name || ''),
    folders: folders.map((f) => f.name) };
}

function resolve(appData, how, extra = {}) {
  const f = previousFile(appData); const prev = readJson(f);
  if (prev) writeJson(f, { ...prev, resolved: how, resolved_at: new Date().toISOString(), ...extra });
}

/** Put the programs' books away (renamed, never deleted). -> freshstart.putAway's result. */
function putAway({ appData, env = process.env, home = os.homedir(), now = new Date(), rename, version = '' }) {
  const r = freshstart.putAway({ appData, env, home, now, version, only: PROGRAM_FOLDERS, keepSignIn: true, ...(rename ? { rename } : {}) });
  if (r.ok) resolve(appData, 'put-away', { log: r.log || '' });
  return r;
}
/** Keep the books from before on this PC, and don't ask again for this business. */
function keep({ appData }) { resolve(appData, 'kept'); return { ok: true }; }

module.exports = { PROGRAM_FOLDERS, booksHere, check, putAway, keep };
