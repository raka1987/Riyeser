// Riyeser Invoices - builds the screens into web/dist (esbuild; no other tools).
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'web', 'dist');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
// Locally the tools may live outside the project (RIYESER_NODE_PATH).
const nodePaths = process.env.RIYESER_NODE_PATH ? [process.env.RIYESER_NODE_PATH] : [];
await build({
  entryPoints: [join(ROOT, 'web', 'main.jsx')],
  bundle: true, minify: process.argv.includes('--dev') ? false : true, sourcemap: false,
  format: 'esm', target: ['chrome110'], outfile: join(OUT, 'app.js'),
  jsx: 'automatic', loader: { '.jsx': 'jsx', '.mjs': 'js' }, nodePaths,
  define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning',
});
cpSync(join(ROOT, 'web', 'index.html'), join(OUT, 'index.html'));
cpSync(join(ROOT, 'web', 'styles.css'), join(OUT, 'styles.css'));
if (existsSync(join(ROOT, 'web', 'assets'))) cpSync(join(ROOT, 'web', 'assets'), join(OUT, 'assets'), { recursive: true });
console.log('Built web/dist');
