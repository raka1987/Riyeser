// Opening a program from Riyeser Central without signing in again (owner, 7 Dec 2026: "when they click POS it asks
// them to sign in again, that's just annoying").
//
// Only while the Control centre is unlocked online (the person at the keyboard typed their Riyeser password within the
// last 15 minutes): a till PC where the owner is signed in to Central doesn't sign a cashier in as the owner.
// Central writes %APPDATA%\Riyeser\handoff\<program>.json with a SHA-256 of a random token, that person's Riyeser id and
// email, the business and an expiry 60 seconds away (never a password), and starts the program with the token in that
// one process's environment (RIYESER_HANDOFF). The program (riyeser/handoff.py, on branch main) removes the file the
// first time it's tried and signs in that person's own active user, when they're allowed that program; else its usual
// sign-in screen.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// The programs that understand a hand-off (riyeser/handoff.py PROGRAM_IDS)
const PROGRAMS = ['pos', 'accounting', 'accounting-basics', 'invoices', 'bookings', 'estimate'];
const TTL = 60 * 1000;
const ENV = 'RIYESER_HANDOFF';

const dir = (appData) => path.join(appData, 'Riyeser', 'handoff');
const sha256 = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');

/**
 * Who Central can hand over: the person who unlocked the Control centre online, for this PC's business. null otherwise.
 * lock: AdminLock (central/admin.js); company: company.json.
 */
function personFrom(lock, company) {
  if (!lock || !company || company.mode !== 'online' || !company.workspace_id) return null;
  const s = lock.state();
  const a = lock.admin;
  if (!s.open || s.demo || !['full', 'viewer'].includes(s.level) || !a || !a.userId || a.ws !== company.workspace_id) return null;
  return { id: a.userId, email: a.email || '', ws: a.ws };
}

/**
 * Write the hand-off for `programId` and return its token (only ever given to the program Central starts), or null when
 * there's nothing to hand over. A new hand-off replaces an older one for the same program.
 */
function prepare({ appData, programId, person, now = Date.now(), randomBytes = crypto.randomBytes }) {
  if (!PROGRAMS.includes(programId) || !person || !person.id || !person.ws) return null;
  const token = randomBytes(32).toString('hex');
  const d = dir(appData);
  fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, `${programId}.json`);
  const data = { v: 1, program: programId, token_sha256: sha256(token), user_id: person.id, email: person.email || '',
    workspace_id: person.ws, expires_at: (now + TTL) / 1000 };
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(`${f}.tmp`, f);
  return token;
}

/** The started program's environment: the token when there is one, and never one inherited from elsewhere. */
function childEnv(base, token) {
  const env = { ...base };
  delete env[ENV];
  if (token) env[ENV] = token;
  return env;
}

module.exports = { PROGRAMS, TTL, ENV, dir, sha256, personFrom, prepare, childEnv };
