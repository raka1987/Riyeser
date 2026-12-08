// For trying the web app locally: a stand-in of Riyeser online with one business, filled from a PC data folder.
//   PG_TEST="-h /tmp/pg -p 5499 -U postgres" node online/test/demo-standin.mjs <pc-data-folder> [port]
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataFolder } from '../../server/store.mjs';
import { Online } from '../../server/sync.mjs';
import { standin } from './standin-server.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const PG = process.env.PG_TEST; const DB = 'inv_demo';
const psql = (sql, db = DB) => execFileSync('psql', [...PG.split(' '), '-d', db, '-v', 'ON_ERROR_STOP=1', '-qtA', '-c', sql], { encoding: 'utf8' });
const file = (f) => execFileSync('psql', [...PG.split(' '), '-d', DB, '-v', 'ON_ERROR_STOP=1', '-q', '-f', f], { encoding: 'utf8' });
const A = '11111111-1111-1111-1111-111111111111'; const WS = 'aaaaaaaa-0000-0000-0000-000000000001';
psql(`drop database if exists ${DB} with (force)`, 'postgres'); psql(`create database ${DB}`, 'postgres');
file(join(HERE, 'supabase-standin.sql')); file(join(HERE, '..', 'invoices-online.sql'));
psql(`insert into auth.users values ('${A}','owner@arknet.com.au'), ('55555555-5555-5555-5555-555555555555','maria@example.com'); insert into workspaces (id, name) values ('${WS}','Coral Coast Plumbing'); insert into members values ('${WS}','${A}','Owner','owner');`);
const { server } = standin({ pg: PG, db: DB, users: [{ id: A, email: 'owner@arknet.com.au', password: 'pw', totp: true }, { id: '55555555-5555-5555-5555-555555555555', email: 'maria@example.com', password: 'pw' }] });
const port = Number(process.argv[3] || 5600);
await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
const online = { url: `http://127.0.0.1:${port}`, key: 'test' };
const co = new DataFolder(process.argv[2]).current();
const pc = new Online(process.argv[2] + '-standin', { online });
await pc.signIn('owner@arknet.com.au', 'pw'); await pc.verifyCode('123456');
co.setSettings({ online: { on: true, workspaceId: WS, workspaceName: 'Coral Coast Plumbing' } });
console.log('PC sync', await pc.syncCompany(co));
co.setSettings({ online: { on: false } });
console.log(`stand-in on ${online.url}`);
