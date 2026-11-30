// IndexedDB local record store. Record shape (spec §12): { id, schema_version, updated_at, payload }.
// Falls back to an in-memory store (with a flag) when IndexedDB is unavailable.

export class StoreError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

const DB_NAME = 'riyeser-free-tools';
const DB_VERSION = 1;
const STORES = ['notes', 'notebooks', 'tasks', 'scan_drafts', 'meta'];

export function uid(prefix = '') {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return prefix + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

let dbPromise = null;
function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new StoreError('Browser storage is unavailable.', 'unavailable'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new StoreError('Browser storage could not be opened (private browsing may block it).', 'unavailable'));
    req.onblocked = () => reject(new StoreError('Close other Riyeser Tools tabs and reload.', 'blocked'));
  });
  return dbPromise;
}

function wrapErr(e) {
  if (e instanceof StoreError) return e;
  if (e && (e.name === 'QuotaExceededError' || e.code === 22)) return new StoreError('Your browser storage is full. Export a backup, then delete items or free space.', 'quota');
  return new StoreError(e?.message || 'Storage error', 'unknown');
}

const memory = new Map(STORES.map((s) => [s, new Map()]));
let useMemory = false;
export const isPersistent = () => !useMemory;

async function tx(store, mode, fn) {
  if (useMemory) return fn(null);
  let db;
  try { db = await open(); } catch (e) { useMemory = true; console.warn('[store] using memory fallback'); return fn(null); }
  return new Promise((resolve, reject) => {
    let result;
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    Promise.resolve(fn(s)).then((r) => { result = r; }, (e) => { try { t.abort(); } catch {} reject(wrapErr(e)); });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(wrapErr(t.error));
    t.onabort = () => reject(wrapErr(t.error));
  });
}
const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export function createStore(name, schemaVersion = 1) {
  return {
    async all() {
      return tx(name, 'readonly', async (s) => (s ? req2p(s.getAll()) : [...memory.get(name).values()]));
    },
    async get(id) {
      return tx(name, 'readonly', async (s) => (s ? req2p(s.get(id)) : memory.get(name).get(id)));
    },
    /** Upsert a payload. Returns the full record. */
    async put(id, payload) {
      const rec = { id, schema_version: schemaVersion, updated_at: new Date().toISOString(), payload };
      await tx(name, 'readwrite', async (s) => { if (s) await req2p(s.put(rec)); else memory.get(name).set(id, structuredClone(rec)); });
      return rec;
    },
    /** Insert only if absent (idempotent generation). Returns true when created. */
    async add(id, payload) {
      return tx(name, 'readwrite', async (s) => {
        const rec = { id, schema_version: schemaVersion, updated_at: new Date().toISOString(), payload };
        if (!s) { if (memory.get(name).has(id)) return false; memory.get(name).set(id, rec); return true; }
        const existing = await req2p(s.get(id));
        if (existing) return false;
        await req2p(s.add(rec)); return true;
      });
    },
    async delete(id) {
      return tx(name, 'readwrite', async (s) => { if (s) await req2p(s.delete(id)); else memory.get(name).delete(id); });
    },
    async clear() {
      return tx(name, 'readwrite', async (s) => { if (s) await req2p(s.clear()); else memory.get(name).clear(); });
    },
  };
}

/** Ask the browser not to evict our data (best effort). */
export async function requestPersistence() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}
export async function usage() {
  try { return navigator.storage?.estimate ? await navigator.storage.estimate() : null; } catch { return null; }
}
