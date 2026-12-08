// Riyeser Invoices - where the records live.
//
// Each business has its own company file: an SQLite database
// (<data>/businesses/<id>.riyeser) that holds every record as JSON, by kind.
// The list of businesses is <data>/businesses.json. Daily copies of each
// company file go to <data>/backups/ (30 kept).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, readFileSync, writeFileSync, readdirSync, unlinkSync, copyFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const KINDS = ['customers', 'items', 'documents', 'payments', 'recurring', 'suppliers', 'purchases', 'expenses', 'accounts', 'moves', 'adjustments'];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS records (
  kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  PRIMARY KEY (kind, id)
);
CREATE INDEX IF NOT EXISTS records_kind ON records (kind, deleted_at);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS history (at TEXT NOT NULL, kind TEXT, id TEXT, action TEXT, summary TEXT);
`;

const now = () => new Date().toISOString();

export class Company {
  constructor(file) {
    this.file = file;
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    this.db.exec(SCHEMA);
    // Online sync (server/sync.mjs): which records changed here since they were last sent, and the online
    // version each was last in step with. Older company files get the columns on first open.
    const cols = (t) => this.db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
    if (!cols('records').includes('dirty')) this.db.exec('ALTER TABLE records ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1; ALTER TABLE records ADD COLUMN remote_rev INTEGER NOT NULL DEFAULT 0;');
    if (!cols('settings').includes('dirty')) this.db.exec("ALTER TABLE settings ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1; ALTER TABLE settings ADD COLUMN changed_at TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z';");
    this.db.exec('CREATE TABLE IF NOT EXISTS sync_state (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE INDEX IF NOT EXISTS records_dirty ON records (dirty);');
  }
  close() { try { this.db.close(); } catch { /* already closed */ } }

  list(kind, { trash = false } = {}) {
    const rows = this.db.prepare(`SELECT id, data, created_at, updated_at, deleted_at FROM records WHERE kind = ? AND deleted_at IS ${trash ? 'NOT' : ''} NULL`).all(kind);
    return rows.map(toRecord);
  }
  get(kind, id) {
    const row = this.db.prepare('SELECT id, data, created_at, updated_at, deleted_at FROM records WHERE kind = ? AND id = ?').get(kind, id);
    return row ? toRecord(row) : null;
  }
  insert(kind, data) {
    const id = data.id || randomUUID();
    const at = now();
    const body = { ...data, id };
    delete body.createdAt; delete body.updatedAt; delete body.deletedAt;
    this.db.prepare('INSERT INTO records (kind, id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(kind, id, JSON.stringify(body), at, at);
    this.log(kind, id, 'add', summary(body));
    return this.get(kind, id);
  }
  update(kind, id, data) {
    const at = now();
    const body = { ...data, id };
    delete body.createdAt; delete body.updatedAt; delete body.deletedAt;
    const r = this.db.prepare('UPDATE records SET data = ?, updated_at = ?, dirty = 1 WHERE kind = ? AND id = ?').run(JSON.stringify(body), at, kind, id);
    if (!r.changes) return null;
    this.log(kind, id, 'edit', summary(body));
    return this.get(kind, id);
  }
  trash(kind, id) {
    const r = this.db.prepare('UPDATE records SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE kind = ? AND id = ? AND deleted_at IS NULL').run(now(), now(), kind, id);
    if (r.changes) this.log(kind, id, 'delete', '');
    return r.changes > 0;
  }
  restore(kind, id) {
    const r = this.db.prepare('UPDATE records SET deleted_at = NULL, updated_at = ?, dirty = 1 WHERE kind = ? AND id = ?').run(now(), kind, id);
    if (r.changes) this.log(kind, id, 'restore', '');
    return r.changes > 0;
  }
  purge(kind, id) {
    return this.db.prepare('DELETE FROM records WHERE kind = ? AND id = ? AND deleted_at IS NOT NULL').run(kind, id).changes > 0;
  }
  // Several writes that must all happen or none (a receipt and its allocations...).
  // Nested calls join the outer transaction (savepoints).
  transaction(fn) {
    const sp = `sp${(this.depth = (this.depth || 0) + 1)}`;
    this.db.exec(`SAVEPOINT ${sp}`);
    try { const out = fn(this); this.db.exec(`RELEASE ${sp}`); return out; }
    catch (e) { this.db.exec(`ROLLBACK TO ${sp}`); this.db.exec(`RELEASE ${sp}`); throw e; }
    finally { this.depth -= 1; }
  }

  // ---- Online sync helpers (server/sync.mjs) -----------------------------------------
  syncGet(key, fallback = null) {
    const row = this.db.prepare('SELECT value FROM sync_state WHERE key = ?').get(key);
    try { return row ? JSON.parse(row.value) : fallback; } catch { return fallback; }
  }
  syncSet(key, value) {
    this.db.prepare('INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
  }
  // Records changed here and not yet sent (Trash included), oldest change first.
  dirtyRecords(limit = 500) {
    return this.db.prepare('SELECT kind, id, data, updated_at, deleted_at, remote_rev FROM records WHERE dirty = 1 ORDER BY updated_at LIMIT ?').all(limit)
      .map((r) => ({ kind: r.kind, id: r.id, data: JSON.parse(r.data), changed_at: r.updated_at, deleted_at: r.deleted_at, base: r.remote_rev }));
  }
  // Sent: clean, unless it changed again while it was being sent.
  markSent(list) {
    const q = this.db.prepare('UPDATE records SET dirty = 0 WHERE kind = ? AND id = ? AND updated_at = ?');
    this.transaction(() => { for (const r of list) q.run(r.kind, r.id, r.changed_at); });
  }
  dirtySettings(skip = []) {
    return this.db.prepare('SELECT key, value, changed_at FROM settings WHERE dirty = 1').all()
      .filter((r) => !skip.includes(r.key)).map((r) => ({ key: r.key, value: JSON.parse(r.value), changed_at: r.changed_at }));
  }
  markSettingsSent(list) {
    const q = this.db.prepare('UPDATE settings SET dirty = 0 WHERE key = ? AND changed_at = ?');
    this.transaction(() => { for (const r of list) q.run(r.key, r.changed_at); });
  }
  // A version from online. A record changed here and not yet sent stays as it is (it goes up next, and the online
  // side decides which change is later); otherwise the online version replaces it.
  applyRemote(rec) {
    const cur = this.db.prepare('SELECT dirty FROM records WHERE kind = ? AND id = ?').get(rec.kind, rec.id);
    if (cur?.dirty) { this.db.prepare('UPDATE records SET remote_rev = ? WHERE kind = ? AND id = ?').run(rec.rev, rec.kind, rec.id); return false; }
    const body = JSON.stringify({ ...rec.data, id: rec.id });
    if (cur) this.db.prepare('UPDATE records SET data = ?, updated_at = ?, deleted_at = ?, remote_rev = ?, dirty = 0 WHERE kind = ? AND id = ?').run(body, rec.changed_at, rec.deleted_at || null, rec.rev, rec.kind, rec.id);
    else this.db.prepare('INSERT INTO records (kind, id, data, created_at, updated_at, deleted_at, dirty, remote_rev) VALUES (?, ?, ?, ?, ?, ?, 0, ?)').run(rec.kind, rec.id, body, rec.changed_at, rec.changed_at, rec.deleted_at || null, rec.rev);
    return true;
  }
  applyRemoteSetting(s) {
    const cur = this.db.prepare('SELECT dirty, changed_at FROM settings WHERE key = ?').get(s.key);
    if (cur?.dirty && cur.changed_at > s.changed_at) return false;
    this.db.prepare('INSERT INTO settings (key, value, dirty, changed_at) VALUES (?, ?, 0, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, dirty = 0, changed_at = excluded.changed_at').run(s.key, JSON.stringify(s.value ?? null), s.changed_at);
    return true;
  }

  getSettings() {
    const out = {};
    for (const { key, value } of this.db.prepare('SELECT key, value FROM settings').all()) {
      try { out[key] = JSON.parse(value); } catch { out[key] = value; }
    }
    return out;
  }
  setSettings(patch) {
    const put = this.db.prepare('INSERT INTO settings (key, value, dirty, changed_at) VALUES (?, ?, 1, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, dirty = 1, changed_at = excluded.changed_at WHERE settings.value IS NOT excluded.value');
    const at = now();
    this.transaction(() => { for (const [k, v] of Object.entries(patch || {})) put.run(k, JSON.stringify(v ?? null), at); });
    return this.getSettings();
  }
  log(kind, id, action, text) {
    this.db.prepare('INSERT INTO history (at, kind, id, action, summary) VALUES (?, ?, ?, ?, ?)').run(now(), kind, id, action, text);
  }
  history(limit = 200) {
    return this.db.prepare('SELECT at, kind, id, action, summary FROM history ORDER BY at DESC LIMIT ?').all(limit);
  }
  // A consistent copy of the company file (works while it is open).
  backupTo(file) {
    if (existsSync(file)) unlinkSync(file);
    this.db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  }
}

function toRecord(row) {
  const data = JSON.parse(row.data);
  return { ...data, id: row.id, createdAt: row.created_at, updatedAt: row.updated_at, ...(row.deleted_at ? { deletedAt: row.deleted_at } : {}) };
}
function summary(b) {
  return String(b.number || b.name || b.title || b.reference || '').slice(0, 120);
}

// ---- The data folder: businesses and backups -------------------------------------
export class DataFolder {
  constructor(dir) {
    this.dir = dir;
    mkdirSync(join(dir, 'businesses'), { recursive: true });
    mkdirSync(join(dir, 'backups'), { recursive: true });
    this.listFile = join(dir, 'businesses.json');
    this.open = new Map();
  }
  businesses() {
    try { return JSON.parse(readFileSync(this.listFile, 'utf8')); } catch { return { current: null, list: [] }; }
  }
  saveBusinesses(b) {
    const tmp = `${this.listFile}.tmp`;
    writeFileSync(tmp, JSON.stringify(b, null, 2));
    renameSync(tmp, this.listFile);
  }
  fileOf(id) { return join(this.dir, 'businesses', `${id}.riyeser`); }
  // The company that is open now; a first business is made on first run.
  current() {
    const b = this.businesses();
    if (!b.current || !b.list.some((x) => x.id === b.current)) {
      const first = b.list[0] || { id: randomUUID().slice(0, 8), name: 'My Business', createdAt: now() };
      if (!b.list.length) b.list.push(first);
      b.current = first.id;
      this.saveBusinesses(b);
    }
    return this.company(b.current);
  }
  company(id) {
    if (!this.open.has(id)) this.open.set(id, new Company(this.fileOf(id)));
    return this.open.get(id);
  }
  addBusiness(name) {
    const b = this.businesses();
    const biz = { id: randomUUID().slice(0, 8), name: String(name || 'New business').slice(0, 120), createdAt: now() };
    b.list.push(biz); b.current = biz.id;
    this.saveBusinesses(b);
    this.company(biz.id);
    return biz;
  }
  switchTo(id) {
    const b = this.businesses();
    if (!b.list.some((x) => x.id === id)) return false;
    b.current = id; this.saveBusinesses(b);
    return true;
  }
  renameBusiness(id, name) {
    const b = this.businesses();
    const biz = b.list.find((x) => x.id === id);
    if (biz && name) { biz.name = String(name).slice(0, 120); this.saveBusinesses(b); }
  }
  // One copy per business per day; the newest 30 are kept.
  dailyBackup(day) {
    const made = [];
    for (const biz of this.businesses().list) {
      const file = join(this.dir, 'backups', `${biz.id}-${day}.riyeser`);
      if (existsSync(file) || !existsSync(this.fileOf(biz.id))) continue;
      this.company(biz.id).backupTo(file);
      made.push(file);
      const old = readdirSync(join(this.dir, 'backups')).filter((f) => f.startsWith(`${biz.id}-`) && f.endsWith('.riyeser')).sort();
      for (const f of old.slice(0, Math.max(0, old.length - 30))) unlinkSync(join(this.dir, 'backups', f));
    }
    return made;
  }
  backups() {
    return readdirSync(join(this.dir, 'backups')).filter((f) => f.endsWith('.riyeser')).sort().reverse();
  }
  restoreBackup(name) {
    const m = /^([a-z0-9-]+)-(\d{4}-\d{2}-\d{2})\.riyeser$/i.exec(name || '');
    if (!m) throw new Error('Not a backup file name');
    const [, id] = m;
    const src = join(this.dir, 'backups', name);
    if (!existsSync(src)) throw new Error('Backup not found');
    const live = this.open.get(id);
    if (live) { live.close(); this.open.delete(id); }
    const target = this.fileOf(id);
    if (existsSync(target)) copyFileSync(target, `${target}.before-restore`);
    for (const ext of ['-wal', '-shm']) if (existsSync(target + ext)) unlinkSync(target + ext);
    copyFileSync(src, target);
    return id;
  }
}
