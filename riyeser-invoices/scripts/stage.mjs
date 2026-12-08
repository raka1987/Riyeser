// Riyeser Invoices - gathers what Setup installs into stage/:
//   stage/app/{server,shared,web/dist,package.json}, the icon, and (from the
//   workflow) node/node.exe, the window program and the WebView2 installer.
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STAGE = join(ROOT, 'stage');
if (!existsSync(join(ROOT, 'web', 'dist', 'app.js'))) throw new Error('Build the screens first (npm run build).');
rmSync(join(STAGE, 'app'), { recursive: true, force: true });
mkdirSync(join(STAGE, 'app', 'web'), { recursive: true });
for (const d of ['server', 'shared']) cpSync(join(ROOT, d), join(STAGE, 'app', d), { recursive: true });
cpSync(join(ROOT, 'web', 'dist'), join(STAGE, 'app', 'web', 'dist'), { recursive: true });
cpSync(join(ROOT, 'package.json'), join(STAGE, 'app', 'package.json'));
cpSync(join(ROOT, 'host', 'riyeser-invoices.ico'), join(STAGE, 'riyeser-invoices.ico'));
console.log('Staged app files in stage/');
