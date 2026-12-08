// Riyeser Invoices - the Windows program's side of keeping in step with Riyeser online (shared/online.mjs does the
// work). The sign-in's refresh token is kept in <data>/online-signin.json (never the password); this PC's id in
// <data>/device.json. The business is the one Riyeser Central linked this PC to (%APPDATA%\Riyeser\company.json),
// or one the person picks.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { OnlineCore, OnlineError, ONLINE as DEFAULT_ONLINE } from '../shared/online.mjs';

export { OnlineError };
// Tests point it elsewhere.
export const ONLINE = {
  url: process.env.RIYESER_ONLINE_URL || DEFAULT_ONLINE.url,
  key: process.env.RIYESER_ONLINE_KEY || DEFAULT_ONLINE.key,
};

const FILES = { signin: 'online-signin.json', device: 'device.json' };

export class Online extends OnlineCore {
  constructor(dataDir, { fetchImpl, online = ONLINE } = {}) {
    const storage = {
      read: (n) => { try { return JSON.parse(readFileSync(join(dataDir, FILES[n]), 'utf8')); } catch { return null; } },
      write: (n, v) => writeFileSync(join(dataDir, FILES[n]), JSON.stringify(v, null, 2), { mode: 0o600 }),
    };
    super({ storage, fetchImpl, online, devicePrefix: 'pc', newId: randomUUID });
    this.dir = dataDir;
  }
  // The business Riyeser Central linked this PC to, if any.
  static centralBusiness() {
    const base = process.env.APPDATA;
    if (!base) return null;
    const f = join(base, 'Riyeser', 'company.json');
    if (!existsSync(f)) return null;
    try { const c = JSON.parse(readFileSync(f, 'utf8')); return c?.mode === 'online' && c.workspace_id ? { id: String(c.workspace_id), name: String(c.name || '') } : null; } catch { return null; }
  }
}
