// Riyeser Central's first run for a business (owner, 7 Dec 2026): "What would you like to try?" instead of installing the
// whole plan by itself; Link Office never installed while it's off; and another business's books on this PC are asked
// about (put away, renamed and never deleted, or kept) before anything is installed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fr = require('../src/central/first-run');
const switches = require('../src/central/switches');
const online = require('../src/core/online');
const otherBooks = require('../src/central/other-books');
const freshstart = require('../src/central/freshstart');

const plan = (...mods) => ({ online: { modules: Object.fromEntries(mods.map((m) => [m, { active: true, status: 'trial' }])) } });
const programIds = fr.ORDER.slice();

test('Link Office is off: the first run never queues, offers or picks it', () => {
  assert.equal(switches.LINK_OFFICE_ON, false);
  assert.ok(!fr.planPrograms(plan('calls', 'plus', 'bookings')).includes('linkoffice'));
  const t = fr.tryChoices({ programIds, plan: fr.planPrograms(plan('calls')) });
  assert.ok(!t.all.includes('linkoffice'));
  assert.ok(!t.groups.some((g) => g.items.some((i) => i.id === 'linkoffice')));
  assert.deepEqual(fr.tryIds(['linkoffice', 'team']), ['team']);
  assert.ok(!fr.INDIVIDUAL.includes('linkoffice'));
  // when it's switched back on, it's offered again from the same switch
  assert.ok(fr.tryChoices({ programIds, linkOffice: true }).all.includes('linkoffice'));
  // Central's home screen uses the same switch
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'central-main.js'), 'utf8');
  assert.match(main, /const \{ LINK_OFFICE_ON, APPS_ON \} = require\('\.\/central\/switches'\)/);
  assert.doesNotMatch(main, /const LINK_OFFICE_ON = /);
});

test('"What would you like to try?": the business programs by plan (pricing v4), nothing ticked', () => {
  const lic = plan('plus', 'payroll', 'pos', 'calls', 'bookings');
  const t = fr.tryChoices({ programIds, plan: fr.planPrograms(lic) });
  // pricing v4: Invoices, PDF Plus and Documents are Pro Tools programs, so nothing Central installs is "always included"
  assert.deepEqual(t.always, []);
  assert.deepEqual(t.groups.map((g) => g.title), ['Business Suite', 'Pro Tools']);
  assert.deepEqual(t.groups[0].items.map((i) => i.id), ['accounting', 'bookings', 'team', 'payroll', 'pos']);
  assert.deepEqual(t.groups[1].items.map((i) => i.id), ['invoices', 'accounting-basics', 'pdf', 'desk', 'estimate', 'services']);
  assert.ok(t.groups.every((g) => g.items.every((i) => i.ticked === false)), 'nothing ticked');
  assert.equal(t.groups[0].items.find((i) => i.id === 'pos').onPlan, true);
  assert.equal(t.groups[1].items.find((i) => i.id === 'estimate').onPlan, false);
  // only programs Central can install are listed
  const fewer = fr.tryChoices({ programIds: ['desk', 'pdf', 'pos'] });
  assert.deepEqual(fewer.all, ['desk', 'pdf', 'pos']);
  // a free program (if one is listed in ALWAYS) is shown apart, with no tick box, and always installs
  const free = fr.tryChoices({ programIds, always: ['invoices'] });
  assert.deepEqual(free.always, ['invoices']);
  assert.ok(!free.groups.some((g) => g.items.some((i) => i.id === 'invoices')));
  assert.deepEqual(fr.tryIds(['pos'], { always: ['invoices'] }), ['invoices', 'pos']);
  // a second PC: its role's programs are ticked for them to check
  const till = fr.tryChoices({ programIds, plan: fr.planPrograms(lic), ticked: fr.forRole(fr.planPrograms(lic), 'till') });
  assert.deepEqual(till.groups.flatMap((g) => g.items).filter((i) => i.ticked).map((i) => i.id), ['team', 'pos']);
});

test('only what was chosen installs; nothing paid installs by itself', () => {
  assert.deepEqual(fr.tryIds([]), []);
  assert.deepEqual(fr.tryIds(['pos', 'bookings', 'nope', 'central']), ['bookings', 'pos']);
  const run = fr.newRun({ ids: fr.tryIds(['payroll', 'pdf']), installed: ['pdf'] });
  assert.deepEqual(run.items.map((i) => i.id), ['pdf', 'payroll']);
  assert.equal(run.items.find((i) => i.id === 'pdf').stage, 'skipped');
  // Central's main process installs what was chosen (tryIds), never the whole plan
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'central-main.js'), 'utf8');
  assert.match(main, /info\.path === 'plan' \? firstRun\.tryIds\(Array\.isArray\(ids\) \? ids : \[\], \{ programIds \}\)/);
  assert.doesNotMatch(main, /firstRun\.forRole\(info\.plan, info\.role\)/);
  const ui = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'first-run.js'), 'utf8');
  assert.match(ui, /<details class="frgroup"/);
  assert.match(ui, /Always included/);
  assert.match(ui, /Installing what you chose/);
  assert.doesNotMatch(ui, /Installing everything on your plan/);
  assert.doesNotMatch(ui, /\balert\(|confirm\(/);
});

/** A pretend PC: %APPDATA%, the home folder and the programs' data folders. */
function fakePc() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-choose-'));
  const appData = path.join(root, 'AppData'); const home = path.join(root, 'home');
  fs.mkdirSync(appData, { recursive: true }); fs.mkdirSync(home, { recursive: true });
  const env = { RIYESER_HOME: path.join(home, '.riyeser') };
  const books = () => {
    fs.mkdirSync(path.join(env.RIYESER_HOME, 'window', 'pos'), { recursive: true });
    fs.writeFileSync(path.join(env.RIYESER_HOME, 'company.db'), 'Arknet Fiji books');
    fs.mkdirSync(path.join(appData, 'Riyeser Payroll'), { recursive: true });
  };
  fs.mkdirSync(path.join(appData, 'Riyeser Central', 'data'), { recursive: true });
  return { root, appData, home, env, books };
}
const link = (appData, ws, name) => online.writeCompany(appData, { mode: 'online', workspace_id: ws, company_code: '', name });

test('Central remembers which business this PC was linked to before, only when the business changes', () => {
  const pc = fakePc();
  link(pc.appData, 'ws-a', 'Arknet Fiji');
  const first = JSON.parse(fs.readFileSync(online.previousFile(pc.appData), 'utf8'));
  assert.equal(first.mode, 'none'); assert.equal(first.for_workspace, 'ws-a');
  link(pc.appData, 'ws-b', "Angela Devi's business");
  const prev = JSON.parse(fs.readFileSync(online.previousFile(pc.appData), 'utf8'));
  assert.deepEqual([prev.mode, prev.workspace_id, prev.name, prev.for_workspace], ['online', 'ws-a', 'Arknet Fiji', 'ws-b']);
  // the same business again (a name change, a profile save): nothing new is noted
  online.writeCompany(pc.appData, { name: 'Angela Devi Hair' });
  link(pc.appData, 'ws-b', 'Angela Devi Hair');
  assert.equal(JSON.parse(fs.readFileSync(online.previousFile(pc.appData), 'utf8')).workspace_id, 'ws-a');
});

test('another business\'s books: asked when they are there, not when they aren\'t', () => {
  const pc = fakePc();
  const ask = () => otherBooks.check({ appData: pc.appData, env: pc.env, home: pc.home, company: online.readCompany(pc.appData) });
  link(pc.appData, 'ws-a', 'Arknet Fiji');
  assert.equal(ask(), null, 'a brand-new PC: no books, nothing to ask');
  pc.books();
  link(pc.appData, 'ws-b', "Angela Devi's business");
  const q = ask();
  assert.equal(q.kind, 'other'); assert.equal(q.before, 'Arknet Fiji'); assert.equal(q.now, "Angela Devi's business");
  assert.ok(q.folders.some((f) => /Accounting, Invoices, POS/.test(f)));
  // kept: not asked again for this business
  otherBooks.keep({ appData: pc.appData });
  assert.equal(ask(), null);
  // books from before with no record of whose (set up without an account): asked, not guessed
  const pc2 = fakePc(); pc2.books();
  online.writeCompany(pc2.appData, { mode: 'local', workspace_id: '', name: 'My shop' });
  link(pc2.appData, 'ws-c', 'Coral Coast Cafe');
  const q2 = otherBooks.check({ appData: pc2.appData, env: pc2.env, home: pc2.home, company: online.readCompany(pc2.appData) });
  assert.equal(q2.kind, 'unknown'); assert.equal(q2.before, 'My shop');
  // signed out of Central (no business): nothing asked
  assert.equal(otherBooks.check({ appData: pc2.appData, env: pc2.env, home: pc2.home, company: null }), null);
});

test('put them away: only the programs\' data folders are renamed (never deleted), logged, and can be brought back', () => {
  const pc = fakePc(); pc.books();
  link(pc.appData, 'ws-a', 'Arknet Fiji'); link(pc.appData, 'ws-b', "Angela Devi's business");
  const r = otherBooks.putAway({ appData: pc.appData, env: pc.env, home: pc.home, now: new Date(2026, 11, 7, 15, 30) });
  assert.equal(r.ok, true);
  assert.deepEqual(r.moved.map((m) => m.id).sort(), ['accounting', 'payroll']);
  assert.equal(r.central, null, 'Central\'s own folder stays');
  assert.ok(!fs.existsSync(pc.env.RIYESER_HOME));
  const away = r.moved.find((m) => m.id === 'accounting').to;
  assert.equal(fs.readFileSync(path.join(away, 'company.db'), 'utf8'), 'Arknet Fiji books');   // nothing deleted
  assert.ok(fs.existsSync(path.join(away, 'window', 'pos')));                                     // the POS window's memory went too
  // the new business's sign-in, company.json and Central's own folder are untouched
  assert.equal(online.readCompany(pc.appData).workspace_id, 'ws-b');
  assert.ok(fs.existsSync(path.join(pc.appData, 'Riyeser Central', 'data')));
  assert.ok(!fs.existsSync(path.join(pc.appData, 'Riyeser Central', freshstart.MARKER)));
  // not asked again, and Settings → Fresh start → Bring back finds it
  assert.equal(otherBooks.check({ appData: pc.appData, env: pc.env, home: pc.home, company: online.readCompany(pc.appData) }), null);
  const sets = freshstart.sets({ appData: pc.appData, env: pc.env, home: pc.home });
  assert.equal(sets.length, 1);
  const back = freshstart.bringBack({ set: sets[0], centralDir: path.join(pc.appData, 'Riyeser Central') });
  assert.equal(back.ok, true);
  assert.equal(fs.readFileSync(path.join(pc.env.RIYESER_HOME, 'company.db'), 'utf8'), 'Arknet Fiji books');
});

test('put away while a program has its books open: nothing moves, and it says what to close', () => {
  const pc = fakePc(); pc.books();
  link(pc.appData, 'ws-a', 'Arknet Fiji'); link(pc.appData, 'ws-b', 'B');
  const busy = (from, to) => { if (from.includes('Payroll')) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); fs.renameSync(from, to); };
  const r = otherBooks.putAway({ appData: pc.appData, env: pc.env, home: pc.home, rename: busy });
  assert.equal(r.ok, false);
  assert.ok(fs.existsSync(path.join(pc.env.RIYESER_HOME, 'company.db')), 'rolled back');
  assert.match(freshstart.failMessage(r), /Nothing was put away/);
  assert.ok(otherBooks.check({ appData: pc.appData, env: pc.env, home: pc.home, company: online.readCompany(pc.appData) }), 'still asked');
});

test('Apps are off while Riyeser is rebuilt: Central offers and installs nothing new (owner, 9 Dec 2026)', () => {
  assert.equal(switches.APPS_ON, false);
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'central-main.js'), 'utf8');
  // only programs already on the PC are listed, and the first run has nothing to install
  assert.match(main, /const offered = \(p\) => !!locate\(p\) \|\| \(APPS_ON && /);
  assert.match(main, /const programIds = APPS_ON \? /);
  const ui = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'first-run.js'), 'utf8');
  assert.match(ui, /if \(!\(FR\.info\.programs \|\| \[\]\)\.length\) return frPath\(\) === 'individual' \? frShowDone\(\) : frShowBusiness\(\);/);
});
