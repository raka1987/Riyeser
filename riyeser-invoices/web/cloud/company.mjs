// Riyeser Invoices online - the browser's copy of one business. Works like the PC's company file (server/store.mjs)
// so the same record rules (shared/records.mjs) and syncing (shared/online.mjs) run on it. Everything is kept in
// memory; save(snapshot) is called a moment after each change so the copy survives closing the page (IndexedDB).
const now = () => new Date().toISOString();
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const key = (kind, id) => `${kind}\u0000${id}`;
const summary = (b) => String(b.number || b.name || b.title || b.reference || '').slice(0, 120);

export class BrowserCompany {
  constructor(snapshot = {}, { save = () => {}, newId = () => crypto.randomUUID() } = {}) {
    this.records = new Map(Object.entries(snapshot.records || {}));
    this.settings = new Map(Object.entries(snapshot.settings || {}));
    this.sync = new Map(Object.entries(snapshot.sync || {}));
    this.log_ = snapshot.history || [];
    this.save_ = save; this.newId = newId; this.timer = null; this.depth = 0;
  }
  snapshot() {
    return { records: Object.fromEntries(this.records), settings: Object.fromEntries(this.settings), sync: Object.fromEntries(this.sync), history: this.log_.slice(0, 200) };
  }
  touched() {
    if (this.depth) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 400);
  }
  flush() { clearTimeout(this.timer); this.timer = null; return this.save_(this.snapshot()); }

  out(r) { return { ...clone(r.data), id: r.id, createdAt: r.created_at, updatedAt: r.updated_at, ...(r.deleted_at ? { deletedAt: r.deleted_at } : {}) }; }
  list(kind, { trash = false } = {}) {
    const out = [];
    for (const r of this.records.values()) if (r.kind === kind && !!r.deleted_at === trash) out.push(this.out(r));
    return out;
  }
  get(kind, id) { const r = this.records.get(key(kind, id)); return r ? this.out(r) : null; }
  strip(data, id) { const b = { ...clone(data), id }; delete b.createdAt; delete b.updatedAt; delete b.deletedAt; return b; }
  insert(kind, data) {
    const id = data.id || this.newId(); const at = now();
    if (this.records.has(key(kind, id))) throw new Error('Already there');
    this.records.set(key(kind, id), { kind, id, data: this.strip(data, id), created_at: at, updated_at: at, deleted_at: null, dirty: 1, remote_rev: 0 });
    this.log(kind, id, 'add', summary(data)); this.touched();
    return this.get(kind, id);
  }
  update(kind, id, data) {
    const r = this.records.get(key(kind, id)); if (!r) return null;
    Object.assign(r, { data: this.strip(data, id), updated_at: now(), dirty: 1 });
    this.log(kind, id, 'edit', summary(data)); this.touched();
    return this.get(kind, id);
  }
  trash(kind, id) {
    const r = this.records.get(key(kind, id)); if (!r || r.deleted_at) return false;
    Object.assign(r, { deleted_at: now(), updated_at: now(), dirty: 1 }); this.log(kind, id, 'delete', ''); this.touched();
    return true;
  }
  restore(kind, id) {
    const r = this.records.get(key(kind, id)); if (!r) return false;
    Object.assign(r, { deleted_at: null, updated_at: now(), dirty: 1 }); this.log(kind, id, 'restore', ''); this.touched();
    return true;
  }
  purge(kind, id) {
    const r = this.records.get(key(kind, id)); if (!r || !r.deleted_at) return false;
    this.records.delete(key(kind, id)); this.touched(); return true;
  }
  // All or nothing, like the PC's savepoints.
  transaction(fn) {
    const before = this.depth ? null : this.snapshot();
    this.depth += 1;
    try { return fn(this); }
    catch (e) { if (before) { this.records = new Map(Object.entries(before.records)); this.settings = new Map(Object.entries(before.settings)); this.sync = new Map(Object.entries(before.sync)); } throw e; }
    finally { this.depth -= 1; this.touched(); }
  }

  // ---- Syncing (shared/online.mjs) -------------------------------------------------------
  syncGet(k, fallback = null) { return this.sync.has(k) ? clone(this.sync.get(k)) : fallback; }
  syncSet(k, v) { this.sync.set(k, clone(v)); this.touched(); }
  dirtyRecords(limit = 500) {
    return [...this.records.values()].filter((r) => r.dirty).sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1)).slice(0, limit)
      .map((r) => ({ kind: r.kind, id: r.id, data: clone(r.data), changed_at: r.updated_at, deleted_at: r.deleted_at, base: r.remote_rev }));
  }
  markSent(list) { for (const s of list) { const r = this.records.get(key(s.kind, s.id)); if (r && r.updated_at === s.changed_at) r.dirty = 0; } this.touched(); }
  dirtySettings(skip = []) {
    return [...this.settings.entries()].filter(([k, s]) => s.dirty && !skip.includes(k)).map(([k, s]) => ({ key: k, value: clone(s.value), changed_at: s.changed_at }));
  }
  markSettingsSent(list) { for (const x of list) { const s = this.settings.get(x.key); if (s && s.changed_at === x.changed_at) s.dirty = 0; } this.touched(); }
  applyRemote(rec) {
    const cur = this.records.get(key(rec.kind, rec.id));
    if (cur?.dirty) { cur.remote_rev = rec.rev; return false; }
    this.records.set(key(rec.kind, rec.id), { kind: rec.kind, id: rec.id, data: { ...clone(rec.data), id: rec.id }, created_at: cur?.created_at || rec.changed_at, updated_at: rec.changed_at, deleted_at: rec.deleted_at || null, dirty: 0, remote_rev: rec.rev });
    this.touched(); return true;
  }
  applyRemoteSetting(s) {
    const cur = this.settings.get(s.key);
    if (cur?.dirty && cur.changed_at > s.changed_at) return false;
    this.settings.set(s.key, { value: clone(s.value ?? null), dirty: 0, changed_at: s.changed_at }); this.touched();
    return true;
  }

  getSettings() { const o = {}; for (const [k, s] of this.settings) o[k] = clone(s.value); return o; }
  setSettings(patch) {
    const at = now();
    for (const [k, v] of Object.entries(patch || {})) {
      const cur = this.settings.get(k);
      if (cur && JSON.stringify(cur.value) === JSON.stringify(v ?? null)) continue;
      this.settings.set(k, { value: clone(v ?? null), dirty: 1, changed_at: at });
    }
    this.touched();
    return this.getSettings();
  }
  log(kind, id, action, text) { this.log_.unshift({ at: now(), kind, id, action, summary: text }); if (this.log_.length > 400) this.log_.length = 200; }
  history(limit = 200) { return this.log_.slice(0, limit); }
}
