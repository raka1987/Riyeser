// Desktop program extras (the Windows app sets DESKTOP=1 and BACKUP_DIR): a first-run screen to create the
// Super admin login, and backups of the records file: one a day automatically (the last 30 kept), or on demand.
const fs = require('fs');
const path = require('path');

module.exports = function desktop(app, h) {
  const { db, requireRole, requireArea, wrap, bad, str, getSettings, setSetting, hashPassword } = h;
  const DESKTOP = process.env.DESKTOP === '1';
  const DIR = process.env.BACKUP_DIR || '';
  const KEEP = 30;

  // (PAYROLL_FIRST_RUN=1: the tests' way to see the first-run screen without the Windows program)
  const setupNeeded = () => (DESKTOP || process.env.PAYROLL_FIRST_RUN === '1') && getSettings().setup_done !== '1';
  const list = () => {
    if (!DIR || !fs.existsSync(DIR)) return [];
    return fs.readdirSync(DIR).filter(f => /^(payroll|ark)-.*\.db$/.test(f)).map(f => { const st = fs.statSync(path.join(DIR, f)); return { file: f, size: st.size, at: st.mtime.toISOString() }; })
      .sort((a, b) => b.at.localeCompare(a.at));
  };
  // a complete, consistent copy of the records (safe while the program is in use)
  function backup(kind = 'manual') {
    if (!DIR) bad('Backups are only for the desktop program.');
    fs.mkdirSync(DIR, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const file = path.join(DIR, `payroll-${kind === 'auto' ? 'daily' : 'manual'}-${stamp}.db`);
    if (fs.existsSync(file)) fs.rmSync(file);
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    // keep the newest daily backups (manual ones are kept until someone deletes them)
    list().filter(b => /^(payroll|ark)-daily-/.test(b.file)).slice(KEEP).forEach(b => fs.rmSync(path.join(DIR, b.file), { force: true }));
    setSetting('last_backup', new Date().toISOString());
    return path.basename(file);
  }
  if (DIR) {
    const daily = () => { try { const last = getSettings().last_backup || ''; if (Date.now() - Date.parse(last || 0) > 20 * 36e5) backup('auto'); } catch (e) { console.warn('backup:', e.message); } };
    setTimeout(daily, 5000).unref(); setInterval(daily, 60 * 60 * 1000).unref();
  }
  app.locals.backup = backup;

  // 2.8.0 the country is chosen on the first-run screen: Australia unless Riyeser Central already said where the business is
  // (owner, 3 Dec 2026: Australia first, not Fiji first). Fiji is also the "enter your own tax brackets" choice.
  const FUNDS = require('./funds');
  const suggested = () => { const s = getSettings(); return s.country_from_central === '1' ? FUNDS.countryOf(s.payroll_country).id : 'AU'; };
  app.get('/api/public/setup', (req, res) => res.json({ setup_needed: setupNeeded(), desktop: DESKTOP, ...(setupNeeded() ? { country: suggested(), countries: FUNDS.IDS.map(id => ({ id, name: FUNDS.countryOf(id).name })) } : {}) }));
  // first run of the desktop program: the owner chooses the Super admin's name, username and password
  app.post('/api/public/setup', wrap((req, res) => {
    if (!setupNeeded()) bad('Already set up. Log in.');
    const b = req.body || {}, name = str(b.name, 80), username = str(b.username, 40).toLowerCase(), pw = String(b.password || '');
    if (!name || !/^[a-z0-9._-]{3,40}$/.test(username)) bad('Enter your name and a username (letters and numbers, at least 3).');
    if (pw.length < 8) bad('The password needs at least 8 characters.');
    if (pw !== String(b.password2 || '')) bad("The two passwords don't match.");
    const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get();
    db.prepare('UPDATE users SET name = ?, username = ?, password_hash = ?, position = ? WHERE id = ?').run(name, username, hashPassword(pw), str(b.position, 60) || 'Director', admin.id);
    finishSetup(b);
    res.json({ ok: true, username });
  }));
  // the company's name and country, and setup is done (also when the owner signs in with their Riyeser account: account.js)
  function finishSetup(b) {
    if (b.company_name) setSetting('company_name', str(b.company_name, 80));
    const want = String(b.country || suggested()).toUpperCase(), now = getSettings();
    if (!FUNDS.COUNTRIES[want]) bad('Choose the country where you pay staff.');
    if (want !== FUNDS.countryOf(now.payroll_country).id) for (const [k, v] of Object.entries(FUNDS.presetFor(want, now, now.payroll_country, String(b.timezone || '')))) setSetting(k, v);
    setSetting('setup_done', '1');
  }
  app.get('/api/staff/backups', requireArea('setup', 2), (req, res) => res.json({ desktop: DESKTOP, folder: DIR, last: getSettings().last_backup || '', keep: KEEP, backups: list().slice(0, 60) }));
  app.post('/api/staff/backups', requireArea('setup', 2), wrap((req, res) => res.json({ file: backup('manual'), folder: DIR })));
  return { setupNeeded, finishSetup };
};
